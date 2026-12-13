/**
 * Cobolt — Shared Symbol Resolution, Live Occurrences (R/W/D) & Safe 72-Column Rename Engine
 * Classic IIFE script attached to window.Cobolt.Analyzer.Symbols.
 */
(function (Cobolt) {
  'use strict';

  const Analyzer = (Cobolt.Analyzer = Cobolt.Analyzer || {});

  const COBOL_IDENT_RE = /^[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?$/;
  const DATA_DECL_LEVEL_RE = /^\s*(?:0?[1-9]|[1-4][0-9]|66|77|88)\s+/;

  function getProcedureStartLine(analysis) {
    if (!analysis) return Infinity;
    if (Array.isArray(analysis.divisions)) {
      for (let i = 0; i < analysis.divisions.length; i++) {
        const d = analysis.divisions[i];
        if (d && /^PROCEDURE\b/i.test(String(d.name || '')) && d.line > 0) {
          return d.line;
        }
      }
    } else if (analysis.divisions && analysis.divisions.procedure && analysis.divisions.procedure.start) {
      return analysis.divisions.procedure.start;
    }
    if (Array.isArray(analysis.paragraphs) && analysis.paragraphs.length > 0 && analysis.paragraphs[0].line > 0) {
      return analysis.paragraphs[0].line;
    }
    return Infinity;
  }

  function isWordChar(ch) {
    if (!ch) return false;
    const c = ch.charCodeAt(0);
    return (
      (c >= 65 && c <= 90) ||
      (c >= 97 && c <= 122) ||
      (c >= 48 && c <= 57) ||
      ch === '-' ||
      ch === '_'
    );
  }

  function maskSqlLineComment(cleanedCode, isSqlLine) {
    if (!isSqlLine) return cleanedCode;
    const idx = cleanedCode.indexOf('--');
    if (idx === -1) return cleanedCode;
    return cleanedCode.slice(0, idx) + ' '.repeat(cleanedCode.length - idx);
  }

  function getLineCleanedCode(rawLine, lineMeta) {
    const codeArea = rawLine.slice(7, 72);
    const stripped = Analyzer.Lexer && typeof Analyzer.Lexer.stripLiterals === 'function'
      ? Analyzer.Lexer.stripLiterals(codeArea)
      : codeArea;
    const isSql = Boolean(lineMeta && lineMeta.inExecSql) || /\bEXEC\s+SQL\b/i.test(stripped);
    return {
      codeArea: codeArea,
      cleaned: maskSqlLineComment(stripped, isSql),
      isSql: isSql
    };
  }

  function isReservedWord(upper) {
    const Lexer = Analyzer.Lexer;
    if (!Lexer) return false;
    return Boolean(
      (typeof Lexer.isSpecialSymbol === 'function' && Lexer.isSpecialSymbol(upper)) ||
      (Lexer.COBOL_KEYWORDS && Lexer.COBOL_KEYWORDS.has(upper))
    );
  }

  function findVariableDecl(analysis, upper) {
    if (!analysis || !analysis.variableMap) return null;
    const list = analysis.variableMap[upper];
    if (Array.isArray(list) && list.length > 0) return list[0];
    if (list && typeof list === 'object') return list;
    return null;
  }

  function findParagraphDecl(analysis, upper) {
    if (!analysis || !Array.isArray(analysis.paragraphs)) return null;
    for (let i = 0; i < analysis.paragraphs.length; i++) {
      const p = analysis.paragraphs[i];
      if (p && p.name && p.name.toUpperCase() === upper && p.name !== '(INICIO-PROCEDURE)') {
        return p;
      }
    }
    return null;
  }

  /**
   * Resolves a declared COBOL variable or paragraph under (lineNumber, column).
   * Returns `{ name, kind, declarationLine, variable, paragraph }` or `null`.
   */
  function resolveSymbolAt(sourceText, analysis, lineNumber, column, preSplitLines) {
    if (!analysis || typeof sourceText !== 'string') return null;
    const lineNum = Number(lineNumber);
    const col = Number(column);
    if (!lineNum || lineNum < 1 || !col || col < 8 || col > 72) return null;

    const lines = Array.isArray(preSplitLines)
      ? preSplitLines
      : sourceText.replace(/\r\n?/g, '\n').split('\n');
    if (lineNum > lines.length) return null;

    const raw = lines[lineNum - 1];
    if (!raw || raw.length < 8) return null;
    const ind = raw.length > 6 ? raw[6] : ' ';
    if (ind === '*' || ind === '/') return null;

    const lineMeta = Array.isArray(analysis.lines) ? analysis.lines[lineNum - 1] : null;
    const info = getLineCleanedCode(raw, lineMeta);
    const cleaned = info.cleaned;

    let idx = col - 8;
    if (idx < 0 || idx > cleaned.length) return null;

    // Handle caret right on ':' of host variable :VAR
    if (idx < cleaned.length && cleaned[idx] === ':' && idx + 1 < cleaned.length && isWordChar(cleaned[idx + 1])) {
      idx++;
    }
    // Handle caret positioned immediately after the last character of a word
    if ((idx >= cleaned.length || !isWordChar(cleaned[idx])) && idx > 0 && isWordChar(cleaned[idx - 1])) {
      idx--;
    }
    if (idx < 0 || idx >= cleaned.length || !isWordChar(cleaned[idx])) {
      return null;
    }

    let start = idx;
    while (start > 0 && isWordChar(cleaned[start - 1])) start--;
    let end = idx + 1;
    while (end < cleaned.length && isWordChar(cleaned[end])) end++;

    const word = cleaned.slice(start, end);
    const upper = word.toUpperCase();
    if (!upper || upper === 'FILLER' || isReservedWord(upper)) return null;

    const variable = findVariableDecl(analysis, upper);
    if (variable) {
      return {
        name: upper,
        kind: 'variable',
        declarationLine: variable.line || 1,
        variable: variable,
        paragraph: null
      };
    }

    const paragraph = findParagraphDecl(analysis, upper);
    if (paragraph) {
      return {
        name: upper,
        kind: 'paragraph',
        declarationLine: paragraph.line || 1,
        variable: null,
        paragraph: paragraph
      };
    }

    return null;
  }

  function classifySameLineVarOccurrence(cleaned, matchStart, isSql) {
    const up = cleaned.toUpperCase();

    if (isSql) {
      const intoIdx = up.search(/\bINTO\b/);
      const whereIdx = up.search(/\b(?:WHERE|SET|VALUES|FROM)\b/);
      if (intoIdx !== -1 && matchStart > intoIdx && (whereIdx === -1 || whereIdx < intoIdx || matchStart < whereIdx)) {
        return 'W';
      }
      if (whereIdx !== -1 && matchStart > whereIdx) {
        return 'R';
      }
    }

    const computeMatch = /^\s*COMPUTE\b/i.exec(up);
    if (computeMatch) {
      const eqIdx = up.indexOf('=');
      if (eqIdx !== -1) {
        return matchStart < eqIdx ? 'W' : 'R';
      }
    }

    const moveMatch = /^\s*MOVE\b/i.exec(up);
    if (moveMatch) {
      const toIdx = up.search(/\bTO\b/);
      if (toIdx !== -1) {
        return matchStart < toIdx ? 'R' : 'W';
      }
    }

    const setMatch = /^\s*SET\b/i.exec(up);
    if (setMatch) {
      const toIdx = up.search(/\bTO\b/);
      if (toIdx !== -1) {
        return matchStart < toIdx ? 'W' : 'R';
      }
    }

    const givingIdx = up.search(/\b(?:GIVING|REMAINDER)\b/);
    if (givingIdx !== -1) {
      return matchStart > givingIdx ? 'W' : 'R';
    }

    return 'RW';
  }

  /**
   * Finds all non-comment, non-literal occurrences of a variable or paragraph inside cols 8-72,
   * classified as 'D' (declaration), 'R' (read), 'W' (write), or 'RW'.
   */
  function findOccurrences(sourceText, analysis, symbolName, symbolKind, preSplitLines) {
    if (!analysis || !symbolName || typeof sourceText !== 'string') return [];

    const targetUpper = String(symbolName).trim().toUpperCase();
    if (!targetUpper) return [];

    const kind = symbolKind === 'paragraph' ? 'paragraph' : 'variable';
    const lines = Array.isArray(preSplitLines)
      ? preSplitLines
      : sourceText.replace(/\r\n?/g, '\n').split('\n');
    const procStart = getProcedureStartLine(analysis);

    const declLines = new Set();
    const readLines = new Set();
    const writeLines = new Set();

    if (kind === 'variable') {
      const allVars = Array.isArray(analysis.variables) ? analysis.variables : [];
      for (let i = 0; i < allVars.length; i++) {
        const v = allVars[i];
        if (!v || String(v.name || '').toUpperCase() !== targetUpper) continue;
        if (v.line) declLines.add(v.line);
        if (Array.isArray(v.reads)) {
          for (let r = 0; r < v.reads.length; r++) {
            if (v.reads[r] && v.reads[r].line) readLines.add(v.reads[r].line);
          }
        }
        if (Array.isArray(v.writes)) {
          for (let w = 0; w < v.writes.length; w++) {
            if (v.writes[w] && v.writes[w].line) writeLines.add(v.writes[w].line);
          }
        }
      }
    } else {
      const p = findParagraphDecl(analysis, targetUpper);
      if (p && p.line) declLines.add(p.line);
    }

    const occurrences = [];

    for (let i = 0; i < lines.length; i++) {
      const lineNum = i + 1;
      if (kind === 'paragraph' && lineNum < procStart) continue;
      const raw = lines[i];
      if (!raw || raw.length < 8) continue;
      const ind = raw.length > 6 ? raw[6] : ' ';
      if (ind === '*' || ind === '/') continue;

      const rawCode = raw.slice(7, 72);
      if (rawCode.toUpperCase().indexOf(targetUpper) === -1) continue;

      const lineMeta = Array.isArray(analysis.lines) ? analysis.lines[i] : null;
      const info = getLineCleanedCode(raw, lineMeta);
      const cleaned = info.cleaned;
      const codeArea = info.codeArea;

      let pos = 0;
      const upperCleaned = cleaned.toUpperCase();

      while (pos < upperCleaned.length) {
        const matchIdx = upperCleaned.indexOf(targetUpper, pos);
        if (matchIdx === -1) break;

        const beforeOk = matchIdx === 0 || !isWordChar(upperCleaned[matchIdx - 1]);
        const afterIdx = matchIdx + targetUpper.length;
        const afterOk = afterIdx >= upperCleaned.length || !isWordChar(upperCleaned[afterIdx]);

        if (beforeOk && afterOk) {
          const isHostVar = matchIdx > 0 && codeArea[matchIdx - 1] === ':';
          const inProc = lineNum >= procStart;
          let occKind = 'R';

          if (kind === 'paragraph') {
            if (lineNum < procStart) {
              pos = afterIdx;
              continue;
            }
            const rest = cleaned.slice(afterIdx).trim();
            const isDef = declLines.has(lineNum) || (matchIdx < 4 && (rest === '.' || rest === ''));
            occKind = isDef ? 'D' : 'R';
          } else {
            const isDeclHere = !inProc && declLines.has(lineNum) && DATA_DECL_LEVEL_RE.test(cleaned.slice(0, matchIdx));
            if (isDeclHere) {
              occKind = 'D';
            } else if (!inProc) {
              const prefixUp = cleaned.slice(0, matchIdx).toUpperCase();
              occKind = /\bFILE\s+STATUS\s+(?:IS\s+)?$/.test(prefixUp) ? 'W' : 'R';
            } else {
              const hasR = readLines.has(lineNum);
              const hasW = writeLines.has(lineNum);
              if (hasR && hasW) {
                occKind = classifySameLineVarOccurrence(cleaned, matchIdx, info.isSql);
              } else if (hasW) {
                occKind = 'W';
              } else {
                occKind = 'R';
              }
            }
          }

          occurrences.push({
            line: lineNum,
            col: 8 + matchIdx,
            length: targetUpper.length,
            rawText: codeArea.slice(matchIdx, afterIdx),
            kind: occKind,
            isHostVar: isHostVar
          });
        }

        pos = afterIdx;
      }
    }

    return occurrences;
  }

  /**
   * Precomputes split lines and symbol occurrences once when opening the Rename dialog.
   */
  function prepareRenameContext(sourceText, analysis, symbolName, symbolKind, preSplitLines) {
    const oldName = String(symbolName || '').trim().toUpperCase();
    const kind = symbolKind === 'paragraph' ? 'paragraph' : 'variable';
    const lines = Array.isArray(preSplitLines)
      ? preSplitLines
      : String(sourceText == null ? '' : sourceText).replace(/\r\n?/g, '\n').split('\n');
    const normalizedSource = typeof sourceText === 'string' && sourceText.indexOf('\r') === -1
      ? sourceText
      : lines.join('\n');
    const occurrences = findOccurrences(normalizedSource, analysis, oldName, kind, lines);
    const occByLine = new Map();
    for (let i = 0; i < occurrences.length; i++) {
      const occ = occurrences[i];
      if (!occByLine.has(occ.line)) occByLine.set(occ.line, []);
      occByLine.get(occ.line).push(occ);
    }
    return {
      oldName: oldName,
      symbolKind: kind,
      normalizedSource: normalizedSource,
      lines: lines,
      occurrences: occurrences,
      occByLine: occByLine
    };
  }

  /**
   * Plans and validates a safe COBOL rename across the file, blocking any line that would exceed column 72.
   */
  function planRename(sourceText, analysis, symbolName, symbolKind, rawNewName, options) {
    const opts = options || {};
    const shouldBuildSource = opts.buildSource !== false;
    const oldName = String(symbolName || '').trim().toUpperCase();
    const newName = String(rawNewName == null ? '' : rawNewName).trim().toUpperCase();
    const kind = symbolKind === 'paragraph' ? 'paragraph' : 'variable';
    const errors = [];
    const warnings = [];

    if (!newName) {
      errors.push('Introduce un nuevo nombre para continuar.');
    } else if (newName === oldName) {
      errors.push('El nuevo nombre debe ser distinto al nombre actual.');
    } else {
      if (newName.length > 30) {
        errors.push('En IBM Enterprise COBOL el identificador no puede superar 30 caracteres (' + newName.length + ').');
      }
      if (!COBOL_IDENT_RE.test(newName)) {
        errors.push('Usa solo letras A-Z, dígitos 0-9 y guiones internos (sin empezar ni terminar en guion).');
      }
      if (kind === 'variable' && !/[A-Z]/.test(newName)) {
        errors.push('El nombre de una variable debe contener al menos una letra.');
      }
      if (isReservedWord(newName)) {
        errors.push('"' + newName + '" es una palabra reservada o constante figurativa de COBOL.');
      }
    }

    if (newName && newName !== oldName && analysis) {
      if (findVariableDecl(analysis, newName)) {
        errors.push('Ya existe una variable declarada con el nombre "' + newName + '".');
      }
      if (findParagraphDecl(analysis, newName)) {
        errors.push('Ya existe un párrafo declarado con el nombre "' + newName + '".');
      }
      if (Array.isArray(analysis.sections) && analysis.sections.some(function (s) { return s && s.name === newName; })) {
        errors.push('Ya existe una sección con el nombre "' + newName + '".');
      }
      if (Array.isArray(analysis.files) && analysis.files.some(function (f) { return f && f.name === newName; })) {
        errors.push('Ya existe un fichero SELECT/FD con el nombre "' + newName + '".');
      }
    }

    const ctx = (opts.context && opts.context.oldName === oldName && opts.context.symbolKind === kind)
      ? opts.context
      : null;

    let normalizedSource;
    let lines;
    let occurrences;
    let occByLine;

    if (ctx) {
      normalizedSource = ctx.normalizedSource;
      lines = ctx.lines;
      occurrences = ctx.occurrences;
      occByLine = ctx.occByLine;
    } else {
      normalizedSource = String(sourceText == null ? '' : sourceText).replace(/\r\n?/g, '\n');
      lines = normalizedSource.split('\n');
      occurrences = findOccurrences(normalizedSource, analysis, oldName, kind, lines);
      occByLine = new Map();
      for (let i = 0; i < occurrences.length; i++) {
        const occ = occurrences[i];
        if (!occByLine.has(occ.line)) occByLine.set(occ.line, []);
        occByLine.get(occ.line).push(occ);
      }
    }

    if (occurrences.length === 0) {
      errors.push('No se encontraron ocurrencias editables de "' + oldName + '" en columnas 8-72.');
    }

    const affectedLines = [];
    const overflowLines = [];
    const outLines = shouldBuildSource ? lines.slice() : null;

    occByLine.forEach(function (lineOccs, lineNum) {
      const raw = lines[lineNum - 1] || '';
      const prefix7 = raw.slice(0, 7);
      const codeArea = raw.slice(7, 72);
      const idArea = raw.slice(72);

      // Sort left-to-right for preview segments and apply replacements right-to-left
      const sorted = lineOccs.slice().sort(function (a, b) { return a.col - b.col; });
      let updatedCode = codeArea;
      for (let j = sorted.length - 1; j >= 0; j--) {
        const idx = sorted[j].col - 8;
        const len = sorted[j].length;
        updatedCode = updatedCode.slice(0, idx) + newName + updatedCode.slice(idx + len);
      }

      const trimmedCode = updatedCode.replace(/\s+$/, '');
      const newEndCol = 7 + trimmedCode.length;
      const overflows72 = newEndCol > 72;
      const overflowBy = Math.max(0, newEndCol - 72);

      let finalCode = updatedCode;
      if (!overflows72 && idArea.length > 0) {
        finalCode = trimmedCode + ' '.repeat(Math.max(0, 65 - trimmedCode.length));
      }

      const newRawLine = prefix7 + finalCode + idArea;
      if (outLines) {
        outLines[lineNum - 1] = newRawLine;
      }

      const lineInfo = {
        line: lineNum,
        oldRaw: raw,
        newRaw: newRawLine,
        prefix7: prefix7,
        codeSafe: overflows72 ? trimmedCode.slice(0, 65) : trimmedCode,
        codeOverflow: overflows72 ? trimmedCode.slice(65) : '',
        idArea: idArea,
        newEndCol: newEndCol,
        overflows72: overflows72,
        overflowBy: overflowBy,
        count: sorted.length,
        kinds: sorted.map(function (o) { return o.kind; })
      };

      affectedLines.push(lineInfo);
      if (overflows72) {
        overflowLines.push(lineInfo);
      }
    });

    affectedLines.sort(function (a, b) {
      if (a.overflows72 !== b.overflows72) return a.overflows72 ? -1 : 1;
      return a.line - b.line;
    });

    if (overflowLines.length > 0) {
      errors.push(
        'Bloqueado: ' + overflowLines.length + ' línea(s) desbordan la columna 72 (máx. col ' +
        overflowLines.reduce(function (mx, item) { return Math.max(mx, item.newEndCol); }, 72) + '). Acorta el nombre.'
      );
    }

    return {
      valid: errors.length === 0,
      errors: errors,
      warnings: warnings,
      oldName: oldName,
      newName: newName,
      symbolKind: kind,
      occurrenceCount: occurrences.length,
      affectedLines: affectedLines,
      overflowLines: overflowLines,
      newSource: (shouldBuildSource && errors.length === 0)
        ? outLines.join('\n')
        : (shouldBuildSource ? normalizedSource : null)
    };
  }

  Analyzer.Symbols = {
    resolveSymbolAt: resolveSymbolAt,
    findOccurrences: findOccurrences,
    prepareRenameContext: prepareRenameContext,
    planRename: planRename
  };
})(window.Cobolt);
