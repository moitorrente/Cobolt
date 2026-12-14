/**
 * Cobolt — Panel de Problemas y Diagnósticos
 * Filtros por severidad y categoría con navegación directa a línea y columna.
 */
(function (Cobolt) {
  'use strict';

  Cobolt.UI = Cobolt.UI || {};

  const esc = Cobolt.Utils.escapeHtml;

  const SEVERITIES = [
    { id: 'all', label: 'Todos' },
    { id: 'error', label: 'Errores' },
    { id: 'warning', label: 'Avisos' },
    { id: 'info', label: 'Info' }
  ];

  const CATEGORIES = [
    { id: 'all', label: 'Todas' },
    { id: 'formato', label: 'Formato' },
    { id: 'sintaxis', label: 'Sintaxis' },
    { id: 'cobol', label: 'COBOL' },
    { id: 'oracle', label: 'Oracle' }
  ];

  function normalizeSeverity(sev) {
    const s = String(sev || 'info').toLowerCase();
    if (s === 'error' || s === 'err') return 'error';
    if (s === 'warning' || s === 'warn') return 'warning';
    return 'info';
  }

  function normalizeCategory(cat, code) {
    const c = String(cat || '').toLowerCase();
    const k = String(code || '').toUpperCase();
    if (c.includes('form') || k.startsWith('FMT')) return 'formato';
    if (c.includes('sint') || c.includes('synt') || k.startsWith('SYN')) return 'sintaxis';
    if (c.includes('ora') || c.includes('sql') || k.startsWith('ORA') || k.startsWith('SQL')) return 'oracle';
    if (c.includes('cob') || k.startsWith('CBL') || k.startsWith('COB')) return 'cobol';
    return 'cobol';
  }

  function severityIcon(sev) {
    if (sev === 'error') {
      return '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="var(--color-error)" stroke-width="1.8" aria-hidden="true"><circle cx="8" cy="8" r="6.5"/><line x1="5.5" y1="5.5" x2="10.5" y2="10.5"/><line x1="10.5" y1="5.5" x2="5.5" y2="10.5"/></svg>';
    }
    if (sev === 'warning') {
      return '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="var(--color-warning)" stroke-width="1.8" aria-hidden="true"><path d="M8 2.2 14.3 13.2H1.7Z"/><line x1="8" y1="6.3" x2="8" y2="9.4"/><circle cx="8" cy="11.4" r="0.6" fill="var(--color-warning)"/></svg>';
    }
    return '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="var(--color-info)" stroke-width="1.8" aria-hidden="true"><circle cx="8" cy="8" r="6.5"/><line x1="8" y1="7" x2="8" y2="11.2"/><circle cx="8" cy="4.8" r="0.6" fill="var(--color-info)"/></svg>';
  }

  const DEFAULT_DIAG_LIMIT = 200;

  Cobolt.UI.ProblemsPanel = {
    _container: null,
    _callbacks: {},
    _analysis: null,
    _severity: 'all',
    _category: 'all',
    _highlightLine: null,
    _renderLimit: DEFAULT_DIAG_LIMIT,

    init(container, callbacks) {
      this._container = container;
      this._callbacks = callbacks || {};
      this._bindEvents();
      this.render();
    },

    update(analysis) {
      this._analysis = analysis || null;
      this._renderLimit = DEFAULT_DIAG_LIMIT;
      this.render();
    },

    highlightLine(line) {
      this._highlightLine = line || null;
      if (this._severity !== 'all' || this._category !== 'all') {
        this._severity = 'all';
        this._category = 'all';
      }
      this.render();
      if (this._container && line) {
        const el = this._container.querySelector('[data-diag-line="' + esc(line) + '"]');
        if (el && typeof el.scrollIntoView === 'function') {
          el.scrollIntoView({ block: 'center', behavior: 'smooth' });
        }
      }
    },

    _bindEvents() {
      if (!this._container) return;

      this._container.addEventListener('click', (e) => {
        const sevBtn = e.target.closest('[data-prob-sev]');
        if (sevBtn) {
          this._severity = sevBtn.getAttribute('data-prob-sev') || 'all';
          this._highlightLine = null;
          this._renderLimit = DEFAULT_DIAG_LIMIT;
          this.render();
          return;
        }

        const catBtn = e.target.closest('[data-prob-cat]');
        if (catBtn) {
          this._category = catBtn.getAttribute('data-prob-cat') || 'all';
          this._highlightLine = null;
          this._renderLimit = DEFAULT_DIAG_LIMIT;
          this.render();
          return;
        }

        const resetBtn = e.target.closest('[data-prob-reset]');
        if (resetBtn) {
          this._severity = 'all';
          this._category = 'all';
          this._highlightLine = null;
          this._renderLimit = DEFAULT_DIAG_LIMIT;
          this.render();
          return;
        }

        if (e.target.closest('[data-prob-more]')) {
          this._renderLimit = (this._renderLimit || DEFAULT_DIAG_LIMIT) + DEFAULT_DIAG_LIMIT;
          this.render();
          return;
        }

        const diagRow = e.target.closest('[data-diag-line]');
        if (diagRow) {
          const line = parseInt(diagRow.getAttribute('data-diag-line'), 10) || 1;
          const col = parseInt(diagRow.getAttribute('data-diag-col'), 10) || 1;
          this._highlightLine = line;
          if (this._callbacks.onJump) {
            this._callbacks.onJump(line, col);
          }
          this.render();
        }
      });
    },

    render() {
      if (!this._container) return;
      const diagnostics = (this._analysis && Array.isArray(this._analysis.diagnostics))
        ? this._analysis.diagnostics
        : [];

      const counts = { all: diagnostics.length, error: 0, warning: 0, info: 0 };
      diagnostics.forEach((d) => {
        const s = normalizeSeverity(d.severity);
        counts[s] = (counts[s] || 0) + 1;
      });

      const sevPills = SEVERITIES.map((s) => {
        const active = this._severity === s.id ? ' active' : '';
        return (
          '<button type="button" class="filter-pill' + active + '" data-prob-sev="' + s.id + '">' +
            esc(s.label) + ' (' + counts[s.id] + ')' +
          '</button>'
        );
      }).join('');

      const catPills = CATEGORIES.map((c) => {
        const active = this._category === c.id ? ' active' : '';
        return (
          '<button type="button" class="filter-pill' + active + '" data-prob-cat="' + c.id + '">' +
            esc(c.label) +
          '</button>'
        );
      }).join('');

      const filtered = diagnostics.filter((d) => {
        const s = normalizeSeverity(d.severity);
        const cat = normalizeCategory(d.category, d.code);
        if (this._severity !== 'all' && s !== this._severity) return false;
        if (this._category !== 'all' && cat !== this._category) return false;
        return true;
      });

      let listHtml = '';
      if (diagnostics.length === 0) {
        listHtml =
          '<div class="empty-state">' +
            '<svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="var(--color-success)" stroke-width="1.8" aria-hidden="true">' +
              '<circle cx="12" cy="12" r="9"/><polyline points="8.5 12.5 11 15 15.8 9.5"/>' +
            '</svg>' +
            '<strong>Sin problemas detectados — código limpio</strong>' +
            '<span>El análisis estático no encontró errores ni avisos en este archivo.</span>' +
          '</div>';
      } else if (filtered.length === 0) {
        listHtml =
          '<div class="empty-state">' +
            '<strong>Sin resultados con estos filtros</strong>' +
            '<span>Hay ' + diagnostics.length + ' diagnóstico(s) en otras severidades o categorías.</span>' +
            '<button type="button" class="mini-btn" data-prob-reset>Restablecer filtros</button>' +
          '</div>';
      } else {
        const limit = this._renderLimit || DEFAULT_DIAG_LIMIT;
        const visible = filtered.slice(0, limit);
        listHtml = visible.map((d) => {
          const sev = normalizeSeverity(d.severity);
          const isHighlighted = this._highlightLine && Number(d.line) === Number(this._highlightLine);
          const col = d.column && d.column > 1 ? d.column : 1;
          const locText = col > 1 ? ('Ln ' + d.line + ':' + col) : ('Ln ' + d.line);

          return (
            '<div class="diag-item diag-sev-' + sev + '" ' +
              (isHighlighted ? 'style="background:var(--bg-active);border-color:var(--accent-border);" ' : '') +
              'role="button" tabindex="0" data-diag-line="' + esc(d.line || 1) + '" data-diag-col="' + esc(col) + '">' +
              '<div class="diag-header">' +
                '<div style="display:flex;align-items:center;gap:6px;min-width:0">' +
                  severityIcon(sev) +
                  (d.code ? '<span class="diag-code">' + esc(d.code) + '</span>' : '') +
                  (d.category ? '<span class="muted-text">' + esc(d.category) + '</span>' : '') +
                '</div>' +
                '<span class="diag-line">' + esc(locText) + '</span>' +
              '</div>' +
              '<div class="diag-msg">' + esc(d.message) + '</div>' +
              (d.hint ? '<div class="diag-hint">' + esc(d.hint) + '</div>' : '') +
            '</div>'
          );
        }).join('');
        if (filtered.length > visible.length) {
          listHtml +=
            '<div style="padding:10px;text-align:center">' +
              '<button type="button" class="mini-btn" data-prob-more>' +
                'Mostrar más diagnósticos (' + (filtered.length - visible.length) + ' restantes)' +
              '</button>' +
            '</div>';
        }
      }

      const copyNotice = this._analysis && this._analysis.hasExternalCopies
        ? '<div class="muted-text" style="padding:7px 12px;border-bottom:1px solid var(--border-subtle);background:var(--bg-subtle);white-space:normal">' +
            'Incluye <code>COPY</code>/<code>INCLUDE</code> externos: símbolos potencialmente externos atenuados.' +
          '</div>'
        : '';

      this._container.innerHTML =
        '<div class="panel-toolbar">' +
          '<div class="filter-pills" role="group" aria-label="Filtrar por severidad">' + sevPills + '</div>' +
          '<div class="filter-pills" role="group" aria-label="Filtrar por categoría">' + catPills + '</div>' +
        '</div>' +
        copyNotice +
        '<div class="panel-scroll">' + listHtml + '</div>';
    }
  };
})(window.Cobolt);
