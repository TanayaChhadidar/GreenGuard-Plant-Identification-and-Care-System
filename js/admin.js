/**
 * Plant World (GreenGuard) — Admin Operations & Analytics Controller
 * Powers dynamic Dashboard KPIs + SVG charts, Identification Credit management,
 * User activation/suspension, Species/Disease/Care CRUD, History & API monitoring,
 * Feedback & Announcements, System Settings, Audit Logs, and CSV Exports.
 */

(function () {
  'use strict';

  const apiConfig = window.PLANT_WORLD_API;
  const adminToastBanner = document.getElementById('adminToastBanner');
  const adminWelcomeTitle = document.getElementById('adminWelcomeTitle');
  const adminLogoutBtn = document.getElementById('adminLogoutBtn');
  const adminSidebar = document.getElementById('adminSidebar');
  const adminSidebarToggle = document.getElementById('adminSidebarToggle');

  const navLinks = Array.from(document.querySelectorAll('.admin-nav__item[data-admin-view]'));
  const viewSections = Array.from(document.querySelectorAll('.admin-view[data-view]'));

  let activeView = 'dashboard';
  let confirmCallback = null;

  function showToast(type, message) {
    if (!adminToastBanner) return;
    if (!message) {
      adminToastBanner.className = 'status-banner admin-toast';
      adminToastBanner.textContent = '';
      return;
    }
    adminToastBanner.className = 'status-banner admin-toast is-visible status-banner--' + type;
    adminToastBanner.textContent = message;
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

  function createCell(text, className) {
    const td = document.createElement('td');
    if (className) td.className = className;
    td.textContent = text == null || text === '' ? '—' : String(text);
    return td;
  }

  function createPill(text, className) {
    const span = document.createElement('span');
    span.className = className;
    span.textContent = text;
    return span;
  }

  function renderEmptyRow(tbody, colSpan, message) {
    if (!tbody) return;
    tbody.innerHTML = '';
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = colSpan;
    td.className = 'activity-table__empty';
    td.textContent = message;
    tr.appendChild(td);
    tbody.appendChild(tr);
  }

  async function apiJson(path, options) {
    if (!apiConfig || !apiConfig.getToken()) {
      throw new Error('Please sign in as an Administrator.');
    }
    const res = await apiConfig.authFetch(path, options);
    const data = await res.json().catch(function () {
      return {};
    });
    if (res.status === 401 || res.status === 403) {
      throw new Error(data.error || 'Administrator privileges required.');
    }
    if (!res.ok) {
      throw new Error(data.error || 'Request failed (HTTP ' + res.status + ').');
    }
    return data;
  }

  function openConfirm(title, message, proceedLabel, onProceed) {
    const modal = document.getElementById('adminConfirmModal');
    const titleEl = document.getElementById('confirmModalTitle');
    const msgEl = document.getElementById('confirmModalMessage');
    const proceedBtn = document.getElementById('confirmModalProceedBtn');
    if (!modal) return;
    if (titleEl) titleEl.textContent = title || 'Confirm Action';
    if (msgEl) msgEl.textContent = message || 'Are you sure?';
    if (proceedBtn) proceedBtn.textContent = proceedLabel || 'Confirm';
    confirmCallback = onProceed;
    modal.hidden = false;
  }

  function closeConfirm() {
    const modal = document.getElementById('adminConfirmModal');
    if (modal) modal.hidden = true;
    confirmCallback = null;
  }

  const confirmModalEl = document.getElementById('adminConfirmModal');
  const confirmCancelBtn = document.getElementById('confirmModalCancelBtn');
  const confirmProceedBtn = document.getElementById('confirmModalProceedBtn');
  if (confirmCancelBtn) confirmCancelBtn.addEventListener('click', closeConfirm);
  if (confirmModalEl) {
    confirmModalEl.addEventListener('click', function (event) {
      if (event.target === confirmModalEl) closeConfirm();
    });
  }
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && confirmModalEl && !confirmModalEl.hidden) {
      closeConfirm();
    }
  });
  if (confirmProceedBtn) {
    confirmProceedBtn.addEventListener('click', async function () {
      const fn = confirmCallback;
      closeConfirm();
      if (typeof fn === 'function') {
        await fn();
      }
    });
  }

  // ---------------------------------------------------------------------------
  // SVG Charts
  // ---------------------------------------------------------------------------
  function renderWeeklyCreditsChart(daily, totalUsed) {
    const container = document.getElementById('weeklyCreditsChart');
    const pill = document.getElementById('weeklyChartTotalPill');
    if (pill) pill.textContent = totalUsed + ' used';
    if (!container) return;
    container.innerHTML = '';

    if (!Array.isArray(daily) || daily.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'chart-empty';
      empty.textContent = 'No credit usage data recorded yet.';
      container.appendChild(empty);
      return;
    }

    const maxVal = Math.max(
      1,
      daily.reduce(function (acc, item) {
        return Math.max(acc, Number(item.used || 0));
      }, 0)
    );

    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', '0 0 420 155');
    svg.setAttribute('width', '100%');
    svg.setAttribute('height', '155');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'Weekly Identification Credits used per day');

    daily.forEach(function (item, idx) {
      const val = Number(item.used || 0);
      const barH = Math.round((val / maxVal) * 95);
      const x = 18 + idx * 56;
      const y = 115 - barH;

      const rect = document.createElementNS(svgNS, 'rect');
      rect.setAttribute('x', String(x));
      rect.setAttribute('y', String(y));
      rect.setAttribute('width', '34');
      rect.setAttribute('height', String(Math.max(4, barH)));
      rect.setAttribute('rx', '6');
      rect.setAttribute('fill', val > 0 ? '#163828' : '#e7e5dc');
      svg.appendChild(rect);

      const valText = document.createElementNS(svgNS, 'text');
      valText.setAttribute('x', String(x + 17));
      valText.setAttribute('y', String(Math.max(14, y - 6)));
      valText.setAttribute('text-anchor', 'middle');
      valText.setAttribute('font-size', '11');
      valText.setAttribute('font-weight', '700');
      valText.setAttribute('fill', '#14281d');
      valText.textContent = String(val);
      svg.appendChild(valText);

      const dayText = document.createElementNS(svgNS, 'text');
      dayText.setAttribute('x', String(x + 17));
      dayText.setAttribute('y', '138');
      dayText.setAttribute('text-anchor', 'middle');
      dayText.setAttribute('font-size', '11');
      dayText.setAttribute('fill', '#6c756d');
      dayText.textContent = item.label || '';
      svg.appendChild(dayText);
    });

    container.appendChild(svg);
  }

  function renderApiHealthChart(apiStats) {
    const container = document.getElementById('apiHealthChart');
    const pill = document.getElementById('apiChartTotalPill');
    const total = Number((apiStats && apiStats.total) || 0);
    if (pill) pill.textContent = total + ' calls';
    if (!container) return;
    container.innerHTML = '';

    if (total === 0) {
      const empty = document.createElement('p');
      empty.className = 'chart-empty';
      empty.textContent = 'No identification or disease API calls logged yet.';
      container.appendChild(empty);
      return;
    }

    const ok = Number(apiStats.successful || 0);
    const fail = Number(apiStats.failed || 0);
    const byProvider = apiStats.by_provider || {};
    const rows = [
      { label: 'Successful Calls', count: ok, color: '#163828' },
      { label: 'Failed / Error Calls', count: fail, color: '#b43c3c' },
      {
        label: 'Pl@ntNet Success',
        count: Number((byProvider.plantnet && byProvider.plantnet.successful) || 0),
        color: '#45594c'
      },
      {
        label: 'Crop.health Success',
        count: Number((byProvider.kindwise && byProvider.kindwise.successful) || 0),
        color: '#94b99b'
      }
    ];

    const wrap = document.createElement('div');
    wrap.className = 'species-bars';
    rows.forEach(function (r) {
      const rowEl = document.createElement('div');
      rowEl.className = 'species-bar-row';

      const lbl = document.createElement('span');
      lbl.className = 'species-bar-label';
      lbl.textContent = r.label;

      const track = document.createElement('div');
      track.className = 'species-bar-track';
      const fill = document.createElement('div');
      fill.className = 'species-bar-fill';
      fill.style.width = Math.round((r.count / total) * 100) + '%';
      fill.style.backgroundColor = r.color;
      track.appendChild(fill);

      const cnt = document.createElement('span');
      cnt.className = 'species-bar-count';
      cnt.textContent = String(r.count);

      rowEl.appendChild(lbl);
      rowEl.appendChild(track);
      rowEl.appendChild(cnt);
      wrap.appendChild(rowEl);
    });
    container.appendChild(wrap);
  }

  function renderTopSpeciesChart(speciesList) {
    const container = document.getElementById('topSpeciesChart');
    const pill = document.getElementById('topSpeciesPill');
    const list = Array.isArray(speciesList) ? speciesList : [];
    if (pill) pill.textContent = list.length + ' species';
    if (!container) return;
    container.innerHTML = '';

    if (list.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'chart-empty';
      empty.textContent = 'No plant identifications recorded yet.';
      container.appendChild(empty);
      return;
    }

    const maxCount = Math.max(1, Number(list[0].count || 1));
    const wrap = document.createElement('div');
    wrap.className = 'species-bars';
    list.forEach(function (item) {
      const rowEl = document.createElement('div');
      rowEl.className = 'species-bar-row';

      const lbl = document.createElement('span');
      lbl.className = 'species-bar-label';
      lbl.textContent =
        item.common_name && item.common_name !== item.scientific_name
          ? item.common_name + ' (' + item.scientific_name + ')'
          : item.scientific_name;

      const track = document.createElement('div');
      track.className = 'species-bar-track';
      const fill = document.createElement('div');
      fill.className = 'species-bar-fill';
      fill.style.width = Math.round((Number(item.count || 0) / maxCount) * 100) + '%';
      track.appendChild(fill);

      const cnt = document.createElement('span');
      cnt.className = 'species-bar-count';
      cnt.textContent = String(item.count);

      rowEl.appendChild(lbl);
      rowEl.appendChild(track);
      rowEl.appendChild(cnt);
      wrap.appendChild(rowEl);
    });
    container.appendChild(wrap);
  }

  // ---------------------------------------------------------------------------
  // 1. Dashboard Overview
  // ---------------------------------------------------------------------------
  async function loadDashboard() {
    const tbody = document.getElementById('activityTableBody');
    const recordsPill = document.getElementById('recordsPill');
    const footerNote = document.getElementById('tableFooterNote');

    renderEmptyRow(tbody, 6, 'Loading dashboard metrics...');
    try {
      const [analytics, overview] = await Promise.all([
        apiJson('/api/admin/analytics'),
        apiJson('/api/admin/overview')
      ]);

      const u = analytics.users || {};
      const act = analytics.activity || {};
      const apiStats = analytics.api_requests || {};
      const weekly = analytics.weekly_credits || {};

      document.getElementById('kpiUsersValue').textContent = u.total + ' / ' + u.active;
      document.getElementById('kpiUsersSub').textContent =
        (u.suspended || 0) + ' suspended · ' + (u.admins || 0) + ' admin(s)';

      document.getElementById('kpiScansValue').textContent =
        String((act.identifications || 0) + (act.diagnoses || 0));
      document.getElementById('kpiScansSub').textContent =
        (act.identifications || 0) + ' plant IDs · ' + (act.diagnoses || 0) + ' diagnoses';

      document.getElementById('kpiCreditsUsedValue').textContent =
        String(weekly.used_last_7_days || 0);
      document.getElementById('kpiCreditsUsedSub').textContent = 'Committed last 7 days (IST)';

      document.getElementById('kpiApiSuccessValue').textContent =
        (apiStats.successful || 0) + ' / ' + (apiStats.failed || 0);
      document.getElementById('kpiApiSuccessSub').textContent =
        (apiStats.total || 0) + ' total AI API requests';

      document.getElementById('kpiSavedValue').textContent =
        (act.saved_plants || 0) + ' / ' + (act.saved_diseases || 0);
      document.getElementById('kpiSavedSub').textContent = 'Saved plants / Saved diseases';

      document.getElementById('kpiRemindersValue').textContent =
        (act.reminders_active || 0) + ' / ' + (act.reminders_completed || 0);
      document.getElementById('kpiRemindersSub').textContent = 'Active pending / Completed';

      renderWeeklyCreditsChart(weekly.daily || [], weekly.used_last_7_days || 0);
      renderApiHealthChart(apiStats);
      renderTopSpeciesChart(analytics.top_species || []);

      const users = Array.isArray(overview.users) ? overview.users : [];
      if (recordsPill) recordsPill.textContent = users.length + ' users';
      if (footerNote) {
        footerNote.textContent =
          'Live Supabase PostgreSQL metrics · ' +
          (act.saved_plants || 0) +
          ' saved plants · ' +
          (overview.counts ? overview.counts.contact_messages : 0) +
          ' feedback messages';
      }

      if (users.length === 0) {
        renderEmptyRow(tbody, 6, 'No registered users found.');
        return;
      }

      tbody.innerHTML = '';
      users.slice(0, 15).forEach(function (user) {
        const tr = document.createElement('tr');
        tr.appendChild(createCell(user.id, 'activity-table__id'));
        tr.appendChild(createCell(user.name + ' (' + user.email + ')', 'activity-table__name'));

        const roleTd = document.createElement('td');
        const roleKey = user.role === 'admin' ? 'admin' : 'user';
        roleTd.appendChild(createPill(user.role, 'role-pill role-pill--' + roleKey));
        tr.appendChild(roleTd);

        const statusTd = document.createElement('td');
        const isSuspended = user.account_status === 'suspended';
        statusTd.appendChild(
          createPill(
            user.account_status || 'active',
            'status-pill ' + (isSuspended ? 'status-pill--offline' : 'status-pill--online')
          )
        );
        tr.appendChild(statusTd);

        const totalCredits =
          Number(user.credits_remaining || 0) + Number(user.bonus_credits || 0);
        tr.appendChild(createCell(totalCredits + ' left'));
        tr.appendChild(
          createCell(formatTimestamp(user.last_login_at || user.created_at), 'activity-table__time')
        );
        tbody.appendChild(tr);
      });
    } catch (err) {
      renderEmptyRow(tbody, 6, err.message || 'Could not load dashboard.');
      showToast('error', err.message || 'Failed to load dashboard.');
    }
  }

  // ---------------------------------------------------------------------------
  // 2. Identification Credits Management
  // ---------------------------------------------------------------------------
  async function loadCreditsView() {
    const usersBody = document.getElementById('creditsUsersTableBody');
    const txBody = document.getElementById('creditsTxTableBody');
    const q = (document.getElementById('creditsSearchInput') || {}).value || '';
    const filter = (document.getElementById('creditsFilterSelect') || {}).value || 'all';

    renderEmptyRow(usersBody, 8, 'Loading Identification Credits...');
    try {
      const params = new URLSearchParams({ q: q.trim(), filter: filter });
      const data = await apiJson('/api/admin/credits?' + params.toString());

      const defInput = document.getElementById('globalDefaultLimitInput');
      if (defInput) defInput.value = String(data.default_weekly_credits || 10);

      const users = Array.isArray(data.users) ? data.users : [];
      document.getElementById('creditsUsersPill').textContent = users.length + ' users';

      if (users.length === 0) {
        renderEmptyRow(usersBody, 8, 'No users match the selected search or filter.');
      } else {
        usersBody.innerHTML = '';
        users.forEach(function (user) {
          const c = user.credits || {};
          const tr = document.createElement('tr');
          tr.appendChild(createCell(user.id, 'activity-table__id'));
          tr.appendChild(createCell(user.name + ' (' + user.email + ')', 'activity-table__name'));

          const statusTd = document.createElement('td');
          statusTd.appendChild(
            createPill(
              c.account_status || 'active',
              'status-pill ' +
                (c.account_status === 'suspended' ? 'status-pill--offline' : 'status-pill--online')
            )
          );
          tr.appendChild(statusTd);

          const remTd = document.createElement('td');
          const remVal = Number(c.remaining || 0);
          remTd.appendChild(
            createPill(
              remVal + ' left',
              'status-pill ' +
                (remVal === 0
                  ? 'status-pill--offline'
                  : remVal <= 2
                    ? 'status-pill--pending'
                    : 'status-pill--online')
            )
          );
          tr.appendChild(remTd);

          tr.appendChild(createCell('+' + Number(c.bonus_credits || 0)));
          tr.appendChild(
            createCell(
              c.custom_limit !== null && c.custom_limit !== undefined
                ? c.custom_limit + ' (custom)'
                : c.weekly_limit + ' (default)'
            )
          );
          tr.appendChild(createCell(c.next_reset_ist_label || '—', 'activity-table__time'));

          const actionsTd = document.createElement('td');
          actionsTd.className = 'activity-card__actions';

          const adjBtn = document.createElement('button');
          adjBtn.type = 'button';
          adjBtn.className = 'admin-action-btn admin-action-btn--sm admin-action-btn--primary';
          adjBtn.textContent = 'Adjust';
          adjBtn.addEventListener('click', function () {
            openCreditAdjustModal(user);
          });

          const limBtn = document.createElement('button');
          limBtn.type = 'button';
          limBtn.className = 'admin-action-btn admin-action-btn--sm';
          limBtn.textContent = 'Set Limit';
          limBtn.addEventListener('click', function () {
            openCreditLimitModal(user);
          });

          actionsTd.appendChild(adjBtn);
          actionsTd.appendChild(limBtn);
          tr.appendChild(actionsTd);
          usersBody.appendChild(tr);
        });
      }

      const txs = Array.isArray(data.transactions) ? data.transactions : [];
      document.getElementById('creditsTxPill').textContent = txs.length + ' transactions';
      if (txs.length === 0) {
        renderEmptyRow(txBody, 9, 'No credit transactions recorded yet.');
      } else {
        txBody.innerHTML = '';
        txs.forEach(function (tx) {
          const tr = document.createElement('tr');
          tr.appendChild(createCell(tx.id, 'activity-table__id'));
          tr.appendChild(createCell(tx.user_email || ('User #' + tx.user_id)));
          tr.appendChild(createCell(tx.action + ' (' + tx.status + ')'));
          tr.appendChild(createCell(tx.service));
          tr.appendChild(createCell((tx.amount > 0 ? '+' : '') + tx.amount));
          tr.appendChild(createCell(tx.source_bucket));
          tr.appendChild(createCell(tx.balance_after));
          tr.appendChild(createCell(tx.reason || '—'));
          tr.appendChild(createCell(formatTimestamp(tx.created_at), 'activity-table__time'));
          txBody.appendChild(tr);
        });
      }
    } catch (err) {
      renderEmptyRow(usersBody, 8, err.message || 'Could not load credits.');
      showToast('error', err.message || 'Failed to load credits.');
    }
  }

  function openCreditAdjustModal(user) {
    document.getElementById('creditModalUserId').value = String(user.id);
    document.getElementById('creditModalSubtitle').textContent =
      user.name + ' (' + user.email + ') · Current balance: ' + ((user.credits && user.credits.remaining) || 0);
    document.getElementById('creditReasonInput').value = '';
    document.getElementById('creditOpSelect').value = 'increase';
    document.getElementById('creditAmountGroup').hidden = false;
    document.getElementById('creditAdjustModal').hidden = false;
  }

  function openCreditLimitModal(user) {
    document.getElementById('limitModalUserId').value = String(user.id);
    document.getElementById('limitModalSubtitle').textContent =
      user.name + ' (' + user.email + ')';
    const customVal = user.credits ? user.credits.custom_limit : user.weekly_credit_limit;
    document.getElementById('limitValueInput').value =
      customVal !== null && customVal !== undefined ? String(customVal) : '';
    document.getElementById('creditLimitModal').hidden = false;
  }

  const creditOpSelect = document.getElementById('creditOpSelect');
  if (creditOpSelect) {
    creditOpSelect.addEventListener('change', function () {
      const grp = document.getElementById('creditAmountGroup');
      if (grp) grp.hidden = creditOpSelect.value === 'reset';
    });
  }

  const creditModalCancelBtn = document.getElementById('creditModalCancelBtn');
  if (creditModalCancelBtn) {
    creditModalCancelBtn.addEventListener('click', function () {
      document.getElementById('creditAdjustModal').hidden = true;
    });
  }

  const limitModalCancelBtn = document.getElementById('limitModalCancelBtn');
  if (limitModalCancelBtn) {
    limitModalCancelBtn.addEventListener('click', function () {
      document.getElementById('creditLimitModal').hidden = true;
    });
  }

  const creditAdjustForm = document.getElementById('creditAdjustForm');
  if (creditAdjustForm) {
    creditAdjustForm.addEventListener('submit', async function (e) {
      e.preventDefault();
      const userId = document.getElementById('creditModalUserId').value;
      const operation = document.getElementById('creditOpSelect').value;
      const amount = Number(document.getElementById('creditAmountInput').value || 0);
      const reason = document.getElementById('creditReasonInput').value.trim();

      try {
        await apiJson('/api/admin/credits/' + userId + '/adjust', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ operation: operation, amount: amount, reason: reason })
        });
        document.getElementById('creditAdjustModal').hidden = true;
        showToast('success', 'Identification Credits adjusted and logged.');
        await loadCreditsView();
      } catch (err) {
        showToast('error', err.message || 'Adjustment failed.');
      }
    });
  }

  const creditLimitForm = document.getElementById('creditLimitForm');
  if (creditLimitForm) {
    creditLimitForm.addEventListener('submit', async function (e) {
      e.preventDefault();
      const userId = document.getElementById('limitModalUserId').value;
      const rawVal = document.getElementById('limitValueInput').value.trim();
      const applyNow = document.getElementById('limitApplyNowCheck').checked;
      const reason = document.getElementById('limitReasonInput').value.trim();

      try {
        await apiJson('/api/admin/credits/' + userId + '/limit', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            weekly_credit_limit: rawVal === '' ? null : Number(rawVal),
            apply_immediately: applyNow,
            reason: reason
          })
        });
        document.getElementById('creditLimitModal').hidden = true;
        showToast('success', 'User weekly credit limit updated.');
        await loadCreditsView();
      } catch (err) {
        showToast('error', err.message || 'Failed to update weekly limit.');
      }
    });
  }

  const globalLimitForm = document.getElementById('globalLimitForm');
  if (globalLimitForm) {
    globalLimitForm.addEventListener('submit', async function (e) {
      e.preventDefault();
      const val = Number(document.getElementById('globalDefaultLimitInput').value);
      try {
        await apiJson('/api/admin/settings', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ default_weekly_credits: val })
        });
        showToast('success', 'Global default weekly limit updated to ' + val + '.');
        await loadCreditsView();
      } catch (err) {
        showToast('error', err.message || 'Failed to update default limit.');
      }
    });
  }

  const resetAllCreditsBtn = document.getElementById('resetAllCreditsBtn');
  if (resetAllCreditsBtn) {
    resetAllCreditsBtn.addEventListener('click', function () {
      openConfirm(
        'Reset All Weekly Credits',
        'This resets every user to their assigned weekly limit and expires temporary bonus credits and unused credits.',
        'Reset All Users',
        async function () {
          try {
            const res = await apiJson('/api/admin/credits/reset-all', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ reason: 'Admin-triggered weekly credit reset' })
            });
            showToast('success', res.message || 'Weekly reset complete.');
            await loadCreditsView();
          } catch (err) {
            showToast('error', err.message || 'Reset failed.');
          }
        }
      );
    });
  }

  const creditsSearchInput = document.getElementById('creditsSearchInput');
  const creditsFilterSelect = document.getElementById('creditsFilterSelect');
  if (creditsSearchInput) creditsSearchInput.addEventListener('input', loadCreditsView);
  if (creditsFilterSelect) creditsFilterSelect.addEventListener('change', loadCreditsView);

  // ---------------------------------------------------------------------------
  // 3. Users & Status
  // ---------------------------------------------------------------------------
  async function loadUsersView() {
    const tbody = document.getElementById('usersDirectoryTableBody');
    renderEmptyRow(tbody, 7, 'Loading users...');
    try {
      const data = await apiJson('/api/admin/credits');
      const users = Array.isArray(data.users) ? data.users : [];
      document.getElementById('usersListPill').textContent = users.length + ' users';

      if (users.length === 0) {
        renderEmptyRow(tbody, 7, 'No registered users found.');
        return;
      }

      tbody.innerHTML = '';
      users.forEach(function (user) {
        const c = user.credits || {};
        const tr = document.createElement('tr');
        tr.appendChild(createCell(user.id, 'activity-table__id'));
        tr.appendChild(createCell(user.name + ' (' + user.email + ')', 'activity-table__name'));
        tr.appendChild(createCell(user.phone || '—'));

        const roleTd = document.createElement('td');
        roleTd.appendChild(
          createPill(user.role, 'role-pill role-pill--' + (user.role === 'admin' ? 'admin' : 'user'))
        );
        tr.appendChild(roleTd);

        const isSuspended = c.account_status === 'suspended';
        const statusTd = document.createElement('td');
        statusTd.appendChild(
          createPill(
            c.account_status || 'active',
            'status-pill ' + (isSuspended ? 'status-pill--offline' : 'status-pill--online')
          )
        );
        tr.appendChild(statusTd);

        tr.appendChild(createCell((c.remaining || 0) + ' / ' + (c.weekly_limit || 10)));

        const actTd = document.createElement('td');
        actTd.className = 'activity-card__actions';

        const toggleBtn = document.createElement('button');
        toggleBtn.type = 'button';
        toggleBtn.className = 'admin-action-btn admin-action-btn--sm';
        toggleBtn.textContent = isSuspended ? 'Activate' : 'Suspend';
        toggleBtn.addEventListener('click', function () {
          const nextStatus = isSuspended ? 'active' : 'suspended';
          openConfirm(
            (isSuspended ? 'Activate' : 'Suspend') + ' User',
            'Change status for ' + user.email + ' to ' + nextStatus + '?',
            isSuspended ? 'Activate' : 'Suspend',
            async function () {
              try {
                await apiJson('/api/admin/users/' + user.id + '/status', {
                  method: 'PATCH',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ account_status: nextStatus })
                });
                showToast('success', 'Updated ' + user.email + ' to ' + nextStatus + '.');
                await loadUsersView();
              } catch (err) {
                showToast('error', err.message || 'Status update failed.');
              }
            }
          );
        });

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'admin-action-btn admin-action-btn--sm admin-action-btn--danger';
        delBtn.textContent = 'Delete';
        delBtn.addEventListener('click', function () {
          openConfirm(
            'Delete User',
            'Permanently delete ' + user.email + ' and their associated records?',
            'Delete User',
            async function () {
              try {
                await apiJson('/api/admin/records/user/' + user.id, { method: 'DELETE' });
                showToast('success', 'User deleted.');
                await loadUsersView();
              } catch (err) {
                showToast('error', err.message || 'Delete failed.');
              }
            }
          );
        });

        actTd.appendChild(toggleBtn);
        actTd.appendChild(delBtn);
        tr.appendChild(actTd);
        tbody.appendChild(tr);
      });
    } catch (err) {
      renderEmptyRow(tbody, 7, err.message || 'Failed to load users.');
    }
  }

  // ---------------------------------------------------------------------------
  // 4. Catalog & Care Management
  // ---------------------------------------------------------------------------
  async function loadCatalogView() {
    const spBody = document.getElementById('speciesTableBody');
    const disBody = document.getElementById('diseasesCatalogTableBody');
    renderEmptyRow(spBody, 6, 'Loading species...');
    renderEmptyRow(disBody, 6, 'Loading disease records...');

    try {
      const [spData, histData] = await Promise.all([
        apiJson('/api/admin/plants'),
        apiJson('/api/admin/history')
      ]);

      const species = Array.isArray(spData.plants) ? spData.plants : [];
      document.getElementById('speciesPill').textContent = species.length + ' species';

      if (species.length === 0) {
        renderEmptyRow(spBody, 6, 'No plant species cataloged yet.');
      } else {
        spBody.innerHTML = '';
        species.forEach(function (plant) {
          const tr = document.createElement('tr');
          tr.appendChild(createCell(plant.id, 'activity-table__id'));
          tr.appendChild(createCell(plant.scientific_name, 'activity-table__name'));
          tr.appendChild(createCell(plant.common_name || '—'));
          tr.appendChild(createCell(plant.family || '—'));
          tr.appendChild(createCell(plant.care_guideline ? 'Configured' : 'Default'));

          const actTd = document.createElement('td');
          actTd.className = 'activity-card__actions';
          const editBtn = document.createElement('button');
          editBtn.type = 'button';
          editBtn.className = 'admin-action-btn admin-action-btn--sm';
          editBtn.textContent = 'Edit / Care';
          editBtn.addEventListener('click', function () {
            openSpeciesCareModal(plant);
          });

          const delBtn = document.createElement('button');
          delBtn.type = 'button';
          delBtn.className = 'admin-action-btn admin-action-btn--sm admin-action-btn--danger';
          delBtn.textContent = 'Delete';
          delBtn.addEventListener('click', function () {
            openConfirm(
              'Delete Species',
              'Delete ' + plant.scientific_name + ' from the species catalog?',
              'Delete',
              async function () {
                try {
                  await apiJson('/api/admin/plants/' + plant.id, { method: 'DELETE' });
                  showToast('success', 'Species deleted.');
                  await loadCatalogView();
                } catch (err) {
                  showToast('error', err.message || 'Could not delete species.');
                }
              }
            );
          });

          actTd.appendChild(editBtn);
          actTd.appendChild(delBtn);
          tr.appendChild(actTd);
          spBody.appendChild(tr);
        });
      }

      const diagnoses = Array.isArray(histData.diagnoses) ? histData.diagnoses : [];
      document.getElementById('diseasesCatalogPill').textContent = diagnoses.length + ' records';
      if (diagnoses.length === 0) {
        renderEmptyRow(disBody, 6, 'No disease diagnosis records yet.');
      } else {
        disBody.innerHTML = '';
        diagnoses.forEach(function (diag) {
          const tr = document.createElement('tr');
          tr.appendChild(createCell(diag.id, 'activity-table__id'));
          tr.appendChild(createCell(diag.disease_name, 'activity-table__name'));
          tr.appendChild(createCell((diag.crop_name || 'Crop') + ' (' + diag.crop_health + ')'));
          tr.appendChild(createCell(diag.risk_level || '—'));
          tr.appendChild(
            createCell(diag.confidence != null ? Number(diag.confidence).toFixed(1) + '%' : '—')
          );
          const actTd = document.createElement('td');
          const delBtn = document.createElement('button');
          delBtn.type = 'button';
          delBtn.className = 'admin-action-btn admin-action-btn--sm admin-action-btn--danger';
          delBtn.textContent = 'Delete';
          delBtn.addEventListener('click', function () {
            openConfirm(
              'Delete Disease Record',
              'Delete diagnosis #' + diag.id + ' (' + diag.disease_name + ')?',
              'Delete',
              async function () {
                try {
                  await apiJson('/api/admin/diseases/' + diag.id, { method: 'DELETE' });
                  showToast('success', 'Disease diagnosis deleted.');
                  await loadCatalogView();
                } catch (err) {
                  showToast('error', err.message || 'Delete failed.');
                }
              }
            );
          });
          actTd.appendChild(delBtn);
          tr.appendChild(actTd);
          disBody.appendChild(tr);
        });
      }
    } catch (err) {
      renderEmptyRow(spBody, 6, err.message || 'Failed to load catalog.');
    }
  }

  function openSpeciesCareModal(plant) {
    const cg = (plant && plant.care_guideline) || {};
    document.getElementById('speciesModalPlantId').value = plant ? String(plant.id) : '';
    document.getElementById('spSciInput').value = plant ? plant.scientific_name || '' : '';
    document.getElementById('spCommonInput').value = plant ? plant.common_name || '' : '';
    document.getElementById('spFamilyInput').value = plant ? plant.family || '' : '';
    document.getElementById('spWaterInput').value = cg.watering_frequency || '';
    document.getElementById('spSunInput').value = cg.sunlight || '';
    document.getElementById('spSoilInput').value = cg.soil_type || '';
    document.getElementById('spNotesInput').value = cg.notes || '';
    document.getElementById('speciesCareModal').hidden = false;
  }

  const openAddSpeciesBtn = document.getElementById('openAddSpeciesBtn');
  if (openAddSpeciesBtn) {
    openAddSpeciesBtn.addEventListener('click', function () {
      openSpeciesCareModal(null);
    });
  }

  const speciesModalCancelBtn = document.getElementById('speciesModalCancelBtn');
  if (speciesModalCancelBtn) {
    speciesModalCancelBtn.addEventListener('click', function () {
      document.getElementById('speciesCareModal').hidden = true;
    });
  }

  const speciesCareForm = document.getElementById('speciesCareForm');
  if (speciesCareForm) {
    speciesCareForm.addEventListener('submit', async function (e) {
      e.preventDefault();
      const existingId = document.getElementById('speciesModalPlantId').value;
      const plantPayload = {
        scientific_name: document.getElementById('spSciInput').value.trim(),
        common_name: document.getElementById('spCommonInput').value.trim(),
        family: document.getElementById('spFamilyInput').value.trim()
      };
      const carePayload = {
        watering_frequency: document.getElementById('spWaterInput').value.trim(),
        sunlight: document.getElementById('spSunInput').value.trim(),
        soil_type: document.getElementById('spSoilInput').value.trim(),
        notes: document.getElementById('spNotesInput').value.trim()
      };

      try {
        let plantId = existingId;
        if (existingId) {
          await apiJson('/api/admin/plants/' + existingId, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(plantPayload)
          });
        } else {
          const created = await apiJson('/api/admin/plants', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(plantPayload)
          });
          plantId = created.plant.id;
        }
        await apiJson('/api/admin/plants/' + plantId + '/care', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(carePayload)
        });
        document.getElementById('speciesCareModal').hidden = true;
        showToast('success', 'Species and care guideline saved.');
        await loadCatalogView();
      } catch (err) {
        showToast('error', err.message || 'Could not save species.');
      }
    });
  }

  // ---------------------------------------------------------------------------
  // 5. History, API Monitoring & CSV Reports
  // ---------------------------------------------------------------------------
  async function loadMonitoringView() {
    const apiBody = document.getElementById('apiLogsTableBody');
    const scansBody = document.getElementById('scansHistoryTableBody');
    renderEmptyRow(apiBody, 9, 'Loading API logs...');
    renderEmptyRow(scansBody, 6, 'Loading identification history...');

    try {
      const [usageData, histData] = await Promise.all([
        apiJson('/api/admin/api-usage'),
        apiJson('/api/admin/history')
      ]);

      const logs = Array.isArray(usageData.logs) ? usageData.logs : [];
      document.getElementById('apiLogsPill').textContent = logs.length + ' logs';
      if (logs.length === 0) {
        renderEmptyRow(apiBody, 9, 'No API requests recorded yet.');
      } else {
        apiBody.innerHTML = '';
        logs.forEach(function (log) {
          const tr = document.createElement('tr');
          tr.appendChild(createCell(log.id, 'activity-table__id'));
          tr.appendChild(createCell(log.endpoint, 'activity-table__name'));
          tr.appendChild(createCell(log.provider));
          tr.appendChild(createCell(log.user_email || 'Guest'));
          tr.appendChild(createCell(log.http_status));
          const outTd = document.createElement('td');
          outTd.appendChild(
            createPill(
              log.success ? 'Success' : 'Failed',
              'status-pill ' + (log.success ? 'status-pill--online' : 'status-pill--offline')
            )
          );
          tr.appendChild(outTd);
          tr.appendChild(createCell(log.credit_deducted ? '-1' : '0'));
          tr.appendChild(createCell(log.latency_ms != null ? log.latency_ms + ' ms' : '—'));
          tr.appendChild(createCell(formatTimestamp(log.created_at), 'activity-table__time'));
          apiBody.appendChild(tr);
        });
      }

      const scans = Array.isArray(histData.scans) ? histData.scans : [];
      document.getElementById('scansHistoryPill').textContent = scans.length + ' scans';
      if (scans.length === 0) {
        renderEmptyRow(scansBody, 6, 'No plant identifications recorded yet.');
      } else {
        scansBody.innerHTML = '';
        scans.forEach(function (s) {
          const tr = document.createElement('tr');
          tr.appendChild(createCell(s.id, 'activity-table__id'));
          tr.appendChild(createCell(s.user_email || 'Guest'));
          tr.appendChild(createCell(s.common_name || '—', 'activity-table__name'));
          tr.appendChild(createCell(s.scientific_name));
          tr.appendChild(
            createCell(s.confidence != null ? Number(s.confidence).toFixed(1) + '%' : '—')
          );
          tr.appendChild(createCell(formatTimestamp(s.identified_at), 'activity-table__time'));
          scansBody.appendChild(tr);
        });
      }
    } catch (err) {
      renderEmptyRow(apiBody, 9, err.message || 'Failed to load monitoring logs.');
    }
  }

  document.querySelectorAll('[data-export-report]').forEach(function (btn) {
    btn.addEventListener('click', async function () {
      const reportType = btn.getAttribute('data-export-report');
      if (!apiConfig || !apiConfig.getToken()) return;
      try {
        const res = await apiConfig.authFetch('/api/admin/export/' + reportType);
        if (!res.ok) throw new Error('CSV export failed.');
        const blob = await res.blob();
        const url = window.URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = 'greenguard-' + reportType + '.csv';
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.URL.revokeObjectURL(url);
        showToast('success', 'Exported greenguard-' + reportType + '.csv');
      } catch (err) {
        showToast('error', err.message || 'Could not export CSV.');
      }
    });
  });

  // ---------------------------------------------------------------------------
  // 6. Feedback & Announcements
  // ---------------------------------------------------------------------------
  async function loadFeedbackView() {
    const annBody = document.getElementById('announcementsTableBody');
    const fbBody = document.getElementById('feedbackTableBody');
    renderEmptyRow(annBody, 5, 'Loading announcements...');
    renderEmptyRow(fbBody, 6, 'Loading feedback...');

    try {
      const [annData, overview] = await Promise.all([
        apiJson('/api/admin/announcements'),
        apiJson('/api/admin/overview')
      ]);

      const anns = Array.isArray(annData.announcements) ? annData.announcements : [];
      document.getElementById('announcementsPill').textContent = anns.length + ' notices';
      if (anns.length === 0) {
        renderEmptyRow(annBody, 5, 'No announcements published yet.');
      } else {
        annBody.innerHTML = '';
        anns.forEach(function (ann) {
          const tr = document.createElement('tr');
          tr.appendChild(createCell(ann.id, 'activity-table__id'));
          tr.appendChild(createCell(ann.title + ' — ' + ann.message, 'activity-table__name'));
          tr.appendChild(createCell(ann.level));
          const actTd = document.createElement('td');
          actTd.appendChild(
            createPill(
              ann.is_active ? 'Active' : 'Inactive',
              'status-pill ' + (ann.is_active ? 'status-pill--online' : 'status-pill--local')
            )
          );
          tr.appendChild(actTd);

          const btnsTd = document.createElement('td');
          btnsTd.className = 'activity-card__actions';
          const toggleBtn = document.createElement('button');
          toggleBtn.type = 'button';
          toggleBtn.className = 'admin-action-btn admin-action-btn--sm';
          toggleBtn.textContent = ann.is_active ? 'Deactivate' : 'Activate';
          toggleBtn.addEventListener('click', async function () {
            await apiJson('/api/admin/announcements/' + ann.id, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ is_active: !ann.is_active })
            });
            showToast('success', 'Announcement updated.');
            await loadFeedbackView();
          });

          const delBtn = document.createElement('button');
          delBtn.type = 'button';
          delBtn.className = 'admin-action-btn admin-action-btn--sm admin-action-btn--danger';
          delBtn.textContent = 'Delete';
          delBtn.addEventListener('click', function () {
            openConfirm('Delete Announcement', 'Remove "' + ann.title + '"?', 'Delete', async function () {
              await apiJson('/api/admin/announcements/' + ann.id, { method: 'DELETE' });
              showToast('success', 'Announcement deleted.');
              await loadFeedbackView();
            });
          });
          btnsTd.appendChild(toggleBtn);
          btnsTd.appendChild(delBtn);
          tr.appendChild(btnsTd);
          annBody.appendChild(tr);
        });
      }

      const msgs = Array.isArray(overview.contact_messages) ? overview.contact_messages : [];
      document.getElementById('feedbackPill').textContent = msgs.length + ' messages';
      if (msgs.length === 0) {
        renderEmptyRow(fbBody, 6, 'No contact feedback messages yet.');
      } else {
        fbBody.innerHTML = '';
        msgs.forEach(function (msg) {
          const tr = document.createElement('tr');
          tr.appendChild(createCell(msg.id, 'activity-table__id'));
          tr.appendChild(createCell(msg.name + ' (' + msg.email + ')', 'activity-table__name'));
          tr.appendChild(createCell(msg.topic || 'General'));
          tr.appendChild(createCell(msg.message));

          const statusTd = document.createElement('td');
          const select = document.createElement('select');
          select.className = 'form-control';
          ['New', 'In Progress', 'Resolved'].forEach(function (st) {
            const opt = document.createElement('option');
            opt.value = st;
            opt.textContent = st;
            opt.selected = msg.status === st;
            select.appendChild(opt);
          });
          statusTd.appendChild(select);
          tr.appendChild(statusTd);

          const actTd = document.createElement('td');
          const saveBtn = document.createElement('button');
          saveBtn.type = 'button';
          saveBtn.className = 'admin-action-btn admin-action-btn--sm admin-action-btn--primary';
          saveBtn.textContent = 'Update';
          saveBtn.addEventListener('click', async function () {
            await apiJson('/api/admin/contact-messages/' + msg.id, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ status: select.value })
            });
            showToast('success', 'Feedback #' + msg.id + ' marked ' + select.value + '.');
          });
          actTd.appendChild(saveBtn);
          tr.appendChild(actTd);
          fbBody.appendChild(tr);
        });
      }
    } catch (err) {
      renderEmptyRow(annBody, 5, err.message || 'Failed to load feedback view.');
    }
  }

  const announcementForm = document.getElementById('announcementForm');
  if (announcementForm) {
    announcementForm.addEventListener('submit', async function (e) {
      e.preventDefault();
      try {
        await apiJson('/api/admin/announcements', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: document.getElementById('annTitleInput').value.trim(),
            level: document.getElementById('annLevelSelect').value,
            message: document.getElementById('annMessageInput').value.trim(),
            is_active: true
          })
        });
        announcementForm.reset();
        showToast('success', 'Announcement published.');
        await loadFeedbackView();
      } catch (err) {
        showToast('error', err.message || 'Could not publish announcement.');
      }
    });
  }

  // ---------------------------------------------------------------------------
  // 7. System Settings & Audit Logs
  // ---------------------------------------------------------------------------
  async function loadSettingsView() {
    const auditBody = document.getElementById('auditLogsTableBody');
    renderEmptyRow(auditBody, 6, 'Loading audit logs...');
    try {
      const [settingsRes, auditRes] = await Promise.all([
        apiJson('/api/admin/settings'),
        apiJson('/api/admin/audit-logs')
      ]);

      const cfg = settingsRes.settings || {};
      document.getElementById('settingsDefaultCreditsInput').value = String(
        cfg.default_weekly_credits != null ? cfg.default_weekly_credits : 10
      );
      document.getElementById('settingsMaintenanceToggle').checked = Boolean(cfg.maintenance_mode);
      document.getElementById('settingsMaintenanceMsgInput').value = cfg.maintenance_message || '';

      const logs = Array.isArray(auditRes.logs) ? auditRes.logs : [];
      document.getElementById('auditLogsPill').textContent = logs.length + ' entries';
      if (logs.length === 0) {
        renderEmptyRow(auditBody, 6, 'No audit events recorded yet.');
      } else {
        auditBody.innerHTML = '';
        logs.forEach(function (log) {
          const tr = document.createElement('tr');
          tr.appendChild(createCell(log.id, 'activity-table__id'));
          tr.appendChild(createCell(log.admin_email || 'System', 'activity-table__name'));
          tr.appendChild(createCell(log.action));
          tr.appendChild(createCell(log.target_type + (log.target_id ? ' #' + log.target_id : '')));
          tr.appendChild(createCell(log.details || '—'));
          tr.appendChild(createCell(formatTimestamp(log.created_at), 'activity-table__time'));
          auditBody.appendChild(tr);
        });
      }
    } catch (err) {
      renderEmptyRow(auditBody, 6, err.message || 'Failed to load settings.');
    }
  }

  const systemSettingsForm = document.getElementById('systemSettingsForm');
  if (systemSettingsForm) {
    systemSettingsForm.addEventListener('submit', function (e) {
      e.preventDefault();
      const defaultCredits = Number(document.getElementById('settingsDefaultCreditsInput').value);
      const maintMode = document.getElementById('settingsMaintenanceToggle').checked;
      const maintMsg = document.getElementById('settingsMaintenanceMsgInput').value.trim();

      const saveFn = async function () {
        try {
          await apiJson('/api/admin/settings', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              default_weekly_credits: defaultCredits,
              maintenance_mode: maintMode,
              maintenance_message: maintMsg
            })
          });
          showToast('success', 'System settings updated.');
          await loadSettingsView();
        } catch (err) {
          showToast('error', err.message || 'Failed to save settings.');
        }
      };

      if (maintMode) {
        openConfirm(
          'Enable Maintenance Mode',
          'Maintenance mode pauses Plant Identification and Disease Detection for non-admin users. Continue?',
          'Enable Maintenance',
          saveFn
        );
      } else {
        saveFn();
      }
    });
  }

  // ---------------------------------------------------------------------------
  // View Switching & Boot
  // ---------------------------------------------------------------------------
  function activateView(viewName) {
    const valid = ['dashboard', 'credits', 'users', 'catalog', 'monitoring', 'feedback', 'settings'];
    activeView = valid.indexOf(viewName) !== -1 ? viewName : 'dashboard';

    navLinks.forEach(function (link) {
      const match = link.getAttribute('data-admin-view') === activeView;
      link.classList.toggle('is-active', match);
      if (match) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });

    viewSections.forEach(function (section) {
      section.hidden = section.getAttribute('data-view') !== activeView;
    });

    if (adminSidebar && adminSidebar.classList.contains('is-open')) {
      adminSidebar.classList.remove('is-open');
      if (adminSidebarToggle) adminSidebarToggle.setAttribute('aria-expanded', 'false');
    }

    if (activeView === 'dashboard') loadDashboard();
    if (activeView === 'credits') loadCreditsView();
    if (activeView === 'users') loadUsersView();
    if (activeView === 'catalog') loadCatalogView();
    if (activeView === 'monitoring') loadMonitoringView();
    if (activeView === 'feedback') loadFeedbackView();
    if (activeView === 'settings') loadSettingsView();
  }

  navLinks.forEach(function (link) {
    link.addEventListener('click', function (e) {
      e.preventDefault();
      const target = link.getAttribute('data-admin-view') || 'dashboard';
      window.location.hash = target;
    });
  });

  window.addEventListener('hashchange', function () {
    activateView((window.location.hash || '#dashboard').replace('#', ''));
  });

  if (adminSidebarToggle && adminSidebar) {
    adminSidebarToggle.addEventListener('click', function () {
      const isOpen = adminSidebar.classList.toggle('is-open');
      adminSidebarToggle.setAttribute('aria-expanded', String(isOpen));
    });
  }

  [
    ['refreshDashboardBtn', loadDashboard],
    ['refreshCreditsBtn', loadCreditsView],
    ['refreshUsersBtn', loadUsersView],
    ['refreshCatalogBtn', loadCatalogView],
    ['refreshMonitoringBtn', loadMonitoringView],
    ['refreshFeedbackBtn', loadFeedbackView],
    ['refreshSettingsBtn', loadSettingsView]
  ].forEach(function (pair) {
    const btn = document.getElementById(pair[0]);
    if (btn) btn.addEventListener('click', pair[1]);
  });

  if (adminLogoutBtn) {
    adminLogoutBtn.addEventListener('click', async function () {
      try {
        if (apiConfig) await apiConfig.authFetch('/api/auth/logout', { method: 'POST' });
      } catch (_) {
        // Ignore logout errors
      }
      if (apiConfig) apiConfig.clearSession();
      window.location.href = 'signin.html';
    });
  }

  const currentUser = apiConfig && apiConfig.getCurrentUser ? apiConfig.getCurrentUser() : null;
  if (adminWelcomeTitle && currentUser && currentUser.name) {
    adminWelcomeTitle.textContent = 'Welcome, ' + currentUser.name;
  }

  function applyResponsiveTableLabels(table) {
    const headers = Array.from(table.querySelectorAll('thead th')).map(function (th) {
      return th.textContent.trim();
    });
    table.querySelectorAll('tbody tr').forEach(function (tr) {
      Array.from(tr.children).forEach(function (td, idx) {
        if (td.tagName === 'TD' && !td.classList.contains('activity-table__empty') && headers[idx]) {
          td.setAttribute('data-label', headers[idx]);
        }
      });
    });
  }

  document.querySelectorAll('.activity-table').forEach(function (table) {
    applyResponsiveTableLabels(table);
    const tbody = table.querySelector('tbody');
    if (tbody && window.MutationObserver) {
      const observer = new MutationObserver(function () {
        applyResponsiveTableLabels(table);
      });
      observer.observe(tbody, { childList: true });
    }
  });

  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    document.querySelectorAll('.admin-modal').forEach(function (m) {
      if (!m.hidden) m.hidden = true;
    });
    if (adminSidebar && adminSidebar.classList.contains('is-open')) {
      adminSidebar.classList.remove('is-open');
      if (adminSidebarToggle) adminSidebarToggle.setAttribute('aria-expanded', 'false');
    }
  });

  activateView((window.location.hash || '#dashboard').replace('#', '') || 'dashboard');
})();
