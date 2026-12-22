/**
 * Plant World (GreenGuard) — Frontend Auth Logic
 * Powers the rotating botanical showcase carousel, Create Account form,
 * and Sign In form with client-side validation and demo localStorage state.
 */

(function () {
  'use strict';

  const CURRENT_USER_KEY = 'plantWorld_currentUser';
  const apiHelper = window.PLANT_WORLD_API;
  const API_BASE_URL = apiHelper ? apiHelper.getBaseUrl() : 'http://127.0.0.1:5000';

  /* --------------------------------------------------------------------------
     1. Rotating Botanical Showcase Carousel
     -------------------------------------------------------------------------- */
  function initShowcaseCarousel() {
    const carouselEl = document.querySelector('[data-showcase-carousel]');
    if (!carouselEl) return;

    const slides = Array.from(carouselEl.querySelectorAll('.auth-showcase__img'));
    const dots = Array.from(carouselEl.querySelectorAll('.auth-showcase__dot'));
    const badgeEl = document.getElementById('showcaseBadge');
    const startAttr = Number(carouselEl.getAttribute('data-start-index') || 0);
    let currentSlide = Number.isNaN(startAttr) ? 0 : startAttr;
    let shuffleTimer = null;

    function showSlide(index) {
      if (!slides.length) return;
      currentSlide = (index + slides.length) % slides.length;

      slides.forEach(function (img, i) {
        img.classList.toggle('is-active', i === currentSlide);
      });

      dots.forEach(function (dot, i) {
        dot.classList.toggle('is-active', i === currentSlide);
      });

      if (badgeEl) {
        const nextLabel = slides[currentSlide].getAttribute('data-label');
        if (nextLabel) {
          badgeEl.textContent = nextLabel;
        }
      }
    }

    function stopShuffle() {
      if (shuffleTimer !== null) {
        window.clearInterval(shuffleTimer);
        shuffleTimer = null;
      }
    }

    function startShuffle() {
      stopShuffle();
      shuffleTimer = window.setInterval(function () {
        showSlide(currentSlide + 1);
      }, 3600);
    }

    dots.forEach(function (dot) {
      dot.addEventListener('click', function () {
        const idx = Number(dot.getAttribute('data-slide-index'));
        if (!Number.isNaN(idx)) {
          showSlide(idx);
          startShuffle();
        }
      });
    });

    showSlide(currentSlide);
    if (slides.length > 1) {
      startShuffle();
    }
  }

  /* --------------------------------------------------------------------------
     2. Shared Form Helpers
     -------------------------------------------------------------------------- */
  const formBanner = document.getElementById('formBanner');

  function setFieldError(inputEl, errorEl, message) {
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

  function showBanner(type, message) {
    if (!formBanner) return;
    formBanner.className = 'status-banner is-visible status-banner--' + type;
    formBanner.textContent = message;
    formBanner.style.marginBottom = '16px';
  }

  function clearBanner() {
    if (!formBanner) return;
    formBanner.className = 'status-banner';
    formBanner.textContent = '';
    formBanner.style.marginBottom = '0';
  }

  function initPasswordToggle(passwordInput, toggleBtnId, labelSuffix) {
    const toggleBtn = document.getElementById(toggleBtnId || 'togglePasswordBtn');
    if (!toggleBtn || !passwordInput) return null;

    const eyeOpenIcon = toggleBtn.querySelector('.eye-open-icon');
    const eyeClosedIcon = toggleBtn.querySelector('.eye-closed-icon');
    const suffix = labelSuffix || 'password';

    function resetVisibility() {
      passwordInput.type = 'password';
      toggleBtn.setAttribute('aria-pressed', 'false');
      toggleBtn.setAttribute('aria-label', 'Show ' + suffix);
      if (eyeOpenIcon && eyeClosedIcon) {
        eyeOpenIcon.style.display = 'block';
        eyeClosedIcon.style.display = 'none';
      }
    }

    toggleBtn.addEventListener('click', function () {
      const isHidden = passwordInput.type === 'password';
      passwordInput.type = isHidden ? 'text' : 'password';
      toggleBtn.setAttribute('aria-pressed', String(isHidden));
      toggleBtn.setAttribute('aria-label', (isHidden ? 'Hide ' : 'Show ') + suffix);
      if (eyeOpenIcon && eyeClosedIcon) {
        eyeOpenIcon.style.display = isHidden ? 'none' : 'block';
        eyeClosedIcon.style.display = isHidden ? 'block' : 'none';
      }
    });

    return resetVisibility;
  }

  function validateConfirmPasswordField(passwordInput, confirmInput, confirmError) {
    if (!confirmInput) return true;
    const value = confirmInput.value;
    if (!value) {
      setFieldError(confirmInput, confirmError, 'Please confirm your password.');
      return false;
    }
    if (value !== passwordInput.value) {
      setFieldError(confirmInput, confirmError, 'Passwords do not match.');
      return false;
    }
    setFieldError(confirmInput, confirmError, '');
    return true;
  }

  function validateEmailField(emailInput, emailError) {
    const value = emailInput.value.trim();
    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!value) {
      setFieldError(emailInput, emailError, 'Please enter your email address.');
      return false;
    }
    if (!emailPattern.test(value)) {
      setFieldError(emailInput, emailError, 'Please enter a valid email address.');
      return false;
    }
    setFieldError(emailInput, emailError, '');
    return true;
  }

  function validateRoleField(roleSelect, roleError) {
    if (!roleSelect.value) {
      setFieldError(roleSelect, roleError, 'Please select a role.');
      return false;
    }
    setFieldError(roleSelect, roleError, '');
    return true;
  }

  function syncSelectState(roleSelect) {
    if (!roleSelect) return;
    roleSelect.setAttribute('data-empty', roleSelect.value === '' ? 'true' : 'false');
  }

  function completeAuthSession(user, token, bannerMessage) {
    if (apiHelper) {
      apiHelper.setSession(user, token);
    } else {
      localStorage.setItem(CURRENT_USER_KEY, JSON.stringify(user));
    }

    showBanner('success', bannerMessage);

    window.setTimeout(function () {
      window.location.href = user.role === 'admin' ? 'admin.html' : 'garden.html';
    }, 650);
  }

  /* --------------------------------------------------------------------------
     3. Create Account Screen Logic
     -------------------------------------------------------------------------- */
  function initRegisterForm() {
    const registerForm = document.getElementById('registerForm');
    if (!registerForm) return;

    const fullNameInput = document.getElementById('fullName');
    const emailInput = document.getElementById('email');
    const passwordInput = document.getElementById('password');
    const confirmPasswordInput = document.getElementById('confirmPassword');
    const roleSelect = document.getElementById('role');

    const fullNameError = document.getElementById('fullNameError');
    const emailError = document.getElementById('emailError');
    const passwordError = document.getElementById('passwordError');
    const confirmPasswordError = document.getElementById('confirmPasswordError');
    const roleError = document.getElementById('roleError');

    const resetPasswordToggle = initPasswordToggle(passwordInput, 'togglePasswordBtn', 'password');
    const resetConfirmToggle = initPasswordToggle(
      confirmPasswordInput,
      'toggleConfirmPasswordBtn',
      'confirm password'
    );

    function validateName() {
      const value = fullNameInput.value.trim();
      if (!value) {
        setFieldError(fullNameInput, fullNameError, 'Please enter your name.');
        return false;
      }
      if (value.length < 2) {
        setFieldError(fullNameInput, fullNameError, 'Name must be at least 2 characters.');
        return false;
      }
      setFieldError(fullNameInput, fullNameError, '');
      return true;
    }

    function validatePassword() {
      const value = passwordInput.value;
      if (!value) {
        setFieldError(passwordInput, passwordError, 'Please create a password.');
        return false;
      }
      if (value.length < 6) {
        setFieldError(passwordInput, passwordError, 'Password must be at least 6 characters.');
        return false;
      }
      setFieldError(passwordInput, passwordError, '');
      return true;
    }

    fullNameInput.addEventListener('input', function () {
      if (fullNameInput.classList.contains('is-invalid')) validateName();
    });
    emailInput.addEventListener('input', function () {
      if (emailInput.classList.contains('is-invalid')) validateEmailField(emailInput, emailError);
    });
    passwordInput.addEventListener('input', function () {
      if (passwordInput.classList.contains('is-invalid')) validatePassword();
      if (confirmPasswordInput && confirmPasswordInput.classList.contains('is-invalid')) {
        validateConfirmPasswordField(passwordInput, confirmPasswordInput, confirmPasswordError);
      }
    });
    if (confirmPasswordInput) {
      confirmPasswordInput.addEventListener('input', function () {
        if (confirmPasswordInput.classList.contains('is-invalid')) {
          validateConfirmPasswordField(passwordInput, confirmPasswordInput, confirmPasswordError);
        }
      });
    }
    roleSelect.addEventListener('change', function () {
      syncSelectState(roleSelect);
      validateRoleField(roleSelect, roleError);
    });

    syncSelectState(roleSelect);

    registerForm.addEventListener('submit', async function (event) {
      event.preventDefault();
      clearBanner();

      const valid =
        validateName() &
        validateEmailField(emailInput, emailError) &
        validatePassword() &
        validateConfirmPasswordField(passwordInput, confirmPasswordInput, confirmPasswordError) &
        validateRoleField(roleSelect, roleError);

      if (!valid) return;

      const submitBtn = registerForm.querySelector('button[type="submit"]');
      if (submitBtn) submitBtn.disabled = true;

      try {
        const response = await fetch(API_BASE_URL + '/api/auth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            name: fullNameInput.value.trim(),
            email: emailInput.value.trim().toLowerCase(),
            password: passwordInput.value,
            role: roleSelect.value
          })
        });

        const data = await response.json().catch(function () {
          return {};
        });

        if (!response.ok) {
          if (response.status === 409) {
            setFieldError(emailInput, emailError, data.error || 'Email is already registered.');
          }
          showBanner('error', data.error || 'Could not create account. Please try again.');
          return;
        }

        registerForm.reset();
        syncSelectState(roleSelect);
        if (resetPasswordToggle) resetPasswordToggle();
        if (resetConfirmToggle) resetConfirmToggle();

        completeAuthSession(
          data.user,
          data.token,
          'Welcome to Plant World, ' +
            data.user.name +
            '! Opening ' +
            (data.user.role === 'admin' ? 'admin dashboard...' : 'your garden...')
        );
      } catch (_) {
        showBanner('error', 'Unable to reach the authentication server. Please try again.');
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });
  }

  /* --------------------------------------------------------------------------
     4. Sign In Screen Logic
     -------------------------------------------------------------------------- */
  function initSignInForm() {
    const signinForm = document.getElementById('signinForm');
    if (!signinForm) return;

    const emailInput = document.getElementById('email');
    const passwordInput = document.getElementById('password');
    const confirmPasswordInput = document.getElementById('confirmPassword');
    const roleSelect = document.getElementById('role');

    const emailError = document.getElementById('emailError');
    const passwordError = document.getElementById('passwordError');
    const confirmPasswordError = document.getElementById('confirmPasswordError');
    const roleError = document.getElementById('roleError');

    const resetPasswordToggle = initPasswordToggle(passwordInput, 'togglePasswordBtn', 'password');
    const resetConfirmToggle = initPasswordToggle(
      confirmPasswordInput,
      'toggleConfirmPasswordBtn',
      'confirm password'
    );

    function validatePassword() {
      if (!passwordInput.value) {
        setFieldError(passwordInput, passwordError, 'Please enter your password.');
        return false;
      }
      setFieldError(passwordInput, passwordError, '');
      return true;
    }

    emailInput.addEventListener('input', function () {
      if (emailInput.classList.contains('is-invalid')) validateEmailField(emailInput, emailError);
    });
    passwordInput.addEventListener('input', function () {
      if (passwordInput.classList.contains('is-invalid')) validatePassword();
      if (confirmPasswordInput && confirmPasswordInput.classList.contains('is-invalid')) {
        validateConfirmPasswordField(passwordInput, confirmPasswordInput, confirmPasswordError);
      }
    });
    if (confirmPasswordInput) {
      confirmPasswordInput.addEventListener('input', function () {
        if (confirmPasswordInput.classList.contains('is-invalid')) {
          validateConfirmPasswordField(passwordInput, confirmPasswordInput, confirmPasswordError);
        }
      });
    }
    roleSelect.addEventListener('change', function () {
      syncSelectState(roleSelect);
      validateRoleField(roleSelect, roleError);
    });

    syncSelectState(roleSelect);

    signinForm.addEventListener('submit', async function (event) {
      event.preventDefault();
      clearBanner();

      const valid =
        validateEmailField(emailInput, emailError) &
        validatePassword() &
        validateConfirmPasswordField(passwordInput, confirmPasswordInput, confirmPasswordError) &
        validateRoleField(roleSelect, roleError);

      if (!valid) return;

      const submitBtn = signinForm.querySelector('button[type="submit"]');
      if (submitBtn) submitBtn.disabled = true;

      const email = emailInput.value.trim().toLowerCase();
      const password = passwordInput.value;
      const role = roleSelect.value;
      const roleLabel = roleSelect.options[roleSelect.selectedIndex].text;

      try {
        const response = await fetch(API_BASE_URL + '/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            email: email,
            password: password,
            role: role
          })
        });

        const data = await response.json().catch(function () {
          return {};
        });

        if (!response.ok) {
          if (response.status === 401) {
            setFieldError(passwordInput, passwordError, 'Invalid email or password.');
          } else if (response.status === 403) {
            setFieldError(roleSelect, roleError, 'Selected role does not match your account.');
          }
          showBanner('error', data.error || 'Sign in failed. Please check your credentials.');
          return;
        }

        if (resetPasswordToggle) resetPasswordToggle();
        if (resetConfirmToggle) resetConfirmToggle();

        completeAuthSession(
          data.user,
          data.token,
          'Welcome back, ' +
            data.user.name +
            '! Signed in as ' +
            roleLabel +
            '. Opening ' +
            (data.user.role === 'admin' ? 'admin dashboard...' : 'your garden...')
        );
      } catch (_) {
        showBanner('error', 'Unable to reach the authentication server. Please try again.');
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });
  }

  initShowcaseCarousel();
  initRegisterForm();
  initSignInForm();
})();
