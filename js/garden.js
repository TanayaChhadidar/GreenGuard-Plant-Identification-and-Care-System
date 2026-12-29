/**
 * Plant World (GreenGuard) — My Garden Collection Logic
 * Loads authenticated user's saved plants (/api/garden) and saved diseases (/api/diseases/saved),
 * supports care status updates, deletion, clickable detail navigation, newsletter, and logout.
 */

(function () {
  'use strict';

  const apiConfig = window.PLANT_WORLD_API;

  const userGreeting = document.getElementById('userGreeting');
  const logoutBtn = document.getElementById('logoutBtn');
  const gardenStatusBanner = document.getElementById('gardenStatusBanner');
  const plantGrid = document.getElementById('plantGrid');
  const plantEmptyState = document.getElementById('plantEmptyState');
  const collectionCountText = document.getElementById('collectionCountText');
  const gardenSearchInput = document.getElementById('gardenSearchInput');
  const gardenStatusFilter = document.getElementById('gardenStatusFilter');

  let allLoadedPlants = [];

  const diseaseGrid = document.getElementById('diseaseGrid');
  const diseaseEmptyState = document.getElementById('diseaseEmptyState');
  const diseaseCountText = document.getElementById('diseaseCountText');

  const newsletterForm = document.getElementById('newsletterForm');
  const newsletterEmail = document.getElementById('newsletterEmail');
  const newsletterFeedback = document.getElementById('newsletterFeedback');

  function showBanner(type, message) {
    if (!gardenStatusBanner) return;
    if (!message) {
      gardenStatusBanner.className = 'status-banner';
      gardenStatusBanner.textContent = '';
      return;
    }
    gardenStatusBanner.className = 'status-banner is-visible status-banner--' + type;
    gardenStatusBanner.textContent = message;
  }

  function updateCounts() {
    if (plantGrid && collectionCountText) {
      const pCount = plantGrid.querySelectorAll('.plant-card').length;
      collectionCountText.textContent =
        pCount + (pCount === 1 ? ' plant in your collection' : ' plants in your collection');
      if (plantEmptyState) plantEmptyState.hidden = pCount > 0;
      plantGrid.hidden = pCount === 0;
    }

    if (diseaseGrid && diseaseCountText) {
      const dCount = diseaseGrid.querySelectorAll('.plant-card').length;
      diseaseCountText.textContent =
        dCount + (dCount === 1 ? ' saved disease' : ' saved diseases');
      if (diseaseEmptyState) diseaseEmptyState.hidden = dCount > 0;
      diseaseGrid.hidden = dCount === 0;
    }
  }

  function formatAddedLabel(isoString) {
    if (!isoString) return 'Added recently';
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return 'Added recently';
    return 'Added ' + d.toLocaleDateString();
  }

  function buildPlantCard(plant) {
    const card = document.createElement('article');
    card.className = 'surface-card plant-card plant-card--clickable';
    card.setAttribute('data-saved-id', String(plant.id));
    card.setAttribute('tabindex', '0');

    const media = document.createElement('div');
    media.className = 'plant-card__media';

    const img = document.createElement('img');
    img.className = 'plant-card__img';
    img.src = plant.image_url || 'assets/dumb-cane.jpg';
    img.alt = plant.common_name || 'Saved plant';
    media.appendChild(img);

    const body = document.createElement('div');
    body.className = 'plant-card__body';

    const title = document.createElement('h2');
    title.className = 'plant-card__name';
    title.textContent = plant.common_name || 'Plant';

    const meta = document.createElement('p');
    meta.className = 'plant-card__meta';
    meta.textContent = plant.scientific_name
      ? plant.scientific_name + ' · ' + formatAddedLabel(plant.created_at)
      : formatAddedLabel(plant.created_at);

    const actions = document.createElement('div');
    actions.className = 'garden-card__actions';

    const status = plant.care_status || 'Healthy';
    const isDue = status !== 'Healthy';
    const pill = document.createElement('button');
    pill.type = 'button';
    pill.className = isDue
      ? 'care-status-pill care-status-pill--due'
      : 'care-status-pill care-status-pill--healthy';
    pill.setAttribute('data-status-toggle', '');
    pill.textContent = status;

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'btn-outline garden-card__remove';
    removeBtn.setAttribute('data-remove-saved', String(plant.id));
    removeBtn.textContent = 'Remove';

    actions.appendChild(pill);
    actions.appendChild(removeBtn);

    body.appendChild(title);
    body.appendChild(meta);
    body.appendChild(actions);
    card.appendChild(media);
    card.appendChild(body);
    return card;
  }

  function buildDiseaseCard(disease) {
    const card = document.createElement('article');
    card.className = 'surface-card plant-card plant-card--clickable';
    card.setAttribute('data-disease-id', String(disease.id));
    card.setAttribute('tabindex', '0');

    const media = document.createElement('div');
    media.className = 'plant-card__media';

    const img = document.createElement('img');
    img.className = 'plant-card__img';
    img.src = disease.image_url || 'assets/monstera-deliciosa.jpg';
    img.alt = disease.disease_name || 'Saved disease diagnosis';
    media.appendChild(img);

    const body = document.createElement('div');
    body.className = 'plant-card__body';

    const title = document.createElement('h2');
    title.className = 'plant-card__name';
    title.textContent = disease.disease_name || 'Disease Diagnosis';

    const meta = document.createElement('p');
    meta.className = 'plant-card__meta';
    const metaParts = [];
    if (disease.crop_name) metaParts.push(disease.crop_name);
    if (typeof disease.confidence === 'number') metaParts.push(disease.confidence + '% match');
    metaParts.push(formatAddedLabel(disease.saved_at || disease.diagnosed_at));
    meta.textContent = metaParts.join(' · ');

    const actions = document.createElement('div');
    actions.className = 'garden-card__actions';

    const risk = (disease.risk_level || 'moderate').toLowerCase();
    const pill = document.createElement('span');
    pill.className =
      risk === 'healthy' || risk === 'low'
        ? 'care-status-pill care-status-pill--healthy'
        : 'care-status-pill care-status-pill--due';
    pill.textContent = (disease.risk_level || disease.crop_health || 'detected').toUpperCase();

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'btn-outline garden-card__remove';
    removeBtn.setAttribute('data-remove-disease', String(disease.id));
    removeBtn.textContent = 'Remove';

    actions.appendChild(pill);
    actions.appendChild(removeBtn);

    body.appendChild(title);
    body.appendChild(meta);
    body.appendChild(actions);
    card.appendChild(media);
    card.appendChild(body);
    return card;
  }

  async function loadGardenAndDiseases() {
    const currentUser = apiConfig ? apiConfig.getCurrentUser() : null;
    const isLoggedIn = Boolean(apiConfig && apiConfig.getToken());
    if (userGreeting) {
      userGreeting.textContent =
        isLoggedIn && currentUser && currentUser.name ? 'Hi, ' + currentUser.name : 'Guest';
    }
    if (logoutBtn) {
      logoutBtn.textContent = isLoggedIn ? 'Logout' : 'Login';
    }

    if (!isLoggedIn) {
      updateCounts();
      showBanner('error', 'Please sign in to view your saved plants and disease records.');
      return;
    }

    showBanner('success', 'Loading your garden...');
    try {
      const [gardenRes, diseaseRes] = await Promise.all([
        apiConfig.authFetch('/api/garden'),
        apiConfig.authFetch('/api/diseases/saved')
      ]);

      if (gardenRes.status === 401 || diseaseRes.status === 401) {
        apiConfig.clearSession();
        window.location.href = 'signin.html';
        return;
      }

      if (!gardenRes.ok || !diseaseRes.ok) {
        throw new Error('Could not load your garden collection.');
      }

      const gardenData = await gardenRes.json();
      const diseaseData = await diseaseRes.json();

      allLoadedPlants = Array.isArray(gardenData.plants) ? gardenData.plants : [];
      renderFilteredPlants();

      if (diseaseGrid) {
        diseaseGrid.innerHTML = '';
        (diseaseData.diseases || []).forEach(function (disease) {
          diseaseGrid.appendChild(buildDiseaseCard(disease));
        });
      }

      showBanner('', '');
      updateCounts();
    } catch (err) {
      updateCounts();
      showBanner('error', (err && err.message) || 'Failed to load your garden from server.');
    }
  }

  function renderFilteredPlants() {
    if (!plantGrid) return;
    const query = gardenSearchInput ? gardenSearchInput.value.trim().toLowerCase() : '';
    const statusMode = gardenStatusFilter ? gardenStatusFilter.value : 'all';

    const filtered = allLoadedPlants.filter(function (plant) {
      const common = String(plant.common_name || '').toLowerCase();
      const sci = String(plant.scientific_name || '').toLowerCase();
      const nick = String(plant.nickname || '').toLowerCase();
      const matchesText =
        !query || common.indexOf(query) !== -1 || sci.indexOf(query) !== -1 || nick.indexOf(query) !== -1;

      const status = String(plant.care_status || 'Healthy').toLowerCase();
      const matchesStatus =
        statusMode === 'all' ||
        (statusMode === 'healthy' && status === 'healthy') ||
        (statusMode === 'due' && status !== 'healthy');

      return matchesText && matchesStatus;
    });

    plantGrid.innerHTML = '';
    filtered.forEach(function (plant) {
      plantGrid.appendChild(buildPlantCard(plant));
    });
    updateCounts();

    if (plantEmptyState && allLoadedPlants.length > 0 && filtered.length === 0) {
      const titleEl = plantEmptyState.querySelector('.garden-empty-card__title');
      const descEl = plantEmptyState.querySelector('.garden-empty-card__desc');
      if (titleEl) titleEl.textContent = 'No plants match your filter';
      if (descEl) descEl.textContent = 'Try clearing your search query or switching the care status filter.';
    } else if (plantEmptyState && allLoadedPlants.length === 0) {
      const titleEl = plantEmptyState.querySelector('.garden-empty-card__title');
      const descEl = plantEmptyState.querySelector('.garden-empty-card__desc');
      if (titleEl) titleEl.textContent = 'Your garden is empty';
      if (descEl) {
        descEl.innerHTML = 'Identify a plant and click <strong>Save Plant</strong> to add it to My Garden.';
      }
    }
  }

  if (gardenSearchInput) {
    gardenSearchInput.addEventListener('input', renderFilteredPlants);
  }
  if (gardenStatusFilter) {
    gardenStatusFilter.addEventListener('change', renderFilteredPlants);
  }

  if (logoutBtn) {
    logoutBtn.addEventListener('click', async function () {
      const isLoggedIn = Boolean(apiConfig && apiConfig.getToken());
      if (!isLoggedIn) {
        window.location.href = 'signin.html';
        return;
      }
      try {
        if (apiConfig) {
          await apiConfig.authFetch('/api/auth/logout', { method: 'POST' });
        }
      } catch (_) {
        // Ignore network errors during logout
      }
      if (apiConfig) {
        apiConfig.clearSession();
      }
      window.location.href = 'signin.html';
    });
  }

  if (plantGrid) {
    plantGrid.addEventListener('click', async function (event) {
      const removeBtn = event.target.closest('[data-remove-saved]');
      if (removeBtn) {
        event.stopPropagation();
        const savedId = removeBtn.getAttribute('data-remove-saved');
        const card = removeBtn.closest('.plant-card');
        removeBtn.disabled = true;
        try {
          const res = await apiConfig.authFetch('/api/garden/' + savedId, { method: 'DELETE' });
          if (res.ok && card) {
            card.remove();
            updateCounts();
          } else {
            removeBtn.disabled = false;
          }
        } catch (_) {
          removeBtn.disabled = false;
        }
        return;
      }

      const statusBtn = event.target.closest('[data-status-toggle]');
      if (statusBtn) {
        event.stopPropagation();
        const card = statusBtn.closest('.plant-card');
        const savedId = card && card.getAttribute('data-saved-id');
        const nextStatus =
          statusBtn.textContent.trim() === 'Healthy' ? 'Water due today' : 'Healthy';

        statusBtn.textContent = nextStatus;
        statusBtn.className =
          nextStatus === 'Healthy'
            ? 'care-status-pill care-status-pill--healthy'
            : 'care-status-pill care-status-pill--due';

        if (savedId && apiConfig) {
          apiConfig
            .authFetch('/api/garden/' + savedId, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ care_status: nextStatus })
            })
            .catch(function () {
              // Keep optimistic status
            });
        }
        return;
      }

      const card = event.target.closest('[data-saved-id]');
      if (card) {
        window.location.href =
          'plant-details.html?id=' + encodeURIComponent(card.getAttribute('data-saved-id'));
      }
    });

    plantGrid.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') {
        const card = event.target.closest('[data-saved-id]');
        if (card && event.target === card) {
          window.location.href =
            'plant-details.html?id=' + encodeURIComponent(card.getAttribute('data-saved-id'));
        }
      }
    });
  }

  if (diseaseGrid) {
    diseaseGrid.addEventListener('click', async function (event) {
      const removeBtn = event.target.closest('[data-remove-disease]');
      if (removeBtn) {
        event.stopPropagation();
        const diagId = removeBtn.getAttribute('data-remove-disease');
        const card = removeBtn.closest('.plant-card');
        removeBtn.disabled = true;
        try {
          const res = await apiConfig.authFetch('/api/diseases/saved/' + diagId, {
            method: 'DELETE'
          });
          if (res.ok && card) {
            card.remove();
            updateCounts();
          } else {
            removeBtn.disabled = false;
          }
        } catch (_) {
          removeBtn.disabled = false;
        }
        return;
      }

      const card = event.target.closest('[data-disease-id]');
      if (card) {
        window.location.href =
          'disease-details.html?id=' + encodeURIComponent(card.getAttribute('data-disease-id'));
      }
    });
  }

  if (newsletterForm && newsletterEmail && newsletterFeedback) {
    newsletterForm.addEventListener('submit', async function (event) {
      event.preventDefault();
      const email = newsletterEmail.value.trim();
      const pattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

      if (!email || !pattern.test(email)) {
        newsletterFeedback.textContent = 'Please enter a valid email address.';
        newsletterEmail.focus();
        return;
      }

      const currentUser = apiConfig ? apiConfig.getCurrentUser() : null;
      try {
        if (apiConfig) {
          await apiConfig.authFetch('/api/contact', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              name: (currentUser && currentUser.name) || 'Garden Subscriber',
              email: email,
              topic: 'Newsletter',
              message: 'Subscribed to Plant World garden updates.'
            })
          });
        }
      } catch (_) {
        // Confirm subscription gracefully
      }

      newsletterFeedback.textContent = 'Subscribed ' + email + ' to Plant World updates!';
      newsletterForm.reset();
    });
  }

  loadGardenAndDiseases();
})();
