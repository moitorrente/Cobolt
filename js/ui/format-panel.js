/**
 * Cobolt — Utilidades de Columnas 1-80 y Formato COBOL
 * Panel flotante para alinear PIC/VALUE, renumerar/limpiar secuencia (1-6)
 * y estampar/limpiar marcas de cambio en identificación (73-80).
 */
(function (Cobolt) {
  'use strict';

  Cobolt.UI = Cobolt.UI || {};

  const esc = Cobolt.Utils.escapeHtml;
  const clamp = Cobolt.Utils.clamp;

  Cobolt.UI.FormatPanel = {
    _panelEl: null,
    _callbacks: {},
    _open: false,
    _rendered: false,
    _bound: false,
    _state: {
      picCol: 40,
      valueCol: 56,
      seqStart: 100,
      seqStep: 100,
      tag: 'CHG1234',
      stampScope: 'edited'
    },

    init(options) {
      const opts = options || {};
      this._callbacks = opts;
      this._panelEl = opts.panelEl || document.getElementById('format-panel');
      this._bindEvents();
    },

    isOpen() {
      return this._open;
    },

    open() {
      if (!this._panelEl) return;
      this._open = true;
      this._ensureRendered();
      this._syncDynamicState();
      this._panelEl.hidden = false;
      this._notifyState();
    },

    close() {
      if (!this._panelEl || !this._open) return;
      this._open = false;
      this._panelEl.hidden = true;
      this._notifyState();
    },

    toggle() {
      if (this._open) this.close();
      else this.open();
    },

    refreshCounts() {
      if (this._open) {
        this._syncDynamicState();
      }
    },

    _notifyState() {
      if (typeof this._callbacks.onOpenChange === 'function') {
        this._callbacks.onOpenChange(this._open);
      }
    },

    _getEditor() {
      return typeof this._callbacks.getEditor === 'function' ? this._callbacks.getEditor() : null;
    },

    _getEditedLineSet() {
      const ed = this._getEditor();
      const current = ed && typeof ed.getValue === 'function' ? ed.getValue() : '';
      const baseline = typeof this._callbacks.getBaseline === 'function' ? this._callbacks.getBaseline() : '';
      if (!Cobolt.Formatter || typeof Cobolt.Formatter.getEditedLineNumbers !== 'function') {
        return new Set();
      }
      return Cobolt.Formatter.getEditedLineNumbers(baseline, current);
    },

    _applyFormattedText(nextText, message, level) {
      const ed = this._getEditor();
      if (!ed || typeof ed.applyFullEdit !== 'function') return;
      const cur = typeof ed.getValue === 'function' ? ed.getValue() : '';
      if (nextText === cur) {
        if (Cobolt.UI.Toast) Cobolt.UI.Toast.show('No hay líneas por modificar.', 'info');
        return;
      }
      ed.applyFullEdit(nextText);
      this._syncDynamicState();
      if (Cobolt.UI.Toast && message) {
        Cobolt.UI.Toast.show(message, level || 'success');
      }
    },

    _runAction(action) {
      const Fmt = Cobolt.Formatter;
      const ed = this._getEditor();
      if (!Fmt || !ed || typeof ed.getValue !== 'function') return;
      const src = ed.getValue();

      if (action === 'align-data') {
        const res = Fmt.alignDataDivision(src, {
          picCol: this._state.picCol,
          valueCol: this._state.valueCol
        });
        const msg = 'DATA DIVISION: ' + res.alignedCount + ' línea(s) alineada(s)' +
          (res.skippedCount > 0 ? ' (' + res.skippedCount + ' omitida(s) para respetar col 72)' : '') + '.';
        this._applyFormattedText(res.text, msg, res.alignedCount > 0 ? 'success' : 'info');
        return;
      }

      if (action === 'renumber-seq') {
        const res = Fmt.renumberSequence(src, {
          start: this._state.seqStart,
          step: this._state.seqStep
        });
        this._applyFormattedText(res.text, 'Secuencia 1–6 renumerada (' + res.changedCount + ' líneas).', 'success');
        return;
      }

      if (action === 'clean-seq') {
        const res = Fmt.cleanSequenceArea(src);
        this._applyFormattedText(res.text, 'Columnas 1–6 limpiadas (' + res.changedCount + ' líneas).', 'success');
        return;
      }

      if (action === 'stamp-tag') {
        const tag = String(this._state.tag || '').trim().toUpperCase();
        if (!tag) {
          if (Cobolt.UI.Toast) Cobolt.UI.Toast.show('Escribe una etiqueta (1–8 caracteres) para columnas 73–80.', 'warning');
          return;
        }
        const editedSet = this._getEditedLineSet();
        const selRange = typeof ed.getSelectedLineRange === 'function'
          ? ed.getSelectedLineRange()
          : { startLine: 1, endLine: 1 };

        if (this._state.stampScope === 'edited' && editedSet.size === 0) {
          if (Cobolt.UI.Toast) Cobolt.UI.Toast.show('No hay líneas editadas respecto al documento base.', 'info');
          return;
        }

        const res = Fmt.stampChangeTag(src, {
          tag: tag,
          scope: this._state.stampScope,
          editedLines: editedSet,
          startLine: selRange.startLine,
          endLine: selRange.endLine
        });
        const msg = 'Marca "' + res.tag + '" aplicada en ' + res.stampedCount + ' línea(s)' +
          (res.skippedOverflowCount > 0 ? ' (' + res.skippedOverflowCount + ' con desbordamiento >72 intacta(s))' : '') + '.';
        this._applyFormattedText(res.text, msg, res.stampedCount > 0 ? 'success' : 'info');
        return;
      }

      if (action === 'clean-id') {
        const res = Fmt.cleanIdArea(src);
        const msg = 'Columnas 73–80 limpiadas en ' + res.changedCount + ' línea(s)' +
          (res.skippedOverflowCount > 0 ? ' (' + res.skippedOverflowCount + ' con código >72 preservada(s))' : '') + '.';
        this._applyFormattedText(res.text, msg, res.changedCount > 0 ? 'success' : 'info');
      }
    },

    _ensureRendered() {
      if (!this._rendered) {
        this._render();
      }
    },

    _syncDynamicState() {
      if (!this._panelEl || !this._rendered) return;
      const editedCount = this._getEditedLineSet().size;

      const editedBtn = this._panelEl.querySelector('[data-fmt-scope="edited"]');
      if (editedBtn) {
        editedBtn.textContent = 'Editadas (' + editedCount + ')';
      }

      this._panelEl.querySelectorAll('[data-fmt-scope]').forEach((btn) => {
        const active = btn.getAttribute('data-fmt-scope') === this._state.stampScope;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
      });
    },

    _bindEvents() {
      if (this._bound) return;
      this._bound = true;

      if (this._panelEl) {
        this._panelEl.addEventListener('click', (e) => {
          if (e.target.closest('[data-fmt-close]')) {
            this.close();
            return;
          }
          const scopeBtn = e.target.closest('[data-fmt-scope]');
          if (scopeBtn) {
            this._state.stampScope = scopeBtn.getAttribute('data-fmt-scope') || 'edited';
            this._syncDynamicState();
            return;
          }
          const actionBtn = e.target.closest('[data-fmt-action]');
          if (actionBtn) {
            this._runAction(actionBtn.getAttribute('data-fmt-action'));
          }
        });

        this._panelEl.addEventListener('input', (e) => {
          const t = e.target;
          if (!t || !t.getAttribute) return;
          const field = t.getAttribute('data-fmt-field');
          if (!field) return;

          if (field === 'picCol') {
            this._state.picCol = clamp(parseInt(t.value, 10) || 40, 20, 58);
          } else if (field === 'valueCol') {
            this._state.valueCol = clamp(parseInt(t.value, 10) || 56, 26, 66);
          } else if (field === 'seqStart') {
            this._state.seqStart = clamp(parseInt(t.value, 10) || 100, 1, 999999);
          } else if (field === 'seqStep') {
            this._state.seqStep = clamp(parseInt(t.value, 10) || 100, 1, 10000);
          } else if (field === 'tag') {
            this._state.tag = String(t.value || '').toUpperCase().replace(/\s+/g, '').slice(0, 8);
          }
        });
      }

      document.addEventListener('mousedown', (e) => {
        if (!this._open || !this._panelEl) return;
        if (this._panelEl.contains(e.target) || e.target.closest('#btn-format')) {
          return;
        }
        this.close();
      });
    },

    _render() {
      if (!this._panelEl) return;
      const s = this._state;

      this._panelEl.innerHTML =
        '<div class="display-panel-header">' +
          '<div>' +
            '<h2 class="display-panel-title">Columnas y formato (1–80)</h2>' +
            '<div class="display-panel-subtitle">Compatible con deshacer (Ctrl+Z)</div>' +
          '</div>' +
          '<button type="button" class="mini-btn" data-fmt-close title="Cerrar (Esc)">✕</button>' +
        '</div>' +
        '<div class="display-panel-body">' +
          '<section class="display-section">' +
            '<div class="display-section-title">Alinear DATA DIVISION</div>' +
            '<div class="format-inline-fields">' +
              '<label class="format-field"><span>Col PIC</span>' +
                '<input type="number" class="format-input" data-fmt-field="picCol" min="20" max="58" value="' + esc(s.picCol) + '">' +
              '</label>' +
              '<label class="format-field"><span>Col VALUE</span>' +
                '<input type="number" class="format-input" data-fmt-field="valueCol" min="26" max="66" value="' + esc(s.valueCol) + '">' +
              '</label>' +
            '</div>' +
            '<button type="button" class="btn btn-sm btn-primary" data-fmt-action="align-data">Alinear PIC y VALUE</button>' +
          '</section>' +
          '<section class="display-section">' +
            '<div class="display-section-title">Secuencia (Cols 1–6)</div>' +
            '<div class="format-inline-fields">' +
              '<label class="format-field"><span>Inicio</span>' +
                '<input type="number" class="format-input" data-fmt-field="seqStart" min="1" max="999999" value="' + esc(s.seqStart) + '">' +
              '</label>' +
              '<label class="format-field"><span>Paso</span>' +
                '<input type="number" class="format-input" data-fmt-field="seqStep" min="1" max="10000" value="' + esc(s.seqStep) + '">' +
              '</label>' +
            '</div>' +
            '<div class="format-btn-row">' +
              '<button type="button" class="btn btn-sm" data-fmt-action="renumber-seq">Renumerar 1–6</button>' +
              '<button type="button" class="btn btn-sm btn-ghost" data-fmt-action="clean-seq">Limpiar 1–6</button>' +
            '</div>' +
          '</section>' +
          '<section class="display-section">' +
            '<div class="display-section-title">Marca de cambio (Cols 73–80)</div>' +
            '<label class="format-field"><span>Etiqueta (máx. 8 chars)</span>' +
              '<input type="text" class="format-input" style="text-transform:uppercase" maxlength="8" ' +
                'data-fmt-field="tag" value="' + esc(s.tag) + '" placeholder="CHG1234" spellcheck="false">' +
            '</label>' +
            '<div class="display-segmented" role="group" aria-label="Ámbito de marca">' +
              '<button type="button" class="display-seg-btn active" data-fmt-scope="edited" aria-pressed="true">Editadas (0)</button>' +
              '<button type="button" class="display-seg-btn" data-fmt-scope="selection" aria-pressed="false">Selección</button>' +
              '<button type="button" class="display-seg-btn" data-fmt-scope="all" aria-pressed="false">Todo</button>' +
            '</div>' +
            '<div class="format-btn-row">' +
              '<button type="button" class="btn btn-sm" data-fmt-action="stamp-tag">Estampar 73–80</button>' +
              '<button type="button" class="btn btn-sm btn-ghost" data-fmt-action="clean-id">Limpiar 73–80</button>' +
            '</div>' +
          '</section>' +
        '</div>' +
        '<div class="display-panel-footer">' +
          '<span class="muted-text" style="font-size:10.5px">Las líneas &gt; col 72 se protegen automáticamente</span>' +
          '<button type="button" class="btn btn-sm btn-primary" data-fmt-close>Listo</button>' +
        '</div>';

      this._rendered = true;
    }
  };
})(window.Cobolt);
