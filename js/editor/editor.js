/**
 * Cobolt — Pure Vanilla 80-Column Fixed-Format COBOL Editor
 * Classic script attached to window.Cobolt.
 * Features:
 *  - Pixel-aligned transparent <textarea> + highlighted <pre> overlay
 *  - Sticky 1-80 column ruler & fixed-format vertical column guides (7, 8, 12, 72, 80)
 *  - Line gutter with clickable diagnostic severity dots
 *  - Smart COBOL Tab stops (Area A col 8, Area B col 12, 4-space stops), Shift+Tab, Ctrl+/ comment toggle
 *  - Find & Replace engine (plain & regex)
 *  - Variable hover (350ms) and Alt/Ctrl+Click inspector emitting Cobolt.Events
 */
(function (Cobolt) {
  'use strict';

  const RULER_TICKS = [
    { col: 1, offset: 0, label: '1', cls: 'ruler-tick-major' },
    { col: 8, offset: 7, label: '8', cls: 'ruler-tick-major' },
    { col: 12, offset: 11, label: '12', cls: 'ruler-tick-major' },
    { col: 20, offset: 19, label: '20', cls: '' },
    { col: 30, offset: 29, label: '30', cls: '' },
    { col: 40, offset: 39, label: '40', cls: '' },
    { col: 50, offset: 49, label: '50', cls: '' },
    { col: 60, offset: 59, label: '60', cls: '' },
    { col: 72, offset: 72, label: '72', cls: 'ruler-tick-end ruler-tick-warn' },
    { col: 80, offset: 80, label: '80', cls: 'ruler-tick-end ruler-tick-danger' }
  ];

  function emit(event, payload) {
    if (Cobolt && Cobolt.Events && typeof Cobolt.Events.emit === 'function') {
      Cobolt.Events.emit(event, payload);
    }
  }

  function escapeHtml(str) {
    if (Cobolt && Cobolt.Utils && Cobolt.Utils.escapeHtml) {
      return Cobolt.Utils.escapeHtml(str);
    }
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function normalizeId(name) {
    if (Cobolt && Cobolt.Utils && Cobolt.Utils.normalizeIdentifier) {
      return Cobolt.Utils.normalizeIdentifier(name);
    }
    return String(name || '').trim().toUpperCase();
  }

  function getAreaLabel(column) {
    if (column <= 6) return 'Secuencia (1-6)';
    if (column === 7) return 'Indicador (7)';
    if (column <= 11) return 'Área A (8-11)';
    if (column <= 72) return 'Área B (12-72)';
    if (column <= 80) return 'Identificación (73-80)';
    return 'Desbordamiento (>80)';
  }

  function isIdentChar(ch) {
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

  function buildRulerHtml() {
    let html =
      '<div class="ruler-cursor-col"></div>' +
      '<div class="ruler-zone ruler-zone-seq"><span class="ruler-zone-label">SEQ</span></div>' +
      '<div class="ruler-zone ruler-zone-ind"><span class="ruler-zone-label">*</span></div>' +
      '<div class="ruler-zone ruler-zone-a"><span class="ruler-zone-label">A</span></div>' +
      '<div class="ruler-zone ruler-zone-b"><span class="ruler-zone-label">B</span></div>' +
      '<div class="ruler-zone ruler-zone-id"><span class="ruler-zone-label">ID</span></div>';

    for (let i = 0; i < RULER_TICKS.length; i++) {
      const t = RULER_TICKS[i];
      const cls = t.cls ? 'ruler-tick ' + t.cls : 'ruler-tick';
      html +=
        '<span class="' + cls + '" style="left:calc(' + t.offset + ' * var(--col-w, 1ch))">' +
        '<span class="ruler-tick-label">' + t.label + '</span>' +
        '</span>';
    }
    return html;
  }

  function create(mountEl, options) {
    if (!mountEl) {
      throw new Error('Cobolt.Editor.create requires a valid mountEl');
    }
    const opts = options || {};

    // Build editor DOM structure
    mountEl.innerHTML =
      '<div class="editor-root">' +
        '<div class="editor-ruler-bar" aria-hidden="true">' +
          '<div class="editor-ruler-corner">LN</div>' +
          '<div class="editor-ruler-viewport">' +
            '<div class="editor-ruler-track">' + buildRulerHtml() + '</div>' +
          '</div>' +
        '</div>' +
        '<div class="editor-main">' +
          '<div class="editor-gutter" aria-hidden="true">' +
            '<div class="editor-gutter-inner"></div>' +
          '</div>' +
          '<div class="editor-viewport">' +
            '<pre class="editor-measure" aria-hidden="true">' + '0'.repeat(100) + '</pre>' +
            '<div class="editor-guides" aria-hidden="true">' +
              '<div class="guide-zone guide-zone-seq"></div>' +
              '<div class="guide-zone guide-zone-ind"></div>' +
              '<div class="guide-zone guide-zone-id"></div>' +
              '<div class="guide-line guide-col-7"></div>' +
              '<div class="guide-line guide-col-8"></div>' +
              '<div class="guide-line guide-col-12"></div>' +
              '<div class="guide-line guide-col-72"></div>' +
              '<div class="guide-line guide-col-80"></div>' +
            '</div>' +
            '<div class="editor-active-line" aria-hidden="true"></div>' +
            '<div class="editor-flash-line" aria-hidden="true"></div>' +
            '<div class="editor-occurrences" aria-hidden="true"></div>' +
            '<pre class="editor-highlight" aria-hidden="true"><code></code></pre>' +
            '<textarea class="editor-textarea" aria-label="Editor de código COBOL" ' +
              'spellcheck="false" autocomplete="off" autocorrect="off" ' +
              'autocapitalize="off" wrap="off"></textarea>' +
          '</div>' +
        '</div>' +
      '</div>';

    const editorRoot = mountEl.querySelector('.editor-root');
    const rulerTrack = mountEl.querySelector('.editor-ruler-track');
    const rulerCursorCol = mountEl.querySelector('.ruler-cursor-col');
    const gutterInner = mountEl.querySelector('.editor-gutter-inner');
    const viewportEl = mountEl.querySelector('.editor-viewport');
    const measureEl = mountEl.querySelector('.editor-measure');
    const guidesEl = mountEl.querySelector('.editor-guides');
    const activeLineEl = mountEl.querySelector('.editor-active-line');
    const flashLineEl = mountEl.querySelector('.editor-flash-line');
    const occurrencesEl = mountEl.querySelector('.editor-occurrences');
    const highlightPre = mountEl.querySelector('.editor-highlight');
    const highlightCode = highlightPre.querySelector('code');
    const textarea = mountEl.querySelector('.editor-textarea');

    // Internal editor state
    let diagByLine = new Map();
    let analysisResult = null;
    let activeLineNum = 1;
    let lastRenderedLineCount = 0;
    let matches = [];
    let currentMatchIndex = -1;
    let lastFindQuery = '';
    let lastFindOpts = {};
    let flashTimer = null;

    // Document index & viewport virtualization cache
    let cachedValue = null;
    let cachedLines = [''];
    let cachedLineStarts = new Int32Array([0]);
    let cachedExecSqlIn = new Uint8Array([0]);
    let renderedStartIdx = 0;
    let renderedEndIdx = -1;
    let suppressInputEvent = false;
    const undoStack = [];
    const redoStack = [];
    const UNDO_MAX = 40;
    const OVERSCAN = 35;
    const FAST_EDIT_CHAR_LIMIT = 1024;
    const FAST_FILE_CHAR_LIMIT = 40000;

    // Live occurrences state
    let lastOccKey = '';
    let lastOccValueLen = -1;
    let lastOccByLine = new Map();
    let lastOccurrences = [];

    // Hover inspector state
    let hoverTimer = null;
    let lastHoverKey = '';
    let popoverVisibleByHover = false;

    // Cached geometry metrics
    let metrics = {
      charWidth: 8.1,
      lineHeight: 21,
      padTop: 12,
      padLeft: 16
    };

    function measureMetrics() {
      const taStyle = window.getComputedStyle(textarea);
      const lh = parseFloat(taStyle.lineHeight);
      const pt = parseFloat(taStyle.paddingTop);
      const pl = parseFloat(taStyle.paddingLeft);
      const rect = measureEl.getBoundingClientRect();
      if (rect && rect.width > 0) {
        metrics.charWidth = rect.width / 100;
        if (editorRoot) {
          editorRoot.style.setProperty('--col-w', metrics.charWidth + 'px');
        }
      }
      if (!isNaN(lh) && lh > 0) metrics.lineHeight = lh;
      if (!isNaN(pt)) metrics.padTop = pt;
      if (!isNaN(pl)) metrics.padLeft = pl;
    }

    function syncDocumentCache(force) {
      const val = textarea.value;
      if (!force && val === cachedValue) return;
      cachedValue = val;
      cachedLines = val.split('\n');
      const len = cachedLines.length;
      const starts = new Int32Array(len);
      let off = 0;
      for (let i = 0; i < len; i++) {
        starts[i] = off;
        off += cachedLines[i].length + 1;
      }
      cachedLineStarts = starts;
      if (Cobolt && Cobolt.Highlighter && typeof Cobolt.Highlighter.computeExecSqlStates === 'function') {
        cachedExecSqlIn = Cobolt.Highlighter.computeExecSqlStates(cachedLines);
      } else {
        cachedExecSqlIn = new Uint8Array(len);
      }
      lastRenderedLineCount = len;
    }

    function getLines() {
      syncDocumentCache(false);
      return cachedLines;
    }

    function computeLineAndCol(offset) {
      syncDocumentCache(false);
      const val = cachedValue;
      const pos = Math.max(0, Math.min(offset, val.length));
      const starts = cachedLineStarts;
      let lo = 0;
      let hi = starts.length - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (starts[mid] <= pos) lo = mid + 1;
        else hi = mid - 1;
      }
      const lineIdx = Math.max(0, hi);
      return {
        line: lineIdx + 1,
        column: pos - starts[lineIdx] + 1
      };
    }

    function getOffsetForLineCol(lineNumber, column) {
      syncDocumentCache(false);
      const total = cachedLines.length;
      const targetLine = Math.max(1, Math.min(lineNumber || 1, total));
      const offset = cachedLineStarts[targetLine - 1];
      const lineLen = cachedLines[targetLine - 1].length;
      const targetCol = column == null ? 1 : Math.max(1, Math.min(column, lineLen + 1));
      return offset + (targetCol - 1);
    }

    function getCursorPosition() {
      syncDocumentCache(false);
      const pos = computeLineAndCol(textarea.selectionStart);
      return {
        line: pos.line,
        column: pos.column,
        areaLabel: getAreaLabel(pos.column),
        totalLines: cachedLines.length,
        selectionLength: Math.abs(textarea.selectionEnd - textarea.selectionStart)
      };
    }

    function computeVisibleWindow() {
      const total = cachedLines.length;
      if (total === 0) {
        return { firstVis: 0, lastVis: 0, winStart: 0, winEnd: 0 };
      }
      const lh = metrics.lineHeight || 21;
      const st = textarea.scrollTop;
      const vh = textarea.clientHeight || 600;
      const firstVis = Math.max(0, Math.floor((st - metrics.padTop) / lh));
      const visibleRows = Math.ceil(vh / lh) + 1;
      const lastVis = Math.min(total - 1, firstVis + visibleRows);
      return {
        firstVis: firstVis,
        lastVis: lastVis,
        winStart: Math.max(0, firstVis - OVERSCAN),
        winEnd: Math.min(total - 1, lastVis + OVERSCAN)
      };
    }

    function applyScrollTransforms() {
      const st = textarea.scrollTop;
      const sl = textarea.scrollLeft;
      const yOffset = renderedStartIdx * metrics.lineHeight - st;

      highlightCode.style.transform = 'translate3d(' + (-sl) + 'px, ' + yOffset + 'px, 0)';
      if (occurrencesEl) {
        occurrencesEl.style.transform = 'translate3d(' + (-sl) + 'px, ' + (-st) + 'px, 0)';
      }
      gutterInner.style.transform = 'translateY(' + yOffset + 'px)';
      rulerTrack.style.transform = 'translateX(' + (-sl) + 'px)';
      guidesEl.style.transform = 'translateX(' + (-sl) + 'px)';

      updateActiveLinePosition();
    }

    function syncScroll() {
      applyScrollTransforms();
      renderViewport(false);
    }

    function updateActiveLinePosition() {
      const top = metrics.padTop + (activeLineNum - 1) * metrics.lineHeight - textarea.scrollTop;
      activeLineEl.style.top = top + 'px';
    }

    function updateActiveGutterHighlight(prevLine, nextLine) {
      const children = gutterInner.children;
      const prevIdx = prevLine - 1 - renderedStartIdx;
      const nextIdx = nextLine - 1 - renderedStartIdx;
      if (prevIdx >= 0 && prevIdx < children.length) {
        children[prevIdx].classList.remove('is-active');
      }
      if (nextIdx >= 0 && nextIdx < children.length) {
        children[nextIdx].classList.add('is-active');
      }
    }

    function renderGutterWindow(startIdx, endIdx) {
      if (endIdx < startIdx) {
        gutterInner.innerHTML = '';
        return;
      }
      const count = endIdx - startIdx + 1;
      const parts = new Array(count);
      for (let i = startIdx; i <= endIdx; i++) {
        const lineNum = i + 1;
        const diags = diagByLine.get(lineNum);
        let dotHtml = '';

        if (diags && diags.length > 0) {
          let sev = 'info';
          const titles = [];
          for (let j = 0; j < diags.length; j++) {
            const d = diags[j];
            const s = (d.severity || '').toLowerCase();
            if (s === 'error') sev = 'error';
            else if (s === 'warning' && sev !== 'error') sev = 'warning';
            titles.push((d.code ? '[' + d.code + '] ' : '') + (d.message || ''));
          }
          dotHtml =
            '<button type="button" class="gutter-diag-dot gutter-diag-' + sev + '" ' +
            'data-diag-line="' + lineNum + '" ' +
            'title="' + escapeHtml(titles.join('\n')) + '" ' +
            'aria-label="Diagnóstico en línea ' + lineNum + '"></button>';
        }

        const activeCls = lineNum === activeLineNum ? ' is-active' : '';
        const occKind = lastOccByLine.get(lineNum);
        const occCls = occKind ? (' gutter-occ-' + occKind) : '';
        parts[i - startIdx] =
          '<div class="gutter-line' + activeCls + occCls + '" data-line="' + lineNum + '">' +
            dotHtml +
            '<span class="gutter-num">' + lineNum + '</span>' +
          '</div>';
      }
      gutterInner.innerHTML = parts.join('');
    }

    function applyGutterOccClasses() {
      const children = gutterInner.children;
      for (let i = 0; i < children.length; i++) {
        const el = children[i];
        el.classList.remove('gutter-occ-d', 'gutter-occ-w', 'gutter-occ-rw', 'gutter-occ-r');
        const kind = lastOccByLine.get(renderedStartIdx + 1 + i);
        if (kind) {
          el.classList.add('gutter-occ-' + kind);
        }
      }
    }

    function renderOccurrencesWindow() {
      if (!occurrencesEl) return;
      if (!lastOccurrences.length || renderedEndIdx < renderedStartIdx) {
        occurrencesEl.innerHTML = '';
        return;
      }
      const minLine = renderedStartIdx + 1;
      const maxLine = renderedEndIdx + 1;
      const boxes = [];
      for (let i = 0; i < lastOccurrences.length; i++) {
        const o = lastOccurrences[i];
        if (o.line < minLine) continue;
        if (o.line > maxLine) break;
        const kLower = (o.kind || 'R').toLowerCase();
        boxes.push(
          '<div class="occ-box occ-' + kLower + '" ' +
            'style="left:calc(var(--editor-pad-left) + ' + (o.col - 1) + ' * var(--col-w, 1ch));' +
            'top:calc(var(--editor-pad-top) + ' + (o.line - 1) + ' * var(--editor-line-height));' +
            'width:calc(' + o.length + ' * var(--col-w, 1ch));' +
            'height:var(--editor-line-height)"></div>'
        );
      }
      occurrencesEl.innerHTML = boxes.join('');
    }

    function getSymbolAtCursor() {
      if (!analysisResult || !Cobolt || !Cobolt.Analyzer || !Cobolt.Analyzer.Symbols) {
        return null;
      }
      syncDocumentCache(false);
      const pos = computeLineAndCol(textarea.selectionStart);
      return Cobolt.Analyzer.Symbols.resolveSymbolAt(cachedValue, analysisResult, pos.line, pos.column, cachedLines);
    }

    function getWordRangeAtOffset(text, offset) {
      if (!text) return null;
      let idx = Math.max(0, Math.min(offset, text.length));
      if (idx < text.length && text[idx] === ':' && idx + 1 < text.length && isIdentChar(text[idx + 1])) {
        idx++;
      }
      if ((idx >= text.length || !isIdentChar(text[idx])) && idx > 0 && isIdentChar(text[idx - 1])) {
        idx--;
      }
      if (idx < 0 || idx >= text.length || !isIdentChar(text[idx])) {
        return null;
      }
      let start = idx;
      while (start > 0 && isIdentChar(text[start - 1])) start--;
      let end = idx + 1;
      while (end < text.length && isIdentChar(text[end])) end++;
      return {
        start: start,
        end: end,
        word: text.slice(start, end)
      };
    }

    function getSelectionOffsets() {
      return {
        start: textarea.selectionStart,
        end: textarea.selectionEnd
      };
    }

    function getSelectedLineRange() {
      const startPos = computeLineAndCol(textarea.selectionStart);
      const endPos = computeLineAndCol(textarea.selectionEnd);
      return {
        startLine: startPos.line,
        endLine: Math.max(startPos.line, endPos.line)
      };
    }

    function getCaretClientRect() {
      measureMetrics();
      const rect = textarea.getBoundingClientRect();
      const pos = computeLineAndCol(textarea.selectionStart);
      const left = rect.left + metrics.padLeft + (pos.column - 1) * metrics.charWidth - textarea.scrollLeft;
      const top = rect.top + metrics.padTop + (pos.line - 1) * metrics.lineHeight - textarea.scrollTop;
      return {
        left: left,
        top: top,
        bottom: top + metrics.lineHeight,
        line: pos.line,
        column: pos.column
      };
    }

    function applyWordHighlight(pos, val, force) {
      if (document.documentElement.classList.contains('cobolt-hide-word-hl')) return false;
      if (textarea.selectionEnd > textarea.selectionStart) return false;
      const line = cachedLines[pos.line - 1];
      if (!line || line.length < 8) return false;
      const ind = line[6];
      if (ind === '*' || ind === '/') return false;

      let idx = pos.column - 1;
      if (idx < 7 || idx > 72) return false;
      if (!isIdentChar(line[idx]) && isIdentChar(line[idx - 1])) idx--;
      if (idx < 7 || idx >= 72 || !isIdentChar(line[idx])) return false;

      let s = idx;
      while (s > 7 && isIdentChar(line[s - 1])) s--;
      let e = idx + 1;
      while (e < 72 && e < line.length && isIdentChar(line[e])) e++;
      const word = line.slice(s, e).toUpperCase();
      if (word.length < 2 || !/[A-Z0-9]/.test(word)) return false;

      const key = 'word:' + word;
      if (!force && key === lastOccKey && val.length === lastOccValueLen) return true;

      const occs = [];
      const wLen = word.length;
      for (let i = 0; i < cachedLines.length && occs.length < 3000; i++) {
        const raw = cachedLines[i];
        if (!raw || raw.length < 8) continue;
        const li = raw[6];
        if (li === '*' || li === '/') continue;
        const code = raw.slice(7, 72).toUpperCase();
        let p = code.indexOf(word);
        while (p !== -1) {
          const before = p === 0 ? '' : code[p - 1];
          const after = p + wLen >= code.length ? '' : code[p + wLen];
          if (!isIdentChar(before) && !isIdentChar(after)) {
            occs.push({ line: i + 1, col: 8 + p, length: wLen, kind: 'word' });
          }
          p = code.indexOf(word, p + wLen);
        }
      }

      lastOccKey = key;
      lastOccValueLen = val.length;
      lastOccByLine = new Map();
      lastOccurrences = occs;
      renderOccurrencesWindow();
      applyGutterOccClasses();
      emit('editor:occurrences', { symbol: null, occurrences: [], counts: { d: 0, r: 0, w: 0, rw: 0, total: 0 } });
      return true;
    }

    function updateOccurrences(force) {
      if (!occurrencesEl) return;
      const Symbols = Cobolt && Cobolt.Analyzer && Cobolt.Analyzer.Symbols;
      if (!Symbols || !analysisResult) {
        if (lastOccKey !== '') {
          lastOccKey = '';
          lastOccValueLen = -1;
          lastOccByLine = new Map();
          lastOccurrences = [];
          occurrencesEl.innerHTML = '';
          applyGutterOccClasses();
          emit('editor:occurrences', { symbol: null, occurrences: [], counts: { d: 0, r: 0, w: 0, rw: 0, total: 0 } });
        }
        return;
      }

      syncDocumentCache(false);
      const pos = computeLineAndCol(textarea.selectionStart);
      const val = cachedValue;
      const sym = Symbols.resolveSymbolAt(val, analysisResult, pos.line, pos.column, cachedLines);

      if (!sym) {
        if (applyWordHighlight(pos, val, force)) return;
        if (lastOccKey !== '') {
          lastOccKey = '';
          lastOccValueLen = val.length;
          lastOccByLine = new Map();
          lastOccurrences = [];
          occurrencesEl.innerHTML = '';
          applyGutterOccClasses();
          emit('editor:occurrences', { symbol: null, occurrences: [], counts: { d: 0, r: 0, w: 0, rw: 0, total: 0 } });
        }
        return;
      }

      const key = sym.kind + ':' + sym.name;
      if (!force && key === lastOccKey && val.length === lastOccValueLen) {
        return;
      }

      lastOccKey = key;
      lastOccValueLen = val.length;

      const occs = Symbols.findOccurrences(val, analysisResult, sym.name, sym.kind, cachedLines);
      const counts = { d: 0, r: 0, w: 0, rw: 0, total: occs.length };
      const lineMap = new Map();

      for (let i = 0; i < occs.length; i++) {
        const o = occs[i];
        const kLower = (o.kind || 'R').toLowerCase();
        if (kLower === 'd') counts.d++;
        else if (kLower === 'w') counts.w++;
        else if (kLower === 'rw') counts.rw++;
        else counts.r++;

        // Prioritize D > W/RW > R on gutter line indicator
        const prevLineKind = lineMap.get(o.line);
        if (!prevLineKind || kLower === 'd' || ((kLower === 'w' || kLower === 'rw') && prevLineKind === 'r')) {
          lineMap.set(o.line, kLower);
        }
      }

      lastOccByLine = lineMap;
      lastOccurrences = occs;
      renderOccurrencesWindow();
      applyGutterOccClasses();
      emit('editor:occurrences', {
        symbol: sym,
        occurrences: occs,
        counts: counts
      });
    }

    function renderViewport(force) {
      syncDocumentCache(false);
      const win = computeVisibleWindow();
      const total = cachedLines.length;

      if (!force && renderedEndIdx >= renderedStartIdx && renderedEndIdx < total) {
        const topSafe = win.firstVis >= renderedStartIdx + 8 || renderedStartIdx === 0;
        const botSafe = win.lastVis <= renderedEndIdx - 8 || renderedEndIdx >= total - 1;
        if (topSafe && botSafe) {
          applyScrollTransforms();
          return;
        }
      }

      renderedStartIdx = win.winStart;
      renderedEndIdx = win.winEnd;

      if (Cobolt && Cobolt.Highlighter && typeof Cobolt.Highlighter.highlightLinesRange === 'function') {
        highlightCode.innerHTML = Cobolt.Highlighter.highlightLinesRange(
          cachedLines,
          renderedStartIdx,
          renderedEndIdx,
          cachedExecSqlIn,
          diagByLine
        );
      } else if (Cobolt && Cobolt.Highlighter && typeof Cobolt.Highlighter.highlightSource === 'function') {
        highlightCode.innerHTML = Cobolt.Highlighter.highlightSource(cachedValue, diagByLine);
        renderedStartIdx = 0;
        renderedEndIdx = Math.max(0, total - 1);
      } else {
        const parts = new Array(Math.max(0, renderedEndIdx - renderedStartIdx + 1));
        for (let i = renderedStartIdx; i <= renderedEndIdx; i++) {
          parts[i - renderedStartIdx] = '<div class="code-line">' + escapeHtml(cachedLines[i]) + '</div>';
        }
        highlightCode.innerHTML = parts.join('');
      }

      renderGutterWindow(renderedStartIdx, renderedEndIdx);
      renderOccurrencesWindow();
      applyScrollTransforms();
    }

    function renderHighlight() {
      syncDocumentCache(false);
      renderViewport(true);
    }

    function notifyCursor() {
      const info = getCursorPosition();
      const prevLine = activeLineNum;
      activeLineNum = info.line;
      if (prevLine !== activeLineNum) {
        updateActiveGutterHighlight(prevLine, activeLineNum);
      }
      if (rulerCursorCol) {
        rulerCursorCol.style.left = ((info.column - 1) * metrics.charWidth) + 'px';
      }
      updateActiveLinePosition();
      updateOccurrences(false);
      emit('editor:cursor', info);
    }

    function notifyChange() {
      syncDocumentCache(false);
      renderViewport(true);
      notifyCursor();
      emit('editor:change', { value: cachedValue, lineCount: cachedLines.length });
    }

    function pushUndoSnapshot(snap) {
      undoStack.push(snap);
      if (undoStack.length > UNDO_MAX) {
        undoStack.shift();
      }
      redoStack.length = 0;
    }

    function performUndo() {
      if (undoStack.length === 0) return false;
      const top = undoStack[undoStack.length - 1];
      if (top.afterValue !== textarea.value) return false;

      undoStack.pop();
      redoStack.push(top);

      suppressInputEvent = true;
      try {
        textarea.value = top.beforeValue;
        textarea.focus();
        textarea.setSelectionRange(top.beforeSelStart, top.beforeSelEnd);
        textarea.scrollTop = top.beforeScrollTop;
        textarea.scrollLeft = top.beforeScrollLeft;
      } finally {
        suppressInputEvent = false;
      }
      notifyChange();
      return true;
    }

    function performRedo() {
      if (redoStack.length === 0) return false;
      const top = redoStack[redoStack.length - 1];
      if (top.beforeValue !== textarea.value) return false;

      redoStack.pop();
      undoStack.push(top);

      suppressInputEvent = true;
      try {
        textarea.value = top.afterValue;
        textarea.focus();
        textarea.setSelectionRange(top.afterSelStart, top.afterSelEnd);
        textarea.scrollTop = top.afterScrollTop;
        textarea.scrollLeft = top.afterScrollLeft;
      } finally {
        suppressInputEvent = false;
      }
      notifyChange();
      return true;
    }

    /**
     * Programmatically replaces a range in the textarea, using fast replacement + built-in Undo
     * on large payloads or large files to prevent Chromium execCommand freezes.
     */
    function replaceRange(start, end, replacement, newSelStart, newSelEnd, replaceOpts) {
      const opts = replaceOpts || {};
      const val = textarea.value;
      const useExec = !opts.forceFast &&
        val.length <= FAST_FILE_CHAR_LIMIT &&
        replacement.length <= FAST_EDIT_CHAR_LIMIT &&
        (end - start) <= FAST_EDIT_CHAR_LIMIT;

      const snap = {
        beforeValue: val,
        beforeSelStart: textarea.selectionStart,
        beforeSelEnd: textarea.selectionEnd,
        beforeScrollTop: textarea.scrollTop,
        beforeScrollLeft: textarea.scrollLeft,
        afterValue: '',
        afterSelStart: 0,
        afterSelEnd: 0,
        afterScrollTop: 0,
        afterScrollLeft: 0
      };

      suppressInputEvent = true;
      try {
        textarea.focus();
        let insertedViaExec = false;

        if (useExec) {
          textarea.setSelectionRange(start, end);
          try {
            if (document.queryCommandSupported && document.queryCommandSupported('insertText')) {
              insertedViaExec = document.execCommand('insertText', false, replacement);
            }
          } catch (err) {
            insertedViaExec = false;
          }
        }

        if (!insertedViaExec) {
          if (start === 0 && end === val.length) {
            textarea.value = replacement;
          } else if (typeof textarea.setRangeText === 'function') {
            textarea.setRangeText(replacement, start, end, 'end');
          } else {
            textarea.value = val.slice(0, start) + replacement + val.slice(end);
          }
        }

        if (typeof newSelStart === 'number') {
          textarea.setSelectionRange(
            newSelStart,
            typeof newSelEnd === 'number' ? newSelEnd : newSelStart
          );
        }

        if (typeof opts.scrollTop === 'number') {
          textarea.scrollTop = opts.scrollTop;
        }
        if (typeof opts.scrollLeft === 'number') {
          textarea.scrollLeft = opts.scrollLeft;
        }

        if (!insertedViaExec) {
          snap.afterValue = textarea.value;
          snap.afterSelStart = textarea.selectionStart;
          snap.afterSelEnd = textarea.selectionEnd;
          snap.afterScrollTop = textarea.scrollTop;
          snap.afterScrollLeft = textarea.scrollLeft;
          pushUndoSnapshot(snap);
        }
      } finally {
        suppressInputEvent = false;
      }
    }

    function scrollLineIntoView(lineNumber, center) {
      measureMetrics();
      const targetTop = metrics.padTop + (lineNumber - 1) * metrics.lineHeight;
      const viewHeight = textarea.clientHeight || 400;
      if (center) {
        textarea.scrollTop = Math.max(0, targetTop - viewHeight * 0.42);
      } else {
        const curTop = textarea.scrollTop;
        const margin = metrics.lineHeight * 2;
        if (targetTop < curTop + margin) {
          textarea.scrollTop = Math.max(0, targetTop - margin);
        } else if (targetTop + metrics.lineHeight > curTop + viewHeight - margin) {
          textarea.scrollTop = Math.max(0, targetTop + metrics.lineHeight - viewHeight + margin);
        }
      }
      syncScroll();
    }

    function flashLine(lineNumber) {
      measureMetrics();
      const top = metrics.padTop + (lineNumber - 1) * metrics.lineHeight - textarea.scrollTop;
      flashLineEl.style.top = top + 'px';
      flashLineEl.classList.remove('is-flashing');
      // Force reflow to restart CSS keyframe cleanly
      void flashLineEl.offsetWidth;
      flashLineEl.classList.add('is-flashing');
      clearTimeout(flashTimer);
      flashTimer = setTimeout(function () {
        flashLineEl.classList.remove('is-flashing');
      }, 1200);
    }

    // ------------------------------------------------------------------------
    // Variable lookup & Hover/Click Inspector
    // ------------------------------------------------------------------------

    function lookupVariable(rawWord) {
      if (!rawWord || !analysisResult) return null;
      let clean = rawWord.replace(/^:/, '');
      const key = normalizeId(clean);
      if (!key) return null;

      const map = analysisResult.variableMap;
      if (map) {
        if (typeof map.get === 'function') {
          const found = map.get(key);
          if (found) return found;
        } else if (Object.prototype.hasOwnProperty.call(map, key)) {
          return map[key];
        }
      }

      if (Array.isArray(analysisResult.variables)) {
        for (let i = 0; i < analysisResult.variables.length; i++) {
          const v = analysisResult.variables[i];
          if (v && normalizeId(v.name) === key) {
            return v;
          }
        }
      }
      return null;
    }

    function getWordAtClientPoint(clientX, clientY) {
      const rect = textarea.getBoundingClientRect();
      const relX = clientX - rect.left - metrics.padLeft + textarea.scrollLeft;
      const relY = clientY - rect.top - metrics.padTop + textarea.scrollTop;

      if (relX < 0 || relY < 0) return null;

      const row = Math.floor(relY / metrics.lineHeight);
      const col = Math.floor(relX / metrics.charWidth);

      const lines = getLines();
      if (row < 0 || row >= lines.length) return null;

      const line = lines[row];
      if (!line || col < 7 || col >= 72 || col >= line.length) return null;

      // Ignore comment lines (col 7 is * or /)
      const ind = line[6];
      if (ind === '*' || ind === '/') return null;

      if (!isIdentChar(line[col])) return null;

      let start = col;
      while (start > 7 && isIdentChar(line[start - 1])) start--;
      let end = col + 1;
      while (end < Math.min(line.length, 72) && isIdentChar(line[end])) end++;

      const word = line.slice(start, end);
      return {
        word: word,
        line: row + 1,
        col: start + 1
      };
    }

    function cancelHoverInspector(hidePopover) {
      clearTimeout(hoverTimer);
      hoverTimer = null;
      lastHoverKey = '';
      if (hidePopover && popoverVisibleByHover) {
        popoverVisibleByHover = false;
        emit('editor:inspect-hide');
      }
    }

    function handleMouseMove(e) {
      if (!analysisResult) return;
      const hit = getWordAtClientPoint(e.clientX, e.clientY);
      if (!hit) {
        cancelHoverInspector(false);
        return;
      }

      const variable = lookupVariable(hit.word);
      if (!variable) {
        cancelHoverInspector(false);
        return;
      }

      const key = hit.line + ':' + hit.col + ':' + normalizeId(hit.word);
      if (key === lastHoverKey) return;

      clearTimeout(hoverTimer);
      lastHoverKey = key;
      const mx = e.clientX;
      const my = e.clientY;

      hoverTimer = setTimeout(function () {
        popoverVisibleByHover = true;
        emit('editor:inspect-variable', {
          variable: variable,
          x: mx,
          y: my,
          trigger: 'hover'
        });
      }, 350);
    }

    function getPointLineCol(clientX, clientY) {
      syncDocumentCache(false);
      const rect = textarea.getBoundingClientRect();
      const relX = clientX - rect.left - metrics.padLeft + textarea.scrollLeft;
      const relY = clientY - rect.top - metrics.padTop + textarea.scrollTop;
      const total = cachedLines.length;
      const row = Math.max(0, Math.min(Math.floor(relY / (metrics.lineHeight || 21)), total - 1));
      const lineText = cachedLines[row] || '';
      const rawCol = relX <= 0 ? 0 : Math.floor(relX / (metrics.charWidth || 8));
      const col = Math.max(0, Math.min(rawCol, lineText.length));
      const lineNum = row + 1;
      const columnNum = col + 1;
      return {
        line: lineNum,
        column: columnNum,
        offset: getOffsetForLineCol(lineNum, columnNum)
      };
    }

    function handleContextMenu(e) {
      if (e.shiftKey) return;
      e.preventDefault();
      cancelHoverInspector(true);
      if (Cobolt && Cobolt.Autocomplete && typeof Cobolt.Autocomplete.close === 'function') {
        Cobolt.Autocomplete.close();
      }

      syncDocumentCache(false);
      const pt = getPointLineCol(e.clientX, e.clientY);
      const curStart = textarea.selectionStart;
      const curEnd = textarea.selectionEnd;

      if (!(curEnd > curStart && pt.offset >= curStart && pt.offset <= curEnd)) {
        textarea.focus();
        textarea.setSelectionRange(pt.offset, pt.offset);
        notifyCursor();
      }

      const selStart = textarea.selectionStart;
      const selEnd = textarea.selectionEnd;
      const hasSelection = selEnd > selStart;
      const selectedText = hasSelection ? cachedValue.slice(selStart, selEnd) : '';

      const Symbols = Cobolt && Cobolt.Analyzer && Cobolt.Analyzer.Symbols;
      const symbol = (Symbols && analysisResult)
        ? Symbols.resolveSymbolAt(cachedValue, analysisResult, pt.line, pt.column, cachedLines)
        : null;
      const wordRange = getWordRangeAtOffset(cachedValue, pt.offset);

      emit('editor:contextmenu', {
        x: e.clientX,
        y: e.clientY,
        line: pt.line,
        column: pt.column,
        symbol: symbol,
        word: wordRange ? wordRange.word : '',
        hasSelection: hasSelection,
        selectedText: selectedText
      });
    }

    function handleMouseDown(e) {
      clearTimeout(hoverTimer);
      hoverTimer = null;
      if (Cobolt && Cobolt.Autocomplete && typeof Cobolt.Autocomplete.close === 'function') {
        Cobolt.Autocomplete.close();
      }
      if (Cobolt && Cobolt.UI && Cobolt.UI.Overlays && typeof Cobolt.UI.Overlays.closeContextMenu === 'function') {
        Cobolt.UI.Overlays.closeContextMenu();
      }

      if (e.altKey || e.ctrlKey || e.metaKey) {
        const hit = getWordAtClientPoint(e.clientX, e.clientY);
        if (hit) {
          const variable = lookupVariable(hit.word);
          if (variable) {
            e.preventDefault();
            popoverVisibleByHover = false;
            emit('editor:inspect-variable', {
              variable: variable,
              x: e.clientX,
              y: e.clientY,
              trigger: 'click'
            });
            return;
          }
        }
      }

      popoverVisibleByHover = false;
      emit('editor:inspect-hide');
    }

    // ------------------------------------------------------------------------
    // Smart COBOL Keyboard Handling (Tab, Shift+Tab, Enter, Ctrl+/)
    // ------------------------------------------------------------------------

    function indentLines(outdent) {
      const val = textarea.value;
      const selStart = textarea.selectionStart;
      const selEnd = textarea.selectionEnd;

      const blockStart = val.lastIndexOf('\n', selStart - 1) + 1;
      let blockEnd = val.indexOf('\n', selEnd);
      if (blockEnd === -1) blockEnd = val.length;

      // If selection ends cleanly at col 1 of a subsequent line, exclude that trailing line
      let effectiveSelEnd = selEnd;
      if (selEnd > selStart && val[selEnd - 1] === '\n') {
        blockEnd = selEnd - 1;
        effectiveSelEnd = selEnd - 1;
      }

      const block = val.slice(blockStart, blockEnd);
      const lines = block.split('\n');
      const updated = lines.map(function (line) {
        if (outdent) {
          // Outdent up to 4 spaces starting at Area A (index 7), keeping cols 1-7 intact
          if (line.length > 7) {
            const prefix = line.slice(0, 7);
            const body = line.slice(7);
            const removed = body.replace(/^ {1,4}/, '');
            return prefix + removed;
          }
          return line.replace(/^ {1,4}/, '');
        }
        // Indent by 4 spaces after col 7 (Area A/B)
        if (line.length >= 7) {
          return line.slice(0, 7) + '    ' + line.slice(7);
        }
        return line + ' '.repeat(Math.max(1, 11 - line.length));
      });

      const oldScrollTop = textarea.scrollTop;
      const oldScrollLeft = textarea.scrollLeft;
      const replacement = updated.join('\n');
      const newEnd = blockStart + replacement.length;
      const newStart = selStart === effectiveSelEnd ? newEnd : blockStart;
      replaceRange(blockStart, blockEnd, replacement, newStart, newEnd, {
        scrollTop: oldScrollTop,
        scrollLeft: oldScrollLeft
      });
      notifyChange();
    }

    function handleSmartTab(e) {
      e.preventDefault();
      const selStart = textarea.selectionStart;
      const selEnd = textarea.selectionEnd;

      // Single-caret Tab (no selection, not Shift)
      if (!e.shiftKey && selStart === selEnd) {
        const pos = computeLineAndCol(selStart);
        const col = pos.column;
        let targetCol;
        if (col < 8) {
          targetCol = 8;
        } else if (col < 12) {
          targetCol = 12;
        } else {
          targetCol = 12 + (Math.floor((col - 12) / 4) + 1) * 4;
        }
        const spaces = ' '.repeat(Math.max(1, targetCol - col));
        replaceRange(selStart, selEnd, spaces, selStart + spaces.length, selStart + spaces.length);
        notifyChange();
        return;
      }

      indentLines(Boolean(e.shiftKey));
    }

    function handleSmartEnter(e) {
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      const selStart = textarea.selectionStart;
      const selEnd = textarea.selectionEnd;
      const val = textarea.value;
      const lineStart = val.lastIndexOf('\n', selStart - 1) + 1;
      const linePrefix = val.slice(lineStart, selStart);

      // Only auto-indent if cursor is at or past column 8
      if (linePrefix.length < 7) return;

      const ind = linePrefix[6];
      if (ind === '*' || ind === '/') {
        // On comment line, start next line cleanly at Area A (7 spaces)
        e.preventDefault();
        const insert = '\n       ';
        replaceRange(selStart, selEnd, insert, selStart + insert.length, selStart + insert.length);
        notifyChange();
        return;
      }

      const bodyPrefix = linePrefix.slice(7);
      const indentMatch = /^( *)/.exec(bodyPrefix);
      const extraSpaces = indentMatch ? indentMatch[1].length : 0;
      const totalIndent = Math.min(7 + extraSpaces, 60);
      const insert = '\n' + ' '.repeat(totalIndent);

      e.preventDefault();
      replaceRange(selStart, selEnd, insert, selStart + insert.length, selStart + insert.length);
      notifyChange();
    }

    function handleKeyDown(e) {
      cancelHoverInspector(true);

      if (Cobolt && Cobolt.Autocomplete && typeof Cobolt.Autocomplete.isOpen === 'function' && Cobolt.Autocomplete.isOpen()) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          Cobolt.Autocomplete.move(1);
          return;
        }
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          Cobolt.Autocomplete.move(-1);
          return;
        }
        if (e.key === 'Enter' || e.key === 'Tab') {
          e.preventDefault();
          Cobolt.Autocomplete.accept();
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          Cobolt.Autocomplete.close();
          return;
        }
      }

      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        const keyLower = (e.key || '').toLowerCase();
        if (keyLower === 'z' && !e.shiftKey) {
          if (performUndo()) {
            e.preventDefault();
            return;
          }
        } else if ((keyLower === 'y' && !e.shiftKey) || (keyLower === 'z' && e.shiftKey)) {
          if (performRedo()) {
            e.preventDefault();
            return;
          }
        }
      }

      if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.code === 'Space' || e.key === ' ')) {
        e.preventDefault();
        emit('editor:request-autocomplete');
        return;
      }

      if (e.key === 'Tab') {
        handleSmartTab(e);
        return;
      }

      if (e.key === 'Enter') {
        handleSmartEnter(e);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === '/' || e.code === 'Slash')) {
        e.preventDefault();
        toggleComment();
        return;
      }

      if (e.key === 'F2' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        emit('editor:request-rename', { symbol: getSymbolAtCursor() });
        return;
      }

      if (e.key === 'Escape') {
        emit('editor:inspect-hide');
      }
    }

    // ------------------------------------------------------------------------
    // Public Controller Methods
    // ------------------------------------------------------------------------

    function getValue() {
      return textarea.value;
    }

    function setValue(text, setOpts) {
      const normalized = String(text == null ? '' : text).replace(/\r\n?/g, '\n');
      const silent = Boolean(setOpts && setOpts.silent);
      textarea.value = normalized;
      textarea.setSelectionRange(0, 0);
      textarea.scrollTop = 0;
      textarea.scrollLeft = 0;
      activeLineNum = 1;
      matches = [];
      currentMatchIndex = -1;
      undoStack.length = 0;
      redoStack.length = 0;
      renderedStartIdx = 0;
      renderedEndIdx = -1;

      syncDocumentCache(true);
      renderViewport(true);
      notifyCursor();

      if (!silent) {
        emit('editor:change', {
          value: cachedValue,
          lineCount: cachedLines.length
        });
      }
    }

    function setDiagnostics(diagnostics) {
      diagByLine = new Map();
      if (Array.isArray(diagnostics)) {
        for (let i = 0; i < diagnostics.length; i++) {
          const d = diagnostics[i];
          if (!d || typeof d.line !== 'number' || d.line < 1) continue;
          if (!diagByLine.has(d.line)) {
            diagByLine.set(d.line, []);
          }
          diagByLine.get(d.line).push(d);
        }
      }
      renderViewport(true);
    }

    function setAnalysis(result) {
      analysisResult = result || null;
      updateOccurrences(true);
    }

    function applyFullEdit(newText) {
      const normalized = String(newText == null ? '' : newText).replace(/\r\n?/g, '\n');
      const val = textarea.value;
      if (normalized === val) return false;
      const oldSelStart = textarea.selectionStart;
      const oldScrollTop = textarea.scrollTop;
      const oldScrollLeft = textarea.scrollLeft;
      const nextPos = Math.min(oldSelStart, normalized.length);
      replaceRange(0, val.length, normalized, nextPos, nextPos, {
        forceFast: true,
        scrollTop: oldScrollTop,
        scrollLeft: oldScrollLeft
      });
      notifyChange();
      return true;
    }

    function replaceOffsetRange(start, end, replacement) {
      const rep = String(replacement == null ? '' : replacement);
      const caret = start + rep.length;
      replaceRange(start, end, rep, caret, caret);
      notifyChange();
    }

    function goToLine(lineNumber, column) {
      const lines = getLines();
      const targetLine = Math.max(1, Math.min(Number(lineNumber) || 1, lines.length));
      const offset = getOffsetForLineCol(targetLine, column);

      textarea.focus();
      textarea.setSelectionRange(offset, offset);
      scrollLineIntoView(targetLine, true);
      notifyCursor();
      flashLine(targetLine);
      requestAnimationFrame(syncScroll);
    }

    function toggleComment() {
      const val = textarea.value;
      const selStart = textarea.selectionStart;
      const selEnd = textarea.selectionEnd;

      const blockStart = val.lastIndexOf('\n', selStart - 1) + 1;
      let blockEnd = val.indexOf('\n', selEnd);
      if (blockEnd === -1) blockEnd = val.length;

      if (selEnd > selStart && val[selEnd - 1] === '\n') {
        blockEnd = selEnd - 1;
      }

      const block = val.slice(blockStart, blockEnd);
      const lines = block.split('\n');

      // Determine whether all non-empty lines are already commented at col 7
      let hasNonEmpty = false;
      let allCommented = true;
      for (let i = 0; i < lines.length; i++) {
        if (lines[i].trim().length === 0) continue;
        hasNonEmpty = true;
        if (lines[i].length < 7 || lines[i][6] !== '*') {
          allCommented = false;
          break;
        }
      }
      const shouldUncomment = hasNonEmpty && allCommented;

      const updated = lines.map(function (line) {
        if (shouldUncomment) {
          if (line.length >= 7 && line[6] === '*') {
            return line.slice(0, 6) + ' ' + line.slice(7);
          }
          return line;
        }
        if (line.length < 6) {
          return line + ' '.repeat(6 - line.length) + '*';
        }
        if (line.length === 6) {
          return line + '*';
        }
        return line.slice(0, 6) + '*' + line.slice(7);
      });

      const oldScrollTop = textarea.scrollTop;
      const oldScrollLeft = textarea.scrollLeft;
      const replacement = updated.join('\n');
      const isSingleCaret = selStart === selEnd;
      const newStart = isSingleCaret
        ? Math.min(blockStart + replacement.length, Math.max(selStart, blockStart + 7))
        : blockStart;
      const newEnd = isSingleCaret ? newStart : blockStart + replacement.length;

      replaceRange(blockStart, blockEnd, replacement, newStart, newEnd, {
        scrollTop: oldScrollTop,
        scrollLeft: oldScrollLeft
      });
      notifyChange();
    }

    function buildSearchRegex(query, searchOpts) {
      if (!query) return null;
      const o = searchOpts || {};
      const flags = o.caseSensitive ? 'g' : 'gi';
      if (o.regex) {
        return new RegExp(query, flags);
      }
      const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(escaped, flags);
    }

    function findMatches(query, searchOpts) {
      lastFindQuery = query || '';
      lastFindOpts = searchOpts || {};
      matches = [];
      currentMatchIndex = -1;

      if (!lastFindQuery) {
        return matches;
      }

      let rx;
      try {
        rx = buildSearchRegex(lastFindQuery, lastFindOpts);
      } catch (err) {
        return matches;
      }

      const val = textarea.value;
      // Precompute line start offsets for O(log N) line/col lookup
      const lineStarts = [0];
      for (let i = 0; i < val.length; i++) {
        if (val.charCodeAt(i) === 10) lineStarts.push(i + 1);
      }

      function offsetToLineCol(off) {
        let lo = 0;
        let hi = lineStarts.length - 1;
        while (lo <= hi) {
          const mid = (lo + hi) >> 1;
          if (lineStarts[mid] <= off) lo = mid + 1;
          else hi = mid - 1;
        }
        const lineIdx = Math.max(0, hi);
        return {
          line: lineIdx + 1,
          col: off - lineStarts[lineIdx] + 1
        };
      }

      let m;
      const MAX_MATCHES = 5000;
      while ((m = rx.exec(val)) !== null) {
        if (m[0].length === 0) {
          rx.lastIndex++;
          if (rx.lastIndex > val.length) break;
          continue;
        }
        const lc = offsetToLineCol(m.index);
        matches.push({
          start: m.index,
          end: m.index + m[0].length,
          line: lc.line,
          col: lc.col
        });
        if (matches.length >= MAX_MATCHES) break;
      }

      return matches.slice();
    }

    function selectMatch(index) {
      if (!matches.length) {
        currentMatchIndex = -1;
        return null;
      }
      const len = matches.length;
      const normalizedIdx = ((index % len) + len) % len;
      currentMatchIndex = normalizedIdx;
      const target = matches[normalizedIdx];

      textarea.focus();
      textarea.setSelectionRange(target.start, target.end);
      scrollLineIntoView(target.line, true);
      notifyCursor();
      return target;
    }

    function replaceCurrent(replacement) {
      const rep = replacement == null ? '' : String(replacement);
      if (currentMatchIndex < 0 || currentMatchIndex >= matches.length) {
        if (matches.length === 0) return false;
        currentMatchIndex = 0;
      }
      const target = matches[currentMatchIndex];
      const nextIdx = currentMatchIndex;

      replaceRange(target.start, target.end, rep, target.start, target.start + rep.length);
      notifyChange();

      // Re-index matches so subsequent Find/Replace stays accurate
      if (lastFindQuery) {
        findMatches(lastFindQuery, lastFindOpts);
        if (matches.length > 0) {
          selectMatch(Math.min(nextIdx, matches.length - 1));
        }
      }
      return true;
    }

    function replaceAll(query, replacement, searchOpts) {
      const q = query != null ? query : lastFindQuery;
      const o = searchOpts || lastFindOpts;
      const rep = replacement == null ? '' : String(replacement);
      if (!q) return 0;

      const found = findMatches(q, o);
      if (found.length === 0) return 0;

      let rx;
      try {
        rx = buildSearchRegex(q, o);
      } catch (err) {
        return 0;
      }

      const val = textarea.value;
      const oldScrollTop = textarea.scrollTop;
      const oldScrollLeft = textarea.scrollLeft;
      const replaced = o.regex
        ? val.replace(rx, rep)
        : val.replace(rx, function () { return rep; });

      replaceRange(0, val.length, replaced, 0, 0, {
        forceFast: true,
        scrollTop: oldScrollTop,
        scrollLeft: oldScrollLeft
      });
      notifyChange();
      findMatches(q, o);
      return found.length;
    }

    function pickSteppedIndex(items, selStart, selEnd, step) {
      const len = items.length;
      if (len === 0) return -1;

      for (let i = 0; i < len; i++) {
        if (items[i].start <= selStart && selEnd <= items[i].end) {
          return (i + step + len) % len;
        }
      }

      if (step > 0) {
        for (let i = 0; i < len; i++) {
          if (items[i].start >= selEnd) return i;
        }
        return 0;
      }

      for (let i = len - 1; i >= 0; i--) {
        if (items[i].end <= selStart) return i;
      }
      return len - 1;
    }

    function jumpToNextOccurrence(delta) {
      const step = delta < 0 ? -1 : 1;
      const val = textarea.value;
      const selStart = textarea.selectionStart;
      const selEnd = textarea.selectionEnd;
      const hasSelection = selEnd > selStart;
      const selectedText = hasSelection ? val.slice(selStart, selEnd) : '';

      const Symbols = Cobolt && Cobolt.Analyzer && Cobolt.Analyzer.Symbols;
      const sym = getSymbolAtCursor();

      if (
        sym &&
        Symbols &&
        analysisResult &&
        (!hasSelection || selectedText.trim().toUpperCase() === sym.name)
      ) {
        syncDocumentCache(false);
        const occs = Symbols.findOccurrences(val, analysisResult, sym.name, sym.kind, cachedLines);
        if (occs.length > 0) {
          const items = new Array(occs.length);
          for (let i = 0; i < occs.length; i++) {
            const start = getOffsetForLineCol(occs[i].line, occs[i].col);
            items[i] = {
              start: start,
              end: start + occs[i].length,
              line: occs[i].line
            };
          }
          const targetIdx = pickSteppedIndex(items, selStart, selEnd, step);
          const target = items[targetIdx];
          textarea.focus();
          textarea.setSelectionRange(target.start, target.end);
          scrollLineIntoView(target.line, true);
          notifyCursor();
          flashLine(target.line);
          requestAnimationFrame(syncScroll);
          return {
            found: true,
            kind: sym.kind,
            query: sym.name,
            index: targetIdx,
            total: items.length,
            line: target.line
          };
        }
      }

      let query = '';
      if (hasSelection && selectedText.indexOf('\n') === -1) {
        query = selectedText;
      } else {
        const wr = getWordRangeAtOffset(val, selStart);
        query = wr ? wr.word : '';
      }

      if (!query) {
        return { found: false, reason: 'empty' };
      }

      const found = findMatches(query, { caseSensitive: false });
      if (found.length === 0) {
        return { found: false, query: query };
      }

      const targetIdx = pickSteppedIndex(found, selStart, selEnd, step);
      const target = selectMatch(targetIdx);
      if (target) {
        flashLine(target.line);
        requestAnimationFrame(syncScroll);
      }

      return {
        found: true,
        kind: 'text',
        query: query,
        index: targetIdx,
        total: found.length,
        line: target ? target.line : 1
      };
    }

    function focus() {
      textarea.focus();
    }

    // ------------------------------------------------------------------------
    // Event Wiring
    // ------------------------------------------------------------------------

    textarea.addEventListener('input', function () {
      if (suppressInputEvent) return;
      cancelHoverInspector(true);
      notifyChange();
      if (Cobolt && Cobolt.Autocomplete && typeof Cobolt.Autocomplete.isOpen === 'function' && Cobolt.Autocomplete.isOpen()) {
        Cobolt.Autocomplete.refresh();
      }
    });

    textarea.addEventListener('scroll', function () {
      syncScroll();
      cancelHoverInspector(true);
      if (Cobolt && Cobolt.Autocomplete && typeof Cobolt.Autocomplete.close === 'function') {
        Cobolt.Autocomplete.close();
      }
      if (Cobolt && Cobolt.UI && Cobolt.UI.Overlays && typeof Cobolt.UI.Overlays.closeContextMenu === 'function') {
        Cobolt.UI.Overlays.closeContextMenu();
      }
    });

    textarea.addEventListener('contextmenu', handleContextMenu);

    textarea.addEventListener('keydown', handleKeyDown);
    textarea.addEventListener('keyup', notifyCursor);
    textarea.addEventListener('click', notifyCursor);
    textarea.addEventListener('select', notifyCursor);
    textarea.addEventListener('mousemove', handleMouseMove);
    textarea.addEventListener('mousedown', handleMouseDown);
    textarea.addEventListener('mouseleave', function () {
      clearTimeout(hoverTimer);
      hoverTimer = null;
      lastHoverKey = '';
    });

    // Gutter click delegation (line jump or diagnostic dot click)
    gutterInner.addEventListener('click', function (e) {
      const diagBtn = e.target.closest('[data-diag-line]');
      if (diagBtn) {
        const line = parseInt(diagBtn.getAttribute('data-diag-line'), 10);
        if (!isNaN(line)) {
          goToLine(line, 1);
          emit('editor:gutter-diag-click', {
            line: line,
            diagnostics: diagByLine.get(line) || []
          });
        }
        return;
      }

      const lineRow = e.target.closest('[data-line]');
      if (lineRow) {
        const line = parseInt(lineRow.getAttribute('data-line'), 10);
        if (!isNaN(line)) {
          goToLine(line, 1);
        }
      }
    });

    // Re-measure metrics on resize, font loading, or display settings update
    function refreshMetrics() {
      measureMetrics();
      renderViewport(true);
      updateOccurrences(true);
      updateActiveLinePosition();
      if (rulerCursorCol) {
        const pos = computeLineAndCol(textarea.selectionStart);
        rulerCursorCol.style.left = ((pos.column - 1) * metrics.charWidth) + 'px';
      }
      applyScrollTransforms();
    }

    window.addEventListener('resize', refreshMetrics);
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(refreshMetrics);
    }

    // Initial render
    measureMetrics();
    if (typeof opts.initialValue === 'string') {
      setValue(opts.initialValue, { silent: true });
    } else {
      renderHighlight();
      notifyCursor();
    }

    return {
      getValue: getValue,
      setValue: setValue,
      setDiagnostics: setDiagnostics,
      setAnalysis: setAnalysis,
      goToLine: goToLine,
      toggleComment: toggleComment,
      indentLines: indentLines,
      findMatches: findMatches,
      selectMatch: selectMatch,
      replaceCurrent: replaceCurrent,
      replaceAll: replaceAll,
      getCursorPosition: getCursorPosition,
      getSelectionOffsets: getSelectionOffsets,
      getSelectedLineRange: getSelectedLineRange,
      getCaretClientRect: getCaretClientRect,
      getSymbolAtCursor: getSymbolAtCursor,
      jumpToNextOccurrence: jumpToNextOccurrence,
      applyFullEdit: applyFullEdit,
      replaceOffsetRange: replaceOffsetRange,
      refreshMetrics: refreshMetrics,
      focus: focus,
      getElement: function () { return viewportEl; },
      getLineCount: function () { return lastRenderedLineCount; }
    };
  }

  Cobolt.Editor = {
    create: create
  };
})(window.Cobolt);
