/**
 * Plant World (GreenGuard) — Dynamic Plant Details Page
 * Loads saved plant details + care guide + plant-specific reminders by ?id=<saved_plant_id>.
 */

(function () {
  'use strict';

  const apiConfig = window.PLANT_WORLD_API;
  const userGreeting = document.getElementById('userGreeting');
  const logoutBtn = document.getElementById('logoutBtn');
  const banner = document.getElementById('plantDetailsBanner');
  const loadingCard = document.getElementById('plantLoadingCard');
  const shell = document.getElementById('plantDetailsShell');

  const plantHeroImage = document.getElementById('plantHeroImage');
  const plantStatusBadge = document.getElementById('plantStatusBadge');
  const plantConfidenceBadge = document.getElementById('plantConfidenceBadge');
  const plantCommonName = document.getElementById('plantCommonName');
  const plantScientificName = document.getElementById('plantScientificName');
  const plantDescription = document.getElementById('plantDescription');
  const plantIdMetaGrid = document.getElementById('plantIdMetaGrid');
  const careReqGrid = document.getElementById('careReqGrid');
  const careGuideBox = document.getElementById('careGuideBox');
  const removePlantBtn = document.getElementById('removePlantBtn');

  const plantRemindersList = document.getElementById('plantRemindersList');
  const plantReminderForm = document.getElementById('plantReminderForm');
  const plantTaskSelect = document.getElementById('plantTaskSelect');
  const plantCustomTaskGroup = document.getElementById('plantCustomTaskGroup');
  const plantCustomTaskInput = document.getElementById('plantCustomTaskInput');
  const plantReminderDueDate = document.getElementById('plantReminderDueDate');
  const savePlantReminderBtn = document.getElementById('savePlantReminderBtn');

  let currentPlant = null;
  let plantReminders = [];

  function showBanner(message, tone) {
    if (!banner) return;
    banner.className = 'status-banner is-visible ' + (tone === 'error' ? 'status-banner--error' : 'status-banner--success');
    banner.textContent = message;
  }

  function formatDisplayValue(value) {
    return value !== null && value !== undefined && String(value).trim() !== ''
      ? String(value)
      : 'Not specified';
  }

  function renderGreeting() {
    if (!apiConfig) return;
    const isLoggedIn = Boolean(apiConfig.getToken && apiConfig.getToken());
    const user = apiConfig.getCurrentUser ? apiConfig.getCurrentUser() : null;
    if (userGreeting) {
      userGreeting.textContent =
        isLoggedIn && user && user.name ? 'Hi, ' + user.name : 'Guest';
    }
    if (logoutBtn) {
      logoutBtn.textContent = isLoggedIn ? 'Logout' : 'Login';
    }
  }

  function renderMetaGrid(plant) {
    if (!plantIdMetaGrid) return;
    plantIdMetaGrid.innerHTML = '';

    const details = plant.identification_details || {};
    const items = [
      { label: 'Family', value: formatDisplayValue(plant.family || details.family) },
      { label: 'Genus', value: formatDisplayValue(plant.genus || details.genus) },
      {
        label: 'Confidence',
        value: plant.confidence !== null && plant.confidence !== undefined
          ? Math.round(Number(plant.confidence) * 100) / 100 + '%'
          : 'Not specified'
      },
      {
        label: 'Saved On',
        value: plant.created_at ? String(plant.created_at).slice(0, 10) : 'Not specified'
      }
    ];

    items.forEach(function (entry) {
      const box = document.createElement('div');
      box.className = 'details-meta-item';
      const label = document.createElement('span');
      label.className = 'details-meta-label';
      label.textContent = entry.label;
      const val = document.createElement('span');
      val.className = 'details-meta-value';
      val.textContent = entry.value;
      box.appendChild(label);
      box.appendChild(val);
      plantIdMetaGrid.appendChild(box);
    });
  }

  function renderCareRequirements(plant) {
    if (!careReqGrid || !careGuideBox) return;
    const care = plant.care_guideline || {};
    careReqGrid.innerHTML = '';

    const reqs = [
      { label: 'Watering', value: formatDisplayValue(care.watering_frequency) },
      { label: 'Sunlight', value: formatDisplayValue(care.sunlight) },
      { label: 'Soil', value: formatDisplayValue(care.soil_type || care.soil) },
      { label: 'Temperature', value: formatDisplayValue(care.temperature_range || care.temperature) },
      { label: 'Humidity', value: formatDisplayValue(care.humidity) },
      { label: 'Fertilizer', value: formatDisplayValue(care.fertilizing_schedule || care.fertilizer) }
    ];

    reqs.forEach(function (req) {
      const card = document.createElement('div');
      card.className = 'care-req-card';
      const label = document.createElement('span');
      label.className = 'care-req-card__label';
      label.textContent = req.label;
      const val = document.createElement('span');
      val.className = 'care-req-card__value';
      val.textContent = req.value;
      card.appendChild(label);
      card.appendChild(val);
      careReqGrid.appendChild(card);
    });

    const guideSections = [
      care.watering_notes ? 'Watering Guide: ' + care.watering_notes : '',
      care.pruning ? 'Pruning: ' + care.pruning : '',
      (care.notes || care.care_notes) ? 'Care Notes: ' + (care.notes || care.care_notes) : '',
      plant.notes ? 'Personal Notes: ' + plant.notes : ''
    ].filter(Boolean);

    careGuideBox.textContent = guideSections.length
      ? guideSections.join('\n\n')
      : 'Detailed care guide is not specified for this species yet.';
  }

  function renderPlantReminders() {
    if (!plantRemindersList) return;
    plantRemindersList.innerHTML = '';

    if (plantReminders.length === 0) {
      const empty = document.createElement('p');
      empty.style.color = 'var(--text-secondary)';
      empty.style.fontSize = '0.875rem';
      empty.textContent = 'No reminders scheduled for this plant yet.';
      plantRemindersList.appendChild(empty);
      return;
    }

    plantReminders.forEach(function (rem) {
      const isDone = (rem.status || '').toLowerCase() === 'completed';
      const row = document.createElement('div');
      row.className = 'details-reminder-row' + (isDone ? ' is-done' : '');

      const info = document.createElement('div');
      info.className = 'details-reminder-info';
      const title = document.createElement('h3');
      title.textContent = rem.reminder_type || 'Care';
      const meta = document.createElement('p');
      meta.textContent = 'Due: ' + (rem.due_date || 'N/A') + ' · ' + (isDone ? 'Completed' : (rem.bucket || rem.status || 'Pending'));
      info.appendChild(title);
      info.appendChild(meta);

      const actions = document.createElement('div');
      actions.className = 'details-reminder-actions';

      const toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = 'details-mini-btn';
      toggleBtn.textContent = isDone ? 'Reopen' : 'Done';
      toggleBtn.setAttribute('data-toggle-rem', String(rem.id));

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'details-mini-btn details-mini-btn--danger';
      delBtn.textContent = 'Delete';
      delBtn.setAttribute('data-delete-rem', String(rem.id));

      actions.appendChild(toggleBtn);
      actions.appendChild(delBtn);

      row.appendChild(info);
      row.appendChild(actions);
      plantRemindersList.appendChild(row);
    });
  }

  function renderPlantDetails(plant, reminders) {
    currentPlant = plant;
    plantReminders = Array.isArray(reminders) ? reminders : [];

    const baseCommon = plant.species_common_name || plant.common_name || plant.scientific_name || 'Saved Plant';
    const hasDistinctNickname =
      plant.nickname &&
      plant.nickname.trim().toLowerCase() !== baseCommon.trim().toLowerCase();
    const displayName = hasDistinctNickname
      ? plant.nickname + ' (' + baseCommon + ')'
      : baseCommon;

    document.title = displayName + ' — Plant World';

    if (plantHeroImage) {
      plantHeroImage.src = plant.image_url || 'assets/monstera-deliciosa.jpg';
      plantHeroImage.alt = displayName;
    }
    if (plantStatusBadge) {
      const status = plant.care_status || 'Healthy';
      plantStatusBadge.textContent = status;
      plantStatusBadge.className = 'details-pill' + (status === 'Needs Water' ? ' details-pill--warn' : '');
    }
    if (plantConfidenceBadge) {
      if (plant.confidence !== null && plant.confidence !== undefined) {
        plantConfidenceBadge.hidden = false;
        plantConfidenceBadge.textContent = Math.round(Number(plant.confidence) * 100) / 100 + '% Match';
      } else {
        plantConfidenceBadge.hidden = true;
      }
    }
    if (plantCommonName) plantCommonName.textContent = displayName;
    if (plantScientificName) plantScientificName.textContent = plant.scientific_name || 'Scientific name unavailable';
    if (plantDescription) {
      plantDescription.textContent = plant.description || 'No botanical description recorded for this plant yet.';
    }

    renderMetaGrid(plant);
    renderCareRequirements(plant);
    renderPlantReminders();

    if (loadingCard) loadingCard.hidden = true;
    if (shell) shell.hidden = false;
  }

  async function loadPlantDetails() {
    if (!apiConfig || !apiConfig.getToken()) {
      window.location.href = 'signin.html?redirect=' + encodeURIComponent(window.location.pathname + window.location.search);
      return;
    }

    renderGreeting();

    const params = new URLSearchParams(window.location.search);
    const plantId = params.get('id');
    if (!plantId) {
      if (loadingCard) loadingCard.textContent = 'Missing plant ID in URL.';
      showBanner('Please open a plant from My Garden to view its details.', 'error');
      return;
    }

    try {
      const res = await apiConfig.authFetch('/api/garden/' + encodeURIComponent(plantId));
      if (res.status === 401) {
        apiConfig.clearSession();
        window.location.href = 'signin.html?redirect=' + encodeURIComponent(window.location.pathname + window.location.search);
        return;
      }
      const data = await res.json().catch(function () { return {}; });
      if (!res.ok || !data.plant) {
        if (loadingCard) loadingCard.textContent = data.error || 'Saved plant not found.';
        showBanner(data.error || 'Saved plant not found.', 'error');
        return;
      }
      renderPlantDetails(data.plant, data.reminders || []);
    } catch (_) {
      if (loadingCard) loadingCard.textContent = 'Unable to load plant details.';
      showBanner('Could not reach backend server to load plant details.', 'error');
    }
  }

  if (plantTaskSelect) {
    plantTaskSelect.addEventListener('change', function () {
      const isCustom = plantTaskSelect.value === 'Custom';
      if (plantCustomTaskGroup) plantCustomTaskGroup.hidden = !isCustom;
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
    if (!value) return 'Please select a due date.';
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

  if (plantReminderDueDate) {
    plantReminderDueDate.min = getTodayIsoDate();
  }

  if (plantReminderForm) {
    plantReminderForm.addEventListener('submit', async function (event) {
      event.preventDefault();
      if (!currentPlant) return;

      const selectedTask = plantTaskSelect ? plantTaskSelect.value : 'Watering';
      const customTask = plantCustomTaskInput ? plantCustomTaskInput.value.trim() : '';
      const task = selectedTask === 'Custom' ? customTask : selectedTask;
      const dueDate = plantReminderDueDate ? plantReminderDueDate.value : '';

      if (!task) {
        showBanner('Please enter a custom care task.', 'error');
        return;
      }
      const dueDateErr = validateDueDateValue(dueDate);
      if (dueDateErr) {
        showBanner(dueDateErr, 'error');
        return;
      }

      if (savePlantReminderBtn) savePlantReminderBtn.disabled = true;

      try {
        const res = await apiConfig.authFetch('/api/reminders', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            saved_plant_id: currentPlant.id,
            reminder_type: task,
            due_date: dueDate
          })
        });
        if (res.status === 401) {
          apiConfig.clearSession();
          window.location.href = 'signin.html';
          return;
        }
        const body = await res.json().catch(function () { return {}; });
        if (!res.ok || !body.reminder) {
          showBanner(body.error || 'Could not add reminder.', 'error');
          return;
        }
        plantReminders.push(body.reminder);
        renderPlantReminders();
        plantReminderForm.reset();
        if (plantCustomTaskGroup) plantCustomTaskGroup.hidden = true;
        showBanner('Added ' + task + ' reminder for ' + (currentPlant.common_name || 'this plant') + '.', 'success');
      } catch (_) {
        showBanner('Network error adding reminder.', 'error');
      } finally {
        if (savePlantReminderBtn) savePlantReminderBtn.disabled = false;
      }
    });
  }

  if (plantRemindersList) {
    plantRemindersList.addEventListener('click', async function (event) {
      const toggleBtn = event.target.closest('[data-toggle-rem]');
      if (toggleBtn) {
        const id = toggleBtn.getAttribute('data-toggle-rem');
        const target = plantReminders.find(function (r) { return String(r.id) === String(id); });
        if (!target) return;
        const nextStatus = (target.status || '').toLowerCase() === 'completed' ? 'Pending' : 'Completed';
        const res = await apiConfig.authFetch('/api/reminders/' + id, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: nextStatus })
        });
        const body = await res.json().catch(function () { return {}; });
        if (res.ok && body.reminder) {
          plantReminders = plantReminders.map(function (r) {
            return String(r.id) === String(id) ? body.reminder : r;
          });
          renderPlantReminders();
        }
        return;
      }

      const delBtn = event.target.closest('[data-delete-rem]');
      if (delBtn) {
        const id = delBtn.getAttribute('data-delete-rem');
        const res = await apiConfig.authFetch('/api/reminders/' + id, { method: 'DELETE' });
        if (res.ok) {
          plantReminders = plantReminders.filter(function (r) {
            return String(r.id) !== String(id);
          });
          renderPlantReminders();
          showBanner('Reminder deleted.', 'success');
        }
      }
    });
  }

  if (removePlantBtn) {
    removePlantBtn.addEventListener('click', async function () {
      if (!currentPlant || removePlantBtn.disabled) return;
      removePlantBtn.disabled = true;
      removePlantBtn.textContent = 'Removing...';
      try {
        const res = await apiConfig.authFetch('/api/garden/' + currentPlant.id, { method: 'DELETE' });
        if (res.status === 401) {
          apiConfig.clearSession();
          window.location.href = 'signin.html';
          return;
        }
        if (!res.ok) {
          const body = await res.json().catch(function () { return {}; });
          showBanner(body.error || 'Could not remove plant.', 'error');
          removePlantBtn.disabled = false;
          removePlantBtn.textContent = 'Remove Plant';
          return;
        }
        window.location.href = 'garden.html';
      } catch (_) {
        showBanner('Network error removing plant.', 'error');
        removePlantBtn.disabled = false;
        removePlantBtn.textContent = 'Remove Plant';
      }
    });
  }

  if (logoutBtn) {
    logoutBtn.addEventListener('click', async function () {
      if (apiConfig && apiConfig.getToken()) {
        try {
          await apiConfig.authFetch('/api/auth/logout', { method: 'POST' });
        } catch (_) {
          // Ignore network errors
        }
      }
      if (apiConfig) apiConfig.clearSession();
      window.location.href = 'signin.html';
    });
  }

  loadPlantDetails();
})();
