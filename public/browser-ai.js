/**
 * Browser-side Real-Time Neural AI coordinator.
 * Supports:
 *   1. Chrome / Edge Built-in Gemini Nano (`LanguageModel` / `window.ai.languageModel`) - zero download.
 *   2. Dedicated Web Worker running `onnx-community/Qwen2.5-0.5B-Instruct` (WebGPU / WASM) with live token streaming.
 */

export class BrowserNeuralAgent {
  constructor({ onStatus } = {}) {
    this.onStatus = onStatus || (() => {});
    this.worker = null;
    this.workerReady = false;
    this.workerLoading = false;
    this.workerFailed = false;
    this.backendLabel = '';
    this.nanoAvailable = null; // null | 'available' | 'unavailable'
    this.pendingJobs = new Map();
    this.jobSeq = 0;
  }

  async checkNativeNano() {
    if (this.nanoAvailable !== null) return this.nanoAvailable === 'available';
    try {
      const lm = globalThis.LanguageModel || globalThis.ai?.languageModel;
      if (!lm) {
        this.nanoAvailable = 'unavailable';
        return false;
      }
      if (typeof lm.availability === 'function') {
        const avail = await lm.availability();
        this.nanoAvailable = avail === 'available' || avail === 'readily' ? 'available' : 'unavailable';
      } else if (typeof lm.capabilities === 'function') {
        const caps = await lm.capabilities();
        this.nanoAvailable = caps?.available === 'readily' ? 'available' : 'unavailable';
      } else {
        this.nanoAvailable = 'unavailable';
      }
    } catch {
      this.nanoAvailable = 'unavailable';
    }
    if (this.nanoAvailable === 'available') {
      this.backendLabel = 'Chrome Gemini Nano';
      this.onStatus({ state: 'ready', label: this.backendLabel });
    }
    return this.nanoAvailable === 'available';
  }

  isReady() {
    return this.nanoAvailable === 'available' || this.workerReady;
  }

  _ensureWorker() {
    if (this.worker || this.workerFailed || typeof Worker === 'undefined') return this.worker;
    try {
      this.worker = new Worker('/llm-worker.js', { type: 'module' });
      this.worker.addEventListener('message', (e) => {
        const msg = e.data || {};
        if (msg.type === 'status' || msg.type === 'progress') {
          this.workerLoading = true;
          this.onStatus({
            state: 'loading',
            progress: msg.progress ?? null,
            device: msg.device || 'webgpu',
            label: msg.progress !== null ? `Neural AI (${msg.progress}%)` : 'Loading Neural AI...'
          });
        } else if (msg.type === 'ready') {
          this.workerLoading = false;
          this.workerReady = true;
          this.backendLabel = `Qwen 2.5 Neural (${String(msg.device || 'wasm').toUpperCase()})`;
          this.onStatus({ state: 'ready', label: this.backendLabel });
        } else if (msg.type === 'delta') {
          const job = this.pendingJobs.get(msg.id);
          if (job) job.onDelta?.(msg.text);
        } else if (msg.type === 'done') {
          const job = this.pendingJobs.get(msg.id);
          if (job) {
            this.pendingJobs.delete(msg.id);
            job.resolve(msg.text);
          }
        } else if (msg.type === 'error') {
          if (msg.id === null) {
            this.workerLoading = false;
            this.workerFailed = true;
            this.onStatus({ state: 'unavailable', error: msg.error });
          } else {
            const job = this.pendingJobs.get(msg.id);
            if (job) {
              this.pendingJobs.delete(msg.id);
              job.reject(new Error(msg.error || 'Worker generation error'));
            }
          }
        }
      });
      this.worker.addEventListener('error', () => {
        this.workerLoading = false;
        this.workerFailed = true;
        this.onStatus({ state: 'unavailable' });
      });
    } catch {
      this.workerFailed = true;
    }
    return this.worker;
  }

  async warmup() {
    if (await this.checkNativeNano()) return true;
    if (this.workerReady || this.workerLoading || this.workerFailed) return this.workerReady;
    const w = this._ensureWorker();
    if (!w) return false;
    this.workerLoading = true;
    w.postMessage({ type: 'warmup' });
    return false;
  }

  _buildMessages({ question, toolFactsSummary, history = [], language }) {
    const langInstruction =
      language && language.code && language.code !== 'en'
        ? `Respond clearly in ${language.name} (${language.nativeName}).`
        : 'Respond clearly and concisely in English.';

    const systemPrompt = [
      'You are ClearHearth AI, a real-time atmospheric health and clean-air AI assistant.',
      'Use ONLY the live telemetry and tool facts below for measurements (do not invent AQI numbers).',
      'Directly answer the user question with helpful, practical, science-backed guidance.',
      langInstruction,
      '',
      toolFactsSummary || ''
    ].join('\n');

    const msgs = [{ role: 'system', content: systemPrompt }];
    for (const turn of history.slice(-4)) {
      msgs.push({ role: turn.role === 'assistant' ? 'assistant' : 'user', content: turn.content });
    }
    msgs.push({ role: 'user', content: question });
    return msgs;
  }

  async streamAnswer({ question, toolFactsSummary, history = [], language, onDelta }) {
    const messages = this._buildMessages({ question, toolFactsSummary, history, language });

    // Tier A: Built-in Chrome Gemini Nano
    if (await this.checkNativeNano()) {
      const lm = globalThis.LanguageModel || globalThis.ai?.languageModel;
      const session = await lm.create({
        systemPrompt: messages[0].content
      });
      try {
        const stream = await session.promptStreaming(question);
        let prevLen = 0;
        let full = '';
        for await (const chunk of stream) {
          const str = String(chunk || '');
          // Chrome Prompt API may yield either accumulated string or incremental delta
          const delta = str.length >= prevLen && prevLen > 0 && str.startsWith(full) ? str.slice(prevLen) : str;
          full = str.startsWith(full) && str.length >= prevLen ? str : full + delta;
          prevLen = full.length;
          if (delta) onDelta?.(delta);
        }
        return { text: full.trim(), provider: 'Chrome Gemini Nano (On-Device)' };
      } finally {
        session.destroy?.();
      }
    }

    // Tier B: Ready WebGPU/WASM Qwen 2.5 Neural Worker
    if (!this.workerReady || !this.worker) {
      throw new Error('Browser neural model still warming up');
    }

    const id = ++this.jobSeq;
    const text = await new Promise((resolve, reject) => {
      this.pendingJobs.set(id, { resolve, reject, onDelta });
      this.worker.postMessage({ type: 'generate', id, messages, maxNewTokens: 260 });
    });

    return { text, provider: this.backendLabel || 'Qwen 2.5 Neural (On-Device)' };
  }
}
