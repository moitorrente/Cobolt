/**
 * Cobolt — Static Analysis Diagnostic Rules Engine (Formato, Sintaxis, COBOL, Oracle Pro*COBOL)
 * Classic IIFE script attached to window.Cobolt.Analyzer.Diagnostics.
 */
(function (Cobolt) {
  'use strict';

  const Analyzer = (Cobolt.Analyzer = Cobolt.Analyzer || {});

  const SEVERITY_ORDER = { error: 0, warning: 1, info: 2 };

  /**
   * Checks whether MOVE from srcVar to dstVar carries a truncation risk.
   * Returns a human-readable Spanish detail string if truncation may occur, else null.
   */
  function checkMoveTruncation(srcVar, dstVar, varMeta) {
    if (!srcVar || !dstVar) return null;
    if (srcVar.level === 88 || dstVar.level === 88) return null;

    const sMeta = varMeta[srcVar.id] || {};
    const dMeta = varMeta[dstVar.id] || {};

    // Numeric -> Numeric or Numeric-Edited
    if (srcVar.isNumeric && (dstVar.isNumeric || dMeta.isNumericEdited)) {
      if (sMeta.intDigits > dMeta.intDigits) {
        return 'el origen "' + srcVar.name + '" (' + (srcVar.pic || sMeta.intDigits + ' díg.') +
          ') tiene ' + sMeta.intDigits + ' dígitos enteros y el destino "' + dstVar.name +
          '" (' + (dstVar.pic || dMeta.intDigits + ' díg.') + ') solo admite ' + dMeta.intDigits + '.';
      }
      if (srcVar.decimals > dstVar.decimals) {
        return 'el origen "' + srcVar.name + '" (' + (srcVar.pic || '') +
          ') tiene ' + srcVar.decimals + ' decimales y el destino "' + dstVar.name +
          '" (' + (dstVar.pic || '') + ') solo admite ' + dstVar.decimals + '.';
      }
      return null;
    }

    // Alphanumeric -> Alphanumeric (both elementary or sized, not numeric-edited target)
    if (!srcVar.isNumeric && !dstVar.isNumeric && !sMeta.isNumericEdited && !dMeta.isNumericEdited) {
      if (srcVar.size > 0 && dstVar.size > 0 && srcVar.size > dstVar.size) {
        return 'el origen "' + srcVar.name + '" (' + srcVar.size + ' bytes) supera la capacidad del destino "' +
          dstVar.name + '" (' + dstVar.size + ' bytes).';
      }
    }

    return null;
  }

  /**
   * Generates all diagnostics for an analyzed COBOL program.
   */
  function evaluate(context) {
    const {
      lines,
      programId,
      divisions,
      hasExternalCopies,
      copies,
      files,
      variables,
      varMeta,
      paragraphs,
      sqlBlocks,
      cursors,
      dataFormatIssues,
      dataSyntaxIssues,
      procResult
    } = context;

    const diagnostics = [];
    let diagCounter = 0;

    function addDiag(severity, category, code, line, column, message, hint) {
      diagCounter++;
      diagnostics.push({
        id: 'diag-' + diagCounter,
        severity,
        category,
        code,
        line: line || 1,
        column: column || 1,
        message,
        hint: hint || ''
      });
    }

    // =========================================================================
    // 1. FORMATO (Fixed-format columns 1-80)
    // =========================================================================
    for (let i = 0; i < lines.length; i++) {
      const ln = lines[i];

      if (ln.hasInvalidIndicator) {
        addDiag(
          'error',
          'formato',
          'FMT002',
          ln.lineNumber,
          7,
          'Indicador inválido "' + ln.indicator + '" en columna 7.',
          'En formato fijo IBM COBOL la columna 7 solo admite espacio, "*", "/", "-" o "D".'
        );
      }

      if (ln.hasCodePast72) {
        const isOver80 = ln.overflow.trim().length > 0;
        addDiag(
          'warning',
          'formato',
          'FMT001',
          ln.lineNumber,
          isOver80 ? 81 : 73,
          isOver80
            ? 'La línea excede las 80 columnas del formato fijo (' + ln.raw.length + ' caracteres).'
            : 'Posible código invadiendo las columnas 73-80 (área de identificación ignorada por el compilador).',
          'IBM Enterprise COBOL solo compila las columnas 8 a 72. Divide la sentencia en la siguiente línea.'
        );
      }
    }

    const allFormatIssues = (dataFormatIssues || []).concat(procResult.formatIssues || []);
    for (let i = 0; i < allFormatIssues.length; i++) {
      const fi = allFormatIssues[i];
      addDiag('warning', 'formato', fi.code, fi.line, fi.column, fi.message, fi.hint);
    }

    // =========================================================================
    // 2. SINTAXIS
    // =========================================================================
    const allSyntaxIssues = (dataSyntaxIssues || []).concat(procResult.syntaxIssues || []);
    for (let i = 0; i < allSyntaxIssues.length; i++) {
      const si = allSyntaxIssues[i];
      addDiag('error', 'sintaxis', si.code, si.line, si.column, si.message, si.hint);
    }

    const hasIdDiv = divisions.some(function (d) { return d.name === 'IDENTIFICATION DIVISION'; });
    const hasProcDiv = divisions.some(function (d) { return d.name === 'PROCEDURE DIVISION'; });
    const hasNonBlankCode = lines.some(function (l) { return !l.isComment && !l.isBlank; });

    if (hasNonBlankCode && (hasIdDiv || hasProcDiv) && !programId) {
      addDiag(
        'error',
        'sintaxis',
        'SYN001',
        1,
        8,
        'No se detectó la cláusula PROGRAM-ID en IDENTIFICATION DIVISION.',
        'Declara "PROGRAM-ID. NOMBRE-PROGRAMA." al inicio del fuente.'
      );
    }

    if (hasIdDiv && !hasProcDiv) {
      addDiag(
        'warning',
        'sintaxis',
        'SYN006',
        1,
        8,
        'El programa tiene IDENTIFICATION DIVISION pero carece de PROCEDURE DIVISION.',
        'Añade una PROCEDURE DIVISION con la lógica ejecutable (o verifica si el archivo es una COPY).'
      );
    }

    // =========================================================================
    // 3. COBOL (Variables, MOVE, Aritmética, Flujo, Ficheros)
    // =========================================================================

    // CBL001: Unused variables
    for (let i = 0; i < variables.length; i++) {
      const v = variables[i];
      if (v.isUnused && !v.isFiller) {
        addDiag(
          'warning',
          'cobol',
          'CBL001',
          v.line,
          8,
          'Variable "' + v.name + '" declarada en ' + v.section + ' SECTION pero nunca utilizada.',
          'Elimina la variable si es código muerto o verifica si falta referenciarla en PROCEDURE DIVISION.'
        );
      }
    }

    // CBL002: Uninitialized variable read
    for (let i = 0; i < variables.length; i++) {
      const v = variables[i];
      if (v.isUninitialized && v.reads.length > 0) {
        const firstRead = v.reads[0];
        addDiag(
          'warning',
          'cobol',
          'CBL002',
          firstRead.line,
          12,
          'Variable "' + v.name + '" (línea ' + v.line + ') se lee sin cláusula VALUE ni escritura previa.',
          'Inicializa "' + v.name + '" con cláusula VALUE en WORKING-STORAGE o asígnale valor antes de leerla.'
        );
      }
    }

    // CBL003: Truncation risk on MOVE
    const moves = procResult.moveStatements || [];
    for (let i = 0; i < moves.length; i++) {
      const mv = moves[i];
      for (let d = 0; d < mv.dstVars.length; d++) {
        const reason = checkMoveTruncation(mv.srcVar, mv.dstVars[d], varMeta);
        if (reason) {
          addDiag(
            'warning',
            'cobol',
            'CBL003',
            mv.line,
            12,
            'Posible truncamiento en MOVE: ' + reason,
            'Amplía la definición PIC del campo destino o valida el rango del origen antes del MOVE.'
          );
        }
      }
    }

    // CBL004: Missing ON SIZE ERROR on DIVIDE and multiplication/division COMPUTE
    const ariths = procResult.arithStatements || [];
    for (let i = 0; i < ariths.length; i++) {
      const ar = ariths[i];
      if (!ar.hasOnSizeError && (ar.verb === 'DIVIDE' || (ar.verb === 'COMPUTE' && ar.hasMulOrDiv))) {
        addDiag(
          'warning',
          'cobol',
          'CBL004',
          ar.line,
          12,
          'Sentencia ' + ar.verb + ' sin cláusula ON SIZE ERROR.',
          ar.verb === 'DIVIDE'
            ? 'Añade ON SIZE ERROR para proteger contra división por cero y desbordamiento aritmético.'
            : 'Añade ON SIZE ERROR ... END-COMPUTE para controlar posibles desbordamientos en el cálculo.'
        );
      }
    }

    // CBL005: Orphan paragraphs & CBL007: Fall-through
    for (let i = 0; i < paragraphs.length; i++) {
      const p = paragraphs[i];
      if (p.isOrphan) {
        addDiag(
          'warning',
          'cobol',
          'CBL005',
          p.line,
          8,
          'Párrafo huérfano "' + p.name + '": inalcanzable desde el flujo principal del programa.',
          'Elimina el párrafo si está en desuso o añádele un PERFORM desde el flujo principal.'
        );
      }
      if (p.hasFallThrough && p.fallThroughTo) {
        addDiag(
          'warning',
          'cobol',
          'CBL007',
          p.endLine,
          12,
          'Posible caída secuencial (fall-through) desde "' + p.name + '" hacia "' + p.fallThroughTo + '".',
          'Finaliza "' + p.name + '" con STOP RUN, GOBACK o EXIT PROGRAM para evitar ejecutar "' + p.fallThroughTo + '" de forma implícita.'
        );
      }
    }

    // CBL006: Missing PERFORM / GO TO target
    const missingTargets = procResult.missingTargets || [];
    const reportedMissingTargets = new Set();
    for (let i = 0; i < missingTargets.length; i++) {
      const mt = missingTargets[i];
      const key = mt.target + ':' + mt.line;
      if (reportedMissingTargets.has(key)) continue;
      reportedMissingTargets.add(key);

      if (hasExternalCopies) {
        addDiag(
          'info',
          'cobol',
          'CBL006',
          mt.line,
          12,
          'El destino "' + mt.target + '" de ' + mt.type + ' no está definido en este fuente (puede provenir de una COPY externa).',
          'Verifica que el párrafo o sección "' + mt.target + '" exista en alguna de las COPY incluidas.'
        );
      } else {
        addDiag(
          'error',
          'cobol',
          'CBL006',
          mt.line,
          12,
          'Destino "' + mt.target + '" de ' + mt.type + ' no definido en PROCEDURE DIVISION.',
          'Corrige el nombre del párrafo/sección destino o decláralo en PROCEDURE DIVISION.'
        );
      }
    }

    // CBL008: Undeclared variable references (Info when external COPYs exist, Error otherwise)
    const undeclared = procResult.undeclaredRefs || [];
    const undeclaredByName = Object.create(null);
    for (let i = 0; i < undeclared.length; i++) {
      const ref = undeclared[i];
      if (!undeclaredByName[ref.name]) {
        undeclaredByName[ref.name] = { first: ref, count: 1 };
      } else {
        undeclaredByName[ref.name].count++;
      }
    }

    const externalCopyNames = copies
      .filter(function (c) { return c.kind === 'COPY' || (c.kind === 'INCLUDE' && c.name !== 'SQLCA' && c.name !== 'ORACA'); })
      .map(function (c) { return c.name; });

    Object.keys(undeclaredByName).forEach(function (varName) {
      const info = undeclaredByName[varName];
      const ref = info.first;
      const extra = info.count > 1 ? ' (' + info.count + ' referencias)' : '';
      const cat = ref.isHostVar ? 'oracle' : 'cobol';

      if (hasExternalCopies) {
        addDiag(
          'info',
          cat,
          'CBL008',
          ref.line,
          12,
          'Símbolo "' + varName + '"' + extra + ' no declarado en este fuente; puede provenir de COPY externa (' + externalCopyNames.join(', ') + ').',
          'Comprueba que "' + varName + '" esté definido en las librerías COPY/INCLUDE del programa.'
        );
      } else {
        addDiag(
          'error',
          cat,
          'CBL008',
          ref.line,
          12,
          'Variable "' + varName + '"' + extra + ' utilizada sin declaración previa en DATA DIVISION.',
          'Declara "' + varName + '" en WORKING-STORAGE, FILE o LINKAGE SECTION (o incluye su COPY).'
        );
      }
    });

    // CBL009 / CBL010 / CBL011: File I/O lifecycle
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      if (f.selectLine && !f.fdLine) {
        addDiag(
          'warning',
          'cobol',
          'CBL011',
          f.selectLine,
          12,
          'Fichero "' + f.name + '" declarado en SELECT sin entrada FD/SD en FILE SECTION.',
          'Añade la definición "FD ' + f.name + '." con su registro 01 en FILE SECTION.'
        );
      } else if (!f.selectLine && f.fdLine) {
        addDiag(
          'warning',
          'cobol',
          'CBL011',
          f.fdLine,
          8,
          'Entrada FD "' + f.name + '" sin declaración SELECT correspondiente en FILE-CONTROL.',
          'Declara "SELECT ' + f.name + ' ASSIGN TO ..." en ENVIRONMENT DIVISION.'
        );
      }

      if (f.isOpened && !f.isClosed) {
        const openOp = f.operations.find(function (op) { return op.type === 'OPEN'; });
        addDiag(
          'warning',
          'cobol',
          'CBL009',
          openOp ? openOp.line : (f.selectLine || 1),
          12,
          'Fichero "' + f.name + '" abierto con OPEN pero nunca cerrado con CLOSE.',
          'Añade "CLOSE ' + f.name + '" en el párrafo de finalización para liberar los buffers correctamente.'
        );
      }

      const ioOps = f.operations.filter(function (op) {
        return op.type === 'READ' || op.type === 'WRITE' || op.type === 'REWRITE' || op.type === 'DELETE' || op.type === 'START';
      });
      if (ioOps.length > 0 && !f.isOpened) {
        addDiag(
          'warning',
          'cobol',
          'CBL010',
          ioOps[0].line,
          12,
          'Operación ' + ioOps[0].type + ' sobre el fichero "' + f.name + '" sin sentencia OPEN detectada.',
          'Asegúrate de abrir "' + f.name + '" con OPEN antes de realizar operaciones de E/S.'
        );
      }
    }

    // CBL012: Obsolete ALTER statement
    const alters = procResult.alterStatements || [];
    for (let i = 0; i < alters.length; i++) {
      addDiag(
        'warning',
        'cobol',
        'CBL012',
        alters[i].line,
        12,
        'Uso de la sentencia obsoleta ALTER en párrafo "' + alters[i].paragraph + '".',
        'Sustituye ALTER por lógica estructurada con EVALUATE / IF y PERFORM.'
      );
    }

    // CBL013: GO TO usage
    const gotos = procResult.gotoStatements || [];
    for (let i = 0; i < gotos.length; i++) {
      addDiag(
        'info',
        'cobol',
        'CBL013',
        gotos[i].line,
        12,
        'Uso de GO TO hacia "' + gotos[i].targets.join(', ') + '" en "' + gotos[i].paragraph + '".',
        'Prefiere programación estructurada con PERFORM y salidas limpias para facilitar el mantenimiento.'
      );
    }

    // =========================================================================
    // 4. ORACLE PRO*COBOL (EXEC SQL)
    // =========================================================================
    const hasExecutableSql = sqlBlocks.some(function (b) { return b.needsSqlCodeCheck; });
    const hasSqlcaInclude = copies.some(function (c) { return c.kind === 'INCLUDE' && c.name === 'SQLCA'; }) ||
                            !!variables.find(function (v) { return v.name === 'SQLCA'; });

    if (hasExecutableSql && !hasSqlcaInclude) {
      const firstExecSql = sqlBlocks.find(function (b) { return b.needsSqlCodeCheck; });
      addDiag(
        'warning',
        'oracle',
        'ORA005',
        firstExecSql ? firstExecSql.startLine : 1,
        12,
        'Se utilizan sentencias EXEC SQL sin haber incluido SQLCA.',
        'Añade "EXEC SQL INCLUDE SQLCA END-EXEC." en WORKING-STORAGE SECTION.'
      );
    }

    let hasDml = false;
    let hasCommitOrRollback = false;

    for (let i = 0; i < sqlBlocks.length; i++) {
      const blk = sqlBlocks[i];

      if (blk.operation === 'INSERT' || blk.operation === 'UPDATE' || blk.operation === 'DELETE') {
        hasDml = true;
      }
      if (blk.operation === 'COMMIT' || blk.operation === 'ROLLBACK') {
        hasCommitOrRollback = true;
      }

      // ORA001: Missing SQLCODE check
      if (blk.needsSqlCodeCheck && !blk.checksSqlCode) {
        const targetLabel = blk.tables.length > 0
          ? blk.operation + ' ' + blk.tables.join(', ')
          : (blk.cursorName ? blk.operation + ' ' + blk.cursorName : blk.operation);
        addDiag(
          'warning',
          'oracle',
          'ORA001',
          blk.startLine,
          12,
          'Sentencia EXEC SQL (' + targetLabel + ') sin comprobación posterior de SQLCODE.',
          'Evalúa SQLCODE (o SQLSTATE) inmediatamente después de END-EXEC para gestionar errores de Oracle.'
        );
      }

      // ORA004: INTO host variables without null indicator (ORA-01405 risk)
      if (blk.operation === 'SELECT' || blk.operation === 'FETCH') {
        const missingInd = blk.hostVars.filter(function (hv) {
          return hv.role === 'INTO' && !hv.indicator;
        });
        if (missingInd.length > 0) {
          const names = missingInd.map(function (hv) { return ':' + hv.name; }).join(', ');
          addDiag(
            'info',
            'oracle',
            'ORA004',
            missingInd[0].line,
            12,
            'Variables host en cláusula INTO sin indicador de nulos (' + names + ').',
            'Si alguna columna puede contener NULL en Oracle, se producirá ORA-01405. Añade un indicador PIC S9(04) COMP (ej. :HV-CAMPO :HV-IND).'
          );
        }
      }
    }

    // ORA002 / ORA003: Cursor lifecycle
    for (let i = 0; i < cursors.length; i++) {
      const cur = cursors[i];
      if (cur.openLines.length > 0 && !cur.isClosed) {
        addDiag(
          'warning',
          'oracle',
          'ORA002',
          cur.openLines[0],
          12,
          'Cursor Oracle "' + cur.name + '" abierto con OPEN pero nunca cerrado con CLOSE.',
          'Añade "EXEC SQL CLOSE ' + cur.name + ' END-EXEC" al finalizar el recorrido para evitar fugas de cursores (ORA-01000).'
        );
      }
      if (cur.declareLine && cur.openLines.length === 0) {
        addDiag(
          'warning',
          'oracle',
          'ORA003',
          cur.declareLine,
          12,
          'Cursor Oracle "' + cur.name + '" declarado pero nunca abierto con OPEN.',
          'Elimina la declaración del cursor si no se utiliza o añade su correspondiente OPEN / FETCH / CLOSE.'
        );
      }
      if (cur.fetchLines.length > 0 && cur.openLines.length === 0) {
        addDiag(
          'warning',
          'oracle',
          'ORA003',
          cur.fetchLines[0],
          12,
          'FETCH sobre el cursor "' + cur.name + '" sin sentencia OPEN detectada.',
          'Abre el cursor con "EXEC SQL OPEN ' + cur.name + ' END-EXEC" antes de ejecutar FETCH.'
        );
      }
    }

    // ORA006: Host variable not declared inside BEGIN DECLARE SECTION
    const outsideDeclare = procResult.hostVarsOutsideDeclare || [];
    const reportedOutside = new Set();
    for (let i = 0; i < outsideDeclare.length; i++) {
      const item = outsideDeclare[i];
      if (reportedOutside.has(item.name)) continue;
      reportedOutside.add(item.name);
      addDiag(
        'warning',
        'oracle',
        'ORA006',
        item.line,
        12,
        'Variable host ":' + item.name + '" no está declarada dentro de EXEC SQL BEGIN DECLARE SECTION.',
        'Incluye "' + item.name + '" dentro de BEGIN DECLARE SECTION ... END DECLARE SECTION para compatibilidad estricta con Pro*COBOL.'
      );
    }

    // ORA007: DML without COMMIT/ROLLBACK
    if (hasDml && !hasCommitOrRollback) {
      const firstDml = sqlBlocks.find(function (b) {
        return b.operation === 'INSERT' || b.operation === 'UPDATE' || b.operation === 'DELETE';
      });
      addDiag(
        'info',
        'oracle',
        'ORA007',
        firstDml ? firstDml.startLine : 1,
        12,
        'El programa ejecuta DML Oracle (INSERT/UPDATE/DELETE) sin EXEC SQL COMMIT ni ROLLBACK.',
        'Si el control transaccional no lo gestiona un programa llamador, añade COMMIT WORK / ROLLBACK WORK.'
      );
    }

    // Sort diagnostics by line ascending, then severity (error -> warning -> info), then column
    diagnostics.sort(function (a, b) {
      if (a.line !== b.line) return a.line - b.line;
      const sa = SEVERITY_ORDER[a.severity] !== undefined ? SEVERITY_ORDER[a.severity] : 9;
      const sb = SEVERITY_ORDER[b.severity] !== undefined ? SEVERITY_ORDER[b.severity] : 9;
      if (sa !== sb) return sa - sb;
      return a.column - b.column;
    });

    return diagnostics;
  }

  Analyzer.Diagnostics = {
    evaluate,
    checkMoveTruncation
  };
})(window.Cobolt);
