/**
 * Plant World (GreenGuard) — Shared Backend API & Auth Helper
 * Resolves the Flask API base URL across local Flask, Live Server, Render, and GitHub Pages,
 * and manages signed auth tokens + authenticated fetch requests.
 */

(function () {
  'use strict';

  const API_BASE_STORAGE_KEY = 'plantWorld_apiBase';
  const CURRENT_USER_KEY = 'plantWorld_currentUser';
  const AUTH_TOKEN_KEY = 'plantWorld_authToken';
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

  function getToken() {
    try {
      return localStorage.getItem(AUTH_TOKEN_KEY) || '';
    } catch (_) {
      return '';
    }
  }

  function getCurrentUser() {
    try {
      const raw = localStorage.getItem(CURRENT_USER_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  function setSession(user, token) {
    try {
      if (user) {
        localStorage.setItem(CURRENT_USER_KEY, JSON.stringify(user));
      }
      if (token) {
        localStorage.setItem(AUTH_TOKEN_KEY, token);
      }
    } catch (_) {
      // Ignore storage errors
    }
  }

  function clearSession() {
    try {
      [
        CURRENT_USER_KEY,
        AUTH_TOKEN_KEY,
        'plantWorld_identifiedSample',
        'plantWorld_identifiedResults',
        'plantWorld_savedPlants',
        'plantWorld_careReminders',
        'plantWorld_loginRecords',
        'plantWorld_contactMessages'
      ].forEach(function (key) {
        localStorage.removeItem(key);
      });
    } catch (_) {
      // Ignore storage errors
    }
  }

  function authFetch(path, options) {
    const opts = Object.assign({}, options || {});
    const headers = new Headers(opts.headers || {});
    const token = getToken();
    if (token && !headers.has('Authorization')) {
      headers.set('Authorization', 'Bearer ' + token);
    }
    opts.headers = headers;
    if (!opts.credentials) {
      opts.credentials = 'include';
    }
    const base = resolveApiBaseUrl();
    const url = path.startsWith('http') ? path : base + path;
    return fetch(url, opts);
  }

  function isHostedWithoutBackend() {
    return false;
  }

  window.PLANT_WORLD_API = {
    getBaseUrl: resolveApiBaseUrl,
    isHostedWithoutBackend: isHostedWithoutBackend,
    getToken: getToken,
    getCurrentUser: getCurrentUser,
    setSession: setSession,
    clearSession: clearSession,
    authFetch: authFetch
  };
})();
