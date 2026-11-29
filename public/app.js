import { EarthGlobe } from '/globe.js';
import { INDIAN_LANGUAGES, getLanguageMeta, getUiText } from '/i18n.js';

const state = {
  cityId: 'delhi',
  customQuery: '',
  airQuality: null,
  diurnal: null,
  baseline: null,
  actions: [],
  selectedIds: new Set(),
  activeTab: 'routine',
  previousInteractionId: null,
  serverGeminiConfigured: false,
  userApiKey: sessionStorage.getItem('clearhearth_gemini_key') || '',
  enableSearch: sessionStorage.getItem('clearhearth_search') !== 'false',
  languageCode: localStorage.getItem('clearhearth_lang') || 'en',
  theme: localStorage.getItem('clearhearth_theme') || 'dark',
  globe: null,
  presets: []
};

const els = {
  earthGlobeCanvas: document.getElementById('earthGlobeCanvas'),
  globePhasePill: document.getElementById('globePhasePill'),
  globeZoomInBtn: document.getElementById('globeZoomInBtn'),
  globeZoomOutBtn: document.getElementById('globeZoomOutBtn'),
  globeResetBtn: document.getElementById('globeResetBtn'),
  globeOrbitQuickBtn: document.getElementById('globeOrbitQuickBtn'),
  heroSearchForm: document.getElementById('heroSearchForm'),
  heroSearchInput: document.getElementById('heroSearchInput'),
  locateBtn: document.getElementById('locateBtn'),
  cityPresetSelect: document.getElementById('cityPresetSelect'),
  languageSelect: document.getElementById('languageSelect'),
  themeToggleBtn: document.getElementById('themeToggleBtn'),
  toggleAssistantBtn: document.getElementById('toggleAssistantBtn'),
  assistantBtnLabel: document.getElementById('assistantBtnLabel'),
  closeAssistantBtn: document.getElementById('closeAssistantBtn'),
  floatingAssistantPanel: document.getElementById('floatingAssistantPanel'),
  assistantEngineLabel: document.getElementById('assistantEngineLabel'),
  assistantTitleHeading: document.getElementById('assistantTitleHeading'),
  promptWindows: document.getElementById('promptWindows'),
  promptPurifier: document.getElementById('promptPurifier'),
  promptKids: document.getElementById('promptKids'),
  promptCooking: document.getElementById('promptCooking'),
  detailsDashboard: document.getElementById('detailsDashboard'),
  globeLocationDetail: document.getElementById('globeLocationDetail'),
  globeCoordsLabel: document.getElementById('globeCoordsLabel'),
  globeDetailTitle: document.getElementById('globeDetailTitle'),
  globeDetailAqiBadge: document.getElementById('globeDetailAqiBadge'),
  globeDetailNote: document.getElementById('globeDetailNote'),
  detailPm25Label: document.getElementById('detailPm25Label'),
  detailNo2Label: document.getElementById('detailNo2Label'),
  detailInvLabel: document.getElementById('detailInvLabel'),
  detailWinLabel: document.getElementById('detailWinLabel'),
  fullPlanBtn: document.getElementById('fullPlanBtn'),
  globeDetailPm25: document.getElementById('globeDetailPm25'),
  globeDetailNo2: document.getElementById('globeDetailNo2'),
  globeDetailInv: document.getElementById('globeDetailInv'),
  globeDetailWin: document.getElementById('globeDetailWin'),
  globeDetailContext: document.getElementById('globeDetailContext'),
  profileHeading: document.getElementById('profileHeading'),
  impactHeading: document.getElementById('impactHeading'),
  briefingHeading: document.getElementById('briefingHeading'),
  ruralTipTitle: document.getElementById('ruralTipTitle'),
  ruralTipBody: document.getElementById('ruralTipBody'),
  tabRoutine: document.getElementById('tabRoutine'),
  tabIndoor: document.getElementById('tabIndoor'),
  tabAlternative: document.getElementById('tabAlternative'),
  tabCommunity: document.getElementById('tabCommunity'),
  aiModeBadge: document.getElementById('aiModeBadge'),
  openSettingsBtn: document.getElementById('openSettingsBtn'),
  aqSourceLabel: document.getElementById('aqSourceLabel'),
  aqCityTitle: document.getElementById('aqCityTitle'),
  aqClimateNote: document.getElementById('aqClimateNote'),
  aqiPill: document.getElementById('aqiPill'),
  aqiValue: document.getElementById('aqiValue'),
  aqiLabel: document.getElementById('aqiLabel'),
  pm25Value: document.getElementById('pm25Value'),
  pm10Value: document.getElementById('pm10Value'),
  no2Value: document.getElementById('no2Value'),
  wxValue: document.getElementById('wxValue'),
  inversionBadge: document.getElementById('inversionBadge'),
  driversChips: document.getElementById('driversChips'),
  bestWindowLabel: document.getElementById('bestWindowLabel'),
  diurnalChartContainer: document.getElementById('diurnalChartContainer'),
  profileForm: document.getElementById('profileForm'),
  refreshPlanBtn: document.getElementById('refreshPlanBtn'),
  kmReadout: document.getElementById('kmReadout'),
  commuteKmPerDay: document.getElementById('commuteKmPerDay'),
  selectedCountBadge: document.getElementById('selectedCountBadge'),
  indoorBefore: document.getElementById('indoorBefore'),
  indoorAfter: document.getElementById('indoorAfter'),
  whoComparison: document.getElementById('whoComparison'),
  doseBefore: document.getElementById('doseBefore'),
  doseAfter: document.getElementById('doseAfter'),
  doseReductionPct: document.getElementById('doseReductionPct'),
  pm25AvoidedWeek: document.getElementById('pm25AvoidedWeek'),
  noxAvoidedWeek: document.getElementById('noxAvoidedWeek'),
  co2SavedMonth: document.getElementById('co2SavedMonth'),
  blockPm25Kg: document.getElementById('blockPm25Kg'),
  briefingSourceLabel: document.getElementById('briefingSourceLabel'),
  aiWarningTag: document.getElementById('aiWarningTag'),
  executiveSummary: document.getElementById('executiveSummary'),
  scheduleStrip: document.getElementById('scheduleStrip'),
  briefingCitations: document.getElementById('briefingCitations'),
  actionsList: document.getElementById('actionsList'),
  communityPanel: document.getElementById('communityPanel'),
  pactTypeSelect: document.getElementById('pactTypeSelect'),
  generatePactBtn: document.getElementById('generatePactBtn'),
  pactOutput: document.getElementById('pactOutput'),
  chatLog: document.getElementById('chatLog'),
  chatForm: document.getElementById('chatForm'),
  chatInput: document.getElementById('chatInput'),
  chatSubmitBtn: document.getElementById('chatSubmitBtn'),
  resetChatBtn: document.getElementById('resetChatBtn'),
  settingsModal: document.getElementById('settingsModal'),
  closeSettingsBtn: document.getElementById('closeSettingsBtn'),
  apiKeyInput: document.getElementById('apiKeyInput'),
  enableSearchToggle: document.getElementById('enableSearchToggle'),
  clearKeyBtn: document.getElementById('clearKeyBtn'),
  saveSettingsBtn: document.getElementById('saveSettingsBtn')
};

function apiHeaders() {
  const headers = { 'Content-Type': 'application/json' };
  if (state.userApiKey) {
    headers['x-user-gemini-key'] = state.userApiKey;
  }
  return headers;
}

function readProfile() {
  return {
    cityId: state.cityId,
    cityName: state.airQuality?.name || els.cityPresetSelect.selectedOptions[0]?.textContent || 'New Delhi (NCR)',
    householdSize: Number(document.getElementById('householdSize').value || 4),
    dwellingType: document.getElementById('dwellingType').value,
    hasChildren: document.getElementById('hasChildren').checked,
    hasSeniorsOrAsthma: document.getElementById('hasSeniorsOrAsthma').checked,
    indoorCombustion: document.getElementById('indoorCombustion').checked,
    windowSeal: document.getElementById('windowSeal').value,
    commuteMode: document.getElementById('commuteMode').value,
    commuteKmPerDay: Number(els.commuteKmPerDay.value || 18),
    heatingSource: document.getElementById('heatingSource').value,
    cookingFuel: document.getElementById('cookingFuel').value,
    filtration: document.getElementById('filtration').value,
    budgetTier: document.getElementById('budgetTier').value
  };
}

function updateModeBadge(mode) {
  const isLive = mode === 'gemini_4_hydrogen' || state.serverGeminiConfigured || Boolean(state.userApiKey);
  if (els.aiModeBadge) {
    els.aiModeBadge.className = `mode-dot ${isLive ? 'mode-live' : 'mode-offline'}`;
    els.aiModeBadge.title = isLive ? 'Gemini 4 Hydrogen (Live)' : 'Local Scientific Engine';
  }
  if (els.assistantEngineLabel) {
    els.assistantEngineLabel.textContent = isLive
      ? 'ClearHearth AI · Gemini 4 Hydrogen'
      : 'ClearHearth AI · Local Scientific Engine';
  }
}

function renderAirQuality(aq, diurnal) {
  state.airQuality = aq;
  state.diurnal = diurnal;

  els.aqSourceLabel.textContent =
    aq.source === 'live_open_meteo' ? 'Live Atmospheric Telemetry (Open-Meteo)' : 'Winter Inversion Baseline Profile';
  els.aqCityTitle.textContent = aq.country && !aq.name.includes(aq.country) ? `${aq.name}, ${aq.country}` : aq.name;
  els.aqClimateNote.textContent = aq.climateNote || '';

  const cat = aq.category || { label: 'Moderate', color: '#ca8a04', bg: '#fef9c3' };
  els.aqiPill.style.background = cat.bg;
  els.aqiPill.style.color = cat.color;
  els.aqiValue.textContent = aq.aqi;
  els.aqiLabel.textContent = cat.label;

  els.pm25Value.textContent = aq.pm25;
  els.pm10Value.textContent = aq.pm10;
  els.no2Value.textContent = aq.no2;
  els.wxValue.textContent = `${aq.windKmh} km/h · ${aq.tempC}°C`;
  els.inversionBadge.textContent = `Inversion: ${aq.inversionStrength}`;

  els.driversChips.replaceChildren();
  for (const drv of aq.primaryDrivers || []) {
    const chip = document.createElement('span');
    chip.className = 'driver-chip';
    chip.textContent = drv;
    els.driversChips.appendChild(chip);
  }

  els.bestWindowLabel.textContent = diurnal.bestWindow.label;
  renderDiurnalSvg(diurnal);
  updateGlobeDetailCard(aq, diurnal);
}

function formatCoords(lat, lon) {
  const nLat = Number(lat);
  const nLon = Number(lon);
  if (!Number.isFinite(nLat) || !Number.isFinite(nLon)) return 'Coordinates unavailable';
  const latStr = `${Math.abs(nLat).toFixed(2)}°${nLat >= 0 ? 'N' : 'S'}`;
  const lonStr = `${Math.abs(nLon).toFixed(2)}°${nLon >= 0 ? 'E' : 'W'}`;
  return `${latStr}, ${lonStr}`;
}

function updateGlobeDetailCard(aq, diurnal) {
  const cat = aq.category || { label: 'Moderate', color: '#ca8a04', bg: '#fef9c3' };
  els.globeCoordsLabel.textContent = formatCoords(aq.lat, aq.lon);
  els.globeDetailTitle.textContent =
    aq.country && !aq.name.includes(aq.country) ? `${aq.name}, ${aq.country}` : aq.name;
  els.globeDetailAqiBadge.textContent = `AQI ${aq.aqi} · ${cat.label}`;
  els.globeDetailAqiBadge.style.background = cat.bg;
  els.globeDetailAqiBadge.style.color = cat.color;
  els.globeDetailNote.textContent = aq.climateNote || '';
  els.globeDetailPm25.textContent = `${aq.pm25} µg/m³`;
  els.globeDetailNo2.textContent = `${aq.no2} µg/m³`;
  els.globeDetailInv.textContent = `${aq.inversionStrength} (${aq.windKmh} km/h)`;
  els.globeDetailWin.textContent = diurnal.bestWindow.label;
  els.globeDetailContext.textContent = aq.localContext || '';
}

function renderDiurnalSvg(diurnal) {
  const width = 560;
  const height = 136;
  const padL = 32;
  const padR = 10;
  const padT = 14;
  const padB = 22;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const maxVal = Math.max(40, ...diurnal.hourly.map((h) => h.pm25)) * 1.1;

  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.style.width = '100%';
  svg.style.height = 'auto';

  const barW = plotW / 24;
  const startW = diurnal.bestWindow.startHour;
  const endW = diurnal.bestWindow.endHour;

  // Highlight optimal midday mixing window
  const isDark = state.theme === 'dark';
  const highlight = document.createElementNS(ns, 'rect');
  highlight.setAttribute('x', String(padL + startW * barW));
  highlight.setAttribute('y', String(padT));
  highlight.setAttribute('width', String((endW - startW) * barW));
  highlight.setAttribute('height', String(plotH));
  highlight.setAttribute('fill', isDark ? 'rgba(20, 184, 166, 0.18)' : '#d1fae5');
  highlight.setAttribute('rx', '4');
  svg.appendChild(highlight);

  diurnal.hourly.forEach((pt, idx) => {
    const barH = Math.max(4, (pt.pm25 / maxVal) * plotH);
    const x = padL + idx * barW + 2;
    const y = padT + plotH - barH;
    const inWindow = idx >= startW && idx < endW;

    const rect = document.createElementNS(ns, 'rect');
    rect.setAttribute('x', x.toFixed(1));
    rect.setAttribute('y', y.toFixed(1));
    rect.setAttribute('width', Math.max(4, barW - 4).toFixed(1));
    rect.setAttribute('height', barH.toFixed(1));
    rect.setAttribute('rx', '2');
    rect.setAttribute('fill', inWindow ? (isDark ? '#2dd4bf' : '#0f766e') : pt.inversionTrapped ? '#f59e0b' : '#64748b');

    const title = document.createElementNS(ns, 'title');
    title.textContent = `${pt.label} · ~${pt.pm25} µg/m³ PM2.5 (AQI ${pt.aqi})`;
    rect.appendChild(title);
    svg.appendChild(rect);

    if (idx % 3 === 0) {
      const lbl = document.createElementNS(ns, 'text');
      lbl.setAttribute('x', (x + barW / 2 - 2).toFixed(1));
      lbl.setAttribute('y', String(height - 5));
      lbl.setAttribute('font-size', '9');
      lbl.setAttribute('text-anchor', 'middle');
      lbl.setAttribute('fill', isDark ? '#94a3b8' : '#52636b');
      lbl.textContent = `${String(idx).padStart(2, '0')}h`;
      svg.appendChild(lbl);
    }
  });

  // Y-axis max label
  const yMaxLbl = document.createElementNS(ns, 'text');
  yMaxLbl.setAttribute('x', '2');
  yMaxLbl.setAttribute('y', String(padT + 8));
  yMaxLbl.setAttribute('font-size', '9');
  yMaxLbl.setAttribute('fill', isDark ? '#94a3b8' : '#52636b');
  yMaxLbl.textContent = `${Math.round(maxVal)}`;
  svg.appendChild(yMaxLbl);

  els.diurnalChartContainer.replaceChildren(svg);
}

function recalculateSummaryClientSide() {
  if (!state.baseline) return;
  const selected = state.actions.filter((a) => state.selectedIds.has(a.id));

  let doseReductionUg = 0;
  let indoorPm25Drop = 0;
  let pm25AvoidedGWeek = 0;
  let noxAvoidedGWeek = 0;
  let co2SavedKgMonth = 0;

  for (const act of selected) {
    doseReductionUg += act.impacts.doseReductionUg;
    indoorPm25Drop += act.impacts.indoorPm25Drop;
    pm25AvoidedGWeek += act.impacts.pm25AvoidedGWeek;
    noxAvoidedGWeek += act.impacts.noxAvoidedGWeek;
    co2SavedKgMonth += act.impacts.co2SavedKgMonth;
  }

  const projectedIndoorPm25 = Math.max(
    4,
    Math.round(state.baseline.indoorPm25 - Math.min(state.baseline.indoorPm25 * 0.85, indoorPm25Drop))
  );
  const cappedDose = Math.min(Math.round(state.baseline.dailyInhaledUg * 0.78), Math.round(doseReductionUg));
  const projectedDose = Math.max(45, state.baseline.dailyInhaledUg - cappedDose);
  const pct = state.baseline.dailyInhaledUg > 0 ? Math.round((cappedDose / state.baseline.dailyInhaledUg) * 100) : 0;
  const blockPm25Kg = Number(((pm25AvoidedGWeek * 4.3 * 50) / 1000).toFixed(2));

  els.selectedCountBadge.textContent = String(selected.length);
  els.indoorBefore.textContent = String(state.baseline.indoorPm25);
  els.indoorAfter.textContent = String(projectedIndoorPm25);
  els.whoComparison.textContent =
    projectedIndoorPm25 <= 15
      ? 'Meets WHO 24h safe target (≤15 µg/m³)'
      : `Down from ${(state.baseline.indoorPm25 / 15).toFixed(1)}× to ${(projectedIndoorPm25 / 15).toFixed(1)}× WHO guideline`;

  els.doseBefore.textContent = String(state.baseline.dailyInhaledUg);
  els.doseAfter.textContent = String(projectedDose);
  els.doseReductionPct.textContent = `${pct}%`;

  els.pm25AvoidedWeek.textContent = pm25AvoidedGWeek.toFixed(1);
  els.noxAvoidedWeek.textContent = noxAvoidedGWeek.toFixed(1);
  els.co2SavedMonth.textContent = String(Math.round(co2SavedKgMonth));
  els.blockPm25Kg.textContent = String(blockPm25Kg);
}

function renderBriefing(data) {
  updateModeBadge(data.mode);
  els.briefingSourceLabel.textContent =
    data.mode === 'gemini_4_hydrogen'
      ? 'Gemini 4 Hydrogen · Personalized Briefing'
      : 'Local Scientific Engine · Personalized Briefing';

  if (data.aiWarning) {
    els.aiWarningTag.textContent = data.aiWarning;
    els.aiWarningTag.classList.remove('hidden');
  } else {
    els.aiWarningTag.classList.add('hidden');
  }

  const insights = data.aiInsights || {};
  els.executiveSummary.textContent = insights.executiveSummary || '';

  els.scheduleStrip.replaceChildren();
  for (const slot of insights.dailyScheduleHighlights || []) {
    const div = document.createElement('div');
    div.className = 'schedule-slot';
    const h4 = document.createElement('h4');
    h4.textContent = slot.timeBlock;
    const p = document.createElement('p');
    p.textContent = slot.action;
    const sm = document.createElement('small');
    sm.textContent = slot.impactReason;
    div.append(h4, p, sm);
    els.scheduleStrip.appendChild(div);
  }

  els.briefingCitations.replaceChildren();
  if (Array.isArray(insights.citations) && insights.citations.length > 0) {
    els.briefingCitations.classList.remove('hidden');
    for (const cit of insights.citations) {
      const a = document.createElement('a');
      a.href = cit.url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = `Source: ${cit.title}`;
      els.briefingCitations.appendChild(a);
    }
  } else {
    els.briefingCitations.classList.add('hidden');
  }
}

function renderActionsList() {
  if (state.activeTab === 'community') {
    els.actionsList.classList.add('hidden');
    els.communityPanel.classList.remove('hidden');
    return;
  }

  els.communityPanel.classList.add('hidden');
  els.actionsList.classList.remove('hidden');
  els.actionsList.replaceChildren();

  const filtered = state.actions.filter((a) => a.category === state.activeTab);
  for (const act of filtered) {
    const enabled = state.selectedIds.has(act.id);
    const card = document.createElement('article');
    card.className = `action-card ${enabled ? 'enabled' : ''}`;

    const top = document.createElement('div');
    top.className = 'action-top';

    const label = document.createElement('label');
    label.className = 'action-toggle-label';

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = enabled;
    checkbox.addEventListener('change', () => {
      if (checkbox.checked) state.selectedIds.add(act.id);
      else state.selectedIds.delete(act.id);
      card.classList.toggle('enabled', checkbox.checked);
      recalculateSummaryClientSide();
    });

    const title = document.createElement('h3');
    title.className = 'action-title';
    title.textContent = act.title;

    label.append(checkbox, title);

    const badge = document.createElement('span');
    badge.className = 'action-badge';
    badge.textContent = act.badge;

    top.append(label, badge);

    const summary = document.createElement('p');
    summary.className = 'action-summary';
    summary.textContent = act.summary;

    const directLine = document.createElement('p');
    directLine.className = 'action-direct-line';
    const directStrong = document.createElement('strong');
    directStrong.textContent = 'Direct impact: ';
    directLine.append(directStrong, document.createTextNode(act.directImpact));

    const details = document.createElement('details');
    details.className = 'why-details';

    const detSum = document.createElement('summary');
    detSum.textContent = 'Why this works & emissions breakdown';

    const detBody = document.createElement('div');
    detBody.className = 'why-details-body';

    const makeLine = (heading, text) => {
      const p = document.createElement('p');
      const st = document.createElement('strong');
      st.textContent = `${heading}: `;
      p.append(st, document.createTextNode(text));
      return p;
    };

    const metrics = document.createElement('div');
    metrics.className = 'action-metrics';
    const pills = [
      act.impacts.doseReductionUg > 0 ? `-${act.impacts.doseReductionUg} µg/day inhaled PM2.5` : null,
      act.impacts.indoorPm25Drop > 0 ? `-${act.impacts.indoorPm25Drop} µg/m³ indoor air` : null,
      act.impacts.pm25AvoidedGWeek > 0 ? `-${act.impacts.pm25AvoidedGWeek} g PM2.5/wk` : null,
      act.impacts.noxAvoidedGWeek > 0 ? `-${act.impacts.noxAvoidedGWeek} g NOₓ/wk` : null,
      act.impacts.co2SavedKgMonth > 0 ? `-${act.impacts.co2SavedKgMonth} kg CO₂e/mo` : null
    ].filter(Boolean);

    for (const pText of pills) {
      const span = document.createElement('span');
      span.className = 'delta-pill';
      span.textContent = pText;
      metrics.appendChild(span);
    }

    detBody.append(
      makeLine('Why it matters', act.cause),
      makeLine('How it works', act.mechanism),
      metrics
    );
    details.append(detSum, detBody);

    card.append(top, summary, directLine, details);
    els.actionsList.appendChild(card);
  }
}

function enterLocationMode() {
  document.body.classList.remove('orbital-mode');
  document.body.classList.add('location-mode');
  els.detailsDashboard.classList.remove('hidden');
}

function enterOrbitalMode() {
  document.body.classList.remove('location-mode');
  document.body.classList.add('orbital-mode');
  els.detailsDashboard.classList.add('hidden');
  els.globeLocationDetail.classList.add('hidden');
  els.globeLocationDetail.classList.remove('arrived');
  els.globePhasePill.textContent = 'Orbital Earth View · Drag to spin or click a city pin';
  if (state.globe) {
    state.globe.resetOrbit();
  }
}

async function loadLocationAndPlan({ query, animateGlobe = true } = {}) {
  els.refreshPlanBtn.disabled = true;
  els.refreshPlanBtn.textContent = 'Updating...';
  if (animateGlobe) {
    enterLocationMode();
    if (els.globePhasePill) {
      els.globePhasePill.textContent = `Spinning Earth to ${query || els.cityPresetSelect.selectedOptions[0]?.textContent || 'location'}...`;
    }
    els.globeLocationDetail.classList.add('hidden');
    els.globeLocationDetail.classList.remove('arrived');
  }
  try {
    const params = new URLSearchParams();
    if (query) {
      params.set('query', query);
    } else {
      params.set('cityId', state.cityId);
    }

    const aqRes = await fetch(`/api/air-quality?${params.toString()}`);
    const aqData = await aqRes.json();
    if (!aqRes.ok) throw new Error(aqData.error || 'Failed to load air quality');

    renderAirQuality(aqData.airQuality, aqData.diurnal);

    if (state.globe) {
      const existing = state.presets.some(
        (m) => Math.abs(m.lat - aqData.airQuality.lat) < 0.25 && Math.abs(m.lon - aqData.airQuality.lon) < 0.25
      );
      const markers = existing ? state.presets : [...state.presets, aqData.airQuality];
      state.globe.setMarkers(markers);

      if (animateGlobe) {
        state.globe.focusLocation(aqData.airQuality, {
          zoomTarget: 2.45,
          durationMs: 1750,
          onArrive: () => {
            els.globePhasePill.textContent = `Zoomed into ${aqData.airQuality.name} · AQI ${aqData.airQuality.aqi}`;
            els.globeLocationDetail.classList.remove('hidden');
            els.globeLocationDetail.classList.add('arrived');
          }
        });
      }
    }

    await refreshTailoredPlan(true);
  } catch (err) {
    els.executiveSummary.textContent = `Could not load location data: ${err.message}`;
  } finally {
    els.refreshPlanBtn.disabled = false;
    els.refreshPlanBtn.textContent = 'Update Plan';
  }
}

async function refreshTailoredPlan(resetSelection = false) {
  const profile = readProfile();
  const res = await fetch('/api/plan', {
    method: 'POST',
    headers: apiHeaders(),
    body: JSON.stringify({
      profile,
      airQuality: state.airQuality,
      selectedIds: resetSelection ? undefined : Array.from(state.selectedIds),
      language: getLanguageMeta(state.languageCode),
      enableSearch: state.enableSearch
    })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Plan generation failed');

  state.baseline = data.baseline;
  state.actions = data.actions;
  if (resetSelection || state.selectedIds.size === 0) {
    state.selectedIds = new Set(data.selectedIds);
  }

  renderBriefing(data);
  renderActionsList();
  recalculateSummaryClientSide();
}

async function handleGeneratePact() {
  els.generatePactBtn.disabled = true;
  els.generatePactBtn.textContent = 'Generating...';
  try {
    const res = await fetch('/api/community-pact', {
      method: 'POST',
      headers: apiHeaders(),
      body: JSON.stringify({
        profile: readProfile(),
        airQuality: state.airQuality,
        pactType: els.pactTypeSelect.value,
        language: getLanguageMeta(state.languageCode)
      })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not generate pact');
    const pact = data.pact;

    const box = document.createElement('div');
    box.className = 'pact-box';

    const h4 = document.createElement('h4');
    h4.textContent = pact.title;

    const aud = document.createElement('p');
    aud.className = 'muted-text';
    aud.textContent = `For: ${pact.audience}`;

    const ul = document.createElement('ul');
    for (const pledge of pact.pledges || []) {
      const li = document.createElement('li');
      li.textContent = pledge;
      ul.appendChild(li);
    }

    const imp = document.createElement('p');
    const impStrong = document.createElement('strong');
    impStrong.textContent = 'Direct Community Impact: ';
    imp.append(impStrong, document.createTextNode(pact.estimatedImpact));

    const outreach = document.createElement('div');
    outreach.className = 'outreach-box';
    const msgLabel = document.createElement('strong');
    msgLabel.textContent = 'Ready-to-share neighbor message: ';
    const msgText = document.createElement('p');
    msgText.textContent = pact.outreachMessage;

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'btn btn-outline btn-sm';
    copyBtn.textContent = 'Copy Message';
    copyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(pact.outreachMessage);
        copyBtn.textContent = 'Copied!';
        setTimeout(() => { copyBtn.textContent = 'Copy Message'; }, 1800);
      } catch {
        copyBtn.textContent = 'Select & Copy Manually';
      }
    });

    outreach.append(msgLabel, msgText, copyBtn);
    box.append(h4, aud, ul, imp, outreach);
    els.pactOutput.replaceChildren(box);
  } catch (err) {
    els.pactOutput.textContent = `Error: ${err.message}`;
  } finally {
    els.generatePactBtn.disabled = false;
    els.generatePactBtn.textContent = 'Generate Pact';
  }
}

function appendChatMessage(role, text, citations = []) {
  const bubble = document.createElement('div');
  bubble.className = `chat-msg ${role}`;
  bubble.textContent = text;

  if (Array.isArray(citations) && citations.length > 0) {
    const citRow = document.createElement('div');
    citRow.className = 'citations-row';
    for (const cit of citations) {
      const a = document.createElement('a');
      a.href = cit.url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = cit.title;
      citRow.appendChild(a);
    }
    bubble.appendChild(citRow);
  }

  els.chatLog.appendChild(bubble);
  els.chatLog.scrollTop = els.chatLog.scrollHeight;
  return bubble;
}

async function sendChatQuestion(question) {
  const trimmed = question.trim();
  if (!trimmed) return;
  appendChatMessage('user', trimmed);
  els.chatInput.value = '';
  els.chatSubmitBtn.disabled = true;
  const thinkingBubble = appendChatMessage('assistant', 'Analyzing air telemetry & household profile...');

  try {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: apiHeaders(),
      body: JSON.stringify({
        message: trimmed,
        profile: readProfile(),
        airQuality: state.airQuality,
        previousInteractionId: state.previousInteractionId,
        language: getLanguageMeta(state.languageCode),
        enableSearch: state.enableSearch
      })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Advisor error');

    if (data.interactionId) {
      state.previousInteractionId = data.interactionId;
    }
    updateModeBadge(data.mode);

    const prefix = data.aiWarning ? `[${data.aiWarning}]\n\n` : '';
    thinkingBubble.textContent = `${prefix}${data.answer}`;
    if (Array.isArray(data.citations) && data.citations.length > 0) {
      const citRow = document.createElement('div');
      citRow.className = 'citations-row';
      for (const cit of data.citations) {
        const a = document.createElement('a');
        a.href = cit.url;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.textContent = cit.title;
        citRow.appendChild(a);
      }
      thinkingBubble.appendChild(citRow);
    }
  } catch (err) {
    thinkingBubble.textContent = `Could not reach advisor: ${err.message}`;
  } finally {
    els.chatSubmitBtn.disabled = false;
    els.chatLog.scrollTop = els.chatLog.scrollHeight;
  }
}

function populateLanguageSelector() {
  els.languageSelect.replaceChildren();
  for (const lang of INDIAN_LANGUAGES) {
    const opt = document.createElement('option');
    opt.value = lang.code;
    opt.textContent = lang.nativeName;
    els.languageSelect.appendChild(opt);
  }
  els.languageSelect.value = state.languageCode;
}

function applyLanguage(code, { refreshPlan = false } = {}) {
  const meta = getLanguageMeta(code);
  const t = getUiText(meta.code);
  state.languageCode = meta.code;
  localStorage.setItem('clearhearth_lang', meta.code);

  document.documentElement.lang = meta.code;
  document.documentElement.dir = meta.rtl ? 'rtl' : 'ltr';

  els.heroSearchInput.placeholder = t.searchPlaceholder;
  els.cityPresetSelect.options[0].textContent = t.hotspotsOption;
  els.locateBtn.textContent = t.locateBtn;
  els.assistantBtnLabel.textContent = t.aiAssistantBtn;
  if (document.body.classList.contains('orbital-mode')) {
    els.globePhasePill.textContent = t.orbitStatus;
  }
  els.globeOrbitQuickBtn.textContent = t.orbitBtn;
  els.globeResetBtn.textContent = t.resetOrbitBtn;
  els.fullPlanBtn.textContent = t.fullPlanBtn;
  els.assistantTitleHeading.textContent = t.assistantTitle;
  els.resetChatBtn.textContent = t.newThreadBtn;
  els.chatInput.placeholder = t.askPlaceholder;
  els.chatSubmitBtn.textContent = t.askBtn;
  els.promptWindows.textContent = t.promptWindows;
  els.promptPurifier.textContent = t.promptPurifier;
  els.promptKids.textContent = t.promptKids;
  els.promptCooking.textContent = t.promptCooking;

  els.detailPm25Label.textContent = t.pm25Label;
  els.detailNo2Label.textContent = t.no2Label;
  els.detailInvLabel.textContent = t.inversionLabel;
  els.detailWinLabel.textContent = t.bestWindowLabel;

  els.profileHeading.textContent = t.profileHeading;
  els.refreshPlanBtn.textContent = t.updatePlanBtn;
  els.impactHeading.textContent = t.impactHeading;
  els.briefingHeading.textContent = t.briefingHeading;
  els.ruralTipTitle.textContent = t.ruralTipTitle;
  els.ruralTipBody.textContent = t.ruralTipBody;

  els.tabRoutine.textContent = t.tabRoutine;
  els.tabIndoor.textContent = t.tabIndoor;
  els.tabAlternative.textContent = t.tabAlternative;
  els.tabCommunity.textContent = t.tabCommunity;

  if (els.chatLog.children.length <= 1) {
    els.chatLog.replaceChildren();
    appendChatMessage('assistant', t.welcomeChat);
  }

  if (refreshPlan && state.airQuality) {
    state.previousInteractionId = null;
    refreshTailoredPlan(false);
  }
}

function setAssistantOpen(open) {
  els.floatingAssistantPanel.classList.toggle('hidden', !open);
  els.toggleAssistantBtn.setAttribute('aria-expanded', String(open));
  if (open) {
    els.chatInput.focus();
  }
}

function applyTheme(theme) {
  const isDark = theme !== 'light';
  state.theme = isDark ? 'dark' : 'light';
  localStorage.setItem('clearhearth_theme', state.theme);
  document.body.classList.toggle('dark-theme', isDark);
  if (els.themeToggleBtn) {
    els.themeToggleBtn.textContent = isDark ? '☀️' : '🌙';
    els.themeToggleBtn.title = isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode';
  }
  if (state.diurnal) {
    renderDiurnalSvg(state.diurnal);
  }
}

function setupEventListeners() {
  els.themeToggleBtn.addEventListener('click', () => {
    applyTheme(state.theme === 'dark' ? 'light' : 'dark');
  });

  els.languageSelect.addEventListener('change', () => {
    applyLanguage(els.languageSelect.value, { refreshPlan: true });
  });

  els.toggleAssistantBtn.addEventListener('click', () => {
    const isHidden = els.floatingAssistantPanel.classList.contains('hidden');
    setAssistantOpen(isHidden);
  });

  els.closeAssistantBtn.addEventListener('click', () => {
    setAssistantOpen(false);
  });

  els.cityPresetSelect.addEventListener('change', () => {
    if (!els.cityPresetSelect.value) return;
    state.cityId = els.cityPresetSelect.value;
    els.heroSearchInput.value = '';
    state.previousInteractionId = null;
    loadLocationAndPlan({ animateGlobe: true });
  });

  const handleCitySearch = (rawQuery) => {
    const q = rawQuery.trim();
    if (!q) return;
    els.heroSearchInput.value = q;
    els.cityPresetSelect.value = '';
    state.cityId = 'custom';
    state.previousInteractionId = null;
    loadLocationAndPlan({ query: q, animateGlobe: true });
  };

  els.heroSearchForm.addEventListener('submit', (e) => {
    e.preventDefault();
    handleCitySearch(els.heroSearchInput.value);
  });

  els.globeZoomInBtn.addEventListener('click', () => {
    if (state.globe) state.globe.setZoom(state.globe.zoom * 1.28);
  });

  els.globeZoomOutBtn.addEventListener('click', () => {
    if (state.globe) state.globe.setZoom(state.globe.zoom / 1.28);
  });

  els.globeResetBtn.addEventListener('click', enterOrbitalMode);
  els.globeOrbitQuickBtn.addEventListener('click', enterOrbitalMode);

  els.commuteKmPerDay.addEventListener('input', () => {
    els.kmReadout.textContent = els.commuteKmPerDay.value;
  });

  els.refreshPlanBtn.addEventListener('click', () => {
    refreshTailoredPlan(true);
  });

  els.profileForm.addEventListener('change', () => {
    refreshTailoredPlan(true);
  });

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach((b) => {
        b.classList.remove('active');
        b.setAttribute('aria-selected', 'false');
      });
      btn.classList.add('active');
      btn.setAttribute('aria-selected', 'true');
      state.activeTab = btn.dataset.tab;
      renderActionsList();
      if (state.activeTab === 'community' && !els.pactOutput.hasChildNodes()) {
        handleGeneratePact();
      }
    });
  });

  els.generatePactBtn.addEventListener('click', handleGeneratePact);

  els.chatForm.addEventListener('submit', (e) => {
    e.preventDefault();
    sendChatQuestion(els.chatInput.value);
  });

  document.querySelectorAll('.prompt-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      sendChatQuestion(chip.dataset.prompt || chip.textContent);
    });
  });

  els.resetChatBtn.addEventListener('click', () => {
    state.previousInteractionId = null;
    els.chatLog.replaceChildren();
    appendChatMessage(
      'assistant',
      'New clean-air session started. Ask about ventilation timing, DIY air filters, commute swaps, or protecting children and seniors during winter smog.'
    );
  });

  els.openSettingsBtn.addEventListener('click', () => {
    els.apiKeyInput.value = state.userApiKey;
    els.enableSearchToggle.checked = state.enableSearch;
    els.settingsModal.classList.remove('hidden');
  });

  els.closeSettingsBtn.addEventListener('click', () => {
    els.settingsModal.classList.add('hidden');
  });

  els.clearKeyBtn.addEventListener('click', () => {
    state.userApiKey = '';
    els.apiKeyInput.value = '';
    sessionStorage.removeItem('clearhearth_gemini_key');
    updateModeBadge('local_scientific_engine');
  });

  els.saveSettingsBtn.addEventListener('click', () => {
    state.userApiKey = els.apiKeyInput.value.trim();
    state.enableSearch = els.enableSearchToggle.checked;
    if (state.userApiKey) {
      sessionStorage.setItem('clearhearth_gemini_key', state.userApiKey);
    } else {
      sessionStorage.removeItem('clearhearth_gemini_key');
    }
    sessionStorage.setItem('clearhearth_search', String(state.enableSearch));
    els.settingsModal.classList.add('hidden');
    state.previousInteractionId = null;
    refreshTailoredPlan(false);
  });
}

async function init() {
  state.globe = new EarthGlobe(els.earthGlobeCanvas, {
    onMarkerSelect: (marker) => {
      if (marker.id) {
        state.cityId = marker.id;
        els.cityPresetSelect.value = marker.id;
        state.previousInteractionId = null;
        loadLocationAndPlan({ animateGlobe: true });
      } else {
        state.cityId = 'custom';
        state.previousInteractionId = null;
        loadLocationAndPlan({ query: marker.name, animateGlobe: true });
      }
    },
    onAnimationState: ({ phase, target }) => {
      if (phase === 'orbit') {
        els.globePhasePill.textContent = 'Orbital Earth View · Drag to spin or search a city';
      } else if (phase === 'spinning' && target) {
        els.globePhasePill.textContent = `Spinning Earth to ${target.name}...`;
      }
    }
  });

  populateLanguageSelector();
  applyTheme(state.theme);
  setupEventListeners();
  applyLanguage(state.languageCode, { refreshPlan: false });

  try {
    const [healthRes, presetsRes] = await Promise.all([
      fetch('/api/health'),
      fetch('/api/presets')
    ]);
    const health = await healthRes.json();
    state.serverGeminiConfigured = Boolean(health.serverGeminiConfigured);
    const presetsData = await presetsRes.json();
    state.presets = Array.isArray(presetsData.presets) ? presetsData.presets : [];
    state.globe.setMarkers(state.presets);
  } catch {
    state.serverGeminiConfigured = false;
  }

  updateModeBadge('local_scientific_engine');

  // Preload baseline air data quietly without revealing details until user searches
  await loadLocationAndPlan({ animateGlobe: false });
}

init();
