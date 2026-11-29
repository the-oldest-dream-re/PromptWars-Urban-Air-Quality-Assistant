import { EarthGlobe } from '/globe.js';
import { CityMap } from '/city-map.js';
import { INDIAN_LANGUAGES, getLanguageMeta, getUiText } from '/i18n.js';
import { BrowserNeuralAgent } from '/browser-ai.js';
import { renderStreamingState, renderAssistantPayload, consumeChatSse } from '/chat-view.js';
import {
  formatCoords,
  renderDiurnalSvg,
  renderImpactSummary,
  renderBriefingView,
  renderActionsView,
  renderPactBox
} from '/dashboard-view.js';

const state = {
  cityId: 'delhi',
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
  return {
    'Content-Type': 'application/json',
    ...(state.userLlmKey ? { 'x-user-llm-key': state.userLlmKey } : {})
  };
}

function readProfile() {
  return {
    cityId: state.cityId,
    cityName: state.airQuality?.name || 'New Delhi (NCR)',
    householdSize: Number(document.getElementById('householdSize').value || 4),
    dwellingType: els.dwellingType.value,
    hasChildren: document.getElementById('hasChildren').checked,
    hasSeniorsOrAsthma: document.getElementById('hasSeniorsOrAsthma').checked,
    indoorCombustion: document.getElementById('indoorCombustion').checked,
    windowSeal: els.windowSeal.value,
    commuteMode: els.commuteMode.value,
    commuteKmPerDay: Number(els.commuteKmPerDay.value || 18),
    heatingSource: els.heatingSource.value,
    cookingFuel: els.cookingFuel.value,
    filtration: els.filtration.value,
    budgetTier: els.budgetTier.value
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

function flyToLocation(loc) {
  state.cityId = 'custom';
  els.heroSearchInput.value = loc.name;
  loadLocationAndPlan({ lat: loc.lat, lon: loc.lon, label: loc.name, animateGlobe: true });
}

function renderAirQuality(aq, diurnal) {
  state.airQuality = aq;
  state.diurnal = diurnal;
  const t = getUiText(state.languageCode);

  els.aqSourceLabel.textContent = aq.source === 'live_open_meteo' ? t.aqSourceLive : t.aqSourcePreset;
  els.aqCityTitle.textContent = aq.country && !aq.name.includes(aq.country) ? `${aq.name}, ${aq.country}` : aq.name;
  els.aqClimateNote.textContent = aq.climateNote || '';

  const cat = aq.category || { label: 'Moderate', color: '#ca8a04', bg: '#fef9c3' };
  const localizedCat = t.aqiTiers?.[cat.tier] || cat.label;
  els.aqiPill.style.background = cat.bg;
  els.aqiPill.style.color = cat.color;
  els.aqiValue.textContent = aq.aqi;
  els.aqiLabel.textContent = localizedCat;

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
  renderDiurnalSvg(els.diurnalChartContainer, diurnal, state.theme);

  els.globeCoordsLabel.textContent = formatCoords(aq.lat, aq.lon);
  els.globeDetailTitle.textContent = aq.country && !aq.name.includes(aq.country) ? `${aq.name}, ${aq.country}` : aq.name;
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

function syncSummaryAndActions() {
  const t = getUiText(state.languageCode);
  renderActionsView(els, {
    activeTab: state.activeTab,
    actions: state.actions,
    selectedIds: state.selectedIds,
    t,
    onToggleAction: (id, checked) => {
      if (checked) state.selectedIds.add(id);
      else state.selectedIds.delete(id);
      renderImpactSummary(els, state.baseline, state.actions, state.selectedIds, t);
    }
  });
  renderImpactSummary(els, state.baseline, state.actions, state.selectedIds, t);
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
    if (state.mapActive && aq) state.cityMap.showCity(aq, { startZoom: 9.6, endZoom: 12.4, durationMs: 950 });
    else state.cityMap.setActive(state.mapActive);
  }
  if (state.globe) {
    if (state.mapActive) {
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
  setMapActive(false);
  document.body.classList.remove('location-mode');
  document.body.classList.add('orbital-mode');
  els.detailsDashboard.classList.add('hidden');
  els.globeLocationDetail.classList.add('hidden');
  els.globeLocationDetail.classList.remove('arrived');
  els.viewSwitchBtn?.classList.add('hidden');
  els.globePhasePill.textContent = getUiText(state.languageCode).orbitStatus;
  state.globe?.resetOrbit();
}

async function loadLocationAndPlan({ query, lat, lon, label, animateGlobe = true, resetSelection = true } = {}) {
  const t = getUiText(state.languageCode);
  els.refreshPlanBtn.disabled = true;
  els.refreshPlanBtn.textContent = t.updatingBtn;
  if (animateGlobe) {
    setMapActive(false);
    enterLocationMode();
    els.globePhasePill.textContent = `${t.spinningTo} ${label || query || ''}`.trim();
    els.globeLocationDetail.classList.add('hidden');
    els.globeLocationDetail.classList.remove('arrived');
  }
  try {
    const params = new URLSearchParams({ lang: state.languageCode });
    if (query) params.set('query', query);
    else if (Number.isFinite(Number(lat)) && Number.isFinite(Number(lon))) {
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
      const exists = state.presets.some((m) => Math.abs(m.lat - aqData.airQuality.lat) < 0.25 && Math.abs(m.lon - aqData.airQuality.lon) < 0.25);
      state.globe.setMarkers(exists ? state.presets : [...state.presets, aqData.airQuality]);
      if (animateGlobe) {
        state.globe.focusLocation(aqData.airQuality, {
          zoomTarget: 3.1,
          durationMs: 1500,
          onArrive: () => {
            const curT = getUiText(state.languageCode);
            els.globePhasePill.textContent = `${curT.zoomedInto} ${aqData.airQuality.name} · AQI ${aqData.airQuality.aqi}`;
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
    els.refreshPlanBtn.disabled = false;
    els.refreshPlanBtn.textContent = getUiText(state.languageCode).updatePlanBtn;
  }
}

async function refreshTailoredPlan(resetSelection = false) {
  const res = await fetch('/api/plan', {
    method: 'POST',
    headers: apiHeaders(),
    body: JSON.stringify({
      profile: readProfile(),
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
  if (resetSelection || state.selectedIds.size === 0) state.selectedIds = new Set(data.selectedIds);
  if (data.airQuality && data.diurnal) renderAirQuality(data.airQuality, data.diurnal);
  renderBriefingView(els, data, getUiText(state.languageCode));
  syncSummaryAndActions();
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
    renderPactBox(els.pactOutput, data.pact, t);
  } catch (err) {
    els.pactOutput.textContent = `Error: ${err.message}`;
  } finally {
    els.generatePactBtn.disabled = false;
    els.generatePactBtn.textContent = getUiText(state.languageCode).generatePactBtn;
  }
}

function appendChatMessage(role, text, citations = []) {
  const bubble = document.createElement('div');
  bubble.className = `chat-msg ${role}`;
  if (role === 'assistant') renderAssistantPayload(bubble, { answer: text, citations, onFocusLocation: flyToLocation });
  else bubble.textContent = text;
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
        renderStreamingState(thinkingBubble, { toolTrace: liveTrace, text: streamedText, statusNote: 'Synthesizing real-time response...' });
        els.chatLog.scrollTop = els.chatLog.scrollHeight;
      },
      delta: (ev) => {
        if (ev?.text) {
          streamedText += ev.text;
          renderStreamingState(thinkingBubble, { toolTrace: liveTrace, text: streamedText });
          els.chatLog.scrollTop = els.chatLog.scrollHeight;
        }
      },
      done: (ev) => { finalData = ev; },
      error: (ev) => { throw new Error(ev?.error || 'Stream interrupted'); }
    });
    if (!finalData) throw new Error('Empty response from advisor');

    state.previousInteractionId = finalData.interactionId || state.previousInteractionId;
    state.conversationId = finalData.conversationId || state.conversationId;

    let finalAnswer = finalData.answer;
    let activeProvider = finalData.provider;
    let activeMode = finalData.mode;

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
              renderStreamingState(thinkingBubble, { toolTrace: finalData.toolTrace || liveTrace, text: neuralText });
              els.chatLog.scrollTop = els.chatLog.scrollHeight;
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

    state.chatHistory = [...state.chatHistory, { role: 'user', content: trimmed }, { role: 'assistant', content: finalAnswer }].slice(-12);
    updateModeBadge(activeMode, activeProvider);
    renderAssistantPayload(thinkingBubble, {
      answer: finalAnswer,
      citations: finalData.citations || [],
      toolTrace: finalData.toolTrace || liveTrace,
      focusLocation: finalData.focusLocation || null,
      aiWarning: finalData.aiWarning || null,
      onFocusLocation: flyToLocation
    });
  } catch (err) {
    thinkingBubble.textContent = `Could not reach advisor: ${err.message}`;
  } finally {
    els.chatSubmitBtn.disabled = false;
    els.chatLog.scrollTop = els.chatLog.scrollHeight;
  }
}

function applyLanguage(code, { refreshPlan = false } = {}) {
  const meta = getLanguageMeta(code);
  const t = getUiText(meta.code);
  state.languageCode = meta.code;
  localStorage.setItem('clearhearth_lang', meta.code);
  document.documentElement.lang = meta.code;
  document.documentElement.dir = meta.rtl ? 'rtl' : 'ltr';

  const textMap = [
    [els.locateBtn, t.locateBtn], [els.assistantBtnLabel, t.aiAssistantBtn],
    [els.globeOrbitQuickBtn, t.orbitBtn], [els.globeResetBtn, t.resetOrbitBtn],
    [els.fullPlanBtn, t.fullPlanBtn], [els.assistantTitleHeading, t.assistantTitle],
    [els.resetChatBtn, t.newThreadBtn], [els.chatSubmitBtn, t.askBtn],
    [els.promptWindows, t.promptWindows], [els.promptPurifier, t.promptPurifier],
    [els.promptKids, t.promptKids], [els.promptCooking, t.promptCooking],
    [els.detailPm25Label, t.pm25Label], [els.detailNo2Label, t.no2Label],
    [els.detailInvLabel, t.inversionLabel], [els.detailWinLabel, t.bestWindowLabel],
    [els.wxLabel, t.wxLabel], [els.driversLabel, t.driversLabel],
    [els.curveEyebrow, t.curveEyebrow], [els.curveHeading, t.curveHeading],
    [els.bestAiringPrefix, t.bestAiringPrefix], [els.chartCaption, t.chartCaption],
    [els.profileEyebrow, t.profileEyebrow], [els.profileHeading, t.profileHeading],
    [els.refreshPlanBtn, t.updatePlanBtn], [els.householdSizeLabel, t.householdSizeLabel],
    [els.dwellingTypeLabel, t.dwellingTypeLabel], [els.hasChildrenLabel, t.hasChildrenLabel],
    [els.hasSeniorsLabel, t.hasSeniorsLabel], [els.commuteModeLabel, t.commuteModeLabel],
    [els.commuteKmLabelPrefix, t.commuteKmLabel], [els.commuteKmUnit, t.kmUnit],
    [els.heatingSourceLabel, t.heatingSourceLabel], [els.cookingFuelLabel, t.cookingFuelLabel],
    [els.moreHomeSummary, t.moreHomeSummary], [els.indoorCombustionLabel, t.indoorCombustionLabel],
    [els.windowSealLabel, t.windowSealLabel], [els.filtrationLabel, t.filtrationLabel],
    [els.budgetTierLabel, t.budgetTierLabel], [els.impactEyebrow, t.impactEyebrow],
    [els.impactHeading, t.impactHeading], [els.choicesActiveSuffix, t.choicesActiveSuffix],
    [els.statIndoorLabel, t.statIndoorLabel], [els.statDoseLabel, t.statDoseLabel],
    [els.statCommunityLabel, t.statCommunityLabel], [els.statBlockLabel, t.statBlockLabel],
    [els.briefingHeading, t.briefingHeading], [els.ruralTipTitle, t.ruralTipTitle],
    [els.ruralTipBody, t.ruralTipBody], [els.tabRoutine, t.tabRoutine],
    [els.tabIndoor, t.tabIndoor], [els.tabAlternative, t.tabAlternative],
    [els.tabCommunity, t.tabCommunity], [els.pactHeading, t.pactHeading],
    [els.pactSub, t.pactSub], [els.generatePactBtn, t.generatePactBtn]
  ];
  for (const [el, val] of textMap) if (el) el.textContent = val;
  els.heroSearchInput.placeholder = t.searchPlaceholder;
  els.chatInput.placeholder = t.askPlaceholder;
  els.globePhasePill.textContent = document.body.classList.contains('orbital-mode')
    ? t.orbitStatus
    : (state.airQuality ? `${t.zoomedInto} ${state.airQuality.name} · AQI ${state.airQuality.aqi}` : t.orbitStatus);

  for (const [sel, opts] of [
    [els.dwellingType, t.dwellingOptions], [els.commuteMode, t.commuteOptions],
    [els.heatingSource, t.heatingOptions], [els.cookingFuel, t.cookingOptions],
    [els.windowSeal, t.sealOptions], [els.filtration, t.filtrationOptions],
    [els.budgetTier, t.budgetOptions], [els.pactTypeSelect, t.pactOptions]
  ]) {
    if (sel && opts) for (const o of sel.options) if (opts[o.value]) o.textContent = opts[o.value];
  }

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
    }).then(() => (state.activeTab === 'community' ? handleGeneratePact() : els.pactOutput.replaceChildren()));
  }
}

function setAssistantOpen(open, { restoreFocus = false } = {}) {
  els.floatingAssistantPanel.classList.toggle('hidden', !open);
  els.toggleAssistantBtn.setAttribute('aria-expanded', String(open));
  if (open) {
    els.chatInput.focus();
    if (state.browserAi && !state.agentConfigured && !state.userLlmKey) state.browserAi.warmup();
  } else if (restoreFocus) {
    els.toggleAssistantBtn.focus();
  }
}

function applyTheme(theme) {
  const isDark = theme !== 'light';
  state.theme = isDark ? 'dark' : 'light';
  localStorage.setItem('clearhearth_theme', state.theme);
  document.body.classList.toggle('dark-theme', isDark);
  els.themeToggleBtn.textContent = isDark ? '☀️' : '🌙';
  els.themeToggleBtn.title = isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode';
  state.cityMap?.setTheme(state.theme);
  if (state.diurnal) renderDiurnalSvg(els.diurnalChartContainer, state.diurnal, state.theme);
}

function setupEventListeners() {
  els.themeToggleBtn.addEventListener('click', () => applyTheme(state.theme === 'dark' ? 'light' : 'dark'));
  els.languageSelect.addEventListener('change', () => applyLanguage(els.languageSelect.value, { refreshPlan: true }));
  els.toggleAssistantBtn.addEventListener('click', () => setAssistantOpen(els.floatingAssistantPanel.classList.contains('hidden')));
  els.closeAssistantBtn.addEventListener('click', () => setAssistantOpen(false, { restoreFocus: true }));

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !els.floatingAssistantPanel.classList.contains('hidden')) {
      setAssistantOpen(false, { restoreFocus: true });
    }
  });

  els.heroSearchForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const q = els.heroSearchInput.value.trim();
    if (!q) return;
    state.cityId = 'custom';
    state.previousInteractionId = null;
    loadLocationAndPlan({ query: q, animateGlobe: true });
  });

  els.viewSwitchBtn.addEventListener('click', () => (state.mapActive ? setMapActive(false) : state.airQuality && setMapActive(true, state.airQuality)));
  els.globeZoomInBtn.addEventListener('click', () => (state.mapActive ? state.cityMap?.zoomBy(0.9) : state.globe?.setZoom(state.globe.zoom * 1.28)));
  els.globeZoomOutBtn.addEventListener('click', () => (state.mapActive ? state.cityMap?.zoomBy(-0.9) : state.globe?.setZoom(state.globe.zoom / 1.28)));
  els.globeResetBtn.addEventListener('click', enterOrbitalMode);
  els.globeOrbitQuickBtn.addEventListener('click', enterOrbitalMode);
  els.commuteKmPerDay.addEventListener('input', () => { els.kmReadout.textContent = els.commuteKmPerDay.value; });
  els.refreshPlanBtn.addEventListener('click', () => refreshTailoredPlan(true));
  els.profileForm.addEventListener('change', () => refreshTailoredPlan(true));

  const tabBtns = Array.from(document.querySelectorAll('.tab-btn'));
  const activateTab = (btn) => {
    tabBtns.forEach((b) => { b.classList.remove('active'); b.setAttribute('aria-selected', 'false'); });
    btn.classList.add('active');
    btn.setAttribute('aria-selected', 'true');
    state.activeTab = btn.dataset.tab;
    if (state.activeTab !== 'community') els.actionsList.setAttribute('aria-labelledby', btn.id);
    syncSummaryAndActions();
    if (state.activeTab === 'community' && !els.pactOutput.hasChildNodes()) handleGeneratePact();
  };
  tabBtns.forEach((btn, idx) => {
    btn.addEventListener('click', () => activateTab(btn));
    btn.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      e.preventDefault();
      const next = tabBtns[(idx + (e.key === 'ArrowRight' ? 1 : -1) + tabBtns.length) % tabBtns.length];
      next.focus();
      activateTab(next);
    });
  });

  els.generatePactBtn.addEventListener('click', handleGeneratePact);
  els.chatForm.addEventListener('submit', (e) => { e.preventDefault(); sendChatQuestion(els.chatInput.value); });
  document.querySelectorAll('.prompt-chip').forEach((chip) => chip.addEventListener('click', () => sendChatQuestion(chip.dataset.prompt || chip.textContent)));

  els.resetChatBtn.addEventListener('click', () => {
    state.previousInteractionId = null;
    state.chatHistory = [];
    state.conversationId = `conv_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    els.chatLog.replaceChildren();
    appendChatMessage('assistant', getUiText(state.languageCode).welcomeChat);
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
      if (status.state === 'loading') updateModeBadge('ai_agent_tools', status.label || 'Warming Neural AI...');
      else if (status.state === 'ready') updateModeBadge('ai_agent_llm', status.label || 'On-Device Neural AI');
    }
  });
  state.browserAi.checkNativeNano();

  state.cityMap = new CityMap(els.cityMapCanvas, { theme: state.theme });
  state.globe = new EarthGlobe(els.earthGlobeCanvas, {
    onMarkerSelect: (marker) => {
      state.cityId = marker.id || 'custom';
      state.previousInteractionId = null;
      loadLocationAndPlan(marker.id ? { label: marker.name, animateGlobe: true } : { query: marker.name, animateGlobe: true });
    },
    onCountrySelect: (country) => {
      state.cityId = 'custom';
      state.previousInteractionId = null;
      els.heroSearchInput.value = country.name;
      loadLocationAndPlan({ lat: country.lat, lon: country.lon, label: country.name, animateGlobe: true });
    },
    onAnimationState: ({ phase, target }) => {
      const t = getUiText(state.languageCode);
      if (phase === 'orbit') els.globePhasePill.textContent = t.orbitStatus;
      else if (phase === 'spinning' && target) els.globePhasePill.textContent = `${t.spinningTo} ${target.name}...`;
    }
  });

  els.languageSelect.replaceChildren();
  for (const lang of INDIAN_LANGUAGES) {
    const opt = document.createElement('option');
    opt.value = lang.code;
    opt.textContent = lang.nativeName;
    els.languageSelect.appendChild(opt);
  }
  els.languageSelect.value = state.languageCode;

  applyTheme(state.theme);
  setupEventListeners();
  applyLanguage(state.languageCode, { refreshPlan: false });

  try {
    const [healthRes, presetsRes] = await Promise.all([fetch('/api/health'), fetch('/api/presets')]);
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

  updateModeBadge(state.agentConfigured || state.userLlmKey ? 'ai_agent_llm' : 'ai_agent_tools', state.userLlmKey ? 'Custom API Key' : state.agentProviderName);

  if (typeof IntersectionObserver !== 'undefined' && els.spaceHero) {
    new IntersectionObserver(
      (entries) => {
        const visible = entries[0]?.isIntersecting !== false;
        state.globe?.setPaused(!visible || state.mapActive);
        state.cityMap?.setViewportPaused(!visible);
      },
      { threshold: 0.05 }
    ).observe(els.spaceHero);
  }

  setInterval(() => { fetch('/api/ping', { cache: 'no-store' }).catch(() => {}); }, 13 * 60 * 1000);
  await loadLocationAndPlan({ animateGlobe: false });
}

init();
