/**
 * Cobolt — Emparejado y Salto de Bloques COBOL / Pro*COBOL
 * Detecta pares: IF/ELSE/END-IF, EVALUATE/WHEN/END-EVALUATE, PERFORM inline/END-PERFORM,
 * EXEC SQL|CICS/END-EXEC, paréntesis ( ), y terminadores explícitos END-READ/CALL/COMPUTE/...
 */
(function (Cobolt) {
  'use strict';

  const INLINE_PERFORM_VERBS = new Set([
    'UNTIL', 'VARYING', 'WITH', 'TEST', 'FOREVER',
    'MOVE', 'IF', 'EVALUATE', 'PERFORM', 'DISPLAY', 'COMPUTE', 'ADD', 'SUBTRACT',
    'MULTIPLY', 'DIVIDE', 'READ', 'WRITE', 'REWRITE', 'DELETE', 'OPEN', 'CLOSE',
    'CALL', 'EXEC', 'SET', 'STRING', 'UNSTRING', 'INSPECT', 'SEARCH',
    'INITIALIZE', 'CONTINUE', 'ACCEPT', 'EXIT', 'GO', 'STOP', 'GOBACK', 'RETURN'
  ]);

  const EXPLICIT_OPEN_VERBS = new Set([
    'READ', 'WRITE', 'REWRITE', 'DELETE', 'START', 'RETURN',
    'CALL', 'SEARCH', 'STRING', 'UNSTRING',
    'COMPUTE', 'ADD', 'SUBTRACT', 'MULTIPLY', 'DIVIDE'
  ]);

  const END_TO_OPEN = {
    'END-IF': 'IF',
    'END-EVALUATE': 'EVALUATE',
    'END-PERFORM': 'PERFORM',
    'END-EXEC': 'EXEC',
    'END-READ': 'READ',
    'END-WRITE': 'WRITE',
    'END-REWRITE': 'REWRITE',
    'END-DELETE': 'DELETE',
    'END-START': 'START',
    'END-RETURN': 'RETURN',
    'END-CALL': 'CALL',
    'END-SEARCH': 'SEARCH',
    'END-STRING': 'STRING',
    'END-UNSTRING': 'UNSTRING',
    'END-COMPUTE': 'COMPUTE',
    'END-ADD': 'ADD',
    'END-SUBTRACT': 'SUBTRACT',
    'END-MULTIPLY': 'MULTIPLY',
    'END-DIVIDE': 'DIVIDE'
  };

  function isWordCharCode(c) {
    return (
      (c >= 65 && c <= 90) ||
      (c >= 97 && c <= 122) ||
      (c >= 48 && c <= 57) ||
      c === 45 || // '-'
      c === 95    // '_'
    );
  }

  function collectParagraphNames(analysisResult) {
    const names = new Set();
    const list = analysisResult && Array.isArray(analysisResult.paragraphs) ? analysisResult.paragraphs : [];
    for (let i = 0; i < list.length; i++) {
      if (list[i] && list[i].name) {
        names.add(String(list[i].name).toUpperCase());
      }
    }
    return names;
  }

  function tokenizeLines(lines) {
    const tokens = [];
    let procDivLine = 1;
    let seenDivision = false;
    let inExecSql = false;

    for (let idx = 0; idx < lines.length; idx++) {
      const raw = lines[idx] || '';
      const lineNum = idx + 1;
      if (raw.length < 8) continue;

      const ind = raw[6];
      if (ind === '*' || ind === '/') continue;

      const body = raw.slice(7, 72);
      const bLen = body.length;
      let i = 0;

      while (i < bLen) {
        const ch = body[i];
        const code = body.charCodeAt(i);

        if (ch === ' ' || ch === '\t') {
          i++;
          continue;
        }

        // String literal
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

        // SQL comment '--' inside EXEC SQL
        if (inExecSql && ch === '-' && i + 1 < bLen && body[i + 1] === '-') {
          break;
        }

        if (ch === '(' || ch === ')') {
          tokens.push({
            type: ch === '(' ? 'LPAREN' : 'RPAREN',
            upper: ch,
            label: ch,
            line: lineNum,
            col: 8 + i,
            length: 1
          });
          i++;
          continue;
        }

        if (ch === '.') {
          // Decimal number check (e.g. 1.5)
          const nextIsDigit = i + 1 < bLen && body.charCodeAt(i + 1) >= 48 && body.charCodeAt(i + 1) <= 57;
          const prevIsDigit = i > 0 && body.charCodeAt(i - 1) >= 48 && body.charCodeAt(i - 1) <= 57;
          if (!nextIsDigit || !prevIsDigit) {
            tokens.push({
              type: 'DOT',
              upper: '.',
              label: '.',
              line: lineNum,
              col: 8 + i,
              length: 1
            });
          }
          i++;
          continue;
        }

        if (isWordCharCode(code)) {
          let j = i + 1;
          while (j < bLen && isWordCharCode(body.charCodeAt(j))) j++;
          const word = body.slice(i, j);
          const upper = word.toUpperCase();
          if (upper === 'PROCEDURE') {
            procDivLine = lineNum;
            seenDivision = true;
          } else if (upper === 'END-EXEC') {
            inExecSql = false;
          } else if (upper === 'EXEC') {
            const after = body.slice(j).trimStart().toUpperCase();
            if (/^(?:SQL|CICS|DLI)(?![A-Z0-9_-])/.test(after)) {
              inExecSql = true;
            }
          }
          tokens.push({
            type: 'WORD',
            upper: upper,
            label: upper,
            line: lineNum,
            col: 8 + i,
            length: word.length,
            isIdentStartCol: i < 4
          });
          i = j;
          continue;
        }

        i++;
      }
    }

    return {
      tokens: tokens,
      minProcLine: seenDivision ? procDivLine : 1
    };
  }

  function isInlinePerform(tokens, idx, paraNames) {
    const next = tokens[idx + 1];
    if (!next || next.type === 'DOT') return false;
    if (next.type !== 'WORD') return true;

    const u1 = next.upper;
    if (INLINE_PERFORM_VERBS.has(u1)) return true;

    const next2 = tokens[idx + 2];
    if (next2 && next2.type === 'WORD' && next2.upper === 'TIMES') {
      if (/^\d+$/.test(u1) || !paraNames.has(u1)) return true;
    }

    // If the identifier after PERFORM is known not to be a paragraph and next2 isn't THRU/THROUGH/OF/IN, still don't push blindly unless verb/times
    return false;
  }

  function makeEntry(kind, openTok, closeTok, mids, unmatched) {
    return {
      kind: kind,
      open: openTok || null,
      close: closeTok || null,
      mids: mids || [],
      unmatched: Boolean(unmatched)
    };
  }

  function buildIndex(lines, analysisResult) {
    const lineArr = Array.isArray(lines) ? lines : [];
    const scanned = tokenizeLines(lineArr);
    const tokens = scanned.tokens;
    const minProcLine = scanned.minProcLine;
    const paraNames = collectParagraphNames(analysisResult);

    const entries = [];
    const parenStack = [];
    const stmtStack = [];
    let execFrame = null;

    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];

      if (tok.type === 'LPAREN') {
        parenStack.push(tok);
        continue;
      }

      if (tok.type === 'RPAREN') {
        if (parenStack.length > 0) {
          const openParen = parenStack.pop();
          entries.push(makeEntry('PAREN', openParen, tok, [], false));
        } else {
          entries.push(makeEntry('PAREN', null, tok, [], true));
        }
        continue;
      }

      // Skip COBOL structural block parsing inside DATA/IDENTIFICATION/ENVIRONMENT divisions
      if (tok.line < minProcLine) continue;

      // Inside EXEC SQL ... END-EXEC: ignore dots & COBOL verbs until END-EXEC
      if (execFrame) {
        if (tok.type === 'WORD' && tok.upper === 'END-EXEC') {
          entries.push(makeEntry('EXEC', execFrame.open, tok, [], false));
          execFrame = null;
        }
        continue;
      }

      if (tok.type === 'DOT') {
        // Sentence-ending period terminates period-scoped statements cleanly
        stmtStack.length = 0;
        continue;
      }

      const up = tok.upper;

      if (up === 'EXEC') {
        const next = tokens[i + 1];
        if (next && next.type === 'WORD' && (next.upper === 'SQL' || next.upper === 'CICS' || next.upper === 'DLI')) {
          const openSpan = next.line === tok.line
            ? {
                line: tok.line,
                col: tok.col,
                length: (next.col + next.length) - tok.col,
                label: 'EXEC ' + next.upper,
                upper: 'EXEC'
              }
            : {
                line: tok.line,
                col: tok.col,
                length: tok.length,
                label: 'EXEC ' + next.upper,
                upper: 'EXEC'
              };
          execFrame = { open: openSpan };
          i++; // skip SQL/CICS/DLI keyword
        }
        continue;
      }

      if (up === 'IF') {
        stmtStack.push({ kind: 'IF', open: tok, mids: [], requireClose: true });
        continue;
      }

      if (up === 'ELSE') {
        for (let s = stmtStack.length - 1; s >= 0; s--) {
          if (stmtStack[s].kind === 'IF') {
            stmtStack[s].mids.push(tok);
            break;
          }
        }
        continue;
      }

      if (up === 'EVALUATE') {
        stmtStack.push({ kind: 'EVALUATE', open: tok, mids: [], requireClose: true });
        continue;
      }

      if (up === 'WHEN') {
        for (let s = stmtStack.length - 1; s >= 0; s--) {
          if (stmtStack[s].kind === 'EVALUATE') {
            stmtStack[s].mids.push(tok);
            break;
          }
        }
        continue;
      }

      if (up === 'PERFORM') {
        if (isInlinePerform(tokens, i, paraNames)) {
          stmtStack.push({ kind: 'PERFORM', open: tok, mids: [], requireClose: true });
        }
        continue;
      }

      if (EXPLICIT_OPEN_VERBS.has(up)) {
        stmtStack.push({ kind: up, open: tok, mids: [], requireClose: false });
        continue;
      }

      const expectedOpen = END_TO_OPEN[up];
      if (expectedOpen) {
        let matchIdx = -1;
        for (let s = stmtStack.length - 1; s >= 0; s--) {
          if (stmtStack[s].kind === expectedOpen) {
            matchIdx = s;
            break;
          }
        }
        if (matchIdx !== -1) {
          const frame = stmtStack[matchIdx];
          stmtStack.splice(matchIdx, stmtStack.length - matchIdx);
          entries.push(makeEntry(frame.kind, frame.open, tok, frame.mids, false));
        } else {
          entries.push(makeEntry(expectedOpen, null, tok, [], true));
        }
      }
    }

    // Remaining unclosed frames
    if (execFrame) {
      entries.push(makeEntry('EXEC', execFrame.open, null, [], true));
    }
    for (let i = 0; i < parenStack.length; i++) {
      entries.push(makeEntry('PAREN', parenStack[i], null, [], true));
    }
    for (let i = 0; i < stmtStack.length; i++) {
      if (stmtStack[i].requireClose) {
        entries.push(makeEntry(stmtStack[i].kind, stmtStack[i].open, null, stmtStack[i].mids, true));
      }
    }

    // Index every token occurrence by line for O(1) lookup at cursor
    const byLine = new Map();
    const attach = (tok, entry, role) => {
      if (!tok) return;
      if (!byLine.has(tok.line)) byLine.set(tok.line, []);
      byLine.get(tok.line).push({ tok: tok, entry: entry, role: role });
    };

    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      attach(e.open, e, 'open');
      attach(e.close, e, 'close');
      for (let m = 0; m < e.mids.length; m++) {
        attach(e.mids[m], e, 'mid');
      }
    }

    return {
      entries: entries,
      byLine: byLine
    };
  }

  function tokenContainsCol(tok, col, isParen) {
    if (!tok) return false;
    if (isParen) {
      return col === tok.col || col === tok.col + 1;
    }
    return col >= tok.col && col <= tok.col + tok.length;
  }

  function findAtCursor(index, line, col) {
    if (!index || !index.byLine) return null;
    const hits = index.byLine.get(line);
    if (!hits || hits.length === 0) return null;

    // Prefer exact word/block hits, or closest paren hit (if cursor is right on '(' or ')')
    let chosen = null;
    for (let i = 0; i < hits.length; i++) {
      const h = hits[i];
      const isParen = h.entry.kind === 'PAREN';
      if (tokenContainsCol(h.tok, col, isParen)) {
        if (!chosen || (isParen && h.tok.col === col) || (!isParen && chosen.entry.kind === 'PAREN')) {
          chosen = h;
        }
      }
    }
    if (!chosen) return null;

    const e = chosen.entry;
    let target = null;
    if (chosen.role === 'open') {
      target = e.close;
    } else if (chosen.role === 'close') {
      target = e.open;
    } else if (chosen.role === 'mid') {
      target = e.close || e.open;
    }

    return {
      kind: e.kind,
      open: e.open,
      close: e.close,
      mids: e.mids,
      currentRole: chosen.role,
      currentToken: chosen.tok,
      target: target,
      unmatched: e.unmatched
    };
  }

  Cobolt.BlockMatcher = {
    buildIndex: buildIndex,
    findAtCursor: findAtCursor
  };
})(window.Cobolt);
