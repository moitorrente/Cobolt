/**
 * Cobolt — Controlador Principal de la Aplicación
 * Orquesta editor, analizador estático, paneles, grafo SVG, persistencia local,
 * archivos locales (File System Access API + fallback), drag & drop y atajos de teclado.
 */
(function (Cobolt) {
  'use strict';

  const esc = Cobolt.Utils.escapeHtml;
  const clamp = Cobolt.Utils.clamp;

  const STORAGE_KEYS = {
    THEME: 'cobolt.theme',
    SESSION: 'cobolt.session',
    PANEL_WIDTH: 'cobolt.panelWidth',
    PANEL_COLLAPSED: 'cobolt.panelCollapsed'
  };

  const EMPTY_COBOL_TEMPLATE = [
    '000100 IDENTIFICATION DIVISION.',
    '000200 PROGRAM-ID.    NUEVOPGM.',
    '000300 AUTHOR.        DESARROLLADOR.',
    '000400*----------------------------------------------------------------*',
    '000500* DESCRIPCION DEL PROGRAMA                                       *',
    '000600*----------------------------------------------------------------*',
    '000700 ENVIRONMENT DIVISION.',
    '000800 DATA DIVISION.',
    '000900 WORKING-STORAGE SECTION.',
    '001000 01  WS-MENSAJE             PIC X(40) VALUE \'HOLA COBOLT\'.',
    '001100',
    '001200 PROCEDURE DIVISION.',
    '001300 0000-PRINCIPAL.',
    '001400     DISPLAY WS-MENSAJE',
    '001500     STOP RUN.'
  ].join('\n');

  function safeStorageGet(key) {
    try {
      return window.localStorage.getItem(key);
    } catch (_) {
      return null;
    }
  }

  function safeStorageSet(key, val) {
    try {
      window.localStorage.setItem(key, val);
    } catch (_) {
      // Ignorar cuotas llenas o modo privado
    }
  }

  function getCobolColumnArea(col) {
    const c = Number(col) || 1;
    if (c <= 6) return { label: 'Secuencia (1-6)', overflow: false };
    if (c === 7) return { label: 'Indicador (7)', overflow: false };
    if (c <= 11) return { label: 'Área A (8-11)', overflow: false };
    if (c <= 72) return { label: 'Área B (12-72)', overflow: false };
    if (c <= 80) return { label: 'Identificación (73-80)', overflow: false };
    return { label: 'Desbordamiento (>80)', overflow: true };
  }

  Cobolt.App = {
    _editor: null,
    _secondaryEditor: null,
    _splitOpen: false,
    _splitOrientation: 'horizontal',
    _activePane: 'primary',
    _undoLimit: 40,
    _analysis: null,
    _filename: 'FACTORA1.pco',
    _fileHandle: null,
    _baselineCode: '',
    _dirty: false,
    _suppressChange: false,
    _activeTab: 'variables',
    _dirtyTabs: { variables: true, paragraphs: true, calls: true, problems: true },
    _panelCollapsed: false,
    _dragCounter: 0,
    _els: {},

    init() {
      if (this._initialized) return;
      this._initialized = true;
      this._cacheElements();
      this._initDisplaySettings();
      this._initPanelState();
      this._initEditor();
      if (this._editor && typeof this._editor.refreshMetrics === 'function') {
        this._editor.refreshMetrics();
      }
      this._initPanels();
      this._populateSamplesMenu();
      this._bindTopbarAndTabs();
      this._bindPanelResizer();
      this._bindSplitResizer();
      this._bindDragAndDrop();
      this._bindKeyboardShortcuts();
      this._bindEditorEvents();
      this._restoreSessionOrSample();
      this._registerServiceWorker();
    },

    _cacheElements() {
      this._els = {
        fileName: document.getElementById('file-name'),
        dirtyDot: document.getElementById('dirty-dot'),
        programBadge: document.getElementById('program-id-badge'),
        btnOpen: document.getElementById('btn-open'),
        btnSave: document.getElementById('btn-save'),
        btnSamples: document.getElementById('btn-samples'),
        samplesMenu: document.getElementById('samples-menu'),
        btnCommand: document.getElementById('btn-command'),
        btnGraph: document.getElementById('btn-graph'),
        btnExport: document.getElementById('btn-export'),
        btnFormat: document.getElementById('btn-format'),
        btnDiff: document.getElementById('btn-diff'),
        diffMenu: document.getElementById('diff-menu'),
        btnSplit: document.getElementById('btn-split'),
        btnTogglePanel: document.getElementById('btn-toggle-panel'),
        btnDisplay: document.getElementById('btn-display'),
        btnTheme: document.getElementById('btn-theme'),
        iconSun: document.getElementById('theme-icon-sun'),
        iconMoon: document.getElementById('theme-icon-moon'),
        themeMeta: document.querySelector('meta[name="theme-color"]'),
        editorPanesWrap: document.getElementById('editor-panes-wrap'),
        editorPanePrimary: document.getElementById('editor-pane-primary'),
        editorPaneSecondary: document.getElementById('editor-pane-secondary'),
        editorSplitResizer: document.getElementById('editor-split-resizer'),
        editorMount: document.getElementById('editor-mount'),
        editorMountSecondary: document.getElementById('editor-mount-secondary'),
        panelResizer: document.getElementById('panel-resizer'),
        inspectorPanel: document.getElementById('inspector-panel'),
        statusCursor: document.getElementById('status-cursor'),
        statusArea: document.getElementById('status-area'),
        statusLines: document.getElementById('status-lines'),
        statusColmodeDot: document.getElementById('status-colmode-dot'),
        statusColmodePill: document.getElementById('status-colmode-pill'),
        statusOccDot: document.getElementById('status-occ-dot'),
        statusOccPill: document.getElementById('status-occ-pill'),
        statusBmDot: document.getElementById('status-bm-dot'),
        statusBookmarksBtn: document.getElementById('status-bookmarks-btn'),
        countBookmarks: document.getElementById('count-bookmarks'),
        statusDiagBtn: document.getElementById('status-diag-btn'),
        statusSyntaxBtn: document.getElementById('status-syntax-btn'),
        statusMemBtn: document.getElementById('status-mem-btn'),
        countErrors: document.getElementById('count-errors'),
        countWarnings: document.getElementById('count-warnings'),
        countInfos: document.getElementById('count-infos'),
        badgeVariables: document.getElementById('badge-variables'),
        badgeParagraphs: document.getElementById('badge-paragraphs'),
        badgeCalls: document.getElementById('badge-calls'),
        badgeProblems: document.getElementById('badge-problems'),
        tabVariables: document.getElementById('tab-variables'),
        tabParagraphs: document.getElementById('tab-paragraphs'),
        tabCalls: document.getElementById('tab-calls'),
        tabProblems: document.getElementById('tab-problems'),
        dropOverlay: document.getElementById('drop-overlay'),
        hiddenFileInput: document.getElementById('hidden-file-input')
      };
    },

    /* ======================================================================
       Tema claro / oscuro
       ====================================================================== */
    _applyTheme(theme) {
      const normalized = theme === 'light' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', normalized);
      safeStorageSet(STORAGE_KEYS.THEME, normalized);

      if (this._els.iconSun && this._els.iconMoon) {
        // En tema oscuro mostrar icono sol (para pasar a claro); en claro mostrar luna
        this._els.iconSun.hidden = normalized === 'light';
        this._els.iconMoon.hidden = normalized === 'dark';
      }
      if (this._els.themeMeta) {
        this._els.themeMeta.setAttribute('content', normalized === 'light' ? '#fafbfc' : '#0d1117');
      }
    },

    _toggleTheme() {
      const current = document.documentElement.getAttribute('data-theme') || 'dark';
      const next = current === 'dark' ? 'light' : 'dark';
      if (Cobolt.UI.DisplaySettings && typeof Cobolt.UI.DisplaySettings.setTheme === 'function') {
        Cobolt.UI.DisplaySettings.setTheme(next);
      } else {
        this._applyTheme(next);
      }
    },

    _initDisplaySettings() {
      if (!Cobolt.UI.DisplaySettings || typeof Cobolt.UI.DisplaySettings.init !== 'function') {
        this._applyTheme(safeStorageGet(STORAGE_KEYS.THEME) || 'dark');
        return;
      }

      const updateUiIndicators = (isOpen) => {
        if (this._els.btnDisplay) {
          this._els.btnDisplay.setAttribute('aria-pressed', String(Boolean(isOpen)));
        }
        if (this._els.statusSyntaxBtn) {
          const label = Cobolt.UI.DisplaySettings.getSyntaxLabel();
          this._els.statusSyntaxBtn.textContent = 'Sintaxis: ' + label;
        }
      };

      const initial = Cobolt.UI.DisplaySettings.init({
        onThemeChange: (theme) => {
          this._applyTheme(theme);
        },
        onGeometryChange: () => {
          if (this._editor && typeof this._editor.refreshMetrics === 'function') {
            this._editor.refreshMetrics();
          }
          if (this._splitOpen && this._secondaryEditor && typeof this._secondaryEditor.refreshMetrics === 'function') {
            this._secondaryEditor.refreshMetrics();
          }
        },
        onChange: (_settings, isOpen) => {
          updateUiIndicators(isOpen);
          if (isOpen && Cobolt.UI.MemoryPanel && Cobolt.UI.MemoryPanel.isOpen()) {
            Cobolt.UI.MemoryPanel.close();
          }
        }
      });

      this._applyTheme(initial && initial.theme ? initial.theme : 'dark');
      updateUiIndicators(false);
    },

    /* ======================================================================
       Editor & Paneles
       ====================================================================== */
    _getActiveEditor() {
      if (this._splitOpen && this._activePane === 'secondary' && this._secondaryEditor) {
        return this._secondaryEditor;
      }
      return this._editor;
    },

    _initEditor() {
      if (Cobolt.Editor && typeof Cobolt.Editor.create === 'function' && this._els.editorMount) {
        this._editor = Cobolt.Editor.create(this._els.editorMount, { paneId: 'primary' });
      }
    },

    _initPanels() {
      const jumpTo = (line, col) => {
        const ed = this._getActiveEditor();
        if (ed && typeof ed.goToLine === 'function') {
          ed.goToLine(line || 1, col || 1);
          if (typeof ed.focus === 'function') {
            ed.focus();
          }
        }
      };

      const selectVariableInPanel = (idOrName) => {
        this.openPanelIfCollapsed();
        this.switchTab('variables');
        if (Cobolt.UI.VariablesPanel) {
          Cobolt.UI.VariablesPanel.focusVariable(idOrName);
        }
      };

      const selectParagraphInPanel = (name, line) => {
        this.openPanelIfCollapsed();
        this.switchTab('paragraphs');
        if (Cobolt.UI.ParagraphsPanel) {
          Cobolt.UI.ParagraphsPanel.selectParagraph(name, { jump: true });
        } else if (line > 0) {
          jumpTo(line, 1);
        }
        if (Cobolt.UI.FlowGraph && Cobolt.UI.FlowGraph.isOpen()) {
          Cobolt.UI.FlowGraph.selectNode(name);
        }
      };

      const renameVariable = (varName) => {
        if (varName && Cobolt.UI.Overlays && typeof Cobolt.UI.Overlays.openRename === 'function') {
          Cobolt.UI.Overlays.openRename({ name: varName, kind: 'variable' });
        }
      };

      const renameParagraph = (paraName) => {
        if (paraName && Cobolt.UI.Overlays && typeof Cobolt.UI.Overlays.openRename === 'function') {
          Cobolt.UI.Overlays.openRename({ name: paraName, kind: 'paragraph' });
        }
      };

      if (Cobolt.UI.VariablesPanel && this._els.tabVariables) {
        Cobolt.UI.VariablesPanel.init(this._els.tabVariables, {
          onJump: jumpTo,
          onRenameVariable: renameVariable
        });
      }

      if (Cobolt.UI.ParagraphsPanel && this._els.tabParagraphs) {
        Cobolt.UI.ParagraphsPanel.init(this._els.tabParagraphs, {
          onJump: jumpTo,
          onSelectVariable: selectVariableInPanel,
          onRenameParagraph: renameParagraph,
          onOpenGraph: (focusPara) => {
            if (Cobolt.UI.FlowGraph) {
              Cobolt.UI.FlowGraph.open(null, focusPara);
            }
          }
        });
      }

      if (Cobolt.UI.CallsSqlPanel && this._els.tabCalls) {
        Cobolt.UI.CallsSqlPanel.init(this._els.tabCalls, {
          onJump: jumpTo,
          onSelectVariable: selectVariableInPanel
        });
      }

      if (Cobolt.UI.ProblemsPanel && this._els.tabProblems) {
        Cobolt.UI.ProblemsPanel.init(this._els.tabProblems, {
          onJump: jumpTo
        });
      }

      if (Cobolt.UI.FlowGraph) {
        Cobolt.UI.FlowGraph.init({
          onJump: jumpTo,
          onSelectParagraph: selectParagraphInPanel
        });
      }

      if (Cobolt.UI.Overlays) {
        Cobolt.UI.Overlays.init({
          getEditor: () => this._getActiveEditor(),
          onJump: jumpTo,
          onFocusEditor: () => {
            const ed = this._getActiveEditor();
            if (ed && typeof ed.focus === 'function') {
              ed.focus();
            }
          },
          onSelectVariable: selectVariableInPanel,
          onSelectParagraph: selectParagraphInPanel,
          onRenameVariable: renameVariable,
          onRenameParagraph: renameParagraph,
          onOpenGraph: (focusPara) => {
            if (Cobolt.UI.FlowGraph) {
              Cobolt.UI.FlowGraph.open(null, focusPara || null);
            }
          },
          onOpenFormat: () => {
            if (Cobolt.UI.DisplaySettings && Cobolt.UI.DisplaySettings.isOpen()) {
              Cobolt.UI.DisplaySettings.close();
            }
            if (Cobolt.UI.MemoryPanel && Cobolt.UI.MemoryPanel.isOpen()) {
              Cobolt.UI.MemoryPanel.close();
            }
            if (Cobolt.UI.FormatPanel) {
              Cobolt.UI.FormatPanel.open();
            }
          },
          onOpenMemory: () => {
            if (Cobolt.UI.DisplaySettings && Cobolt.UI.DisplaySettings.isOpen()) {
              Cobolt.UI.DisplaySettings.close();
            }
            if (Cobolt.UI.FormatPanel && Cobolt.UI.FormatPanel.isOpen()) {
              Cobolt.UI.FormatPanel.close();
            }
            if (Cobolt.UI.MemoryPanel) {
              Cobolt.UI.MemoryPanel.open();
            }
          },
          onOpenGoTo: () => {
            if (Cobolt.UI.Overlays) {
              const ed = this._getActiveEditor();
              const lineCount = (this._analysis && this._analysis.lineCount) || 1;
              const curPos = ed && typeof ed.getCursorPosition === 'function'
                ? ed.getCursorPosition()
                : { line: 1 };
              Cobolt.UI.Overlays.openGoTo(lineCount, curPos && curPos.line ? curPos.line : 1);
            }
          },
          onOpenAutocomplete: () => {
            if (Cobolt.Autocomplete && typeof Cobolt.Autocomplete.open === 'function') {
              Cobolt.Autocomplete.open(this._getActiveEditor(), this._analysis);
            }
          },
          onOpenDiff: (mode) => {
            if (Cobolt.UI.DiffModal && typeof Cobolt.UI.DiffModal.open === 'function') {
              Cobolt.UI.DiffModal.open(mode || 'current');
            }
          },
          onToggleSplit: () => {
            this.toggleSplitView();
          }
        });
      }

      if (Cobolt.Autocomplete && typeof Cobolt.Autocomplete.init === 'function') {
        Cobolt.Autocomplete.init();
      }

      if (Cobolt.UI.FormatPanel && typeof Cobolt.UI.FormatPanel.init === 'function') {
        Cobolt.UI.FormatPanel.init({
          getEditor: () => this._getActiveEditor(),
          getBaseline: () => this._baselineCode,
          onOpenChange: (isOpen) => {
            if (this._els.btnFormat) {
              this._els.btnFormat.setAttribute('aria-pressed', String(Boolean(isOpen)));
            }
            if (isOpen && Cobolt.UI.DisplaySettings && Cobolt.UI.DisplaySettings.isOpen()) {
              Cobolt.UI.DisplaySettings.close();
            }
            if (isOpen && Cobolt.UI.MemoryPanel && Cobolt.UI.MemoryPanel.isOpen()) {
              Cobolt.UI.MemoryPanel.close();
            }
          }
        });
      }

      if (Cobolt.UI.MemoryPanel && typeof Cobolt.UI.MemoryPanel.init === 'function') {
        Cobolt.UI.MemoryPanel.init({
          getPrimaryEditor: () => this._editor,
          getSecondaryEditor: () => this._secondaryEditor,
          isSplitOpen: () => this._splitOpen,
          releaseSecondaryEditor: (fromFreeAll) => {
            if (this._splitOpen && !fromFreeAll) {
              this.closeSplitView();
            }
            if (this._secondaryEditor && typeof this._secondaryEditor.destroy === 'function') {
              this._secondaryEditor.destroy();
            }
            this._secondaryEditor = null;
          },
          getAnalysis: () => this._analysis,
          clearSavedSession: () => {
            try {
              window.localStorage.removeItem(STORAGE_KEYS.SESSION);
            } catch (_) {}
          },
          onUndoLimitChange: (limit) => {
            this._undoLimit = limit;
            if (this._editor && typeof this._editor.setUndoLimit === 'function') {
              this._editor.setUndoLimit(limit);
            }
            if (this._secondaryEditor && typeof this._secondaryEditor.setUndoLimit === 'function') {
              this._secondaryEditor.setUndoLimit(limit);
            }
          },
          onOpenChange: (isOpen) => {
            if (isOpen && Cobolt.UI.DisplaySettings && Cobolt.UI.DisplaySettings.isOpen()) {
              Cobolt.UI.DisplaySettings.close();
            }
            if (isOpen && Cobolt.UI.FormatPanel && Cobolt.UI.FormatPanel.isOpen()) {
              Cobolt.UI.FormatPanel.close();
            }
          }
        });
      }

      if (Cobolt.UI.DiffModal && typeof Cobolt.UI.DiffModal.init === 'function') {
        Cobolt.UI.DiffModal.init({
          getEditor: () => this._getActiveEditor(),
          getBaseline: () => this._baselineCode,
          getFilename: () => this._filename,
          onJump: jumpTo,
          onFocusEditor: () => {
            const ed = this._getActiveEditor();
            if (ed && typeof ed.focus === 'function') {
              ed.focus();
            }
          }
        });
      }

      if (Cobolt.UI.ResultsDrawer && typeof Cobolt.UI.ResultsDrawer.init === 'function') {
        Cobolt.UI.ResultsDrawer.init({
          getEditor: () => this._getActiveEditor(),
          onJump: jumpTo,
          onRefreshMatches: () => {
            if (Cobolt.UI.Overlays && typeof Cobolt.UI.Overlays.listAllFindMatches === 'function') {
              Cobolt.UI.Overlays.listAllFindMatches();
            }
          }
        });
      }
    },

    /* ======================================================================
       Menú de Ejemplos y Nuevo Archivo
       ====================================================================== */
    _populateSamplesMenu() {
      const menu = this._els.samplesMenu;
      if (!menu) return;

      const samples = Array.isArray(Cobolt.Samples) ? Cobolt.Samples : [];
      let html = '<div class="dropdown-header">Ejemplos COBOL + Oracle</div>';

      samples.forEach((sample) => {
        html +=
          '<button type="button" class="dropdown-item" data-sample-id="' + esc(sample.id) + '">' +
            '<span class="dropdown-item-title">' + esc(sample.title) + '</span>' +
            '<span class="dropdown-item-meta">' + esc(sample.filename) + '</span>' +
            (sample.description ? '<span class="dropdown-item-desc">' + esc(sample.description) + '</span>' : '') +
          '</button>';
      });

      html +=
        '<div class="dropdown-sep"></div>' +
        '<button type="button" class="dropdown-item" data-new-template="true">' +
          '<span class="dropdown-item-title">Nuevo archivo vacío (plantilla COBOL)</span>' +
          '<span class="dropdown-item-desc">Estructura mínima IBM Enterprise COBOL en formato fijo 1–80.</span>' +
        '</button>';

      menu.innerHTML = html;

      menu.addEventListener('click', (e) => {
        const sampleBtn = e.target.closest('[data-sample-id]');
        if (sampleBtn) {
          const id = sampleBtn.getAttribute('data-sample-id');
          const found = samples.find((s) => s.id === id);
          if (found) {
            this._loadDocument(found.filename, found.code, null, false);
            Cobolt.UI.Toast.show('Cargado ejemplo ' + found.filename, 'info');
          }
          menu.hidden = true;
          return;
        }

        const newBtn = e.target.closest('[data-new-template]');
        if (newBtn) {
          this._loadDocument('NUEVOPGM.cbl', EMPTY_COBOL_TEMPLATE, null, true);
          Cobolt.UI.Toast.show('Nueva plantilla COBOL creada.', 'info');
          menu.hidden = true;
        }
      });
    },

    /* ======================================================================
       Eventos Topbar, Tabs y Statusbar
       ====================================================================== */
    _bindTopbarAndTabs() {
      if (this._els.btnTheme) {
        this._els.btnTheme.addEventListener('click', () => this._toggleTheme());
      }

      if (this._els.btnDisplay) {
        this._els.btnDisplay.addEventListener('click', () => {
          if (Cobolt.UI.FormatPanel && Cobolt.UI.FormatPanel.isOpen()) {
            Cobolt.UI.FormatPanel.close();
          }
          if (Cobolt.UI.DisplaySettings) {
            Cobolt.UI.DisplaySettings.toggle();
          }
        });
      }

      if (this._els.btnFormat) {
        this._els.btnFormat.addEventListener('click', () => {
          if (Cobolt.UI.DisplaySettings && Cobolt.UI.DisplaySettings.isOpen()) {
            Cobolt.UI.DisplaySettings.close();
          }
          if (Cobolt.UI.FormatPanel) {
            Cobolt.UI.FormatPanel.toggle();
          }
        });
      }

      const setDiffMenuOpen = (isOpen) => {
        if (!this._els.diffMenu || !this._els.btnDiff) return;
        this._els.diffMenu.hidden = !isOpen;
        this._els.btnDiff.setAttribute('aria-expanded', String(Boolean(isOpen)));
      };

      if (this._els.btnDiff && this._els.diffMenu) {
        this._els.btnDiff.addEventListener('click', (e) => {
          e.stopPropagation();
          if (this._els.samplesMenu) this._els.samplesMenu.hidden = true;
          setDiffMenuOpen(this._els.diffMenu.hidden);
        });

        this._els.diffMenu.addEventListener('click', (e) => {
          const item = e.target.closest('[data-diff-action]');
          if (!item) return;
          const action = item.getAttribute('data-diff-action');
          setDiffMenuOpen(false);
          if (Cobolt.UI.DiffModal && typeof Cobolt.UI.DiffModal.open === 'function') {
            Cobolt.UI.DiffModal.open(action === 'two-files' ? 'two-files' : 'current');
          }
        });

        document.addEventListener('click', (e) => {
          if (!this._els.diffMenu.hidden && !e.target.closest('.dropdown-wrap')) {
            setDiffMenuOpen(false);
          }
        });
      }

      if (this._els.statusSyntaxBtn) {
        this._els.statusSyntaxBtn.addEventListener('click', () => {
          if (Cobolt.UI.DisplaySettings) {
            Cobolt.UI.DisplaySettings.toggle();
          }
        });
      }

      if (this._els.btnOpen) {
        this._els.btnOpen.addEventListener('click', () => this.openLocalFile());
      }

      if (this._els.btnSave) {
        this._els.btnSave.addEventListener('click', () => this.saveCurrentFile());
      }

      if (this._els.btnSamples && this._els.samplesMenu) {
        this._els.btnSamples.addEventListener('click', (e) => {
          e.stopPropagation();
          setDiffMenuOpen(false);
          this._els.samplesMenu.hidden = !this._els.samplesMenu.hidden;
        });

        document.addEventListener('click', (e) => {
          if (!this._els.samplesMenu.hidden && !e.target.closest('.dropdown-wrap')) {
            this._els.samplesMenu.hidden = true;
          }
        });
      }

      if (this._els.btnCommand) {
        this._els.btnCommand.addEventListener('click', () => {
          if (Cobolt.UI.Overlays) Cobolt.UI.Overlays.openCommandPalette();
        });
      }

      if (this._els.btnGraph) {
        this._els.btnGraph.addEventListener('click', () => {
          if (Cobolt.UI.FlowGraph) Cobolt.UI.FlowGraph.toggle();
        });
      }

      if (this._els.btnExport) {
        this._els.btnExport.addEventListener('click', () => {
          if (Cobolt.UI.Overlays) {
            Cobolt.UI.Overlays.openExport(this._analysis, this._filename);
          }
        });
      }

      if (this._els.btnSplit) {
        this._els.btnSplit.addEventListener('click', () => {
          this.toggleSplitView();
        });
      }

      if (this._els.editorPaneSecondary) {
        this._els.editorPaneSecondary.addEventListener('click', (e) => {
          if (e.target.closest('[data-split-close]')) {
            this.closeSplitView();
            return;
          }
          if (e.target.closest('[data-split-orient]')) {
            this.toggleSplitOrientation();
            return;
          }
          const jumpBtn = e.target.closest('[data-split-jump]');
          if (jumpBtn) {
            this._jumpSecondaryToDivision(jumpBtn.getAttribute('data-split-jump'));
          }
        });
      }

      if (this._els.btnTogglePanel) {
        this._els.btnTogglePanel.addEventListener('click', () => {
          this._setPanelCollapsed(!this._panelCollapsed);
        });
      }

      if (this._els.statusDiagBtn) {
        this._els.statusDiagBtn.addEventListener('click', () => {
          this.openPanelIfCollapsed();
          this.switchTab('problems');
        });
      }

      if (this._els.statusBookmarksBtn) {
        this._els.statusBookmarksBtn.addEventListener('click', () => {
          if (Cobolt.UI.ResultsDrawer) {
            Cobolt.UI.ResultsDrawer.showBookmarks();
          }
        });
      }

      if (this._els.statusMemBtn) {
        this._els.statusMemBtn.addEventListener('click', () => {
          if (Cobolt.UI.MemoryPanel) {
            Cobolt.UI.MemoryPanel.toggle();
          }
        });
      }

      if (this._els.hiddenFileInput) {
        this._els.hiddenFileInput.addEventListener('change', (e) => {
          const file = e.target.files && e.target.files[0];
          if (file) {
            this._readFileObject(file, null);
          }
          e.target.value = '';
        });
      }

      // Pestañas del panel lateral
      document.querySelectorAll('.panel-tab[data-tab]').forEach((tabBtn) => {
        tabBtn.addEventListener('click', () => {
          const tab = tabBtn.getAttribute('data-tab');
          if (tab) this.switchTab(tab);
        });
      });
    },

    _syncTab(tabName) {
      if (!this._dirtyTabs || !this._dirtyTabs[tabName]) return;
      this._dirtyTabs[tabName] = false;
      const result = this._analysis;
      if (tabName === 'variables' && Cobolt.UI.VariablesPanel) {
        Cobolt.UI.VariablesPanel.update(result);
      } else if (tabName === 'paragraphs' && Cobolt.UI.ParagraphsPanel) {
        Cobolt.UI.ParagraphsPanel.update(result);
      } else if (tabName === 'calls' && Cobolt.UI.CallsSqlPanel) {
        Cobolt.UI.CallsSqlPanel.update(result);
      } else if (tabName === 'problems' && Cobolt.UI.ProblemsPanel) {
        Cobolt.UI.ProblemsPanel.update(result);
      }
    },

    switchTab(tabName) {
      this._activeTab = tabName;
      document.querySelectorAll('.panel-tab[data-tab]').forEach((btn) => {
        const isActive = btn.getAttribute('data-tab') === tabName;
        btn.classList.toggle('active', isActive);
        btn.setAttribute('aria-selected', String(isActive));
      });

      const panes = {
        variables: this._els.tabVariables,
        paragraphs: this._els.tabParagraphs,
        calls: this._els.tabCalls,
        problems: this._els.tabProblems
      };

      Object.keys(panes).forEach((key) => {
        const el = panes[key];
        if (!el) return;
        const active = key === tabName;
        el.hidden = !active;
        el.classList.toggle('active', active);
      });

      if (!this._panelCollapsed) {
        this._syncTab(tabName);
      }
    },

    /* ======================================================================
       Panel lateral: plegado y redimensionado persistente
       ====================================================================== */
    _initPanelState() {
      const savedWidth = parseInt(safeStorageGet(STORAGE_KEYS.PANEL_WIDTH), 10);
      if (savedWidth >= 260 && savedWidth <= 680 && this._els.inspectorPanel) {
        this._els.inspectorPanel.style.width = savedWidth + 'px';
      }
      const collapsed = safeStorageGet(STORAGE_KEYS.PANEL_COLLAPSED) === 'true';
      this._setPanelCollapsed(collapsed, true);
    },

    _setPanelCollapsed(collapsed, skipSave) {
      this._panelCollapsed = Boolean(collapsed);
      if (this._els.inspectorPanel) {
        this._els.inspectorPanel.classList.toggle('collapsed', this._panelCollapsed);
      }
      if (this._els.panelResizer) {
        this._els.panelResizer.hidden = this._panelCollapsed;
      }
      if (this._els.btnTogglePanel) {
        this._els.btnTogglePanel.setAttribute('aria-pressed', String(!this._panelCollapsed));
      }
      if (!skipSave) {
        safeStorageSet(STORAGE_KEYS.PANEL_COLLAPSED, String(this._panelCollapsed));
      }
      if (!this._panelCollapsed) {
        this._syncTab(this._activeTab);
      }
      if (Cobolt.UI.FlowGraph && Cobolt.UI.FlowGraph.getMode() === 'split') {
        requestAnimationFrame(() => Cobolt.UI.FlowGraph.fitToView());
      }
    },

    openPanelIfCollapsed() {
      if (this._panelCollapsed) {
        this._setPanelCollapsed(false);
      }
    },

    _bindPanelResizer() {
      const resizer = this._els.panelResizer;
      const panel = this._els.inspectorPanel;
      if (!resizer || !panel) return;

      let resizing = false;

      const onMove = (clientX) => {
        if (!resizing) return;
        const maxW = Math.min(680, Math.floor(window.innerWidth * 0.6));
        const newWidth = clamp(window.innerWidth - clientX, 260, Math.max(260, maxW));
        panel.style.width = newWidth + 'px';
      };

      const onEnd = () => {
        if (!resizing) return;
        resizing = false;
        resizer.classList.remove('dragging');
        document.body.classList.remove('is-resizing');
        const currentW = Math.round(panel.getBoundingClientRect().width);
        if (currentW >= 260) {
          safeStorageSet(STORAGE_KEYS.PANEL_WIDTH, String(currentW));
        }
        if (Cobolt.UI.FlowGraph && Cobolt.UI.FlowGraph.getMode() === 'split') {
          Cobolt.UI.FlowGraph.fitToView();
        }
      };

      resizer.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        resizing = true;
        resizer.classList.add('dragging');
        document.body.classList.add('is-resizing');
        if (typeof resizer.setPointerCapture === 'function') {
          try { resizer.setPointerCapture(e.pointerId); } catch (_) {}
        }
      });

      window.addEventListener('pointermove', (e) => onMove(e.clientX));
      window.addEventListener('pointerup', onEnd);
      window.addEventListener('pointercancel', onEnd);
    },

    /* ======================================================================
       Vista Dividida del Mismo Archivo (Split Editor)
       ====================================================================== */
    toggleSplitView() {
      if (this._splitOpen) {
        this.closeSplitView();
      } else {
        this.openSplitView();
      }
    },

    openSplitView() {
      const wrap = this._els.editorPanesWrap;
      const paneSec = this._els.editorPaneSecondary;
      const resizer = this._els.editorSplitResizer;
      const mountSec = this._els.editorMountSecondary;
      if (!wrap || !paneSec || !resizer || !mountSec) return;

      const currentCode = this._editor && typeof this._editor.getValue === 'function'
        ? this._editor.getValue()
        : '';

      if (!this._secondaryEditor && Cobolt.Editor && typeof Cobolt.Editor.create === 'function') {
        this._secondaryEditor = Cobolt.Editor.create(mountSec, {
          paneId: 'secondary',
          initialValue: currentCode
        });
        if (typeof this._secondaryEditor.setUndoLimit === 'function') {
          this._secondaryEditor.setUndoLimit(this._undoLimit || 40);
        }
        if (this._analysis) {
          if (typeof this._secondaryEditor.setAnalysis === 'function') {
            this._secondaryEditor.setAnalysis(this._analysis);
          }
          if (typeof this._secondaryEditor.setDiagnostics === 'function') {
            this._secondaryEditor.setDiagnostics(this._analysis.diagnostics || []);
          }
        }
      } else if (this._secondaryEditor && typeof this._secondaryEditor.syncExternalValue === 'function') {
        this._secondaryEditor.syncExternalValue(currentCode);
      }

      if (this._editor && this._secondaryEditor && typeof this._editor.getBookmarks === 'function' && typeof this._secondaryEditor.syncExternalBookmarks === 'function') {
        this._secondaryEditor.syncExternalBookmarks(this._editor.getBookmarks());
      }

      this._splitOpen = true;
      wrap.classList.add('is-split');
      wrap.classList.toggle('is-vertical', this._splitOrientation === 'vertical');
      paneSec.hidden = false;
      resizer.hidden = false;
      if (this._els.btnSplit) {
        this._els.btnSplit.setAttribute('aria-pressed', 'true');
      }

      const divs = this._findDivisionLines(currentCode);
      const priLine = (this._editor && typeof this._editor.getCursorPosition === 'function')
        ? this._editor.getCursorPosition().line
        : 1;
      const targetDiv = (divs.procLine && priLine >= divs.procLine && (divs.wsLine || divs.dataLine))
        ? 'data'
        : (divs.procLine ? 'proc' : 'data');

      requestAnimationFrame(() => {
        if (this._editor && typeof this._editor.refreshMetrics === 'function') {
          this._editor.refreshMetrics();
        }
        if (this._secondaryEditor && typeof this._secondaryEditor.refreshMetrics === 'function') {
          this._secondaryEditor.refreshMetrics();
          this._jumpSecondaryToDivision(targetDiv, true);
        }
      });
    },

    closeSplitView() {
      if (!this._splitOpen) return;
      this._flushSplitSync();
      this._splitOpen = false;
      this._activePane = 'primary';
      if (this._els.editorPanesWrap) this._els.editorPanesWrap.classList.remove('is-split');
      if (this._els.editorPaneSecondary) this._els.editorPaneSecondary.hidden = true;
      if (this._els.editorSplitResizer) this._els.editorSplitResizer.hidden = true;
      if (this._els.editorPanePrimary) {
        this._els.editorPanePrimary.style.flex = '';
        this._els.editorPanePrimary.classList.add('is-active-pane');
      }
      if (this._els.editorPaneSecondary) {
        this._els.editorPaneSecondary.classList.remove('is-active-pane');
      }
      if (this._els.btnSplit) {
        this._els.btnSplit.setAttribute('aria-pressed', 'false');
      }
      requestAnimationFrame(() => {
        if (this._editor) {
          if (typeof this._editor.refreshMetrics === 'function') this._editor.refreshMetrics();
          if (typeof this._editor.focus === 'function') this._editor.focus();
        }
      });
    },

    toggleSplitOrientation() {
      this._splitOrientation = this._splitOrientation === 'horizontal' ? 'vertical' : 'horizontal';
      if (this._els.editorPanesWrap) {
        this._els.editorPanesWrap.classList.toggle('is-vertical', this._splitOrientation === 'vertical');
      }
      if (this._els.editorSplitResizer) {
        this._els.editorSplitResizer.setAttribute(
          'aria-orientation',
          this._splitOrientation === 'vertical' ? 'vertical' : 'horizontal'
        );
      }
      if (this._els.editorPanePrimary) {
        this._els.editorPanePrimary.style.flex = '';
      }
      requestAnimationFrame(() => {
        if (this._editor && typeof this._editor.refreshMetrics === 'function') this._editor.refreshMetrics();
        if (this._secondaryEditor && typeof this._secondaryEditor.refreshMetrics === 'function') {
          this._secondaryEditor.refreshMetrics();
        }
      });
    },

    _findDivisionLines(code) {
      const lines = String(code || '').split('\n');
      let dataLine = 0;
      let wsLine = 0;
      let procLine = 0;
      for (let i = 0; i < lines.length; i++) {
        const raw = lines[i];
        if (!raw || raw.length < 8 || raw[6] === '*' || raw[6] === '/') continue;
        const body = raw.slice(7, 72).trim().toUpperCase();
        if (!dataLine && /^DATA\s+DIVISION\b/.test(body)) dataLine = i + 1;
        else if (!wsLine && /^WORKING-STORAGE\s+SECTION\b/.test(body)) wsLine = i + 1;
        else if (!procLine && /^PROCEDURE\s+DIVISION\b/.test(body)) procLine = i + 1;
      }
      return { dataLine: dataLine, wsLine: wsLine, procLine: procLine };
    },

    _jumpSecondaryToDivision(which, keepPrimaryFocus) {
      if (!this._secondaryEditor) return;
      const code = this._secondaryEditor.getValue ? this._secondaryEditor.getValue() : '';
      const divs = this._findDivisionLines(code);
      const target = which === 'proc'
        ? (divs.procLine || 1)
        : (divs.wsLine || divs.dataLine || 1);
      if (typeof this._secondaryEditor.goToLine === 'function') {
        this._secondaryEditor.goToLine(target, 8);
      }
      if (keepPrimaryFocus && this._editor && typeof this._editor.focus === 'function') {
        this._editor.focus();
      }
    },

    _bindSplitResizer() {
      const resizer = this._els.editorSplitResizer;
      const wrap = this._els.editorPanesWrap;
      const panePrimary = this._els.editorPanePrimary;
      if (!resizer || !wrap || !panePrimary) return;

      let dragging = false;

      const onMove = (e) => {
        if (!dragging) return;
        const rect = wrap.getBoundingClientRect();
        if (this._splitOrientation === 'vertical') {
          if (rect.width <= 0) return;
          const pct = clamp(((e.clientX - rect.left) / rect.width) * 100, 22, 78);
          panePrimary.style.flex = '0 0 ' + pct.toFixed(2) + '%';
        } else {
          if (rect.height <= 0) return;
          const pct = clamp(((e.clientY - rect.top) / rect.height) * 100, 22, 78);
          panePrimary.style.flex = '0 0 ' + pct.toFixed(2) + '%';
        }
      };

      const onEnd = () => {
        if (!dragging) return;
        dragging = false;
        resizer.classList.remove('dragging');
        document.body.classList.remove('is-resizing');
        if (this._editor && typeof this._editor.refreshMetrics === 'function') this._editor.refreshMetrics();
        if (this._secondaryEditor && typeof this._secondaryEditor.refreshMetrics === 'function') {
          this._secondaryEditor.refreshMetrics();
        }
      };

      resizer.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        dragging = true;
        resizer.classList.add('dragging');
        document.body.classList.add('is-resizing');
        if (typeof resizer.setPointerCapture === 'function') {
          try { resizer.setPointerCapture(e.pointerId); } catch (_) {}
        }
      });

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onEnd);
      window.addEventListener('pointercancel', onEnd);
    },

    /* ======================================================================
       Eventos del Editor y Re-análisis con Debounce
       ====================================================================== */
    _bindEditorEvents() {
      let analyzeTimer = null;
      let saveTimer = null;
      let splitSyncTimer = null;

      this._flushSplitSync = () => {
        if (!splitSyncTimer) return;
        clearTimeout(splitSyncTimer);
        splitSyncTimer = null;
        if (!this._splitOpen || !this._editor || !this._secondaryEditor) return;
        const active = this._getActiveEditor();
        const other = active === this._secondaryEditor ? this._editor : this._secondaryEditor;
        if (active && other && typeof other.syncExternalValue === 'function') {
          other.syncExternalValue(active.getValue());
        }
      };

      Cobolt.Events.on('editor:focus', (payload) => {
        const pid = (payload && payload.paneId === 'secondary') ? 'secondary' : 'primary';
        this._activePane = pid;
        if (this._els.editorPanePrimary) {
          this._els.editorPanePrimary.classList.toggle('is-active-pane', pid === 'primary');
        }
        if (this._els.editorPaneSecondary) {
          this._els.editorPaneSecondary.classList.toggle('is-active-pane', pid === 'secondary');
        }
        const ed = this._getActiveEditor();
        if (ed && typeof ed.getCursorPosition === 'function') {
          const pos = ed.getCursorPosition();
          if (this._els.statusCursor) {
            this._els.statusCursor.textContent = 'Ln ' + pos.line + ', Col ' + pos.column;
          }
          if (this._els.statusArea) {
            const area = getCobolColumnArea(pos.column);
            this._els.statusArea.textContent = area.label;
            this._els.statusArea.classList.toggle('area-overflow', Boolean(area.overflow));
          }
        }
      });

      Cobolt.Events.on('editor:change', (payload) => {
        if (this._suppressChange) return;
        const sourcePane = (payload && payload.paneId) || 'primary';
        const srcEd = sourcePane === 'secondary' && this._secondaryEditor ? this._secondaryEditor : this._editor;
        const code = typeof payload === 'string'
          ? payload
          : (payload && typeof payload.value === 'string'
              ? payload.value
              : (srcEd && typeof srcEd.getValue === 'function' ? srcEd.getValue() : ''));
        const lineCount = (payload && typeof payload.lineCount === 'number')
          ? payload.lineCount
          : (srcEd && typeof srcEd.getLineCount === 'function' ? srcEd.getLineCount() : 0);

        if (this._splitOpen) {
          const otherEd = sourcePane === 'secondary' ? this._editor : this._secondaryEditor;
          if (otherEd && typeof otherEd.syncExternalValue === 'function') {
            clearTimeout(splitSyncTimer);
            splitSyncTimer = setTimeout(() => {
              splitSyncTimer = null;
              if (this._splitOpen) {
                otherEd.syncExternalValue(code);
              }
            }, 50);
          }
        }

        this._setDirty(true);

        const delay = lineCount >= 2500 ? 600 : (lineCount >= 800 ? 400 : 280);
        clearTimeout(analyzeTimer);
        analyzeTimer = setTimeout(() => {
          this._runAnalysis(code);
          if (Cobolt.UI.FormatPanel && typeof Cobolt.UI.FormatPanel.isOpen === 'function' && Cobolt.UI.FormatPanel.isOpen()) {
            Cobolt.UI.FormatPanel.refreshCounts();
          }
        }, delay);

        clearTimeout(saveTimer);
        saveTimer = setTimeout(() => {
          this._saveSession(code);
        }, 1000);
      });

      Cobolt.Events.on('editor:cursor', (pos) => {
        if (!pos) return;
        if (pos.paneId && pos.paneId !== this._activePane) return;
        const line = pos.line || 1;
        const col = pos.column || pos.col || 1;
        if (this._els.statusCursor) {
          this._els.statusCursor.textContent = 'Ln ' + line + ', Col ' + col;
        }
        if (this._els.statusArea) {
          const areaLabel = pos.areaLabel || pos.area;
          const area = areaLabel
            ? { label: areaLabel, overflow: col > 80 }
            : getCobolColumnArea(col);
          this._els.statusArea.textContent = area.label;
          this._els.statusArea.classList.toggle('area-overflow', Boolean(area.overflow));
        }
      });

      Cobolt.Events.on('editor:gutter-diag-click', (payload) => {
        this.openPanelIfCollapsed();
        this.switchTab('problems');
        const line = payload && (payload.line || (payload.diagnostic && payload.diagnostic.line));
        if (Cobolt.UI.ProblemsPanel && line) {
          Cobolt.UI.ProblemsPanel.highlightLine(line);
        }
      });

      Cobolt.Events.on('editor:occurrences', (payload) => {
        if (payload && payload.paneId && payload.paneId !== this._activePane) return;
        const pill = this._els.statusOccPill;
        const dot = this._els.statusOccDot;
        if (!pill || !dot) return;

        if (!payload || !payload.symbol || !payload.counts || payload.counts.total === 0) {
          pill.hidden = true;
          dot.hidden = true;
          pill.innerHTML = '';
          return;
        }

        const c = payload.counts;
        const parts = [];
        if (c.d > 0) parts.push('<span class="occ-cnt-d">' + c.d + 'D</span>');
        if (c.r > 0) parts.push('<span class="occ-cnt-r">' + c.r + 'R</span>');
        if (c.w + c.rw > 0) parts.push('<span class="occ-cnt-w">' + (c.w + c.rw) + 'W</span>');

        pill.innerHTML =
          '<strong>' + esc(payload.symbol.name) + '</strong>' +
          (parts.length ? '<span>' + parts.join(' · ') + '</span>' : '');
        pill.title = 'Ocurrencias de ' + payload.symbol.name + ' (F4 para renombrar)';
        pill.hidden = false;
        dot.hidden = false;
      });

      Cobolt.Events.on('editor:request-rename', (payload) => {
        const sym = payload && payload.symbol;
        this._openRenameSymbol(sym);
      });

      Cobolt.Events.on('editor:request-autocomplete', () => {
        if (Cobolt.Autocomplete && typeof Cobolt.Autocomplete.open === 'function') {
          Cobolt.Autocomplete.open(this._getActiveEditor(), this._analysis);
        }
      });

      Cobolt.Events.on('editor:contextmenu', (payload) => {
        if (Cobolt.UI.Overlays && typeof Cobolt.UI.Overlays.openContextMenu === 'function') {
          Cobolt.UI.Overlays.openContextMenu(payload);
        }
      });

      Cobolt.Events.on('editor:column-selection', (rect) => {
        const pill = this._els.statusColmodePill;
        const dot = this._els.statusColmodeDot;
        if (!pill || !dot) return;
        if (!rect) {
          pill.hidden = true;
          dot.hidden = true;
          pill.textContent = '';
          return;
        }
        const endColLabel = rect.colCount > 0 ? (rect.endCol - 1) : rect.startCol;
        pill.textContent = 'COL ' + rect.lineCount + 'L × ' + rect.colCount + 'C (' + rect.startCol + '–' + endColLabel + ')';
        pill.title = 'Modo selección por columnas activo (Esc para salir)';
        pill.hidden = false;
        dot.hidden = false;
      });

      Cobolt.Events.on('editor:bookmarks-change', (payload) => {
        const sourcePane = (payload && payload.paneId) || 'primary';
        const lines = payload && Array.isArray(payload.lines) ? payload.lines : [];
        if (this._secondaryEditor) {
          const otherEd = sourcePane === 'secondary' ? this._editor : this._secondaryEditor;
          if (otherEd && typeof otherEd.syncExternalBookmarks === 'function') {
            otherEd.syncExternalBookmarks(lines);
          }
        }
        const btn = this._els.statusBookmarksBtn;
        const dot = this._els.statusBmDot;
        const cnt = this._els.countBookmarks;
        const total = lines.length;
        if (btn && dot && cnt) {
          cnt.textContent = String(total);
          btn.hidden = total === 0;
          dot.hidden = total === 0;
        }
        if (Cobolt.UI.ResultsDrawer && typeof Cobolt.UI.ResultsDrawer.refreshBookmarks === 'function') {
          Cobolt.UI.ResultsDrawer.refreshBookmarks();
        }
      });
    },

    _openRenameSymbol(sym) {
      if (sym && sym.name && Cobolt.UI.Overlays && typeof Cobolt.UI.Overlays.openRename === 'function') {
        Cobolt.UI.Overlays.openRename(sym);
      } else {
        Cobolt.UI.Toast.show('Sitúa el cursor sobre una variable o párrafo declarado para renombrar.', 'info');
      }
    },

    /* ======================================================================
       Carga de Sesión, Análisis y Actualización de Estado
       ====================================================================== */
    _restoreSessionOrSample() {
      const rawSession = safeStorageGet(STORAGE_KEYS.SESSION);
      if (rawSession) {
        try {
          const parsed = JSON.parse(rawSession);
          if (parsed && typeof parsed.code === 'string' && parsed.code.length > 0) {
            this._loadDocument(parsed.filename || 'SESION.cbl', parsed.code, null, false);
            return;
          }
        } catch (_) {
          // Sesión corrupta, continuar al ejemplo por defecto
        }
      }

      const defaultSample = (Array.isArray(Cobolt.Samples) && Cobolt.Samples[0]) || {
        filename: 'NUEVOPGM.cbl',
        code: EMPTY_COBOL_TEMPLATE
      };
      this._loadDocument(defaultSample.filename, defaultSample.code, null, false);
    },

    _loadDocument(filename, code, fileHandle, isDirty) {
      this._filename = filename || 'SIN-TITULO.cbl';
      this._fileHandle = fileHandle || null;
      this._baselineCode = String(code == null ? '' : code).replace(/\r\n?/g, '\n');
      this._setDirty(Boolean(isDirty));

      if (this._els.fileName) {
        this._els.fileName.textContent = this._filename;
        this._els.fileName.title = this._filename;
      }
      document.title = this._filename + ' — Cobolt';

      if (this._editor && typeof this._editor.setValue === 'function') {
        this._suppressChange = true;
        try {
          this._editor.setValue(code || '', { silent: true });
          if (this._secondaryEditor && typeof this._secondaryEditor.setValue === 'function') {
            this._secondaryEditor.setValue(code || '', { silent: true });
          }
        } finally {
          this._suppressChange = false;
        }
      }

      if (Cobolt.UI.Overlays && typeof Cobolt.UI.Overlays.resetFindSelectionBounds === 'function') {
        Cobolt.UI.Overlays.resetFindSelectionBounds();
      }
      this._runAnalysis(code || '');
      this._saveSession(code || '');
    },

    _setDirty(dirty) {
      this._dirty = Boolean(dirty);
      if (this._els.dirtyDot) {
        this._els.dirtyDot.hidden = !this._dirty;
      }
    },

    _saveSession(code) {
      if (typeof code === 'string' && code.length > 1000000) return;
      safeStorageSet(STORAGE_KEYS.SESSION, JSON.stringify({
        filename: this._filename,
        code: code
      }));
    },

    _runAnalysis(code) {
      let result = null;
      if (Cobolt.Analyzer && typeof Cobolt.Analyzer.analyze === 'function') {
        try {
          result = Cobolt.Analyzer.analyze(code || '');
        } catch (err) {
          console.error('[Cobolt.App] Error al analizar el código:', err);
        }
      }
      this._analysis = result;

      // Sincronizar con los editores
      [this._editor, this._secondaryEditor].forEach((ed) => {
        if (!ed) return;
        if (typeof ed.setAnalysis === 'function') {
          ed.setAnalysis(result);
        }
        if (typeof ed.setDiagnostics === 'function') {
          ed.setDiagnostics((result && result.diagnostics) || []);
        }
      });

      // Actualizar cabecera y barra de estado
      const lineCount = result && typeof result.lineCount === 'number'
        ? result.lineCount
        : (code ? code.split(/\r\n|\r|\n/).length : 0);

      if (this._els.statusLines) {
        this._els.statusLines.textContent = Cobolt.Utils.formatNumber(lineCount) + ' líneas';
      }
      if (this._els.programBadge) {
        this._els.programBadge.textContent = (result && result.programId) ? result.programId : '';
      }

      const summary = (result && result.summary) || {};
      const diagnostics = (result && Array.isArray(result.diagnostics)) ? result.diagnostics : [];
      const errCount = typeof summary.errors === 'number'
        ? summary.errors
        : diagnostics.filter((d) => String(d.severity).toLowerCase() === 'error').length;
      const warnCount = typeof summary.warnings === 'number'
        ? summary.warnings
        : diagnostics.filter((d) => String(d.severity).toLowerCase() === 'warning').length;
      const infoCount = typeof summary.infos === 'number'
        ? summary.infos
        : diagnostics.filter((d) => String(d.severity).toLowerCase() === 'info').length;

      if (this._els.countErrors) this._els.countErrors.textContent = String(errCount);
      if (this._els.countWarnings) this._els.countWarnings.textContent = String(warnCount);
      if (this._els.countInfos) this._els.countInfos.textContent = String(infoCount);

      const totalVars = typeof summary.totalVariables === 'number'
        ? summary.totalVariables
        : ((result && Array.isArray(result.variables)) ? result.variables.filter((v) => !v.isFiller).length : 0);
      const totalParas = (result && Array.isArray(result.paragraphs)) ? result.paragraphs.length : 0;
      const totalCallsSql =
        ((result && Array.isArray(result.calls)) ? result.calls.length : 0) +
        ((result && Array.isArray(result.sqlBlocks)) ? result.sqlBlocks.length : 0) +
        ((result && Array.isArray(result.copies)) ? result.copies.length : 0) +
        ((result && Array.isArray(result.files)) ? result.files.length : 0);
      const totalProblems = diagnostics.length;

      if (this._els.badgeVariables) this._els.badgeVariables.textContent = String(totalVars);
      if (this._els.badgeParagraphs) this._els.badgeParagraphs.textContent = String(totalParas);
      if (this._els.badgeCalls) this._els.badgeCalls.textContent = String(totalCallsSql);
      if (this._els.badgeProblems) this._els.badgeProblems.textContent = String(totalProblems);

      // Actualizar paneles (lazy por pestaña), grafo y overlays
      this._dirtyTabs = { variables: true, paragraphs: true, calls: true, problems: true };
      if (!this._panelCollapsed) {
        this._syncTab(this._activeTab);
      }
      if (Cobolt.UI.FlowGraph) Cobolt.UI.FlowGraph.update(result);
      if (Cobolt.UI.Overlays) Cobolt.UI.Overlays.setContext(result, this._filename);
    },

    /* ======================================================================
       Abrir y Guardar Archivos Locales + Drag & Drop
       ====================================================================== */
    async openLocalFile() {
      if (typeof window.showOpenFilePicker === 'function') {
        try {
          const [handle] = await window.showOpenFilePicker({
            multiple: false,
            types: [
              {
                description: 'Código COBOL / Pro*COBOL',
                accept: {
                  'text/plain': ['.cbl', '.cob', '.pco', '.cpy', '.sqb', '.txt']
                }
              }
            ]
          });
          if (!handle) return;
          const file = await handle.getFile();
          this._readFileObject(file, handle);
          return;
        } catch (err) {
          if (err && err.name === 'AbortError') return;
          // Si falla por seguridad/contexto, usar input oculto
        }
      }

      if (this._els.hiddenFileInput) {
        this._els.hiddenFileInput.click();
      }
    },

    _readFileObject(file, handle) {
      if (!file) return;
      Cobolt.Utils.readTextFileSafe(file, { normalizeEol: false, fallbackName: 'SIN-TITULO.cbl' })
        .then((loaded) => {
          this._loadDocument(loaded.name, loaded.text, handle || null, false);
          const isCobolExt = /\.(?:pco|cbl|cob|cpy|sqb|txt)$/i.test(loaded.name || '');
          if (isCobolExt) {
            Cobolt.UI.Toast.show('Archivo abierto: ' + loaded.name, 'success');
          } else {
            Cobolt.UI.Toast.show(
              'Archivo abierto: ' + loaded.name + ' (extensión no COBOL; el análisis puede mostrar avisos)',
              'info'
            );
          }
        })
        .catch((err) => {
          Cobolt.UI.Toast.show((err && err.message) || 'No se pudo leer el archivo seleccionado.', 'error');
        });
    },

    async saveCurrentFile() {
      if (typeof this._flushSplitSync === 'function') {
        this._flushSplitSync();
      }
      const ed = this._getActiveEditor() || this._editor;
      const code = ed && typeof ed.getValue === 'function'
        ? ed.getValue()
        : '';

      // 1. Si tenemos FileSystemFileHandle activo, escribir directamente
      if (this._fileHandle && typeof this._fileHandle.createWritable === 'function') {
        try {
          const writable = await this._fileHandle.createWritable();
          await writable.write(code);
          await writable.close();
          this._baselineCode = code;
          this._setDirty(false);
          this._saveSession(code);
          Cobolt.UI.Toast.show('Guardado en ' + this._filename, 'success');
          return;
        } catch (err) {
          if (err && err.name === 'AbortError') return;
        }
      }

      // 2. Si el navegador soporta showSaveFilePicker
      if (typeof window.showSaveFilePicker === 'function') {
        try {
          const handle = await window.showSaveFilePicker({
            suggestedName: this._filename || 'PROGRAMA.cbl',
            types: [
              {
                description: 'Código COBOL / Pro*COBOL',
                accept: {
                  'text/plain': ['.cbl', '.cob', '.pco', '.cpy', '.txt']
                }
              }
            ]
          });
          if (!handle) return;
          const writable = await handle.createWritable();
          await writable.write(code);
          await writable.close();
          this._fileHandle = handle;
          if (handle.name) {
            this._filename = handle.name;
            if (this._els.fileName) this._els.fileName.textContent = this._filename;
            document.title = this._filename + ' — Cobolt';
          }
          this._baselineCode = code;
          this._setDirty(false);
          this._saveSession(code);
          Cobolt.UI.Toast.show('Archivo guardado: ' + this._filename, 'success');
          return;
        } catch (err) {
          if (err && err.name === 'AbortError') return;
        }
      }

      // 3. Fallback universal: descarga directa
      Cobolt.Utils.downloadText(this._filename || 'PROGRAMA.cbl', code, 'text/plain;charset=utf-8');
      this._baselineCode = code;
      this._setDirty(false);
      this._saveSession(code);
      Cobolt.UI.Toast.show('Descargado ' + this._filename, 'success');
    },

    _bindDragAndDrop() {
      const overlay = this._els.dropOverlay;
      if (!overlay) return;

      const hasFiles = (e) => {
        const types = e.dataTransfer && e.dataTransfer.types;
        return types && (Array.from(types).includes('Files'));
      };

      const isDiffModalOpen = () => Boolean(
        Cobolt.UI.DiffModal && typeof Cobolt.UI.DiffModal.isOpen === 'function' && Cobolt.UI.DiffModal.isOpen()
      );

      const hideOverlay = () => {
        this._dragCounter = 0;
        overlay.hidden = true;
      };

      window.addEventListener('dragenter', (e) => {
        if (isDiffModalOpen()) {
          hideOverlay();
          return;
        }
        if (!hasFiles(e)) return;
        e.preventDefault();
        this._dragCounter++;
        overlay.hidden = false;
      });

      window.addEventListener('dragover', (e) => {
        if (isDiffModalOpen()) return;
        if (!hasFiles(e)) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      });

      window.addEventListener('dragleave', (e) => {
        if (isDiffModalOpen()) {
          hideOverlay();
          return;
        }
        if (!hasFiles(e)) return;
        if (!e.relatedTarget) {
          hideOverlay();
          return;
        }
        this._dragCounter = Math.max(0, this._dragCounter - 1);
        if (this._dragCounter === 0) {
          overlay.hidden = true;
        }
      });

      window.addEventListener('drop', (e) => {
        if (isDiffModalOpen()) {
          hideOverlay();
          return;
        }
        e.preventDefault();
        hideOverlay();
        const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
        if (file) {
          this._readFileObject(file, null);
        }
      });

      window.addEventListener('dragend', hideOverlay);
      window.addEventListener('blur', hideOverlay);
      overlay.addEventListener('click', hideOverlay);
    },

    /* ======================================================================
       Atajos de Teclado Globales
       ====================================================================== */
    _bindKeyboardShortcuts() {
      window.addEventListener('keydown', (e) => {
        const mod = e.ctrlKey || e.metaKey;
        const key = (e.key || '').toLowerCase();

        if (mod && key === 's') {
          e.preventDefault();
          this.saveCurrentFile();
          return;
        }

        if (mod && key === 'f') {
          e.preventDefault();
          if (Cobolt.UI.Overlays) Cobolt.UI.Overlays.openFind(false);
          return;
        }

        if (mod && key === 'h') {
          e.preventDefault();
          if (Cobolt.UI.Overlays) Cobolt.UI.Overlays.openFind(true);
          return;
        }

        if (mod && key === 'g') {
          e.preventDefault();
          if (Cobolt.UI.Overlays) {
            const ed = this._getActiveEditor();
            const lineCount = (this._analysis && this._analysis.lineCount) || 1;
            const curPos = ed && typeof ed.getCursorPosition === 'function'
              ? ed.getCursorPosition()
              : { line: 1 };
            Cobolt.UI.Overlays.openGoTo(lineCount, curPos && curPos.line ? curPos.line : 1);
          }
          return;
        }

        if (mod && key === 'k') {
          e.preventDefault();
          if (Cobolt.UI.Overlays) Cobolt.UI.Overlays.openCommandPalette();
          return;
        }

        if (mod && !e.altKey && (e.key === ',' || e.code === 'Comma')) {
          e.preventDefault();
          if (Cobolt.UI.DisplaySettings) Cobolt.UI.DisplaySettings.toggle();
          return;
        }

        if (e.key === 'F2' && !e.altKey) {
          if (e.defaultPrevented) return;
          const ed = this._getActiveEditor();
          if (mod) {
            if (!e.shiftKey) {
              e.preventDefault();
              if (ed && typeof ed.toggleBookmark === 'function') {
                const res = ed.toggleBookmark();
                Cobolt.UI.Toast.show(
                  res.added ? ('Marcador añadido en línea ' + res.line) : ('Marcador quitado de línea ' + res.line),
                  'info'
                );
              }
            }
            return;
          }
          e.preventDefault();
          if (ed && typeof ed.stepBookmark === 'function') {
            const res = ed.stepBookmark(e.shiftKey ? -1 : 1);
            if (!res.found) Cobolt.UI.Toast.show('No hay marcadores en el archivo (Ctrl+F2 para añadir).', 'info');
          }
          return;
        }

        if (mod && !e.altKey && (e.key === '\\' || e.code === 'Backslash')) {
          e.preventDefault();
          this.toggleSplitView();
          return;
        }

        if (mod && !e.altKey && !e.shiftKey && key === 'm') {
          if (e.defaultPrevented) return;
          e.preventDefault();
          const ed = this._getActiveEditor();
          if (ed && typeof ed.jumpToMatchingBlock === 'function') {
            const res = ed.jumpToMatchingBlock();
            if (!res.found) {
              Cobolt.UI.Toast.show(
                res.unmatched
                  ? 'Bloque o paréntesis sin cierre emparejado.'
                  : 'Sitúa el cursor sobre IF/END-IF, EVALUATE, PERFORM, EXEC SQL o ( ).',
                'info'
              );
            }
          }
          return;
        }

        if (e.key === 'F4' && !mod && !e.altKey && !e.shiftKey) {
          if (e.defaultPrevented) return;
          e.preventDefault();
          const ed = this._getActiveEditor();
          const sym = ed && typeof ed.getSymbolAtCursor === 'function'
            ? ed.getSymbolAtCursor()
            : null;
          this._openRenameSymbol(sym);
          return;
        }

        if (e.key === 'F3' && !mod && !e.altKey) {
          if (e.defaultPrevented) return;
          e.preventDefault();
          const overlays = Cobolt.UI.Overlays;
          if (overlays && typeof overlays.hasBlockingModalOpen === 'function' && overlays.hasBlockingModalOpen()) {
            return;
          }
          const delta = e.shiftKey ? -1 : 1;
          if (overlays && typeof overlays.stepFindFromShortcut === 'function' && overlays.stepFindFromShortcut(delta)) {
            return;
          }
          const ed = this._getActiveEditor();
          if (ed && typeof ed.jumpToNextOccurrence === 'function') {
            const res = ed.jumpToNextOccurrence(delta);
            if (!res || !res.found) {
              Cobolt.UI.Toast.show('Sitúa el cursor sobre una variable o palabra, o usa Buscar (Ctrl+F).', 'info');
            }
          }
          return;
        }

        if (mod && (e.key === '/' || e.code === 'Slash' || e.code === 'NumpadDivide')) {
          if (e.defaultPrevented) return;
          // Evitar interferir con inputs de búsqueda/modales
          const activeTag = document.activeElement && document.activeElement.tagName;
          const insideOverlay = document.activeElement && (
            document.activeElement.closest('#find-overlay') ||
            document.activeElement.closest('.modal-backdrop')
          );
          if (!insideOverlay && activeTag !== 'INPUT') {
            e.preventDefault();
            const ed = this._getActiveEditor();
            if (ed && typeof ed.toggleComment === 'function') {
              ed.toggleComment();
            }
          }
          return;
        }

        if (e.key === 'Escape') {
          if (this._els.dropOverlay && !this._els.dropOverlay.hidden) {
            this._dragCounter = 0;
            this._els.dropOverlay.hidden = true;
            return;
          }
          if (this._els.diffMenu && !this._els.diffMenu.hidden) {
            this._els.diffMenu.hidden = true;
            if (this._els.btnDiff) this._els.btnDiff.setAttribute('aria-expanded', 'false');
            return;
          }
          if (this._els.samplesMenu && !this._els.samplesMenu.hidden) {
            this._els.samplesMenu.hidden = true;
            return;
          }
          if (Cobolt.UI.DisplaySettings && Cobolt.UI.DisplaySettings.isOpen()) {
            Cobolt.UI.DisplaySettings.close();
            return;
          }
          if (Cobolt.UI.FormatPanel && Cobolt.UI.FormatPanel.isOpen()) {
            Cobolt.UI.FormatPanel.close();
            return;
          }
          if (Cobolt.UI.MemoryPanel && Cobolt.UI.MemoryPanel.isOpen()) {
            Cobolt.UI.MemoryPanel.close();
            return;
          }
          if (Cobolt.Autocomplete && Cobolt.Autocomplete.isOpen()) {
            Cobolt.Autocomplete.close();
            return;
          }
          if (Cobolt.UI.DiffModal && typeof Cobolt.UI.DiffModal.isOpen === 'function' && Cobolt.UI.DiffModal.isOpen()) {
            Cobolt.UI.DiffModal.close();
            return;
          }
          if (Cobolt.UI.Overlays && Cobolt.UI.Overlays.closeTopmost()) {
            return;
          }
          if (Cobolt.UI.FlowGraph && Cobolt.UI.FlowGraph.getMode() === 'modal') {
            Cobolt.UI.FlowGraph.close();
            return;
          }
          if (Cobolt.UI.ResultsDrawer && Cobolt.UI.ResultsDrawer.isOpen()) {
            Cobolt.UI.ResultsDrawer.close();
          }
        }
      });
    },

    /* ======================================================================
       Service Worker (solo HTTP / HTTPS, nunca en file://)
       ====================================================================== */
    _registerServiceWorker() {
      if (window.__COBOLT_STANDALONE__) return;
      const isHttp = window.location.protocol === 'http:' || window.location.protocol === 'https:';
      if (!isHttp || !('serviceWorker' in navigator)) return;

      window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').catch(() => {
          // Registro silencioso en caso de entorno sin SW
        });
      });
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      Cobolt.App.init();
    });
  } else {
    Cobolt.App.init();
  }
})(window.Cobolt);
