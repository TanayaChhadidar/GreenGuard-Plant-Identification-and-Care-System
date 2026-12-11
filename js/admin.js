/**
 * Plant World (GreenGuard) — Admin Dashboard Logic
 * Renders login activity records, computes KPI counts, personalizes admin
 * greeting when logged in, and handles Logout.
 */

(function () {
  'use strict';

  const CURRENT_USER_KEY = 'plantWorld_currentUser';
  const LOGIN_RECORDS_KEY = 'plantWorld_loginRecords';

  const DEFAULT_RECORDS = [
    { userId: 2, name: 'Tanaya Chhadidar', role: 'admin', loginTime: '2026-03-19 14:21:09' },
    { userId: 3, name: 'Sonal Fulkar', role: 'admin', loginTime: '2026-03-19 14:19:42' }
  ];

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

  function formatTimestamp(isoOrText) {
    if (!isoOrText) return '';
    if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(isoOrText)) {
      return isoOrText;
    }
    const d = new Date(isoOrText);
    if (Number.isNaN(d.getTime())) return String(isoOrText);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const min = String(d.getMinutes()).padStart(2, '0');
    const sec = String(d.getSeconds()).padStart(2, '0');
    return yyyy + '-' + mm + '-' + dd + ' ' + hh + ':' + min + ':' + sec;
  }

  // Personalize welcome title if an admin is currently signed in
  const currentUser = readStorage(CURRENT_USER_KEY, null);
  if (
    adminWelcomeTitle &&
    currentUser &&
    currentUser.name &&
    String(currentUser.role).toLowerCase() === 'admin'
  ) {
    adminWelcomeTitle.textContent = 'Welcome, ' + currentUser.name;
  }

  // Merge any recent demo sign-ins recorded by signin.html with starter records
  const storedRecords = readStorage(LOGIN_RECORDS_KEY, []);
  const formattedStored = Array.isArray(storedRecords)
    ? storedRecords.map(function (rec, idx) {
        return {
          userId: rec.userId || (4 + idx),
          name: rec.name || 'Member',
          role: String(rec.role || 'user').toLowerCase(),
          loginTime: formatTimestamp(rec.loginTime)
        };
      })
    : [];

  const allRecords = formattedStored.concat(DEFAULT_RECORDS);

  // Compute KPI metrics
  const totalCount = allRecords.length;
  const uniqueUsers = new Set(
    allRecords.map(function (r) {
      return String(r.name).trim().toLowerCase();
    })
  ).size;
  const adminCount = allRecords.filter(function (r) {
    return r.role === 'admin';
  }).length;

  if (totalRecordsValue) totalRecordsValue.textContent = String(totalCount);
  if (uniqueUsersValue) uniqueUsersValue.textContent = String(uniqueUsers);
  if (adminLoginsValue) adminLoginsValue.textContent = String(adminCount);

  const countLabel = totalCount + (totalCount === 1 ? ' record' : ' records');
  if (recordsPill) recordsPill.textContent = countLabel;
  if (tableFooterNote) {
    tableFooterNote.textContent = 'Showing ' + totalCount + ' login ' + (totalCount === 1 ? 'record' : 'records');
  }

  // Render rows cleanly via DOM APIs
  if (activityTableBody) {
    activityTableBody.innerHTML = '';
    allRecords.forEach(function (record) {
      const tr = document.createElement('tr');

      const idTd = document.createElement('td');
      idTd.className = 'activity-table__id';
      idTd.textContent = String(record.userId);

      const nameTd = document.createElement('td');
      nameTd.className = 'activity-table__name';
      nameTd.textContent = record.name;

      const roleTd = document.createElement('td');
      const rolePill = document.createElement('span');
      const roleKey = record.role === 'admin' || record.role === 'botanist' ? record.role : 'user';
      rolePill.className = 'role-pill role-pill--' + roleKey;
      rolePill.textContent = record.role;
      roleTd.appendChild(rolePill);

      const timeTd = document.createElement('td');
      timeTd.className = 'activity-table__time';
      timeTd.textContent = record.loginTime;

      tr.appendChild(idTd);
      tr.appendChild(nameTd);
      tr.appendChild(roleTd);
      tr.appendChild(timeTd);
      activityTableBody.appendChild(tr);
    });
  }

  if (adminLogoutBtn) {
    adminLogoutBtn.addEventListener('click', function () {
      localStorage.removeItem(CURRENT_USER_KEY);
      window.location.href = 'signin.html';
    });
  }
})();
