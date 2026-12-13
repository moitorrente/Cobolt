/**
 * Cobolt — Static Analyzer Orchestrator & Report Exporters (Markdown / JSON)
 * Classic IIFE script attached to window.Cobolt.Analyzer.
 */
(function (Cobolt) {
  'use strict';

  const Analyzer = (Cobolt.Analyzer = Cobolt.Analyzer || {});

  /**
   * Computes isUnused, isReadOnly, and isUninitialized flags across the variable hierarchy.
   */
  function computeVariableFlags(variables) {
    const varById = Object.create(null);
    for (let i = 0; i < variables.length; i++) {
      varById[variables[i].id] = variables[i];
    }

    function hasDescendantActivity(v) {
      for (let i = 0; i < v.childrenIds.length; i++) {
        const ch = varById[v.childrenIds[i]];
        if (!ch) continue;
        if (ch.reads.length > 0 || ch.writes.length > 0) return true;
        if (hasDescendantActivity(ch)) return true;
      }
      return false;
    }

    function hasDescendantWrite(v) {
      for (let i = 0; i < v.childrenIds.length; i++) {
        const ch = varById[v.childrenIds[i]];
        if (!ch || ch.level === 88) continue;
        if (ch.writes.length > 0 || hasDescendantWrite(ch)) return true;
      }
      return false;
    }

    function hasDescendantValue(v) {
      for (let i = 0; i < v.childrenIds.length; i++) {
        const ch = varById[v.childrenIds[i]];
        if (!ch || ch.level === 88) continue;
        if (ch.hasValue || hasDescendantValue(ch)) return true;
      }
      return false;
    }

    function hasAncestorRead(v) {
      let pid = v.parentId;
      while (pid && varById[pid]) {
        const p = varById[pid];
        if (p.reads.length > 0) return true;
        pid = p.parentId;
      }
      return false;
    }

    function hasAncestorWrite(v) {
      let pid = v.parentId;
      while (pid && varById[pid]) {
        const p = varById[pid];
        if (p.writes.length > 0) return true;
        pid = p.parentId;
      }
      return false;
    }

    function hasAncestorValue(v) {
      let pid = v.parentId;
      while (pid && varById[pid]) {
        const p = varById[pid];
        if (p.hasValue) return true;
        pid = p.parentId;
      }
      return false;
    }

    function hasAncestorRedefines(v) {
      let cur = v;
      while (cur) {
        if (cur.redefines) return true;
        cur = cur.parentId ? varById[cur.parentId] : null;
      }
      return false;
    }

    for (let i = 0; i < variables.length; i++) {
      const v = variables[i];

      if (v.isFiller) {
        v.isUnused = false;
        v.isReadOnly = false;
        v.isUninitialized = false;
        continue;
      }

      const directRead = v.reads.length > 0;
      const directWrite = v.writes.length > 0;
      const ancRead = hasAncestorRead(v);
      const ancWrite = hasAncestorWrite(v);

      // 1. isUnused
      if (v.level === 88) {
        if (directRead || directWrite) {
          v.isUnused = false;
        } else {
          const parent = v.parentId ? varById[v.parentId] : null;
          if (!parent) {
            v.isUnused = true;
          } else {
            const parentUsed = parent.reads.length > 0 || parent.writes.length > 0 ||
              hasAncestorRead(parent) || hasAncestorWrite(parent) || hasDescendantActivity(parent);
            v.isUnused = !parentUsed;
          }
        }
      } else if (v.childrenIds.length > 0 && !v.pic) {
        // Group item
        v.isUnused = !directRead && !directWrite && !ancRead && !ancWrite && !hasDescendantActivity(v);
      } else {
        // Elementary item (may still have level-88 children!)
        const has88Activity = v.childrenIds.some(function (cid) {
          const c = varById[cid];
          return c && (c.reads.length > 0 || c.writes.length > 0);
        });
        v.isUnused = !directRead && !directWrite && !ancRead && !ancWrite && !has88Activity;
      }

      // 2. isReadOnly
      v.isReadOnly = !v.isUnused && v.level !== 88 &&
        (directRead || ancRead) &&
        !directWrite && !ancWrite && !hasDescendantWrite(v);

      // 3. isUninitialized
      if (
        (v.section === 'WORKING-STORAGE' || v.section === 'LOCAL-STORAGE') &&
        v.level !== 88 && v.level !== 66 &&
        !v.hasValue && !hasAncestorValue(v) && !hasDescendantValue(v) &&
        !hasAncestorRedefines(v) &&
        directRead
      ) {
        if (!directWrite && !ancWrite && !hasDescendantWrite(v)) {
          v.isUninitialized = true;
        } else if (directWrite && !ancWrite && !hasDescendantWrite(v)) {
          const firstRead = v.reads[0];
          const firstWrite = v.writes[0];
          const allWritesSameParaAfterRead = v.writes.every(function (w) {
            return w.paragraph === firstRead.paragraph && w.line > firstRead.line;
          });
          v.isUninitialized = allWritesSameParaAfterRead && firstRead.line < firstWrite.line;
        } else {
          v.isUninitialized = false;
        }
      } else {
        v.isUninitialized = false;
      }
    }
  }

  /**
   * Runs the full static analysis pipeline on IBM Enterprise COBOL + Oracle Pro*COBOL source code.
   */
  function analyze(sourceText) {
    const lexedLines = Analyzer.Lexer.lexLines(sourceText || '');
    const dataResult = Analyzer.DataParser.parse(lexedLines);
    const procResult = Analyzer.ProcParser.parse(lexedLines, dataResult);

    // Compute variable usage flags after all reads/writes (File Status, Procedure USING, Statements, SQL) are recorded
    computeVariableFlags(dataResult.variables);

    const hasExternalCopies = dataResult.copies.some(function (c) {
      return c.kind === 'COPY' || (c.kind === 'INCLUDE' && c.name !== 'SQLCA' && c.name !== 'ORACA');
    });

    const diagnostics = Analyzer.Diagnostics.evaluate({
      lines: lexedLines,
      programId: dataResult.programId,
      divisions: dataResult.divisions,
      hasExternalCopies,
      copies: dataResult.copies,
      files: dataResult.files,
      variables: dataResult.variables,
      varMeta: dataResult.varMeta,
      paragraphs: procResult.paragraphs,
      sqlBlocks: procResult.sqlBlocks,
      cursors: procResult.cursors,
      dataFormatIssues: dataResult.formatIssues,
      dataSyntaxIssues: dataResult.syntaxIssues,
      procResult
    });

    // Clean line objects to match exact contract
    const cleanLines = lexedLines.map(function (ln) {
      return {
        lineNumber: ln.lineNumber,
        raw: ln.raw,
        seqArea: ln.seqArea,
        indicator: ln.indicator,
        codeArea: ln.codeArea,
        areaA: ln.areaA,
        areaB: ln.areaB,
        idArea: ln.idArea,
        overflow: ln.overflow,
        isComment: ln.isComment,
        isBlank: ln.isBlank,
        isDebug: ln.isDebug,
        isContinuation: ln.isContinuation,
        inExecSql: ln.inExecSql,
        hasCodePast72: ln.hasCodePast72
      };
    });

    let errors = 0;
    let warnings = 0;
    let infos = 0;
    for (let i = 0; i < diagnostics.length; i++) {
      if (diagnostics[i].severity === 'error') errors++;
      else if (diagnostics[i].severity === 'warning') warnings++;
      else infos++;
    }

    const nonFillerVars = dataResult.variables.filter(function (v) { return !v.isFiller; });
    const unusedVariables = nonFillerVars.filter(function (v) { return v.isUnused; }).length;
    const orphanParagraphs = procResult.paragraphs.filter(function (p) { return p.isOrphan; }).length;

    return {
      programId: dataResult.programId,
      author: dataResult.author,
      lineCount: cleanLines.length,
      lines: cleanLines,
      divisions: dataResult.divisions,
      hasExternalCopies,
      copies: dataResult.copies,
      files: dataResult.files,
      variables: dataResult.variables,
      variableMap: dataResult.variableMap,
      sections: procResult.sections,
      paragraphs: procResult.paragraphs,
      flowGraph: procResult.flowGraph,
      calls: procResult.calls,
      sqlBlocks: procResult.sqlBlocks,
      cursors: procResult.cursors,
      dataFlows: procResult.dataFlows || [],
      diagnostics,
      summary: {
        errors,
        warnings,
        infos,
        totalVariables: nonFillerVars.length,
        unusedVariables,
        totalParagraphs: procResult.paragraphs.length,
        orphanParagraphs,
        totalCalls: procResult.calls.length,
        totalSql: procResult.sqlBlocks.length,
        totalCopies: dataResult.copies.length,
        totalFiles: dataResult.files.length
      }
    };
  }

  /**
   * Escapes pipe characters and newlines for Markdown tables.
   */
  function mdCell(val) {
    if (val == null || val === '') return '—';
    return String(val).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
  }

  /**
   * Generates a complete Spanish Markdown report from an AnalysisResult.
   */
  function exportMarkdown(result, filename) {
    if (!result) return '';
    const s = result.summary || {};
    const out = [];
    const title = filename || (result.programId ? result.programId + '.cbl' : 'Programa COBOL');
    const now = new Date().toISOString().slice(0, 19).replace('T', ' ');

    out.push('# Informe de Análisis Estático COBOL — ' + title);
    out.push('');
    out.push('> Generado por **Cobolt** (IBM Enterprise COBOL + Oracle Pro*COBOL) · ' + now);
    out.push('');

    // 1. Información del programa y métricas
    out.push('## 1. Resumen del Programa');
    out.push('');
    out.push('| Propiedad | Valor |');
    out.push('| :--- | :--- |');
    out.push('| **Archivo** | `' + mdCell(title) + '` |');
    out.push('| **PROGRAM-ID** | `' + mdCell(result.programId || 'No detectado') + '` |');
    if (result.author) {
      out.push('| **AUTHOR** | ' + mdCell(result.author) + ' |');
    }
    out.push('| **Líneas totales** | ' + result.lineCount + ' |');
    out.push('| **COPY / INCLUDE externos** | ' + (result.hasExternalCopies ? 'Sí (' + s.totalCopies + ')' : 'No (' + s.totalCopies + ')') + ' |');
    out.push('| **Errores / Avisos / Info** | ' + s.errors + ' / ' + s.warnings + ' / ' + s.infos + ' |');
    out.push('| **Variables (sin usar)** | ' + s.totalVariables + ' (' + s.unusedVariables + ') |');
    out.push('| **Párrafos (huérfanos)** | ' + s.totalParagraphs + ' (' + s.orphanParagraphs + ') |');
    out.push('| **Llamadas CALL** | ' + s.totalCalls + ' |');
    out.push('| **Bloques EXEC SQL** | ' + s.totalSql + ' |');
    out.push('| **Ficheros** | ' + s.totalFiles + ' |');
    out.push('');

    // 2. Diagnósticos
    out.push('## 2. Diagnósticos (' + result.diagnostics.length + ')');
    out.push('');
    if (result.diagnostics.length === 0) {
      out.push('No se detectaron problemas ni advertencias en el análisis.');
    } else {
      out.push('| Severidad | Código | Categoría | Línea | Mensaje | Sugerencia |');
      out.push('| :--- | :--- | :--- | ---: | :--- | :--- |');
      const sevLabel = { error: 'Error', warning: 'Aviso', info: 'Info' };
      for (let i = 0; i < result.diagnostics.length; i++) {
        const d = result.diagnostics[i];
        out.push(
          '| ' + (sevLabel[d.severity] || d.severity) +
          ' | `' + d.code + '`' +
          ' | ' + d.category +
          ' | ' + d.line +
          ' | ' + mdCell(d.message) +
          ' | ' + mdCell(d.hint) + ' |'
        );
      }
    }
    out.push('');

    // 3. Variables
    const nonFiller = result.variables.filter(function (v) { return !v.isFiller; });
    out.push('## 3. Variables (' + nonFiller.length + ')');
    out.push('');
    if (nonFiller.length === 0) {
      out.push('No se detectaron variables declaradas.');
    } else {
      out.push('| Línea | Nivel | Nombre | Sección | PIC / USAGE | Bytes | Lecturas | Escrituras | Estado |');
      out.push('| ---: | ---: | :--- | :--- | :--- | ---: | ---: | ---: | :--- |');
      for (let i = 0; i < nonFiller.length; i++) {
        const v = nonFiller[i];
        const picUsage = [v.pic, v.usage].filter(Boolean).join(' ') || 'Grupo';
        const flags = [];
        if (v.inDeclareSection) flags.push('Host SQL');
        if (v.isUnused) flags.push('Sin usar');
        if (v.isUninitialized) flags.push('Sin inicializar');
        if (v.isReadOnly) flags.push('Solo lectura');
        out.push(
          '| ' + v.line +
          ' | ' + String(v.level).padStart(2, '0') +
          ' | `' + mdCell(v.name) + '`' +
          ' | ' + mdCell(v.section) +
          ' | `' + mdCell(picUsage) + '`' +
          ' | ' + (v.size || 0) +
          ' | ' + v.reads.length +
          ' | ' + v.writes.length +
          ' | ' + (flags.length > 0 ? flags.join(', ') : 'OK') + ' |'
        );
      }
    }
    out.push('');

    // 4. Párrafos y Flujo de Control
    out.push('## 4. Párrafos y Flujo de Control (' + result.paragraphs.length + ')');
    out.push('');
    if (result.paragraphs.length === 0) {
      out.push('No se detectaron párrafos en PROCEDURE DIVISION.');
    } else {
      out.push('| Línea | Párrafo | Sección | Líneas | Entrantes | Salientes | SQL | CALL | Estado |');
      out.push('| ---: | :--- | :--- | ---: | ---: | ---: | ---: | ---: | :--- |');
      for (let i = 0; i < result.paragraphs.length; i++) {
        const p = result.paragraphs[i];
        const states = [];
        if (p.isEntry) states.push('Entrada');
        if (p.isOrphan) states.push('Huérfano');
        if (p.hasFallThrough) states.push('Fall-through → ' + p.fallThroughTo);
        out.push(
          '| ' + p.line +
          ' | `' + mdCell(p.name) + '`' +
          ' | ' + mdCell(p.section) +
          ' | ' + p.lineCount +
          ' | ' + p.incoming.length +
          ' | ' + p.outgoing.length +
          ' | ' + p.sqlBlocks.length +
          ' | ' + p.calls.length +
          ' | ' + (states.length > 0 ? states.join(', ') : 'Normal') + ' |'
        );
      }
    }
    out.push('');

    // 5. Llamadas CALL
    out.push('## 5. Llamadas a Subprogramas — CALL (' + result.calls.length + ')');
    out.push('');
    if (result.calls.length === 0) {
      out.push('No se detectaron sentencias CALL.');
    } else {
      out.push('| Línea | Destino | Tipo | Párrafo | USING | RETURNING |');
      out.push('| ---: | :--- | :--- | :--- | :--- | :--- |');
      for (let i = 0; i < result.calls.length; i++) {
        const c = result.calls[i];
        out.push(
          '| ' + c.line +
          ' | `' + mdCell(c.target) + '`' +
          ' | ' + (c.isDynamic ? 'Dinámica' : 'Estática') +
          ' | `' + mdCell(c.paragraph) + '`' +
          ' | ' + mdCell(c.using.join(', ')) +
          ' | ' + mdCell(c.returning) + ' |'
        );
      }
    }
    out.push('');

    // 6. COPY e INCLUDE
    out.push('## 6. COPY y EXEC SQL INCLUDE (' + result.copies.length + ')');
    out.push('');
    if (result.copies.length === 0) {
      out.push('No se detectaron sentencias COPY ni EXEC SQL INCLUDE.');
    } else {
      out.push('| Línea | Tipo | Nombre | REPLACING |');
      out.push('| ---: | :--- | :--- | :--- |');
      for (let i = 0; i < result.copies.length; i++) {
        const cp = result.copies[i];
        out.push(
          '| ' + cp.line +
          ' | ' + cp.kind +
          ' | `' + mdCell(cp.name) + '`' +
          ' | ' + mdCell(cp.replacing) + ' |'
        );
      }
    }
    out.push('');

    // 7. Oracle Pro*COBOL (EXEC SQL & Cursores)
    out.push('## 7. Oracle Pro*COBOL — EXEC SQL (' + result.sqlBlocks.length + ')');
    out.push('');
    if (result.sqlBlocks.length === 0) {
      out.push('No se detectaron bloques EXEC SQL.');
    } else {
      out.push('| Líneas | Operación | Párrafo | Tablas / Cursor | Variables Host | SQLCODE |');
      out.push('| :--- | :--- | :--- | :--- | :--- | :--- |');
      for (let i = 0; i < result.sqlBlocks.length; i++) {
        const b = result.sqlBlocks[i];
        const range = b.startLine === b.endLine ? String(b.startLine) : (b.startLine + '-' + b.endLine);
        const target = b.cursorName
          ? (b.tables.length > 0 ? b.cursorName + ' (' + b.tables.join(', ') + ')' : b.cursorName)
          : b.tables.join(', ');
        const hvs = b.hostVars.map(function (h) { return ':' + h.name; }).join(', ');
        const sqlCodeStatus = !b.needsSqlCodeCheck ? 'N/A' : (b.checksSqlCode ? 'OK' : 'Sin control');
        out.push(
          '| ' + range +
          ' | ' + b.operation +
          ' | `' + mdCell(b.paragraph) + '`' +
          ' | ' + mdCell(target) +
          ' | ' + mdCell(hvs) +
          ' | ' + sqlCodeStatus + ' |'
        );
      }
    }
    out.push('');

    if (result.cursors.length > 0) {
      out.push('### Cursores Oracle (' + result.cursors.length + ')');
      out.push('');
      out.push('| Cursor | DECLARE | OPEN | FETCH | CLOSE | Tablas | Estado |');
      out.push('| :--- | ---: | :--- | :--- | :--- | :--- | :--- |');
      for (let i = 0; i < result.cursors.length; i++) {
        const cur = result.cursors[i];
        out.push(
          '| `' + mdCell(cur.name) + '`' +
          ' | ' + (cur.declareLine || '—') +
          ' | ' + mdCell(cur.openLines.join(', ')) +
          ' | ' + mdCell(cur.fetchLines.join(', ')) +
          ' | ' + mdCell(cur.closeLines.join(', ')) +
          ' | ' + mdCell(cur.tables.join(', ')) +
          ' | ' + (cur.isClosed ? 'Cerrado' : 'Sin CLOSE') + ' |'
        );
      }
      out.push('');
    }

    // 8. Ficheros
    out.push('## 8. Ficheros (' + result.files.length + ')');
    out.push('');
    if (result.files.length === 0) {
      out.push('No se detectaron ficheros declarados.');
    } else {
      out.push('| Fichero | ASSIGN TO | Organización | FILE STATUS | Registros | OPEN | CLOSE | Operaciones |');
      out.push('| :--- | :--- | :--- | :--- | :--- | :--- | :--- | ---: |');
      for (let i = 0; i < result.files.length; i++) {
        const f = result.files[i];
        out.push(
          '| `' + mdCell(f.name) + '`' +
          ' | `' + mdCell(f.assignTo) + '`' +
          ' | ' + mdCell(f.organization) +
          ' | `' + mdCell(f.fileStatus) + '`' +
          ' | ' + mdCell(f.recordNames.join(', ')) +
          ' | ' + (f.isOpened ? 'Sí' : 'No') +
          ' | ' + (f.isClosed ? 'Sí' : 'No') +
          ' | ' + f.operations.length + ' |'
        );
      }
    }
    out.push('');

    return out.join('\n');
  }

  /**
   * Generates a pretty-printed JSON export omitting the verbose per-line array.
   */
  function exportJSON(result, filename) {
    if (!result) return '{}';
    const payload = {
      meta: {
        tool: 'Cobolt',
        version: Cobolt.VERSION || '1.0.0',
        filename: filename || (result.programId ? result.programId + '.cbl' : 'programa.cbl'),
        analyzedAt: new Date().toISOString()
      },
      programId: result.programId,
      author: result.author,
      lineCount: result.lineCount,
      divisions: result.divisions,
      hasExternalCopies: result.hasExternalCopies,
      summary: result.summary,
      diagnostics: result.diagnostics,
      copies: result.copies,
      files: result.files,
      variables: result.variables,
      sections: result.sections,
      paragraphs: result.paragraphs,
      flowGraph: result.flowGraph,
      calls: result.calls,
      sqlBlocks: result.sqlBlocks,
      cursors: result.cursors
    };
    return JSON.stringify(payload, null, 2);
  }

  /**
   * Computes direct and indirect Data Lineage (upstream sources & downstream targets) for a variable.
   */
  function getVariableLineage(analysis, varName) {
    const empty = { upstream: [], downstream: [], indirectUpstream: [], indirectDownstream: [] };
    if (!analysis || !varName) return empty;

    const up = String(varName).trim().toUpperCase();
    const flows = Array.isArray(analysis.dataFlows) ? analysis.dataFlows : [];
    const varList = analysis.variableMap && analysis.variableMap[up];
    const targetVar = Array.isArray(varList) && varList.length > 0 ? varList[0] : null;
    const ancestors = (targetVar && Array.isArray(targetVar.parentPath))
      ? targetVar.parentPath.map(function (p) { return String(p).toUpperCase(); })
      : [];

    const upstream = [];
    const downstream = [];
    const directUpKeys = new Set();
    const directDownKeys = new Set();

    for (let i = 0; i < flows.length; i++) {
      const f = flows[i];
      if (!f) continue;
      if (f.fromKind === 'var' && f.toKind === 'var' && f.from === f.to) continue;

      if (f.toKind === 'var' && f.to === up) {
        upstream.push(Object.assign({}, f));
        directUpKeys.add(f.fromKind + '|' + f.from);
      } else if (f.toKind === 'var' && f.fromKind !== 'var' && ancestors.indexOf(f.to) !== -1) {
        upstream.push(Object.assign({ viaGroup: f.to }, f));
        directUpKeys.add(f.fromKind + '|' + f.from);
      }

      if (f.fromKind === 'var' && f.from === up) {
        downstream.push(Object.assign({}, f));
        directDownKeys.add(f.toKind + '|' + f.to);
      } else if (f.fromKind === 'var' && f.toKind !== 'var' && ancestors.indexOf(f.from) !== -1) {
        downstream.push(Object.assign({ viaGroup: f.from }, f));
        directDownKeys.add(f.toKind + '|' + f.to);
      }
    }

    // BFS up to depth 4 across var <-> var edges to surface indirect sources & sinks
    function traceIndirect(direction) {
      const results = [];
      const seenResult = new Set();
      const visitedVars = new Set([up]);
      const directSet = direction === 'up' ? directUpKeys : directDownKeys;
      const queue = [{ name: up, hops: 0, via: null }];

      while (queue.length > 0) {
        const cur = queue.shift();
        if (cur.hops >= 4) continue;

        for (let i = 0; i < flows.length; i++) {
          const f = flows[i];
          if (!f) continue;

          if (direction === 'up' && f.toKind === 'var' && f.to === cur.name) {
            if (f.fromKind === 'var') {
              if (!visitedVars.has(f.from)) {
                visitedVars.add(f.from);
                const viaName = cur.via || f.from;
                if (cur.hops >= 1) {
                  const rKey = 'var|' + f.from;
                  if (!directSet.has(rKey) && !seenResult.has(rKey)) {
                    seenResult.add(rKey);
                    results.push({ kind: 'var', name: f.from, via: viaName, hops: cur.hops + 1, verb: f.verb, line: f.line });
                  }
                }
                queue.push({ name: f.from, hops: cur.hops + 1, via: viaName });
              }
            } else if (cur.hops >= 1) {
              const rKey = f.fromKind + '|' + f.from;
              if (!directSet.has(rKey) && !seenResult.has(rKey)) {
                seenResult.add(rKey);
                results.push({ kind: f.fromKind, name: f.from, via: cur.name, hops: cur.hops + 1, verb: f.verb, line: f.line });
              }
            }
          } else if (direction === 'down' && f.fromKind === 'var' && f.from === cur.name) {
            if (f.toKind === 'var') {
              if (!visitedVars.has(f.to)) {
                visitedVars.add(f.to);
                const viaName = cur.via || f.to;
                if (cur.hops >= 1) {
                  const rKey = 'var|' + f.to;
                  if (!directSet.has(rKey) && !seenResult.has(rKey)) {
                    seenResult.add(rKey);
                    results.push({ kind: 'var', name: f.to, via: viaName, hops: cur.hops + 1, verb: f.verb, line: f.line });
                  }
                }
                queue.push({ name: f.to, hops: cur.hops + 1, via: viaName });
              }
            } else if (cur.hops >= 1) {
              const rKey = f.toKind + '|' + f.to;
              if (!directSet.has(rKey) && !seenResult.has(rKey)) {
                seenResult.add(rKey);
                results.push({ kind: f.toKind, name: f.to, via: cur.name, hops: cur.hops + 1, verb: f.verb, line: f.line });
              }
            }
          }
        }
      }
      return results;
    }

    return {
      upstream: upstream,
      downstream: downstream,
      indirectUpstream: traceIndirect('up'),
      indirectDownstream: traceIndirect('down')
    };
  }

  Analyzer.analyze = analyze;
  Analyzer.getVariableLineage = getVariableLineage;
  Analyzer.exportMarkdown = exportMarkdown;
  Analyzer.exportJSON = exportJSON;
})(window.Cobolt);
