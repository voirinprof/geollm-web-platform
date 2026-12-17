/**
 * Checks that reusing the prompt-prefix KV cache gives exactly the same greedy
 * output as a full recomputation, and measures the latency gain (Node, CPU).
 *   npx tsx scripts/check-prefix-cache.ts [modelId,...]
 */
import { readFileSync } from 'node:fs';
import type { CorpusItem } from '../src/benchmark/evaluate';
import { DirectTransformersProvider } from '../src/llm/DirectTransformersProvider';
import { findModel } from '../src/llm/models';
import { PromptBuilder } from '../src/llm/PromptBuilder';
import { createDefaultRegistry } from '../src/tools';
import { buildNodeContext } from './nodeContext';

const ids = (process.argv[2] ?? 'smollm2-135m,qwen2.5-0.5b').split(',');
const items = (JSON.parse(readFileSync(new URL('../datasets/eval/phase2_corpus.json', import.meta.url), 'utf8')) as { items: CorpusItem[] }).items.filter((_, i) => i % 5 === 0);
const { contextBuilder } = buildNodeContext();
const prompts = new PromptBuilder(createDefaultRegistry());
let mismatches = 0;
for (const id of ids) {
  const provider = new DirectTransformersProvider({ cacheDir: '.cache/models' });
  await provider.load({ model: findModel(id)!, device: 'cpu' });
  const ttft = { full: [] as number[], cached: [] as number[] };
  for (const item of items) {
    const p = prompts.build(item.instruction, contextBuilder.build('en'));
    const opts = { prefill: p.prefill, stopWhenJsonComplete: true, maxNewTokens: 120 };
    const full = await provider.generate(p.messages, { ...opts, reusePrefixCache: false });
    const cached = await provider.generate(p.messages, { ...opts, reusePrefixCache: true });
    const same = full.text === cached.text;
    if (!same) mismatches++;
    ttft.full.push(full.metrics.timeToFirstTokenMs ?? 0);
    if (!cached.metrics.prefixCacheBuilt) ttft.cached.push(cached.metrics.timeToFirstTokenMs ?? 0);
    console.log(`${same ? 'SAME' : 'DIFF'} ${id} cached=${cached.metrics.cachedPromptTokens}/${cached.metrics.promptTokens} built=${cached.metrics.prefixCacheBuilt} ttft ${full.metrics.timeToFirstTokenMs}→${cached.metrics.timeToFirstTokenMs} ms | ${item.instruction}`);
    if (!same) console.log(`   full:   ${full.text}\n   cached: ${cached.text}`);
  }
  const avg = (a: number[]) => Math.round(a.reduce((x, y) => x + y, 0) / (a.length || 1));
  console.log(`== ${id}: mean TTFT full ${avg(ttft.full)} ms, with reused prefix ${avg(ttft.cached)} ms`);
  await provider.dispose();
}
console.log(`mismatches: ${mismatches}`);
process.exit(mismatches ? 1 : 0);
