/**
 * Plant World (GreenGuard) — Contact Us Form Logic
 * Validates inputs and submits inquiries to POST /api/contact (Supabase PostgreSQL).
 */

(function () {
  'use strict';

  const apiConfig = window.PLANT_WORLD_API;

  const contactForm = document.getElementById('contactForm');
  if (!contactForm) return;

  const nameInput = document.getElementById('contactName');
  const emailInput = document.getElementById('contactEmail');
  const topicSelect = document.getElementById('contactTopic');
  const messageInput = document.getElementById('contactMessage');

  const nameError = document.getElementById('contactNameError');
  const emailError = document.getElementById('contactEmailError');
  const messageError = document.getElementById('contactMessageError');
  const contactBanner = document.getElementById('contactBanner');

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

  function showBanner(type, text) {
    if (!contactBanner) return;
    contactBanner.className = 'status-banner contact-feedback is-visible status-banner--' + type;
    contactBanner.textContent = text;
  }

  nameInput.addEventListener('input', function () {
    if (nameInput.classList.contains('is-invalid') && nameInput.value.trim()) {
      setError(nameInput, nameError, '');
    }
  });

  emailInput.addEventListener('input', function () {
    if (
      emailInput.classList.contains('is-invalid') &&
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailInput.value.trim())
    ) {
      setError(emailInput, emailError, '');
    }
  });

  messageInput.addEventListener('input', function () {
    if (messageInput.classList.contains('is-invalid') && messageInput.value.trim().length >= 5) {
      setError(messageInput, messageError, '');
    }
  });

  contactForm.addEventListener('submit', async function (event) {
    event.preventDefault();

    const name = nameInput.value.trim();
    const email = emailInput.value.trim();
    const topic = topicSelect.value;
    const message = messageInput.value.trim();

    let valid = true;

    if (!name) {
      setError(nameInput, nameError, 'Please enter your name.');
      valid = false;
    } else {
      setError(nameInput, nameError, '');
    }

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setError(emailInput, emailError, 'Please enter a valid email address.');
      valid = false;
    } else {
      setError(emailInput, emailError, '');
    }

    if (!message || message.length < 5) {
      setError(messageInput, messageError, 'Please write a short message.');
      valid = false;
    } else {
      setError(messageInput, messageError, '');
    }

    if (!valid) return;

    const submitBtn = contactForm.querySelector('button[type="submit"]');
    if (submitBtn) submitBtn.disabled = true;

    try {
      const fetcher = apiConfig && apiConfig.authFetch ? apiConfig.authFetch : fetch;
      const url =
        apiConfig && apiConfig.authFetch
          ? '/api/contact'
          : 'http://127.0.0.1:5000/api/contact';

      const response = await fetcher(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name,
          email: email,
          topic: topic,
          message: message
        })
      });

      const data = await response.json().catch(function () {
        return {};
      });

      if (!response.ok) {
        showBanner('error', data.error || 'Could not submit your message. Please try again.');
        return;
      }

      showBanner(
        'success',
        'Thank you, ' + name + '! Your ' + topic.toLowerCase() + ' message has been saved.'
      );
      contactForm.reset();
    } catch (_) {
      showBanner('error', 'Unable to reach the server to submit your message.');
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });
})();
