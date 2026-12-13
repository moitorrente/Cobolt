/**
 * Cobolt — Global Namespace & Shared Utilities
 * Classic script (no ES Modules) so index.html works via file:// and HTTP/PWA.
 */
(function (global) {
  'use strict';

  const Cobolt = (global.Cobolt = global.Cobolt || {});

  Cobolt.VERSION = '1.0.0';

  Cobolt.Utils = {
    escapeHtml(str) {
      if (str == null) return '';
      return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    },

    debounce(fn, delay) {
      let timer = null;
      return function debounced(...args) {
        clearTimeout(timer);
        timer = setTimeout(() => fn.apply(this, args), delay);
      };
    },

    clamp(val, min, max) {
      return Math.min(Math.max(val, min), max);
    },

    normalizeIdentifier(name) {
      return (name || '').trim().toUpperCase();
    },

    formatNumber(n) {
      return typeof n === 'number' ? n.toLocaleString('es-ES') : String(n);
    },

    downloadText(filename, content, mimeType) {
      const blob = new Blob([content], { type: mimeType || 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  };

  /**
   * Lightweight pub/sub event bus for decoupled UI <-> Editor <-> App communication
   */
  const listeners = new Map();
  Cobolt.Events = {
    on(event, handler) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(handler);
      return () => listeners.get(event).delete(handler);
    },
    emit(event, payload) {
      const set = listeners.get(event);
      if (!set) return;
      set.forEach((fn) => {
        try {
          fn(payload);
        } catch (err) {
          console.error('[Cobolt.Events]', event, err);
        }
      });
    }
  };
})(window);
