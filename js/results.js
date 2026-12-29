/**
 * Plant World (GreenGuard) — Plant Identification Results Logic
 * Renders identification results from the Flask /identify API (stored in localStorage),
 * animates the confidence bar, displays the uploaded/captured photo,
 * and handles Save Plant state (localStorage + Flask /save_plant endpoint).
 */

(function () {
  'use strict';

  const IDENTIFIED_SAMPLE_KEY = 'plantWorld_identifiedSample';
  const IDENTIFIED_RESULTS_KEY = 'plantWorld_identifiedResults';
  const apiConfig = window.PLANT_WORLD_API;
  const API_BASE_URL = apiConfig
    ? apiConfig.getBaseUrl()
    : (window.location.port === '5000' ? '' : 'http://127.0.0.1:5000');

  const topMatchImage = document.getElementById('topMatchImage');
  const topMatchName = document.getElementById('topMatchName');
  const topMatchScientific = document.getElementById('topMatchScientific');
  const topMatchTaxonomy = document.getElementById('topMatchTaxonomy');
  const topMatchConfidence = document.getElementById('topMatchConfidence');
  const confidenceTrack = document.querySelector('.confidence-track');
  const confidenceBar = document.getElementById('confidenceBar');
  const topMatchSaveBtn = document.querySelector('.top-match-card [data-save-plant]');
  const otherMatchesSection = document.querySelector('.other-matches');
  const otherMatchesGrid = document.querySelector('.other-matches__grid');
  const resultsBanner = document.getElementById('resultsBanner');
  const duplicatePlantModal = document.getElementById('duplicatePlantModal');
  const duplicateModalDesc = document.getElementById('duplicateModalDesc');
  const appendExistingBtn = document.getElementById('appendExistingBtn');
  const createNewCardBtn = document.getElementById('createNewCardBtn');
  const cancelDuplicateBtn = document.getElementById('cancelDuplicateBtn');

  let cachedGardenPlants = [];

  function readStorage(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function showBanner(message, type) {
    if (!resultsBanner) return;
    const tone = type === 'error' ? 'error' : 'success';
    resultsBanner.className = 'status-banner results-toast is-visible status-banner--' + tone;
    resultsBanner.textContent = message;
  }

  function slugifyId(scientificName, commonName) {
    const base = (scientificName || commonName || 'plant').toLowerCase();
    return base.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'plant';
  }

  function formatConfidence(value) {
    const num = Number(value);
    if (Number.isNaN(num)) return '0';
    return String(Math.round(num * 100) / 100);
  }

  function createBookmarkIcon(size) {
    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');

    const path = document.createElementNS(svgNS, 'path');
    path.setAttribute('d', 'm19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z');
    svg.appendChild(path);
    return svg;
  }

  function setSaveButtonDataset(btn, plant) {
    if (!btn || !plant) return;
    const commonName = plant.common_name || plant.scientific_name || 'Unknown plant';
    const scientificName = plant.scientific_name || 'N/A';
    const family = plant.family || 'N/A';
    const genus = plant.genus || 'N/A';
    const confidence = formatConfidence(plant.confidence);

    btn.setAttribute('data-plant-id', slugifyId(scientificName, commonName));
    btn.setAttribute('data-plant-name', commonName);
    btn.setAttribute('data-plant-scientific', scientificName);
    btn.setAttribute('data-plant-family', family);
    btn.setAttribute('data-plant-genus', genus);
    btn.setAttribute('data-plant-confidence', confidence);
    if (plant.isTopMatch) {
      btn.setAttribute('data-top-match', 'true');
    }
  }

  function createAlternativeCard(plant) {
    const commonName = plant.common_name || plant.scientific_name || 'Unknown plant';
    const scientificName = plant.scientific_name || 'N/A';
    const family = plant.family || 'N/A';
    const genus = plant.genus || 'N/A';
    const confidence = formatConfidence(plant.confidence);

    const article = document.createElement('article');
    article.className = 'surface-card alt-match-card';

    const infoWrapper = document.createElement('div');

    const topRow = document.createElement('div');
    topRow.className = 'alt-match__top';

    const nameEl = document.createElement('h3');
    nameEl.className = 'alt-match__name';
    nameEl.textContent = commonName;

    const pillEl = document.createElement('span');
    pillEl.className = 'confidence-pill';
    pillEl.textContent = confidence + '% confidence';

    topRow.appendChild(nameEl);
    topRow.appendChild(pillEl);

    const sciEl = document.createElement('p');
    sciEl.className = 'alt-match__scientific';
    sciEl.textContent = scientificName;

    const taxEl = document.createElement('p');
    taxEl.className = 'alt-match__taxonomy';
    taxEl.textContent = 'Family: ' + family + ' \u00A0\u00A0 Genus: ' + genus;

    infoWrapper.appendChild(topRow);
    infoWrapper.appendChild(sciEl);
    infoWrapper.appendChild(taxEl);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn-outline alt-match__btn';
    btn.setAttribute('data-save-plant', '');
    setSaveButtonDataset(btn, plant);

    const labelSpan = document.createElement('span');
    labelSpan.className = 'save-label';
    labelSpan.textContent = 'Save Plant';

    btn.appendChild(labelSpan);
    btn.appendChild(createBookmarkIcon(13));

    article.appendChild(infoWrapper);
    article.appendChild(btn);

    return article;
  }

  function renderIdentifiedResults() {
    const identifiedSample = readStorage(IDENTIFIED_SAMPLE_KEY, null);
    const identifiedResults = readStorage(IDENTIFIED_RESULTS_KEY, null);

    const previewSrc =
      (identifiedResults && identifiedResults.imageSrc) ||
      (identifiedSample && identifiedSample.imageSrc) ||
      '';

    if (topMatchImage && previewSrc) {
      topMatchImage.src = previewSrc;
    }

    if (!identifiedResults || !Array.isArray(identifiedResults.results) || identifiedResults.results.length === 0) {
      return;
    }

    const top = identifiedResults.results[0];
    const commonName = top.common_name || top.scientific_name || 'Unknown plant';
    const scientificName = top.scientific_name || 'N/A';
    const family = top.family || 'N/A';
    const genus = top.genus || 'N/A';
    const confidence = formatConfidence(top.confidence);

    if (topMatchImage) {
      topMatchImage.alt = commonName + ' (' + scientificName + ')';
    }
    if (topMatchName) {
      topMatchName.textContent = commonName;
    }
    if (topMatchScientific) {
      topMatchScientific.textContent = scientificName;
    }
    if (topMatchTaxonomy) {
      topMatchTaxonomy.textContent = 'Family: ' + family + ' \u00A0\u00B7\u00A0 Genus: ' + genus;
    }
    if (topMatchConfidence) {
      topMatchConfidence.textContent = confidence + '%';
    }
    if (confidenceTrack) {
      confidenceTrack.setAttribute('aria-valuenow', confidence);
    }
    if (confidenceBar) {
      confidenceBar.setAttribute('data-target-width', confidence);
    }
    if (topMatchSaveBtn) {
      setSaveButtonDataset(topMatchSaveBtn, Object.assign({}, top, { isTopMatch: true }));
    }

    const alternatives = identifiedResults.results.slice(1);
    if (otherMatchesSection && otherMatchesGrid) {
      otherMatchesGrid.innerHTML = '';
      if (alternatives.length === 0) {
        otherMatchesSection.style.display = 'none';
      } else {
        otherMatchesSection.style.display = '';
        alternatives.forEach(function (alt) {
          otherMatchesGrid.appendChild(createAlternativeCard(alt));
        });
      }
    }
  }

  function setButtonSavedState(btn, savedId) {
    if (!btn) return;
    const isSaved = Boolean(savedId);
    if (isSaved) {
      btn.setAttribute('data-saved-id', String(savedId));
    } else {
      btn.removeAttribute('data-saved-id');
    }
    btn.classList.toggle('is-saved', isSaved);
    const labelEl = btn.querySelector('.save-label');
    if (labelEl) {
      labelEl.textContent = isSaved ? 'Saved' : 'Save Plant';
    }
  }

  async function syncSaveButtonsFromBackend() {
    if (!apiConfig || !apiConfig.getToken() || apiConfig.isHostedWithoutBackend()) {
      return;
    }
    const identifiedResults = readStorage(IDENTIFIED_RESULTS_KEY, null);
    const scanId = identifiedResults && identifiedResults.scanId ? Number(identifiedResults.scanId) : null;
    if (!scanId) return;

    try {
      const res = await apiConfig.authFetch('/api/garden');
      if (!res.ok) return;
      const data = await res.json().catch(function () {
        return {};
      });
      const plants = Array.isArray(data.plants) ? data.plants : [];
      cachedGardenPlants = plants;
      getSaveButtons().forEach(function (btn) {
        const sci = (btn.getAttribute('data-plant-scientific') || '').toLowerCase();
        const match = plants.find(function (p) {
          return Number(p.scanned_plant_id) === scanId &&
            (p.scientific_name || '').toLowerCase() === sci;
        });
        if (match && match.id) {
          setButtonSavedState(btn, match.id);
        }
      });
    } catch (_) {
      // Ignore sync errors
    }
  }

  async function fetchExistingMatch(plantData) {
    if (!apiConfig || !apiConfig.getToken() || apiConfig.isHostedWithoutBackend()) {
      return null;
    }
    try {
      const res = await apiConfig.authFetch('/api/garden');
      if (res.ok) {
        const data = await res.json().catch(function () { return {}; });
        if (Array.isArray(data.plants)) {
          cachedGardenPlants = data.plants;
        }
      }
    } catch (_) {
      // Fallback to cachedGardenPlants
    }
    const targetSci = String(plantData.scientific || '').trim().toLowerCase();
    const targetName = String(plantData.name || '').trim().toLowerCase();
    return cachedGardenPlants.find(function (p) {
      const pSci = String(p.scientific_name || '').trim().toLowerCase();
      const pName = String(p.common_name || '').trim().toLowerCase();
      return (targetSci && pSci === targetSci) || (targetName && pName === targetName);
    }) || null;
  }

  function askDuplicateAction(plantData, existingPlant) {
    if (!duplicatePlantModal || !appendExistingBtn || !createNewCardBtn || !cancelDuplicateBtn) {
      return Promise.resolve('new');
    }
    if (duplicateModalDesc) {
      const existingName = existingPlant.nickname || existingPlant.common_name || plantData.name;
      duplicateModalDesc.textContent =
        existingName +
        ' is already saved in My Garden. Would you like to append this scan to the existing card or create a new card?';
    }
    duplicatePlantModal.hidden = false;

    return new Promise(function (resolve) {
      function cleanup(choice) {
        duplicatePlantModal.hidden = true;
        appendExistingBtn.removeEventListener('click', onAppend);
        createNewCardBtn.removeEventListener('click', onNew);
        cancelDuplicateBtn.removeEventListener('click', onCancel);
        duplicatePlantModal.removeEventListener('click', onBackdrop);
        document.removeEventListener('keydown', onKeydown);
        resolve(choice);
      }
      function onAppend() { cleanup('append'); }
      function onNew() { cleanup('new'); }
      function onCancel() { cleanup('cancel'); }
      function onBackdrop(event) {
        if (event.target === duplicatePlantModal) cleanup('cancel');
      }
      function onKeydown(event) {
        if (event.key === 'Escape') cleanup('cancel');
      }

      appendExistingBtn.addEventListener('click', onAppend);
      createNewCardBtn.addEventListener('click', onNew);
      cancelDuplicateBtn.addEventListener('click', onCancel);
      duplicatePlantModal.addEventListener('click', onBackdrop);
      document.addEventListener('keydown', onKeydown);
    });
  }

  async function savePlantToBackend(plantData, isTopMatch, appendToId) {
    if (!apiConfig || !apiConfig.getToken()) {
      throw new Error('Please sign in first to save plants to My Garden.');
    }
    if (apiConfig.isHostedWithoutBackend()) {
      throw new Error('Backend API URL is not configured.');
    }

    const identifiedResults = readStorage(IDENTIFIED_RESULTS_KEY, null);
    const identifiedSample = readStorage(IDENTIFIED_SAMPLE_KEY, null);
    const formData = new FormData();
    formData.append('common_name', plantData.name);
    formData.append('scientific_name', plantData.scientific);
    formData.append('family', plantData.family || '');
    formData.append('genus', plantData.genus || '');
    formData.append('confidence', plantData.confidence || '0');
    if (appendToId) {
      formData.append('append_to_id', String(appendToId));
    }

    if (isTopMatch && identifiedResults && identifiedResults.scanId) {
      formData.append('scanned_plant_id', String(identifiedResults.scanId));
    }

    const details = {
      family: plantData.family || '',
      genus: plantData.genus || '',
      confidence: plantData.confidence ? Number(plantData.confidence) : null,
      source: (identifiedSample && identifiedSample.mode) || 'upload',
      identified_at: (identifiedResults && identifiedResults.timestamp) || new Date().toISOString()
    };
    formData.append('identification_details', JSON.stringify(details));

    const imageSrc = topMatchImage ? topMatchImage.getAttribute('src') : '';
    if (identifiedResults && identifiedResults.imagePath) {
      formData.append('image_path', identifiedResults.imagePath);
    } else if (imageSrc) {
      const imgRes = await fetch(imageSrc).catch(function () {
        return null;
      });
      if (imgRes && imgRes.ok) {
        formData.append('plant_image', await imgRes.blob(), 'plant.jpg');
      }
    }

    const res = await apiConfig.authFetch('/api/garden', {
      method: 'POST',
      body: formData
    });
    const body = await res.json().catch(function () {
      return {};
    });
    if (res.status === 401) {
      apiConfig.clearSession();
      throw new Error('Your session expired. Please sign in again to save plants.');
    }
    if (!res.ok || !body.plant) {
      throw new Error(body.error || 'Could not save plant to My Garden.');
    }
    return body.plant;
  }

  async function removePlantFromBackend(savedId) {
    if (!savedId || !apiConfig || !apiConfig.getToken()) {
      throw new Error('Please sign in first.');
    }
    const res = await apiConfig.authFetch('/api/garden/' + savedId, { method: 'DELETE' });
    if (res.status === 401) {
      apiConfig.clearSession();
      throw new Error('Your session expired. Please sign in again.');
    }
    if (!res.ok) {
      const body = await res.json().catch(function () {
        return {};
      });
      throw new Error(body.error || 'Could not remove plant from My Garden.');
    }
  }

  // Render API results first, then animate confidence bar
  renderIdentifiedResults();

  if (confidenceBar) {
    const target = Number(confidenceBar.getAttribute('data-target-width') || 0);
    window.requestAnimationFrame(function () {
      window.setTimeout(function () {
        confidenceBar.style.width = Math.min(100, Math.max(0, target)) + '%';
      }, 60);
    });
  }

  // Delegate Save Plant button clicks (handles top match + dynamic alternative matches)
  document.addEventListener('click', async function (event) {
    const btn = event.target.closest('[data-save-plant]');
    if (!btn || btn.disabled) return;

    if (!apiConfig || !apiConfig.getToken()) {
      showBanner('Please sign in to save plants to your personal My Garden collection.', 'error');
      return;
    }

    const name = btn.getAttribute('data-plant-name') || 'Plant';
    const scientific = btn.getAttribute('data-plant-scientific') || '';
    const family = btn.getAttribute('data-plant-family') || '';
    const genus = btn.getAttribute('data-plant-genus') || '';
    const confidence = btn.getAttribute('data-plant-confidence') || '0';
    const isTopMatch = btn.getAttribute('data-top-match') === 'true';
    const existingSavedId = btn.getAttribute('data-saved-id');

    btn.disabled = true;
    const labelEl = btn.querySelector('.save-label');

    try {
      if (existingSavedId) {
        if (labelEl) labelEl.textContent = 'Removing...';
        await removePlantFromBackend(existingSavedId);
        setButtonSavedState(btn, null);
        showBanner(name + ' removed from My Garden.', 'success');
      } else {
        const plantPayload = {
          name: name,
          scientific: scientific,
          family: family,
          genus: genus,
          confidence: confidence
        };

        const existingMatch = await fetchExistingMatch(plantPayload);
        let appendToId = null;
        if (existingMatch && existingMatch.id) {
          const choice = await askDuplicateAction(plantPayload, existingMatch);
          if (choice === 'cancel') {
            setButtonSavedState(btn, null);
            return;
          }
          if (choice === 'append') {
            appendToId = existingMatch.id;
          }
        }

        if (labelEl) labelEl.textContent = 'Saving...';
        const dbPlant = await savePlantToBackend(plantPayload, isTopMatch, appendToId);
        setButtonSavedState(btn, dbPlant.id);
        showBanner(
          appendToId
            ? 'Appended new scan to existing ' + name + ' card in My Garden.'
            : name + ' (' + scientific + ') saved as a new card in My Garden.',
          'success'
        );
      }
    } catch (err) {
      setButtonSavedState(btn, existingSavedId || null);
      showBanner((err && err.message) || 'Action failed. Please try again.', 'error');
    } finally {
      btn.disabled = false;
    }
  });

  syncSaveButtonsFromBackend();
})();
