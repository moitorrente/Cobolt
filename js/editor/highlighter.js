/**
 * Cobolt — Fixed-Format 80-Column COBOL & Oracle Pro*COBOL Syntax Highlighter
 * Classic script attached to window.Cobolt.
 * Preserves 1:1 character width so <pre> aligns identically with <textarea>.
 */
(function (Cobolt) {
  'use strict';

  const escapeHtml = function (str) {
    if (Cobolt && Cobolt.Utils && Cobolt.Utils.escapeHtml) {
      return Cobolt.Utils.escapeHtml(str);
    }
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  };

  const DIVISION_PREFIXES = new Set([
    'IDENTIFICATION', 'ID', 'ENVIRONMENT', 'DATA', 'PROCEDURE',
    'CONFIGURATION', 'INPUT-OUTPUT', 'FILE', 'WORKING-STORAGE',
    'LOCAL-STORAGE', 'LINKAGE', 'SCREEN', 'REPORT', 'COMMUNICATION'
  ]);

  const STANDALONE_HEADERS = new Set([
    'DIVISION', 'SECTION', 'FILE-CONTROL', 'I-O-CONTROL'
  ]);

  const COBOL_VERBS = new Set([
    'PERFORM', 'MOVE', 'IF', 'ELSE', 'END-IF', 'EVALUATE', 'WHEN', 'OTHER',
    'END-EVALUATE', 'CALL', 'CANCEL', 'COPY', 'COMPUTE', 'ADD', 'SUBTRACT',
    'MULTIPLY', 'DIVIDE', 'REMAINDER', 'ROUNDED', 'READ', 'WRITE', 'REWRITE',
    'DELETE', 'START', 'OPEN', 'INPUT', 'OUTPUT', 'I-O', 'EXTEND', 'CLOSE',
    'STOP', 'RUN', 'GOBACK', 'EXIT', 'PROGRAM', 'PARAGRAPH', 'DISPLAY',
    'UPON', 'ACCEPT', 'SET', 'INITIALIZE', 'INSPECT', 'TALLYING', 'CONVERTING',
    'STRING', 'UNSTRING', 'DELIMITED', 'SEARCH', 'SORT', 'MERGE', 'RELEASE',
    'RETURN', 'GO', 'TO', 'UNTIL', 'VARYING', 'AFTER', 'BEFORE', 'THRU',
    'THROUGH', 'USING', 'REFERENCE', 'CONTENT', 'RETURNING', 'GIVING', 'FROM',
    'INTO', 'END-READ', 'END-WRITE', 'END-REWRITE', 'END-PERFORM', 'END-COMPUTE',
    'END-CALL', 'END-ADD', 'END-SUBTRACT', 'END-MULTIPLY', 'END-DIVIDE',
    'END-STRING', 'END-UNSTRING', 'END-SEARCH', 'END-START', 'END-DELETE',
    'END-RETURN', 'ON', 'SIZE', 'ERROR', 'AT', 'END', 'INVALID', 'NOT', 'AND',
    'OR', 'IS', 'ARE', 'THAN', 'GREATER', 'LESS', 'EQUAL', 'NUMERIC',
    'ALPHABETIC', 'POSITIVE', 'NEGATIVE', 'TRUE', 'FALSE', 'ZERO', 'ZEROS',
    'ZEROES', 'SPACE', 'SPACES', 'HIGH-VALUE', 'HIGH-VALUES', 'LOW-VALUE',
    'LOW-VALUES', 'ALL', 'WITH', 'NO', 'ADVANCING', 'CORRESPONDING', 'CORR',
    'NEXT', 'SENTENCE', 'CONTINUE', 'ALSO', 'ANY', 'OF', 'IN', 'UP', 'DOWN',
    'TEST', 'THEN', 'EXCEPTION', 'OVERFLOW', 'POINTER', 'COUNT', 'FUNCTION',
    'LENGTH', 'DATE', 'TIME', 'DAY', 'DAY-OF-WEEK'
  ]);

  const COBOL_CLAUSES = new Set([
    'PIC', 'PICTURE', 'VALUE', 'VALUES', 'USAGE', 'COMP', 'COMP-1', 'COMP-2',
    'COMP-3', 'COMP-4', 'COMP-5', 'COMPUTATIONAL', 'COMPUTATIONAL-1',
    'COMPUTATIONAL-2', 'COMPUTATIONAL-3', 'COMPUTATIONAL-4', 'COMPUTATIONAL-5',
    'BINARY', 'PACKED-DECIMAL', 'INDEX', 'OCCURS', 'TIMES', 'DEPENDING',
    'INDEXED', 'REDEFINES', 'RENAMES', 'FILLER', 'FD', 'SD', 'RD', 'SELECT',
    'ASSIGN', 'ORGANIZATION', 'SEQUENTIAL', 'RELATIVE', 'ACCESS', 'MODE',
    'DYNAMIC', 'RANDOM', 'RECORD', 'KEY', 'ALTERNATE', 'DUPLICATES', 'FILE',
    'STATUS', 'RECORDING', 'BLOCK', 'CONTAINS', 'RECORDS', 'CHARACTERS',
    'LABEL', 'STANDARD', 'OMITTED', 'REPLACING', 'BY', 'LEADING', 'TRAILING',
    'SYNC', 'SYNCHRONIZED', 'JUST', 'JUSTIFIED', 'BLANK', 'SIGN', 'SEPARATE',
    'EXTERNAL', 'GLOBAL', 'PROGRAM-ID', 'AUTHOR', 'DATE-WRITTEN',
    'DATE-COMPILED', 'INSTALLATION', 'SECURITY', 'SOURCE-COMPUTER',
    'OBJECT-COMPUTER', 'SPECIAL-NAMES', 'DECIMAL-POINT', 'OPTIONAL', 'LINAGE'
  ]);

  const SQL_KEYWORDS = new Set([
    'SELECT', 'FROM', 'WHERE', 'INTO', 'INSERT', 'UPDATE', 'DELETE', 'SET',
    'VALUES', 'DECLARE', 'CURSOR', 'FOR', 'OPEN', 'FETCH', 'CLOSE', 'COMMIT',
    'ROLLBACK', 'WORK', 'INCLUDE', 'BEGIN', 'END', 'SECTION', 'WHENEVER',
    'SQLERROR', 'SQLWARNING', 'NOT', 'FOUND', 'AND', 'OR', 'ORDER', 'BY',
    'GROUP', 'HAVING', 'JOIN', 'INNER', 'LEFT', 'RIGHT', 'OUTER', 'FULL',
    'CROSS', 'ON', 'AS', 'DISTINCT', 'COUNT', 'SUM', 'AVG', 'MIN', 'MAX',
    'NVL', 'NVL2', 'COALESCE', 'DECODE', 'CASE', 'WHEN', 'THEN', 'ELSE',
    'IS', 'NULL', 'IN', 'BETWEEN', 'LIKE', 'EXISTS', 'UNION', 'ALL', 'DESC',
    'ASC', 'CONNECT', 'IDENTIFIED', 'RELEASE', 'CURRENT', 'OF', 'LOCK',
    'TABLE', 'GOTO', 'CONTINUE', 'STOP', 'PERFORM', 'CALL', 'SQLCA', 'ORACA',
    'SYSDATE', 'DUAL', 'ROWNUM', 'PREPARE', 'EXECUTE', 'IMMEDIATE', 'USING',
    'SAVEPOINT', 'TO', 'TRUNCATE', 'MERGE', 'MATCHED', 'SQLCODE', 'SQLSTATE'
  ]);

  const renderOpts = { showWhitespace: false, showTrailing: false };

  const LEVEL_RE = /^(?:0[1-9]|[1-4][0-9]|66|77|88)$/;
  const NUMBER_RE = /^(?:[+-]?\d+(?:\.\d+)?)$/;
  const PUNCT_RE = /^[=+\-*/<>().,:;]$/;

  function wrap(cls, text) {
    if (!text) return '';
    return '<span class="' + cls + '">' + escapeHtml(text) + '</span>';
  }

  function isWordChar(ch) {
    if (!ch) return false;
    const code = ch.charCodeAt(0);
    return (
      (code >= 65 && code <= 90) ||
      (code >= 97 && code <= 122) ||
      (code >= 48 && code <= 57) ||
      ch === '-' ||
      ch === '_'
    );
  }

  function wsHtml(text) {
    return renderOpts.showWhitespace ? '<span class="tok-ws">' + text + '</span>' : text;
  }

  /**
   * Tokenizes cols 8-72 (body) preserving every single character 1:1.
   */
  function highlightBody(body, inExecSqlState) {
    let inExecSql = !!inExecSqlState;
    let afterPic = false;
    let isFirstToken = true;
    let out = '';
    let i = 0;
    const len = body.length;

    while (i < len) {
      const ch = body[i];

      // 1. Whitespace — emit verbatim
      if (ch === ' ' || ch === '\t') {
        let j = i + 1;
        while (j < len && (body[j] === ' ' || body[j] === '\t')) j++;
        out += wsHtml(body.slice(i, j));
        i = j;
        continue;
      }

      // 2. Quoted string literal ('...' or "...")
      if (ch === "'" || ch === '"') {
        const quote = ch;
        let j = i + 1;
        while (j < len) {
          if (body[j] === quote) {
            if (j + 1 < len && body[j + 1] === quote) {
              j += 2;
              continue;
            }
            j++;
            break;
          }
          j++;
        }
        out += wrap('tok-string', body.slice(i, j));
        isFirstToken = false;
        afterPic = false;
        i = j;
        continue;
      }

      // 3. Check EXEC SQL / END-EXEC boundaries
      const prevIsWord = i > 0 && isWordChar(body[i - 1]);
      if (!prevIsWord) {
        const rest = body.slice(i);
        const execMatch = /^EXEC[ \t]+SQL(?![A-Za-z0-9_-])/i.exec(rest);
        if (execMatch) {
          out += wrap('tok-exec-sql', execMatch[0]);
          inExecSql = true;
          isFirstToken = false;
          afterPic = false;
          i += execMatch[0].length;
          continue;
        }
        const endExecMatch = /^END-EXEC(?![A-Za-z0-9_-])/i.exec(rest);
        if (endExecMatch) {
          out += wrap('tok-exec-sql', endExecMatch[0]);
          inExecSql = false;
          isFirstToken = false;
          afterPic = false;
          i += endExecMatch[0].length;
          continue;
        }
      }

      // 4. Inside EXEC SQL block (Oracle Pro*COBOL)
      if (inExecSql) {
        // SQL single-line comment --
        if (ch === '-' && i + 1 < len && body[i + 1] === '-') {
          out += wrap('tok-comment', body.slice(i));
          break;
        }

        // Host variable :VAR-NAME
        if (ch === ':' && i + 1 < len && /[A-Za-z]/.test(body[i + 1])) {
          let j = i + 2;
          while (j < len && isWordChar(body[j])) j++;
          out += wrap('tok-host-var', body.slice(i, j));
          isFirstToken = false;
          i = j;
          continue;
        }

        // SQL numeric literal
        if (ch >= '0' && ch <= '9') {
          let j = i + 1;
          while (j < len && ((body[j] >= '0' && body[j] <= '9') || body[j] === '.')) {
            if (body[j] === '.' && (j + 1 >= len || body[j + 1] < '0' || body[j + 1] > '9')) break;
            j++;
          }
          if (j < len && isWordChar(body[j])) {
            while (j < len && isWordChar(body[j])) j++;
            out += escapeHtml(body.slice(i, j));
          } else {
            out += wrap('tok-number', body.slice(i, j));
          }
          isFirstToken = false;
          i = j;
          continue;
        }

        // SQL word
        if (isWordChar(ch)) {
          let j = i + 1;
          while (j < len && isWordChar(body[j])) j++;
          const word = body.slice(i, j);
          const upper = word.toUpperCase();
          if (SQL_KEYWORDS.has(upper)) {
            out += wrap('tok-sql-kw', word);
          } else {
            out += escapeHtml(word);
          }
          isFirstToken = false;
          i = j;
          continue;
        }

        // Single punctuation character
        out += PUNCT_RE.test(ch) ? wrap('tok-punct', ch) : escapeHtml(ch);
        isFirstToken = false;
        i++;
        continue;
      }

      // 5. COBOL PIC pattern immediately after PIC / PICTURE (optionally IS)
      if (afterPic) {
        // Allow optional IS keyword before the PIC string
        const isMatch = /^IS(?![A-Za-z0-9_-])/i.exec(body.slice(i));
        if (isMatch) {
          out += wrap('tok-keyword', isMatch[0]);
          i += isMatch[0].length;
          isFirstToken = false;
          continue;
        }

        let j = i;
        while (j < len && body[j] !== ' ' && body[j] !== '\t') j++;
        // Exclude trailing sentence terminator period if followed by whitespace or EOL
        if (j > i && body[j - 1] === '.' && (j === len || body[j] === ' ' || body[j] === '\t')) {
          j--;
        }
        if (j > i) {
          out += wrap('tok-pic', body.slice(i, j));
          i = j;
        } else {
          out += escapeHtml(body[i]);
          i++;
        }
        afterPic = false;
        isFirstToken = false;
        continue;
      }

      // 6. Signed or decimal numeric literal (not part of an identifier)
      if (
        (ch >= '0' && ch <= '9') ||
        ((ch === '+' || ch === '-') && i + 1 < len && body[i + 1] >= '0' && body[i + 1] <= '9')
      ) {
        let j = i + 1;
        while (j < len && body[j] >= '0' && body[j] <= '9') j++;

        // Decimal fraction like 123.45 (only if digit follows '.')
        if (j < len && body[j] === '.' && j + 1 < len && body[j + 1] >= '0' && body[j + 1] <= '9') {
          j++;
          while (j < len && body[j] >= '0' && body[j] <= '9') j++;
          const numTok = body.slice(i, j);
          out += wrap('tok-number', numTok);
          isFirstToken = false;
          i = j;
          continue;
        }

        // If followed by word char (e.g. 0000-PRINCIPAL, 1000-INICIO, 9X), treat as full COBOL word
        if (j < len && isWordChar(body[j])) {
          while (j < len && isWordChar(body[j])) j++;
          const word = body.slice(i, j);
          out += escapeHtml(word);
          isFirstToken = false;
          i = j;
          continue;
        }

        const token = body.slice(i, j);
        if (isFirstToken && LEVEL_RE.test(token)) {
          out += wrap('tok-level', token);
        } else if (NUMBER_RE.test(token)) {
          out += wrap('tok-number', token);
        } else {
          out += escapeHtml(token);
        }
        isFirstToken = false;
        i = j;
        continue;
      }

      // 7. COBOL word / identifier / keyword
      if (isWordChar(ch)) {
        let j = i + 1;
        while (j < len && isWordChar(body[j])) j++;
        const word = body.slice(i, j);
        const upper = word.toUpperCase();

        if (STANDALONE_HEADERS.has(upper)) {
          out += wrap('tok-division', word);
        } else if (
          DIVISION_PREFIXES.has(upper) &&
          /^[ \t]+(?:DIVISION|SECTION)(?![A-Za-z0-9_-])/i.test(body.slice(j))
        ) {
          out += wrap('tok-division', word);
        } else if (COBOL_CLAUSES.has(upper)) {
          out += wrap('tok-clause', word);
          if (upper === 'PIC' || upper === 'PICTURE') {
            afterPic = true;
          }
        } else if (COBOL_VERBS.has(upper)) {
          out += wrap('tok-keyword', word);
        } else {
          out += escapeHtml(word);
        }

        isFirstToken = false;
        i = j;
        continue;
      }

      // 8. Punctuation / operators
      out += PUNCT_RE.test(ch) ? wrap('tok-punct', ch) : escapeHtml(ch);
      isFirstToken = false;
      i++;
    }

    return { html: out, inExecSql: inExecSql };
  }

  /**
   * Highlights a single 80-column fixed-format COBOL line.
   * @param {string} rawLine
   * @param {boolean} [inExecSqlState=false]
   * @param {object} [lineDiagInfo] Optional { hasOverflow72 }
   * @returns {{ html: string, inExecSql: boolean }}
   */
  /**
   * Highlights a single 80-column fixed-format COBOL line (honours whitespace/trailing options).
   */
  function highlightLine(rawLine, inExecSqlState, lineDiagInfo) {
    const line = rawLine == null ? '' : String(rawLine);
    if (renderOpts.showTrailing && line.length > 0) {
      const trimmed = line.replace(/\s+$/, '');
      if (trimmed.length < line.length) {
        const res = highlightLineInner(trimmed, inExecSqlState, lineDiagInfo);
        return {
          html: res.html +
            '<span class="tok-trail' + (renderOpts.showWhitespace ? ' tok-ws' : '') + '">' +
            line.slice(trimmed.length) + '</span>',
          inExecSql: res.inExecSql
        };
      }
    }
    return highlightLineInner(line, inExecSqlState, lineDiagInfo);
  }

  function highlightLineInner(rawLine, inExecSqlState, lineDiagInfo) {
    const line = rawLine == null ? '' : String(rawLine);
    let inExecSql = !!inExecSqlState;

    if (line.length === 0) {
      return { html: '', inExecSql: inExecSql };
    }

    const seq = line.slice(0, 6);
    const ind = line.slice(6, 7);
    const body = line.slice(7, 72);
    const idArea = line.slice(72, 80);
    const overflow = line.slice(80);

    let html = '';

    // Cols 1-6: Sequence area
    if (seq.length > 0) {
      html += wrap('tok-seq', seq);
    }

    // Col 7 + Cols 8-72
    if (ind.length > 0) {
      if (ind === '*' || ind === '/') {
        html += wrap('tok-comment', ind + body);
      } else if (ind === 'D' || ind === 'd') {
        html += wrap('tok-debug', ind + body);
      } else {
        if (ind === '-') {
          html += wrap('tok-cont', ind);
        } else if (ind !== ' ') {
          html += wrap('tok-ind', ind);
        } else {
          html += ind;
        }

        if (body.length > 0) {
          const res = highlightBody(body, inExecSql);
          html += res.html;
          inExecSql = res.inExecSql;
        }
      }
    }

    // Cols 73-80: Identification area (or overflow warning if code spilled past col 72)
    if (idArea.length > 0) {
      const splitWordPast72 =
        body.length === 65 &&
        ind !== '*' &&
        ind !== '/' &&
        /\S/.test(body[64]) &&
        /\S/.test(idArea[0]);
      const warn72 = Boolean((lineDiagInfo && lineDiagInfo.hasOverflow72) || splitWordPast72);
      html += wrap(warn72 ? 'tok-overflow-warn' : 'tok-id-area', idArea);
    }

    // Cols >80: Hard overflow
    if (overflow.length > 0) {
      html += wrap('tok-overflow', overflow);
    }

    return { html: html, inExecSql: inExecSql };
  }

  function getLineDiagnostics(diagByLine, lineNumber) {
    if (!diagByLine) return null;
    if (typeof diagByLine.get === 'function') {
      return diagByLine.get(lineNumber) || null;
    }
    return diagByLine[lineNumber] || null;
  }

  function summarizeLineDiags(diags) {
    if (!diags || diags.length === 0) return null;
    let severity = '';
    let hasOverflow72 = false;
    for (let i = 0; i < diags.length; i++) {
      const d = diags[i];
      if (!d) continue;
      const sev = (d.severity || '').toLowerCase();
      if (sev === 'error') {
        severity = 'error';
      } else if (sev === 'warning' && severity !== 'error') {
        severity = 'warning';
      } else if (sev === 'info' && !severity) {
        severity = 'info';
      }
      if (
        d.hasCodePast72 ||
        (d.code && /72|OVERFLOW|COL/i.test(String(d.code))) ||
        (d.message && /columna\s*72|col(?:umna)?\s*72|73-80|excede.*72/i.test(String(d.message)))
      ) {
        hasOverflow72 = true;
      }
    }
    return { severity: severity, hasOverflow72: hasOverflow72 };
  }

  /**
   * Computes entry EXEC SQL state (0 or 1) for every line in O(N), skipping comments/literals.
   * @param {string[]} lines
   * @returns {Uint8Array}
   */
  function computeExecSqlStates(lines) {
    const len = Array.isArray(lines) ? lines.length : 0;
    const states = new Uint8Array(len);
    let inExecSql = false;

    for (let idx = 0; idx < len; idx++) {
      states[idx] = inExecSql ? 1 : 0;
      const raw = lines[idx];
      if (!raw || raw.length < 8) continue;

      const ind = raw[6];
      if (ind === '*' || ind === '/' || ind === 'D' || ind === 'd') continue;

      const body = raw.slice(7, 72);
      if (!/EXEC/i.test(body)) continue;

      const bLen = body.length;
      let i = 0;
      while (i < bLen) {
        const ch = body[i];

        if (ch === "'" || ch === '"') {
          const quote = ch;
          i++;
          while (i < bLen) {
            if (body[i] === quote) {
              if (i + 1 < bLen && body[i + 1] === quote) {
                i += 2;
                continue;
              }
              i++;
              break;
            }
            i++;
          }
          continue;
        }

        if (inExecSql && ch === '-' && i + 1 < bLen && body[i + 1] === '-') {
          break;
        }

        if ((ch === 'E' || ch === 'e') && (i === 0 || !isWordChar(body[i - 1]))) {
          const rest = body.slice(i);
          const execMatch = /^EXEC[ \t]+SQL(?![A-Za-z0-9_-])/i.exec(rest);
          if (execMatch) {
            inExecSql = true;
            i += execMatch[0].length;
            continue;
          }
          const endExecMatch = /^END-EXEC(?![A-Za-z0-9_-])/i.exec(rest);
          if (endExecMatch) {
            inExecSql = false;
            i += endExecMatch[0].length;
            continue;
          }
        }

        i++;
      }
    }

    return states;
  }

  /**
   * Highlights a slice [startIdx .. endIdx] (0-based inclusive) of pre-split COBOL lines.
   */
  function highlightLinesRange(lines, startIdx, endIdx, execSqlStates, diagByLine) {
    if (!Array.isArray(lines) || lines.length === 0) return '';
    const start = Math.max(0, startIdx | 0);
    const end = Math.min(lines.length - 1, endIdx | 0);
    if (start > end) return '';

    const chunks = new Array(end - start + 1);
    let inExecSql = execSqlStates ? Boolean(execSqlStates[start]) : false;

    for (let idx = start; idx <= end; idx++) {
      const lineNum = idx + 1;
      const diags = getLineDiagnostics(diagByLine, lineNum);
      const diagInfo = summarizeLineDiags(diags);
      const res = highlightLine(lines[idx], inExecSql, diagInfo);
      inExecSql = res.inExecSql;

      let lineClass = 'code-line';
      if (diagInfo && diagInfo.severity === 'error') {
        lineClass += ' line-has-error';
      } else if (diagInfo && diagInfo.severity === 'warning') {
        lineClass += ' line-has-warning';
      } else if (diagInfo && diagInfo.severity === 'info') {
        lineClass += ' line-has-info';
      }

      chunks[idx - start] = '<div class="' + lineClass + '">' + res.html + '</div>';
    }

    return chunks.join('');
  }

  /**
   * Highlights full COBOL source text into exact line-aligned <div class="code-line"> blocks.
   * @param {string} sourceText
   * @param {Map<number, Array>|Object|null} [diagByLine]
   * @returns {string}
   */
  function highlightSource(sourceText, diagByLine) {
    const normalized = String(sourceText == null ? '' : sourceText).replace(/\r\n?/g, '\n');
    const lines = normalized.split('\n');
    return highlightLinesRange(lines, 0, lines.length - 1, null, diagByLine);
  }

  Cobolt.Highlighter = {
    setOptions: function (opts) {
      const o = opts || {};
      renderOpts.showWhitespace = Boolean(o.showWhitespace);
      renderOpts.showTrailing = Boolean(o.showTrailing);
    },
    highlightLine: highlightLine,
    highlightLinesRange: highlightLinesRange,
    computeExecSqlStates: computeExecSqlStates,
    highlightSource: highlightSource
  };
})(window.Cobolt);
