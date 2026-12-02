import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';

import { handleRequest, startRenderKeepAlive, KEEP_ALIVE_INTERVAL_MS } from '../server.mjs';
import { runAirQualityAgent } from '../src/ai-agent.mjs';
import { CITY_PRESETS } from '../src/presets.mjs';
import { pm25ToAqi, getAqiCategory, summarizeSelectedImpact } from '../public/impact-math.js';
import { isSafeHttpUrl, consumeChatSse } from '../public/chat-view.js';
import { latLonToTile, tileToLatLon } from '../public/city-map.js';
import { wrapLon } from '../public/globe.js';
import { WORLD_COUNTRIES } from '../public/world-countries.js';

function invokeRoute(method, url, body = null, headers = {}) {
  const rawBody = typeof body === 'string' ? body : body !== null ? JSON.stringify(body) : '';
  const req = Readable.from(rawBody ? [Buffer.from(rawBody)] : []);
  req.method = method;
  req.url = url;
  req.headers = { host: 'localhost:3080', ...headers };

  return new Promise((resolve) => {
    const chunks = [];
    const res = {
      statusCode: 200,
      headers: {},
      writeHead(code, h) {
        this.statusCode = code;
        this.headers = h || {};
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

function makeSseStreamResponse(frames) {
  const payload = frames.map((f) => `data: ${typeof f === 'string' ? f : JSON.stringify(f)}\n\n`).join('');
  return new Response(payload, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' }
  });
}

test('Gemini SSE tool-calling loop executes local tools and streams answer deltas', async () => {
  const origFetch = globalThis.fetch;
  let step = 0;

  globalThis.fetch = async (url) => {
    assert.match(String(url), /streamGenerateContent\?alt=sse/);
    step += 1;
    if (step === 1) {
      return makeSseStreamResponse([
        {
          candidates: [
            {
              content: {
                parts: [{ functionCall: { name: 'get_live_air_quality', args: { location: 'Milan' } } }]
              }
            }
          ]
        }
      ]);
    }
    return makeSseStreamResponse([
      { candidates: [{ content: { parts: [{ text: 'Milan currently has ' }] } }] },
      { candidates: [{ content: { parts: [{ text: 'moderate winter air.' }] } }] }
    ]);
  };

  try {
    const traces = [];
    const deltas = [];
    const reply = await runAirQualityAgent({
      apiKey: 'AIzaMockGeminiTestKey12345',
      message: 'How is air in Milan?',
      profile: { cityId: 'delhi', cityName: 'New Delhi (NCR)' },
      airQuality: CITY_PRESETS.delhi,
      allowExternalTools: false,
      onTrace: (t) => traces.push(t),
      onDelta: (d) => deltas.push(d)
    });

    assert.equal(step, 2);
    assert.equal(reply.mode, 'ai_agent_llm');
    assert.equal(reply.answer, 'Milan currently has moderate winter air.');
    assert.equal(deltas.join(''), 'Milan currently has moderate winter air.');
    assert.ok(traces.some((t) => /Milan/i.test(t)));
    assert.ok(reply.focusLocation && /Milan/i.test(reply.focusLocation.name));
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('OpenAI-compatible SSE tool-calling loop handles chunked tool_calls and streams tokens', async () => {
  const origFetch = globalThis.fetch;
  let callNum = 0;

  globalThis.fetch = async (url) => {
    assert.match(String(url), /api\.groq\.com\/openai\/v1\/chat\/completions/);
    callNum += 1;
    if (callNum === 1) {
      return makeSseStreamResponse([
        { choices: [{ delta: { tool_calls: [{ index: 0, id: 'tc_1', function: { name: 'simulate_household_', arguments: '{"filtration":' } }] } }] },
        { choices: [{ delta: { tool_calls: [{ index: 0, function: { name: 'impact', arguments: '"hepa"}' } }] } }] },
        '[DONE]'
      ]);
    }
    return makeSseStreamResponse([
      { choices: [{ delta: { content: 'HEPA filtration ' } }] },
      { choices: [{ delta: { content: 'cuts indoor PM2.5.' } }] },
      '[DONE]'
    ]);
  };

  try {
    const deltas = [];
    const reply = await runAirQualityAgent({
      apiKey: 'gsk_MockGroqTestKey123456',
      message: 'What if I add a HEPA purifier?',
      profile: { cityId: 'delhi', cityName: 'New Delhi (NCR)', filtration: 'none' },
      airQuality: CITY_PRESETS.delhi,
      allowExternalTools: false,
      onDelta: (d) => deltas.push(d)
    });

    assert.equal(callNum, 2);
    assert.equal(reply.provider, 'Groq (Llama 3.3)');
    assert.equal(reply.answer, 'HEPA filtration cuts indoor PM2.5.');
    assert.equal(deltas.join(''), 'HEPA filtration cuts indoor PM2.5.');
    assert.ok(reply.toolTrace.some((t) => /Simulated household impact/i.test(t)));
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('Server enforces security headers, 400/413/429 status codes, ARIA attributes, and modular assets', async () => {
  const root = await invokeRoute('GET', '/');
  assert.equal(root.status, 200);
  assert.equal(root.headers['X-Content-Type-Options'], 'nosniff');
  assert.equal(root.headers['X-Frame-Options'], 'DENY');
  assert.equal(root.headers['Referrer-Policy'], 'strict-origin-when-cross-origin');
  assert.match(root.headers['Content-Security-Policy'], /tile\.openstreetmap\.org/);
  assert.match(root.text, /skip-link/);
  assert.match(root.text, /tabindex="0"/);
  assert.match(root.text, /role="tabpanel"/);

  for (const asset of ['/impact-math.js', '/chat-view.js', '/dashboard-view.js']) {
    const res = await invokeRoute('GET', asset);
    assert.equal(res.status, 200, `Missing static asset ${asset}`);
  }

  const badJson = await invokeRoute('POST', '/api/chat', '{not valid json');
  assert.equal(badJson.status, 400);

  const oversized = await invokeRoute('POST', '/api/chat', 'x'.repeat(270 * 1024));
  assert.equal(oversized.status, 413);

  let rateLimitedStatus = 200;
  for (let i = 0; i < 47; i++) {
    const r = await invokeRoute('POST', '/api/chat', { message: '   ' }, { 'x-enforce-rate-limit': '1', 'x-forwarded-for': '203.0.113.99' });
    rateLimitedStatus = r.status;
  }
  assert.equal(rateLimitedStatus, 429);

  const keepAlive = startRenderKeepAlive({ targetUrl: 'https://clearhearth.example.com', intervalMs: KEEP_ALIVE_INTERVAL_MS });
  assert.equal(keepAlive.pingUrl, 'https://clearhearth.example.com/api/ping');
  keepAlive.stop();

  const invalidTile = await invokeRoute('GET', '/api/tiles/99/0/0.png');
  assert.equal(invalidTile.status, 400);

  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    assert.match(String(url), /tile\.openstreetmap\.org\/12\/2878\/1828\.png/);
    return new Response(Buffer.from([137, 80, 78, 71]), {
      status: 200,
      headers: { 'Content-Type': 'image/png' }
    });
  };
  try {
    const proxiedTile = await invokeRoute('GET', '/api/tiles/12/2878/1828.png');
    assert.equal(proxiedTile.status, 200);
    assert.equal(proxiedTile.headers['Content-Type'], 'image/png');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('Frontend utilities enforce safe URLs, Mercator roundtrip, wrapLon, and world geometry', async () => {
  assert.equal(isSafeHttpUrl('https://en.wikipedia.org/wiki/Smog'), true);
  assert.equal(isSafeHttpUrl('http://example.com'), true);
  assert.equal(isSafeHttpUrl('javascript:alert(1)'), false);
  assert.equal(isSafeHttpUrl('data:text/html,<script>'), false);

  const tile = latLonToTile(28.6139, 77.209, 12);
  const back = tileToLatLon(tile.x, tile.y, 12);
  assert.ok(Math.abs(back.lat - 28.6139) < 1e-4);
  assert.ok(Math.abs(back.lon - 77.209) < 1e-4);

  assert.equal(wrapLon(190), -170);
  assert.equal(wrapLon(-190), 170);
  assert.ok(WORLD_COUNTRIES.length >= 170);

  const zeroSum = summarizeSelectedImpact({ indoorPm25: 50, dailyInhaledUg: 400 }, [], []);
  assert.equal(zeroSum.selectedCount, 0);
  assert.equal(zeroSum.projectedIndoorPm25, 50);
  assert.ok(pm25ToAqi(12) === 50 && getAqiCategory(50).label === 'Good');

  const events = [];
  const fakeRes = new Response('event: trace\ndata: {"step":"checking"}\n\nevent: done\ndata: {"answer":"ok"}\n\n');
  await consumeChatSse(fakeRes, {
    trace: (p) => events.push(['trace', p.step]),
    done: (p) => events.push(['done', p.answer])
  });
  assert.deepEqual(events, [['trace', 'checking'], ['done', 'ok']]);
});
