/**
 * Plant World (GreenGuard) â€” Admin Operations & Analytics Controller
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
    if (!isoText) return 'â€”';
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
    td.textContent = text == null || text === '' ? 'â€”' : String(text);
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

  const confirmCancelBtn = document.getElementById('confirmModalCancelBtn');
  const confirmProceedBtn = document.getElementById('confirmModalProceedBtn');
  if (confirmCancelBtn) confirmCancelBtn.addEventListener('click', closeConfirm);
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

})();
