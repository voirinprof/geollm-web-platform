import type {
  ChatMessage,
  Device,
  GenerateOptions,
  GenerationResult,
  LoadMetrics,
  LoadProgress,
  ModelDType,
  ModelSpec,
} from './LanguageModelProvider';
import type { EngineConfig } from './TransformersEngine';

/** Messages main thread → worker. */
export type WorkerRequest =
  | { type: 'load'; id: number; model: ModelSpec; device: Device; dtype?: ModelDType; config: EngineConfig }
  | { type: 'generate'; id: number; messages: ChatMessage[]; options: Omit<GenerateOptions, 'signal' | 'onText'> }
  // options.interruptFlag (SharedArrayBuffer-backed) is shared, not copied, by postMessage.
  | { type: 'interrupt' }
  | { type: 'dispose'; id: number };

/** Messages worker → main thread. */
export type WorkerResponse =
  | { type: 'progress'; id: number; progress: LoadProgress }
  | { type: 'loaded'; id: number; metrics: LoadMetrics }
  | { type: 'text'; id: number; text: string }
  | { type: 'generated'; id: number; result: GenerationResult }
  | { type: 'disposed'; id: number }
  | { type: 'error'; id: number; message: string };
