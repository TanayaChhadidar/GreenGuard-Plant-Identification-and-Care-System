/**
 * Plant World (GreenGuard) — My Garden Collection Logic
 * Loads user greeting, renders saved plants from AI Identifier results alongside
 * the default collection, allows interactive care status toggling, and handles
 * newsletter subscription and logout.
 */

(function () {
  'use strict';

  const CURRENT_USER_KEY = 'plantWorld_currentUser';
  const SAVED_PLANTS_KEY = 'plantWorld_savedPlants';

  const userGreeting = document.getElementById('userGreeting');
  const logoutBtn = document.getElementById('logoutBtn');
  const plantGrid = document.getElementById('plantGrid');
  const collectionCountText = document.getElementById('collectionCountText');
  const newsletterForm = document.getElementById('newsletterForm');
  const newsletterEmail = document.getElementById('newsletterEmail');
  const newsletterFeedback = document.getElementById('newsletterFeedback');

  function readStorage(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  // Personalize greeting from logged-in demo user if available
  const currentUser = readStorage(CURRENT_USER_KEY, null);
  if (userGreeting && currentUser && currentUser.name) {
    userGreeting.textContent = 'Hi, ' + currentUser.name;
  }

  // If signed in as admin, provide a quick link back to Admin Panel
  if (currentUser && String(currentUser.role).toLowerCase() === 'admin' && logoutBtn && logoutBtn.parentNode) {
    const adminLink = document.createElement('a');
    adminLink.href = 'admin.html';
    adminLink.className = 'btn-outline btn-logout';
    adminLink.textContent = 'Admin';
    logoutBtn.parentNode.insertBefore(adminLink, logoutBtn);
  }

  // Logout button clears current session and returns to Sign In
  if (logoutBtn) {
    logoutBtn.addEventListener('click', function () {
      localStorage.removeItem(CURRENT_USER_KEY);
      window.location.href = 'signin.html';
    });
  }

  // Append any plants saved from results.html (avoiding duplicates of starter cards)
  const savedPlants = readStorage(SAVED_PLANTS_KEY, []);
  if (plantGrid && savedPlants.length > 0) {
    const existingNames = new Set(
      Array.from(plantGrid.querySelectorAll('.plant-card__name')).map(function (el) {
        return el.textContent.trim().toLowerCase();
      })
    );

    savedPlants.forEach(function (plant) {
      if (!plant || !plant.name) return;
      if (existingNames.has(plant.name.trim().toLowerCase())) return;
      existingNames.add(plant.name.trim().toLowerCase());

      const card = document.createElement('article');
      card.className = 'surface-card plant-card';

      const media = document.createElement('div');
      media.className = 'plant-card__media';

      const img = document.createElement('img');
      img.className = 'plant-card__img';
      img.src = plant.image || 'assets/dumb-cane.jpg';
      img.alt = plant.name;
      media.appendChild(img);

      const body = document.createElement('div');
      body.className = 'plant-card__body';

      const title = document.createElement('h2');
      title.className = 'plant-card__name';
      title.textContent = plant.name;

      const meta = document.createElement('p');
      meta.className = 'plant-card__meta';
      meta.textContent = 'Added today';

      const pill = document.createElement('button');
      pill.type = 'button';
      pill.className = 'care-status-pill care-status-pill--healthy';
      pill.setAttribute('data-status-toggle', '');
      pill.textContent = 'Healthy';

      body.appendChild(title);
      body.appendChild(meta);
      body.appendChild(pill);
      card.appendChild(media);
      card.appendChild(body);
      plantGrid.appendChild(card);
    });
  }

  // Update collection count pill
  if (plantGrid && collectionCountText) {
    const count = plantGrid.querySelectorAll('.plant-card').length;
    collectionCountText.textContent =
      count + (count === 1 ? ' plant in your collection' : ' plants in your collection');
  }

  // Interactive care status badge cycle (click to mark Healthy / Water due today)
  if (plantGrid) {
    plantGrid.addEventListener('click', function (event) {
      const btn = event.target.closest('[data-status-toggle]');
      if (!btn) return;

      if (!btn.dataset.originalLabel) {
        btn.dataset.originalLabel = btn.textContent.trim();
        btn.dataset.originalClass = btn.className;
      }

      if (btn.textContent.trim() === 'Healthy') {
        if (btn.dataset.originalLabel !== 'Healthy') {
          btn.textContent = btn.dataset.originalLabel;
          btn.className = btn.dataset.originalClass;
        } else {
          btn.textContent = 'Water due today';
          btn.className = 'care-status-pill care-status-pill--due';
        }
      } else {
        btn.textContent = 'Healthy';
        btn.className = 'care-status-pill care-status-pill--healthy';
      }
    });
  }

  // Newsletter form validation & confirmation
  if (newsletterForm && newsletterEmail && newsletterFeedback) {
    newsletterForm.addEventListener('submit', function (event) {
      event.preventDefault();
      const email = newsletterEmail.value.trim();
      const pattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

      if (!email || !pattern.test(email)) {
        newsletterFeedback.textContent = 'Please enter a valid email address.';
        newsletterEmail.focus();
        return;
      }

      newsletterFeedback.textContent = 'Subscribed ' + email + ' to Plant World updates!';
      newsletterForm.reset();
    });
  }
})();
