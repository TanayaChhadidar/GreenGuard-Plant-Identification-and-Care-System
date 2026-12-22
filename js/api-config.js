/**
 * Plant World (GreenGuard) — Shared Backend API URL Resolver
 * Supports same-origin Flask (:5000), local static servers (127.0.0.1:5000),
 * and GitHub Pages / remote static hosting with an optional ?api=<backend-url> override.
 */

(function () {
  'use strict';

  const API_BASE_STORAGE_KEY = 'plantWorld_apiBase';
  const DEFAULT_CLOUD_API_BASE = 'https://greenguard-backend-pdi3.onrender.com';

  function resolveApiBaseUrl() {
    if (window.PLANT_WORLD_API_BASE) {
      return String(window.PLANT_WORLD_API_BASE).replace(/\/+$/, '');
    }

    try {
      const params = new URLSearchParams(window.location.search);
      const queryApi = params.get('api');
      if (queryApi) {
        const cleaned = queryApi.trim().replace(/\/+$/, '');
        if (cleaned === 'reset' || cleaned === 'clear') {
          localStorage.removeItem(API_BASE_STORAGE_KEY);
        } else {
          localStorage.setItem(API_BASE_STORAGE_KEY, cleaned);
          return cleaned;
        }
      }
      const saved = localStorage.getItem(API_BASE_STORAGE_KEY);
      if (saved) {
        return saved.replace(/\/+$/, '');
      }
    } catch (_) {
      // Ignore storage or URLSearchParams errors
    }

    if (window.location.port === '5000' || window.location.origin === DEFAULT_CLOUD_API_BASE) {
      return '';
    }

    const isLocalHost =
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1' ||
      window.location.protocol === 'file:';

    if (isLocalHost) {
      return 'http://127.0.0.1:5000';
    }

    return window.location.hostname.endsWith('.github.io') ? DEFAULT_CLOUD_API_BASE : '';
  }

  function isHostedWithoutBackend() {
    return false;
  }

  window.PLANT_WORLD_API = {
    getBaseUrl: resolveApiBaseUrl,
    isHostedWithoutBackend: isHostedWithoutBackend
  };
})();
