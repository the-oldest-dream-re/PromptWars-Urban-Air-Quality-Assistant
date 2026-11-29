import { pipeline, TextStreamer, env } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3';

env.allowLocalModels = false;
env.useBrowserCache = true;

const MODEL_ID = 'onnx-community/Qwen2.5-0.5B-Instruct';
let generator = null;
let loadPromise = null;
let activeBackend = 'wasm';

async function initGenerator() {
  if (generator) return generator;
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    const hasWebGpu = typeof navigator !== 'undefined' && Boolean(navigator.gpu);
    const devicesToTry = hasWebGpu ? ['webgpu', 'wasm'] : ['wasm'];

    let lastErr = null;
    for (const device of devicesToTry) {
      try {
        self.postMessage({ type: 'status', status: 'loading', device });
        generator = await pipeline('text-generation', MODEL_ID, {
          device,
          dtype: 'q4',
          progress_callback: (info) => {
            if (info && (info.status === 'progress' || info.status === 'initiate' || info.status === 'done')) {
              self.postMessage({
                type: 'progress',
                file: info.file || '',
                progress: Number.isFinite(info.progress) ? Math.round(info.progress) : null,
                status: info.status
              });
            }
          }
        });
        activeBackend = device;
        self.postMessage({ type: 'ready', device: activeBackend, model: MODEL_ID });
        return generator;
      } catch (err) {
        lastErr = err;
      }
    }
    loadPromise = null;
    throw lastErr || new Error('Failed to load browser neural model');
  })();

  return loadPromise;
}

self.addEventListener('message', async (e) => {
  const msg = e.data || {};
  if (msg.type === 'warmup') {
    try {
      await initGenerator();
    } catch (err) {
      self.postMessage({ type: 'error', id: null, error: err?.message || 'Neural model unavailable' });
    }
    return;
  }

  if (msg.type === 'generate') {
    const { id, messages, maxNewTokens = 280 } = msg;
    try {
      const pipe = await initGenerator();
      const prompt = pipe.tokenizer.apply_chat_template(messages, {
        tokenize: false,
        add_generation_prompt: true
      });

      let assembled = '';
      const streamer = new TextStreamer(pipe.tokenizer, {
        skip_prompt: true,
        skip_special_tokens: true,
        callback_function: (chunk) => {
          if (chunk) {
            assembled += chunk;
            self.postMessage({ type: 'delta', id, text: chunk });
          }
        }
      });

      await pipe(prompt, {
        max_new_tokens: maxNewTokens,
        temperature: 0.45,
        do_sample: true,
        repetition_penalty: 1.08,
        streamer
      });

      self.postMessage({ type: 'done', id, text: assembled.trim(), device: activeBackend });
    } catch (err) {
      self.postMessage({ type: 'error', id, error: err?.message || 'Generation error' });
    }
  }
});
