/**
 * Cobolt — Procedure Division, Control Flow, Cross-Reference & Oracle EXEC SQL Parser
 * Classic IIFE script attached to window.Cobolt.Analyzer.ProcParser.
 */
(function (Cobolt) {
  'use strict';

  const Analyzer = (Cobolt.Analyzer = Cobolt.Analyzer || {});

  const EXECUTABLE_SQL_OPS = new Set([
    'SELECT', 'INSERT', 'UPDATE', 'DELETE', 'OPEN', 'FETCH', 'CLOSE',
    'COMMIT', 'ROLLBACK', 'EXECUTE', 'CONNECT'
  ]);

  const SQL_STOP_WORDS = new Set([
    'WHERE', 'SET', 'VALUES', 'INTO', 'FROM', 'JOIN', 'INNER', 'LEFT', 'RIGHT',
    'FULL', 'OUTER', 'CROSS', 'NATURAL', 'ON', 'USING', 'GROUP', 'ORDER',
    'HAVING', 'UNION', 'INTERSECT', 'MINUS', 'EXCEPT', 'FOR', 'CONNECT',
    'START', 'FETCH', 'WITH', 'AS', 'AND', 'OR', 'NOT', 'SELECT', 'UPDATE',
    'DELETE', 'INSERT', 'END-EXEC', 'DUAL'
  ]);

  const COND_SKIP_WORDS = new Set([
    'IF', 'EVALUATE', 'WHEN', 'OTHER', 'ALSO', 'AND', 'OR', 'NOT', 'IS', 'ARE',
    'EQUAL', 'EQUALS', 'TO', 'THAN', 'GREATER', 'LESS', 'POSITIVE', 'NEGATIVE',
    'NUMERIC', 'ALPHABETIC', 'ALPHABETIC-LOWER', 'ALPHABETIC-UPPER', 'THEN',
    'UNTIL', 'WITH', 'TEST', 'BEFORE', 'AFTER', 'VARYING', 'FROM', 'BY',
    'FUNCTION', 'OF', 'IN', 'LENGTH', 'ADDRESS', 'ALL', 'ANY', 'TRUE', 'FALSE',
    'THRU', 'THROUGH', 'CLASS'
  ]);

  /**
   * Resolves a COBOL variable by name (with optional OF/IN qualifier) against variableMap.
   */
  function resolveVariable(name, qualifier, dataResult) {
    if (!name) return null;
    const up = name.toUpperCase();
    const list = dataResult.variableMap[up];
    if (!list || list.length === 0) return null;
    if (list.length === 1 || !qualifier) return list[0];
    const qUp = qualifier.toUpperCase();
    for (let i = 0; i < list.length; i++) {
      if (list[i].parentPath.indexOf(qUp) !== -1) {
        return list[i];
      }
    }
    return list[0];
  }

  /**
   * Parses SQL table names from an Oracle SQL statement body.
   */
  function extractSqlTables(sqlBody) {
    const tables = [];
    const seen = new Set();

    function addTable(rawName) {
      if (!rawName) return;
      const clean = rawName.replace(/^[("' ]+|[)"',; ]+$/g, '').toUpperCase();
      if (!clean || clean.startsWith(':') || SQL_STOP_WORDS.has(clean)) return;
      if (!/^[A-Z][A-Z0-9_$.#]*$/.test(clean)) return;
      if (!seen.has(clean)) {
        seen.add(clean);
        tables.push(clean);
      }
    }

    const stripped = Analyzer.Lexer.stripLiterals(sqlBody);

    // INSERT INTO table
    let m;
    const insertRe = /\bINSERT\s+INTO\s+([A-Z][A-Z0-9_$.#]*)/gi;
    while ((m = insertRe.exec(stripped)) !== null) addTable(m[1]);

    // UPDATE table
    const updateRe = /\bUPDATE\s+([A-Z][A-Z0-9_$.#]*)/gi;
    while ((m = updateRe.exec(stripped)) !== null) addTable(m[1]);

    // DELETE [FROM] table
    const deleteRe = /\bDELETE\s+(?:FROM\s+)?([A-Z][A-Z0-9_$.#]*)/gi;
    while ((m = deleteRe.exec(stripped)) !== null) addTable(m[1]);

    // MERGE INTO table
    const mergeRe = /\bMERGE\s+INTO\s+([A-Z][A-Z0-9_$.#]*)/gi;
    while ((m = mergeRe.exec(stripped)) !== null) addTable(m[1]);

    // JOIN table
    const joinRe = /\bJOIN\s+([A-Z][A-Z0-9_$.#]*)/gi;
    while ((m = joinRe.exec(stripped)) !== null) addTable(m[1]);

    // FROM table1 [alias], table2 [alias] ...
    const fromRe = /\bFROM\s+([\s\S]*?)(?=\b(?:WHERE|GROUP\s+BY|ORDER\s+BY|HAVING|UNION|INTERSECT|MINUS|FOR\s+UPDATE|CONNECT\s+BY|START\s+WITH|SET|VALUES|INNER\s+JOIN|LEFT\s+(?:OUTER\s+)?JOIN|RIGHT\s+(?:OUTER\s+)?JOIN|FULL\s+(?:OUTER\s+)?JOIN|CROSS\s+JOIN|JOIN)\b|\)|$)/gi;
    while ((m = fromRe.exec(stripped)) !== null) {
      const fromList = m[1].split(',');
      for (let i = 0; i < fromList.length; i++) {
        const part = fromList[i].trim();
        if (!part || part.startsWith('(')) continue;
        const firstTok = part.split(/\s+/)[0];
        addTable(firstTok);
      }
    }

    return tables;
  }

  /**
   * Extracts host variables (:VAR and optional indicator :IND) with clause roles from SQL lines.
   */
  function extractSqlHostVars(sqlLines, operation) {
    const Lexer = Analyzer.Lexer;
    const hostVars = [];

    // Collect tokens across all SQL lines with line numbers
    const toks = [];
    for (let i = 0; i < sqlLines.length; i++) {
      const item = sqlLines[i];
      // Strip -- SQL line comments before tokenizing
      const noSqlComment = item.text.replace(/--.*$/, '');
      const lineToks = Lexer.tokenizeCode(noSqlComment, item.line, 8);
      for (let t = 0; t < lineToks.length; t++) {
        toks.push(lineToks[t]);
      }
    }

    // Locate slice between EXEC SQL and END-EXEC
    let startIdx = 0;
    for (let i = 0; i < toks.length - 1; i++) {
      if (toks[i].upper === 'EXEC' && toks[i + 1].upper === 'SQL') {
        startIdx = i + 2;
        break;
      }
    }
    let endIdx = toks.length;
    for (let i = startIdx; i < toks.length; i++) {
      if (toks[i].upper === 'END-EXEC') {
        endIdx = i;
        break;
      }
    }

    let role = operation === 'FETCH' ? 'OTHER' : 'OTHER';
    let inInsertInto = false;

    for (let i = startIdx; i < endIdx; i++) {
      const tok = toks[i];

      if (tok.type === 'IDENT') {
        const up = tok.upper;
        if (up === 'INSERT') {
          inInsertInto = true;
          role = 'OTHER';
        } else if (up === 'INTO') {
          if (inInsertInto) {
            // INSERT INTO tbl (...) -> not a COBOL host-var INTO clause
            inInsertInto = false;
            role = 'OTHER';
          } else {
            role = 'INTO';
          }
        } else if (up === 'VALUES') {
          role = 'VALUES';
        } else if (up === 'SET') {
          role = 'SET';
        } else if (up === 'WHERE' || up === 'HAVING') {
          role = 'WHERE';
        } else if (up === 'FROM' || up === 'GROUP' || up === 'ORDER' || up === 'UNION') {
          role = 'OTHER';
        }
        continue;
      }

      if (tok.type === 'HOST_VAR') {
        const hvName = tok.upper;
        const hvLine = tok.line;
        let indName = null;
        let indLine = hvLine;

        // Check for optional indicator variable: `:HV :IND` or `:HV INDICATOR :IND`
        const next1 = toks[i + 1];
        const next2 = toks[i + 2];
        if (next1 && next1.type === 'HOST_VAR') {
          indName = next1.upper;
          indLine = next1.line;
          i += 1;
        } else if (next1 && next1.upper === 'INDICATOR' && next2 && next2.type === 'HOST_VAR') {
          indName = next2.upper;
          indLine = next2.line;
          i += 2;
        }

        hostVars.push({
          name: hvName,
          role: role,
          indicator: indName,
          line: hvLine
        });

        if (indName) {
          hostVars.push({
            name: indName,
            role: 'INDICATOR',
            indicator: null,
            line: indLine,
            _parentRole: role
          });
        }
      }
    }

    return hostVars;
  }

  /**
   * Parses an EXEC SQL ... END-EXEC block in Procedure Division.
   */
  function parseProcSqlBlock(sqlLines, startLine, endLine, paragraphName) {
    const raw = sqlLines.map(function (l) { return l.text; }).join('\n');
    const singleLine = sqlLines.map(function (l) { return l.text.trim(); }).join(' ');
    const bodyMatch = singleLine.match(/EXEC\s+SQL\s+([\s\S]*?)\s*END-EXEC/i);
    const body = bodyMatch ? bodyMatch[1].replace(/\s+/g, ' ').trim() : singleLine;

    let operation = 'OTHER';
    let cursorName = null;

    if (/^INCLUDE\b/i.test(body)) {
      operation = 'INCLUDE';
    } else if (/^BEGIN\s+DECLARE\s+SECTION\b/i.test(body)) {
      operation = 'BEGIN DECLARE';
    } else if (/^END\s+DECLARE\s+SECTION\b/i.test(body)) {
      operation = 'END DECLARE';
    } else if (/^DECLARE\s+([A-Z0-9_$-]+)\s+CURSOR\b/i.test(body)) {
      operation = 'DECLARE CURSOR';
      const cm = body.match(/^DECLARE\s+([A-Z0-9_$-]+)\s+CURSOR\b/i);
      cursorName = cm ? cm[1].toUpperCase() : null;
    } else if (/^OPEN\s+([A-Z0-9_$-]+)/i.test(body)) {
      operation = 'OPEN';
      const cm = body.match(/^OPEN\s+([A-Z0-9_$-]+)/i);
      cursorName = cm ? cm[1].toUpperCase() : null;
    } else if (/^FETCH\s+([A-Z0-9_$-]+)/i.test(body)) {
      operation = 'FETCH';
      const cm = body.match(/^FETCH\s+([A-Z0-9_$-]+)/i);
      cursorName = cm ? cm[1].toUpperCase() : null;
    } else if (/^CLOSE\s+([A-Z0-9_$-]+)/i.test(body)) {
      operation = 'CLOSE';
      const cm = body.match(/^CLOSE\s+([A-Z0-9_$-]+)/i);
      cursorName = cm ? cm[1].toUpperCase() : null;
    } else if (/^SELECT\b/i.test(body)) {
      operation = 'SELECT';
    } else if (/^INSERT\b/i.test(body)) {
      operation = 'INSERT';
    } else if (/^UPDATE\b/i.test(body)) {
      operation = 'UPDATE';
    } else if (/^DELETE\b/i.test(body)) {
      operation = 'DELETE';
    } else if (/^COMMIT\b/i.test(body)) {
      operation = 'COMMIT';
    } else if (/^ROLLBACK\b/i.test(body)) {
      operation = 'ROLLBACK';
    } else if (/^WHENEVER\b/i.test(body)) {
      operation = 'WHENEVER';
    } else if (/^EXECUTE\b/i.test(body)) {
      operation = 'EXECUTE';
    } else if (/^CONNECT\b/i.test(body)) {
      operation = 'CONNECT';
    }

    const tables = (operation === 'SELECT' || operation === 'INSERT' || operation === 'UPDATE' ||
                    operation === 'DELETE' || operation === 'DECLARE CURSOR')
      ? extractSqlTables(body)
      : [];

    const hostVars = (operation === 'INCLUDE' || operation === 'BEGIN DECLARE' ||
                      operation === 'END DECLARE' || operation === 'WHENEVER')
      ? []
      : extractSqlHostVars(sqlLines, operation);

    return {
      id: '',
      startLine,
      endLine,
      paragraph: paragraphName,
      operation,
      cursorName,
      tables,
      hostVars,
      checksSqlCode: false,
      needsSqlCodeCheck: EXECUTABLE_SQL_OPS.has(operation),
      raw: singleLine,
      _body: body
    };
  }

  /**
   * Main Procedure Division parser.
   */
  function parse(lines, dataResult) {
    const Lexer = Analyzer.Lexer;
    const procBounds = dataResult.divisionBounds.procedure;

    const sections = [];
    const paragraphs = [];
    const calls = [];
    const sqlBlocks = [];
    const cursors = [];
    const formatIssues = [];
    const syntaxIssues = [];
    const moveStatements = [];
    const arithStatements = [];
    const dataFlows = [];
    const dataFlowSeen = new Set();
    const undeclaredRefs = [];
    const hostVarsOutsideDeclare = [];
    const alterStatements = [];
    const gotoStatements = [];
    const missingTargets = [];
    let hasProgramTerminator = false;

    // Copy Data Division SQL blocks first
    for (let i = 0; i < dataResult.dataSqlBlocks.length; i++) {
      sqlBlocks.push(Object.assign({ id: '' }, dataResult.dataSqlBlocks[i]));
    }

    if (!procBounds) {
      for (let i = 0; i < sqlBlocks.length; i++) {
        sqlBlocks[i].id = 'sql-' + (i + 1);
      }
      return {
        sections,
        paragraphs,
        flowGraph: { nodes: [], edges: [] },
        calls,
        sqlBlocks,
        cursors,
        formatIssues,
        syntaxIssues,
        moveStatements,
        arithStatements,
        undeclaredRefs,
        hostVarsOutsideDeclare,
        alterStatements,
        gotoStatements,
        missingTargets,
        hasProgramTerminator,
        dataFlows
      };
    }

    function recordFlow(fromKind, from, toKind, to, verb, line, paragraph) {
      if (!from || !to) return;
      const fKind = String(fromKind || 'var');
      const tKind = String(toKind || 'var');
      const fName = fKind === 'literal' ? String(from).trim() : String(from).trim().toUpperCase();
      const tName = tKind === 'literal' ? String(to).trim() : String(to).trim().toUpperCase();
      const vLabel = String(verb || '').trim().toUpperCase();
      const ln = Number(line) || 0;
      const key = fKind + '|' + fName + '|' + tKind + '|' + tName + '|' + vLabel + '|' + ln;
      if (dataFlowSeen.has(key)) return;
      dataFlowSeen.add(key);
      dataFlows.push({
        fromKind: fKind,
        from: fName,
        toKind: tKind,
        to: tName,
        verb: vLabel,
        line: ln,
        paragraph: paragraph || 'PROCEDURE'
      });
    }

    const varById = Object.create(null);
    for (let i = 0; i < dataResult.variables.length; i++) {
      varById[dataResult.variables[i].id] = dataResult.variables[i];
    }

    // Helper: record a variable read or write (with optional OF/IN qualifier)
    function recordVarRef(varName, mode, line, paragraphName, context, isHostVar, qualifier, paraObj) {
      if (!varName) return null;
      const up = varName.toUpperCase();
      if (Lexer.isSpecialSymbol(up) || Lexer.COBOL_KEYWORDS.has(up)) return null;
      if (!/[A-Z]/.test(up)) return null;

      // Ignore file names when referenced directly unless they aren't files
      const v = resolveVariable(up, qualifier, dataResult);
      if (!v) {
        // Don't flag file names, section names, or paragraph names as undeclared variables
        if (dataResult.fileMap[up]) return null;
        undeclaredRefs.push({
          name: up,
          line,
          paragraph: paragraphName,
          context,
          isHostVar: !!isHostVar
        });
        return null;
      }

      const entry = {
        line,
        paragraph: paragraphName || 'PROCEDURE',
        context,
        isHostVar: !!isHostVar
      };

      if (mode === 'R' || mode === 'RW') {
        v.reads.push(entry);
        if (paraObj && paraObj.varsRead.indexOf(v.name) === -1) {
          paraObj.varsRead.push(v.name);
        }
        // If reading a level-88 condition name, also mark parent as read so parent isn't marked unused
        if (v.level === 88 && v.parentId && varById[v.parentId]) {
          varById[v.parentId].reads.push(entry);
        }
      }
      if (mode === 'W' || mode === 'RW') {
        v.writes.push(entry);
        if (paraObj && paraObj.varsWritten.indexOf(v.name) === -1) {
          paraObj.varsWritten.push(v.name);
        }
        // If setting a level-88 condition name, also mark parent as written
        if (v.level === 88 && v.parentId && varById[v.parentId]) {
          varById[v.parentId].writes.push(entry);
        }
      }
      return v;
    }

    // Recursively mark a group and its children as written (used by READ / INITIALIZE)
    function markSubtreeWritten(v, line, paragraphName, context, paraObj) {
      if (!v) return;
      const entry = {
        line,
        paragraph: paragraphName || 'PROCEDURE',
        context,
        isHostVar: false
      };
      v.writes.push(entry);
      if (paraObj && paraObj.varsWritten.indexOf(v.name) === -1) {
        paraObj.varsWritten.push(v.name);
      }
      for (let i = 0; i < v.childrenIds.length; i++) {
        const ch = varById[v.childrenIds[i]];
        if (ch && ch.level !== 88) {
          markSubtreeWritten(ch, line, paragraphName, context, paraObj);
        }
      }
    }

    // --- PASS 1: Procedure header, Sections, Paragraphs, EXEC SQL blocks & COPYs ---
    const procStartIdx = procBounds.start - 1;
    let headerEndIdx = procStartIdx;

    // Parse PROCEDURE DIVISION header (may span multiple lines until '.')
    let headerText = '';
    for (let i = procStartIdx; i < lines.length; i++) {
      const ln = lines[i];
      if (ln.isComment || ln.isBlank) continue;
      const eff = ln.effectiveCode != null ? ln.effectiveCode : ln.codeArea;
      headerText += ' ' + eff.trim();
      headerEndIdx = i;
      if (/\.\s*$/.test(Lexer.stripLiterals(eff).trim())) {
        break;
      }
    }

    // Extract PROCEDURE DIVISION USING / RETURNING params
    const usingMatch = headerText.match(/\bUSING\s+([\s\S]*?)(?:\bRETURNING\b|\.|$)/i);
    if (usingMatch) {
      const uToks = Lexer.tokenizeCode(usingMatch[1], procBounds.start, 8);
      for (let t = 0; t < uToks.length; t++) {
        if (uToks[t].type === 'IDENT' && Lexer.isUserIdentifier(uToks[t].upper)) {
          recordVarRef(uToks[t].upper, 'W', procBounds.start, 'PROCEDURE DIVISION', 'PROCEDURE USING', false, null, null);
        }
      }
    }
    const retHeaderMatch = headerText.match(/\bRETURNING\s+([A-Z0-9][A-Z0-9-]*)/i);
    if (retHeaderMatch) {
      recordVarRef(retHeaderMatch[1].toUpperCase(), 'W', procBounds.start, 'PROCEDURE DIVISION', 'PROCEDURE RETURNING', false, null, null);
    }

    // Track sections, paragraphs and per-paragraph raw code lines + SQL blocks
    let currentSection = null;
    let currentPara = null;
    const paraCodeLines = Object.create(null); // paraName -> [{ lineNumber, codeArea, areaA, areaB, isContinuation }]
    let activeSql = null;
    let activeCopyBuf = null;
    let prevLineEndedWithDot = true;

    function createParagraph(name, lineNum, secObj) {
      const para = {
        name,
        section: secObj ? secObj.name : null,
        line: lineNum,
        endLine: lineNum,
        lineCount: 1,
        isEntry: paragraphs.length === 0,
        isOrphan: false,
        hasFallThrough: false,
        fallThroughTo: null,
        incoming: [],
        outgoing: [],
        varsRead: [],
        varsWritten: [],
        sqlBlocks: [],
        calls: [],
        _endsWithTerminator: false
      };
      paragraphs.push(para);
      paraCodeLines[name] = [];
      if (secObj) {
        secObj.paragraphs.push(name);
      }
      return para;
    }

    for (let i = headerEndIdx + 1; i < lines.length; i++) {
      const ln = lines[i];
      if (ln.isComment || ln.isBlank) continue;

      const effCode = ln.effectiveCode != null ? ln.effectiveCode : ln.codeArea;
      const trimmed = effCode.trim();
      const clean = Lexer.stripLiterals(effCode);
      const startsInAreaA = ln.areaA.trim().length > 0;

      // Active COPY statement across lines
      if (activeCopyBuf) {
        activeCopyBuf.text += ' ' + trimmed;
        if (/\.\s*$/.test(clean.trim())) {
          const cObj = Analyzer.DataParser.parseCopyStatement(activeCopyBuf.text, activeCopyBuf.line);
          if (cObj) dataResult.copies.push(cObj);
          activeCopyBuf = null;
          prevLineEndedWithDot = true;
        }
        continue;
      }

      // Active or starting EXEC SQL block
      if (activeSql || /\bEXEC\s+SQL\b/i.test(clean)) {
        if (!activeSql) {
          activeSql = {
            startLine: ln.lineNumber,
            endLine: ln.lineNumber,
            paragraph: currentPara ? currentPara.name : null,
            paraObj: currentPara,
            lines: [{ line: ln.lineNumber, text: trimmed }]
          };
        } else {
          activeSql.endLine = ln.lineNumber;
          activeSql.lines.push({ line: ln.lineNumber, text: trimmed });
        }

        if (/\bEND-EXEC\b/i.test(clean)) {
          const parsedSql = parseProcSqlBlock(
            activeSql.lines,
            activeSql.startLine,
            activeSql.endLine,
            activeSql.paragraph
          );
          if (parsedSql.operation === 'INCLUDE') {
            const incM = parsedSql._body.match(/^INCLUDE\s+([A-Z0-9_$-]+)/i);
            if (incM) {
              dataResult.copies.push({
                kind: 'INCLUDE',
                name: incM[1].toUpperCase(),
                line: parsedSql.startLine,
                replacing: null,
                raw: parsedSql.raw
              });
            }
          }
          const sqlIndex = sqlBlocks.length;
          sqlBlocks.push(parsedSql);
          if (activeSql.paraObj) {
            activeSql.paraObj.sqlBlocks.push(sqlIndex);
          }
          // Check if there's trailing period after END-EXEC
          prevLineEndedWithDot = /END-EXEC\s*\.\s*$/i.test(clean.trim());
          activeSql = null;
        }
        continue;
      }

      // COPY inside Procedure Division
      if (/^COPY\b/i.test(trimmed)) {
        if (/\.\s*$/.test(clean.trim())) {
          const cObj = Analyzer.DataParser.parseCopyStatement(trimmed, ln.lineNumber);
          if (cObj) dataResult.copies.push(cObj);
          prevLineEndedWithDot = true;
        } else {
          activeCopyBuf = { text: trimmed, line: ln.lineNumber };
        }
        continue;
      }

      // Skip DECLARATIVES / END DECLARATIVES / compiler directives
      if (/^(?:DECLARATIVES|END\s+DECLARATIVES|EJECT|SKIP1|SKIP2|SKIP3|TITLE)\b/i.test(trimmed)) {
        prevLineEndedWithDot = /\.\s*$/.test(clean.trim());
        continue;
      }

      // Section header: `NAME SECTION [priority].`
      const secMatch = trimmed.match(/^([A-Z0-9][A-Z0-9-]*)\s+SECTION(?:\s+\d+)?\s*\.\s*$/i);
      if (secMatch && !Lexer.COBOL_KEYWORDS.has(secMatch[1].toUpperCase())) {
        if (!startsInAreaA) {
          const col = 12 + ln.areaB.search(/\S/);
          formatIssues.push({
            code: 'FMT003',
            line: ln.lineNumber,
            column: col,
            message: 'La sección "' + secMatch[1].toUpperCase() + ' SECTION" debería comenzar en Área A (cols 8-11).',
            hint: 'Desplaza la cabecera de sección a las columnas 8-11.'
          });
        }
        currentSection = {
          name: secMatch[1].toUpperCase(),
          line: ln.lineNumber,
          endLine: ln.lineNumber,
          paragraphs: []
        };
        sections.push(currentSection);
        currentPara = null;
        prevLineEndedWithDot = true;
        continue;
      }

      // Paragraph header check
      const paraMatch = trimmed.match(/^([A-Z0-9][A-Z0-9-]*)\s*\.(.*)$/);
      if (paraMatch) {
        const candidate = paraMatch[1].toUpperCase();
        const restAfterDot = (paraMatch[2] || '').trim();
        const isNotKeyword = !Lexer.COBOL_KEYWORDS.has(candidate) && !Lexer.SPECIAL_REGISTERS.has(candidate);
        const isNotNumeric = /[A-Z]/.test(candidate);

        if (isNotKeyword && isNotNumeric) {
          if (startsInAreaA) {
            currentPara = createParagraph(candidate, ln.lineNumber, currentSection);
            if (restAfterDot) {
              paraCodeLines[currentPara.name].push({
                lineNumber: ln.lineNumber,
                codeArea: restAfterDot,
                colBase: 8 + ln.codeArea.indexOf(restAfterDot),
                isContinuation: false
              });
            }
            prevLineEndedWithDot = restAfterDot ? /\.\s*$/.test(Lexer.stripLiterals(restAfterDot).trim()) : true;
            continue;
          } else if (prevLineEndedWithDot && !restAfterDot && !dataResult.variableMap[candidate]) {
            // Paragraph mistakenly placed in Area B
            const col = 12 + ln.areaB.search(/\S/);
            formatIssues.push({
              code: 'FMT003',
              line: ln.lineNumber,
              column: col,
              message: 'El párrafo "' + candidate + '" comienza en Área B (columna ' + col + ') en lugar de Área A (columnas 8-11).',
              hint: 'Los nombres de párrafo en formato fijo IBM COBOL deben iniciarse en las columnas 8-11.'
            });
            currentPara = createParagraph(candidate, ln.lineNumber, currentSection);
            prevLineEndedWithDot = true;
            continue;
          }
        }
      }

      // Check if a COBOL verb statement starts in Area A (cols 8-11)
      if (startsInAreaA) {
        const firstWord = trimmed.split(/[\s.(]/)[0].toUpperCase();
        if (Lexer.PROCEDURE_VERBS.has(firstWord) || Lexer.SCOPE_TERMINATORS.has(firstWord)) {
          const col = 8 + ln.areaA.search(/\S/);
          formatIssues.push({
            code: 'FMT004',
            line: ln.lineNumber,
            column: col,
            message: 'La sentencia "' + firstWord + '" comienza en Área A (columna ' + col + ') en lugar de Área B (columnas 12-72).',
            hint: 'Las sentencias ejecutables de PROCEDURE DIVISION deben comenzar a partir de la columna 12.'
          });
        }
      }

      // Ensure we have a paragraph container even if code exists before first paragraph
      if (!currentPara) {
        currentPara = createParagraph('(INICIO-PROCEDURE)', ln.lineNumber, currentSection);
      }

      paraCodeLines[currentPara.name].push({
        lineNumber: ln.lineNumber,
        codeArea: effCode,
        colBase: 8,
        isContinuation: ln.isContinuation
      });
      prevLineEndedWithDot = /\.\s*$/.test(clean.trim());
    }

    if (activeSql) {
      syntaxIssues.push({
        code: 'SYN002',
        line: activeSql.startLine,
        column: 8,
        message: 'Bloque EXEC SQL iniciado en línea ' + activeSql.startLine + ' sin cierre END-EXEC.',
        hint: 'Añade END-EXEC al final de la sentencia SQL embebida.'
      });
    }

    // Assign final IDs to sqlBlocks
    for (let i = 0; i < sqlBlocks.length; i++) {
      sqlBlocks[i].id = 'sql-' + (i + 1);
    }

    // Compute endLine and lineCount for paragraphs and sections
    for (let i = 0; i < paragraphs.length; i++) {
      const p = paragraphs[i];
      const nextBoundaryLine = i + 1 < paragraphs.length ? paragraphs[i + 1].line - 1 : lines.length;
      // Walk backward from nextBoundaryLine to find last non-blank line
      let lastNonBlank = p.line;
      for (let lnIdx = Math.min(nextBoundaryLine, lines.length) - 1; lnIdx >= p.line - 1; lnIdx--) {
        if (!lines[lnIdx].isBlank) {
          lastNonBlank = lines[lnIdx].lineNumber;
          break;
        }
      }
      p.endLine = lastNonBlank;
      p.lineCount = Math.max(1, p.endLine - p.line + 1);
    }

    for (let i = 0; i < sections.length; i++) {
      const s = sections[i];
      const nextSecLine = i + 1 < sections.length ? sections[i + 1].line - 1 : lines.length;
      let lastNonBlank = s.line;
      for (let lnIdx = Math.min(nextSecLine, lines.length) - 1; lnIdx >= s.line - 1; lnIdx--) {
        if (!lines[lnIdx].isBlank) {
          lastNonBlank = lines[lnIdx].lineNumber;
          break;
        }
      }
      s.endLine = lastNonBlank;
    }

    // Map paragraph names and section names for quick lookup
    const paraMap = Object.create(null);
    for (let i = 0; i < paragraphs.length; i++) {
      paraMap[paragraphs[i].name] = paragraphs[i];
    }
    const secMap = Object.create(null);
    for (let i = 0; i < sections.length; i++) {
      secMap[sections[i].name] = sections[i];
    }

    // --- SQLCODE Check & Cursor Lifecycle & Host Variable References ---
    let wheneverSqlErrorActive = false;
    const cursorMap = Object.create(null);

    function ensureCursor(name) {
      if (!cursorMap[name]) {
        cursorMap[name] = {
          name,
          declareLine: null,
          openLines: [],
          fetchLines: [],
          closeLines: [],
          tables: [],
          isClosed: false
        };
        cursors.push(cursorMap[name]);
      }
      return cursorMap[name];
    }

    for (let i = 0; i < sqlBlocks.length; i++) {
      const blk = sqlBlocks[i];
      const pObj = blk.paragraph ? paraMap[blk.paragraph] : null;

      // Track WHENEVER SQLERROR
      if (blk.operation === 'WHENEVER' && blk._body) {
        if (/WHENEVER\s+SQLERROR\s+CONTINUE\b/i.test(blk._body)) {
          wheneverSqlErrorActive = false;
        } else if (/WHENEVER\s+SQLERROR\b/i.test(blk._body)) {
          wheneverSqlErrorActive = true;
        }
      }

      // Track cursor lifecycle
      if (blk.cursorName) {
        const cur = ensureCursor(blk.cursorName);
        if (blk.operation === 'DECLARE CURSOR') {
          cur.declareLine = blk.startLine;
          for (let t = 0; t < blk.tables.length; t++) {
            if (cur.tables.indexOf(blk.tables[t]) === -1) cur.tables.push(blk.tables[t]);
          }
        } else if (blk.operation === 'OPEN') {
          cur.openLines.push(blk.startLine);
        } else if (blk.operation === 'FETCH') {
          cur.fetchLines.push(blk.startLine);
        } else if (blk.operation === 'CLOSE') {
          cur.closeLines.push(blk.startLine);
          cur.isClosed = true;
        }
      }

      // Record host variable reads/writes & check BEGIN DECLARE SECTION
      const sqlTablesForFlow = (blk.tables && blk.tables.length > 0) ? blk.tables : ['ORACLE'];
      for (let h = 0; h < blk.hostVars.length; h++) {
        const hv = blk.hostVars[h];
        const isWrite = hv.role === 'INTO' || (hv.role === 'INDICATOR' && (!hv._parentRole || hv._parentRole === 'INTO'));
        const v = recordVarRef(
          hv.name,
          isWrite ? 'W' : 'R',
          hv.line,
          blk.paragraph,
          'EXEC SQL ' + blk.operation + ' (' + hv.role + ')',
          true,
          null,
          pObj
        );
        if (v) {
          for (let tf = 0; tf < sqlTablesForFlow.length; tf++) {
            const tblName = sqlTablesForFlow[tf];
            if (isWrite) {
              recordFlow('sql', tblName, 'var', v.name, 'EXEC SQL ' + blk.operation, hv.line, blk.paragraph);
            } else {
              const flowVerb = hv.role === 'WHERE' ? 'EXEC SQL WHERE' : ('EXEC SQL ' + blk.operation);
              recordFlow('var', v.name, 'sql', tblName, flowVerb, hv.line, blk.paragraph);
            }
          }
        }
        if (v && !v.inDeclareSection) {
          hostVarsOutsideDeclare.push({
            name: v.name,
            line: hv.line,
            paragraph: blk.paragraph,
            sqlOperation: blk.operation
          });
        }
        // Clean internal property
        delete hv._parentRole;
      }

      // Check SQLCODE verification after executable SQL blocks
      if (blk.needsSqlCodeCheck) {
        if (wheneverSqlErrorActive) {
          blk.checksSqlCode = true;
        } else if (pObj) {
          // Determine line window: after blk.endLine up to next executable SQL block in same paragraph or pObj.endLine
          let windowEnd = pObj.endLine;
          for (let j = i + 1; j < sqlBlocks.length; j++) {
            if (sqlBlocks[j].startLine > pObj.endLine) break;
            if (sqlBlocks[j].paragraph === blk.paragraph && sqlBlocks[j].needsSqlCodeCheck) {
              windowEnd = sqlBlocks[j].startLine - 1;
              break;
            }
          }
          let foundCheck = false;
          for (let lnNum = blk.endLine + 1; lnNum <= windowEnd && lnNum <= lines.length; lnNum++) {
            const ln = lines[lnNum - 1];
            if (!ln || ln.isComment || ln.isBlank || ln.inExecSql) continue;
            const cleanCode = Lexer.stripLiterals(ln.codeArea);
            if (/\b(?:SQLCODE|SQLSTATE)\b/i.test(cleanCode)) {
              foundCheck = true;
              break;
            }
          }
          blk.checksSqlCode = foundCheck;
        }
      }

      delete blk._body;
    }

    // --- PASS 2: Statement Parsing within Each Paragraph ---

    /**
     * Reads a COBOL variable operand starting at tokens[idx], consuming optional
     * `(subscript)` / `(start:len)` and `OF/IN qualifier` and recording reads on subscripts.
     * Returns `{ name, qualifier, nextIdx, token }`.
     */
    function consumeOperand(toks, idx, paraObj, context) {
      const tok = toks[idx];
      if (!tok) return { name: null, qualifier: null, nextIdx: idx, token: null };
      if (tok.type !== 'IDENT') {
        return { name: null, qualifier: null, nextIdx: idx + 1, token: tok };
      }

      let name = tok.upper;
      let qualifier = null;
      let cur = idx + 1;

      // Handle FUNCTION INTRINSIC-NAME(...)
      if (name === 'FUNCTION' && toks[cur] && toks[cur].type === 'IDENT') {
        cur++;
        if (toks[cur] && toks[cur].value === '(') {
          let depth = 1;
          cur++;
          while (cur < toks.length && depth > 0) {
            if (toks[cur].value === '(') depth++;
            else if (toks[cur].value === ')') depth--;
            else if (toks[cur].type === 'IDENT' && Lexer.isUserIdentifier(toks[cur].upper)) {
              recordVarRef(toks[cur].upper, 'R', toks[cur].line, paraObj.name, context, false, null, paraObj);
            }
            cur++;
          }
        }
        return { name: null, qualifier: null, nextIdx: cur, token: tok };
      }

      // Optional OF / IN qualifier chain
      while (cur + 1 < toks.length && (toks[cur].upper === 'OF' || toks[cur].upper === 'IN') && toks[cur + 1].type === 'IDENT') {
        qualifier = toks[cur + 1].upper;
        cur += 2;
      }

      // Optional subscript / reference modification (...)
      while (cur < toks.length && toks[cur].value === '(') {
        let depth = 1;
        cur++;
        while (cur < toks.length && depth > 0) {
          if (toks[cur].value === '(') depth++;
          else if (toks[cur].value === ')') depth--;
          else if (toks[cur].type === 'IDENT' && Lexer.isUserIdentifier(toks[cur].upper)) {
            recordVarRef(toks[cur].upper, 'R', toks[cur].line, paraObj.name, context + ' (índice)', false, null, paraObj);
          }
          cur++;
        }
      }

      return { name, qualifier, nextIdx: cur, token: tok };
    }

    /**
     * Records reads for all user identifiers inside a condition or expression token slice.
     */
    function scanExpressionReads(toks, startIdx, endIdx, paraObj, context) {
      const readNames = [];
      let i = startIdx;
      while (i < endIdx) {
        const t = toks[i];
        if (t.type === 'IDENT') {
          if (COND_SKIP_WORDS.has(t.upper) || Lexer.isSpecialSymbol(t.upper) || Lexer.COBOL_KEYWORDS.has(t.upper)) {
            if (t.upper === 'FUNCTION' && i + 1 < endIdx) {
              i += 2; // skip FUNCTION + intrinsic name
              continue;
            }
            i++;
            continue;
          }
          const op = consumeOperand(toks, i, paraObj, context);
          if (op.name) {
            const resolved = recordVarRef(op.name, 'R', t.line, paraObj.name, context, false, op.qualifier, paraObj);
            const rName = resolved ? resolved.name : op.name.toUpperCase();
            if (readNames.indexOf(rName) === -1) readNames.push(rName);
          }
          i = op.nextIdx;
        } else {
          i++;
        }
      }
      return readNames;
    }

    /**
     * Checks whether a token at index `i` starts a new COBOL statement inside a paragraph.
     */
    function isStatementBoundaryVerb(toks, i, currentVerb) {
      const tok = toks[i];
      if (!tok || tok.type !== 'IDENT') return false;
      const up = tok.upper;
      if (!Lexer.PROCEDURE_VERBS.has(up)) return false;

      const prev = i > 0 ? toks[i - 1] : null;
      const prevUp = prev ? prev.upper : '';

      // Avoid false splits on keywords inside clauses
      if (up === 'DELETE' && (prevUp === 'ON' || prevUp === 'NO')) return false;
      if (up === 'SET' && prevUp === 'CODE') return false;
      if (up === 'STRING' && prevUp === 'CHARACTER') return false;
      if (up === 'OPEN' && prevUp === 'NOT') return false;
      if (up === 'EXIT' && prevUp === 'AT') return false;
      if (up === 'RELEASE' && prevUp === 'ON') return false;
      if (up === 'CALL' && prevUp === 'ON') return false;
      if (up === 'DISPLAY' && (prevUp === 'USAGE' || prevUp === 'IS')) return false;
      if (up === 'START' && prevUp === 'WITH') return false;
      if (up === 'NEXT' && currentVerb === 'READ') return false;
      if (up === 'NEXT' && (prevUp === 'READ' || prevUp === 'RETURN')) return false;
      if (up === 'RETURN' && prevUp === 'SORT') return false;
      if (up === 'ADD' || up === 'SUBTRACT' || up === 'MULTIPLY' || up === 'DIVIDE' || up === 'COMPUTE' ||
          up === 'MOVE' || up === 'PERFORM' || up === 'IF' || up === 'EVALUATE' || up === 'CALL' ||
          up === 'OPEN' || up === 'CLOSE' || up === 'READ' || up === 'WRITE' || up === 'REWRITE' ||
          up === 'SET' || up === 'INITIALIZE' || up === 'ACCEPT' || up === 'DISPLAY' || up === 'GO' ||
          up === 'GOBACK' || up === 'STOP' || up === 'CONTINUE' || up === 'STRING' || up === 'UNSTRING' ||
          up === 'INSPECT' || up === 'SEARCH' || up === 'ALTER' || up === 'EXIT' || up === 'CANCEL' ||
          up === 'SORT' || up === 'MERGE' || up === 'DELETE' || up === 'START' || up === 'NEXT') {
        return true;
      }
      return true;
    }

    for (let pIdx = 0; pIdx < paragraphs.length; pIdx++) {
      const para = paragraphs[pIdx];
      const rawLines = paraCodeLines[para.name] || [];

      // Tokenize paragraph lines
      const allToks = [];
      for (let i = 0; i < rawLines.length; i++) {
        const rl = rawLines[i];
        const lineToks = Lexer.tokenizeCode(rl.codeArea, rl.lineNumber, rl.colBase || 8);
        for (let t = 0; t < lineToks.length; t++) {
          if (lineToks[t].type === 'STRING' && lineToks[t].unclosed) {
            const nextRl = rawLines[i + 1];
            if (!nextRl || !nextRl.isContinuation) {
              syntaxIssues.push({
                code: 'SYN003',
                line: lineToks[t].line,
                column: lineToks[t].col,
                message: 'Literal de cadena sin cerrar en la línea ' + lineToks[t].line + '.',
                hint: 'Añade la comilla de cierre correspondiente antes de la columna 72.'
              });
            }
          }
          allToks.push(lineToks[t]);
        }
      }

      // Split into statements & track scope stack
      const scopeStack = []; // [{ kind: 'IF'|'EVALUATE'|'PERFORM', line }]
      let lastArithStmt = null;
      let lastTopLevelVerb = null;

      // Build list of statement chunks (each chunk is a token slice)
      const chunks = [];
      let curChunk = [];
      let curVerb = null;

      function pushChunk() {
        if (curChunk.length > 0) {
          chunks.push(curChunk);
          curChunk = [];
          curVerb = null;
        }
      }

      for (let i = 0; i < allToks.length; i++) {
        const tok = allToks[i];
        const up = tok.upper;

        if (tok.type === 'DOT') {
          pushChunk();
          chunks.push([tok]); // keep DOT marker for sentence boundary
          continue;
        }

        if (tok.type === 'IDENT' && Lexer.SCOPE_TERMINATORS.has(up)) {
          pushChunk();
          chunks.push([tok]);
          continue;
        }

        if (tok.type === 'IDENT' && (up === 'ELSE' || up === 'WHEN')) {
          pushChunk();
          curChunk.push(tok);
          curVerb = up;
          continue;
        }

        // Clause separators that introduce embedded imperative statements:
        // [NOT] AT END, [NOT] ON SIZE ERROR, [NOT] ON OVERFLOW, [NOT] INVALID KEY, [NOT] ON EXCEPTION, [NOT] AT EOP
        if (tok.type === 'IDENT') {
          const next1 = allToks[i + 1] ? allToks[i + 1].upper : '';
          const next2 = allToks[i + 2] ? allToks[i + 2].upper : '';
          const next3 = allToks[i + 3] ? allToks[i + 3].upper : '';

          // NOT ON SIZE ERROR / ON SIZE ERROR
          if (up === 'NOT' && next1 === 'ON' && next2 === 'SIZE' && next3 === 'ERROR') {
            pushChunk();
            chunks.push([{ type: 'CLAUSE', upper: 'NOT-ON-SIZE-ERROR', line: tok.line }]);
            i += 3;
            continue;
          }
          if (up === 'ON' && next1 === 'SIZE' && next2 === 'ERROR') {
            pushChunk();
            chunks.push([{ type: 'CLAUSE', upper: 'ON-SIZE-ERROR', line: tok.line }]);
            i += 2;
            continue;
          }
          if (up === 'NOT' && next1 === 'SIZE' && next2 === 'ERROR') {
            pushChunk();
            chunks.push([{ type: 'CLAUSE', upper: 'NOT-ON-SIZE-ERROR', line: tok.line }]);
            i += 2;
            continue;
          }
          if (up === 'SIZE' && next1 === 'ERROR' && (!allToks[i - 1] || allToks[i - 1].upper !== 'ON')) {
            pushChunk();
            chunks.push([{ type: 'CLAUSE', upper: 'ON-SIZE-ERROR', line: tok.line }]);
            i += 1;
            continue;
          }

          // [NOT] AT END / [NOT] INVALID KEY / [NOT] ON OVERFLOW / [NOT] ON EXCEPTION
          if (up === 'NOT' && next1 === 'AT' && (next2 === 'END' || next2 === 'EOP' || next2 === 'END-OF-PAGE')) {
            pushChunk();
            i += 2;
            continue;
          }
          if (up === 'AT' && (next1 === 'END' || next1 === 'EOP' || next1 === 'END-OF-PAGE')) {
            pushChunk();
            i += 1;
            continue;
          }
          if (up === 'NOT' && next1 === 'INVALID' && next2 === 'KEY') {
            pushChunk();
            i += 2;
            continue;
          }
          if (up === 'INVALID' && next1 === 'KEY') {
            pushChunk();
            i += 1;
            continue;
          }
          if (up === 'NOT' && next1 === 'ON' && (next2 === 'OVERFLOW' || next2 === 'EXCEPTION')) {
            pushChunk();
            i += 2;
            continue;
          }
          if (up === 'ON' && (next1 === 'OVERFLOW' || next1 === 'EXCEPTION')) {
            pushChunk();
            i += 1;
            continue;
          }
        }

        if (curChunk.length > 0 && isStatementBoundaryVerb(allToks, i, curVerb)) {
          pushChunk();
        }

        if (curChunk.length === 0 && tok.type === 'IDENT') {
          curVerb = up;
        }
        curChunk.push(tok);
      }
      pushChunk();

      // Analyze each statement chunk
      for (let c = 0; c < chunks.length; c++) {
        const stmt = chunks[c];
        const first = stmt[0];
        if (!first) continue;

        // Sentence terminator DOT
        if (first.type === 'DOT') {
          // Period closes IF / EVALUATE scopes; warn if inline PERFORM is unclosed
          for (let s = scopeStack.length - 1; s >= 0; s--) {
            if (scopeStack[s].kind === 'PERFORM') {
              syntaxIssues.push({
                code: 'SYN005',
                line: scopeStack[s].line,
                column: 12,
                message: 'PERFORM en línea iniciado en línea ' + scopeStack[s].line + ' cerrado por punto sin END-PERFORM.',
                hint: 'Añade END-PERFORM antes del punto final de la sentencia.'
              });
            }
          }
          scopeStack.length = 0;
          lastArithStmt = null;
          continue;
        }

        // Clause markers
        if (first.type === 'CLAUSE') {
          if ((first.upper === 'ON-SIZE-ERROR' || first.upper === 'NOT-ON-SIZE-ERROR') && lastArithStmt) {
            lastArithStmt.hasOnSizeError = true;
          }
          continue;
        }

        const verb = first.upper;
        const lineNum = first.line;
        const isConditional = scopeStack.some(function (sc) {
          return sc.kind === 'IF' || sc.kind === 'EVALUATE';
        });

        // Scope terminators
        if (Lexer.SCOPE_TERMINATORS.has(verb)) {
          if (verb === 'END-IF' || verb === 'END-EVALUATE' || verb === 'END-PERFORM') {
            const expected = verb.slice(4); // IF | EVALUATE | PERFORM
            let foundIdx = -1;
            for (let s = scopeStack.length - 1; s >= 0; s--) {
              if (scopeStack[s].kind === expected) {
                foundIdx = s;
                break;
              }
            }
            if (foundIdx !== -1) {
              scopeStack.splice(foundIdx);
            } else {
              syntaxIssues.push({
                code: 'SYN004',
                line: lineNum,
                column: first.col,
                message: 'Delimitador "' + verb + '" sin sentencia "' + expected + '" abierta correspondiente.',
                hint: 'Revisa el emparejamiento de bloques ' + expected + ' ... ' + verb + '.'
              });
            }
          } else if (verb === 'END-COMPUTE' || verb === 'END-DIVIDE' || verb === 'END-MULTIPLY' ||
                     verb === 'END-ADD' || verb === 'END-SUBTRACT') {
            lastArithStmt = null;
          }
          continue;
        }

        if (verb === 'ELSE') {
          continue;
        }

        if (verb === 'IF') {
          scopeStack.push({ kind: 'IF', line: lineNum });
          scanExpressionReads(stmt, 1, stmt.length, para, 'IF');
          continue;
        }

        if (verb === 'EVALUATE') {
          scopeStack.push({ kind: 'EVALUATE', line: lineNum });
          scanExpressionReads(stmt, 1, stmt.length, para, 'EVALUATE');
          continue;
        }

        if (verb === 'WHEN') {
          scanExpressionReads(stmt, 1, stmt.length, para, 'WHEN');
          continue;
        }

        // STOP RUN / GOBACK / EXIT PROGRAM
        if (verb === 'STOP' && stmt[1] && stmt[1].upper === 'RUN') {
          hasProgramTerminator = true;
          if (!isConditional) {
            para._endsWithTerminator = true;
            lastTopLevelVerb = 'STOP';
          }
          continue;
        }
        if (verb === 'GOBACK') {
          hasProgramTerminator = true;
          if (!isConditional) {
            para._endsWithTerminator = true;
            lastTopLevelVerb = 'GOBACK';
          }
          continue;
        }
        if (verb === 'EXIT' && stmt[1] && stmt[1].upper === 'PROGRAM') {
          hasProgramTerminator = true;
          if (!isConditional) {
            para._endsWithTerminator = true;
            lastTopLevelVerb = 'EXIT-PROGRAM';
          }
          continue;
        }

        // PERFORM
        if (verb === 'PERFORM') {
          const t1 = stmt[1];
          const t2 = stmt[2];

          const isInline = !t1 ||
            t1.type === 'NUMBER' ||
            t1.upper === 'UNTIL' ||
            t1.upper === 'VARYING' ||
            t1.upper === 'WITH' ||
            t1.upper === 'TEST' ||
            (t2 && t2.upper === 'TIMES' && t1.type === 'IDENT' && !paraMap[t1.upper] && !secMap[t1.upper] && !!dataResult.variableMap[t1.upper]);

          if (isInline) {
            scopeStack.push({ kind: 'PERFORM', line: lineNum });
            // Scan condition / VARYING / TIMES variables
            parsePerformClauses(stmt, 1, para);
          } else if (t1 && t1.type === 'IDENT' && !Lexer.COBOL_KEYWORDS.has(t1.upper)) {
            const target = t1.upper;
            let thru = null;
            let clauseStart = 2;
            if (stmt[2] && (stmt[2].upper === 'THRU' || stmt[2].upper === 'THROUGH') && stmt[3] && stmt[3].type === 'IDENT') {
              thru = stmt[3].upper;
              clauseStart = 4;
            }
            para.outgoing.push({
              to: target,
              thru: thru,
              type: thru ? 'PERFORM THRU' : 'PERFORM',
              line: lineNum
            });
            parsePerformClauses(stmt, clauseStart, para);
          }
          continue;
        }

        // GO [TO]
        if (verb === 'GO') {
          let idx = (stmt[1] && stmt[1].upper === 'TO') ? 2 : 1;
          const targets = [];
          let depIdx = -1;
          for (let k = idx; k < stmt.length; k++) {
            if (stmt[k].upper === 'DEPENDING') {
              depIdx = k;
              break;
            }
            if (stmt[k].type === 'IDENT' && !Lexer.COBOL_KEYWORDS.has(stmt[k].upper)) {
              targets.push(stmt[k].upper);
            }
          }
          if (depIdx !== -1) {
            scanExpressionReads(stmt, depIdx + 1, stmt.length, para, 'GO TO DEPENDING');
          }
          for (let t = 0; t < targets.length; t++) {
            para.outgoing.push({
              to: targets[t],
              thru: null,
              type: 'GO TO',
              line: lineNum
            });
          }
          gotoStatements.push({
            targets,
            line: lineNum,
            paragraph: para.name
          });
          if (!isConditional && depIdx === -1 && targets.length === 1) {
            para._endsWithTerminator = true;
            lastTopLevelVerb = 'GO';
          }
          continue;
        }

        // ALTER
        if (verb === 'ALTER') {
          alterStatements.push({ line: lineNum, paragraph: para.name });
          continue;
        }

        // CALL
        if (verb === 'CALL') {
          const targetTok = stmt[1];
          if (targetTok) {
            let targetName = '';
            let isDynamic = false;
            if (targetTok.type === 'STRING') {
              targetName = targetTok.value.slice(1, -1).trim();
              isDynamic = false;
            } else if (targetTok.type === 'IDENT') {
              targetName = targetTok.upper;
              isDynamic = true;
              recordVarRef(targetName, 'R', targetTok.line, para.name, 'CALL dinámico', false, null, para);
            }

            const usingArgs = [];
            let returningVar = null;
            let mode = 'NONE'; // 'USING' | 'RETURNING'
            let passBy = 'REFERENCE';

            for (let k = 2; k < stmt.length; k++) {
              const tk = stmt[k];
              if (tk.type !== 'IDENT') continue;
              const up = tk.upper;
              if (up === 'USING') {
                mode = 'USING';
                passBy = 'REFERENCE';
                continue;
              }
              if (up === 'RETURNING' || up === 'GIVING') {
                mode = 'RETURNING';
                continue;
              }
              if (up === 'BY') continue;
              if (up === 'REFERENCE' || up === 'CONTENT' || up === 'VALUE') {
                passBy = up;
                continue;
              }
              if (up === 'ADDRESS' || up === 'LENGTH' || up === 'OF' || up === 'OMITTED') continue;

              if (mode === 'USING' && Lexer.isUserIdentifier(up)) {
                const op = consumeOperand(stmt, k, para, 'CALL USING');
                if (op.name) {
                  usingArgs.push(op.name);
                  // BY REFERENCE may both read and modify parameter; BY CONTENT/VALUE is read-only
                  const rwMode = (passBy === 'CONTENT' || passBy === 'VALUE') ? 'R' : 'RW';
                  const cv = recordVarRef(op.name, rwMode, tk.line, para.name, 'CALL ' + targetName + ' USING', false, op.qualifier, para);
                  const argName = cv ? cv.name : op.name.toUpperCase();
                  recordFlow('var', argName, 'call', targetName, 'CALL USING', tk.line, para.name);
                  if (rwMode === 'RW') {
                    recordFlow('call', targetName, 'var', argName, 'CALL BY REF', tk.line, para.name);
                  }
                }
                k = op.nextIdx - 1;
              } else if (mode === 'RETURNING' && Lexer.isUserIdentifier(up)) {
                const op = consumeOperand(stmt, k, para, 'CALL RETURNING');
                if (op.name) {
                  returningVar = op.name;
                  const rv = recordVarRef(op.name, 'W', tk.line, para.name, 'CALL ' + targetName + ' RETURNING', false, op.qualifier, para);
                  recordFlow('call', targetName, 'var', rv ? rv.name : op.name.toUpperCase(), 'CALL RETURNING', tk.line, para.name);
                }
                k = op.nextIdx - 1;
              }
            }

            const callIndex = calls.length;
            calls.push({
              target: targetName,
              isDynamic,
              using: usingArgs,
              returning: returningVar,
              line: lineNum,
              paragraph: para.name
            });
            para.calls.push(callIndex);
          }
          continue;
        }

        // MOVE [CORR|CORRESPONDING] src TO dst1 dst2 ...
        if (verb === 'MOVE') {
          let idx = 1;
          let isCorr = false;
          if (stmt[idx] && (stmt[idx].upper === 'CORR' || stmt[idx].upper === 'CORRESPONDING')) {
            isCorr = true;
            idx++;
          }
          // Skip ALL before literal
          if (stmt[idx] && stmt[idx].upper === 'ALL') idx++;

          // Find TO keyword
          let toIdx = -1;
          for (let k = idx; k < stmt.length; k++) {
            if (stmt[k].type === 'IDENT' && stmt[k].upper === 'TO') {
              toIdx = k;
              break;
            }
          }

          let srcVar = null;
          if (toIdx > idx) {
            const srcOp = consumeOperand(stmt, idx, para, 'MOVE origen');
            if (srcOp.name) {
              srcVar = recordVarRef(srcOp.name, 'R', stmt[idx].line, para.name, 'MOVE origen', false, srcOp.qualifier, para);
            }
            // Scan any extra tokens before TO (e.g. LENGTH OF var)
            if (srcOp.nextIdx < toIdx) {
              scanExpressionReads(stmt, srcOp.nextIdx, toIdx, para, 'MOVE origen');
            }

            const dstVars = [];
            let k = toIdx + 1;
            while (k < stmt.length) {
              const tk = stmt[k];
              if (tk.type === 'IDENT' && Lexer.isUserIdentifier(tk.upper)) {
                const dstOp = consumeOperand(stmt, k, para, 'MOVE destino');
                if (dstOp.name) {
                  const dv = recordVarRef(dstOp.name, 'W', tk.line, para.name, 'MOVE destino', false, dstOp.qualifier, para);
                  if (dv) dstVars.push(dv);
                }
                k = dstOp.nextIdx;
              } else {
                k++;
              }
            }

            if (srcVar && dstVars.length > 0 && !isCorr) {
              moveStatements.push({
                srcVar,
                dstVars,
                line: lineNum,
                paragraph: para.name
              });
            }

            // Record Data Lineage for MOVE
            const literalLabel = (!srcVar && stmt[idx]) ? stmt[idx].value : null;
            for (let d = 0; d < dstVars.length; d++) {
              if (srcVar) {
                recordFlow('var', srcVar.name, 'var', dstVars[d].name, 'MOVE', lineNum, para.name);
              } else if (literalLabel) {
                recordFlow('literal', literalLabel, 'var', dstVars[d].name, 'MOVE', lineNum, para.name);
              }
            }
          }
          continue;
        }

        // COMPUTE dst [ROUNDED] ... = expr
        if (verb === 'COMPUTE') {
          let eqIdx = -1;
          for (let k = 1; k < stmt.length; k++) {
            if (stmt[k].value === '=') {
              eqIdx = k;
              break;
            }
          }
          let hasMulOrDiv = false;
          if (eqIdx !== -1) {
            const dstNames = [];
            let k = 1;
            while (k < eqIdx) {
              const tk = stmt[k];
              if (tk.type === 'IDENT' && tk.upper !== 'ROUNDED' && Lexer.isUserIdentifier(tk.upper)) {
                const op = consumeOperand(stmt, k, para, 'COMPUTE destino');
                if (op.name) {
                  const dv = recordVarRef(op.name, 'W', tk.line, para.name, 'COMPUTE destino', false, op.qualifier, para);
                  if (dv) dstNames.push(dv.name);
                }
                k = op.nextIdx;
              } else {
                k++;
              }
            }
            for (let m = eqIdx + 1; m < stmt.length; m++) {
              if (stmt[m].value === '*' || stmt[m].value === '/' || stmt[m].value === '**') {
                hasMulOrDiv = true;
              }
            }
            const srcNames = scanExpressionReads(stmt, eqIdx + 1, stmt.length, para, 'COMPUTE expresión');
            for (let d = 0; d < dstNames.length; d++) {
              if (srcNames.length > 0) {
                for (let s = 0; s < srcNames.length; s++) {
                  recordFlow('var', srcNames[s], 'var', dstNames[d], 'COMPUTE', lineNum, para.name);
                }
              } else {
                recordFlow('literal', 'EXPR', 'var', dstNames[d], 'COMPUTE', lineNum, para.name);
              }
            }
          }
          const arithEntry = {
            verb: 'COMPUTE',
            hasMulOrDiv,
            hasOnSizeError: false,
            line: lineNum,
            paragraph: para.name
          };
          arithStatements.push(arithEntry);
          lastArithStmt = arithEntry;
          continue;
        }

        // ADD
        if (verb === 'ADD') {
          parseArithmeticStmt(stmt, 'ADD', para, lineNum);
          continue;
        }

        // SUBTRACT
        if (verb === 'SUBTRACT') {
          parseArithmeticStmt(stmt, 'SUBTRACT', para, lineNum);
          continue;
        }

        // MULTIPLY
        if (verb === 'MULTIPLY') {
          parseArithmeticStmt(stmt, 'MULTIPLY', para, lineNum);
          continue;
        }

        // DIVIDE
        if (verb === 'DIVIDE') {
          parseArithmeticStmt(stmt, 'DIVIDE', para, lineNum);
          continue;
        }

        // SET
        if (verb === 'SET') {
          let toIdx = -1;
          let dirMode = 'TO'; // 'TO' | 'UP' | 'DOWN'
          for (let k = 1; k < stmt.length; k++) {
            const up = stmt[k].upper;
            if (up === 'TO' || up === 'UP' || up === 'DOWN') {
              toIdx = k;
              dirMode = up;
              break;
            }
          }
          if (toIdx !== -1) {
            const setDsts = [];
            let k = 1;
            while (k < toIdx) {
              const tk = stmt[k];
              if (tk.type === 'IDENT' && Lexer.isUserIdentifier(tk.upper)) {
                const op = consumeOperand(stmt, k, para, 'SET');
                if (op.name) {
                  const rwMode = dirMode === 'TO' ? 'W' : 'RW';
                  const sv = recordVarRef(op.name, rwMode, tk.line, para.name, 'SET', false, op.qualifier, para);
                  if (sv) setDsts.push(sv.name);
                }
                k = op.nextIdx;
              } else {
                k++;
              }
            }
            const setSrcs = scanExpressionReads(stmt, toIdx + 1, stmt.length, para, 'SET origen');
            const setFallback = stmt[toIdx + 1] ? stmt[toIdx + 1].value : 'VALOR';
            for (let d = 0; d < setDsts.length; d++) {
              if (setSrcs.length > 0) {
                for (let s = 0; s < setSrcs.length; s++) {
                  recordFlow('var', setSrcs[s], 'var', setDsts[d], 'SET', lineNum, para.name);
                }
              } else {
                recordFlow('literal', setFallback, 'var', setDsts[d], 'SET', lineNum, para.name);
              }
            }
          }
          continue;
        }

        // INITIALIZE v1 v2 [REPLACING ... BY val]
        if (verb === 'INITIALIZE') {
          let repIdx = -1;
          for (let k = 1; k < stmt.length; k++) {
            if (stmt[k].upper === 'REPLACING') {
              repIdx = k;
              break;
            }
          }
          const endTargets = repIdx !== -1 ? repIdx : stmt.length;
          let k = 1;
          while (k < endTargets) {
            const tk = stmt[k];
            if (tk.type === 'IDENT' && Lexer.isUserIdentifier(tk.upper)) {
              const op = consumeOperand(stmt, k, para, 'INITIALIZE');
              if (op.name) {
                const v = resolveVariable(op.name, op.qualifier, dataResult);
                if (v) {
                  markSubtreeWritten(v, tk.line, para.name, 'INITIALIZE', para);
                  recordFlow('literal', 'INITIALIZE', 'var', v.name, 'INITIALIZE', tk.line, para.name);
                } else {
                  recordVarRef(op.name, 'W', tk.line, para.name, 'INITIALIZE', false, op.qualifier, para);
                }
              }
              k = op.nextIdx;
            } else {
              k++;
            }
          }
          if (repIdx !== -1) {
            scanExpressionReads(stmt, repIdx + 1, stmt.length, para, 'INITIALIZE REPLACING');
          }
          continue;
        }

        // ACCEPT target [FROM ...]
        if (verb === 'ACCEPT') {
          if (stmt[1] && stmt[1].type === 'IDENT' && Lexer.isUserIdentifier(stmt[1].upper)) {
            const op = consumeOperand(stmt, 1, para, 'ACCEPT');
            if (op.name) {
              const av = recordVarRef(op.name, 'W', stmt[1].line, para.name, 'ACCEPT', false, op.qualifier, para);
              if (av) {
                recordFlow('literal', 'ACCEPT', 'var', av.name, 'ACCEPT', stmt[1].line, para.name);
              }
            }
          }
          continue;
        }

        // DISPLAY expr1 expr2 ... [UPON ...]
        if (verb === 'DISPLAY') {
          let k = 1;
          while (k < stmt.length) {
            const tk = stmt[k];
            if (tk.type === 'IDENT') {
              if (tk.upper === 'UPON' || tk.upper === 'WITH') break;
              if (Lexer.isUserIdentifier(tk.upper)) {
                const op = consumeOperand(stmt, k, para, 'DISPLAY');
                if (op.name) {
                  recordVarRef(op.name, 'R', tk.line, para.name, 'DISPLAY', false, op.qualifier, para);
                }
                k = op.nextIdx;
                continue;
              }
            }
            k++;
          }
          continue;
        }

        // STRING ... INTO dst [WITH POINTER ptr]
        if (verb === 'STRING') {
          let intoIdx = -1;
          let ptrIdx = -1;
          for (let k = 1; k < stmt.length; k++) {
            if (stmt[k].upper === 'INTO' && intoIdx === -1) intoIdx = k;
            if (stmt[k].upper === 'POINTER' && ptrIdx === -1) ptrIdx = k;
          }
          const strSrcs = scanExpressionReads(stmt, 1, intoIdx !== -1 ? intoIdx : stmt.length, para, 'STRING origen');
          if (intoIdx !== -1 && stmt[intoIdx + 1] && stmt[intoIdx + 1].type === 'IDENT') {
            const op = consumeOperand(stmt, intoIdx + 1, para, 'STRING INTO');
            if (op.name) {
              const dv = recordVarRef(op.name, 'W', stmt[intoIdx + 1].line, para.name, 'STRING INTO', false, op.qualifier, para);
              if (dv) {
                for (let s = 0; s < strSrcs.length; s++) {
                  recordFlow('var', strSrcs[s], 'var', dv.name, 'STRING', lineNum, para.name);
                }
              }
            }
          }
          if (ptrIdx !== -1 && stmt[ptrIdx + 1] && stmt[ptrIdx + 1].type === 'IDENT') {
            const op = consumeOperand(stmt, ptrIdx + 1, para, 'STRING POINTER');
            if (op.name) recordVarRef(op.name, 'RW', stmt[ptrIdx + 1].line, para.name, 'STRING POINTER', false, op.qualifier, para);
          }
          continue;
        }

        // UNSTRING src [DELIMITED ...] INTO dst...
        if (verb === 'UNSTRING') {
          let intoIdx = -1;
          for (let k = 1; k < stmt.length; k++) {
            if (stmt[k].upper === 'INTO') {
              intoIdx = k;
              break;
            }
          }
          const unstrSrcs = scanExpressionReads(stmt, 1, intoIdx !== -1 ? intoIdx : stmt.length, para, 'UNSTRING origen');
          if (intoIdx !== -1) {
            let k = intoIdx + 1;
            while (k < stmt.length) {
              const tk = stmt[k];
              if (tk.type === 'IDENT' && Lexer.isUserIdentifier(tk.upper)) {
                const op = consumeOperand(stmt, k, para, 'UNSTRING INTO');
                if (op.name) {
                  const dv = recordVarRef(op.name, 'W', tk.line, para.name, 'UNSTRING INTO', false, op.qualifier, para);
                  if (dv) {
                    for (let s = 0; s < unstrSrcs.length; s++) {
                      recordFlow('var', unstrSrcs[s], 'var', dv.name, 'UNSTRING', lineNum, para.name);
                    }
                  }
                }
                k = op.nextIdx;
              } else {
                k++;
              }
            }
          }
          continue;
        }

        // INSPECT
        if (verb === 'INSPECT') {
          if (stmt[1] && stmt[1].type === 'IDENT' && Lexer.isUserIdentifier(stmt[1].upper)) {
            const isModifying = stmt.some(function (t) { return t.upper === 'REPLACING' || t.upper === 'CONVERTING'; });
            const op = consumeOperand(stmt, 1, para, 'INSPECT');
            if (op.name) {
              recordVarRef(op.name, isModifying ? 'RW' : 'R', stmt[1].line, para.name, 'INSPECT', false, op.qualifier, para);
            }
            // Tallying counters are written
            for (let k = op.nextIdx; k < stmt.length; k++) {
              if (stmt[k].upper === 'TALLYING' && stmt[k + 1] && stmt[k + 1].type === 'IDENT') {
                recordVarRef(stmt[k + 1].upper, 'RW', stmt[k + 1].line, para.name, 'INSPECT TALLYING', false, null, para);
              }
            }
          }
          continue;
        }

        // SEARCH [ALL] table [VARYING idx]
        if (verb === 'SEARCH') {
          let idx = (stmt[1] && stmt[1].upper === 'ALL') ? 2 : 1;
          if (stmt[idx] && stmt[idx].type === 'IDENT' && Lexer.isUserIdentifier(stmt[idx].upper)) {
            recordVarRef(stmt[idx].upper, 'R', stmt[idx].line, para.name, 'SEARCH', false, null, para);
          }
          for (let k = idx + 1; k < stmt.length; k++) {
            if (stmt[k].upper === 'VARYING' && stmt[k + 1] && stmt[k + 1].type === 'IDENT') {
              recordVarRef(stmt[k + 1].upper, 'RW', stmt[k + 1].line, para.name, 'SEARCH VARYING', false, null, para);
            }
          }
          continue;
        }

        // FILE I/O: OPEN
        if (verb === 'OPEN') {
          let mode = null;
          for (let k = 1; k < stmt.length; k++) {
            const tk = stmt[k];
            if (tk.type !== 'IDENT') continue;
            const up = tk.upper;
            if (up === 'INPUT' || up === 'OUTPUT' || up === 'I-O' || up === 'EXTEND') {
              mode = up;
            } else if (dataResult.fileMap[up]) {
              const f = dataResult.fileMap[up];
              f.operations.push({ type: 'OPEN', mode: mode, line: tk.line, paragraph: para.name });
              f.isOpened = true;
            }
          }
          continue;
        }

        // FILE I/O: CLOSE
        if (verb === 'CLOSE') {
          for (let k = 1; k < stmt.length; k++) {
            const tk = stmt[k];
            if (tk.type === 'IDENT' && dataResult.fileMap[tk.upper]) {
              const f = dataResult.fileMap[tk.upper];
              f.operations.push({ type: 'CLOSE', mode: null, line: tk.line, paragraph: para.name });
              f.isClosed = true;
            }
          }
          continue;
        }

        // FILE I/O: READ file [INTO target] [KEY IS key]
        if (verb === 'READ') {
          const fTok = stmt[1];
          if (fTok && fTok.type === 'IDENT') {
            const f = dataResult.fileMap[fTok.upper];
            if (f) {
              f.operations.push({ type: 'READ', mode: null, line: fTok.line, paragraph: para.name });
              // Reading a file populates its FD 01 record(s) and their fields
              for (let r = 0; r < f.recordNames.length; r++) {
                const recVar = resolveVariable(f.recordNames[r], null, dataResult);
                if (recVar) {
                  markSubtreeWritten(recVar, fTok.line, para.name, 'READ ' + f.name, para);
                  recordFlow('file', f.name, 'var', recVar.name, 'READ', fTok.line, para.name);
                }
              }
            }
          }
          for (let k = 2; k < stmt.length; k++) {
            if (stmt[k].upper === 'INTO' && stmt[k + 1] && stmt[k + 1].type === 'IDENT') {
              const op = consumeOperand(stmt, k + 1, para, 'READ INTO');
              if (op.name) {
                const dstV = resolveVariable(op.name, op.qualifier, dataResult);
                if (dstV) {
                  markSubtreeWritten(dstV, stmt[k + 1].line, para.name, 'READ INTO', para);
                  if (fTok && dataResult.fileMap[fTok.upper]) {
                    recordFlow('file', fTok.upper, 'var', dstV.name, 'READ INTO', stmt[k + 1].line, para.name);
                  }
                } else {
                  recordVarRef(op.name, 'W', stmt[k + 1].line, para.name, 'READ INTO', false, op.qualifier, para);
                }
              }
            } else if (stmt[k].upper === 'KEY') {
              let keyIdx = (stmt[k + 1] && stmt[k + 1].upper === 'IS') ? k + 2 : k + 1;
              if (stmt[keyIdx] && stmt[keyIdx].type === 'IDENT') {
                recordVarRef(stmt[keyIdx].upper, 'R', stmt[keyIdx].line, para.name, 'READ KEY', false, null, para);
              }
            }
          }
          continue;
        }

        // FILE I/O: WRITE / REWRITE record [FROM src]
        if (verb === 'WRITE' || verb === 'REWRITE') {
          const recTok = stmt[1];
          let writeFileName = null;
          let writeRecName = null;
          if (recTok && recTok.type === 'IDENT') {
            const recName = recTok.upper;
            const fileName = dataResult.fileRecordToFile[recName];
            writeFileName = fileName || null;
            if (fileName && dataResult.fileMap[fileName]) {
              dataResult.fileMap[fileName].operations.push({
                type: verb,
                mode: null,
                line: recTok.line,
                paragraph: para.name
              });
            }
            const wrv = recordVarRef(recName, 'R', recTok.line, para.name, verb, false, null, para);
            writeRecName = wrv ? wrv.name : recName;
            if (writeFileName && writeRecName) {
              recordFlow('var', writeRecName, 'file', writeFileName, verb, recTok.line, para.name);
            }
          }
          for (let k = 2; k < stmt.length; k++) {
            if (stmt[k].upper === 'FROM' && stmt[k + 1] && stmt[k + 1].type === 'IDENT') {
              const op = consumeOperand(stmt, k + 1, para, verb + ' FROM');
              if (op.name) {
                const fv = recordVarRef(op.name, 'R', stmt[k + 1].line, para.name, verb + ' FROM', false, op.qualifier, para);
                const fromName = fv ? fv.name : op.name.toUpperCase();
                if (writeRecName) {
                  recordFlow('var', fromName, 'var', writeRecName, verb + ' FROM', stmt[k + 1].line, para.name);
                }
                if (writeFileName) {
                  recordFlow('var', fromName, 'file', writeFileName, verb + ' FROM', stmt[k + 1].line, para.name);
                }
              }
            }
          }
          continue;
        }

        // FILE I/O: DELETE / START
        if (verb === 'DELETE' || verb === 'START') {
          const fTok = stmt[1];
          if (fTok && fTok.type === 'IDENT' && dataResult.fileMap[fTok.upper]) {
            dataResult.fileMap[fTok.upper].operations.push({
              type: verb,
              mode: null,
              line: fTok.line,
              paragraph: para.name
            });
          }
          if (verb === 'START') {
            scanExpressionReads(stmt, 2, stmt.length, para, 'START KEY');
          }
          continue;
        }
      }

      // Helper for PERFORM clauses (UNTIL / VARYING / TIMES)
      function parsePerformClauses(stmt, startIdx, pObj) {
        let k = startIdx;
        while (k < stmt.length) {
          const up = stmt[k].upper;
          if (up === 'VARYING' || up === 'AFTER') {
            if (stmt[k + 1] && stmt[k + 1].type === 'IDENT' && Lexer.isUserIdentifier(stmt[k + 1].upper)) {
              const op = consumeOperand(stmt, k + 1, pObj, 'PERFORM VARYING');
              if (op.name) {
                recordVarRef(op.name, 'RW', stmt[k + 1].line, pObj.name, 'PERFORM VARYING', false, op.qualifier, pObj);
              }
              k = op.nextIdx;
              continue;
            }
          } else if (up === 'FROM' || up === 'BY') {
            if (stmt[k + 1] && stmt[k + 1].type === 'IDENT' && Lexer.isUserIdentifier(stmt[k + 1].upper)) {
              const op = consumeOperand(stmt, k + 1, pObj, 'PERFORM ' + up);
              if (op.name) {
                recordVarRef(op.name, 'R', stmt[k + 1].line, pObj.name, 'PERFORM ' + up, false, op.qualifier, pObj);
              }
              k = op.nextIdx;
              continue;
            }
          } else if (up === 'UNTIL') {
            scanExpressionReads(stmt, k + 1, stmt.length, pObj, 'PERFORM UNTIL');
            break;
          } else if (stmt[k].type === 'IDENT' && stmt[k + 1] && stmt[k + 1].upper === 'TIMES') {
            if (Lexer.isUserIdentifier(up)) {
              recordVarRef(up, 'R', stmt[k].line, pObj.name, 'PERFORM TIMES', false, null, pObj);
            }
            k += 2;
            continue;
          }
          k++;
        }
      }

      // Helper for ADD / SUBTRACT / MULTIPLY / DIVIDE
      function parseArithmeticStmt(stmt, verbName, pObj, lineNum) {
        let prepIdx = -1;
        let givingIdx = -1;
        let remIdx = -1;

        for (let k = 1; k < stmt.length; k++) {
          const up = stmt[k].upper;
          if (prepIdx === -1 && (
            (verbName === 'ADD' && up === 'TO') ||
            (verbName === 'SUBTRACT' && up === 'FROM') ||
            (verbName === 'MULTIPLY' && up === 'BY') ||
            (verbName === 'DIVIDE' && (up === 'INTO' || up === 'BY'))
          )) {
            prepIdx = k;
          } else if (up === 'GIVING' && givingIdx === -1) {
            givingIdx = k;
          } else if (up === 'REMAINDER' && remIdx === -1) {
            remIdx = k;
          }
        }

        // First operands (before TO/FROM/BY/INTO/GIVING) are READ
        const firstVars = [];
        const midVars = [];
        const givingVars = [];
        let remVar = null;
        const firstEnd = prepIdx !== -1 ? prepIdx : (givingIdx !== -1 ? givingIdx : stmt.length);
        let k = 1;
        while (k < firstEnd) {
          const tk = stmt[k];
          if (tk.type === 'IDENT' && tk.upper !== 'CORR' && tk.upper !== 'CORRESPONDING' && Lexer.isUserIdentifier(tk.upper)) {
            const op = consumeOperand(stmt, k, pObj, verbName);
            if (op.name) {
              const fv = recordVarRef(op.name, 'R', tk.line, pObj.name, verbName, false, op.qualifier, pObj);
              if (fv && firstVars.indexOf(fv.name) === -1) firstVars.push(fv.name);
            }
            k = op.nextIdx;
          } else {
            k++;
          }
        }

        // Middle operands (after TO/FROM/BY/INTO, before GIVING/REMAINDER)
        if (prepIdx !== -1) {
          const midEnd = givingIdx !== -1 ? givingIdx : (remIdx !== -1 ? remIdx : stmt.length);
          const midMode = givingIdx !== -1 ? 'R' : 'RW';
          k = prepIdx + 1;
          while (k < midEnd) {
            const tk = stmt[k];
            if (tk.type === 'IDENT' && tk.upper !== 'ROUNDED' && Lexer.isUserIdentifier(tk.upper)) {
              const op = consumeOperand(stmt, k, pObj, verbName);
              if (op.name) {
                const mv = recordVarRef(op.name, midMode, tk.line, pObj.name, verbName, false, op.qualifier, pObj);
                if (mv && midVars.indexOf(mv.name) === -1) midVars.push(mv.name);
              }
              k = op.nextIdx;
            } else {
              k++;
            }
          }
        }

        // GIVING operands -> WRITE
        if (givingIdx !== -1) {
          const givEnd = remIdx !== -1 ? remIdx : stmt.length;
          k = givingIdx + 1;
          while (k < givEnd) {
            const tk = stmt[k];
            if (tk.type === 'IDENT' && tk.upper !== 'ROUNDED' && Lexer.isUserIdentifier(tk.upper)) {
              const op = consumeOperand(stmt, k, pObj, verbName + ' GIVING');
              if (op.name) {
                const gv = recordVarRef(op.name, 'W', tk.line, pObj.name, verbName + ' GIVING', false, op.qualifier, pObj);
                if (gv && givingVars.indexOf(gv.name) === -1) givingVars.push(gv.name);
              }
              k = op.nextIdx;
            } else {
              k++;
            }
          }
        }

        // REMAINDER operand -> WRITE
        if (remIdx !== -1 && stmt[remIdx + 1] && stmt[remIdx + 1].type === 'IDENT') {
          const op = consumeOperand(stmt, remIdx + 1, pObj, verbName + ' REMAINDER');
          if (op.name) {
            const rv = recordVarRef(op.name, 'W', stmt[remIdx + 1].line, pObj.name, verbName + ' REMAINDER', false, op.qualifier, pObj);
            if (rv) remVar = rv.name;
          }
        }

        // Record Data Lineage for arithmetic statement
        const arithTargets = (givingVars.length > 0 || remVar)
          ? givingVars.concat(remVar ? [remVar] : [])
          : midVars;
        const arithSources = (givingVars.length > 0 || remVar)
          ? firstVars.concat(midVars)
          : firstVars;
        for (let t = 0; t < arithTargets.length; t++) {
          const dst = arithTargets[t];
          let linkedVar = false;
          for (let s = 0; s < arithSources.length; s++) {
            if (arithSources[s] !== dst) {
              recordFlow('var', arithSources[s], 'var', dst, verbName, lineNum, pObj.name);
              linkedVar = true;
            }
          }
          if (!linkedVar) {
            recordFlow('literal', verbName, 'var', dst, verbName, lineNum, pObj.name);
          }
        }

        const arithEntry = {
          verb: verbName,
          hasMulOrDiv: verbName === 'DIVIDE' || verbName === 'MULTIPLY',
          hasOnSizeError: false,
          line: lineNum,
          paragraph: pObj.name
        };
        arithStatements.push(arithEntry);
        lastArithStmt = arithEntry;
      }

      // Check unclosed inline PERFORM at end of paragraph
      for (let s = 0; s < scopeStack.length; s++) {
        if (scopeStack[s].kind === 'PERFORM') {
          syntaxIssues.push({
            code: 'SYN005',
            line: scopeStack[s].line,
            column: 12,
            message: 'PERFORM en línea en línea ' + scopeStack[s].line + ' sin cierre END-PERFORM.',
            hint: 'Añade END-PERFORM al final del bloque PERFORM.'
          });
        }
      }
    }

    // --- PASS 3: Control Flow Graph, Reachability, Orphans & Fall-Through ---
    const paraIndexByName = Object.create(null);
    for (let i = 0; i < paragraphs.length; i++) {
      paraIndexByName[paragraphs[i].name] = i;
    }

    // Identify paragraphs inside any PERFORM A THRU B range (intermediate paragraphs legitimately fall into the next up to B)
    const inPerformThruRange = new Set();
    for (let i = 0; i < paragraphs.length; i++) {
      const p = paragraphs[i];
      for (let e = 0; e < p.outgoing.length; e++) {
        const edge = p.outgoing[e];
        if (edge.type === 'PERFORM THRU' && edge.thru) {
          const sIdx = paraIndexByName[edge.to];
          const eIdx = paraIndexByName[edge.thru];
          if (sIdx !== undefined && eIdx !== undefined && sIdx < eIdx) {
            for (let k = sIdx; k < eIdx; k++) {
              inPerformThruRange.add(paragraphs[k].name);
            }
          }
        }
      }
    }

    // Populate incoming edges for explicit PERFORM / GO TO edges and detect missing targets
    const missingTargetSet = new Set();
    for (let i = 0; i < paragraphs.length; i++) {
      const p = paragraphs[i];
      for (let e = 0; e < p.outgoing.length; e++) {
        const edge = p.outgoing[e];
        if (paraMap[edge.to]) {
          paraMap[edge.to].incoming.push({
            from: p.name,
            type: edge.type,
            line: edge.line
          });
        } else if (secMap[edge.to]) {
          const sec = secMap[edge.to];
          if (sec.paragraphs.length > 0 && paraMap[sec.paragraphs[0]]) {
            paraMap[sec.paragraphs[0]].incoming.push({
              from: p.name,
              type: edge.type,
              line: edge.line
            });
          }
        } else {
          missingTargetSet.add(edge.to);
          missingTargets.push({
            target: edge.to,
            from: p.name,
            type: edge.type,
            line: edge.line
          });
        }

        if (edge.thru && !paraMap[edge.thru] && !secMap[edge.thru]) {
          missingTargetSet.add(edge.thru);
          missingTargets.push({
            target: edge.thru,
            from: p.name,
            type: 'PERFORM THRU',
            line: edge.line
          });
        }
      }
    }

    // Reachability BFS tracking whether a paragraph is entered DIRECTLY (entry / GO TO / fall-through) or PERFORMED
    const reachable = new Set();
    const visitedDirect = new Set();
    const visitedPerformed = new Set();
    const queue = [];

    function enqueue(paraName, mode) {
      if (!paraMap[paraName]) return;
      reachable.add(paraName);
      if (mode === 'DIRECT') {
        if (visitedDirect.has(paraName)) return;
        visitedDirect.add(paraName);
      } else {
        if (visitedPerformed.has(paraName)) return;
        visitedPerformed.add(paraName);
      }
      queue.push({ name: paraName, mode });
    }

    if (paragraphs.length > 0) {
      enqueue(paragraphs[0].name, 'DIRECT');
    }

    while (queue.length > 0) {
      const item = queue.shift();
      const p = paraMap[item.name];
      if (!p) continue;

      // Traverse outgoing PERFORM / PERFORM THRU / GO TO
      for (let e = 0; e < p.outgoing.length; e++) {
        const edge = p.outgoing[e];
        if (edge.type === 'PERFORM') {
          if (paraMap[edge.to]) {
            enqueue(edge.to, 'PERFORMED');
          } else if (secMap[edge.to]) {
            const sp = secMap[edge.to].paragraphs;
            for (let k = 0; k < sp.length; k++) enqueue(sp[k], 'PERFORMED');
          }
        } else if (edge.type === 'PERFORM THRU') {
          const sIdx = paraIndexByName[edge.to];
          const eIdx = edge.thru ? paraIndexByName[edge.thru] : undefined;
          if (sIdx !== undefined && eIdx !== undefined && sIdx <= eIdx) {
            for (let k = sIdx; k <= eIdx; k++) {
              enqueue(paragraphs[k].name, 'PERFORMED');
            }
          } else if (paraMap[edge.to]) {
            enqueue(edge.to, 'PERFORMED');
          }
        } else if (edge.type === 'GO TO') {
          if (paraMap[edge.to]) {
            enqueue(edge.to, 'DIRECT');
          } else if (secMap[edge.to] && secMap[edge.to].paragraphs.length > 0) {
            enqueue(secMap[edge.to].paragraphs[0], 'DIRECT');
          }
        }
      }

      // Check genuine sequential fall-through ONLY when entered in DIRECT mode (entry / GO TO / fall-through)
      if (item.mode === 'DIRECT' && !p._endsWithTerminator && !inPerformThruRange.has(p.name)) {
        const idx = paraIndexByName[p.name];
        if (idx !== undefined && idx + 1 < paragraphs.length) {
          const nextP = paragraphs[idx + 1];
          if (!p.hasFallThrough) {
            p.hasFallThrough = true;
            p.fallThroughTo = nextP.name;
            p.outgoing.push({
              to: nextP.name,
              thru: null,
              type: 'FALL-THROUGH',
              line: p.endLine
            });
            nextP.incoming.push({
              from: p.name,
              type: 'FALL-THROUGH',
              line: p.endLine
            });
          }
          enqueue(nextP.name, 'DIRECT');
        }
      }
    }

    // Mark orphans and clean internal helper flags
    for (let i = 0; i < paragraphs.length; i++) {
      const p = paragraphs[i];
      p.isOrphan = !reachable.has(p.name);
      delete p._endsWithTerminator;
    }

    // Build FlowGraph nodes & edges
    const flowNodes = [];
    const flowEdges = [];
    const edgeSeen = new Set();

    for (let i = 0; i < paragraphs.length; i++) {
      const p = paragraphs[i];
      for (let e = 0; e < p.outgoing.length; e++) {
        const out = p.outgoing[e];
        let targetId = out.to;
        if (!paraMap[targetId] && secMap[targetId] && secMap[targetId].paragraphs.length > 0) {
          targetId = secMap[targetId].paragraphs[0];
        }
        const key = p.name + '->' + targetId + ':' + out.type;
        if (!edgeSeen.has(key)) {
          edgeSeen.add(key);
          flowEdges.push({
            from: p.name,
            to: targetId,
            type: out.type,
            line: out.line
          });
        }
      }
    }

    for (let i = 0; i < paragraphs.length; i++) {
      const p = paragraphs[i];
      flowNodes.push({
        id: p.name,
        name: p.name,
        line: p.line,
        lineCount: p.lineCount,
        isEntry: p.isEntry,
        isOrphan: p.isOrphan,
        isMissing: false,
        inCount: p.incoming.length,
        outCount: p.outgoing.length,
        sqlCount: p.sqlBlocks.length,
        callCount: p.calls.length
      });
    }

    missingTargetSet.forEach(function (targetName) {
      let inCnt = 0;
      for (let e = 0; e < flowEdges.length; e++) {
        if (flowEdges[e].to === targetName) inCnt++;
      }
      flowNodes.push({
        id: targetName,
        name: targetName,
        line: 0,
        lineCount: 0,
        isEntry: false,
        isOrphan: false,
        isMissing: true,
        inCount: inCnt,
        outCount: 0,
        sqlCount: 0,
        callCount: 0
      });
    });

    return {
      sections,
      paragraphs,
      flowGraph: {
        nodes: flowNodes,
        edges: flowEdges
      },
      calls,
      sqlBlocks,
      cursors,
      formatIssues,
      syntaxIssues,
      moveStatements,
      arithStatements,
      undeclaredRefs,
      hostVarsOutsideDeclare,
      alterStatements,
      gotoStatements,
      missingTargets,
      hasProgramTerminator,
      dataFlows
    };
  }

  Analyzer.ProcParser = {
    parse,
    extractSqlTables,
    extractSqlHostVars
  };
})(window.Cobolt);
