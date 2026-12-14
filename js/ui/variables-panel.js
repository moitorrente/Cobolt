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

  function getSourceLineSnippet(analysis, lineNum) {
    if (!analysis || !Array.isArray(analysis.lines) || !lineNum) return '';
    const ln = analysis.lines[lineNum - 1];
    if (!ln) return '';
    const code = typeof ln.codeArea === 'string'
      ? ln.codeArea
      : (typeof ln.raw === 'string' ? ln.raw.slice(7, 72) : '');
    return code.trim();
  }

  function isIdentChar(ch) {
    if (!ch) return false;
    const c = ch.charCodeAt(0);
    return (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 48 && c <= 57) || ch === '-' || ch === '_';
  }

  function highlightVarInCode(codeText, varName) {
    const raw = String(codeText || '');
    const target = String(varName || '').trim().toUpperCase();
    if (!raw || !target) return esc(raw);

    const upper = raw.toUpperCase();
    let out = '';
    let pos = 0;
    const tLen = target.length;

    while (pos < raw.length) {
      const idx = upper.indexOf(target, pos);
      if (idx === -1) {
        out += esc(raw.slice(pos));
        break;
      }
      const after = idx + tLen;
      const beforeOk = idx === 0 || !isIdentChar(raw[idx - 1]);
      const afterOk = after >= raw.length || !isIdentChar(raw[after]);
      if (beforeOk && afterOk) {
        out += esc(raw.slice(pos, idx)) + '<mark class="xref-code-hit">' + esc(raw.slice(idx, after)) + '</mark>';
        pos = after;
      } else {
        out += esc(raw.slice(pos, idx + 1));
        pos = idx + 1;
      }
    }
    return out;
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

      const extraParts = [];
      if (hasParent) extraParts.push(v.parentPath.join(' › '));
      if (v.usage) extraParts.push('USAGE ' + v.usage);
      if (v.hasValue && v.value != null && v.value !== '') extraParts.push('VALUE ' + v.value);
      if (v.occurs) extraParts.push('OCCURS ' + v.occurs);
      if (v.redefines) extraParts.push('REDEFINES ' + v.redefines);
      if (v.inDeclareSection) extraParts.push('DECLARE SECTION');

      const byLine = new Map();
      const addRef = (line, kind, paragraph, context) => {
        if (!line || line < 1) return;
        let entry = byLine.get(line);
        if (!entry) {
          entry = {
            line: line,
            hasR: false,
            hasW: false,
            paragraph: paragraph || '',
            context: context || ''
          };
          byLine.set(line, entry);
        }
        if (kind === 'R') entry.hasR = true;
        else if (kind === 'W') entry.hasW = true;
        if (!entry.paragraph && paragraph) entry.paragraph = paragraph;
        if (!entry.context && context) entry.context = context;
      };

      reads.forEach((r) => {
        if (r) addRef(r.line, 'R', r.paragraph, r.context);
      });
      writes.forEach((w) => {
        if (w) addRef(w.line, 'W', w.paragraph, w.context);
      });

      // Include inherited group flows on lines without a direct child reference
      if (!v.isFiller && Cobolt.Analyzer && typeof Cobolt.Analyzer.getVariableLineage === 'function') {
        const lin = Cobolt.Analyzer.getVariableLineage(this._analysis, v.name);
        lin.upstream.forEach((f) => {
          if (f && f.viaGroup && f.line) addRef(f.line, 'W', f.paragraph || 'PROCEDURE', f.verb);
        });
        lin.downstream.forEach((f) => {
          if (f && f.viaGroup && f.line) addRef(f.line, 'R', f.paragraph || 'PROCEDURE', f.verb);
        });
      }

      const groupedRefs = Array.from(byLine.values()).sort((a, b) => a.line - b.line);
      let totalR = 0;
      let totalW = 0;
      groupedRefs.forEach((item) => {
        if (item.hasR) totalR++;
        if (item.hasW) totalW++;
      });

      const refFilter = this._refFilter || 'all';
      const filteredRefs = groupedRefs.filter((item) => {
        if (refFilter === 'r') return item.hasR;
        if (refFilter === 'w') return item.hasW;
        return true;
      });

      const headerHtml =
        '<div class="var-detail-header">' +
          '<div style="display:flex;align-items:center;gap:6px;min-width:0">' +
            '<span class="impact-label">Usos · ' + groupedRefs.length + '</span>' +
            ((totalR > 0 && totalW > 0)
              ? '<div class="var-ref-filters">' +
                  '<button type="button" class="var-ref-filter' + (refFilter === 'all' ? ' active' : '') + '" data-var-ref-filter="all">Todas</button>' +
                  '<button type="button" class="var-ref-filter' + (refFilter === 'r' ? ' active' : '') + '" data-var-ref-filter="r">R ' + totalR + '</button>' +
                  '<button type="button" class="var-ref-filter' + (refFilter === 'w' ? ' active' : '') + '" data-var-ref-filter="w">W ' + totalW + '</button>' +
                '</div>'
              : '') +
          '</div>' +
          '<div style="display:flex;align-items:center;gap:4px">' +
            '<button type="button" class="mini-btn" data-jump-line="' + esc(v.line) + '" title="Ir a declaración">Ln ' + esc(v.line) + '</button>' +
            (!v.isFiller
              ? '<button type="button" class="mini-btn" data-var-rename="' + esc(v.name) + '" title="Renombrar (F4)">F4</button>'
              : '') +
            '<button type="button" class="mini-btn" data-var-detail-close title="Cerrar">✕</button>' +
          '</div>' +
        '</div>';

      const extraHtml = extraParts.length
        ? '<div class="var-detail-extra" title="' + esc(extraParts.join(' · ')) + '">' + esc(extraParts.join(' · ')) + '</div>'
        : '';

      const listHtml = filteredRefs.length
        ? '<div class="xref-list">' +
            filteredRefs.map((item) => {
              const kind = (item.hasR && item.hasW) ? 'RW' : (item.hasW ? 'W' : 'R');
              const tagCls = kind === 'W' ? 'xref-tag-w' : (kind === 'RW' ? 'xref-tag-rw' : 'xref-tag-r');
              const snippet = getSourceLineSnippet(this._analysis, item.line) || item.context || item.paragraph || '';
              const tip = (item.paragraph ? item.paragraph + ' · ' : '') + 'Ln ' + item.line + (snippet ? '\n' + snippet : '');

              return (
                '<button type="button" class="xref-code-row" data-jump-line="' + esc(item.line) + '" title="' + esc(tip) + '">' +
                  '<span class="' + tagCls + '">' + kind + '</span>' +
                  '<span class="xref-line-num">' + esc(item.line) + '</span>' +
                  '<span class="xref-code-text">' + highlightVarInCode(snippet, v.name) + '</span>' +
                '</button>'
              );
            }).join('') +
          '</div>'
        : '<div class="muted-text" style="padding:2px 4px;font-size:11px">Sin usos en PROCEDURE DIVISION</div>';

      return (
        '<div class="var-detail-card" role="region" aria-label="Usos de ' + esc(v.name) + '">' +
          headerHtml +
          extraHtml +
          listHtml +
        '</div>'
      );
    }
  };
})(window.Cobolt);
