# ClearHearth — Winter Smog & Clean-Air Community Assistant

**ClearHearth** is a GenAI-powered assistant that helps families and communities navigate severe winter smog and urban air pollution. It pairs real-time or preset winter inversion telemetry with a household lifestyle profiler, live personal/community impact simulation, and **Gemini 4 Hydrogen** (`gemini-4-hydrogen`) via the **Gemini Interactions API**.

## Features

- **Location & Winter Boundary-Layer Telemetry**: Supports 8 high-smog winter archetypes (New Delhi, Lahore, Salt Lake City, Milan, Kraków, Beijing, Ulaanbaatar, London) plus live city search via Open-Meteo Air Quality & Geocoding APIs, displaying a 24-hour thermal inversion curve and optimal midday ventilation/errand window.
- **Tailored Family & Lifestyle Engine**: Adapts advice to household size, young children, seniors/asthma sensitivity, window sealing, heating source, cooking fuel, commute mode/distance, indoor filtration, and budget tier.
- **Direct Impact Simulator**: Toggling actions updates both **personal lung protection** (estimated indoor PM2.5 drop and daily inhaled PM2.5 µg/day reduction vs. WHO guidelines) and **community impact** (grams/week of PM2.5 & smog-precursor NOₓ avoided, monthly kg CO₂e saved, and a 50-household neighborhood multiplier).
- **Cause → Mechanism → Direct Impact Explanations**: Every routine, indoor air hack, and sustainable alternative explains *why* winter inversions amplify the issue and *how* the change works.
- **Community Pact Builder**: Generates shareable Neighborhood, School Gate, or Apartment/HOA action pacts with copy-ready outreach messages.
- **Gemini 4 Hydrogen Interactions API + Instant Local Mode**: Works out of the box using the built-in `Local Scientific Engine`, and seamlessly upgrades to live **Gemini 4 Hydrogen** (`POST /v1/interactions`, structured JSON `response_format`, stateful `previous_interaction_id`, and `google_search` grounding) when `GEMINI_API_KEY` is configured or entered in **AI Settings**.

## Running Locally

Requires Node.js 20+ (zero external npm dependencies needed).

```powershell
# Start with built-in Local Scientific Engine (or set $env:GEMINI_API_KEY="your-key" for live Gemini 4 Hydrogen)
node server.mjs
# Or using Antigravity's bundled Node runtime:
agy-node.cmd server.mjs
```

Then open **http://127.0.0.1:3080** in your browser.

## Running Tests

```powershell
node --test tests/impact-engine.test.mjs tests/server.test.mjs
# Or:
agy-node.cmd --test tests/impact-engine.test.mjs tests/server.test.mjs
```

## Deploying to Render

This repository includes a Render Blueprint (`render.yaml`) and automatically binds to `0.0.0.0:$PORT` when `PORT` is provided.

### Option 1: Deploy via Render Blueprint (`render.yaml`)
1. Push this repository to GitHub or GitLab.
2. In the [Render Dashboard](https://dashboard.render.com/), click **New + → Blueprint**.
3. Connect your repository (`render.yaml` is detected automatically).
4. When prompted for `GEMINI_API_KEY`, paste your Gemini API key (or leave it blank to run in `Local Scientific Engine` mode and optionally enter a key per-session in **AI Settings**).
5. Click **Apply** — Render will run `npm test`, start `node server.mjs`, and verify `/api/health`.

### Option 2: Manual Web Service
- **Runtime**: `Node` (Node 20 or 22)
- **Build Command**: `npm test` (or leave blank — there are zero external dependencies)
- **Start Command**: `node server.mjs`
- **Health Check Path**: `/api/health`
- **Environment Variable**: `GEMINI_API_KEY` (optional, enables live Gemini 4 Hydrogen)
