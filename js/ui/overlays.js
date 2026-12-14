/**
 * Cobolt — Overlays, Modales, Paleta Rápida, Buscar/Reemplazar, Popover de Variable y Toasts
 */
(function (Cobolt) {
  'use strict';

  Cobolt.UI = Cobolt.UI || {};

  const esc = Cobolt.Utils.escapeHtml;
  const clamp = Cobolt.Utils.clamp;

  /* ========================================================================
     Toasts
     ======================================================================== */
  Cobolt.UI.Toast = {
    show(message, type) {
      const host = document.getElementById('toast-container');
      if (!host) return;
      const kind = type || 'info';
      const el = document.createElement('div');
      el.className = 'toast toast-' + kind;
      el.setAttribute('role', 'status');
      el.innerHTML = '<span>' + esc(message) + '</span>';
      el.addEventListener('click', () => el.remove());
      host.appendChild(el);

      setTimeout(() => {
        if (el.parentNode) el.remove();
      }, 3200);
    }
  };

  /* ========================================================================
     Utilidades
     ======================================================================== */
  function scoreMatch(text, query) {
    if (!query) return 1;
    const t = String(text || '').toLowerCase();
    const q = String(query || '').toLowerCase().trim();
    if (!q) return 1;
    if (t === q) return 100;
    if (t.startsWith(q)) return 80;
    const idx = t.indexOf(q);
    if (idx !== -1) return 60 - Math.min(idx, 30);

    let ti = 0;
    let qi = 0;
    let streak = 0;
    let score = 0;
    while (ti < t.length && qi < q.length) {
      if (t[ti] === q[qi]) {
        qi++;
        streak++;
        score += 2 + streak;
      } else {
        streak = 0;
      }
      ti++;
    }
    return qi === q.length ? Math.min(40, score) : 0;
  }

  const copyToClipboard = Cobolt.Utils.copyText;

  Cobolt.UI.Overlays = {
    _callbacks: {},
    _analysis: null,
    _filename: 'SIN-TITULO.cbl',

    _findState: {
      open: false,
      showReplace: false,
      query: '',
      replace: '',
      caseSensitive: false,
      regex: false,
      inSelection: false,
      selectionBounds: null,
      regexError: null,
      matches: [],
      currentIndex: -1
    },

    _cmdState: {
      open: false,
      query: '',
      items: [],
      activeIndex: 0
    },

    _exportState: {
      open: false,
      format: 'md'
    },

    _renameState: {
      open: false,
      symbolName: '',
      symbolKind: 'variable',
      newName: '',
      plan: null,
      context: null
    },

    _ctxState: {
      open: false,
      payload: null,
      actions: []
    },

    _popoverHideTimer: null,
    _popoverVar: null,
    _popoverPinnedHover: false,
    _els: {},

    init(callbacks) {
      this._callbacks = callbacks || {};
      this._els = {
        find: document.getElementById('find-overlay'),
        goto: document.getElementById('goto-modal'),
        command: document.getElementById('command-modal'),
        exportModal: document.getElementById('export-modal'),
        renameModal: document.getElementById('rename-modal'),
        popover: document.getElementById('var-popover'),
        contextMenu: document.getElementById('editor-context-menu')
      };

      this._bindPopoverEvents();
      this._bindContextMenuEvents();
    },

    setContext(analysis, filename) {
      this._analysis = analysis || null;
      if (filename) this._filename = filename;
      if (this._cmdState.open) {
        this._renderCommandResults();
      }
    },

    resetFindSelectionBounds() {
      this._findState.selectionBounds = null;
      this._findState.inSelection = false;
      if (this._findState.open && this._els.find) {
        this._renderFindBar();
        this._runFind(false, false);
      }
    },

    hasBlockingModalOpen() {
      return (
        this._cmdState.open ||
        this._exportState.open ||
        this._renameState.open ||
        (this._els.goto && !this._els.goto.hidden) ||
        (Cobolt.UI.DiffModal && typeof Cobolt.UI.DiffModal.isOpen === 'function' && Cobolt.UI.DiffModal.isOpen())
      );
    },

    hasActiveFindQuery() {
      return Boolean(this._findState.open && this._findState.query && this._findState.query.length > 0);
    },

    stepFindFromShortcut(delta) {
      if (!this.hasActiveFindQuery()) return false;
      const keepInputFocus = Boolean(
        document.activeElement &&
        this._els.find &&
        this._els.find.contains(document.activeElement)
      );
      this._stepFind(delta < 0 ? -1 : 1, keepInputFocus);
      return true;
    },

    hasOpenOverlay() {
      return (
        this._ctxState.open ||
        this._findState.open ||
        this._cmdState.open ||
        this._exportState.open ||
        this._renameState.open ||
        (this._els.goto && !this._els.goto.hidden)
      );
    },

    closeTopmost() {
      if (this._ctxState.open) {
        this.closeContextMenu();
        return true;
      }
      if (this._els.popover && !this._els.popover.hidden) {
        this.hideVarPopover(true);
      }
      if (this._renameState.open) {
        this.closeRename();
        return true;
      }
      if (this._cmdState.open) {
        this.closeCommandPalette();
        return true;
      }
      if (this._exportState.open) {
        this.closeExport();
        return true;
      }
      if (this._els.goto && !this._els.goto.hidden) {
        this.closeGoTo();
        return true;
      }
      if (this._findState.open) {
        this.closeFind();
        return true;
      }
      return false;
    },

    /* ======================================================================
       1. Find & Replace (#find-overlay)
       ====================================================================== */
    openFind(withReplace, initialQuery) {
      if (!this._els.find) return;
      const st = this._findState;
      st.open = true;
      st.showReplace = Boolean(withReplace);

      const captured = this._captureSelectionBounds();
      st.selectionBounds = captured;
      if (withReplace && captured) {
        if (captured.type === 'column' || (captured.endLine > captured.startLine)) {
          st.inSelection = true;
        }
      } else if (!captured) {
        st.inSelection = false;
      }

      if (typeof initialQuery === 'string' && initialQuery.length > 0) {
        st.query = initialQuery;
      }

      this._els.find.hidden = false;
      this._renderFindBar();

      const input = this._els.find.querySelector('[data-find-input]');
      if (input) {
        input.focus();
        input.select();
      }
      this._runFind(false, true);
    },

    _captureSelectionBounds() {
      const editor = this._callbacks.getEditor ? this._callbacks.getEditor() : null;
      if (!editor) return null;
      if (typeof editor.getColumnSelection === 'function') {
        const colRect = editor.getColumnSelection();
        if (colRect && colRect.colCount > 0) {
          return {
            type: 'column',
            startLine: colRect.startLine,
            endLine: colRect.endLine,
            startCol: colRect.startCol,
            endCol: colRect.endCol
          };
        }
      }
      if (typeof editor.getSelectionOffsets === 'function') {
        const sel = editor.getSelectionOffsets();
        if (sel && sel.end > sel.start) {
          const lines = typeof editor.getSelectedLineRange === 'function'
            ? editor.getSelectedLineRange()
            : { startLine: 1, endLine: 1 };
          return {
            type: 'linear',
            start: sel.start,
            end: sel.end,
            startLine: lines.startLine,
            endLine: lines.endLine
          };
        }
      }
      return null;
    },

    _formatSelectionLabel(bounds) {
      if (!bounds) return 'Sin selección';
      if (bounds.type === 'column') {
        return 'Cols ' + bounds.startCol + '–' + (bounds.endCol - 1) + ' · L' + bounds.startLine + '–' + bounds.endLine;
      }
      return 'L' + bounds.startLine + '–L' + bounds.endLine;
    },

    _buildSearchOptions() {
      const st = this._findState;
      return {
        caseSensitive: st.caseSensitive,
        regex: st.regex,
        inSelection: Boolean(st.inSelection && st.selectionBounds),
        selectionBounds: st.selectionBounds
      };
    },

    listAllFindMatches() {
      const editor = this._callbacks.getEditor ? this._callbacks.getEditor() : null;
      const st = this._findState;
      if (!editor || typeof editor.getMatchedLines !== 'function') return;
      const opts = this._buildSearchOptions();
      const res = editor.getMatchedLines(st.query, opts);
      if (Cobolt.UI.ResultsDrawer && typeof Cobolt.UI.ResultsDrawer.showMatches === 'function') {
        Cobolt.UI.ResultsDrawer.showMatches({
          query: st.query,
          regex: st.regex,
          caseSensitive: st.caseSensitive,
          inSelection: opts.inSelection,
          totalMatches: res.totalMatches,
          lines: res.lines,
          error: res.error
        });
      }
    },

    closeFind() {
      if (!this._els.find) return;
      this._findState.open = false;
      this._els.find.hidden = true;
      if (this._callbacks.onFocusEditor) this._callbacks.onFocusEditor();
    },

    _renderFindBar() {
      const st = this._findState;
      const hasSelBounds = Boolean(st.selectionBounds);
      const selActive = Boolean(st.inSelection && hasSelBounds);

      this._els.find.innerHTML =
        '<div class="find-row">' +
          '<button type="button" class="find-btn" data-find-toggle-replace title="Mostrar / ocultar reemplazo">' +
            (st.showReplace ? '▾' : '▸') +
          '</button>' +
          '<input type="text" class="find-input" data-find-input placeholder="' +
            (st.regex ? 'Buscar (Regex)…' : 'Buscar…') + '" value="' + esc(st.query) + '" aria-label="Buscar texto">' +
          '<span class="find-count" data-find-counter>0 / 0</span>' +
          '<button type="button" class="find-toggle' + (st.caseSensitive ? ' active' : '') + '" data-find-case title="Distinguir mayúsculas y minúsculas">Aa</button>' +
          '<button type="button" class="find-toggle' + (st.regex ? ' active' : '') + '" data-find-regex title="Expresión regular (Regex)">.*</button>' +
          '<button type="button" class="find-btn find-btn-accent" data-find-list title="Listar todas las líneas coincidentes">Todas</button>' +
          '<button type="button" class="find-btn" data-find-prev title="Anterior (Shift+Enter / Shift+F3)">↑</button>' +
          '<button type="button" class="find-btn" data-find-next title="Siguiente (Enter / F3)">↓</button>' +
          '<button type="button" class="find-btn" data-find-close title="Cerrar (Esc)">✕</button>' +
        '</div>' +
        (st.showReplace
          ? '<div class="find-row">' +
              '<input type="text" class="find-input" data-replace-input placeholder="' +
                (st.regex ? 'Reemplazar ($1, \\n)…' : 'Reemplazar por…') + '" value="' + esc(st.replace) + '" aria-label="Reemplazar por">' +
              '<button type="button" class="find-toggle' + (selActive ? ' active' : '') + '" data-find-in-sel title="' +
                (hasSelBounds ? ('Limitar a selección: ' + esc(this._formatSelectionLabel(st.selectionBounds))) : 'Selecciona un bloque para limitar el reemplazo') + '">En sel.</button>' +
              '<button type="button" class="find-btn" data-replace-one>Reemplazar</button>' +
              '<button type="button" class="find-btn" data-replace-all>Todos</button>' +
            '</div>' +
            (selActive
              ? '<div class="find-row-meta">' +
                  '<span class="find-scope-badge">Ámbito: ' + esc(this._formatSelectionLabel(st.selectionBounds)) + '</span>' +
                  '<button type="button" class="mini-btn" data-find-recapture-sel title="Capturar selección actual">Recapturar sel.</button>' +
                '</div>'
              : '')
          : '');

      const findInput = this._els.find.querySelector('[data-find-input]');
      const replaceInput = this._els.find.querySelector('[data-replace-input]');

      if (findInput) {
        findInput.addEventListener('input', () => {
          st.query = findInput.value;
          this._runFind(true, true);
        });
        findInput.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            this._stepFind(e.shiftKey ? -1 : 1, true);
          } else if (e.key === 'F3' && !e.ctrlKey && !e.metaKey && !e.altKey) {
            if (this.hasActiveFindQuery()) {
              e.preventDefault();
              this._stepFind(e.shiftKey ? -1 : 1, true);
            }
          } else if (e.key === 'Escape') {
            e.preventDefault();
            this.closeFind();
          }
        });
      }

      if (replaceInput) {
        replaceInput.addEventListener('input', () => {
          st.replace = replaceInput.value;
        });
        replaceInput.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            this._doReplaceOne();
          } else if (e.key === 'F3' && !e.ctrlKey && !e.metaKey && !e.altKey) {
            if (this.hasActiveFindQuery()) {
              e.preventDefault();
              this._stepFind(e.shiftKey ? -1 : 1, true);
            }
          } else if (e.key === 'Escape') {
            e.preventDefault();
            this.closeFind();
          }
        });
      }

      this._els.find.onclick = (e) => {
        if (e.target.closest('[data-find-close]')) {
          this.closeFind();
        } else if (e.target.closest('[data-find-toggle-replace]')) {
          st.showReplace = !st.showReplace;
          this._renderFindBar();
          const inp = this._els.find.querySelector(st.showReplace ? '[data-replace-input]' : '[data-find-input]');
          if (inp) inp.focus();
          this._updateFindCounter();
        } else if (e.target.closest('[data-find-case]')) {
          st.caseSensitive = !st.caseSensitive;
          this._renderFindBar();
          this._runFind(true, true);
        } else if (e.target.closest('[data-find-regex]')) {
          st.regex = !st.regex;
          this._renderFindBar();
          this._runFind(true, true);
        } else if (e.target.closest('[data-find-list]')) {
          this.listAllFindMatches();
        } else if (e.target.closest('[data-find-in-sel]')) {
          if (!st.selectionBounds) {
            const cap = this._captureSelectionBounds();
            if (!cap) {
              Cobolt.UI.Toast.show('Selecciona primero un rango de líneas o columnas en el editor.', 'info');
              return;
            }
            st.selectionBounds = cap;
          }
          st.inSelection = !st.inSelection;
          this._renderFindBar();
          this._runFind(false, false);
        } else if (e.target.closest('[data-find-recapture-sel]')) {
          const cap = this._captureSelectionBounds();
          if (cap) {
            st.selectionBounds = cap;
            st.inSelection = true;
            this._renderFindBar();
            this._runFind(false, false);
          } else {
            Cobolt.UI.Toast.show('No hay ningún bloque seleccionado en el editor.', 'info');
          }
        } else if (e.target.closest('[data-find-next]')) {
          this._stepFind(1, false);
        } else if (e.target.closest('[data-find-prev]')) {
          this._stepFind(-1, false);
        } else if (e.target.closest('[data-replace-one]')) {
          this._doReplaceOne();
        } else if (e.target.closest('[data-replace-all]')) {
          this._doReplaceAll();
        }
      };
    },

    _runFind(selectFirst, preserveFindFocus) {
      const editor = this._callbacks.getEditor ? this._callbacks.getEditor() : null;
      const st = this._findState;
      const findInput = this._els.find ? this._els.find.querySelector('[data-find-input]') : null;
      const selStart = findInput ? findInput.selectionStart : null;
      const selEnd = findInput ? findInput.selectionEnd : null;

      st.regexError = null;
      if (!editor || !st.query) {
        st.matches = [];
        st.currentIndex = -1;
        this._updateFindCounter();
        return;
      }

      const opts = this._buildSearchOptions();
      let found = [];
      if (typeof editor.findMatches === 'function') {
        const res = editor.findMatches(st.query, opts);
        if (Array.isArray(res)) {
          found = res;
        } else if (res && Array.isArray(res.matches)) {
          found = res.matches;
        } else if (typeof res === 'number') {
          found = new Array(res).fill(null);
        }
      }
      if (typeof editor.getLastFindError === 'function') {
        st.regexError = editor.getLastFindError();
      }

      st.matches = found;
      if (found.length === 0) {
        st.currentIndex = -1;
      } else if (selectFirst || st.currentIndex < 0 || st.currentIndex >= found.length) {
        st.currentIndex = 0;
        if (!opts.inSelection && typeof editor.selectMatch === 'function') {
          editor.selectMatch(st.currentIndex);
          if (preserveFindFocus && findInput) {
            findInput.focus();
            if (selStart != null && selEnd != null) {
              try { findInput.setSelectionRange(selStart, selEnd); } catch (_) {}
            }
          }
        }
      }
      this._updateFindCounter();
    },

    _stepFind(delta, keepInputFocus) {
      const editor = this._callbacks.getEditor ? this._callbacks.getEditor() : null;
      const st = this._findState;
      const findInput = this._els.find ? this._els.find.querySelector('[data-find-input]') : null;
      if (!editor || !st.query) return;
      if (st.matches.length === 0) {
        this._runFind(true, keepInputFocus);
        return;
      }
      st.currentIndex = (st.currentIndex + delta + st.matches.length) % st.matches.length;
      if (typeof editor.selectMatch === 'function') {
        editor.selectMatch(st.currentIndex);
        if (keepInputFocus && findInput) {
          findInput.focus();
        }
      }
      this._updateFindCounter();
    },

    _doReplaceOne() {
      const editor = this._callbacks.getEditor ? this._callbacks.getEditor() : null;
      const st = this._findState;
      if (!editor || !st.query) return;
      if (st.matches.length === 0) {
        this._runFind(true, false);
        if (st.matches.length === 0) return;
      }
      if (typeof editor.replaceCurrent === 'function') {
        editor.replaceCurrent(st.replace, this._buildSearchOptions());
      }
      this._runFind(false, false);
      if (st.inSelection && this._els.find) {
        this._renderFindBar();
        this._updateFindCounter();
      }
    },

    _doReplaceAll() {
      const editor = this._callbacks.getEditor ? this._callbacks.getEditor() : null;
      const st = this._findState;
      if (!editor || !st.query) return;
      const opts = this._buildSearchOptions();
      let count = 0;
      if (typeof editor.replaceAll === 'function') {
        const res = editor.replaceAll(st.query, st.replace, opts);
        count = typeof res === 'number' ? res : st.matches.length;
      }
      this._runFind(false, false);
      if (st.inSelection && this._els.find) {
        this._renderFindBar();
        this._updateFindCounter();
      }
      if (count > 0) {
        Cobolt.UI.Toast.show(
          'Se reemplazaron ' + count + ' coincidencia(s)' + (opts.inSelection ? ' en la selección.' : '.'),
          'success'
        );
      } else {
        Cobolt.UI.Toast.show(
          opts.inSelection
            ? 'No se encontraron coincidencias dentro de la selección.'
            : 'No se encontraron coincidencias para reemplazar.',
          'info'
        );
      }
    },

    _updateFindCounter() {
      if (!this._els.find) return;
      const el = this._els.find.querySelector('[data-find-counter]');
      if (!el) return;
      const st = this._findState;
      if (st.regexError) {
        el.textContent = 'Regex err';
        el.title = st.regexError;
        el.style.color = 'var(--color-error)';
      } else if (!st.query) {
        el.textContent = '0 / 0';
        el.title = '';
        el.style.color = '';
      } else if (st.matches.length === 0) {
        el.textContent = '0 / 0';
        el.title = '';
        el.style.color = 'var(--color-error)';
      } else {
        el.textContent = (st.currentIndex + 1) + ' / ' + st.matches.length;
        el.title = '';
        el.style.color = '';
      }
    },

    /* ======================================================================
       2. Go To Line (#goto-modal)
       ====================================================================== */
    openGoTo(maxLine, currentLine) {
      const modal = this._els.goto;
      if (!modal) return;
      const total = Math.max(1, maxLine || 1);
      const cur = clamp(currentLine || 1, 1, total);

      modal.innerHTML =
        '<div class="modal-dialog modal-sm" role="dialog" aria-modal="true" aria-label="Ir a línea">' +
          '<div class="modal-header">' +
            '<h2 class="modal-title">Ir a línea</h2>' +
            '<button type="button" class="mini-btn" data-goto-close title="Cerrar (Esc)">✕</button>' +
          '</div>' +
          '<form data-goto-form>' +
            '<div class="modal-body" style="display:flex;flex-direction:column;gap:8px">' +
              '<label for="goto-line-input" style="font-size:12px;color:var(--text-secondary)">Número de línea (1 – ' + esc(total) + ')</label>' +
              '<input id="goto-line-input" type="number" class="input" min="1" max="' + esc(total) + '" value="' + esc(cur) + '" required>' +
            '</div>' +
            '<div class="modal-footer">' +
              '<button type="button" class="btn btn-ghost btn-sm" data-goto-close>Cancelar</button>' +
              '<button type="submit" class="btn btn-primary btn-sm">Ir</button>' +
            '</div>' +
          '</form>' +
        '</div>';

      modal.hidden = false;

      const input = modal.querySelector('#goto-line-input');
      const form = modal.querySelector('[data-goto-form]');

      if (input) {
        input.focus();
        input.select();
      }

      modal.onclick = (e) => {
        if (e.target === modal || e.target.closest('[data-goto-close]')) {
          this.closeGoTo();
        }
      };

      if (form) {
        form.onsubmit = (e) => {
          e.preventDefault();
          const line = clamp(parseInt(input.value, 10) || 1, 1, total);
          this.closeGoTo();
          if (this._callbacks.onJump) {
            this._callbacks.onJump(line, 1);
          }
        };
      }
    },

    closeGoTo() {
      if (!this._els.goto) return;
      this._els.goto.hidden = true;
      if (this._callbacks.onFocusEditor) this._callbacks.onFocusEditor();
    },

    /* ======================================================================
       3. Quick Command Palette (#command-modal)
       ====================================================================== */
    openCommandPalette() {
      const modal = this._els.command;
      if (!modal) return;
      this._cmdState.open = true;
      this._cmdState.query = '';
      this._cmdState.activeIndex = 0;

      modal.innerHTML =
        '<div class="modal-dialog" role="dialog" aria-modal="true" aria-label="Paleta rápida de navegación">' +
          '<input type="text" class="cmd-input" data-cmd-input placeholder="Buscar párrafos, variables, tablas SQL, CALL o ficheros…" autocomplete="off" spellcheck="false">' +
          '<div class="cmd-list" data-cmd-list role="listbox"></div>' +
          '<div class="modal-footer" style="justify-content:space-between;font-size:11px;color:var(--text-muted)">' +
            '<span>↑↓ navegar · Enter abrir</span>' +
            '<span>Esc cerrar</span>' +
          '</div>' +
        '</div>';

      modal.hidden = false;

      const input = modal.querySelector('[data-cmd-input]');
      if (input) {
        input.focus();
        input.addEventListener('input', () => {
          this._cmdState.query = input.value || '';
          this._cmdState.activeIndex = 0;
          this._renderCommandResults();
        });
        input.addEventListener('keydown', (e) => {
          const items = this._cmdState.items;
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            if (items.length > 0) {
              this._cmdState.activeIndex = (this._cmdState.activeIndex + 1) % items.length;
              this._updateCommandActiveItem();
            }
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            if (items.length > 0) {
              this._cmdState.activeIndex = (this._cmdState.activeIndex - 1 + items.length) % items.length;
              this._updateCommandActiveItem();
            }
          } else if (e.key === 'Enter') {
            e.preventDefault();
            if (items[this._cmdState.activeIndex]) {
              this._executeCommandItem(items[this._cmdState.activeIndex]);
            }
          } else if (e.key === 'Escape') {
            e.preventDefault();
            this.closeCommandPalette();
          }
        });
      }

      modal.onclick = (e) => {
        if (e.target === modal) {
          this.closeCommandPalette();
          return;
        }
        const itemEl = e.target.closest('[data-cmd-idx]');
        if (itemEl) {
          const idx = parseInt(itemEl.getAttribute('data-cmd-idx'), 10);
          if (this._cmdState.items[idx]) {
            this._executeCommandItem(this._cmdState.items[idx]);
          }
        }
      };

      this._renderCommandResults();
    },

    closeCommandPalette() {
      if (!this._els.command) return;
      this._cmdState.open = false;
      this._els.command.hidden = true;
      if (this._callbacks.onFocusEditor) this._callbacks.onFocusEditor();
    },

    _buildCommandIndex() {
      const a = this._analysis;
      if (!a) return [];
      const items = [];

      (Array.isArray(a.paragraphs) ? a.paragraphs : []).forEach((p) => {
        items.push({
          kind: 'paragraph',
          badge: 'PÁRRAFO',
          badgeClass: 'badge-info',
          title: p.name,
          subtitle: (p.section ? p.section + ' · ' : '') + (p.lineCount || 0) + ' lín.' + (p.isOrphan ? ' · Huérfano' : ''),
          line: p.line || 1,
          ref: p.name
        });
      });

      (Array.isArray(a.variables) ? a.variables : []).forEach((v) => {
        if (v.isFiller) return;
        const typeDesc = v.pic || (v.level === 88 ? '88 Condición' : 'Grupo');
        items.push({
          kind: 'variable',
          badge: 'VAR',
          badgeClass: 'badge-ro',
          title: v.name,
          subtitle: typeDesc + ' · ' + (v.section || 'DATA'),
          line: v.line || 1,
          ref: v.id || v.name
        });
      });

      (Array.isArray(a.sqlBlocks) ? a.sqlBlocks : []).forEach((b) => {
        const tables = Array.isArray(b.tables) && b.tables.length ? b.tables.join(', ') : (b.cursorName || 'Oracle');
        items.push({
          kind: 'sql',
          badge: 'SQL',
          badgeClass: 'badge-sql',
          title: (b.operation || 'EXEC SQL') + ' · ' + tables,
          subtitle: b.paragraph ? 'en ' + b.paragraph : 'PROCEDURE DIVISION',
          line: b.startLine || 1,
          ref: b.id
        });
      });

      (Array.isArray(a.calls) ? a.calls : []).forEach((c) => {
        items.push({
          kind: 'call',
          badge: 'CALL',
          badgeClass: 'badge-rw',
          title: c.target,
          subtitle: (c.isDynamic ? 'Dinámica' : 'Estática') + (c.paragraph ? ' · en ' + c.paragraph : ''),
          line: c.line || 1,
          ref: c.target
        });
      });

      (Array.isArray(a.files) ? a.files : []).forEach((f) => {
        items.push({
          kind: 'file',
          badge: 'FICHERO',
          badgeClass: 'badge-unused',
          title: f.name,
          subtitle: (f.assignTo ? 'ASSIGN TO ' + f.assignTo : 'SELECT / FD') + (f.fileStatus ? ' · FS ' + f.fileStatus : ''),
          line: f.selectLine || f.fdLine || 1,
          ref: f.name
        });
      });

      return items;
    },

    _renderCommandResults() {
      const modal = this._els.command;
      if (!modal) return;
      const listEl = modal.querySelector('[data-cmd-list]');
      if (!listEl) return;

      const q = this._cmdState.query;
      const all = this._buildCommandIndex();
      const scored = [];
      all.forEach((item) => {
        const s = Math.max(scoreMatch(item.title, q), scoreMatch(item.subtitle, q) * 0.7, scoreMatch(item.badge, q) * 0.5);
        if (s > 0) scored.push({ item, score: s });
      });

      scored.sort((a, b) => b.score - a.score || a.item.line - b.item.line);
      const visible = scored.slice(0, 45).map((x) => x.item);
      this._cmdState.items = visible;

      if (this._cmdState.activeIndex >= visible.length) {
        this._cmdState.activeIndex = 0;
      }

      if (visible.length === 0) {
        listEl.innerHTML =
          '<div class="empty-state">' +
            '<strong>Sin resultados</strong>' +
            '<span>Prueba con el nombre de un párrafo, variable, tabla SQL o CALL.</span>' +
          '</div>';
        return;
      }

      listEl.innerHTML = visible.map((it, idx) => {
        const active = idx === this._cmdState.activeIndex ? ' active' : '';
        return (
          '<button type="button" class="cmd-item' + active + '" role="option" ' +
            'aria-selected="' + (idx === this._cmdState.activeIndex) + '" data-cmd-idx="' + idx + '">' +
            '<span class="cmd-item-left">' +
              '<span class="badge ' + it.badgeClass + '">' + esc(it.badge) + '</span>' +
              '<span class="cmd-item-name">' + esc(it.title) + '</span>' +
            '</span>' +
            '<span class="cmd-item-meta">' + esc(it.subtitle) + ' · Ln ' + esc(it.line) + '</span>' +
          '</button>'
        );
      }).join('');
    },

    _updateCommandActiveItem() {
      const modal = this._els.command;
      if (!modal) return;
      const rows = modal.querySelectorAll('[data-cmd-idx]');
      rows.forEach((row, idx) => {
        const isActive = idx === this._cmdState.activeIndex;
        row.classList.toggle('active', isActive);
        row.setAttribute('aria-selected', String(isActive));
        if (isActive && typeof row.scrollIntoView === 'function') {
          row.scrollIntoView({ block: 'nearest' });
        }
      });
    },

    _executeCommandItem(item) {
      this.closeCommandPalette();
      if (this._callbacks.onJump && item.line > 0) {
        this._callbacks.onJump(item.line, 1);
      }
      if (item.kind === 'paragraph' && this._callbacks.onSelectParagraph) {
        this._callbacks.onSelectParagraph(item.ref, item.line);
      } else if (item.kind === 'variable' && this._callbacks.onSelectVariable) {
        this._callbacks.onSelectVariable(item.ref);
      }
    },

    /* ======================================================================
       4. Export Report Modal (#export-modal)
       ====================================================================== */
    openExport(analysis, filename) {
      const modal = this._els.exportModal;
      if (!modal) return;
      if (analysis) this._analysis = analysis;
      if (filename) this._filename = filename;
      this._exportState.open = true;
      modal.hidden = false;
      this._renderExportModal();
    },

    closeExport() {
      if (!this._els.exportModal) return;
      this._exportState.open = false;
      this._els.exportModal.hidden = true;
    },

    _getExportContent(format) {
      const a = this._analysis;
      const fname = this._filename || 'programa.cbl';
      if (format === 'json') {
        if (Cobolt.Analyzer && typeof Cobolt.Analyzer.exportJSON === 'function') {
          return Cobolt.Analyzer.exportJSON(a, fname);
        }
        return JSON.stringify(a || {}, null, 2);
      }
      if (Cobolt.Analyzer && typeof Cobolt.Analyzer.exportMarkdown === 'function') {
        return Cobolt.Analyzer.exportMarkdown(a, fname);
      }
      return '# Informe de análisis — ' + fname + '\n\nSin datos disponibles.';
    },

    _renderExportModal() {
      const modal = this._els.exportModal;
      if (!modal) return;
      const fmt = this._exportState.format;
      const content = this._getExportContent(fmt);
      const ext = fmt === 'json' ? '.json' : '.md';
      const baseName = (this._filename || 'informe').replace(/\.[^.]+$/, '');
      const downloadName = baseName + '-informe' + ext;

      modal.innerHTML =
        '<div class="modal-dialog" style="max-width:720px" role="dialog" aria-modal="true" aria-label="Exportar informe de análisis">' +
          '<div class="modal-header">' +
            '<h2 class="modal-title">Exportar informe de análisis</h2>' +
            '<button type="button" class="mini-btn" data-export-close title="Cerrar (Esc)">✕</button>' +
          '</div>' +
          '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 16px;border-bottom:1px solid var(--border-subtle);background:var(--bg-subtle)">' +
            '<div class="filter-pills">' +
              '<button type="button" class="filter-pill' + (fmt === 'md' ? ' active' : '') + '" data-export-fmt="md">Markdown (.md)</button>' +
              '<button type="button" class="filter-pill' + (fmt === 'json' ? ' active' : '') + '" data-export-fmt="json">JSON (.json)</button>' +
            '</div>' +
            '<span class="muted-text" style="font-family:var(--font-mono)">' + esc(downloadName) + '</span>' +
          '</div>' +
          '<div class="modal-body" style="padding:0">' +
            '<pre style="margin:0;padding:14px 16px;font-family:var(--font-mono);font-size:11.5px;line-height:1.5;color:var(--text-primary);background:var(--bg-input);overflow:auto;max-height:54vh;white-space:pre-wrap;word-break:break-word"><code>' + esc(content) + '</code></pre>' +
          '</div>' +
          '<div class="modal-footer">' +
            '<button type="button" class="btn btn-ghost btn-sm" data-export-close>Cerrar</button>' +
            '<button type="button" class="btn btn-sm" data-export-copy>Copiar al portapapeles</button>' +
            '<button type="button" class="btn btn-primary btn-sm" data-export-download>Descargar (' + ext + ')</button>' +
          '</div>' +
        '</div>';

      modal.onclick = (e) => {
        if (e.target === modal || e.target.closest('[data-export-close]')) {
          this.closeExport();
          return;
        }
        const fmtBtn = e.target.closest('[data-export-fmt]');
        if (fmtBtn) {
          this._exportState.format = fmtBtn.getAttribute('data-export-fmt') || 'md';
          this._renderExportModal();
          return;
        }
        if (e.target.closest('[data-export-copy]')) {
          copyToClipboard(content)
            .then(() => Cobolt.UI.Toast.show('Informe copiado al portapapeles.', 'success'))
            .catch(() => Cobolt.UI.Toast.show('No se pudo copiar al portapapeles.', 'error'));
          return;
        }
        if (e.target.closest('[data-export-download]')) {
          const mime = fmt === 'json' ? 'application/json;charset=utf-8' : 'text/markdown;charset=utf-8';
          Cobolt.Utils.downloadText(downloadName, content, mime);
          Cobolt.UI.Toast.show('Descargado ' + downloadName, 'success');
        }
      };
    },

    /* ======================================================================
       5. Smart COBOL Rename Modal (#rename-modal, F4)
       ====================================================================== */
    openRename(symbolInfo) {
      const modal = this._els.renameModal;
      if (!modal || !symbolInfo || !symbolInfo.name) return;

      this.hideVarPopover(true);
      this._renameState.open = true;
      this._renameState.symbolName = String(symbolInfo.name).toUpperCase();
      this._renameState.symbolKind = symbolInfo.kind === 'paragraph' ? 'paragraph' : 'variable';
      this._renameState.newName = this._renameState.symbolName;

      const ed = this._callbacks.getEditor ? this._callbacks.getEditor() : null;
      const src = ed && typeof ed.getValue === 'function' ? ed.getValue() : '';
      const Symbols = Cobolt.Analyzer && Cobolt.Analyzer.Symbols;
      this._renameState.context = (Symbols && typeof Symbols.prepareRenameContext === 'function')
        ? Symbols.prepareRenameContext(src, this._analysis, this._renameState.symbolName, this._renameState.symbolKind)
        : null;

      modal.hidden = false;
      this._renderRenameModal();
    },

    closeRename() {
      if (!this._els.renameModal) return;
      this._renameState.open = false;
      this._renameState.context = null;
      this._renameState.plan = null;
      this._els.renameModal.hidden = true;
      if (this._callbacks.onFocusEditor) this._callbacks.onFocusEditor();
    },

    _computeRenamePlan(buildSource) {
      const ed = this._callbacks.getEditor ? this._callbacks.getEditor() : null;
      const src = this._renameState.context
        ? this._renameState.context.normalizedSource
        : (ed && typeof ed.getValue === 'function' ? ed.getValue() : '');
      if (!Cobolt.Analyzer || !Cobolt.Analyzer.Symbols) return null;
      return Cobolt.Analyzer.Symbols.planRename(
        src,
        this._analysis,
        this._renameState.symbolName,
        this._renameState.symbolKind,
        this._renameState.newName,
        {
          context: this._renameState.context,
          buildSource: Boolean(buildSource)
        }
      );
    },

    _applyRenamePlan() {
      const plan = this._computeRenamePlan(true);
      if (!plan || !plan.valid) return;
      const ed = this._callbacks.getEditor ? this._callbacks.getEditor() : null;
      if (!ed || typeof ed.applyFullEdit !== 'function') return;

      ed.applyFullEdit(plan.newSource);
      this.closeRename();
      Cobolt.UI.Toast.show(
        'Renombrado ' + plan.oldName + ' → ' + plan.newName + ' (' + plan.occurrenceCount + ' ocurrencias)',
        'success'
      );
    },

    _updateRenamePreview() {
      const modal = this._els.renameModal;
      if (!modal) return;

      const plan = this._computeRenamePlan(false);
      this._renameState.plan = plan;

      const statusEl = modal.querySelector('[data-rename-status]');
      const previewEl = modal.querySelector('[data-rename-preview]');
      const applyBtn = modal.querySelector('[data-rename-apply]');
      const lenEl = modal.querySelector('[data-rename-len]');

      const len = String(this._renameState.newName || '').trim().length;
      if (lenEl) {
        lenEl.textContent = len + ' / 30';
        lenEl.classList.toggle('is-over', len > 30);
      }

      if (!plan) {
        if (applyBtn) applyBtn.disabled = true;
        return;
      }

      if (applyBtn) {
        applyBtn.disabled = !plan.valid;
      }

      if (statusEl) {
        if (plan.valid) {
          statusEl.className = 'rename-status rename-status-ok';
          statusEl.innerHTML =
            '<strong>Válido</strong> · ' + esc(plan.occurrenceCount) + ' ocurrencia(s) en ' +
            esc(plan.affectedLines.length) + ' línea(s). Todas respetan la columna 72.';
        } else {
          statusEl.className = 'rename-status rename-status-err';
          statusEl.innerHTML = plan.errors.map((err) => '<div>' + esc(err) + '</div>').join('');
        }
      }

      if (previewEl) {
        if (!plan.affectedLines.length) {
          previewEl.innerHTML = '<div class="muted-text" style="padding:10px">Sin líneas afectadas.</div>';
        } else {
          const maxShow = plan.overflowLines.length > 80
            ? Math.min(plan.overflowLines.length, 150)
            : 80;
          const shown = plan.affectedLines.slice(0, maxShow);
          let html = shown.map((item) => {
            const overflowCls = item.overflows72 ? ' rename-preview-overflow' : '';
            const badgeHtml = item.overflows72
              ? '<span class="badge badge-err">Col ' + esc(item.newEndCol) + ' (+' + esc(item.overflowBy) + ')</span>'
              : '<span class="badge badge-sql">Col ' + esc(item.newEndCol) + ' OK</span>';

            return (
              '<button type="button" class="rename-preview-item' + overflowCls + '" data-rename-jump="' + esc(item.line) + '">' +
                '<div class="rename-preview-meta">' +
                  '<span class="xref-line">Ln ' + esc(item.line) + '</span>' +
                  badgeHtml +
                '</div>' +
                '<div class="rename-code-line">' +
                  '<span class="rename-seg-seq">' + esc(item.prefix7) + '</span>' +
                  '<span class="rename-seg-safe">' + esc(item.codeSafe) + '</span>' +
                  (item.codeOverflow ? '<span class="rename-seg-over">' + esc(item.codeOverflow) + '</span>' : '') +
                  (item.idArea ? '<span class="rename-seg-id">' + esc(item.idArea) + '</span>' : '') +
                '</div>' +
              '</button>'
            );
          }).join('');

          if (plan.affectedLines.length > shown.length) {
            html +=
              '<div class="muted-text" style="padding:8px 10px;text-align:center">' +
                'Mostrando ' + esc(shown.length) + ' de ' + esc(plan.affectedLines.length) + ' líneas afectadas…' +
              '</div>';
          }
          previewEl.innerHTML = html;
        }
      }
    },

    _renderRenameModal() {
      const modal = this._els.renameModal;
      if (!modal) return;
      const kindLabel = this._renameState.symbolKind === 'paragraph' ? 'párrafo' : 'variable';

      modal.innerHTML =
        '<div class="modal-dialog" style="max-width:640px" role="dialog" aria-modal="true" aria-label="Renombrar símbolo COBOL">' +
          '<div class="modal-header">' +
            '<h2 class="modal-title">Renombrar ' + esc(kindLabel) + ': <code>' + esc(this._renameState.symbolName) + '</code></h2>' +
            '<button type="button" class="mini-btn" data-rename-close title="Cerrar (Esc)">✕</button>' +
          '</div>' +
          '<div class="modal-body" style="display:flex;flex-direction:column;gap:10px">' +
            '<div style="display:flex;flex-direction:column;gap:5px">' +
              '<div style="display:flex;justify-content:space-between;align-items:center">' +
                '<label class="muted-text" for="rename-input">Nuevo nombre COBOL (máx. 30 caracteres, sin desbordar col 72)</label>' +
                '<span class="rename-len-counter" data-rename-len>' + esc(this._renameState.newName.length) + ' / 30</span>' +
              '</div>' +
              '<input id="rename-input" type="text" class="modal-input" style="text-transform:uppercase" ' +
                'value="' + esc(this._renameState.newName) + '" autocomplete="off" spellcheck="false">' +
            '</div>' +
            '<div class="rename-status" data-rename-status></div>' +
            '<div class="rename-preview-list" data-rename-preview></div>' +
          '</div>' +
          '<div class="modal-footer">' +
            '<button type="button" class="btn btn-ghost btn-sm" data-rename-close>Cancelar</button>' +
            '<button type="button" class="btn btn-primary btn-sm" data-rename-apply disabled>Aplicar renombrado</button>' +
          '</div>' +
        '</div>';

      const input = modal.querySelector('#rename-input');
      if (input) {
        input.focus();
        input.select();
        input.oninput = () => {
          this._renameState.newName = (input.value || '').toUpperCase();
          this._updateRenamePreview();
        };
        input.onkeydown = (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            this._applyRenamePlan();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            this.closeRename();
          }
        };
      }

      modal.onclick = (e) => {
        if (e.target === modal || e.target.closest('[data-rename-close]')) {
          this.closeRename();
          return;
        }
        if (e.target.closest('[data-rename-apply]')) {
          this._applyRenamePlan();
          return;
        }
        const jumpBtn = e.target.closest('[data-rename-jump]');
        if (jumpBtn) {
          const ln = parseInt(jumpBtn.getAttribute('data-rename-jump'), 10);
          if (ln > 0 && this._callbacks.onJump) {
            this.closeRename();
            this._callbacks.onJump(ln, 8);
          }
        }
      };

      this._updateRenamePreview();
    },

    /* ======================================================================
       6. Variable Inspector Popover (#var-popover)
       ====================================================================== */
    _bindPopoverEvents() {
      const pop = this._els.popover;
      if (pop) {
        pop.addEventListener('mouseenter', () => {
          this._popoverPinnedHover = true;
          clearTimeout(this._popoverHideTimer);
        });
        pop.addEventListener('mouseleave', () => {
          this._popoverPinnedHover = false;
          this._scheduleHidePopover();
        });
        pop.addEventListener('click', (e) => {
          const gotoDecl = e.target.closest('[data-pop-decl]');
          if (gotoDecl && this._popoverVar) {
            const line = this._popoverVar.line || 1;
            this.hideVarPopover(true);
            if (this._callbacks.onJump) this._callbacks.onJump(line, 1);
            return;
          }
          const openRefs = e.target.closest('[data-pop-refs]');
          if (openRefs && this._popoverVar) {
            const refId = this._popoverVar.id || this._popoverVar.name;
            this.hideVarPopover(true);
            if (this._callbacks.onSelectVariable) this._callbacks.onSelectVariable(refId);
            return;
          }
          const popRename = e.target.closest('[data-pop-rename]');
          if (popRename && this._popoverVar) {
            const varName = this._popoverVar.name;
            this.hideVarPopover(true);
            if (this._callbacks.onRenameVariable) this._callbacks.onRenameVariable(varName);
          }
        });
      }

      Cobolt.Events.on('editor:inspect-variable', (payload) => {
        this.showVarPopover(payload);
      });

      Cobolt.Events.on('editor:inspect-hide', () => {
        this._scheduleHidePopover();
      });
    },

    _scheduleHidePopover() {
      clearTimeout(this._popoverHideTimer);
      this._popoverHideTimer = setTimeout(() => {
        if (!this._popoverPinnedHover) {
          this.hideVarPopover(true);
        }
      }, 180);
    },

    showVarPopover(payload) {
      const pop = this._els.popover;
      if (!pop || !payload) return;
      clearTimeout(this._popoverHideTimer);

      let variable = null;
      if (Array.isArray(payload.variable)) {
        variable = payload.variable[0] || null;
      } else if (payload.variable && typeof payload.variable === 'object') {
        variable = payload.variable;
      } else if (Array.isArray(payload.variables)) {
        variable = payload.variables[0] || null;
      }

      if (!variable && payload.name && this._analysis && this._analysis.variableMap) {
        const list = this._analysis.variableMap[Cobolt.Utils.normalizeIdentifier(payload.name)];
        if (Array.isArray(list) && list.length > 0) variable = list[0];
        else if (list && typeof list === 'object') variable = list;
      }
      if (!variable) {
        this.hideVarPopover(true);
        return;
      }

      this._popoverVar = variable;
      const reads = Array.isArray(variable.reads) ? variable.reads.length : 0;
      const writes = Array.isArray(variable.writes) ? variable.writes.length : 0;
      const path = Array.isArray(variable.parentPath) && variable.parentPath.length > 0
        ? variable.parentPath.join(' › ')
        : '';

      const levelStr = variable.level != null && Number(variable.level) < 10
        ? '0' + Number(variable.level)
        : String(variable.level || '--');

      const pills = [];
      if (variable.inDeclareSection) pills.push('<span class="badge badge-sql">DECLARE SECTION</span>');
      if (variable.isUnused) pills.push('<span class="badge badge-unused">Sin usar</span>');
      if (variable.isReadOnly && !variable.isUnused) pills.push('<span class="badge badge-ro">Solo lectura</span>');
      if (variable.isUninitialized) pills.push('<span class="badge badge-uninit">Sin inicializar</span>');

      const metaItems = [];
      if (variable.pic) metaItems.push('<span>PIC: <strong>' + esc(variable.pic) + '</strong></span>');
      if (variable.usage) metaItems.push('<span>USAGE: <strong>' + esc(variable.usage) + '</strong></span>');
      if (variable.hasValue && variable.value != null && variable.value !== '') metaItems.push('<span>VALUE: <strong>' + esc(variable.value) + '</strong></span>');
      metaItems.push('<span>Refs: <strong>' + reads + ' R · ' + writes + ' W</strong></span>');

      let lineageSummaryHtml = '';
      if (Cobolt.Analyzer && typeof Cobolt.Analyzer.getVariableLineage === 'function' && this._analysis && !variable.isFiller) {
        const lin = Cobolt.Analyzer.getVariableLineage(this._analysis, variable.name);
        if (lin.upstream.length > 0 || lin.downstream.length > 0) {
          const srcNames = Array.from(new Set(lin.upstream.map((u) => u.from))).slice(0, 3).join(', ');
          const dstNames = Array.from(new Set(lin.downstream.map((d) => d.to))).slice(0, 3).join(', ');
          lineageSummaryHtml =
            '<div class="var-popover-lineage">' +
              (srcNames ? '<div><span class="muted-text">←</span> <code>' + esc(srcNames) + '</code></div>' : '') +
              (dstNames ? '<div><span class="muted-text">→</span> <code>' + esc(dstNames) + '</code></div>' : '') +
            '</div>';
        }
      }

      pop.innerHTML =
        '<div class="var-popover-header">' +
          '<div style="display:flex;align-items:center;gap:6px;min-width:0">' +
            '<span class="var-level">' + esc(levelStr) + '</span>' +
            '<span class="var-popover-title">' + esc(variable.name) + '</span>' +
          '</div>' +
          '<span class="muted-text" style="font-size:10.5px">' + esc(variable.section || 'DATA') + '</span>' +
        '</div>' +
        '<div class="var-popover-body">' +
          (path ? '<div class="muted-text" style="font-family:var(--font-mono);font-size:11px">' + esc(path) + '</div>' : '') +
          '<div class="var-popover-meta">' + metaItems.join('') + '</div>' +
          lineageSummaryHtml +
          (pills.length ? '<div class="impact-chips">' + pills.join('') + '</div>' : '') +
        '</div>' +
        '<div class="var-popover-footer">' +
          '<button type="button" class="btn btn-sm btn-ghost" data-pop-decl>Decl. (Ln ' + esc(variable.line || 1) + ')</button>' +
          '<div style="display:flex;gap:4px">' +
            (!variable.isFiller ? '<button type="button" class="btn btn-sm btn-ghost" data-pop-rename title="Renombrar (F4)">F4</button>' : '') +
            '<button type="button" class="btn btn-sm btn-primary" data-pop-refs>Referencias</button>' +
          '</div>' +
        '</div>';

      pop.hidden = false;

      const anchorX = payload.rect ? payload.rect.left : (typeof payload.x === 'number' ? payload.x : 120);
      const anchorY = payload.rect ? payload.rect.bottom + 8 : (typeof payload.y === 'number' ? payload.y + 18 : 120);
      const popRect = pop.getBoundingClientRect();
      const pad = 12;

      let left = anchorX;
      let top = anchorY;

      if (left + popRect.width > window.innerWidth - pad) {
        left = Math.max(pad, window.innerWidth - popRect.width - pad);
      }
      if (left < pad) left = pad;

      if (top + popRect.height > window.innerHeight - pad) {
        const aboveY = (payload.rect ? payload.rect.top : anchorY - 24) - popRect.height - 8;
        top = aboveY >= pad ? aboveY : Math.max(pad, window.innerHeight - popRect.height - pad);
      }
      if (top < pad) top = pad;

      pop.style.left = Math.round(left) + 'px';
      pop.style.top = Math.round(top) + 'px';
    },

    hideVarPopover(immediate) {
      clearTimeout(this._popoverHideTimer);
      if (immediate && this._els.popover) {
        this._els.popover.hidden = true;
        this._popoverVar = null;
        this._popoverPinnedHover = false;
      }
    },

    /* ======================================================================
       7. Editor Context Menu (#editor-context-menu)
       ====================================================================== */
    _bindContextMenuEvents() {
      const menu = this._els.contextMenu;
      if (!menu) return;

      menu.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-ctx-idx]');
        if (!btn || btn.disabled) return;
        const idx = parseInt(btn.getAttribute('data-ctx-idx'), 10);
        const fn = this._ctxState.actions[idx];
        this.closeContextMenu();
        if (typeof fn === 'function') {
          fn();
        }
      });

      menu.addEventListener('keydown', (e) => {
        const items = Array.from(menu.querySelectorAll('.ctx-item:not(:disabled)'));
        if (!items.length) return;
        const curIdx = items.indexOf(document.activeElement);

        if (e.key === 'ArrowDown') {
          e.preventDefault();
          const next = items[(curIdx + 1) % items.length];
          if (next) next.focus();
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          const prev = items[(curIdx - 1 + items.length) % items.length];
          if (prev) prev.focus();
        } else if (e.key === 'Home') {
          e.preventDefault();
          items[0].focus();
        } else if (e.key === 'End') {
          e.preventDefault();
          items[items.length - 1].focus();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          this.closeContextMenu();
          if (this._callbacks.onFocusEditor) this._callbacks.onFocusEditor();
        }
      });

      document.addEventListener('mousedown', (e) => {
        if (!this._ctxState.open) return;
        if (menu.contains(e.target)) return;
        this.closeContextMenu();
      });

      window.addEventListener('resize', () => {
        if (this._ctxState.open) this.closeContextMenu();
      });

      window.addEventListener('blur', () => {
        if (this._ctxState.open) this.closeContextMenu();
      });
    },

    isContextMenuOpen() {
      return Boolean(this._ctxState.open);
    },

    closeContextMenu() {
      const menu = this._els.contextMenu;
      if (!menu || !this._ctxState.open) return;
      this._ctxState.open = false;
      this._ctxState.payload = null;
      this._ctxState.actions = [];
      menu.hidden = true;
    },

    openContextMenu(payload) {
      const menu = this._els.contextMenu;
      if (!menu || !payload) return;

      this.hideVarPopover(true);
      if (Cobolt.UI.DisplaySettings && typeof Cobolt.UI.DisplaySettings.isOpen === 'function' && Cobolt.UI.DisplaySettings.isOpen()) {
        Cobolt.UI.DisplaySettings.close();
      }
      if (Cobolt.UI.FormatPanel && typeof Cobolt.UI.FormatPanel.isOpen === 'function' && Cobolt.UI.FormatPanel.isOpen()) {
        Cobolt.UI.FormatPanel.close();
      }
      if (Cobolt.UI.MemoryPanel && typeof Cobolt.UI.MemoryPanel.isOpen === 'function' && Cobolt.UI.MemoryPanel.isOpen()) {
        Cobolt.UI.MemoryPanel.close();
      }

      const ed = this._callbacks.getEditor ? this._callbacks.getEditor() : null;
      const sym = payload.symbol || null;
      const word = payload.word || '';
      const hasSel = Boolean(payload.hasSelection);
      const selectedText = payload.selectedText || '';

      const actions = [];
      const rowsHtml = [];

      const addSep = () => {
        if (rowsHtml.length > 0 && rowsHtml[rowsHtml.length - 1] !== '<div class="ctx-sep" role="separator"></div>') {
          rowsHtml.push('<div class="ctx-sep" role="separator"></div>');
        }
      };

      const addItem = (label, kbd, disabled, handler) => {
        const idx = actions.length;
        actions.push(handler);
        rowsHtml.push(
          '<button type="button" class="ctx-item" role="menuitem" data-ctx-idx="' + idx + '"' +
            (disabled ? ' disabled' : '') + '>' +
            '<span>' + esc(label) + '</span>' +
            (kbd ? '<span class="ctx-kbd">' + esc(kbd) + '</span>' : '') +
          '</button>'
        );
      };

      const colSel = payload.columnSelection || null;

      // 1. Column Selection OR Symbol-specific COBOL actions
      if (colSel) {
        const endColLabel = colSel.colCount > 0 ? (colSel.endCol - 1) : colSel.startCol;
        rowsHtml.push(
          '<div class="ctx-header">' +
            '<span class="ctx-header-name">Cols ' + esc(colSel.startCol) + '–' + esc(endColLabel) + ' · ' + esc(colSel.lineCount) + ' lín.</span>' +
            '<span class="ctx-header-kind">Columnas</span>' +
          '</div>'
        );
        addItem('Cortar bloque vertical', 'Ctrl+X', colSel.colCount === 0, () => {
          if (ed && typeof ed.cutColumnSelection === 'function') ed.cutColumnSelection();
        });
        addItem('Copiar bloque vertical', 'Ctrl+C', colSel.colCount === 0, () => {
          if (ed && typeof ed.copyColumnSelection === 'function') {
            ed.copyColumnSelection();
            Cobolt.UI.Toast.show('Bloque vertical copiado.', 'info');
          }
        });
        addItem('Pegar en columnas', 'Ctrl+V', false, () => {
          if (!ed || typeof ed.pasteColumnText !== 'function') return;
          if (!navigator.clipboard || typeof navigator.clipboard.readText !== 'function') {
            Cobolt.UI.Toast.show('Usa Ctrl+V para pegar en modo columnas.', 'info');
            return;
          }
          navigator.clipboard.readText().then((clipText) => {
            if (typeof clipText === 'string') ed.pasteColumnText(clipText);
          }).catch(() => {
            Cobolt.UI.Toast.show('Usa Ctrl+V para pegar en modo columnas.', 'info');
          });
        });
        addItem('Borrar bloque vertical', 'Supr', colSel.colCount === 0, () => {
          if (ed && typeof ed.deleteColumnSelection === 'function') ed.deleteColumnSelection('delete');
        });
        addItem('Reemplazar en columnas…', 'Ctrl+H', colSel.colCount === 0, () => {
          this.openFind(true);
        });
        addItem('Salir de modo columnas', 'Esc', false, () => {
          if (ed && typeof ed.clearColumnSelection === 'function') ed.clearColumnSelection();
        });
        addSep();
      } else if (sym && sym.kind === 'variable') {
        rowsHtml.push(
          '<div class="ctx-header">' +
            '<span class="ctx-header-name">' + esc(sym.name) + '</span>' +
            '<span class="ctx-header-kind">Variable</span>' +
          '</div>'
        );
        addItem('Ir a declaración', 'Ln ' + (sym.declarationLine || 1), false, () => {
          if (this._callbacks.onJump) this._callbacks.onJump(sym.declarationLine || 1, 8);
        });
        addItem('Ver usos en panel', '', false, () => {
          if (this._callbacks.onSelectVariable) this._callbacks.onSelectVariable(sym.name);
        });
        addItem('Renombrar símbolo…', 'F4', false, () => {
          if (this._callbacks.onRenameVariable) this._callbacks.onRenameVariable(sym.name);
        });
        addItem('Siguiente ocurrencia', 'F3', false, () => {
          if (ed && typeof ed.jumpToNextOccurrence === 'function') ed.jumpToNextOccurrence(1);
        });
        addSep();
      } else if (sym && sym.kind === 'paragraph') {
        rowsHtml.push(
          '<div class="ctx-header">' +
            '<span class="ctx-header-name">' + esc(sym.name) + '</span>' +
            '<span class="ctx-header-kind">Párrafo</span>' +
          '</div>'
        );
        addItem('Ir a definición', 'Ln ' + (sym.declarationLine || 1), false, () => {
          if (this._callbacks.onJump) this._callbacks.onJump(sym.declarationLine || 1, 8);
        });
        addItem('Ver impacto en panel', '', false, () => {
          if (this._callbacks.onSelectParagraph) this._callbacks.onSelectParagraph(sym.name, sym.declarationLine);
        });
        addItem('Ver en grafo de flujo', '', false, () => {
          if (this._callbacks.onOpenGraph) this._callbacks.onOpenGraph(sym.name);
        });
        addItem('Renombrar párrafo…', 'F4', false, () => {
          if (this._callbacks.onRenameParagraph) this._callbacks.onRenameParagraph(sym.name);
        });
        addItem('Siguiente ocurrencia', 'F3', false, () => {
          if (ed && typeof ed.jumpToNextOccurrence === 'function') ed.jumpToNextOccurrence(1);
        });
        addSep();
      }

      // 2. Clipboard / Edit
      if (!colSel) {
        addItem('Cortar', 'Ctrl+X', !hasSel, () => {
          if (!ed || typeof ed.getSelectionOffsets !== 'function' || typeof ed.replaceOffsetRange !== 'function') return;
          const sel = ed.getSelectionOffsets();
          if (sel.end <= sel.start) return;
          const text = ed.getValue().slice(sel.start, sel.end);
          copyToClipboard(text).catch(() => {});
          ed.replaceOffsetRange(sel.start, sel.end, '');
        });

        addItem(hasSel ? 'Copiar' : (word ? 'Copiar "' + word + '"' : 'Copiar'), 'Ctrl+C', !hasSel && !word, () => {
          const text = hasSel ? selectedText : word;
          if (!text) return;
          copyToClipboard(text).then(() => {
            if (!hasSel) Cobolt.UI.Toast.show('Copiado: ' + text, 'info');
          }).catch(() => {});
        });

        addItem('Pegar', 'Ctrl+V', false, () => {
          if (!ed || typeof ed.getSelectionOffsets !== 'function' || typeof ed.replaceOffsetRange !== 'function') return;
          if (!navigator.clipboard || typeof navigator.clipboard.readText !== 'function') {
            Cobolt.UI.Toast.show('Usa Ctrl+V para pegar desde el teclado.', 'info');
            return;
          }
          const sel = ed.getSelectionOffsets();
          navigator.clipboard.readText().then((clipText) => {
            if (typeof clipText === 'string') {
              ed.replaceOffsetRange(sel.start, sel.end, clipText);
            }
          }).catch(() => {
            Cobolt.UI.Toast.show('Usa Ctrl+V para pegar desde el teclado.', 'info');
          });
        });

        addSep();
      }

      // 3. COBOL Code Actions & Bookmarks
      const bmList = (ed && typeof ed.getBookmarks === 'function') ? ed.getBookmarks() : [];
      const hasBmOnLine = bmList.indexOf(payload.line) !== -1;
      addItem(hasBmOnLine ? 'Quitar marcador' : 'Poner marcador', 'Ctrl+F2', false, () => {
        if (ed && typeof ed.toggleBookmark === 'function') ed.toggleBookmark(payload.line);
      });
      if (bmList.length > 0) {
        addItem('Ir al marcador siguiente', 'F2', false, () => {
          if (ed && typeof ed.stepBookmark === 'function') ed.stepBookmark(1);
        });
        addItem('Lista de marcadores (' + bmList.length + ')…', '', false, () => {
          if (Cobolt.UI.ResultsDrawer) Cobolt.UI.ResultsDrawer.showBookmarks();
        });
      }
      addSep();

      addItem('Comentar / descomentar', 'Ctrl+/', false, () => {
        if (ed && typeof ed.toggleComment === 'function') ed.toggleComment();
      });
      addItem('Indentar', 'Tab', false, () => {
        if (ed && typeof ed.indentLines === 'function') ed.indentLines(false);
      });
      addItem('Desindentar', 'Shift+Tab', false, () => {
        if (ed && typeof ed.indentLines === 'function') ed.indentLines(true);
      });
      addItem('Buscar…', 'Ctrl+F', false, () => {
        let query = '';
        if (hasSel && selectedText.indexOf('\n') === -1) {
          query = selectedText.trim();
        } else if (sym && sym.name) {
          query = sym.name;
        } else if (word) {
          query = word;
        }
        this.openFind(false, query);
      });
      addItem('Autocompletar', 'Ctrl+Space', false, () => {
        if (this._callbacks.onOpenAutocomplete) this._callbacks.onOpenAutocomplete();
      });

      addSep();

      // 4. Tools
      const bmMatch = payload.blockMatch || null;
      if (bmMatch && bmMatch.target) {
        addItem(
          'Ir a cierre/inicio: ' + bmMatch.target.label + ' (Ln ' + bmMatch.target.line + ')',
          'Ctrl+M',
          false,
          () => {
            if (ed && typeof ed.jumpToMatchingBlock === 'function') ed.jumpToMatchingBlock();
          }
        );
      }
      addItem('Dividir / cerrar vista dividida', 'Ctrl+\\', false, () => {
        if (this._callbacks.onToggleSplit) this._callbacks.onToggleSplit();
      });
      addItem('Columnas y formato…', '', false, () => {
        if (this._callbacks.onOpenFormat) this._callbacks.onOpenFormat();
      });
      addItem('Diff del archivo actual…', '', false, () => {
        if (this._callbacks.onOpenDiff) this._callbacks.onOpenDiff('current');
      });
      addItem('Comparar dos archivos…', '', false, () => {
        if (this._callbacks.onOpenDiff) this._callbacks.onOpenDiff('two-files');
      });
      addItem('Consumo y gestión de memoria…', '', false, () => {
        if (this._callbacks.onOpenMemory) this._callbacks.onOpenMemory();
      });
      addItem('Ir a línea…', 'Ctrl+G', false, () => {
        if (this._callbacks.onOpenGoTo) this._callbacks.onOpenGoTo();
      });

      this._ctxState.open = true;
      this._ctxState.payload = payload;
      this._ctxState.actions = actions;

      menu.innerHTML = rowsHtml.join('');
      menu.hidden = false;

      const pad = 8;
      const rect = menu.getBoundingClientRect();
      let left = Number(payload.x) || 0;
      let top = Number(payload.y) || 0;

      if (left + rect.width > window.innerWidth - pad) {
        left = Math.max(pad, window.innerWidth - rect.width - pad);
      }
      if (top + rect.height > window.innerHeight - pad) {
        top = Math.max(pad, window.innerHeight - rect.height - pad);
      }
      if (left < pad) left = pad;
      if (top < pad) top = pad;

      menu.style.left = Math.round(left) + 'px';
      menu.style.top = Math.round(top) + 'px';
    }
  };
})(window.Cobolt);
