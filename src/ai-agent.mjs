import {
  normalizeProfile,
  buildDiurnalSchedule,
  computeBaselineMetrics,
  generateOfflineChatReply
} from './impact-engine.mjs';
import { getAirQualityForLocation } from './air-quality-service.mjs';
import { chatWithGeminiAdvisor } from './gemini-client.mjs';
import { localizeOfflineChat } from './offline-localization.mjs';
import {
  AGENT_TOOL_DECLARATIONS,
  executeAgentTool,
  searchKnowledgeBase,
  fetchJson,
  recordTrace
} from './agent-tools.mjs';

export { AGENT_TOOL_DECLARATIONS, executeAgentTool, searchKnowledgeBase };

const LLM_TIMEOUT_MS = 28000;
const MAX_TOOL_STEPS = 4;
const SESSION_STORE = new Map();
const MAX_SESSIONS = 200;

let ollamaCache = { checkedAt: 0, url: null, model: null };

const PROVIDER_TABLE = {
  groq: {
    kind: 'openai_compat',
    providerName: 'Groq (Llama 3.3)',
    baseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: () => process.env.GROQ_MODEL || 'llama-3.3-70b-versatile'
  },
  openrouter: {
    kind: 'openai_compat',
    providerName: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: () => process.env.OPENROUTER_MODEL || 'meta-llama/llama-3.3-70b-instruct:free'
  },
  openai: {
    kind: 'openai_compat',
    providerName: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: () => process.env.OPENAI_MODEL || 'gpt-4o-mini'
  },
  gemini: {
    kind: 'gemini',
    providerName: () => (process.env.GEMINI_MODEL === 'gemini-4-hydrogen' ? 'Gemini 4 Hydrogen' : 'Gemini AI'),
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModel: () => process.env.GEMINI_MODEL || 'gemini-2.5-flash'
  }
};

function getSession(conversationId) {
  const key = typeof conversationId === 'string' && conversationId.trim() ? conversationId.trim() : 'default';
  if (!SESSION_STORE.has(key)) {
    if (SESSION_STORE.size >= MAX_SESSIONS) {
      SESSION_STORE.delete(SESSION_STORE.keys().next().value);
    }
    SESSION_STORE.set(key, { messages: [], lastLocation: null });
  }
  return { id: key, data: SESSION_STORE.get(key) };
}

function appendSessionTurn(sessionData, userMsg, assistantMsg, locationName = null) {
  sessionData.messages.push({ role: 'user', content: userMsg }, { role: 'assistant', content: assistantMsg });
  if (sessionData.messages.length > 16) {
    sessionData.messages = sessionData.messages.slice(-16);
  }
  if (locationName) {
    sessionData.lastLocation = locationName;
  }
}

function buildProviderConfig(kind, apiKey, source) {
  const spec = PROVIDER_TABLE[kind] || PROVIDER_TABLE.gemini;
  return {
    kind: spec.kind,
    providerName: typeof spec.providerName === 'function' ? spec.providerName() : spec.providerName,
    apiKey,
    baseUrl: spec.baseUrl,
    model: spec.defaultModel(),
    source
  };
}

function classifyProviderByKey(key, explicitProvider = 'auto') {
  if (explicitProvider && explicitProvider !== 'auto') return explicitProvider;
  if (key.startsWith('AIza')) return 'gemini';
  if (key.startsWith('gsk_')) return 'groq';
  if (key.startsWith('sk-or-')) return 'openrouter';
  if (key.startsWith('sk-')) return 'openai';
  return 'gemini';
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
    const first = Array.isArray(data?.models) ? data.models[0] : null;
    const chosen = process.env.OLLAMA_MODEL || first?.name || first?.model || null;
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
 * Resolve the highest-priority configured LLM provider from user key, env vars, or local Ollama.
 */
export async function resolveAgentProvider({ apiKey = '', userProvider = 'auto', allowLocalProbe = true } = {}) {
  const cleanUserKey = typeof apiKey === 'string' ? apiKey.trim() : '';
  if (cleanUserKey.length > 10) {
    return buildProviderConfig(classifyProviderByKey(cleanUserKey, userProvider), cleanUserKey, 'user_key');
  }

  const envSources = [
    ['gemini', process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY],
    ['groq', process.env.GROQ_API_KEY],
    ['openrouter', process.env.OPENROUTER_API_KEY],
    ['openai', process.env.OPENAI_API_KEY]
  ];
  for (const [kind, val] of envSources) {
    if (val && val.trim()) return buildProviderConfig(kind, val.trim(), 'env');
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

function buildSystemInstruction({ profile, airQuality, baseline, diurnal, language }) {
  const langLine =
    language?.code && language.code !== 'en'
      ? `IMPORTANT: Respond strictly in ${language.name} (${language.nativeName}) using warm, clear everyday language accessible to both village and urban families.`
      : 'Respond clearly in natural, helpful English.';

  return [
    'You are ClearHearth AI Agent, a knowledgeable, empathetic real-time environmental health and clean-air assistant.',
    'Always use tools whenever the user asks about another city, comparisons, "what-if" scenarios, or scientific/policy facts rather than guessing measurements.',
    `Active User Context: City=${profile.cityName} (AQI ${airQuality.aqi}, PM2.5 ${airQuality.pm25} µg/m³, PM10 ${airQuality.pm10} µg/m³, NO2 ${airQuality.no2} µg/m³, Wind ${airQuality.windKmh} km/h, Temp ${airQuality.tempC}°C, Inversion=${airQuality.inversionStrength}, Best Window=${diurnal.bestWindow.label}); Household=${profile.householdSize} people (children=${profile.hasChildren}, seniors/asthma=${profile.hasSeniorsOrAsthma}), Indoor PM2.5~${baseline.indoorPm25} µg/m³, Filtration=${profile.filtration}, Cooking=${profile.cookingFuel}, Heating=${profile.heatingSource}, Commute=${profile.commuteMode}.`,
    'Answer directly first, then give practical science-backed takeaways and clear bullet points.',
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
    if (!res.body) throw new Error('Streaming body unavailable');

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
          // Ignore malformed keep-alive chunk
        }
      }
    }
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Gemini Function-Calling Agent Loop with optional real-time SSE streaming.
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
    if (reply.answer) ctx.onDelta?.(reply.answer);
    return reply;
  }

  const systemInstruction = buildSystemInstruction(ctx);
  const contents = ctx.history.slice(-8).map((turn) => ({
    role: turn.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: turn.content }]
  }));
  contents.push({ role: 'user', parts: [{ text: ctx.question }] });

  const useStreaming = typeof ctx.onDelta === 'function';
  const method = useStreaming ? 'streamGenerateContent?alt=sse' : 'generateContent';
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(provider.model)}:${method}`;

  for (let step = 0; step < MAX_TOOL_STEPS; step++) {
    const reqOpts = {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': provider.apiKey },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: systemInstruction }] },
        contents,
        tools: [{ functionDeclarations: AGENT_TOOL_DECLARATIONS }]
      })
    };

    const parts = [];
    const fnCalls = [];
    let streamedText = '';

    const collectParts = (incoming) => {
      for (const p of incoming || []) {
        if (typeof p.text === 'string' && p.text.length > 0) {
          streamedText += p.text;
          if (useStreaming) ctx.onDelta(p.text);
        }
        if (p.functionCall) fnCalls.push(p);
        parts.push(p);
      }
    };

    if (useStreaming) {
      await consumeSseResponse(endpoint, reqOpts, LLM_TIMEOUT_MS, (chunk) => {
        collectParts(chunk?.candidates?.[0]?.content?.parts);
      });
    } else {
      const payload = await fetchJson(endpoint, reqOpts, LLM_TIMEOUT_MS);
      collectParts(payload?.candidates?.[0]?.content?.parts);
    }

    if (fnCalls.length === 0) {
      const answerText = streamedText.trim();
      if (!answerText) throw new Error('Gemini returned empty response');
      return { answer: answerText, citations: ctx.citations, model: provider.model };
    }

    contents.push({ role: 'model', parts });
    const responseParts = [];
    for (const part of fnCalls) {
      const result = await executeAgentTool(part.functionCall.name, part.functionCall.args, ctx);
      responseParts.push({ functionResponse: { name: part.functionCall.name, response: result } });
    }
    contents.push({ role: 'user', parts: responseParts });
  }

  throw new Error('Agent reached maximum reasoning steps without final response');
}

async function appendOpenAIToolResponses(toolCalls, messages, ctx) {
  for (const tc of toolCalls) {
    let parsedArgs = {};
    try {
      parsedArgs = tc.function?.arguments ? JSON.parse(tc.function.arguments) : {};
    } catch {
      parsedArgs = {};
    }
    const result = await executeAgentTool(tc.function?.name, parsedArgs, ctx);
    messages.push({ role: 'tool', tool_call_id: tc.id, content: JSON.stringify(result) });
  }
}

/**
 * OpenAI-compatible Tool-Calling Agent Loop (Groq, OpenRouter, OpenAI, Ollama, Custom).
 */
async function runOpenAICompatibleAgent(provider, ctx) {
  const messages = [
    { role: 'system', content: buildSystemInstruction(ctx) },
    ...ctx.history.slice(-8).map((t) => ({ role: t.role, content: t.content })),
    { role: 'user', content: ctx.question }
  ];
  const tools = AGENT_TOOL_DECLARATIONS.map((fn) => ({ type: 'function', function: fn }));
  const headers = {
    'Content-Type': 'application/json',
    ...(provider.apiKey && provider.apiKey !== 'ollama' ? { Authorization: `Bearer ${provider.apiKey}` } : {})
  };
  const endpoint = `${provider.baseUrl}/chat/completions`;
  const useStreaming = typeof ctx.onDelta === 'function';

  for (let step = 0; step < MAX_TOOL_STEPS; step++) {
    const reqOpts = {
      method: 'POST',
      headers,
      body: JSON.stringify({ model: provider.model, messages, tools, temperature: 0.4, ...(useStreaming ? { stream: true } : {}) })
    };

    let contentText = '';
    let toolCalls = [];

    if (useStreaming) {
      const toolCallMap = new Map();
      await consumeSseResponse(endpoint, reqOpts, LLM_TIMEOUT_MS, (chunk) => {
        const delta = chunk?.choices?.[0]?.delta;
        if (!delta) return;
        if (typeof delta.content === 'string' && delta.content.length > 0) {
          contentText += delta.content;
          ctx.onDelta(delta.content);
        }
        for (const tc of delta.tool_calls || []) {
          const idx = tc.index ?? 0;
          if (!toolCallMap.has(idx)) {
            toolCallMap.set(idx, { id: tc.id || `call_${idx}`, type: 'function', function: { name: '', arguments: '' } });
          }
          const acc = toolCallMap.get(idx);
          if (tc.id) acc.id = tc.id;
          if (tc.function?.name) acc.function.name += tc.function.name;
          if (tc.function?.arguments) acc.function.arguments += tc.function.arguments;
        }
      });
      toolCalls = Array.from(toolCallMap.values());
    } else {
      const data = await fetchJson(endpoint, reqOpts, LLM_TIMEOUT_MS);
      const msg = data?.choices?.[0]?.message;
      if (!msg) throw new Error(`${provider.providerName} returned no message`);
      contentText = msg.content || '';
      toolCalls = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
    }

    if (toolCalls.length === 0) {
      const answerText = contentText.trim();
      if (!answerText) throw new Error(`${provider.providerName} returned empty text`);
      return { answer: answerText, citations: ctx.citations, model: provider.model };
    }

    messages.push({ role: 'assistant', content: contentText || null, tool_calls: toolCalls });
    await appendOpenAIToolResponses(toolCalls, messages, ctx);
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
  const m2 = m1 ? null : question.match(/([a-zA-Z\s.'-]+?)\s+(?:vs\.?|versus)\s+([a-zA-Z\s.'-]+)/i);
  const m = m1 || m2;
  if (!m) return null;
  const a = cleanCityPhrase(m[1]);
  const b = cleanCityPhrase(m[2]);
  return a.length >= 2 && b.length >= 2 ? [a, b] : null;
}

function extractSingleCityQuery(question, currentCityName) {
  const patterns = [
    /(?:aqi|air quality|pm2\.?5|pollution|smog|weather|forecast|temperature|air)\s+(?:in|of|at|for)\s+([A-Za-z][A-Za-z\s,.'-]{1,40})/i,
    /(?:how is|what is|check|show|fly to|go to|zoom to)\s+(?:the\s+)?(?:air|aqi|weather|smog)?\s*(?:in|at|of|for|to)?\s*([A-Z][A-Za-z\s,.'-]{1,35})/,
    /what about\s+([A-Za-z][A-Za-z\s,.'-]{1,35})/i
  ];
  const ignored = new Set(['here', 'there', 'my city', 'this city', 'home', 'indoors', 'outside', 'winter', 'summer', 'india', 'today', 'now', 'children', 'kids', 'morning', 'evening']);
  for (const re of patterns) {
    const m = question.match(re);
    const candidate = m?.[1] ? cleanCityPhrase(m[1]) : '';
    if (candidate.length >= 2 && !ignored.has(candidate.toLowerCase())) {
      if (!currentCityName || !currentCityName.toLowerCase().includes(candidate.toLowerCase())) return candidate;
    }
  }
  return null;
}

function parseSimulationOverrides(q) {
  const simArgs = {};
  if (q.includes('hepa')) simArgs.filtration = 'hepa';
  else if (q.includes('corsi')) simArgs.filtration = 'corsi_rosenthal';
  else if (q.includes('merv')) simArgs.filtration = 'merv13';
  if (q.includes('induction')) simArgs.cookingFuel = 'induction';
  else if (q.includes('hood') || q.includes('lpg')) simArgs.cookingFuel = 'gas_hood';
  if (q.includes('heat pump')) simArgs.heatingSource = 'heat_pump';
  else if (q.includes('electric')) simArgs.heatingSource = 'electric_space';
  if (/metro|bus|transit|carpool/.test(q)) simArgs.commuteMode = 'transit';
  else if (/\bev\b|electric vehicle/.test(q)) simArgs.commuteMode = 'ev';
  if (q.includes('seal') || q.includes('tight')) simArgs.windowSeal = 'tight';
  if (q.includes('stop') && q.includes('incense')) simArgs.indoorCombustion = false;
  return simArgs;
}

async function runAutonomousToolAgent(ctx) {
  const qRaw = ctx.question.trim();
  const q = qRaw.toLowerCase();
  const langCode = ctx.language?.code || 'en';

  if (/^(hi|hello|hey|namaste|namaskar|hola|vanakkam|sat sri akal|who are you|what can you do|help)\b/i.test(q) && q.length < 55) {
    recordTrace(ctx, 'Checked active location context');
    return {
      answer:
        `**Hello! I am the ClearHearth AI Agent.**\n\n` +
        `I currently monitor **${ctx.profile.cityName}** (**AQI ${ctx.airQuality.aqi}** · **PM2.5 ${ctx.airQuality.pm25} µg/m³**, cleanest window **${ctx.diurnal.bestWindow.label}**).\n\n` +
        `Ask me anything in real time:\n` +
        `- **Live city lookups:** *"What is the AQI in Tokyo or Mumbai right now?"*\n` +
        `- **Comparisons:** *"Compare Delhi and Bengaluru air quality"*\n` +
        `- **What-if impact math:** *"What happens to indoor PM2.5 if I add a HEPA purifier or switch to induction?"*\n` +
        `- **Health, masks & policy:** *"How do N95 masks work?"*, *"What is GRAP Stage 4?"*, *"Why does thermal inversion happen?"*`,
      citations: [],
      model: 'clearhearth-tool-agent'
    };
  }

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

  if (/\b(what if|if i|if we|simulate|calculate|impact of|switching to|switch to|add a|buying a)\b/i.test(q) &&
      /\b(hepa|purifier|corsi|merv|induction|lpg|wood|coal|metro|transit|ev|electric|seal|window|incense)\b/i.test(q)) {
    const sim = await executeAgentTool('simulate_household_impact', parseSimulationOverrides(q), ctx);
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

  if (/\b(hourly|forecast|what time|when should|best time|schedule|morning|evening|tonight|tomorrow)\b/i.test(q) &&
      !q.includes('grap') && !q.includes('stubble')) {
    recordTrace(ctx, `Analyzed 24h boundary layer for ${ctx.profile.cityName}`);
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

  const isHomeRoutineTopic =
    /\b(open windows?|ventilat|air out|corsi|diy box|box fan|corsirosenthal|child|kids|school|walking bus|playground|chulha|cookstove|gas stove|back burner|kitchen smoke)\b/i.test(q);
  if (isHomeRoutineTopic) {
    recordTrace(ctx, `Tailored home exposure analysis for ${ctx.profile.cityName}`);
    const offline = langCode !== 'en'
      ? localizeOfflineChat(qRaw, ctx.profile, ctx.airQuality, ctx.diurnal, ctx.baseline, langCode)
      : generateOfflineChatReply(qRaw, ctx.profile, ctx.airQuality);
    return {
      answer: offline.answer.replace(/\n\n\*Tip: Connect a Gemini API key[\s\S]*$/i, ''),
      citations: offline.citations || [],
      model: 'clearhearth-tool-agent'
    };
  }

  const searchTerm = qRaw.replace(/^(what is|what are|what does|why does|why do|how does|how do|how can|how to|tell me about|explain|define)\s+/i, '').replace(/\?+$/g, '').trim() || qRaw;
  const knowledge = await executeAgentTool('search_knowledge_base', { query: searchTerm, languageCode: langCode }, ctx);

  if (knowledge.findings.length > 0) {
    const primary = knowledge.findings[0];
    const extra = knowledge.findings[1];
    const lines = [`**${primary.title}**\n\n${primary.summary}`];
    lines.push(primary.actionTip
      ? `\n**Practical Step for ${ctx.profile.cityName} (AQI ${ctx.airQuality.aqi}):** ${primary.actionTip}`
      : `\n**Local Context (${ctx.profile.cityName}):** Current AQI is **${ctx.airQuality.aqi}** (PM2.5 **${ctx.airQuality.pm25} µg/m³**); your cleanest outdoor window today is **${ctx.diurnal.bestWindow.label}**.`);
    if (extra && extra.title !== primary.title) {
      const snippet = extra.summary.length > 260 ? `${extra.summary.slice(0, 257).trim()}...` : extra.summary;
      lines.push(`\n**Related Context (${extra.source}):** ${snippet}`);
    }
    return { answer: lines.join('\n'), citations: knowledge.citations, model: 'clearhearth-tool-agent' };
  }

  recordTrace(ctx, `Evaluated household profile in ${ctx.profile.cityName}`);
  if (langCode !== 'en') {
    return { ...localizeOfflineChat(qRaw, ctx.profile, ctx.airQuality, ctx.diurnal, ctx.baseline, langCode), model: 'clearhearth-tool-agent' };
  }

  return {
    answer:
      `**Context for "${qRaw}" (${ctx.profile.cityName} · AQI ${ctx.airQuality.aqi}):**\n\n` +
      `- **Current Air:** PM2.5 is **${ctx.airQuality.pm25} µg/m³**, estimated indoor PM2.5 in your home is **~${ctx.baseline.indoorPm25} µg/m³**, and the cleanest outdoor window is **${ctx.diurnal.bestWindow.label}**.\n` +
      `- **Tip:** For full conversational AI reasoning on open-ended topics, use the on-device neural AI, connect a key via 🔑, or ask me to check any city's live AQI, compare cities, or run household simulations.`,
    citations: [],
    model: 'clearhearth-tool-agent'
  };
}

function buildToolFactsSummary(ctx, agentReply) {
  return [
    `Active Location: ${ctx.profile.cityName}, AQI ${ctx.airQuality.aqi}, PM2.5 ${ctx.airQuality.pm25} µg/m³, PM10 ${ctx.airQuality.pm10} µg/m³, NO2 ${ctx.airQuality.no2} µg/m³, Wind ${ctx.airQuality.windKmh} km/h, Temp ${ctx.airQuality.tempC}°C, Inversion ${ctx.airQuality.inversionStrength}, Cleanest Window ${ctx.diurnal.bestWindow.label}.`,
    `Household Profile: ${ctx.profile.householdSize} people, children=${ctx.profile.hasChildren}, seniors/asthma=${ctx.profile.hasSeniorsOrAsthma}, indoor PM2.5 ~${ctx.baseline.indoorPm25} µg/m³, filtration=${ctx.profile.filtration}, cooking=${ctx.profile.cookingFuel}, heating=${ctx.profile.heatingSource}.`,
    agentReply?.answer ? `Live Tool Findings:\n${agentReply.answer}` : ''
  ].filter(Boolean).join('\n\n');
}

/**
 * Execute an AI Agent turn (LLM tool-calling with optional streaming, or Autonomous Tool Agent fallback).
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
    provider = await resolveAgentProvider({ apiKey, userProvider, allowLocalProbe: allowExternalTools });
  }

  if (provider) {
    try {
      const llmReply = provider.kind === 'gemini'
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
