/**
 * Plant World (GreenGuard) — Plant Disease Detection Logic
 * Handles image upload (file picker & drag-and-drop), live WebRTC camera preview,
 * photo capture onto canvas, and POST /detect_disease (Kindwise Crop.health keyless trial)
 * integration with rendering of detected crops, symptoms, treatments, and reference images.
 */

(function () {
  'use strict';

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
  const detectBtn = document.getElementById('detectBtn');
  const detectBtnLabel = document.getElementById('detectBtnLabel');
  const diseaseBanner = document.getElementById('diseaseBanner');

  const diagnosisResultSection = document.getElementById('diagnosisResultSection');
  const cropHealthBadge = document.getElementById('cropHealthBadge');
  const predictedCropsText = document.getElementById('predictedCropsText');

  const primaryDiagnosisCard = document.getElementById('primaryDiagnosisCard');
  const diagnosisImage = document.getElementById('diagnosisImage');
  const diagnosisRiskBadge = document.getElementById('diagnosisRiskBadge');
  const diagnosisPathogenBadge = document.getElementById('diagnosisPathogenBadge');
  const diagnosisEppoBadge = document.getElementById('diagnosisEppoBadge');
  const diagnosisName = document.getElementById('diagnosisName');
  const diagnosisScientific = document.getElementById('diagnosisScientific');
  const diagnosisDescription = document.getElementById('diagnosisDescription');
  const diagnosisConfidence = document.getElementById('diagnosisConfidence');
  const diagnosisConfidenceTrack = document.getElementById('diagnosisConfidenceTrack');
  const diagnosisConfidenceBar = document.getElementById('diagnosisConfidenceBar');
  const saveDiseaseBtn = document.getElementById('saveDiseaseBtn');
  const diagnosisWikiLink = document.getElementById('diagnosisWikiLink');

  const diagnosisDetailsGrid = document.getElementById('diagnosisDetailsGrid');
  const diagnosisSymptomsText = document.getElementById('diagnosisSymptomsText');
  const diagnosisSpreadingText = document.getElementById('diagnosisSpreadingText');
  const diagnosisOverviewList = document.getElementById('diagnosisOverviewList');
  const treatmentOrganicBox = document.getElementById('treatmentOrganicBox');
  const treatmentOrganicText = document.getElementById('treatmentOrganicText');
  const treatmentChemicalBox = document.getElementById('treatmentChemicalBox');
  const treatmentChemicalText = document.getElementById('treatmentChemicalText');
  const preventiveHeading = document.getElementById('preventiveHeading');
  const diagnosisPreventionList = document.getElementById('diagnosisPreventionList');

  const referenceImagesSection = document.getElementById('referenceImagesSection');
  const referenceImagesGrid = document.getElementById('referenceImagesGrid');
  const otherDiseasesSection = document.getElementById('otherDiseasesSection');
  const otherDiseasesGrid = document.getElementById('otherDiseasesGrid');
  const scanAnotherBtn = document.getElementById('scanAnotherBtn');

  let activeStream = null;
  let currentFileName = 'monstera-deliciosa.jpg';
  let currentImageBlob = null;

  function formatLabel(value) {
    return String(value || 'unknown').replace(/_/g, ' ').toUpperCase();
  }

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
      if (previewHint) previewHint.textContent = 'Center the affected leaf or crop in sharp focus.';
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
    const list = Array.isArray(items) && items.length > 0 ? items : (fallbackText ? [fallbackText] : []);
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
    img.alt = diseaseName + ' reference photo';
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
    nameEl.textContent = disease.common_name || 'Predicted Condition';

    const confNum = Math.round((Number(disease.confidence) || 0) * 100) / 100;
    const pillEl = document.createElement('span');
    pillEl.className = 'confidence-pill';
    pillEl.textContent = confNum + '% confidence';

    topRow.appendChild(nameEl);
    topRow.appendChild(pillEl);

    const sciEl = document.createElement('p');
    sciEl.className = 'alt-match__scientific';
    sciEl.textContent = disease.scientific_name || disease.pathogen_type || 'Plant Health';

    const metaEl = document.createElement('p');
    metaEl.className = 'alt-match__taxonomy';
    metaEl.style.marginBottom = disease.wiki_url ? '12px' : '0';
    const parts = ['Type: ' + (disease.pathogen_type || 'Plant Health')];
    if (disease.eppo_code) parts.push('EPPO: ' + disease.eppo_code);
    metaEl.textContent = parts.join(' \u00A0\u00B7\u00A0 ');

    wrapper.appendChild(topRow);
    wrapper.appendChild(sciEl);
    wrapper.appendChild(metaEl);
    article.appendChild(wrapper);

    if (disease.wiki_url) {
      const link = document.createElement('a');
      link.href = disease.wiki_url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.className = 'btn-outline alt-match__btn';
      link.textContent = 'Learn More';
      article.appendChild(link);
    }

    return article;
  }

  function renderDiagnosis(data) {
    if (!diagnosisResultSection) return;

    const cropHealth = (data.crop_health || 'unknown').toLowerCase();
    if (cropHealthBadge) {
      cropHealthBadge.className = 'severity-pill';
      if (cropHealth === 'healthy') {
        cropHealthBadge.classList.add('severity-pill--healthy');
      } else if (cropHealth === 'unhealthy') {
        cropHealthBadge.classList.add('severity-pill--high');
      } else {
        cropHealthBadge.classList.add('severity-pill--unknown');
      }
      cropHealthBadge.textContent = formatLabel(cropHealth);
    }

    const crops = Array.isArray(data.crops) ? data.crops : [];
    if (predictedCropsText) {
      predictedCropsText.textContent =
        crops.length > 0
          ? 'Detected crop: ' + crops.join(', ')
          : 'Detected crop: Not identified';
    }

    const results = Array.isArray(data.results) ? data.results : [];
    if (results.length === 0) {
      currentDiagnosisContext = null;
      setSaveDiseaseState(null);
      if (primaryDiagnosisCard) primaryDiagnosisCard.hidden = true;
      if (diagnosisDetailsGrid) diagnosisDetailsGrid.hidden = true;
      if (referenceImagesSection) referenceImagesSection.hidden = true;
      if (otherDiseasesSection) otherDiseasesSection.hidden = true;
      diagnosisResultSection.hidden = false;
      diagnosisResultSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }

    const primary = results[0];
    currentDiagnosisContext = {
      diagnosisId: data.diagnosis_id || null,
      imagePath: data.image_path || '',
      cropHealth: data.crop_health || 'unknown',
      cropName: crops.length ? crops.join(', ') : '',
      primary: primary
    };
    setSaveDiseaseState(null);
    const previewSrc = previewImage ? previewImage.getAttribute('src') : 'assets/monstera-deliciosa.jpg';
    const confidence = Math.min(100, Math.max(0, Math.round((Number(primary.confidence) || 0) * 100) / 100));
    const riskLevel = (primary.risk_level || 'moderate').toLowerCase();

    if (primaryDiagnosisCard) primaryDiagnosisCard.hidden = false;
    if (diagnosisDetailsGrid) diagnosisDetailsGrid.hidden = false;

    if (diagnosisImage && previewSrc) {
      diagnosisImage.src = previewSrc;
      diagnosisImage.alt = (primary.common_name || 'Plant') + ' scanned sample';
    }

    if (diagnosisRiskBadge) {
      diagnosisRiskBadge.className = 'severity-pill';
      if (riskLevel === 'healthy') {
        diagnosisRiskBadge.classList.add('severity-pill--healthy');
        diagnosisRiskBadge.textContent = 'HEALTHY';
      } else if (riskLevel === 'high') {
        diagnosisRiskBadge.classList.add('severity-pill--high');
        diagnosisRiskBadge.textContent = 'HIGH CONFIDENCE';
      } else if (riskLevel === 'low') {
        diagnosisRiskBadge.classList.add('severity-pill--healthy');
        diagnosisRiskBadge.textContent = 'LOW PROBABILITY';
      } else {
        diagnosisRiskBadge.classList.add('severity-pill--moderate');
        diagnosisRiskBadge.textContent = 'MODERATE MATCH';
      }
    }

    if (diagnosisPathogenBadge) {
      diagnosisPathogenBadge.textContent = formatLabel(primary.pathogen_type || 'Plant Health');
    }

    if (diagnosisEppoBadge) {
      if (primary.eppo_code) {
        diagnosisEppoBadge.textContent = 'EPPO: ' + primary.eppo_code;
        diagnosisEppoBadge.hidden = false;
      } else {
        diagnosisEppoBadge.hidden = true;
      }
    }

    if (diagnosisName) {
      diagnosisName.textContent = primary.common_name || 'Unknown Condition';
    }
    if (diagnosisScientific) {
      diagnosisScientific.textContent = primary.scientific_name || primary.pathogen_type || '';
    }
    if (diagnosisDescription) {
      diagnosisDescription.textContent =
        primary.description || 'Review the symptoms and care guidance below.';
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

    if (diagnosisWikiLink) {
      if (primary.wiki_url) {
        diagnosisWikiLink.href = primary.wiki_url;
        diagnosisWikiLink.hidden = false;
      } else {
        diagnosisWikiLink.hidden = true;
      }
    }

    if (diagnosisSymptomsText) {
      diagnosisSymptomsText.textContent = primary.symptoms ? 'Symptoms: ' + primary.symptoms : '';
    }
    if (diagnosisSpreadingText) {
      diagnosisSpreadingText.textContent = primary.spreading ? 'Spreading: ' + primary.spreading : '';
    }

    const overviewItems = [];
    if (primary.severity_text) {
      overviewItems.push('Severity: ' + primary.severity_text);
    }
    if (Array.isArray(primary.common_names) && primary.common_names.length > 0) {
      overviewItems.push('Also known as: ' + primary.common_names.join(', '));
    }
    populateList(
      diagnosisOverviewList,
      overviewItems,
      !primary.symptoms && !primary.spreading
        ? 'Inspect upper and lower leaf surfaces for spots, discoloration, or pests.'
        : ''
    );

    if (treatmentOrganicBox && treatmentOrganicText) {
      if (primary.treatment_organic) {
        treatmentOrganicText.textContent = primary.treatment_organic;
        treatmentOrganicBox.hidden = false;
      } else {
        treatmentOrganicBox.hidden = true;
      }
    }

    if (treatmentChemicalBox && treatmentChemicalText) {
      if (primary.treatment_chemical) {
        treatmentChemicalText.textContent = primary.treatment_chemical;
        treatmentChemicalBox.hidden = false;
      } else {
        treatmentChemicalBox.hidden = true;
      }
    }

    const preventive = Array.isArray(primary.preventive_measures) ? primary.preventive_measures : [];
    if (preventiveHeading) {
      preventiveHeading.hidden = preventive.length === 0;
    }
    populateList(
      diagnosisPreventionList,
      preventive,
      !primary.treatment_organic && !primary.treatment_chemical
        ? 'Continue regular watering, airflow, and foliage monitoring.'
        : ''
    );

    const refs = Array.isArray(primary.images) ? primary.images : [];
    if (referenceImagesSection && referenceImagesGrid) {
      referenceImagesGrid.innerHTML = '';
      if (refs.length === 0) {
        referenceImagesSection.hidden = true;
      } else {
        referenceImagesSection.hidden = false;
        refs.forEach(function (imgItem) {
          referenceImagesGrid.appendChild(createReferenceCard(imgItem, primary.common_name || 'Disease'));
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

      if (detectBtnLabel) {
        detectBtnLabel.textContent = 'Analyzing plant...';
      }
      detectBtn.disabled = true;

      try {
        const imageBlob = await getImageBlobForUpload();
        const formData = new FormData();
        formData.append('plant_image', imageBlob, currentFileName || 'leaf.jpg');

        let response;
        try {
          const fetcher = apiConfig && apiConfig.authFetch ? apiConfig.authFetch : fetch;
          response = await fetcher(
            apiConfig && apiConfig.authFetch ? '/detect_disease' : API_BASE_URL + '/detect_disease',
            {
              method: 'POST',
              body: formData
            }
          );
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

        if (window.PLANT_WORLD_CREDITS && data && data.credits) {
          window.PLANT_WORLD_CREDITS.update(data.credits);
        }

        if (!response.ok || data.error || !Array.isArray(data.results) || data.results.length === 0) {
          throw new Error(
            data.error || 'No plant disease matches found. Please try a clearer leaf photo.'
          );
        }

        showBanner(
          'success',
          data.diagnosis_id
            ? 'Disease detection completed and saved to your history.'
            : 'Disease detection completed.'
        );
        renderDiagnosis(data);
      } catch (err) {
        showBanner('error', (err && err.message) || 'Disease detection failed. Please try again.');
      } finally {
        if (detectBtnLabel) {
          detectBtnLabel.textContent = 'Detect Disease';
        }
        detectBtn.disabled = false;
        if (window.PLANT_WORLD_CREDITS) {
          window.PLANT_WORLD_CREDITS.refresh();
        }
      }
    });
  }

  let currentDiagnosisContext = null;

  function setSaveDiseaseState(savedId) {
    if (!saveDiseaseBtn) return;
    const isSaved = Boolean(savedId);
    if (isSaved) {
      saveDiseaseBtn.setAttribute('data-saved-id', String(savedId));
    } else {
      saveDiseaseBtn.removeAttribute('data-saved-id');
    }
    saveDiseaseBtn.classList.toggle('is-saved', isSaved);
    const labelEl = saveDiseaseBtn.querySelector('.save-label');
    if (labelEl) {
      labelEl.textContent = isSaved ? 'Saved' : 'Save Disease';
    }
  }

  if (saveDiseaseBtn) {
    saveDiseaseBtn.addEventListener('click', async function () {
      if (saveDiseaseBtn.disabled) return;
      if (!apiConfig || !apiConfig.getToken()) {
        showBanner('error', 'Please sign in first to save a disease diagnosis to My Garden.');
        return;
      }
      if (!currentDiagnosisContext || !currentDiagnosisContext.primary) {
        showBanner('error', 'Run disease detection first before saving.');
        return;
      }

      const existingSavedId = saveDiseaseBtn.getAttribute('data-saved-id');
      const labelEl = saveDiseaseBtn.querySelector('.save-label');
      saveDiseaseBtn.disabled = true;

      try {
        if (existingSavedId) {
          if (labelEl) labelEl.textContent = 'Removing...';
          const delRes = await apiConfig.authFetch('/api/diseases/saved/' + existingSavedId, {
            method: 'DELETE'
          });
          if (delRes.status === 401) {
            apiConfig.clearSession();
            throw new Error('Your session expired. Please sign in again.');
          }
          if (!delRes.ok) {
            const errBody = await delRes.json().catch(function () { return {}; });
            throw new Error(errBody.error || 'Could not remove saved disease.');
          }
          setSaveDiseaseState(null);
          showBanner('success', 'Disease removed from Saved Diseases.');
          return;
        }

        if (labelEl) labelEl.textContent = 'Saving...';
        const primary = currentDiagnosisContext.primary;
        const preventionText = Array.isArray(primary.preventive_measures)
          ? primary.preventive_measures.join('\n')
          : (primary.preventive_measures || '');
        const causesText = primary.spreading || primary.trigger || '';

        let res;
        if (!currentDiagnosisContext.imagePath) {
          const formData = new FormData();
          try {
            const blob = await getImageBlobForUpload();
            formData.append('disease_image', blob, currentFileName || 'disease.jpg');
          } catch (_) {
            // Optional image upload fallback
          }
          if (currentDiagnosisContext.diagnosisId) {
            formData.append('diagnosis_id', String(currentDiagnosisContext.diagnosisId));
          }
          formData.append('crop_name', currentDiagnosisContext.cropName || '');
          formData.append('crop_health', currentDiagnosisContext.cropHealth || 'unknown');
          formData.append('disease_name', primary.common_name || 'Unknown Condition');
          formData.append('scientific_name', primary.scientific_name || '');
          formData.append('pathogen_type', primary.pathogen_type || '');
          formData.append('confidence', String(primary.confidence || 0));
          formData.append('risk_level', primary.risk_level || '');
          formData.append('symptoms', primary.symptoms || '');
          formData.append('causes', causesText);
          formData.append('treatment_organic', primary.treatment_organic || '');
          formData.append('treatment_chemical', primary.treatment_chemical || '');
          formData.append('preventive_measures', preventionText);
          res = await apiConfig.authFetch('/api/diseases/saved', {
            method: 'POST',
            body: formData
          });
        } else {
          res = await apiConfig.authFetch('/api/diseases/saved', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              diagnosis_id: currentDiagnosisContext.diagnosisId,
              crop_name: currentDiagnosisContext.cropName || null,
              crop_health: currentDiagnosisContext.cropHealth || 'unknown',
              disease_name: primary.common_name || 'Unknown Condition',
              scientific_name: primary.scientific_name || null,
              pathogen_type: primary.pathogen_type || null,
              confidence: primary.confidence || 0,
              risk_level: primary.risk_level || null,
              symptoms: primary.symptoms || null,
              causes: causesText || null,
              treatment_organic: primary.treatment_organic || null,
              treatment_chemical: primary.treatment_chemical || null,
              preventive_measures: preventionText || null,
              image_path: currentDiagnosisContext.imagePath || null
            })
          });
        }

        const body = await res.json().catch(function () { return {}; });
        if (res.status === 401) {
          apiConfig.clearSession();
          throw new Error('Your session expired. Please sign in again.');
        }
        if (!res.ok || !body.disease) {
          throw new Error(body.error || 'Could not save disease diagnosis.');
        }
        setSaveDiseaseState(body.disease.id);
        showBanner('success', (primary.common_name || 'Disease') + ' saved to Saved Diseases in My Garden.');
      } catch (err) {
        setSaveDiseaseState(existingSavedId || null);
        showBanner('error', (err && err.message) || 'Could not save disease diagnosis.');
      } finally {
        saveDiseaseBtn.disabled = false;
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
