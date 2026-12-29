const state = {
  location: null, // { city, country, currency, lat, lng }
  photoBase64: null,
  photoMimeType: null,
  photoFileSizeBytes: null,
  lastResult: null, // holds the parsed scan result for the log-price step
  scanStatus: null, // { used, limit, resetsAt } — fetched from the server, not localStorage

  selectedIntentMode: 'check', // 'check' | 'best' — defaults to 'check' so the form is ready with zero extra taps
  selectedCondition: 'new', // 'new' | 'used' | 'refurbished'

  // --- Multi-step flow: /api/identify -> (version pick) -> (wizard) -> /api/scan ---
  pendingMode: null, // 'check' | 'best' — remembers which button started this run
  pendingCondition: 'new',
  pendingAskingPrice: null,
  pendingCurrency: null,
  identification: null, // { product_name, brand, version_candidates } from /api/identify
  selectedVersion: null, // the chosen version_candidates entry, wizard answers folded in
  flowTotal: 0, // step-indicator total, estimated once at identify time (see proceedAfterIdentify)
  flowStep: 0,
  activeDashboardScan: null,
  hasExplicitCurrencyParam: false,
  isAdmin: false,
  adminCheckedToken: null,
  adminSection: 'users',
  adminPage: 1,
  adminFlaggedOnly: false,
  adminData: null,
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
  pasteLinkBtn: document.getElementById('pasteLinkBtn'),
  textDescWrap: document.getElementById('textDescWrap'),
  textDesc: document.getElementById('textDesc'),
  productLinkWrap: document.getElementById('productLinkWrap'),
  productUrlInput: document.getElementById('productUrlInput'),
  clearProductUrlBtn: document.getElementById('clearProductUrlBtn'),
  askingPrice: document.getElementById('askingPrice'),
  askingPriceSymbol: document.getElementById('askingPriceSymbol'),
  currencySelect: document.getElementById('currencySelect'),
  currencyQuickList: document.getElementById('currencyQuickList'),
  currencyMoreBtn: document.getElementById('currencyMoreBtn'),
  currencyDrawer: document.getElementById('currencyDrawer'),
  currencySearchInput: document.getElementById('currencySearchInput'),
  currencyAllList: document.getElementById('currencyAllList'),
  intentSelector: document.getElementById('intentSelector'),
  intentCheckBtn: document.getElementById('intentCheckBtn'),
  intentBestBtn: document.getElementById('intentBestBtn'),
  scanForm: document.getElementById('scanForm'),
  changeIntentBtn: document.getElementById('changeIntentBtn'),
  askingPriceGroup: document.getElementById('askingPriceGroup'),
  conditionSelector: document.getElementById('conditionSelector'),
  submitScanBtn: document.getElementById('submitScanBtn'),
  scansLeftNote: document.getElementById('scansLeftNote'),

  scanView: document.getElementById('scanView'),
  scanHeadline: document.getElementById('scanHeadline'),
  scanHeroMeta: document.getElementById('scanHeroMeta'),
  referralClaimBanner: document.getElementById('referralClaimBanner'),
  scanRetryMessage: document.getElementById('scanRetryMessage'),
  scanErrorMessage: document.getElementById('scanErrorMessage'),
  logPriceError: document.getElementById('logPriceError'),
  loadingView: document.getElementById('loadingView'),
  loadingText: document.getElementById('loadingText'),
  versionPickerView: document.getElementById('versionPickerView'),
  versionPickerHeadline: document.getElementById('versionPickerHeadline'),
  versionPickerSubhead: document.getElementById('versionPickerSubhead'),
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
  lockedReferralCard: document.getElementById('lockedReferralCard'),
  lockedReferralUrlInput: document.getElementById('lockedReferralUrlInput'),
  lockedCopyReferralBtn: document.getElementById('lockedCopyReferralBtn'),
  lockedShareReferralBtn: document.getElementById('lockedShareReferralBtn'),
  lockedRefreshQuotaBtn: document.getElementById('lockedRefreshQuotaBtn'),
  lockedReferralFeedback: document.getElementById('lockedReferralFeedback'),

  resultPhoto: document.getElementById('resultPhoto'),
  resultProduct: document.getElementById('resultProduct'),
  editProductBtn: document.getElementById('editProductBtn'),
  editProductForm: document.getElementById('editProductForm'),
  editProductInput: document.getElementById('editProductInput'),
  cancelEditProductBtn: document.getElementById('cancelEditProductBtn'),
  identificationConfidenceNote: document.getElementById('identificationConfidenceNote'),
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
  shareVerdictBtn: document.getElementById('shareVerdictBtn'),
  shareFeedback: document.getElementById('shareFeedback'),
  checkAnotherBtn: document.getElementById('checkAnotherBtn'),

  locationModalBackdrop: document.getElementById('locationModalBackdrop'),
  manualCity: document.getElementById('manualCity'),
  manualCountry: document.getElementById('manualCountry'),
  cancelLocationBtn: document.getElementById('cancelLocationBtn'),
  saveLocationBtn: document.getElementById('saveLocationBtn'),

  accountBtn: document.getElementById('accountBtn'),
  accountBtnIcon: document.getElementById('accountBtnIcon'),
  accountBtnLabel: document.getElementById('accountBtnLabel'),

  authModalBackdrop: document.getElementById('authModalBackdrop'),
  authModalTitle: document.getElementById('authModalTitle'),
  authModalSubhead: document.getElementById('authModalSubhead'),
  authError: document.getElementById('authError'),
  authSuccessMessage: document.getElementById('authSuccessMessage'),
  authForm: document.getElementById('authForm'),
  authEmailGroup: document.getElementById('authEmailGroup'),
  authEmail: document.getElementById('authEmail'),
  authPasswordGroup: document.getElementById('authPasswordGroup'),
  authPasswordLabel: document.getElementById('authPasswordLabel'),
  authPassword: document.getElementById('authPassword'),
  authPasswordToggleBtn: document.getElementById('authPasswordToggleBtn'),
  authEyeIcon: document.getElementById('authEyeIcon'),
  authEyeOffIcon: document.getElementById('authEyeOffIcon'),
  authPasswordHint: document.getElementById('authPasswordHint'),
  authSubmitBtn: document.getElementById('authSubmitBtn'),
  authCancelBtn: document.getElementById('authCancelBtn'),
  authLinks: document.getElementById('authLinks'),
  authToggleModeBtn: document.getElementById('authToggleModeBtn'),
  authForgotPasswordBtn: document.getElementById('authForgotPasswordBtn'),

  emailConfirmView: document.getElementById('emailConfirmView'),
  emailConfirmIcon: document.getElementById('emailConfirmIcon'),
  emailConfirmMailSvg: document.getElementById('emailConfirmMailSvg'),
  emailConfirmCheckSvg: document.getElementById('emailConfirmCheckSvg'),
  emailConfirmTitle: document.getElementById('emailConfirmTitle'),
  emailConfirmSubhead: document.getElementById('emailConfirmSubhead'),
  emailConfirmAddress: document.getElementById('emailConfirmAddress'),
  emailConfirmHint: document.getElementById('emailConfirmHint'),
  emailConfirmError: document.getElementById('emailConfirmError'),
  emailConfirmSuccess: document.getElementById('emailConfirmSuccess'),
  emailConfirmPrimaryBtn: document.getElementById('emailConfirmPrimaryBtn'),
  emailConfirmSecondaryBtn: document.getElementById('emailConfirmSecondaryBtn'),
  emailConfirmHomeBtn: document.getElementById('emailConfirmHomeBtn'),

  workspaceTabs: document.getElementById('workspaceTabs'),
  tabScannerBtn: document.getElementById('tabScannerBtn'),
  tabHistoryBtn: document.getElementById('tabHistoryBtn'),
  tabSubmittedBtn: document.getElementById('tabSubmittedBtn'),
  tabSettingsBtn: document.getElementById('tabSettingsBtn'),
  tabAdminBtn: document.getElementById('tabAdminBtn'),

  historyView: document.getElementById('historyView'),
  submittedView: document.getElementById('submittedView'),
  submittedLoading: document.getElementById('submittedLoading'),
  settingsView: document.getElementById('settingsView'),
  adminView: document.getElementById('adminView'),
  adminRefreshBtn: document.getElementById('adminRefreshBtn'),
  adminError: document.getElementById('adminError'),
  adminEmailBadge: document.getElementById('adminEmailBadge'),
  adminStatUsers: document.getElementById('adminStatUsers'),
  adminStatScans: document.getElementById('adminStatScans'),
  adminStatCache: document.getElementById('adminStatCache'),
  adminStatFlagged: document.getElementById('adminStatFlagged'),
  adminSubtabs: document.getElementById('adminSubtabs'),
  adminSearchInput: document.getElementById('adminSearchInput'),
  adminFlaggedOnlyBtn: document.getElementById('adminFlaggedOnlyBtn'),
  adminClearExpiredBtn: document.getElementById('adminClearExpiredBtn'),
  adminLoading: document.getElementById('adminLoading'),
  adminEmptyState: document.getElementById('adminEmptyState'),
  adminList: document.getElementById('adminList'),
  adminPager: document.getElementById('adminPager'),
  adminPrevPageBtn: document.getElementById('adminPrevPageBtn'),
  adminPageInfo: document.getElementById('adminPageInfo'),
  adminNextPageBtn: document.getElementById('adminNextPageBtn'),
  settingsSignedInBlock: document.getElementById('settingsSignedInBlock'),
  settingsSignedOutBlock: document.getElementById('settingsSignedOutBlock'),
  settingsChangePasswordBtn: document.getElementById('settingsChangePasswordBtn'),
  settingsSignInBtn: document.getElementById('settingsSignInBtn'),
  settingsSignUpBtn: document.getElementById('settingsSignUpBtn'),
  settingsLocationValue: document.getElementById('settingsLocationValue'),
  settingsLocationBtn: document.getElementById('settingsLocationBtn'),
  settingsThemeValue: document.getElementById('settingsThemeValue'),
  settingsThemeBtn: document.getElementById('settingsThemeBtn'),
  settingsInstallRow: document.getElementById('settingsInstallRow'),
  settingsInstallValue: document.getElementById('settingsInstallValue'),
  settingsInstallBtn: document.getElementById('settingsInstallBtn'),
  settingsReferralUrlInput: document.getElementById('settingsReferralUrlInput'),
  settingsCopyReferralBtn: document.getElementById('settingsCopyReferralBtn'),
  settingsShareReferralBtn: document.getElementById('settingsShareReferralBtn'),
  settingsReferralStats: document.getElementById('settingsReferralStats'),
  settingsReferralFeedback: document.getElementById('settingsReferralFeedback'),
  settingsDeleteAccountBtn: document.getElementById('settingsDeleteAccountBtn'),

  signOutBtn: document.getElementById('signOutBtn'),
  dashboardListPanel: document.getElementById('dashboardListPanel'),
  dashboardAccountEmail: document.getElementById('dashboardAccountEmail'),
  dashboardStatScans: document.getElementById('dashboardStatScans'),
  dashboardStatSubmitted: document.getElementById('dashboardStatSubmitted'),
  dashboardStatLocations: document.getElementById('dashboardStatLocations'),
  dashboardLoading: document.getElementById('dashboardLoading'),
  dashboardSearchInput: document.getElementById('dashboardSearchInput'),
  dashboardLocationBreakdown: document.getElementById('dashboardLocationBreakdown'),
  dashboardEmptyState: document.getElementById('dashboardEmptyState'),
  dashboardHistoryList: document.getElementById('dashboardHistoryList'),
  dashboardSubmittedSection: document.getElementById('dashboardSubmittedSection'),
  dashboardSubmittedEmptyState: document.getElementById('dashboardSubmittedEmptyState'),
  dashboardSubmittedList: document.getElementById('dashboardSubmittedList'),
  dashboardItemPanel: document.getElementById('dashboardItemPanel'),
  dashboardItemBackBtn: document.getElementById('dashboardItemBackBtn'),
  dashboardItemPhoto: document.getElementById('dashboardItemPhoto'),
  dashboardItemProduct: document.getElementById('dashboardItemProduct'),
  dashboardItemMeta: document.getElementById('dashboardItemMeta'),
  dashboardItemVerdictLine: document.getElementById('dashboardItemVerdictLine'),
  dashboardRecheckBtn: document.getElementById('dashboardRecheckBtn'),
  dashboardShareBtn: document.getElementById('dashboardShareBtn'),
  dashboardShareFeedback: document.getElementById('dashboardShareFeedback'),
  dashboardDeleteScanBtn: document.getElementById('dashboardDeleteScanBtn'),
  dashboardItemSpecsSection: document.getElementById('dashboardItemSpecsSection'),
  dashboardItemSpecsList: document.getElementById('dashboardItemSpecsList'),
  dashboardItemListingsSection: document.getElementById('dashboardItemListingsSection'),
  dashboardItemListingsList: document.getElementById('dashboardItemListingsList'),

  confirmModalBackdrop: document.getElementById('confirmModalBackdrop'),
  confirmModalTitle: document.getElementById('confirmModalTitle'),
  confirmModalMessage: document.getElementById('confirmModalMessage'),
  confirmModalError: document.getElementById('confirmModalError'),
  confirmCancelBtn: document.getElementById('confirmCancelBtn'),
  confirmProceedBtn: document.getElementById('confirmProceedBtn'),

  shareCardModalBackdrop: document.getElementById('shareCardModalBackdrop'),
  shareCardCloseBtn: document.getElementById('shareCardCloseBtn'),
  shareCardPreviewImg: document.getElementById('shareCardPreviewImg'),
  shareCardGenerating: document.getElementById('shareCardGenerating'),
  shareCardNativeBtn: document.getElementById('shareCardNativeBtn'),
  shareCardDownloadBtn: document.getElementById('shareCardDownloadBtn'),
  shareCardCopyBtn: document.getElementById('shareCardCopyBtn'),
  shareCardModalFeedback: document.getElementById('shareCardModalFeedback'),

  iosInstallModalBackdrop: document.getElementById('iosInstallModalBackdrop'),
  iosInstallCloseBtn: document.getElementById('iosInstallCloseBtn'),
  installBanner: document.getElementById('installBanner'),
  installBannerBtn: document.getElementById('installBannerBtn'),
  installBannerDismissBtn: document.getElementById('installBannerDismissBtn'),
  offlineBanner: document.getElementById('offlineBanner'),
  themeColorMeta: document.getElementById('themeColorMeta'),
};

function track(eventName, params) {
  if (typeof window.gtag === 'function') {
    window.gtag('event', eventName, params || {});
  }
}

function announce(message) {
  els.srStatus.textContent = message;
}

// Replaces native alert() popups with an inline banner in whichever view is
// actually showing it. Each call site passes the right slot for its own
// view (scanErrorMessage for anything in scanView, logPriceError for the
// log-price flow in resultView) rather than one global element, since two
// different errors could otherwise show in a view the person isn't even on.
function showInlineError(el, message) {
  el.textContent = message;
  el.hidden = false;
}

function clearInlineError(el) {
  el.hidden = true;
  el.textContent = '';
}

function syncActiveWorkspaceTab(view) {
  let active = 'scanner';
  if (view === els.historyView) active = 'history';
  else if (view === els.submittedView) active = 'submitted';
  else if (view === els.settingsView) active = 'settings';
  else if (view === els.adminView) active = 'admin';

  const tabMap = [
    [els.tabScannerBtn, 'scanner'],
    [els.tabHistoryBtn, 'history'],
    [els.tabSubmittedBtn, 'submitted'],
    [els.tabSettingsBtn, 'settings'],
    [els.tabAdminBtn, 'admin'],
  ];
  tabMap.forEach(([btn, key]) => {
    if (!btn) return;
    const isActive = key === active;
    btn.classList.toggle('workspace-tab--active', isActive);
    btn.setAttribute('aria-selected', String(isActive));
  });
}

const VIEW_TO_PATH = new Map([
  [els.scanView, '/'],
  [els.lockedView, '/'],
  [els.historyView, '/history'],
  [els.submittedView, '/prices'],
  [els.settingsView, '/settings'],
  [els.adminView, '/admin'],
  [els.emailConfirmView, '/confirm-email'],
]);

function normalizeAppPath(pathname) {
  const clean = (pathname || '/').replace(/\/+$/, '') || '/';
  if (clean === '/dashboard') return '/history';
  if (clean === '/submitted') return '/prices';
  return clean;
}

function updateBrowserUrlForView(view, { updateUrl = true, replace = false } = {}) {
  if (!updateUrl) return;
  const targetPath = VIEW_TO_PATH.get(view);
  if (!targetPath) return;

  const currentPath = window.location.pathname.replace(/\/+$/, '') || '/';
  const currentHash = window.location.hash;
  // Don't erase Supabase auth redirect hashes before auth finishes parsing them.
  if (currentHash && /access_token=|refresh_token=|type=(signup|email|recovery)/.test(currentHash)) {
    return;
  }

  const nextUrl = targetPath + window.location.search;
  if (currentPath !== targetPath || currentHash === '#') {
    if (replace) {
      window.history.replaceState({ path: targetPath }, '', nextUrl);
    } else {
      window.history.pushState({ path: targetPath }, '', nextUrl);
    }
  }
}

function showView(view, options = {}) {
  [
    els.scanView,
    els.loadingView,
    els.versionPickerView,
    els.wizardView,
    els.resultView,
    els.lockedView,
    els.emailConfirmView,
    els.historyView,
    els.submittedView,
    els.settingsView,
    els.adminView,
  ].forEach((v) => {
    if (v) v.hidden = v !== view;
  });
  syncActiveWorkspaceTab(view);
  updateBrowserUrlForView(view, options);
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

function getReferralInviteUrl() {
  const code = state.scanStatus?.referral?.code;
  const origin = window.location?.origin || 'https://zilar.vercel.app';
  return code ? `${origin}/?ref=${encodeURIComponent(code)}` : `${origin}/`;
}

function renderReferralUi() {
  const inviteUrl = getReferralInviteUrl();
  if (els.lockedReferralUrlInput) els.lockedReferralUrlInput.value = inviteUrl;
  if (els.settingsReferralUrlInput) els.settingsReferralUrlInput.value = inviteUrl;
  if (els.settingsReferralStats) {
    const bonusToday = Number(state.scanStatus?.bonusToday) || 0;
    const refsToday = Number(state.scanStatus?.referral?.referralsToday) || 0;
    if (refsToday > 0 || bonusToday > 0) {
      els.settingsReferralStats.textContent = `Today: ${refsToday} friend${refsToday === 1 ? '' : 's'} checked · +${bonusToday} bonus checks unlocked`;
    } else {
      els.settingsReferralStats.textContent = 'No invite bonuses claimed today yet.';
    }
  }
}

function showReferralBanner(message, isWarning = false) {
  if (!els.referralClaimBanner || !message) return;
  els.referralClaimBanner.textContent = message;
  els.referralClaimBanner.classList.toggle('referral-banner--error', Boolean(isWarning));
  els.referralClaimBanner.hidden = false;
}

async function claimIncomingReferralOnLoad() {
  const params = new URLSearchParams(window.location.search);
  const urlRef = (params.get('ref') || '').trim().toUpperCase();
  if (urlRef) {
    params.delete('ref');
    const remaining = params.toString();
    const cleanUrl = `${window.location.pathname}${remaining ? `?${remaining}` : ''}${window.location.hash || ''}`;
    window.history.replaceState(window.history.state, '', cleanUrl);
    if (/^ZL[A-Z0-9]{6}$/.test(urlRef)) {
      try {
        localStorage.setItem('zilar_pending_ref', urlRef);
      } catch {}
    }
  }

  let pendingRef = urlRef;
  if (!pendingRef) {
    try {
      pendingRef = (localStorage.getItem('zilar_pending_ref') || '').trim().toUpperCase();
    } catch {}
  }
  if (!/^ZL[A-Z0-9]{6}$/.test(pendingRef)) return;

  try {
    const res = await fetch('/api/scan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(await getAuthHeader()) },
      body: JSON.stringify({ action: 'claim_referral', referralCode: pendingRef }),
    });
    const data = await res.json().catch(() => null);
    if (data?.status) {
      state.scanStatus = data.status;
      renderScansLeftNote();
    }
    if (res.ok && data?.claimed) {
      try {
        localStorage.removeItem('zilar_pending_ref');
      } catch {}
      showReferralBanner(data.message || 'Invite unlocked! +2 bonus checks added for today.');
      track('referral_claimed');
    } else if (data?.reason === 'already_claimed' || data?.reason === 'self_referral' || data?.reason === 'not_found') {
      try {
        localStorage.removeItem('zilar_pending_ref');
      } catch {}
      if (urlRef && data?.message) {
        showReferralBanner(data.message, true);
      }
    }
  } catch {
    // Keep pendingRef in localStorage to retry silently later if offline
  }
}

async function refreshScanStatus() {
  try {
    // Without this header, scan.js has no way to know this is a signed-in
    // request and falls back to counting by IP — same quota a logged-out
    // visitor on the same network would see, not the account's real one.
    const res = await fetch('/api/scan', { headers: await getAuthHeader() });
    if (!res.ok) throw new Error('status check failed');
    state.scanStatus = await res.json();
  } catch (e) {
    // Fail open on the client too — don't block the UI if the status check
    // itself fails; the server still enforces the real limit on submit.
    state.scanStatus = { used: 0, limit: 3, bonusToday: 0, resetsAt: null };
  }
  renderScansLeftNote();
}

function renderScansLeftNote() {
  renderReferralUi();
  if (!state.scanStatus) {
    els.scansLeftNote.textContent = '';
    return;
  }
  if (state.scanStatus.unlimited || state.scanStatus.limit == null) {
    els.scansLeftNote.textContent = 'Unlimited admin checks';
    return;
  }
  const left = Math.max(state.scanStatus.limit - state.scanStatus.used, 0);
  const bonus = Number(state.scanStatus.bonusToday) || 0;
  if (left > 0) {
    const bonusSuffix = bonus > 0 ? ` (includes +${bonus} invite bonus)` : '';
    els.scansLeftNote.textContent = `${left} of ${state.scanStatus.limit} checks left today${bonusSuffix}`;
  } else {
    els.scansLeftNote.textContent = "You've used today's free checks";
  }
}

function hasScansLeft() {
  if (!state.scanStatus) return true; // optimistic until the first status check resolves
  if (state.scanStatus.unlimited || state.scanStatus.limit == null) return true;
  return state.scanStatus.used < state.scanStatus.limit;
}

function showLockedView() {
  if (state.scanStatus?.resetsAt) {
    els.lockedSubhead.textContent = `Your free checks reset ${formatResetTime(state.scanStatus.resetsAt)}.`;
  }
  renderReferralUi();
  if (els.lockedReferralFeedback) els.lockedReferralFeedback.hidden = true;
  track('free_limit_reached');
  showView(els.lockedView);
}

// ---------- Location ----------

const COUNTRY_CURRENCY = {
  'United States': 'USD',
  'USA': 'USD',
  'US': 'USD',
  'Nigeria': 'NGN',
  'United Kingdom': 'GBP',
  'UK': 'GBP',
  'Great Britain': 'GBP',
  'Ghana': 'GHS',
  'Kenya': 'KES',
  'South Africa': 'ZAR',
  'India': 'INR',
  'Canada': 'CAD',
  // Eurozone
  'France': 'EUR',
  'Germany': 'EUR',
  'Spain': 'EUR',
  'Italy': 'EUR',
  'Netherlands': 'EUR',
  'The Netherlands': 'EUR',
  'Belgium': 'EUR',
  'Portugal': 'EUR',
  'Ireland': 'EUR',
  'Austria': 'EUR',
  'Finland': 'EUR',
  'Greece': 'EUR',
  'Luxembourg': 'EUR',
  'Slovakia': 'EUR',
  'Slovenia': 'EUR',
  'Estonia': 'EUR',
  'Latvia': 'EUR',
  'Lithuania': 'EUR',
  'Malta': 'EUR',
  'Cyprus': 'EUR',
  'Croatia': 'EUR',
  // Africa
  'Senegal': 'XOF',
  "Cote d'Ivoire": 'XOF',
  "Côte d'Ivoire": 'XOF',
  'Ivory Coast': 'XOF',
  'Benin': 'XOF',
  'Togo': 'XOF',
  'Mali': 'XOF',
  'Burkina Faso': 'XOF',
  'Niger': 'XOF',
  'Cameroon': 'XAF',
  'Egypt': 'EGP',
  'Morocco': 'MAD',
  'Tanzania': 'TZS',
  'Uganda': 'UGX',
  'Rwanda': 'RWF',
  'Ethiopia': 'ETB',
  // Global
  'Australia': 'AUD',
  'Japan': 'JPY',
  'China': 'CNY',
  'United Arab Emirates': 'AED',
  'UAE': 'AED',
  'Saudi Arabia': 'SAR',
  'Switzerland': 'CHF',
  'Singapore': 'SGD',
  'Hong Kong': 'HKD',
  'Brazil': 'BRL',
  'Mexico': 'MXN',
  'Turkey': 'TRY',
  'Türkiye': 'TRY',
  'Pakistan': 'PKR',
  'Bangladesh': 'BDT',
  'Philippines': 'PHP',
  'Indonesia': 'IDR',
  'Thailand': 'THB',
  'South Korea': 'KRW',
  'Korea': 'KRW',
  'Republic of Korea': 'KRW',
  'New Zealand': 'NZD',
  'Poland': 'PLN',
  'Sweden': 'SEK',
};

const COUNTRY_CURRENCY_LOWER = Object.fromEntries(
  Object.entries(COUNTRY_CURRENCY).map(([name, code]) => [name.toLowerCase(), code])
);

const COUNTRY_CODE_CURRENCY = {
  US: 'USD', NG: 'NGN', GB: 'GBP', UK: 'GBP', GH: 'GHS', KE: 'KES', ZA: 'ZAR', IN: 'INR', CA: 'CAD',
  FR: 'EUR', DE: 'EUR', ES: 'EUR', IT: 'EUR', NL: 'EUR', BE: 'EUR', PT: 'EUR', IE: 'EUR', AT: 'EUR',
  FI: 'EUR', GR: 'EUR', LU: 'EUR', SK: 'EUR', SI: 'EUR', EE: 'EUR', LV: 'EUR', LT: 'EUR', MT: 'EUR',
  CY: 'EUR', HR: 'EUR',
  SN: 'XOF', CI: 'XOF', BJ: 'XOF', TG: 'XOF', ML: 'XOF', BF: 'XOF', NE: 'XOF', CM: 'XAF',
  EG: 'EGP', MA: 'MAD', TZ: 'TZS', UG: 'UGX', RW: 'RWF', ET: 'ETB',
  AU: 'AUD', JP: 'JPY', CN: 'CNY', AE: 'AED', SA: 'SAR', CH: 'CHF', SG: 'SGD', HK: 'HKD',
  BR: 'BRL', MX: 'MXN', TR: 'TRY', PK: 'PKR', BD: 'BDT', PH: 'PHP', ID: 'IDR', TH: 'THB',
  KR: 'KRW', NZ: 'NZD', PL: 'PLN', SE: 'SEK',
};

function lookupCurrency(country, countryCode) {
  if (countryCode && typeof countryCode === 'string') {
    const byCode = COUNTRY_CODE_CURRENCY[countryCode.trim().toUpperCase()];
    if (byCode) return byCode;
  }
  if (country && typeof country === 'string') {
    const trimmed = country.trim();
    return COUNTRY_CURRENCY[trimmed] || COUNTRY_CURRENCY_LOWER[trimmed.toLowerCase()] || null;
  }
  return null;
}

let hasManualLocationOverride = false;

const ALL_CURRENCIES = [
  { code: 'USD', label: 'US Dollar United States' },
  { code: 'NGN', label: 'Nigerian Naira Nigeria' },
  { code: 'GBP', label: 'British Pound UK' },
  { code: 'EUR', label: 'Euro Europe' },
  { code: 'CAD', label: 'Canadian Dollar Canada' },
  { code: 'GHS', label: 'Ghanaian Cedi Ghana' },
  { code: 'KES', label: 'Kenyan Shilling Kenya' },
  { code: 'ZAR', label: 'South African Rand South Africa' },
  { code: 'INR', label: 'Indian Rupee India' },
  { code: 'XOF', label: 'West African CFA Senegal Ivory Coast Benin' },
  { code: 'XAF', label: 'Central African CFA Cameroon' },
  { code: 'EGP', label: 'Egyptian Pound Egypt' },
  { code: 'MAD', label: 'Moroccan Dirham Morocco' },
  { code: 'TZS', label: 'Tanzanian Shilling Tanzania' },
  { code: 'UGX', label: 'Ugandan Shilling Uganda' },
  { code: 'RWF', label: 'Rwandan Franc Rwanda' },
  { code: 'ETB', label: 'Ethiopian Birr Ethiopia' },
  { code: 'AUD', label: 'Australian Dollar Australia' },
  { code: 'JPY', label: 'Japanese Yen Japan' },
  { code: 'CNY', label: 'Chinese Yuan China' },
  { code: 'AED', label: 'UAE Dirham Dubai Emirates' },
  { code: 'SAR', label: 'Saudi Riyal Saudi Arabia' },
  { code: 'CHF', label: 'Swiss Franc Switzerland' },
  { code: 'SGD', label: 'Singapore Dollar Singapore' },
  { code: 'HKD', label: 'Hong Kong Dollar Hong Kong' },
  { code: 'BRL', label: 'Brazilian Real Brazil' },
  { code: 'MXN', label: 'Mexican Peso Mexico' },
  { code: 'TRY', label: 'Turkish Lira Turkey' },
  { code: 'PKR', label: 'Pakistani Rupee Pakistan' },
  { code: 'BDT', label: 'Bangladeshi Taka Bangladesh' },
  { code: 'PHP', label: 'Philippine Peso Philippines' },
  { code: 'IDR', label: 'Indonesian Rupiah Indonesia' },
  { code: 'THB', label: 'Thai Baht Thailand' },
  { code: 'KRW', label: 'South Korean Won Korea' },
  { code: 'NZD', label: 'New Zealand Dollar New Zealand' },
  { code: 'PLN', label: 'Polish Zloty Poland' },
  { code: 'SEK', label: 'Swedish Krona Sweden' },
];

const QUICK_CURRENCIES = ['USD', 'NGN', 'GBP', 'EUR', 'CAD', 'GHS', 'KES', 'ZAR'];

function renderInlineCurrencyControls() {
  const activeCode = (els.currencySelect?.value || 'USD').toUpperCase();

  if (els.currencyQuickList) {
    const quick = [...QUICK_CURRENCIES];
    if (!quick.includes(activeCode)) {
      quick[quick.length - 1] = activeCode;
    }
    els.currencyQuickList.innerHTML = '';
    quick.forEach((code) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      const isActive = code === activeCode;
      btn.className = `currency-btn${isActive ? ' currency-btn--active' : ''}`;
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', String(isActive));
      btn.dataset.currency = code;
      btn.textContent = code;
      btn.addEventListener('click', () => {
        ensureCurrencyOption(code);
        if (els.currencyDrawer && !els.currencyDrawer.hidden) {
          setCurrencyDrawerOpen(false);
        }
      });
      els.currencyQuickList.appendChild(btn);
    });
  }

  if (els.currencyAllList) {
    const query = (els.currencySearchInput?.value || '').trim().toUpperCase();
    const matches = ALL_CURRENCIES.filter((c) => {
      if (!query) return true;
      return c.code.includes(query) || c.label.toUpperCase().includes(query);
    });

    els.currencyAllList.innerHTML = '';
    matches.forEach((c) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      const isActive = c.code === activeCode;
      btn.className = `currency-grid-btn${isActive ? ' currency-grid-btn--active' : ''}`;
      btn.dataset.currency = c.code;
      btn.textContent = c.code;
      btn.title = c.label;
      btn.addEventListener('click', () => {
        ensureCurrencyOption(c.code);
        setCurrencyDrawerOpen(false);
      });
      els.currencyAllList.appendChild(btn);
    });

    if (matches.length === 0 && /^[A-Z]{3}$/.test(query)) {
      const customBtn = document.createElement('button');
      customBtn.type = 'button';
      customBtn.className = 'currency-grid-btn currency-grid-btn--custom';
      customBtn.textContent = `Use ${query}`;
      customBtn.addEventListener('click', () => {
        ensureCurrencyOption(query);
        setCurrencyDrawerOpen(false);
      });
      els.currencyAllList.appendChild(customBtn);
    }
  }
}

function setCurrencyDrawerOpen(open) {
  if (!els.currencyDrawer || !els.currencyMoreBtn) return;
  els.currencyDrawer.hidden = !open;
  els.currencyMoreBtn.setAttribute('aria-expanded', String(open));
  els.currencyMoreBtn.textContent = open ? 'Hide list' : 'More currencies';
  if (open) {
    if (els.currencySearchInput) {
      els.currencySearchInput.value = '';
      renderInlineCurrencyControls();
      els.currencySearchInput.focus();
    } else {
      renderInlineCurrencyControls();
    }
  }
}

function ensureCurrencyOption(code) {
  if (!code || typeof code !== 'string') return false;
  const normalized = code.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(normalized)) return false;
  if (els.currencySelect) {
    els.currencySelect.value = normalized;
  }
  syncAskingPriceInput(normalized);
  renderInlineCurrencyControls();
  return true;
}

function applyLocation(loc) {
  state.location = loc;
  const shortLabel = loc.city || loc.country || 'Set location';
  const fullLabel = [loc.city, loc.country].filter(Boolean).join(', ') || 'Not set';
  els.locationChip.textContent = shortLabel;
  els.locationChip.title = `Change location (${fullLabel})`;
  els.locationChip.setAttribute('aria-label', `Location: ${fullLabel}. Tap to change.`);
  if (els.settingsLocationValue) {
    els.settingsLocationValue.textContent = fullLabel;
  }
  if (loc.currency && !state.hasExplicitCurrencyParam) {
    ensureCurrencyOption(loc.currency);
  }
}

async function fetchIpLocation() {
  try {
    const res = await fetch('https://ipwho.is/', { signal: AbortSignal.timeout(4500) });
    const data = await safeParseJsonResponse(res);
    if (data && data.success !== false && (data.city || data.country)) {
      return {
        city: data.city || '',
        country: data.country || '',
        countryCode: data.country_code || '',
        currency: (data.currency && data.currency.code) || lookupCurrency(data.country, data.country_code) || 'USD',
        lat: typeof data.latitude === 'number' ? data.latitude : null,
        lng: typeof data.longitude === 'number' ? data.longitude : null,
      };
    }
  } catch (e) {
    // fall through to secondary IP provider
  }

  try {
    const res = await fetch('https://get.geojs.io/v1/ip/geo.json', { signal: AbortSignal.timeout(4500) });
    const data = await res.json();
    if (data && (data.city || data.country)) {
      const lat = data.latitude != null ? parseFloat(data.latitude) : null;
      const lng = data.longitude != null ? parseFloat(data.longitude) : null;
      return {
        city: data.city || '',
        country: data.country || '',
        countryCode: data.country_code || '',
        currency: lookupCurrency(data.country, data.country_code) || 'USD',
        lat: Number.isFinite(lat) ? lat : null,
        lng: Number.isFinite(lng) ? lng : null,
      };
    }
  } catch (e) {
    // fall through
  }

  return null;
}

async function reverseGeocodeGps(lat, lng) {
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}`,
      { signal: AbortSignal.timeout(4500) }
    );
    if (!res.ok) return null;
    const data = await res.json();
    const addr = data?.address || {};
    const city = addr.city || addr.town || addr.village || addr.state || '';
    const country = addr.country || '';
    const countryCode = addr.country_code ? addr.country_code.toUpperCase() : '';
    if (!city && !country) return null;
    return {
      city,
      country,
      countryCode,
      currency: lookupCurrency(country, countryCode) || 'USD',
      lat,
      lng,
    };
  } catch (e) {
    return null;
  }
}

async function detectLocation() {
  const gpsPromise = new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      () => resolve(null),
      { timeout: 6000 }
    );
  });

  const ipLoc = await fetchIpLocation();
  if (ipLoc && !hasManualLocationOverride) {
    applyLocation({
      city: ipLoc.city,
      country: ipLoc.country,
      currency: ipLoc.currency,
      lat: ipLoc.lat,
      lng: ipLoc.lng,
    });
  }

  const gps = await gpsPromise;
  if (hasManualLocationOverride) return;

  if (gps) {
    if (ipLoc) {
      state.location = { ...state.location, lat: gps.lat, lng: gps.lng };
      return;
    }
    const geoLoc = await reverseGeocodeGps(gps.lat, gps.lng);
    if (geoLoc && !hasManualLocationOverride) {
      applyLocation({
        city: geoLoc.city,
        country: geoLoc.country,
        currency: geoLoc.currency,
        lat: geoLoc.lat,
        lng: geoLoc.lng,
      });
      return;
    }
  }

  if (!ipLoc && !state.location) {
    els.locationChip.textContent = 'Set location';
  }
}

function openLocationModal() {
  els.manualCity.value = state.location?.city || '';
  els.manualCountry.value = state.location?.country || '';
  els.locationModalBackdrop.hidden = false;
  els.manualCity.focus();
}

function closeLocationModal() {
  els.locationModalBackdrop.hidden = true;
}

function submitManualLocation() {
  const city = els.manualCity.value.trim();
  const country = els.manualCountry.value.trim();
  if (!city && !country) {
    els.manualCity.focus();
    return;
  }
  hasManualLocationOverride = true;
  applyLocation({
    city,
    country,
    currency: lookupCurrency(country, null) || state.location?.currency || 'USD',
    lat: null,
    lng: null,
  });
  closeLocationModal();
}

els.locationChip.addEventListener('click', openLocationModal);
els.cancelLocationBtn.addEventListener('click', closeLocationModal);
els.saveLocationBtn.addEventListener('click', submitManualLocation);
els.locationModalBackdrop.addEventListener('click', (e) => {
  if (e.target === els.locationModalBackdrop) closeLocationModal();
});
[els.manualCity, els.manualCountry].forEach((input) => {
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submitManualLocation();
    } else if (e.key === 'Escape') {
      closeLocationModal();
    }
  });
});

// ---------- Photo capture (resized client-side before sending) ----------

async function handleImageFile(file) {
  if (!file) return;

  if (!file.type.startsWith('image/')) {
    showInlineError(els.scanErrorMessage, 'That file doesn\u2019t look like an image. Please choose a photo.');
    els.photoInput.value = '';
    return;
  }
  if (file.size > MAX_IMAGE_UPLOAD_BYTES) {
    showInlineError(els.scanErrorMessage, 'Please upload an image smaller than 10 MB.');
    els.photoInput.value = '';
    return;
  }
  clearInlineError(els.scanErrorMessage);

  state.photoFileSizeBytes = file.size;
  const resized = await resizeImageToBase64(file, 900);
  state.photoBase64 = resized.base64;
  state.photoMimeType = resized.mimeType;

  els.photoPreview.src = `data:${resized.mimeType};base64,${resized.base64}`;
  els.photoPreviewWrap.hidden = false;
  els.textDescWrap.hidden = true;
  if (els.productLinkWrap) els.productLinkWrap.hidden = true;
  syncInputModeButtons();
}

els.photoInput.addEventListener('change', async (e) => {
  await handleImageFile(e.target.files[0]);
});

if (els.scanForm) {
  let dragDepth = 0;
  els.scanForm.addEventListener('dragenter', (e) => {
    e.preventDefault();
    dragDepth += 1;
    els.scanForm.classList.add('scan-form--dragover');
  });
  els.scanForm.addEventListener('dragover', (e) => {
    e.preventDefault();
  });
  els.scanForm.addEventListener('dragleave', (e) => {
    e.preventDefault();
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) els.scanForm.classList.remove('scan-form--dragover');
  });
  els.scanForm.addEventListener('drop', async (e) => {
    e.preventDefault();
    dragDepth = 0;
    els.scanForm.classList.remove('scan-form--dragover');
    const file = e.dataTransfer?.files?.[0];
    if (file) await handleImageFile(file);
  });
}

document.addEventListener('paste', async (e) => {
  if (els.scanView.hidden) return;
  const items = Array.from(e.clipboardData?.items || []);
  const imageItem = items.find((item) => item.type && item.type.startsWith('image/'));
  if (!imageItem) return;
  const file = imageItem.getAsFile();
  if (file) {
    e.preventDefault();
    await handleImageFile(file);
  }
});

els.clearPhotoBtn.addEventListener('click', () => {
  state.photoBase64 = null;
  state.photoMimeType = null;
  state.photoFileSizeBytes = null;
  els.photoInput.value = '';
  els.photoPreviewWrap.hidden = true;
});

function syncInputModeButtons() {
  if (els.typeInsteadBtn) {
    els.typeInsteadBtn.classList.toggle('capture-btn--active', Boolean(els.textDescWrap && !els.textDescWrap.hidden));
  }
  if (els.pasteLinkBtn) {
    els.pasteLinkBtn.classList.toggle('capture-btn--active', Boolean(els.productLinkWrap && !els.productLinkWrap.hidden));
  }
}

function syncClearLinkBtn() {
  if (els.clearProductUrlBtn && els.productUrlInput) {
    els.clearProductUrlBtn.hidden = !els.productUrlInput.value.trim();
  }
}

els.typeInsteadBtn.addEventListener('click', () => {
  const showText = els.textDescWrap.hidden;
  els.textDescWrap.hidden = !showText;
  if (showText) {
    if (els.productLinkWrap) els.productLinkWrap.hidden = true;
    els.textDesc.focus();
  }
  syncInputModeButtons();
});

if (els.pasteLinkBtn && els.productLinkWrap && els.productUrlInput) {
  els.pasteLinkBtn.addEventListener('click', () => {
    const showLink = els.productLinkWrap.hidden;
    els.productLinkWrap.hidden = !showLink;
    if (showLink) {
      els.textDescWrap.hidden = true;
      els.productUrlInput.focus();
    }
    syncInputModeButtons();
  });

  els.productUrlInput.addEventListener('input', syncClearLinkBtn);
}

if (els.clearProductUrlBtn && els.productUrlInput) {
  els.clearProductUrlBtn.addEventListener('click', () => {
    els.productUrlInput.value = '';
    syncClearLinkBtn();
    els.productUrlInput.focus();
  });
}

function looksLikeHttpUrl(val) {
  return typeof val === 'string' && /^https?:\/\/\S+/i.test(val.trim());
}

function getEffectiveInputs() {
  const rawDesc = els.textDesc.value.trim();
  const rawUrl = els.productUrlInput ? els.productUrlInput.value.trim() : '';
  if (!rawUrl && looksLikeHttpUrl(rawDesc)) {
    return { productUrl: rawDesc, textDescription: '' };
  }
  return { productUrl: rawUrl, textDescription: rawDesc };
}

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
  const { productUrl, textDescription } = getEffectiveInputs();

  if (productUrl && !looksLikeHttpUrl(productUrl)) {
    return 'Enter a valid product link starting with https:// or http://.';
  }

  if (mode === 'check' && (!productUrl || askingPriceRaw !== '')) {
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

  if (!state.photoBase64 && !textDescription && !productUrl) {
    return "Add a photo, paste a product link, or describe what you're buying.";
  }
  if (!state.photoBase64 && !productUrl && textDescription.length < 3) {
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

async function safeParseJsonResponse(res) {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    if (res.status === 504 || res.status === 408) {
      return { error: 'That took a bit too long — try again or type the product name directly.' };
    }
    return {
      error: res.ok
        ? 'Received an unexpected response from the server. Please try again.'
        : `Something went wrong on the server (${res.status}). Please try again.`,
    };
  }
}

async function startScan(mode) {
  if (!hasScansLeft()) {
    showLockedView();
    return;
  }

  const validationError = validateBeforeSubmit(mode);
  if (validationError) {
    showInlineError(els.scanErrorMessage, validationError);
    return;
  }
  clearInlineError(els.scanErrorMessage);

  const { productUrl, textDescription } = getEffectiveInputs();
  const askingPriceRaw = els.askingPrice.value.trim();

  state.pendingMode = mode;
  state.pendingCondition = state.selectedCondition || 'new';
  state.pendingAskingPrice = mode === 'check' && askingPriceRaw ? parseFloat(askingPriceRaw) : null;
  state.pendingCurrency = els.currencySelect.value;

  els.scanRetryMessage.hidden = true;

  track('scan_started', { mode, hasLink: Boolean(productUrl) });
  announce('Identifying the item. Please wait.');
  showView(els.loadingView);

  // Personalize with the actual item when we have a name for it (text mode);
  // a photo-only submission has no name yet until Zilar identifies it, so
  // that case keeps the generic line rather than showing nothing useful.
  let itemLabel = 'this item';
  if (textDescription) {
    itemLabel = `"${textDescription}"`;
  } else if (productUrl) {
    try {
      itemLabel = `listing from ${new URL(productUrl).hostname.replace(/^www\./, '')}`;
    } catch {
      itemLabel = 'this product link';
    }
  }
  els.loadingText.textContent = `Identifying ${itemLabel}…`;

  els.submitScanBtn.disabled = true;

  try {
    const authHeader = await getAuthHeader();
    const res = await fetch('/api/identify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeader },
      body: JSON.stringify({
        imageBase64: state.photoBase64,
        mimeType: state.photoMimeType,
        textDescription: textDescription || undefined,
        productUrl: productUrl || undefined,
      }),
    });

    const data = await safeParseJsonResponse(res);
    if (!res.ok) throw new Error(data.error || 'Something went wrong');

    const linkMeta = data.extracted_from_link;
    if (linkMeta) {
      if (
        (linkMeta.condition === 'used' || linkMeta.condition === 'refurbished') &&
        state.selectedCondition === 'new'
      ) {
        state.pendingCondition = linkMeta.condition;
        selectCondition(linkMeta.condition);
      }

      if (state.pendingMode === 'check' && state.pendingAskingPrice == null) {
        if (typeof linkMeta.price === 'number' && Number.isFinite(linkMeta.price) && linkMeta.price > 0) {
          state.pendingAskingPrice = linkMeta.price;
          els.askingPrice.value = String(linkMeta.price);
          if (linkMeta.currency && ensureCurrencyOption(linkMeta.currency)) {
            state.pendingCurrency = els.currencySelect.value;
          }
        } else {
          // Link blocked or didn't expose a listing price — prefill the item name and ask for the price cleanly.
          const resolvedName = [data.brand, data.product_name].filter(Boolean).join(' ').trim();
          if (resolvedName) {
            els.textDesc.value = resolvedName;
            els.textDescWrap.hidden = false;
            if (els.productLinkWrap) els.productLinkWrap.hidden = true;
            syncInputModeButtons();
          }
          els.submitScanBtn.disabled = false;
          showView(els.scanView);
          showInlineError(
            els.scanErrorMessage,
            `Found "${resolvedName || 'this item'}" from that link — enter the seller's asking price to check it.`
          );
          els.askingPrice.focus();
          return;
        }
      }
    }

    state.identification = data;
    proceedAfterIdentify();
  } catch (err) {
    track('scan_failed', { mode, reason: err.message, stage: 'identify' });
    announce('Something went wrong. ' + (err.message || ''));
    showView(els.scanView);
    showInlineError(els.scanErrorMessage, err.message || 'Could not identify this item. Try again.');
    els.submitScanBtn.disabled = false;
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
  const distinctProducts = new Set(candidates.map((c) => c.product_name).filter(Boolean));
  const isProductGuessPick = distinctProducts.size > 1;
  if (els.versionPickerHeadline) {
    els.versionPickerHeadline.textContent = isProductGuessPick ? 'Which product is this?' : 'Which version is this?';
  }
  if (els.versionPickerSubhead) {
    els.versionPickerSubhead.textContent = isProductGuessPick
      ? 'Zilar sees a few possibilities — pick the product that actually matches.'
      : 'Zilar found more than one likely configuration — pick the one that matches.';
  }
  const label = stepLabelText(isProductGuessPick ? 'Pick a product' : 'Pick a version');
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

// Catches the case where the model wrote a literal placeholder word (e.g.
// "Unknown", "N/A") as a spec's VALUE instead of a real best-guess — the
// prompt now explicitly forbids this, but this stays as a defensive
// backstop so a slip never renders as if it were a real answer.
const PLACEHOLDER_VALUE_PATTERN = /^(unknown|n\/a|na|not visible|not determined|none|-)?$/i;

function isPlaceholderValue(value) {
  if (typeof value !== 'string') return true;
  return PLACEHOLDER_VALUE_PATTERN.test(value.trim());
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
      // But if the model wrote a literal placeholder word instead of a real
      // guess, pre-filling THAT would let someone silently "confirm" a
      // non-answer — show an empty field with a hint instead, so Continue
      // still requires an actual typed value (anyone unsure can still use
      // "Use Zilar's guesses" to skip the wizard entirely).
      const inputId = `wizard-${spec.label.replace(/\s+/g, '-').toLowerCase()}`;
      labelEl.setAttribute('for', inputId);
      const input = document.createElement('input');
      input.type = 'text';
      input.id = inputId;
      const hasRealGuess = !isPlaceholderValue(spec.value);
      input.value = hasRealGuess ? spec.value : '';
      if (!hasRealGuess) input.placeholder = `Enter ${spec.label.toLowerCase()} if known`;
      wizardValues.set(spec.label, hasRealGuess ? spec.value : '');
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
  clearInlineError(els.scanErrorMessage);
  els.scanRetryMessage.textContent = message;
  els.scanRetryMessage.hidden = false;
  showView(els.scanView);
}

function resetScanFlow() {
  state.identification = null;
  state.selectedVersion = null;
  state.pendingMode = null;
  els.scanRetryMessage.hidden = true;
  clearInlineError(els.scanErrorMessage);
  els.submitScanBtn.disabled = false;
  showView(els.scanView);
}

// ---- Final step: the only call that can consume a real free check ----

async function runFinalScan() {
  const mode = state.pendingMode;
  const identification = state.identification;
  const version = state.selectedVersion;
  const resolvedProductName = version?.product_name || identification.product_name;
  const resolvedBrand = version?.brand !== undefined ? version.brand : identification.brand;

  announce(mode === 'best' ? 'Finding the best price. Please wait.' : 'Checking the price. Please wait.');
  showView(els.loadingView);
  els.loadingText.textContent =
    mode === 'best'
      ? `Finding the best price for ${resolvedProductName}…`
      : `Checking live prices for ${resolvedProductName}…`;

  try {
    const authHeader = await getAuthHeader();
    const isSignedIn = Boolean(authHeader.Authorization);
    const payload = {
      productName: resolvedProductName,
      brand: resolvedBrand,
      specifications: version?.specifications || [],
      searchQuery: version?.search_query || resolvedProductName,
      askingPrice: mode === 'check' ? state.pendingAskingPrice : undefined,
      currency: state.pendingCurrency,
      city: state.location?.city,
      country: state.location?.country,
      mode,
      condition: state.pendingCondition || 'new',
      identificationConfidence: identification.identification_confidence,
      uncertaintyReason: identification.uncertainty_reason,
    };
    // Only send the resized photo for storage when signed in (private per-user bucket).
    if (isSignedIn && state.photoBase64 && state.photoMimeType) {
      payload.photoBase64 = state.photoBase64;
      payload.photoMimeType = state.photoMimeType;
    }

    const res = await fetch('/api/scan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeader },
      body: JSON.stringify(payload),
    });

    const data = await safeParseJsonResponse(res);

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
    if (state.scanStatus && !state.scanStatus.unlimited && state.scanStatus.limit != null) {
      state.scanStatus = { ...state.scanStatus, used: state.scanStatus.used + 1 };
      renderScansLeftNote();
    }

    // identification_caveat, identification_confidence, and any exact pasted
    // listing image come from /api/identify; fall back to data.product_image
    // from live listings when the user typed the product name (or the link
    // blocked reading an image directly).
    const listingImage =
      identification.extracted_from_link?.image ||
      identification.product_image ||
      data.product_image ||
      null;
    const resultData = {
      ...data,
      product_image: listingImage,
      identification_caveat: identification.identification_caveat,
      identification_confidence: identification.identification_confidence,
      identification_confidence_note: identification.identification_confidence_note,
    };
    state.lastResult = { ...resultData, askingPrice: state.pendingAskingPrice, currency: state.pendingCurrency };
    renderResult(resultData, state.pendingAskingPrice, state.pendingCurrency, mode);
    showView(els.resultView);
  } catch (err) {
    track('scan_failed', { mode, reason: err.message, stage: 'scan' });
    announce('Something went wrong. ' + (err.message || ''));
    showView(els.scanView);
    showInlineError(els.scanErrorMessage, err.message || 'Could not complete that scan. Try again.');
    els.submitScanBtn.disabled = false;
  }
}

// ---- Mode selector: always visible above the form so users can start
// immediately or switch modes in one tap without extra navigation. ----

function selectIntent(mode) {
  state.selectedIntentMode = mode === 'best' ? 'best' : 'check';
  const isBest = state.selectedIntentMode === 'best';
  els.intentCheckBtn.classList.toggle('intent-card--active', !isBest);
  els.intentBestBtn.classList.toggle('intent-card--active', isBest);
  els.intentCheckBtn.setAttribute('aria-checked', String(!isBest));
  els.intentBestBtn.setAttribute('aria-checked', String(isBest));
  els.scanForm.hidden = false;
  els.askingPriceGroup.hidden = isBest;
  els.submitScanBtn.textContent = isBest ? 'Find the best price' : 'Check the price';
}

els.intentCheckBtn.addEventListener('click', () => selectIntent('check'));
els.intentBestBtn.addEventListener('click', () => selectIntent('best'));
if (els.changeIntentBtn) {
  els.changeIntentBtn.addEventListener('click', () => selectIntent('check'));
}

function selectCondition(condition) {
  const valid = condition === 'used' || condition === 'refurbished' ? condition : 'new';
  state.selectedCondition = valid;
  if (!els.conditionSelector) return;
  Array.from(els.conditionSelector.querySelectorAll('.condition-pill')).forEach((btn) => {
    const active = btn.dataset.condition === valid;
    btn.classList.toggle('condition-pill--active', active);
    btn.setAttribute('aria-checked', String(active));
  });
}

function formatConditionLabel(condition) {
  if (condition === 'used') return 'Used';
  if (condition === 'refurbished') return 'Refurbished';
  return 'New';
}

if (els.conditionSelector) {
  els.conditionSelector.addEventListener('click', (e) => {
    const btn = e.target.closest('.condition-pill');
    if (!btn) return;
    selectCondition(btn.dataset.condition);
  });
}

selectIntent('check');
selectCondition('new');

els.submitScanBtn.addEventListener('click', () => {
  if (!state.selectedIntentMode) selectIntent('check');
  if (state.selectedIntentMode === 'best') track('best_price_clicked');
  startScan(state.selectedIntentMode);
});

// ---------- Money formatting: comma thousands-separators + the right symbol ----------

const CURRENCY_SYMBOLS = {
  USD: '$', GBP: '£', EUR: '€', CAD: 'CA$', NGN: '₦', GHS: 'GH₵', KES: 'KSh', ZAR: 'R', INR: '₹',
  // Africa
  XOF: 'CFA', XAF: 'FCFA', EGP: 'E£', MAD: 'DH', TZS: 'TSh', UGX: 'USh', RWF: 'RF', ETB: 'Br',
  // Global — AED, SAR and CHF have no single clean symbol in common use, so
  // they're left out deliberately: formatMoney already falls back to the
  // ISO code (e.g. "AED 1,234.00"), which is clearer than guessing one.
  AUD: 'A$', JPY: '¥', CNY: 'CN¥', SGD: 'S$', HKD: 'HK$', BRL: 'R$', MXN: 'MX$', TRY: '₺',
  PKR: '₨', BDT: '৳', PHP: '₱', IDR: 'Rp', THB: '฿', KRW: '₩', NZD: 'NZ$', PLN: 'zł', SEK: 'kr',
};

const PRICE_PLACEHOLDERS = {
  NGN: 'e.g. 45,000',
  KES: 'e.g. 6,500',
  GHS: 'e.g. 750',
  ZAR: 'e.g. 1,200',
  INR: 'e.g. 4,500',
  JPY: 'e.g. 7,500',
  KRW: 'e.g. 65,000',
  XOF: 'e.g. 30,000',
  XAF: 'e.g. 30,000',
  IDR: 'e.g. 750,000',
  TZS: 'e.g. 120,000',
  UGX: 'e.g. 180,000',
  RWF: 'e.g. 65,000',
  ETB: 'e.g. 6,000',
};

function syncAskingPriceInput(currencyCode) {
  const code = (currencyCode || els.currencySelect?.value || 'USD').toUpperCase();
  const sym = CURRENCY_SYMBOLS[code] || code;
  if (els.askingPriceSymbol) {
    els.askingPriceSymbol.textContent = sym;
    const wrap = els.askingPriceSymbol.closest('.price-input-wrap');
    if (wrap) wrap.classList.toggle('price-input-wrap--wide', sym.length > 2);
  }
  if (els.askingPrice) {
    els.askingPrice.placeholder = PRICE_PLACEHOLDERS[code] || 'e.g. 49.99';
  }
}

if (els.currencySelect) {
  els.currencySelect.addEventListener('change', () => {
    syncAskingPriceInput(els.currencySelect.value);
    renderInlineCurrencyControls();
  });
}
if (els.currencyMoreBtn) {
  els.currencyMoreBtn.addEventListener('click', () => {
    const isHidden = Boolean(els.currencyDrawer?.hidden);
    setCurrencyDrawerOpen(isHidden);
  });
}
if (els.currencySearchInput) {
  els.currencySearchInput.addEventListener('input', () => renderInlineCurrencyControls());
  els.currencySearchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const q = els.currencySearchInput.value.trim().toUpperCase();
      if (/^[A-Z]{3}$/.test(q)) {
        ensureCurrencyOption(q);
        setCurrencyDrawerOpen(false);
      }
    }
  });
}
syncAskingPriceInput(els.currencySelect?.value);
renderInlineCurrencyControls();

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

function makeEmptyThumb() {
  const span = document.createElement('span');
  span.className = 'source-thumb source-thumb--empty';
  span.innerHTML =
    '<svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M20.59 13.41 11 22l-9-9L11 2h9.59z"/><circle cx="7" cy="7" r="1.5" fill="currentColor" stroke="none"/></svg>';
  return span;
}

function renderSourceRow(s, fallbackCurrency, isSolo) {
  // display_currency is set server-side after real conversion — it's
  // either the user's selected currency (converted), or, if a conversion
  // rate genuinely couldn't be fetched, the source's own real currency
  // (never the selected currency mislabeling an unconverted number).
  const currency = s.display_currency || fallbackCurrency;
  const a = document.createElement('a');
  a.href = s.url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.className = isSolo ? 'source-row source-row--solo' : 'source-row';

  const outlierBadge = s.price_outlier
    ? `<span class="source-outlier-badge source-outlier-badge--${s.price_outlier}">${OUTLIER_BADGE_TEXT[s.price_outlier]}</span>`
    : '';
  const shippingBadge =
    s.shipping_scope === 'domestic'
      ? '<span class="source-shipping-badge source-shipping-badge--domestic">Domestic only</span>'
      : s.shipping_scope === 'international'
        ? '<span class="source-shipping-badge source-shipping-badge--international">Ships internationally</span>'
        : '';
  const categoryBadge = s.is_category_page
    ? '<span class="source-category-badge">Search results page \u2014 not a direct product link</span>'
    : '';
  a.innerHTML = `<div class="source-row-info"><span class="source-thumb-slot"></span>${outlierBadge}${shippingBadge}<span class="source-name">${
    s.name
  }</span>${categoryBadge}</div><div class="source-row-trailing"><span class="source-price">${formatMoney(
    s.price,
    currency
  )}</span><span class="source-ext-icon">${EXTERNAL_LINK_ICON}</span></div>`;

  // Built as a real element with a real listener (not an inline onerror
  // string) so a failed load — e.g. a platform whose CDN blocks hotlinked
  // image requests, which is what Jiji's blank thumbnails look like —
  // degrades into the SAME clean placeholder as "no image was ever found",
  // rather than the <img> just vanishing into empty space.
  const thumbSlot = a.querySelector('.source-thumb-slot');
  if (s.image) {
    const img = document.createElement('img');
    img.className = 'source-thumb';
    img.src = s.image;
    img.alt = '';
    img.loading = 'lazy';
    img.addEventListener('error', () => img.replaceWith(makeEmptyThumb()), { once: true });
    thumbSlot.replaceWith(img);
  } else {
    thumbSlot.replaceWith(makeEmptyThumb());
  }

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
  confirmed: 'High confidence',
  likely: 'Likely',
  possible: 'Possible',
  unknown: 'Not verified',
};

function safeHttpImageUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return null;
  try {
    const u = new URL(rawUrl.trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return u.toString();
  } catch {
    return null;
  }
}

// listEl/sectionEl default to the result view's own elements, so every
// existing call site (just renderSpecs(specifications)) is unaffected —
// the dashboard item view is the only caller that passes its own targets,
// reusing the exact same icon/confidence-chip logic rather than
// duplicating it.
function renderSpecs(specifications, listEl = els.specsList, sectionEl = els.specsSection) {
  listEl.innerHTML = '';
  if (!Array.isArray(specifications) || specifications.length === 0) {
    // No specs at all is a normal, expected case for plenty of products
    // (clothing, books, a single-SKU item) — the whole section disappears,
    // not an empty card with a header and nothing under it.
    sectionEl.hidden = true;
    return;
  }
  specifications.forEach((spec) => {
    const row = document.createElement('div');
    row.className = 'spec-row';
    // Defaults to 'unknown' rather than 'confirmed' if the field is ever
    // missing — understating confidence is the safe direction here, not
    // the other way around.
    const rawConf = typeof spec.confidence === 'string' ? spec.confidence : 'unknown';
    const confidence = SPEC_CONFIDENCE_LABEL[rawConf] ? rawConf : 'unknown';

    const iconEl = document.createElement('span');
    iconEl.className = 'spec-icon';
    iconEl.innerHTML = SPEC_ICONS[specIconKey(spec.label)] || SPEC_ICONS.generic;

    const labelEl = document.createElement('span');
    labelEl.className = 'spec-label';
    labelEl.textContent = String(spec.label || '');

    const valueEl = document.createElement('span');
    valueEl.className = 'spec-value';

    if (isPlaceholderValue(spec.value)) {
      const missingEl = document.createElement('span');
      missingEl.className = 'spec-value-missing';
      missingEl.textContent = 'Not provided';
      valueEl.appendChild(missingEl);
    } else {
      valueEl.appendChild(document.createTextNode(String(spec.value ?? '')));
      const chipEl = document.createElement('span');
      chipEl.className = `spec-chip spec-chip--${confidence}`;
      chipEl.textContent = SPEC_CONFIDENCE_LABEL[confidence] || confidence;
      valueEl.appendChild(chipEl);
    }

    row.appendChild(iconEl);
    row.appendChild(labelEl);
    row.appendChild(valueEl);
    listEl.appendChild(row);
  });
  sectionEl.hidden = false;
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
  const safeListingImage = safeHttpImageUrl(data.product_image);
  els.resultPhoto.onerror = null;
  if (state.photoBase64 && state.photoMimeType) {
    els.resultPhoto.classList.remove('result-photo--listing');
    els.resultPhoto.removeAttribute('referrerpolicy');
    els.resultPhoto.alt = data.product_name || 'Scanned item';
    els.resultPhoto.src = `data:${state.photoMimeType};base64,${state.photoBase64}`;
    els.resultPhoto.hidden = false;
  } else if (safeListingImage) {
    els.resultPhoto.classList.add('result-photo--listing');
    els.resultPhoto.referrerPolicy = 'no-referrer';
    els.resultPhoto.alt = data.product_name || 'Product listing image';
    els.resultPhoto.onerror = () => {
      els.resultPhoto.hidden = true;
      els.resultPhoto.removeAttribute('src');
    };
    els.resultPhoto.src = safeListingImage;
    els.resultPhoto.hidden = false;
  } else {
    els.resultPhoto.classList.remove('result-photo--listing');
    els.resultPhoto.removeAttribute('src');
    els.resultPhoto.hidden = true;
  }

  els.resultProduct.textContent = [data.brand, data.product_name].filter(Boolean).join(' · ') || 'Item';
  if (els.editProductForm && els.editProductBtn && els.editProductInput) {
    els.editProductForm.hidden = true;
    els.editProductBtn.hidden = false;
    els.editProductInput.value = [data.brand, data.product_name].filter(Boolean).join(' ') || '';
  }

  const uncertainIdentification = data.identification_confidence === 'uncertain';
  els.identificationConfidenceNote.textContent = uncertainIdentification
    ? data.identification_confidence_note || "Zilar isn't fully confident this is the exact product/model — specs and pricing below may be based on a close guess rather than a confirmed match."
    : '';
  els.identificationConfidenceNote.hidden = !uncertainIdentification;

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
  const condText = data.condition && data.condition !== 'new' ? ` · ${formatConditionLabel(data.condition)}` : '';
  els.confidenceSourceLine.textContent = `${confidenceLabel} — ${sourceText}${condText}`;
  if (els.shareFeedback) els.shareFeedback.hidden = true;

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
      els.bestPriceAmount.textContent = formatMoney(best.price, best.display_currency || currency);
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
    showInlineError(els.logPriceError, 'Enter what you actually paid first.');
    return;
  }
  clearInlineError(els.logPriceError);

  try {
    await fetch('/api/log-price', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(await getAuthHeader()) },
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
    showInlineError(els.logPriceError, 'Could not save that — try again.');
  }
});

// ---------- Share verdict (visual PNG card + referral link + native share) ----------

function getSharePayloadForResult(result) {
  if (!result) return null;
  const inviteUrl = getReferralInviteUrl();
  const name = [result.brand, result.product_name].filter(Boolean).join(' ') || 'this item';
  const cond = result.condition && result.condition !== 'new' ? ` (${formatConditionLabel(result.condition)})` : '';
  const currency = result.currency || 'USD';
  const lines = [];

  if (result.mode === 'best') {
    const best = Array.isArray(result.sources) && result.sources.length > 0 ? result.sources[0] : null;
    lines.push(`Zilar best price: ${name}${cond}`);
    if (best) {
      lines.push(`Best found: ${formatMoney(best.price, best.display_currency || currency)} at ${best.name}`);
    } else {
      lines.push('No live price listings found yet.');
    }
  } else {
    lines.push(`Zilar price check: ${name}${cond}`);
    const askingText = result.askingPrice != null ? formatMoney(result.askingPrice, currency) : '';
    const verdict = result.verdict_label || DASHBOARD_VERDICT_LABELS[result.verdict] || 'Checked';
    if (result.fair_price_low != null && result.fair_price_high != null) {
      lines.push(
        `Asking: ${askingText} · Fair range: ${formatMoney(result.fair_price_low, currency)}–${formatMoney(
          result.fair_price_high,
          currency
        )} (${verdict})`
      );
    } else if (askingText) {
      lines.push(`Asking: ${askingText} (${verdict})`);
    }
  }
  lines.push(`Check prices free before you buy: ${inviteUrl}`);
  return {
    text: lines.join('\n'),
    inviteUrl,
    filename: `zilar-${String(result.product_name || 'price-check').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'verdict'}.png`,
  };
}

function normalizeSavedScanForShare(scan) {
  if (!scan) return null;
  return {
    brand: scan.brand,
    product_name: scan.product_name,
    condition: scan.condition || 'new',
    mode: scan.mode,
    currency: scan.currency,
    askingPrice: scan.asking_price,
    fair_price_low: scan.fair_price_low,
    fair_price_high: scan.fair_price_high,
    verdict: scan.verdict,
    verdict_label: DASHBOARD_VERDICT_LABELS[scan.verdict] || 'Checked',
    sources: Array.isArray(scan.listings) ? scan.listings : [],
    cheaper_sources: Array.isArray(scan.listings) ? scan.listings : [],
  };
}

async function copyTextSafe(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to legacy copy
    }
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

let shareFeedbackTimer = null;
function showShareFeedback(el, message) {
  if (!el) return;
  el.textContent = message;
  el.hidden = false;
  if (shareFeedbackTimer) clearTimeout(shareFeedbackTimer);
  shareFeedbackTimer = setTimeout(() => {
    el.hidden = true;
  }, 2800);
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function wrapCanvasLines(ctx, text, maxWidth, maxLines = 2) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return ['Price check'];
  const lines = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  const usedWordsCount = lines.join(' ').split(/\s+/).filter(Boolean).length;
  const remaining = words.slice(usedWordsCount).join(' ');
  if (lines.length < maxLines && remaining) {
    let lastLine = remaining;
    while (ctx.measureText(lastLine).width > maxWidth && lastLine.length > 4) {
      lastLine = `${lastLine.slice(0, -4)}…`;
    }
    lines.push(lastLine);
  }
  return lines.slice(0, maxLines);
}

function loadSameOriginLogo() {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = '/logo.png';
  });
}

async function renderVerdictCardBlob(result) {
  const W = 1080;
  const H = 1260;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Background gradient
  const bgGrad = ctx.createLinearGradient(0, 0, W, H);
  bgGrad.addColorStop(0, '#0D0B14');
  bgGrad.addColorStop(1, '#171224');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  // Subtle top glow
  const glow = ctx.createRadialGradient(W * 0.85, 80, 20, W * 0.85, 80, 520);
  glow.addColorStop(0, 'rgba(157, 127, 232, 0.24)');
  glow.addColorStop(1, 'rgba(157, 127, 232, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // Outer card frame
  drawRoundedRect(ctx, 48, 48, W - 96, H - 96, 36);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.03)';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.stroke();

  // Header: Zilar logo + wordmark + condition pill
  const logoImg = await loadSameOriginLogo();
  if (logoImg) {
    ctx.save();
    drawRoundedRect(ctx, 88, 92, 56, 56, 14);
    ctx.clip();
    ctx.drawImage(logoImg, 88, 92, 56, 56);
    ctx.restore();
  }
  ctx.fillStyle = '#F5F3F7';
  ctx.font = '700 34px "Space Grotesk", sans-serif';
  ctx.fillText('Zilar', logoImg ? 162 : 88, 130);

  const condLabel = formatConditionLabel(result.condition || 'new').toUpperCase();
  ctx.font = '600 22px "IBM Plex Sans", sans-serif';
  const condW = ctx.measureText(condLabel).width + 44;
  drawRoundedRect(ctx, W - 88 - condW, 96, condW, 48, 24);
  ctx.fillStyle = 'rgba(157, 127, 232, 0.18)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(157, 127, 232, 0.4)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = '#D9CCF8';
  ctx.fillText(condLabel, W - 88 - condW + 22, 127);

  // Product title
  const fullName = [result.brand, result.product_name].filter(Boolean).join(' · ') || 'Product price check';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 48px "Space Grotesk", sans-serif';
  const titleLines = wrapCanvasLines(ctx, fullName, W - 176, 2);
  let yCursor = 230;
  for (const line of titleLines) {
    ctx.fillText(line, 88, yCursor);
    yCursor += 60;
  }

  const currency = result.currency || 'USD';
  const isBestMode = result.mode === 'best';
  const verdict = result.verdict || 'insufficient_data';
  const palette = {
    good_deal: { bg: 'rgba(34, 197, 94, 0.16)', border: 'rgba(34, 197, 94, 0.48)', fg: '#6EE7B7', pos: 0.12 },
    fair_price: { bg: 'rgba(34, 197, 94, 0.16)', border: 'rgba(34, 197, 94, 0.48)', fg: '#6EE7B7', pos: 0.30 },
    slightly_high: { bg: 'rgba(234, 179, 8, 0.16)', border: 'rgba(234, 179, 8, 0.48)', fg: '#FDE047', pos: 0.62 },
    likely_overpriced: { bg: 'rgba(239, 68, 68, 0.18)', border: 'rgba(239, 68, 68, 0.52)', fg: '#FCA5A5', pos: 0.88 },
    insufficient_data: { bg: 'rgba(168, 159, 179, 0.14)', border: 'rgba(168, 159, 179, 0.35)', fg: '#D4CEDC', pos: 0.50 },
    best: { bg: 'rgba(34, 197, 94, 0.16)', border: 'rgba(34, 197, 94, 0.48)', fg: '#6EE7B7', pos: 0.22 },
  };
  const pal = isBestMode ? palette.best : (palette[verdict] || palette.insufficient_data);

  // Verdict Banner
  const bannerY = Math.max(350, yCursor + 22);
  let headlineVerdict = isBestMode
    ? 'Best live price found'
    : (result.verdict_label || DASHBOARD_VERDICT_LABELS[verdict] || 'Price checked');
  if (!isBestMode && typeof result.percent_diff === 'number' && Math.abs(result.percent_diff) >= 1) {
    const dir = result.percent_diff > 0 ? 'above' : 'below';
    headlineVerdict = `${headlineVerdict} · ${Math.abs(Math.round(result.percent_diff))}% ${dir} fair range`;
  }

  drawRoundedRect(ctx, 88, bannerY, W - 176, 86, 20);
  ctx.fillStyle = pal.bg;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = pal.border;
  ctx.stroke();
  ctx.fillStyle = pal.fg;
  ctx.font = '700 32px "Space Grotesk", sans-serif';
  ctx.fillText(headlineVerdict, 120, bannerY + 54);

  // Price Comparison Box
  const boxY = bannerY + 118;
  const boxH = 220;
  drawRoundedRect(ctx, 88, boxY, W - 176, boxH, 24);
  ctx.fillStyle = '#181422';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.stroke();

  if (isBestMode) {
    const sources = Array.isArray(result.sources) ? result.sources : [];
    const best = sources[0];
    ctx.fillStyle = '#A89FB3';
    ctx.font = '500 24px "IBM Plex Sans", sans-serif';
    ctx.fillText('LOWEST LIVE LISTING FOUND', 128, boxY + 58);
    ctx.fillStyle = '#6EE7B7';
    ctx.font = '700 66px "Space Grotesk", sans-serif';
    ctx.fillText(best ? formatMoney(best.price, best.display_currency || currency) : 'No price found', 128, boxY + 142);
    if (best?.name) {
      ctx.fillStyle = '#E6E1EE';
      ctx.font = '500 26px "IBM Plex Sans", sans-serif';
      ctx.fillText(`Verified at ${best.name}`, 128, boxY + 188);
    }
  } else {
    const midX = W / 2;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
    ctx.beginPath();
    ctx.moveTo(midX, boxY + 34);
    ctx.lineTo(midX, boxY + boxH - 34);
    ctx.stroke();

    ctx.fillStyle = '#A89FB3';
    ctx.font = '500 22px "IBM Plex Sans", sans-serif';
    ctx.fillText('ASKING PRICE', 128, boxY + 58);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 54px "Space Grotesk", sans-serif';
    const askingStr = result.askingPrice != null ? formatMoney(result.askingPrice, currency) : '—';
    ctx.fillText(askingStr, 128, boxY + 142);

    ctx.fillStyle = '#A89FB3';
    ctx.font = '500 22px "IBM Plex Sans", sans-serif';
    ctx.fillText('FAIR MARKET RANGE', midX + 38, boxY + 58);
    ctx.fillStyle = '#6EE7B7';
    ctx.font = '700 42px "Space Grotesk", sans-serif';
    const fairStr =
      result.fair_price_low != null && result.fair_price_high != null
        ? `${formatMoney(result.fair_price_low, currency)} – ${formatMoney(result.fair_price_high, currency)}`
        : 'Insufficient data';
    const fairLines = wrapCanvasLines(ctx, fairStr, (W - 176) / 2 - 64, 2);
    let fy = boxY + 132;
    for (const fl of fairLines) {
      ctx.fillText(fl, midX + 38, fy);
      fy += 50;
    }
  }

  // Green / Yellow / Red meter bar
  const meterY = boxY + boxH + 54;
  const meterX = 88;
  const meterW = W - 176;
  const meterH = 22;

  ctx.save();
  drawRoundedRect(ctx, meterX, meterY, meterW, meterH, 11);
  ctx.clip();
  ctx.fillStyle = '#22C55E';
  ctx.fillRect(meterX, meterY, meterW * 0.45, meterH);
  ctx.fillStyle = '#EAB308';
  ctx.fillRect(meterX + meterW * 0.45, meterY, meterW * 0.30, meterH);
  ctx.fillStyle = '#EF4444';
  ctx.fillRect(meterX + meterW * 0.75, meterY, meterW * 0.25, meterH);
  ctx.restore();

  if (!isBestMode && verdict !== 'insufficient_data') {
    const dotX = meterX + meterW * pal.pos;
    const dotY = meterY + meterH / 2;
    ctx.beginPath();
    ctx.arc(dotX, dotY, 18, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#0D0B14';
    ctx.stroke();
  }

  // Top 2 live store proof rows (no personal info)
  const rawSources = result.mode === 'best' ? result.sources : result.cheaper_sources;
  const previewSources = Array.isArray(rawSources) ? rawSources.slice(0, 2) : [];
  let listY = meterY + 74;
  if (previewSources.length > 0) {
    ctx.fillStyle = '#A89FB3';
    ctx.font = '600 22px "IBM Plex Sans", sans-serif';
    ctx.fillText(isBestMode ? 'LIVE LISTINGS FOUND' : 'CHEAPER LISTINGS FOUND', 88, listY);
    listY += 26;
    for (const s of previewSources) {
      drawRoundedRect(ctx, 88, listY, W - 176, 76, 16);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = '#F5F3F7';
      ctx.font = '600 26px "IBM Plex Sans", sans-serif';
      const storeName = String(s.name || 'Store').slice(0, 32);
      ctx.fillText(storeName, 118, listY + 47);

      const priceLabel = formatMoney(s.price, s.display_currency || currency);
      ctx.fillStyle = '#6EE7B7';
      ctx.font = '700 28px "Space Grotesk", sans-serif';
      const pw = ctx.measureText(priceLabel).width;
      ctx.fillText(priceLabel, W - 118 - pw, listY + 48);
      listY += 92;
    }
  }

  // Footer with referral invite URL
  const footerY = H - 122;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(88, footerY - 38);
  ctx.lineTo(W - 88, footerY - 38);
  ctx.stroke();

  ctx.fillStyle = '#A89FB3';
  ctx.font = '500 23px "IBM Plex Sans", sans-serif';
  ctx.fillText('Checked live across real stores · Try free:', 88, footerY + 8);

  const inviteUrlDisplay = getReferralInviteUrl().replace(/^https?:\/\//i, '');
  ctx.fillStyle = '#C4B5FD';
  ctx.font = '700 24px "Space Grotesk", sans-serif';
  const urlW = ctx.measureText(inviteUrlDisplay).width;
  ctx.fillText(inviteUrlDisplay, W - 88 - urlW, footerY + 8);

  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/png');
  });
}

let activeShareCardState = null;

function closeShareCardModal() {
  if (els.shareCardModalBackdrop) els.shareCardModalBackdrop.hidden = true;
  if (activeShareCardState?.objectUrl) {
    URL.revokeObjectURL(activeShareCardState.objectUrl);
  }
  activeShareCardState = null;
}

async function openShareCardModal(result) {
  const payload = getSharePayloadForResult(result);
  if (!payload || !els.shareCardModalBackdrop) return;

  if (activeShareCardState?.objectUrl) {
    URL.revokeObjectURL(activeShareCardState.objectUrl);
  }
  activeShareCardState = {
    blob: null,
    objectUrl: null,
    payload,
  };

  if (els.shareCardModalFeedback) els.shareCardModalFeedback.hidden = true;
  if (els.shareCardPreviewImg) {
    els.shareCardPreviewImg.hidden = true;
    els.shareCardPreviewImg.removeAttribute('src');
  }
  if (els.shareCardGenerating) els.shareCardGenerating.hidden = false;
  els.shareCardModalBackdrop.hidden = false;

  const blob = await renderVerdictCardBlob(result);
  if (!activeShareCardState || els.shareCardModalBackdrop.hidden) return;
  if (blob) {
    const objectUrl = URL.createObjectURL(blob);
    activeShareCardState.blob = blob;
    activeShareCardState.objectUrl = objectUrl;
    if (els.shareCardPreviewImg) {
      els.shareCardPreviewImg.src = objectUrl;
      els.shareCardPreviewImg.hidden = false;
    }
    if (els.shareCardGenerating) els.shareCardGenerating.hidden = true;
  } else if (els.shareCardGenerating) {
    els.shareCardGenerating.textContent = 'Preview unavailable — use Copy text + link below.';
  }
}

function downloadShareCardBlob() {
  if (!activeShareCardState?.objectUrl) return false;
  const a = document.createElement('a');
  a.href = activeShareCardState.objectUrl;
  a.download = activeShareCardState.payload.filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  return true;
}

async function shareInviteLink(feedbackEl) {
  const inviteUrl = getReferralInviteUrl();
  const shareText = `Check if a price is fair before you buy on Zilar — use my link for +2 bonus checks today: ${inviteUrl}`;
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({
        title: 'Zilar — fair price check',
        text: 'Check real live prices before you buy. Use my invite link for +2 bonus checks today:',
        url: inviteUrl,
      });
      track('referral_shared', { method: 'native' });
      return;
    } catch (err) {
      if (err?.name === 'AbortError') return;
    }
  }
  const copied = await copyTextSafe(shareText);
  if (copied) {
    track('referral_shared', { method: 'copy' });
    showShareFeedback(feedbackEl, 'Invite link copied! Share it to unlock +3 checks when they scan.');
  } else {
    showShareFeedback(feedbackEl, 'Copy the link above and send it to a friend.');
  }
}

if (els.shareVerdictBtn) {
  els.shareVerdictBtn.addEventListener('click', () => {
    openShareCardModal(state.lastResult);
  });
}

if (els.shareCardCloseBtn) {
  els.shareCardCloseBtn.addEventListener('click', closeShareCardModal);
}

if (els.shareCardModalBackdrop) {
  els.shareCardModalBackdrop.addEventListener('click', (e) => {
    if (e.target === els.shareCardModalBackdrop) closeShareCardModal();
  });
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && els.shareCardModalBackdrop && !els.shareCardModalBackdrop.hidden) {
    closeShareCardModal();
  }
});

if (els.shareCardNativeBtn) {
  els.shareCardNativeBtn.addEventListener('click', async () => {
    if (!activeShareCardState) return;
    const { blob, payload } = activeShareCardState;
    if (blob && typeof File !== 'undefined' && typeof navigator.share === 'function') {
      try {
        const file = new File([blob], payload.filename, { type: 'image/png' });
        if (!navigator.canShare || navigator.canShare({ files: [file] })) {
          await navigator.share({
            title: 'Zilar price check',
            text: payload.text,
            url: payload.inviteUrl,
            files: [file],
          });
          track('verdict_shared', { method: 'native_card' });
          return;
        }
      } catch (err) {
        if (err?.name === 'AbortError') return;
      }
    }
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'Zilar price check',
          text: payload.text,
          url: payload.inviteUrl,
        });
        track('verdict_shared', { method: 'native_text' });
        return;
      } catch (err) {
        if (err?.name === 'AbortError') return;
      }
    }
    const downloaded = downloadShareCardBlob();
    const copied = await copyTextSafe(payload.text);
    track('verdict_shared', { method: downloaded ? 'download_copy' : 'copy' });
    showShareFeedback(
      els.shareCardModalFeedback,
      downloaded
        ? 'Saved verdict card image and copied invite text!'
        : copied
          ? 'Copied verdict + invite link!'
          : 'Use Save image or Copy text + link below.'
    );
  });
}

if (els.shareCardDownloadBtn) {
  els.shareCardDownloadBtn.addEventListener('click', () => {
    if (downloadShareCardBlob()) {
      track('verdict_card_downloaded');
      showShareFeedback(els.shareCardModalFeedback, 'Saved verdict card PNG!');
    }
  });
}

if (els.shareCardCopyBtn) {
  els.shareCardCopyBtn.addEventListener('click', async () => {
    if (!activeShareCardState) return;
    const copied = await copyTextSafe(activeShareCardState.payload.text);
    if (copied) {
      track('verdict_shared', { method: 'copy' });
      showShareFeedback(els.shareCardModalFeedback, 'Copied verdict + your invite link!');
    } else {
      showShareFeedback(els.shareCardModalFeedback, 'Could not copy — try selecting manually.');
    }
  });
}

if (els.lockedCopyReferralBtn) {
  els.lockedCopyReferralBtn.addEventListener('click', async () => {
    const copied = await copyTextSafe(getReferralInviteUrl());
    showShareFeedback(
      els.lockedReferralFeedback,
      copied ? 'Invite link copied! +3 checks unlock once your friend scans.' : 'Select and copy your link above.'
    );
  });
}

if (els.lockedShareReferralBtn) {
  els.lockedShareReferralBtn.addEventListener('click', () => {
    shareInviteLink(els.lockedReferralFeedback);
  });
}

if (els.lockedRefreshQuotaBtn) {
  els.lockedRefreshQuotaBtn.addEventListener('click', async () => {
    await refreshScanStatus();
    if (hasScansLeft()) {
      showReferralBanner('Bonus checks unlocked! You can scan again.');
      showView(els.scanView);
    } else {
      showShareFeedback(els.lockedReferralFeedback, 'Still 0 checks left — once a friend finishes a scan, tap refresh.');
    }
  });
}

if (els.settingsCopyReferralBtn) {
  els.settingsCopyReferralBtn.addEventListener('click', async () => {
    const copied = await copyTextSafe(getReferralInviteUrl());
    showShareFeedback(
      els.settingsReferralFeedback,
      copied ? 'Invite link copied!' : 'Select and copy your link above.'
    );
  });
}

if (els.settingsShareReferralBtn) {
  els.settingsShareReferralBtn.addEventListener('click', () => {
    shareInviteLink(els.settingsReferralFeedback);
  });
}

// ---------- Inline product-name correction & re-check ----------

if (els.editProductBtn && els.editProductForm && els.editProductInput && els.cancelEditProductBtn) {
  els.editProductBtn.addEventListener('click', () => {
    els.editProductBtn.hidden = true;
    els.editProductForm.hidden = false;
    els.editProductInput.focus();
    els.editProductInput.select();
  });

  els.cancelEditProductBtn.addEventListener('click', () => {
    els.editProductForm.hidden = true;
    els.editProductBtn.hidden = false;
  });

  els.editProductForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const corrected = els.editProductInput.value.trim();
    if (corrected.length < 2) {
      els.editProductInput.focus();
      return;
    }
    if (!hasScansLeft()) {
      showLockedView();
      return;
    }
    state.pendingMode = state.pendingMode || state.lastResult?.mode || state.selectedIntentMode || 'check';
    state.pendingCurrency = state.pendingCurrency || state.lastResult?.currency || els.currencySelect.value;
    state.identification = {
      product_name: corrected,
      brand: null,
      identification_caveat: null,
      identification_confidence: 'confirmed',
      uncertainty_reason: null,
      identification_confidence_note: null,
      version_candidates: [],
    };
    state.selectedVersion = {
      id: 'v1',
      label: corrected,
      product_name: corrected,
      brand: null,
      search_query: corrected,
      specifications: [],
    };
    await runFinalScan();
  });
}

// ---------- Reset for another scan ----------

els.checkAnotherBtn.addEventListener('click', () => {
  track('check_another_clicked');
  state.photoBase64 = null;
  state.photoMimeType = null;
  state.photoFileSizeBytes = null;
  state.identification = null;
  state.selectedVersion = null;
  state.pendingMode = null;
  state.pendingCondition = state.selectedCondition || 'new';
  state.pendingAskingPrice = null;
  state.pendingCurrency = null;
  state.flowTotal = 0;
  state.flowStep = 0;
  els.scanRetryMessage.hidden = true;
  clearInlineError(els.scanErrorMessage);
  clearInlineError(els.logPriceError);
  if (els.shareFeedback) els.shareFeedback.hidden = true;
  els.photoInput.value = '';
  els.photoPreviewWrap.hidden = true;
  els.textDescWrap.hidden = true;
  els.textDesc.value = '';
  if (els.productLinkWrap) els.productLinkWrap.hidden = true;
  if (els.productUrlInput) els.productUrlInput.value = '';
  syncClearLinkBtn();
  syncInputModeButtons();
  els.askingPrice.value = '';
  els.savePriceBtn.textContent = 'Save';
  els.savePriceBtn.disabled = false;
  els.submitScanBtn.disabled = false;
  els.resultPhoto.hidden = true;
  selectIntent(state.selectedIntentMode || 'check');
  selectCondition(state.selectedCondition || 'new');

  renderScansLeftNote();
  if (hasScansLeft()) {
    showView(els.scanView);
  } else {
    showLockedView();
  }
});

// ---------- Theme toggle (white/light default, black/dark optional, remembered) ----------

function applyTheme(theme) {
  if (theme === 'dark') {
    document.documentElement.setAttribute('data-theme', 'dark');
    els.themeIconMoon.hidden = true;
    els.themeIconSun.hidden = false;
    els.themeToggle.setAttribute('aria-label', 'Switch to light mode');
    if (els.settingsThemeValue) els.settingsThemeValue.textContent = 'Dark';
    if (els.themeColorMeta) els.themeColorMeta.setAttribute('content', '#0A090D');
  } else {
    document.documentElement.removeAttribute('data-theme');
    els.themeIconMoon.hidden = false;
    els.themeIconSun.hidden = true;
    els.themeToggle.setAttribute('aria-label', 'Switch to dark mode');
    if (els.settingsThemeValue) els.settingsThemeValue.textContent = 'Light';
    if (els.themeColorMeta) els.themeColorMeta.setAttribute('content', '#FFFFFF');
  }
}

function initTheme() {
  const saved = localStorage.getItem('zilar_theme');
  applyTheme(saved === 'dark' ? 'dark' : 'light');
}

els.themeToggle.addEventListener('click', () => {
  const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
  const next = isDark ? 'light' : 'dark';
  applyTheme(next);
  localStorage.setItem('zilar_theme', next);
});

// ============================================================
// ACCOUNT + DASHBOARD
// Signing in is entirely optional: scanning works fully without it (see
// scan.js's own comment on why login never gates the core flow). It only
// unlocks the dashboard below, which reads directly from `scans` and
// `crowdsourced_prices` via Supabase Row Level Security
// (supabase-migration-scans-rls.sql & supabase-migration-crowdsourced-prices-rls.sql)
// using the signed-in user's own session — not a separate API route.
// ============================================================

// Public client-side Supabase config. Can either be filled directly here OR
// supplied via Vercel / server environment variables (`SUPABASE_URL` and
// `SUPABASE_ANON_KEY`) returned by GET /api/config (never the service key).
const SUPABASE_URL = 'https://YOUR_PROJECT.supabase.co';
const SUPABASE_ANON_KEY = 'YOUR_ANON_KEY';

let supabaseClient = null;
let cachedDashboardScans = [];
let cachedSubmittedPrices = [];

function createSupabaseClientIfValid(url, anonKey) {
  if (!window.supabase || !url || !anonKey) return null;
  if (url.startsWith('https://YOUR_PROJECT') || anonKey === 'YOUR_ANON_KEY') return null;
  try {
    return window.supabase.createClient(url, anonKey);
  } catch (e) {
    console.warn('Could not initialize Supabase client:', e?.message || e);
    return null;
  }
}

// Reads the CURRENT session fresh on every call, rather than caching a
// token in state — supabase-js auto-refreshes an expiring access token
// internally, and getSession() is what hands back whichever one is
// actually valid right now.
async function getAuthHeader() {
  if (!supabaseClient) return {};
  try {
    const { data } = await supabaseClient.auth.getSession();
    const token = data?.session?.access_token;
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch (e) {
    return {};
  }
}

// ---------- Sign in / sign up / password reset modal & email confirmation page ----------

let authMode = 'login'; // 'login' | 'signup' | 'recovery'
let emailConfirmState = 'pending'; // 'pending' | 'confirmed'
let pendingConfirmationEmail = '';
let resendCooldownTimer = null;

// Capture Supabase redirect params BEFORE createClient() strips the URL hash.
const initialHashParams = new URLSearchParams(
  window.location.hash.startsWith('#') ? window.location.hash.slice(1) : ''
);
const initialQueryParams = new URLSearchParams(window.location.search);
const initialAuthType = initialHashParams.get('type') || initialQueryParams.get('type') || '';
const landedFromEmailConfirmation = initialAuthType === 'signup' || initialAuthType === 'email';

function setPasswordVisibility(visible) {
  if (!els.authPassword) return;
  els.authPassword.type = visible ? 'text' : 'password';
  if (els.authPasswordToggleBtn) {
    els.authPasswordToggleBtn.setAttribute('aria-pressed', String(visible));
    els.authPasswordToggleBtn.setAttribute('aria-label', visible ? 'Hide password' : 'Show password');
  }
  if (els.authEyeIcon) els.authEyeIcon.hidden = visible;
  if (els.authEyeOffIcon) els.authEyeOffIcon.hidden = !visible;
}

function setAuthMode(mode) {
  authMode = mode;
  setPasswordVisibility(false);
  if (els.authEmailGroup) els.authEmailGroup.hidden = mode === 'recovery';
  if (els.authLinks) els.authLinks.hidden = mode === 'recovery';
  if (els.authPasswordHint) els.authPasswordHint.hidden = mode === 'login';

  if (mode === 'signup') {
    els.authModalTitle.textContent = 'Create an account';
    els.authModalSubhead.textContent = 'Save your scan history and see it on any device.';
    if (els.authPasswordLabel) els.authPasswordLabel.textContent = 'Password';
    els.authPassword.setAttribute('autocomplete', 'new-password');
    els.authSubmitBtn.textContent = 'Create account';
    els.authToggleModeBtn.textContent = 'Already have an account? Sign in';
    els.authForgotPasswordBtn.hidden = true;
  } else if (mode === 'recovery') {
    els.authModalTitle.textContent = 'Set a new password';
    els.authModalSubhead.textContent = 'Choose a new password for your Zilar account.';
    if (els.authPasswordLabel) els.authPasswordLabel.textContent = 'New password';
    els.authPassword.setAttribute('autocomplete', 'new-password');
    els.authSubmitBtn.textContent = 'Update password';
  } else {
    els.authModalTitle.textContent = 'Sign in';
    els.authModalSubhead.textContent = 'See your past scans, anywhere.';
    if (els.authPasswordLabel) els.authPasswordLabel.textContent = 'Password';
    els.authPassword.setAttribute('autocomplete', 'current-password');
    els.authSubmitBtn.textContent = 'Sign in';
    els.authToggleModeBtn.textContent = "Don't have an account? Sign up";
    els.authForgotPasswordBtn.hidden = false;
  }
  clearInlineError(els.authError);
  els.authSuccessMessage.hidden = true;
}

function openAuthModal(mode = 'login') {
  setAuthMode(mode);
  if (mode !== 'recovery') els.authEmail.value = '';
  els.authPassword.value = '';
  els.authModalBackdrop.hidden = false;
  setTimeout(() => {
    if (mode === 'recovery') {
      els.authPassword.focus();
    } else {
      els.authEmail.focus();
    }
  }, 0);
}

function closeAuthModal() {
  setPasswordVisibility(false);
  els.authModalBackdrop.hidden = true;
}

function clearResendCooldown() {
  if (resendCooldownTimer) {
    clearInterval(resendCooldownTimer);
    resendCooldownTimer = null;
  }
}

function startResendCooldown(seconds = 30) {
  clearResendCooldown();
  if (!els.emailConfirmPrimaryBtn) return;
  let remaining = seconds;
  els.emailConfirmPrimaryBtn.disabled = true;
  els.emailConfirmPrimaryBtn.textContent = `Resend in ${remaining}s`;
  resendCooldownTimer = setInterval(() => {
    remaining -= 1;
    if (remaining <= 0) {
      clearResendCooldown();
      if (emailConfirmState === 'pending') {
        els.emailConfirmPrimaryBtn.disabled = false;
        els.emailConfirmPrimaryBtn.textContent = 'Resend confirmation email';
      }
    } else if (emailConfirmState === 'pending') {
      els.emailConfirmPrimaryBtn.textContent = `Resend in ${remaining}s`;
    }
  }, 1000);
}

function showEmailConfirmPending(email) {
  emailConfirmState = 'pending';
  pendingConfirmationEmail = email || '';
  clearResendCooldown();
  closeAuthModal();
  if (els.emailConfirmIcon) els.emailConfirmIcon.classList.remove('email-confirm-icon--confirmed');
  if (els.emailConfirmMailSvg) els.emailConfirmMailSvg.hidden = false;
  if (els.emailConfirmCheckSvg) els.emailConfirmCheckSvg.hidden = true;
  if (els.emailConfirmTitle) els.emailConfirmTitle.textContent = 'Check your email';
  if (els.emailConfirmSubhead) {
    els.emailConfirmSubhead.textContent =
      'We sent a confirmation link to activate your Zilar account. Tap it to verify your email.';
  }
  if (els.emailConfirmAddress) {
    els.emailConfirmAddress.textContent = pendingConfirmationEmail;
    els.emailConfirmAddress.hidden = !pendingConfirmationEmail;
  }
  if (els.emailConfirmHint) {
    els.emailConfirmHint.textContent = "Didn't receive it? Check your spam or promotions folder, or resend below.";
    els.emailConfirmHint.hidden = false;
  }
  if (els.emailConfirmError) clearInlineError(els.emailConfirmError);
  if (els.emailConfirmSuccess) els.emailConfirmSuccess.hidden = true;
  if (els.emailConfirmPrimaryBtn) {
    els.emailConfirmPrimaryBtn.disabled = false;
    els.emailConfirmPrimaryBtn.textContent = 'Resend confirmation email';
  }
  if (els.emailConfirmSecondaryBtn) {
    els.emailConfirmSecondaryBtn.textContent = 'Back to sign in';
    els.emailConfirmSecondaryBtn.hidden = false;
  }
  if (els.emailConfirmHomeBtn) els.emailConfirmHomeBtn.hidden = false;
  showView(els.emailConfirmView);
}

function showEmailConfirmed(email) {
  emailConfirmState = 'confirmed';
  clearResendCooldown();
  closeAuthModal();
  if (els.emailConfirmIcon) els.emailConfirmIcon.classList.add('email-confirm-icon--confirmed');
  if (els.emailConfirmMailSvg) els.emailConfirmMailSvg.hidden = true;
  if (els.emailConfirmCheckSvg) els.emailConfirmCheckSvg.hidden = false;
  if (els.emailConfirmTitle) els.emailConfirmTitle.textContent = 'Email confirmed';
  if (els.emailConfirmSubhead) {
    els.emailConfirmSubhead.textContent =
      'Your Zilar account is ready. Your scan history and submitted prices will sync across devices.';
  }
  if (els.emailConfirmAddress) {
    els.emailConfirmAddress.textContent = email || '';
    els.emailConfirmAddress.hidden = !email;
  }
  if (els.emailConfirmHint) els.emailConfirmHint.hidden = true;
  if (els.emailConfirmError) clearInlineError(els.emailConfirmError);
  if (els.emailConfirmSuccess) els.emailConfirmSuccess.hidden = true;
  if (els.emailConfirmPrimaryBtn) {
    els.emailConfirmPrimaryBtn.disabled = false;
    els.emailConfirmPrimaryBtn.textContent = 'Open my dashboard';
  }
  if (els.emailConfirmSecondaryBtn) {
    els.emailConfirmSecondaryBtn.textContent = 'Start scanning';
    els.emailConfirmSecondaryBtn.hidden = false;
  }
  if (els.emailConfirmHomeBtn) els.emailConfirmHomeBtn.hidden = true;
  showView(els.emailConfirmView);
}

function updateAccountButton(session) {
  if (!supabaseClient) return;
  const signedIn = Boolean(session?.user);

  if (els.workspaceTabs) els.workspaceTabs.hidden = !signedIn;
  if (els.settingsSignedInBlock) els.settingsSignedInBlock.hidden = !signedIn;
  if (els.settingsSignedOutBlock) els.settingsSignedOutBlock.hidden = signedIn;
  if (els.scanHeroMeta) els.scanHeroMeta.hidden = signedIn;
  if (els.scanHeadline) {
    els.scanHeadline.textContent = signedIn ? 'Check a price' : "Know if you're overpaying.";
    els.scanHeadline.classList.toggle('headline--compact', signedIn);
  }

  if (els.accountBtn) {
    // When signed in, navigation lives in the unified workspace tabs below the header.
    els.accountBtn.hidden = signedIn;
    if (!signedIn) {
      els.accountBtn.classList.remove('account-btn--signed-in');
      els.accountBtn.setAttribute('aria-label', 'Sign in');
      els.accountBtn.removeAttribute('title');
      if (els.accountBtnIcon) els.accountBtnIcon.hidden = true;
      if (els.accountBtnLabel) {
        els.accountBtnLabel.textContent = 'Sign in';
      } else {
        els.accountBtn.textContent = 'Sign in';
      }
    }
  }

  if (els.dashboardAccountEmail) {
    els.dashboardAccountEmail.textContent = signedIn ? session.user.email || 'Account' : '';
  }

  syncAdminTabVisibility(session);
}

function applyAdminTabUi(isAdmin) {
  state.isAdmin = Boolean(isAdmin);
  if (els.tabAdminBtn) els.tabAdminBtn.hidden = !state.isAdmin;
  if (els.workspaceTabs) els.workspaceTabs.classList.toggle('workspace-tabs--admin', state.isAdmin);
}

async function syncAdminTabVisibility(session) {
  const token = session?.access_token || null;
  if (!token || !session?.user) {
    state.adminCheckedToken = null;
    state.adminData = null;
    applyAdminTabUi(false);
    return false;
  }
  if (state.adminCheckedToken === token) {
    return state.isAdmin;
  }
  state.adminCheckedToken = token;
  try {
    const res = await fetch('/api/admin?check=1', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      applyAdminTabUi(true);
      if (!state.scanStatus?.unlimited) {
        refreshScanStatus();
      }
      if (normalizeAppPath(window.location.pathname) === '/admin' && els.adminView?.hidden) {
        openAdminTab({ replace: true });
      }
      return true;
    }
  } catch {
    // Ignore transient errors — non-admins stay hidden
  }
  applyAdminTabUi(false);
  return false;
}

// ---------- Dashboard rendering ----------

function formatScanDate(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  } catch (e) {
    return '';
  }
}

// Client-side grouping over whatever the dashboard already fetched —
// there's no separate aggregation query. Fine at personal-history volume;
// would need to move server-side if this table ever backs anything with
// real scale (e.g. the canonical-product pages discussed separately).
function renderLocationBreakdown(scans) {
  const counts = new Map();
  scans.forEach((s) => {
    const key = s.city && s.country ? `${s.city}, ${s.country}` : s.country || 'Unknown location';
    counts.set(key, (counts.get(key) || 0) + 1);
  });
  els.dashboardLocationBreakdown.innerHTML = '';
  [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .forEach(([place, count]) => {
      const chip = document.createElement('span');
      chip.className = 'location-breakdown-chip';
      chip.textContent = `${place} · ${count}`;
      els.dashboardLocationBreakdown.appendChild(chip);
    });
  return counts.size;
}

function renderHistoryList(scans, filterText = '') {
  const query = filterText.trim().toLowerCase();
  const visibleScans = query
    ? scans.filter((s) =>
        [s.product_name, s.brand, s.city, s.country]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(query)
      )
    : scans;

  els.dashboardHistoryList.innerHTML = '';
  if (scans.length === 0) {
    els.dashboardEmptyState.textContent = 'No scans saved yet. Check an item while signed in to see it here.';
    els.dashboardEmptyState.hidden = false;
  } else if (visibleScans.length === 0) {
    els.dashboardEmptyState.textContent = `No saved scans match "${filterText.trim()}".`;
    els.dashboardEmptyState.hidden = false;
  } else {
    els.dashboardEmptyState.hidden = true;
  }

  visibleScans.forEach((scan) => {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'dashboard-history-row';

    const main = document.createElement('span');
    main.className = 'dashboard-history-row-main';

    const product = document.createElement('span');
    product.className = 'dashboard-history-row-product';
    product.textContent = scan.brand ? `${scan.brand} · ${scan.product_name}` : scan.product_name || 'Item';

    const date = document.createElement('span');
    date.className = 'dashboard-history-row-date';
    const place = [scan.city, scan.country].filter(Boolean).join(', ');
    date.textContent = [formatScanDate(scan.created_at), place].filter(Boolean).join(' · ');

    const price = document.createElement('span');
    price.className = 'dashboard-history-row-price';
    if (scan.mode === 'check' && scan.asking_price != null) {
      price.textContent = formatMoney(scan.asking_price, scan.currency);
    } else if (scan.best_price != null) {
      price.textContent = formatMoney(scan.best_price, scan.currency);
    } else {
      price.textContent = 'No price found';
    }

    main.appendChild(product);
    main.appendChild(date);
    row.appendChild(main);
    row.appendChild(price);
    row.addEventListener('click', () => openDashboardItem(scan));
    els.dashboardHistoryList.appendChild(row);
  });
}

function renderSubmittedPrices(rows) {
  if (!els.dashboardSubmittedList || !els.dashboardSubmittedEmptyState) return;
  els.dashboardSubmittedList.innerHTML = '';
  els.dashboardSubmittedEmptyState.textContent = "You haven't submitted any prices paid yet.";
  els.dashboardSubmittedEmptyState.hidden = rows.length > 0;

  rows.forEach((entry) => {
    const row = document.createElement('div');
    row.className = 'dashboard-submitted-row';

    const main = document.createElement('span');
    main.className = 'dashboard-submitted-main';

    const product = document.createElement('span');
    product.className = 'dashboard-submitted-product';
    product.textContent = [entry.brand, entry.product_name].filter(Boolean).join(' · ') || 'Item';

    const meta = document.createElement('span');
    meta.className = 'dashboard-submitted-meta';
    const place = [entry.city, entry.country].filter(Boolean).join(', ');
    meta.textContent = [formatScanDate(entry.created_at), place].filter(Boolean).join(' · ');

    const trailing = document.createElement('span');
    trailing.className = 'dashboard-submitted-trailing';

    const price = document.createElement('span');
    price.className = 'dashboard-submitted-price';
    price.textContent = formatMoney(entry.price_paid, entry.currency);
    trailing.appendChild(price);

    if (entry.flagged) {
      const badge = document.createElement('span');
      badge.className = 'dashboard-submitted-flagged';
      badge.textContent = 'Under review';
      trailing.appendChild(badge);
    }

    const actionsWrap = document.createElement('span');
    actionsWrap.className = 'dashboard-submitted-row-actions';
    actionsWrap.appendChild(trailing);

    if (entry.id != null) {
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'row-delete-btn';
      delBtn.setAttribute('aria-label', `Delete submitted price for ${entry.product_name || 'item'}`);
      delBtn.innerHTML =
        '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6"/></svg>';
      delBtn.addEventListener('click', () => {
        openConfirmModal({
          title: 'Delete submitted price?',
          message: `Remove your logged price of ${formatMoney(entry.price_paid, entry.currency)} for ${
            entry.product_name || 'this item'
          }?`,
          confirmLabel: 'Delete price',
          onConfirm: async () => {
            await runAccountAction({ action: 'delete_submitted_price', entryId: String(entry.id) });
            cachedSubmittedPrices = cachedSubmittedPrices.filter((r) => String(r.id) !== String(entry.id));
            renderSubmittedPrices(cachedSubmittedPrices);
            if (els.dashboardStatSubmitted) els.dashboardStatSubmitted.textContent = String(cachedSubmittedPrices.length);
            track('submitted_price_deleted');
          },
        });
      });
      actionsWrap.appendChild(delBtn);
    }

    main.appendChild(product);
    main.appendChild(meta);
    row.appendChild(main);
    row.appendChild(actionsWrap);
    els.dashboardSubmittedList.appendChild(row);
  });
}

// Mirrors scan.js's own VERDICT_LABELS — display text only, not a decision
// point, so a small duplicated map here is low-risk (same pattern as
// CONFIDENCE_LABEL above already mirroring server-side confidence tiers).
const DASHBOARD_VERDICT_LABELS = {
  good_deal: 'Good deal',
  fair_price: 'Fair price',
  slightly_high: 'Slightly high',
  likely_overpriced: 'Likely overpriced',
  insufficient_data: 'Too little data',
};

function openDashboardItem(scan) {
  state.activeDashboardScan = scan;
  els.dashboardListPanel.hidden = true;
  els.dashboardItemPanel.hidden = false;

  if (els.dashboardItemPhoto) {
    els.dashboardItemPhoto.hidden = true;
    els.dashboardItemPhoto.removeAttribute('src');
    if (scan.photo_path && supabaseClient) {
      const requestedScanId = scan.id;
      supabaseClient.storage
        .from('scan-photos')
        .createSignedUrl(scan.photo_path, 3600)
        .then(({ data, error }) => {
          if (error || !data?.signedUrl) return;
          if (state.activeDashboardScan?.id !== requestedScanId) return;
          els.dashboardItemPhoto.src = data.signedUrl;
          els.dashboardItemPhoto.hidden = false;
        })
        .catch(() => {});
    }
  }

  els.dashboardItemProduct.textContent = scan.brand ? `${scan.brand} · ${scan.product_name}` : scan.product_name;

  const metaParts = [formatScanDate(scan.created_at)];
  if (scan.condition && scan.condition !== 'new') {
    metaParts.push(formatConditionLabel(scan.condition));
  }
  const place = [scan.city, scan.country].filter(Boolean).join(', ');
  if (place) metaParts.push(place);
  if (scan.identification_confidence === 'uncertain') {
    metaParts.push('Zilar was not fully sure about this identification');
  }
  els.dashboardItemMeta.textContent = metaParts.join(' · ');
  if (els.dashboardShareFeedback) els.dashboardShareFeedback.hidden = true;

  if (scan.mode === 'check' && scan.asking_price != null) {
    const verdictLabel = DASHBOARD_VERDICT_LABELS[scan.verdict] || 'Too little data';
    const rangeText =
      scan.fair_price_low != null && scan.fair_price_high != null
        ? ` · Fair range ${formatMoney(scan.fair_price_low, scan.currency)}–${formatMoney(scan.fair_price_high, scan.currency)}`
        : '';
    els.dashboardItemVerdictLine.textContent = `You checked ${formatMoney(scan.asking_price, scan.currency)}${rangeText} · ${verdictLabel}`;
  } else if (scan.best_price != null) {
    els.dashboardItemVerdictLine.textContent = `Best price found: ${formatMoney(scan.best_price, scan.currency)}`;
  } else {
    els.dashboardItemVerdictLine.textContent = 'No price data recorded for this scan.';
  }

  renderSpecs(scan.specifications, els.dashboardItemSpecsList, els.dashboardItemSpecsSection);

  els.dashboardItemListingsList.innerHTML = '';
  const listings = Array.isArray(scan.listings) ? scan.listings : [];
  if (listings.length > 0) {
    listings.forEach((s, i) => {
      const isSolo = i === listings.length - 1 && listings.length % 2 === 1;
      els.dashboardItemListingsList.appendChild(renderSourceRow(s, scan.currency, isSolo));
    });
    els.dashboardItemListingsSection.hidden = false;
  } else {
    els.dashboardItemListingsSection.hidden = true;
  }
}

async function loadDashboardData() {
  if (!supabaseClient) return;
  els.dashboardHistoryList.innerHTML = '';
  els.dashboardLocationBreakdown.innerHTML = '';
  els.dashboardEmptyState.hidden = true;
  if (els.dashboardSubmittedList) els.dashboardSubmittedList.innerHTML = '';
  if (els.dashboardSubmittedEmptyState) els.dashboardSubmittedEmptyState.hidden = true;
  if (els.dashboardSearchInput) {
    els.dashboardSearchInput.value = '';
    els.dashboardSearchInput.hidden = true;
  }
  if (els.dashboardLoading) els.dashboardLoading.hidden = false;
  if (els.submittedLoading) els.submittedLoading.hidden = false;
  if (els.dashboardStatScans) els.dashboardStatScans.textContent = '—';
  if (els.dashboardStatSubmitted) els.dashboardStatSubmitted.textContent = '—';
  if (els.dashboardStatLocations) els.dashboardStatLocations.textContent = '—';

  let sessionUserId = null;
  try {
    const { data: sessionData } = await supabaseClient.auth.getSession();
    const user = sessionData?.session?.user;
    sessionUserId = user?.id || null;
    if (els.dashboardAccountEmail && user?.email) {
      els.dashboardAccountEmail.textContent = user.email;
    }
  } catch {
    // Keep existing email display
  }

  let scansQuery = supabaseClient
    .from('scans')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(100);
  let submittedQuery = supabaseClient
    .from('crowdsourced_prices')
    .select('id, product_name, brand, price_paid, currency, city, country, flagged, created_at')
    .order('created_at', { ascending: false })
    .limit(100);

  if (sessionUserId) {
    scansQuery = scansQuery.eq('user_id', sessionUserId);
    submittedQuery = submittedQuery.eq('user_id', sessionUserId);
  }

  // Run independently so a missing policy on one table never hides the other.
  const [scansResult, submittedResult] = await Promise.allSettled([scansQuery, submittedQuery]);

  if (els.dashboardLoading) els.dashboardLoading.hidden = true;
  if (els.submittedLoading) els.submittedLoading.hidden = true;

  if (scansResult.status === 'fulfilled' && !scansResult.value.error) {
    cachedDashboardScans = scansResult.value.data || [];
    const locationCount = renderLocationBreakdown(cachedDashboardScans);
    renderHistoryList(cachedDashboardScans);
    if (els.dashboardSearchInput) els.dashboardSearchInput.hidden = cachedDashboardScans.length < 2;
    if (els.dashboardStatScans) els.dashboardStatScans.textContent = String(cachedDashboardScans.length);
    if (els.dashboardStatLocations) els.dashboardStatLocations.textContent = String(locationCount);
  } else {
    if (scansResult.status === 'fulfilled' && scansResult.value.error) {
      console.warn('scans read error:', scansResult.value.error.message);
    }
    cachedDashboardScans = [];
    if (els.dashboardStatScans) els.dashboardStatScans.textContent = '0';
    if (els.dashboardStatLocations) els.dashboardStatLocations.textContent = '0';
    els.dashboardEmptyState.textContent = 'Could not load your scan history. Try again later.';
    els.dashboardEmptyState.hidden = false;
  }

  if (els.dashboardSubmittedEmptyState && els.dashboardSubmittedList) {
    if (submittedResult.status === 'fulfilled' && !submittedResult.value.error) {
      cachedSubmittedPrices = submittedResult.value.data || [];
      renderSubmittedPrices(cachedSubmittedPrices);
      if (els.dashboardStatSubmitted) els.dashboardStatSubmitted.textContent = String(cachedSubmittedPrices.length);
    } else {
      if (submittedResult.status === 'fulfilled' && submittedResult.value.error) {
        console.warn('crowdsourced_prices read error:', submittedResult.value.error.message);
      }
      cachedSubmittedPrices = [];
      if (els.dashboardStatSubmitted) els.dashboardStatSubmitted.textContent = '0';
      els.dashboardSubmittedEmptyState.textContent = 'Could not load your submitted prices. Try again later.';
      els.dashboardSubmittedEmptyState.hidden = false;
    }
  }
}

async function openDashboard(navOptions = {}) {
  if (!supabaseClient) return;
  showView(els.historyView, navOptions);
  els.dashboardListPanel.hidden = false;
  els.dashboardItemPanel.hidden = true;
  await loadDashboardData();
}

async function openSubmittedTab(navOptions = {}) {
  if (!supabaseClient) return;
  showView(els.submittedView, navOptions);
  await loadDashboardData();
}

function openSettingsTab(navOptions = {}) {
  showView(els.settingsView, navOptions);
}

async function runAdminAction(payload) {
  const authHeader = await getAuthHeader();
  if (!authHeader.Authorization) {
    throw new Error('Please sign in again.');
  }
  const res = await fetch('/api/admin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeader },
    body: JSON.stringify(payload),
  });
  const data = await safeParseJsonResponse(res);
  if (!res.ok) {
    throw new Error(data.error || 'Admin action failed.');
  }
  return data;
}

const ADMIN_SEARCH_PLACEHOLDERS = {
  users: 'Search users by email…',
  prices: 'Search submitted prices…',
  cache: 'Search cached queries…',
  scans: 'Search recent scans…',
  products: 'Search canonical products…',
};

function renderAdminSection() {
  if (!els.adminList || !els.adminEmptyState) return;
  const data = state.adminData;
  els.adminList.innerHTML = '';
  els.adminEmptyState.hidden = true;

  if (els.adminClearExpiredBtn) {
    els.adminClearExpiredBtn.hidden = state.adminSection !== 'cache';
  }
  if (els.adminFlaggedOnlyBtn) {
    els.adminFlaggedOnlyBtn.hidden = state.adminSection !== 'prices';
    els.adminFlaggedOnlyBtn.classList.toggle('admin-toggle--active', state.adminFlaggedOnly);
    els.adminFlaggedOnlyBtn.setAttribute('aria-pressed', String(state.adminFlaggedOnly));
  }
  if (els.adminSearchInput) {
    els.adminSearchInput.placeholder = ADMIN_SEARCH_PLACEHOLDERS[state.adminSection] || 'Search records…';
  }
  if (!data) {
    if (els.adminPager) els.adminPager.hidden = true;
    return;
  }

  const makeRow = (titleText, metaText, pills = [], buttons = []) => {
    const row = document.createElement('div');
    row.className = 'admin-row';
    const main = document.createElement('div');
    main.className = 'admin-row-main';
    const title = document.createElement('div');
    title.className = 'admin-row-title';
    title.textContent = titleText;
    const meta = document.createElement('div');
    meta.className = 'admin-row-meta';
    meta.textContent = metaText;
    main.appendChild(title);
    main.appendChild(meta);

    const actions = document.createElement('div');
    actions.className = 'admin-row-actions';
    pills.forEach(({ text, tone }) => {
      const p = document.createElement('span');
      p.className = `admin-pill${tone ? ` admin-pill--${tone}` : ''}`;
      p.textContent = text;
      actions.appendChild(p);
    });
    buttons.forEach(({ label, danger, href, onClick }) => {
      if (href) {
        const a = document.createElement('a');
        a.className = 'admin-mini-btn';
        a.href = href;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.textContent = label;
        actions.appendChild(a);
      } else {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `admin-mini-btn${danger ? ' admin-mini-btn--danger' : ''}`;
        b.textContent = label;
        b.addEventListener('click', onClick);
        actions.appendChild(b);
      }
    });

    row.appendChild(main);
    row.appendChild(actions);
    return row;
  };

  const rows = Array.isArray(data.items) ? data.items : [];

  if (state.adminSection === 'users') {
    rows.forEach((u) => {
      const joined = u.createdAt ? `Joined ${formatScanDate(u.createdAt)}` : 'Joined date unknown';
      const lastSeen = u.lastSignInAt ? `Last active ${formatScanDate(u.lastSignInAt)}` : 'Never signed in';
      const activity = `${u.scanCount || 0} scans · ${u.priceCount || 0} prices`;
      const pills = [];
      if (u.isSelf) pills.push({ text: 'You', tone: 'live' });
      if (u.isAdmin) pills.push({ text: 'Admin', tone: 'live' });
      pills.push(u.confirmed ? { text: 'Verified', tone: 'live' } : { text: 'Unverified', tone: 'flagged' });

      const buttons = [];
      if (!u.isSelf && !u.isAdmin) {
        buttons.push({
          label: 'Delete',
          danger: true,
          onClick: () => {
            openConfirmModal({
              title: 'Delete user account?',
              message: `Permanently delete ${u.email} and all of their saved scans, photos, and submitted prices?`,
              confirmLabel: 'Delete user',
              onConfirm: async () => {
                await runAdminAction({ action: 'delete_user', userId: String(u.id) });
                await loadAdminData();
              },
            });
          },
        });
      }
      els.adminList.appendChild(makeRow(u.email || 'Unknown user', `${joined} · ${lastSeen} · ${activity}`, pills, buttons));
    });
  } else if (state.adminSection === 'prices') {
    rows.forEach((r) => {
      const place = [r.city, r.country].filter(Boolean).join(', ') || 'Unknown location';
      const metaParts = [formatMoney(r.price_paid, r.currency || 'USD'), place, formatScanDate(r.created_at)];
      if (r.flag_reason) metaParts.push(r.flag_reason);
      const pills = r.flagged ? [{ text: 'Flagged', tone: 'flagged' }] : [{ text: 'Clean', tone: 'live' }];
      const buttons = [
        {
          label: r.flagged ? 'Approve' : 'Flag',
          onClick: async () => {
            clearInlineError(els.adminError);
            try {
              await runAdminAction({ action: 'set_price_flag', entryId: String(r.id), flagged: !r.flagged });
              await loadAdminData();
            } catch (err) {
              showInlineError(els.adminError, err.message);
            }
          },
        },
        {
          label: 'Delete',
          danger: true,
          onClick: () => {
            openConfirmModal({
              title: 'Delete price entry?',
              message: `Permanently delete ${formatMoney(r.price_paid, r.currency || 'USD')} for "${r.product_name || 'item'}"?`,
              confirmLabel: 'Delete',
              onConfirm: async () => {
                await runAdminAction({ action: 'delete_submitted_price', entryId: String(r.id) });
                await loadAdminData();
              },
            });
          },
        },
      ];
      els.adminList.appendChild(makeRow(r.product_name || 'Unknown product', metaParts.join(' · '), pills, buttons));
    });
  } else if (state.adminSection === 'cache') {
    rows.forEach((r) => {
      const meta = `${r.mode || 'check'} · ${r.condition || 'new'} · ${r.currency || 'USD'} · ${r.hit_count || 0} hits · ${formatScanDate(r.fetched_at)}`;
      const pills = [r.expired ? { text: 'Expired', tone: 'expired' } : { text: 'Active', tone: 'live' }];
      const buttons = [
        {
          label: 'Purge',
          danger: true,
          onClick: () => {
            openConfirmModal({
              title: 'Purge cached entry?',
              message: `Delete cached scan for "${r.search_query}" so the next scan fetches fresh prices?`,
              confirmLabel: 'Purge',
              onConfirm: async () => {
                await runAdminAction({ action: 'delete_cache_entry', cacheId: String(r.id) });
                await loadAdminData();
              },
            });
          },
        },
      ];
      els.adminList.appendChild(makeRow(r.search_query || 'Cached query', meta, pills, buttons));
    });
  } else if (state.adminSection === 'scans') {
    rows.forEach((r) => {
      const place = [r.city, r.country].filter(Boolean).join(', ') || 'Unknown location';
      const priceLabel =
        r.mode === 'check' && r.asking_price != null
          ? `Asked ${formatMoney(r.asking_price, r.currency || 'USD')}`
          : r.best_price != null
          ? `Best ${formatMoney(r.best_price, r.currency || 'USD')}`
          : 'No price';
      const meta = `${priceLabel} · ${r.condition || 'new'} · ${place} · ${formatScanDate(r.created_at)}`;
      const verdictLabel = DASHBOARD_VERDICT_LABELS[r.verdict] || 'Checked';
      const buttons = [
        {
          label: 'Delete',
          danger: true,
          onClick: () => {
            openConfirmModal({
              title: 'Delete user scan?',
              message: `Remove "${r.product_name || 'this scan'}" and any stored photo from scans?`,
              confirmLabel: 'Delete',
              onConfirm: async () => {
                await runAdminAction({ action: 'delete_scan', scanId: String(r.id) });
                await loadAdminData();
              },
            });
          },
        },
      ];
      els.adminList.appendChild(makeRow(r.product_name || 'Scanned item', meta, [{ text: verdictLabel }], buttons));
    });
  } else if (state.adminSection === 'products') {
    rows.forEach((r) => {
      const meta = `${r.brand ? `${r.brand} · ` : ''}${r.canonical_slug} · Updated ${formatScanDate(r.updated_at)}`;
      const pills = [{ text: `${r.scan_count || 0} scans`, tone: 'live' }];
      const buttons = r.canonical_slug ? [{ label: 'Open guide', href: `/price/${encodeURIComponent(r.canonical_slug)}` }] : [];
      els.adminList.appendChild(makeRow(r.canonical_name || 'Product', meta, pills, buttons));
    });
  }

  if (rows.length === 0) {
    els.adminEmptyState.hidden = false;
  }

  if (els.adminPager && els.adminPageInfo && els.adminPrevPageBtn && els.adminNextPageBtn) {
    const page = data.page || 1;
    const totalPages = data.totalPages || 1;
    const totalItems = data.totalItems || 0;
    els.adminPager.hidden = totalItems === 0;
    els.adminPageInfo.textContent = `Page ${page} of ${totalPages} (${totalItems} total)`;
    els.adminPrevPageBtn.disabled = page <= 1;
    els.adminNextPageBtn.disabled = page >= totalPages;
  }
}

async function loadAdminData() {
  if (!supabaseClient) return;
  const authHeader = await getAuthHeader();
  if (!authHeader.Authorization) return;

  if (els.adminError) clearInlineError(els.adminError);
  if (els.adminLoading) els.adminLoading.hidden = false;
  if (els.adminEmptyState) els.adminEmptyState.hidden = true;

  try {
    const params = new URLSearchParams({
      section: state.adminSection,
      page: String(state.adminPage || 1),
      limit: '20',
    });
    const q = (els.adminSearchInput?.value || '').trim();
    if (q) params.set('q', q);
    if (state.adminSection === 'prices' && state.adminFlaggedOnly) {
      params.set('flaggedOnly', '1');
    }

    const res = await fetch(`/api/admin?${params.toString()}`, { headers: authHeader });
    const data = await safeParseJsonResponse(res);
    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        applyAdminTabUi(false);
        showView(hasScansLeft() ? els.scanView : els.lockedView, { replace: true });
        return;
      }
      throw new Error(data.error || 'Could not load admin overview.');
    }

    state.adminData = data;
    state.adminPage = data.page || 1;
    applyAdminTabUi(true);
    if (els.adminEmailBadge && data.email) {
      els.adminEmailBadge.textContent = `Signed in as admin (${data.email})`;
    }
    const s = data.stats || {};
    if (els.adminStatUsers) els.adminStatUsers.textContent = String(s.totalUsers ?? 0);
    if (els.adminStatScans) els.adminStatScans.textContent = String(s.totalScans ?? 0);
    if (els.adminStatCache) els.adminStatCache.textContent = String(s.cacheEntriesCount ?? 0);
    if (els.adminStatFlagged) els.adminStatFlagged.textContent = String(s.flaggedPricesCount ?? 0);
    renderAdminSection();
  } catch (err) {
    if (els.adminError) showInlineError(els.adminError, err?.message || 'Could not load admin overview.');
  } finally {
    if (els.adminLoading) els.adminLoading.hidden = true;
  }
}

async function openAdminTab(navOptions = {}) {
  if (!supabaseClient) return;
  showView(els.adminView, navOptions);
  await loadAdminData();
}

async function routeToCurrentPath({ replace = false } = {}) {
  const path = normalizeAppPath(window.location.pathname);

  if (path === '/settings') {
    openSettingsTab({ replace });
    return;
  }

  if (path === '/admin') {
    if (!supabaseClient) {
      showView(hasScansLeft() ? els.scanView : els.lockedView, { replace: true });
      return;
    }
    const { data } = await supabaseClient.auth.getSession();
    if (!data?.session?.user) {
      showView(hasScansLeft() ? els.scanView : els.lockedView, { replace: true });
      openAuthModal('login');
      return;
    }
    const allowed = await syncAdminTabVisibility(data.session);
    if (allowed) {
      await openAdminTab({ replace });
    } else {
      showView(hasScansLeft() ? els.scanView : els.lockedView, { replace: true });
    }
    return;
  }

  if (path === '/history' || path === '/prices') {
    if (!supabaseClient) {
      showView(hasScansLeft() ? els.scanView : els.lockedView, { replace: true });
      return;
    }
    const { data } = await supabaseClient.auth.getSession();
    if (data?.session?.user) {
      if (path === '/history') await openDashboard({ replace });
      else await openSubmittedTab({ replace });
      return;
    }
    showView(hasScansLeft() ? els.scanView : els.lockedView, { replace: true });
    openAuthModal('login');
    return;
  }

  if (path === '/confirm-email' && !landedFromEmailConfirmation && els.emailConfirmView && !els.emailConfirmView.hidden) {
    return;
  }

  showView(hasScansLeft() ? els.scanView : els.lockedView, { replace });
}

// ---------- In-page confirmation modal & account action helper ----------

let activeConfirmCallback = null;

function closeConfirmModal() {
  activeConfirmCallback = null;
  if (els.confirmModalBackdrop) els.confirmModalBackdrop.hidden = true;
  if (els.confirmModalError) clearInlineError(els.confirmModalError);
  if (els.confirmProceedBtn) {
    els.confirmProceedBtn.disabled = false;
    els.confirmProceedBtn.textContent = 'Delete';
  }
}

function openConfirmModal({ title, message, confirmLabel = 'Delete', onConfirm }) {
  if (!els.confirmModalBackdrop) return;
  activeConfirmCallback = onConfirm;
  if (els.confirmModalTitle) els.confirmModalTitle.textContent = title || 'Are you sure?';
  if (els.confirmModalMessage) els.confirmModalMessage.textContent = message || '';
  if (els.confirmProceedBtn) {
    els.confirmProceedBtn.disabled = false;
    els.confirmProceedBtn.textContent = confirmLabel;
  }
  if (els.confirmModalError) clearInlineError(els.confirmModalError);
  els.confirmModalBackdrop.hidden = false;
}

async function runAccountAction(payload) {
  const authHeader = await getAuthHeader();
  if (!authHeader.Authorization) {
    throw new Error('Please sign in again to continue.');
  }
  const res = await fetch('/api/account-action', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeader },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Could not complete this action.');
  }
  return data;
}

if (els.confirmCancelBtn) {
  els.confirmCancelBtn.addEventListener('click', closeConfirmModal);
}
if (els.confirmModalBackdrop) {
  els.confirmModalBackdrop.addEventListener('click', (e) => {
    if (e.target === els.confirmModalBackdrop) closeConfirmModal();
  });
}
if (els.confirmProceedBtn) {
  els.confirmProceedBtn.addEventListener('click', async () => {
    if (!activeConfirmCallback) return;
    if (els.confirmModalError) clearInlineError(els.confirmModalError);
    els.confirmProceedBtn.disabled = true;
    const origText = els.confirmProceedBtn.textContent;
    els.confirmProceedBtn.textContent = 'Deleting…';
    try {
      await activeConfirmCallback();
      closeConfirmModal();
    } catch (err) {
      els.confirmProceedBtn.disabled = false;
      els.confirmProceedBtn.textContent = origText;
      if (els.confirmModalError) {
        showInlineError(els.confirmModalError, err?.message || 'Could not complete this action.');
      }
    }
  });
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (els.confirmModalBackdrop && !els.confirmModalBackdrop.hidden) closeConfirmModal();
    if (els.iosInstallModalBackdrop && !els.iosInstallModalBackdrop.hidden) els.iosInstallModalBackdrop.hidden = true;
  }
});

// ---------- Wiring ----------

function wireAccountAndDashboard() {
  if (!supabaseClient) return;

  els.accountBtn.addEventListener('click', async () => {
    const { data } = await supabaseClient.auth.getSession();
    if (data?.session?.user) {
      openDashboard();
    } else {
      openAuthModal('login');
    }
  });

  els.authCancelBtn.addEventListener('click', closeAuthModal);
  els.authModalBackdrop.addEventListener('click', (e) => {
    if (e.target === els.authModalBackdrop) closeAuthModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !els.authModalBackdrop.hidden) closeAuthModal();
  });

  els.authToggleModeBtn.addEventListener('click', () => setAuthMode(authMode === 'login' ? 'signup' : 'login'));

  if (els.authPasswordToggleBtn) {
    els.authPasswordToggleBtn.addEventListener('click', () => {
      setPasswordVisibility(els.authPassword.type === 'password');
    });
  }

  if (els.emailConfirmPrimaryBtn) {
    els.emailConfirmPrimaryBtn.addEventListener('click', async () => {
      if (emailConfirmState === 'confirmed') {
        openDashboard();
        return;
      }
      if (!pendingConfirmationEmail) {
        showInlineError(els.emailConfirmError, 'Go back to sign up and enter your email first.');
        return;
      }
      clearInlineError(els.emailConfirmError);
      els.emailConfirmSuccess.hidden = true;
      els.emailConfirmPrimaryBtn.disabled = true;
      try {
        const { error } = await supabaseClient.auth.resend({
          type: 'signup',
          email: pendingConfirmationEmail,
          options: { emailRedirectTo: window.location.origin },
        });
        if (error) throw error;
        els.emailConfirmSuccess.textContent = 'Confirmation email sent again. Check your inbox.';
        els.emailConfirmSuccess.hidden = false;
        startResendCooldown(30);
      } catch (err) {
        els.emailConfirmPrimaryBtn.disabled = false;
        showInlineError(els.emailConfirmError, err.message || 'Could not resend confirmation email.');
      }
    });
  }

  if (els.emailConfirmSecondaryBtn) {
    els.emailConfirmSecondaryBtn.addEventListener('click', () => {
      clearResendCooldown();
      if (emailConfirmState === 'confirmed') {
        showView(hasScansLeft() ? els.scanView : els.lockedView);
      } else {
        showView(hasScansLeft() ? els.scanView : els.lockedView);
        openAuthModal('login');
      }
    });
  }

  if (els.emailConfirmHomeBtn) {
    els.emailConfirmHomeBtn.addEventListener('click', () => {
      clearResendCooldown();
      showView(hasScansLeft() ? els.scanView : els.lockedView);
    });
  }

  els.authForgotPasswordBtn.addEventListener('click', async () => {
    const email = els.authEmail.value.trim();
    if (!email) {
      showInlineError(els.authError, 'Enter your email first, then tap "Forgot password?"');
      return;
    }
    clearInlineError(els.authError);
    try {
      const { error } = await supabaseClient.auth.resetPasswordForEmail(email, {
        redirectTo: window.location.origin,
      });
      if (error) throw error;
      els.authSuccessMessage.textContent = 'Check your email for a password reset link.';
      els.authSuccessMessage.hidden = false;
    } catch (e) {
      showInlineError(els.authError, e.message || 'Could not send reset email.');
    }
  });

  const handleAuthSubmit = async (e) => {
    e.preventDefault();
    const email = els.authEmail.value.trim();
    const password = els.authPassword.value;

    if (authMode === 'recovery') {
      if (!password || password.length < 6) {
        showInlineError(els.authError, 'Choose a password of at least 6 characters.');
        return;
      }
      clearInlineError(els.authError);
      els.authSubmitBtn.disabled = true;
      try {
        const { error } = await supabaseClient.auth.updateUser({ password });
        if (error) throw error;
        track('password_updated');
        closeAuthModal();
        openDashboard();
      } catch (err) {
        showInlineError(els.authError, err.message || 'Could not update password.');
      } finally {
        els.authSubmitBtn.disabled = false;
      }
      return;
    }

    if (!email || !password) {
      showInlineError(els.authError, 'Enter both email and password.');
      return;
    }
    if (authMode === 'signup' && password.length < 6) {
      showInlineError(els.authError, 'Choose a password of at least 6 characters.');
      return;
    }
    clearInlineError(els.authError);
    els.authSubmitBtn.disabled = true;

    try {
      if (authMode === 'signup') {
        const { data, error } = await supabaseClient.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: window.location.origin },
        });
        if (error) throw error;
        if (data.session) {
          // Email confirmation is off for this project — signed in immediately.
          track('account_created');
          await refreshScanStatus();
          closeAuthModal();
          openDashboard();
        } else {
          // Email confirmation is on — take the user to the dedicated confirmation page.
          track('account_created_pending_confirmation');
          showEmailConfirmPending(email);
        }
      } else {
        const { error } = await supabaseClient.auth.signInWithPassword({ email, password });
        if (error) throw error;
        track('signed_in');
        await refreshScanStatus();
        closeAuthModal();
        openDashboard();
      }
    } catch (err) {
      showInlineError(els.authError, err.message || 'Something went wrong.');
    } finally {
      els.authSubmitBtn.disabled = false;
    }
  };

  if (els.authForm) {
    els.authForm.addEventListener('submit', handleAuthSubmit);
  } else {
    els.authSubmitBtn.addEventListener('click', handleAuthSubmit);
  }

  if (els.tabScannerBtn) {
    els.tabScannerBtn.addEventListener('click', async () => {
      await refreshScanStatus();
      showView(hasScansLeft() ? els.scanView : els.lockedView);
    });
  }
  if (els.tabHistoryBtn) {
    els.tabHistoryBtn.addEventListener('click', () => openDashboard());
  }
  if (els.tabSubmittedBtn) {
    els.tabSubmittedBtn.addEventListener('click', () => openSubmittedTab());
  }
  if (els.tabSettingsBtn) {
    els.tabSettingsBtn.addEventListener('click', () => openSettingsTab());
  }
  if (els.tabAdminBtn) {
    els.tabAdminBtn.addEventListener('click', () => openAdminTab());
  }
  if (els.adminRefreshBtn) {
    els.adminRefreshBtn.addEventListener('click', () => loadAdminData());
  }
  let adminSearchTimer = null;
  if (els.adminSearchInput) {
    els.adminSearchInput.addEventListener('input', () => {
      clearTimeout(adminSearchTimer);
      adminSearchTimer = setTimeout(() => {
        state.adminPage = 1;
        loadAdminData();
      }, 280);
    });
  }
  if (els.adminFlaggedOnlyBtn) {
    els.adminFlaggedOnlyBtn.addEventListener('click', () => {
      state.adminFlaggedOnly = !state.adminFlaggedOnly;
      state.adminPage = 1;
      loadAdminData();
    });
  }
  if (els.adminSubtabs) {
    els.adminSubtabs.addEventListener('click', (e) => {
      const btn = e.target.closest('.admin-subtab');
      if (!btn || !btn.dataset.section) return;
      state.adminSection = btn.dataset.section;
      state.adminPage = 1;
      if (els.adminSearchInput) els.adminSearchInput.value = '';
      els.adminSubtabs.querySelectorAll('.admin-subtab').forEach((b) => {
        const active = b === btn;
        b.classList.toggle('admin-subtab--active', active);
        b.setAttribute('aria-selected', String(active));
      });
      loadAdminData();
    });
  }
  if (els.adminPrevPageBtn) {
    els.adminPrevPageBtn.addEventListener('click', () => {
      if ((state.adminPage || 1) > 1) {
        state.adminPage -= 1;
        loadAdminData();
      }
    });
  }
  if (els.adminNextPageBtn) {
    els.adminNextPageBtn.addEventListener('click', () => {
      const maxPages = state.adminData?.totalPages || 1;
      if ((state.adminPage || 1) < maxPages) {
        state.adminPage += 1;
        loadAdminData();
      }
    });
  }
  if (els.adminClearExpiredBtn) {
    els.adminClearExpiredBtn.addEventListener('click', () => {
      openConfirmModal({
        title: 'Clear expired cache?',
        message: 'Remove all expired market price cache entries from the database?',
        confirmLabel: 'Clear cache',
        onConfirm: async () => {
          await runAdminAction({ action: 'clear_expired_cache' });
          await loadAdminData();
        },
      });
    });
  }

  if (els.settingsSignInBtn) {
    els.settingsSignInBtn.addEventListener('click', () => openAuthModal('login'));
  }
  if (els.settingsSignUpBtn) {
    els.settingsSignUpBtn.addEventListener('click', () => openAuthModal('signup'));
  }
  if (els.settingsChangePasswordBtn) {
    els.settingsChangePasswordBtn.addEventListener('click', () => openAuthModal('recovery'));
  }
  if (els.settingsLocationBtn) {
    els.settingsLocationBtn.addEventListener('click', () => els.locationChip.click());
  }
  if (els.settingsThemeBtn) {
    els.settingsThemeBtn.addEventListener('click', () => els.themeToggle.click());
  }

  els.signOutBtn.addEventListener('click', async () => {
    await supabaseClient.auth.signOut();
    cachedDashboardScans = [];
    cachedSubmittedPrices = [];
    track('signed_out');
    await refreshScanStatus();
    showView(hasScansLeft() ? els.scanView : els.lockedView);
  });

  if (els.settingsDeleteAccountBtn) {
    els.settingsDeleteAccountBtn.addEventListener('click', () => {
      openConfirmModal({
        title: 'Delete your account?',
        message:
          'This permanently deletes your Zilar account, all saved scans, private photos, and submitted prices. This cannot be undone.',
        confirmLabel: 'Delete account',
        onConfirm: async () => {
          await runAccountAction({ action: 'delete_account' });
          await supabaseClient.auth.signOut().catch(() => {});
          cachedDashboardScans = [];
          cachedSubmittedPrices = [];
          state.activeDashboardScan = null;
          track('account_deleted');
          await refreshScanStatus();
          showView(hasScansLeft() ? els.scanView : els.lockedView, { replace: true });
        },
      });
    });
  }

  if (els.dashboardSearchInput) {
    els.dashboardSearchInput.addEventListener('input', () => {
      renderHistoryList(cachedDashboardScans, els.dashboardSearchInput.value);
    });
  }

  els.dashboardItemBackBtn.addEventListener('click', () => {
    state.activeDashboardScan = null;
    els.dashboardItemPanel.hidden = true;
    els.dashboardListPanel.hidden = false;
  });

  if (els.dashboardRecheckBtn) {
    els.dashboardRecheckBtn.addEventListener('click', async () => {
      const scan = state.activeDashboardScan;
      if (!scan) return;
      if (!hasScansLeft()) {
        showLockedView();
        return;
      }

      // Skip /api/identify completely and re-run a fresh live /api/scan using
      // the saved product metadata, clearing any unrelated photo in state.
      state.photoBase64 = null;
      state.photoMimeType = null;
      state.photoFileSizeBytes = null;

      const recheckMode =
        scan.mode === 'check' && scan.asking_price != null && Number(scan.asking_price) > 0
          ? 'check'
          : 'best';
      state.pendingMode = recheckMode;
      state.pendingCondition = scan.condition === 'used' || scan.condition === 'refurbished' ? scan.condition : 'new';
      state.pendingAskingPrice = recheckMode === 'check' ? Number(scan.asking_price) : null;
      state.pendingCurrency = scan.currency || els.currencySelect.value || 'USD';

      const baseQuery = [scan.brand, scan.product_name].filter(Boolean).join(' ').trim() || scan.product_name;
      state.identification = {
        product_name: scan.product_name,
        brand: scan.brand || null,
        identification_caveat: null,
        identification_confidence: scan.identification_confidence || 'confirmed',
        uncertainty_reason: scan.uncertainty_reason || null,
        identification_confidence_note: null,
        version_candidates: [],
      };
      state.selectedVersion = {
        id: 'recheck',
        label: scan.product_name,
        product_name: scan.product_name,
        brand: scan.brand || null,
        search_query: baseQuery,
        specifications: Array.isArray(scan.specifications) ? scan.specifications : [],
      };

      track('recheck_from_history', { mode: recheckMode });
      await runFinalScan();
    });
  }

  if (els.dashboardShareBtn) {
    els.dashboardShareBtn.addEventListener('click', () => {
      openShareCardModal(normalizeSavedScanForShare(state.activeDashboardScan));
    });
  }

  if (els.dashboardDeleteScanBtn) {
    els.dashboardDeleteScanBtn.addEventListener('click', () => {
      const scan = state.activeDashboardScan;
      if (!scan || !scan.id) return;
      openConfirmModal({
        title: 'Delete this scan?',
        message: `Remove "${scan.product_name || 'this item'}" and its saved photo from your history?`,
        confirmLabel: 'Delete scan',
        onConfirm: async () => {
          await runAccountAction({ action: 'delete_scan', scanId: String(scan.id) });
          cachedDashboardScans = cachedDashboardScans.filter((s) => String(s.id) !== String(scan.id));
          state.activeDashboardScan = null;
          const locationCount = renderLocationBreakdown(cachedDashboardScans);
          renderHistoryList(cachedDashboardScans, els.dashboardSearchInput?.value || '');
          if (els.dashboardSearchInput) els.dashboardSearchInput.hidden = cachedDashboardScans.length < 2;
          if (els.dashboardStatScans) els.dashboardStatScans.textContent = String(cachedDashboardScans.length);
          if (els.dashboardStatLocations) els.dashboardStatLocations.textContent = String(locationCount);
          els.dashboardItemPanel.hidden = true;
          els.dashboardListPanel.hidden = false;
          track('scan_deleted');
        },
      });
    });
  }

  let confirmationPageShown = false;

  // Fires on login, logout, token-refresh, and password recovery links.
  supabaseClient.auth.onAuthStateChange((event, session) => {
    updateAccountButton(session);
    if (event === 'PASSWORD_RECOVERY') {
      openAuthModal('recovery');
    } else if (
      landedFromEmailConfirmation &&
      !confirmationPageShown &&
      (event === 'SIGNED_IN' || event === 'INITIAL_SESSION') &&
      session?.user
    ) {
      confirmationPageShown = true;
      window.history.replaceState({ path: '/confirm-email' }, '', '/confirm-email');
      showEmailConfirmed(session.user.email);
    }
  });

  supabaseClient.auth.getSession().then(({ data }) => {
    updateAccountButton(data?.session);
    if (data?.session?.user) {
      refreshScanStatus();
      if (landedFromEmailConfirmation && !confirmationPageShown) {
        confirmationPageShown = true;
        window.history.replaceState({ path: '/confirm-email' }, '', '/confirm-email');
        showEmailConfirmed(data.session.user.email);
        return;
      }
    }
    if (!confirmationPageShown) {
      const initialPath = normalizeAppPath(window.location.pathname);
      if (initialPath === '/history' || initialPath === '/prices' || initialPath === '/settings' || initialPath === '/admin') {
        routeToCurrentPath({ replace: true });
      } else if (window.location.hash === '#') {
        window.history.replaceState({ path: '/' }, '', '/' + window.location.search);
      }
    }
  });

  window.addEventListener('popstate', () => {
    routeToCurrentPath({ replace: true });
  });
}

async function initAuth() {
  // Hide immediately until we confirm valid public Supabase config.
  if (els.accountBtn) els.accountBtn.hidden = true;

  let client = createSupabaseClientIfValid(SUPABASE_URL, SUPABASE_ANON_KEY);
  if (!client) {
    try {
      const res = await fetch('/api/config');
      if (res.ok) {
        const cfg = await res.json();
        client = createSupabaseClientIfValid(cfg?.supabaseUrl, cfg?.supabaseAnonKey);
      }
    } catch {
      // Ignore network errors — core scanner still works without accounts.
    }
  }

  if (!client) {
    console.warn(
      'Supabase auth is not configured (set SUPABASE_URL + SUPABASE_ANON_KEY in Vercel env vars or script.js) — hiding the account button.'
    );
    return;
  }

  supabaseClient = client;
  wireAccountAndDashboard();
}

// ---------- PWA: service worker, offline indicator, and in-app install UI ----------

let deferredInstallPrompt = null;

function isStandaloneMode() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true
  );
}

function isIosSafari() {
  const ua = window.navigator.userAgent || '';
  const isIos = /iPad|iPhone|iPod/.test(ua) || (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1);
  const isSafari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
  return isIos && isSafari;
}

function syncInstallUi() {
  const installed = isStandaloneMode();
  if (els.settingsInstallRow) {
    els.settingsInstallRow.hidden = installed;
  }
  if (els.settingsInstallValue && !installed) {
    els.settingsInstallValue.textContent = isIosSafari()
      ? 'Add to Home Screen via Safari'
      : 'Add Zilar to your home screen';
  }
  if (installed && els.installBanner) {
    els.installBanner.hidden = true;
  }
}

async function promptPwaInstall() {
  if (deferredInstallPrompt) {
    deferredInstallPrompt.prompt();
    const choice = await deferredInstallPrompt.userChoice.catch(() => null);
    deferredInstallPrompt = null;
    if (els.installBanner) els.installBanner.hidden = true;
    if (choice?.outcome === 'accepted') {
      track('pwa_install_accepted');
    }
    syncInstallUi();
    return;
  }
  if (isIosSafari() && els.iosInstallModalBackdrop) {
    els.iosInstallModalBackdrop.hidden = false;
    return;
  }
  if (els.settingsInstallValue) {
    els.settingsInstallValue.textContent = 'Open your browser menu and tap "Install app" or "Add to Home Screen".';
  }
}

function initPwa() {
  syncInstallUi();

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    if (!isStandaloneMode() && els.installBanner) {
      const dismissed = sessionStorage.getItem('zilar_install_banner_dismissed') === '1';
      if (!dismissed) els.installBanner.hidden = false;
    }
    syncInstallUi();
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    if (els.installBanner) els.installBanner.hidden = true;
    syncInstallUi();
  });

  if (els.settingsInstallBtn) {
    els.settingsInstallBtn.addEventListener('click', promptPwaInstall);
  }
  if (els.installBannerBtn) {
    els.installBannerBtn.addEventListener('click', promptPwaInstall);
  }
  if (els.installBannerDismissBtn && els.installBanner) {
    els.installBannerDismissBtn.addEventListener('click', () => {
      els.installBanner.hidden = true;
      sessionStorage.setItem('zilar_install_banner_dismissed', '1');
    });
  }
  if (els.iosInstallCloseBtn && els.iosInstallModalBackdrop) {
    els.iosInstallCloseBtn.addEventListener('click', () => {
      els.iosInstallModalBackdrop.hidden = true;
    });
  }
  if (els.iosInstallModalBackdrop) {
    els.iosInstallModalBackdrop.addEventListener('click', (e) => {
      if (e.target === els.iosInstallModalBackdrop) els.iosInstallModalBackdrop.hidden = true;
    });
  }

  const syncOnlineState = () => {
    if (els.offlineBanner) els.offlineBanner.hidden = navigator.onLine;
  };
  window.addEventListener('online', syncOnlineState);
  window.addEventListener('offline', syncOnlineState);
  syncOnlineState();

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch(() => {});
  }
}

function applyDeepLinkPrefill() {
  const params = new URLSearchParams(window.location.search);
  const q = (params.get('q') || '').trim();
  const price = (params.get('price') || '').trim();
  const currency = (params.get('currency') || '').trim().toUpperCase();
  const condition = (params.get('condition') || '').trim().toLowerCase();
  const mode = (params.get('mode') || '').trim().toLowerCase();

  if (!q && !price && !currency && !condition && !mode) return;

  if (mode === 'check' || mode === 'best') {
    selectIntent(mode);
  }
  if (condition === 'new' || condition === 'used' || condition === 'refurbished') {
    selectCondition(condition);
  }
  if (currency && ensureCurrencyOption(currency)) {
    state.hasExplicitCurrencyParam = true;
  }
  if (q) {
    els.textDesc.value = q;
    els.textDescWrap.hidden = false;
    if (els.productLinkWrap) els.productLinkWrap.hidden = true;
    syncInputModeButtons();
  }
  if (price && Number.isFinite(Number(price)) && Number(price) > 0) {
    els.askingPrice.value = price;
  }
}

// ---------- Init ----------

initTheme();
initPwa();
applyDeepLinkPrefill();
detectLocation();
refreshScanStatus().then(() => claimIncomingReferralOnLoad());
initAuth();
