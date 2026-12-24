/**
 * Plant World (GreenGuard) — Admin Dashboard Logic
 * Fetches real PostgreSQL records from /api/admin/overview, enforces admin-only access,
 * displays registered users, scans, reminders, and diagnoses, and handles logout.
 */

(function () {
  'use strict';

  const CURRENT_USER_KEY = 'plantWorld_currentUser';
  const apiConfig = window.PLANT_WORLD_API;

  const adminWelcomeTitle = document.getElementById('adminWelcomeTitle');
  const totalRecordsValue = document.getElementById('totalRecordsValue');
  const uniqueUsersValue = document.getElementById('uniqueUsersValue');
  const adminLoginsValue = document.getElementById('adminLoginsValue');
  const recordsPill = document.getElementById('recordsPill');
  const activityTableBody = document.getElementById('activityTableBody');
  const tableFooterNote = document.getElementById('tableFooterNote');
  const adminLogoutBtn = document.getElementById('adminLogoutBtn');

  function readStorage(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function formatTimestamp(isoText) {
    if (!isoText) return '—';
    const d = new Date(isoText);
    if (Number.isNaN(d.getTime())) return String(isoText);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const min = String(d.getMinutes()).padStart(2, '0');
    return yyyy + '-' + mm + '-' + dd + ' ' + hh + ':' + min;
  }

  function renderEmptyRow(message) {
    if (!activityTableBody) return;
    activityTableBody.innerHTML = '';
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 4;
    td.textContent = message;
    td.style.textAlign = 'center';
    td.style.padding = '20px';
    tr.appendChild(td);
    activityTableBody.appendChild(tr);
  }

  async function loadAdminOverview() {
    const currentUser = readStorage(CURRENT_USER_KEY, null);
    if (
      adminWelcomeTitle &&
      currentUser &&
      currentUser.name &&
      String(currentUser.role).toLowerCase() === 'admin'
    ) {
      adminWelcomeTitle.textContent = 'Welcome, ' + currentUser.name;
    }

    if (!(apiConfig && apiConfig.getToken())) {
      renderEmptyRow('Please sign in with an Administrator account to load live records.');
      if (recordsPill) recordsPill.textContent = 'Sign in required';
      return;
    }

    try {
      const response = await apiConfig.authFetch('/api/admin/overview');
      if (response.status === 401 || response.status === 403) {
        renderEmptyRow('Administrator privileges required to view system records.');
        if (recordsPill) recordsPill.textContent = 'Access denied';
        return;
      }

      if (!response.ok) {
        throw new Error('Failed to load admin overview.');
      }

      const data = await response.json();
      const counts = data.counts || {};
      const users = Array.isArray(data.users) ? data.users : [];

      const totalActivity =
        (counts.scanned_plants || 0) + (counts.diagnoses || 0) + (counts.reminders || 0);

      if (totalRecordsValue) totalRecordsValue.textContent = String(totalActivity);
      if (uniqueUsersValue) uniqueUsersValue.textContent = String(counts.users || users.length);
      if (adminLoginsValue) adminLoginsValue.textContent = String(counts.admin_users || 0);

      if (recordsPill) {
        recordsPill.textContent =
          (counts.users || users.length) +
          ' users · ' +
          (counts.scanned_plants || 0) +
          ' scans · ' +
          (counts.diagnoses || 0) +
          ' diagnoses · ' +
          (counts.reminders || 0) +
          ' reminders';
      }

      if (tableFooterNote) {
        tableFooterNote.textContent =
          'Showing ' +
          users.length +
          ' registered user(s) from Supabase PostgreSQL (' +
          (counts.saved_plants || 0) +
          ' saved garden plants, ' +
          (counts.contact_messages || 0) +
          ' messages).';
      }

      if (!activityTableBody) return;
      activityTableBody.innerHTML = '';

      if (users.length === 0) {
        renderEmptyRow('No registered users found.');
        return;
      }

      users.forEach(function (user) {
        const tr = document.createElement('tr');

        const idTd = document.createElement('td');
        idTd.className = 'activity-table__id';
        idTd.textContent = String(user.id);

        const nameTd = document.createElement('td');
        nameTd.className = 'activity-table__name';
        nameTd.textContent = user.name + ' (' + user.email + ')';

        const roleTd = document.createElement('td');
        const rolePill = document.createElement('span');
        const roleKey =
          user.role === 'admin' || user.role === 'botanist' ? user.role : 'user';
        rolePill.className = 'role-pill role-pill--' + roleKey;
        rolePill.textContent = user.role;
        roleTd.appendChild(rolePill);

        const timeTd = document.createElement('td');
        timeTd.className = 'activity-table__time';
        timeTd.textContent = formatTimestamp(user.last_login_at || user.created_at);

        tr.appendChild(idTd);
        tr.appendChild(nameTd);
        tr.appendChild(roleTd);
        tr.appendChild(timeTd);
        activityTableBody.appendChild(tr);
      });
    } catch (_) {
      renderEmptyRow('Could not reach the backend API to load admin records.');
    }
  }

  if (adminLogoutBtn) {
    adminLogoutBtn.addEventListener('click', async function () {
      try {
        if (apiConfig) {
          await apiConfig.authFetch('/api/auth/logout', { method: 'POST' });
        }
      } catch (_) {
        // Ignore network errors during logout
      }
      if (apiConfig) {
        apiConfig.clearSession();
      } else {
        localStorage.removeItem(CURRENT_USER_KEY);
      }
      window.location.href = 'signin.html';
    });
  }

  loadAdminOverview();
})();
