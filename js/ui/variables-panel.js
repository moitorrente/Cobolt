/**
 * Cobolt — Panel de Variables y Referencias Cruzadas
 * Agrupación plegable por sección DATA DIVISION, jerarquía por niveles y tarjeta de Lecturas/Escrituras.
 */
(function (Cobolt) {
  'use strict';

  Cobolt.UI = Cobolt.UI || {};

  const esc = Cobolt.Utils.escapeHtml;

  const SECTION_ORDER = [
    { key: 'FILE', label: 'FILE SECTION' },
    { key: 'WORKING-STORAGE', label: 'WORKING-STORAGE SECTION' },
    { key: 'LOCAL-STORAGE', label: 'LOCAL-STORAGE SECTION' },
    { key: 'LINKAGE', label: 'LINKAGE SECTION' },
    { key: 'OTHER', label: 'OTRAS SECCIONES' }
  ];

  const FILTERS = [
    { id: 'all', label: 'Todas' },
    { id: 'unused', label: 'Sin usar' },
    { id: 'readonly', label: 'Solo lectura' },
    { id: 'uninit', label: 'Sin inicializar' },
    { id: 'sql', label: 'SQL (:HV)' }
  ];

  function normalizeSectionKey(rawSection) {
    const s = String(rawSection || '').toUpperCase();
    if (s.includes('FILE')) return 'FILE';
    if (s.includes('WORKING')) return 'WORKING-STORAGE';
    if (s.includes('LOCAL')) return 'LOCAL-STORAGE';
    if (s.includes('LINKAGE')) return 'LINKAGE';
    return 'OTHER';
  }

  function isSqlHostVariable(v) {
    if (!v) return false;
    if (v.inDeclareSection) return true;
    const reads = Array.isArray(v.reads) ? v.reads : [];
    const writes = Array.isArray(v.writes) ? v.writes : [];
    return reads.some((r) => r && r.isHostVar) || writes.some((w) => w && w.isHostVar);
  }

  function formatLevel(level) {
    if (level == null || level === '') return '--';
    const num = Number(level);
    if (!Number.isNaN(num) && num < 10) return '0' + num;
    return String(level);
  }

  function formatFlowVerb(verb) {
    const up = String(verb || '').trim().toUpperCase();
    if (!up) return '';
    if (up.startsWith('EXEC SQL ')) {
      return 'ORACLE ' + up.slice(9).trim();
    }
    if (up.startsWith('CALL ')) {
      return 'CALL';
    }
    if (up === 'READ INTO') return 'READ';
    if (up === 'WRITE FROM') return 'WRITE';
    if (up === 'REWRITE FROM') return 'REWRITE';
    return up;
  }

  function formatContextVerb(context) {
    const up = String(context || '').trim().toUpperCase();
    if (!up) return '';
    if (up.startsWith('EXEC SQL')) return 'ORACLE';
    if (up.startsWith('CALL')) return 'CALL';
    if (up.startsWith('FILE STATUS')) return 'FILE STATUS';
    if (up.startsWith('PROCEDURE USING') || up.startsWith('PROCEDURE RETURNING')) return 'PROCEDURE';
    return up.split(/\s+/)[0] || '';
  }

  Cobolt.UI.VariablesPanel = {
    _container: null,
    _callbacks: {},
    _analysis: null,
    _query: '',
    _filter: 'all',
    _selectedId: null,
    _lastSelectedName: null,
    _refFilter: 'all',
    _collapsed: new Set(),

    init(container, callbacks) {
      this._container = container;
      this._callbacks = callbacks || {};
      this._bindEvents();
      this.render();
    },

    update(analysis) {
      this._analysis = analysis || null;
      if (this._selectedId && this._analysis && Array.isArray(this._analysis.variables)) {
        const exists = this._analysis.variables.some((v) => String(v.id) === String(this._selectedId));
        if (!exists) {
          const byName = this._lastSelectedName
            ? this._analysis.variables.find((v) => v.name === this._lastSelectedName)
            : null;
          this._selectedId = byName ? byName.id : null;
        }
      }
      this.render();
    },

    focusVariable(idOrName) {
      if (!this._analysis || !Array.isArray(this._analysis.variables) || !idOrName) return;
      const targetUpper = Cobolt.Utils.normalizeIdentifier(idOrName);
      const found =
        this._analysis.variables.find((v) => String(v.id) === String(idOrName)) ||
        this._analysis.variables.find((v) => Cobolt.Utils.normalizeIdentifier(v.name) === targetUpper);
      if (!found) return;

      if (!this._matchesFilters(found)) {
        this._filter = 'all';
        this._query = '';
      }
      const secKey = normalizeSectionKey(found.section);
      this._collapsed.delete(secKey);
      if (String(this._selectedId) !== String(found.id)) {
        this._refFilter = 'all';
      }
      this._selectedId = found.id;
      this._lastSelectedName = found.name;
      this.render();

      if (this._container) {
        const safeId = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(String(found.id)) : String(found.id);
        const row = this._container.querySelector('[data-var-id="' + safeId + '"]');
        if (row && typeof row.scrollIntoView === 'function') {
          row.scrollIntoView({ block: 'center', behavior: 'smooth' });
        }
      }
    },

    _matchesFilters(v) {
      if (!v) return false;
      if (this._filter === 'unused' && !v.isUnused) return false;
      if (this._filter === 'readonly' && !v.isReadOnly) return false;
      if (this._filter === 'uninit' && !v.isUninitialized) return false;
      if (this._filter === 'sql' && !isSqlHostVariable(v)) return false;

      if (this._query) {
        const q = this._query.toLowerCase();
        const nameMatch = String(v.name || '').toLowerCase().includes(q);
        const picMatch = String(v.pic || '').toLowerCase().includes(q);
        const usageMatch = String(v.usage || '').toLowerCase().includes(q);
        const pathMatch = Array.isArray(v.parentPath) && v.parentPath.join(' ').toLowerCase().includes(q);
        if (!nameMatch && !picMatch && !usageMatch && !pathMatch) return false;
      }
      return true;
    },

    _countByFilter(variables, filterId) {
      if (!Array.isArray(variables)) return 0;
      if (filterId === 'all') return variables.length;
      if (filterId === 'unused') return variables.filter((v) => v.isUnused).length;
      if (filterId === 'readonly') return variables.filter((v) => v.isReadOnly).length;
      if (filterId === 'uninit') return variables.filter((v) => v.isUninitialized).length;
      if (filterId === 'sql') return variables.filter((v) => isSqlHostVariable(v)).length;
      return 0;
    },

    _bindEvents() {
      if (!this._container) return;

      this._container.addEventListener('input', (e) => {
        if (e.target && e.target.matches('[data-var-search]')) {
          this._query = e.target.value || '';
          this._renderList();
        }
      });

      this._container.addEventListener('click', (e) => {
        const filterBtn = e.target.closest('[data-var-filter]');
        if (filterBtn) {
          this._filter = filterBtn.getAttribute('data-var-filter') || 'all';
          this.render();
          return;
        }

        const clearBtn = e.target.closest('[data-var-clear-filters]');
        if (clearBtn) {
          this._filter = 'all';
          this._query = '';
          this.render();
          return;
        }

        const groupHeader = e.target.closest('[data-var-section-toggle]');
        if (groupHeader) {
          const secKey = groupHeader.getAttribute('data-var-section-toggle');
          if (this._collapsed.has(secKey)) {
            this._collapsed.delete(secKey);
          } else {
            this._collapsed.add(secKey);
          }
          this._renderList();
          return;
        }

        const closeDetail = e.target.closest('[data-var-detail-close]');
        if (closeDetail) {
          this._selectedId = null;
          this._lastSelectedName = null;
          this._renderList();
          return;
        }

        const lineageVarBtn = e.target.closest('[data-lineage-var]');
        if (lineageVarBtn) {
          const targetVar = lineageVarBtn.getAttribute('data-lineage-var');
          if (targetVar) {
            this.focusVariable(targetVar);
          }
          return;
        }

        const refBtn = e.target.closest('[data-jump-line]');
        if (refBtn) {
          const line = parseInt(refBtn.getAttribute('data-jump-line'), 10);
          if (line > 0 && this._callbacks.onJump) {
            this._callbacks.onJump(line, 1);
          }
          return;
        }

        const renameBtn = e.target.closest('[data-var-rename]');
        if (renameBtn) {
          const varName = renameBtn.getAttribute('data-var-rename');
          if (varName && this._callbacks.onRenameVariable) {
            this._callbacks.onRenameVariable(varName);
          }
          return;
        }

        const refFilterBtn = e.target.closest('[data-var-ref-filter]');
        if (refFilterBtn) {
          this._refFilter = refFilterBtn.getAttribute('data-var-ref-filter') || 'all';
          this._renderList();
          return;
        }

        const row = e.target.closest('[data-var-id]');
        if (row) {
          const id = row.getAttribute('data-var-id');
          const vars = (this._analysis && this._analysis.variables) || [];
          const found = vars.find((v) => String(v.id) === id);
          if (found) {
            if (String(this._selectedId) === String(found.id)) {
              this._selectedId = null;
              this._lastSelectedName = null;
            } else {
              this._selectedId = found.id;
              this._lastSelectedName = found.name;
              this._refFilter = 'all';
            }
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
      const variables = (this._analysis && Array.isArray(this._analysis.variables))
        ? this._analysis.variables
        : [];

      const pillsHtml = FILTERS.map((f) => {
        const count = this._countByFilter(variables, f.id);
        const active = this._filter === f.id ? ' active' : '';
        return (
          '<button type="button" class="filter-pill' + active + '" data-var-filter="' + f.id + '">' +
            esc(f.label) + ' (' + count + ')' +
          '</button>'
        );
      }).join('');

      this._container.innerHTML =
        '<div class="panel-toolbar">' +
          '<input type="search" class="panel-search-input" data-var-search ' +
            'placeholder="Buscar variable o PIC…" value="' + esc(this._query) + '" aria-label="Buscar variables">' +
          '<div class="filter-pills" role="group" aria-label="Filtros de variables">' +
            pillsHtml +
          '</div>' +
        '</div>' +
        '<div class="panel-scroll" data-var-list></div>';

      this._renderList();
    },

    _renderList() {
      if (!this._container) return;
      const listHost = this._container.querySelector('[data-var-list]');
      if (!listHost) return;
      const prevScroll = listHost.scrollTop;

      const allVars = (this._analysis && Array.isArray(this._analysis.variables))
        ? this._analysis.variables
        : [];

      if (allVars.length === 0) {
        listHost.innerHTML =
          '<div class="empty-state">' +
            '<strong>Sin variables declaradas</strong>' +
            '<span>No se detectaron definiciones en DATA DIVISION.</span>' +
          '</div>';
        return;
      }

      const filtered = allVars.filter((v) => this._matchesFilters(v));

      if (filtered.length === 0) {
        listHost.innerHTML =
          '<div class="empty-state">' +
            '<strong>Sin coincidencias</strong>' +
            '<span>Ninguna variable coincide con la búsqueda o el filtro activo.</span>' +
            '<button type="button" class="mini-btn" data-var-clear-filters>Limpiar filtros</button>' +
          '</div>';
        return;
      }

      const grouped = new Map();
      SECTION_ORDER.forEach((s) => grouped.set(s.key, []));
      filtered.forEach((v) => {
        const key = normalizeSectionKey(v.section);
        if (!grouped.has(key)) grouped.set(key, []);
        grouped.get(key).push(v);
      });

      let html = '';
      SECTION_ORDER.forEach((sec) => {
        const items = grouped.get(sec.key) || [];
        if (items.length === 0) return;
        const isCollapsed = this._collapsed.has(sec.key);

        html +=
          '<section class="section-group">' +
            '<div class="section-header" role="button" tabindex="0" style="cursor:pointer" ' +
              'data-var-section-toggle="' + sec.key + '" aria-expanded="' + (!isCollapsed) + '">' +
              '<span>' + (isCollapsed ? '▸ ' : '▾ ') + esc(sec.label) + '</span>' +
              '<span class="section-count">' + items.length + '</span>' +
            '</div>';

        if (!isCollapsed) {
          html += '<div class="var-tree">';
          items.forEach((v) => {
            const depth = Array.isArray(v.parentPath) ? v.parentPath.length : 0;
            const indent = 7 + Math.min(depth, 7) * 14;
            const isSelected = String(v.id) === String(this._selectedId);
            const levelStr = formatLevel(v.level);
            const sqlFlag = isSqlHostVariable(v);

            const badges = [];
            if (sqlFlag) badges.push('<span class="badge badge-sql" title="Variable host Oracle (:HV)">:SQL</span>');
            if (v.isUnused && !v.isFiller) badges.push('<span class="badge badge-unused">sin usar</span>');
            if (v.isReadOnly && !v.isFiller && !v.isUnused) badges.push('<span class="badge badge-ro">solo R</span>');
            if (v.isUninitialized && !v.isFiller) badges.push('<span class="badge badge-uninit">sin init</span>');

            const readCount = Array.isArray(v.reads) ? v.reads.length : 0;
            const writeCount = Array.isArray(v.writes) ? v.writes.length : 0;

            html +=
              '<div class="var-row' + (isSelected ? ' selected' : '') + '" role="button" tabindex="0" ' +
                'data-var-id="' + esc(v.id) + '" style="padding-left:' + indent + 'px;' + (v.isFiller ? 'opacity:0.65;' : '') + '" ' +
                'title="Ln ' + esc(v.line) + ' · Lecturas: ' + readCount + ' · Escrituras: ' + writeCount + '">' +
                '<span class="var-level">' + esc(levelStr) + '</span>' +
                '<span class="var-name">' + esc(v.name) + '</span>' +
                (v.pic ? '<span class="var-pic">' + esc(v.pic) + '</span>' : '') +
                (badges.length ? '<span class="var-badges">' + badges.join('') + '</span>' : '') +
              '</div>';

            if (isSelected) {
              html += this._renderDetailCard(v);
            }
          });
          html += '</div>';
        }
        html += '</section>';
      });

      listHost.innerHTML = html;
      listHost.scrollTop = prevScroll;
    },

    _renderDetailCard(v) {
      const reads = Array.isArray(v.reads) ? v.reads : [];
      const writes = Array.isArray(v.writes) ? v.writes : [];
      const hasParent = Array.isArray(v.parentPath) && v.parentPath.length > 0;
      const pathParts = hasParent ? v.parentPath.concat([v.name]) : [];

      const meta = [];
      if (v.pic) meta.push('<span>PIC <code>' + esc(v.pic) + '</code></span>');
      if (v.usage) meta.push('<span>USAGE <code>' + esc(v.usage) + '</code></span>');
      if (v.hasValue && v.value != null && v.value !== '') meta.push('<span>VALUE <code>' + esc(v.value) + '</code></span>');
      if (v.occurs) meta.push('<span>OCCURS <code>' + esc(v.occurs) + '</code></span>');
      if (v.redefines) meta.push('<span>REDEFINES <code>' + esc(v.redefines) + '</code></span>');
      if (v.inDeclareSection) meta.push('<span class="badge badge-sql">DECLARE SECTION</span>');

      const lin = (!v.isFiller && Cobolt.Analyzer && typeof Cobolt.Analyzer.getVariableLineage === 'function')
        ? Cobolt.Analyzer.getVariableLineage(this._analysis, v.name)
        : { upstream: [], downstream: [], indirectUpstream: [], indirectDownstream: [] };

      const upByLine = new Map();
      const downByLine = new Map();
      lin.upstream.forEach((f) => {
        if (!f || !f.line) return;
        if (!upByLine.has(f.line)) upByLine.set(f.line, []);
        upByLine.get(f.line).push(f);
      });
      lin.downstream.forEach((f) => {
        if (!f || !f.line) return;
        if (!downByLine.has(f.line)) downByLine.set(f.line, []);
        downByLine.get(f.line).push(f);
      });

      const allRefs = [];
      const refSeen = new Set();
      reads.forEach((r) => {
        if (!r) return;
        allRefs.push(Object.assign({ kind: 'R' }, r));
        refSeen.add('R|' + (r.line || 0));
      });
      writes.forEach((w) => {
        if (!w) return;
        allRefs.push(Object.assign({ kind: 'W' }, w));
        refSeen.add('W|' + (w.line || 0));
      });

      // Ensure inherited group flows without a direct child ref also appear
      lin.upstream.forEach((f) => {
        if (f && f.viaGroup && f.line && !refSeen.has('W|' + f.line)) {
          refSeen.add('W|' + f.line);
          allRefs.push({ kind: 'W', line: f.line, paragraph: f.paragraph || 'PROCEDURE', context: f.verb });
        }
      });
      lin.downstream.forEach((f) => {
        if (f && f.viaGroup && f.line && !refSeen.has('R|' + f.line)) {
          refSeen.add('R|' + f.line);
          allRefs.push({ kind: 'R', line: f.line, paragraph: f.paragraph || 'PROCEDURE', context: f.verb });
        }
      });

      allRefs.sort((a, b) => {
        const lineDiff = (a.line || 0) - (b.line || 0);
        if (lineDiff !== 0) return lineDiff;
        return a.kind === b.kind ? 0 : (a.kind === 'W' ? -1 : 1);
      });

      const refFilter = this._refFilter || 'all';
      const totalR = allRefs.filter((r) => r.kind === 'R').length;
      const totalW = allRefs.filter((r) => r.kind === 'W').length;

      const kindChipCls = {
        var: 'is-var',
        sql: 'is-sql',
        file: 'is-file',
        call: 'is-call',
        literal: 'is-lit'
      };
      const kindTagLabel = {
        sql: 'SQL',
        file: 'FILE',
        call: 'CALL',
        literal: 'LIT'
      };

      const renderFlowChips = (flows, isUp) => {
        if (!flows || !flows.length) return '';
        const groups = new Map();
        const seenFlow = new Set();

        for (let i = 0; i < flows.length; i++) {
          const f = flows[i];
          const nodeKind = isUp ? f.fromKind : f.toKind;
          const nodeName = isUp ? f.from : f.to;
          const verbLabel = formatFlowVerb(f.verb);
          const key = verbLabel + '|' + nodeKind + '|' + nodeName;
          if (seenFlow.has(key)) continue;
          seenFlow.add(key);

          const cls = kindChipCls[nodeKind] || 'is-var';
          const showKindTag = !(nodeKind === 'sql' && verbLabel.indexOf('ORACLE') === 0);
          const tag = (showKindTag && kindTagLabel[nodeKind])
            ? '<span class="xref-flow-tag">' + kindTagLabel[nodeKind] + '</span>'
            : '';
          const tip = (f.verb || '') + (f.viaGroup ? ' (vía ' + f.viaGroup + ')' : '');

          const chipHtml = nodeKind === 'var'
            ? '<button type="button" class="xref-flow-chip ' + cls + '" data-lineage-var="' + esc(nodeName) + '" ' +
                'title="Ver ' + esc(nodeName) + (tip ? ' · ' + esc(tip) : '') + '">' +
                esc(nodeName) +
              '</button>'
            : '<span class="xref-flow-chip ' + cls + '" title="' + esc(tip) + '">' +
                tag + esc(nodeName) +
              '</span>';

          if (!groups.has(verbLabel)) groups.set(verbLabel, []);
          groups.get(verbLabel).push(chipHtml);
        }

        if (groups.size === 0) return '';
        const rows = [];
        groups.forEach((chipList, verbLabel) => {
          rows.push(
            '<div class="xref-flow-row">' +
              '<span class="xref-flow-arrow">' + (isUp ? '←' : '→') + '</span>' +
              (verbLabel ? '<span class="xref-flow-verb">' + esc(verbLabel) + '</span>' : '') +
              chipList.join('') +
            '</div>'
          );
        });
        return rows.join('');
      };

      const renderIndirectRow = (items, arrow, label) => {
        if (!items || !items.length) return '';
        const chips = items.slice(0, 4).map((it) => {
          if (it.kind === 'var') {
            return (
              '<button type="button" class="xref-flow-chip is-var" data-lineage-var="' + esc(it.name) + '" ' +
                'title="Vía ' + esc(it.via) + ' (' + it.hops + ' pasos)">' + esc(it.name) + '</button>'
            );
          }
          const tag = kindTagLabel[it.kind] ? '<span class="xref-flow-tag">' + kindTagLabel[it.kind] + '</span>' : '';
          const cls = kindChipCls[it.kind] || 'is-lit';
          return (
            '<span class="xref-flow-chip ' + cls + '" title="Vía ' + esc(it.via) + ' (' + it.hops + ' pasos)">' +
              tag + esc(it.name) +
            '</span>'
          );
        }).join('');
        return (
          '<div class="lineage-chain">' +
            '<span class="muted-text">' + arrow + ' ' + esc(label) + ':</span>' +
            chips +
          '</div>'
        );
      };

      const buildRefsBody = () => {
        const filteredRefs = allRefs.filter((ref) => {
          if (refFilter === 'r') return ref.kind === 'R';
          if (refFilter === 'w') return ref.kind === 'W';
          return true;
        });

        const headerHtml =
          '<div class="xref-refs-header">' +
            '<span class="impact-label">Referencias · ' + allRefs.length + '</span>' +
            ((totalR > 0 && totalW > 0)
              ? '<div class="var-ref-filters">' +
                  '<button type="button" class="var-ref-filter' + (refFilter === 'all' ? ' active' : '') + '" data-var-ref-filter="all">Todas (' + allRefs.length + ')</button>' +
                  '<button type="button" class="var-ref-filter' + (refFilter === 'r' ? ' active' : '') + '" data-var-ref-filter="r">R (' + totalR + ')</button>' +
                  '<button type="button" class="var-ref-filter' + (refFilter === 'w' ? ' active' : '') + '" data-var-ref-filter="w">W (' + totalW + ')</button>' +
                '</div>'
              : '') +
          '</div>';

        const listHtml = filteredRefs.length
          ? '<div class="xref-list">' +
              filteredRefs.map((ref) => {
                const para = ref.paragraph ? esc(ref.paragraph) : 'PROCEDURE';
                const tagCls = ref.kind === 'W' ? 'xref-tag-w' : 'xref-tag-r';
                const isWrite = ref.kind === 'W';
                const lineFlows = isWrite ? upByLine.get(ref.line) : downByLine.get(ref.line);
                const flowHtml = renderFlowChips(lineFlows, isWrite);
                const hasOracleFlow = Boolean(flowHtml && flowHtml.indexOf('ORACLE') !== -1);
                const hv = (ref.isHostVar && !hasOracleFlow) ? '<span class="badge badge-sql">:SQL</span>' : '';
                const ctxVerb = !flowHtml ? formatContextVerb(ref.context) : '';
                const ctxHtml = ctxVerb ? '<span class="xref-ctx-verb">' + esc(ctxVerb) + '</span>' : '';

                return (
                  '<div class="xref-item" role="button" tabindex="0" data-jump-line="' + esc(ref.line) + '" title="' + esc(ref.context || '') + '">' +
                    '<div class="xref-item-main">' +
                      '<span class="' + tagCls + '">' + ref.kind + '</span>' +
                      '<span class="xref-line">Ln ' + esc(ref.line) + '</span>' +
                      '<span class="xref-para">' + para + '</span>' +
                      hv +
                      ctxHtml +
                    '</div>' +
                    flowHtml +
                  '</div>'
                );
              }).join('') +
            '</div>'
          : '<div class="muted-text" style="padding:4px 2px">Sin referencias en PROCEDURE DIVISION</div>';

        const indirectHtml =
          renderIndirectRow(lin.indirectUpstream, '←', 'Indirecto') +
          renderIndirectRow(lin.indirectDownstream, '→', 'Indirecto');

        return headerHtml + listHtml + indirectHtml;
      };

      return (
        '<div class="var-detail-card" role="region" aria-label="Detalle de ' + esc(v.name) + '">' +
          '<div class="var-detail-header">' +
            '<div style="display:flex;align-items:center;gap:6px;min-width:0">' +
              '<span class="var-level">' + esc(formatLevel(v.level)) + '</span>' +
              '<strong style="font-family:var(--font-mono);font-size:12px">' + esc(v.name) + '</strong>' +
              '<button type="button" class="mini-btn" data-jump-line="' + esc(v.line) + '" title="Ir a declaración">Ln ' + esc(v.line) + '</button>' +
            '</div>' +
            '<div style="display:flex;align-items:center;gap:4px">' +
              (!v.isFiller
                ? '<button type="button" class="mini-btn" data-var-rename="' + esc(v.name) + '" title="Renombrar en todo el archivo (F2)">Renombrar</button>'
                : '') +
              '<button type="button" class="mini-btn" data-var-detail-close title="Cerrar detalle">✕</button>' +
            '</div>' +
          '</div>' +
          (hasParent
            ? '<div class="muted-text" style="font-family:var(--font-mono);font-size:11px" title="Ruta jerárquica">' + esc(pathParts.join(' › ')) + '</div>'
            : '') +
          (meta.length ? '<div class="var-detail-meta">' + meta.join('') + '</div>' : '') +
          buildRefsBody() +
        '</div>'
      );
    }
  };
})(window.Cobolt);
