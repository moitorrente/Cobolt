/**
 * Cobolt — Comparador de Cambios COBOL (Diff ligero estilo UltraCompare)
 * Classic IIFE script attached to window.Cobolt.UI.DiffModal.
 * Soporta vista lado a lado y unificada, ignorar márgenes 1-6 / 73-80,
 * resaltado intralínea, navegación entre cambios y copia de parche .diff.
 */
(function (Cobolt) {
  'use strict';

  Cobolt.UI = Cobolt.UI || {};

  const esc = Cobolt.Utils.escapeHtml;

  function splitLines(text) {
    return String(text == null ? '' : text).replace(/\r\n?/g, '\n').split('\n');
  }

  function normalizeForCompare(raw, opts) {
    let s = raw == null ? '' : String(raw);
    if (opts && opts.ignoreMargins) {
      s = s.slice(6, 72).replace(/\s+$/, '');
    }
    if (opts && opts.ignoreWhitespace) {
      s = s.trim().replace(/\s+/g, ' ');
    }
    return s;
  }

  /**
   * Computes line-level diff operations ('eq' | 'del' | 'add') using Myers O(ND)
   * on normalized keys while preserving exact original line indices.
   */
  function computeLineOps(leftLines, rightLines, opts) {
    const nLen = leftLines.length;
    const mLen = rightLines.length;
    const leftNorm = new Array(nLen);
    const rightNorm = new Array(mLen);

    for (let i = 0; i < nLen; i++) leftNorm[i] = normalizeForCompare(leftLines[i], opts);
    for (let j = 0; j < mLen; j++) rightNorm[j] = normalizeForCompare(rightLines[j], opts);

    // Trim common prefix
    let prefix = 0;
    const minLen = Math.min(nLen, mLen);
    while (prefix < minLen && leftNorm[prefix] === rightNorm[prefix]) {
      prefix++;
    }

    // Trim common suffix
    let suffix = 0;
    while (
      suffix < (minLen - prefix) &&
      leftNorm[nLen - 1 - suffix] === rightNorm[mLen - 1 - suffix]
    ) {
      suffix++;
    }

    const ops = [];
    for (let i = 0; i < prefix; i++) {
      ops.push({ type: 'eq', li: i, ri: i });
    }

    const aMid = leftNorm.slice(prefix, nLen - suffix);
    const bMid = rightNorm.slice(prefix, mLen - suffix);
    const N = aMid.length;
    const M = bMid.length;

    if (N === 0 && M === 0) {
      // Nothing changed inside the middle slice
    } else if (N === 0) {
      for (let j = 0; j < M; j++) {
        ops.push({ type: 'add', li: -1, ri: prefix + j });
      }
    } else if (M === 0) {
      for (let i = 0; i < N; i++) {
        ops.push({ type: 'del', li: prefix + i, ri: -1 });
      }
    } else {
      const midOps = myersMiddle(aMid, bMid, prefix, prefix);
      for (let k = 0; k < midOps.length; k++) {
        ops.push(midOps[k]);
      }
    }

    for (let s = 0; s < suffix; s++) {
      ops.push({ type: 'eq', li: nLen - suffix + s, ri: mLen - suffix + s });
    }

    return ops;
  }

  function myersMiddle(a, b, aOff, bOff) {
    const N = a.length;
    const M = b.length;
    const MAX_D = 1500;
    const max = Math.min(N + M, MAX_D);
    const offset = max;
    const vLen = 2 * max + 1;
    let v = new Int32Array(vLen);
    const trace = [];
    let foundD = -1;

    for (let d = 0; d <= max; d++) {
      trace.push(v.slice());
      for (let k = -d; k <= d; k += 2) {
        const ki = k + offset;
        let x;
        if (k === -d || (k !== d && v[ki - 1] < v[ki + 1])) {
          x = v[ki + 1];
        } else {
          x = v[ki - 1] + 1;
        }
        let y = x - k;
        while (x < N && y < M && a[x] === b[y]) {
          x++;
          y++;
        }
        v[ki] = x;
        if (x >= N && y >= M) {
          foundD = d;
          break;
        }
      }
      if (foundD !== -1) break;
    }

    // Fallback for huge unrelated files exceeding MAX_D edits
    if (foundD === -1) {
      const fallback = [];
      const minMid = Math.min(N, M);
      for (let i = 0; i < minMid; i++) {
        if (a[i] === b[i]) {
          fallback.push({ type: 'eq', li: aOff + i, ri: bOff + i });
        } else {
          fallback.push({ type: 'del', li: aOff + i, ri: -1 });
          fallback.push({ type: 'add', li: -1, ri: bOff + i });
        }
      }
      for (let i = minMid; i < N; i++) {
        fallback.push({ type: 'del', li: aOff + i, ri: -1 });
      }
      for (let j = minMid; j < M; j++) {
        fallback.push({ type: 'add', li: -1, ri: bOff + j });
      }
      return fallback;
    }

    // Backtrack Myers trace
    const rev = [];
    let x = N;
    let y = M;
    for (let d = foundD; d >= 0; d--) {
      const snap = trace[d];
      const k = x - y;
      let prevK;
      if (d === 0) {
        while (x > 0 && y > 0) {
          x--;
          y--;
          rev.push({ type: 'eq', li: aOff + x, ri: bOff + y });
        }
        break;
      }
      if (k === -d || (k !== d && snap[k - 1 + offset] < snap[k + 1 + offset])) {
        prevK = k + 1;
      } else {
        prevK = k - 1;
      }
      const prevX = snap[prevK + offset];
      const prevY = prevX - prevK;

      while (x > prevX && y > prevY) {
        x--;
        y--;
        rev.push({ type: 'eq', li: aOff + x, ri: bOff + y });
      }
      if (x > prevX) {
        x--;
        rev.push({ type: 'del', li: aOff + x, ri: -1 });
      } else if (y > prevY) {
        y--;
        rev.push({ type: 'add', li: -1, ri: bOff + y });
      }
    }

    rev.reverse();
    return rev;
  }

  function highlightInlineDiff(oldStr, newStr) {
    const a = String(oldStr == null ? '' : oldStr);
    const b = String(newStr == null ? '' : newStr);
    const minLen = Math.min(a.length, b.length);
    let p = 0;
    while (p < minLen && a[p] === b[p]) p++;

    let s = 0;
    while (s < minLen - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;

    const aMid = a.slice(p, a.length - s);
    const bMid = b.slice(p, b.length - s);

    const leftHtml =
      esc(a.slice(0, p)) +
      (aMid ? '<span class="diff-char-del">' + esc(aMid) + '</span>' : '') +
      esc(a.slice(a.length - s));

    const rightHtml =
      esc(b.slice(0, p)) +
      (bMid ? '<span class="diff-char-add">' + esc(bMid) + '</span>' : '') +
      esc(b.slice(b.length - s));

    return { leftHtml: leftHtml, rightHtml: rightHtml };
  }

  function buildSideBySideRows(leftLines, rightLines, ops) {
    const rows = [];
    const stats = { added: 0, removed: 0, modified: 0 };
    const hunks = [];

    let i = 0;
    while (i < ops.length) {
      if (ops[i].type === 'eq') {
        const o = ops[i];
        rows.push({
          kind: 'eq',
          leftLine: o.li + 1,
          rightLine: o.ri + 1,
          leftText: leftLines[o.li],
          rightText: rightLines[o.ri],
          leftHtml: esc(leftLines[o.li]),
          rightHtml: esc(rightLines[o.ri]),
          hunkIdx: -1
        });
        i++;
        continue;
      }

      const dels = [];
      const adds = [];
      while (i < ops.length && ops[i].type !== 'eq') {
        if (ops[i].type === 'del') dels.push(ops[i]);
        else adds.push(ops[i]);
        i++;
      }

      const hunkIdx = hunks.length;
      const startRow = rows.length;
      let firstRightLine = null;

      const paired = Math.min(dels.length, adds.length);
      for (let p = 0; p < paired; p++) {
        const d = dels[p];
        const a = adds[p];
        const lText = leftLines[d.li];
        const rText = rightLines[a.ri];
        const inline = highlightInlineDiff(lText, rText);
        if (firstRightLine === null) firstRightLine = a.ri + 1;
        stats.modified++;
        rows.push({
          kind: 'mod',
          leftLine: d.li + 1,
          rightLine: a.ri + 1,
          leftText: lText,
          rightText: rText,
          leftHtml: inline.leftHtml,
          rightHtml: inline.rightHtml,
          hunkIdx: hunkIdx
        });
      }

      for (let p = paired; p < dels.length; p++) {
        const d = dels[p];
        const lText = leftLines[d.li];
        stats.removed++;
        rows.push({
          kind: 'del',
          leftLine: d.li + 1,
          rightLine: null,
          leftText: lText,
          rightText: '',
          leftHtml: esc(lText),
          rightHtml: '',
          hunkIdx: hunkIdx
        });
      }

      for (let p = paired; p < adds.length; p++) {
        const a = adds[p];
        const rText = rightLines[a.ri];
        if (firstRightLine === null) firstRightLine = a.ri + 1;
        stats.added++;
        rows.push({
          kind: 'add',
          leftLine: null,
          rightLine: a.ri + 1,
          leftText: '',
          rightText: rText,
          leftHtml: '',
          rightHtml: esc(rText),
          hunkIdx: hunkIdx
        });
      }

      hunks.push({
        index: hunkIdx,
        startRow: startRow,
        endRow: rows.length - 1,
        firstRightLine: firstRightLine
      });
    }

    return { rows: rows, stats: stats, hunks: hunks };
  }

  function buildUnifiedPatch(leftLabel, rightLabel, rows, contextLines) {
    const ctx = typeof contextLines === 'number' ? contextLines : 3;
    const changed = [];
    for (let i = 0; i < rows.length; i++) {
      if (rows[i].kind !== 'eq') changed.push(i);
    }
    if (changed.length === 0) return '';

    const spans = [];
    let curStart = Math.max(0, changed[0] - ctx);
    let curEnd = Math.min(rows.length - 1, changed[0] + ctx);
    for (let c = 1; c < changed.length; c++) {
      const s = Math.max(0, changed[c] - ctx);
      const e = Math.min(rows.length - 1, changed[c] + ctx);
      if (s <= curEnd + 1) {
        curEnd = Math.max(curEnd, e);
      } else {
        spans.push([curStart, curEnd]);
        curStart = s;
        curEnd = e;
      }
    }
    spans.push([curStart, curEnd]);

    const out = ['--- ' + leftLabel, '+++ ' + rightLabel];
    for (let s = 0; s < spans.length; s++) {
      const a = spans[s][0];
      const b = spans[s][1];
      let oldStart = null;
      let newStart = null;
      let oldCount = 0;
      let newCount = 0;
      const body = [];

      for (let r = a; r <= b; r++) {
        const row = rows[r];
        if (row.leftLine != null) {
          if (oldStart === null) oldStart = row.leftLine;
          oldCount++;
        }
        if (row.rightLine != null) {
          if (newStart === null) newStart = row.rightLine;
          newCount++;
        }
        if (row.kind === 'eq') {
          body.push(' ' + row.leftText);
        } else if (row.kind === 'mod') {
          body.push('-' + row.leftText);
          body.push('+' + row.rightText);
        } else if (row.kind === 'del') {
          body.push('-' + row.leftText);
        } else if (row.kind === 'add') {
          body.push('+' + row.rightText);
        }
      }

      if (oldStart === null) oldStart = 0;
      if (newStart === null) newStart = 0;
      out.push('@@ -' + oldStart + ',' + oldCount + ' +' + newStart + ',' + newCount + ' @@');
      for (let k = 0; k < body.length; k++) out.push(body[k]);
    }

    return out.join('\n');
  }

  function buildDisplaySegments(rows, hunks, onlyChanges, expandedGaps) {
    if (!onlyChanges || hunks.length === 0) {
      return [{ type: 'rows', start: 0, end: rows.length - 1 }];
    }

    const ctx = 3;
    const total = rows.length;
    const keep = new Uint8Array(total);
    for (let h = 0; h < hunks.length; h++) {
      const s = Math.max(0, hunks[h].startRow - ctx);
      const e = Math.min(total - 1, hunks[h].endRow + ctx);
      for (let r = s; r <= e; r++) keep[r] = 1;
    }

    const segments = [];
    let i = 0;
    while (i < total) {
      if (keep[i]) {
        const start = i;
        while (i < total && keep[i]) i++;
        segments.push({ type: 'rows', start: start, end: i - 1 });
      } else {
        const gapStart = i;
        while (i < total && !keep[i]) i++;
        const gapEnd = i - 1;
        const gapKey = gapStart + ':' + gapEnd;
        if (expandedGaps && expandedGaps.has(gapKey)) {
          segments.push({ type: 'rows', start: gapStart, end: gapEnd });
        } else {
          segments.push({ type: 'fold', key: gapKey, count: gapEnd - gapStart + 1 });
        }
      }
    }

    return segments;
  }

  function copyText(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      return navigator.clipboard.writeText(text);
    }
    return new Promise((resolve, reject) => {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        resolve();
      } catch (err) {
        reject(err);
      }
    });
  }

  Cobolt.UI.DiffModal = {
    _modalEl: null,
    _fileInputEl: null,
    _callbacks: {},
    _open: false,
    _bound: false,
    _state: {
      sourceMode: 'baseline', // 'baseline' | 'file'
      externalFile: null,     // { name, text }
      swapped: false,
      viewMode: 'split',      // 'split' | 'unified'
      onlyChanges: true,
      ignoreMargins: false,
      ignoreWhitespace: false,
      activeHunkIdx: 0,
      expandedGaps: new Set(),
      diffData: null,
      leftLabel: '',
      rightLabel: ''
    },

    init(options) {
      const opts = options || {};
      this._callbacks = opts;
      this._modalEl = opts.modalEl || document.getElementById('diff-modal');
      this._fileInputEl = opts.fileInputEl || document.getElementById('diff-file-input');
      this._bindEvents();
    },

    isOpen() {
      return Boolean(this._open);
    },

    open(mode) {
      if (!this._modalEl) return;
      if (mode === 'file' && !this._state.externalFile && this._fileInputEl) {
        this._fileInputEl.click();
      } else if (mode === 'baseline' || mode === 'file') {
        this._state.sourceMode = mode;
      }
      this._open = true;
      this._state.activeHunkIdx = 0;
      this._state.expandedGaps = new Set();
      this._modalEl.hidden = false;
      this._recomputeAndRender();
    },

    close() {
      if (!this._modalEl || !this._open) return;
      this._open = false;
      this._modalEl.hidden = true;
      if (typeof this._callbacks.onFocusEditor === 'function') {
        this._callbacks.onFocusEditor();
      }
    },

    compareWithFile(file) {
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const text = typeof reader.result === 'string' ? reader.result : '';
        this._state.externalFile = {
          name: file.name || 'EXTERNO.cbl',
          text: text.replace(/\r\n?/g, '\n')
        };
        this._state.sourceMode = 'file';
        this._state.swapped = false;
        this._state.expandedGaps = new Set();
        this._state.activeHunkIdx = 0;
        if (!this._open) {
          this._open = true;
          if (this._modalEl) this._modalEl.hidden = false;
        }
        this._recomputeAndRender();
      };
      reader.readAsText(file, 'utf-8');
    },

    _bindEvents() {
      if (this._bound) return;
      this._bound = true;

      if (this._fileInputEl) {
        this._fileInputEl.addEventListener('change', (e) => {
          const file = e.target.files && e.target.files[0];
          if (file) this.compareWithFile(file);
          e.target.value = '';
        });
      }

      if (!this._modalEl) return;

      this._modalEl.addEventListener('click', (e) => {
        if (e.target === this._modalEl || e.target.closest('[data-diff-close]')) {
          this.close();
          return;
        }

        const srcBtn = e.target.closest('[data-diff-source]');
        if (srcBtn) {
          const src = srcBtn.getAttribute('data-diff-source');
          if (src === 'file') {
            if (!this._state.externalFile && this._fileInputEl) {
              this._fileInputEl.click();
              return;
            }
            this._state.sourceMode = 'file';
          } else {
            this._state.sourceMode = 'baseline';
            this._state.swapped = false;
          }
          this._state.activeHunkIdx = 0;
          this._state.expandedGaps = new Set();
          this._recomputeAndRender();
          return;
        }

        if (e.target.closest('[data-diff-pick-file]')) {
          if (this._fileInputEl) this._fileInputEl.click();
          return;
        }

        if (e.target.closest('[data-diff-swap]')) {
          this._state.swapped = !this._state.swapped;
          this._state.activeHunkIdx = 0;
          this._state.expandedGaps = new Set();
          this._recomputeAndRender();
          return;
        }

        const viewBtn = e.target.closest('[data-diff-view]');
        if (viewBtn) {
          this._state.viewMode = viewBtn.getAttribute('data-diff-view') || 'split';
          this._renderModal();
          return;
        }

        const optBtn = e.target.closest('[data-diff-opt]');
        if (optBtn) {
          const key = optBtn.getAttribute('data-diff-opt');
          if (key === 'onlyChanges') {
            this._state.onlyChanges = !this._state.onlyChanges;
            this._renderModal();
            return;
          }
          if (key === 'ignoreMargins' || key === 'ignoreWhitespace') {
            this._state[key] = !this._state[key];
            this._state.activeHunkIdx = 0;
            this._state.expandedGaps = new Set();
            this._recomputeAndRender();
            return;
          }
        }

        const navBtn = e.target.closest('[data-diff-nav]');
        if (navBtn) {
          const delta = parseInt(navBtn.getAttribute('data-diff-nav'), 10) || 1;
          this._stepHunk(delta);
          return;
        }

        if (e.target.closest('[data-diff-copy]')) {
          this._copyPatch();
          return;
        }

        const foldBtn = e.target.closest('[data-diff-fold]');
        if (foldBtn) {
          const gapKey = foldBtn.getAttribute('data-diff-fold');
          if (gapKey) {
            this._state.expandedGaps.add(gapKey);
            this._renderModal();
          }
          return;
        }

        const jumpRow = e.target.closest('[data-diff-editor-line]');
        if (jumpRow) {
          const ln = parseInt(jumpRow.getAttribute('data-diff-editor-line'), 10);
          if (ln > 0 && typeof this._callbacks.onJump === 'function') {
            this.close();
            this._callbacks.onJump(ln, 8);
          }
        }
      });

      this._modalEl.addEventListener('dragover', (e) => {
        if (!this._open) return;
        e.preventDefault();
      });

      this._modalEl.addEventListener('drop', (e) => {
        if (!this._open) return;
        const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
        if (file) {
          e.preventDefault();
          e.stopPropagation();
          this.compareWithFile(file);
        }
      });
    },

    _stepHunk(delta) {
      const data = this._state.diffData;
      if (!data || !data.hunks.length || !this._modalEl) return;
      const len = data.hunks.length;
      const next = ((this._state.activeHunkIdx + delta) % len + len) % len;
      this._state.activeHunkIdx = next;

      this._modalEl.querySelectorAll('.diff-row.is-active-hunk').forEach((el) => {
        el.classList.remove('is-active-hunk');
      });
      const targets = this._modalEl.querySelectorAll('[data-diff-hunk="' + next + '"]');
      targets.forEach((el) => el.classList.add('is-active-hunk'));
      if (targets[0] && typeof targets[0].scrollIntoView === 'function') {
        targets[0].scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
      const counter = this._modalEl.querySelector('[data-diff-hunk-counter]');
      if (counter) {
        counter.textContent = (next + 1) + ' / ' + len;
      }
    },

    _copyPatch() {
      const data = this._state.diffData;
      if (!data || !data.hunks.length) {
        if (Cobolt.UI.Toast) Cobolt.UI.Toast.show('No hay cambios que copiar.', 'info');
        return;
      }
      const patch = buildUnifiedPatch(this._state.leftLabel, this._state.rightLabel, data.rows, 3);
      copyText(patch)
        .then(() => {
          if (Cobolt.UI.Toast) Cobolt.UI.Toast.show('Parche .diff copiado al portapapeles.', 'success');
        })
        .catch(() => {
          if (Cobolt.UI.Toast) Cobolt.UI.Toast.show('No se pudo copiar al portapapeles.', 'error');
        });
    },

    _recomputeAndRender() {
      const s = this._state;
      const ed = typeof this._callbacks.getEditor === 'function' ? this._callbacks.getEditor() : null;
      const currentText = ed && typeof ed.getValue === 'function' ? ed.getValue() : '';
      const filename = (typeof this._callbacks.getFilename === 'function' ? this._callbacks.getFilename() : '') || 'ACTUAL.cbl';

      let baseText;
      let baseLabel;
      if (s.sourceMode === 'file' && s.externalFile) {
        baseText = s.externalFile.text;
        baseLabel = s.externalFile.name;
      } else {
        baseText = typeof this._callbacks.getBaseline === 'function' ? this._callbacks.getBaseline() : currentText;
        baseLabel = filename + ' (Original)';
      }
      const curLabel = filename + ' (Actual)';

      const leftText = s.swapped ? currentText : baseText;
      const rightText = s.swapped ? baseText : currentText;
      s.leftLabel = s.swapped ? curLabel : baseLabel;
      s.rightLabel = s.swapped ? baseLabel : curLabel;

      const leftLines = splitLines(leftText);
      const rightLines = splitLines(rightText);
      const ops = computeLineOps(leftLines, rightLines, {
        ignoreMargins: s.ignoreMargins,
        ignoreWhitespace: s.ignoreWhitespace
      });
      s.diffData = buildSideBySideRows(leftLines, rightLines, ops);

      if (s.activeHunkIdx >= s.diffData.hunks.length) {
        s.activeHunkIdx = 0;
      }
      this._renderModal();
    },

    _renderModal() {
      const modal = this._modalEl;
      if (!modal) return;
      const s = this._state;
      const data = s.diffData || { rows: [], stats: { added: 0, removed: 0, modified: 0 }, hunks: [] };
      const stats = data.stats;
      const hunkCount = data.hunks.length;

      const segments = buildDisplaySegments(data.rows, data.hunks, s.onlyChanges, s.expandedGaps);
      let bodyHtml = '';

      if (hunkCount === 0) {
        bodyHtml =
          '<div class="diff-empty">' +
            '<strong>Sin diferencias detectadas</strong>' +
            '<span>' +
              (s.sourceMode === 'file' && s.externalFile
                ? 'Los dos archivos son idénticos' + (s.ignoreMargins ? ' en columnas 7–72.' : '.')
                : 'No hay cambios sin guardar respecto al documento original. También puedes comparar contra otro archivo local.') +
            '</span>' +
          '</div>';
      } else if (s.viewMode === 'unified') {
        bodyHtml = this._renderUnifiedBody(data.rows, segments, s.activeHunkIdx, s.swapped);
      } else {
        bodyHtml = this._renderSplitBody(data.rows, segments, s.activeHunkIdx, s.swapped);
      }

      const toolbarHtml =
        '<div class="diff-toolbar">' +
          '<div class="diff-toolbar-group">' +
            '<button type="button" class="filter-pill' + (s.sourceMode === 'baseline' ? ' active' : '') + '" data-diff-source="baseline">Original vs. Actual</button>' +
            '<button type="button" class="filter-pill' + (s.sourceMode === 'file' ? ' active' : '') + '" data-diff-source="file">' +
              (s.externalFile ? 'Archivo: ' + esc(s.externalFile.name) : 'Comparar archivo…') +
            '</button>' +
            (s.externalFile
              ? '<button type="button" class="mini-btn" data-diff-pick-file title="Elegir otro archivo">Cambiar…</button>' +
                '<button type="button" class="mini-btn" data-diff-swap title="Intercambiar izquierda y derecha">⇄</button>'
              : '') +
          '</div>' +
          '<div class="diff-toolbar-group">' +
            '<button type="button" class="filter-pill' + (s.viewMode === 'split' ? ' active' : '') + '" data-diff-view="split">Lado a lado</button>' +
            '<button type="button" class="filter-pill' + (s.viewMode === 'unified' ? ' active' : '') + '" data-diff-view="unified">Unificado</button>' +
          '</div>' +
          '<div class="diff-toolbar-group">' +
            '<button type="button" class="filter-pill' + (s.onlyChanges ? ' active' : '') + '" data-diff-opt="onlyChanges" title="Mostrar solo líneas modificadas con contexto">Solo cambios</button>' +
            '<button type="button" class="filter-pill' + (s.ignoreMargins ? ' active' : '') + '" data-diff-opt="ignoreMargins" title="Ignorar columnas 1-6 (secuencia) y 73-80 (marca)">Solo cols 7–72</button>' +
            '<button type="button" class="filter-pill' + (s.ignoreWhitespace ? ' active' : '') + '" data-diff-opt="ignoreWhitespace" title="Ignorar diferencias de espacios">Ignorar espacios</button>' +
          '</div>' +
          '<div class="diff-toolbar-group" style="margin-left:auto">' +
            '<span class="diff-stat diff-stat-add" title="Líneas añadidas">+' + stats.added + '</span>' +
            '<span class="diff-stat diff-stat-del" title="Líneas eliminadas">−' + stats.removed + '</span>' +
            '<span class="diff-stat diff-stat-mod" title="Líneas modificadas">~' + stats.modified + '</span>' +
            (hunkCount > 0
              ? '<button type="button" class="mini-btn" data-diff-nav="-1" title="Cambio anterior">↑</button>' +
                '<span class="muted-text" style="font-family:var(--font-mono);font-size:11px;min-width:44px;text-align:center" data-diff-hunk-counter>' +
                  (s.activeHunkIdx + 1) + ' / ' + hunkCount +
                '</span>' +
                '<button type="button" class="mini-btn" data-diff-nav="1" title="Siguiente cambio">↓</button>'
              : '') +
            '<button type="button" class="btn btn-sm btn-ghost" data-diff-copy ' + (hunkCount === 0 ? 'disabled' : '') + '>Copiar .diff</button>' +
          '</div>' +
        '</div>';

      const paneHeadersHtml = (hunkCount > 0 && s.viewMode === 'split')
        ? '<div class="diff-pane-headers">' +
            '<div class="diff-pane-title">' + esc(s.leftLabel) + '</div>' +
            '<div class="diff-pane-title">' + esc(s.rightLabel) + '</div>' +
          '</div>'
        : (hunkCount > 0
            ? '<div class="diff-pane-headers diff-pane-headers-single">' +
                '<div class="diff-pane-title">' + esc(s.leftLabel) + ' → ' + esc(s.rightLabel) + '</div>' +
              '</div>'
            : '');

      modal.innerHTML =
        '<div class="modal-dialog modal-diff" role="dialog" aria-modal="true" aria-label="Comparador de cambios COBOL">' +
          '<div class="modal-header">' +
            '<h2 class="modal-title">Comparador de cambios (Diff)</h2>' +
            '<div style="display:flex;align-items:center;gap:8px">' +
              '<span class="muted-text" style="font-size:11px">Clic en un número de línea para saltar al editor · Arrastra otro archivo para comparar</span>' +
              '<button type="button" class="mini-btn" data-diff-close title="Cerrar (Esc)">✕</button>' +
            '</div>' +
          '</div>' +
          toolbarHtml +
          paneHeadersHtml +
          '<div class="diff-scroll">' + bodyHtml + '</div>' +
        '</div>';
    },

    _renderSplitBody(rows, segments, activeHunkIdx, swapped) {
      const parts = ['<div class="diff-table diff-table-split">'];

      for (let s = 0; s < segments.length; s++) {
        const seg = segments[s];
        if (seg.type === 'fold') {
          parts.push(
            '<button type="button" class="diff-fold-row" data-diff-fold="' + esc(seg.key) + '">' +
              '⋯ Mostrar ' + seg.count + ' línea(s) sin cambios ⋯' +
            '</button>'
          );
          continue;
        }

        for (let idx = seg.start; idx <= seg.end; idx++) {
          const row = rows[idx];
          const isChanged = row.kind !== 'eq';
          const isActive = isChanged && row.hunkIdx === activeHunkIdx;

          let lCls = 'diff-cell';
          let rCls = 'diff-cell';
          if (row.kind === 'del') {
            lCls += ' diff-cell-del';
            rCls += ' diff-cell-empty';
          } else if (row.kind === 'add') {
            lCls += ' diff-cell-empty';
            rCls += ' diff-cell-add';
          } else if (row.kind === 'mod') {
            lCls += ' diff-cell-del';
            rCls += ' diff-cell-add';
          }

          const hunkAttr = isChanged ? (' data-diff-hunk="' + row.hunkIdx + '"') : '';
          const leftEditorLn = swapped ? row.leftLine : null;
          const rightEditorLn = swapped ? null : row.rightLine;
          const leftJumpAttr = leftEditorLn ? (' data-diff-editor-line="' + leftEditorLn + '"') : '';
          const rightJumpAttr = rightEditorLn ? (' data-diff-editor-line="' + rightEditorLn + '"') : '';
          const rowCls = 'diff-row diff-row-split' + (isActive ? ' is-active-hunk' : '');

          parts.push(
            '<div class="' + rowCls + '"' + hunkAttr + '>' +
              '<span class="diff-ln ' + (leftEditorLn ? 'diff-ln-jump ' : '') + (row.kind === 'del' || row.kind === 'mod' ? 'diff-cell-del' : '') + '"' + leftJumpAttr +
                (leftEditorLn ? ' title="Ir a línea ' + leftEditorLn + '"' : '') + '>' +
                (row.leftLine != null ? row.leftLine : '') +
              '</span>' +
              '<span class="' + lCls + ' diff-code"' + leftJumpAttr + '>' + row.leftHtml + '</span>' +
              '<span class="diff-ln ' + (rightEditorLn ? 'diff-ln-jump ' : '') + (row.kind === 'add' || row.kind === 'mod' ? 'diff-cell-add' : '') + '"' + rightJumpAttr +
                (rightEditorLn ? ' title="Ir a línea ' + rightEditorLn + '"' : '') + '>' +
                (row.rightLine != null ? row.rightLine : '') +
              '</span>' +
              '<span class="' + rCls + ' diff-code"' + rightJumpAttr + '>' + row.rightHtml + '</span>' +
            '</div>'
          );
        }
      }

      parts.push('</div>');
      return parts.join('');
    },

    _renderUnifiedBody(rows, segments, activeHunkIdx, swapped) {
      const parts = ['<div class="diff-table diff-table-unified">'];

      const emitUniRow = (kind, leftLn, rightLn, sign, html, hunkIdx) => {
        const isChanged = kind !== 'eq';
        const isActive = isChanged && hunkIdx === activeHunkIdx;
        const editorLn = swapped ? leftLn : rightLn;
        const cls =
          kind === 'del' ? 'diff-cell-del' :
          (kind === 'add' ? 'diff-cell-add' : '');
        const hunkAttr = isChanged ? (' data-diff-hunk="' + hunkIdx + '"') : '';
        const jumpAttr = editorLn ? (' data-diff-editor-line="' + editorLn + '"') : '';

        parts.push(
          '<div class="diff-row diff-row-unified ' + cls + (isActive ? ' is-active-hunk' : '') + '"' + hunkAttr + jumpAttr + '>' +
            '<span class="diff-ln">' + (leftLn != null ? leftLn : '') + '</span>' +
            '<span class="diff-ln ' + (editorLn ? 'diff-ln-jump' : '') + '">' + (rightLn != null ? rightLn : '') + '</span>' +
            '<span class="diff-sign">' + sign + '</span>' +
            '<span class="diff-code">' + html + '</span>' +
          '</div>'
        );
      };

      for (let s = 0; s < segments.length; s++) {
        const seg = segments[s];
        if (seg.type === 'fold') {
          parts.push(
            '<button type="button" class="diff-fold-row" data-diff-fold="' + esc(seg.key) + '">' +
              '⋯ Mostrar ' + seg.count + ' línea(s) sin cambios ⋯' +
            '</button>'
          );
          continue;
        }

        for (let idx = seg.start; idx <= seg.end; idx++) {
          const row = rows[idx];
          if (row.kind === 'eq') {
            emitUniRow('eq', row.leftLine, row.rightLine, ' ', row.leftHtml, -1);
          } else if (row.kind === 'mod') {
            emitUniRow('del', row.leftLine, null, '−', row.leftHtml, row.hunkIdx);
            emitUniRow('add', null, row.rightLine, '+', row.rightHtml, row.hunkIdx);
          } else if (row.kind === 'del') {
            emitUniRow('del', row.leftLine, null, '−', row.leftHtml, row.hunkIdx);
          } else if (row.kind === 'add') {
            emitUniRow('add', null, row.rightLine, '+', row.rightHtml, row.hunkIdx);
          }
        }
      }

      parts.push('</div>');
      return parts.join('');
    }
  };
})(window.Cobolt);
