/**
 * Plant World (GreenGuard) — Plant Disease Detection Logic
 * Handles image upload (file picker & drag-and-drop), live WebRTC camera preview,
 * photo capture onto canvas, POST /detect_disease (Plant.id v3 Health Assessment),
 * and rendering diagnosis, treatment steps, and similar images.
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
  const detectBtn = document.getElementById('detectBtn');
  const detectBtnLabel = document.getElementById('detectBtnLabel');
  const diseaseBanner = document.getElementById('diseaseBanner');

  const diagnosisResultSection = document.getElementById('diagnosisResultSection');
  const diagnosisImage = document.getElementById('diagnosisImage');
  const diagnosisSeverityBadge = document.getElementById('diagnosisSeverityBadge');
  const diagnosisCategoryBadge = document.getElementById('diagnosisCategoryBadge');
  const diagnosisName = document.getElementById('diagnosisName');
  const diagnosisCause = document.getElementById('diagnosisCause');
  const diagnosisDescription = document.getElementById('diagnosisDescription');
  const diagnosisConfidence = document.getElementById('diagnosisConfidence');
  const diagnosisConfidenceTrack = document.getElementById('diagnosisConfidenceTrack');
  const diagnosisConfidenceBar = document.getElementById('diagnosisConfidenceBar');
  const diagnosisLearnMoreLink = document.getElementById('diagnosisLearnMoreLink');
  const diagnosisCommonNamesList = document.getElementById('diagnosisCommonNamesList');
  const diagnosisTreatmentList = document.getElementById('diagnosisTreatmentList');
  const referenceImagesSection = document.getElementById('referenceImagesSection');
  const referenceImagesGrid = document.getElementById('referenceImagesGrid');
  const otherDiseasesSection = document.getElementById('otherDiseasesSection');
  const otherDiseasesGrid = document.getElementById('otherDiseasesGrid');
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
      showBanner('error', 'Live camera access is unavailable in this browser. You can upload a leaf photo instead.');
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
      if (previewHint) previewHint.textContent = 'Center the affected leaf or stem in the frame.';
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
      currentFileName = file.name;

      if (previewTitle) previewTitle.textContent = 'Uploaded leaf preview';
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
      currentFileName = 'captured-leaf.jpg';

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

  async function getImageBlobForUpload() {
    if (activeStream && cameraVideo && cameraVideo.readyState >= 2) {
      const blob = await captureFrameToBlob();
      stopCameraStream();
      return blob;
    }

    if (currentImageBlob instanceof Blob) {
      return currentImageBlob;
    }

    const imageSrc = previewImage ? previewImage.getAttribute('src') : 'assets/monstera-deliciosa.jpg';
    try {
      const res = await fetch(imageSrc);
      if (!res.ok) {
        throw new Error('Could not load the preview image.');
      }
      return await res.blob();
    } catch (_) {
      throw new Error(
        'Could not read the preview image. Please upload a photo or open the app via http://127.0.0.1:5000/disease.html.'
      );
    }
  }

  function populateList(listEl, items, fallbackText) {
    if (!listEl) return;
    listEl.innerHTML = '';
    const list = Array.isArray(items) && items.length > 0 ? items : [fallbackText];
    list.forEach(function (entry) {
      const li = document.createElement('li');
      li.textContent = entry;
      listEl.appendChild(li);
    });
  }

  function createReferenceCard(imgData, diseaseName) {
    const card = document.createElement('article');
    card.className = 'surface-card reference-card';

    const media = document.createElement('div');
    media.className = 'reference-card__media';

    const img = document.createElement('img');
    img.className = 'reference-card__img';
    img.src = imgData.url;
    img.alt = diseaseName + ' reference image';
    img.loading = 'lazy';
    media.appendChild(img);
    card.appendChild(media);

    if (imgData.citation) {
      const caption = document.createElement('div');
      caption.className = 'reference-card__caption';
      const creditEl = document.createElement('p');
      creditEl.className = 'reference-card__credit';
      creditEl.textContent = imgData.citation;
      caption.appendChild(creditEl);
      card.appendChild(caption);
    }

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
    nameEl.textContent = disease.name || 'Secondary Condition';

    const confNum = Math.round((Number(disease.confidence) || 0) * 100) / 100;
    const pillEl = document.createElement('span');
    pillEl.className = 'confidence-pill';
    pillEl.textContent = confNum + '% confidence';

    topRow.appendChild(nameEl);
    topRow.appendChild(pillEl);

    const causeEl = document.createElement('p');
    causeEl.className = 'alt-match__scientific';
    causeEl.textContent = disease.cause || 'Pathogenic or environmental stress';

    const catEl = document.createElement('p');
    catEl.className = 'alt-match__taxonomy';
    catEl.style.marginBottom = disease.url ? '12px' : '0';
    catEl.textContent = 'Category: ' + (disease.category || 'Plant Disease');

    wrapper.appendChild(topRow);
    wrapper.appendChild(causeEl);
    wrapper.appendChild(catEl);
    article.appendChild(wrapper);

    if (disease.url) {
      const link = document.createElement('a');
      link.href = disease.url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.className = 'btn-outline alt-match__btn';
      link.textContent = 'Learn More';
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

    if (diagnosisImage && previewSrc) {
      diagnosisImage.src = previewSrc;
      diagnosisImage.alt = (primary.name || 'Plant') + ' scanned sample';
    }

    if (diagnosisSeverityBadge) {
      diagnosisSeverityBadge.className = 'severity-pill';
      if (severity === 'healthy') {
        diagnosisSeverityBadge.classList.add('severity-pill--healthy');
        diagnosisSeverityBadge.textContent = 'HEALTHY';
      } else if (severity === 'high') {
        diagnosisSeverityBadge.classList.add('severity-pill--high');
        diagnosisSeverityBadge.textContent = 'HIGH CONFIDENCE';
      } else if (severity === 'low') {
        diagnosisSeverityBadge.classList.add('severity-pill--healthy');
        diagnosisSeverityBadge.textContent = 'LOW RISK';
      } else {
        diagnosisSeverityBadge.classList.add('severity-pill--moderate');
        diagnosisSeverityBadge.textContent = 'MODERATE RISK';
      }
    }

    if (diagnosisCategoryBadge) {
      diagnosisCategoryBadge.textContent = (primary.category || 'Plant Disease').toUpperCase();
    }
    if (diagnosisName) {
      diagnosisName.textContent = primary.name || 'Unknown Condition';
    }
    if (diagnosisCause) {
      diagnosisCause.textContent = primary.cause || 'Environmental or pathogenic stress';
    }
    if (diagnosisDescription) {
      diagnosisDescription.textContent =
        primary.description || 'Review the treatment guidance and monitor foliage closely.';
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

    if (diagnosisLearnMoreLink) {
      if (primary.url) {
        diagnosisLearnMoreLink.href = primary.url;
        diagnosisLearnMoreLink.hidden = false;
      } else {
        diagnosisLearnMoreLink.hidden = true;
      }
    }

    const overviewItems = [];
    if (typeof data.is_healthy === 'boolean') {
      overviewItems.push(
        'Overall plant health check: ' +
          (data.is_healthy ? 'Healthy' : 'Issue detected') +
          (typeof data.is_healthy_probability === 'number'
            ? ' (' + data.is_healthy_probability + '% healthy score)'
            : '')
      );
    }
    if (primary.scientific_name && primary.scientific_name !== primary.name) {
      overviewItems.push('Pathogen / Class name: ' + primary.scientific_name);
    }
    if (Array.isArray(primary.common_names) && primary.common_names.length > 0) {
      overviewItems.push('Common names: ' + primary.common_names.join(', '));
    }

    populateList(
      diagnosisCommonNamesList,
      overviewItems,
      'Inspect upper and lower leaf surfaces for spots, lesions, or pests.'
    );
    populateList(
      diagnosisTreatmentList,
      primary.treatments,
      'Isolate affected foliage and avoid overhead watering while monitoring.'
    );

    const refImages = Array.isArray(primary.images) ? primary.images : [];
    if (referenceImagesSection && referenceImagesGrid) {
      referenceImagesGrid.innerHTML = '';
      if (refImages.length === 0) {
        referenceImagesSection.hidden = true;
      } else {
        referenceImagesSection.hidden = false;
        refImages.forEach(function (imgItem) {
          referenceImagesGrid.appendChild(createReferenceCard(imgItem, primary.name || 'Disease'));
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
        currentFileName = 'captured-leaf.jpg';
      }

      if (previewTitle) previewTitle.textContent = 'Captured leaf photo';
      if (previewHint) previewHint.textContent = 'Leaf photo captured and ready for disease detection.';
      setStatusChip('PHOTO CAPTURED', false);
    });
  }

  // Detect Disease CTA
  if (detectBtn) {
    detectBtn.addEventListener('click', async function () {
      clearBanner();

      if (detectBtnLabel) {
        detectBtnLabel.textContent = 'Assessing plant health...';
      }
      detectBtn.disabled = true;

      try {
        const imageBlob = await getImageBlobForUpload();
        const formData = new FormData();
        formData.append('plant_image', imageBlob, currentFileName || 'leaf.jpg');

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
          throw new Error(data.error || 'Could not detect any plant disease. Please try a clearer leaf photo.');
        }

        showBanner('success', 'Plant health assessment completed.');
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
