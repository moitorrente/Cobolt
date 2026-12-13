/**
 * Cobolt — Panel de Llamadas CALL, Oracle Pro*COBOL (EXEC SQL), COPY/INCLUDE y Ficheros I/O
 */
(function (Cobolt) {
  'use strict';

  Cobolt.UI = Cobolt.UI || {};

  const esc = Cobolt.Utils.escapeHtml;

  const SUBFILTERS = [
    { id: 'all', label: 'Todo' },
    { id: 'calls', label: 'CALL' },
    { id: 'sql', label: 'Oracle SQL' },
    { id: 'copies', label: 'COPY / INCLUDE' },
    { id: 'files', label: 'Ficheros' }
  ];

  function asArray(val) {
    return Array.isArray(val) ? val : [];
  }

  function formatParamList(val) {
    if (!val) return '';
    if (Array.isArray(val)) return val.join(', ');
    return String(val);
  }

  Cobolt.UI.CallsSqlPanel = {
    _container: null,
    _callbacks: {},
    _analysis: null,
    _filter: 'all',

    init(container, callbacks) {
      this._container = container;
      this._callbacks = callbacks || {};
      this._bindEvents();
      this.render();
    },

    update(analysis) {
      this._analysis = analysis || null;
      this.render();
    },

    _bindEvents() {
      if (!this._container) return;

      this._container.addEventListener('click', (e) => {
        const filterBtn = e.target.closest('[data-cs-filter]');
        if (filterBtn) {
          this._filter = filterBtn.getAttribute('data-cs-filter') || 'all';
          this.render();
          return;
        }

        const varBtn = e.target.closest('[data-inspect-var]');
        if (varBtn) {
          e.stopPropagation();
          const varName = varBtn.getAttribute('data-inspect-var');
          if (this._callbacks.onSelectVariable) {
            this._callbacks.onSelectVariable(varName);
          }
          return;
        }

        const jumpEl = e.target.closest('[data-jump-line]');
        if (jumpEl) {
          const line = parseInt(jumpEl.getAttribute('data-jump-line'), 10);
          if (line > 0 && this._callbacks.onJump) {
            this._callbacks.onJump(line, 1);
          }
        }
      });
    },

    render() {
      if (!this._container) return;

      const calls = asArray(this._analysis && this._analysis.calls);
      const sqlBlocks = asArray(this._analysis && this._analysis.sqlBlocks);
      const cursors = asArray(this._analysis && this._analysis.cursors);
      const copies = asArray(this._analysis && this._analysis.copies);
      const files = asArray(this._analysis && this._analysis.files);

      const counts = {
        all: calls.length + sqlBlocks.length + copies.length + files.length,
        calls: calls.length,
        sql: sqlBlocks.length,
        copies: copies.length,
        files: files.length
      };

      const pillsHtml = SUBFILTERS.map((f) => {
        const active = this._filter === f.id ? ' active' : '';
        return (
          '<button type="button" class="filter-pill' + active + '" data-cs-filter="' + f.id + '">' +
            esc(f.label) + ' (' + counts[f.id] + ')' +
          '</button>'
        );
      }).join('');

      let bodyHtml = '';
      if (counts.all === 0) {
        bodyHtml =
          '<div class="empty-state">' +
            '<strong>Sin llamadas ni dependencias</strong>' +
            '<span>No se detectaron CALL, bloques EXEC SQL, COPY/INCLUDE ni ficheros.</span>' +
          '</div>';
      } else {
        const showCalls = this._filter === 'all' || this._filter === 'calls';
        const showSql = this._filter === 'all' || this._filter === 'sql';
        const showCopies = this._filter === 'all' || this._filter === 'copies';
        const showFiles = this._filter === 'all' || this._filter === 'files';

        if (showCalls && (calls.length > 0 || this._filter === 'calls')) {
          bodyHtml += this._renderCallsSection(calls);
        }
        if (showSql && (sqlBlocks.length > 0 || cursors.length > 0 || this._filter === 'sql')) {
          bodyHtml += this._renderSqlSection(cursors, sqlBlocks);
        }
        if (showCopies && (copies.length > 0 || this._filter === 'copies')) {
          bodyHtml += this._renderCopiesSection(copies);
        }
        if (showFiles && (files.length > 0 || this._filter === 'files')) {
          bodyHtml += this._renderFilesSection(files);
        }
      }

      this._container.innerHTML =
        '<div class="panel-toolbar">' +
          '<div class="filter-pills" role="group" aria-label="Filtrar categoría">' +
            pillsHtml +
          '</div>' +
        '</div>' +
        '<div class="panel-scroll">' +
          bodyHtml +
        '</div>';
    },

    _renderCallsSection(calls) {
      let content = '';
      if (calls.length === 0) {
        content = '<div class="muted-text" style="padding:4px 6px">No se detectaron sentencias CALL.</div>';
      } else {
        content = calls.map((c) => {
          const target = c.isDynamic
            ? String(c.target || '')
            : "'" + String(c.target || '').replace(/^['"]|['"]$/g, '') + "'";
          const usingStr = formatParamList(c.using);
          const retStr = formatParamList(c.returning);
          return (
            '<div class="calls-card" role="button" tabindex="0" data-jump-line="' + esc(c.line) + '">' +
              '<div class="card-header">' +
                '<div style="display:flex;align-items:center;gap:6px;min-width:0">' +
                  '<span class="card-title">' + esc(target) + '</span>' +
                  (c.isDynamic
                    ? '<span class="badge badge-warn">Dinámica</span>'
                    : '<span class="badge badge-info">Estática</span>') +
                '</div>' +
                '<span class="diag-line">Ln ' + esc(c.line) + '</span>' +
              '</div>' +
              '<div class="card-meta">' +
                (c.paragraph ? '<span>Párrafo: ' + esc(c.paragraph) + '</span>' : '') +
                (usingStr ? '<span>USING: ' + esc(usingStr) + '</span>' : '') +
                (retStr ? '<span>RETURNING: ' + esc(retStr) + '</span>' : '') +
              '</div>' +
            '</div>'
          );
        }).join('');
      }

      return (
        '<section class="calls-section">' +
          '<div class="section-header">' +
            '<span>Llamadas CALL</span>' +
            '<span class="section-count">' + calls.length + '</span>' +
          '</div>' +
          content +
        '</section>'
      );
    },

    _renderSqlSection(cursors, sqlBlocks) {
      let content = '';

      if (cursors.length === 0 && sqlBlocks.length === 0) {
        content = '<div class="muted-text" style="padding:4px 6px">No se detectaron bloques EXEC SQL.</div>';
      } else {
        if (cursors.length > 0) {
          content += '<div class="impact-label" style="margin:2px 4px">Cursores Oracle (' + cursors.length + ')</div>';
          content += cursors.map((cur) => {
            const openLines = asArray(cur.openLines);
            const fetchLines = asArray(cur.fetchLines);
            const closeLines = asArray(cur.closeLines);
            const tables = asArray(cur.tables);
            const leaked = openLines.length > 0 && !cur.isClosed;

            const statusPill = leaked
              ? '<span class="status-pill-warn">Sin CLOSE ⚠</span>'
              : (cur.isClosed
                  ? '<span class="status-pill-ok">Cerrado ✓</span>'
                  : '<span class="badge badge-unused">Declarado</span>');

            const mainLine = cur.declareLine || openLines[0] || 1;
            const renderLineChips = (label, lines) => {
              if (!lines.length) return '<span>' + label + ': —</span>';
              return (
                '<span>' + label + ': ' +
                lines.map((l) => (
                  '<button type="button" class="mini-btn" style="height:18px;font-size:10px;padding:0 5px" data-jump-line="' + esc(l) + '">Ln ' + esc(l) + '</button>'
                )).join(' ') +
                '</span>'
              );
            };

            return (
              '<div class="sql-card" data-jump-line="' + esc(mainLine) + '">' +
                '<div class="card-header">' +
                  '<div style="display:flex;align-items:center;gap:6px;min-width:0">' +
                    '<span class="badge badge-sql">CURSOR</span>' +
                    '<span class="card-title">' + esc(cur.name) + '</span>' +
                    statusPill +
                  '</div>' +
                  '<span class="diag-line">Ln ' + esc(mainLine) + '</span>' +
                '</div>' +
                '<div class="card-meta">' +
                  (tables.length ? '<span>Tablas: ' + esc(tables.join(', ')) + '</span>' : '') +
                  renderLineChips('OPEN', openLines) +
                  renderLineChips('FETCH', fetchLines) +
                  renderLineChips('CLOSE', closeLines) +
                '</div>' +
              '</div>'
            );
          }).join('');
        }

        if (sqlBlocks.length > 0) {
          content += '<div class="impact-label" style="margin:6px 4px 2px">Operaciones EXEC SQL (' + sqlBlocks.length + ')</div>';
          content += sqlBlocks.map((b) => {
            const tables = asArray(b.tables);
            const hostVars = asArray(b.hostVars);
            const rangeLabel = (b.endLine && b.endLine !== b.startLine)
              ? 'Ln ' + b.startLine + '–' + b.endLine
              : 'Ln ' + b.startLine;

            let sqlCodePill = '';
            if (b.checksSqlCode) {
              sqlCodePill = '<span class="status-pill-ok">SQLCODE ✓</span>';
            } else if (b.needsSqlCodeCheck) {
              sqlCodePill = '<span class="status-pill-warn">Sin SQLCODE ⚠</span>';
            }

            const pairedIndicators = new Set(
              hostVars
                .filter((hv) => hv && hv.indicator)
                .map((hv) => String(hv.indicator).toUpperCase())
            );
            const displayHostVars = hostVars.filter((hv) => {
              if (!hv || typeof hv === 'string') return true;
              if (hv.role === 'INDICATOR' && pairedIndicators.has(String(hv.name || '').toUpperCase())) {
                return false;
              }
              return true;
            });

            const hvHtml = displayHostVars.length
              ? '<div class="impact-chips">' +
                displayHostVars.map((hv) => {
                  const hvName = typeof hv === 'string' ? hv : (hv && hv.name ? hv.name : '');
                  const ind = hv && hv.indicator ? ' :' + hv.indicator : '';
                  const role = hv && hv.role ? ' (' + hv.role + ')' : '';
                  return (
                    '<button type="button" class="impact-chip impact-chip-call" data-inspect-var="' + esc(hvName) + '" title="Ver variable ' + esc(hvName) + esc(role) + '">' +
                      ':' + esc(hvName) + esc(ind) +
                    '</button>'
                  );
                }).join('') +
                '</div>'
              : '';

            return (
              '<div class="sql-card" role="button" tabindex="0" data-jump-line="' + esc(b.startLine) + '">' +
                '<div class="card-header">' +
                  '<div style="display:flex;align-items:center;gap:6px;min-width:0;flex-wrap:wrap">' +
                    '<span class="badge badge-sql">' + esc(b.operation || 'SQL') + '</span>' +
                    (b.cursorName ? '<span class="card-title">' + esc(b.cursorName) + '</span>' : '') +
                    sqlCodePill +
                  '</div>' +
                  '<span class="diag-line">' + esc(rangeLabel) + '</span>' +
                '</div>' +
                '<div class="card-meta">' +
                  (b.paragraph ? '<span>Párrafo: ' + esc(b.paragraph) + '</span>' : '') +
                  (tables.length ? '<span>Tablas: ' + esc(tables.join(', ')) + '</span>' : '') +
                '</div>' +
                hvHtml +
              '</div>'
            );
          }).join('');
        }
      }

      return (
        '<section class="calls-section">' +
          '<div class="section-header">' +
            '<span>Oracle Pro*COBOL (EXEC SQL)</span>' +
            '<span class="section-count">' + sqlBlocks.length + '</span>' +
          '</div>' +
          content +
        '</section>'
      );
    },

    _renderCopiesSection(copies) {
      let content = '';
      if (copies.length === 0) {
        content = '<div class="muted-text" style="padding:4px 6px">Sin dependencias COPY ni EXEC SQL INCLUDE.</div>';
      } else {
        content = copies.map((cp) => {
          const kind = String(cp.kind || 'COPY').toUpperCase();
          return (
            '<div class="copy-card" role="button" tabindex="0" data-jump-line="' + esc(cp.line) + '">' +
              '<div class="card-header">' +
                '<div style="display:flex;align-items:center;gap:6px;min-width:0">' +
                  '<span class="badge ' + (kind.includes('SQL') || kind.includes('INCLUDE') ? 'badge-sql' : 'badge-info') + '">' + esc(kind) + '</span>' +
                  '<span class="card-title">' + esc(cp.name) + '</span>' +
                '</div>' +
                '<span class="diag-line">Ln ' + esc(cp.line) + '</span>' +
              '</div>' +
              (cp.replacing
                ? '<div class="card-meta"><span>REPLACING: ' + esc(cp.replacing) + '</span></div>'
                : '') +
            '</div>'
          );
        }).join('');
      }

      return (
        '<section class="calls-section">' +
          '<div class="section-header">' +
            '<span>Dependencias Externas (COPY / INCLUDE)</span>' +
            '<span class="section-count">' + copies.length + '</span>' +
          '</div>' +
          content +
        '</section>'
      );
    },

    _renderFilesSection(files) {
      let content = '';
      if (files.length === 0) {
        content = '<div class="muted-text" style="padding:4px 6px">No se detectaron ficheros (SELECT / FD).</div>';
      } else {
        content = files.map((f) => {
          const ops = asArray(f.operations);
          const leaked = f.isOpened && !f.isClosed;
          const statusPill = leaked
            ? '<span class="status-pill-warn">Sin CLOSE ⚠</span>'
            : (f.isOpened && f.isClosed
                ? '<span class="status-pill-ok">Cerrado ✓</span>'
                : '<span class="badge badge-unused">Sin OPEN</span>');

          const mainLine = f.selectLine || f.fdLine || 1;
          const opsHtml = ops.length
            ? '<div class="impact-chips">' +
              ops.map((op) => {
                const label = op.type + (op.mode ? ' ' + op.mode : '');
                return (
                  '<button type="button" class="impact-chip" data-jump-line="' + esc(op.line) + '" title="' + esc(op.paragraph || '') + '">' +
                    '<span>' + esc(label) + '</span>' +
                    '<span class="muted-text">Ln ' + esc(op.line) + '</span>' +
                  '</button>'
                );
              }).join('') +
              '</div>'
            : '<div class="muted-text">Sin operaciones de E/S registradas</div>';

          return (
            '<div class="file-card" role="button" tabindex="0" data-jump-line="' + esc(mainLine) + '">' +
              '<div class="card-header">' +
                '<div style="display:flex;align-items:center;gap:6px;min-width:0">' +
                  '<span class="card-title">' + esc(f.name) + '</span>' +
                  statusPill +
                '</div>' +
                '<span class="diag-line">Ln ' + esc(mainLine) + '</span>' +
              '</div>' +
              '<div class="card-meta">' +
                (f.assignTo ? '<span>ASSIGN TO: ' + esc(f.assignTo) + '</span>' : '') +
                (f.organization ? '<span>ORG: ' + esc(f.organization) + '</span>' : '') +
                (f.fileStatus
                  ? '<span>FILE STATUS: <button type="button" class="mini-btn" style="height:18px;font-size:10px;padding:0 5px" data-inspect-var="' + esc(f.fileStatus) + '">' + esc(f.fileStatus) + '</button></span>'
                  : '') +
              '</div>' +
              opsHtml +
            '</div>'
          );
        }).join('');
      }

      return (
        '<section class="calls-section">' +
          '<div class="section-header">' +
            '<span>Ficheros (I/O)</span>' +
            '<span class="section-count">' + files.length + '</span>' +
          '</div>' +
          content +
        '</section>'
      );
    }
  };
})(window.Cobolt);
