import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';

import { handleRequest, KEEP_ALIVE_INTERVAL_MS } from '../server.mjs';

function invokeRoute(method, url, bodyObj = null) {
  const rawBody = bodyObj !== null ? JSON.stringify(bodyObj) : '';
  const req = Readable.from(rawBody ? [Buffer.from(rawBody)] : []);
  req.method = method;
  req.url = url;
  req.headers = { host: 'localhost:3080' };

  return new Promise((resolve) => {
    const chunks = [];
    const res = {
      statusCode: 200,
      headers: {},
      writeHead(code, headers) {
        this.statusCode = code;
        this.headers = headers || {};
      },
      write(data) {
        if (data) chunks.push(Buffer.isBuffer(data) ? data : Buffer.from(String(data)));
      },
      end(data) {
        if (data) chunks.push(Buffer.isBuffer(data) ? data : Buffer.from(String(data)));
        const text = Buffer.concat(chunks).toString('utf8');
        resolve({
          status: this.statusCode,
          headers: this.headers,
          text,
          json: () => JSON.parse(text)
        });
      }
    };
    handleRequest(req, res);
  });
}

test('HTTP route handler serves UI and API endpoints cleanly', async () => {
  // Ping & Health
  assert.equal(KEEP_ALIVE_INTERVAL_MS, 13 * 60 * 1000);
  const pingRes = await invokeRoute('GET', '/api/ping');
  assert.equal(pingRes.status, 200);
  assert.equal(pingRes.json().ok, true);

  const healthRes = await invokeRoute('GET', '/api/health');
  assert.equal(healthRes.status, 200);
  const health = healthRes.json();
  assert.equal(health.ok, true);
  assert.equal(health.model, 'gemini-4-hydrogen');
  assert.ok(typeof health.agentProvider === 'string' && health.agentProvider.length > 0);

  // Static HTML and Globe assets
  const indexRes = await invokeRoute('GET', '/');
  assert.equal(indexRes.status, 200);
  assert.match(indexRes.text, /ClearHearth/);
  assert.match(indexRes.text, /earthGlobeCanvas/);
  assert.match(indexRes.text, /cityMapCanvas/);
  assert.doesNotMatch(indexRes.text, /cityPresetSelect/);
  assert.doesNotMatch(indexRes.text, /settingsModal/);

  const globeRes = await invokeRoute('GET', '/globe.js');
  assert.equal(globeRes.status, 200);
  assert.match(globeRes.text, /EarthGlobe/);

  const mapRes = await invokeRoute('GET', '/city-map.js');
  assert.equal(mapRes.status, 200);
  assert.match(mapRes.text, /CityMap/);

  const countriesRes = await invokeRoute('GET', '/world-countries.js');
  assert.equal(countriesRes.status, 200);
  assert.match(countriesRes.text, /WORLD_COUNTRIES/);
  assert.match(countriesRes.text, /India/);
  assert.match(countriesRes.text, /France/);

  const i18nRes = await invokeRoute('GET', '/i18n.js');
  assert.equal(i18nRes.status, 200);
  assert.match(i18nRes.text, /INDIAN_LANGUAGES/);
  assert.match(i18nRes.text, /Santali/);
  assert.match(i18nRes.text, /Manipuri/);

  // Path traversal protection
  const travRes = await invokeRoute('GET', '/../package.json');
  assert.ok(travRes.status === 403 || travRes.status === 404);

  // Air quality preset and custom coordinate lookup (live=false for deterministic offline test)
  const aqRes = await invokeRoute('GET', '/api/air-quality?cityId=salt_lake&live=false');
  assert.equal(aqRes.status, 200);
  const aqData = aqRes.json();
  assert.equal(aqData.airQuality.id, 'salt_lake');
  assert.equal(aqData.diurnal.hourly.length, 24);

  const customRes = await invokeRoute('GET', '/api/air-quality?lat=48.85&lon=2.35&query=Paris&live=false');
  assert.equal(customRes.status, 200);
  const customData = customRes.json();
  assert.equal(customData.airQuality.name, 'Paris');
  assert.equal(customData.airQuality.lat, 48.85);
  assert.equal(customData.airQuality.lon, 2.35);

  // Plan generation
  const planRes = await invokeRoute('POST', '/api/plan', {
    profile: { cityId: 'salt_lake', commuteMode: 'petrol_car', heatingSource: 'wood_coal' },
    airQuality: aqData.airQuality
  });
  assert.equal(planRes.status, 200);
  const plan = planRes.json();
  assert.equal(plan.mode, 'local_scientific_engine');
  assert.ok(plan.actions.length >= 5);
  assert.ok(plan.summary.doseReductionPct > 0);
  assert.ok(plan.aiInsights.executiveSummary.length > 20);

  // Community pact
  const pactRes = await invokeRoute('POST', '/api/community-pact', {
    profile: { cityId: 'salt_lake', cityName: 'Salt Lake City' },
    airQuality: aqData.airQuality,
    pactType: 'school'
  });
  assert.equal(pactRes.status, 200);
  const pactData = pactRes.json();
  assert.match(pactData.pact.title, /School/i);

  // Chat validation & reply
  const badChat = await invokeRoute('POST', '/api/chat', { message: '   ' });
  assert.equal(badChat.status, 400);

  const chatRes = await invokeRoute('POST', '/api/chat', {
    message: 'Should my kids walk to school today?',
    profile: { cityId: 'salt_lake', cityName: 'Salt Lake City' },
    airQuality: aqData.airQuality,
    allowExternalTools: false
  });
  assert.equal(chatRes.status, 200);
  const chatData = chatRes.json();
  assert.ok(chatData.answer.length > 30);
  assert.ok(Array.isArray(chatData.toolTrace));
  assert.ok(typeof chatData.conversationId === 'string' && chatData.conversationId.length > 0);

  const cityLookupChat = await invokeRoute('POST', '/api/chat', {
    message: 'What is the AQI in Salt Lake City?',
    profile: { cityId: 'delhi', cityName: 'New Delhi (NCR)' },
    airQuality: aqData.airQuality,
    allowExternalTools: false
  });
  assert.equal(cityLookupChat.status, 200);
  const cityLookupData = cityLookupChat.json();
  assert.ok(cityLookupData.focusLocation && /Salt Lake/i.test(cityLookupData.focusLocation.name));
  assert.ok(cityLookupData.toolTrace.some((t) => /Salt Lake/i.test(t)));

  // Full localization check across /api/air-quality, /api/plan, /api/community-pact, and /api/chat
  const hiAq = (await invokeRoute('GET', '/api/air-quality?cityId=delhi&live=false&lang=hi')).json();
  assert.match(hiAq.airQuality.climateNote, /हवा/);

  const hiPlan = (
    await invokeRoute('POST', '/api/plan', {
      profile: { cityId: 'delhi', cityName: 'New Delhi (NCR)' },
      airQuality: hiAq.airQuality,
      language: { code: 'hi', name: 'Hindi' }
    })
  ).json();
  assert.match(hiPlan.aiInsights.executiveSummary, /हवा|धुंध|PM2\.5/);
  assert.match(hiPlan.aiInsights.dailyScheduleHighlights[0].timeBlock, /सुबह/);
  assert.match(hiPlan.actions[0].title, /[\u0900-\u097F]/);

  const bnPact = (
    await invokeRoute('POST', '/api/community-pact', {
      profile: { cityId: 'delhi', cityName: 'Kolkata' },
      airQuality: aqData.airQuality,
      pactType: 'neighborhood',
      language: { code: 'bn', name: 'Bengali' }
    })
  ).json();
  assert.match(bnPact.pact.title, /[\u0980-\u09FF]/);

  const taChat = (
    await invokeRoute('POST', '/api/chat', {
      message: 'Should we open windows?',
      profile: { cityId: 'delhi', cityName: 'Chennai' },
      airQuality: aqData.airQuality,
      language: { code: 'ta', name: 'Tamil' }
    })
  ).json();
  assert.match(taChat.answer, /[\u0B80-\u0BFF]/);

  // Streaming SSE endpoint & browser neural AI assets
  const streamRes = await invokeRoute('POST', '/api/chat/stream', {
    message: 'Compare Milan and Delhi air quality',
    profile: { cityId: 'delhi', cityName: 'New Delhi (NCR)' },
    airQuality: aqData.airQuality,
    allowExternalTools: false
  });
  assert.equal(streamRes.status, 200);
  assert.match(streamRes.headers['Content-Type'], /text\/event-stream/);
  assert.match(streamRes.text, /event: trace/);
  assert.match(streamRes.text, /event: done/);
  assert.match(streamRes.text, /needsClientLlm/);

  const browserAiRes = await invokeRoute('GET', '/browser-ai.js');
  assert.equal(browserAiRes.status, 200);
  assert.match(browserAiRes.text, /BrowserNeuralAgent/);

  const workerRes = await invokeRoute('GET', '/llm-worker.js');
  assert.equal(workerRes.status, 200);
  assert.match(workerRes.text, /Qwen2\.5-0\.5B-Instruct/);
});
