/**
 * Cobolt — Panel de Párrafos, Secciones e Impacto
 * Índice estructurado de PROCEDURE DIVISION con panel de impacto interactivo y acceso al grafo.
 */
(function (Cobolt) {
  'use strict';

  Cobolt.UI = Cobolt.UI || {};

  const esc = Cobolt.Utils.escapeHtml;

  const FILTERS = [
    { id: 'all', label: 'Todos' },
    { id: 'orphan', label: 'Huérfanos' },
    { id: 'sqlcall', label: 'Con SQL/CALL' }
  ];

  function getParagraphSqlBlocks(p, analysis) {
    if (Array.isArray(p.sqlBlocks) && p.sqlBlocks.length > 0) {
      if (typeof p.sqlBlocks[0] === 'object') return p.sqlBlocks;
      if (typeof p.sqlBlocks[0] === 'number' && analysis && Array.isArray(analysis.sqlBlocks)) {
        const out = [];
        for (let i = 0; i < p.sqlBlocks.length; i++) {
          const blk = analysis.sqlBlocks[p.sqlBlocks[i]];
          if (blk) out.push(blk);
        }
        return out;
      }
    }
    const allSql = (analysis && Array.isArray(analysis.sqlBlocks)) ? analysis.sqlBlocks : [];
    const pName = Cobolt.Utils.normalizeIdentifier(p.name);
    return allSql.filter((b) => Cobolt.Utils.normalizeIdentifier(b.paragraph) === pName);
  }

  function getParagraphCalls(p, analysis) {
    if (Array.isArray(p.calls) && p.calls.length > 0) {
      if (typeof p.calls[0] === 'object') return p.calls;
      if (typeof p.calls[0] === 'number' && analysis && Array.isArray(analysis.calls)) {
        const out = [];
        for (let i = 0; i < p.calls.length; i++) {
          const call = analysis.calls[p.calls[i]];
          if (call) out.push(call);
        }
        return out;
      }
    }
    const allCalls = (analysis && Array.isArray(analysis.calls)) ? analysis.calls : [];
    const pName = Cobolt.Utils.normalizeIdentifier(p.name);
    return allCalls.filter((c) => Cobolt.Utils.normalizeIdentifier(c.paragraph) === pName);
  }

  function hasSqlOrCall(p, analysis) {
    if ((Array.isArray(p.sqlBlocks) && p.sqlBlocks.length > 0) || (Array.isArray(p.calls) && p.calls.length > 0)) {
      return true;
    }
    return getParagraphSqlBlocks(p, analysis).length > 0 || getParagraphCalls(p, analysis).length > 0;
  }

  function extractVarNames(list) {
    if (!Array.isArray(list)) return [];
    const seen = new Set();
    const out = [];
    list.forEach((item) => {
      const name = typeof item === 'string' ? item : (item && item.name ? item.name : '');
      if (!name) return;
      const key = Cobolt.Utils.normalizeIdentifier(name);
      if (seen.has(key)) return;
      seen.add(key);
      out.push(name);
    });
    return out;
  }

  function formatEdgeType(type) {
    const t = String(type || 'PERFORM').toUpperCase();
    if (t.includes('THRU')) return 'THRU';
    if (t.includes('GO')) return 'GO TO';
    if (t.includes('FALL')) return 'FALL-THROUGH';
    return 'PERFORM';
  }

  Cobolt.UI.ParagraphsPanel = {
    _container: null,
    _callbacks: {},
    _analysis: null,
    _query: '',
    _filter: 'all',
    _selectedName: null,

    init(container, callbacks) {
      this._container = container;
      this._callbacks = callbacks || {};
      this._bindEvents();
      this.render();
    },

    update(analysis) {
      this._analysis = analysis || null;
      if (this._selectedName && this._analysis && Array.isArray(this._analysis.paragraphs)) {
        const exists = this._analysis.paragraphs.some(
          (p) => Cobolt.Utils.normalizeIdentifier(p.name) === Cobolt.Utils.normalizeIdentifier(this._selectedName)
        );
        if (!exists) this._selectedName = null;
      }
      this.render();
    },

    selectParagraph(name, options) {
      if (!this._analysis || !Array.isArray(this._analysis.paragraphs) || !name) return;
      const opts = options || {};
      const key = Cobolt.Utils.normalizeIdentifier(name);
      const found = this._analysis.paragraphs.find((p) => Cobolt.Utils.normalizeIdentifier(p.name) === key);
      if (!found) return;

      if (!this._matchesFilters(found)) {
        this._filter = 'all';
        this._query = '';
      }
      this._selectedName = found.name;
      this.render();

      if (opts.jump !== false && found.line > 0 && this._callbacks.onJump) {
        this._callbacks.onJump(found.line, 1);
      }

      if (this._container) {
        const safeName = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(found.name) : found.name;
        const row = this._container.querySelector('[data-para-name="' + safeName + '"]');
        if (row && typeof row.scrollIntoView === 'function') {
          row.scrollIntoView({ block: 'center', behavior: 'smooth' });
        }
      }
    },

    _matchesFilters(p) {
      if (!p) return false;
      if (this._filter === 'orphan' && !p.isOrphan) return false;
      if (this._filter === 'sqlcall' && !hasSqlOrCall(p, this._analysis)) return false;
      if (this._query) {
        const q = this._query.toLowerCase();
        const nameMatch = String(p.name || '').toLowerCase().includes(q);
        const secMatch = String(p.section || '').toLowerCase().includes(q);
        if (!nameMatch && !secMatch) return false;
      }
      return true;
    },

    _countByFilter(paragraphs, filterId) {
      if (!Array.isArray(paragraphs)) return 0;
      if (filterId === 'all') return paragraphs.length;
      if (filterId === 'orphan') return paragraphs.filter((p) => p.isOrphan).length;
      if (filterId === 'sqlcall') return paragraphs.filter((p) => hasSqlOrCall(p, this._analysis)).length;
      return 0;
    },

    _bindEvents() {
      if (!this._container) return;

      this._container.addEventListener('input', (e) => {
        if (e.target && e.target.matches('[data-para-search]')) {
          this._query = e.target.value || '';
          this._renderList();
        }
      });

      this._container.addEventListener('click', (e) => {
        const graphBtn = e.target.closest('[data-open-graph]');
        if (graphBtn) {
          if (this._callbacks.onOpenGraph) {
            this._callbacks.onOpenGraph(this._selectedName || null);
          }
          return;
        }

        const filterBtn = e.target.closest('[data-para-filter]');
        if (filterBtn) {
          this._filter = filterBtn.getAttribute('data-para-filter') || 'all';
          this.render();
          return;
        }

        const clearBtn = e.target.closest('[data-para-clear]');
        if (clearBtn) {
          this._filter = 'all';
          this._query = '';
          this.render();
          return;
        }

        const closeImpact = e.target.closest('[data-impact-close]');
        if (closeImpact) {
          this._selectedName = null;
          this._renderList();
          return;
        }

        const targetParaBtn = e.target.closest('[data-select-para]');
        if (targetParaBtn) {
          const targetName = targetParaBtn.getAttribute('data-select-para');
          const lineAttr = parseInt(targetParaBtn.getAttribute('data-jump-line'), 10);
          const allParas = (this._analysis && this._analysis.paragraphs) || [];
          const found = allParas.find(
            (p) => Cobolt.Utils.normalizeIdentifier(p.name) === Cobolt.Utils.normalizeIdentifier(targetName)
          );
          if (found) {
            this._selectedName = found.name;
            this._renderList();
            if (this._callbacks.onJump) {
              this._callbacks.onJump(lineAttr > 0 ? lineAttr : found.line, 1);
            }
          } else if (lineAttr > 0 && this._callbacks.onJump) {
            this._callbacks.onJump(lineAttr, 1);
          }
          return;
        }

        const varBtn = e.target.closest('[data-inspect-var]');
        if (varBtn) {
          const varName = varBtn.getAttribute('data-inspect-var');
          if (this._callbacks.onSelectVariable) {
            this._callbacks.onSelectVariable(varName);
          } else if (this._analysis && this._analysis.variableMap) {
            const list = this._analysis.variableMap[Cobolt.Utils.normalizeIdentifier(varName)];
            if (list && list[0] && list[0].line > 0 && this._callbacks.onJump) {
              this._callbacks.onJump(list[0].line, 1);
            }
          }
          return;
        }

        const jumpBtn = e.target.closest('[data-jump-line]');
        if (jumpBtn) {
          const line = parseInt(jumpBtn.getAttribute('data-jump-line'), 10);
          if (line > 0 && this._callbacks.onJump) {
            this._callbacks.onJump(line, 1);
          }
          return;
        }

        const renameBtn = e.target.closest('[data-para-rename]');
        if (renameBtn) {
          const paraName = renameBtn.getAttribute('data-para-rename');
          if (paraName && this._callbacks.onRenameParagraph) {
            this._callbacks.onRenameParagraph(paraName);
          }
          return;
        }

        const row = e.target.closest('[data-para-name]');
        if (row) {
          const name = row.getAttribute('data-para-name');
          const allParas = (this._analysis && this._analysis.paragraphs) || [];
          const found = allParas.find((p) => p.name === name);
          if (found) {
            this._selectedName = (this._selectedName === found.name) ? null : found.name;
            if (found.line > 0 && this._callbacks.onJump) {
              this._callbacks.onJump(found.line, 1);
            }
            this._renderList();
          }
        }
      });
    },

    render() {
      if (!this._container) return;
      const paragraphs = (this._analysis && Array.isArray(this._analysis.paragraphs))
        ? this._analysis.paragraphs
        : [];

      const pillsHtml = FILTERS.map((f) => {
        const count = this._countByFilter(paragraphs, f.id);
        const active = this._filter === f.id ? ' active' : '';
        return (
          '<button type="button" class="filter-pill' + active + '" data-para-filter="' + f.id + '">' +
            esc(f.label) + ' (' + count + ')' +
          '</button>'
        );
      }).join('');

      this._container.innerHTML =
        '<div class="panel-toolbar">' +
          '<div style="display:flex;gap:6px;align-items:center">' +
            '<input type="search" class="panel-search-input" data-para-search ' +
              'placeholder="Filtrar párrafos o secciones…" value="' + esc(this._query) + '" aria-label="Filtrar párrafos">' +
            '<button type="button" class="btn btn-primary btn-sm" style="flex-shrink:0" data-open-graph title="Abrir grafo interactivo de flujo">' +
              'Ver grafo de flujo' +
            '</button>' +
          '</div>' +
          '<div class="filter-pills" role="group" aria-label="Filtros de párrafos">' +
            pillsHtml +
          '</div>' +
        '</div>' +
        '<div class="panel-scroll" data-para-list></div>';

      this._renderList();
    },

    _renderList() {
      if (!this._container) return;
      const listHost = this._container.querySelector('[data-para-list]');
      if (!listHost) return;

      const allParas = (this._analysis && Array.isArray(this._analysis.paragraphs))
        ? this._analysis.paragraphs
        : [];

      if (allParas.length === 0) {
        listHost.innerHTML =
          '<div class="empty-state">' +
            '<strong>Sin párrafos detectados</strong>' +
            '<span>Añade párrafos en PROCEDURE DIVISION para analizar el flujo.</span>' +
          '</div>';
        return;
      }

      const filtered = allParas.filter((p) => this._matchesFilters(p));
      if (filtered.length === 0) {
        listHost.innerHTML =
          '<div class="empty-state">' +
            '<strong>Sin coincidencias</strong>' +
            '<span>Ningún párrafo coincide con el filtro actual.</span>' +
            '<button type="button" class="mini-btn" data-para-clear>Mostrar todos</button>' +
          '</div>';
        return;
      }

      const hasNamedSections = filtered.some((p) => p.section && String(p.section).trim() !== '');
      let html = '<div class="para-list">';
      let currentSection = null;

      filtered.forEach((p) => {
        const secLabel = p.section ? String(p.section) : 'PROCEDURE DIVISION';
        if (hasNamedSections && secLabel !== currentSection) {
          currentSection = secLabel;
          const secObj = (this._analysis && Array.isArray(this._analysis.sections))
            ? this._analysis.sections.find((s) => s.name === p.section)
            : null;
          html +=
            '<div class="section-header" style="margin-top:6px">' +
              '<span>' + esc(secLabel) + '</span>' +
              (secObj && secObj.line
                ? '<button type="button" class="mini-btn" data-jump-line="' + esc(secObj.line) + '">Ln ' + esc(secObj.line) + '</button>'
                : '') +
            '</div>';
        }

        const isSelected = this._selectedName === p.name;
        const inCount = Array.isArray(p.incoming) ? p.incoming.length : 0;
        const outCount = Array.isArray(p.outgoing) ? p.outgoing.length : 0;
        const sqlCount = getParagraphSqlBlocks(p, this._analysis).length;
        const callCount = getParagraphCalls(p, this._analysis).length;

        const badges = [];
        if (p.isEntry) badges.push('<span class="badge badge-info">ENTRADA</span>');
        if (p.isOrphan) badges.push('<span class="badge badge-warn">HUÉRFANO</span>');
        if (p.hasFallThrough) badges.push('<span class="badge badge-unused" title="Continúa al siguiente párrafo">FALL-THROUGH</span>');
        if (sqlCount > 0) badges.push('<span class="badge badge-sql">SQL ' + sqlCount + '</span>');
        if (callCount > 0) badges.push('<span class="badge badge-rw">CALL ' + callCount + '</span>');

        html +=
          '<div class="para-row' + (isSelected ? ' selected' : '') + '" role="button" tabindex="0" data-para-name="' + esc(p.name) + '">' +
            '<div style="display:flex;flex-direction:column;gap:4px;min-width:0;flex:1">' +
              '<div style="display:flex;align-items:center;gap:6px;min-width:0">' +
                '<span class="para-name">' + esc(p.name) + '</span>' +
                (badges.length ? '<span class="var-badges">' + badges.join('') + '</span>' : '') +
              '</div>' +
              '<div class="para-metrics">' +
                '<span>Ln ' + esc(p.line) + '</span>' +
                '<span>·</span>' +
                '<span>' + esc(p.lineCount || 0) + ' lín.</span>' +
                '<span>·</span>' +
                '<span title="Llamadas entrantes">↓' + inCount + '</span>' +
                '<span title="Llamadas salientes">↑' + outCount + '</span>' +
              '</div>' +
            '</div>' +
          '</div>';

        if (isSelected) {
          html += this._renderImpactCard(p);
        }
      });

      html += '</div>';
      listHost.innerHTML = html;
    },

    _renderImpactCard(p) {
      const incoming = Array.isArray(p.incoming) ? p.incoming : [];
      const outgoing = Array.isArray(p.outgoing) ? p.outgoing : [];
      const varsRead = extractVarNames(p.varsRead);
      const varsWritten = extractVarNames(p.varsWritten);
      const sqlBlocks = getParagraphSqlBlocks(p, this._analysis);
      const calls = getParagraphCalls(p, this._analysis);

      const renderEdgeChips = (edges, direction, emptyTxt) => {
        if (!edges.length) return '<span class="muted-text">' + esc(emptyTxt) + '</span>';
        return (
          '<div class="impact-chips">' +
          edges.map((e) => {
            const target = direction === 'in' ? e.from : e.to;
            const thruTxt = e.thru ? ' THRU ' + e.thru : '';
            const typeLabel = formatEdgeType(e.type);
            return (
              '<button type="button" class="impact-chip" data-select-para="' + esc(target) + '" data-jump-line="' + esc(e.line || 0) + '" title="' + esc(typeLabel + (e.line ? ' en Ln ' + e.line : '')) + '">' +
                '<span class="badge badge-unused">' + esc(typeLabel) + '</span>' +
                '<span>' + esc(target + thruTxt) + '</span>' +
                (e.line ? '<span class="muted-text">:' + esc(e.line) + '</span>' : '') +
              '</button>'
            );
          }).join('') +
          '</div>'
        );
      };

      const renderVarChips = (names, cls, emptyTxt) => {
        if (!names.length) return '<span class="muted-text">' + esc(emptyTxt) + '</span>';
        return (
          '<div class="impact-chips">' +
          names.map((n) => (
            '<button type="button" class="impact-chip ' + cls + '" data-inspect-var="' + esc(n) + '" title="Ir a declaración de ' + esc(n) + '">' +
              esc(n) +
            '</button>'
          )).join('') +
          '</div>'
        );
      };

      const sqlHtml = sqlBlocks.length
        ? '<div class="impact-section">' +
            '<div class="impact-label">Bloques Oracle SQL · ' + sqlBlocks.length + '</div>' +
            '<div class="impact-chips">' +
              sqlBlocks.map((b) => {
                const tables = Array.isArray(b.tables) && b.tables.length ? b.tables.join(', ') : (b.cursorName || 'Oracle');
                return (
                  '<button type="button" class="impact-chip impact-chip-call" data-jump-line="' + esc(b.startLine) + '">' +
                    '<span>' + esc(b.operation || 'SQL') + ' · ' + esc(tables) + '</span>' +
                    '<span class="muted-text">Ln ' + esc(b.startLine) + '</span>' +
                  '</button>'
                );
              }).join('') +
            '</div>' +
          '</div>'
        : '';

      const callsHtml = calls.length
        ? '<div class="impact-section">' +
            '<div class="impact-label">Llamadas CALL · ' + calls.length + '</div>' +
            '<div class="impact-chips">' +
              calls.map((c) => (
                '<button type="button" class="impact-chip impact-chip-call" data-jump-line="' + esc(c.line) + '">' +
                  '<span>' + (c.isDynamic ? 'Din. ' : '') + esc(c.target) + '</span>' +
                  '<span class="muted-text">Ln ' + esc(c.line) + '</span>' +
                '</button>'
              )).join('') +
            '</div>' +
          '</div>'
        : '';

      return (
        '<div class="para-impact-card" role="region" aria-label="Panel de impacto de ' + esc(p.name) + '">' +
          '<div class="var-detail-header">' +
            '<div style="display:flex;align-items:center;gap:6px">' +
              '<strong style="font-size:12px">Panel de Impacto</strong>' +
              '<span class="muted-text">Ln ' + esc(p.line) + (p.endLine ? '–' + esc(p.endLine) : '') + '</span>' +
            '</div>' +
            '<div style="display:flex;align-items:center;gap:4px">' +
              (p.name !== '(INICIO-PROCEDURE)'
                ? '<button type="button" class="mini-btn" data-para-rename="' + esc(p.name) + '" title="Renombrar párrafo (F4)">Renombrar</button>'
                : '') +
              '<button type="button" class="mini-btn" data-impact-close title="Cerrar impacto">✕</button>' +
            '</div>' +
          '</div>' +
          '<div class="impact-section">' +
            '<div class="impact-label">Llamado desde (Entrantes) · ' + incoming.length + '</div>' +
            renderEdgeChips(incoming, 'in', 'Ningún párrafo llama a este') +
          '</div>' +
          '<div class="impact-section">' +
            '<div class="impact-label">Llama a (Salientes) · ' + outgoing.length + '</div>' +
            renderEdgeChips(outgoing, 'out', 'Sin PERFORM ni saltos salientes') +
          '</div>' +
          '<div class="impact-section">' +
            '<div class="impact-label">Variables leídas (R) · ' + varsRead.length + '</div>' +
            renderVarChips(varsRead, 'impact-chip-r', 'Sin lecturas') +
          '</div>' +
          '<div class="impact-section">' +
            '<div class="impact-label">Variables modificadas (W) · ' + varsWritten.length + '</div>' +
            renderVarChips(varsWritten, 'impact-chip-w', 'Sin escrituras') +
          '</div>' +
          sqlHtml +
          callsHtml +
        '</div>'
      );
    }
  };
})(window.Cobolt);
