/**
 * Cobolt — Fixed-Format COBOL & Oracle Pro*COBOL Lexer (Columns 1-80)
 * Classic IIFE script attached to window.Cobolt.Analyzer.Lexer.
 */
(function (Cobolt) {
  'use strict';

  const Analyzer = (Cobolt.Analyzer = Cobolt.Analyzer || {});

  const VALID_INDICATORS = new Set([' ', '*', '/', '-', 'D', 'd']);

  const PROCEDURE_VERBS = new Set([
    'ACCEPT', 'ADD', 'ALLOCATE', 'ALTER', 'CALL', 'CANCEL', 'CLOSE', 'COMPUTE',
    'CONTINUE', 'DELETE', 'DISPLAY', 'DIVIDE', 'ENTRY', 'EVALUATE', 'EXEC',
    'EXIT', 'FREE', 'GENERATE', 'GO', 'GOBACK', 'IF', 'INITIALIZE', 'INITIATE',
    'INSPECT', 'INVOKE', 'JSON', 'MERGE', 'MOVE', 'MULTIPLY', 'NEXT', 'OPEN',
    'PERFORM', 'READ', 'RELEASE', 'RETURN', 'REWRITE', 'SEARCH', 'SET', 'SORT',
    'START', 'STOP', 'STRING', 'SUBTRACT', 'SUPPRESS', 'TERMINATE', 'UNSTRING',
    'WRITE', 'XML'
  ]);

  const SCOPE_TERMINATORS = new Set([
    'END-ADD', 'END-CALL', 'END-COMPUTE', 'END-DELETE', 'END-DIVIDE',
    'END-EVALUATE', 'END-EXEC', 'END-IF', 'END-INVOKE', 'END-JSON',
    'END-MULTIPLY', 'END-PERFORM', 'END-READ', 'END-RETURN', 'END-REWRITE',
    'END-SEARCH', 'END-START', 'END-STRING', 'END-SUBTRACT', 'END-UNSTRING',
    'END-WRITE', 'END-XML'
  ]);

  const SPECIAL_REGISTERS = new Set([
    // COBOL Figurative Constants & Boolean literals
    'ZERO', 'ZEROS', 'ZEROES', 'SPACE', 'SPACES', 'HIGH-VALUE', 'HIGH-VALUES',
    'LOW-VALUE', 'LOW-VALUES', 'QUOTE', 'QUOTES', 'ALL', 'NULL', 'NULLS',
    'TRUE', 'FALSE',
    // IBM Enterprise COBOL Special Registers
    'RETURN-CODE', 'SORT-RETURN', 'SORT-CONTROL', 'SORT-CORE-SIZE',
    'SORT-FILE-SIZE', 'SORT-MESSAGE', 'SORT-MODE-SIZE', 'SHIFT-OUT', 'SHIFT-IN',
    'TALLY', 'LINAGE-COUNTER', 'WHEN-COMPILED', 'CURRENT-DATE', 'DATE', 'DAY',
    'DAY-OF-WEEK', 'TIME', 'LENGTH', 'ADDRESS', 'DEBUG-ITEM', 'DEBUG-LINE',
    'DEBUG-NAME', 'DEBUG-SUB-1', 'DEBUG-SUB-2', 'DEBUG-SUB-3', 'DEBUG-CONTENTS',
    'XML-CODE', 'XML-EVENT', 'XML-TEXT', 'XML-NTEXT', 'XML-INFORMATION',
    'XML-NAMESPACE', 'XML-NNAMESPACE', 'XML-NAMESPACE-PREFIX',
    'XML-NNAMESPACE-PREFIX', 'JSON-CODE', 'JSON-STATUS', 'JNIENVPTR',
    'SYSIN', 'SYSOUT', 'SYSIPT', 'SYSLST', 'SYSPUNCH', 'CONSOLE',
    // Oracle Pro*COBOL SQLCA / ORACA implicit structures & fields
    'SQLCA', 'SQLCAID', 'SQLCABC', 'SQLCODE', 'SQLERRM', 'SQLERRML', 'SQLERRMC',
    'SQLERRP', 'SQLERRD', 'SQLWARN', 'SQLWARN0', 'SQLWARN1', 'SQLWARN2',
    'SQLWARN3', 'SQLWARN4', 'SQLWARN5', 'SQLWARN6', 'SQLWARN7', 'SQLEXT',
    'SQLSTATE', 'ORACA', 'ORACAID', 'ORACABC', 'ORACCHF', 'ORADBGF', 'ORAHCHF',
    'ORASTXTF', 'ORASTXT', 'ORASFNM', 'ORASLNR', 'ORAHOC', 'ORAMOC', 'ORACOC',
    'ORANOR', 'ORANPR', 'ORANEX'
  ]);

  const COBOL_KEYWORDS = new Set([
    // Verbs & Scope terminators
    ...PROCEDURE_VERBS,
    ...SCOPE_TERMINATORS,
    ...SPECIAL_REGISTERS,
    // Divisions, Sections & Headers
    'IDENTIFICATION', 'ID', 'ENVIRONMENT', 'DATA', 'PROCEDURE', 'DIVISION',
    'CONFIGURATION', 'INPUT-OUTPUT', 'FILE-CONTROL', 'I-O-CONTROL', 'FILE',
    'WORKING-STORAGE', 'LOCAL-STORAGE', 'LINKAGE', 'COMMUNICATION', 'REPORT',
    'SCREEN', 'SECTION', 'PROGRAM-ID', 'AUTHOR', 'INSTALLATION', 'DATE-WRITTEN',
    'DATE-COMPILED', 'SECURITY', 'REMARKS', 'SOURCE-COMPUTER', 'OBJECT-COMPUTER',
    'SPECIAL-NAMES', 'REPOSITORY', 'DECLARATIVES', 'FD', 'SD', 'RD', 'CD',
    // Clauses & Connectors
    'ACCESS', 'ADVANCING', 'AFTER', 'ALPHABET', 'ALPHABETIC', 'ALPHABETIC-LOWER',
    'ALPHABETIC-UPPER', 'ALPHANUMERIC', 'ALPHANUMERIC-EDITED', 'ALSO', 'AND',
    'ANY', 'APPLY', 'ARE', 'AREA', 'AREAS', 'ASCENDING', 'ASSIGN', 'AT',
    'BEFORE', 'BEGINNING', 'BINARY', 'BLANK', 'BLOCK', 'BOTTOM', 'BY',
    'CHARACTER', 'CHARACTERS', 'CLASS', 'CODE', 'CODE-SET', 'COLLATING',
    'COMMA', 'COMMON', 'COMP', 'COMP-1', 'COMP-2', 'COMP-3', 'COMP-4', 'COMP-5',
    'COMPUTATIONAL', 'COMPUTATIONAL-1', 'COMPUTATIONAL-2', 'COMPUTATIONAL-3',
    'COMPUTATIONAL-4', 'COMPUTATIONAL-5', 'CONTAINS', 'CONTENT', 'CONVERTING',
    'COPY', 'CORR', 'CORRESPONDING', 'COUNT', 'CURRENCY', 'DATA', 'DBCS',
    'DEBUGGING', 'DECIMAL-POINT', 'DELIMITED', 'DELIMITER', 'DEPENDING',
    'DESCENDING', 'DISPLAY-1', 'DOWN', 'DUPLICATES', 'DYNAMIC', 'EGCS',
    'EJECT', 'ELSE', 'END', 'END-OF-PAGE', 'ENDING', 'EOP', 'EQUAL', 'EQUALS',
    'ERROR', 'EVERY', 'EXCEPTION', 'EXTEND', 'EXTERNAL', 'FILLER', 'FIRST',
    'FOOTING', 'FOR', 'FROM', 'FUNCTION', 'GIVING', 'GLOBAL', 'GREATER',
    'GROUP-USAGE', 'I-O', 'IN', 'INCLUDE', 'INDEX', 'INDEXED', 'INDICATE',
    'INITIAL', 'INPUT', 'INTO', 'INVALID', 'IS', 'JUST', 'JUSTIFIED', 'KANJI',
    'KEY', 'LABEL', 'LEADING', 'LEFT', 'LESS', 'LIMIT', 'LIMITS', 'LINAGE',
    'LINE', 'LINES', 'LOCK', 'MEMORY', 'MODE', 'MODULES', 'MORE-LABELS',
    'MULTIPLE', 'NATIONAL', 'NATIONAL-EDITED', 'NATIVE', 'NEGATIVE', 'NO',
    'NOT', 'NUMERIC', 'NUMERIC-EDITED', 'OCCURS', 'OF', 'OFF', 'OMITTED', 'ON',
    'OPTIONAL', 'OR', 'ORDER', 'ORGANIZATION', 'OTHER', 'OUTPUT', 'OVERFLOW',
    'PACKED-DECIMAL', 'PADDING', 'PAGE', 'PASSWORD', 'PIC', 'PICTURE', 'POINTER',
    'POSITION', 'POSITIVE', 'PROCEDURE-POINTER', 'PROCEDURES', 'PROCEED',
    'PROCESSING', 'PROGRAM', 'RANDOM', 'RECORD', 'RECORDING', 'RECORDS',
    'RECURSIVE', 'REDEFINES', 'REEL', 'REFERENCE', 'RELATIVE', 'REMAINDER',
    'REMOVAL', 'RENAMES', 'REPLACE', 'REPLACING', 'RERUN', 'RESERVE', 'RESET',
    'RETURNING', 'REVERSED', 'REWIND', 'RIGHT', 'ROUNDED', 'RUN', 'SAME',
    'SELECT', 'SENTENCE', 'SEPARATE', 'SEQUENCE', 'SEQUENTIAL', 'SERVICE',
    'SIGN', 'SIZE', 'SKIP1', 'SKIP2', 'SKIP3', 'SORT-MERGE', 'SQL', 'STANDARD',
    'STANDARD-1', 'STANDARD-2', 'STATUS', 'SYNC', 'SYNCHRONIZED', 'TALLYING',
    'TAPE', 'TEST', 'THAN', 'THEN', 'THROUGH', 'THRU', 'TIMES', 'TITLE', 'TO',
    'TOP', 'TRAILING', 'TYPE', 'UNIT', 'UNTIL', 'UP', 'UPON', 'USAGE', 'USE',
    'USING', 'VALUE', 'VALUES', 'VARYING', 'WHEN', 'WITH', 'WORDS', 'WRITE-ONLY',
    'YYYYDDD', 'YYYYMMDD'
  ]);

  const INTRINSIC_FUNCTIONS = new Set([
    'ABS', 'ACOS', 'ANNUITY', 'ASIN', 'ATAN', 'CHAR', 'COS', 'CURRENT-DATE',
    'DATE-OF-INTEGER', 'DATE-TO-YYYYMMDD', 'DAY-OF-INTEGER', 'DAY-TO-YYYYDDD',
    'DISPLAY-OF', 'FACTORIAL', 'INTEGER', 'INTEGER-OF-DATE', 'INTEGER-OF-DAY',
    'INTEGER-PART', 'LENGTH', 'LOG', 'LOG10', 'LOWER-CASE', 'MAX', 'MEAN',
    'MEDIAN', 'MIDRANGE', 'MIN', 'MOD', 'NATIONAL-OF', 'NUMVAL', 'NUMVAL-C',
    'ORD', 'ORD-MAX', 'ORD-MIN', 'PRESENT-VALUE', 'RANDOM', 'RANGE', 'REM',
    'REVERSE', 'SIN', 'SQRT', 'STANDARD-DEVIATION', 'SUM', 'TAN', 'TRIM',
    'UPPER-CASE', 'VARIANCE', 'WHEN-COMPILED', 'YEAR-TO-YYYY'
  ]);

  /**
   * Replaces single- and double-quoted string literals with spaces while
   * keeping exact string length so column indices remain intact.
   */
  function stripLiterals(str) {
    if (!str) return '';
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

  /**
   * Detects whether non-comment code appears to spill past column 72.
   * Avoids flagging traditional short modification tags in cols 73-80
   * separated by whitespace, while catching real overflow (>80 chars)
   * or code continuing directly across the col 72/73 boundary.
   */
  function detectCodePast72(raw, codeArea, idArea, overflow, isComment) {
    if (isComment) return false;
    if (overflow.trim().length > 0) return true;
    const trimmedId = idArea.trim();
    if (!trimmedId) return false;

    // Directly touching col 72 -> col 73 boundary (word or literal split across col 72)
    if (raw.length > 72 && raw[71] !== ' ' && raw[72] !== ' ') {
      return true;
    }

    // Check if code reaches near col 72 and idArea contains COBOL-like tokens or punctuation
    const codeEndLen = codeArea.replace(/\s+$/, '').length;
    if (codeEndLen >= 60 && /[.'"()=]|^(END-|TO\b|FROM\b|INTO\b|PIC\b|VALUE\b|EXEC\b|USING\b)/i.test(trimmedId)) {
      return true;
    }

    return false;
  }

  /**
   * Splits source code into fixed-format (1-80) line descriptors and tracks
   * EXEC SQL ... END-EXEC regions.
   */
  function lexLines(sourceText) {
    const normalized = String(sourceText == null ? '' : sourceText).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const rawLines = normalized.split('\n');
    const lines = [];
    let activeExecSql = false;

    for (let i = 0; i < rawLines.length; i++) {
      const raw = rawLines[i];
      const lineNumber = i + 1;
      const seqArea = raw.slice(0, 6);
      const indicator = raw.length > 6 ? raw[6] : ' ';
      const codeArea = raw.slice(7, 72);
      const areaA = raw.slice(7, 11);
      const areaB = raw.slice(11, 72);
      const idArea = raw.slice(72, 80);
      const overflow = raw.slice(80);

      const isComment = indicator === '*' || indicator === '/';
      const isDebug = indicator === 'D' || indicator === 'd';
      const isContinuation = indicator === '-';
      const hasInvalidIndicator = raw.length > 6 && !VALID_INDICATORS.has(indicator);
      const isBlank = !isComment && codeArea.trim().length === 0;
      const hasCodePast72 = detectCodePast72(raw, codeArea, idArea, overflow, isComment);
      const effectiveCode = hasCodePast72 ? raw.slice(7) : codeArea;

      let inExecSql = false;
      if (!isComment && !isBlank) {
        const cleanCode = stripLiterals(effectiveCode);
        const hasExecStart = /\bEXEC\s+SQL\b/i.test(cleanCode);
        const hasExecEnd = /\bEND-EXEC\b/i.test(cleanCode);

        if (activeExecSql || hasExecStart) {
          inExecSql = true;
          if (hasExecStart && !hasExecEnd) {
            activeExecSql = true;
          } else if (hasExecEnd) {
            // Check if another EXEC SQL starts after END-EXEC on the same line
            const lastEnd = cleanCode.toUpperCase().lastIndexOf('END-EXEC');
            const lastStart = cleanCode.toUpperCase().lastIndexOf('EXEC');
            activeExecSql = lastStart > lastEnd && /\bEXEC\s+SQL\b/i.test(cleanCode.slice(lastEnd + 8));
          }
        }
      } else if (activeExecSql) {
        inExecSql = true;
      }

      lines.push({
        lineNumber,
        raw,
        seqArea,
        indicator,
        codeArea,
        effectiveCode,
        areaA,
        areaB,
        idArea,
        overflow,
        isComment,
        isBlank,
        isDebug,
        isContinuation,
        inExecSql,
        hasCodePast72,
        hasInvalidIndicator
      });
    }

    return lines;
  }

  /**
   * Tokenizes COBOL code text (columns 8-72) into typed tokens with line & 1-based column.
   */
  function tokenizeCode(codeText, lineNumber, baseCol) {
    const tokens = [];
    const text = codeText || '';
    const colOffset = baseCol || 8;
    let i = 0;

    while (i < text.length) {
      const ch = text[i];

      // Skip whitespace
      if (ch === ' ' || ch === '\t') {
        i++;
        continue;
      }

      // Pseudo-text ==...== (COPY REPLACING)
      if (ch === '=' && text[i + 1] === '=') {
        const start = i;
        i += 2;
        while (i < text.length && !(text[i] === '=' && text[i + 1] === '=')) {
          i++;
        }
        if (i < text.length) i += 2;
        const val = text.slice(start, i);
        tokens.push({
          type: 'PSEUDO_TEXT',
          value: val,
          upper: val.toUpperCase(),
          line: lineNumber,
          col: colOffset + start
        });
        continue;
      }

      // String literal ('...' or "...")
      if (ch === '\'' || ch === '"') {
        const quote = ch;
        const start = i;
        i++;
        let closed = false;
        while (i < text.length) {
          if (text[i] === quote) {
            if (text[i + 1] === quote) {
              i += 2; // escaped quote
            } else {
              i++;
              closed = true;
              break;
            }
          } else {
            i++;
          }
        }
        const val = text.slice(start, i);
        tokens.push({
          type: 'STRING',
          value: val,
          upper: val.toUpperCase(),
          unclosed: !closed,
          line: lineNumber,
          col: colOffset + start
        });
        continue;
      }

      // Host variable (:VAR-NAME)
      if (ch === ':' && i + 1 < text.length && /[A-Za-z0-9_]/.test(text[i + 1])) {
        const start = i;
        i++;
        while (i < text.length && /[A-Za-z0-9_-]/.test(text[i])) {
          i++;
        }
        const val = text.slice(start, i);
        tokens.push({
          type: 'HOST_VAR',
          value: val.slice(1),
          upper: val.slice(1).toUpperCase(),
          line: lineNumber,
          col: colOffset + start
        });
        continue;
      }

      // Multi-char operators
      const two = text.slice(i, i + 2);
      if (two === '>=' || two === '<=' || two === '<>' || two === '**' || two === '!=') {
        tokens.push({
          type: 'OP',
          value: two,
          upper: two,
          line: lineNumber,
          col: colOffset + i
        });
        i += 2;
        continue;
      }

      // Period: decimal number if followed by digit, else DOT separator
      if (ch === '.') {
        if (i + 1 < text.length && /[0-9]/.test(text[i + 1])) {
          const start = i;
          i++;
          while (i < text.length && /[0-9]/.test(text[i])) i++;
          const val = text.slice(start, i);
          tokens.push({
            type: 'NUMBER',
            value: val,
            upper: val,
            line: lineNumber,
            col: colOffset + start
          });
          continue;
        }
        tokens.push({
          type: 'DOT',
          value: '.',
          upper: '.',
          line: lineNumber,
          col: colOffset + i
        });
        i++;
        continue;
      }

      // Single-char punctuation/operators
      if ('=><+-*/(),;:'.indexOf(ch) !== -1) {
        // Check signed number (+123 / -45.6) only when preceded by space/op/start and followed by digit
        if ((ch === '+' || ch === '-') && i + 1 < text.length && /[0-9]/.test(text[i + 1])) {
          const prev = tokens[tokens.length - 1];
          const canBeSignedNum = !prev || prev.type === 'OP' || prev.type === 'DOT' ||
            (prev.type === 'IDENT' && COBOL_KEYWORDS.has(prev.upper));
          if (canBeSignedNum) {
            const start = i;
            i++;
            while (i < text.length && /[0-9]/.test(text[i])) i++;
            if (text[i] === '.' && /[0-9]/.test(text[i + 1] || '')) {
              i++;
              while (i < text.length && /[0-9]/.test(text[i])) i++;
            }
            const val = text.slice(start, i);
            tokens.push({
              type: 'NUMBER',
              value: val,
              upper: val,
              line: lineNumber,
              col: colOffset + start
            });
            continue;
          }
        }
        tokens.push({
          type: 'OP',
          value: ch,
          upper: ch,
          line: lineNumber,
          col: colOffset + i
        });
        i++;
        continue;
      }

      // Identifier or Number (COBOL paragraph/variable names can begin with digits like 0000-MAIN)
      if (/[A-Za-z0-9_$#]/.test(ch)) {
        const start = i;
        while (i < text.length && /[A-Za-z0-9_$#-]/.test(text[i])) {
          i++;
        }
        if (i === start) {
          i++;
          continue;
        }
        // Check decimal point inside pure numeric literal (e.g. 123.45)
        let val = text.slice(start, i);
        if (/^[0-9]+$/.test(val) && text[i] === '.' && /[0-9]/.test(text[i + 1] || '')) {
          i++;
          while (i < text.length && /[0-9]/.test(text[i])) i++;
          val = text.slice(start, i);
          tokens.push({
            type: 'NUMBER',
            value: val,
            upper: val,
            line: lineNumber,
            col: colOffset + start
          });
          continue;
        }
        // Trim trailing hyphen only if not part of valid COBOL word
        const isNum = /^[0-9]+$/.test(val);
        tokens.push({
          type: isNum ? 'NUMBER' : 'IDENT',
          value: val,
          upper: val.toUpperCase(),
          line: lineNumber,
          col: colOffset + start
        });
        continue;
      }

      // Unknown character: skip safely
      i++;
    }

    return tokens;
  }

  /**
   * Returns true if token looks like a COBOL user-defined variable identifier
   * (not a COBOL reserved word, not a special register, not a numeric literal).
   */
  function isUserIdentifier(word) {
    if (!word) return false;
    const up = word.toUpperCase();
    if (!/[A-Z]/.test(up)) return false;
    if (COBOL_KEYWORDS.has(up)) return false;
    if (SPECIAL_REGISTERS.has(up)) return false;
    return true;
  }

  /**
   * Returns true if word is a COBOL special register, figurative constant, or Oracle SQLCA symbol.
   */
  function isSpecialSymbol(word) {
    if (!word) return false;
    return SPECIAL_REGISTERS.has(word.toUpperCase());
  }

  Analyzer.Lexer = {
    VALID_INDICATORS,
    PROCEDURE_VERBS,
    SCOPE_TERMINATORS,
    SPECIAL_REGISTERS,
    COBOL_KEYWORDS,
    INTRINSIC_FUNCTIONS,
    stripLiterals,
    lexLines,
    tokenizeCode,
    isUserIdentifier,
    isSpecialSymbol
  };
})(window.Cobolt);
