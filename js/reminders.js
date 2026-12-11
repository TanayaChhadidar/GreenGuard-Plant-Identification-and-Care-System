/**
 * Plant World (GreenGuard) — Care Reminders Logic
 * Manages interactive care reminders (Overdue / Today / Upcoming),
 * adding new reminders, completing/removing tasks, and localStorage persistence.
 */

(function () {
  'use strict';

  const REMINDERS_KEY = 'plantWorld_careReminders';

  const remindersGrid = document.getElementById('remindersGrid');
  const reminderList = document.getElementById('reminderList');
  const addReminderCard = document.getElementById('addReminderCard');
  const openAddReminderBtn = document.getElementById('openAddReminderBtn');
  const closeAddReminderBtn = document.getElementById('closeAddReminderBtn');
  const addReminderForm = document.getElementById('addReminderForm');

  const plantNameInput = document.getElementById('plantNameInput');
  const careTaskSelect = document.getElementById('careTaskSelect');
  const dueDateInput = document.getElementById('dueDateInput');
  const plantNameError = document.getElementById('plantNameError');
  const dueDateError = document.getElementById('dueDateError');
  const reminderBanner = document.getElementById('reminderBanner');

  function formatDateOffset(offsetDays) {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() + offsetDays);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return yyyy + '-' + mm + '-' + dd;
  }

  function getDefaultReminders() {
    return [
      { id: 'rem-snake', plantName: 'snake', task: 'Fertilize', dueDate: formatDateOffset(-1) },
      { id: 'rem-jade', plantName: 'jade', task: 'Rotate', dueDate: formatDateOffset(0) },
      { id: 'rem-lilly', plantName: 'lilly', task: 'Water', dueDate: formatDateOffset(1) }
    ];
  }

  function readReminders() {
    try {
      const raw = localStorage.getItem(REMINDERS_KEY);
      if (!raw) {
        const defaults = getDefaultReminders();
        localStorage.setItem(REMINDERS_KEY, JSON.stringify(defaults));
        return defaults;
      }
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : getDefaultReminders();
    } catch (_) {
      return getDefaultReminders();
    }
  }

  function saveReminders(list) {
    localStorage.setItem(REMINDERS_KEY, JSON.stringify(list));
  }

  function getDueStatus(dateStr) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const parts = (dateStr || '').split('-');
    if (parts.length !== 3) {
      return { status: 'today', badgeText: 'Today', dueLabel: '0 day(s) ago', sortOrder: 0 };
    }

    const due = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    due.setHours(0, 0, 0, 0);

    const diffDays = Math.round((today.getTime() - due.getTime()) / (1000 * 60 * 60 * 24));

    if (diffDays > 0) {
      return {
        status: 'overdue',
        badgeText: 'Overdue',
        dueLabel: diffDays + ' day(s) ago',
        sortOrder: -diffDays
      };
    }

    if (diffDays === 0) {
      return {
        status: 'today',
        badgeText: 'Today',
        dueLabel: '0 day(s) ago',
        sortOrder: 0
      };
    }

    return {
      status: 'upcoming',
      badgeText: 'Upcoming',
      dueLabel: diffDays + ' day(s) ago',
      sortOrder: -diffDays
    };
  }

  function renderReminders() {
    if (!reminderList) return;
    const reminders = readReminders().slice().sort(function (a, b) {
      return getDueStatus(a.dueDate).sortOrder - getDueStatus(b.dueDate).sortOrder;
    });

    reminderList.innerHTML = '';

    if (reminders.length === 0) {
      const emptyEl = document.createElement('div');
      emptyEl.className = 'reminder-empty';
      emptyEl.textContent = 'All caught up! Add a new reminder using the panel on the right.';
      reminderList.appendChild(emptyEl);
      return;
    }

    reminders.forEach(function (item) {
      const meta = getDueStatus(item.dueDate);

      const card = document.createElement('article');
      card.className = 'reminder-card';
      card.setAttribute('data-reminder-id', item.id);

      const topRow = document.createElement('div');
      topRow.className = 'reminder-card__top';

      const badge = document.createElement('span');
      badge.className = 'reminder-badge reminder-badge--' + meta.status;
      badge.textContent = meta.badgeText;

      const countEl = document.createElement('span');
      countEl.className = 'reminder-card__count';
      countEl.textContent = '1 reminder';

      topRow.appendChild(badge);
      topRow.appendChild(countEl);

      const mainRow = document.createElement('div');
      mainRow.className = 'reminder-card__main';

      const info = document.createElement('div');
      const plantTitle = document.createElement('h2');
      plantTitle.className = 'reminder-card__plant';
      plantTitle.textContent = item.plantName;

      const taskText = document.createElement('p');
      taskText.className = 'reminder-card__task';
      taskText.textContent = item.task;

      info.appendChild(plantTitle);
      info.appendChild(taskText);

      const rightBox = document.createElement('div');
      rightBox.className = 'reminder-card__right';

      const dueText = document.createElement('span');
      dueText.className = 'reminder-card__due reminder-card__due--' + meta.status;
      dueText.textContent = meta.dueLabel;

      const checkBtn = document.createElement('button');
      checkBtn.type = 'button';
      checkBtn.className = 'reminder-check-btn';
      checkBtn.setAttribute('aria-label', 'Mark ' + item.plantName + ' ' + item.task + ' as done');
      checkBtn.setAttribute('data-complete-id', item.id);
      checkBtn.innerHTML =
        '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12" /></svg>';

      rightBox.appendChild(dueText);
      rightBox.appendChild(checkBtn);

      mainRow.appendChild(info);
      mainRow.appendChild(rightBox);

      card.appendChild(topRow);
      card.appendChild(mainRow);
      reminderList.appendChild(card);
    });
  }

  function showBanner(message) {
    if (!reminderBanner) return;
    reminderBanner.className = 'status-banner reminders-feedback is-visible status-banner--success';
    reminderBanner.textContent = message;
  }

  function clearBanner() {
    if (!reminderBanner) return;
    reminderBanner.className = 'status-banner reminders-feedback';
    reminderBanner.textContent = '';
  }

  function setError(inputEl, errorEl, message) {
    if (!inputEl || !errorEl) return;
    if (message) {
      inputEl.classList.add('is-invalid');
      errorEl.textContent = message;
      errorEl.classList.add('is-visible');
    } else {
      inputEl.classList.remove('is-invalid');
      errorEl.textContent = '';
      errorEl.classList.remove('is-visible');
    }
  }

  function togglePanel(open) {
    if (!addReminderCard || !remindersGrid) return;
    addReminderCard.classList.toggle('is-hidden', !open);
    remindersGrid.classList.toggle('reminders-grid--full', !open);
    if (open && plantNameInput) {
      plantNameInput.focus();
    }
  }

  if (openAddReminderBtn) {
    openAddReminderBtn.addEventListener('click', function () {
      clearBanner();
      togglePanel(true);
    });
  }

  if (closeAddReminderBtn) {
    closeAddReminderBtn.addEventListener('click', function () {
      togglePanel(false);
    });
  }

  if (reminderList) {
    reminderList.addEventListener('click', function (event) {
      const btn = event.target.closest('[data-complete-id]');
      if (!btn) return;
      const id = btn.getAttribute('data-complete-id');
      const card = btn.closest('.reminder-card');

      if (card) {
        card.classList.add('is-completing');
      }

      window.setTimeout(function () {
        const updated = readReminders().filter(function (item) {
          return item.id !== id;
        });
        saveReminders(updated);
        renderReminders();
      }, 220);
    });
  }

  if (plantNameInput) {
    plantNameInput.addEventListener('input', function () {
      if (plantNameInput.classList.contains('is-invalid') && plantNameInput.value.trim()) {
        setError(plantNameInput, plantNameError, '');
      }
    });
  }

  if (dueDateInput) {
    dueDateInput.addEventListener('change', function () {
      if (dueDateInput.classList.contains('is-invalid') && dueDateInput.value) {
        setError(dueDateInput, dueDateError, '');
      }
    });
  }

  if (addReminderForm) {
    addReminderForm.addEventListener('submit', function (event) {
      event.preventDefault();
      clearBanner();

      const plantName = plantNameInput.value.trim();
      const task = careTaskSelect.value;
      const dueDate = dueDateInput.value;

      let valid = true;
      if (!plantName) {
        setError(plantNameInput, plantNameError, 'Please enter a plant name.');
        valid = false;
      } else {
        setError(plantNameInput, plantNameError, '');
      }

      if (!dueDate) {
        setError(dueDateInput, dueDateError, 'Please choose a due date.');
        valid = false;
      } else {
        setError(dueDateInput, dueDateError, '');
      }

      if (!valid) return;

      const reminders = readReminders();
      reminders.push({
        id: 'rem-' + Date.now().toString(36),
        plantName: plantName,
        task: task,
        dueDate: dueDate
      });
      saveReminders(reminders);
      renderReminders();

      addReminderForm.reset();
      showBanner('Saved reminder: ' + task + ' ' + plantName + '.');
    });
  }

  renderReminders();
})();
