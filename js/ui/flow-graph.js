/**
 * Cobolt — Grafo Interactivo de Flujo de Párrafos en SVG Puro
 * Soporta vista dividida (split) y ventana modal a pantalla completa con zoom, paneo y resaltado.
 */
(function (Cobolt) {
  'use strict';

  Cobolt.UI = Cobolt.UI || {};

  const esc = Cobolt.Utils.escapeHtml;
  const clamp = Cobolt.Utils.clamp;

  const NODE_W = 204;
  const NODE_H = 64;
  const GAP_X = 42;
  const GAP_Y = 76;
  const PAD = 52;

  const SVG_STYLES = [
    '.fg-node { cursor: pointer; transition: opacity 150ms ease; }',
    '.fg-node-bg { fill: var(--bg-surface); stroke: var(--border-strong); stroke-width: 1.4; transition: stroke 140ms ease, fill 140ms ease; }',
    '.fg-node:hover .fg-node-bg { stroke: var(--accent); fill: var(--bg-elevated); }',
    '.fg-node.is-selected .fg-node-bg { stroke: var(--accent); stroke-width: 2.2; }',
    '.fg-node-entry .fg-node-bg { stroke: var(--accent-border); }',
    '.fg-node-accent { fill: var(--accent); }',
    '.fg-node-orphan .fg-node-bg { stroke: var(--color-warning); stroke-dasharray: 5 3; }',
    '.fg-node-missing .fg-node-bg { stroke: var(--color-error); stroke-dasharray: 4 3; fill: var(--color-error-bg); }',
    '.fg-node-title { font-family: var(--font-mono); font-size: 12px; font-weight: 600; fill: var(--text-primary); pointer-events: none; }',
    '.fg-node-sub { font-family: var(--font-mono); font-size: 10.5px; fill: var(--text-muted); pointer-events: none; }',
    '.fg-pill rect { stroke-width: 1; }',
    '.fg-pill text { font-family: var(--font-mono); font-size: 9.2px; font-weight: 600; pointer-events: none; }',
    '.fg-pill-entry rect { fill: var(--accent-soft); stroke: var(--accent-border); }',
    '.fg-pill-entry text { fill: var(--accent); }',
    '.fg-pill-orphan rect { fill: var(--color-warning-bg); stroke: var(--color-warning-border); }',
    '.fg-pill-orphan text { fill: var(--color-warning); }',
    '.fg-pill-missing rect { fill: var(--color-error-bg); stroke: var(--color-error-border); }',
    '.fg-pill-missing text { fill: var(--color-error); }',
    '.fg-pill-sql rect { fill: var(--color-sql-bg); stroke: var(--color-success-border); }',
    '.fg-pill-sql text { fill: var(--color-sql); }',
    '.fg-pill-call rect { fill: var(--color-write-bg); stroke: var(--color-write); }',
    '.fg-pill-call text { fill: var(--color-write); }',
    '.fg-edge { fill: none; stroke-width: 1.7; transition: opacity 150ms ease, stroke-width 150ms ease; }',
    '.fg-edge-perform { stroke: var(--accent); }',
    '.fg-edge-thru { stroke: var(--color-write); }',
    '.fg-edge-goto { stroke: var(--color-warning); }',
    '.fg-edge-fallthrough { stroke: var(--text-muted); stroke-dasharray: 5 4; }',
    '.fg-marker-perform { fill: var(--accent); }',
    '.fg-marker-thru { fill: var(--color-write); }',
    '.fg-marker-goto { fill: var(--color-warning); }',
    '.fg-marker-fallthrough { fill: var(--text-muted); }',
    '.fg-edge.is-highlighted { stroke-width: 2.6; opacity: 1; }',
    '.fg-node.is-highlighted .fg-node-bg { stroke: var(--accent); stroke-width: 2; }',
    '.fg-edge.is-dimmed { opacity: 0.16; }',
    '.fg-node.is-dimmed { opacity: 0.28; }',
    '.fg-orphan-divider line { stroke: var(--color-warning-border); stroke-width: 1.2; }',
    '.fg-orphan-divider text { font-family: var(--font-sans); font-size: 10px; font-weight: 600; letter-spacing: 0.06em; fill: var(--color-warning); }'
  ].join('\n');

  function normalizeEdgeType(type) {
    const t = String(type || 'PERFORM').toUpperCase();
    if (t.includes('THRU')) return 'THRU';
    if (t.includes('GO')) return 'GOTO';
    if (t.includes('FALL')) return 'FALLTHROUGH';
    return 'PERFORM';
  }

  function truncateLabel(text, maxChars) {
    const s = String(text || '');
    if (s.length <= maxChars) return s;
    return s.slice(0, maxChars - 1) + '…';
  }

  Cobolt.UI.FlowGraph = {
    _analysis: null,
    _callbacks: {},
    _mode: 'closed', // 'closed' | 'split' | 'modal'
    _selectedId: null,
    _scale: 1,
    _tx: 0,
    _ty: 0,
    _bounds: { width: 400, height: 300 },
    _drag: null,
    _bound: false,
    _els: {},

    init(callbacks) {
      this._callbacks = callbacks || {};
      this._els = {
        splitPane: document.getElementById('graph-split-pane'),
        splitCanvas: document.getElementById('graph-split-canvas'),
        splitSubtitle: document.getElementById('graph-split-subtitle'),
        modal: document.getElementById('graph-modal'),
        modalCanvas: document.getElementById('graph-modal-canvas'),
        modalSubtitle: document.getElementById('graph-modal-subtitle'),
        btnGraph: document.getElementById('btn-graph')
      };

      if (!this._bound) {
        this._bindControls();
        this._bindCanvasInteractions(this._els.splitCanvas);
        this._bindCanvasInteractions(this._els.modalCanvas);
        window.addEventListener('resize', Cobolt.Utils.debounce(() => {
          if (this._mode !== 'closed') {
            this.fitToView();
          }
        }, 120));
        this._bound = true;
      }
    },

    isOpen() {
      return this._mode !== 'closed';
    },

    getMode() {
      return this._mode;
    },

    update(analysis) {
      this._analysis = analysis || null;
      if (this._mode !== 'closed') {
        this._renderActiveCanvas(false);
      }
    },

    open(preferredMode, focusNodeName) {
      const targetMode = preferredMode || (window.innerWidth < 960 ? 'modal' : 'split');
      if (focusNodeName) {
        this._selectedId = Cobolt.Utils.normalizeIdentifier(focusNodeName);
      }
      this.setMode(targetMode);
    },

    toggle() {
      if (this._mode === 'closed') {
        this.open();
      } else {
        this.close();
      }
    },

    close() {
      this.setMode('closed');
    },

    setMode(mode) {
      this._mode = mode;

      if (this._els.splitPane) {
        this._els.splitPane.hidden = mode !== 'split';
      }
      if (this._els.modal) {
        this._els.modal.hidden = mode !== 'modal';
      }
      if (this._els.btnGraph) {
        this._els.btnGraph.classList.toggle('active', mode !== 'closed');
        this._els.btnGraph.setAttribute('aria-pressed', String(mode !== 'closed'));
      }

      if (mode !== 'split' && this._els.splitCanvas) {
        this._els.splitCanvas.innerHTML = '';
      }
      if (mode !== 'modal' && this._els.modalCanvas) {
        this._els.modalCanvas.innerHTML = '';
      }

      if (mode !== 'closed') {
        this._renderActiveCanvas(true);
      }
    },

    selectNode(name) {
      this._selectedId = name ? Cobolt.Utils.normalizeIdentifier(name) : null;
      const canvas = this._getActiveCanvas();
      if (!canvas) return;
      canvas.querySelectorAll('.fg-node').forEach((g) => {
        const id = g.getAttribute('data-node-id');
        g.classList.toggle('is-selected', id === this._selectedId);
      });
    },

    zoomBy(factor, centerX, centerY) {
      const canvas = this._getActiveCanvas();
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const cx = typeof centerX === 'number' ? centerX : rect.width / 2;
      const cy = typeof centerY === 'number' ? centerY : rect.height / 2;

      const prevScale = this._scale;
      const nextScale = clamp(prevScale * factor, 0.22, 2.6);
      if (nextScale === prevScale) return;

      const ratio = nextScale / prevScale;
      this._tx = cx - (cx - this._tx) * ratio;
      this._ty = cy - (cy - this._ty) * ratio;
      this._scale = nextScale;
      this._applyTransform();
    },

    fitToView() {
      const canvas = this._getActiveCanvas();
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const bw = Math.max(this._bounds.width, 1);
      const bh = Math.max(this._bounds.height, 1);
      const margin = 24;
      const scaleX = (rect.width - margin * 2) / bw;
      const scaleY = (rect.height - margin * 2) / bh;
      const scale = clamp(Math.min(scaleX, scaleY, 1.05), 0.25, 1.25);

      this._scale = scale;
      this._tx = Math.round((rect.width - bw * scale) / 2);
      this._ty = Math.round(Math.max(margin, (rect.height - bh * scale) / 2));
      this._applyTransform();
    },

    _getActiveCanvas() {
      if (this._mode === 'split') return this._els.splitCanvas;
      if (this._mode === 'modal') return this._els.modalCanvas;
      return null;
    },

    _bindControls() {
      document.addEventListener('click', (e) => {
        const actionBtn = e.target.closest('[data-graph-action]');
        if (!actionBtn) return;
        const action = actionBtn.getAttribute('data-graph-action');
        if (action === 'zoom-in') {
          this.zoomBy(1.22);
        } else if (action === 'zoom-out') {
          this.zoomBy(1 / 1.22);
        } else if (action === 'reset') {
          this.fitToView();
        } else if (action === 'toggle-mode') {
          this.setMode(this._mode === 'split' ? 'modal' : 'split');
        } else if (action === 'close') {
          this.close();
        }
      });

      if (this._els.modal) {
        this._els.modal.addEventListener('click', (e) => {
          if (e.target === this._els.modal) {
            this.close();
          }
        });
      }
    },

    _bindCanvasInteractions(canvas) {
      if (!canvas) return;

      canvas.addEventListener('wheel', (e) => {
        if (this._mode === 'closed') return;
        e.preventDefault();
        const rect = canvas.getBoundingClientRect();
        const cx = e.clientX - rect.left;
        const cy = e.clientY - rect.top;
        const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
        this.zoomBy(factor, cx, cy);
      }, { passive: false });

      canvas.addEventListener('mousedown', (e) => {
        if (e.button !== 0) return;
        if (e.target.closest('.fg-node')) return;
        this._drag = {
          canvas: canvas,
          startX: e.clientX,
          startY: e.clientY,
          origTx: this._tx,
          origTy: this._ty
        };
      });

      window.addEventListener('mousemove', (e) => {
        if (!this._drag) return;
        this._tx = this._drag.origTx + (e.clientX - this._drag.startX);
        this._ty = this._drag.origTy + (e.clientY - this._drag.startY);
        this._applyTransform();
      });

      window.addEventListener('mouseup', () => {
        this._drag = null;
      });

      canvas.addEventListener('click', (e) => {
        const nodeEl = e.target.closest('.fg-node');
        if (!nodeEl) return;
        const nodeId = nodeEl.getAttribute('data-node-id');
        const nodeName = nodeEl.getAttribute('data-node-name');
        const line = parseInt(nodeEl.getAttribute('data-node-line'), 10) || 0;
        const isMissing = nodeEl.getAttribute('data-node-missing') === 'true';

        this._selectedId = nodeId;
        this.selectNode(nodeId);

        if (!isMissing && this._callbacks.onSelectParagraph) {
          this._callbacks.onSelectParagraph(nodeName, line);
        } else if (line > 0 && this._callbacks.onJump) {
          this._callbacks.onJump(line, 1);
        }
      });

      canvas.addEventListener('mouseover', (e) => {
        const nodeEl = e.target.closest('.fg-node');
        if (!nodeEl) return;
        this._setHoverNode(canvas, nodeEl.getAttribute('data-node-id'));
      });

      canvas.addEventListener('mouseout', (e) => {
        const nodeEl = e.target.closest('.fg-node');
        if (!nodeEl) return;
        const related = e.relatedTarget;
        if (related && nodeEl.contains(related)) return;
        this._clearHover(canvas);
      });
    },

    _setHoverNode(canvas, nodeId) {
      const svg = canvas.querySelector('svg.graph-svg');
      if (!svg) return;
      const connectedNodes = new Set([nodeId]);
      svg.querySelectorAll('.fg-edge').forEach((edge) => {
        const from = edge.getAttribute('data-from');
        const to = edge.getAttribute('data-to');
        const isConnected = from === nodeId || to === nodeId;
        edge.classList.toggle('is-highlighted', isConnected);
        edge.classList.toggle('is-dimmed', !isConnected);
        if (isConnected) {
          connectedNodes.add(from);
          connectedNodes.add(to);
        }
      });
      svg.querySelectorAll('.fg-node').forEach((node) => {
        const id = node.getAttribute('data-node-id');
        const isRel = connectedNodes.has(id);
        node.classList.toggle('is-highlighted', id === nodeId);
        node.classList.toggle('is-dimmed', !isRel);
      });
    },

    _clearHover(canvas) {
      const svg = canvas.querySelector('svg.graph-svg');
      if (!svg) return;
      svg.querySelectorAll('.is-dimmed, .is-highlighted').forEach((el) => {
        el.classList.remove('is-dimmed', 'is-highlighted');
      });
    },

    _applyTransform() {
      const canvas = this._getActiveCanvas();
      if (!canvas) return;
      const vp = canvas.querySelector('.fg-viewport');
      if (vp) {
        vp.setAttribute('transform', 'translate(' + this._tx.toFixed(1) + ',' + this._ty.toFixed(1) + ') scale(' + this._scale.toFixed(3) + ')');
      }
      const zoomPct = Math.round(this._scale * 100) + '%';
      const parent = this._mode === 'split' ? this._els.splitPane : this._els.modal;
      if (parent) {
        const resetBtn = parent.querySelector('[data-graph-action="reset"]');
        if (resetBtn) resetBtn.textContent = zoomPct;
      }
    },

    _computeLayout(nodes, edges) {
      const nodeMap = new Map();
      nodes.forEach((n) => {
        const id = Cobolt.Utils.normalizeIdentifier(n.id || n.name);
        nodeMap.set(id, Object.assign({}, n, { _id: id }));
      });

      const adj = new Map();
      nodeMap.forEach((_, id) => adj.set(id, []));

      const cleanEdges = [];
      edges.forEach((e) => {
        const from = Cobolt.Utils.normalizeIdentifier(e.from);
        const to = Cobolt.Utils.normalizeIdentifier(e.to);
        if (!nodeMap.has(from) || !nodeMap.has(to)) return;
        const normType = normalizeEdgeType(e.type);
        cleanEdges.push({ from, to, type: normType, line: e.line || 0 });
        adj.get(from).push(to);
      });

      const entryIds = [];
      nodeMap.forEach((n, id) => {
        if (n.isEntry) entryIds.push(id);
      });
      if (entryIds.length === 0 && nodes.length > 0) {
        const firstNonOrphan = nodes.find((n) => !n.isOrphan) || nodes[0];
        entryIds.push(Cobolt.Utils.normalizeIdentifier(firstNonOrphan.id || firstNonOrphan.name));
      }

      const depthMap = new Map();
      const queue = [];
      entryIds.forEach((id) => {
        if (!depthMap.has(id)) {
          depthMap.set(id, 0);
          queue.push(id);
        }
      });

      while (queue.length > 0) {
        const cur = queue.shift();
        const curDepth = depthMap.get(cur);
        const nextList = adj.get(cur) || [];
        nextList.forEach((nxt) => {
          if (!depthMap.has(nxt)) {
            depthMap.set(nxt, curDepth + 1);
            queue.push(nxt);
          }
        });
      }

      const layers = new Map();
      const orphans = [];

      nodeMap.forEach((n, id) => {
        if (depthMap.has(id) && !n.isOrphan) {
          const d = depthMap.get(id);
          if (!layers.has(d)) layers.set(d, []);
          layers.get(d).push(n);
        } else {
          orphans.push(n);
        }
      });

      const sortedLayerKeys = Array.from(layers.keys()).sort((a, b) => a - b);
      sortedLayerKeys.forEach((k) => {
        layers.get(k).sort((a, b) => (a.line || 0) - (b.line || 0));
      });
      orphans.sort((a, b) => (a.line || 0) - (b.line || 0));

      let maxRowCount = 1;
      sortedLayerKeys.forEach((k) => {
        maxRowCount = Math.max(maxRowCount, layers.get(k).length);
      });
      if (orphans.length > 0) {
        maxRowCount = Math.max(maxRowCount, Math.min(orphans.length, 5));
      }

      const contentWidth = maxRowCount * NODE_W + Math.max(0, maxRowCount - 1) * GAP_X;
      const positions = new Map();

      let curY = PAD;
      sortedLayerKeys.forEach((k) => {
        const row = layers.get(k);
        const rowW = row.length * NODE_W + Math.max(0, row.length - 1) * GAP_X;
        const startX = PAD + (contentWidth - rowW) / 2;
        row.forEach((n, idx) => {
          positions.set(n._id, {
            x: startX + idx * (NODE_W + GAP_X),
            y: curY,
            layer: k,
            node: n
          });
        });
        curY += NODE_H + GAP_Y;
      });

      let orphanDividerY = null;
      if (orphans.length > 0) {
        if (sortedLayerKeys.length > 0) {
          orphanDividerY = curY - GAP_Y * 0.42;
          curY += 28;
        }
        const perRow = Math.max(1, Math.min(maxRowCount, 5));
        for (let i = 0; i < orphans.length; i += perRow) {
          const slice = orphans.slice(i, i + perRow);
          const rowW = slice.length * NODE_W + Math.max(0, slice.length - 1) * GAP_X;
          const startX = PAD + (contentWidth - rowW) / 2;
          slice.forEach((n, idx) => {
            positions.set(n._id, {
              x: startX + idx * (NODE_W + GAP_X),
              y: curY,
              layer: 9999,
              node: n
            });
          });
          curY += NODE_H + GAP_Y * 0.72;
        }
      }

      const totalWidth = contentWidth + PAD * 2;
      const totalHeight = Math.max(curY + PAD - GAP_Y * 0.35, 220);

      return {
        positions,
        edges: cleanEdges,
        orphanDividerY,
        width: totalWidth,
        height: totalHeight
      };
    },

    _buildEdgePath(src, dst, pairIndex) {
      const sx = src.x + NODE_W / 2;
      const sy = src.y + NODE_H;
      const dx = dst.x + NODE_W / 2;
      const dy = dst.y;

      if (src.node._id === dst.node._id) {
        const rightX = src.x + NODE_W;
        const topY = src.y + 14;
        const botY = src.y + NODE_H - 14;
        return (
          'M ' + rightX + ' ' + topY +
          ' C ' + (rightX + 46) + ' ' + (topY - 14) + ', ' +
          (rightX + 46) + ' ' + (botY + 14) + ', ' +
          rightX + ' ' + botY
        );
      }

      if (dst.y <= src.y) {
        const sideOffset = (src.x <= dst.x ? -1 : 1) * (36 + pairIndex * 14);
        const startX = src.x + (sideOffset < 0 ? 0 : NODE_W);
        const startY = src.y + NODE_H * 0.5;
        const endX = dst.x + (sideOffset < 0 ? 0 : NODE_W);
        const endY = dst.y + NODE_H * 0.5;
        const ctrlX = (sideOffset < 0 ? Math.min(startX, endX) : Math.max(startX, endX)) + sideOffset * 1.45;
        return (
          'M ' + startX + ' ' + startY +
          ' C ' + ctrlX + ' ' + startY + ', ' + ctrlX + ' ' + endY + ', ' + endX + ' ' + endY
        );
      }

      const deltaY = Math.max(28, (dy - sy) * 0.52);
      const offsetX = pairIndex > 0 ? (pairIndex % 2 === 0 ? 1 : -1) * Math.ceil(pairIndex / 2) * 14 : 0;
      return (
        'M ' + (sx + offsetX) + ' ' + sy +
        ' C ' + (sx + offsetX) + ' ' + (sy + deltaY) + ', ' +
        (dx + offsetX) + ' ' + (dy - deltaY) + ', ' +
        (dx + offsetX) + ' ' + dy
      );
    },

    _renderActiveCanvas(autoFit) {
      const canvas = this._getActiveCanvas();
      if (!canvas) return;

      const fg = this._analysis && this._analysis.flowGraph ? this._analysis.flowGraph : null;
      const nodes = fg && Array.isArray(fg.nodes) ? fg.nodes : [];
      const edges = fg && Array.isArray(fg.edges) ? fg.edges : [];

      const subtitleText = nodes.length + ' párrafos · ' + edges.length + ' conexiones';
      if (this._els.splitSubtitle) this._els.splitSubtitle.textContent = subtitleText;
      if (this._els.modalSubtitle) this._els.modalSubtitle.textContent = subtitleText;

      if (nodes.length === 0) {
        canvas.innerHTML =
          '<div class="empty-state">' +
            '<strong>Sin grafo disponible</strong>' +
            '<span>Agrega párrafos en PROCEDURE DIVISION para visualizar su flujo de ejecución.</span>' +
          '</div>';
        return;
      }

      const layout = this._computeLayout(nodes, edges);
      this._bounds = { width: layout.width, height: layout.height };

      const pairCounts = new Map();
      const edgesSvg = layout.edges.map((e) => {
        const src = layout.positions.get(e.from);
        const dst = layout.positions.get(e.to);
        if (!src || !dst) return '';
        const pairKey = e.from + '->' + e.to;
        const idx = pairCounts.get(pairKey) || 0;
        pairCounts.set(pairKey, idx + 1);

        const d = this._buildEdgePath(src, dst, idx);
        const typeClass = 'fg-edge-' + e.type.toLowerCase();
        const markerId = 'fg-arrow-' + e.type.toLowerCase();

        return (
          '<path class="fg-edge ' + typeClass + '" ' +
            'data-from="' + esc(e.from) + '" data-to="' + esc(e.to) + '" ' +
            'd="' + d + '" marker-end="url(#' + markerId + ')">' +
            '<title>' + esc(e.from + ' → ' + e.to + ' (' + e.type + (e.line ? ', Ln ' + e.line : '') + ')') + '</title>' +
          '</path>'
        );
      }).join('');

      let dividerSvg = '';
      if (layout.orphanDividerY != null) {
        dividerSvg =
          '<g class="fg-orphan-divider">' +
            '<line x1="' + PAD + '" y1="' + layout.orphanDividerY + '" x2="' + (layout.width - PAD) + '" y2="' + layout.orphanDividerY + '" stroke-dasharray="6 5" />' +
            '<text x="' + PAD + '" y="' + (layout.orphanDividerY - 8) + '">PÁRRAFOS HUÉRFANOS (NO ALCANZABLES DESDE ENTRADA)</text>' +
          '</g>';
      }

      const nodesSvg = Array.from(layout.positions.values()).map((pos) => {
        const n = pos.node;
        const classes = ['fg-node'];
        if (n.isEntry) classes.push('fg-node-entry');
        if (n.isOrphan) classes.push('fg-node-orphan');
        if (n.isMissing) classes.push('fg-node-missing');
        if (this._selectedId && n._id === this._selectedId) classes.push('is-selected');

        const titleText = n.name +
          (n.line ? ' (Ln ' + n.line + ')' : '') +
          (n.lineCount ? ' · ' + n.lineCount + ' lín.' : '') +
          (n.isMissing ? ' · Destino no encontrado' : '');

        const subText = n.isMissing
          ? 'Destino no definido'
          : ((n.lineCount || 0) + ' lín.' + (n.line ? ' · Ln ' + n.line : ''));

        const chips = [];
        if (n.isEntry) chips.push({ text: 'ENTRADA', cls: 'fg-pill-entry' });
        else if (n.isMissing) chips.push({ text: 'FALTA', cls: 'fg-pill-missing' });
        else if (n.isOrphan) chips.push({ text: 'HUÉRFANO', cls: 'fg-pill-orphan' });

        if (n.sqlCount > 0) chips.push({ text: 'SQL ' + n.sqlCount, cls: 'fg-pill-sql' });
        if (n.callCount > 0) chips.push({ text: 'CALL ' + n.callCount, cls: 'fg-pill-call' });

        let chipX = NODE_W - 10;
        const chipsSvg = chips.slice().reverse().map((chip) => {
          const w = Math.max(36, chip.text.length * 5.8 + 10);
          chipX -= w;
          const markup =
            '<g class="fg-pill ' + chip.cls + '" transform="translate(' + chipX.toFixed(1) + ', 40)">' +
              '<rect width="' + w.toFixed(1) + '" height="16" rx="4" />' +
              '<text x="' + (w / 2).toFixed(1) + '" y="11.2" text-anchor="middle">' + esc(chip.text) + '</text>' +
            '</g>';
          chipX -= 5;
          return markup;
        }).join('');

        return (
          '<g class="' + classes.join(' ') + '" ' +
            'transform="translate(' + pos.x.toFixed(1) + ',' + pos.y.toFixed(1) + ')" ' +
            'data-node-id="' + esc(n._id) + '" ' +
            'data-node-name="' + esc(n.name) + '" ' +
            'data-node-line="' + esc(n.line || 0) + '" ' +
            'data-node-missing="' + (n.isMissing ? 'true' : 'false') + '">' +
            '<title>' + esc(titleText) + '</title>' +
            '<rect class="fg-node-bg" width="' + NODE_W + '" height="' + NODE_H + '" rx="8" />' +
            (n.isEntry ? '<rect class="fg-node-accent" x="0" y="0" width="4" height="' + NODE_H + '" rx="2" />' : '') +
            '<text class="fg-node-title" x="12" y="23">' + esc(truncateLabel(n.name, 22)) + '</text>' +
            '<text class="fg-node-sub" x="12" y="49">' + esc(truncateLabel(subText, 18)) + '</text>' +
            chipsSvg +
          '</g>'
        );
      }).join('');

      const legendHtml =
        '<div class="graph-legend" aria-label="Leyenda del grafo">' +
          '<span class="graph-legend-item"><span style="display:inline-block;width:14px;height:2px;background:var(--accent)"></span>PERFORM</span>' +
          '<span class="graph-legend-item"><span style="display:inline-block;width:14px;height:2px;background:var(--color-write)"></span>THRU</span>' +
          '<span class="graph-legend-item"><span style="display:inline-block;width:14px;height:2px;background:var(--color-warning)"></span>GO TO</span>' +
          '<span class="graph-legend-item"><span style="display:inline-block;width:14px;border-top:2px dashed var(--text-muted)"></span>Fall-through</span>' +
          '<span class="graph-legend-item"><span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:var(--accent)"></span>Entrada</span>' +
          '<span class="graph-legend-item"><span style="display:inline-block;width:8px;height:8px;border-radius:2px;border:1.5px dashed var(--color-warning)"></span>Huérfano</span>' +
        '</div>';

      canvas.innerHTML =
        '<svg class="graph-svg" width="100%" height="100%" role="img" aria-label="Grafo de llamadas entre párrafos">' +
          '<defs>' +
            '<style>' + SVG_STYLES + '</style>' +
            '<marker id="fg-arrow-perform" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">' +
              '<path d="M 0 1.5 L 9 5 L 0 8.5 z" class="fg-marker-perform" />' +
            '</marker>' +
            '<marker id="fg-arrow-thru" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">' +
              '<path d="M 0 1.5 L 9 5 L 0 8.5 z" class="fg-marker-thru" />' +
            '</marker>' +
            '<marker id="fg-arrow-goto" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">' +
              '<path d="M 0 1.5 L 9 5 L 0 8.5 z" class="fg-marker-goto" />' +
            '</marker>' +
            '<marker id="fg-arrow-fallthrough" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">' +
              '<path d="M 0 1.5 L 9 5 L 0 8.5 z" class="fg-marker-fallthrough" />' +
            '</marker>' +
          '</defs>' +
          '<g class="fg-viewport">' +
            dividerSvg +
            '<g class="fg-edges">' + edgesSvg + '</g>' +
            '<g class="fg-nodes">' + nodesSvg + '</g>' +
          '</g>' +
        '</svg>' +
        legendHtml;

      if (autoFit) {
        requestAnimationFrame(() => this.fitToView());
      } else {
        this._applyTransform();
      }
    }
  };
})(window.Cobolt);
