/**
 * Cobolt — Panel de Consumo y Gestión de Memoria
 * Classic IIFE script attached to window.Cobolt.UI.MemoryPanel.
 * Muestra el uso de Heap JS (si está disponible) + desglose de buffers internos de Cobolt
 * y permite liberar historiales/cachés o limitar la retención de Undo.
 */
(function (Cobolt) {
  'use strict';

  Cobolt.UI = Cobolt.UI || {};

  const esc = Cobolt.Utils.escapeHtml;
  const UNDO_LIMIT_KEY = 'cobolt.mem.undoMax';

  function formatBytes(bytes) {
    const b = Math.max(0, Number(bytes) || 0);
    if (b < 1024) return b + ' B';
    if (b < 1024 * 1024) return (b / 1024).toFixed(1) + ' KB';
    return (b / (1024 * 1024)).toFixed(2) + ' MB';
  }

  function safeGetUndoLimit() {
    try {
      const raw = parseInt(window.localStorage.getItem(UNDO_LIMIT_KEY), 10);
      if (raw === 10 || raw === 20 || raw === 40) return raw;
    } catch (_) {}
    return 40;
  }

  function safeSetUndoLimit(limit) {
    try {
      window.localStorage.setItem(UNDO_LIMIT_KEY, String(limit));
    } catch (_) {}
  }

  function readSessionBytes() {
    try {
      const raw = window.localStorage.getItem('cobolt.session');
      return raw ? raw.length * 2 : 0;
    } catch (_) {
      return 0;
    }
  }

  Cobolt.UI.MemoryPanel = {
    _panelEl: null,
    _statusBtnEl: null,
    _callbacks: {},
    _open: false,
    _bound: false,
    _undoLimit: 40,
    _statusTimer: null,
    _panelTimer: null,

    init(options) {
      const opts = options || {};
      this._callbacks = opts;
      this._panelEl = opts.panelEl || document.getElementById('memory-panel');
      this._statusBtnEl = opts.statusBtnEl || document.getElementById('status-mem-btn');
      this._undoLimit = safeGetUndoLimit();
      if (typeof this._callbacks.onUndoLimitChange === 'function') {
        this._callbacks.onUndoLimitChange(this._undoLimit);
      }
      this._bindEvents();
      this.refresh();
      this._startStatusTicker();
    },

    getUndoLimit() {
      return this._undoLimit;
    },

    isOpen() {
      return Boolean(this._open);
    },

    open() {
      if (!this._panelEl) return;
      this._open = true;
      this._panelEl.hidden = false;
      this.refresh();
      this._startPanelTicker();
      this._notifyState();
    },

    close() {
      if (!this._panelEl || !this._open) return;
      this._open = false;
      this._panelEl.hidden = true;
      clearInterval(this._panelTimer);
      this._panelTimer = null;
      this._notifyState();
    },

    toggle() {
      if (this._open) this.close();
      else this.open();
    },

    _notifyState() {
      if (this._statusBtnEl) {
        this._statusBtnEl.setAttribute('aria-pressed', String(Boolean(this._open)));
      }
      if (typeof this._callbacks.onOpenChange === 'function') {
        this._callbacks.onOpenChange(this._open);
      }
    },

    _startStatusTicker() {
      clearInterval(this._statusTimer);
      this._statusTimer = setInterval(() => {
        if (document.hidden) return;
        this._updateStatusChip(this._collectMetrics());
      }, 3000);
    },

    _startPanelTicker() {
      clearInterval(this._panelTimer);
      this._panelTimer = setInterval(() => {
        if (!this._open || document.hidden) return;
        this.refresh();
      }, 1500);
    },

    _collectMetrics() {
      const priEd = typeof this._callbacks.getPrimaryEditor === 'function' ? this._callbacks.getPrimaryEditor() : null;
      const secEd = typeof this._callbacks.getSecondaryEditor === 'function' ? this._callbacks.getSecondaryEditor() : null;
      const splitOpen = typeof this._callbacks.isSplitOpen === 'function' ? Boolean(this._callbacks.isSplitOpen()) : false;
      const analysis = typeof this._callbacks.getAnalysis === 'function' ? this._callbacks.getAnalysis() : null;

      const priStats = (priEd && typeof priEd.getMemoryStats === 'function')
        ? priEd.getMemoryStats()
        : { docBytes: 0, lineCount: 0, undoBytes: 0, undoStates: 0, undoMax: this._undoLimit, volatileBytes: 0 };

      const secStats = (secEd && typeof secEd.getMemoryStats === 'function')
        ? secEd.getMemoryStats()
        : null;

      let analysisBytes = 0;
      let analysisCounts = { vars: 0, paras: 0, diags: 0 };
      if (analysis) {
        analysisCounts.vars = Array.isArray(analysis.variables) ? analysis.variables.length : 0;
        analysisCounts.paras = Array.isArray(analysis.paragraphs) ? analysis.paragraphs.length : 0;
        analysisCounts.diags = Array.isArray(analysis.diagnostics) ? analysis.diagnostics.length : 0;
        const sqlCount = Array.isArray(analysis.sqlBlocks) ? analysis.sqlBlocks.length : 0;
        analysisBytes =
          analysisCounts.vars * 360 +
          analysisCounts.paras * 280 +
          analysisCounts.diags * 180 +
          sqlCount * 240 +
          priStats.lineCount * 120;
      }

      const diffStats = (Cobolt.UI.DiffModal && typeof Cobolt.UI.DiffModal.getMemoryStats === 'function')
        ? Cobolt.UI.DiffModal.getMemoryStats()
        : { bytes: 0, fileCount: 0, rowCount: 0 };

      const drawerStats = (Cobolt.UI.ResultsDrawer && typeof Cobolt.UI.ResultsDrawer.getMemoryStats === 'function')
        ? Cobolt.UI.ResultsDrawer.getMemoryStats()
        : { bytes: 0, lineCount: 0 };

      const sessionBytes = readSessionBytes();
      const splitBytes = secStats ? (secStats.docBytes + secStats.undoBytes + secStats.volatileBytes) : 0;
      const totalInternalBytes =
        priStats.docBytes +
        priStats.undoBytes +
        priStats.volatileBytes +
        analysisBytes +
        splitBytes +
        diffStats.bytes +
        drawerStats.bytes;

      const perfMem = (window.performance && window.performance.memory) ? window.performance.memory : null;
      const heap = perfMem ? {
        used: perfMem.usedJSHeapSize || 0,
        total: perfMem.totalJSHeapSize || 0,
        limit: perfMem.jsHeapSizeLimit || 0
      } : null;

      const domNodes = this._open ? document.getElementsByTagName('*').length : 0;

      return {
        pri: priStats,
        sec: secStats,
        splitOpen: splitOpen,
        splitBytes: splitBytes,
        analysisBytes: analysisBytes,
        analysisCounts: analysisCounts,
        diff: diffStats,
        drawer: drawerStats,
        sessionBytes: sessionBytes,
        totalInternalBytes: totalInternalBytes,
        heap: heap,
        domNodes: domNodes
      };
    },

    _updateStatusChip(m) {
      const btn = this._statusBtnEl;
      if (!btn || !m) return;
      btn.classList.remove('is-warn', 'is-crit');

      if (m.heap && m.heap.used > 0) {
        const mb = (m.heap.used / (1024 * 1024)).toFixed(1);
        const pct = m.heap.limit > 0 ? (m.heap.used / m.heap.limit) * 100 : 0;
        btn.textContent = 'RAM ' + mb + ' MB';
        btn.title = 'Heap JS usado: ' + formatBytes(m.heap.used) + ' / ' + formatBytes(m.heap.limit) + ' · Buffers Cobolt: ' + formatBytes(m.totalInternalBytes) + ' (clic para gestionar)';
        if (pct >= 82 || m.heap.used > 300 * 1024 * 1024) btn.classList.add('is-crit');
        else if (pct >= 65 || m.heap.used > 150 * 1024 * 1024) btn.classList.add('is-warn');
      } else {
        btn.textContent = 'MEM ' + formatBytes(m.totalInternalBytes);
        btn.title = 'Memoria estimada en buffers internos de Cobolt (clic para gestionar)';
      }
    },

    refresh() {
      const m = this._collectMetrics();
      this._updateStatusChip(m);
      if (this._open) {
        this._render(m);
      }
    },

    freeAllMemory() {
      const priEd = typeof this._callbacks.getPrimaryEditor === 'function' ? this._callbacks.getPrimaryEditor() : null;
      const secEd = typeof this._callbacks.getSecondaryEditor === 'function' ? this._callbacks.getSecondaryEditor() : null;
      const splitOpen = typeof this._callbacks.isSplitOpen === 'function' ? Boolean(this._callbacks.isSplitOpen()) : false;
      let freed = 0;

      if (priEd) {
        if (typeof priEd.clearUndoHistory === 'function') freed += priEd.clearUndoHistory();
        if (typeof priEd.clearVolatileCaches === 'function') freed += priEd.clearVolatileCaches();
      }
      if (secEd) {
        if (!splitOpen && typeof this._callbacks.releaseSecondaryEditor === 'function') {
          const secStats = typeof secEd.getMemoryStats === 'function' ? secEd.getMemoryStats() : null;
          freed += secStats ? (secStats.docBytes + secStats.undoBytes + secStats.volatileBytes) : 0;
          this._callbacks.releaseSecondaryEditor(true);
        } else {
          if (typeof secEd.clearUndoHistory === 'function') freed += secEd.clearUndoHistory();
          if (typeof secEd.clearVolatileCaches === 'function') freed += secEd.clearVolatileCaches();
        }
      }
      if (Cobolt.UI.DiffModal && typeof Cobolt.UI.DiffModal.clearMemoryCache === 'function') {
        freed += Cobolt.UI.DiffModal.clearMemoryCache();
      }
      if (Cobolt.UI.ResultsDrawer && typeof Cobolt.UI.ResultsDrawer.clearMatchesCache === 'function') {
        freed += Cobolt.UI.ResultsDrawer.clearMatchesCache();
      }

      this.refresh();
      if (Cobolt.UI.Toast) {
        Cobolt.UI.Toast.show(
          freed > 0
            ? ('Memoria liberada: ' + formatBytes(freed) + ' de historiales y cachés.')
            : 'Los buffers y cachés ya están al mínimo.',
          'success'
        );
      }
    },

    _bindEvents() {
      if (this._bound) return;
      this._bound = true;

      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) this.refresh();
      });

      document.addEventListener('mousedown', (e) => {
        if (!this._open || !this._panelEl) return;
        if (this._panelEl.contains(e.target)) return;
        if (this._statusBtnEl && this._statusBtnEl.contains(e.target)) return;
        this.close();
      });

      if (!this._panelEl) return;

      this._panelEl.addEventListener('click', (e) => {
        if (e.target.closest('[data-mem-close]')) {
          this.close();
          return;
        }
        if (e.target.closest('[data-mem-refresh]')) {
          this.refresh();
          return;
        }
        if (e.target.closest('[data-mem-free-all]')) {
          this.freeAllMemory();
          return;
        }

        const priEd = typeof this._callbacks.getPrimaryEditor === 'function' ? this._callbacks.getPrimaryEditor() : null;
        const secEd = typeof this._callbacks.getSecondaryEditor === 'function' ? this._callbacks.getSecondaryEditor() : null;

        if (e.target.closest('[data-mem-clear-undo]')) {
          let freed = 0;
          if (priEd && typeof priEd.clearUndoHistory === 'function') freed += priEd.clearUndoHistory();
          if (secEd && typeof secEd.clearUndoHistory === 'function') freed += secEd.clearUndoHistory();
          this.refresh();
          if (Cobolt.UI.Toast) {
            Cobolt.UI.Toast.show('Historial Deshacer/Rehacer vaciado (' + formatBytes(freed) + ').', 'info');
          }
          return;
        }

        if (e.target.closest('[data-mem-clear-diff]')) {
          let freed = 0;
          if (Cobolt.UI.DiffModal && typeof Cobolt.UI.DiffModal.clearMemoryCache === 'function') {
            freed = Cobolt.UI.DiffModal.clearMemoryCache();
          }
          this.refresh();
          if (Cobolt.UI.Toast) {
            Cobolt.UI.Toast.show('Caché del comparador Diff limpiada (' + formatBytes(freed) + ').', 'info');
          }
          return;
        }

        if (e.target.closest('[data-mem-release-split]')) {
          if (typeof this._callbacks.releaseSecondaryEditor === 'function') {
            this._callbacks.releaseSecondaryEditor(false);
          }
          this.refresh();
          if (Cobolt.UI.Toast) {
            Cobolt.UI.Toast.show('Instancia secundaria de vista dividida liberada.', 'info');
          }
          return;
        }

        if (e.target.closest('[data-mem-clear-session]')) {
          if (typeof this._callbacks.clearSavedSession === 'function') {
            this._callbacks.clearSavedSession();
          }
          this.refresh();
          if (Cobolt.UI.Toast) {
            Cobolt.UI.Toast.show('Copia de sesión eliminada de localStorage.', 'info');
          }
          return;
        }

        const limitBtn = e.target.closest('[data-mem-undo-limit]');
        if (limitBtn) {
          const val = parseInt(limitBtn.getAttribute('data-mem-undo-limit'), 10) || 40;
          this._undoLimit = val;
          safeSetUndoLimit(val);
          if (typeof this._callbacks.onUndoLimitChange === 'function') {
            this._callbacks.onUndoLimitChange(val);
          }
          this.refresh();
        }
      });
    },

    _render(m) {
      if (!this._panelEl) return;
      const undoTotalBytes = m.pri.undoBytes + (m.sec ? m.sec.undoBytes : 0);
      const undoTotalStates = m.pri.undoStates + (m.sec ? m.sec.undoStates : 0);

      let heapHtml = '';
      if (m.heap && m.heap.limit > 0) {
        const pct = Math.min(100, (m.heap.used / m.heap.limit) * 100);
        const levelCls = (pct >= 82 || m.heap.used > 300 * 1024 * 1024)
          ? ' is-crit'
          : ((pct >= 65 || m.heap.used > 150 * 1024 * 1024) ? ' is-warn' : '');
        heapHtml =
          '<div class="mem-section">' +
            '<div class="mem-heap-head">' +
              '<span>Heap JS del navegador</span>' +
              '<strong>' + esc(formatBytes(m.heap.used)) + ' / ' + esc(formatBytes(m.heap.limit)) + '</strong>' +
            '</div>' +
            '<div class="mem-meter-bar"><div class="mem-meter-fill' + levelCls + '" style="width:' + pct.toFixed(1) + '%"></div></div>' +
            '<div class="mem-heap-sub">' +
              '<span>Reservado: ' + esc(formatBytes(m.heap.total)) + ' (' + pct.toFixed(1) + ' %)</span>' +
              '<span>Buffers Cobolt: ' + esc(formatBytes(m.totalInternalBytes)) + '</span>' +
            '</div>' +
          '</div>';
      } else {
        heapHtml =
          '<div class="mem-section">' +
            '<div class="mem-heap-head">' +
              '<span>Buffers internos Cobolt</span>' +
              '<strong>' + esc(formatBytes(m.totalInternalBytes)) + '</strong>' +
            '</div>' +
            '<div class="mem-heap-sub">' +
              '<span>Este navegador no expone <code>performance.memory</code>; se muestran los buffers internos.</span>' +
            '</div>' +
          '</div>';
      }

      const splitStatus = m.sec
        ? (m.splitOpen ? ('Activa (' + formatBytes(m.splitBytes) + ')') : ('En RAM (' + formatBytes(m.splitBytes) + ')'))
        : 'Sin crear (0 B)';

      const diffSub = m.diff.fileCount > 0
        ? (m.diff.fileCount + ' archivo(s) · ' + m.diff.rowCount + ' filas')
        : 'Vacío';

      const drawerSub = m.drawer.lineCount > 0
        ? (m.drawer.lineCount + ' líneas')
        : 'Vacío';

      const undoLimits = [10, 20, 40].map((lim) => {
        const active = this._undoLimit === lim ? ' active' : '';
        return '<button type="button" class="filter-pill' + active + '" data-mem-undo-limit="' + lim + '">' + lim + '</button>';
      }).join('');

      this._panelEl.innerHTML =
        '<div class="display-panel-header">' +
          '<div class="display-panel-title"><strong>Memoria y rendimiento</strong></div>' +
          '<div style="display:flex;align-items:center;gap:4px">' +
            '<button type="button" class="mini-btn" data-mem-refresh title="Actualizar lectura">↻</button>' +
            '<button type="button" class="mini-btn" data-mem-close title="Cerrar (Esc)">✕</button>' +
          '</div>' +
        '</div>' +
        '<div class="mem-body">' +
          heapHtml +
          '<div class="mem-breakdown">' +
            '<div class="mem-row"><span>Documento en editor</span><span class="mem-val">' + esc(formatBytes(m.pri.docBytes)) + ' · ' + esc(m.pri.lineCount) + ' lín.</span></div>' +
            '<div class="mem-row"><span>Historial Undo / Redo</span><span class="mem-val">' + esc(formatBytes(undoTotalBytes)) + ' · ' + esc(undoTotalStates) + ' est.</span></div>' +
            '<div class="mem-row"><span>Análisis estático (AST)</span><span class="mem-val">' + esc(formatBytes(m.analysisBytes)) + ' · ' + esc(m.analysisCounts.vars) + 'v / ' + esc(m.analysisCounts.paras) + 'p</span></div>' +
            '<div class="mem-row"><span>Vista dividida</span><span class="mem-val">' + esc(splitStatus) + '</span></div>' +
            '<div class="mem-row"><span>Comparador Diff</span><span class="mem-val">' + esc(formatBytes(m.diff.bytes)) + ' · ' + esc(diffSub) + '</span></div>' +
            '<div class="mem-row"><span>Lista búsqueda / cachés</span><span class="mem-val">' + esc(formatBytes(m.pri.volatileBytes + m.drawer.bytes)) + ' · ' + esc(drawerSub) + '</span></div>' +
            '<div class="mem-row"><span>Sesión localStorage · DOM</span><span class="mem-val">' + esc(formatBytes(m.sessionBytes)) + ' · ' + esc(m.domNodes) + ' nodos</span></div>' +
          '</div>' +
          '<div class="mem-actions">' +
            '<button type="button" class="btn btn-primary btn-sm" style="width:100%" data-mem-free-all>Liberar memoria ahora</button>' +
            '<div class="mem-actions-grid">' +
              '<button type="button" class="mini-btn" data-mem-clear-undo ' + (undoTotalBytes === 0 ? 'disabled' : '') + '>Vaciar Undo/Redo</button>' +
              '<button type="button" class="mini-btn" data-mem-clear-diff ' + (m.diff.bytes === 0 ? 'disabled' : '') + '>Limpiar Diff</button>' +
              '<button type="button" class="mini-btn" data-mem-release-split ' + (!m.sec ? 'disabled' : '') + '>Liberar Split</button>' +
              '<button type="button" class="mini-btn" data-mem-clear-session ' + (m.sessionBytes === 0 ? 'disabled' : '') + '>Borrar sesión</button>' +
            '</div>' +
          '</div>' +
          '<div class="mem-limit-row">' +
            '<span class="muted-text">Límite de Undo por vista</span>' +
            '<div class="filter-pills">' + undoLimits + '</div>' +
          '</div>' +
        '</div>';
    }
  };
})(window.Cobolt);
