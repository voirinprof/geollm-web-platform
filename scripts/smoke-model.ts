/** Quick smoke test: load one model in Node (onnxruntime-node, CPU) and interpret one instruction. */
import { DirectTransformersProvider } from '../src/llm/DirectTransformersProvider';
import { findModel } from '../src/llm/models';
import { PromptBuilder } from '../src/llm/PromptBuilder';
import { createDefaultRegistry } from '../src/tools';
import { buildNodeContext } from './nodeContext';

const id = process.argv[2] ?? 'smollm2-135m';
const instruction = process.argv[3] ?? 'Affiche les parcs à moins de 300 mètres des écoles';
const model = findModel(id);
if (!model) throw new Error(`Unknown model ${id}`);
const { contextBuilder } = buildNodeContext();
const provider = new DirectTransformersProvider({ cacheDir: '.cache/models' });
let lastPct = -1;
const load = await provider.load({ model, device: 'cpu', onProgress: (p) => {
  const pct = p.totalBytes ? Math.floor((100 * p.loadedBytes) / p.totalBytes / 10) * 10 : 0;
  if (pct !== lastPct) { lastPct = pct; process.stdout.write(`${p.phase} ${pct}% `); }
} });
console.log('\nload', load);
const prompt = new PromptBuilder(createDefaultRegistry()).build(instruction, contextBuilder.build('en'));
const res = await provider.generate(prompt.messages, { prefill: prompt.prefill, stopWhenJsonComplete: true, maxNewTokens: 120 });
console.log(res);
await provider.dispose();
