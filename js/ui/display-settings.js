/**
 * Cobolt — Configuración de Visualización (Temas, COBOL 3270, Tipografía y Guías)
 * Script clásico conectado a window.Cobolt.UI.DisplaySettings.
 * Aplica cambios en vivo sobre CSS custom properties, atributos de <html> y clases cobolt-*.
 */
(function (Cobolt) {
  'use strict';

  Cobolt.UI = Cobolt.UI || {};

  const esc = Cobolt.Utils.escapeHtml;
  const clamp = Cobolt.Utils.clamp;

  const STORAGE_KEY = 'cobolt.display';
  const THEME_STORAGE_KEY = 'cobolt.theme';

  const SYNTAX_PRESETS = [
    {
      id: 'default',
      name: 'Cobolt (Estándar)',
      shortName: 'Estándar',
      desc: 'Paleta moderna adaptada al tema oscuro o claro',
      swatchBg: '#0d1117',
      swatchTokens: [
        { color: '#93c5fd', text: 'MOVE' },
        { color: '#86efac', text: "'OK'" },
        { color: '#64748b', text: '*' }
      ]
    },
    {
      id: '3270',
      name: 'COBOL 3270 (ISPF)',
      shortName: 'COBOL 3270',
      desc: 'IBM ISPF HILITE: rojo, verde, amarillo, turquesa y blanco',
      swatchBg: '#000000',
      swatchTokens: [
        { color: '#ff4d4d', text: 'MOVE' },
        { color: '#33ff33', text: 'WS' },
        { color: '#ffff4d', text: '=' },
        { color: '#00e5ff', text: '*' }
      ]
    },
    {
      id: '3270-green',
      name: '3270 Verde Fósforo',
      shortName: '3270 Verde',
      desc: 'Terminal IBM 3278 monocromo en fósforo verde',
      swatchBg: '#020802',
      swatchTokens: [
        { color: '#88ff99', text: 'MOVE' },
        { color: '#33ff55', text: 'WS' },
        { color: '#1f8a36', text: '*' }
      ]
    },
    {
      id: '3270-amber',
      name: '3270 Ámbar',
      shortName: '3270 Ámbar',
      desc: 'Terminal CRT clásico en fósforo ámbar',
      swatchBg: '#0a0600',
      swatchTokens: [
        { color: '#ffd54f', text: 'MOVE' },
        { color: '#ffb000', text: 'WS' },
        { color: '#9e6b14', text: '*' }
      ]
    },
    {
      id: 'high-contrast',
      name: 'Alto Contraste',
      shortName: 'Alto Contraste',
      desc: 'Máxima legibilidad en tema oscuro o claro',
      swatchBg: '#000000',
      swatchTokens: [
        { color: '#66b3ff', text: 'MOVE' },
        { color: '#ffffff', text: 'WS' },
        { color: '#80ff9f', text: "'OK'" }
      ]
    }
  ];

  const FONT_FAMILIES = [
    {
      id: 'cascadia',
      name: 'Cascadia Mono',
      css: '"Cascadia Mono", Consolas, "JetBrains Mono", "Liberation Mono", Menlo, monospace'
    },
    {
      id: 'consolas',
      name: 'Consolas',
      css: 'Consolas, "Cascadia Mono", "Liberation Mono", Menlo, monospace'
    },
    {
      id: 'courier',
      name: 'Courier New',
      css: '"Courier New", Courier, monospace'
    },
    {
      id: 'system',
      name: 'Sistema (Mono)',
      css: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace'
    }
  ];

  const LINE_DENSITIES = [
    { id: 'compact', label: 'Compacto', ratio: 1.35 },
    { id: 'normal', label: 'Normal', ratio: 1.5 },
    { id: 'relaxed', label: 'Amplio', ratio: 1.7 }
  ];

  const EDITOR_TOGGLES = [
    {
      key: 'showActiveLine',
      title: 'Resaltar línea actual',
      hint: 'Marca la línea donde está el cursor'
    },
    {
      key: 'showOccurrences',
      title: 'Resaltar ocurrencias en vivo (R / W)',
      hint: 'Marca lecturas, escrituras y definición bajo el cursor'
    },
    {
      key: 'highlightWord',
      title: 'Resaltar palabra bajo el cursor',
      hint: 'Marca todas las apariciones de verbos, literales o palabras sueltas'
    },
    {
      key: 'showWhitespace',
      title: 'Mostrar espacios (puntos tenues)',
      hint: 'Ayuda a detectar espacios sobrantes antes de la columna 72'
    },
    {
      key: 'showTrailing',
      title: 'Resaltar espacios al final de línea',
      hint: 'Marca los espacios finales sobrantes de cada línea'
    }
  ];

  const COLUMN_TOGGLES = [
    {
      key: 'showRuler',
      title: 'Regla superior de columnas (1-80)',
      hint: 'Muestra zonas SEQ, *, A, B, ID y columna activa'
    },
    {
      key: 'showGuides',
      title: 'Guías verticales (7, 8, 12, 72, 80)',
      hint: 'Líneas sutiles de formato fijo IBM'
    },
    {
      key: 'showZones',
      title: 'Sombreado de áreas (SEQ / * / ID)',
      hint: 'Fondo tenue en columnas 1-6, 7 y 73-80'
    },
    {
      key: 'dimMargins',
      title: 'Atenuar márgenes (1-6 y 73-80)',
      hint: 'Reduce opacidad de secuencia e identificación'
    }
  ];

  const UI_TOGGLES = [
    {
      key: 'showLineDiags',
      title: 'Fondo en líneas con avisos',
      hint: 'Tintado suave según severidad del problema'
    },
    {
      key: 'showGutterDots',
      title: 'Puntos de problemas en el margen',
      hint: 'Indicadores de error/aviso junto al número de línea'
    },
    {
      key: 'dimComments',
      title: 'Atenuar comentarios',
      hint: 'Líneas con * o / en columna 7 menos llamativas'
    },
    {
      key: 'showStatusBar',
      title: 'Barra de estado inferior',
      hint: 'Posición del cursor, área, líneas y problemas'
    }
  ];

  const DEFAULT_SETTINGS = {
    theme: 'dark',
    syntax: 'default',
    fontFamily: 'cascadia',
    fontSize: 14,
    lineDensity: 'normal',
    showRuler: true,
    showGuides: true,
    showZones: true,
    showActiveLine: true,
    showOccurrences: true,
    showLineDiags: true,
    dimMargins: false,
    dimComments: false,
    showGutterDots: true,
    showStatusBar: true,
    highlightWord: true,
    showWhitespace: false,
    showTrailing: false
  };

  function safeGet(key) {
    try {
      return window.localStorage.getItem(key);
    } catch (_) {
      return null;
    }
  }

  function safeSet(key, val) {
    try {
      window.localStorage.setItem(key, val);
    } catch (_) {
      // Ignorar modo privado o cuota llena
    }
  }

  function findById(list, id) {
    for (let i = 0; i < list.length; i++) {
      if (list[i].id === id) return list[i];
    }
    return list[0];
  }

  function sanitizeSettings(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const validSyntaxes = new Set(SYNTAX_PRESETS.map((p) => p.id));
    const validFonts = new Set(FONT_FAMILIES.map((f) => f.id));
    const validDensities = new Set(LINE_DENSITIES.map((d) => d.id));

    const savedLegacyTheme = safeGet(THEME_STORAGE_KEY);
    const rawTheme = src.theme || savedLegacyTheme || DEFAULT_SETTINGS.theme;
    const theme = rawTheme === 'light' ? 'light' : 'dark';

    const syntax = validSyntaxes.has(src.syntax) ? src.syntax : DEFAULT_SETTINGS.syntax;
    const fontFamily = validFonts.has(src.fontFamily) ? src.fontFamily : DEFAULT_SETTINGS.fontFamily;
    const fontSize = clamp(Math.round(Number(src.fontSize) || DEFAULT_SETTINGS.fontSize), 12, 18);
    const lineDensity = validDensities.has(src.lineDensity) ? src.lineDensity : DEFAULT_SETTINGS.lineDensity;

    return {
      theme: theme,
      syntax: syntax,
      fontFamily: fontFamily,
      fontSize: fontSize,
      lineDensity: lineDensity,
      showRuler: typeof src.showRuler === 'boolean' ? src.showRuler : DEFAULT_SETTINGS.showRuler,
      showGuides: typeof src.showGuides === 'boolean' ? src.showGuides : DEFAULT_SETTINGS.showGuides,
      showZones: typeof src.showZones === 'boolean' ? src.showZones : DEFAULT_SETTINGS.showZones,
      showActiveLine: typeof src.showActiveLine === 'boolean' ? src.showActiveLine : DEFAULT_SETTINGS.showActiveLine,
      showOccurrences: typeof src.showOccurrences === 'boolean' ? src.showOccurrences : DEFAULT_SETTINGS.showOccurrences,
      showLineDiags: typeof src.showLineDiags === 'boolean' ? src.showLineDiags : DEFAULT_SETTINGS.showLineDiags,
      dimMargins: typeof src.dimMargins === 'boolean' ? src.dimMargins : DEFAULT_SETTINGS.dimMargins,
      dimComments: typeof src.dimComments === 'boolean' ? src.dimComments : DEFAULT_SETTINGS.dimComments,
      showGutterDots: typeof src.showGutterDots === 'boolean' ? src.showGutterDots : DEFAULT_SETTINGS.showGutterDots,
      showStatusBar: typeof src.showStatusBar === 'boolean' ? src.showStatusBar : DEFAULT_SETTINGS.showStatusBar,
      highlightWord: typeof src.highlightWord === 'boolean' ? src.highlightWord : DEFAULT_SETTINGS.highlightWord,
      showWhitespace: typeof src.showWhitespace === 'boolean' ? src.showWhitespace : DEFAULT_SETTINGS.showWhitespace,
      showTrailing: typeof src.showTrailing === 'boolean' ? src.showTrailing : DEFAULT_SETTINGS.showTrailing
    };
  }

  Cobolt.UI.DisplaySettings = {
    _panelEl: null,
    _callbacks: {},
    _settings: Object.assign({}, DEFAULT_SETTINGS),
    _open: false,
    _bound: false,
    _rendered: false,
    _tab: 'look',

    init(options) {
      const opts = options || {};
      this._callbacks = opts;
      this._panelEl = opts.panelEl || document.getElementById('display-panel');

      let parsed = null;
      const rawJson = safeGet(STORAGE_KEY);
      if (rawJson) {
        try {
          parsed = JSON.parse(rawJson);
        } catch (_) {
          parsed = null;
        }
      }

      this._settings = sanitizeSettings(parsed);
      this._applyToDom();
      this._bindEvents();
      return this.getSettings();
    },

    getSettings() {
      return Object.assign({}, this._settings);
    },

    getSyntaxPreset() {
      return findById(SYNTAX_PRESETS, this._settings.syntax);
    },

    getSyntaxLabel() {
      return this.getSyntaxPreset().shortName;
    },

    isOpen() {
      return this._open;
    },

    open() {
      if (!this._panelEl) return;
      this._open = true;
      this._ensureRendered();
      this._syncControls();
      this._panelEl.hidden = false;
      this._notifyChange();
    },

    close() {
      if (!this._panelEl || !this._open) return;
      this._open = false;
      this._panelEl.hidden = true;
      this._notifyChange();
    },

    toggle() {
      if (this._open) {
        this.close();
      } else {
        this.open();
      }
    },

    setTheme(theme) {
      this.update({ theme: theme === 'light' ? 'light' : 'dark' });
    },

    update(partial) {
      if (!partial || typeof partial !== 'object') return;
      const prev = this._settings;
      const next = sanitizeSettings(Object.assign({}, prev, partial));
      this._commitChange(prev, next);
    },

    reset() {
      const prev = this._settings;
      const next = Object.assign({}, DEFAULT_SETTINGS);
      this._commitChange(prev, next);
      if (Cobolt.UI.Toast) {
        Cobolt.UI.Toast.show('Visualización restablecida a valores predeterminados.', 'info');
      }
    },

    _commitChange(prev, next) {
      const themeChanged = prev.theme !== next.theme;
      const geometryChanged =
        prev.fontSize !== next.fontSize ||
        prev.lineDensity !== next.lineDensity ||
        prev.fontFamily !== next.fontFamily ||
        prev.showRuler !== next.showRuler ||
        prev.showStatusBar !== next.showStatusBar ||
        prev.showWhitespace !== next.showWhitespace ||
        prev.showTrailing !== next.showTrailing ||
        prev.highlightWord !== next.highlightWord;

      this._settings = next;
      this._persist();
      this._applyToDom();

      if (themeChanged && typeof this._callbacks.onThemeChange === 'function') {
        this._callbacks.onThemeChange(next.theme);
      }

      if (geometryChanged && typeof this._callbacks.onGeometryChange === 'function') {
        this._callbacks.onGeometryChange(next);
        window.requestAnimationFrame(() => {
          if (typeof this._callbacks.onGeometryChange === 'function') {
            this._callbacks.onGeometryChange(this._settings);
          }
        });
      }

      if (this._open) {
        this._ensureRendered();
        this._syncControls();
      }
      this._notifyChange();
    },

    _persist() {
      safeSet(STORAGE_KEY, JSON.stringify(this._settings));
      safeSet(THEME_STORAGE_KEY, this._settings.theme);
    },

    _applyToDom() {
      const s = this._settings;
      const root = document.documentElement;

      root.setAttribute('data-theme', s.theme);
      root.setAttribute('data-syntax', s.syntax);

      const fontObj = findById(FONT_FAMILIES, s.fontFamily);
      const densityObj = findById(LINE_DENSITIES, s.lineDensity);
      const lineHeightPx = Math.round(s.fontSize * densityObj.ratio);

      root.style.setProperty('--editor-font-family', fontObj.css);
      root.style.setProperty('--editor-font-size', s.fontSize + 'px');
      root.style.setProperty('--editor-line-height', lineHeightPx + 'px');

      root.classList.toggle('cobolt-hide-ruler', !s.showRuler);
      root.classList.toggle('cobolt-hide-guides', !s.showGuides);
      root.classList.toggle('cobolt-hide-zones', !s.showZones);
      root.classList.toggle('cobolt-hide-active-line', !s.showActiveLine);
      root.classList.toggle('cobolt-hide-occurrences', !s.showOccurrences);
      root.classList.toggle('cobolt-hide-line-diags', !s.showLineDiags);
      root.classList.toggle('cobolt-dim-margins', Boolean(s.dimMargins));
      root.classList.toggle('cobolt-dim-comments', Boolean(s.dimComments));
      root.classList.toggle('cobolt-hide-gutter-dots', !s.showGutterDots);
      root.classList.toggle('cobolt-hide-statusbar', !s.showStatusBar);
      root.classList.toggle('cobolt-hide-word-hl', !s.highlightWord);
      if (Cobolt.Highlighter && typeof Cobolt.Highlighter.setOptions === 'function') {
        Cobolt.Highlighter.setOptions({ showWhitespace: s.showWhitespace, showTrailing: s.showTrailing });
      }
    },

    _notifyChange() {
      if (typeof this._callbacks.onChange === 'function') {
        this._callbacks.onChange(this.getSettings(), this._open);
      }
    },

    _bindEvents() {
      if (this._bound) return;
      this._bound = true;

      if (this._panelEl) {
        this._panelEl.addEventListener('click', (e) => {
          const closeBtn = e.target.closest('[data-ds-close]');
          if (closeBtn) {
            this.close();
            return;
          }

          const tabBtn = e.target.closest('[data-ds-tab]');
          if (tabBtn) {
            this._tab = tabBtn.getAttribute('data-ds-tab') || 'look';
            this._syncControls();
            return;
          }

          const resetBtn = e.target.closest('[data-ds-reset]');
          if (resetBtn) {
            this.reset();
            return;
          }

          const themeBtn = e.target.closest('[data-ds-theme]');
          if (themeBtn) {
            this.update({ theme: themeBtn.getAttribute('data-ds-theme') });
            return;
          }

          const syntaxBtn = e.target.closest('[data-ds-syntax]');
          if (syntaxBtn) {
            this.update({ syntax: syntaxBtn.getAttribute('data-ds-syntax') });
            return;
          }

          const stepBtn = e.target.closest('[data-ds-fontsize-step]');
          if (stepBtn) {
            const delta = parseInt(stepBtn.getAttribute('data-ds-fontsize-step'), 10) || 0;
            this.update({ fontSize: clamp(this._settings.fontSize + delta, 12, 18) });
            return;
          }

          const densityBtn = e.target.closest('[data-ds-density]');
          if (densityBtn) {
            this.update({ lineDensity: densityBtn.getAttribute('data-ds-density') });
            return;
          }

          const toggleBtn = e.target.closest('[data-ds-toggle]');
          if (toggleBtn) {
            const key = toggleBtn.getAttribute('data-ds-toggle');
            if (key && Object.prototype.hasOwnProperty.call(this._settings, key)) {
              const patch = {};
              patch[key] = !this._settings[key];
              this.update(patch);
            }
          }
        });

        this._panelEl.addEventListener('change', (e) => {
          const select = e.target.closest('[data-ds-font]');
          if (select) {
            this.update({ fontFamily: select.value });
          }
        });
      }

      document.addEventListener('mousedown', (e) => {
        if (!this._open || !this._panelEl) return;
        const target = e.target;
        if (
          this._panelEl.contains(target) ||
          target.closest('#btn-display') ||
          target.closest('#status-syntax-btn') ||
          target.closest('#btn-theme')
        ) {
          return;
        }
        this.close();
      });
    },

    _ensureRendered() {
      if (!this._rendered) {
        this._render();
      }
    },

    _syncControls() {
      if (!this._panelEl || !this._rendered) return;
      const s = this._settings;
      const densityObj = findById(LINE_DENSITIES, s.lineDensity);
      const lineHeightPx = Math.round(s.fontSize * densityObj.ratio);

      this._panelEl.querySelectorAll('[data-ds-tab]').forEach((btn) => {
        const active = btn.getAttribute('data-ds-tab') === this._tab;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-selected', String(active));
      });
      this._panelEl.querySelectorAll('[data-ds-pane]').forEach((pane) => {
        pane.hidden = pane.getAttribute('data-ds-pane') !== this._tab;
      });

      this._panelEl.querySelectorAll('[data-ds-theme]').forEach((btn) => {
        const active = btn.getAttribute('data-ds-theme') === s.theme;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
      });

      this._panelEl.querySelectorAll('[data-ds-syntax]').forEach((btn) => {
        const active = btn.getAttribute('data-ds-syntax') === s.syntax;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
      });

      const fontSelect = this._panelEl.querySelector('[data-ds-font]');
      if (fontSelect && fontSelect.value !== s.fontFamily) {
        fontSelect.value = s.fontFamily;
      }

      const fontSizeVal = this._panelEl.querySelector('[data-ds-fontsize-val]');
      if (fontSizeVal) {
        fontSizeVal.textContent = s.fontSize + ' px';
      }

      const lineHeightVal = this._panelEl.querySelector('[data-ds-lineheight-val]');
      if (lineHeightVal) {
        lineHeightVal.textContent = '(' + lineHeightPx + ' px línea)';
      }

      const decBtn = this._panelEl.querySelector('[data-ds-fontsize-step="-1"]');
      if (decBtn) decBtn.disabled = s.fontSize <= 12;

      const incBtn = this._panelEl.querySelector('[data-ds-fontsize-step="1"]');
      if (incBtn) incBtn.disabled = s.fontSize >= 18;

      this._panelEl.querySelectorAll('[data-ds-density]').forEach((btn) => {
        const active = btn.getAttribute('data-ds-density') === s.lineDensity;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
      });

      this._panelEl.querySelectorAll('[data-ds-toggle]').forEach((btn) => {
        const key = btn.getAttribute('data-ds-toggle');
        if (key && Object.prototype.hasOwnProperty.call(s, key)) {
          btn.setAttribute('aria-checked', String(Boolean(s[key])));
        }
      });
    },

    _render() {
      if (!this._panelEl) return;
      const s = this._settings;
      const densityObj = findById(LINE_DENSITIES, s.lineDensity);
      const lineHeightPx = Math.round(s.fontSize * densityObj.ratio);

      const syntaxHtml = SYNTAX_PRESETS.map((preset) => {
        const active = s.syntax === preset.id;
        const swatchHtml = preset.swatchTokens
          .map((tok) => '<span style="color:' + esc(tok.color) + '">' + esc(tok.text) + '</span>')
          .join('');
        return (
          '<button type="button" class="syntax-card' + (active ? ' active' : '') + '" ' +
            'data-ds-syntax="' + esc(preset.id) + '" aria-pressed="' + String(active) + '">' +
            '<div class="syntax-card-info">' +
              '<span class="syntax-card-name">' + esc(preset.name) + '</span>' +
              '<span class="syntax-card-desc">' + esc(preset.desc) + '</span>' +
            '</div>' +
            '<span class="syntax-swatch" style="background:' + esc(preset.swatchBg) + '" aria-hidden="true">' +
              swatchHtml +
            '</span>' +
          '</button>'
        );
      }).join('');

      const fontOptionsHtml = FONT_FAMILIES.map((f) => {
        return '<option value="' + esc(f.id) + '"' + (s.fontFamily === f.id ? ' selected' : '') + '>' +
          esc(f.name) +
        '</option>';
      }).join('');

      const densityHtml = LINE_DENSITIES.map((d) => {
        const active = s.lineDensity === d.id;
        return (
          '<button type="button" class="display-seg-btn' + (active ? ' active' : '') + '" ' +
            'data-ds-density="' + esc(d.id) + '" aria-pressed="' + String(active) + '">' +
            esc(d.label) +
          '</button>'
        );
      }).join('');

      const buildToggleList = (items) => {
        return '<div class="display-toggle-list">' +
          items.map((item) => {
            const checked = Boolean(s[item.key]);
            return (
              '<button type="button" class="display-toggle-row" role="switch" title="' + esc(item.hint) + '" ' +
                'aria-checked="' + String(checked) + '" data-ds-toggle="' + esc(item.key) + '">' +
                '<span class="display-toggle-text">' +
                  '<span class="display-toggle-title">' + esc(item.title) + '</span>' +
                '</span>' +
                '<span class="toggle-switch" aria-hidden="true"></span>' +
              '</button>'
            );
          }).join('') +
        '</div>';
      };

      this._panelEl.innerHTML =
        '<div class="display-panel-header">' +
          '<div>' +
            '<h2 class="display-panel-title">Visualización del editor</h2>' +
            '<div class="display-panel-subtitle">Cambios en vivo · guardado automático</div>' +
          '</div>' +
          '<button type="button" class="mini-btn" data-ds-close title="Cerrar (Esc)">✕</button>' +
        '</div>' +
        '<div class="display-tabs" role="tablist">' +
          '<button type="button" class="display-tab" role="tab" data-ds-tab="look">Apariencia</button>' +
          '<button type="button" class="display-tab" role="tab" data-ds-tab="editor">Editor</button>' +
          '<button type="button" class="display-tab" role="tab" data-ds-tab="guides">Guías y UI</button>' +
        '</div>' +
        '<div class="display-panel-body">' +
          '<div class="display-pane" data-ds-pane="look">' +
            '<section class="display-section">' +
              '<div class="display-section-title">Tema de interfaz</div>' +
              '<div class="display-segmented" role="group" aria-label="Tema de interfaz">' +
                '<button type="button" class="display-seg-btn' + (s.theme === 'dark' ? ' active' : '') + '" ' +
                  'data-ds-theme="dark" aria-pressed="' + String(s.theme === 'dark') + '">Oscuro</button>' +
                '<button type="button" class="display-seg-btn' + (s.theme === 'light' ? ' active' : '') + '" ' +
                  'data-ds-theme="light" aria-pressed="' + String(s.theme === 'light') + '">Claro</button>' +
              '</div>' +
            '</section>' +
            '<section class="display-section">' +
              '<div class="display-section-title">Resaltado de sintaxis COBOL</div>' +
              '<div class="syntax-grid">' + syntaxHtml + '</div>' +
            '</section>' +
          '</div>' +
          '<div class="display-pane" data-ds-pane="editor" hidden>' +
            '<section class="display-section">' +
              '<div class="display-section-title">Tipografía</div>' +
              '<div class="display-row">' +
                '<label class="display-row-label" for="ds-font-select">Fuente</label>' +
                '<select id="ds-font-select" class="display-select" data-ds-font>' + fontOptionsHtml + '</select>' +
              '</div>' +
              '<div class="display-row">' +
                '<span class="display-row-label">Tamaño <span class="muted-text" data-ds-lineheight-val>(' + esc(lineHeightPx) + ' px línea)</span></span>' +
                '<div class="display-stepper">' +
                  '<button type="button" class="mini-btn" data-ds-fontsize-step="-1" ' +
                    (s.fontSize <= 12 ? 'disabled' : '') + ' title="Reducir fuente">−</button>' +
                  '<span class="display-stepper-val" data-ds-fontsize-val>' + esc(s.fontSize) + ' px</span>' +
                  '<button type="button" class="mini-btn" data-ds-fontsize-step="1" ' +
                    (s.fontSize >= 18 ? 'disabled' : '') + ' title="Aumentar fuente">+</button>' +
                '</div>' +
              '</div>' +
              '<div class="display-row">' +
                '<span class="display-row-label">Interlineado</span>' +
                '<div class="display-segmented" style="min-width:196px">' + densityHtml + '</div>' +
              '</div>' +
            '</section>' +
            '<section class="display-section">' +
              '<div class="display-section-title">Resaltado y espacios</div>' +
              buildToggleList(EDITOR_TOGGLES) +
            '</section>' +
          '</div>' +
          '<div class="display-pane" data-ds-pane="guides" hidden>' +
            '<section class="display-section">' +
              '<div class="display-section-title">Columnas 1–80</div>' +
              buildToggleList(COLUMN_TOGGLES) +
            '</section>' +
            '<section class="display-section">' +
              '<div class="display-section-title">Avisos e interfaz</div>' +
              buildToggleList(UI_TOGGLES) +
            '</section>' +
          '</div>' +
        '</div>' +
        '<div class="display-panel-footer">' +
          '<button type="button" class="btn btn-sm btn-ghost" data-ds-reset>Restablecer</button>' +
          '<button type="button" class="btn btn-sm btn-primary" data-ds-close>Listo</button>' +
        '</div>';
      this._rendered = true;
    }
  };
})(window.Cobolt);
