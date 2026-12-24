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

  function validatePhoneField(phoneInput, phoneError) {
    if (!phoneInput) return true;
    const value = phoneInput.value.trim();
    if (!value) {
      setFieldError(phoneInput, phoneError, 'Please enter your phone number.');
      return false;
    }
    const digits = value.replace(/[\s\-().+]/g, '');
    if (!/^\d{10,15}$/.test(digits)) {
      setFieldError(phoneInput, phoneError, 'Please enter a valid phone number (10-15 digits).');
      return false;
    }
    setFieldError(phoneInput, phoneError, '');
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
    const phoneInput = document.getElementById('phone');
    const passwordInput = document.getElementById('password');
    const confirmPasswordInput = document.getElementById('confirmPassword');
    const roleSelect = document.getElementById('role');

    const fullNameError = document.getElementById('fullNameError');
    const emailError = document.getElementById('emailError');
    const phoneError = document.getElementById('phoneError');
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
    if (phoneInput) {
      phoneInput.addEventListener('input', function () {
        if (phoneInput.classList.contains('is-invalid')) validatePhoneField(phoneInput, phoneError);
      });
    }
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
        validatePhoneField(phoneInput, phoneError) &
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
            phone: phoneInput ? phoneInput.value.trim() : '',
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

    const forgotPasswordForm = document.getElementById('forgotPasswordForm');
    const forgotPasswordLink = document.getElementById('forgotPasswordLink');
    const backToSigninBtn = document.getElementById('backToSigninBtn');
    const authCardEyebrow = document.getElementById('authCardEyebrow');
    const authCardTitle = document.getElementById('authCardTitle');
    const authCardSubtitle = document.getElementById('authCardSubtitle');

    const emailInput = document.getElementById('email');
    const passwordInput = document.getElementById('password');
    const emailError = document.getElementById('emailError');
    const passwordError = document.getElementById('passwordError');

    const resetEmailInput = document.getElementById('resetEmail');
    const resetNewPasswordInput = document.getElementById('resetNewPassword');
    const resetConfirmPasswordInput = document.getElementById('resetConfirmPassword');
    const resetEmailError = document.getElementById('resetEmailError');
    const resetNewPasswordError = document.getElementById('resetNewPasswordError');
    const resetConfirmPasswordError = document.getElementById('resetConfirmPasswordError');

    const resetPasswordToggle = initPasswordToggle(passwordInput, 'togglePasswordBtn', 'password');
    const resetNewPwdToggle = initPasswordToggle(
      resetNewPasswordInput,
      'toggleResetPasswordBtn',
      'new password'
    );
    const resetConfirmPwdToggle = initPasswordToggle(
      resetConfirmPasswordInput,
      'toggleResetConfirmBtn',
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

    function validateResetNewPassword() {
      if (!resetNewPasswordInput) return true;
      const value = resetNewPasswordInput.value;
      if (!value) {
        setFieldError(resetNewPasswordInput, resetNewPasswordError, 'Please enter a new password.');
        return false;
      }
      if (value.length < 6) {
        setFieldError(
          resetNewPasswordInput,
          resetNewPasswordError,
          'Password must be at least 6 characters.'
        );
        return false;
      }
      setFieldError(resetNewPasswordInput, resetNewPasswordError, '');
      return true;
    }

    function showSignInView() {
      if (!forgotPasswordForm) return;
      signinForm.hidden = false;
      forgotPasswordForm.hidden = true;
      if (authCardEyebrow) authCardEyebrow.textContent = 'WELCOME BACK';
      if (authCardTitle) authCardTitle.textContent = 'Sign in';
      if (authCardSubtitle) authCardSubtitle.textContent = 'Sign in to get back to your garden.';
    }

    function showForgotPasswordView() {
      if (!forgotPasswordForm) return;
      clearBanner();
      signinForm.hidden = true;
      forgotPasswordForm.hidden = false;
      if (authCardEyebrow) authCardEyebrow.textContent = 'ACCOUNT RECOVERY';
      if (authCardTitle) authCardTitle.textContent = 'Reset password';
      if (authCardSubtitle) {
        authCardSubtitle.textContent = 'Enter your account email and choose a new password.';
      }
      if (resetEmailInput && emailInput && emailInput.value.trim()) {
        resetEmailInput.value = emailInput.value.trim();
      }
      if (resetEmailInput) resetEmailInput.focus();
    }

    if (forgotPasswordLink) {
      forgotPasswordLink.addEventListener('click', showForgotPasswordView);
    }
    if (backToSigninBtn) {
      backToSigninBtn.addEventListener('click', function () {
        clearBanner();
        showSignInView();
      });
    }

    emailInput.addEventListener('input', function () {
      if (emailInput.classList.contains('is-invalid')) validateEmailField(emailInput, emailError);
    });
    passwordInput.addEventListener('input', function () {
      if (passwordInput.classList.contains('is-invalid')) validatePassword();
    });

    if (resetEmailInput) {
      resetEmailInput.addEventListener('input', function () {
        if (resetEmailInput.classList.contains('is-invalid')) {
          validateEmailField(resetEmailInput, resetEmailError);
        }
      });
    }
    if (resetNewPasswordInput) {
      resetNewPasswordInput.addEventListener('input', function () {
        if (resetNewPasswordInput.classList.contains('is-invalid')) validateResetNewPassword();
        if (resetConfirmPasswordInput && resetConfirmPasswordInput.classList.contains('is-invalid')) {
          validateConfirmPasswordField(
            resetNewPasswordInput,
            resetConfirmPasswordInput,
            resetConfirmPasswordError
          );
        }
      });
    }
    if (resetConfirmPasswordInput) {
      resetConfirmPasswordInput.addEventListener('input', function () {
        if (resetConfirmPasswordInput.classList.contains('is-invalid')) {
          validateConfirmPasswordField(
            resetNewPasswordInput,
            resetConfirmPasswordInput,
            resetConfirmPasswordError
          );
        }
      });
    }

    signinForm.addEventListener('submit', async function (event) {
      event.preventDefault();
      clearBanner();

      const valid = validateEmailField(emailInput, emailError) & validatePassword();

      if (!valid) return;

      const submitBtn = signinForm.querySelector('button[type="submit"]');
      if (submitBtn) submitBtn.disabled = true;

      const email = emailInput.value.trim().toLowerCase();
      const password = passwordInput.value;

      try {
        const response = await fetch(API_BASE_URL + '/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            email: email,
            password: password
          })
        });

        const data = await response.json().catch(function () {
          return {};
        });

        if (!response.ok) {
          if (response.status === 401) {
            setFieldError(passwordInput, passwordError, 'Invalid email or password.');
          }
          showBanner('error', data.error || 'Sign in failed. Please check your credentials.');
          return;
        }

        if (resetPasswordToggle) resetPasswordToggle();

        completeAuthSession(
          data.user,
          data.token,
          'Welcome back, ' +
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

    if (forgotPasswordForm) {
      forgotPasswordForm.addEventListener('submit', async function (event) {
        event.preventDefault();
        clearBanner();

        const valid =
          validateEmailField(resetEmailInput, resetEmailError) &
          validateResetNewPassword() &
          validateConfirmPasswordField(
            resetNewPasswordInput,
            resetConfirmPasswordInput,
            resetConfirmPasswordError
          );

        if (!valid) return;

        const submitBtn = forgotPasswordForm.querySelector('button[type="submit"]');
        if (submitBtn) submitBtn.disabled = true;

        const targetEmail = resetEmailInput.value.trim().toLowerCase();
        const newPassword = resetNewPasswordInput.value;

        try {
          const response = await fetch(API_BASE_URL + '/api/auth/forgot-password', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              email: targetEmail,
              new_password: newPassword
            })
          });

          const data = await response.json().catch(function () {
            return {};
          });

          if (!response.ok) {
            if (response.status === 404) {
              setFieldError(
                resetEmailInput,
                resetEmailError,
                data.error || 'No account found with that email.'
              );
            }
            showBanner('error', data.error || 'Could not reset password. Please try again.');
            return;
          }

          forgotPasswordForm.reset();
          if (resetNewPwdToggle) resetNewPwdToggle();
          if (resetConfirmPwdToggle) resetConfirmPwdToggle();

          showSignInView();
          if (emailInput) emailInput.value = targetEmail;
          if (passwordInput) passwordInput.value = '';
          showBanner('success', 'Password updated! Sign in with your new password.');
        } catch (_) {
          showBanner('error', 'Unable to reach the authentication server. Please try again.');
        } finally {
          if (submitBtn) submitBtn.disabled = false;
        }
      });
    }
  }

  initShowcaseCarousel();
  initRegisterForm();
  initSignInForm();
})();
