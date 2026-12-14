/**
 * Cobolt — Identification, Environment & Data Division Parser
 * Classic IIFE script attached to window.Cobolt.Analyzer.DataParser.
 */
(function (Cobolt) {
  'use strict';

  const Analyzer = (Cobolt.Analyzer = Cobolt.Analyzer || {});

  const USAGE_MAP = {
    'DISPLAY': 'DISPLAY',
    'DISPLAY-1': 'DISPLAY-1',
    'NATIONAL': 'NATIONAL',
    'COMP': 'COMP',
    'COMPUTATIONAL': 'COMP',
    'BINARY': 'BINARY',
    'COMP-1': 'COMP-1',
    'COMPUTATIONAL-1': 'COMP-1',
    'COMP-2': 'COMP-2',
    'COMPUTATIONAL-2': 'COMP-2',
    'COMP-3': 'COMP-3',
    'COMPUTATIONAL-3': 'COMP-3',
    'PACKED-DECIMAL': 'PACKED-DECIMAL',
    'COMP-4': 'COMP-4',
    'COMPUTATIONAL-4': 'COMP-4',
    'COMP-5': 'COMP-5',
    'COMPUTATIONAL-5': 'COMP-5',
    'INDEX': 'INDEX',
    'POINTER': 'POINTER',
    'PROCEDURE-POINTER': 'PROCEDURE-POINTER'
  };

  /**
   * Expands repetition factors in a COBOL PICTURE string: e.g. S9(09)V9(2) -> S999999999V99.
   */
  function expandPic(picRaw) {
    if (!picRaw) return '';
    return picRaw.toUpperCase().replace(/(.)\((\d+)\)/g, function (_, ch, count) {
      const n = Math.min(parseInt(count, 10) || 1, 4096);
      return ch.repeat(n);
    });
  }

  /**
   * Computes storage size, numeric traits, integer digits and decimal digits from PIC + USAGE.
   */
  function analyzePicAndUsage(picRaw, usageRaw) {
    const usage = usageRaw ? (USAGE_MAP[usageRaw.toUpperCase()] || usageRaw.toUpperCase()) : null;

    if (!picRaw) {
      if (usage === 'COMP-1') {
        return { size: 4, isNumeric: true, decimals: 0, intDigits: 7, isEdited: false, isNumericEdited: false, isSigned: true };
      }
      if (usage === 'COMP-2') {
        return { size: 8, isNumeric: true, decimals: 0, intDigits: 15, isEdited: false, isNumericEdited: false, isSigned: true };
      }
      if (usage === 'INDEX' || usage === 'POINTER' || usage === 'PROCEDURE-POINTER') {
        return { size: 4, isNumeric: false, decimals: 0, intDigits: 0, isEdited: false, isNumericEdited: false, isSigned: false };
      }
      return { size: 0, isNumeric: false, decimals: 0, intDigits: 0, isEdited: false, isNumericEdited: false, isSigned: false };
    }

    const expanded = expandPic(picRaw);
    const hasX = expanded.indexOf('X') !== -1;
    const hasA = expanded.indexOf('A') !== -1;
    const hasN = expanded.indexOf('N') !== -1;
    const hasG = expanded.indexOf('G') !== -1;
    const hasEditChars = /[ZB0/,.*+\-$CRDB]/i.test(
      expanded.replace(/^[S]/, '').replace(/[9VP]/g, '')
    );

    const isPureNumeric = !hasX && !hasA && !hasN && !hasG && /^[S9VP]+$/.test(expanded);
    const isNumericEdited = !isPureNumeric && !hasX && !hasA && !hasN && !hasG && /[9Z*$+\-.]/.test(expanded);
    const isAlphanumericEdited = !isPureNumeric && !isNumericEdited && (hasX || hasA) && hasEditChars;
    const isEdited = isNumericEdited || isAlphanumericEdited;
    const isSigned = expanded.indexOf('S') !== -1 || /[+\-]|CR|DB/.test(expanded);

    let intDigits = 0;
    let decimals = 0;

    if (isPureNumeric) {
      const noSign = expanded.replace(/S/g, '');
      const vIdx = noSign.indexOf('V');
      if (vIdx !== -1) {
        intDigits = (noSign.slice(0, vIdx).match(/[9P]/g) || []).length;
        decimals = (noSign.slice(vIdx + 1).match(/[9P]/g) || []).length;
      } else {
        intDigits = (noSign.match(/[9P]/g) || []).length;
        decimals = 0;
      }
    } else if (isNumericEdited) {
      const dotIdx = expanded.indexOf('.');
      const vIdx = expanded.indexOf('V');
      const splitIdx = dotIdx !== -1 ? dotIdx : vIdx;
      const intPart = splitIdx !== -1 ? expanded.slice(0, splitIdx) : expanded;
      const decPart = splitIdx !== -1 ? expanded.slice(splitIdx + 1) : '';
      // Count digit-representing positions in edited numeric PIC
      intDigits = (intPart.match(/[9Z*]/g) || []).length;
      // Floating currency/sign symbols (+, -, $) beyond the first represent digits
      const plusCount = (intPart.match(/\+/g) || []).length;
      const minusCount = (intPart.match(/-/g) || []).length;
      const dollarCount = (intPart.match(/\$/g) || []).length;
      if (plusCount > 1) intDigits += plusCount - 1;
      if (minusCount > 1) intDigits += minusCount - 1;
      if (dollarCount > 1) intDigits += dollarCount - 1;
      decimals = (decPart.match(/[9Z*]/g) || []).length;
    }

    let size = 0;
    const totalDigits = intDigits + decimals;

    if (isPureNumeric) {
      if (usage === 'COMP-3' || usage === 'PACKED-DECIMAL') {
        size = Math.ceil((totalDigits + 1) / 2);
      } else if (usage === 'COMP' || usage === 'COMP-4' || usage === 'COMP-5' || usage === 'BINARY') {
        if (totalDigits <= 4) size = 2;
        else if (totalDigits <= 9) size = 4;
        else size = 8;
      } else if (usage === 'COMP-1') {
        size = 4;
      } else if (usage === 'COMP-2') {
        size = 8;
      } else {
        // DISPLAY numeric: V and S (non-separate) occupy 0 display bytes
        size = expanded.replace(/[SVP]/g, '').length;
      }
    } else if (hasN || hasG || usage === 'NATIONAL' || usage === 'DISPLAY-1') {
      size = expanded.replace(/[SV]/g, '').length * 2;
    } else {
      // Alphanumeric or edited display characters (excluding V and S)
      size = expanded.replace(/[SV]/g, '').length;
    }

    return {
      size,
      isNumeric: isPureNumeric,
      decimals,
      intDigits,
      isEdited,
      isNumericEdited,
      isSigned
    };
  }

  /**
   * Checks if a header line started in Area B (col >= 12) instead of Area A (cols 8-11).
   */
  function checkAreaAHeader(lineObj, label, formatIssues) {
    if (!lineObj) return;
    if (lineObj.areaA.trim().length === 0 && lineObj.areaB.trim().length > 0) {
      const col = 12 + lineObj.areaB.search(/\S/);
      formatIssues.push({
        code: 'FMT003',
        line: lineObj.lineNumber,
        column: col,
        message: label + ' debería comenzar en Área A (columnas 8-11), pero comienza en Área B (columna ' + col + ').',
        hint: 'Desplaza la cabecera hacia las columnas 8-11 según el formato fijo IBM COBOL.'
      });
    }
  }

  /**
   * Extracts a COPY statement from a line or statement text.
   */
  function parseCopyStatement(stmtText, startLine) {
    const m = stmtText.match(/^\s*COPY\s+(?:['"]([^'"]+)['"]|([A-Z0-9_$-]+))(?:\s+(?:OF|IN)\s+(?:['"][^'"]+['"]|[A-Z0-9_$-]+))?(?:\s+REPLACING\s+([\s\S]+?))?\s*\.?\s*$/i);
    if (!m) return null;
    const name = (m[1] || m[2] || '').toUpperCase();
    const replacing = m[3] ? m[3].replace(/\s+/g, ' ').trim() : null;
    return {
      kind: 'COPY',
      name,
      line: startLine,
      replacing,
      raw: stmtText.replace(/\s+/g, ' ').trim()
    };
  }

  /**
   * Parses a single period-terminated SELECT statement from FILE-CONTROL.
   */
  function parseSelectStatement(stmtText, startLine) {
    const norm = stmtText.replace(/\s+/g, ' ').trim();
    const nameMatch = norm.match(/^SELECT\s+(?:OPTIONAL\s+)?([A-Z0-9][A-Z0-9-]*)\b/i);
    if (!nameMatch) return null;
    const name = nameMatch[1].toUpperCase();

    const assignMatch = norm.match(/\bASSIGN\s+(?:TO\s+)?(?:['"]([^'"]+)['"]|([A-Z0-9][A-Z0-9_$-]*))/i);
    const assignTo = assignMatch ? (assignMatch[1] || assignMatch[2]) : null;

    const orgMatch = norm.match(/\bORGANIZATION\s+(?:IS\s+)?(LINE\s+SEQUENTIAL|SEQUENTIAL|INDEXED|RELATIVE)\b/i);
    const organization = orgMatch ? orgMatch[1].replace(/\s+/g, ' ').toUpperCase() : 'SEQUENTIAL';

    const statusMatch = norm.match(/\b(?:FILE\s+)?STATUS\s+(?:IS\s+)?([A-Z0-9][A-Z0-9-]*)\b/i);
    const fileStatus = statusMatch ? statusMatch[1].toUpperCase() : null;

    return {
      name,
      assignTo,
      organization,
      fileStatus,
      selectLine: startLine,
      fdLine: null,
      recordNames: [],
      operations: [],
      isOpened: false,
      isClosed: false
    };
  }

  /**
   * Parses a data item declaration (levels 01-49, 66, 77, 88).
   */
  function parseDataItemStatement(stmtText, startLine, section, inDeclareSection, idCounter) {
    const clean = stmtText.replace(/\s+/g, ' ').trim().replace(/\.$/, '').trim();
    const headMatch = clean.match(/^(\d{1,2})\s+([A-Z0-9][A-Z0-9-]*|FILLER)?(.*)$/i);
    if (!headMatch) return null;

    const level = parseInt(headMatch[1], 10);
    if (!((level >= 1 && level <= 49) || level === 66 || level === 77 || level === 88)) {
      return null;
    }

    let rawName = headMatch[2] ? headMatch[2].toUpperCase() : 'FILLER';
    let rest = headMatch[3] || '';

    // Handle unnamed FILLER like "05 PIC X(10)." where headMatch[2] matched PIC/PICTURE/REDEFINES/VALUE/OCCURS
    const CLAUSE_STARTERS = new Set(['PIC', 'PICTURE', 'VALUE', 'VALUES', 'REDEFINES', 'OCCURS', 'USAGE', 'COMP', 'COMP-1', 'COMP-2', 'COMP-3', 'COMP-4', 'COMP-5', 'BINARY', 'PACKED-DECIMAL', 'INDEX', 'POINTER', 'SIGN', 'JUST', 'JUSTIFIED', 'BLANK', 'SYNC', 'SYNCHRONIZED', 'EXTERNAL', 'GLOBAL']);
    if (CLAUSE_STARTERS.has(rawName)) {
      rest = ' ' + rawName + rest;
      rawName = 'FILLER';
    }

    const isFiller = rawName === 'FILLER';

    // Extract REDEFINES
    let redefines = null;
    const redMatch = rest.match(/\bREDEFINES\s+([A-Z0-9][A-Z0-9-]*)\b/i);
    if (redMatch) {
      redefines = redMatch[1].toUpperCase();
    }

    // Extract PIC / PICTURE (careful: PIC string can contain dots like -9(09).99 or commas, spaces terminate it)
    let pic = null;
    const picMatch = rest.match(/\b(?:PIC|PICTURE)\s+(?:IS\s+)?([^\s]+)/i);
    if (picMatch) {
      pic = picMatch[1].replace(/\.$/, '');
    }

    // Extract USAGE
    let usage = null;
    const usageClause = rest.match(/\bUSAGE\s+(?:IS\s+)?(DISPLAY-1|DISPLAY|NATIONAL|COMPUTATIONAL-[1-5]|COMPUTATIONAL|COMP-[1-5]|COMP|BINARY|PACKED-DECIMAL|PROCEDURE-POINTER|POINTER|INDEX)\b/i);
    if (usageClause) {
      usage = USAGE_MAP[usageClause[1].toUpperCase()] || usageClause[1].toUpperCase();
    } else {
      // Standalone USAGE keyword outside VALUE literals
      const restNoVal = rest.replace(/\bVALUES?\s+(?:IS\s+|ARE\s+)?[\s\S]*$/i, '');
      const standaloneUsage = restNoVal.match(/\b(DISPLAY-1|COMPUTATIONAL-[1-5]|COMPUTATIONAL|COMP-[1-5]|COMP|BINARY|PACKED-DECIMAL|PROCEDURE-POINTER|POINTER|INDEX)\b/i);
      if (standaloneUsage) {
        usage = USAGE_MAP[standaloneUsage[1].toUpperCase()] || standaloneUsage[1].toUpperCase();
      }
    }

    // Extract OCCURS
    let occurs = null;
    const occursMatch = rest.match(/\bOCCURS\s+(\d+)(?:\s+TO\s+(\d+))?\s+TIMES?\b/i) ||
                        rest.match(/\bOCCURS\s+(\d+)\b/i);
    if (occursMatch) {
      occurs = parseInt(occursMatch[2] || occursMatch[1], 10);
    }

    // Extract VALUE / VALUES
    let hasValue = false;
    let value = null;
    const valMatch = rest.match(/\bVALUES?\s+(?:IS\s+|ARE\s+)?(.+)$/i);
    if (valMatch) {
      hasValue = true;
      value = valMatch[1].trim();
    }

    const picInfo = analyzePicAndUsage(pic, usage);

    const variable = {
      id: 'var-' + idCounter,
      name: rawName,
      level,
      section,
      line: startLine,
      pic,
      usage,
      size: picInfo.size,
      isNumeric: picInfo.isNumeric,
      decimals: picInfo.decimals,
      hasValue,
      value,
      occurs,
      redefines,
      inDeclareSection: !!inDeclareSection,
      isFiller,
      parentId: null,
      parentPath: [],
      childrenIds: [],
      reads: [],
      writes: [],
      isUnused: false,
      isReadOnly: false,
      isUninitialized: false
    };

    return { variable, meta: picInfo };
  }

  /**
   * Parses IDENTIFICATION, ENVIRONMENT, and DATA divisions from lexed lines.
   */
  function parse(lines) {
    const Lexer = Analyzer.Lexer;

    let programId = null;
    let author = null;
    const divisions = [];
    const divisionBounds = {
      identification: null,
      environment: null,
      data: null,
      procedure: null
    };

    const files = [];
    const fileMap = Object.create(null);
    const fileRecordToFile = Object.create(null);
    const fileStatusVars = [];
    const copies = [];
    const variables = [];
    const variableMap = Object.create(null);
    const varMeta = Object.create(null);
    const dataSqlBlocks = [];
    const formatIssues = [];
    const syntaxIssues = [];

    // First pass: detect all DIVISION headers across the entire file
    for (let i = 0; i < lines.length; i++) {
      const ln = lines[i];
      if (ln.isComment || ln.isBlank || ln.inExecSql) continue;
      const trimmed = ln.codeArea.trim();
      const divMatch = trimmed.match(/^(IDENTIFICATION|ID|ENVIRONMENT|DATA|PROCEDURE)\s+DIVISION\b/i);
      if (divMatch) {
        let divName = divMatch[1].toUpperCase();
        if (divName === 'ID') divName = 'IDENTIFICATION';
        divisions.push({ name: divName + ' DIVISION', line: ln.lineNumber });
        checkAreaAHeader(ln, divName + ' DIVISION', formatIssues);

        const key = divName.toLowerCase();
        if (!divisionBounds[key]) {
          divisionBounds[key] = { start: ln.lineNumber, end: lines.length };
        }
      }
    }

    // Compute end lines for divisions
    for (let i = 0; i < divisions.length; i++) {
      const curKey = divisions[i].name.split(' ')[0].toLowerCase();
      const nextLine = i + 1 < divisions.length ? divisions[i + 1].line - 1 : lines.length;
      if (divisionBounds[curKey]) {
        divisionBounds[curKey].end = nextLine;
      }
    }

    const procStartLine = divisionBounds.procedure ? divisionBounds.procedure.start : (lines.length + 1);

    // State for scanning lines before PROCEDURE DIVISION
    let currentDivision = null;
    let currentSection = null;
    let inFileControl = false;
    let inDeclareSection = false;
    let currentFdName = null;
    let varIdCounter = 0;

    // Statement buffer for multi-line SELECT / FD / COPY / Data item declarations
    let bufText = '';
    let bufStartLine = 0;
    let bufKind = null; // 'SELECT' | 'COPY' | 'DATA_ITEM' | 'FD' | 'ID_META'

    // Hierarchy stack for Data Division items
    let hierarchyStack = [];

    function registerVariable(parsed) {
      const v = parsed.variable;
      const meta = parsed.meta;
      variables.push(v);
      varMeta[v.id] = meta;

      if (!v.isFiller) {
        if (!variableMap[v.name]) variableMap[v.name] = [];
        variableMap[v.name].push(v);
      }

      // Build hierarchy
      if (v.level === 77) {
        v.parentId = null;
        v.parentPath = [];
        hierarchyStack = [];
      } else if (v.level === 1) {
        v.parentId = null;
        v.parentPath = [];
        hierarchyStack = [v];
        if (currentSection === 'FILE' && currentFdName && fileMap[currentFdName]) {
          if (!v.isFiller) {
            fileMap[currentFdName].recordNames.push(v.name);
            fileRecordToFile[v.name] = currentFdName;
            meta.fdFileName = currentFdName;
          }
        }
      } else if (v.level === 88) {
        const parent = hierarchyStack.length > 0 ? hierarchyStack[hierarchyStack.length - 1] : null;
        if (parent) {
          v.parentId = parent.id;
          v.parentPath = parent.parentPath.concat([parent.name]);
          parent.childrenIds.push(v.id);
        }
      } else if (v.level === 66) {
        const root = hierarchyStack.length > 0 ? hierarchyStack[0] : null;
        if (root) {
          v.parentId = root.id;
          v.parentPath = [root.name];
          root.childrenIds.push(v.id);
        }
      } else {
        // Levels 02-49
        while (hierarchyStack.length > 0 && hierarchyStack[hierarchyStack.length - 1].level >= v.level) {
          hierarchyStack.pop();
        }
        const parent = hierarchyStack.length > 0 ? hierarchyStack[hierarchyStack.length - 1] : null;
        if (parent) {
          v.parentId = parent.id;
          v.parentPath = parent.parentPath.concat([parent.name]);
          parent.childrenIds.push(v.id);
        }
        hierarchyStack.push(v);
      }
    }

    function flushBuffer() {
      if (!bufText.trim()) {
        bufText = '';
        bufKind = null;
        bufStartLine = 0;
        return;
      }

      if (bufKind === 'SELECT') {
        const fileObj = parseSelectStatement(bufText, bufStartLine);
        if (fileObj) {
          if (!fileMap[fileObj.name]) {
            fileMap[fileObj.name] = fileObj;
            files.push(fileObj);
          }
          if (fileObj.fileStatus) {
            fileStatusVars.push({
              varName: fileObj.fileStatus,
              fileName: fileObj.name,
              line: bufStartLine
            });
          }
        }
      } else if (bufKind === 'COPY') {
        const copyObj = parseCopyStatement(bufText, bufStartLine);
        if (copyObj) copies.push(copyObj);
      } else if (bufKind === 'FD') {
        const fdMatch = bufText.replace(/\s+/g, ' ').trim().match(/^(?:FD|SD)\s+([A-Z0-9][A-Z0-9-]*)\b/i);
        if (fdMatch) {
          const fdName = fdMatch[1].toUpperCase();
          currentFdName = fdName;
          hierarchyStack = [];
          if (fileMap[fdName]) {
            fileMap[fdName].fdLine = bufStartLine;
          } else {
            // FD without prior SELECT — track it so Diagnostics can flag it
            const orphanFile = {
              name: fdName,
              assignTo: null,
              organization: null,
              fileStatus: null,
              selectLine: null,
              fdLine: bufStartLine,
              recordNames: [],
              operations: [],
              isOpened: false,
              isClosed: false
            };
            fileMap[fdName] = orphanFile;
            files.push(orphanFile);
          }
        }
      } else if (bufKind === 'DATA_ITEM') {
        varIdCounter++;
        const parsed = parseDataItemStatement(
          bufText,
          bufStartLine,
          currentSection || 'WORKING-STORAGE',
          inDeclareSection,
          varIdCounter
        );
        if (parsed) {
          registerVariable(parsed);
        } else {
          varIdCounter--;
        }
      }

      bufText = '';
      bufKind = null;
      bufStartLine = 0;
    }

    // Track EXEC SQL blocks encountered before PROCEDURE DIVISION
    let activeSql = null;

    for (let i = 0; i < lines.length; i++) {
      const ln = lines[i];
      if (ln.lineNumber >= procStartLine) break;
      if (ln.isComment || ln.isBlank) continue;

      const rawCode = ln.effectiveCode != null ? ln.effectiveCode : ln.codeArea;
      const trimmed = rawCode.trim();
      const clean = Lexer.stripLiterals(rawCode);

      // Check unclosed string literals on non-continuation lines (outside EXEC SQL comments)
      if (!ln.isContinuation) {
        const toks = Lexer.tokenizeCode(rawCode, ln.lineNumber, 8);
        for (let t = 0; t < toks.length; t++) {
          if (toks[t].type === 'STRING' && toks[t].unclosed) {
            // Check if next line is continuation '-'
            const nextLn = lines[i + 1];
            if (!nextLn || !nextLn.isContinuation) {
              syntaxIssues.push({
                code: 'SYN003',
                line: ln.lineNumber,
                column: toks[t].col,
                message: 'Literal de cadena sin cerrar en la línea ' + ln.lineNumber + '.',
                hint: 'Añade la comilla de cierre correspondiente antes de la columna 72.'
              });
            }
          }
        }
      }

      // Handle EXEC SQL ... END-EXEC inside Data/Env divisions
      if (activeSql || /\bEXEC\s+SQL\b/i.test(clean)) {
        flushBuffer();
        if (!activeSql) {
          activeSql = {
            startLine: ln.lineNumber,
            endLine: ln.lineNumber,
            rawLines: [trimmed]
          };
        } else {
          activeSql.endLine = ln.lineNumber;
          activeSql.rawLines.push(trimmed);
        }

        if (/\bEND-EXEC\b/i.test(clean)) {
          const fullSql = activeSql.rawLines.join(' ');
          const bodyMatch = fullSql.match(/EXEC\s+SQL\s+([\s\S]*?)\s*END-EXEC/i);
          const body = bodyMatch ? bodyMatch[1].replace(/\s+/g, ' ').trim() : '';

          if (/^BEGIN\s+DECLARE\s+SECTION\b/i.test(body)) {
            inDeclareSection = true;
            dataSqlBlocks.push({
              startLine: activeSql.startLine,
              endLine: activeSql.endLine,
              paragraph: null,
              operation: 'BEGIN DECLARE',
              cursorName: null,
              tables: [],
              hostVars: [],
              checksSqlCode: false,
              needsSqlCodeCheck: false,
              raw: fullSql
            });
          } else if (/^END\s+DECLARE\s+SECTION\b/i.test(body)) {
            inDeclareSection = false;
            dataSqlBlocks.push({
              startLine: activeSql.startLine,
              endLine: activeSql.endLine,
              paragraph: null,
              operation: 'END DECLARE',
              cursorName: null,
              tables: [],
              hostVars: [],
              checksSqlCode: false,
              needsSqlCodeCheck: false,
              raw: fullSql
            });
          } else if (/^INCLUDE\s+([A-Z0-9_$-]+)\b/i.test(body)) {
            const incMatch = body.match(/^INCLUDE\s+([A-Z0-9_$-]+)\b/i);
            const incName = incMatch[1].toUpperCase();
            copies.push({
              kind: 'INCLUDE',
              name: incName,
              line: activeSql.startLine,
              replacing: null,
              raw: fullSql
            });
            dataSqlBlocks.push({
              startLine: activeSql.startLine,
              endLine: activeSql.endLine,
              paragraph: null,
              operation: 'INCLUDE',
              cursorName: null,
              tables: [],
              hostVars: [],
              checksSqlCode: false,
              needsSqlCodeCheck: false,
              raw: fullSql
            });
          } else {
            dataSqlBlocks.push({
              startLine: activeSql.startLine,
              endLine: activeSql.endLine,
              paragraph: null,
              operation: /^WHENEVER\b/i.test(body) ? 'WHENEVER' : 'OTHER',
              cursorName: null,
              tables: [],
              hostVars: [],
              checksSqlCode: false,
              needsSqlCodeCheck: false,
              raw: fullSql
            });
          }
          activeSql = null;
        }
        continue;
      }

      // Check Division headers
      const divMatch = trimmed.match(/^(IDENTIFICATION|ID|ENVIRONMENT|DATA)\s+DIVISION\b/i);
      if (divMatch) {
        flushBuffer();
        currentDivision = divMatch[1].toUpperCase() === 'ID' ? 'IDENTIFICATION' : divMatch[1].toUpperCase();
        inFileControl = false;
        currentSection = null;
        currentFdName = null;
        hierarchyStack = [];
        continue;
      }

      // IDENTIFICATION DIVISION metadata
      if (currentDivision === 'IDENTIFICATION' || !currentDivision) {
        const pidMatch = trimmed.match(/^PROGRAM-ID\s*\.?\s*([A-Z0-9][A-Z0-9_-]*)/i);
        if (pidMatch) {
          programId = pidMatch[1].replace(/\.$/, '').toUpperCase();
          continue;
        }
        const authMatch = trimmed.match(/^AUTHOR\s*\.?\s*(.+)/i);
        if (authMatch) {
          author = authMatch[1].replace(/\.$/, '').trim();
          continue;
        }
      }

      // ENVIRONMENT DIVISION -> FILE-CONTROL & SELECT
      if (currentDivision === 'ENVIRONMENT') {
        if (/^INPUT-OUTPUT\s+SECTION\b/i.test(trimmed) || /^CONFIGURATION\s+SECTION\b/i.test(trimmed)) {
          flushBuffer();
          checkAreaAHeader(ln, trimmed.replace(/\.$/, ''), formatIssues);
          inFileControl = false;
          continue;
        }
        if (/^FILE-CONTROL\b/i.test(trimmed)) {
          flushBuffer();
          checkAreaAHeader(ln, 'FILE-CONTROL', formatIssues);
          inFileControl = true;
          continue;
        }
        if (/^I-O-CONTROL\b/i.test(trimmed)) {
          flushBuffer();
          inFileControl = false;
          continue;
        }
        if (/^COPY\b/i.test(trimmed)) {
          flushBuffer();
          bufKind = 'COPY';
          bufStartLine = ln.lineNumber;
          bufText = trimmed;
          if (/\.\s*$/.test(clean.trim())) flushBuffer();
          continue;
        }
        if (inFileControl) {
          if (/^SELECT\b/i.test(trimmed)) {
            flushBuffer();
            bufKind = 'SELECT';
            bufStartLine = ln.lineNumber;
            bufText = trimmed;
          } else if (bufKind === 'SELECT') {
            bufText += ' ' + trimmed;
          }
          if (bufKind && /\.\s*$/.test(clean.trim())) {
            flushBuffer();
          }
          continue;
        }
      }

      // DATA DIVISION (or copybook without explicit DATA DIVISION header)
      if (currentDivision === 'DATA' || !currentDivision) {
        const secMatch = trimmed.match(/^(FILE|WORKING-STORAGE|LOCAL-STORAGE|LINKAGE|REPORT|SCREEN)\s+SECTION\b/i);
        if (secMatch) {
          flushBuffer();
          checkAreaAHeader(ln, secMatch[1].toUpperCase() + ' SECTION', formatIssues);
          const secName = secMatch[1].toUpperCase();
          if (secName === 'FILE' || secName === 'WORKING-STORAGE' || secName === 'LOCAL-STORAGE' || secName === 'LINKAGE') {
            currentSection = secName;
          } else {
            currentSection = 'WORKING-STORAGE';
          }
          currentFdName = null;
          hierarchyStack = [];
          continue;
        }

        // COPY statement
        if (/^COPY\b/i.test(trimmed)) {
          flushBuffer();
          bufKind = 'COPY';
          bufStartLine = ln.lineNumber;
          bufText = trimmed;
          if (/\.\s*$/.test(clean.trim())) flushBuffer();
          continue;
        }
        if (bufKind === 'COPY') {
          bufText += ' ' + trimmed;
          if (/\.\s*$/.test(clean.trim()) || bufText.length > 4000) flushBuffer();
          continue;
        }

        // FD / SD entry
        if (/^(?:FD|SD)\s+[A-Z0-9]/i.test(trimmed)) {
          flushBuffer();
          checkAreaAHeader(ln, trimmed.split(/\s+/)[0].toUpperCase(), formatIssues);
          bufKind = 'FD';
          bufStartLine = ln.lineNumber;
          bufText = trimmed;
          if (/\.\s*$/.test(clean.trim())) flushBuffer();
          continue;
        }

        // Data item starting with level number (01-49, 66, 77, 88)
        const lvlMatch = trimmed.match(/^(\d{1,2})\s+/);
        if (lvlMatch) {
          const lvlNum = parseInt(lvlMatch[1], 10);
          if ((lvlNum >= 1 && lvlNum <= 49) || lvlNum === 66 || lvlNum === 77 || lvlNum === 88) {
            flushBuffer();
            if (lvlNum === 1 || lvlNum === 77) {
              checkAreaAHeader(ln, 'Nivel ' + String(lvlNum).padStart(2, '0'), formatIssues);
            }
            bufKind = 'DATA_ITEM';
            bufStartLine = ln.lineNumber;
            bufText = trimmed;
            if (/\.\s*$/.test(clean.trim())) flushBuffer();
            continue;
          }
        }

        // Continuation of FD or DATA_ITEM across lines
        if (bufKind === 'FD' || bufKind === 'DATA_ITEM') {
          bufText += ' ' + trimmed;
          if (/\.\s*$/.test(clean.trim()) || bufText.length > 4000) flushBuffer();
          continue;
        }
      }
    }

    flushBuffer();

    if (activeSql) {
      syntaxIssues.push({
        code: 'SYN002',
        line: activeSql.startLine,
        column: 8,
        message: 'Bloque EXEC SQL iniciado en línea ' + activeSql.startLine + ' sin cierre END-EXEC.',
        hint: 'Añade END-EXEC para cerrar correctamente el bloque SQL embebido.'
      });
    }

    // Compute group item sizes bottom-up (sum of direct non-REDEFINES children)
    const varById = Object.create(null);
    for (let i = 0; i < variables.length; i++) {
      varById[variables[i].id] = variables[i];
    }

    function computeGroupSize(v) {
      if (v.pic || v.childrenIds.length === 0) {
        return v.size * (v.occurs || 1);
      }
      let sum = 0;
      for (let i = 0; i < v.childrenIds.length; i++) {
        const child = varById[v.childrenIds[i]];
        if (!child || child.level === 88 || child.level === 66) continue;
        const childTotal = computeGroupSize(child);
        if (!child.redefines) {
          sum += childTotal;
        }
      }
      v.size = sum;
      return sum * (v.occurs || 1);
    }

    for (let i = 0; i < variables.length; i++) {
      if (!variables[i].parentId && variables[i].level !== 88) {
        computeGroupSize(variables[i]);
      }
    }

    // Record implicit runtime writes for FILE STATUS variables declared in SELECT
    for (let i = 0; i < fileStatusVars.length; i++) {
      const fsv = fileStatusVars[i];
      const matches = variableMap[fsv.varName];
      if (matches && matches.length > 0) {
        matches[0].writes.push({
          line: fsv.line,
          paragraph: 'FILE-CONTROL',
          context: 'FILE STATUS (' + fsv.fileName + ')',
          isHostVar: false
        });
      }
    }

    return {
      programId,
      author,
      divisions,
      divisionBounds,
      files,
      fileMap,
      fileRecordToFile,
      copies,
      variables,
      variableMap,
      varMeta,
      dataSqlBlocks,
      formatIssues,
      syntaxIssues
    };
  }

  Analyzer.DataParser = {
    expandPic,
    analyzePicAndUsage,
    parseCopyStatement,
    parse
  };
})(window.Cobolt);
