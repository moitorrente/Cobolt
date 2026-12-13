/**
 * Cobolt — Lightweight Context-Aware COBOL & Pro*COBOL Autocomplete (Ctrl+Space)
 * Classic script attached to window.Cobolt.Autocomplete.
 */
(function (Cobolt) {
  'use strict';

  const esc = Cobolt.Utils.escapeHtml;

  const COBOL_VERBS = [
    'PERFORM', 'MOVE', 'IF', 'ELSE', 'END-IF', 'EVALUATE', 'WHEN', 'OTHER',
    'END-EVALUATE', 'COMPUTE', 'ADD', 'SUBTRACT', 'MULTIPLY', 'DIVIDE', 'GIVING',
    'REMAINDER', 'ROUNDED', 'ON SIZE ERROR', 'CALL', 'USING', 'RETURNING',
    'EXEC SQL', 'END-EXEC', 'READ', 'INTO', 'AT END', 'NOT AT END', 'END-READ',
    'WRITE', 'REWRITE', 'FROM', 'OPEN', 'INPUT', 'OUTPUT', 'I-O', 'CLOSE',
    'INITIALIZE', 'SET', 'TO TRUE', 'STRING', 'UNSTRING', 'DELIMITED BY',
    'INSPECT', 'REPLACING', 'TALLYING', 'SEARCH', 'DISPLAY', 'ACCEPT',
    'CONTINUE', 'NEXT SENTENCE', 'EXIT', 'GOBACK', 'STOP RUN', 'COPY',
    'SPACES', 'ZEROS', 'ZERO', 'HIGH-VALUES', 'LOW-VALUES', 'SQLCODE'
  ];

  const DATA_CLAUSES = [
    'PIC X(', 'PIC 9(', 'PIC S9(', 'VALUE', 'VALUE SPACES.', 'VALUE ZERO.',
    'USAGE COMP-3.', 'USAGE COMP.', 'COMP-3', 'COMP', 'OCCURS', 'TIMES',
    'REDEFINES', 'INDEXED BY', 'FILLER', 'WORKING-STORAGE SECTION.',
    'LOCAL-STORAGE SECTION.', 'LINKAGE SECTION.', 'FILE SECTION.',
    'EXEC SQL BEGIN DECLARE SECTION END-EXEC.',
    'EXEC SQL END DECLARE SECTION END-EXEC.'
  ];

  const SQL_KEYWORDS = [
    'SELECT', 'INTO', 'FROM', 'WHERE', 'INSERT INTO', 'VALUES', 'UPDATE',
    'SET', 'DELETE FROM', 'DECLARE', 'CURSOR FOR', 'OPEN', 'FETCH', 'CLOSE',
    'COMMIT WORK', 'ROLLBACK WORK', 'INCLUDE SQLCA', 'WHENEVER SQLERROR',
    'ORDER BY', 'GROUP BY', 'HAVING', 'AND', 'OR', 'NOT', 'IS NULL',
    'IS NOT NULL', 'SYSDATE', 'NVL(', 'COUNT(*)', 'END-EXEC'
  ];

  function isWordChar(ch) {
    if (!ch) return false;
    const c = ch.charCodeAt(0);
    return (
      (c >= 65 && c <= 90) ||
      (c >= 97 && c <= 122) ||
      (c >= 48 && c <= 57) ||
      ch === '-' ||
      ch === '_'
    );
  }

  function matchScore(label, prefix) {
    if (!prefix) return 1;
    const up = label.toUpperCase();
    const q = prefix.toUpperCase();
    if (up === q) return 100;
    if (up.startsWith(q)) return 80;
    const idx = up.indexOf(q);
    if (idx !== -1) return 50 - Math.min(idx, 25);
    return 0;
  }

  Cobolt.Autocomplete = {
    _popupEl: null,
    _editor: null,
    _analysis: null,
    _open: false,
    _items: [],
    _activeIndex: 0,
    _prefixStart: 0,
    _caretOffset: 0,
    _line: 1,
    _colBeforePrefix: 8,
    _lineRemainderLen: 0,
    _bound: false,

    init(popupEl) {
      this._popupEl = popupEl || document.getElementById('autocomplete-popup');
      this._bindEvents();
    },

    isOpen() {
      return this._open;
    },

    open(editor, analysis) {
      if (!this._popupEl || !editor) return false;
      this._editor = editor;
      this._analysis = analysis || null;
      return this._computeAndRender(true);
    },

    refresh() {
      if (!this._open || !this._editor) return;
      this._computeAndRender(false);
    },

    close() {
      if (!this._popupEl || !this._open) return;
      this._open = false;
      this._items = [];
      this._popupEl.hidden = true;
    },

    move(delta) {
      if (!this._open || this._items.length === 0) return;
      const len = this._items.length;
      this._activeIndex = (this._activeIndex + delta + len) % len;
      this._syncActiveRow();
    },

    accept() {
      if (!this._open || !this._editor || this._items.length === 0) return false;
      const item = this._items[this._activeIndex];
      if (!item) return false;

      const start = this._prefixStart;
      const end = this._caretOffset;
      this.close();

      if (typeof this._editor.replaceOffsetRange === 'function') {
        this._editor.replaceOffsetRange(start, end, item.insertText);
      }
      return true;
    },

    _computeAndRender(showEmptyToast) {
      const editor = this._editor;
      const val = typeof editor.getValue === 'function' ? editor.getValue() : '';
      const sel = typeof editor.getSelectionOffsets === 'function' ? editor.getSelectionOffsets() : { start: 0, end: 0 };
      const pos = typeof editor.getCursorPosition === 'function' ? editor.getCursorPosition() : { line: 1, column: 8 };

      if (sel.start !== sel.end || pos.column < 8 || pos.column > 73) {
        this.close();
        return false;
      }

      const lines = val.split('\n');
      const rawLine = lines[pos.line - 1] || '';
      const ind = rawLine.length > 6 ? rawLine[6] : ' ';
      if (ind === '*' || ind === '/') {
        this.close();
        if (showEmptyToast && Cobolt.UI && Cobolt.UI.Toast) {
          Cobolt.UI.Toast.show('Autocompletado no disponible en líneas de comentario.', 'info');
        }
        return false;
      }

      const caretOffset = sel.start;
      const lineStartOffset = caretOffset - (pos.column - 1);
      let prefixStart = caretOffset;
      while (prefixStart > lineStartOffset + 7 && isWordChar(val[prefixStart - 1])) {
        prefixStart--;
      }

      const prefix = val.slice(prefixStart, caretOffset);
      const colBeforePrefix = (prefixStart - lineStartOffset) + 1;
      const lineCodeEndLen = rawLine.slice(0, 72).replace(/\s+$/, '').length;
      const afterCaretLen = Math.max(0, lineCodeEndLen - (pos.column - 1));

      this._prefixStart = prefixStart;
      this._caretOffset = caretOffset;
      this._line = pos.line;
      this._colBeforePrefix = colBeforePrefix;
      this._lineRemainderLen = afterCaretLen;

      // Determine syntactic context before prefix
      const beforeInLine = rawLine.slice(7, Math.max(7, colBeforePrefix - 1));
      const isHostVar = beforeInLine.endsWith(':');
      const analysis = this._analysis;
      const lineMeta = analysis && Array.isArray(analysis.lines) ? analysis.lines[pos.line - 1] : null;
      const isSql = Boolean(lineMeta && lineMeta.inExecSql) || /\bEXEC\s+SQL\b/i.test(beforeInLine);

      let procStart = Infinity;
      if (analysis && Array.isArray(analysis.divisions)) {
        for (let i = 0; i < analysis.divisions.length; i++) {
          const d = analysis.divisions[i];
          if (d && /^PROCEDURE\b/i.test(String(d.name || '')) && d.line > 0) {
            procStart = d.line;
            break;
          }
        }
      }
      const isDataDiv = pos.line < procStart;
      const isFlowTarget = /\b(?:PERFORM|THRU|THROUGH|GO(?:\s+TO)?)\s*$/i.test(beforeInLine);

      const candidates = this._buildCandidates(analysis, {
        prefix: prefix,
        isHostVar: isHostVar,
        isSql: isSql,
        isDataDiv: isDataDiv,
        isFlowTarget: isFlowTarget
      });

      if (candidates.length === 0) {
        this.close();
        if (showEmptyToast && Cobolt.UI && Cobolt.UI.Toast) {
          Cobolt.UI.Toast.show('Sin sugerencias para "' + prefix + '".', 'info');
        }
        return false;
      }

      this._items = candidates.slice(0, 12);
      this._activeIndex = 0;
      this._open = true;
      this._renderPopup();
      this._positionPopup();
      this._popupEl.hidden = false;
      return true;
    },

    _buildCandidates(analysis, ctx) {
      const prefix = ctx.prefix || '';
      const seen = new Set();
      const scored = [];

      const pushItem = (label, insertText, kind, kindLabel, detail, priorityBoost) => {
        const upKey = kind + '|' + label.toUpperCase();
        if (seen.has(upKey)) return;
        const sc = matchScore(label, prefix);
        if (sc <= 0) return;
        seen.add(upKey);

        const endCol = (this._colBeforePrefix - 1) + insertText.length + this._lineRemainderLen;
        scored.push({
          label: label,
          insertText: insertText,
          kind: kind,
          kindLabel: kindLabel,
          detail: detail || '',
          exceeds72: endCol > 72,
          score: sc + (priorityBoost || 0)
        });
      };

      // 1. Declared variables & level 88 conditions
      if (analysis && Array.isArray(analysis.variables)) {
        const varBoost = ctx.isHostVar ? 45 : (ctx.isFlowTarget ? -10 : (ctx.isDataDiv ? 5 : 22));
        for (let i = 0; i < analysis.variables.length; i++) {
          const v = analysis.variables[i];
          if (!v || v.isFiller || !v.name) continue;
          if (ctx.isHostVar && v.level === 88) continue;

          const is88 = v.level === 88;
          const kind = is88 ? 'cond88' : 'var';
          const kindLabel = is88 ? '88' : 'VAR';
          const detail = v.pic
            ? v.pic
            : (is88 && v.value ? 'VAL ' + v.value : (v.inDeclareSection ? ':SQL' : 'GRUPO'));
          const hostBoost = (ctx.isHostVar && v.inDeclareSection) ? 25 : 0;

          pushItem(v.name, v.name, kind, kindLabel, detail, varBoost + hostBoost);
        }
      }

      // 2. Paragraphs & Sections
      if (analysis && Array.isArray(analysis.paragraphs) && !ctx.isHostVar && !ctx.isDataDiv) {
        const paraBoost = ctx.isFlowTarget ? 55 : 10;
        for (let i = 0; i < analysis.paragraphs.length; i++) {
          const p = analysis.paragraphs[i];
          if (!p || !p.name || p.name === '(INICIO-PROCEDURE)') continue;
          pushItem(p.name, p.name, 'para', 'PÁRRAFO', 'Ln ' + (p.line || 1), paraBoost);
        }
      }

      if (analysis && Array.isArray(analysis.sections) && !ctx.isHostVar && !ctx.isDataDiv) {
        for (let i = 0; i < analysis.sections.length; i++) {
          const s = analysis.sections[i];
          if (!s || !s.name) continue;
          pushItem(s.name, s.name, 'para', 'SECCIÓN', 'Ln ' + (s.line || 1), ctx.isFlowTarget ? 45 : 5);
        }
      }

      // 3. Oracle SQL keywords & detected tables inside EXEC SQL
      if (ctx.isSql && !ctx.isHostVar) {
        if (analysis && Array.isArray(analysis.sqlBlocks)) {
          for (let i = 0; i < analysis.sqlBlocks.length; i++) {
            const blk = analysis.sqlBlocks[i];
            if (!blk || !Array.isArray(blk.tables)) continue;
            for (let t = 0; t < blk.tables.length; t++) {
              pushItem(blk.tables[t], blk.tables[t], 'sql', 'TABLA', 'Oracle', 35);
            }
          }
        }
        for (let i = 0; i < SQL_KEYWORDS.length; i++) {
          pushItem(SQL_KEYWORDS[i], SQL_KEYWORDS[i], 'sql', 'SQL', '', 28);
        }
      }

      // 4. DATA DIVISION clauses vs PROCEDURE verbs
      if (!ctx.isHostVar && !ctx.isSql) {
        if (ctx.isDataDiv) {
          for (let i = 0; i < DATA_CLAUSES.length; i++) {
            pushItem(DATA_CLAUSES[i], DATA_CLAUSES[i], 'kw', 'DATA', '', 18);
          }
        } else if (!ctx.isFlowTarget) {
          for (let i = 0; i < COBOL_VERBS.length; i++) {
            pushItem(COBOL_VERBS[i], COBOL_VERBS[i], 'kw', 'COBOL', '', 15);
          }
        }
      }

      scored.sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return a.label.localeCompare(b.label);
      });

      return scored;
    },

    _renderPopup() {
      if (!this._popupEl) return;
      const itemsHtml = this._items.map((item, idx) => {
        const active = idx === this._activeIndex;
        return (
          '<button type="button" class="ac-item' + (active ? ' active' : '') + '" ' +
            'role="option" aria-selected="' + String(active) + '" data-ac-index="' + idx + '">' +
            '<span class="ac-kind ac-kind-' + esc(item.kind) + '">' + esc(item.kindLabel) + '</span>' +
            '<span class="ac-label">' + esc(item.label) + '</span>' +
            (item.detail ? '<span class="ac-detail">' + esc(item.detail) + '</span>' : '') +
            (item.exceeds72 ? '<span class="ac-warn-72" title="Superaría la columna 72">&gt;72</span>' : '') +
          '</button>'
        );
      }).join('');

      this._popupEl.innerHTML =
        '<div class="ac-list">' + itemsHtml + '</div>' +
        '<div class="ac-footer">' +
          '<span>↑↓ navegar · Tab/Enter insertar · Esc cerrar</span>' +
        '</div>';
    },

    _syncActiveRow() {
      if (!this._popupEl) return;
      const buttons = this._popupEl.querySelectorAll('[data-ac-index]');
      buttons.forEach((btn, idx) => {
        const active = idx === this._activeIndex;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-selected', String(active));
        if (active && typeof btn.scrollIntoView === 'function') {
          btn.scrollIntoView({ block: 'nearest' });
        }
      });
    },

    _positionPopup() {
      if (!this._popupEl || !this._editor || typeof this._editor.getCaretClientRect !== 'function') return;
      const caret = this._editor.getCaretClientRect();
      if (!caret) return;

      this._popupEl.style.visibility = 'hidden';
      this._popupEl.hidden = false;
      const rect = this._popupEl.getBoundingClientRect();
      const popW = rect.width || 310;
      const popH = rect.height || 220;
      const pad = 10;

      let left = caret.left;
      if (left + popW > window.innerWidth - pad) {
        left = Math.max(pad, window.innerWidth - popW - pad);
      }
      if (left < pad) left = pad;

      let top = caret.bottom + 4;
      if (top + popH > window.innerHeight - pad) {
        const above = caret.top - popH - 4;
        top = above >= pad ? above : Math.max(pad, window.innerHeight - popH - pad);
      }

      this._popupEl.style.left = Math.round(left) + 'px';
      this._popupEl.style.top = Math.round(top) + 'px';
      this._popupEl.style.visibility = '';
    },

    _bindEvents() {
      if (this._bound) return;
      this._bound = true;

      if (this._popupEl) {
        this._popupEl.addEventListener('mousedown', (e) => {
          // Prevent textarea blur before click executes
          e.preventDefault();
        });
        this._popupEl.addEventListener('click', (e) => {
          const btn = e.target.closest('[data-ac-index]');
          if (!btn) return;
          const idx = parseInt(btn.getAttribute('data-ac-index'), 10);
          if (!Number.isNaN(idx)) {
            this._activeIndex = idx;
            this.accept();
          }
        });
      }

      document.addEventListener('mousedown', (e) => {
        if (!this._open || !this._popupEl) return;
        if (!this._popupEl.contains(e.target)) {
          this.close();
        }
      });
    }
  };
})(window.Cobolt);
