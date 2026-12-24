/**
 * Plant World (GreenGuard) — Plant-Specific Care Reminders Logic
 * Requires authentication, binds reminders strictly to saved plants in My Garden,
 * and supports Overdue / Today / Upcoming / Completed views with Create, Edit, Complete, and Delete.
 */

(function () {
  'use strict';

  const apiConfig = window.PLANT_WORLD_API;

  const remindersGrid = document.getElementById('remindersGrid');
  const reminderList = document.getElementById('reminderList');
  const reminderTabs = document.getElementById('reminderTabs');
  const addReminderCard = document.getElementById('addReminderCard');
  const openAddReminderBtn = document.getElementById('openAddReminderBtn');
  const closeAddReminderBtn = document.getElementById('closeAddReminderBtn');
  const addReminderForm = document.getElementById('addReminderForm');
  const reminderFormTitle = document.getElementById('reminderFormTitle');
  const reminderFormSubtitle = document.getElementById('reminderFormSubtitle');
  const editingReminderId = document.getElementById('editingReminderId');
  const cancelEditBtn = document.getElementById('cancelEditBtn');
  const saveReminderBtn = document.getElementById('saveReminderBtn');
  const saveReminderLabel = document.getElementById('saveReminderLabel');
  const emptyGardenNotice = document.getElementById('emptyGardenNotice');

  const savedPlantSelect = document.getElementById('savedPlantSelect');
  const careTaskSelect = document.getElementById('careTaskSelect');
  const customTaskGroup = document.getElementById('customTaskGroup');
  const customTaskInput = document.getElementById('customTaskInput');
  const customTaskError = document.getElementById('customTaskError');
  const dueDateInput = document.getElementById('dueDateInput');
  const plantNameError = document.getElementById('plantNameError');
  const dueDateError = document.getElementById('dueDateError');
  const reminderBanner = document.getElementById('reminderBanner');
  const logoutLinks = document.querySelectorAll('.btn-logout');

  const STANDARD_TASKS = ['Watering', 'Fertilizing', 'Pruning', 'Repotting'];

  let savedPlants = [];
  let activeReminders = [];
  let currentFilter = 'all';

  function requireAuth() {
    if (!apiConfig || !apiConfig.getToken()) {
      window.location.href = 'signin.html?redirect=reminders.html';
      return false;
    }
    return true;
  }

  function showBanner(message, tone) {
    if (!reminderBanner) return;
    const cls = tone === 'error' ? 'status-banner--error' : 'status-banner--success';
    reminderBanner.className = 'status-banner reminders-feedback is-visible ' + cls;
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
    if (open && savedPlantSelect && !savedPlantSelect.disabled) {
      savedPlantSelect.focus();
    }
  }

  function syncCustomTaskVisibility() {
    if (!careTaskSelect || !customTaskGroup) return;
    const isCustom = careTaskSelect.value === 'Custom';
    customTaskGroup.hidden = !isCustom;
    if (!isCustom && customTaskInput) {
      customTaskInput.value = '';
      setError(customTaskInput, customTaskError, '');
    }
  }

  function getDueStatus(dateStr, status) {
    if ((status || '').toLowerCase() === 'completed') {
      return {
        status: 'completed',
        badgeText: 'Completed',
        dueLabel: 'Done',
        sortRank: 3,
        sortOrder: 99999
      };
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const parts = (dateStr || '').split('-');
    if (parts.length !== 3) {
      return { status: 'today', badgeText: 'Today', dueLabel: 'Due today', sortRank: 1, sortOrder: 0 };
    }

    const due = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    due.setHours(0, 0, 0, 0);

    const diffDays = Math.round((today.getTime() - due.getTime()) / (1000 * 60 * 60 * 24));

    if (diffDays > 0) {
      return {
        status: 'overdue',
        badgeText: 'Overdue',
        dueLabel: diffDays + ' day(s) ago',
        sortRank: 0,
        sortOrder: -diffDays
      };
    }

    if (diffDays === 0) {
      return {
        status: 'today',
        badgeText: 'Today',
        dueLabel: 'Today',
        sortRank: 1,
        sortOrder: 0
      };
    }

    return {
      status: 'upcoming',
      badgeText: 'Upcoming',
      dueLabel: 'in ' + Math.abs(diffDays) + ' day(s)',
      sortRank: 2,
      sortOrder: Math.abs(diffDays)
    };
  }

  function syncEmptyGardenState() {
    const hasPlants = savedPlants.length > 0;
    if (emptyGardenNotice) emptyGardenNotice.hidden = hasPlants;
    if (openAddReminderBtn) {
      openAddReminderBtn.disabled = !hasPlants;
      openAddReminderBtn.title = hasPlants ? '' : 'Save a plant in My Garden first';
    }
    [savedPlantSelect, careTaskSelect, customTaskInput, dueDateInput, saveReminderBtn].forEach(function (el) {
      if (el) el.disabled = !hasPlants;
    });
  }

  function populateSavedPlantsDropdown(preselectId) {
    if (!savedPlantSelect) return;
    const prevValue = preselectId ? String(preselectId) : savedPlantSelect.value;
    savedPlantSelect.innerHTML = '';

    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = savedPlants.length
      ? 'Select a saved plant...'
      : 'No saved plants in My Garden';
    savedPlantSelect.appendChild(placeholder);

    savedPlants.forEach(function (plant) {
      const option = document.createElement('option');
      option.value = String(plant.id);
      const label = plant.nickname
        ? plant.nickname + ' (' + (plant.common_name || plant.scientific_name) + ')'
        : (plant.common_name || plant.scientific_name || 'Saved Plant');
      option.textContent = label;
      savedPlantSelect.appendChild(option);
    });

    if (prevValue && savedPlants.some(function (p) { return String(p.id) === prevValue; })) {
      savedPlantSelect.value = prevValue;
    } else if (savedPlants.length === 1) {
      savedPlantSelect.value = String(savedPlants[0].id);
    }

    syncEmptyGardenState();
  }

  function resetFormMode() {
    if (editingReminderId) editingReminderId.value = '';
    if (reminderFormTitle) reminderFormTitle.textContent = 'Add Reminder';
    if (reminderFormSubtitle) {
      reminderFormSubtitle.textContent = 'Choose a saved plant from My Garden, a care task, and a due date.';
    }
    if (saveReminderLabel) saveReminderLabel.textContent = 'Save Reminder';
    if (cancelEditBtn) cancelEditBtn.hidden = true;
    if (addReminderForm) addReminderForm.reset();
    populateSavedPlantsDropdown();
    syncCustomTaskVisibility();
    setError(savedPlantSelect, plantNameError, '');
    setError(dueDateInput, dueDateError, '');
    if (customTaskInput) setError(customTaskInput, customTaskError, '');
  }

  function startEditReminder(reminder) {
    clearBanner();
    togglePanel(true);
    if (editingReminderId) editingReminderId.value = String(reminder.id);
    if (reminderFormTitle) reminderFormTitle.textContent = 'Edit Reminder';
    if (reminderFormSubtitle) reminderFormSubtitle.textContent = 'Update plant, care task, or due date.';
    if (saveReminderLabel) saveReminderLabel.textContent = 'Update Reminder';
    if (cancelEditBtn) cancelEditBtn.hidden = false;

    if (savedPlantSelect && reminder.saved_plant_id) {
      savedPlantSelect.value = String(reminder.saved_plant_id);
    }
    if (careTaskSelect) {
      if (STANDARD_TASKS.indexOf(reminder.reminder_type) !== -1) {
        careTaskSelect.value = reminder.reminder_type;
      } else {
        careTaskSelect.value = 'Custom';
        if (customTaskInput) customTaskInput.value = reminder.reminder_type || '';
      }
      syncCustomTaskVisibility();
    }
    if (dueDateInput) {
      dueDateInput.value = reminder.due_date || '';
    }
  }

  function renderReminders() {
    if (!reminderList) return;

    const enriched = activeReminders
      .map(function (r) {
        return {
          raw: r,
          meta: getDueStatus(r.due_date, r.status)
        };
      })
      .filter(function (entry) {
        return currentFilter === 'all' || entry.meta.status === currentFilter;
      })
      .sort(function (a, b) {
        if (a.meta.sortRank !== b.meta.sortRank) {
          return a.meta.sortRank - b.meta.sortRank;
        }
        return a.meta.sortOrder - b.meta.sortOrder;
      });

    reminderList.innerHTML = '';

    if (enriched.length === 0) {
      const emptyEl = document.createElement('div');
      emptyEl.className = 'reminder-empty';
      if (savedPlants.length === 0) {
        emptyEl.innerHTML =
          'No reminders yet because My Garden is empty. <a href="identifier.html" class="reminder-empty__link">Identify &amp; save a plant first</a>.';
      } else if (currentFilter !== 'all') {
        emptyEl.textContent = 'No ' + currentFilter + ' reminders found.';
      } else {
        emptyEl.textContent = 'No care reminders yet. Add a reminder for one of your saved plants.';
      }
      reminderList.appendChild(emptyEl);
      return;
    }

    enriched.forEach(function (entry) {
      const item = entry.raw;
      const meta = entry.meta;
      const isCompleted = meta.status === 'completed';

      const card = document.createElement('article');
      card.className = 'reminder-card' + (isCompleted ? ' reminder-card--completed' : '');
      card.setAttribute('data-reminder-id', String(item.id));

      const topRow = document.createElement('div');
      topRow.className = 'reminder-card__top';

      const badge = document.createElement('span');
      badge.className = 'reminder-badge reminder-badge--' + meta.status;
      badge.textContent = meta.badgeText;

      const countEl = document.createElement('span');
      countEl.className = 'reminder-card__count';
      countEl.textContent = item.due_date || '';

      topRow.appendChild(badge);
      topRow.appendChild(countEl);

      const mainRow = document.createElement('div');
      mainRow.className = 'reminder-card__main';

      const info = document.createElement('div');
      const plantTitle = document.createElement('h2');
      plantTitle.className = 'reminder-card__plant';

      if (item.saved_plant_id) {
        const plantLink = document.createElement('a');
        plantLink.className = 'reminder-card__plant-link';
        plantLink.href = 'plant-details.html?id=' + encodeURIComponent(String(item.saved_plant_id));
        plantLink.textContent = item.plant_name || 'Saved Plant';
        plantTitle.appendChild(plantLink);
      } else {
        plantTitle.textContent = item.plant_name || 'Saved Plant';
      }

      const taskText = document.createElement('p');
      taskText.className = 'reminder-card__task';
      taskText.textContent = item.reminder_type || 'Care';

      info.appendChild(plantTitle);
      info.appendChild(taskText);

      const rightBox = document.createElement('div');
      rightBox.className = 'reminder-card__right';

      const dueText = document.createElement('span');
      dueText.className = 'reminder-card__due reminder-card__due--' + meta.status;
      dueText.textContent = meta.dueLabel;

      const actions = document.createElement('div');
      actions.className = 'reminder-card__actions';

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'reminder-action-btn';
      editBtn.textContent = 'Edit';
      editBtn.setAttribute('data-edit-id', String(item.id));

      const deleteBtn = document.createElement('button');
      deleteBtn.type = 'button';
      deleteBtn.className = 'reminder-action-btn reminder-action-btn--danger';
      deleteBtn.textContent = 'Delete';
      deleteBtn.setAttribute('data-delete-id', String(item.id));

      const checkBtn = document.createElement('button');
      checkBtn.type = 'button';
      checkBtn.className = 'reminder-check-btn' + (isCompleted ? ' is-done' : '');
      checkBtn.setAttribute(
        'aria-label',
        isCompleted ? 'Reopen reminder' : 'Mark reminder as completed'
      );
      checkBtn.title = isCompleted ? 'Reopen reminder' : 'Mark completed';
      checkBtn.setAttribute('data-toggle-id', String(item.id));
      checkBtn.innerHTML =
        '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12" /></svg>';

      actions.appendChild(editBtn);
      actions.appendChild(deleteBtn);
      actions.appendChild(checkBtn);

      rightBox.appendChild(dueText);
      rightBox.appendChild(actions);

      mainRow.appendChild(info);
      mainRow.appendChild(rightBox);

      card.appendChild(topRow);
      card.appendChild(mainRow);
      reminderList.appendChild(card);
    });
  }

  async function loadPageData() {
    if (!requireAuth()) return;

    if (reminderList) {
      reminderList.innerHTML = '<div class="reminder-empty">Loading care reminders...</div>';
    }

    try {
      const [gardenRes, remindersRes] = await Promise.all([
        apiConfig.authFetch('/api/garden'),
        apiConfig.authFetch('/api/reminders')
      ]);

      if (gardenRes.status === 401 || remindersRes.status === 401) {
        apiConfig.clearSession();
        window.location.href = 'signin.html?redirect=reminders.html';
        return;
      }

      if (!gardenRes.ok || !remindersRes.ok) {
        throw new Error('Could not load your saved plants and reminders.');
      }

      const gardenData = await gardenRes.json();
      const remindersData = await remindersRes.json();

      savedPlants = Array.isArray(gardenData.plants) ? gardenData.plants : [];
      activeReminders = Array.isArray(remindersData.reminders) ? remindersData.reminders : [];

      const params = new URLSearchParams(window.location.search);
      const requestedPlantId = params.get('saved_plant_id');
      populateSavedPlantsDropdown(requestedPlantId);
      renderReminders();

      if (requestedPlantId && savedPlants.some(function (p) { return String(p.id) === String(requestedPlantId); })) {
        togglePanel(true);
      }
    } catch (err) {
      if (reminderList) {
        reminderList.innerHTML =
          '<div class="reminder-empty">Unable to load reminders right now. Please try refreshing.</div>';
      }
      showBanner((err && err.message) || 'Failed to load reminders.', 'error');
    }
  }

  if (reminderTabs) {
    reminderTabs.addEventListener('click', function (event) {
      const tab = event.target.closest('[data-filter]');
      if (!tab) return;
      currentFilter = tab.getAttribute('data-filter') || 'all';
      reminderTabs.querySelectorAll('.reminder-tab').forEach(function (el) {
        const active = el === tab;
        el.classList.toggle('is-active', active);
        el.setAttribute('aria-selected', active ? 'true' : 'false');
      });
      renderReminders();
    });
  }

  if (careTaskSelect) {
    careTaskSelect.addEventListener('change', syncCustomTaskVisibility);
  }

  if (openAddReminderBtn) {
    openAddReminderBtn.addEventListener('click', function () {
      if (savedPlants.length === 0) {
        showBanner('Save a plant in My Garden before adding a reminder.', 'error');
        return;
      }
      clearBanner();
      resetFormMode();
      togglePanel(true);
    });
  }

  if (closeAddReminderBtn) {
    closeAddReminderBtn.addEventListener('click', function () {
      togglePanel(false);
    });
  }

  if (cancelEditBtn) {
    cancelEditBtn.addEventListener('click', function () {
      clearBanner();
      resetFormMode();
    });
  }

  if (reminderList) {
    reminderList.addEventListener('click', async function (event) {
      const toggleBtn = event.target.closest('[data-toggle-id]');
      if (toggleBtn) {
        const id = toggleBtn.getAttribute('data-toggle-id');
        const target = activeReminders.find(function (r) { return String(r.id) === String(id); });
        if (!target) return;
        const nextStatus = (target.status || '').toLowerCase() === 'completed' ? 'Pending' : 'Completed';
        try {
          const res = await apiConfig.authFetch('/api/reminders/' + id, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: nextStatus })
          });
          if (res.status === 401) {
            apiConfig.clearSession();
            window.location.href = 'signin.html?redirect=reminders.html';
            return;
          }
          const body = await res.json().catch(function () { return {}; });
          if (!res.ok || !body.reminder) {
            showBanner(body.error || 'Could not update reminder.', 'error');
            return;
          }
          activeReminders = activeReminders.map(function (r) {
            return String(r.id) === String(id) ? body.reminder : r;
          });
          renderReminders();
          showBanner(
            nextStatus === 'Completed' ? 'Reminder marked as completed.' : 'Reminder reopened.'
          );
        } catch (_) {
          showBanner('Network error updating reminder.', 'error');
        }
        return;
      }

      const editBtn = event.target.closest('[data-edit-id]');
      if (editBtn) {
        const id = editBtn.getAttribute('data-edit-id');
        const target = activeReminders.find(function (r) { return String(r.id) === String(id); });
        if (target) startEditReminder(target);
        return;
      }

      const deleteBtn = event.target.closest('[data-delete-id]');
      if (deleteBtn) {
        const id = deleteBtn.getAttribute('data-delete-id');
        deleteBtn.disabled = true;
        try {
          const res = await apiConfig.authFetch('/api/reminders/' + id, { method: 'DELETE' });
          if (res.status === 401) {
            apiConfig.clearSession();
            window.location.href = 'signin.html?redirect=reminders.html';
            return;
          }
          if (!res.ok) {
            const body = await res.json().catch(function () { return {}; });
            showBanner(body.error || 'Could not delete reminder.', 'error');
            deleteBtn.disabled = false;
            return;
          }
          activeReminders = activeReminders.filter(function (r) {
            return String(r.id) !== String(id);
          });
          if (editingReminderId && editingReminderId.value === String(id)) {
            resetFormMode();
          }
          renderReminders();
          showBanner('Reminder deleted.');
        } catch (_) {
          showBanner('Network error deleting reminder.', 'error');
          deleteBtn.disabled = false;
        }
      }
    });
  }

  if (savedPlantSelect) {
    savedPlantSelect.addEventListener('change', function () {
      if (savedPlantSelect.value) setError(savedPlantSelect, plantNameError, '');
    });
  }

  function getTodayIsoDate() {
    const now = new Date();
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    return yyyy + '-' + mm + '-' + dd;
  }

  function validateDueDateValue(value) {
    if (!value) return 'Please choose a due date.';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return 'Please enter a valid due date.';
    const parts = value.split('-').map(Number);
    const parsed = new Date(parts[0], parts[1] - 1, parts[2]);
    if (
      parsed.getFullYear() !== parts[0] ||
      parsed.getMonth() !== parts[1] - 1 ||
      parsed.getDate() !== parts[2]
    ) {
      return 'Please enter a valid calendar date.';
    }
    if (value < getTodayIsoDate()) {
      return 'Due date cannot be in the past.';
    }
    return '';
  }

  if (dueDateInput) {
    dueDateInput.min = getTodayIsoDate();
    dueDateInput.addEventListener('change', function () {
      const dateErr = validateDueDateValue(dueDateInput.value);
      setError(dueDateInput, dueDateError, dateErr);
    });
  }

  if (customTaskInput) {
    customTaskInput.addEventListener('input', function () {
      if (customTaskInput.value.trim()) setError(customTaskInput, customTaskError, '');
    });
  }

  if (addReminderForm) {
    addReminderForm.addEventListener('submit', async function (event) {
      event.preventDefault();
      clearBanner();

      if (savedPlants.length === 0) {
        showBanner('Save a plant in My Garden before adding a reminder.', 'error');
        return;
      }

      const savedPlantId = savedPlantSelect ? savedPlantSelect.value : '';
      const selectedTask = careTaskSelect ? careTaskSelect.value : 'Watering';
      const customTask = customTaskInput ? customTaskInput.value.trim() : '';
      const task = selectedTask === 'Custom' ? customTask : selectedTask;
      const dueDate = dueDateInput ? dueDateInput.value : '';
      const editId = editingReminderId ? editingReminderId.value : '';

      let valid = true;
      if (!savedPlantId) {
        setError(savedPlantSelect, plantNameError, 'Please select a plant from My Garden.');
        valid = false;
      } else {
        setError(savedPlantSelect, plantNameError, '');
      }

      if (selectedTask === 'Custom' && !customTask) {
        setError(customTaskInput, customTaskError, 'Please enter your custom care task.');
        valid = false;
      } else if (customTaskInput) {
        setError(customTaskInput, customTaskError, '');
      }

      const dueDateErr = validateDueDateValue(dueDate);
      if (dueDateErr) {
        setError(dueDateInput, dueDateError, dueDateErr);
        valid = false;
      } else {
        setError(dueDateInput, dueDateError, '');
      }

      if (!valid) return;

      if (saveReminderBtn) saveReminderBtn.disabled = true;

      try {
        const endpoint = editId ? '/api/reminders/' + editId : '/api/reminders';
        const method = editId ? 'PATCH' : 'POST';
        const res = await apiConfig.authFetch(endpoint, {
          method: method,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            saved_plant_id: Number(savedPlantId),
            reminder_type: task,
            due_date: dueDate
          })
        });

        if (res.status === 401) {
          apiConfig.clearSession();
          window.location.href = 'signin.html?redirect=reminders.html';
          return;
        }

        const data = await res.json().catch(function () { return {}; });
        if (!res.ok || !data.reminder) {
          showBanner(data.error || 'Could not save reminder.', 'error');
          return;
        }

        if (editId) {
          activeReminders = activeReminders.map(function (r) {
            return String(r.id) === String(editId) ? data.reminder : r;
          });
          showBanner('Updated reminder: ' + data.reminder.reminder_type + ' for ' + data.reminder.plant_name + '.');
        } else {
          activeReminders.push(data.reminder);
          showBanner('Saved reminder: ' + data.reminder.reminder_type + ' for ' + data.reminder.plant_name + '.');
        }

        resetFormMode();
        renderReminders();
      } catch (_) {
        showBanner('Network error saving reminder.', 'error');
      } finally {
        if (saveReminderBtn) saveReminderBtn.disabled = savedPlants.length === 0;
      }
    });
  }

  logoutLinks.forEach(function (link) {
    link.addEventListener('click', async function (event) {
      event.preventDefault();
      if (apiConfig && apiConfig.getToken()) {
        try {
          await apiConfig.authFetch('/api/auth/logout', { method: 'POST' });
        } catch (_) {
          // Proceed with local cleanup
        }
      }
      if (apiConfig) apiConfig.clearSession();
      window.location.href = 'signin.html';
    });
  });

  syncCustomTaskVisibility();
  loadPageData();
})();
