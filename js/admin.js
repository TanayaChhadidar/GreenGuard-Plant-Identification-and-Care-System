/**
 * Plant World (GreenGuard) — Admin Panel Logic
 * Fetches real PostgreSQL records from /api/admin/overview for Dashboard,
 * handles view switching across Admin Panel sections (My Garden, Plant
 * Identifier, Disease Detection, Reminders), and inspects backend endpoints.
 */

(function () {
  'use strict';

  const CURRENT_USER_KEY = 'plantWorld_currentUser';
  const apiConfig = window.PLANT_WORLD_API;
  const SAVED_PLANTS_KEY = 'plantWorld_savedPlants';
  const IDENTIFIED_RESULTS_KEY = 'plantWorld_identifiedResults';
  const REMINDERS_KEY = 'plantWorld_careReminders';

  const API_BASE =
    typeof window.PLANT_WORLD_API_BASE === 'string'
      ? window.PLANT_WORLD_API_BASE.replace(/\/+$/, '')
      : '';

  // Dashboard elements
  const adminWelcomeTitle = document.getElementById('adminWelcomeTitle');
  const totalRecordsValue = document.getElementById('totalRecordsValue');
  const uniqueUsersValue = document.getElementById('uniqueUsersValue');
  const adminLoginsValue = document.getElementById('adminLoginsValue');
  const recordsPill = document.getElementById('recordsPill');
  const activityTableBody = document.getElementById('activityTableBody');
  const tableFooterNote = document.getElementById('tableFooterNote');
  const adminLogoutBtn = document.getElementById('adminLogoutBtn');

  // Navigation & View containers
  const navLinks = Array.from(document.querySelectorAll('.admin-nav__item[data-admin-view]'));
  const viewSections = Array.from(document.querySelectorAll('.admin-view[data-view]'));

  // Garden view elements
  const refreshGardenBtn = document.getElementById('refreshGardenBtn');
  const gardenTotalValue = document.getElementById('gardenTotalValue');
  const gardenFamiliesValue = document.getElementById('gardenFamiliesValue');
  const gardenAvgConfValue = document.getElementById('gardenAvgConfValue');
  const gardenSourceBadge = document.getElementById('gardenSourceBadge');
  const gardenRecordsPill = document.getElementById('gardenRecordsPill');
  const gardenTableBody = document.getElementById('gardenTableBody');
  const gardenFooterNote = document.getElementById('gardenFooterNote');

  // Identifier view elements
  const refreshIdentifierBtn = document.getElementById('refreshIdentifierBtn');
  const identifierHealthValue = document.getElementById('identifierHealthValue');
  const identifierMatchesValue = document.getElementById('identifierMatchesValue');
  const identifierTopScoreValue = document.getElementById('identifierTopScoreValue');
  const identifierTableBody = document.getElementById('identifierTableBody');
  const identifierFooterNote = document.getElementById('identifierFooterNote');

  // Disease view elements
  const refreshDiseaseBtn = document.getElementById('refreshDiseaseBtn');
  const diseaseHealthValue = document.getElementById('diseaseHealthValue');
  const diseaseTableBody = document.getElementById('diseaseTableBody');
  const diseaseFooterNote = document.getElementById('diseaseFooterNote');

  // Reminders view elements
  const triggerRemindersBtn = document.getElementById('triggerRemindersBtn');
  const remindersTotalValue = document.getElementById('remindersTotalValue');
  const remindersPendingValue = document.getElementById('remindersPendingValue');
  const remindersDoneValue = document.getElementById('remindersDoneValue');
  const remindersPill = document.getElementById('remindersPill');
  const remindersTableBody = document.getElementById('remindersTableBody');
  const remindersFooterNote = document.getElementById('remindersFooterNote');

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

  function renderDashboardEmptyRow(message) {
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

  function createCell(text, className) {
    const td = document.createElement('td');
    if (className) td.className = className;
    td.textContent = text;
    return td;
  }

  function createPill(text, pillClass) {
    const span = document.createElement('span');
    span.className = pillClass;
    span.textContent = text;
    return span;
  }

  function renderEmptyRow(tbody, colSpan, message) {
    tbody.innerHTML = '';
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = colSpan;
    td.className = 'activity-table__empty';
    td.textContent = message;
    tr.appendChild(td);
    tbody.appendChild(tr);
  }

  async function fetchJsonWithTimeout(path, timeoutMs) {
    const controller = new AbortController();
    const timer = setTimeout(function () {
      controller.abort();
    }, timeoutMs || 4500);
    try {
      const url = API_BASE ? API_BASE + path : path;
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) {
        throw new Error('HTTP ' + response.status);
      }
      return await response.json();
    } finally {
      clearTimeout(timer);
    }
  }

  function formatConfidence(val) {
    if (val === null || val === undefined || val === '') return '—';
    const num = Number(val);
    if (Number.isNaN(num)) return String(val);
    const pct = num <= 1 ? num * 100 : num;
    return pct.toFixed(1) + '%';
  }

  // ---------------------------------------------------------------------------
  // 1. Dashboard View (Live /api/admin/overview)
  // ---------------------------------------------------------------------------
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
      renderDashboardEmptyRow('Please sign in with an Administrator account to load live records.');
      if (recordsPill) recordsPill.textContent = 'Sign in required';
      return;
    }

    try {
      const response = await apiConfig.authFetch('/api/admin/overview');
      if (response.status === 401 || response.status === 403) {
        renderDashboardEmptyRow('Administrator privileges required to view system records.');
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
        renderDashboardEmptyRow('No registered users found.');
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
      renderDashboardEmptyRow('Could not reach the backend API to load admin records.');
    }
  }

  // ---------------------------------------------------------------------------
  // 2. My Garden Backend View
  // ---------------------------------------------------------------------------
  async function loadGardenView() {
    if (gardenSourceBadge) {
      gardenSourceBadge.className = 'status-pill status-pill--local';
      gardenSourceBadge.textContent = 'Checking...';
    }

    let backendPlants = [];
    let backendOnline = false;

    try {
      const data = await fetchJsonWithTimeout('/plants', 4500);
      if (Array.isArray(data)) {
        backendPlants = data.map(function (p, idx) {
          return {
            id: p.id || idx + 1,
            commonName: p.common_name || p.commonName || 'Unknown Plant',
            scientificName: p.scientific_name || p.scientificName || '—',
            family: p.family || '—',
            confidence: p.confidence,
            source: 'Backend DB'
          };
        });
        backendOnline = true;
      }
    } catch (_) {
      backendOnline = false;
    }

    const localSaved = readStorage(SAVED_PLANTS_KEY, []);
    const localPlants = Array.isArray(localSaved)
      ? localSaved.map(function (p, idx) {
          return {
            id: p.id || 'L-' + (idx + 1),
            commonName: p.commonName || p.common_name || 'Saved Plant',
            scientificName: p.scientificName || p.scientific_name || '—',
            family: p.family || '—',
            confidence: p.confidence ?? p.score,
            source: 'Local Storage'
          };
        })
      : [];

    const combined = backendOnline && backendPlants.length > 0 ? backendPlants : localPlants;

    if (gardenSourceBadge) {
      gardenSourceBadge.className = backendOnline
        ? 'status-pill status-pill--online'
        : 'status-pill status-pill--local';
      gardenSourceBadge.textContent = backendOnline ? 'Backend /plants Online' : 'Local Fallback';
    }

    const total = combined.length;
    const families = new Set(
      combined
        .map(function (p) {
          return String(p.family || '').trim();
        })
        .filter(function (f) {
          return f && f !== '—';
        })
    ).size;

    const scores = combined
      .map(function (p) {
        const n = Number(p.confidence);
        if (Number.isNaN(n)) return null;
        return n <= 1 ? n * 100 : n;
      })
      .filter(function (n) {
        return n !== null;
      });

    const avgConf =
      scores.length > 0
        ? (
            scores.reduce(function (sum, v) {
              return sum + v;
            }, 0) / scores.length
          ).toFixed(1) + '%'
        : '—';

    if (gardenTotalValue) gardenTotalValue.textContent = String(total);
    if (gardenFamiliesValue) gardenFamiliesValue.textContent = String(families);
    if (gardenAvgConfValue) gardenAvgConfValue.textContent = avgConf;
    if (gardenRecordsPill) {
      gardenRecordsPill.textContent = total + (total === 1 ? ' record' : ' records');
    }

    if (gardenFooterNote) {
      gardenFooterNote.textContent = backendOnline
        ? 'Connected to ' + (API_BASE || window.location.origin) + '/plants'
        : 'Backend offline — showing localStorage (plantWorld_savedPlants)';
    }

    if (!gardenTableBody) return;
    if (combined.length === 0) {
      renderEmptyRow(gardenTableBody, 6, 'No saved plants found in backend database or local storage.');
      return;
    }

    gardenTableBody.innerHTML = '';
    combined.forEach(function (plant) {
      const tr = document.createElement('tr');
      tr.appendChild(createCell(String(plant.id), 'activity-table__id'));
      tr.appendChild(createCell(plant.commonName, 'activity-table__name'));
      tr.appendChild(createCell(plant.scientificName));
      tr.appendChild(createCell(plant.family));
      tr.appendChild(createCell(formatConfidence(plant.confidence), 'activity-table__time'));

      const srcTd = document.createElement('td');
      const pillCls =
        plant.source === 'Backend DB'
          ? 'status-pill status-pill--online'
          : 'status-pill status-pill--local';
      srcTd.appendChild(createPill(plant.source, pillCls));
      tr.appendChild(srcTd);

      gardenTableBody.appendChild(tr);
    });
  }

  // ---------------------------------------------------------------------------
  // 3. Plant Identifier Backend View
  // ---------------------------------------------------------------------------
  async function loadIdentifierView() {
    if (identifierHealthValue) identifierHealthValue.textContent = 'Checking...';

    let isOnline = false;
    try {
      await fetchJsonWithTimeout('/health', 4000);
      isOnline = true;
    } catch (_) {
      isOnline = false;
    }

    if (identifierHealthValue) {
      identifierHealthValue.textContent = isOnline ? 'Online' : 'Offline';
    }

    const stored = readStorage(IDENTIFIED_RESULTS_KEY, null);
    const matches =
      stored && Array.isArray(stored.results)
        ? stored.results
        : Array.isArray(stored)
          ? stored
          : [];

    if (identifierMatchesValue) identifierMatchesValue.textContent = String(matches.length);
    if (identifierTopScoreValue) {
      const top = matches[0];
      identifierTopScoreValue.textContent = top
        ? formatConfidence(top.score ?? top.confidence)
        : '—';
    }

    if (identifierFooterNote) {
      identifierFooterNote.textContent =
        'Endpoint: ' +
        (API_BASE || window.location.origin) +
        '/identify · Provider: Pl@ntNet v2 API · Status: ' +
        (isOnline ? 'Reachable' : 'Unreachable');
    }

    if (!identifierTableBody) return;
    if (matches.length === 0) {
      renderEmptyRow(
        identifierTableBody,
        5,
        'No recent identification scan stored in this browser (plantWorld_identifiedResults).'
      );
      return;
    }

    identifierTableBody.innerHTML = '';
    matches.forEach(function (item, index) {
      const tr = document.createElement('tr');
      const common =
        item.commonName ||
        item.common_name ||
        (Array.isArray(item.commonNames) && item.commonNames[0]) ||
        'Unknown';
      const scientific = item.scientificName || item.scientific_name || '—';
      const family = item.family || '—';
      const score = formatConfidence(item.score ?? item.confidence);

      tr.appendChild(createCell('#' + (index + 1), 'activity-table__id'));
      tr.appendChild(createCell(common, 'activity-table__name'));
      tr.appendChild(createCell(scientific));
      tr.appendChild(createCell(family));
      tr.appendChild(createCell(score, 'activity-table__time'));
      identifierTableBody.appendChild(tr);
    });
  }

  // ---------------------------------------------------------------------------
  // 4. Disease Detection Backend View
  // ---------------------------------------------------------------------------
  async function loadDiseaseView() {
    if (diseaseHealthValue) diseaseHealthValue.textContent = 'Checking...';

    let isOnline = false;
    try {
      await fetchJsonWithTimeout('/health', 4000);
      isOnline = true;
    } catch (_) {
      isOnline = false;
    }

    if (diseaseHealthValue) {
      diseaseHealthValue.textContent = isOnline ? 'Online' : 'Offline';
    }

    if (diseaseFooterNote) {
      diseaseFooterNote.textContent =
        'Endpoint: ' +
        (API_BASE || window.location.origin) +
        '/detect_disease · Provider: Kindwise Crop.health API v1';
    }

    if (!diseaseTableBody) return;
    const stages = [
      {
        stage: '1',
        component: 'Multipart Upload Handler',
        status: isOnline ? 'Active' : 'Offline',
        details: 'Accepts image file field (max 16 MB) on POST /detect_disease'
      },
      {
        stage: '2',
        component: 'Kindwise Crop.health API',
        status: isOnline ? 'Configured' : 'Standby',
        details: 'Forwards base64/multipart image to Crop.health identification v1'
      },
      {
        stage: '3',
        component: 'Plant Presence Gate (is_plant)',
        status: 'Enabled',
        details: 'Validates uploaded image contains plant foliage before diagnosis'
      },
      {
        stage: '4',
        component: 'Health Probability Scoring',
        status: 'Enabled',
        details: 'Computes healthy_probability vs. top disease.suggestions'
      },
      {
        stage: '5',
        component: 'Treatment & Prevention Parser',
        status: 'Enabled',
        details: 'Extracts biological, chemical, and prevention recommendations'
      },
      {
        stage: '6',
        component: 'Structured JSON Response',
        status: isOnline ? 'Active' : 'Offline',
        details: 'Returns status, disease name, confidence, symptoms, and care steps'
      }
    ];

    diseaseTableBody.innerHTML = '';
    stages.forEach(function (row) {
      const tr = document.createElement('tr');
      tr.appendChild(createCell(row.stage, 'activity-table__id'));
      tr.appendChild(createCell(row.component, 'activity-table__name'));

      const statusTd = document.createElement('td');
      const isBad = row.status === 'Offline';
      const isPending = row.status === 'Standby';
      const pillClass = isBad
        ? 'status-pill status-pill--offline'
        : isPending
          ? 'status-pill status-pill--pending'
          : 'status-pill status-pill--online';
      statusTd.appendChild(createPill(row.status, pillClass));
      tr.appendChild(statusTd);

      tr.appendChild(createCell(row.details));
      diseaseTableBody.appendChild(tr);
    });
  }

  // ---------------------------------------------------------------------------
  // 5. Reminders Backend View
  // ---------------------------------------------------------------------------
  function loadRemindersView() {
    const reminders = readStorage(REMINDERS_KEY, []);
    const list = Array.isArray(reminders) ? reminders : [];

    const total = list.length;
    const doneCount = list.filter(function (r) {
      return r.completed || String(r.status || '').toLowerCase() === 'completed';
    }).length;
    const pendingCount = total - doneCount;

    if (remindersTotalValue) remindersTotalValue.textContent = String(total);
    if (remindersPendingValue) remindersPendingValue.textContent = String(pendingCount);
    if (remindersDoneValue) remindersDoneValue.textContent = String(doneCount);
    if (remindersPill) {
      remindersPill.textContent = total + (total === 1 ? ' task' : ' tasks');
    }

    if (!remindersTableBody) return;
    if (list.length === 0) {
      renderEmptyRow(remindersTableBody, 5, 'No care reminders recorded in localStorage.');
      return;
    }

    remindersTableBody.innerHTML = '';
    list.forEach(function (item, idx) {
      const tr = document.createElement('tr');
      const isDone = item.completed || String(item.status || '').toLowerCase() === 'completed';
      const statusLabel = isDone ? 'Completed' : 'Pending';

      tr.appendChild(createCell(String(item.id || idx + 1), 'activity-table__id'));
      tr.appendChild(createCell(item.plantName || item.plant_name || 'Plant', 'activity-table__name'));
      tr.appendChild(createCell(item.type || item.reminder_type || 'Care'));
      tr.appendChild(createCell(item.dueDate || item.due_date || '—', 'activity-table__time'));

      const statusTd = document.createElement('td');
      statusTd.appendChild(
        createPill(
          statusLabel,
          isDone ? 'status-pill status-pill--done' : 'status-pill status-pill--pending'
        )
      );
      tr.appendChild(statusTd);

      remindersTableBody.appendChild(tr);
    });
  }

  async function triggerBackendReminders() {
    if (!triggerRemindersBtn || !remindersFooterNote) return;
    triggerRemindersBtn.disabled = true;
    triggerRemindersBtn.textContent = 'Running...';

    try {
      const result = await fetchJsonWithTimeout('/send_reminders', 5000);
      remindersFooterNote.textContent =
        'Backend /send_reminders response: ' + JSON.stringify(result);
    } catch (err) {
      remindersFooterNote.textContent =
        'Backend /send_reminders unreachable (' + (err && err.message ? err.message : 'offline') + ')';
    } finally {
      triggerRemindersBtn.disabled = false;
      triggerRemindersBtn.textContent = 'Run /send_reminders';
    }
  }

  // ---------------------------------------------------------------------------
  // View Switching & Event Wiring
  // ---------------------------------------------------------------------------
  function activateView(viewName) {
    const validViews = ['dashboard', 'garden', 'identifier', 'disease', 'reminders'];
    const target = validViews.indexOf(viewName) !== -1 ? viewName : 'dashboard';

    navLinks.forEach(function (link) {
      const isMatch = link.getAttribute('data-admin-view') === target;
      link.classList.toggle('is-active', isMatch);
      if (isMatch) {
        link.setAttribute('aria-current', 'page');
      } else {
        link.removeAttribute('aria-current');
      }
    });

    viewSections.forEach(function (section) {
      const isMatch = section.getAttribute('data-view') === target;
      section.hidden = !isMatch;
    });

    if (target === 'garden') loadGardenView();
    if (target === 'identifier') loadIdentifierView();
    if (target === 'disease') loadDiseaseView();
    if (target === 'reminders') loadRemindersView();
  }

  navLinks.forEach(function (link) {
    link.addEventListener('click', function (e) {
      e.preventDefault();
      const target = link.getAttribute('data-admin-view') || 'dashboard';
      if (window.location.hash !== '#' + target) {
        window.location.hash = target;
      } else {
        activateView(target);
      }
    });
  });

  window.addEventListener('hashchange', function () {
    const hashView = window.location.hash.replace(/^#/, '');
    activateView(hashView || 'dashboard');
  });

  if (refreshGardenBtn) refreshGardenBtn.addEventListener('click', loadGardenView);
  if (refreshIdentifierBtn) refreshIdentifierBtn.addEventListener('click', loadIdentifierView);
  if (refreshDiseaseBtn) refreshDiseaseBtn.addEventListener('click', loadDiseaseView);
  if (triggerRemindersBtn) triggerRemindersBtn.addEventListener('click', triggerBackendReminders);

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

  // Initialize Dashboard & honor initial URL hash
  loadAdminOverview();
  const initialView = window.location.hash.replace(/^#/, '') || 'dashboard';
  activateView(initialView);
})();
