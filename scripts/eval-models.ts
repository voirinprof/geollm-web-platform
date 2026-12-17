/**
 * Evaluates candidate models on the Phase 2 corpus, in Node (onnxruntime-node, CPU).
 * Same prompt builder, parser, validator and comparison as the browser app;
 * only the runtime differs (timings are NOT representative of WebGPU/WASM).
 *
 *   npx tsx scripts/eval-models.ts [modelId,...] [--no-fewshot] [--limit N] [--dtype q8]
 *
 * Writes docs/benchmarks/<date>-node-<model>.json and prints a summary table.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { InstructionInterpreter } from '../src/assistant/InstructionInterpreter';
import { evaluateItem, summarize, type CorpusItem, type ItemResult } from '../src/benchmark/evaluate';
import { CommandExecutor } from '../src/commands/CommandExecutor';
import { DirectTransformersProvider } from '../src/llm/DirectTransformersProvider';
import type { ModelDType } from '../src/llm/LanguageModelProvider';
import { MODEL_CATALOG, findModel } from '../src/llm/models';
import { PromptBuilder } from '../src/llm/PromptBuilder';
import { createDefaultRegistry } from '../src/tools';
import { buildNodeContext } from './nodeContext';

const args = process.argv.slice(2);
const fewShot = !args.includes('--no-fewshot');
const repair = !args.includes('--no-repair');
const limitIdx = args.indexOf('--limit');
const limit = limitIdx >= 0 ? Number(args[limitIdx + 1]) : Infinity;
const dtypeIdx = args.indexOf('--dtype');
const dtypeOverride = dtypeIdx >= 0 ? (args[dtypeIdx + 1] as ModelDType) : undefined;
const flagValues = new Set([limitIdx >= 0 ? args[limitIdx + 1] : undefined, dtypeIdx >= 0 ? args[dtypeIdx + 1] : undefined]);
const ids = (args.find((a) => !a.startsWith('--') && !flagValues.has(a)) ?? MODEL_CATALOG.map((m) => m.id).join(',')).split(',');

const corpus = JSON.parse(readFileSync(new URL('../datasets/eval/phase2_corpus.json', import.meta.url), 'utf8')) as { items: CorpusItem[] };
const items = corpus.items.slice(0, limit);
const outDir = new URL('../docs/benchmarks/', import.meta.url);
mkdirSync(outDir, { recursive: true });
const date = new Date().toISOString().slice(0, 10);

const rows: string[] = [];
for (const id of ids) {
  const base = findModel(id);
  if (!base) { console.error(`unknown model ${id}`); continue; }
  const model = dtypeOverride ? { ...base, dtype: { ...base.dtype, cpu: dtypeOverride } } : base;
  const { store, map, contextBuilder } = buildNodeContext();
  const registry = createDefaultRegistry();
  const executor = new CommandExecutor(registry, { store, map });
  const provider = new DirectTransformersProvider({ cacheDir: '.cache/models' });
  console.log(`\n=== ${model.label} (${model.repo}, cpu/${model.dtype.cpu}) fewShot=${fewShot} repair=${repair}`);
  let load;
  try {
    load = await provider.load({ model, device: 'cpu' });
  } catch (err) {
    console.error(`LOAD FAILED: ${(err as Error).message}`);
    rows.push(`| ${model.label} | load failed: ${(err as Error).message.slice(0, 80)} |`);
    continue;
  }
  console.log(`loaded: ${(load.filesBytes / 1e6).toFixed(0)} MB, files ${load.filesMs} ms, init ${load.initMs} ms`);
  const interpreter = new InstructionInterpreter(provider, new PromptBuilder(registry), contextBuilder, executor);
  // Wrap to pass the few-shot option through.
  const interp = { interpret: (t: string) => interpreter.interpret(t, { fewShot, repair }) } as InstructionInterpreter;
  const results: ItemResult[] = [];
  for (const item of items) {
    const r = await evaluateItem(item, interp, executor.validator, registry);
    results.push(r);
    const mark = (r.exactMatch ? '✓' : r.schemaValid ? '≠' : '✗') + (r.repaired ? 'R' : ' ');
    console.log(`${mark} [${item.language}] ${item.instruction}  →  ${r.raw.replace(/\s+/g, ' ').slice(0, 140)}${r.issues.length ? `  (${r.issues[0]})` : ''}`);
  }
  const summary = summarize(results);
  console.log(summary);
  writeFileSync(
    new URL(`${date}-node-${model.id}-${model.dtype.cpu}${fewShot ? '' : '-zeroshot'}${repair ? '' : '-norepair'}.json`, outDir),
    JSON.stringify({ date, runtime: 'node/onnxruntime-node cpu', prompt: 'v3 (mentioned layers only)', model, fewShot, repair, load, summary, results }, null, 1),
  );
  rows.push(
    `| ${model.label} | ${model.dtype.cpu} | ${(load.filesBytes / 1e6).toFixed(0)} MB | ${summary.jsonValidRate}% | ${summary.schemaValidRate}% | ${summary.operationAccuracy}% | ${summary.exactMatchRate}% | ${summary.byLanguage.fr!.exactMatchRate}% / ${summary.byLanguage.en!.exactMatchRate}% | ${summary.unsafeValidCount} | ${summary.repairSuccesses}/${summary.repairAttempts} | ${summary.medianInferenceMs} ms | ${summary.meanTokensPerSecond ?? '—'} |`,
  );
  await provider.dispose();
}

console.log('\n| Model | dtype | files | JSON valid | schema valid | operation | exact | exact FR / EN | wrong-but-valid | repaired ok/tried | median inference | tok/s |');
console.log('|---|---|---|---|---|---|---|---|---|---|---|---|');
for (const r of rows) console.log(r);
