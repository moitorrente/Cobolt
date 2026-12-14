/**
 * Cobolt — Drawer inferior para Lista de Coincidencias (Buscar todas las líneas) y Marcadores (Bookmarks)
 * Classic IIFE script attached to window.Cobolt.UI.ResultsDrawer.
 */
(function (Cobolt) {
  'use strict';

  Cobolt.UI = Cobolt.UI || {};

  const esc = Cobolt.Utils.escapeHtml;
  const DEFAULT_DRAWER_LIMIT = 300;

  function highlightRanges(text, ranges) {
    const raw = String(text || '');
    if (!ranges || ranges.length === 0) return esc(raw);

    const sorted = ranges.slice().sort((a, b) => a.startCol - b.startCol);
    let out = '';
    let pos = 0;
    for (let i = 0; i < sorted.length; i++) {
      const sIdx = Math.max(pos, sorted[i].startCol - 1);
      const eIdx = Math.max(sIdx, Math.min(raw.length, sorted[i].endCol - 1));
      if (sIdx > pos) {
        out += esc(raw.slice(pos, sIdx));
      }
      if (eIdx > sIdx) {
        out += '<mark class="xref-code-hit">' + esc(raw.slice(sIdx, eIdx)) + '</mark>';
      }
      pos = eIdx;
    }
    if (pos < raw.length) {
      out += esc(raw.slice(pos));
    }
    return out;
  }

  const copyText = Cobolt.Utils.copyText;

  Cobolt.UI.ResultsDrawer = {
    _el: null,
    _callbacks: {},
    _open: false,
    _tab: 'matches', // 'matches' | 'bookmarks'
    _renderLimit: DEFAULT_DRAWER_LIMIT,
    _matchData: {
      query: '',
      regex: false,
      caseSensitive: false,
      inSelection: false,
      totalMatches: 0,
      lines: [],
      error: null
    },

    init(options) {
      const opts = options || {};
      this._callbacks = opts;
      this._el = opts.drawerEl || document.getElementById('editor-bottom-drawer');
      this._bindEvents();
    },

    isOpen() {
      return Boolean(this._open);
    },

    getMemoryStats() {
      const lines = (this._matchData && Array.isArray(this._matchData.lines)) ? this._matchData.lines : [];
      let bytes = 0;
      for (let i = 0; i < lines.length; i++) {
        bytes += (lines[i] && lines[i].text ? lines[i].text.length * 2 : 0) + 64;
      }
      return {
        bytes: bytes,
        lineCount: lines.length
      };
    },

    clearMatchesCache() {
      const before = this.getMemoryStats().bytes;
      this._matchData.lines = [];
      this._matchData.totalMatches = 0;
      this._matchData.query = '';
      this._matchData.error = null;
      if (this._open && this._tab === 'matches') {
        this.render();
      }
      return before;
    },

    openTab(tab) {
      this._tab = tab === 'bookmarks' ? 'bookmarks' : 'matches';
      this._renderLimit = DEFAULT_DRAWER_LIMIT;
      this._open = true;
      if (this._el) this._el.hidden = false;
      this.render();
    },

    close() {
      if (!this._el || !this._open) return;
      this._open = false;
      this._el.hidden = true;
    },

    showMatches(payload) {
      const p = payload || {};
      this._matchData = {
        query: p.query || '',
        regex: Boolean(p.regex),
        caseSensitive: Boolean(p.caseSensitive),
        inSelection: Boolean(p.inSelection),
        totalMatches: Number(p.totalMatches) || 0,
        lines: Array.isArray(p.lines) ? p.lines : [],
        error: p.error || null
      };
      this.openTab('matches');
    },

    showBookmarks() {
      this.openTab('bookmarks');
    },

    refreshBookmarks() {
      if (this._open && this._tab === 'bookmarks') {
        this.render();
      } else if (this._open && this._el) {
        const bmTab = this._el.querySelector('[data-drawer-tab="bookmarks"]');
        const ed = this._getEditor();
        const count = ed && typeof ed.getBookmarks === 'function' ? ed.getBookmarks().length : 0;
        if (bmTab) bmTab.textContent = 'Marcadores (' + count + ')';
      }
    },

    _getEditor() {
      return typeof this._callbacks.getEditor === 'function' ? this._callbacks.getEditor() : null;
    },

    _bindEvents() {
      if (!this._el) return;

      this._el.addEventListener('click', (e) => {
        if (e.target.closest('[data-drawer-close]')) {
          this.close();
          return;
        }

        const tabBtn = e.target.closest('[data-drawer-tab]');
        if (tabBtn) {
          this._tab = tabBtn.getAttribute('data-drawer-tab') === 'bookmarks' ? 'bookmarks' : 'matches';
          this._renderLimit = DEFAULT_DRAWER_LIMIT;
          this.render();
          return;
        }

        if (e.target.closest('[data-drawer-more]')) {
          this._renderLimit += DEFAULT_DRAWER_LIMIT;
          this.render();
          return;
        }

        const ed = this._getEditor();

        if (e.target.closest('[data-drawer-refresh-matches]')) {
          if (typeof this._callbacks.onRefreshMatches === 'function') {
            this._callbacks.onRefreshMatches();
          }
          return;
        }

        if (e.target.closest('[data-drawer-copy-matches]')) {
          const text = this._matchData.lines.map((it) => it.text).join('\n');
          if (!text) return;
          copyText(text)
            .then(() => {
              if (Cobolt.UI.Toast) {
                Cobolt.UI.Toast.show(
                  'Copiadas ' + this._matchData.lines.length + ' línea(s) coincidentes.',
                  'success'
                );
              }
            })
            .catch(() => {});
          return;
        }

        if (e.target.closest('[data-drawer-copy-bookmarks]')) {
          if (!ed || typeof ed.getBookmarkedLinesData !== 'function') return;
          const items = ed.getBookmarkedLinesData();
          if (!items.length) return;
          copyText(items.map((it) => it.text).join('\n'))
            .then(() => {
              if (Cobolt.UI.Toast) {
                Cobolt.UI.Toast.show('Copiadas ' + items.length + ' línea(s) marcadas.', 'success');
              }
            })
            .catch(() => {});
          return;
        }

        if (e.target.closest('[data-drawer-clear-bookmarks]')) {
          if (ed && typeof ed.clearBookmarks === 'function') {
            ed.clearBookmarks();
          }
          return;
        }

        const navBm = e.target.closest('[data-drawer-bm-nav]');
        if (navBm) {
          if (ed && typeof ed.stepBookmark === 'function') {
            const delta = parseInt(navBm.getAttribute('data-drawer-bm-nav'), 10) || 1;
            ed.stepBookmark(delta);
          }
          return;
        }

        const rmBm = e.target.closest('[data-drawer-bm-remove]');
        if (rmBm) {
          e.stopPropagation();
          const ln = parseInt(rmBm.getAttribute('data-drawer-bm-remove'), 10);
          if (ed && typeof ed.toggleBookmark === 'function' && ln > 0) {
            ed.toggleBookmark(ln);
          }
          return;
        }

        const row = e.target.closest('[data-drawer-jump-line]');
        if (row) {
          const ln = parseInt(row.getAttribute('data-drawer-jump-line'), 10) || 1;
          const col = parseInt(row.getAttribute('data-drawer-jump-col'), 10) || 1;
          if (typeof this._callbacks.onJump === 'function') {
            this._callbacks.onJump(ln, col);
          }
        }
      });
    },

    render() {
      if (!this._el || !this._open) return;

      const ed = this._getEditor();
      const bmItems = (ed && typeof ed.getBookmarkedLinesData === 'function')
        ? ed.getBookmarkedLinesData()
        : [];
      const mData = this._matchData;
      const isMatches = this._tab === 'matches';

      let summaryHtml = '';
      let actionsHtml = '';
      let bodyHtml = '';

      if (isMatches) {
        const flags = [];
        if (mData.regex) flags.push('Regex');
        if (mData.caseSensitive) flags.push('Aa');
        if (mData.inSelection) flags.push('Selección');
        const flagSuffix = flags.length ? (' [' + flags.join(', ') + ']') : '';

        summaryHtml = mData.query
          ? ('"' + esc(mData.query) + '"' + esc(flagSuffix) + ' · ' + mData.totalMatches + ' en ' + mData.lines.length + ' línea(s)')
          : 'Sin búsqueda activa';

        actionsHtml =
          '<button type="button" class="mini-btn" data-drawer-refresh-matches title="Actualizar lista">↻</button>' +
          '<button type="button" class="mini-btn" data-drawer-copy-matches ' +
            (mData.lines.length === 0 ? 'disabled' : '') + '>Copiar líneas</button>';

        if (mData.error) {
          bodyHtml = '<div class="muted-text" style="padding:14px 16px;color:var(--color-error)">Regex inválida: ' + esc(mData.error) + '</div>';
        } else if (!mData.query) {
          bodyHtml = '<div class="muted-text" style="padding:14px 16px">Escribe una búsqueda en Ctrl+F y pulsa "Listar líneas".</div>';
        } else if (mData.lines.length === 0) {
          bodyHtml = '<div class="muted-text" style="padding:14px 16px">No se encontraron líneas coincidentes.</div>';
        } else {
          const shown = mData.lines.slice(0, this._renderLimit);
          bodyHtml = shown.map((item) => {
            return (
              '<button type="button" class="drawer-row" data-drawer-jump-line="' + esc(item.line) + '" data-drawer-jump-col="' + esc(item.firstCol) + '">' +
                '<span class="drawer-ln">' + esc(item.line) + '</span>' +
                '<span class="drawer-code">' + highlightRanges(item.text, item.ranges) + '</span>' +
              '</button>'
            );
          }).join('');
          if (mData.lines.length > shown.length) {
            bodyHtml +=
              '<div style="padding:8px;text-align:center">' +
                '<button type="button" class="mini-btn" data-drawer-more>Mostrar más líneas (' +
                  (mData.lines.length - shown.length) + ' restantes)</button>' +
              '</div>';
          }
        }
      } else {
        summaryHtml = bmItems.length + ' marcador(es) en el archivo';
        actionsHtml =
          (bmItems.length > 1
            ? '<button type="button" class="mini-btn" data-drawer-bm-nav="-1" title="Marcador anterior (Shift+F2)">↑</button>' +
              '<button type="button" class="mini-btn" data-drawer-bm-nav="1" title="Siguiente marcador (F2)">↓</button>'
            : '') +
          '<button type="button" class="mini-btn" data-drawer-copy-bookmarks ' +
            (bmItems.length === 0 ? 'disabled' : '') + '>Copiar líneas marcadas</button>' +
          '<button type="button" class="mini-btn" data-drawer-clear-bookmarks ' +
            (bmItems.length === 0 ? 'disabled' : '') + '>Limpiar</button>';

        if (bmItems.length === 0) {
          bodyHtml =
            '<div class="muted-text" style="padding:14px 16px">' +
              'No hay marcadores. Pulsa <code>Ctrl+F2</code> o haz clic en el borde izquierdo de un número de línea.' +
            '</div>';
        } else {
          bodyHtml = bmItems.map((item) => {
            return (
              '<div class="drawer-row" role="button" tabindex="0" data-drawer-jump-line="' + esc(item.line) + '" data-drawer-jump-col="8">' +
                '<span class="drawer-bm-badge" aria-hidden="true">⚑</span>' +
                '<span class="drawer-ln">' + esc(item.line) + '</span>' +
                '<span class="drawer-code">' + esc(item.text) + '</span>' +
                '<button type="button" class="drawer-row-rm" data-drawer-bm-remove="' + esc(item.line) + '" title="Quitar marcador">✕</button>' +
              '</div>'
            );
          }).join('');
        }
      }

      this._el.innerHTML =
        '<div class="drawer-header">' +
          '<div class="drawer-tabs" role="tablist">' +
            '<button type="button" class="drawer-tab' + (isMatches ? ' active' : '') + '" data-drawer-tab="matches">' +
              'Resultados (' + mData.lines.length + ')' +
            '</button>' +
            '<button type="button" class="drawer-tab' + (!isMatches ? ' active' : '') + '" data-drawer-tab="bookmarks">' +
              'Marcadores (' + bmItems.length + ')' +
            '</button>' +
          '</div>' +
          '<div class="drawer-actions">' +
            '<span class="drawer-summary">' + summaryHtml + '</span>' +
            actionsHtml +
            '<button type="button" class="mini-btn" data-drawer-close title="Cerrar panel inferior">✕</button>' +
          '</div>' +
        '</div>' +
        '<div class="drawer-list">' + bodyHtml + '</div>';
    }
  };
})(window.Cobolt);
