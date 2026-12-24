/**
 * Plant World (GreenGuard) — Dynamic Saved Disease Details Page
 * Loads saved disease diagnosis details by ?id=<saved_disease_id> with full ownership isolation.
 */

(function () {
  'use strict';

  const apiConfig = window.PLANT_WORLD_API;
  const userGreeting = document.getElementById('userGreeting');
  const logoutBtn = document.getElementById('logoutBtn');
  const banner = document.getElementById('diseaseDetailsBanner');
  const loadingCard = document.getElementById('diseaseLoadingCard');
  const shell = document.getElementById('diseaseDetailsShell');

  const diseaseHeroImage = document.getElementById('diseaseHeroImage');
  const diseaseRiskBadge = document.getElementById('diseaseRiskBadge');
  const diseasePathogenBadge = document.getElementById('diseasePathogenBadge');
  const diseaseCommonName = document.getElementById('diseaseCommonName');
  const diseaseScientificName = document.getElementById('diseaseScientificName');
  const diseaseMetaGrid = document.getElementById('diseaseMetaGrid');

  const diseaseSymptomsText = document.getElementById('diseaseSymptomsText');
  const diseaseCausesText = document.getElementById('diseaseCausesText');
  const diseaseOrganicText = document.getElementById('diseaseOrganicText');
  const diseaseChemicalText = document.getElementById('diseaseChemicalText');
  const diseasePreventionList = document.getElementById('diseasePreventionList');
  const removeDiseaseBtn = document.getElementById('removeDiseaseBtn');

  let currentDisease = null;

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

  function renderDiseaseDetails(disease) {
    currentDisease = disease;
    const title = disease.disease_name || 'Saved Diagnosis';
    document.title = title + ' — Plant World';

    if (diseaseHeroImage) {
      diseaseHeroImage.src = disease.image_url || 'assets/monstera-deliciosa.jpg';
      diseaseHeroImage.alt = title;
    }

    if (diseaseRiskBadge) {
      const risk = (disease.risk_level || disease.crop_health || 'unknown').toLowerCase();
      diseaseRiskBadge.textContent = risk.toUpperCase();
      diseaseRiskBadge.className = 'details-pill' +
        (risk === 'high' || risk === 'unhealthy'
          ? ' details-pill--danger'
          : risk === 'moderate' ? ' details-pill--warn' : '');
    }

    if (diseasePathogenBadge) {
      diseasePathogenBadge.textContent = formatDisplayValue(disease.pathogen_type);
    }

    if (diseaseCommonName) diseaseCommonName.textContent = title;
    if (diseaseScientificName) {
      diseaseScientificName.textContent = disease.scientific_name || 'Scientific pathogen name not specified';
    }

    if (diseaseMetaGrid) {
      diseaseMetaGrid.innerHTML = '';
      const metaItems = [
        { label: 'Affected Plant', value: formatDisplayValue(disease.crop_name) },
        { label: 'Crop Health', value: formatDisplayValue(disease.crop_health) },
        {
          label: 'Confidence',
          value: disease.confidence !== null && disease.confidence !== undefined
            ? Math.round(Number(disease.confidence) * 100) / 100 + '%'
            : 'Not specified'
        },
        {
          label: 'Saved On',
          value: disease.saved_at
            ? String(disease.saved_at).slice(0, 10)
            : (disease.diagnosed_at ? String(disease.diagnosed_at).slice(0, 10) : 'Not specified')
        }
      ];

      metaItems.forEach(function (entry) {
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
        diseaseMetaGrid.appendChild(box);
      });
    }

    if (diseaseSymptomsText) diseaseSymptomsText.textContent = formatDisplayValue(disease.symptoms);
    if (diseaseCausesText) diseaseCausesText.textContent = formatDisplayValue(disease.causes);
    if (diseaseOrganicText) diseaseOrganicText.textContent = formatDisplayValue(disease.treatment_organic);
    if (diseaseChemicalText) diseaseChemicalText.textContent = formatDisplayValue(disease.treatment_chemical);

    if (diseasePreventionList) {
      diseasePreventionList.innerHTML = '';
      const lines = (disease.preventive_measures || '')
        .split('\n')
        .map(function (s) { return s.trim(); })
        .filter(Boolean);
      if (lines.length === 0) {
        const li = document.createElement('li');
        li.textContent = 'Not specified';
        diseasePreventionList.appendChild(li);
      } else {
        lines.forEach(function (line) {
          const li = document.createElement('li');
          li.textContent = line;
          diseasePreventionList.appendChild(li);
        });
      }
    }

    if (loadingCard) loadingCard.hidden = true;
    if (shell) shell.hidden = false;
  }

  async function loadDiseaseDetails() {
    if (!apiConfig || !apiConfig.getToken()) {
      window.location.href = 'signin.html?redirect=' + encodeURIComponent(window.location.pathname + window.location.search);
      return;
    }

    renderGreeting();

    const params = new URLSearchParams(window.location.search);
    const diseaseId = params.get('id');
    if (!diseaseId) {
      if (loadingCard) loadingCard.textContent = 'Missing disease ID in URL.';
      showBanner('Please open a saved disease from My Garden.', 'error');
      return;
    }

    try {
      const res = await apiConfig.authFetch('/api/diseases/saved/' + encodeURIComponent(diseaseId));
      if (res.status === 401) {
        apiConfig.clearSession();
        window.location.href = 'signin.html?redirect=' + encodeURIComponent(window.location.pathname + window.location.search);
        return;
      }
      const data = await res.json().catch(function () { return {}; });
      if (!res.ok || !data.disease) {
        if (loadingCard) loadingCard.textContent = data.error || 'Saved disease not found.';
        showBanner(data.error || 'Saved disease not found.', 'error');
        return;
      }
      renderDiseaseDetails(data.disease);
    } catch (_) {
      if (loadingCard) loadingCard.textContent = 'Unable to load saved disease details.';
      showBanner('Could not reach backend server.', 'error');
    }
  }

  if (removeDiseaseBtn) {
    removeDiseaseBtn.addEventListener('click', async function () {
      if (!currentDisease || removeDiseaseBtn.disabled) return;
      removeDiseaseBtn.disabled = true;
      removeDiseaseBtn.textContent = 'Removing...';
      try {
        const res = await apiConfig.authFetch('/api/diseases/saved/' + currentDisease.id, {
          method: 'DELETE'
        });
        if (res.status === 401) {
          apiConfig.clearSession();
          window.location.href = 'signin.html';
          return;
        }
        if (!res.ok) {
          const body = await res.json().catch(function () { return {}; });
          showBanner(body.error || 'Could not remove saved disease.', 'error');
          removeDiseaseBtn.disabled = false;
          removeDiseaseBtn.textContent = 'Remove Saved Disease';
          return;
        }
        window.location.href = 'garden.html#savedDiseasesSection';
      } catch (_) {
        showBanner('Network error removing saved disease.', 'error');
        removeDiseaseBtn.disabled = false;
        removeDiseaseBtn.textContent = 'Remove Saved Disease';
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

  loadDiseaseDetails();
})();
