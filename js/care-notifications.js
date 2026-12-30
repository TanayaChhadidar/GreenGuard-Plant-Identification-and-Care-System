/**
 * Plant World (GreenGuard) — In-App Care Reminder Notification Popup
 * Checks the authenticated user's pending reminders (/api/reminders) and displays
 * a non-intrusive floating notification card on the homepage and app pages when
 * any plant care task is Due Today or Overdue.
 */

(function () {
  'use strict';

  const apiConfig = window.PLANT_WORLD_API;
  const SNOOZE_KEY = 'plantWorld_carePopupSnoozeUntil';
  const SESSION_DISMISS_KEY = 'plantWorld_carePopupDismissed';

  function getTodayIso() {
    const now = new Date();
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    return yyyy + '-' + mm + '-' + dd;
  }

  function isSuppressed() {
    try {
      if (sessionStorage.getItem(SESSION_DISMISS_KEY) === '1') return true;
      const snoozeUntil = Number(localStorage.getItem(SNOOZE_KEY) || 0);
      if (snoozeUntil && Date.now() < snoozeUntil) return true;
    } catch (_) {
      // Ignore storage errors
    }
    return false;
  }

  function buildBellSvg() {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('width', '16');
    svg.setAttribute('height', '16');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');

    const path1 = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path1.setAttribute('d', 'M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9');
    const path2 = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path2.setAttribute('d', 'M13.73 21a2 2 0 0 1-3.46 0');
    svg.appendChild(path1);
    svg.appendChild(path2);
    return svg;
  }

  function buildLeafSvg() {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('width', '15');
    svg.setAttribute('height', '15');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');

    const path1 = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path1.setAttribute(
      'd',
      'M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z'
    );
    const path2 = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path2.setAttribute('d', 'M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12');
    svg.appendChild(path1);
    svg.appendChild(path2);
    return svg;
  }

  function removePopup(popup) {
    if (popup && popup.parentNode) {
      popup.parentNode.removeChild(popup);
    }
  }

  function renderCarePopup(dueItems, todayIso) {
    const existing = document.getElementById('careNotificationPopup');
    if (existing) removePopup(existing);
    if (!dueItems.length) return;

    const popup = document.createElement('aside');
    popup.id = 'careNotificationPopup';
    popup.className = 'care-toast-popup';
    popup.setAttribute('role', 'dialog');
    popup.setAttribute('aria-label', 'Care reminder notifications');

    // Header
    const header = document.createElement('div');
    header.className = 'care-toast-popup__header';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'care-toast-popup__title-wrap';

    const badgeIcon = document.createElement('span');
    badgeIcon.className = 'care-toast-popup__icon';
    badgeIcon.appendChild(buildBellSvg());

    const headingText = document.createElement('div');
    const eyebrow = document.createElement('p');
    eyebrow.className = 'care-toast-popup__eyebrow';
    eyebrow.textContent = 'CARE REMINDER';

    const title = document.createElement('h2');
    title.className = 'care-toast-popup__title';
    title.textContent =
      dueItems.length === 1 ? '1 Plant Needs Your Care' : dueItems.length + ' Plants Need Your Care';

    headingText.appendChild(eyebrow);
    headingText.appendChild(title);
    titleWrap.appendChild(badgeIcon);
    titleWrap.appendChild(headingText);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'care-toast-popup__close';
    closeBtn.setAttribute('aria-label', 'Dismiss care notifications');
    closeBtn.textContent = '\u00D7';
    closeBtn.addEventListener('click', function () {
      try {
        sessionStorage.setItem(SESSION_DISMISS_KEY, '1');
      } catch (_) {
        // Ignore storage errors
      }
      removePopup(popup);
    });

    header.appendChild(titleWrap);
    header.appendChild(closeBtn);
    popup.appendChild(header);

    // Body list
    const list = document.createElement('div');
    list.className = 'care-toast-popup__list';

    dueItems.forEach(function (item) {
      const isOverdue = item.due_date && item.due_date < todayIso;
      const row = document.createElement('div');
      row.className = 'care-toast-popup__item';

      const rowLeft = document.createElement('div');
      rowLeft.className = 'care-toast-popup__item-left';

      const leafCircle = document.createElement('span');
      leafCircle.className = 'care-toast-popup__leaf';
      leafCircle.appendChild(buildLeafSvg());

      const info = document.createElement('div');
      info.className = 'care-toast-popup__info';

      const plantName = document.createElement('p');
      plantName.className = 'care-toast-popup__plant';
      plantName.textContent = item.plant_name || 'Saved Plant';

      const taskMeta = document.createElement('p');
      taskMeta.className = 'care-toast-popup__meta';
      taskMeta.textContent =
        (item.reminder_type || 'Plant Care') + (item.due_date ? ' \u00B7 ' + item.due_date : '');

      info.appendChild(plantName);
      info.appendChild(taskMeta);
      rowLeft.appendChild(leafCircle);
      rowLeft.appendChild(info);

      const rowRight = document.createElement('div');
      rowRight.className = 'care-toast-popup__item-right';

      const statusBadge = document.createElement('span');
      statusBadge.className =
        'care-toast-badge ' + (isOverdue ? 'care-toast-badge--overdue' : 'care-toast-badge--today');
      statusBadge.textContent = isOverdue ? 'Overdue' : 'Due Today';

      const doneBtn = document.createElement('button');
      doneBtn.type = 'button';
      doneBtn.className = 'care-toast-done-btn';
      doneBtn.textContent = 'Mark Done';

      doneBtn.addEventListener('click', async function () {
        doneBtn.disabled = true;
        doneBtn.textContent = 'Saving...';
        try {
          const res = await apiConfig.authFetch('/api/reminders/' + item.id, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: 'Completed' })
          });
          if (!res.ok) throw new Error('Failed');

          if (row.parentNode) row.parentNode.removeChild(row);
          const remainingCount = list.querySelectorAll('.care-toast-popup__item').length;
          if (remainingCount === 0) {
            removePopup(popup);
          } else {
            title.textContent =
              remainingCount === 1
                ? '1 Plant Needs Your Care'
                : remainingCount + ' Plants Need Your Care';
          }
        } catch (_) {
          doneBtn.disabled = false;
          doneBtn.textContent = 'Mark Done';
        }
      });

      rowRight.appendChild(statusBadge);
      rowRight.appendChild(doneBtn);

      row.appendChild(rowLeft);
      row.appendChild(rowRight);
      list.appendChild(row);
    });

    popup.appendChild(list);

    // Footer
    const footer = document.createElement('div');
    footer.className = 'care-toast-popup__footer';

    const openLink = document.createElement('a');
    openLink.href = 'reminders.html';
    openLink.className = 'care-toast-popup__cta';
    openLink.textContent = 'Open Reminders \u2192';

    const snoozeBtn = document.createElement('button');
    snoozeBtn.type = 'button';
    snoozeBtn.className = 'care-toast-popup__snooze';
    snoozeBtn.textContent = 'Snooze 1 hour';
    snoozeBtn.addEventListener('click', function () {
      try {
        localStorage.setItem(SNOOZE_KEY, String(Date.now() + 60 * 60 * 1000));
      } catch (_) {
        // Ignore storage errors
      }
      removePopup(popup);
    });

    footer.appendChild(openLink);
    footer.appendChild(snoozeBtn);
    popup.appendChild(footer);

    document.body.appendChild(popup);
  }

  async function initCareNotifications() {
    if (!apiConfig || !apiConfig.getToken || !apiConfig.getToken()) return;
    if (apiConfig.isHostedWithoutBackend && apiConfig.isHostedWithoutBackend()) return;
    if (isSuppressed()) return;

    try {
      const res = await apiConfig.authFetch('/api/reminders');
      if (!res.ok) return;
      const data = await res.json().catch(function () {
        return {};
      });
      const reminders = Array.isArray(data.reminders) ? data.reminders : [];
      const todayIso = getTodayIso();

      const dueItems = reminders
        .filter(function (r) {
          const isCompleted = String(r.status || '').toLowerCase() === 'completed';
          return !isCompleted && r.due_date && r.due_date <= todayIso;
        })
        .sort(function (a, b) {
          return String(a.due_date).localeCompare(String(b.due_date));
        });

      if (dueItems.length > 0) {
        renderCarePopup(dueItems, todayIso);
      }
    } catch (_) {
      // Fail silently so background notification check never blocks page UX
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initCareNotifications);
  } else {
    initCareNotifications();
  }
})();
