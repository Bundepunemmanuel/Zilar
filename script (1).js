const FREE_SCAN_LIMIT = 3;

const state = {
  location: null, // { city, country, currency, lat, lng }
  photoBase64: null,
  photoMimeType: null,
  lastResult: null, // holds the parsed scan result for the log-price step
};

const els = {
  themeToggle: document.getElementById('themeToggle'),
  themeIconMoon: document.getElementById('themeIconMoon'),
  themeIconSun: document.getElementById('themeIconSun'),
  locationChip: document.getElementById('locationChip'),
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
  resultView: document.getElementById('resultView'),
  lockedView: document.getElementById('lockedView'),

  resultPhoto: document.getElementById('resultPhoto'),
  resultProduct: document.getElementById('resultProduct'),
  verdictBlock: document.getElementById('verdictBlock'),
  meterPointer: document.getElementById('meterPointer'),
  meterVerdict: document.getElementById('meterVerdict'),
  confidenceBadge: document.getElementById('confidenceBadge'),
  fairRange: document.getElementById('fairRange'),
  bestPriceHero: document.getElementById('bestPriceHero'),
  bestPriceAmount: document.getElementById('bestPriceAmount'),
  bestPriceSource: document.getElementById('bestPriceSource'),
  notesText: document.getElementById('notesText'),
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

function showView(view) {
  [els.scanView, els.loadingView, els.resultView, els.lockedView].forEach((v) => {
    v.hidden = v !== view;
  });
}

// ---------- Scan count (localStorage, no server enforcement yet) ----------

function getScansUsed() {
  return parseInt(localStorage.getItem('zilar_scans_used') || '0', 10);
}

function incrementScansUsed() {
  localStorage.setItem('zilar_scans_used', String(getScansUsed() + 1));
}

function renderScansLeftNote() {
  const used = getScansUsed();
  const left = Math.max(FREE_SCAN_LIMIT - used, 0);
  els.scansLeftNote.textContent =
    left > 0 ? `${left} of ${FREE_SCAN_LIMIT} free scans left` : 'No free scans left today';
}

function hasScansLeft() {
  return getScansUsed() < FREE_SCAN_LIMIT;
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
  // Try browser GPS first, for the most accurate lat/lng.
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

  // IP-based lookup gives us city/country/currency labels either way.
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

// ---------- Submit a scan (shared by both buttons, mode = 'check' | 'best') ----------

async function runScan(mode) {
  if (!hasScansLeft()) {
    showView(els.lockedView);
    return;
  }

  const askingPrice = parseFloat(els.askingPrice.value);
  const currency = els.currencySelect.value;
  const textDescription = els.textDesc.value.trim();

  if (mode === 'check' && (!askingPrice || askingPrice <= 0)) {
    alert('Enter the asking price first.');
    return;
  }
  if (!state.photoBase64 && !textDescription) {
    alert('Take a photo or type what you\'re buying.');
    return;
  }

  showView(els.loadingView);
  els.loadingText.textContent =
    mode === 'best' ? 'Finding the best price near you…' : 'Checking live prices near you…';
  els.checkBtn.disabled = true;
  els.findBestPriceBtn.disabled = true;

  try {
    const res = await fetch('/api/scan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageBase64: state.photoBase64,
        mimeType: state.photoMimeType,
        textDescription: textDescription || undefined,
        askingPrice: mode === 'check' ? askingPrice : undefined,
        currency,
        city: state.location?.city,
        country: state.location?.country,
        mode,
      }),
    });

    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Something went wrong');

    incrementScansUsed();
    state.lastResult = { ...data, askingPrice, currency };
    renderResult(data, askingPrice, currency, mode);
    showView(els.resultView);
  } catch (err) {
    alert(err.message || 'Could not complete that scan. Try again.');
    els.checkBtn.disabled = false;
    els.findBestPriceBtn.disabled = false;
    showView(els.scanView);
  }
}

els.checkBtn.addEventListener('click', () => runScan('check'));
els.findBestPriceBtn.addEventListener('click', () => runScan('best'));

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

function renderResult(data, askingPrice, currency, mode) {
  // Carry the user's own photo over from the scan screen, if they used one.
  if (state.photoBase64 && state.photoMimeType) {
    els.resultPhoto.src = `data:${state.photoMimeType};base64,${state.photoBase64}`;
    els.resultPhoto.hidden = false;
  } else {
    els.resultPhoto.hidden = true;
  }

  els.resultProduct.textContent = [data.brand, data.product_name].filter(Boolean).join(' · ') || 'Item';

  const confidenceLabel = {
    exact_match: 'Exact match',
    estimated: 'Estimated range',
    no_data: 'No reliable data yet',
  };
  els.confidenceBadge.textContent = confidenceLabel[data.confidence] || 'Estimated range';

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

    const verdictColor = { fair: 'var(--green)', negotiate: 'var(--yellow)', overpriced: 'var(--red)' };
    const verdictLabel = { fair: 'Fair deal', negotiate: 'Worth negotiating', overpriced: 'Overpriced' };

    if (data.verdict && verdictLabel[data.verdict]) {
      els.meterVerdict.textContent = verdictLabel[data.verdict];
      els.meterVerdict.style.color = verdictColor[data.verdict];
      const pos = { fair: 16, negotiate: 50, overpriced: 84 }[data.verdict];
      els.meterPointer.style.left = `${pos}%`;
    } else {
      els.meterVerdict.textContent = 'Not enough data yet';
      els.meterVerdict.style.color = 'var(--text-muted)';
      els.meterPointer.style.left = '50%';
    }

    if (data.fair_price_low != null && data.fair_price_high != null) {
      els.fairRange.textContent = `Fair price: ${currency} ${data.fair_price_low} – ${data.fair_price_high} (you're paying ${currency} ${askingPrice})`;
    } else {
      els.fairRange.textContent = `You're paying ${currency} ${askingPrice}`;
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
      }),
    });
    els.savePriceBtn.textContent = 'Saved';
    els.savePriceBtn.disabled = true;
  } catch (e) {
    alert('Could not save that — try again.');
  }
});

// ---------- Reset for another scan ----------

els.checkAnotherBtn.addEventListener('click', () => {
  state.photoBase64 = null;
  state.photoMimeType = null;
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
    showView(els.lockedView);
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
renderScansLeftNote();
if (!hasScansLeft()) {
  showView(els.lockedView);
}
