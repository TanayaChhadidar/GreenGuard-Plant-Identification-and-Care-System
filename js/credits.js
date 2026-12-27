/**
 * Plant World (GreenGuard) — Shared Identification Credits & System Status Widget
 * Displays weekly Identification Credits, progress bar, bonus credits, Monday 12:00 AM IST
 * reset schedule, disables AI scan buttons when exhausted/suspended/under maintenance,
 * and renders active system announcements.
 */

(function () {
  'use strict';

  const apiConfig = window.PLANT_WORLD_API;
  const widgetEl = document.getElementById('idCreditsWidget');
  const backToAdminBtn = document.getElementById('backToAdminBtn');
  const actionBtn = document.getElementById('identifyBtn') || document.getElementById('detectBtn');

  function syncAdminBackButton() {
    if (!backToAdminBtn) return;
    const token = apiConfig && apiConfig.getToken ? apiConfig.getToken() : '';
    const user = apiConfig && apiConfig.getCurrentUser ? apiConfig.getCurrentUser() : null;
    const isAdmin = Boolean(token && user && String(user.role || '').toLowerCase() === 'admin');
    backToAdminBtn.hidden = !isAdmin;
  }
  const actionLabel =
    document.getElementById('identifyBtnLabel') || document.getElementById('detectBtnLabel');
  const defaultActionText = actionLabel ? actionLabel.textContent : '';

  let latestCredits = null;
  let latestStatus = null;

  function computeNextMondayIstLabel() {
    const now = new Date();
    const istOffsetMs = 5.5 * 60 * 60 * 1000;
    const istNow = new Date(now.getTime() + istOffsetMs);
    const day = istNow.getUTCDay(); // 0=Sun .. 6=Sat
    const daysToMon = day === 0 ? 1 : 8 - day;
    const nextMon = new Date(istNow.getTime() + daysToMon * 86400000);
    const formatted = nextMon.toLocaleDateString('en-IN', {
      timeZone: 'UTC',
      weekday: 'short',
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    });
    return formatted + ' · 12:00 AM IST';
  }

  function renderSystemNotices(statusData) {
    latestStatus = statusData || null;
    const mainEl = document.querySelector('.app-main');
    if (!mainEl) return;

    let container = document.getElementById('systemNoticesContainer');
    if (!container) {
      container = document.createElement('div');
      container.id = 'systemNoticesContainer';
      container.className = 'system-notices';
      mainEl.insertBefore(container, mainEl.firstChild);
    }
    container.innerHTML = '';

    if (statusData && statusData.maintenance_mode) {
      const mBar = document.createElement('div');
      mBar.className = 'system-notice-bar system-notice-bar--maintenance';
      const strong = document.createElement('strong');
      strong.textContent = 'Maintenance Mode: ';
      mBar.appendChild(strong);
      mBar.appendChild(
        document.createTextNode(
          statusData.maintenance_message ||
            'Plant identification & disease diagnosis are temporarily paused.'
        )
      );
      container.appendChild(mBar);
    }

    const announcements =
      statusData && Array.isArray(statusData.announcements) ? statusData.announcements : [];
    announcements.forEach(function (item) {
      const bar = document.createElement('div');
      const level = item.level === 'warning' || item.level === 'maintenance' ? item.level : 'info';
      bar.className = 'system-notice-bar system-notice-bar--' + level;
      const titleEl = document.createElement('strong');
      titleEl.textContent = (item.title || 'Notice') + ': ';
      bar.appendChild(titleEl);
      bar.appendChild(document.createTextNode(item.message || ''));
      container.appendChild(bar);
    });
  }

  function isBlocked() {
    if (latestStatus && latestStatus.maintenance_mode) {
      const user = apiConfig && apiConfig.getCurrentUser ? apiConfig.getCurrentUser() : null;
      if (!user || String(user.role || '').toLowerCase() !== 'admin') {
        return true;
      }
    }
    if (latestCredits) {
      if (latestCredits.account_status && latestCredits.account_status !== 'active') return true;
      if (Number(latestCredits.remaining) <= 0) return true;
    }
    return false;
  }

  function getBlockReason() {
    if (latestStatus && latestStatus.maintenance_mode) {
      return (
        latestStatus.maintenance_message ||
        'GreenGuard is currently in maintenance mode. Please try again later.'
      );
    }
    if (latestCredits && latestCredits.account_status && latestCredits.account_status !== 'active') {
      return 'Your account is suspended. Please contact an administrator.';
    }
    if (latestCredits && Number(latestCredits.remaining) <= 0) {
      return (
        'Your weekly Identification Credits are exhausted. Next reset: ' +
        (latestCredits.next_reset_ist_label || computeNextMondayIstLabel()) +
        '.'
      );
    }
    return '';
  }

  function syncActionButton() {
    if (!actionBtn) return;
    const blocked = isBlocked();
    actionBtn.disabled = blocked;
    if (actionLabel && defaultActionText) {
      if (latestStatus && latestStatus.maintenance_mode && blocked) {
        actionLabel.textContent = 'Unavailable (Maintenance)';
      } else if (latestCredits && latestCredits.account_status === 'suspended') {
        actionLabel.textContent = 'Account Suspended';
      } else if (latestCredits && Number(latestCredits.remaining) <= 0) {
        actionLabel.textContent = 'No Identification Credits Left';
      } else {
        actionLabel.textContent = defaultActionText;
      }
    }
  }

  function renderWidget(creditsData, isGuest) {
    latestCredits = creditsData || null;
    syncActionButton();
    if (!widgetEl) return;

    widgetEl.innerHTML = '';

    const header = document.createElement('div');
    header.className = 'credits-card__header';

    const title = document.createElement('span');
    title.className = 'credits-card__title';
    title.textContent = 'Identification Credits';
    header.appendChild(title);

    if (isGuest) {
      const guestPill = document.createElement('span');
      guestPill.className = 'credits-pill';
      const defLimit =
        (latestStatus && latestStatus.default_weekly_credits) || 10;
      guestPill.textContent = defLimit + ' / week';
      header.appendChild(guestPill);
      widgetEl.appendChild(header);

      const guestNote = document.createElement('p');
      guestNote.className = 'credits-card__note';
      guestNote.textContent =
        'Sign in to track your weekly Identification Credits across Plant Identifier & Disease Detection. ';
      const signInLink = document.createElement('a');
      signInLink.href = 'signin.html';
      signInLink.className = 'credits-card__link';
      signInLink.textContent = 'Sign in →';
      guestNote.appendChild(signInLink);
      widgetEl.appendChild(guestNote);

      const resetRow = document.createElement('p');
      resetRow.className = 'credits-card__reset';
      resetRow.textContent = 'Resets every Monday · ' + computeNextMondayIstLabel();
      widgetEl.appendChild(resetRow);
      return;
    }

    const remaining = Math.max(0, Number(creditsData.remaining || 0));
    const weeklyLimit = Math.max(0, Number(creditsData.weekly_limit || 10));
    const bonus = Math.max(0, Number(creditsData.bonus_credits || 0));
    const capacity = Math.max(1, Number(creditsData.total_capacity || weeklyLimit || 1));
    const pct = Math.min(100, Math.round((remaining / capacity) * 100));

    const badgeGroup = document.createElement('div');
    badgeGroup.className = 'credits-card__badges';

    if (bonus > 0) {
      const bonusPill = document.createElement('span');
      bonusPill.className = 'credits-pill credits-pill--bonus';
      bonusPill.textContent = '+' + bonus + ' bonus';
      badgeGroup.appendChild(bonusPill);
    }

    const countPill = document.createElement('span');
    countPill.className =
      'credits-pill' +
      (remaining <= 0
        ? ' credits-pill--empty'
        : remaining <= 2
          ? ' credits-pill--low'
          : '');
    countPill.textContent = remaining + ' / ' + weeklyLimit + ' left';
    badgeGroup.appendChild(countPill);

    header.appendChild(badgeGroup);
    widgetEl.appendChild(header);

    const track = document.createElement('div');
    track.className = 'credits-progress';
    track.setAttribute('role', 'progressbar');
    track.setAttribute('aria-label', 'Identification Credits remaining');
    track.setAttribute('aria-valuemin', '0');
    track.setAttribute('aria-valuemax', String(capacity));
    track.setAttribute('aria-valuenow', String(remaining));

    const fill = document.createElement('div');
    fill.className =
      'credits-progress__fill' +
      (remaining <= 0
        ? ' is-empty'
        : remaining <= 2
          ? ' is-low'
          : '');
    fill.style.width = pct + '%';
    track.appendChild(fill);
    widgetEl.appendChild(track);

    const metaRow = document.createElement('div');
    metaRow.className = 'credits-card__meta';

    const resetText = document.createElement('span');
    resetText.className = 'credits-card__reset';
    resetText.textContent =
      'Next reset: ' + (creditsData.next_reset_ist_label || computeNextMondayIstLabel());
    metaRow.appendChild(resetText);

    if (bonus > 0) {
      const bonusNote = document.createElement('span');
      bonusNote.className = 'credits-card__bonus-note';
      bonusNote.textContent = 'Bonus expires at reset';
      metaRow.appendChild(bonusNote);
    }
    widgetEl.appendChild(metaRow);

    if (remaining <= 0 || (creditsData.account_status && creditsData.account_status !== 'active')) {
      const warn = document.createElement('p');
      warn.className = 'credits-card__warning';
      warn.textContent =
        creditsData.account_status && creditsData.account_status !== 'active'
          ? 'Account suspended. Identification and diagnosis are disabled.'
          : 'Weekly Identification Credits exhausted. Your saved plants, diseases, care guides & reminders remain accessible.';
      widgetEl.appendChild(warn);
    }
  }

  async function refresh() {
    syncAdminBackButton();
    if (!apiConfig) return;
    try {
      const statusRes = await fetch(apiConfig.getBaseUrl() + '/api/system/status');
      if (statusRes.ok) {
        const statusData = await statusRes.json();
        renderSystemNotices(statusData);
      }
    } catch (_) {
      // Ignore offline status poll
    }

    const token = apiConfig.getToken ? apiConfig.getToken() : '';
    if (!token) {
      renderWidget(null, true);
      return;
    }

    try {
      const res = await apiConfig.authFetch('/api/credits');
      if (res.status === 401) {
        apiConfig.clearSession();
        syncAdminBackButton();
        renderWidget(null, true);
        return;
      }
      if (res.status === 403) {
        const body = await res.json().catch(function () { return {}; });
        renderWidget(
          {
            remaining: 0,
            weekly_limit: 10,
            bonus_credits: 0,
            account_status: 'suspended'
          },
          false
        );
        if (body.error && widgetEl) {
          const w = widgetEl.querySelector('.credits-card__warning');
          if (w) w.textContent = body.error;
        }
        return;
      }
      if (res.ok) {
        const data = await res.json();
        if (data.credits) {
          renderWidget(data.credits, false);
        }
      }
    } catch (_) {
      // Ignore transient network errors
    }
  }

  function update(creditsObj) {
    if (!creditsObj) return;
    renderWidget(creditsObj, false);
  }

  window.PLANT_WORLD_CREDITS = {
    refresh: refresh,
    update: update,
    isBlocked: isBlocked,
    getBlockReason: getBlockReason
  };

  refresh();
})();
