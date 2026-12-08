const state = {
  location: null, // { city, country, currency, lat, lng }
  photoBase64: null,
  photoMimeType: null,
  photoFileSizeBytes: null,
  lastResult: null, // holds the parsed scan result for the log-price step
  scanStatus: null, // { used, limit, resetsAt } — fetched from the server, not localStorage

  selectedIntentMode: null, // 'check' | 'best' — chosen on the intent-selector, before the form even reveals

  // --- Multi-step flow: /api/identify -> (version pick) -> (wizard) -> /api/scan ---
  pendingMode: null, // 'check' | 'best' — remembers which button started this run
  pendingAskingPrice: null,
  pendingCurrency: null,
  identification: null, // { product_name, brand, version_candidates } from /api/identify
  selectedVersion: null, // the chosen version_candidates entry, wizard answers folded in
  flowTotal: 0, // step-indicator total, estimated once at identify time (see proceedAfterIdentify)
  flowStep: 0,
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
  intentSelector: document.getElementById('intentSelector'),
  intentCheckBtn: document.getElementById('intentCheckBtn'),
  intentBestBtn: document.getElementById('intentBestBtn'),
  scanForm: document.getElementById('scanForm'),
  changeIntentBtn: document.getElementById('changeIntentBtn'),
  askingPriceGroup: document.getElementById('askingPriceGroup'),
  submitScanBtn: document.getElementById('submitScanBtn'),
  scansLeftNote: document.getElementById('scansLeftNote'),

  scanView: document.getElementById('scanView'),
  scanRetryMessage: document.getElementById('scanRetryMessage'),
  loadingView: document.getElementById('loadingView'),
  loadingText: document.getElementById('loadingText'),
  versionPickerView: document.getElementById('versionPickerView'),
  versionStepLabel: document.getElementById('versionStepLabel'),
  versionList: document.getElementById('versionList'),
  noneOfTheseBtn: document.getElementById('noneOfTheseBtn'),
  versionContinueBtn: document.getElementById('versionContinueBtn'),
  versionCancelBtn: document.getElementById('versionCancelBtn'),
  wizardView: document.getElementById('wizardView'),
  wizardStepLabel: document.getElementById('wizardStepLabel'),
  wizardFields: document.getElementById('wizardFields'),
  wizardContinueBtn: document.getElementById('wizardContinueBtn'),
  wizardSkipBtn: document.getElementById('wizardSkipBtn'),
  wizardCancelBtn: document.getElementById('wizardCancelBtn'),
  resultView: document.getElementById('resultView'),
  lockedView: document.getElementById('lockedView'),
  lockedSubhead: document.getElementById('lockedSubhead'),

  resultPhoto: document.getElementById('resultPhoto'),
  resultProduct: document.getElementById('resultProduct'),
  identificationCaveatLine: document.getElementById('identificationCaveatLine'),
  specsSection: document.getElementById('specsSection'),
  specsList: document.getElementById('specsList'),
  verdictBlock: document.getElementById('verdictBlock'),
  priceDeltaBadge: document.getElementById('priceDeltaBadge'),
  priceCompareRow: document.getElementById('priceCompareRow'),
  payingAmountText: document.getElementById('payingAmountText'),
  fairRangeAmountText: document.getElementById('fairRangeAmountText'),
  fairRangeFallback: document.getElementById('fairRangeFallback'),
  priceSpreadWarning: document.getElementById('priceSpreadWarning'),
  bestPriceOutlierBadge: document.getElementById('bestPriceOutlierBadge'),
  meterPointer: document.getElementById('meterPointer'),
  meterVerdict: document.getElementById('meterVerdict'),
  confidenceSourceLine: document.getElementById('confidenceSourceLine'),
  freshnessLine: document.getElementById('freshnessLine'),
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
        // ipwho.is usually reports a currency code directly, but when it
        // doesn't, fall back to the same COUNTRY_CURRENCY map the manual
        // location form already relies on, rather than silently leaving
        // the currency dropdown on its default — a user whose detected
        // country isn't covered by either source still ends up on a
        // reasonable default (USD) instead of an unrelated one.
        currency: (data.currency && data.currency.code) || COUNTRY_CURRENCY[data.country] || 'USD',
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

  els.scanRetryMessage.hidden = true;

  track('scan_started', { mode });
  announce('Identifying the item. Please wait.');
  showView(els.loadingView);

  // Personalize with the actual item when we have a name for it (text mode);
  // a photo-only submission has no name yet until Zilar identifies it, so
  // that case keeps the generic line rather than showing nothing useful.
  const itemLabel = textDescription ? `"${textDescription}"` : 'this item';
  els.loadingText.textContent = `Identifying ${itemLabel}…`;

  els.submitScanBtn.disabled = true;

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
    els.submitScanBtn.disabled = false;
    showView(els.scanView);
  }
}

// ---- Step indicator: a lightweight "Step X of Y" label, not a guaranteed-
// exact total. Total is estimated once, right after identify returns, from
// what's knowable at that point (whether a version pick is needed, and
// whether ANY candidate has specs that would trigger the wizard). If the
// user then picks a candidate that turns out fully confirmed, the wizard
// step just never shows — a harmless over-count, not a user-visible bug. ----

function computeWizardLikely(candidates) {
  return candidates.some((c) =>
    (c.specifications || []).some((s) => s.confidence === 'possible' || s.confidence === 'unknown')
  );
}

function stepLabelText(currentLabel) {
  if (state.flowTotal <= 1) return ''; // nothing to show for a single-step flow
  return `Step ${state.flowStep} of ${state.flowTotal} · ${currentLabel}`;
}

// ---- Version picker: only shown when identify.js found real ambiguity ----

function proceedAfterIdentify() {
  const candidates = state.identification?.version_candidates || [];
  const versionNeeded = candidates.length > 1;
  const wizardLikely = computeWizardLikely(candidates);
  state.flowTotal = (versionNeeded ? 1 : 0) + (wizardLikely ? 1 : 0);
  state.flowStep = 0;

  if (!versionNeeded) {
    // Nothing genuinely ambiguous — skip the picker screen entirely rather
    // than showing a pointless one-option choice.
    state.selectedVersion = candidates[0] || null;
    proceedAfterVersionPick();
    return;
  }

  state.flowStep = 1;
  const label = stepLabelText('Pick a version');
  els.versionStepLabel.textContent = label;
  els.versionStepLabel.hidden = !label;
  renderVersionPicker(candidates);
  showView(els.versionPickerView);
}

// Diffs every candidate's specs against every other candidate's, and
// returns only the spec labels that actually differ — this is what lets
// each card show just "Intel Core i7" vs "AMD Ryzen 7" instead of
// repeating identical shared specs on every card, which hides the one
// thing that's actually supposed to help someone choose.
function computeVersionDiffTags(candidates) {
  const valuesByLabel = new Map();
  candidates.forEach((c) => {
    (c.specifications || []).forEach((s) => {
      if (!valuesByLabel.has(s.label)) valuesByLabel.set(s.label, new Set());
      valuesByLabel.get(s.label).add(s.value);
    });
  });
  const differingLabels = new Set(
    Array.from(valuesByLabel.entries())
      .filter(([, values]) => values.size > 1)
      .map(([label]) => label)
  );
  return candidates.map((c) => ({
    ...c,
    diffTags: (c.specifications || []).filter((s) => differingLabels.has(s.label)),
  }));
}

function renderVersionPicker(candidates) {
  els.versionList.innerHTML = '';
  els.versionContinueBtn.disabled = true;

  const tagged = computeVersionDiffTags(candidates);

  tagged.forEach((candidate) => {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'version-card';
    const tagsHtml = candidate.diffTags.length
      ? `<div class="version-card-tags">${candidate.diffTags
          .map((s) => `<span class="version-card-tag">${s.value}</span>`)
          .join('')}</div>`
      : '';
    card.innerHTML = `
      <span class="version-card-radio"></span>
      <div class="version-card-body">
        <div class="version-card-label">${candidate.label}</div>
        ${tagsHtml}
      </div>`;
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

els.noneOfTheseBtn.addEventListener('click', () => {
  restartIdentifyFlow('Add a clearer photo or a bit more detail so Zilar can pin down the exact version.');
});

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
  state.flowStep = state.flowTotal; // the wizard, when it shows at all, is always the last step
  const label = stepLabelText('Confirm details');
  els.wizardStepLabel.textContent = label;
  els.wizardStepLabel.hidden = !label;
  renderWizard(ambiguous);
  showView(els.wizardView);
}

// Detects a spec value the model couldn't resolve to one option (e.g.
// "16GB or 32GB", "Small, Medium, or Large") so the wizard can force an
// explicit tap-to-choose answer instead of pre-filling the unresolved
// guess into a text box as if it were already an answer.
function detectDiscreteOptions(value) {
  if (typeof value !== 'string' || !/,| or /i.test(value)) return null;
  const parts = value
    .split(/\s*,\s*|\s+or\s+/i)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length < 2 || parts.some((p) => p.length > 40)) return null;
  return parts;
}

let wizardValues = new Map(); // spec label -> currently chosen/typed value

function updateWizardContinueState() {
  const allFilled = Array.from(wizardValues.values()).every((v) => v && v.trim());
  els.wizardContinueBtn.disabled = !allFilled;
}

function renderWizard(ambiguousSpecs) {
  els.wizardFields.innerHTML = '';
  wizardValues = new Map();

  ambiguousSpecs.forEach((spec) => {
    const field = document.createElement('div');
    field.className = 'field-group wizard-field';
    const labelEl = document.createElement('label');
    labelEl.textContent = spec.label;
    field.appendChild(labelEl);

    const options = detectDiscreteOptions(spec.value);

    if (options) {
      // A genuinely unresolved choice — force an explicit tap rather than
      // letting "16GB or 32GB" slide through untouched as a free-text value.
      wizardValues.set(spec.label, '');
      const chipRow = document.createElement('div');
      chipRow.className = 'wizard-chip-row';
      options.forEach((opt) => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'wizard-chip';
        chip.textContent = opt;
        chip.addEventListener('click', () => {
          wizardValues.set(spec.label, opt);
          Array.from(chipRow.children).forEach((c) => c.classList.remove('wizard-chip--selected'));
          chip.classList.add('wizard-chip--selected');
          updateWizardContinueState();
        });
        chipRow.appendChild(chip);
      });
      field.appendChild(chipRow);
    } else {
      // Open-ended value — a pre-filled guess here is reasonable; seeing it
      // and choosing to continue counts as accepting it, same as before.
      const inputId = `wizard-${spec.label.replace(/\s+/g, '-').toLowerCase()}`;
      labelEl.setAttribute('for', inputId);
      const input = document.createElement('input');
      input.type = 'text';
      input.id = inputId;
      input.value = spec.value;
      wizardValues.set(spec.label, spec.value);
      input.addEventListener('input', () => {
        wizardValues.set(spec.label, input.value.trim());
        updateWizardContinueState();
      });
      field.appendChild(input);
    }

    els.wizardFields.appendChild(field);
  });

  updateWizardContinueState();
}

els.wizardContinueBtn.addEventListener('click', () => {
  if (els.wizardContinueBtn.disabled) return;
  const specs = (state.selectedVersion.specifications || []).map((s) => {
    if (s.confidence !== 'possible' && s.confidence !== 'unknown') return s;
    const value = wizardValues.get(s.label) || s.value;
    // The user saw this field and chose to continue — confirmed either
    // way, whether they corrected it, picked a chip, or accepted Zilar's
    // free-text guess as-is.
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

// A dead end (no matching version, or any other point where Zilar can't
// proceed) restarts identification rather than dropping the user into a
// blank wizard with nothing resolved — a bad match usually means the photo
// or description was ambiguous, which the wizard can't fix.
function restartIdentifyFlow(message) {
  state.identification = null;
  state.selectedVersion = null;
  els.submitScanBtn.disabled = false;
  els.scanRetryMessage.textContent = message;
  els.scanRetryMessage.hidden = false;
  showView(els.scanView);
}

function resetScanFlow() {
  state.identification = null;
  state.selectedVersion = null;
  state.pendingMode = null;
  els.scanRetryMessage.hidden = true;
  els.submitScanBtn.disabled = false;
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

    // identification_caveat comes from /api/identify, not /api/scan — fold
    // it in here so it survives onto the result the user actually reads,
    // instead of being known only during the version-picker/wizard steps.
    const resultData = { ...data, identification_caveat: identification.identification_caveat };
    state.lastResult = { ...resultData, askingPrice: state.pendingAskingPrice, currency: state.pendingCurrency };
    renderResult(resultData, state.pendingAskingPrice, state.pendingCurrency, mode);
    showView(els.resultView);
  } catch (err) {
    track('scan_failed', { mode, reason: err.message, stage: 'scan' });
    announce('Something went wrong. ' + (err.message || ''));
    alert(err.message || 'Could not complete that scan. Try again.');
    els.submitScanBtn.disabled = false;
    showView(els.scanView);
  }
}

// ---- Intent selector: mode is picked BEFORE any field appears, so the form
// that follows only ever shows what that mode actually needs (the asking-
// price field, specifically, is meaningless for "find the best price"). ----

function selectIntent(mode) {
  state.selectedIntentMode = mode;
  els.intentSelector.hidden = true;
  els.scanForm.hidden = false;
  els.askingPriceGroup.hidden = mode === 'best';
  els.submitScanBtn.textContent = mode === 'best' ? 'Find the best price' : 'Check the price';
}

function showIntentSelector() {
  state.selectedIntentMode = null;
  els.scanForm.hidden = true;
  els.intentSelector.hidden = false;
}

els.intentCheckBtn.addEventListener('click', () => selectIntent('check'));
els.intentBestBtn.addEventListener('click', () => selectIntent('best'));
els.changeIntentBtn.addEventListener('click', () => showIntentSelector());

els.submitScanBtn.addEventListener('click', () => {
  if (!state.selectedIntentMode) return;
  if (state.selectedIntentMode === 'best') track('best_price_clicked');
  startScan(state.selectedIntentMode);
});

// ---------- Money formatting: comma thousands-separators + the right symbol ----------

const CURRENCY_SYMBOLS = {
  USD: '$', GBP: '£', EUR: '€', CAD: 'CA$', NGN: '₦', GHS: 'GH₵', KES: 'KSh', ZAR: 'R', INR: '₹',
};

function formatMoney(amount, currency) {
  const num = Number(amount);
  if (!Number.isFinite(num)) return `${currency} ${amount}`;
  const formatted = num.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const symbol = CURRENCY_SYMBOLS[currency] || `${currency} `;
  return `${symbol}${formatted}`;
}

const EXTERNAL_LINK_ICON =
  '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><path d="M15 3h6v6M10 14 21 3"/></svg>';

const OUTLIER_BADGE_TEXT = {
  low: 'Unusually low',
  high: 'Unusually high',
};

function renderSourceRow(s, currency, isSolo) {
  const a = document.createElement('a');
  a.href = s.url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.className = isSolo ? 'source-row source-row--solo' : 'source-row';
  const thumb = s.image
    ? `<img class="source-thumb" src="${s.image}" alt="" loading="lazy" onerror="this.remove()" />`
    : '<span class="source-thumb source-thumb--empty"></span>';
  const outlierBadge = s.price_outlier
    ? `<span class="source-outlier-badge source-outlier-badge--${s.price_outlier}">${OUTLIER_BADGE_TEXT[s.price_outlier]}</span>`
    : '';
  a.innerHTML = `<div class="source-row-info">${thumb}${outlierBadge}<span class="source-name">${
    s.name
  }</span></div><div class="source-row-trailing"><span class="source-price">${formatMoney(
    s.price,
    currency
  )}</span><span class="source-ext-icon">${EXTERNAL_LINK_ICON}</span></div>`;
  return a;
}

// ---------- Spec icons: a small set of cross-category concepts plus a
// generic fallback — never assumes a product category, since most real
// products (clothing, books, a single-SKU item) aren't hardware. ----------

const SPEC_ICON_KEYWORDS = [
  [/processor|cpu/i, 'cpu'],
  [/graphics|gpu|video card/i, 'gpu'],
  [/\bram\b|memory/i, 'ram'],
  [/storage|ssd|hdd|disk/i, 'storage'],
  [/chassis|^case$/i, 'box'],
  [/cooling|cooler/i, 'cooling'],
  [/colou?r/i, 'color'],
  [/\bsize\b/i, 'size'],
  [/condition/i, 'condition'],
  [/material|fabric/i, 'material'],
  [/weight/i, 'weight'],
  [/dimension|length|width|height/i, 'dimensions'],
];

function specIconKey(label) {
  for (const [re, key] of SPEC_ICON_KEYWORDS) {
    if (re.test(label)) return key;
  }
  return 'generic';
}

const SPEC_ICONS = {
  cpu: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="6" y="6" width="12" height="12" rx="1.5"/><path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3"/></svg>',
  gpu: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="2" y="7" width="20" height="10" rx="1.5"/><circle cx="7" cy="12" r="2"/><circle cx="13" cy="12" r="2"/><path d="M19 7v10"/></svg>',
  ram: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="8" width="18" height="8" rx="1"/><path d="M7 8v8M11 8v8M15 8v8"/></svg>',
  storage: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8"><ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5"/></svg>',
  box: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M21 8 12 3 3 8v8l9 5 9-5V8z"/><path d="M3 8l9 5 9-5M12 13v8"/></svg>',
  cooling: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 2v20M2 12h20M5 5l14 14M19 5 5 19"/></svg>',
  color: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3" fill="currentColor" stroke="none"/></svg>',
  size: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 9V3h6M21 15v6h-6M3 3l6 6M21 21l-6-6"/></svg>',
  condition: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M9 12l2 2 4-4"/><circle cx="12" cy="12" r="9"/></svg>',
  material: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 7h16M4 12h16M4 17h10"/></svg>',
  weight: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="7" r="3"/><path d="M7 10h10l2 11H5z"/></svg>',
  dimensions: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="4" y="4" width="16" height="16" rx="1"/><path d="M4 9h3M4 15h3M17 9h3M17 15h3M9 4v3M15 4v3M9 17v3M15 17v3"/></svg>',
  generic: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M20.59 13.41 11 22l-9-9L11 2h9.59z"/><circle cx="7" cy="7" r="1.5" fill="currentColor" stroke="none"/></svg>',
};

const SPEC_CONFIDENCE_LABEL = {
  likely: 'likely',
  possible: 'possible',
  unknown: 'unknown',
};

function renderSpecs(specifications) {
  els.specsList.innerHTML = '';
  if (!Array.isArray(specifications) || specifications.length === 0) {
    // No specs at all is a normal, expected case for plenty of products
    // (clothing, books, a single-SKU item) — the whole section disappears,
    // not an empty card with a header and nothing under it.
    els.specsSection.hidden = true;
    return;
  }
  specifications.forEach((spec) => {
    const row = document.createElement('div');
    row.className = 'spec-row';
    // Defaults to 'unknown' rather than 'confirmed' if the field is ever
    // missing — understating confidence is the safe direction here, not
    // the other way around.
    const confidence = spec.confidence === 'confirmed' ? 'confirmed' : spec.confidence || 'unknown';
    const chip =
      confidence !== 'confirmed'
        ? `<span class="spec-chip spec-chip--${confidence}">${SPEC_CONFIDENCE_LABEL[confidence] || confidence}</span>`
        : '';
    const icon = SPEC_ICONS[specIconKey(spec.label)] || SPEC_ICONS.generic;
    row.innerHTML = `<span class="spec-icon">${icon}</span><span class="spec-label">${spec.label}</span><span class="spec-value">${spec.value}${chip}</span>`;
    els.specsList.appendChild(row);
  });
  els.specsSection.hidden = false;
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

  els.identificationCaveatLine.textContent = data.identification_caveat || '';
  els.identificationCaveatLine.hidden = !data.identification_caveat;

  // The count shown here always equals what's actually rendered in the
  // sources list below — never the raw search-result count, which can be
  // higher than the number of listings the model judged usable enough to
  // include. Claiming a number the UI doesn't back up with visible rows is
  // exactly the kind of thing that erodes trust the first time someone counts.
  const sourcesForCount =
    mode === 'best'
      ? Array.isArray(data.sources) ? data.sources : []
      : Array.isArray(data.cheaper_sources) ? data.cheaper_sources : [];
  const listedCount = sourcesForCount.length;

  const confidenceLabel = CONFIDENCE_LABEL[data.confidence] || 'Estimated';
  const sourceText =
    listedCount > 0
      ? `based on ${listedCount} ${listedCount === 1 ? 'listing' : 'listings'} found`
      : 'no comparable listings found';
  els.confidenceSourceLine.textContent = `${confidenceLabel} — ${sourceText}`;

  const freshnessText = formatFreshness(data.generated_at);
  els.freshnessLine.textContent = freshnessText;
  els.freshnessLine.hidden = !freshnessText;

  els.shippingCaveatLine.textContent = data.shipping_caveat || '';
  els.shippingCaveatLine.hidden = !data.shipping_caveat;

  renderSpecs(data.specifications);
  els.explainText.textContent = data.explanation || data.confidence_basis || '';

  if (mode === 'best') {
    els.verdictBlock.hidden = true;
    els.bestPriceHero.hidden = false;

    els.priceSpreadWarning.textContent = data.price_spread_warning || '';
    els.priceSpreadWarning.hidden = !data.price_spread_warning;

    const sources = sourcesForCount;
    const best = sources[0];

    if (best) {
      els.bestPriceAmount.textContent = formatMoney(best.price, currency);
      els.bestPriceSource.textContent = `at ${best.name}`;
      // The single listing being held up as THE answer can itself be the
      // statistical outlier — that needs to be visible right on the hero,
      // not just as one unremarkable row further down the page.
      if (best.price_outlier === 'low') {
        els.bestPriceOutlierBadge.textContent = 'Unusually cheap vs. other listings found — verify before buying';
        els.bestPriceOutlierBadge.hidden = false;
      } else {
        els.bestPriceOutlierBadge.hidden = true;
      }
    } else {
      els.bestPriceOutlierBadge.hidden = true;
      els.bestPriceAmount.textContent = 'No price found yet';
      els.bestPriceSource.textContent = '';
    }

    els.sourcesLabel.textContent = 'All prices found';
    els.notesText.textContent = data.notes || '';

    // Full list, including the cheapest one again — the hero above is just
    // a visual highlight, never a reason to hide data from the full list.
    els.sourcesList.innerHTML = '';
    if (sources.length > 0) {
      sources.forEach((s, i) => {
        const isSolo = i === sources.length - 1 && sources.length % 2 === 1;
        els.sourcesList.appendChild(renderSourceRow(s, currency, isSolo));
      });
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

    // The numeric hero: this is the actual payload of "check the price" —
    // what you're paying vs. what's fair — so it gets the loudest text on
    // the screen, same visual register "find the best price" mode gives
    // its own hero number. The gauge above is demoted to a supporting,
    // secondary signal (see .meter--secondary), not the headline.
    const deltaBadgeClass = {
      good_deal: 'good',
      fair_price: 'good',
      slightly_high: 'caution',
      likely_overpriced: 'bad',
      insufficient_data: 'neutral',
    };

    if (data.fair_price_low != null && data.fair_price_high != null) {
      els.payingAmountText.textContent = formatMoney(askingPrice, currency);
      els.fairRangeAmountText.textContent = `${formatMoney(data.fair_price_low, currency)} – ${formatMoney(
        data.fair_price_high,
        currency
      )}`;
      els.priceCompareRow.hidden = false;
      els.fairRangeFallback.hidden = true;

      let deltaText;
      if (typeof data.percent_diff === 'number' && Math.abs(data.percent_diff) >= 1) {
        const direction = data.percent_diff > 0 ? 'above' : 'below';
        deltaText = `${Math.abs(Math.round(data.percent_diff))}% ${direction} fair price`;
      } else {
        deltaText = 'Right at fair price';
      }
      els.priceDeltaBadge.textContent = deltaText;
      els.priceDeltaBadge.className = `price-delta-badge price-delta-badge--${deltaBadgeClass[verdict] || 'neutral'}`;
      els.priceDeltaBadge.hidden = false;
    } else {
      els.priceCompareRow.hidden = true;
      els.priceDeltaBadge.hidden = true;
      els.fairRangeFallback.textContent = `You're paying ${formatMoney(
        askingPrice,
        currency
      )}. Not enough data to estimate a fair range yet.`;
      els.fairRangeFallback.hidden = false;
    }

    els.sourcesLabel.textContent = 'Cheaper nearby';
    els.notesText.textContent = data.notes || '';

    els.priceSpreadWarning.textContent = data.price_spread_warning || '';
    els.priceSpreadWarning.hidden = !data.price_spread_warning;

    els.sourcesList.innerHTML = '';
    const cheaperSources = sourcesForCount;
    if (cheaperSources.length > 0) {
      cheaperSources.forEach((s, i) => {
        const isSolo = i === cheaperSources.length - 1 && cheaperSources.length % 2 === 1;
        els.sourcesList.appendChild(renderSourceRow(s, currency, isSolo));
      });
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
  state.flowTotal = 0;
  state.flowStep = 0;
  els.scanRetryMessage.hidden = true;
  els.photoInput.value = '';
  els.photoPreviewWrap.hidden = true;
  els.textDescWrap.hidden = true;
  els.textDesc.value = '';
  els.askingPrice.value = '';
  els.savePriceBtn.textContent = 'Save';
  els.savePriceBtn.disabled = false;
  els.submitScanBtn.disabled = false;
  els.resultPhoto.hidden = true;
  showIntentSelector();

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
