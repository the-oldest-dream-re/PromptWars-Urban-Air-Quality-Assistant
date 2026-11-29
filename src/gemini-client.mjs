/**
 * Gemini Interactions API client (v1) using Gemini 4 Hydrogen (`gemini-4-hydrogen`).
 * Uses structured JSON outputs (`response_format`), `system_instruction`,
 * optional `google_search` grounding, and `previous_interaction_id` for stateful chat.
 */

const INTERACTIONS_ENDPOINT = 'https://generativelanguage.googleapis.com/v1/interactions';
const DEFAULT_MODEL = 'gemini-4-hydrogen';

export const PLAN_JSON_SCHEMA = {
  type: 'object',
  properties: {
    executiveSummary: {
      type: 'string',
      description: '2-3 sentence tailored briefing addressing the family location, current winter smog severity, and highest-leverage shift.'
    },
    personalizedTips: {
      type: 'array',
      description: '3 to 5 hyper-specific local tips tailored to the user city, transit, housing, and family needs.',
      items: {
        type: 'object',
        properties: {
          pillar: { type: 'string', enum: ['routine', 'indoor', 'alternative'] },
          title: { type: 'string' },
          whyItMattersHere: { type: 'string' },
          directImpactExplanation: { type: 'string' }
        },
        required: ['pillar', 'title', 'whyItMattersHere', 'directImpactExplanation']
      }
    },
    dailyScheduleHighlights: {
      type: 'array',
      description: '3 time-blocked daily guidance bullets (Morning Inversion, Midday Window, Evening Seal).',
      items: {
        type: 'object',
        properties: {
          timeBlock: { type: 'string' },
          action: { type: 'string' },
          impactReason: { type: 'string' }
        },
        required: ['timeBlock', 'action', 'impactReason']
      }
    }
  },
  required: ['executiveSummary', 'personalizedTips', 'dailyScheduleHighlights']
};

export const PACT_JSON_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    audience: { type: 'string' },
    pledges: {
      type: 'array',
      items: { type: 'string' },
      description: '4 concrete, realistic community commitments.'
    },
    estimatedImpact: { type: 'string' },
    outreachMessage: {
      type: 'string',
      description: 'Short, warm message ready to paste into a neighborhood WhatsApp/email group.'
    }
  },
  required: ['title', 'audience', 'pledges', 'estimatedImpact', 'outreachMessage']
};

/**
 * Extract output text and url_citation annotations from an Interactions API response.
 */
export function extractInteractionOutput(interaction) {
  const steps = Array.isArray(interaction?.steps) ? interaction.steps : [];
  const textParts = [];
  const citations = [];
  const seenUrls = new Set();

  for (const step of steps) {
    if (step?.type === 'model_output' && Array.isArray(step.content)) {
      for (const block of step.content) {
        if (block?.type === 'text' && typeof block.text === 'string') {
          textParts.push(block.text);
          if (Array.isArray(block.annotations)) {
            for (const ann of block.annotations) {
              if (ann?.type === 'url_citation' && ann.url && !seenUrls.has(ann.url)) {
                seenUrls.add(ann.url);
                citations.push({
                  title: ann.title || ann.url,
                  url: ann.url
                });
              }
            }
          }
        }
      }
    }
  }

  return {
    id: interaction?.id || null,
    text: textParts.join('\n').trim(),
    citations,
    usage: interaction?.usage || null
  };
}

async function callInteractionsApi({ apiKey, body, timeoutMs = 22000 }) {
  if (!apiKey) {
    throw new Error('Missing Gemini API key');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(INTERACTIONS_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey
      },
      body: JSON.stringify(body),
      signal: controller.signal
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data?.error?.message || `Gemini API returned HTTP ${res.status}`;
      throw new Error(msg);
    }

    return extractInteractionOutput(data);
  } finally {
    clearTimeout(timer);
  }
}

function buildLanguageDirective(language) {
  if (!language || !language.code || language.code === 'en') return '';
  return ` IMPORTANT: Write ALL user-facing text values strictly in ${language.name} (${language.nativeName}) using simple, warm, everyday wording accessible to families in both rural villages and cities (explain terms plainly, e.g., cooking smoke, crop-residue/leaf burning, midday window opening).`;
}

export async function generateGeminiTailoredPlan({
  apiKey,
  profile,
  airQuality,
  baseline,
  diurnal,
  language = null,
  enableSearch = false
}) {
  const systemInstruction =
    'You are ClearHearth, an environmental health & urban air-quality advisor helping families and communities navigate severe winter smog. ' +
    'Give practical, empathetic, location-tailored routines, indoor air hacks, and sustainable alternatives. ' +
    'Always explain the causal mechanism (thermal inversion, cold-start NOx, indoor infiltration, combustion soot) and the direct measurable impact on both lung exposure and neighborhood emissions. ' +
    'Do not invent live sensor numbers beyond the provided telemetry.' +
    buildLanguageDirective(language);

  const prompt = [
    `Location: ${profile.cityName} (AQI ${airQuality.aqi}, PM2.5 ${airQuality.pm25} µg/m³, NO2 ${airQuality.no2} µg/m³, Temp ${airQuality.tempC}°C, Wind ${airQuality.windKmh} km/h, Inversion: ${airQuality.inversionStrength}).`,
    `Local Context: ${airQuality.localContext}`,
    `Optimal Midday Mixing Window: ${diurnal.bestWindow.label} (avg ~${diurnal.bestWindow.avgPm25} µg/m³).`,
    `Household Profile: ${profile.householdSize} people, children=${profile.hasChildren}, seniors/asthma=${profile.hasSeniorsOrAsthma}, dwelling=${profile.dwellingType}, windowSeal=${profile.windowSeal}, commute=${profile.commuteMode} (${profile.commuteKmPerDay} km/day), heating=${profile.heatingSource}, cooking=${profile.cookingFuel}, filtration=${profile.filtration}, indoorCombustion=${profile.indoorCombustion}, budget=${profile.budgetTier}.`,
    `Modeled Baseline: Indoor PM2.5 ~${baseline.indoorPm25} µg/m³, Daily inhaled PM2.5 ~${baseline.dailyInhaledUg} µg/day, Household emissions ~${baseline.weeklyPm25Grams} g PM2.5/week & ${baseline.weeklyNoxGrams} g NOx/week.`,
    'Generate a concise, high-impact JSON plan tailored specifically to this family and city.'
  ].join('\n');

  const body = {
    model: DEFAULT_MODEL,
    system_instruction: systemInstruction,
    input: prompt,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: PLAN_JSON_SCHEMA
    }
  };

  if (enableSearch) {
    body.tools = [{ type: 'google_search' }];
  }

  const out = await callInteractionsApi({ apiKey, body });
  const parsed = JSON.parse(out.text);
  return {
    ...parsed,
    interactionId: out.id,
    citations: out.citations,
    model: DEFAULT_MODEL
  };
}

export async function generateGeminiCommunityPact({
  apiKey,
  profile,
  airQuality,
  diurnal,
  pactType = 'neighborhood',
  language = null
}) {
  const systemInstruction =
    'You are ClearHearth, a community clean-air organizer. Create realistic, neighbor-friendly winter smog pacts with clear pollution reduction explanations.' +
    buildLanguageDirective(language);

  const prompt =
    `Create a "${pactType}" winter clean-air community pact for ${profile.cityName} (AQI ${airQuality.aqi}, PM2.5 ${airQuality.pm25} µg/m³). ` +
    `Local drivers: ${(airQuality.primaryDrivers || []).join(', ')}. Optimal outdoor window: ${diurnal.bestWindow.label}. ` +
    `Include 4 concrete pledges, an honest estimated impact statement, and a warm copy-paste neighborhood outreach message.`;

  const out = await callInteractionsApi({
    apiKey,
    body: {
      model: DEFAULT_MODEL,
      system_instruction: systemInstruction,
      input: prompt,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: PACT_JSON_SCHEMA
      }
    }
  });

  const parsed = JSON.parse(out.text);
  return {
    ...parsed,
    interactionId: out.id,
    model: DEFAULT_MODEL
  };
}

export async function chatWithGeminiAdvisor({
  apiKey,
  message,
  profile,
  airQuality,
  baseline,
  diurnal,
  previousInteractionId = null,
  language = null,
  enableSearch = true
}) {
  const systemInstruction =
    'You are ClearHearth, a GenAI winter smog & indoor air quality assistant powered by Gemini 4 Hydrogen. ' +
    'Tailor every answer to the user’s location, household vulnerabilities, and lifestyle. ' +
    'Structure advice clearly: (1) Immediate actionable recommendation, (2) Why it works scientifically in winter smog, and (3) Direct quantified impact on personal exposure and community emissions. Keep responses concise, empathetic, and practical.' +
    buildLanguageDirective(language);

  const contextHeader = previousInteractionId
    ? `[Updated context: ${profile.cityName}, AQI ${airQuality.aqi}, PM2.5 ${airQuality.pm25} µg/m³, Indoor ~${baseline.indoorPm25} µg/m³, Best window ${diurnal.bestWindow.label}]\n`
    : `[Household & Air Context: City=${profile.cityName}, AQI=${airQuality.aqi}, Outdoor PM2.5=${airQuality.pm25} µg/m³, Estimated Indoor PM2.5=${baseline.indoorPm25} µg/m³, Best Mixing Window=${diurnal.bestWindow.label}, Family=${profile.householdSize} (children=${profile.hasChildren}, seniors/asthma=${profile.hasSeniorsOrAsthma}), Commute=${profile.commuteMode} ${profile.commuteKmPerDay} km/d, Heating=${profile.heatingSource}, Cooking=${profile.cookingFuel}, Filtration=${profile.filtration}, Budget=${profile.budgetTier}]\n`;

  const body = {
    model: DEFAULT_MODEL,
    system_instruction: systemInstruction,
    input: `${contextHeader}User Question: ${message}`
  };

  if (previousInteractionId) {
    body.previous_interaction_id = previousInteractionId;
  }
  if (enableSearch) {
    body.tools = [{ type: 'google_search' }];
  }

  const out = await callInteractionsApi({ apiKey, body });
  return {
    answer: out.text,
    interactionId: out.id,
    citations: out.citations,
    model: DEFAULT_MODEL
  };
}
