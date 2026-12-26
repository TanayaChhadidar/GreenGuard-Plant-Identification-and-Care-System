/**
 * Plant World (GreenGuard) — User Profile Logic
 * Loads authenticated user's profile (/api/auth/me), garden/reminder stats,
 * supports profile photo upload (/api/auth/profile-image), details update
 * (PATCH /api/auth/profile), and password change (POST /api/auth/change-password).
 */

(function () {
  'use strict';

  const apiConfig = window.PLANT_WORLD_API;

  const userGreeting = document.getElementById('userGreeting');
  const logoutBtn = document.getElementById('logoutBtn');
  const statusBanner = document.getElementById('profileStatusBanner');
  const profileGuestCard = document.getElementById('profileGuestCard');
  const profileContentGrid = document.getElementById('profileContentGrid');

  const profileAvatarImg = document.getElementById('profileAvatarImg');
  const profileAvatarFallback = document.getElementById('profileAvatarFallback');
  const summaryName = document.getElementById('summaryName');
  const summaryEmail = document.getElementById('summaryEmail');
  const summaryRole = document.getElementById('summaryRole');
  const summaryPlantsCount = document.getElementById('summaryPlantsCount');
  const summaryRemindersCount = document.getElementById('summaryRemindersCount');
  const summaryCreatedAt = document.getElementById('summaryCreatedAt');
  const summaryLastLogin = document.getElementById('summaryLastLogin');

  const profileImageInput = document.getElementById('profileImageInput');
  const uploadPhotoBtn = document.getElementById('uploadPhotoBtn');

  const profileDetailsForm = document.getElementById('profileDetailsForm');
  const profileNameInput = document.getElementById('profileName');
  const profileEmailInput = document.getElementById('profileEmail');
  const profilePhoneInput = document.getElementById('profilePhone');
  const profileNameError = document.getElementById('profileNameError');
  const profilePhoneError = document.getElementById('profilePhoneError');
  const saveProfileBtn = document.getElementById('saveProfileBtn');

  const changePasswordForm = document.getElementById('changePasswordForm');
  const currentPasswordInput = document.getElementById('currentPassword');
  const newPasswordInput = document.getElementById('newPassword');
  const confirmNewPasswordInput = document.getElementById('confirmNewPassword');
  const currentPasswordError = document.getElementById('currentPasswordError');
  const newPasswordError = document.getElementById('newPasswordError');
  const confirmNewPasswordError = document.getElementById('confirmNewPasswordError');
  const changePasswordBtn = document.getElementById('changePasswordBtn');

  function showBanner(type, message) {
    if (!statusBanner) return;
    if (!message) {
      statusBanner.className = 'status-banner';
      statusBanner.textContent = '';
      return;
    }
    statusBanner.className = 'status-banner is-visible status-banner--' + type;
    statusBanner.textContent = message;
  }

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

  function formatDate(isoString) {
    if (!isoString) return '—';
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  }

  function renderUser(user) {
    if (!user) return;
    const displayName = user.name || 'Gardener';
    if (userGreeting) userGreeting.textContent = 'Hi, ' + displayName;
    if (summaryName) summaryName.textContent = displayName;
    if (summaryEmail) summaryEmail.textContent = user.email || '—';
    if (summaryRole) summaryRole.textContent = user.role || 'user';
    if (summaryCreatedAt) summaryCreatedAt.textContent = formatDate(user.created_at);
    if (summaryLastLogin) summaryLastLogin.textContent = formatDate(user.last_login_at);

    if (profileNameInput) profileNameInput.value = displayName;
    if (profileEmailInput) profileEmailInput.value = user.email || '';
    if (profilePhoneInput) profilePhoneInput.value = user.phone || '';

    const initials = displayName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map(function (part) {
        return part.charAt(0).toUpperCase();
      })
      .join('');

    if (profileAvatarFallback) profileAvatarFallback.textContent = initials || 'U';

    if (user.profile_image_url && profileAvatarImg) {
      profileAvatarImg.src = user.profile_image_url;
      profileAvatarImg.hidden = false;
      if (profileAvatarFallback) profileAvatarFallback.hidden = true;
    } else {
      if (profileAvatarImg) profileAvatarImg.hidden = true;
      if (profileAvatarFallback) profileAvatarFallback.hidden = false;
    }
  }

  async function loadProfile() {
    const isLoggedIn = Boolean(apiConfig && apiConfig.getToken && apiConfig.getToken());
    if (logoutBtn) logoutBtn.textContent = isLoggedIn ? 'Logout' : 'Login';

    if (!isLoggedIn) {
      if (userGreeting) userGreeting.textContent = 'Guest';
      if (profileGuestCard) profileGuestCard.hidden = false;
      if (profileContentGrid) profileContentGrid.hidden = true;
      return;
    }

    if (profileGuestCard) profileGuestCard.hidden = true;
    if (profileContentGrid) profileContentGrid.hidden = false;

    const cachedUser = apiConfig.getCurrentUser ? apiConfig.getCurrentUser() : null;
    if (cachedUser) renderUser(cachedUser);

    try {
      const [meRes, gardenRes, remindersRes] = await Promise.all([
        apiConfig.authFetch('/api/auth/me'),
        apiConfig.authFetch('/api/garden'),
        apiConfig.authFetch('/api/reminders')
      ]);

      if (meRes.status === 401) {
        apiConfig.clearSession();
        if (profileGuestCard) profileGuestCard.hidden = false;
        if (profileContentGrid) profileContentGrid.hidden = true;
        if (userGreeting) userGreeting.textContent = 'Guest';
        if (logoutBtn) logoutBtn.textContent = 'Login';
        return;
      }

      if (meRes.ok) {
        const meData = await meRes.json();
        if (meData.user) {
          renderUser(meData.user);
          apiConfig.setSession(meData.user, apiConfig.getToken());
        }
      }

      if (gardenRes.ok && summaryPlantsCount) {
        const gData = await gardenRes.json();
        summaryPlantsCount.textContent = String(
          Array.isArray(gData.plants) ? gData.plants.length : 0
        );
      }

      if (remindersRes.ok && summaryRemindersCount) {
        const rData = await remindersRes.json();
        summaryRemindersCount.textContent = String(
          Array.isArray(rData.reminders) ? rData.reminders.length : 0
        );
      }
    } catch (_) {
      showBanner('error', 'Could not refresh live profile details from server.');
    }
  }

  if (uploadPhotoBtn && profileImageInput) {
    uploadPhotoBtn.addEventListener('click', function () {
      profileImageInput.click();
    });

    profileImageInput.addEventListener('change', async function () {
      const file = profileImageInput.files && profileImageInput.files[0];
      if (!file || !apiConfig) return;

      showBanner('', '');
      uploadPhotoBtn.disabled = true;
      uploadPhotoBtn.textContent = 'Uploading...';

      try {
        const formData = new FormData();
        formData.append('profile_image', file);
        const res = await apiConfig.authFetch('/api/auth/profile-image', {
          method: 'POST',
          body: formData
        });
        const data = await res.json().catch(function () {
          return {};
        });
        if (!res.ok) {
          showBanner('error', data.error || 'Could not upload profile photo.');
          return;
        }
        const current = apiConfig.getCurrentUser() || {};
        current.profile_image_url = data.profile_image_url;
        apiConfig.setSession(current, apiConfig.getToken());
        renderUser(current);
        showBanner('success', 'Profile photo updated.');
      } catch (_) {
        showBanner('error', 'Network error uploading profile photo.');
      } finally {
        uploadPhotoBtn.disabled = false;
        uploadPhotoBtn.textContent = 'Change Profile Photo';
        profileImageInput.value = '';
      }
    });
  }

  if (profileDetailsForm) {
    profileDetailsForm.addEventListener('submit', async function (event) {
      event.preventDefault();
      showBanner('', '');

      const name = profileNameInput ? profileNameInput.value.trim() : '';
      const phone = profilePhoneInput ? profilePhoneInput.value.trim() : '';
      let valid = true;

      if (name.length < 2) {
        setFieldError(profileNameInput, profileNameError, 'Name must be at least 2 characters.');
        valid = false;
      } else {
        setFieldError(profileNameInput, profileNameError, '');
      }

      if (phone) {
        const digits = phone.replace(/[\s\-().+]/g, '');
        if (!/^\d{10,15}$/.test(digits)) {
          setFieldError(
            profilePhoneInput,
            profilePhoneError,
            'Please enter a valid phone number (10-15 digits).'
          );
          valid = false;
        } else {
          setFieldError(profilePhoneInput, profilePhoneError, '');
        }
      } else {
        setFieldError(profilePhoneInput, profilePhoneError, '');
      }

      if (!valid || !apiConfig) return;

      if (saveProfileBtn) saveProfileBtn.disabled = true;
      try {
        const res = await apiConfig.authFetch('/api/auth/profile', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: name, phone: phone })
        });
        const data = await res.json().catch(function () {
          return {};
        });
        if (!res.ok || !data.user) {
          showBanner('error', data.error || 'Could not update profile.');
          return;
        }
        apiConfig.setSession(data.user, apiConfig.getToken());
        renderUser(data.user);
        showBanner('success', 'Profile details saved.');
      } catch (_) {
        showBanner('error', 'Network error updating profile.');
      } finally {
        if (saveProfileBtn) saveProfileBtn.disabled = false;
      }
    });
  }

  if (changePasswordForm) {
    changePasswordForm.addEventListener('submit', async function (event) {
      event.preventDefault();
      showBanner('', '');

      const currentPassword = currentPasswordInput ? currentPasswordInput.value : '';
      const newPassword = newPasswordInput ? newPasswordInput.value : '';
      const confirmPassword = confirmNewPasswordInput ? confirmNewPasswordInput.value : '';
      let valid = true;

      if (!currentPassword) {
        setFieldError(
          currentPasswordInput,
          currentPasswordError,
          'Please enter your current password.'
        );
        valid = false;
      } else {
        setFieldError(currentPasswordInput, currentPasswordError, '');
      }

      if (newPassword.length < 6) {
        setFieldError(
          newPasswordInput,
          newPasswordError,
          'New password must be at least 6 characters.'
        );
        valid = false;
      } else {
        setFieldError(newPasswordInput, newPasswordError, '');
      }

      if (confirmPassword !== newPassword) {
        setFieldError(
          confirmNewPasswordInput,
          confirmNewPasswordError,
          'Passwords do not match.'
        );
        valid = false;
      } else {
        setFieldError(confirmNewPasswordInput, confirmNewPasswordError, '');
      }

      if (!valid || !apiConfig) return;

      if (changePasswordBtn) changePasswordBtn.disabled = true;
      try {
        const res = await apiConfig.authFetch('/api/auth/change-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            current_password: currentPassword,
            new_password: newPassword
          })
        });
        const data = await res.json().catch(function () {
          return {};
        });
        if (!res.ok) {
          if (res.status === 401) {
            setFieldError(
              currentPasswordInput,
              currentPasswordError,
              data.error || 'Current password is incorrect.'
            );
          }
          showBanner('error', data.error || 'Could not update password.');
          return;
        }
        changePasswordForm.reset();
        showBanner('success', 'Password updated successfully.');
      } catch (_) {
        showBanner('error', 'Network error updating password.');
      } finally {
        if (changePasswordBtn) changePasswordBtn.disabled = false;
      }
    });
  }

  if (logoutBtn) {
    logoutBtn.addEventListener('click', async function () {
      const isLoggedIn = Boolean(apiConfig && apiConfig.getToken && apiConfig.getToken());
      if (!isLoggedIn) {
        window.location.href = 'signin.html';
        return;
      }
      try {
        await apiConfig.authFetch('/api/auth/logout', { method: 'POST' });
      } catch (_) {
        // Ignore logout network errors
      }
      apiConfig.clearSession();
      window.location.href = 'signin.html';
    });
  }

  loadProfile();
})();
