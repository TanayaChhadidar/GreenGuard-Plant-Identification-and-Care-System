/**
 * Plant World (GreenGuard) — Plant Disease Detection Logic
 * Handles image upload (file picker & drag-and-drop), live WebRTC camera preview,
 * photo capture onto canvas, JPEG/PNG normalization for Pl@ntNet /v2/diseases/identify,
 * and rendering EPPO disease results & Pl@ntNet reference images.
 */

(function () {
  'use strict';

  const API_BASE_URL =
    window.PLANT_WORLD_API_BASE ||
    (window.location.port === '5000' ? '' : 'http://127.0.0.1:5000');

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
  const organSelect = document.getElementById('organSelect');
  const detectBtn = document.getElementById('detectBtn');
  const detectBtnLabel = document.getElementById('detectBtnLabel');
  const diseaseBanner = document.getElementById('diseaseBanner');

  const diagnosisResultSection = document.getElementById('diagnosisResultSection');
  const diagnosisImage = document.getElementById('diagnosisImage');
  const diagnosisSeverityBadge = document.getElementById('diagnosisSeverityBadge');
  const diagnosisEppoBadge = document.getElementById('diagnosisEppoBadge');
  const diagnosisName = document.getElementById('diagnosisName');
  const diagnosisEppoCode = document.getElementById('diagnosisEppoCode');
  const diagnosisEppoLink = document.getElementById('diagnosisEppoLink');
  const diagnosisConfidence = document.getElementById('diagnosisConfidence');
  const diagnosisConfidenceTrack = document.getElementById('diagnosisConfidenceTrack');
  const diagnosisConfidenceBar = document.getElementById('diagnosisConfidenceBar');
  const referenceImagesSection = document.getElementById('referenceImagesSection');
  const referenceImagesGrid = document.getElementById('referenceImagesGrid');
  const otherDiseasesSection = document.getElementById('otherDiseasesSection');
  const otherDiseasesGrid = document.getElementById('otherDiseasesGrid');
  const diagnosisQuotaNote = document.getElementById('diagnosisQuotaNote');
  const scanAnotherBtn = document.getElementById('scanAnotherBtn');

  let activeStream = null;
  let currentFileName = 'monstera-deliciosa.jpg';
  let currentImageBlob = null;

  function showBanner(type, message) {
    if (!diseaseBanner) return;
    diseaseBanner.className = 'status-banner identifier-feedback is-visible status-banner--' + type;
    diseaseBanner.textContent = message;
  }

  function clearBanner() {
    if (!diseaseBanner) return;
    diseaseBanner.className = 'status-banner identifier-feedback';
    diseaseBanner.textContent = '';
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
      showBanner('error', 'Live camera access is unavailable in this browser. You can upload a photo instead.');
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

      if (previewTitle) previewTitle.textContent = 'Camera preview';
      if (previewHint) previewHint.textContent = 'Center the affected leaf, flower, fruit, or bark in the frame.';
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
      showBanner('error', 'Please select a valid image file (JPG or PNG).');
      return;
    }

    clearBanner();
    stopCameraStream();
    currentImageBlob = file;

    const reader = new FileReader();
    reader.onload = function (event) {
      previewImage.src = event.target.result;
      previewImage.style.display = 'block';
      currentFileName = file.name;

      if (previewTitle) previewTitle.textContent = 'Uploaded preview';
      if (previewHint) previewHint.textContent = 'Loaded: ' + file.name;
      setStatusChip('IMAGE READY', false);
    };
    reader.readAsDataURL(file);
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

  // Pl@ntNet Diseases API only accepts image/jpeg or image/png
  function convertBlobToJpeg(blob) {
    return new Promise(function (resolve, reject) {
      const objectUrl = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(objectUrl);
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth || 960;
        canvas.height = img.naturalHeight || 640;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0);
        canvas.toBlob(
          function (jpegBlob) {
            if (jpegBlob) {
              resolve(jpegBlob);
            } else {
              reject(new Error('Could not convert image to JPEG format.'));
            }
          },
          'image/jpeg',
          0.92
        );
      };
      img.onerror = function () {
        URL.revokeObjectURL(objectUrl);
        reject(new Error('Could not decode the selected image.'));
      };
      img.src = objectUrl;
    });
  }

  async function getImageBlobForUpload() {
    let blob;
    if (activeStream && cameraVideo && cameraVideo.readyState >= 2) {
      blob = await captureFrameToBlob();
      stopCameraStream();
      return blob;
    }

    if (currentImageBlob instanceof Blob) {
      blob = currentImageBlob;
    } else {
      const imageSrc = previewImage ? previewImage.getAttribute('src') : 'assets/monstera-deliciosa.jpg';
      try {
        const res = await fetch(imageSrc);
        if (!res.ok) {
          throw new Error('Could not load the preview image.');
        }
        blob = await res.blob();
      } catch (_) {
        throw new Error(
          'Could not read the preview image. Please upload a JPG/PNG photo or open the app via http://127.0.0.1:5000/disease.html.'
        );
      }
    }

    if (blob.type !== 'image/jpeg' && blob.type !== 'image/png') {
      blob = await convertBlobToJpeg(blob);
      currentFileName = (currentFileName || 'plant').replace(/\.[^.]+$/, '') + '.jpg';
    }

    return blob;
  }

  function createReferenceCard(imgData, diseaseName) {
    const card = document.createElement('article');
    card.className = 'surface-card reference-card';

    const media = document.createElement('div');
    media.className = 'reference-card__media';

    const img = document.createElement('img');
    img.className = 'reference-card__img';
    img.src = imgData.url;
    img.alt = diseaseName + (imgData.organ ? ' (' + imgData.organ + ')' : '');
    img.loading = 'lazy';
    media.appendChild(img);

    const caption = document.createElement('div');
    caption.className = 'reference-card__caption';

    if (imgData.organ) {
      const organEl = document.createElement('span');
      organEl.className = 'reference-card__organ';
      organEl.textContent = imgData.organ;
      caption.appendChild(organEl);
    }

    if (imgData.citation) {
      const creditEl = document.createElement('p');
      creditEl.className = 'reference-card__credit';
      creditEl.textContent = imgData.citation;
      caption.appendChild(creditEl);
    }

    card.appendChild(media);
    card.appendChild(caption);
    return card;
  }

  function createAltDiseaseCard(disease) {
    const article = document.createElement('article');
    article.className = 'surface-card alt-match-card';

    const wrapper = document.createElement('div');
    const topRow = document.createElement('div');
    topRow.className = 'alt-match__top';

    const nameEl = document.createElement('h4');
    nameEl.className = 'alt-match__name';
    nameEl.textContent = disease.name || disease.eppo_code || 'Unknown Disease';

    const confNum = Math.round((Number(disease.confidence) || 0) * 100) / 100;
    const pillEl = document.createElement('span');
    pillEl.className = 'confidence-pill';
    pillEl.textContent = confNum + '% confidence';

    topRow.appendChild(nameEl);
    topRow.appendChild(pillEl);

    const eppoEl = document.createElement('p');
    eppoEl.className = 'alt-match__taxonomy';
    eppoEl.style.marginBottom = '8px';
    eppoEl.textContent = 'EPPO Code: ' + (disease.eppo_code || 'N/A');

    wrapper.appendChild(topRow);
    wrapper.appendChild(eppoEl);
    article.appendChild(wrapper);

    if (disease.eppo_code && disease.eppo_code !== 'N/A') {
      const link = document.createElement('a');
      link.href = 'https://gd.eppo.int/taxon/' + encodeURIComponent(disease.eppo_code);
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.className = 'btn-outline alt-match__btn';
      link.textContent = 'View EPPO Info';
      article.appendChild(link);
    }

    return article;
  }

  function renderDiagnosis(data) {
    const results = data && Array.isArray(data.results) ? data.results : [];
    if (results.length === 0 || !diagnosisResultSection) return;

    const primary = results[0];
    const previewSrc = previewImage ? previewImage.getAttribute('src') : 'assets/monstera-deliciosa.jpg';
    const confidence = Math.min(100, Math.max(0, Math.round((Number(primary.confidence) || 0) * 100) / 100));
    const severity = (primary.severity || 'moderate').toLowerCase();
    const eppoCode = primary.eppo_code || 'N/A';

    if (diagnosisImage && previewSrc) {
      diagnosisImage.src = previewSrc;
      diagnosisImage.alt = (primary.name || 'Plant') + ' scanned sample';
    }

    if (diagnosisSeverityBadge) {
      diagnosisSeverityBadge.className = 'severity-pill';
      if (severity === 'high') {
        diagnosisSeverityBadge.classList.add('severity-pill--high');
        diagnosisSeverityBadge.textContent = 'HIGH CONFIDENCE';
      } else if (severity === 'low') {
        diagnosisSeverityBadge.classList.add('severity-pill--healthy');
        diagnosisSeverityBadge.textContent = 'LOW PROBABILITY';
      } else {
        diagnosisSeverityBadge.classList.add('severity-pill--moderate');
        diagnosisSeverityBadge.textContent = 'MODERATE MATCH';
      }
    }

    if (diagnosisEppoBadge) {
      diagnosisEppoBadge.textContent = 'EPPO: ' + eppoCode;
    }
    if (diagnosisName) {
      diagnosisName.textContent = primary.name || eppoCode;
    }
    if (diagnosisEppoCode) {
      diagnosisEppoCode.textContent = eppoCode;
    }
    if (diagnosisEppoLink) {
      diagnosisEppoLink.href =
        eppoCode !== 'N/A'
          ? 'https://gd.eppo.int/taxon/' + encodeURIComponent(eppoCode)
          : 'https://gd.eppo.int/';
    }
    if (diagnosisConfidence) {
      diagnosisConfidence.textContent = confidence + '%';
    }
    if (diagnosisConfidenceTrack) {
      diagnosisConfidenceTrack.setAttribute('aria-valuenow', String(confidence));
    }
    if (diagnosisConfidenceBar) {
      diagnosisConfidenceBar.style.width = '0';
      diagnosisConfidenceBar.setAttribute('data-target-width', String(confidence));
    }

    const refImages = Array.isArray(primary.images) ? primary.images : [];
    if (referenceImagesSection && referenceImagesGrid) {
      referenceImagesGrid.innerHTML = '';
      if (refImages.length === 0) {
        referenceImagesSection.hidden = true;
      } else {
        referenceImagesSection.hidden = false;
        refImages.forEach(function (imgItem) {
          referenceImagesGrid.appendChild(createReferenceCard(imgItem, primary.name || eppoCode));
        });
      }
    }

    const alternatives = results.slice(1);
    if (otherDiseasesSection && otherDiseasesGrid) {
      otherDiseasesGrid.innerHTML = '';
      if (alternatives.length === 0) {
        otherDiseasesSection.hidden = true;
      } else {
        otherDiseasesSection.hidden = false;
        alternatives.forEach(function (alt) {
          otherDiseasesGrid.appendChild(createAltDiseaseCard(alt));
        });
      }
    }

    if (diagnosisQuotaNote) {
      diagnosisQuotaNote.textContent =
        typeof data.remaining_requests === 'number'
          ? 'Pl@ntNet daily quota remaining: ' + data.remaining_requests + ' requests'
          : '';
    }

    diagnosisResultSection.hidden = false;
    window.requestAnimationFrame(function () {
      window.setTimeout(function () {
        if (diagnosisConfidenceBar) {
          diagnosisConfidenceBar.style.width = confidence + '%';
        }
      }, 60);
    });

    diagnosisResultSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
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

  // Capture Photo Button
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
        currentFileName = 'captured-plant.jpg';
      }

      if (previewTitle) previewTitle.textContent = 'Captured photo';
      if (previewHint) previewHint.textContent = 'Photo captured and ready for disease detection.';
      setStatusChip('PHOTO CAPTURED', false);
    });
  }

  // Detect Disease CTA
  if (detectBtn) {
    detectBtn.addEventListener('click', async function () {
      clearBanner();

      if (detectBtnLabel) {
        detectBtnLabel.textContent = 'Analyzing disease...';
      }
      detectBtn.disabled = true;

      try {
        const imageBlob = await getImageBlobForUpload();
        const formData = new FormData();
        formData.append('plant_image', imageBlob, currentFileName || 'plant.jpg');
        if (organSelect && organSelect.value) {
          formData.append('organ', organSelect.value);
        }

        let response;
        try {
          response = await fetch(API_BASE_URL + '/detect_disease', {
            method: 'POST',
            body: formData
          });
        } catch (_) {
          throw new Error(
            'Could not reach the Disease Detection API server (' +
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

        if (!response.ok || data.error || !Array.isArray(data.results) || data.results.length === 0) {
          throw new Error(
            data.error || 'No plant disease matches found. Try a closer JPG or PNG photo of the affected area.'
          );
        }

        showBanner('success', 'Pl@ntNet disease identification completed.');
        renderDiagnosis(data);
      } catch (err) {
        showBanner('error', (err && err.message) || 'Disease detection failed. Please try again.');
      } finally {
        if (detectBtnLabel) {
          detectBtnLabel.textContent = 'Detect Disease';
        }
        detectBtn.disabled = false;
      }
    });
  }

  if (scanAnotherBtn) {
    scanAnotherBtn.addEventListener('click', function () {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }

  window.addEventListener('beforeunload', stopCameraStream);
})();
