/**
 * Plant World (GreenGuard) — Plant Identification Results Logic
 * Animates confidence bar, loads uploaded/captured image when provided,
 * and handles Save Plant toggle state in localStorage.
 */

(function () {
  'use strict';

  const SAVED_PLANTS_KEY = 'plantWorld_savedPlants';
  const IDENTIFIED_SAMPLE_KEY = 'plantWorld_identifiedSample';

  const topMatchImage = document.getElementById('topMatchImage');
  const confidenceBar = document.getElementById('confidenceBar');
  const resultsBanner = document.getElementById('resultsBanner');
  const saveButtons = Array.from(document.querySelectorAll('[data-save-plant]'));

  function readStorage(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function showBanner(message) {
    if (!resultsBanner) return;
    resultsBanner.className = 'status-banner results-toast is-visible status-banner--success';
    resultsBanner.textContent = message;
  }

  // If the user uploaded or captured a custom photo on identifier.html, show it here
  const identifiedSample = readStorage(IDENTIFIED_SAMPLE_KEY, null);
  if (
    topMatchImage &&
    identifiedSample &&
    identifiedSample.imageSrc &&
    (identifiedSample.sourceMode === 'uploaded' || identifiedSample.sourceMode === 'captured')
  ) {
    topMatchImage.src = identifiedSample.imageSrc;
  }

  // Animate confidence bar smoothly on mount
  if (confidenceBar) {
    const target = Number(confidenceBar.getAttribute('data-target-width') || 93.63);
    window.requestAnimationFrame(function () {
      window.setTimeout(function () {
        confidenceBar.style.width = Math.min(100, Math.max(0, target)) + '%';
      }, 60);
    });
  }

  // Sync saved state from localStorage
  function syncSaveButtons() {
    const saved = readStorage(SAVED_PLANTS_KEY, []);
    saveButtons.forEach(function (btn) {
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

  saveButtons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      const id = btn.getAttribute('data-plant-id');
      const name = btn.getAttribute('data-plant-name');
      const scientific = btn.getAttribute('data-plant-scientific');
      const family = btn.getAttribute('data-plant-family');
      const genus = btn.getAttribute('data-plant-genus');

      let saved = readStorage(SAVED_PLANTS_KEY, []);
      const exists = saved.some(function (item) {
        return item.id === id;
      });

      if (exists) {
        saved = saved.filter(function (item) {
          return item.id !== id;
        });
        showBanner(name + ' removed from your saved collection.');
      } else {
        saved.push({
          id: id,
          name: name,
          scientific: scientific,
          family: family,
          genus: genus,
          image: topMatchImage ? topMatchImage.getAttribute('src') : 'assets/dumb-cane.jpg',
          savedAt: new Date().toISOString()
        });
        showBanner(name + ' (' + scientific + ') saved to My Garden Collection.');
      }

      localStorage.setItem(SAVED_PLANTS_KEY, JSON.stringify(saved));
      syncSaveButtons();
    });
  });

  syncSaveButtons();
})();
