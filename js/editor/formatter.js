/**
 * Cobolt — Fixed-Format 80-Column COBOL Formatter & Margin Utilities
 * Classic script attached to window.Cobolt.Formatter.
 */
(function (Cobolt) {
  'use strict';

  const clamp = Cobolt.Utils.clamp;

  function stripQuotesPreserveLength(str) {
    if (Cobolt.Analyzer && Cobolt.Analyzer.Lexer && typeof Cobolt.Analyzer.Lexer.stripLiterals === 'function') {
      return Cobolt.Analyzer.Lexer.stripLiterals(str);
    }
    let out = '';
    let inQuote = null;
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (inQuote) {
        if (ch === inQuote) {
          if (str[i + 1] === inQuote) {
            out += '  ';
            i++;
          } else {
            inQuote = null;
            out += ' ';
          }
        } else {
          out += ' ';
        }
      } else if (ch === '\'' || ch === '"') {
        inQuote = ch;
        out += ' ';
      } else {
        out += ch;
      }
    }
    return out;
  }

  function isCodeOverflowing72(raw) {
    if (!raw || raw.length <= 72) return false;
    const ind = raw.length > 6 ? raw[6] : ' ';
    if (ind === '*' || ind === '/') return false;

    const overflow = raw.slice(80);
    if (overflow.trim().length > 0) return true;

    const idArea = raw.slice(72, 80);
    const trimmedId = idArea.trim();
    if (!trimmedId) return false;

    if (raw[71] !== ' ' && raw[72] !== ' ') {
      return true;
    }

    const codeArea = raw.slice(7, 72);
    const codeEndLen = codeArea.replace(/\s+$/, '').length;
    if (codeEndLen >= 60 && /[.'"()=]|^(END-|TO\b|FROM\b|INTO\b|PIC\b|VALUE\b|EXEC\b|USING\b)/i.test(trimmedId)) {
      return true;
    }

    return false;
  }

  function splitLines(sourceText) {
    return String(sourceText == null ? '' : sourceText).replace(/\r\n?/g, '\n').split('\n');
  }

  /**
   * Computes 1-based line numbers in currentText whose cols 7-72 differ from baselineText.
   */
  function getEditedLineNumbers(baselineText, currentText) {
    const edited = new Set();
    if (baselineText == null || currentText == null) return edited;

    const norm = function (line) {
      return line.slice(6, 72).replace(/\s+$/, '');
    };
    const baseLines = splitLines(baselineText).map(norm);
    const curLines = splitLines(currentText).map(norm);

    let p = 0;
    const minLen = Math.min(baseLines.length, curLines.length);
    while (p < minLen && baseLines[p] === curLines[p]) {
      p++;
    }

    let sBase = baseLines.length - 1;
    let sCur = curLines.length - 1;
    while (sBase >= p && sCur >= p && baseLines[sBase] === curLines[sCur]) {
      sBase--;
      sCur--;
    }

    const aLen = sBase - p + 1;
    const bLen = sCur - p + 1;

    if (bLen <= 0) return edited;
    if (aLen <= 0) {
      for (let j = p; j <= sCur; j++) {
        edited.add(j + 1);
      }
      return edited;
    }

    // Fallback if middle slice is huge
    if (aLen * bLen > 1200000) {
      for (let j = p; j <= sCur; j++) {
        const bi = j - p;
        if (bi >= aLen || baseLines[p + bi] !== curLines[j]) {
          edited.add(j + 1);
        }
      }
      return edited;
    }

    const cols = bLen + 1;
    const dp = new Int32Array((aLen + 1) * cols);

    for (let i = aLen - 1; i >= 0; i--) {
      const aVal = baseLines[p + i];
      const rowOff = i * cols;
      const nextOff = (i + 1) * cols;
      for (let j = bLen - 1; j >= 0; j--) {
        if (aVal === curLines[p + j]) {
          dp[rowOff + j] = 1 + dp[nextOff + j + 1];
        } else {
          const down = dp[nextOff + j];
          const right = dp[rowOff + j + 1];
          dp[rowOff + j] = down >= right ? down : right;
        }
      }
    }

    let i = 0;
    let j = 0;
    while (i < aLen && j < bLen) {
      if (baseLines[p + i] === curLines[p + j]) {
        i++;
        j++;
      } else if (dp[(i + 1) * cols + j] >= dp[i * cols + j + 1]) {
        i++;
      } else {
        edited.add(p + j + 1);
        j++;
      }
    }
    while (j < bLen) {
      edited.add(p + j + 1);
      j++;
    }

    return edited;
  }

  /**
   * Renumbers columns 1-6 (e.g. 000100, 000200, ...).
   */
  function renumberSequence(sourceText, options) {
    const opts = options || {};
    const start = clamp(Math.round(Number(opts.start) || 100), 1, 999999);
    const step = clamp(Math.round(Number(opts.step) || 100), 1, 10000);
    const lines = splitLines(sourceText);
    let changedCount = 0;

    const out = lines.map(function (raw, idx) {
      const num = (start + idx * step) % 1000000;
      const seq = String(num).padStart(6, '0');
      const rest = raw.length > 6 ? raw.slice(6) : '';
      const next = seq + rest;
      if (next !== raw) changedCount++;
      return next;
    });

    return {
      text: out.join('\n'),
      changedCount: changedCount
    };
  }

  /**
   * Clears columns 1-6 (replaces with spaces on non-empty lines, empties blank lines).
   */
  function cleanSequenceArea(sourceText) {
    const lines = splitLines(sourceText);
    let changedCount = 0;

    const out = lines.map(function (raw) {
      const rest = raw.length > 6 ? raw.slice(6) : '';
      const next = rest.trim().length === 0 ? '' : ('      ' + rest);
      if (next !== raw) changedCount++;
      return next;
    });

    return {
      text: out.join('\n'),
      changedCount: changedCount
    };
  }

  /**
   * Clears columns 73-80+ (skips lines where code overflows past col 72).
   */
  function cleanIdArea(sourceText) {
    const lines = splitLines(sourceText);
    let changedCount = 0;
    let skippedOverflowCount = 0;

    const out = lines.map(function (raw) {
      if (isCodeOverflowing72(raw)) {
        skippedOverflowCount++;
        return raw;
      }
      if (raw.length <= 72) {
        return raw;
      }
      const next = raw.slice(0, 72).replace(/\s+$/, '');
      if (next !== raw) changedCount++;
      return next;
    });

    return {
      text: out.join('\n'),
      changedCount: changedCount,
      skippedOverflowCount: skippedOverflowCount
    };
  }

  /**
   * Stamps a 1-8 char change tag in columns 73-80 on edited, selected, or all lines.
   */
  function stampChangeTag(sourceText, options) {
    const opts = options || {};
    const tag = String(opts.tag || '').trim().toUpperCase().replace(/\s+/g, '').slice(0, 8);
    const lines = splitLines(sourceText);

    if (!tag) {
      return {
        text: lines.join('\n'),
        stampedCount: 0,
        skippedOverflowCount: 0,
        tag: ''
      };
    }

    const scope = opts.scope || 'edited';
    const editedLines = opts.editedLines || null;
    const startLine = Number(opts.startLine) || 1;
    const endLine = Number(opts.endLine) || lines.length;

    let stampedCount = 0;
    let skippedOverflowCount = 0;

    const out = lines.map(function (raw, idx) {
      const lineNum = idx + 1;

      if (scope === 'edited') {
        if (!editedLines || !editedLines.has(lineNum)) return raw;
      } else if (scope === 'selection') {
        if (lineNum < startLine || lineNum > endLine) return raw;
      }

      // Skip blank lines
      if (raw.trim().length === 0 || (raw.slice(6, 72).trim().length === 0 && raw.length <= 72)) {
        return raw;
      }

      if (isCodeOverflowing72(raw)) {
        skippedOverflowCount++;
        return raw;
      }

      const prefix7 = (raw.slice(0, 7) + '       ').slice(0, 7);
      const code65 = raw.slice(7, 72).replace(/\s+$/, '');
      const padded65 = code65 + ' '.repeat(Math.max(0, 65 - code65.length));
      const next = prefix7 + padded65 + tag;
      if (next !== raw) stampedCount++;
      return next;
    });

    return {
      text: out.join('\n'),
      stampedCount: stampedCount,
      skippedOverflowCount: skippedOverflowCount,
      tag: tag
    };
  }

  /**
   * Aligns PIC and VALUE clauses in DATA DIVISION within columns 8-72.
   */
  function alignDataDivision(sourceText, options) {
    const opts = options || {};
    const picCol = clamp(Math.round(Number(opts.picCol) || 40), 20, 58);
    const valueCol = clamp(Math.round(Number(opts.valueCol) || 56), picCol + 6, 66);
    const picCodeIdxTarget = picCol - 8;
    const valCodeIdxTarget = valueCol - 8;

    const lines = splitLines(sourceText);
    let inDataDiv = false;
    let inExecSql = false;
    let alignedCount = 0;
    let skippedCount = 0;

    const out = lines.map(function (raw) {
      const ind = raw.length > 6 ? raw[6] : ' ';
      const isComment = ind === '*' || ind === '/';
      const isCont = ind === '-';
      const codeArea = raw.slice(7, 72);
      const stripped = stripQuotesPreserveLength(codeArea);

      if (!isComment) {
        if (/\bDATA\s+DIVISION\b/i.test(stripped)) {
          inDataDiv = true;
          return raw;
        }
        if (/\bPROCEDURE\s+DIVISION\b/i.test(stripped)) {
          inDataDiv = false;
          return raw;
        }
      }

      if (!inDataDiv || isComment || isCont || codeArea.trim().length === 0) {
        return raw;
      }

      const hasExecStart = /\bEXEC\s+SQL\b/i.test(stripped);
      const hasExecEnd = /\bEND-EXEC\b/i.test(stripped);
      if (inExecSql || hasExecStart) {
        if (hasExecStart && !hasExecEnd) {
          inExecSql = true;
        } else if (hasExecEnd) {
          inExecSql = false;
        }
        return raw;
      }

      if (isCodeOverflowing72(raw)) {
        skippedCount++;
        return raw;
      }

      const declMatch = /^(\s*)(0?[1-9]|[1-4][0-9]|66|77|88)(\s+)([A-Z0-9-]+)(?=\s|\.|$)/i.exec(codeArea);
      if (!declMatch) {
        return raw;
      }

      const afterNameIdx = declMatch[0].length;
      const tailStripped = stripped.slice(afterNameIdx);

      const picMatch = /\b(?:PICTURE|PIC)\b/i.exec(tailStripped);
      const valMatch = /\b(?:VALUES|VALUE)\b/i.exec(tailStripped);
      const picIdx = picMatch ? (afterNameIdx + picMatch.index) : -1;
      const valIdx = valMatch ? (afterNameIdx + valMatch.index) : -1;

      if (picIdx === -1 && valIdx === -1) {
        return raw;
      }

      const firstIdx = (picIdx !== -1 && valIdx !== -1)
        ? Math.min(picIdx, valIdx)
        : (picIdx !== -1 ? picIdx : valIdx);

      const head = codeArea.slice(0, firstIdx).replace(/\s+$/, '');
      let newCode = null;

      if (picIdx !== -1 && valIdx !== -1 && picIdx < valIdx) {
        const picSeg = codeArea.slice(picIdx, valIdx).trim().replace(/\s+/g, ' ');
        const valSeg = codeArea.slice(valIdx).replace(/\s+$/, '');

        // Minimum possible length inside 65-char code area (cols 8-72)
        if (head.length + 1 + picSeg.length + 1 + valSeg.length > 65) {
          skippedCount++;
          return raw;
        }

        let targetVal = Math.max(head.length + 1 + picSeg.length + 1, valCodeIdxTarget);
        if (targetVal + valSeg.length > 65) {
          targetVal = 65 - valSeg.length;
        }

        let targetPic = Math.max(head.length + 1, Math.min(picCodeIdxTarget, targetVal - picSeg.length - 1));
        if (targetPic + picSeg.length + 1 > targetVal) {
          targetPic = head.length + 1;
        }

        newCode =
          head +
          ' '.repeat(Math.max(1, targetPic - head.length)) +
          picSeg +
          ' '.repeat(Math.max(1, targetVal - (targetPic + picSeg.length))) +
          valSeg;
      } else if (picIdx !== -1 && (valIdx === -1 || valIdx < picIdx)) {
        const seg = codeArea.slice(picIdx).replace(/\s+$/, '');
        if (head.length + 1 + seg.length > 65) {
          skippedCount++;
          return raw;
        }
        let targetPic = Math.max(head.length + 1, picCodeIdxTarget);
        if (targetPic + seg.length > 65) {
          targetPic = 65 - seg.length;
        }
        newCode = head + ' '.repeat(Math.max(1, targetPic - head.length)) + seg;
      } else if (valIdx !== -1) {
        const seg = codeArea.slice(valIdx).replace(/\s+$/, '');
        if (head.length + 1 + seg.length > 65) {
          skippedCount++;
          return raw;
        }
        let targetVal = Math.max(head.length + 1, valCodeIdxTarget);
        if (targetVal + seg.length > 65) {
          targetVal = 65 - seg.length;
        }
        newCode = head + ' '.repeat(Math.max(1, targetVal - head.length)) + seg;
      }

      if (!newCode || newCode.length > 65) {
        skippedCount++;
        return raw;
      }

      const prefix7 = raw.slice(0, 7);
      const idArea = raw.slice(72);
      const finalCode = idArea.length > 0
        ? (newCode + ' '.repeat(Math.max(0, 65 - newCode.length)))
        : newCode;

      const next = prefix7 + finalCode + idArea;
      if (next !== raw) alignedCount++;
      return next;
    });

    return {
      text: out.join('\n'),
      alignedCount: alignedCount,
      skippedCount: skippedCount
    };
  }

  Cobolt.Formatter = {
    isCodeOverflowing72: isCodeOverflowing72,
    getEditedLineNumbers: getEditedLineNumbers,
    renumberSequence: renumberSequence,
    cleanSequenceArea: cleanSequenceArea,
    cleanIdArea: cleanIdArea,
    stampChangeTag: stampChangeTag,
    alignDataDivision: alignDataDivision
  };
})(window.Cobolt);
