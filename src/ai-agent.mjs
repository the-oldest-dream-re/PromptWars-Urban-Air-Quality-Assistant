import {
  normalizeProfile,
  buildDiurnalSchedule,
  computeBaselineMetrics,
  generateActionCatalog,
  summarizeSelectedImpact,
  generateOfflineChatReply,
  getAqiCategory
} from './impact-engine.mjs';
import { getAirQualityForLocation } from './air-quality-service.mjs';
import { chatWithGeminiAdvisor } from './gemini-client.mjs';
import { localizeOfflineChat } from './offline-localization.mjs';

const FETCH_TIMEOUT_MS = 4500;
const LLM_TIMEOUT_MS = 28000;
const MAX_TOOL_STEPS = 4;
const SESSION_STORE = new Map();
const MAX_SESSIONS = 200;

let ollamaCache = { checkedAt: 0, url: null, model: null };

const BUILTIN_SCIENCE_TOPICS = [
  {
    keywords: ['inversion', 'thermal inversion', 'temperature inversion', 'smog trap', 'lid', 'winter smog'],
    title: 'Thermal Inversion & Winter Smog Trapping',
    summary:
      'During clear winter nights, the ground cools rapidly, creating a dense layer of cold air near the surface capped by warmer air above. Because cold air cannot rise through the warm lid, vehicle exhaust, stove smoke, and dust stay trapped within the bottom 50–150 meters until midday sunlight warms the ground and breaks the inversion.',
    actionTip: 'Keep exterior doors/windows shut during morning (06:30–10:30) and evening (18:00–23:00) inversion peaks; flush indoor air briefly during the midday solar mixing window.',
    url: 'https://en.wikipedia.org/wiki/Inversion_(meteorology)'
  },
  {
    keywords: ['pm2.5', 'pm25', 'pm10', 'particulate', 'who guideline', 'fine particle', 'soot'],
    title: 'PM2.5 vs. PM10 & WHO Guidelines',
    summary:
      'PM2.5 are fine airborne particles smaller than 2.5 micrometers—roughly 30× thinner than a human hair. Unlike coarse PM10 dust that settles quickly in the upper nose/throat, PM2.5 penetrates deep into lung alveoli and enters the bloodstream, raising heart, stroke, and asthma risk. The WHO 24-hour guideline for PM2.5 is 15 µg/m³ (annual 5 µg/m³).',
    actionTip: 'Focus on lowering indoor PM2.5 below 15 µg/m³ using sealed windows + continuous MERV-13/HEPA filtration and smoke-free cooking.',
    url: 'https://www.who.int/news-room/fact-sheets/detail/ambient-(outdoor)-air-quality-and-health'
  },
  {
    keywords: ['n95', 'kn95', 'kf94', 'ffp2', 'mask', 'respirator', 'cloth mask', 'surgical mask'],
    title: 'Respirators (N95 / FFP2 / KF94) vs. Cloth Masks for Smog',
    summary:
      'Ordinary cloth or loose surgical masks let 60–80% of sub-micron PM2.5 smog leak around the edges or pass through the weave. A well-fitted N95, KN95, FFP2, or KF94 respirator uses melt-blown electrostatic polypropylene fibers that capture ≥94–95% of 0.3 µm and PM2.5 smoke particles when sealed tightly over the nose bridge and chin.',
    actionTip: 'Check for zero gap around the nose wire; reuse dry clean N95 masks across low-humidity commutes and never wash electrostatic filter layers with soap.',
    url: 'https://en.wikipedia.org/wiki/N95_respirator'
  },
  {
    keywords: ['grap', 'stage 4', 'stage 3', 'ncap', 'delhi', 'policy', 'graded response'],
    title: 'Graded Response Action Plan (GRAP) & NCAP',
    summary:
      'India’s Graded Response Action Plan (GRAP) triggers escalating emergency curbs across Delhi-NCR as AQI deteriorates: Stage I (Poor, 201–300) enforces dust & anti-idling rules; Stage II (Very Poor, 301–400) restricts diesel generators and coal/firewood tandoors; Stage III (Severe, 401–450) halts non-essential construction and BS-III petrol/BS-IV diesel cars; Stage IV (Severe+, >450) adds heavy truck entry bans and remote schooling.',
    actionTip: 'During GRAP Stage III–IV alerts, move children’s outdoor play indoors, avoid highway walks, and run continuous indoor air filtration.',
    url: 'https://en.wikipedia.org/wiki/Air_pollution_in_Delhi'
  },
  {
    keywords: ['stubble', 'parali', 'crop residue', 'burning', 'farm', 'agriculture', 'punjab', 'haryana'],
    title: 'Crop Residue (Parali) Burning & Rural Alternatives',
    summary:
      'Burning rice straw after harvest releases dense black carbon, PM2.5, CO, and PAHs into the autumn/winter Indo-Gangetic boundary layer. Practical non-burning alternatives include in-situ Happy Seeder / Super SMS mulching, PUSA microbial bio-decomposer sprays that turn straw into compost in 15–20 days, and baling straw for compressed biogas or biomass pellets.',
    actionTip: 'Never burn dry leaves, crop waste, or plastic near homes—composting or mulching retains soil moisture and prevents neighborhood smoke spikes.',
    url: 'https://en.wikipedia.org/wiki/Stubble_burning'
  },
  {
    keywords: ['ozone', 'o3', 'ground level ozone', 'photochemical'],
    title: 'Ground-Level Ozone (O₃)',
    summary:
      'Unlike protective stratospheric ozone high above Earth, ground-level ozone is a corrosive secondary pollutant formed when sunlight reacts with vehicle NOₓ and volatile organic compounds (VOCs). Ozone peaks on warm sunny afternoons and irritates airways, triggering coughing and asthma flares—especially during vigorous outdoor exercise.',
    actionTip: 'Because ozone breaks down quickly indoors on surfaces, moving afternoon workouts indoors when ozone spikes cuts lung irritation.',
    url: 'https://en.wikipedia.org/wiki/Ozone#Ground-level_ozone'
  },
  {
    keywords: ['no2', 'nitrogen dioxide', 'nox', 'exhaust', 'traffic', 'diesel'],
    title: 'Nitrogen Dioxide (NO₂) & Cold-Start Vehicle Exhaust',
    summary:
      'NO₂ comes largely from motor vehicles (especially diesel engines and cold petrol engines before catalytic converters warm up) and unvented gas stoves. Even 100 meters downwind of busy roads or school drop-off idling zones, NO₂ triggers airway inflammation and wheezing in children and people with asthma.',
    actionTip: 'Walk on residential side streets one block back from arterials, turn off engines while waiting (“Keys Off”), and always vent gas stoves.',
    url: 'https://en.wikipedia.org/wiki/Nitrogen_dioxide'
  },
  {
    keywords: ['plant', 'plants', 'indoor plant', 'snake plant', 'areca', 'money plant'],
    title: 'Indoor Plants vs. Real Air Filtration (HEPA / MERV-13)',
    summary:
      'While houseplants bring welcome greenery, controlled chamber studies show typical living-room plants remove negligible PM2.5—you would need hundreds of plants per square meter to match even one small purifier. Worse, damp potting soil can harbor mold spores.',
    actionTip: 'Rely on a real MERV-13 Corsi-Rosenthal box or portable HEPA purifier (300+ CADR) for PM2.5 smoke removal, and treat houseplants as decor.',
    url: 'https://en.wikipedia.org/wiki/Air_purifier'
  },
  {
    keywords: ['ujjwala', 'chulha', 'biomass', 'smoke', 'lpg', 'induction', 'clean cooking'],
    title: 'Clean Cooking (LPG / Induction vs. Biomass Chulha)',
    summary:
      'Traditional wood, dung, or coal chulhas inside closed rooms generate indoor PM2.5 concentrations of 300–2,000+ µg/m³—far worse than severe outdoor smog—disproportionately affecting women, infants, and elders. Switching to ventilated LPG, smokeless improved cookstoves, or electric induction cuts kitchen PM2.5 by over 80–95%.',
    actionTip: 'Cook near cross-ventilation or chimney exhaust, keep pot lids on to halve fuel use and steam, and prefer LPG or induction over wet wood/dung.',
    url: 'https://en.wikipedia.org/wiki/Indoor_air_pollution_in_developing_nations'
  }
];

function getSession(conversationId) {
  const key = typeof conversationId === 'string' && conversationId.trim() ? conversationId.trim() : 'default';
  if (!SESSION_STORE.has(key)) {
    if (SESSION_STORE.size >= MAX_SESSIONS) {
      const oldestKey = SESSION_STORE.keys().next().value;
      SESSION_STORE.delete(oldestKey);
    }
    SESSION_STORE.set(key, { messages: [], lastLocation: null, lastFocusLocation: null });
  }
  return { id: key, data: SESSION_STORE.get(key) };
}

function appendSessionTurn(sessionData, userMsg, assistantMsg, locationName = null) {
  sessionData.messages.push({ role: 'user', content: userMsg });
  sessionData.messages.push({ role: 'assistant', content: assistantMsg });
  if (sessionData.messages.length > 16) {
    sessionData.messages = sessionData.messages.slice(-16);
  }
  if (locationName) {
    sessionData.lastLocation = locationName;
  }
}

async function fetchJson(url, options = {}, timeoutMs = FETCH_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...options,
      signal: controller.signal
    });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      json = null;
    }
    if (!res.ok) {
      const msg = json?.error?.message || json?.error || `HTTP ${res.status}`;
      throw new Error(msg);
    }
    return json;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Resolve which LLM provider & credentials are available from request headers, env vars, or local Ollama.
 */
export async function resolveAgentProvider({
  apiKey = '',
  userProvider = 'auto',
  allowLocalProbe = true
} = {}) {
  const cleanUserKey = typeof apiKey === 'string' ? apiKey.trim() : '';

  const classifyByKey = (key, explicitProvider = 'auto') => {
    if (explicitProvider && explicitProvider !== 'auto') {
      return explicitProvider;
    }
    if (key.startsWith('AIza')) return 'gemini';
    if (key.startsWith('gsk_')) return 'groq';
    if (key.startsWith('sk-or-')) return 'openrouter';
    if (key.startsWith('sk-')) return 'openai';
    return 'gemini';
  };

  if (cleanUserKey.length > 10) {
    const kind = classifyByKey(cleanUserKey, userProvider);
    return buildProviderConfig(kind, cleanUserKey, 'user_key');
  }

  if (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY) {
    const key = (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY).trim();
    return buildProviderConfig('gemini', key, 'env');
  }

  if (process.env.GROQ_API_KEY) {
    return buildProviderConfig('groq', process.env.GROQ_API_KEY.trim(), 'env');
  }

  if (process.env.OPENROUTER_API_KEY) {
    return buildProviderConfig('openrouter', process.env.OPENROUTER_API_KEY.trim(), 'env');
  }

  if (process.env.OPENAI_API_KEY) {
    return buildProviderConfig('openai', process.env.OPENAI_API_KEY.trim(), 'env');
  }

  if (process.env.LLM_API_KEY && process.env.LLM_BASE_URL) {
    return {
      kind: 'openai_compat',
      providerName: process.env.LLM_PROVIDER_NAME || 'Custom LLM',
      apiKey: process.env.LLM_API_KEY.trim(),
      baseUrl: process.env.LLM_BASE_URL.replace(/\/+$/, ''),
      model: process.env.LLM_MODEL || 'gpt-4o-mini',
      source: 'env'
    };
  }

  if (allowLocalProbe) {
    const ollama = await detectLocalOllama();
    if (ollama) {
      return {
        kind: 'ollama',
        providerName: 'Ollama (Local)',
        apiKey: 'ollama',
        baseUrl: ollama.url,
        model: ollama.model,
        source: 'local_ollama'
      };
    }
  }

  return null;
}

function buildProviderConfig(kind, apiKey, source) {
  switch (kind) {
    case 'groq':
      return {
        kind: 'openai_compat',
        providerName: 'Groq (Llama 3.3)',
        apiKey,
        baseUrl: 'https://api.groq.com/openai/v1',
        model: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile',
        source
      };
    case 'openrouter':
      return {
        kind: 'openai_compat',
        providerName: 'OpenRouter',
        apiKey,
        baseUrl: 'https://openrouter.ai/api/v1',
        model: process.env.OPENROUTER_MODEL || 'meta-llama/llama-3.3-70b-instruct:free',
        source
      };
    case 'openai':
      return {
        kind: 'openai_compat',
        providerName: 'OpenAI',
        apiKey,
        baseUrl: 'https://api.openai.com/v1',
        model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
        source
      };
    case 'gemini':
    default:
      return {
        kind: 'gemini',
        providerName: process.env.GEMINI_MODEL === 'gemini-4-hydrogen' ? 'Gemini 4 Hydrogen' : 'Gemini AI',
        apiKey,
        model: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
        source
      };
  }
}

async function detectLocalOllama() {
  const configuredUrl = (process.env.OLLAMA_URL || '').trim();
  const now = Date.now();
  if (!configuredUrl && now - ollamaCache.checkedAt < 20000) {
    return ollamaCache.url ? { url: ollamaCache.url, model: ollamaCache.model } : null;
  }

  const baseUrl = (configuredUrl || 'http://127.0.0.1:11434').replace(/\/+$/, '');
  try {
    const data = await fetchJson(`${baseUrl}/api/tags`, {}, 450);
    const models = Array.isArray(data?.models) ? data.models : [];
    const chosen = process.env.OLLAMA_MODEL || models[0]?.name || models[0]?.model || null;
    if (chosen) {
      ollamaCache = { checkedAt: now, url: baseUrl, model: chosen };
      return { url: baseUrl, model: chosen };
    }
  } catch {
    // Ollama not running locally
  }
  ollamaCache = { checkedAt: now, url: null, model: null };
  return null;
}

/**
 * Tool schemas exposed to function-calling LLMs.
 */
export const AGENT_TOOL_DECLARATIONS = [
  {
    name: 'get_live_air_quality',
    description:
      'Fetch live real-time air quality (US AQI, PM2.5, PM10, NO2), weather (temperature, wind speed), winter inversion trap strength, and cleanest outdoor window for any city, town, village, or country on Earth.',
    parameters: {
      type: 'object',
      properties: {
        location: {
          type: 'string',
          description: 'City, village, region, or country name (e.g., "Mumbai", "Lahore", "Tokyo", "Varanasi")'
        }
      },
      required: ['location']
    }
  },
  {
    name: 'compare_cities_air_quality',
    description:
      'Compare real-time AQI, PM2.5, PM10, NO2, weather, and cleanest hours side-by-side between two cities.',
    parameters: {
      type: 'object',
      properties: {
        cityA: { type: 'string', description: 'First city name' },
        cityB: { type: 'string', description: 'Second city name' }
      },
      required: ['cityA', 'cityB']
    }
  },
  {
    name: 'simulate_household_impact',
    description:
      'Simulate how household changes (adding HEPA or Corsi-Rosenthal air purifier, sealing windows, switching to induction cooking, clean heating, or metro/EV commute) change indoor PM2.5, daily lung dose, and neighborhood emissions.',
    parameters: {
      type: 'object',
      properties: {
        location: { type: 'string', description: 'Optional city name; defaults to current user city' },
        filtration: {
          type: 'string',
          enum: ['none', 'corsi_rosenthal', 'hepa', 'merv13'],
          description: 'Indoor air filtration type'
        },
        cookingFuel: {
          type: 'string',
          enum: ['gas_unvented', 'gas_hood', 'induction', 'biomass'],
          description: 'Cooking fuel & ventilation setup'
        },
        heatingSource: {
          type: 'string',
          enum: ['gas_boiler', 'wood_coal', 'electric_space', 'heat_pump', 'district'],
          description: 'Winter home heating source'
        },
        commuteMode: {
          type: 'string',
          enum: ['petrol_car', 'diesel_car', 'motorbike', 'transit', 'ev', 'walk_cycle'],
          description: 'Primary daily commute mode'
        },
        windowSeal: {
          type: 'string',
          enum: ['leaky', 'average', 'tight'],
          description: 'Window/door sealing quality'
        },
        indoorCombustion: {
          type: 'boolean',
          description: 'Whether incense, candles, or mosquito coils are burned indoors'
        }
      }
    }
  },
  {
    name: 'search_knowledge_base',
    description:
      'Search trusted scientific, medical, environmental, and Indian policy knowledge (Wikipedia, DuckDuckGo Instant Answers, and ClearHearth reference library) for factual questions like masks, GRAP rules, stubble burning, asthma, pollutants, or general world knowledge.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Concise factual search query' },
        languageCode: { type: 'string', description: '2-letter ISO code like en, hi, ta, bn, te' }
      },
      required: ['query']
    }
  }
];

function matchBuiltinKnowledge(query) {
  const q = (query || '').toLowerCase();
  const matches = [];
  for (const entry of BUILTIN_SCIENCE_TOPICS) {
    let score = 0;
    for (const kw of entry.keywords) {
      if (q.includes(kw)) score += kw.length;
    }
    if (score > 0) {
      matches.push({ score, entry });
    }
  }
  matches.sort((a, b) => b.score - a.score);
  return matches.slice(0, 2).map((m) => m.entry);
}

async function queryWikipedia(query, langCode = 'en') {
  const safeLang = /^[a-z]{2,3}$/i.test(langCode || '') ? langCode.toLowerCase() : 'en';
  const tryWikiLang = async (lang) => {
    const searchUrl =
      `https://${lang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}` +
      `&srlimit=2&utf8=&format=json&origin=*`;
    const searchData = await fetchJson(searchUrl, { headers: { 'User-Agent': 'ClearHearth-AirQuality-Agent/1.0' } });
    const hits = Array.isArray(searchData?.query?.search) ? searchData.query.search : [];
    if (hits.length === 0) return null;

    const topTitle = hits[0].title;
    const summaryUrl = `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(topTitle.replace(/ /g, '_'))}`;
    const summary = await fetchJson(summaryUrl, { headers: { 'User-Agent': 'ClearHearth-AirQuality-Agent/1.0' } });
    if (!summary?.extract) return null;
    return {
      title: summary.title || topTitle,
      extract: summary.extract,
      url: summary.content_urls?.desktop?.page || `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(topTitle.replace(/ /g, '_'))}`,
      lang
    };
  };

  if (safeLang !== 'en') {
    const regional = await tryWikiLang(safeLang).catch(() => null);
    if (regional && regional.extract.length > 60) return regional;
  }
  return await tryWikiLang('en').catch(() => null);
}

async function queryDuckDuckGo(query) {
  const ddgUrl = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`;
  const data = await fetchJson(ddgUrl, { headers: { 'User-Agent': 'ClearHearth-AirQuality-Agent/1.0' } }).catch(() => null);
  if (!data) return null;
  const text = (data.AbstractText || data.Answer || data.Definition || '').trim();
  if (!text) return null;
  return {
    title: data.Heading || query,
    extract: text,
    url: data.AbstractURL || 'https://duckduckgo.com'
  };
}

export async function searchKnowledgeBase({ query, languageCode = 'en', allowExternalTools = true }) {
  const builtin = matchBuiltinKnowledge(query);
  const citations = [];
  const findings = [];

  for (const item of builtin) {
    findings.push({
      source: 'ClearHearth Science Library',
      title: item.title,
      summary: item.summary,
      actionTip: item.actionTip,
      url: item.url
    });
    citations.push({ title: item.title, url: item.url });
  }

  if (allowExternalTools) {
    const [wiki, ddg] = await Promise.all([
      queryWikipedia(query, languageCode).catch(() => null),
      queryDuckDuckGo(query).catch(() => null)
    ]);

    if (wiki) {
      findings.push({
        source: `Wikipedia (${wiki.lang})`,
        title: wiki.title,
        summary: wiki.extract,
        url: wiki.url
      });
      if (!citations.some((c) => c.url === wiki.url)) {
        citations.push({ title: `Wikipedia: ${wiki.title}`, url: wiki.url });
      }
    }

    if (ddg && (!wiki || !ddg.extract.startsWith(wiki.extract.slice(0, 40)))) {
      findings.push({
        source: 'DuckDuckGo Knowledge',
        title: ddg.title,
        summary: ddg.extract,
        url: ddg.url
      });
      if (ddg.url && !citations.some((c) => c.url === ddg.url)) {
        citations.push({ title: ddg.title, url: ddg.url });
      }
    }
  }

  return { query, findings, citations };
}

function recordTrace(ctx, stepText) {
  ctx.toolTrace.push(stepText);
  if (typeof ctx.onTrace === 'function') {
    ctx.onTrace(stepText, [...ctx.toolTrace]);
  }
}

/**
 * Execute an agent tool and record trace/citations/map-focus metadata in `ctx`.
 */
export async function executeAgentTool(name, rawArgs, ctx) {
  const args = rawArgs && typeof rawArgs === 'object' ? rawArgs : {};
  const allowLive = ctx.allowExternalTools !== false;

  if (name === 'get_live_air_quality') {
    const location = String(args.location || ctx.profile.cityName || 'New Delhi').trim();
    const aq = await getAirQualityForLocation({ query: location, preferLive: allowLive });
    const diurnal = buildDiurnalSchedule(aq);
    const baseline = computeBaselineMetrics(normalizeProfile({ ...ctx.profile, cityName: aq.name }), aq);
    recordTrace(ctx, `Checked air quality: ${aq.name} (AQI ${aq.aqi})`);
    ctx.focusLocation = {
      name: aq.name,
      country: aq.country || '',
      lat: aq.lat,
      lon: aq.lon,
      aqi: aq.aqi,
      pm25: aq.pm25
    };
    return {
      location: aq.name,
      country: aq.country,
      coordinates: { lat: aq.lat, lon: aq.lon },
      source: aq.source,
      aqi: aq.aqi,
      category: aq.category?.label || getAqiCategory(aq.aqi).label,
      pm25_ugm3: aq.pm25,
      pm10_ugm3: aq.pm10,
      no2_ugm3: aq.no2,
      wind_kmh: aq.windKmh,
      temp_c: aq.tempC,
      inversion_strength: aq.inversionStrength,
      best_clean_window: diurnal.bestWindow.label,
      clean_window_pm25: diurnal.bestWindow.avgPm25,
      morning_peak_pm25: diurnal.peakMorningPm25,
      evening_peak_pm25: diurnal.peakEveningPm25,
      estimated_household_indoor_pm25: baseline.indoorPm25,
      drivers: aq.primaryDrivers,
      localContext: aq.localContext
    };
  }

  if (name === 'compare_cities_air_quality') {
    const cityA = String(args.cityA || ctx.profile.cityName || 'New Delhi').trim();
    const cityB = String(args.cityB || 'Mumbai').trim();
    const [aqA, aqB] = await Promise.all([
      getAirQualityForLocation({ query: cityA, preferLive: allowLive }),
      getAirQualityForLocation({ query: cityB, preferLive: allowLive })
    ]);
    const diA = buildDiurnalSchedule(aqA);
    const diB = buildDiurnalSchedule(aqB);
    recordTrace(ctx, `Compared AQI: ${aqA.name} (${aqA.aqi}) vs ${aqB.name} (${aqB.aqi})`);
    const cleaner = aqA.aqi <= aqB.aqi ? aqA.name : aqB.name;
    return {
      cleanerCity: cleaner,
      aqiDifference: Math.abs(aqA.aqi - aqB.aqi),
      cityA: {
        name: aqA.name,
        aqi: aqA.aqi,
        category: aqA.category?.label || getAqiCategory(aqA.aqi).label,
        pm25: aqA.pm25,
        pm10: aqA.pm10,
        no2: aqA.no2,
        windKmh: aqA.windKmh,
        tempC: aqA.tempC,
        inversion: aqA.inversionStrength,
        bestWindow: diA.bestWindow.label
      },
      cityB: {
        name: aqB.name,
        aqi: aqB.aqi,
        category: aqB.category?.label || getAqiCategory(aqB.aqi).label,
        pm25: aqB.pm25,
        pm10: aqB.pm10,
        no2: aqB.no2,
        windKmh: aqB.windKmh,
        tempC: aqB.tempC,
        inversion: aqB.inversionStrength,
        bestWindow: diB.bestWindow.label
      }
    };
  }

  if (name === 'simulate_household_impact') {
    const targetAq = args.location
      ? await getAirQualityForLocation({ query: String(args.location), preferLive: allowLive })
      : ctx.airQuality;
    const baseProfile = normalizeProfile(ctx.profile);
    const nextProfile = normalizeProfile({
      ...baseProfile,
      cityName: targetAq.name,
      ...(args.filtration ? { filtration: args.filtration } : {}),
      ...(args.cookingFuel ? { cookingFuel: args.cookingFuel } : {}),
      ...(args.heatingSource ? { heatingSource: args.heatingSource } : {}),
      ...(args.commuteMode ? { commuteMode: args.commuteMode } : {}),
      ...(args.windowSeal ? { windowSeal: args.windowSeal } : {}),
      ...(typeof args.indoorCombustion === 'boolean' ? { indoorCombustion: args.indoorCombustion } : {})
    });

    const before = computeBaselineMetrics(baseProfile, targetAq);
    const after = computeBaselineMetrics(nextProfile, targetAq);
    const catalog = generateActionCatalog(nextProfile, targetAq);
    const recommendedIds = catalog.actions.filter((a) => a.recommended).map((a) => a.id);
    const actionPlan = summarizeSelectedImpact(after, catalog.actions, recommendedIds);
    recordTrace(ctx, `Simulated household impact in ${targetAq.name}`);
    return {
      city: targetAq.name,
      outdoorAqi: targetAq.aqi,
      outdoorPm25: targetAq.pm25,
      before: {
        indoorPm25: before.indoorPm25,
        dailyInhaledUg: before.dailyInhaledUg,
        weeklyPm25Grams: before.weeklyPm25Grams,
        weeklyNoxGrams: before.weeklyNoxGrams
      },
      afterChanges: {
        indoorPm25: after.indoorPm25,
        dailyInhaledUg: after.dailyInhaledUg,
        weeklyPm25Grams: after.weeklyPm25Grams,
        weeklyNoxGrams: after.weeklyNoxGrams,
        withRecommendedActionsIndoorPm25: actionPlan.projectedIndoorPm25,
        doseReductionPctWithPlan: actionPlan.doseReductionPct
      },
      indoorPm25Drop: Math.max(0, before.indoorPm25 - after.indoorPm25),
      dailyDoseSavedUg: Math.max(0, before.dailyInhaledUg - after.dailyInhaledUg)
    };
  }

  if (name === 'search_knowledge_base') {
    const query = String(args.query || ctx.question || '').trim();
    const lang = args.languageCode || ctx.language?.code || 'en';
    const res = await searchKnowledgeBase({
      query,
      languageCode: lang,
      allowExternalTools: allowLive
    });
    recordTrace(ctx, `Searched knowledge: "${query}"`);
    for (const cit of res.citations) {
      if (!ctx.citations.some((c) => c.url === cit.url)) {
        ctx.citations.push(cit);
      }
    }
    return res;
  }

  return { error: `Unknown tool: ${name}` };
}

function buildSystemInstruction(ctx) {
  const { profile, airQuality, baseline, diurnal, language } = ctx;
  const langLine =
    language && language.code && language.code !== 'en'
      ? `IMPORTANT: Respond strictly in ${language.name} (${language.nativeName}) using warm, clear everyday language accessible to both village and urban families.`
      : 'Respond clearly in natural, helpful English.';

  return [
    'You are ClearHearth AI Agent, a knowledgeable, empathetic real-time environmental health, atmospheric science, and urban/rural clean-air assistant.',
    'You have live tools to inspect any city’s current air quality (`get_live_air_quality`), compare two cities (`compare_cities_air_quality`), run ClearHearth household PM2.5 simulations (`simulate_household_impact`), and search encyclopedic/web facts (`search_knowledge_base`).',
    'Always use tools whenever the user asks about another city, comparisons, "what-if" scenarios, health/scientific concepts, or external facts rather than guessing numbers.',
    'Never invent live AQI or weather readings beyond what telemetry or tool outputs provide.',
    `Active User Context: City=${profile.cityName} (AQI ${airQuality.aqi}, PM2.5 ${airQuality.pm25} µg/m³, PM10 ${airQuality.pm10} µg/m³, NO2 ${airQuality.no2} µg/m³, Wind ${airQuality.windKmh} km/h, Temp ${airQuality.tempC}°C, Inversion=${airQuality.inversionStrength}, Best Window=${diurnal.bestWindow.label}); Household=${profile.householdSize} people (children=${profile.hasChildren}, seniors/asthma=${profile.hasSeniorsOrAsthma}), Indoor PM2.5~${baseline.indoorPm25} µg/m³, Filtration=${profile.filtration}, Cooking=${profile.cookingFuel}, Heating=${profile.heatingSource}, Commute=${profile.commuteMode}.`,
    'Answer the user’s exact question directly first, then give practical science-backed takeaways and clear bullet points.',
    langLine
  ].join('\n');
}

async function consumeSseResponse(url, options, timeoutMs, onJsonChunk) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      let errMsg = `HTTP ${res.status}`;
      try {
        const parsed = JSON.parse(errText);
        errMsg = parsed?.error?.message || parsed?.error || errMsg;
      } catch {
        if (errText) errMsg = errText.slice(0, 180);
      }
      throw new Error(errMsg);
    }

    if (!res.body) {
      throw new Error('Streaming body unavailable');
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line.startsWith('data:')) continue;
        const dataStr = line.slice(5).trim();
        if (!dataStr || dataStr === '[DONE]') continue;
        try {
          onJsonChunk(JSON.parse(dataStr));
        } catch {
          // Ignore malformed partial heartbeat frames
        }
      }
    }
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Gemini Function-Calling Agent Loop with real-time token streaming (`:streamGenerateContent?alt=sse`).
 */
async function runGeminiToolAgent(provider, ctx) {
  if (provider.model === 'gemini-4-hydrogen') {
    const reply = await chatWithGeminiAdvisor({
      apiKey: provider.apiKey,
      message: ctx.question,
      profile: ctx.profile,
      airQuality: ctx.airQuality,
      baseline: ctx.baseline,
      diurnal: ctx.diurnal,
      previousInteractionId: ctx.previousInteractionId,
      language: ctx.language,
      enableSearch: ctx.enableSearch !== false
    });
    recordTrace(ctx, 'Reasoned with Gemini 4 Hydrogen');
    if (typeof ctx.onDelta === 'function' && reply.answer) {
      ctx.onDelta(reply.answer);
    }
    return reply;
  }

  const systemInstruction = buildSystemInstruction(ctx);
  const contents = [];
  for (const turn of ctx.history.slice(-8)) {
    contents.push({
      role: turn.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: turn.content }]
    });
  }
  contents.push({ role: 'user', parts: [{ text: ctx.question }] });

  const useStreaming = typeof ctx.onDelta === 'function';
  const endpoint = useStreaming
    ? `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(provider.model)}:streamGenerateContent?alt=sse`
    : `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(provider.model)}:generateContent`;

  for (let step = 0; step < MAX_TOOL_STEPS; step++) {
    const reqBody = JSON.stringify({
      system_instruction: { parts: [{ text: systemInstruction }] },
      contents,
      tools: [{ functionDeclarations: AGENT_TOOL_DECLARATIONS }]
    });
    const reqOpts = {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': provider.apiKey
      },
      body: reqBody
    };

    let parts = [];
    let streamedText = '';
    const fnCalls = [];

    if (useStreaming) {
      await consumeSseResponse(endpoint, reqOpts, LLM_TIMEOUT_MS, (chunk) => {
        const chunkParts = chunk?.candidates?.[0]?.content?.parts || [];
        for (const p of chunkParts) {
          if (typeof p.text === 'string' && p.text.length > 0) {
            streamedText += p.text;
            ctx.onDelta(p.text);
          }
          if (p.functionCall) {
            fnCalls.push(p);
          }
          parts.push(p);
        }
      });
    } else {
      const payload = await fetchJson(endpoint, reqOpts, LLM_TIMEOUT_MS);
      parts = payload?.candidates?.[0]?.content?.parts || [];
      for (const p of parts) {
        if (typeof p.text === 'string') streamedText += p.text;
        if (p.functionCall) fnCalls.push(p);
      }
    }

    if (fnCalls.length === 0) {
      const answerText = streamedText.trim();
      if (!answerText) {
        throw new Error('Gemini returned empty response');
      }
      return {
        answer: answerText,
        citations: ctx.citations,
        model: provider.model
      };
    }

    contents.push({ role: 'model', parts });
    const responseParts = [];
    for (const part of fnCalls) {
      const { name, args } = part.functionCall;
      const toolResult = await executeAgentTool(name, args, ctx);
      responseParts.push({
        functionResponse: {
          name,
          response: toolResult
        }
      });
    }
    contents.push({ role: 'user', parts: responseParts });
  }

  throw new Error('Agent reached maximum reasoning steps without final response');
}

/**
 * OpenAI-compatible Tool-Calling Agent Loop (Groq, OpenRouter, OpenAI, Ollama, Custom) with SSE streaming.
 */
async function runOpenAICompatibleAgent(provider, ctx) {
  const systemInstruction = buildSystemInstruction(ctx);
  const messages = [{ role: 'system', content: systemInstruction }];
  for (const turn of ctx.history.slice(-8)) {
    messages.push({ role: turn.role, content: turn.content });
  }
  messages.push({ role: 'user', content: ctx.question });

  const tools = AGENT_TOOL_DECLARATIONS.map((fn) => ({
    type: 'function',
    function: fn
  }));

  const headers = {
    'Content-Type': 'application/json'
  };
  if (provider.apiKey && provider.apiKey !== 'ollama') {
    headers.Authorization = `Bearer ${provider.apiKey}`;
  }

  const endpoint = `${provider.baseUrl}/chat/completions`;
  const useStreaming = typeof ctx.onDelta === 'function';

  for (let step = 0; step < MAX_TOOL_STEPS; step++) {
    const body = {
      model: provider.model,
      messages,
      tools,
      temperature: 0.4,
      ...(useStreaming ? { stream: true } : {})
    };

    if (useStreaming) {
      let contentText = '';
      const toolCallMap = new Map();

      await consumeSseResponse(
        endpoint,
        { method: 'POST', headers, body: JSON.stringify(body) },
        LLM_TIMEOUT_MS,
        (chunk) => {
          const delta = chunk?.choices?.[0]?.delta;
          if (!delta) return;
          if (typeof delta.content === 'string' && delta.content.length > 0) {
            contentText += delta.content;
            ctx.onDelta(delta.content);
          }
          if (Array.isArray(delta.tool_calls)) {
            for (const tc of delta.tool_calls) {
              const idx = tc.index ?? 0;
              if (!toolCallMap.has(idx)) {
                toolCallMap.set(idx, {
                  id: tc.id || `call_${idx}`,
                  type: 'function',
                  function: { name: '', arguments: '' }
                });
              }
              const acc = toolCallMap.get(idx);
              if (tc.id) acc.id = tc.id;
              if (tc.function?.name) acc.function.name += tc.function.name;
              if (tc.function?.arguments) acc.function.arguments += tc.function.arguments;
            }
          }
        }
      );

      const toolCalls = Array.from(toolCallMap.values());
      if (toolCalls.length === 0) {
        const answerText = contentText.trim();
        if (!answerText) throw new Error(`${provider.providerName} returned empty text`);
        return {
          answer: answerText,
          citations: ctx.citations,
          model: provider.model
        };
      }

      messages.push({ role: 'assistant', content: contentText || null, tool_calls: toolCalls });
      for (const tc of toolCalls) {
        const fnName = tc.function?.name;
        let parsedArgs = {};
        try {
          parsedArgs = tc.function?.arguments ? JSON.parse(tc.function.arguments) : {};
        } catch {
          parsedArgs = {};
        }
        const result = await executeAgentTool(fnName, parsedArgs, ctx);
        messages.push({
          role: 'tool',
          tool_call_id: tc.id,
          content: JSON.stringify(result)
        });
      }
      continue;
    }

    const data = await fetchJson(
      endpoint,
      {
        method: 'POST',
        headers,
        body: JSON.stringify(body)
      },
      LLM_TIMEOUT_MS
    );

    const msg = data?.choices?.[0]?.message;
    if (!msg) throw new Error(`${provider.providerName} returned no message`);

    const toolCalls = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
    if (toolCalls.length === 0) {
      const answerText = (msg.content || '').trim();
      if (!answerText) throw new Error(`${provider.providerName} returned empty text`);
      return {
        answer: answerText,
        citations: ctx.citations,
        model: provider.model
      };
    }

    messages.push(msg);
    for (const tc of toolCalls) {
      const fnName = tc.function?.name;
      let parsedArgs = {};
      try {
        parsedArgs = tc.function?.arguments ? JSON.parse(tc.function.arguments) : {};
      } catch {
        parsedArgs = {};
      }
      const result = await executeAgentTool(fnName, parsedArgs, ctx);
      messages.push({
        role: 'tool',
        tool_call_id: tc.id,
        content: JSON.stringify(result)
      });
    }
  }

  throw new Error('Agent reached maximum reasoning steps without final response');
}

function cleanCityPhrase(raw) {
  return raw
    .replace(/\b(right now|currently|today|tonight|this week|this morning|air quality|pollution|smog|weather|temperature|aqi|pm2\.5|please)\b/gi, '')
    .replace(/[?.!,]+$/g, '')
    .trim();
}

function extractComparisonCities(question) {
  const m1 = question.match(/compare\s+([a-zA-Z\s.'-]+?)\s+(?:and|vs\.?|versus|with|to)\s+([a-zA-Z\s.'-]+)/i);
  if (m1) {
    const a = cleanCityPhrase(m1[1]);
    const b = cleanCityPhrase(m1[2]);
    if (a.length >= 2 && b.length >= 2) return [a, b];
  }
  const m2 = question.match(/([a-zA-Z\s.'-]+?)\s+(?:vs\.?|versus)\s+([a-zA-Z\s.'-]+)/i);
  if (m2) {
    const a = cleanCityPhrase(m2[1]);
    const b = cleanCityPhrase(m2[2]);
    if (a.length >= 2 && b.length >= 2) return [a, b];
  }
  return null;
}

function extractSingleCityQuery(question, currentCityName) {
  const patterns = [
    /(?:aqi|air quality|pm2\.?5|pollution|smog|weather|forecast|temperature|air)\s+(?:in|of|at|for)\s+([A-Za-z][A-Za-z\s,.'-]{1,40})/i,
    /(?:how is|what is|check|show|fly to|go to|zoom to)\s+(?:the\s+)?(?:air|aqi|weather|smog)?\s*(?:in|at|of|for|to)?\s*([A-Z][A-Za-z\s,.'-]{1,35})/,
    /what about\s+([A-Za-z][A-Za-z\s,.'-]{1,35})/i
  ];

  for (const re of patterns) {
    const m = question.match(re);
    if (m && m[1]) {
      const candidate = cleanCityPhrase(m[1]);
      const ignored = new Set([
        'here', 'there', 'my city', 'this city', 'home', 'indoors', 'outside',
        'winter', 'summer', 'india', 'today', 'now', 'children', 'kids', 'morning', 'evening'
      ]);
      if (candidate.length >= 2 && !ignored.has(candidate.toLowerCase())) {
        if (!currentCityName || !currentCityName.toLowerCase().includes(candidate.toLowerCase())) {
          return candidate;
        }
      }
    }
  }
  return null;
}

function cleanKnowledgeQuery(question) {
  return question
    .replace(/^(what is|what are|what does|why does|why do|how does|how do|how can|how to|tell me about|explain|define)\s+/i, '')
    .replace(/\?+$/g, '')
    .trim();
}

/**
 * Autonomous Tool-Routing Knowledge Agent (Zero-Key Real-Time Engine).
 * Runs live telemetry lookups, comparisons, household simulations, and Wikipedia/DuckDuckGo tools
 * so users get factual answers to arbitrary questions even when no external LLM API key is configured.
 */
async function runAutonomousToolAgent(ctx) {
  const qRaw = ctx.question.trim();
  const q = qRaw.toLowerCase();
  const langCode = ctx.language?.code || 'en';

  // 1. Greeting / agent capabilities
  if (/^(hi|hello|hey|namaste|namaskar|hola|vanakkam|sat sri akal|who are you|what can you do|help)\b/i.test(q) && q.length < 55) {
    recordTrace(ctx, 'Checked active location context');
    return {
      answer:
        `**Hello! I am the ClearHearth AI Agent.**\n\n` +
        `I currently monitor **${ctx.profile.cityName}** (**AQI ${ctx.airQuality.aqi}** · **PM2.5 ${ctx.airQuality.pm25} µg/m³**, cleanest window **${ctx.diurnal.bestWindow.label}**).\n\n` +
        `You can ask me real questions anytime:\n` +
        `- **Live city lookups:** *"What is the AQI in Tokyo or Mumbai right now?"*\n` +
        `- **Comparisons:** *"Compare Delhi and Bengaluru air quality"*\n` +
        `- **What-if impact math:** *"What happens to indoor PM2.5 if I add a HEPA purifier or switch to induction?"*\n` +
        `- **Health, masks & policy:** *"How do N95 masks work?"*, *"What is GRAP Stage 4?"*, *"Why does thermal inversion happen?"*`,
      citations: [],
      model: 'clearhearth-tool-agent'
    };
  }

  // 2. Two-city comparison
  const comparison = extractComparisonCities(qRaw);
  if (comparison) {
    const cmp = await executeAgentTool('compare_cities_air_quality', { cityA: comparison[0], cityB: comparison[1] }, ctx);
    const { cityA: a, cityB: b } = cmp;
    return {
      answer:
        `**Live Air Quality Comparison: ${a.name} vs. ${b.name}**\n\n` +
        `- **${a.name}:** AQI **${a.aqi}** (${a.category}) · PM2.5 **${a.pm25} µg/m³** · NO₂ **${a.no2} µg/m³** · Wind **${a.windKmh} km/h** (${a.tempC}°C, ${a.inversion} inversion) · Best window **${a.bestWindow}**\n` +
        `- **${b.name}:** AQI **${b.aqi}** (${b.category}) · PM2.5 **${b.pm25} µg/m³** · NO₂ **${b.no2} µg/m³** · Wind **${b.windKmh} km/h** (${b.tempC}°C, ${b.inversion} inversion) · Best window **${b.bestWindow}**\n\n` +
        `**Agent Verdict:** **${cmp.cleanerCity}** currently has cleaner air by **${cmp.aqiDifference} AQI points**.`,
      citations: ctx.citations,
      model: 'clearhearth-tool-agent'
    };
  }

  // 3. Household "What-If" simulation
  if (/\b(what if|if i|if we|simulate|calculate|impact of|switching to|switch to|add a|buying a)\b/i.test(q) &&
      /\b(hepa|purifier|corsi|merv|induction|lpg|wood|coal|metro|transit|ev|electric|seal|window|incense)\b/i.test(q)) {
    const simArgs = {};
    if (q.includes('hepa')) simArgs.filtration = 'hepa';
    else if (q.includes('corsi')) simArgs.filtration = 'corsi_rosenthal';
    else if (q.includes('merv')) simArgs.filtration = 'merv13';
    if (q.includes('induction')) simArgs.cookingFuel = 'induction';
    else if (q.includes('hood') || q.includes('lpg')) simArgs.cookingFuel = 'gas_hood';
    if (q.includes('heat pump')) simArgs.heatingSource = 'heat_pump';
    else if (q.includes('electric')) simArgs.heatingSource = 'electric_space';
    if (q.includes('metro') || q.includes('bus') || q.includes('transit') || q.includes('carpool')) simArgs.commuteMode = 'transit';
    else if (q.includes('ev') || q.includes('electric vehicle')) simArgs.commuteMode = 'ev';
    if (q.includes('seal') || q.includes('tight')) simArgs.windowSeal = 'tight';
    if (q.includes('stop') && q.includes('incense')) simArgs.indoorCombustion = false;

    const sim = await executeAgentTool('simulate_household_impact', simArgs, ctx);
    return {
      answer:
        `**Household Exposure Simulation for ${sim.city} (Outdoor AQI ${sim.outdoorAqi}):**\n\n` +
        `- **Estimated Indoor PM2.5:** **${sim.before.indoorPm25} µg/m³ → ${sim.afterChanges.indoorPm25} µg/m³** (${sim.indoorPm25Drop} µg/m³ immediate drop)\n` +
        `- **Daily Inhaled Dose:** **${sim.before.dailyInhaledUg} µg/day → ${sim.afterChanges.dailyInhaledUg} µg/day** (${sim.dailyDoseSavedUg} µg/day less soot breathed per person)\n` +
        `- **Combined With Recommended Routines:** Indoor PM2.5 can reach **~${sim.afterChanges.withRecommendedActionsIndoorPm25} µg/m³** (up to **${sim.afterChanges.doseReductionPctWithPlan}%** cleaner daily breathing air).`,
      citations: [],
      model: 'clearhearth-tool-agent'
    };
  }

  // 4. Specific other-city live AQI / weather lookup
  const targetCity = extractSingleCityQuery(qRaw, ctx.profile.cityName);
  if (targetCity) {
    const live = await executeAgentTool('get_live_air_quality', { location: targetCity }, ctx);
    return {
      answer:
        `**Live Telemetry for ${live.location}${live.country ? `, ${live.country}` : ''}:**\n\n` +
        `- **Air Quality:** **AQI ${live.aqi} (${live.category})** · PM2.5 **${live.pm25_ugm3} µg/m³** · PM10 **${live.pm10_ugm3} µg/m³** · NO₂ **${live.no2_ugm3} µg/m³**\n` +
        `- **Weather & Inversion:** **${live.wind_kmh} km/h** wind, **${live.temp_c}°C** · **${live.inversion_strength}** winter inversion trapping\n` +
        `- **Best Outdoor / Airing Window:** **${live.best_clean_window}** (~${live.clean_window_pm25} µg/m³ vs ~${live.morning_peak_pm25}–${live.evening_peak_pm25} µg/m³ during inversion peaks)\n` +
        `- **Guidance:** ${live.localContext}`,
      citations: [],
      model: 'clearhearth-tool-agent'
    };
  }

  // 5. Hourly forecast / timing question for current city
  if (/\b(hourly|forecast|what time|when should|best time|schedule|morning|evening|tonight|tomorrow)\b/i.test(q) &&
      !q.includes('grap') && !q.includes('stubble')) {
    ctx.toolTrace.push(`Analyzed 24h boundary layer for ${ctx.profile.cityName}`);
    return {
      answer:
        `**24-Hour Air Quality & Routine Timing for ${ctx.profile.cityName} (AQI ${ctx.airQuality.aqi}):**\n\n` +
        `- **Cleanest Midday Window:** **${ctx.diurnal.bestWindow.label}** (PM2.5 dips to **~${ctx.diurnal.bestWindow.avgPm25} µg/m³** as sunlight lifts stagnant cold air).\n` +
        `- **Avoid Peak Smog Traps:** **06:30–10:30** (~**${ctx.diurnal.peakMorningPm25} µg/m³**) and **18:00–23:00** (~**${ctx.diurnal.peakEveningPm25} µg/m³**).\n` +
        `- **Practical Rule:** Schedule walks, groceries, and a 10–15 min cross-breeze window flush during midday, and keep windows sealed in the morning and evening.`,
      citations: [],
      model: 'clearhearth-tool-agent'
    };
  }

  // 6. Specific indoor/routine topics (only match focused home questions cleanly)
  const isHomeRoutineTopic =
    (/\b(open windows?|ventilat|air out)\b/i.test(q)) ||
    (/\b(corsi|diy box|box fan|corsirosenthal)\b/i.test(q)) ||
    (/\b(child|kids|school|walking bus|playground)\b/i.test(q)) ||
    (/\b(chulha|cookstove|gas stove|back burner|kitchen smoke)\b/i.test(q));

  if (isHomeRoutineTopic) {
    ctx.toolTrace.push(`Tailored home exposure analysis for ${ctx.profile.cityName}`);
    const offline =
      langCode !== 'en'
        ? localizeOfflineChat(qRaw, ctx.profile, ctx.airQuality, ctx.diurnal, ctx.baseline, langCode)
        : generateOfflineChatReply(qRaw, ctx.profile, ctx.airQuality);
    return {
      answer: offline.answer.replace(/\n\n\*Tip: Connect a Gemini API key[\s\S]*$/i, ''),
      citations: offline.citations || [],
      model: 'clearhearth-tool-agent'
    };
  }

  // 7. General scientific / medical / environmental / open-ended knowledge search tool
  const searchTerm = cleanKnowledgeQuery(qRaw) || qRaw;
  const knowledge = await executeAgentTool('search_knowledge_base', { query: searchTerm, languageCode: langCode }, ctx);

  if (knowledge.findings.length > 0) {
    const primary = knowledge.findings[0];
    const extra = knowledge.findings.length > 1 ? knowledge.findings[1] : null;
    const lines = [`**${primary.title}**\n\n${primary.summary}`];
    if (primary.actionTip) {
      lines.push(`\n**Practical Step for ${ctx.profile.cityName} (AQI ${ctx.airQuality.aqi}):** ${primary.actionTip}`);
    } else {
      lines.push(`\n**Local Context (${ctx.profile.cityName}):** Current AQI is **${ctx.airQuality.aqi}** (PM2.5 **${ctx.airQuality.pm25} µg/m³**); your cleanest outdoor window today is **${ctx.diurnal.bestWindow.label}**.`);
    }
    if (extra && extra.title !== primary.title) {
      const snippet = extra.summary.length > 260 ? `${extra.summary.slice(0, 257).trim()}...` : extra.summary;
      lines.push(`\n**Related Context (${extra.source}):** ${snippet}`);
    }

    return {
      answer: lines.join('\n'),
      citations: knowledge.citations,
      model: 'clearhearth-tool-agent'
    };
  }

  // 8. Final helpful fallback when completely offline and topic wasn't in local glossary
  recordTrace(ctx, `Evaluated household profile in ${ctx.profile.cityName}`);
  if (langCode !== 'en') {
    const localized = localizeOfflineChat(qRaw, ctx.profile, ctx.airQuality, ctx.diurnal, ctx.baseline, langCode);
    return { ...localized, model: 'clearhearth-tool-agent' };
  }

  return {
    answer:
      `**Context for "${qRaw}" (${ctx.profile.cityName} · AQI ${ctx.airQuality.aqi}):**\n\n` +
      `- **Current Air:** PM2.5 is **${ctx.airQuality.pm25} µg/m³**, estimated indoor PM2.5 in your home is **~${ctx.baseline.indoorPm25} µg/m³**, and the cleanest outdoor window is **${ctx.diurnal.bestWindow.label}**.\n` +
      `- **Tip:** For full conversational AI reasoning on open-ended topics, connect a free **Gemini**, **Groq**, or **OpenRouter** API key (via the 🔑 button above or `.env`), or ask me to look up any city's live AQI, compare cities, or simulate household changes.`,
    citations: [],
    model: 'clearhearth-tool-agent'
  };
}

function buildToolFactsSummary(ctx, agentReply) {
  return [
    `Active Location: ${ctx.profile.cityName}, AQI ${ctx.airQuality.aqi}, PM2.5 ${ctx.airQuality.pm25} µg/m³, PM10 ${ctx.airQuality.pm10} µg/m³, NO2 ${ctx.airQuality.no2} µg/m³, Wind ${ctx.airQuality.windKmh} km/h, Temp ${ctx.airQuality.tempC}°C, Inversion ${ctx.airQuality.inversionStrength}, Cleanest Window ${ctx.diurnal.bestWindow.label}.`,
    `Household Profile: ${ctx.profile.householdSize} people, children=${ctx.profile.hasChildren}, seniors/asthma=${ctx.profile.hasSeniorsOrAsthma}, indoor PM2.5 ~${ctx.baseline.indoorPm25} µg/m³, filtration=${ctx.profile.filtration}, cooking=${ctx.profile.cookingFuel}, heating=${ctx.profile.heatingSource}.`,
    agentReply?.answer ? `Live Tool Findings:\n${agentReply.answer}` : ''
  ]
    .filter(Boolean)
    .join('\n\n');
}

/**
 * Main entry point for `/api/chat` and `/api/chat/stream`.
 * Executes a streaming LLM tool-calling agent when a provider is configured, or falls back cleanly
 * to the Autonomous Tool-Routing Knowledge Agent (with structured facts for optional in-browser neural AI).
 */
export async function runAirQualityAgent({
  apiKey = '',
  userProvider = 'auto',
  message,
  profile,
  airQuality,
  previousInteractionId = null,
  conversationId = null,
  language = null,
  enableSearch = true,
  allowExternalTools = true,
  useLlm = true,
  onTrace = null,
  onDelta = null
}) {
  const normProfile = normalizeProfile(profile);
  const resolvedAq = airQuality || (await getAirQualityForLocation({ cityId: normProfile.cityId, query: normProfile.cityName, preferLive: allowExternalTools }));
  const diurnal = buildDiurnalSchedule(resolvedAq);
  const baseline = computeBaselineMetrics(normProfile, resolvedAq);
  const session = getSession(conversationId || previousInteractionId || 'default');

  const ctx = {
    question: message,
    profile: normProfile,
    airQuality: resolvedAq,
    diurnal,
    baseline,
    language,
    enableSearch,
    allowExternalTools,
    previousInteractionId,
    history: session.data.messages,
    toolTrace: [],
    citations: [],
    focusLocation: null,
    onTrace,
    onDelta
  };

  let provider = null;
  let aiWarning = null;

  if (useLlm) {
    provider = await resolveAgentProvider({
      apiKey,
      userProvider,
      allowLocalProbe: allowExternalTools
    });
  }

  if (provider) {
    try {
      const llmReply =
        provider.kind === 'gemini'
          ? await runGeminiToolAgent(provider, ctx)
          : await runOpenAICompatibleAgent(provider, ctx);

      appendSessionTurn(session.data, message, llmReply.answer, ctx.focusLocation?.name || normProfile.cityName);

      return {
        mode: provider.kind === 'gemini' && provider.model === 'gemini-4-hydrogen' ? 'gemini_4_hydrogen' : 'ai_agent_llm',
        provider: provider.providerName,
        model: llmReply.model || provider.model,
        answer: llmReply.answer,
        citations: llmReply.citations || ctx.citations,
        toolTrace: ctx.toolTrace,
        focusLocation: ctx.focusLocation,
        conversationId: session.id,
        interactionId: llmReply.interactionId || previousInteractionId || session.id,
        needsClientLlm: false
      };
    } catch (err) {
      aiWarning = `${provider.providerName} error (${err.message}); answered with ClearHearth Tool Agent.`;
    }
  }

  const agentReply = await runAutonomousToolAgent(ctx);
  appendSessionTurn(session.data, message, agentReply.answer, ctx.focusLocation?.name || normProfile.cityName);

  return {
    mode: 'ai_agent_tools',
    provider: 'ClearHearth Tool Agent',
    model: agentReply.model || 'clearhearth-tool-agent',
    aiWarning,
    answer: agentReply.answer,
    citations: agentReply.citations || ctx.citations,
    toolTrace: ctx.toolTrace,
    focusLocation: ctx.focusLocation,
    conversationId: session.id,
    interactionId: session.id,
    needsClientLlm: true,
    toolFactsSummary: buildToolFactsSummary(ctx, agentReply)
  };
}
