import test from 'node:test';
import assert from 'node:assert/strict';

import {
  pm25ToAqi,
  getAqiCategory,
  normalizeProfile,
  buildDiurnalSchedule,
  computeBaselineMetrics,
  generateActionCatalog,
  summarizeSelectedImpact,
  generateOfflineCommunityPact,
  generateOfflineChatReply
} from '../src/impact-engine.mjs';
import { CITY_PRESETS } from '../src/presets.mjs';
import { extractInteractionOutput } from '../src/gemini-client.mjs';
import { resolveAgentProvider, runAirQualityAgent } from '../src/ai-agent.mjs';
import { INDIAN_LANGUAGES, UI_TRANSLATIONS } from '../public/i18n.js';

test('pm25ToAqi maps standard EPA breakpoints accurately', () => {
  assert.equal(pm25ToAqi(0), 0);
  assert.equal(pm25ToAqi(12.0), 50);
  assert.ok(pm25ToAqi(35.4) >= 99 && pm25ToAqi(35.4) <= 101);
  assert.ok(pm25ToAqi(215) > 250);
  assert.equal(getAqiCategory(320).tier, 'severe');
  assert.equal(getAqiCategory(40).label, 'Good');
});

test('buildDiurnalSchedule detects midday mixing window lower than morning/evening inversion peaks', () => {
  const aq = CITY_PRESETS.salt_lake;
  const diurnal = buildDiurnalSchedule(aq);

  assert.equal(diurnal.hourly.length, 24);
  assert.ok(diurnal.bestWindow.startHour >= 10 && diurnal.bestWindow.endHour <= 17);
  assert.ok(diurnal.bestWindow.avgPm25 < diurnal.peakMorningPm25);
  assert.ok(diurnal.bestWindow.avgPm25 < diurnal.peakEveningPm25);
});

test('computeBaselineMetrics reflects filtration, sealing, and indoor combustion', () => {
  const aq = CITY_PRESETS.delhi;
  const unmitigated = normalizeProfile({
    cityId: 'delhi',
    windowSeal: 'leaky',
    filtration: 'none',
    cookingFuel: 'gas_unvented',
    indoorCombustion: true
  });
  const mitigated = normalizeProfile({
    cityId: 'delhi',
    windowSeal: 'tight',
    filtration: 'hepa',
    cookingFuel: 'induction',
    indoorCombustion: false
  });

  const baseHigh = computeBaselineMetrics(unmitigated, aq);
  const baseLow = computeBaselineMetrics(mitigated, aq);

  assert.ok(baseHigh.indoorPm25 > baseLow.indoorPm25 * 2);
  assert.ok(baseHigh.dailyInhaledUg > baseLow.dailyInhaledUg);
});

test('generateActionCatalog and summarizeSelectedImpact produce causal explanations and non-negative capped reductions', () => {
  const aq = CITY_PRESETS.krakow;
  const profile = normalizeProfile({
    cityId: 'krakow',
    cityName: 'Kraków',
    commuteMode: 'diesel_car',
    commuteKmPerDay: 24,
    heatingSource: 'wood_coal',
    filtration: 'none'
  });

  const catalog = generateActionCatalog(profile, aq);
  assert.ok(catalog.actions.some((a) => a.category === 'routine'));
  assert.ok(catalog.actions.some((a) => a.category === 'indoor'));
  assert.ok(catalog.actions.some((a) => a.category === 'alternative'));

  for (const act of catalog.actions) {
    assert.ok(act.cause.length > 15);
    assert.ok(act.mechanism.length > 15);
    assert.ok(act.directImpact.length > 15);
  }

  const allIds = catalog.actions.map((a) => a.id);
  const summary = summarizeSelectedImpact(catalog.baseline, catalog.actions, allIds);
  assert.ok(summary.projectedIndoorPm25 >= 4);
  assert.ok(summary.projectedIndoorPm25 < catalog.baseline.indoorPm25);
  assert.ok(summary.doseReductionPct > 0 && summary.doseReductionPct <= 78);
  assert.ok(summary.pm25AvoidedGWeek > 150);
  assert.ok(summary.community50HouseholdsPm25KgMonth > 0);
});

test('offline community pact and chat responder tailor output to question & city', () => {
  const aq = CITY_PRESETS.milan;
  const profile = normalizeProfile({ cityId: 'milan', cityName: 'Milan (Po Valley)' });

  const schoolPact = generateOfflineCommunityPact(profile, aq, 'school');
  assert.match(schoolPact.title, /Milan/i);
  assert.equal(schoolPact.pledges.length, 4);

  const winReply = generateOfflineChatReply('Can I open my windows right now?', profile, aq);
  assert.match(winReply.answer, /cross-breeze|window/i);
  assert.match(winReply.keyTakeaway, /\d{2}:00/);

  const crReply = generateOfflineChatReply('How to build a Corsi-Rosenthal box?', profile, aq);
  assert.match(crReply.answer, /MERV-13/i);
});

test('extractInteractionOutput parses Interactions API steps and url_citation annotations', () => {
  const mockInteraction = {
    id: 'int_123',
    steps: [
      { type: 'thought', summary: [{ type: 'text', text: 'Thinking...' }] },
      {
        type: 'model_output',
        content: [
          {
            type: 'text',
            text: 'Use metro and HEPA.',
            annotations: [
              { type: 'url_citation', title: 'EPA AirNow', url: 'https://airnow.gov' },
              { type: 'url_citation', title: 'EPA AirNow', url: 'https://airnow.gov' }
            ]
          }
        ]
      }
    ],
    usage: { total_tokens: 42 }
  };

  const out = extractInteractionOutput(mockInteraction);
  assert.equal(out.id, 'int_123');
  assert.equal(out.text, 'Use metro and HEPA.');
  assert.equal(out.citations.length, 1);
  assert.equal(out.citations[0].url, 'https://airnow.gov');
});

test('i18n supports English plus all 22 regional Indian languages with complete translations', () => {
  assert.equal(INDIAN_LANGUAGES.length, 23);
  for (const lang of INDIAN_LANGUAGES) {
    const dict = UI_TRANSLATIONS[lang.code];
    assert.ok(dict, `Missing UI_TRANSLATIONS for ${lang.code}`);
    assert.ok(dict.searchPlaceholder && dict.searchPlaceholder.length > 5);
    assert.ok(dict.ruralTipBody && dict.ruralTipBody.length > 10);
    assert.ok(dict.welcomeChat && dict.welcomeChat.length > 10);
  }
});

test('AI agent provider resolver detects key types and tool-calling agent handles real queries', async () => {
  const geminiCfg = await resolveAgentProvider({ apiKey: 'AIzaTestKey1234567890', allowLocalProbe: false });
  assert.equal(geminiCfg.kind, 'gemini');
  const groqCfg = await resolveAgentProvider({ apiKey: 'gsk_TestKey1234567890', allowLocalProbe: false });
  assert.equal(groqCfg.providerName, 'Groq (Llama 3.3)');
  const orCfg = await resolveAgentProvider({ apiKey: 'sk-or-v1-TestKey123456', allowLocalProbe: false });
  assert.equal(orCfg.providerName, 'OpenRouter');

  const cmpReply = await runAirQualityAgent({
    message: 'Compare Milan and Delhi air quality',
    profile: { cityId: 'delhi', cityName: 'New Delhi (NCR)' },
    airQuality: CITY_PRESETS.delhi,
    allowExternalTools: false,
    useLlm: false
  });
  assert.equal(cmpReply.mode, 'ai_agent_tools');
  assert.ok(cmpReply.toolTrace.some((t) => /Compared AQI/i.test(t)));
  assert.match(cmpReply.answer, /Milan/i);
  assert.match(cmpReply.answer, /Delhi/i);

  const simReply = await runAirQualityAgent({
    message: 'What if I add a HEPA purifier at home?',
    profile: { cityId: 'delhi', cityName: 'New Delhi (NCR)', filtration: 'none' },
    airQuality: CITY_PRESETS.delhi,
    allowExternalTools: false,
    useLlm: false
  });
  assert.ok(simReply.toolTrace.some((t) => /Simulated household impact/i.test(t)));
  assert.match(simReply.answer, /Indoor PM2\.5/i);

  const maskReply = await runAirQualityAgent({
    message: 'Do cloth masks work or do I need an N95 mask?',
    profile: { cityId: 'delhi', cityName: 'New Delhi (NCR)' },
    airQuality: CITY_PRESETS.delhi,
    allowExternalTools: false,
    useLlm: false
  });
  assert.match(maskReply.answer, /N95|electrostatic/i);
  assert.ok(maskReply.citations.length >= 1);
});
