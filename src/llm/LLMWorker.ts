/// <reference lib="webworker" />
/**
 * Web Worker hosting Transformers.js, so that model loading and token
 * generation never block the map UI. Only plain data crosses the boundary.
 */
import { configureTransformers, TransformersEngine } from './TransformersEngine';
import type { WorkerRequest, WorkerResponse } from './workerProtocol';

const engine = new TransformersEngine();
const post = (msg: WorkerResponse) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(msg);

self.addEventListener('message', async (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;
  if (req.type === 'interrupt') {
    engine.interrupt();
    return;
  }
  try {
    if (req.type === 'load') {
      configureTransformers(req.config);
      const metrics = await engine.load(req.model, req.device, (progress) => post({ type: 'progress', id: req.id, progress }), req.dtype);
      post({ type: 'loaded', id: req.id, metrics });
    } else if (req.type === 'generate') {
      let lastPost = 0;
      const result = await engine.generate(req.messages, {
        ...req.options,
        onText: (text) => {
          // Throttle UI updates to ~30 per second.
          const t = performance.now();
          if (t - lastPost > 33) { lastPost = t; post({ type: 'text', id: req.id, text }); }
        },
      });
      post({ type: 'generated', id: req.id, result });
    } else if (req.type === 'dispose') {
      await engine.dispose();
      post({ type: 'disposed', id: req.id });
    }
  } catch (err) {
    post({ type: 'error', id: req.id, message: (err as Error).message ?? String(err) });
  }
});
