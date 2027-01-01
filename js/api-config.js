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

  function initMobileNav() {
    const headers = document.querySelectorAll('.app-navbar');
    headers.forEach(function (header, index) {
      if (header.querySelector('.app-nav-toggle')) return;
      const inner = header.querySelector('.app-navbar__inner');
      const nav = header.querySelector('.app-nav');
      if (!inner || !nav) return;

      if (!nav.id) {
        nav.id = index === 0 ? 'primaryMobileNav' : 'primaryMobileNav-' + index;
      }

      const toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = 'app-nav-toggle';
      toggleBtn.setAttribute('aria-label', 'Toggle navigation menu');
      toggleBtn.setAttribute('aria-expanded', 'false');
      toggleBtn.setAttribute('aria-controls', nav.id);

      const svgNS = 'http://www.w3.org/2000/svg';
      function buildIcon(isOpen) {
        const svg = document.createElementNS(svgNS, 'svg');
        svg.setAttribute('width', '20');
        svg.setAttribute('height', '20');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('fill', 'none');
        svg.setAttribute('stroke', 'currentColor');
        svg.setAttribute('stroke-width', '1.75');
        svg.setAttribute('stroke-linecap', 'round');
        svg.setAttribute('stroke-linejoin', 'round');
        svg.setAttribute('aria-hidden', 'true');
        const paths = isOpen
          ? [
              ['18', '6', '6', '18'],
              ['6', '6', '18', '18']
            ]
          : [
              ['4', '7', '20', '7'],
              ['4', '12', '20', '12'],
              ['4', '17', '20', '17']
            ];
        paths.forEach(function (coords) {
          const line = document.createElementNS(svgNS, 'line');
          line.setAttribute('x1', coords[0]);
          line.setAttribute('y1', coords[1]);
          line.setAttribute('x2', coords[2]);
          line.setAttribute('y2', coords[3]);
          svg.appendChild(line);
        });
        return svg;
      }

      toggleBtn.appendChild(buildIcon(false));

      function setOpen(open) {
        header.classList.toggle('is-menu-open', open);
        toggleBtn.setAttribute('aria-expanded', String(open));
        toggleBtn.replaceChildren(buildIcon(open));
      }

      toggleBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        setOpen(!header.classList.contains('is-menu-open'));
      });

      nav.querySelectorAll('a').forEach(function (link) {
        link.addEventListener('click', function () {
          setOpen(false);
        });
      });

      document.addEventListener('click', function (e) {
        if (header.classList.contains('is-menu-open') && !header.contains(e.target)) {
          setOpen(false);
        }
      });

      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && header.classList.contains('is-menu-open')) {
          setOpen(false);
          toggleBtn.focus();
        }
      });

      window.addEventListener('resize', function () {
        if (window.innerWidth > 900 && header.classList.contains('is-menu-open')) {
          setOpen(false);
        }
      });

      inner.appendChild(toggleBtn);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initMobileNav);
  } else {
    initMobileNav();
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
