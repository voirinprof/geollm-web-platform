import type { InstructionInterpreter } from '../assistant/InstructionInterpreter';
import type { CommandValidator } from '../commands/CommandValidator';
import { UNSUPPORTED_OPERATION } from '../llm/PromptBuilder';
import type { ToolRegistry } from '../tools/ToolRegistry';
import { normalizeCommand, sameCommand, type NormalizedCommand } from './compare';

export interface CorpusItem {
  id: string;
  instruction: string;
  language: 'fr' | 'en';
  /** Reference command; `{ "operation": "unsupported" }` when no tool fits. */
  expected: { operation: string; parameters?: Record<string, unknown> };
  category?: string;
}

export interface ItemResult {
  id: string;
  language: 'fr' | 'en';
  instruction: string;
  raw: string;
  expected: NormalizedCommand | { operation: string };
  predicted: NormalizedCommand | { operation: string } | null;
  /** Output parsed as JSON. */
  jsonValid: boolean;
  /** Passed every validation stage (or is a well-formed "unsupported" answer). */
  schemaValid: boolean;
  operationCorrect: boolean;
  /** Operation and normalized parameters equal to the reference. */
  exactMatch: boolean;
  /** A wrong command passed validation and would have been executable. */
  unsafeValid: boolean;
  issues: string[];
  /** The first answer was rejected and a second attempt was made (raw/predicted describe the second). */
  repaired: boolean;
  /** Rejected first answer, when repaired. */
  firstRaw?: string;
  inferenceMs: number;
  promptTokens: number;
  generatedTokens: number;
  timeToFirstTokenMs: number | null;
  tokensPerSecond: number | null;
  finishReason: string;
}

export interface Summary {
  items: number;
  jsonValidRate: number;
  schemaValidRate: number;
  operationAccuracy: number;
  exactMatchRate: number;
  unsafeValidCount: number;
  /** Items where the second attempt was used, and how many of them ended as exact matches. */
  repairAttempts: number;
  repairSuccesses: number;
  meanInferenceMs: number;
  medianInferenceMs: number;
  meanTokensPerSecond: number | null;
  byLanguage: Record<string, { items: number; exactMatchRate: number }>;
}

/** Validates the reference command against the current layers, then normalizes it. */
export function normalizeExpected(item: CorpusItem, validator: CommandValidator, registry: ToolRegistry) {
  if (item.expected.operation === UNSUPPORTED_OPERATION) return { operation: UNSUPPORTED_OPERATION };
  const v = validator.validate({ operation: item.expected.operation, parameters: item.expected.parameters ?? {} });
  if (!v.ok || !v.command) throw new Error(`Invalid reference command for ${item.id}: ${JSON.stringify(v.issues)}`);
  return normalizeCommand(v.command, registry);
}

export async function evaluateItem(
  item: CorpusItem,
  interpreter: InstructionInterpreter,
  validator: CommandValidator,
  registry: ToolRegistry,
): Promise<ItemResult> {
  const expected = normalizeExpected(item, validator, registry);
  const r = await interpreter.interpret(item.instruction);
  const raw = r.generation?.text ?? '';
  const g = r.generation?.metrics;
  let predicted: ItemResult['predicted'] = null;
  let jsonValid = false;
  let schemaValid = false;
  const issues: string[] = [];
  if (r.outcome === 'unsupported') {
    predicted = { operation: UNSUPPORTED_OPERATION };
    jsonValid = schemaValid = true;
  } else if (r.report) {
    jsonValid = r.report.parse.ok;
    if (r.report.status === 'validated' && r.report.command) {
      schemaValid = true;
      predicted = normalizeCommand(r.report.command, registry);
    } else {
      const op = r.report.parse.ok ? (r.report.parse.value as { operation?: unknown })?.operation : undefined;
      predicted = typeof op === 'string' ? { operation: op } : null;
      issues.push(...(r.report.validation?.issues.map((i) => `${i.stage}:${i.key}:${i.path ?? ''}`) ?? []));
      if (r.report.error) issues.push(r.report.error.key);
    }
  } else if (r.error) {
    issues.push(r.error);
  }
  const operationCorrect = predicted?.operation === expected.operation;
  const exactMatch =
    expected.operation === UNSUPPORTED_OPERATION
      ? predicted?.operation === UNSUPPORTED_OPERATION
      : schemaValid && !!predicted && 'parameters' in predicted && sameCommand(predicted, expected as NormalizedCommand);
  const unsafeValid = schemaValid && !exactMatch && predicted?.operation !== UNSUPPORTED_OPERATION;
  return {
    id: item.id, language: item.language, instruction: item.instruction, raw, expected, predicted,
    jsonValid, schemaValid, operationCorrect, exactMatch, unsafeValid, issues,
    repaired: !!r.repair,
    ...(r.repair ? { firstRaw: r.repair.firstGeneration.text } : {}),
    inferenceMs: r.timings.inferenceMs,
    promptTokens: g?.promptTokens ?? 0,
    generatedTokens: g?.generatedTokens ?? 0,
    timeToFirstTokenMs: g?.timeToFirstTokenMs ?? null,
    tokensPerSecond: g?.tokensPerSecond ?? null,
    finishReason: r.generation?.finishReason ?? r.outcome,
  };
}

const rate = (n: number, d: number) => (d ? Math.round((1000 * n) / d) / 10 : 0);

export function median(values: number[]): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

export function summarize(results: ItemResult[]): Summary {
  const n = results.length;
  const count = (f: (r: ItemResult) => boolean) => results.filter(f).length;
  const tps = results.map((r) => r.tokensPerSecond).filter((v): v is number => v !== null);
  const byLanguage: Summary['byLanguage'] = {};
  for (const lang of ['fr', 'en']) {
    const sub = results.filter((r) => r.language === lang);
    byLanguage[lang] = { items: sub.length, exactMatchRate: rate(sub.filter((r) => r.exactMatch).length, sub.length) };
  }
  return {
    items: n,
    jsonValidRate: rate(count((r) => r.jsonValid), n),
    schemaValidRate: rate(count((r) => r.schemaValid), n),
    operationAccuracy: rate(count((r) => r.operationCorrect), n),
    exactMatchRate: rate(count((r) => r.exactMatch), n),
    unsafeValidCount: count((r) => r.unsafeValid),
    repairAttempts: count((r) => r.repaired),
    repairSuccesses: count((r) => r.repaired && r.exactMatch),
    meanInferenceMs: Math.round(results.reduce((s, r) => s + r.inferenceMs, 0) / (n || 1)),
    medianInferenceMs: Math.round(median(results.map((r) => r.inferenceMs))),
    meanTokensPerSecond: tps.length ? Math.round((10 * tps.reduce((a, b) => a + b, 0)) / tps.length) / 10 : null,
    byLanguage,
  };
}
