# ClearHearth — Global Winter Smog, Live AQI & Clean-Air AI Assistant

**ClearHearth** is a zero-dependency Node.js + HTML5 Canvas + Real-Time AI Agent web application that helps rural and urban families explore air quality anywhere on Earth, see winter thermal-inversion smog traps, simulate indoor/community exposure reductions, and ask real-time questions in English or any of **India’s 22 scheduled regional languages**.

---

## Key Features

- **3D Starry Earth Globe + Smooth OpenStreetMap City Transition**:
  - Opens directly on an interactive 3D Earth globe (`public/globe.js`) with all **177 world countries** (`public/world-countries.js`), floating search bar, regional language picker, dark/light theme toggle, and AI Assistant beside the search bar.
  - Searching any village, town, city, or clicking any country on the globe smoothly rotates and zooms Earth, then crossfades into an interactive **OpenStreetMap** (`tile.openstreetmap.org`) street map (`public/city-map.js`) with live AQI plume overlays and dark-mode tile adaptation.
- **Real-Time Multi-Tier AI Agent (`src/ai-agent.mjs` & `POST /api/chat/stream`)**:
  - **Live Server-Sent Events (SSE) Streaming**: Streams tool-execution steps (`trace`) and AI token responses (`delta`) in real time.
  - **Real Tool Calling**: Autonomously fetches live Open-Meteo AQI & weather for any city (`get_live_air_quality`), compares two cities side-by-side (`compare_cities_air_quality`), runs household exposure "what-if" simulations (`simulate_household_impact`), and searches Wikipedia + DuckDuckGo + environmental science references (`search_knowledge_base`).
  - **Flexible Real AI Backends (Zero-Key to Cloud LLMs)**:
    - **Cloud / Server LLMs**: Automatically uses `GEMINI_API_KEY` / `GOOGLE_API_KEY` (Gemini Function Calling & Gemini 4 Hydrogen Interactions API), `GROQ_API_KEY`, `OPENROUTER_API_KEY`, `OPENAI_API_KEY`, or custom `LLM_API_KEY` + `LLM_BASE_URL` (via `.env`, Render environment variables, or the optional compact `🔑` input inside the AI Assistant drawer).
    - **Local Open-Source Ollama**: Automatically detects local Ollama (`http://127.0.0.1:11434`) when running.
    - **Zero-Key On-Device Browser Neural AI (`public/browser-ai.js`, `public/llm-worker.js`)**: Uses **Chrome/Edge Built-in Gemini Nano** (`LanguageModel`) when available or lazy-loads **`onnx-community/Qwen2.5-0.5B-Instruct`** (`q4` quantized via `@huggingface/transformers` in a dedicated WebGPU/WASM Web Worker) grounded in live backend tool facts—requiring zero API keys.
- **23 Languages (English + All 22 Scheduled Indian Languages)**:
  - Full UI, search/globe controls, atmospheric telemetry, 24h charts, household profiles, tailored plans, community pacts, and AI chat localization across **English, Hindi, Bengali, Telugu, Marathi, Tamil, Urdu, Gujarati, Kannada, Odia, Malayalam, Punjabi, Assamese, Maithili, Santali, Kashmiri, Nepali, Konkani, Sindhi, Dogri, Manipuri, Bodo, and Sanskrit** (`public/i18n.js`, `src/offline-localization.mjs`).
- **24-Hour Boundary-Layer Telemetry & Household Impact Simulator**:
  - Live Open-Meteo air quality (`PM2.5`, `PM10`, `NO₂`, US AQI, wind, temperature) and 24-hour inversion trap vs. midday clean window curve (`src/air-quality-service.mjs`, `src/impact-engine.mjs`).
  - Live personal indoor PM2.5 / µg-per-day lung dose calculations alongside weekly PM2.5, NOₓ, CO₂e, and 50-household neighborhood impact.
  - Shareable Neighborhood, School Gate, and Apartment/HOA Community Pacts.
- **13-Minute Render Keep-Alive Ping**:
  - Built-in `GET /api/ping` endpoint plus a **13-minute** server self-ping (`startRenderKeepAlive`, targeting `KEEP_ALIVE_URL || RENDER_EXTERNAL_URL`) and client heartbeat to prevent Render free-tier 15-minute inactivity spin-downs.

---

## Project Structure

- `server.mjs` — Zero-dependency HTTP/SSE server, `.env` loader, static file handler, API routes, and 13-minute Render keep-alive scheduler.
- `src/ai-agent.mjs` & `src/agent-tools.mjs` — Real-time tool-calling AI Agent (`get_live_air_quality`, `compare_cities_air_quality`, `simulate_household_impact`, `search_knowledge_base`) with Gemini, OpenAI-compatible, Ollama, SSE streaming, and tool-routing fallback.
- `src/gemini-client.mjs` — Gemini 4 Hydrogen Interactions API structured JSON & grounded chat client.
- `src/air-quality-service.mjs` — Live Open-Meteo geocoding, AQI, and weather lookup with preset fallback (`src/presets.mjs`).
- `src/impact-engine.mjs` & `public/impact-math.js` — Shared EPA AQI breakpoints, 24h diurnal mixing window, indoor PM2.5 physics, action catalog, and impact calculator.
- `src/offline-localization.mjs` — Server-side localization for telemetry, action plans, pacts, and chat responses across Indian languages.
- `public/globe.js` & `public/world-countries.js` — 3D orthographic Earth globe with 3D-precomputed country polygons and back-face culling.
- `public/city-map.js` — Slippy tile street map using OpenStreetMap tiles with cached offscreen dark-mode filtering.
- `public/browser-ai.js` & `public/llm-worker.js` — On-device neural AI coordinator (Gemini Nano + WebGPU/WASM Qwen 2.5 Web Worker).
- `public/i18n.js`, `public/chat-view.js`, `public/dashboard-view.js`, `public/app.js`, `public/styles.css`, `public/index.html` — Modular, keyboard-accessible dark/light frontend UI.

---

## Running Tests

```powershell
node --test tests/impact-engine.test.mjs tests/server.test.mjs tests/agent-and-frontend.test.mjs
# Or:
agy-node.cmd --test tests/impact-engine.test.mjs tests/server.test.mjs tests/agent-and-frontend.test.mjs
```
