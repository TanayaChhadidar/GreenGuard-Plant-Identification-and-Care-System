/**
 * Plant World (GreenGuard) — Plant Identifier AI Logic
 * Handles image upload (file picker & drag-and-drop), live WebRTC camera preview,
 * photo capture onto canvas, and passing the selected image to the results screen.
 */

(function () {
  'use strict';

  const IDENTIFIED_SAMPLE_KEY = 'plantWorld_identifiedSample';
  const IDENTIFIED_RESULTS_KEY = 'plantWorld_identifiedResults';
  const apiConfig = window.PLANT_WORLD_API;
  const API_BASE_URL = apiConfig
    ? apiConfig.getBaseUrl()
    : (window.location.port === '5000' ? '' : 'http://127.0.0.1:5000');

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
  let currentImageBlob = null;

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
    currentImageBlob = file;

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
        captureCanvas.toBlob(
          function (blob) {
            if (blob) currentImageBlob = blob;
          },
          'image/jpeg',
          0.92
        );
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

  function captureFrameToBlob() {
    return new Promise(function (resolve, reject) {
      const width = cameraVideo.videoWidth || 960;
      const height = cameraVideo.videoHeight || 640;
      captureCanvas.width = width;
      captureCanvas.height = height;
      const ctx = captureCanvas.getContext('2d');
      ctx.drawImage(cameraVideo, 0, 0, width, height);

      const dataUrl = captureCanvas.toDataURL('image/jpeg', 0.92);
      previewImage.src = dataUrl;
      currentSourceMode = 'captured';
      currentFileName = 'captured-plant.jpg';

      captureCanvas.toBlob(
        function (blob) {
          if (blob) {
            currentImageBlob = blob;
            resolve(blob);
          } else {
            reject(new Error('Could not capture image from camera.'));
          }
        },
        'image/jpeg',
        0.92
      );
    });
  }

  function convertPreviewToJpegBlob(imgEl) {
    return new Promise(function (resolve) {
      if (!imgEl || !imgEl.naturalWidth || !imgEl.naturalHeight) {
        resolve(null);
        return;
      }
      const canvas = document.createElement('canvas');
      canvas.width = imgEl.naturalWidth;
      canvas.height = imgEl.naturalHeight;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(imgEl, 0, 0, canvas.width, canvas.height);
      canvas.toBlob(
        function (jpegBlob) {
          resolve(jpegBlob || null);
        },
        'image/jpeg',
        0.92
      );
    });
  }

  async function ensurePlantNetCompatibleBlob(blob) {
    if (!(blob instanceof Blob)) return blob;
    const type = (blob.type || '').toLowerCase();
    if (type === 'image/jpeg' || type === 'image/png') {
      return blob;
    }
    const converted = await convertPreviewToJpegBlob(previewImage);
    if (converted) {
      currentFileName = (currentFileName || 'plant').replace(/\.[^.]+$/, '') + '.jpg';
      return converted;
    }
    return blob;
  }

  async function getImageBlobForUpload() {
    if (activeStream && cameraVideo && cameraVideo.readyState >= 2) {
      const blob = await captureFrameToBlob();
      stopCameraStream();
      return blob;
    }

    if (currentImageBlob instanceof Blob) {
      return ensurePlantNetCompatibleBlob(currentImageBlob);
    }

    const imageSrc = previewImage ? previewImage.getAttribute('src') : 'assets/sunflower-preview.jpg';
    try {
      const res = await fetch(imageSrc);
      if (!res.ok) {
        throw new Error('Could not load the selected plant image.');
      }
      return ensurePlantNetCompatibleBlob(await res.blob());
    } catch (_) {
      throw new Error(
        'Could not read the preview image. Please upload a photo or open the app via http://127.0.0.1:5000/identifier.html.'
      );
    }
  }

  function createThumbnailDataUrl(imgEl, maxDim) {
    if (!imgEl || !imgEl.naturalWidth || !imgEl.naturalHeight) return null;
    const scale = Math.min(1, maxDim / Math.max(imgEl.naturalWidth, imgEl.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(imgEl.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(imgEl.naturalHeight * scale));
    const ctx = canvas.getContext('2d');
    ctx.drawImage(imgEl, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.8);
  }

  function persistIdentification(results, imageSrc, meta) {
    const timestamp = new Date().toISOString();
    const extra = meta || {};
    const samplePayload = {
      imageSrc: imageSrc,
      fileName: currentFileName,
      sourceMode: currentSourceMode,
      imagePath: extra.imagePath || '',
      imageUrl: extra.imageUrl || '',
      scanId: extra.scanId || null,
      timestamp: timestamp
    };
    const resultsPayload = {
      results: results,
      imageSrc: imageSrc,
      fileName: currentFileName,
      sourceMode: currentSourceMode,
      imagePath: extra.imagePath || '',
      imageUrl: extra.imageUrl || '',
      scanId: extra.scanId || null,
      timestamp: timestamp
    };

    try {
      localStorage.setItem(IDENTIFIED_SAMPLE_KEY, JSON.stringify(samplePayload));
      localStorage.setItem(IDENTIFIED_RESULTS_KEY, JSON.stringify(resultsPayload));
    } catch (_) {
      // Fallback: shrink image to a lightweight thumbnail so results fit inside localStorage quota
      const thumbSrc = createThumbnailDataUrl(previewImage, 640);
      samplePayload.imageSrc = thumbSrc || '';
      resultsPayload.imageSrc = thumbSrc || '';
      try {
        localStorage.setItem(IDENTIFIED_SAMPLE_KEY, JSON.stringify(samplePayload));
        localStorage.setItem(IDENTIFIED_RESULTS_KEY, JSON.stringify(resultsPayload));
      } catch (__) {
        resultsPayload.imageSrc = '';
        localStorage.setItem(IDENTIFIED_RESULTS_KEY, JSON.stringify(resultsPayload));
      }
    }
  }

  // Identify Plant CTA
  if (identifyBtn) {
    identifyBtn.addEventListener('click', async function () {
      clearBanner();

      if (window.PLANT_WORLD_CREDITS && window.PLANT_WORLD_CREDITS.isBlocked()) {
        showBanner('error', window.PLANT_WORLD_CREDITS.getBlockReason());
        return;
      }

      if (apiConfig && apiConfig.isHostedWithoutBackend()) {
        showBanner(
          'error',
          'GitHub Pages hosts the static UI only. Connect a deployed Flask backend via ?api=https://your-backend-url or run python backend/app.py locally.'
        );
        return;
      }

      if (identifyBtnLabel) {
        identifyBtnLabel.textContent = 'Identifying plant...';
      }
      identifyBtn.disabled = true;

      try {
        const imageBlob = await getImageBlobForUpload();
        const formData = new FormData();
        formData.append('plant_image', imageBlob, currentFileName || 'plant.jpg');

        let response;
        try {
          const fetcher = apiConfig && apiConfig.authFetch ? apiConfig.authFetch : fetch;
          response = await fetcher(
            apiConfig && apiConfig.authFetch ? '/identify' : API_BASE_URL + '/identify',
            {
              method: 'POST',
              body: formData
            }
          );
        } catch (_) {
          throw new Error(
            'Could not reach the Plant Identifier API server (' +
              (API_BASE_URL || window.location.origin) +
              '). Make sure Flask app.py is running.'
          );
        }

        let data = {};
        try {
          data = await response.json();
        } catch (_) {
          data = {};
        }

        if (window.PLANT_WORLD_CREDITS && data && data.credits) {
          window.PLANT_WORLD_CREDITS.update(data.credits);
        }

        if (!response.ok || data.error || !Array.isArray(data.results) || data.results.length === 0) {
          throw new Error(data.error || 'No plant matches found. Please try another photo.');
        }

        const imageSrc = previewImage ? previewImage.getAttribute('src') : 'assets/sunflower-preview.jpg';
        persistIdentification(data.results, imageSrc, {
          imagePath: data.image_path,
          imageUrl: data.image_url,
          scanId: data.scan_id
        });
        window.location.href = 'results.html';
      } catch (err) {
        const message = (err && err.message) || 'Plant identification failed. Please try again.';

        showBanner('error', message);
        if (identifyBtnLabel) {
          identifyBtnLabel.textContent = 'Identify Plant';
        }
        identifyBtn.disabled = false;
        if (window.PLANT_WORLD_CREDITS) {
          window.PLANT_WORLD_CREDITS.refresh();
        }
      }
    });
  }

  // Clean up camera when leaving page
  window.addEventListener('beforeunload', stopCameraStream);
})();
