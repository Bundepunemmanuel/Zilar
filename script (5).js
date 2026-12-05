const state = {
  location: null, // { city, country, currency, lat, lng }
  photoBase64: null,
  photoMimeType: null,
  photoFileSizeBytes: null,
  lastResult: null, // holds the parsed scan result for the log-price step
  scanStatus: null, // { used, limit, resetsAt } — fetched from the server, not localStorage

  // --- Multi-step flow: /api/identify -> (version pick) -> (wizard) -> /api/scan ---
  pendingMode: null, // 'check' | 'best' — remembers which button started this run
  pendingAskingPrice: null,
  pendingCurrency: null,
  identification: null, // { product_name, brand, version_candidates, risk_checklist } from /api/identify
  selectedVersion: null, // the chosen version_candidates entry, wizard answers folded in
};

const MAX_IMAGE_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB, matches the message shown to the user

const els = {
  themeToggle: document.getElementById('themeToggle'),
  themeIconMoon: document.getElementById('themeIconMoon'),
  themeIconSun: document.getElementById('themeIconSun'),
  locationChip: document.getElementById('locationChip'),
  srStatus: document.getElementById('srStatus'),
  photoInput: document.getElementById('photoInput'),
  photoPreviewWrap: document.getElementById('photoPreviewWrap'),
  photoPreview: document.getElementById('photoPreview'),
  clearPhotoBtn: document.getElementById('clearPhotoBtn'),
  typeInsteadBtn: document.getElementById('typeInsteadBtn'),
  textDescWrap: document.getElementById('textDescWrap'),
  textDesc: document.getElementById('textDesc'),
  askingPrice: document.getElementById('askingPrice'),
  currencySelect: document.getElementById('currencySelect'),
  checkBtn: document.getElementById('checkBtn'),
  findBestPriceBtn: document.getElementById('findBestPriceBtn'),
  scansLeftNote: document.getElementById('scansLeftNote'),

  scanView: document.getElementById('scanView'),
  loadingView: document.getElementById('loadingView'),
  loadingText: document.getElementById('loadingText'),
  versionPickerView: document.getElementById('versionPickerView'),
  versionList: document.getElementById('versionList'),
  versionContinueBtn: document.getElementById('versionContinueBtn'),
  versionCancelBtn: document.getElementById('versionCancelBtn'),
  wizardView: document.getElementById('wizardView'),
  wizardFields: document.getElementById('wizardFields'),
  wizardContinueBtn: document.getElementById('wizardContinueBtn'),
  wizardSkipBtn: document.getElementById('wizardSkipBtn'),
  wizardCancelBtn: document.getElementById('wizardCancelBtn'),
  resultView: document.getElementById('resultView'),
  lockedView: document.getElementById('lockedView'),
  lockedSubhead: document.getElementById('lockedSubhead'),

  resultPhoto: document.getElementById('resultPhoto'),
  resultProduct: document.getElementById('resultProduct'),
  specsList: document.getElementById('specsList'),
  riskChecklistBlock: document.getElementById('riskChecklistBlock'),
  riskChecklistList: document.getElementById('riskChecklistList'),
  verdictBlock: document.getElementById('verdictBlock'),
  meterPointer: document.getElementById('meterPointer'),
  meterVerdict: document.getElementById('meterVerdict'),
  confidenceSourceLine: document.getElementById('confidenceSourceLine'),
  freshnessLine: document.getElementById('freshnessLine'),
  fairRange: document.getElementById('fairRange'),
  bestPriceHero: document.getElementById('bestPriceHero'),
  bestPriceAmount: document.getElementById('bestPriceAmount'),
  bestPriceSource: document.getElementById('bestPriceSource'),
  notesText: document.getElementById('notesText'),
  shippingCaveatLine: document.getElementById('shippingCaveatLine'),
  explainBlock: document.getElementById('explainBlock'),
  explainText: document.getElementById('explainText'),
  sourcesBlock: document.getElementById('sourcesBlock'),
  sourcesLabel: document.getElementById('sourcesLabel'),
  sourcesList: document.getElementById('sourcesList'),
  pricePaidInput: document.getElementById('pricePaidInput'),
  savePriceBtn: document.getElementById('savePriceBtn'),
  checkAnotherBtn: document.getElementById('checkAnotherBtn'),

  locationModalBackdrop: document.getElementById('locationModalBackdrop'),
  manualCity: document.getElementById('manualCity'),
  manualCountry: document.getElementById('manualCountry'),
  cancelLocationBtn: document.getElementById('cancelLocationBtn'),
  saveLocationBtn: document.getElementById('saveLocationBtn'),
};

function track(eventName, params) {
  if (typeof window.gtag === 'function') {
    window.gtag('event', eventName, params || {});
  }
}

function announce(message) {
  els.srStatus.textContent = message;
}

function showView(view) {
  [
    els.scanView,
    els.loadingView,
    els.versionPickerView,
    els.wizardView,
    els.resultView,
    els.lockedView,
  ].forEach((v) => {
    v.hidden = v !== view;
  });
}

// ---------- Scan status (real, server-side — not localStorage) ----------

function formatResetTime(resetsAtIso) {
  if (!resetsAtIso) return 'at midnight UTC';
  try {
    const resetsAt = new Date(resetsAtIso);
    const diffMs = resetsAt.getTime() - Date.now();
    const diffHrs = Math.max(0, Math.round(diffMs / (1000 * 60 * 60)));
    if (diffHrs <= 1) return 'within the hour';
    return `in about ${diffHrs} hours`;
  } catch (e) {
    return 'at midnight UTC';
  }
}

async function refreshScanStatus() {
  try {
    const res = await fetch('/api/scan');
    if (!res.ok) throw new Error('status check failed');
    state.scanStatus = await res.json();
  } catch (e) {
    // Fail open on the client too — don't block the UI if the status check
    // itself fails; the server still enforces the real limit on submit.
    state.scanStatus = { used: 0, limit: 3, resetsAt: null };
  }
  renderScansLeftNote();
}

function renderScansLeftNote() {
  if (!state.scanStatus) {
    els.scansLeftNote.textContent = '';
    return;
  }
  const left = Math.max(state.scanStatus.limit - state.scanStatus.used, 0);
  els.scansLeftNote.textContent =
    left > 0
      ? `${left} of ${state.scanStatus.limit} free checks left today`
      : "You've used today's free checks";
}

function hasScansLeft() {
  if (!state.scanStatus) return true; // optimistic until the first status check resolves
  return state.scanStatus.used < state.scanStatus.limit;
}

function showLockedView() {
  if (state.scanStatus?.resetsAt) {
    els.lockedSubhead.textContent = `Your free checks reset ${formatResetTime(state.scanStatus.resetsAt)}.`;
  }
  track('free_limit_reached');
  showView(els.lockedView);
}

// ---------- Location ----------

const COUNTRY_CURRENCY = {
  'United States': 'USD',
  'Nigeria': 'NGN',
  'United Kingdom': 'GBP',
  'Ghana': 'GHS',
  'Kenya': 'KES',
  'South Africa': 'ZAR',
  'India': 'INR',
  'Canada': 'CAD',
};

function applyLocation(loc) {
  state.location = loc;
  els.locationChip.textContent = `${loc.city || loc.country || 'Set location'} · change`;
  if (loc.currency) {
    els.currencySelect.value = loc.currency;
  }
}

async function detectLocation() {
  let gps = null;
  try {
    gps = await new Promise((resolve, reject) => {
      if (!navigator.geolocation) return reject(new Error('no geolocation'));
      navigator.geolocation.getCurrentPosition(
        (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
        () => reject(new Error('denied')),
        { timeout: 6000 }
      );
    });
  } catch (e) {
    gps = null;
  }

  try {
    const res = await fetch('https://ipwho.is/');
    const data = await res.json();
    if (data && data.success !== false) {
      applyLocation({
        city: data.city,
        country: data.country,
        currency: data.currency && data.currency.code,
        lat: gps ? gps.lat : data.latitude,
        lng: gps ? gps.lng : data.longitude,
      });
      return;
    }
  } catch (e) {
    // fall through to manual
  }

  els.locationChip.textContent = 'Set location';
}

function openLocationModal() {
  els.manualCity.value = state.location?.city || '';
  els.manualCountry.value = state.location?.country || '';
  els.locationModalBackdrop.hidden = false;
}

function closeLocationModal() {
  els.locationModalBackdrop.hidden = true;
}

els.locationChip.addEventListener('click', openLocationModal);
els.cancelLocationBtn.addEventListener('click', closeLocationModal);
els.saveLocationBtn.addEventListener('click', () => {
  const city = els.manualCity.value.trim();
  const country = els.manualCountry.value.trim();
  if (!city && !country) return;
  applyLocation({
    city,
    country,
    currency: COUNTRY_CURRENCY[country] || state.location?.currency || 'USD',
    lat: null,
    lng: null,
  });
  closeLocationModal();
});

// ---------- Photo capture (resized client-side before sending) ----------

els.photoInput.addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;

  if (!file.type.startsWith('image/')) {
    alert('That file doesn\u2019t look like an image. Please choose a photo.');
    els.photoInput.value = '';
    return;
  }
  if (file.size > MAX_IMAGE_UPLOAD_BYTES) {
    alert('Please upload an image smaller than 10 MB.');
    els.photoInput.value = '';
    return;
  }

  state.photoFileSizeBytes = file.size;
  const resized = await resizeImageToBase64(file, 900);
  state.photoBase64 = resized.base64;
  state.photoMimeType = resized.mimeType;

  els.photoPreview.src = `data:${resized.mimeType};base64,${resized.base64}`;
  els.photoPreviewWrap.hidden = false;
  els.textDescWrap.hidden = true;
});

els.clearPhotoBtn.addEventListener('click', () => {
  state.photoBase64 = null;
  state.photoMimeType = null;
  state.photoFileSizeBytes = null;
  els.photoInput.value = '';
  els.photoPreviewWrap.hidden = true;
});

els.typeInsteadBtn.addEventListener('click', () => {
  els.textDescWrap.hidden = !els.textDescWrap.hidden;
});

function resizeImageToBase64(file, maxDimension) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const reader = new FileReader();
    reader.onload = (e) => {
      img.onload = () => {
        const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = img.width * scale;
        canvas.height = img.height * scale;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
        resolve({ base64: dataUrl.split(',')[1], mimeType: 'image/jpeg' });
      };
      img.onerror = reject;
      img.src = e.target.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// ---------- Client-side validation (mirrors the server's checks, so the
// person sees the message instantly instead of waiting for a round trip —
// the server re-checks everything regardless, since this layer is
// bypassable) ----------

function validateBeforeSubmit(mode) {
  const askingPriceRaw = els.askingPrice.value.trim();
  const textDescription = els.textDesc.value.trim();

  if (mode === 'check') {
    if (!askingPriceRaw) {
      return 'Enter the price the seller is asking.';
    }
    const priceNum = Number(askingPriceRaw);
    if (!Number.isFinite(priceNum)) {
      return 'Enter the asking price as a number, like 49.99.';
    }
    if (priceNum <= 0) {
      return 'The asking price must be greater than zero.';
    }
    if (priceNum > 100_000_000) {
      return 'That price looks too large — double-check the number you entered.';
    }
  }

  if (!state.photoBase64 && !textDescription) {
    return "Add a photo, or describe what you're buying.";
  }
  if (!state.photoBase64 && textDescription.length < 3) {
    return 'Add a few more details, such as the brand, model, condition, or size, so Zilar can identify it.';
  }

  return null;
}

// ---------- Multi-step flow: /api/identify -> (version pick) -> (wizard) -> /api/scan ----------
// Two network calls now, not one. /api/identify is the cheap-ish Gemini
// vision step — it has its own quiet rate limit and NEVER consumes a real
// check. /api/scan is the search + verdict step — it's the ONLY thing that
// consumes one of the user's 3 free checks, and only once it actually
// succeeds. Closing the version picker or the wizard, or hitting an error
// in either, never costs the user a real check. See api/identify.js and
// api/scan.js for the server-side half of this.

async function startScan(mode) {
  if (!hasScansLeft()) {
    showLockedView();
    return;
  }

  const validationError = validateBeforeSubmit(mode);
  if (validationError) {
    alert(validationError);
    return;
  }

  state.pendingMode = mode;
  state.pendingAskingPrice = mode === 'check' ? parseFloat(els.askingPrice.value) : null;
  state.pendingCurrency = els.currencySelect.value;
  const textDescription = els.textDesc.value.trim();

  track('scan_started', { mode });
  announce('Identifying the item. Please wait.');
  showView(els.loadingView);

  // Personalize with the actual item when we have a name for it (text mode);
  // a photo-only submission has no name yet until Zilar identifies it, so
  // that case keeps the generic line rather than showing nothing useful.
  const itemLabel = textDescription ? `"${textDescription}"` : 'this item';
  els.loadingText.textContent = `Identifying ${itemLabel}…`;

  els.checkBtn.disabled = true;
  els.findBestPriceBtn.disabled = true;

  try {
    const res = await fetch('/api/identify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageBase64: state.photoBase64,
        mimeType: state.photoMimeType,
        textDescription: textDescription || undefined,
      }),
    });

    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Something went wrong');

    state.identification = data;
    proceedAfterIdentify();
  } catch (err) {
    track('scan_failed', { mode, reason: err.message, stage: 'identify' });
    announce('Something went wrong. ' + (err.message || ''));
    alert(err.message || 'Could not identify this item. Try again.');
    els.checkBtn.disabled = false;
    els.findBestPriceBtn.disabled = false;
    showView(els.scanView);
  }
}

// ---- Version picker: only shown when identify.js found real ambiguity ----

function proceedAfterIdentify() {
  const candidates = state.identification?.version_candidates || [];
  if (candidates.length <= 1) {
    // Nothing genuinely ambiguous — skip the picker screen entirely rather
    // than showing a pointless one-option choice.
    state.selectedVersion = candidates[0] || null;
    proceedAfterVersionPick();
    return;
  }
  renderVersionPicker(candidates);
  showView(els.versionPickerView);
}

function renderVersionPicker(candidates) {
  els.versionList.innerHTML = '';
  els.versionContinueBtn.disabled = true;

  candidates.forEach((candidate) => {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'version-card';
    const specsPreview = (candidate.specifications || [])
      .slice(0, 3)
      .map((s) => `${s.label}: ${s.value}`)
      .join(' · ');
    card.innerHTML = `<div class="version-card-label">${candidate.label}</div>${
      specsPreview ? `<div class="version-card-specs">${specsPreview}</div>` : ''
    }`;
    card.addEventListener('click', () => {
      state.selectedVersion = candidate;
      els.versionContinueBtn.disabled = false;
      Array.from(els.versionList.children).forEach((c) => c.classList.remove('version-card--selected'));
      card.classList.add('version-card--selected');
    });
    els.versionList.appendChild(card);
  });
}

els.versionContinueBtn.addEventListener('click', () => {
  if (!state.selectedVersion) return;
  proceedAfterVersionPick();
});

els.versionCancelBtn.addEventListener('click', () => resetScanFlow());

// ---- Wizard: only shown for specs the model wasn't confident about ----

function proceedAfterVersionPick() {
  const specs = state.selectedVersion?.specifications || [];
  const ambiguous = specs.filter((s) => s.confidence === 'possible' || s.confidence === 'unknown');
  if (ambiguous.length === 0) {
    // Nothing to confirm — an unambiguous scan goes straight through, same
    // as the old single-call flow did.
    runFinalScan();
    return;
  }
  renderWizard(ambiguous);
  showView(els.wizardView);
}

let wizardInputs = new Map();

function renderWizard(ambiguousSpecs) {
  els.wizardFields.innerHTML = '';
  wizardInputs = new Map();

  ambiguousSpecs.forEach((spec) => {
    const field = document.createElement('div');
    field.className = 'field-group wizard-field';
    const inputId = `wizard-${spec.label.replace(/\s+/g, '-').toLowerCase()}`;
    field.innerHTML = `<label for="${inputId}">${spec.label}</label><input type="text" id="${inputId}" value="${spec.value}" />`;
    els.wizardFields.appendChild(field);
    wizardInputs.set(spec.label, field.querySelector('input'));
  });
}

els.wizardContinueBtn.addEventListener('click', () => {
  const specs = (state.selectedVersion.specifications || []).map((s) => {
    if (s.confidence !== 'possible' && s.confidence !== 'unknown') return s;
    const input = wizardInputs.get(s.label);
    const value = input && input.value.trim() ? input.value.trim() : s.value;
    // The user saw this field and chose to continue — confirmed either
    // way, whether they corrected it or accepted Zilar's guess as-is.
    return { ...s, value, confidence: 'confirmed' };
  });
  state.selectedVersion = { ...state.selectedVersion, specifications: specs };
  runFinalScan();
});

els.wizardSkipBtn.addEventListener('click', () => {
  // Leaves confidence levels exactly as Zilar guessed them — the verdict
  // step still runs, just without the extra confirmation.
  runFinalScan();
});

els.wizardCancelBtn.addEventListener('click', () => resetScanFlow());

function resetScanFlow() {
  state.identification = null;
  state.selectedVersion = null;
  state.pendingMode = null;
  els.checkBtn.disabled = false;
  els.findBestPriceBtn.disabled = false;
  showView(els.scanView);
}

// ---- Final step: the only call that can consume a real free check ----

async function runFinalScan() {
  const mode = state.pendingMode;
  const identification = state.identification;
  const version = state.selectedVersion;

  announce(mode === 'best' ? 'Finding the best price. Please wait.' : 'Checking the price. Please wait.');
  showView(els.loadingView);
  els.loadingText.textContent =
    mode === 'best'
      ? `Finding the best price for ${identification.product_name}…`
      : `Checking live prices for ${identification.product_name}…`;

  try {
    const res = await fetch('/api/scan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        productName: identification.product_name,
        brand: identification.brand,
        specifications: version?.specifications || [],
        riskChecklist: identification.risk_checklist,
        searchQuery: version?.search_query || identification.product_name,
        askingPrice: mode === 'check' ? state.pendingAskingPrice : undefined,
        currency: state.pendingCurrency,
        city: state.location?.city,
        country: state.location?.country,
        mode,
      }),
    });

    const data = await res.json();

    if (!res.ok) {
      if (data.limitReached) {
        state.scanStatus = { used: state.scanStatus?.limit ?? 3, limit: state.scanStatus?.limit ?? 3, resetsAt: data.resetsAt };
        showLockedView();
        return;
      }
      throw new Error(data.error || 'Something went wrong');
    }

    track('scan_succeeded', { mode });
    track('result_viewed', { mode, confidence: data.confidence });
    announce('Result ready.');

    // We don't know the server's exact count, but we know it just
    // recorded one more successful scan for this IP — reflect that
    // immediately rather than waiting on a second round trip.
    if (state.scanStatus) {
      state.scanStatus = { ...state.scanStatus, used: state.scanStatus.used + 1 };
      renderScansLeftNote();
    }

    state.lastResult = { ...data, askingPrice: state.pendingAskingPrice, currency: state.pendingCurrency };
    renderResult(data, state.pendingAskingPrice, state.pendingCurrency, mode);
    showView(els.resultView);
  } catch (err) {
    track('scan_failed', { mode, reason: err.message, stage: 'scan' });
    announce('Something went wrong. ' + (err.message || ''));
    alert(err.message || 'Could not complete that scan. Try again.');
    els.checkBtn.disabled = false;
    els.findBestPriceBtn.disabled = false;
    showView(els.scanView);
  }
}

els.checkBtn.addEventListener('click', () => startScan('check'));
els.findBestPriceBtn.addEventListener('click', () => {
  track('best_price_clicked');
  startScan('best');
});

function renderSourceRow(s, currency) {
  const a = document.createElement('a');
  a.href = s.url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.className = 'source-row';
  const thumb = s.image
    ? `<img class="source-thumb" src="${s.image}" alt="" loading="lazy" onerror="this.remove()" />`
    : '';
  a.innerHTML = `<div class="source-row-info">${thumb}<span>${s.name}</span></div><span class="source-price">${currency} ${s.price}</span>`;
  return a;
}

const SPEC_CONFIDENCE_LABEL = {
  likely: 'likely',
  possible: 'possible',
  unknown: 'unknown',
};

function renderSpecs(specifications) {
  els.specsList.innerHTML = '';
  if (!Array.isArray(specifications) || specifications.length === 0) {
    els.specsList.hidden = true;
    return;
  }
  specifications.forEach((spec) => {
    const row = document.createElement('div');
    row.className = 'spec-row';
    // Defaults to 'unknown' rather than 'confirmed' if the field is ever
    // missing — understating confidence is the safe direction here, not
    // the other way around.
    const confidence = spec.confidence === 'confirmed' ? 'confirmed' : spec.confidence || 'unknown';
    const badge =
      confidence !== 'confirmed'
        ? ` <em class="spec-confidence spec-confidence--${confidence}">(${SPEC_CONFIDENCE_LABEL[confidence] || confidence})</em>`
        : '';
    row.innerHTML = `<span class="spec-label">${spec.label}</span><span class="spec-value">${spec.value}${badge}</span>`;
    els.specsList.appendChild(row);
  });
  els.specsList.hidden = false;
}

function renderRiskChecklist(items) {
  els.riskChecklistList.innerHTML = '';
  if (!Array.isArray(items) || items.length === 0) {
    els.riskChecklistBlock.hidden = true;
    return;
  }
  items.forEach((entry) => {
    const li = document.createElement('li');
    li.className = 'risk-checklist-item';
    const whyHtml = entry.why ? `<span class="risk-checklist-item-why">${entry.why}</span>` : '';
    li.innerHTML = `<span class="risk-checklist-item-text">${entry.item}</span>${whyHtml}`;
    els.riskChecklistList.appendChild(li);
  });
  els.riskChecklistBlock.hidden = false;
}

function formatFreshness(iso) {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    const formatted = d.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
    return `Prices as of ${formatted} — may have changed`;
  } catch (e) {
    return '';
  }
}

const CONFIDENCE_LABEL = {
  high: 'High confidence',
  medium: 'Medium confidence',
  low: 'Low confidence',
  insufficient_data: 'Insufficient data',
};

function renderResult(data, askingPrice, currency, mode) {
  if (state.photoBase64 && state.photoMimeType) {
    els.resultPhoto.src = `data:${state.photoMimeType};base64,${state.photoBase64}`;
    els.resultPhoto.hidden = false;
  } else {
    els.resultPhoto.hidden = true;
  }

  els.resultProduct.textContent = [data.brand, data.product_name].filter(Boolean).join(' · ') || 'Item';

  const confidenceLabel = CONFIDENCE_LABEL[data.confidence] || 'Estimated';
  const sourceText =
    data.source_count > 0
      ? `based on ${data.source_count} ${data.source_count === 1 ? 'listing' : 'listings'} found`
      : 'no comparable listings found';
  els.confidenceSourceLine.textContent = `${confidenceLabel} — ${sourceText}`;

  const freshnessText = formatFreshness(data.generated_at);
  els.freshnessLine.textContent = freshnessText;
  els.freshnessLine.hidden = !freshnessText;

  els.shippingCaveatLine.textContent = data.shipping_caveat || '';
  els.shippingCaveatLine.hidden = !data.shipping_caveat;

  renderSpecs(data.specifications);
  renderRiskChecklist(data.risk_checklist);
  els.explainText.textContent = data.explanation || data.confidence_basis || '';

  if (mode === 'best') {
    els.verdictBlock.hidden = true;
    els.bestPriceHero.hidden = false;

    const sources = Array.isArray(data.sources) ? data.sources : [];
    const best = sources[0];

    if (best) {
      els.bestPriceAmount.textContent = `${currency} ${best.price}`;
      els.bestPriceSource.textContent = `at ${best.name}`;
    } else {
      els.bestPriceAmount.textContent = 'No price found yet';
      els.bestPriceSource.textContent = '';
    }

    els.sourcesLabel.textContent = 'All prices found';
    els.notesText.textContent = data.notes || '';

    els.sourcesList.innerHTML = '';
    const rest = sources.slice(1);
    if (rest.length > 0) {
      rest.forEach((s) => els.sourcesList.appendChild(renderSourceRow(s, currency)));
      els.sourcesBlock.hidden = false;
    } else {
      els.sourcesBlock.hidden = true;
    }
  } else {
    els.bestPriceHero.hidden = true;
    els.verdictBlock.hidden = false;

    const verdictColor = {
      good_deal: 'var(--green)',
      fair_price: 'var(--green)',
      slightly_high: 'var(--yellow)',
      likely_overpriced: 'var(--red)',
      insufficient_data: 'var(--text-muted)',
    };
    const pointerPos = {
      good_deal: 10,
      fair_price: 30,
      slightly_high: 62,
      likely_overpriced: 88,
      insufficient_data: 50,
    };

    const verdict = data.verdict || 'insufficient_data';
    els.meterVerdict.textContent = data.verdict_label || 'Too little data';
    els.meterVerdict.style.color = verdictColor[verdict] || 'var(--text-muted)';
    els.meterPointer.style.left = `${pointerPos[verdict] ?? 50}%`;
    els.meterPointer.style.opacity = verdict === 'insufficient_data' ? '0.4' : '1';

    if (data.fair_price_low != null && data.fair_price_high != null) {
      let rangeText = `Fair price: ${currency} ${data.fair_price_low} – ${data.fair_price_high} (you're paying ${currency} ${askingPrice})`;
      if (typeof data.percent_diff === 'number' && Math.abs(data.percent_diff) >= 1) {
        const direction = data.percent_diff > 0 ? 'above' : 'below';
        rangeText += ` — about ${Math.abs(Math.round(data.percent_diff))}% ${direction} the estimated range.`;
      }
      els.fairRange.textContent = rangeText;
    } else {
      els.fairRange.textContent = `You're paying ${currency} ${askingPrice}. Not enough data to estimate a fair range yet.`;
    }

    els.sourcesLabel.textContent = 'Cheaper nearby';
    els.notesText.textContent = data.notes || '';

    els.sourcesList.innerHTML = '';
    const cheaperSources = Array.isArray(data.cheaper_sources) ? data.cheaper_sources : [];
    if (cheaperSources.length > 0) {
      cheaperSources.forEach((s) => els.sourcesList.appendChild(renderSourceRow(s, currency)));
      els.sourcesBlock.hidden = false;
    } else {
      els.sourcesBlock.hidden = true;
    }
  }

  els.pricePaidInput.value = '';
}

// ---------- Log what the user actually paid ----------

els.savePriceBtn.addEventListener('click', async () => {
  const pricePaid = parseFloat(els.pricePaidInput.value);
  if (!pricePaid || pricePaid <= 0 || !state.lastResult) {
    alert('Enter what you actually paid first.');
    return;
  }

  try {
    await fetch('/api/log-price', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        productName: state.lastResult.product_name,
        brand: state.lastResult.brand,
        pricePaid,
        currency: state.lastResult.currency,
        city: state.location?.city,
        country: state.location?.country,
        lat: state.location?.lat,
        lng: state.location?.lng,
        // Only present for "check" scans with enough data — undefined for
        // "find the best price" scans or insufficient_data checks, which
        // the server treats as "nothing to flag against."
        fairPriceLow: state.lastResult.fair_price_low,
        fairPriceHigh: state.lastResult.fair_price_high,
      }),
    });
    track('result_saved');
    els.savePriceBtn.textContent = 'Saved';
    els.savePriceBtn.disabled = true;
  } catch (e) {
    alert('Could not save that — try again.');
  }
});

// ---------- Reset for another scan ----------

els.checkAnotherBtn.addEventListener('click', () => {
  track('check_another_clicked');
  state.photoBase64 = null;
  state.photoMimeType = null;
  state.photoFileSizeBytes = null;
  state.identification = null;
  state.selectedVersion = null;
  state.pendingMode = null;
  state.pendingAskingPrice = null;
  state.pendingCurrency = null;
  els.photoInput.value = '';
  els.photoPreviewWrap.hidden = true;
  els.textDescWrap.hidden = true;
  els.textDesc.value = '';
  els.askingPrice.value = '';
  els.savePriceBtn.textContent = 'Save';
  els.savePriceBtn.disabled = false;
  els.checkBtn.disabled = false;
  els.findBestPriceBtn.disabled = false;
  els.resultPhoto.hidden = true;

  renderScansLeftNote();
  if (hasScansLeft()) {
    showView(els.scanView);
  } else {
    showLockedView();
  }
});

// ---------- Theme toggle (dark default, light optional, remembered) ----------

function applyTheme(theme) {
  if (theme === 'light') {
    document.documentElement.setAttribute('data-theme', 'light');
    els.themeIconMoon.hidden = true;
    els.themeIconSun.hidden = false;
    els.themeToggle.setAttribute('aria-label', 'Switch to dark mode');
  } else {
    document.documentElement.removeAttribute('data-theme');
    els.themeIconMoon.hidden = false;
    els.themeIconSun.hidden = true;
    els.themeToggle.setAttribute('aria-label', 'Switch to light mode');
  }
}

function initTheme() {
  const saved = localStorage.getItem('zilar_theme');
  applyTheme(saved === 'light' ? 'light' : 'dark');
}

els.themeToggle.addEventListener('click', () => {
  const isLight = document.documentElement.getAttribute('data-theme') === 'light';
  const next = isLight ? 'dark' : 'light';
  applyTheme(next);
  localStorage.setItem('zilar_theme', next);
});

// ---------- Init ----------

initTheme();
detectLocation();
refreshScanStatus();
