/**
 * Plant World (GreenGuard) — Plant Identification Results Logic
 * Renders identification results from the Flask /identify API (stored in localStorage),
 * animates the confidence bar, displays the uploaded/captured photo,
 * and handles Save Plant state (localStorage + Flask /save_plant endpoint).
 */

(function () {
  'use strict';

  const SAVED_PLANTS_KEY = 'plantWorld_savedPlants';
  const IDENTIFIED_SAMPLE_KEY = 'plantWorld_identifiedSample';
  const IDENTIFIED_RESULTS_KEY = 'plantWorld_identifiedResults';
  const CURRENT_USER_KEY = 'plantWorld_currentUser';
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
      setSaveButtonDataset(topMatchSaveBtn, top);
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

  function getSaveButtons() {
    return Array.from(document.querySelectorAll('[data-save-plant]'));
  }

  function syncSaveButtons() {
    const saved = readStorage(SAVED_PLANTS_KEY, []);
    getSaveButtons().forEach(function (btn) {
      const id = btn.getAttribute('data-plant-id');
      const isSaved = saved.some(function (item) {
        return item.id === id;
      });
      btn.classList.toggle('is-saved', isSaved);
      const labelEl = btn.querySelector('.save-label');
      if (labelEl) {
        labelEl.textContent = isSaved ? 'Saved' : 'Save Plant';
      }
    });
  }

  async function savePlantToBackend(plantData) {
    if (apiConfig && apiConfig.isHostedWithoutBackend()) return false;
    const imageSrc = topMatchImage ? topMatchImage.getAttribute('src') : '';
    if (!imageSrc) return false;

    const imgRes = await fetch(imageSrc);
    if (!imgRes.ok) return false;
    const blob = await imgRes.blob();

    const currentUser = readStorage(CURRENT_USER_KEY, null);
    const formData = new FormData();
    formData.append('plant_image', blob, 'plant.jpg');
    if (currentUser && currentUser.id) {
      formData.append('user_id', String(currentUser.id));
    }
    formData.append('common_name', plantData.name);
    formData.append('scientific_name', plantData.scientific);
    formData.append('family', plantData.family);
    formData.append('genus', plantData.genus);
    formData.append('confidence', plantData.confidence || '0');

    const response = await fetch(API_BASE_URL + '/save_plant', {
      method: 'POST',
      body: formData
    });

    return response.ok;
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
  document.addEventListener('click', function (event) {
    const btn = event.target.closest('[data-save-plant]');
    if (!btn) return;

    const id = btn.getAttribute('data-plant-id');
    const name = btn.getAttribute('data-plant-name');
    const scientific = btn.getAttribute('data-plant-scientific');
    const family = btn.getAttribute('data-plant-family');
    const genus = btn.getAttribute('data-plant-genus');
    const confidence = btn.getAttribute('data-plant-confidence');

    let saved = readStorage(SAVED_PLANTS_KEY, []);
    const exists = saved.some(function (item) {
      return item.id === id;
    });

    if (exists) {
      saved = saved.filter(function (item) {
        return item.id !== id;
      });
      localStorage.setItem(SAVED_PLANTS_KEY, JSON.stringify(saved));
      syncSaveButtons();
      showBanner(name + ' removed from your saved collection.');
      return;
    }

    saved.push({
      id: id,
      name: name,
      scientific: scientific,
      family: family,
      genus: genus,
      confidence: confidence,
      image: topMatchImage ? topMatchImage.getAttribute('src') : 'assets/dumb-cane.jpg',
      savedAt: new Date().toISOString()
    });
    localStorage.setItem(SAVED_PLANTS_KEY, JSON.stringify(saved));
    syncSaveButtons();
    showBanner(name + ' (' + scientific + ') saved to My Garden Collection.');

    savePlantToBackend({
      name: name,
      scientific: scientific,
      family: family,
      genus: genus,
      confidence: confidence
    }).catch(function () {
      // Keep local collection saved even if backend DB is unavailable
    });
  });

  syncSaveButtons();
})();
