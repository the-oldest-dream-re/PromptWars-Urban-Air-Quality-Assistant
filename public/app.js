import { EarthGlobe } from '/globe.js';
import { CityMap } from '/city-map.js';
import { INDIAN_LANGUAGES, getLanguageMeta, getUiText } from '/i18n.js';
import { BrowserNeuralAgent } from '/browser-ai.js';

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
  conversationId: `conv_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
  chatHistory: [],
  serverGeminiConfigured: false,
  agentConfigured: false,
  agentProviderName: 'ClearHearth Tool Agent',
  userLlmKey: sessionStorage.getItem('clearhearth_llm_key') || '',
  browserAi: null,
  browserAiLabel: '',
  enableSearch: true,
  languageCode: localStorage.getItem('clearhearth_lang') || 'en',
  theme: localStorage.getItem('clearhearth_theme') || 'dark',
  globe: null,
  cityMap: null,
  mapActive: false,
  presets: []
};

const els = {
  spaceHero: document.getElementById('spaceHero'),
  earthGlobeCanvas: document.getElementById('earthGlobeCanvas'),
  cityMapCanvas: document.getElementById('cityMapCanvas'),
  viewSwitchBtn: document.getElementById('viewSwitchBtn'),
  globePhasePill: document.getElementById('globePhasePill'),
  globeZoomInBtn: document.getElementById('globeZoomInBtn'),
  globeZoomOutBtn: document.getElementById('globeZoomOutBtn'),
  globeResetBtn: document.getElementById('globeResetBtn'),
  globeOrbitQuickBtn: document.getElementById('globeOrbitQuickBtn'),
  heroSearchForm: document.getElementById('heroSearchForm'),
  heroSearchInput: document.getElementById('heroSearchInput'),
  locateBtn: document.getElementById('locateBtn'),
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
  aqSourceLabel: document.getElementById('aqSourceLabel'),
  aqCityTitle: document.getElementById('aqCityTitle'),
  aqClimateNote: document.getElementById('aqClimateNote'),
  aqiPill: document.getElementById('aqiPill'),
  aqiValue: document.getElementById('aqiValue'),
  aqiLabel: document.getElementById('aqiLabel'),
  pm25Value: document.getElementById('pm25Value'),
  pm10Value: document.getElementById('pm10Value'),
  no2Value: document.getElementById('no2Value'),
  wxLabel: document.getElementById('wxLabel'),
  wxValue: document.getElementById('wxValue'),
  inversionBadge: document.getElementById('inversionBadge'),
  driversLabel: document.getElementById('driversLabel'),
  driversChips: document.getElementById('driversChips'),
  curveEyebrow: document.getElementById('curveEyebrow'),
  curveHeading: document.getElementById('curveHeading'),
  bestAiringPrefix: document.getElementById('bestAiringPrefix'),
  bestWindowLabel: document.getElementById('bestWindowLabel'),
  chartCaption: document.getElementById('chartCaption'),
  diurnalChartContainer: document.getElementById('diurnalChartContainer'),
  profileEyebrow: document.getElementById('profileEyebrow'),
  householdSizeLabel: document.getElementById('householdSizeLabel'),
  dwellingTypeLabel: document.getElementById('dwellingTypeLabel'),
  dwellingType: document.getElementById('dwellingType'),
  hasChildrenLabel: document.getElementById('hasChildrenLabel'),
  hasSeniorsLabel: document.getElementById('hasSeniorsLabel'),
  commuteModeLabel: document.getElementById('commuteModeLabel'),
  commuteMode: document.getElementById('commuteMode'),
  commuteKmLabelPrefix: document.getElementById('commuteKmLabelPrefix'),
  commuteKmUnit: document.getElementById('commuteKmUnit'),
  heatingSourceLabel: document.getElementById('heatingSourceLabel'),
  heatingSource: document.getElementById('heatingSource'),
  cookingFuelLabel: document.getElementById('cookingFuelLabel'),
  cookingFuel: document.getElementById('cookingFuel'),
  moreHomeSummary: document.getElementById('moreHomeSummary'),
  indoorCombustionLabel: document.getElementById('indoorCombustionLabel'),
  windowSealLabel: document.getElementById('windowSealLabel'),
  windowSeal: document.getElementById('windowSeal'),
  filtrationLabel: document.getElementById('filtrationLabel'),
  filtration: document.getElementById('filtration'),
  budgetTierLabel: document.getElementById('budgetTierLabel'),
  budgetTier: document.getElementById('budgetTier'),
  profileForm: document.getElementById('profileForm'),
  refreshPlanBtn: document.getElementById('refreshPlanBtn'),
  kmReadout: document.getElementById('kmReadout'),
  commuteKmPerDay: document.getElementById('commuteKmPerDay'),
  impactEyebrow: document.getElementById('impactEyebrow'),
  choicesActiveSuffix: document.getElementById('choicesActiveSuffix'),
  statIndoorLabel: document.getElementById('statIndoorLabel'),
  statDoseLabel: document.getElementById('statDoseLabel'),
  statCommunityLabel: document.getElementById('statCommunityLabel'),
  statBlockLabel: document.getElementById('statBlockLabel'),
  doseSubLine: document.getElementById('doseSubLine'),
  noxSubLine: document.getElementById('noxSubLine'),
  blockSubLine: document.getElementById('blockSubLine'),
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
  pactHeading: document.getElementById('pactHeading'),
  pactSub: document.getElementById('pactSub'),
  pactTypeSelect: document.getElementById('pactTypeSelect'),
  generatePactBtn: document.getElementById('generatePactBtn'),
  pactOutput: document.getElementById('pactOutput'),
  chatLog: document.getElementById('chatLog'),
  chatForm: document.getElementById('chatForm'),
  chatInput: document.getElementById('chatInput'),
  chatSubmitBtn: document.getElementById('chatSubmitBtn'),
  resetChatBtn: document.getElementById('resetChatBtn'),
  toggleAgentKeyBtn: document.getElementById('toggleAgentKeyBtn'),
  agentKeyBar: document.getElementById('agentKeyBar'),
  agentKeyInput: document.getElementById('agentKeyInput'),
  saveAgentKeyBtn: document.getElementById('saveAgentKeyBtn'),
  clearAgentKeyBtn: document.getElementById('clearAgentKeyBtn')
};

function apiHeaders() {
  const headers = { 'Content-Type': 'application/json' };
  if (state.userLlmKey) {
    headers['x-user-llm-key'] = state.userLlmKey;
  }
  return headers;
}

function readProfile() {
  return {
    cityId: state.cityId,
    cityName: state.airQuality?.name || 'New Delhi (NCR)',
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

function updateModeBadge(mode, providerName = null) {
  const isLlm =
    mode === 'gemini_4_hydrogen' ||
    mode === 'ai_agent_llm' ||
    state.serverGeminiConfigured ||
    state.agentConfigured ||
    Boolean(state.userLlmKey);
  const label = providerName || (isLlm ? state.agentProviderName || 'AI Agent (LLM)' : 'Live Tool Agent');

  if (els.aiModeBadge) {
    els.aiModeBadge.className = `mode-dot ${isLlm ? 'mode-live' : 'mode-offline'}`;
    els.aiModeBadge.title = `ClearHearth AI Agent · ${label}`;
  }
  if (els.assistantEngineLabel) {
    els.assistantEngineLabel.textContent = `ClearHearth AI Agent · ${label}`;
  }
}

function renderAirQuality(aq, diurnal) {
  state.airQuality = aq;
  state.diurnal = diurnal;
  const t = getUiText(state.languageCode);

  els.aqSourceLabel.textContent =
    aq.source === 'live_open_meteo' ? t.aqSourceLive : t.aqSourcePreset;
  els.aqCityTitle.textContent = aq.country && !aq.name.includes(aq.country) ? `${aq.name}, ${aq.country}` : aq.name;
  els.aqClimateNote.textContent = aq.climateNote || '';

  const cat = aq.category || { label: 'Moderate', color: '#ca8a04', bg: '#fef9c3' };
  const localizedTierLabel = t.aqiTiers?.[cat.tier] || cat.label;
  els.aqiPill.style.background = cat.bg;
  els.aqiPill.style.color = cat.color;
  els.aqiValue.textContent = aq.aqi;
  els.aqiLabel.textContent = localizedTierLabel;

  els.pm25Value.textContent = aq.pm25;
  els.pm10Value.textContent = aq.pm10;
  els.no2Value.textContent = aq.no2;
  els.wxValue.textContent = `${aq.windKmh} km/h · ${aq.tempC}°C`;
  const localizedInv = aq.localizedInversion || t.inversionTiers?.[aq.inversionStrength] || aq.inversionStrength;
  els.inversionBadge.textContent = `${t.inversionPrefix} ${localizedInv}`;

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
  const t = getUiText(state.languageCode);
  const cat = aq.category || { label: 'Moderate', color: '#ca8a04', bg: '#fef9c3' };
  const localizedCat = t.aqiTiers?.[cat.tier] || cat.label;
  const localizedInv = aq.localizedInversion || t.inversionTiers?.[aq.inversionStrength] || aq.inversionStrength;
  els.globeCoordsLabel.textContent = formatCoords(aq.lat, aq.lon);
  els.globeDetailTitle.textContent =
    aq.country && !aq.name.includes(aq.country) ? `${aq.name}, ${aq.country}` : aq.name;
  els.globeDetailAqiBadge.textContent = `AQI ${aq.aqi} · ${localizedCat}`;
  els.globeDetailAqiBadge.style.background = cat.bg;
  els.globeDetailAqiBadge.style.color = cat.color;
  els.globeDetailNote.textContent = aq.climateNote || '';
  els.globeDetailPm25.textContent = `${aq.pm25} µg/m³`;
  els.globeDetailNo2.textContent = `${aq.no2} µg/m³`;
  els.globeDetailInv.textContent = `${localizedInv} (${aq.windKmh} km/h)`;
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

  const t = getUiText(state.languageCode);
  const fmtStr = (pattern, vars) => String(pattern || '').replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined ? String(vars[k]) : ''));

  els.selectedCountBadge.textContent = String(selected.length);
  els.indoorBefore.textContent = String(state.baseline.indoorPm25);
  els.indoorAfter.textContent = String(projectedIndoorPm25);
  els.whoComparison.textContent =
    projectedIndoorPm25 <= 15
      ? t.whoSafeTarget
      : fmtStr(t.whoRatioPattern, {
          before: (state.baseline.indoorPm25 / 15).toFixed(1),
          after: (projectedIndoorPm25 / 15).toFixed(1)
        });

  els.doseBefore.textContent = String(state.baseline.dailyInhaledUg);
  els.doseAfter.textContent = String(projectedDose);
  els.doseReductionPct.textContent = `${pct}%`;
  if (els.doseSubLine) {
    els.doseSubLine.textContent = fmtStr(t.cleanerAirPattern, { pct: `${pct}%` }).replace('%%', '%');
  }

  els.pm25AvoidedWeek.textContent = pm25AvoidedGWeek.toFixed(1);
  els.noxAvoidedWeek.textContent = noxAvoidedGWeek.toFixed(1);
  if (els.noxSubLine) {
    els.noxSubLine.textContent = fmtStr(t.noxAvoidedPattern, { nox: noxAvoidedGWeek.toFixed(1) });
  }
  els.co2SavedMonth.textContent = String(Math.round(co2SavedKgMonth));
  els.blockPm25Kg.textContent = String(blockPm25Kg);
  if (els.blockSubLine) {
    els.blockSubLine.textContent = fmtStr(t.blockPm25Pattern, { kg: blockPm25Kg });
  }
}

function renderBriefing(data) {
  const t = getUiText(state.languageCode);
  updateModeBadge(data.mode);
  els.briefingSourceLabel.textContent =
    data.mode === 'gemini_4_hydrogen' ? t.briefingSourceLive : t.briefingSourceLocal;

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

    const t = getUiText(state.languageCode);
    const directLine = document.createElement('p');
    directLine.className = 'action-direct-line';
    const directStrong = document.createElement('strong');
    directStrong.textContent = `${t.directImpactPrefix} `;
    directLine.append(directStrong, document.createTextNode(act.directImpact));

    const details = document.createElement('details');
    details.className = 'why-details';

    const detSum = document.createElement('summary');
    detSum.textContent = t.whyWorksSummary;

    const detBody = document.createElement('div');
    detBody.className = 'why-details-body';

    const makeLine = (heading, text) => {
      const p = document.createElement('p');
      const st = document.createElement('strong');
      st.textContent = `${heading} `;
      p.append(st, document.createTextNode(text));
      return p;
    };

    const metrics = document.createElement('div');
    metrics.className = 'action-metrics';
    const pills = [
      act.impacts.doseReductionUg > 0 ? `-${act.impacts.doseReductionUg} µg/day PM2.5` : null,
      act.impacts.indoorPm25Drop > 0 ? `-${act.impacts.indoorPm25Drop} µg/m³` : null,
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
      makeLine(t.whyItMattersLabel, act.cause),
      makeLine(t.howItWorksLabel, act.mechanism),
      metrics
    );
    details.append(detSum, detBody);

    card.append(top, summary, directLine, details);
    els.actionsList.appendChild(card);
  }
}

let mapPauseTimer = null;

function setMapActive(active, aq = null) {
  state.mapActive = Boolean(active);
  els.spaceHero.classList.toggle('map-active', state.mapActive);
  if (mapPauseTimer) {
    clearTimeout(mapPauseTimer);
    mapPauseTimer = null;
  }

  if (state.cityMap) {
    if (state.mapActive && aq) {
      state.cityMap.showCity(aq, { startZoom: 9.6, endZoom: 12.4, durationMs: 950 });
    } else {
      state.cityMap.setActive(state.mapActive);
    }
  }

  if (state.globe) {
    if (state.mapActive) {
      // Pause 3D globe loop right after the 0.35s crossfade completes
      mapPauseTimer = setTimeout(() => {
        if (state.mapActive) state.globe?.setPaused(true);
      }, 380);
    } else {
      state.globe.setPaused(false);
    }
  }

  if (els.viewSwitchBtn) {
    els.viewSwitchBtn.classList.toggle('hidden', document.body.classList.contains('orbital-mode'));
    els.viewSwitchBtn.textContent = state.mapActive ? '🌍 3D Globe' : '🗺️ City Map';
  }
}

function enterLocationMode() {
  document.body.classList.remove('orbital-mode');
  document.body.classList.add('location-mode');
  els.detailsDashboard.classList.remove('hidden');
  els.viewSwitchBtn?.classList.remove('hidden');
}

function enterOrbitalMode() {
  const t = getUiText(state.languageCode);
  setMapActive(false);
  document.body.classList.remove('location-mode');
  document.body.classList.add('orbital-mode');
  els.detailsDashboard.classList.add('hidden');
  els.globeLocationDetail.classList.add('hidden');
  els.globeLocationDetail.classList.remove('arrived');
  els.viewSwitchBtn?.classList.add('hidden');
  els.globePhasePill.textContent = t.orbitStatus;
  if (state.globe) {
    state.globe.resetOrbit();
  }
}

async function loadLocationAndPlan({ query, lat, lon, label, animateGlobe = true, resetSelection = true } = {}) {
  const t = getUiText(state.languageCode);
  els.refreshPlanBtn.disabled = true;
  els.refreshPlanBtn.textContent = t.updatingBtn;
  if (animateGlobe) {
    setMapActive(false);
    enterLocationMode();
    if (els.globePhasePill) {
      els.globePhasePill.textContent = `${t.spinningTo} ${label || query || ''}`.trim();
    }
    els.globeLocationDetail.classList.add('hidden');
    els.globeLocationDetail.classList.remove('arrived');
  }
  try {
    const params = new URLSearchParams();
    params.set('lang', state.languageCode);
    if (query) {
      params.set('query', query);
    } else if (Number.isFinite(Number(lat)) && Number.isFinite(Number(lon))) {
      params.set('lat', String(lat));
      params.set('lon', String(lon));
      if (label) params.set('query', label);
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
          zoomTarget: 3.1,
          durationMs: 1500,
          onArrive: () => {
            const curT = getUiText(state.languageCode);
            els.globePhasePill.textContent = `${curT.zoomedInto} ${aqData.airQuality.name} · AQI ${aqData.airQuality.aqi}`;
            // Smooth crossfade from zoomed-in 3D Earth Globe to the actual interactive city street map
            setTimeout(() => {
              setMapActive(true, aqData.airQuality);
              els.globeLocationDetail.classList.remove('hidden');
              els.globeLocationDetail.classList.add('arrived');
            }, 180);
          }
        });
      }
    }

    await refreshTailoredPlan(resetSelection);
  } catch (err) {
    els.executiveSummary.textContent = `Could not load location data: ${err.message}`;
  } finally {
    const curT = getUiText(state.languageCode);
    els.refreshPlanBtn.disabled = false;
    els.refreshPlanBtn.textContent = curT.updatePlanBtn;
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

  if (data.airQuality && data.diurnal) {
    renderAirQuality(data.airQuality, data.diurnal);
  }
  renderBriefing(data);
  renderActionsList();
  recalculateSummaryClientSide();
}

async function handleGeneratePact() {
  const t = getUiText(state.languageCode);
  els.generatePactBtn.disabled = true;
  els.generatePactBtn.textContent = t.generatingBtn;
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
    aud.textContent = `${t.pactForPrefix} ${pact.audience}`;

    const ul = document.createElement('ul');
    for (const pledge of pact.pledges || []) {
      const li = document.createElement('li');
      li.textContent = pledge;
      ul.appendChild(li);
    }

    const imp = document.createElement('p');
    const impStrong = document.createElement('strong');
    impStrong.textContent = `${t.pactImpactPrefix} `;
    imp.append(impStrong, document.createTextNode(pact.estimatedImpact));

    const outreach = document.createElement('div');
    outreach.className = 'outreach-box';
    const msgLabel = document.createElement('strong');
    msgLabel.textContent = `${t.pactMsgPrefix} `;
    const msgText = document.createElement('p');
    msgText.textContent = pact.outreachMessage;

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'btn btn-outline btn-sm';
    copyBtn.textContent = t.copyMsgBtn;
    copyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(pact.outreachMessage);
        copyBtn.textContent = t.copiedMsgBtn;
        setTimeout(() => { copyBtn.textContent = t.copyMsgBtn; }, 1800);
      } catch {
        copyBtn.textContent = t.copyMsgBtn;
      }
    });

    outreach.append(msgLabel, msgText, copyBtn);
    box.append(h4, aud, ul, imp, outreach);
    els.pactOutput.replaceChildren(box);
  } catch (err) {
    els.pactOutput.textContent = `Error: ${err.message}`;
  } finally {
    const curT = getUiText(state.languageCode);
    els.generatePactBtn.disabled = false;
    els.generatePactBtn.textContent = curT.generatePactBtn;
  }
}

function appendInlineFormatted(target, line) {
  const tokenRe = /(\*\*[^*]+\*\*|\*[^*]+\*)/g;
  let lastIndex = 0;
  let match;
  while ((match = tokenRe.exec(line)) !== null) {
    if (match.index > lastIndex) {
      target.appendChild(document.createTextNode(line.slice(lastIndex, match.index)));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      const strong = document.createElement('strong');
      strong.textContent = token.slice(2, -2);
      target.appendChild(strong);
    } else if (token.startsWith('*') && token.endsWith('*')) {
      const em = document.createElement('em');
      em.textContent = token.slice(1, -1);
      target.appendChild(em);
    }
    lastIndex = match.index + token.length;
  }
  if (lastIndex < line.length) {
    target.appendChild(document.createTextNode(line.slice(lastIndex)));
  }
}

function renderMarkdownInto(container, text) {
  const lines = String(text || '').split(/\r?\n/);
  let currentList = null;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      currentList = null;
      continue;
    }

    const bulletMatch = trimmed.match(/^(?:[-•*]|\d+\.)\s+(.*)$/);
    if (bulletMatch) {
      if (!currentList) {
        currentList = document.createElement('ul');
        container.appendChild(currentList);
      }
      const li = document.createElement('li');
      appendInlineFormatted(li, bulletMatch[1]);
      currentList.appendChild(li);
      continue;
    }

    currentList = null;
    const headingText = trimmed.replace(/^#{1,4}\s+/, '');
    const p = document.createElement('p');
    appendInlineFormatted(p, headingText);
    container.appendChild(p);
  }
}

function renderAssistantPayload(bubble, { answer, citations = [], toolTrace = [], focusLocation = null, aiWarning = null }) {
  bubble.replaceChildren();

  if (Array.isArray(toolTrace) && toolTrace.length > 0) {
    const traceRow = document.createElement('div');
    traceRow.className = 'agent-tool-trace';
    for (const stepText of toolTrace) {
      const pill = document.createElement('span');
      pill.className = 'agent-trace-pill';
      pill.textContent = `✦ ${stepText}`;
      traceRow.appendChild(pill);
    }
    bubble.appendChild(traceRow);
  }

  if (aiWarning) {
    const warn = document.createElement('div');
    warn.className = 'chat-warning-note';
    warn.textContent = aiWarning;
    bubble.appendChild(warn);
  }

  const richBody = document.createElement('div');
  richBody.className = 'chat-rich-body';
  renderMarkdownInto(richBody, answer);
  bubble.appendChild(richBody);

  if (focusLocation && focusLocation.name && Number.isFinite(Number(focusLocation.lat))) {
    const flyBtn = document.createElement('button');
    flyBtn.type = 'button';
    flyBtn.className = 'agent-map-action-btn';
    flyBtn.textContent = `🌍 Show ${focusLocation.name} on Globe / Map`;
    flyBtn.addEventListener('click', () => {
      state.cityId = 'custom';
      els.heroSearchInput.value = focusLocation.name;
      loadLocationAndPlan({
        lat: focusLocation.lat,
        lon: focusLocation.lon,
        label: focusLocation.name,
        animateGlobe: true
      });
    });
    bubble.appendChild(flyBtn);
  }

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
}

function appendChatMessage(role, text, citations = []) {
  const bubble = document.createElement('div');
  bubble.className = `chat-msg ${role}`;
  if (role === 'assistant') {
    renderAssistantPayload(bubble, { answer: text, citations });
  } else {
    bubble.textContent = text;
  }

  els.chatLog.appendChild(bubble);
  els.chatLog.scrollTop = els.chatLog.scrollHeight;
  return bubble;
}

function renderStreamingState(bubble, { toolTrace = [], text = '', statusNote = '' }) {
  bubble.replaceChildren();
  if (Array.isArray(toolTrace) && toolTrace.length > 0) {
    const traceRow = document.createElement('div');
    traceRow.className = 'agent-tool-trace';
    for (const stepText of toolTrace) {
      const pill = document.createElement('span');
      pill.className = 'agent-trace-pill';
      pill.textContent = `✦ ${stepText}`;
      traceRow.appendChild(pill);
    }
    bubble.appendChild(traceRow);
  }
  const body = document.createElement('div');
  body.className = 'chat-rich-body';
  if (text) {
    renderMarkdownInto(body, text);
  } else {
    const p = document.createElement('p');
    p.textContent = statusNote || 'AI Agent thinking & running live tools...';
    body.appendChild(p);
  }
  bubble.appendChild(body);
  els.chatLog.scrollTop = els.chatLog.scrollHeight;
}

async function consumeChatSse(res, handlers) {
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let currentEvent = 'message';

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';

    for (const line of lines) {
      if (line.startsWith('event:')) {
        currentEvent = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        const jsonStr = line.slice(5).trim();
        if (!jsonStr) continue;
        try {
          const payload = JSON.parse(jsonStr);
          handlers[currentEvent]?.(payload);
        } catch {
          // Ignore malformed heartbeat
        }
      } else if (line.trim() === '') {
        currentEvent = 'message';
      }
    }
  }
}

async function sendChatQuestion(question) {
  const trimmed = question.trim();
  if (!trimmed) return;
  appendChatMessage('user', trimmed);
  els.chatInput.value = '';
  els.chatSubmitBtn.disabled = true;

  let liveTrace = [];
  let streamedText = '';
  let finalData = null;

  const thinkingBubble = appendChatMessage('assistant', 'AI Agent running real-time tools...');

  try {
    const res = await fetch('/api/chat/stream', {
      method: 'POST',
      headers: apiHeaders(),
      body: JSON.stringify({
        message: trimmed,
        profile: readProfile(),
        airQuality: state.airQuality,
        conversationId: state.conversationId,
        previousInteractionId: state.previousInteractionId,
        language: getLanguageMeta(state.languageCode),
        enableSearch: state.enableSearch
      })
    });

    if (!res.ok || !res.body) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || 'Advisor error');
    }

    await consumeChatSse(res, {
      trace: (ev) => {
        liveTrace = Array.isArray(ev.toolTrace) ? ev.toolTrace : [...liveTrace, ev.step].filter(Boolean);
        renderStreamingState(thinkingBubble, {
          toolTrace: liveTrace,
          text: streamedText,
          statusNote: 'Synthesizing real-time response...'
        });
      },
      delta: (ev) => {
        if (ev?.text) {
          streamedText += ev.text;
          renderStreamingState(thinkingBubble, {
            toolTrace: liveTrace,
            text: streamedText
          });
        }
      },
      done: (ev) => {
        finalData = ev;
      },
      error: (ev) => {
        throw new Error(ev?.error || 'Stream interrupted');
      }
    });

    if (!finalData) {
      throw new Error('Empty response from advisor');
    }

    if (finalData.interactionId) {
      state.previousInteractionId = finalData.interactionId;
    }
    if (finalData.conversationId) {
      state.conversationId = finalData.conversationId;
    }

    let finalAnswer = finalData.answer;
    let activeProvider = finalData.provider;
    let activeMode = finalData.mode;

    // If server had no external LLM key, stream real-time generative tokens via On-Device Browser Neural AI when ready
    if (finalData.needsClientLlm && state.browserAi) {
      if (!state.browserAi.isReady()) {
        state.browserAi.warmup();
      } else {
        try {
          let neuralText = '';
          const neuralRes = await state.browserAi.streamAnswer({
            question: trimmed,
            toolFactsSummary: finalData.toolFactsSummary || finalData.answer,
            history: state.chatHistory,
            language: getLanguageMeta(state.languageCode),
            onDelta: (chunk) => {
              neuralText += chunk;
              renderStreamingState(thinkingBubble, {
                toolTrace: finalData.toolTrace || liveTrace,
                text: neuralText
              });
            }
          });
          if (neuralRes?.text) {
            finalAnswer = neuralRes.text;
            activeProvider = neuralRes.provider;
            activeMode = 'ai_agent_llm';
          }
        } catch {
          // Keep live tool-agent answer smoothly
        }
      }
    }

    state.chatHistory.push({ role: 'user', content: trimmed });
    state.chatHistory.push({ role: 'assistant', content: finalAnswer });
    if (state.chatHistory.length > 12) {
      state.chatHistory = state.chatHistory.slice(-12);
    }

    updateModeBadge(activeMode, activeProvider);

    renderAssistantPayload(thinkingBubble, {
      answer: finalAnswer,
      citations: finalData.citations || [],
      toolTrace: finalData.toolTrace || liveTrace,
      focusLocation: finalData.focusLocation || null,
      aiWarning: finalData.aiWarning || null
    });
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

function translateSelectOptions(selectEl, optionMap) {
  if (!selectEl || !optionMap) return;
  for (const opt of selectEl.options) {
    if (optionMap[opt.value]) {
      opt.textContent = optionMap[opt.value];
    }
  }
}

function applyLanguage(code, { refreshPlan = false } = {}) {
  const meta = getLanguageMeta(code);
  const t = getUiText(meta.code);
  state.languageCode = meta.code;
  localStorage.setItem('clearhearth_lang', meta.code);

  document.documentElement.lang = meta.code;
  document.documentElement.dir = meta.rtl ? 'rtl' : 'ltr';

  els.heroSearchInput.placeholder = t.searchPlaceholder;
  els.locateBtn.textContent = t.locateBtn;
  els.assistantBtnLabel.textContent = t.aiAssistantBtn;
  if (document.body.classList.contains('orbital-mode')) {
    els.globePhasePill.textContent = t.orbitStatus;
  } else if (state.airQuality) {
    els.globePhasePill.textContent = `${t.zoomedInto} ${state.airQuality.name} · AQI ${state.airQuality.aqi}`;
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

  // Telemetry & Curve
  els.wxLabel.textContent = t.wxLabel;
  els.driversLabel.textContent = t.driversLabel;
  els.curveEyebrow.textContent = t.curveEyebrow;
  els.curveHeading.textContent = t.curveHeading;
  els.bestAiringPrefix.textContent = t.bestAiringPrefix;
  els.chartCaption.textContent = t.chartCaption;

  // Profile form labels & dropdown options
  els.profileEyebrow.textContent = t.profileEyebrow;
  els.profileHeading.textContent = t.profileHeading;
  els.refreshPlanBtn.textContent = t.updatePlanBtn;
  els.householdSizeLabel.textContent = t.householdSizeLabel;
  els.dwellingTypeLabel.textContent = t.dwellingTypeLabel;
  els.hasChildrenLabel.textContent = t.hasChildrenLabel;
  els.hasSeniorsLabel.textContent = t.hasSeniorsLabel;
  els.commuteModeLabel.textContent = t.commuteModeLabel;
  els.commuteKmLabelPrefix.textContent = t.commuteKmLabel;
  els.commuteKmUnit.textContent = t.kmUnit;
  els.heatingSourceLabel.textContent = t.heatingSourceLabel;
  els.cookingFuelLabel.textContent = t.cookingFuelLabel;
  els.moreHomeSummary.textContent = t.moreHomeSummary;
  els.indoorCombustionLabel.textContent = t.indoorCombustionLabel;
  els.windowSealLabel.textContent = t.windowSealLabel;
  els.filtrationLabel.textContent = t.filtrationLabel;
  els.budgetTierLabel.textContent = t.budgetTierLabel;

  translateSelectOptions(els.dwellingType, t.dwellingOptions);
  translateSelectOptions(els.commuteMode, t.commuteOptions);
  translateSelectOptions(els.heatingSource, t.heatingOptions);
  translateSelectOptions(els.cookingFuel, t.cookingOptions);
  translateSelectOptions(els.windowSeal, t.sealOptions);
  translateSelectOptions(els.filtration, t.filtrationOptions);
  translateSelectOptions(els.budgetTier, t.budgetOptions);
  translateSelectOptions(els.pactTypeSelect, t.pactOptions);

  // Impact & Briefing
  els.impactEyebrow.textContent = t.impactEyebrow;
  els.impactHeading.textContent = t.impactHeading;
  els.choicesActiveSuffix.textContent = t.choicesActiveSuffix;
  els.statIndoorLabel.textContent = t.statIndoorLabel;
  els.statDoseLabel.textContent = t.statDoseLabel;
  els.statCommunityLabel.textContent = t.statCommunityLabel;
  els.statBlockLabel.textContent = t.statBlockLabel;
  els.briefingHeading.textContent = t.briefingHeading;
  els.ruralTipTitle.textContent = t.ruralTipTitle;
  els.ruralTipBody.textContent = t.ruralTipBody;

  els.tabRoutine.textContent = t.tabRoutine;
  els.tabIndoor.textContent = t.tabIndoor;
  els.tabAlternative.textContent = t.tabAlternative;
  els.tabCommunity.textContent = t.tabCommunity;
  els.pactHeading.textContent = t.pactHeading;
  els.pactSub.textContent = t.pactSub;
  els.generatePactBtn.textContent = t.generatePactBtn;

  if (els.chatLog.children.length <= 1) {
    els.chatLog.replaceChildren();
    appendChatMessage('assistant', t.welcomeChat);
  }

  if (refreshPlan && state.airQuality) {
    state.previousInteractionId = null;
    loadLocationAndPlan({
      lat: state.airQuality.cityId === 'custom' ? state.airQuality.lat : undefined,
      lon: state.airQuality.cityId === 'custom' ? state.airQuality.lon : undefined,
      label: state.airQuality.name,
      animateGlobe: false,
      resetSelection: false
    }).then(() => {
      if (state.activeTab === 'community') {
        handleGeneratePact();
      } else {
        els.pactOutput.replaceChildren();
      }
    });
  }
}

function setAssistantOpen(open) {
  els.floatingAssistantPanel.classList.toggle('hidden', !open);
  els.toggleAssistantBtn.setAttribute('aria-expanded', String(open));
  if (open) {
    els.chatInput.focus();
    if (state.browserAi && !state.agentConfigured && !state.userLlmKey) {
      state.browserAi.warmup();
    }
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
  if (state.cityMap) {
    state.cityMap.setTheme(state.theme);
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

  const handleCitySearch = (rawQuery) => {
    const q = rawQuery.trim();
    if (!q) return;
    els.heroSearchInput.value = q;
    state.cityId = 'custom';
    state.previousInteractionId = null;
    loadLocationAndPlan({ query: q, animateGlobe: true });
  };

  els.heroSearchForm.addEventListener('submit', (e) => {
    e.preventDefault();
    handleCitySearch(els.heroSearchInput.value);
  });

  els.viewSwitchBtn.addEventListener('click', () => {
    if (state.mapActive) {
      setMapActive(false);
    } else if (state.airQuality) {
      setMapActive(true, state.airQuality);
    }
  });

  els.globeZoomInBtn.addEventListener('click', () => {
    if (state.mapActive && state.cityMap) state.cityMap.zoomBy(0.9);
    else if (state.globe) state.globe.setZoom(state.globe.zoom * 1.28);
  });

  els.globeZoomOutBtn.addEventListener('click', () => {
    if (state.mapActive && state.cityMap) state.cityMap.zoomBy(-0.9);
    else if (state.globe) state.globe.setZoom(state.globe.zoom / 1.28);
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
    state.chatHistory = [];
    state.conversationId = `conv_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    els.chatLog.replaceChildren();
    appendChatMessage(
      'assistant',
      getUiText(state.languageCode).welcomeChat
    );
  });

  if (els.toggleAgentKeyBtn && els.agentKeyBar) {
    els.toggleAgentKeyBtn.addEventListener('click', () => {
      const willOpen = els.agentKeyBar.classList.contains('hidden');
      els.agentKeyBar.classList.toggle('hidden', !willOpen);
      els.toggleAgentKeyBtn.setAttribute('aria-expanded', String(willOpen));
      if (willOpen) {
        els.agentKeyInput.value = state.userLlmKey ? '••••••••••••' : '';
        els.agentKeyInput.focus();
      }
    });

    els.saveAgentKeyBtn.addEventListener('click', () => {
      const raw = els.agentKeyInput.value.trim();
      if (raw && !raw.startsWith('••')) {
        state.userLlmKey = raw;
        sessionStorage.setItem('clearhearth_llm_key', raw);
        updateModeBadge('ai_agent_llm', 'Custom API Key');
      }
      els.agentKeyBar.classList.add('hidden');
      els.toggleAgentKeyBtn.setAttribute('aria-expanded', 'false');
    });

    els.clearAgentKeyBtn.addEventListener('click', () => {
      state.userLlmKey = '';
      sessionStorage.removeItem('clearhearth_llm_key');
      els.agentKeyInput.value = '';
      updateModeBadge(state.agentConfigured ? 'ai_agent_llm' : 'ai_agent_tools', state.agentProviderName);
      els.agentKeyBar.classList.add('hidden');
    });
  }
}

async function init() {
  state.browserAi = new BrowserNeuralAgent({
    onStatus: (status) => {
      if (state.agentConfigured || state.userLlmKey) return;
      if (status.state === 'loading') {
        state.browserAiLabel = status.label || 'Warming Neural AI...';
        updateModeBadge('ai_agent_tools', state.browserAiLabel);
      } else if (status.state === 'ready') {
        state.browserAiLabel = status.label || 'On-Device Neural AI';
        updateModeBadge('ai_agent_llm', state.browserAiLabel);
      }
    }
  });
  state.browserAi.checkNativeNano();

  state.cityMap = new CityMap(els.cityMapCanvas, { theme: state.theme });
  state.globe = new EarthGlobe(els.earthGlobeCanvas, {
    onMarkerSelect: (marker) => {
      if (marker.id) {
        state.cityId = marker.id;
        state.previousInteractionId = null;
        loadLocationAndPlan({ label: marker.name, animateGlobe: true });
      } else {
        state.cityId = 'custom';
        state.previousInteractionId = null;
        loadLocationAndPlan({ query: marker.name, animateGlobe: true });
      }
    },
    onCountrySelect: (country) => {
      state.cityId = 'custom';
      state.previousInteractionId = null;
      els.heroSearchInput.value = country.name;
      loadLocationAndPlan({
        lat: country.lat,
        lon: country.lon,
        label: country.name,
        animateGlobe: true
      });
    },
    onAnimationState: ({ phase, target }) => {
      const t = getUiText(state.languageCode);
      if (phase === 'orbit') {
        els.globePhasePill.textContent = t.orbitStatus;
      } else if (phase === 'spinning' && target) {
        els.globePhasePill.textContent = `${t.spinningTo} ${target.name}...`;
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
    state.agentConfigured = Boolean(health.agentConfigured);
    state.agentProviderName = health.agentProvider || 'ClearHearth Tool Agent';
    const presetsData = await presetsRes.json();
    state.presets = Array.isArray(presetsData.presets) ? presetsData.presets : [];
    state.globe.setMarkers(state.presets);
  } catch {
    state.serverGeminiConfigured = false;
    state.agentConfigured = false;
  }

  updateModeBadge(
    state.agentConfigured || state.userLlmKey ? 'ai_agent_llm' : 'ai_agent_tools',
    state.userLlmKey ? 'Custom API Key' : state.agentProviderName
  );

  // Pause hero globe/map rendering completely when scrolled down to dashboard
  if (typeof IntersectionObserver !== 'undefined' && els.spaceHero) {
    const heroObserver = new IntersectionObserver(
      (entries) => {
        const visible = entries[0]?.isIntersecting !== false;
        if (state.globe) {
          state.globe.setPaused(!visible || state.mapActive);
        }
        if (state.cityMap) {
          state.cityMap.setViewportPaused(!visible);
        }
      },
      { threshold: 0.05 }
    );
    heroObserver.observe(els.spaceHero);
  }

  // Keep-alive ping every 13 minutes so Render free tier stays warm while open
  setInterval(() => {
    fetch('/api/ping', { cache: 'no-store' }).catch(() => {});
  }, 13 * 60 * 1000);

  // Preload baseline air data quietly without revealing details until user searches
  await loadLocationAndPlan({ animateGlobe: false });
}

init();
