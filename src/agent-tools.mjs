import {
  normalizeProfile,
  buildDiurnalSchedule,
  computeBaselineMetrics,
  generateActionCatalog,
  summarizeSelectedImpact,
  getAqiCategory
} from './impact-engine.mjs';
import { getAirQualityForLocation } from './air-quality-service.mjs';

export const FETCH_TIMEOUT_MS = 4500;

export const BUILTIN_SCIENCE_TOPICS = [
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

/**
 * Fetch JSON with timeout and clear error reporting.
 */
export async function fetchJson(url, options = {}, timeoutMs = FETCH_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      json = null;
    }
    if (!res.ok) {
      throw new Error(json?.error?.message || json?.error || `HTTP ${res.status}`);
    }
    return json;
  } finally {
    clearTimeout(timer);
  }
}

export function recordTrace(ctx, stepText) {
  ctx.toolTrace.push(stepText);
  ctx.onTrace?.(stepText, [...ctx.toolTrace]);
}

function matchBuiltinKnowledge(query) {
  const q = (query || '').toLowerCase();
  return BUILTIN_SCIENCE_TOPICS
    .map((entry) => ({
      entry,
      score: entry.keywords.reduce((acc, kw) => (q.includes(kw) ? acc + kw.length : acc), 0)
    }))
    .filter((m) => m.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 2)
    .map((m) => m.entry);
}

async function queryWikipedia(query, langCode = 'en') {
  const safeLang = /^[a-z]{2,3}$/i.test(langCode || '') ? langCode.toLowerCase() : 'en';
  const tryWikiLang = async (lang) => {
    const headers = { 'User-Agent': 'ClearHearth-AirQuality-Agent/1.0' };
    const searchUrl =
      `https://${lang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}` +
      `&srlimit=2&utf8=&format=json&origin=*`;
    const searchData = await fetchJson(searchUrl, { headers });
    const topTitle = searchData?.query?.search?.[0]?.title;
    if (!topTitle) return null;

    const summaryUrl = `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(topTitle.replace(/ /g, '_'))}`;
    const summary = await fetchJson(summaryUrl, { headers });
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
  return tryWikiLang('en').catch(() => null);
}

async function queryDuckDuckGo(query) {
  const ddgUrl = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`;
  const data = await fetchJson(ddgUrl, { headers: { 'User-Agent': 'ClearHearth-AirQuality-Agent/1.0' } }).catch(() => null);
  const text = (data?.AbstractText || data?.Answer || data?.Definition || '').trim();
  if (!text) return null;
  return {
    title: data.Heading || query,
    extract: text,
    url: data.AbstractURL || 'https://duckduckgo.com'
  };
}

/**
 * Search ClearHearth science reference topics and optionally Wikipedia + DuckDuckGo.
 */
export async function searchKnowledgeBase({ query, languageCode = 'en', allowExternalTools = true }) {
  const builtin = matchBuiltinKnowledge(query);
  const citations = builtin.map((item) => ({ title: item.title, url: item.url }));
  const findings = builtin.map((item) => ({
    source: 'ClearHearth Science Library',
    title: item.title,
    summary: item.summary,
    actionTip: item.actionTip,
    url: item.url
  }));

  if (!allowExternalTools) {
    return { query, findings, citations };
  }

  const [wiki, ddg] = await Promise.all([
    queryWikipedia(query, languageCode).catch(() => null),
    queryDuckDuckGo(query).catch(() => null)
  ]);

  if (wiki) {
    findings.push({ source: `Wikipedia (${wiki.lang})`, title: wiki.title, summary: wiki.extract, url: wiki.url });
    if (!citations.some((c) => c.url === wiki.url)) {
      citations.push({ title: `Wikipedia: ${wiki.title}`, url: wiki.url });
    }
  }

  if (ddg && (!wiki || !ddg.extract.startsWith(wiki.extract.slice(0, 40)))) {
    findings.push({ source: 'DuckDuckGo Knowledge', title: ddg.title, summary: ddg.extract, url: ddg.url });
    if (ddg.url && !citations.some((c) => c.url === ddg.url)) {
      citations.push({ title: ddg.title, url: ddg.url });
    }
  }

  return { query, findings, citations };
}

function summarizeCitySnapshot(aq, diurnal) {
  return {
    name: aq.name,
    aqi: aq.aqi,
    category: aq.category?.label || getAqiCategory(aq.aqi).label,
    pm25: aq.pm25,
    pm10: aq.pm10,
    no2: aq.no2,
    windKmh: aq.windKmh,
    tempC: aq.tempC,
    inversion: aq.inversionStrength,
    bestWindow: diurnal.bestWindow.label
  };
}

const TOOL_HANDLERS = {
  async get_live_air_quality(args, ctx) {
    const location = String(args.location || ctx.profile.cityName || 'New Delhi').trim();
    const aq = await getAirQualityForLocation({ query: location, preferLive: ctx.allowExternalTools !== false });
    const diurnal = buildDiurnalSchedule(aq);
    const baseline = computeBaselineMetrics(normalizeProfile({ ...ctx.profile, cityName: aq.name }), aq);
    recordTrace(ctx, `Checked air quality: ${aq.name} (AQI ${aq.aqi})`);
    ctx.focusLocation = { name: aq.name, country: aq.country || '', lat: aq.lat, lon: aq.lon, aqi: aq.aqi, pm25: aq.pm25 };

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
  },

  async compare_cities_air_quality(args, ctx) {
    const allowLive = ctx.allowExternalTools !== false;
    const cityA = String(args.cityA || ctx.profile.cityName || 'New Delhi').trim();
    const cityB = String(args.cityB || 'Mumbai').trim();
    const [aqA, aqB] = await Promise.all([
      getAirQualityForLocation({ query: cityA, preferLive: allowLive }),
      getAirQualityForLocation({ query: cityB, preferLive: allowLive })
    ]);
    const diA = buildDiurnalSchedule(aqA);
    const diB = buildDiurnalSchedule(aqB);
    recordTrace(ctx, `Compared AQI: ${aqA.name} (${aqA.aqi}) vs ${aqB.name} (${aqB.aqi})`);
    return {
      cleanerCity: aqA.aqi <= aqB.aqi ? aqA.name : aqB.name,
      aqiDifference: Math.abs(aqA.aqi - aqB.aqi),
      cityA: summarizeCitySnapshot(aqA, diA),
      cityB: summarizeCitySnapshot(aqB, diB)
    };
  },

  async simulate_household_impact(args, ctx) {
    const allowLive = ctx.allowExternalTools !== false;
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
  },

  async search_knowledge_base(args, ctx) {
    const query = String(args.query || ctx.question || '').trim();
    const res = await searchKnowledgeBase({
      query,
      languageCode: args.languageCode || ctx.language?.code || 'en',
      allowExternalTools: ctx.allowExternalTools !== false
    });
    recordTrace(ctx, `Searched knowledge: "${query}"`);
    for (const cit of res.citations) {
      if (!ctx.citations.some((c) => c.url === cit.url)) {
        ctx.citations.push(cit);
      }
    }
    return res;
  }
};

/**
 * Dispatch an agent tool call by name and record trace/citations/map-focus metadata in `ctx`.
 */
export async function executeAgentTool(name, rawArgs, ctx) {
  const handler = TOOL_HANDLERS[name];
  if (!handler) {
    return { error: `Unknown tool: ${name}` };
  }
  const args = rawArgs && typeof rawArgs === 'object' ? rawArgs : {};
  return handler(args, ctx);
}
