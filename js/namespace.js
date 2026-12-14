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
    },

    copyText(text) {
      const str = String(text == null ? '' : text);
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        return navigator.clipboard.writeText(str);
      }
      return new Promise((resolve, reject) => {
        try {
          const ta = document.createElement('textarea');
          ta.value = str;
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
    },

    isIdentChar(ch) {
      if (!ch) return false;
      const c = ch.charCodeAt(0);
      return (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 48 && c <= 57) || c === 45 || c === 95;
    },

    readTextFileSafe(file, opts) {
      const o = opts || {};
      const maxBytes = typeof o.maxBytes === 'number' ? o.maxBytes : (5 * 1024 * 1024);
      const fallbackName = o.fallbackName || 'ARCHIVO.cbl';
      return new Promise((resolve, reject) => {
        if (!file) {
          reject({ code: 'no-file', message: 'Archivo no válido.' });
          return;
        }
        if (typeof file.size === 'number' && file.size > maxBytes) {
          reject({ code: 'too-large', message: 'Archivo demasiado grande (> 5 MB).' });
          return;
        }
        const reader = new FileReader();
        reader.onload = () => {
          const raw = typeof reader.result === 'string' ? reader.result : '';
          if (raw.slice(0, 4096).indexOf('\0') !== -1) {
            reject({ code: 'binary', message: 'No se puede abrir un archivo binario.' });
            return;
          }
          resolve({
            name: file.name || fallbackName,
            text: o.normalizeEol ? raw.replace(/\r\n?/g, '\n') : raw
          });
        };
        reader.onerror = () => {
          reject({ code: 'read-error', message: 'No se pudo leer el archivo seleccionado.' });
        };
        reader.readAsText(file, 'utf-8');
      });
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
