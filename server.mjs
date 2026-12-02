import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { CITY_PRESETS } from './src/presets.mjs';
import {
  normalizeProfile,
  generateActionCatalog,
  summarizeSelectedImpact,
  generateOfflineCommunityPact,
  buildDiurnalSchedule
} from './src/impact-engine.mjs';
import { getAirQualityForLocation } from './src/air-quality-service.mjs';
import {
  generateGeminiTailoredPlan,
  generateGeminiCommunityPact
} from './src/gemini-client.mjs';
import { runAirQualityAgent, resolveAgentProvider } from './src/ai-agent.mjs';
import {
  localizePlanResult,
  localizeAirQualityPayload,
  localizeOfflinePact
} from './src/offline-localization.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, 'public');
const MAX_BODY_BYTES = 256 * 1024;
const RATE_WINDOW_MS = 60 * 1000;
const RATE_MAX_REQUESTS = 45;
const RATE_BUCKETS = new Map();

export const KEEP_ALIVE_INTERVAL_MS = Number(process.env.KEEP_ALIVE_INTERVAL_MS || 13 * 60 * 1000);

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Content-Security-Policy':
    "default-src 'self'; " +
    "script-src 'self' 'wasm-unsafe-eval' https://cdn.jsdelivr.net; " +
    "worker-src 'self' 'wasm-unsafe-eval' blob:; " +
    "style-src 'self' 'unsafe-inline'; " +
    "img-src 'self' https://tile.openstreetmap.org https://*.tile.openstreetmap.org https://*.tile.openstreetmap.fr data:; " +
    "connect-src 'self' https://cdn.jsdelivr.net https://huggingface.co https://*.hf.co; " +
    "frame-ancestors 'none'; base-uri 'self'"
};

const TILE_CACHE = new Map();
const MAX_TILE_CACHE = 300;
const TILE_TTL_MS = 60 * 60 * 1000;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png'
};

class HttpError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.statusCode = statusCode;
  }
}

// Load optional .env file at startup without overwriting shell environment variables
try {
  const envRaw = await fs.readFile(path.join(__dirname, '.env'), 'utf8');
  for (const line of envRaw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (key && process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
} catch {
  // No .env file present
}

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, {
    ...SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > MAX_BODY_BYTES) {
      throw new HttpError(413, 'Request payload too large');
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new HttpError(400, 'Invalid JSON request body');
  }
}

function resolveUserLlmKey(req) {
  const headerKey = req.headers['x-user-llm-key'] || req.headers['x-user-gemini-key'];
  return typeof headerKey === 'string' && headerKey.trim().length > 10 ? headerKey.trim() : '';
}

function resolveApiKey(req) {
  return resolveUserLlmKey(req) || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '';
}

function enforceRateLimit(req, pathname) {
  if (process.env.NODE_TEST_CONTEXT && req.headers['x-enforce-rate-limit'] !== '1') return;
  const aiPaths = new Set(['/api/plan', '/api/community-pact', '/api/chat', '/api/chat/stream']);
  if (!aiPaths.has(pathname)) return;

  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'local').split(',')[0].trim();
  const now = Date.now();
  const bucket = RATE_BUCKETS.get(ip);
  if (!bucket || now - bucket.windowStart > RATE_WINDOW_MS) {
    if (RATE_BUCKETS.size > 1000) RATE_BUCKETS.clear();
    RATE_BUCKETS.set(ip, { windowStart: now, count: 1 });
    return;
  }
  bucket.count += 1;
  if (bucket.count > RATE_MAX_REQUESTS) {
    throw new HttpError(429, 'Rate limit exceeded. Please wait a moment and try again.');
  }
}

async function serveStatic(res, reqPath) {
  const cleanPath = reqPath === '/' ? '/index.html' : reqPath;
  const resolved = path.resolve(PUBLIC_DIR, `.${cleanPath}`);
  if (resolved !== PUBLIC_DIR && !resolved.startsWith(PUBLIC_DIR + path.sep)) {
    sendJson(res, 403, { error: 'Forbidden' });
    return;
  }

  try {
    const stat = await fs.stat(resolved);
    if (!stat.isFile()) {
      sendJson(res, 404, { error: 'Not found' });
      return;
    }
    const ext = path.extname(resolved).toLowerCase();
    const content = await fs.readFile(resolved);
    res.writeHead(200, {
      ...SECURITY_HEADERS,
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache'
    });
    res.end(content);
  } catch {
    sendJson(res, 404, { error: 'Not found' });
  }
}

async function handleHealth(req, res) {
  const serverHasKey = Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY);
  const activeProvider = await resolveAgentProvider({
    apiKey: resolveUserLlmKey(req),
    allowLocalProbe: !process.env.NODE_TEST_CONTEXT
  });
  sendJson(res, 200, {
    ok: true,
    app: 'ClearHearth',
    model: 'gemini-4-hydrogen',
    serverGeminiConfigured: serverHasKey,
    agentConfigured: Boolean(activeProvider),
    agentProvider: activeProvider?.providerName || 'ClearHearth Tool Agent',
    agentModel: activeProvider?.model || 'clearhearth-tool-agent'
  });
}

async function handleAirQuality(url, res) {
  const aq = localizeAirQualityPayload(
    await getAirQualityForLocation({
      cityId: url.searchParams.get('cityId') || undefined,
      query: url.searchParams.get('query') || undefined,
      lat: url.searchParams.get('lat') || undefined,
      lon: url.searchParams.get('lon') || undefined,
      preferLive: url.searchParams.get('live') !== 'false'
    }),
    url.searchParams.get('lang') || 'en'
  );
  sendJson(res, 200, { airQuality: aq, diurnal: buildDiurnalSchedule(aq) });
}

function buildLocalPlanInsights(profile, airQuality, catalog, summary) {
  const cat = catalog.aqiCategory;
  return {
    executiveSummary:
      `In ${profile.cityName}, outdoor air is currently ${cat.label} (AQI ${airQuality.aqi}, PM2.5 ${airQuality.pm25} µg/m³) with ${airQuality.inversionStrength.toLowerCase()} winter inversion trapping. ` +
      `Based on your ${profile.householdSize}-person household and ${profile.heatingSource.replace('_', ' ')} / ${profile.commuteMode.replace('_', ' ')} routine, ` +
      `the fastest dual win is shifting errands to ${catalog.diurnal.bestWindow.label} and cutting indoor PM2.5 from ~${catalog.baseline.indoorPm25} µg/m³ down to ~${summary.projectedIndoorPm25} µg/m³.`,
    personalizedTips: catalog.actions.slice(0, 3).map((a) => ({
      pillar: a.category,
      title: a.title,
      whyItMattersHere: a.cause,
      directImpactExplanation: a.directImpact
    })),
    dailyScheduleHighlights: [
      {
        timeBlock: '06:30–10:30 · Morning Inversion Trap',
        action: 'Keep windows sealed, run indoor filtration, and avoid cold-start short car errands.',
        impactReason: `Morning surface PM2.5 peaks around ~${catalog.diurnal.peakMorningPm25} µg/m³ under cold stagnant air.`
      },
      {
        timeBlock: `${catalog.diurnal.bestWindow.label} · Solar Mixing Window`,
        action: 'Do a 10–15 min cross-breeze flush, grocery run, or brisk outdoor walk.',
        impactReason: `Midday warmth lifts the inversion lid, dropping PM2.5 to ~${catalog.diurnal.bestWindow.avgPm25} µg/m³.`
      },
      {
        timeBlock: '18:00–23:00 · Evening Re-Inversion & Sleep Prep',
        action: 'Close exterior drafts, cook with lids + exhaust/induction, and run bedroom HEPA/CR box.',
        impactReason: `Evening smoke & traffic re-accumulate toward ~${catalog.diurnal.peakEveningPm25} µg/m³ overnight.`
      }
    ],
    citations: []
  };
}

async function handlePlan(req, res) {
  const body = await readJsonBody(req);
  const langCode = body.language?.code || 'en';
  const profile = normalizeProfile(body.profile);
  const airQuality = body.airQuality || (await getAirQualityForLocation({ cityId: profile.cityId, query: profile.cityName }));
  const catalog = generateActionCatalog(profile, airQuality);
  const defaultSelected = catalog.actions.filter((a) => a.recommended).map((a) => a.id);
  const selectedIds = Array.isArray(body.selectedIds) ? body.selectedIds : defaultSelected;
  const summary = summarizeSelectedImpact(catalog.baseline, catalog.actions, selectedIds);

  let aiInsights = null;
  let mode = 'local_scientific_engine';
  let aiWarning = null;
  const apiKey = resolveApiKey(req);

  if (apiKey && body.useGemini !== false) {
    try {
      aiInsights = await generateGeminiTailoredPlan({
        apiKey,
        profile,
        airQuality,
        baseline: catalog.baseline,
        diurnal: catalog.diurnal,
        language: body.language || null,
        enableSearch: Boolean(body.enableSearch)
      });
      mode = 'gemini_4_hydrogen';
    } catch (err) {
      aiWarning = `Live Gemini unavailable (${err.message}); showing Local Scientific Engine analysis.`;
    }
  }

  const payload = localizePlanResult(
    {
      mode,
      aiWarning,
      profile,
      airQuality,
      ...catalog,
      selectedIds,
      summary,
      aiInsights: aiInsights || buildLocalPlanInsights(profile, airQuality, catalog, summary)
    },
    langCode
  );
  sendJson(res, 200, payload);
}

async function handleCommunityPact(req, res) {
  const body = await readJsonBody(req);
  const langCode = body.language?.code || 'en';
  const profile = normalizeProfile(body.profile);
  const airQuality = body.airQuality || (await getAirQualityForLocation({ cityId: profile.cityId, query: profile.cityName }));
  const diurnal = buildDiurnalSchedule(airQuality);
  const pactType = body.pactType || 'neighborhood';
  const apiKey = resolveApiKey(req);

  if (apiKey && body.useGemini !== false) {
    try {
      const pact = await generateGeminiCommunityPact({
        apiKey,
        profile,
        airQuality,
        diurnal,
        pactType,
        language: body.language || null
      });
      sendJson(res, 200, { mode: 'gemini_4_hydrogen', pact });
      return;
    } catch {
      // Fall through cleanly to offline generator
    }
  }

  if (langCode !== 'en') {
    sendJson(res, 200, { mode: 'local_scientific_engine', pact: localizeOfflinePact(profile, airQuality, diurnal, pactType, langCode) });
    return;
  }

  const offline = generateOfflineCommunityPact(profile, airQuality, pactType);
  sendJson(res, 200, {
    mode: 'local_scientific_engine',
    pact: {
      ...offline,
      outreachMessage:
        `Hi neighbors! With winter smog pushing ${profile.cityName} to AQI ${airQuality.aqi}, let's team up on our "${offline.title}". ` +
        `Even small shifts—like airing out during ${diurnal.bestWindow.label}, pausing outdoor leaf/wood fires on Red Air Days, and sharing school carpools—cut soot inside all our homes. Who wants to join?`
    }
  });
}

function buildAgentRequestOptions(req, body, message) {
  return {
    apiKey: resolveUserLlmKey(req),
    userProvider: req.headers['x-user-llm-provider'] || body.provider || 'auto',
    message,
    profile: body.profile,
    airQuality: body.airQuality,
    previousInteractionId: body.previousInteractionId || null,
    conversationId: body.conversationId || null,
    language: body.language || null,
    enableSearch: body.enableSearch !== false,
    allowExternalTools: body.allowExternalTools !== false,
    useLlm: body.useGemini !== false && body.useLlm !== false
  };
}

async function parseValidatedChatBody(req) {
  const body = await readJsonBody(req);
  const message = typeof body.message === 'string' ? body.message.trim() : '';
  if (!message) throw new HttpError(400, 'Message is required');
  return { body, message };
}

async function handleChat(req, res) {
  const { body, message } = await parseValidatedChatBody(req);
  const reply = await runAirQualityAgent(buildAgentRequestOptions(req, body, message));
  sendJson(res, 200, reply);
}

async function handleChatStream(req, res) {
  const { body, message } = await parseValidatedChatBody(req);

  res.writeHead(200, {
    ...SECURITY_HEADERS,
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no'
  });

  const writeEvent = (event, payload) => {
    res.write?.(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
  };

  let streamedAnyDelta = false;
  try {
    const reply = await runAirQualityAgent({
      ...buildAgentRequestOptions(req, body, message),
      onTrace: (step, toolTrace) => writeEvent('trace', { step, toolTrace }),
      onDelta: (text) => {
        streamedAnyDelta = true;
        writeEvent('delta', { text });
      }
    });
    writeEvent('done', { ...reply, streamed: streamedAnyDelta });
  } catch (err) {
    writeEvent('error', { error: err?.message || 'Streaming error' });
  }
  res.end();
}

async function handleTileProxy(pathname, res) {
  const m = pathname.match(/^\/api\/tiles\/(\d{1,2})\/(\d+)\/(\d+)\.png$/);
  if (!m) {
    sendJson(res, 404, { error: 'Not found' });
    return;
  }

  const z = Number(m[1]);
  const x = Number(m[2]);
  const y = Number(m[3]);
  const maxCoord = Math.pow(2, z);
  if (z < 0 || z > 18 || x < 0 || x >= maxCoord || y < 0 || y >= maxCoord) {
    sendJson(res, 400, { error: 'Invalid tile coordinates' });
    return;
  }

  const key = `${z}/${x}/${y}`;
  const cached = TILE_CACHE.get(key);
  if (cached && Date.now() - cached.ts < TILE_TTL_MS) {
    res.writeHead(200, {
      ...SECURITY_HEADERS,
      'Content-Type': 'image/png',
      'Cache-Control': 'public, max-age=3600'
    });
    res.end(cached.buf);
    return;
  }

  const upstreams = [
    `https://tile.openstreetmap.org/${z}/${x}/${y}.png`,
    `https://a.tile.openstreetmap.fr/hot/${z}/${x}/${y}.png`
  ];

  for (const upstreamUrl of upstreams) {
    try {
      const upstreamRes = await fetch(upstreamUrl, {
        headers: { 'User-Agent': 'ClearHearth-AirQuality-Explorer/1.0' },
        signal: AbortSignal.timeout(5000)
      });
      if (!upstreamRes.ok) continue;
      const buf = Buffer.from(await upstreamRes.arrayBuffer());
      if (buf.length === 0) continue;

      if (TILE_CACHE.size >= MAX_TILE_CACHE) {
        TILE_CACHE.delete(TILE_CACHE.keys().next().value);
      }
      TILE_CACHE.set(key, { buf, ts: Date.now() });

      res.writeHead(200, {
        ...SECURITY_HEADERS,
        'Content-Type': upstreamRes.headers.get('content-type') || 'image/png',
        'Cache-Control': 'public, max-age=3600'
      });
      res.end(buf);
      return;
    } catch {
      // Try next open-source tile mirror
    }
  }

  sendJson(res, 502, { error: 'OpenStreetMap tile upstream unavailable' });
}

export async function handleRequest(req, res) {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const { pathname } = url;

  try {
    enforceRateLimit(req, pathname);

    if (req.method === 'GET' && pathname.startsWith('/api/tiles/')) {
      await handleTileProxy(pathname, res);
      return;
    }

    if (req.method === 'GET' && pathname === '/api/ping') {
      sendJson(res, 200, { ok: true, service: 'ClearHearth', ts: Date.now() });
      return;
    }
    if (req.method === 'GET' && pathname === '/api/health') {
      await handleHealth(req, res);
      return;
    }
    if (req.method === 'GET' && pathname === '/api/presets') {
      sendJson(res, 200, { presets: Object.values(CITY_PRESETS) });
      return;
    }
    if (req.method === 'GET' && pathname === '/api/air-quality') {
      await handleAirQuality(url, res);
      return;
    }
    if (req.method === 'POST' && pathname === '/api/plan') {
      await handlePlan(req, res);
      return;
    }
    if (req.method === 'POST' && pathname === '/api/community-pact') {
      await handleCommunityPact(req, res);
      return;
    }
    if (req.method === 'POST' && pathname === '/api/chat') {
      await handleChat(req, res);
      return;
    }
    if (req.method === 'POST' && pathname === '/api/chat/stream') {
      await handleChatStream(req, res);
      return;
    }
    if (req.method === 'GET') {
      await serveStatic(res, pathname);
      return;
    }

    sendJson(res, 405, { error: 'Method not allowed' });
  } catch (err) {
    const status = err instanceof HttpError ? err.statusCode : 500;
    sendJson(res, status, { error: err?.message || 'Internal server error' });
  }
}

export function createAppServer() {
  return http.createServer(handleRequest);
}

export function startRenderKeepAlive({ targetUrl, intervalMs = KEEP_ALIVE_INTERVAL_MS } = {}) {
  const cleanBase = String(targetUrl || process.env.KEEP_ALIVE_URL || process.env.RENDER_EXTERNAL_URL || '')
    .trim()
    .replace(/\/+$/, '');
  if (!cleanBase) return null;

  const pingUrl = cleanBase.endsWith('/api/ping') || cleanBase.endsWith('/api/health')
    ? cleanBase
    : `${cleanBase}/api/ping`;

  const pingOnce = async () => {
    try {
      await fetch(pingUrl, {
        headers: { 'User-Agent': 'ClearHearth-KeepAlive/1.0' },
        signal: AbortSignal.timeout(8000)
      });
    } catch {
      // Transient network hiccup; next 13-minute tick will retry cleanly
    }
  };

  const timer = setInterval(pingOnce, intervalMs);
  timer.unref?.();
  return { pingUrl, intervalMs, timer, stop: () => clearInterval(timer) };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = Number(process.env.PORT || 3080);
  const host = process.env.HOST || (process.env.PORT ? '0.0.0.0' : '127.0.0.1');
  const server = createAppServer();
  server.listen(port, host, () => {
    console.log(`ClearHearth server listening at http://${host}:${port}`);
    const keepAlive = startRenderKeepAlive({
      targetUrl: process.env.KEEP_ALIVE_URL || process.env.RENDER_EXTERNAL_URL || `http://127.0.0.1:${port}`
    });
    if (keepAlive) {
      console.log(`Keep-alive ping scheduled every ${Math.round(keepAlive.intervalMs / 60000)}m -> ${keepAlive.pingUrl}`);
    }
  });
}
