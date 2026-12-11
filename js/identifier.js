/**
 * Plant World (GreenGuard) — Plant Identifier AI Logic
 * Handles image upload (file picker & drag-and-drop), live WebRTC camera preview,
 * photo capture onto canvas, and passing the selected image to the results screen.
 */

(function () {
  'use strict';

  const IDENTIFIED_SAMPLE_KEY = 'plantWorld_identifiedSample';

  const previewTitle = document.getElementById('previewTitle');
  const cameraStatusChip = document.getElementById('cameraStatusChip');
  const cameraStatusText = document.getElementById('cameraStatusText');
  const previewStage = document.getElementById('previewStage');
  const cameraVideo = document.getElementById('cameraVideo');
  const previewImage = document.getElementById('previewImage');
  const captureCanvas = document.getElementById('captureCanvas');
  const captureFlash = document.getElementById('captureFlash');
  const previewHint = document.getElementById('previewHint');

  const captureBtn = document.getElementById('captureBtn');
  const chooseFileBtn = document.getElementById('chooseFileBtn');
  const plantFileInput = document.getElementById('plantFileInput');
  const uploadDropCard = document.getElementById('uploadDropCard');
  const toggleCameraBtn = document.getElementById('toggleCameraBtn');
  const toggleCameraLabel = document.getElementById('toggleCameraLabel');
  const identifyBtn = document.getElementById('identifyBtn');
  const identifyBtnLabel = document.getElementById('identifyBtnLabel');
  const identifierBanner = document.getElementById('identifierBanner');

  let activeStream = null;
  let currentSourceMode = 'sample'; // 'sample' | 'camera' | 'captured' | 'uploaded'
  let currentFileName = 'sunflower-preview.jpg';

  function showBanner(type, message) {
    if (!identifierBanner) return;
    identifierBanner.className = 'status-banner identifier-feedback is-visible status-banner--' + type;
    identifierBanner.textContent = message;
  }

  function clearBanner() {
    if (!identifierBanner) return;
    identifierBanner.className = 'status-banner identifier-feedback';
    identifierBanner.textContent = '';
  }

  function setStatusChip(label, muted) {
    if (cameraStatusText) {
      cameraStatusText.textContent = label;
    }
    if (cameraStatusChip) {
      cameraStatusChip.classList.toggle('status-chip--muted', Boolean(muted));
    }
  }

  function triggerFlash() {
    if (!captureFlash) return;
    captureFlash.classList.add('is-flashing');
    window.setTimeout(function () {
      captureFlash.classList.remove('is-flashing');
    }, 160);
  }

  function stopCameraStream() {
    if (activeStream) {
      activeStream.getTracks().forEach(function (track) {
        track.stop();
      });
      activeStream = null;
    }
    if (cameraVideo) {
      cameraVideo.srcObject = null;
      cameraVideo.style.display = 'none';
    }
    if (previewImage) {
      previewImage.style.display = 'block';
    }
    if (toggleCameraLabel) {
      toggleCameraLabel.textContent = 'Start Camera';
    }
  }

  async function startCameraStream() {
    clearBanner();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showBanner('error', 'Live camera access is unavailable in this browser. You can upload a plant photo instead.');
      return;
    }

    try {
      activeStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false
      });

      cameraVideo.srcObject = activeStream;
      cameraVideo.style.display = 'block';
      previewImage.style.display = 'none';
      currentSourceMode = 'camera';

      if (previewTitle) previewTitle.textContent = 'Camera preview';
      if (previewHint) previewHint.textContent = 'Center the plant in the frame.';
      if (toggleCameraLabel) toggleCameraLabel.textContent = 'Stop Camera';
      setStatusChip('CAMERA ON', false);
    } catch (err) {
      setStatusChip('CAMERA OFF', true);
      showBanner(
        'error',
        'Could not access the camera (' + (err && err.name ? err.name : 'permission denied') + '). Please upload an image instead.'
      );
    }
  }

  function loadImageFile(file) {
    if (!file || !file.type.startsWith('image/')) {
      showBanner('error', 'Please select a valid image file (JPG, PNG, or WebP).');
      return;
    }

    clearBanner();
    stopCameraStream();

    const reader = new FileReader();
    reader.onload = function (event) {
      previewImage.src = event.target.result;
      previewImage.style.display = 'block';
      currentSourceMode = 'uploaded';
      currentFileName = file.name;

      if (previewTitle) previewTitle.textContent = 'Uploaded preview';
      if (previewHint) previewHint.textContent = 'Loaded: ' + file.name;
      setStatusChip('IMAGE READY', false);
    };
    reader.readAsDataURL(file);
  }

  // Upload Button & File Input
  if (chooseFileBtn && plantFileInput) {
    chooseFileBtn.addEventListener('click', function () {
      plantFileInput.click();
    });

    plantFileInput.addEventListener('change', function () {
      if (plantFileInput.files && plantFileInput.files[0]) {
        loadImageFile(plantFileInput.files[0]);
      }
    });
  }

  // Drag & Drop onto preview stage or upload card
  [previewStage, uploadDropCard].forEach(function (dropTarget) {
    if (!dropTarget) return;

    ['dragenter', 'dragover'].forEach(function (evtName) {
      dropTarget.addEventListener(evtName, function (event) {
        event.preventDefault();
        dropTarget.classList.add('is-dragover');
      });
    });

    ['dragleave', 'drop'].forEach(function (evtName) {
      dropTarget.addEventListener(evtName, function (event) {
        event.preventDefault();
        dropTarget.classList.remove('is-dragover');
      });
    });

    dropTarget.addEventListener('drop', function (event) {
      const files = event.dataTransfer && event.dataTransfer.files;
      if (files && files[0]) {
        loadImageFile(files[0]);
      }
    });
  });

  // Camera Start / Stop Toggle
  if (toggleCameraBtn) {
    toggleCameraBtn.addEventListener('click', function () {
      if (activeStream) {
        stopCameraStream();
        setStatusChip('CAMERA OFF', true);
        if (previewHint) previewHint.textContent = 'Camera stopped. Upload a photo or restart camera.';
      } else {
        startCameraStream();
      }
    });
  }

  // Capture Photo Button (works for live camera or freezes current preview frame)
  if (captureBtn) {
    captureBtn.addEventListener('click', function () {
      clearBanner();
      triggerFlash();

      if (activeStream && cameraVideo.readyState >= 2) {
        const width = cameraVideo.videoWidth || 960;
        const height = cameraVideo.videoHeight || 640;
        captureCanvas.width = width;
        captureCanvas.height = height;
        const ctx = captureCanvas.getContext('2d');
        ctx.drawImage(cameraVideo, 0, 0, width, height);

        const dataUrl = captureCanvas.toDataURL('image/jpeg', 0.92);
        previewImage.src = dataUrl;
        stopCameraStream();
        currentSourceMode = 'captured';
        currentFileName = 'captured-plant.jpg';
      } else {
        currentSourceMode = 'captured';
      }

      if (previewTitle) previewTitle.textContent = 'Captured photo';
      if (previewHint) previewHint.textContent = 'Photo captured and ready to identify.';
      setStatusChip('PHOTO CAPTURED', false);
    });
  }

  // Identify Plant CTA
  if (identifyBtn) {
    identifyBtn.addEventListener('click', function () {
      clearBanner();

      const imageSrc = previewImage ? previewImage.getAttribute('src') : 'assets/sunflower-preview.jpg';
      try {
        localStorage.setItem(IDENTIFIED_SAMPLE_KEY, JSON.stringify({
          imageSrc: imageSrc,
          fileName: currentFileName,
          sourceMode: currentSourceMode,
          timestamp: new Date().toISOString()
        }));
      } catch (_) {
        // Ignore storage quota errors for large local images
      }

      if (identifyBtnLabel) {
        identifyBtnLabel.textContent = 'Analyzing plant...';
      }
      identifyBtn.disabled = true;

      window.setTimeout(function () {
        window.location.href = 'results.html';
      }, 400);
    });
  }

  // Clean up camera when leaving page
  window.addEventListener('beforeunload', stopCameraStream);
})();
