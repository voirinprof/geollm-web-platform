import type { CommandExecutor } from '../commands/CommandExecutor';
import { parseCommandText } from '../commands/CommandParser';
import type { ExecutionReport } from '../commands/Diagnostics';
import { LIMITS } from '../config';
import type { ChatMessage, GenerationResult, LanguageModelProvider } from '../llm/LanguageModelProvider';
import { UNSUPPORTED_OPERATION, repairMessage, type BuiltPrompt, type PromptBuilder } from '../llm/PromptBuilder';
import type { MapContextBuilder } from '../map/MapContextBuilder';
import { t } from '../ui/i18n';

export type InterpretationOutcome =
  | 'command'          // the model produced output; see report.status for validity
  | 'unsupported'      // the model declared that no operation fits
  | 'rejected_input'   // the instruction itself was refused (empty / too long)
  | 'generation_error'
  | 'aborted';

export interface InterpretationResult {
  instruction: string;
  outcome: InterpretationOutcome;
  prompt?: BuiltPrompt;
  generation?: GenerationResult;
  /** Dry-run (validation only) report of the model output. */
  report?: ExecutionReport;
  error?: string;
  /**
   * Present when the first answer was rejected and the model was given one
   * second chance: the rejected answer, its report and the feedback sent.
   * `generation` / `report` / `outcome` above then describe the second answer.
   */
  repair?: { firstGeneration: GenerationResult; firstReport: ExecutionReport; feedback: string };
  timings: {
    /** Context + prompt construction. */
    promptMs: number;
    /** Model inference (includes time to first token). */
    inferenceMs: number;
    /** Parsing + validation of the model output. */
    validationMs: number;
    totalMs: number;
  };
}

export interface InterpretOptions {
  signal?: AbortSignal;
  onText?: (text: string) => void;
  maxNewTokens?: number;
  fewShot?: boolean;
  /** Give the model one second chance when its command is rejected (default true). */
  repair?: boolean;
}

/** English description of why a model answer was rejected (fed back to the model). */
export function rejectionReasons(report: ExecutionReport): string[] {
  if (!report.parse.ok) return [t(`parse.${report.parse.code}`, { detail: report.parse.detail ?? '' }, 'en')];
  return (report.validation?.issues ?? []).map((i) =>
    t(i.key, Object.fromEntries(Object.entries(i.params ?? {}).map(([k, v]) => [k, String(v)])), 'en'),
  );
}

const now = () => performance.now();
const r2 = (ms: number) => Math.round(ms * 100) / 100;

/**
 * Natural language → validated (but NOT executed) command.
 * The model only proposes; execution is a separate, explicit step.
 */
export class InstructionInterpreter {
  constructor(
    private readonly provider: LanguageModelProvider,
    private readonly prompts: PromptBuilder,
    private readonly context: MapContextBuilder,
    private readonly executor: CommandExecutor,
  ) {}

  async interpret(instruction: string, options: InterpretOptions = {}): Promise<InterpretationResult> {
    const t0 = now();
    const text = instruction.trim();
    const zero = { promptMs: 0, inferenceMs: 0, validationMs: 0, totalMs: 0 };
    if (!text || text.length > LIMITS.maxInstructionChars) {
      return { instruction, outcome: 'rejected_input', error: text ? 'instruction too long' : 'empty instruction', timings: zero };
    }

    const prompt = this.prompts.build(text, this.context.build('en'), { fewShot: options.fewShot });
    const t1 = now();
    const timings = () => ({ promptMs: r2(t1 - t0), inferenceMs: r2(inferenceMs), validationMs: r2(validationMs), totalMs: r2(now() - t0) });
    let inferenceMs = 0;
    let validationMs = 0;

    const attempt = async (messages: ChatMessage[]) => {
      const ts = now();
      try {
        const generation = await this.provider.generate(messages, {
          prefill: prompt.prefill,
          stopWhenJsonComplete: true,
          maxNewTokens: options.maxNewTokens ?? 160,
          signal: options.signal,
          onText: options.onText,
        });
        inferenceMs += now() - ts;
        return { generation };
      } catch (err) {
        inferenceMs += now() - ts;
        return { error: (err as Error).message };
      }
    };
    const check = async (generation: GenerationResult) => {
      const raw = generation.text.slice(0, LIMITS.maxCommandChars);
      const tp = now();
      const parsed = parseCommandText(raw);
      const parseMs = now() - tp;
      if (parsed.ok && (parsed.value as { operation?: unknown })?.operation === UNSUPPORTED_OPERATION) {
        validationMs += parseMs;
        return { unsupported: true as const };
      }
      const report = await this.executor.run(raw, { source: 'model', dryRun: true, instruction: text, allowedLayers: prompt.layers });
      // Use the executor's own timings: wall time around run() would also include
      // synchronous listeners (e.g. UI re-rendering of the history).
      validationMs += report.timings.parseMs + report.timings.validateMs;
      return { report };
    };

    const first = await attempt(prompt.messages);
    if (!first.generation) return { instruction, outcome: 'generation_error', prompt, error: first.error, timings: timings() };
    if (first.generation.finishReason === 'aborted') return { instruction, outcome: 'aborted', prompt, generation: first.generation, timings: timings() };
    const firstCheck = await check(first.generation);
    if (firstCheck.unsupported) return { instruction, outcome: 'unsupported', prompt, generation: first.generation, timings: timings() };
    const firstReport = firstCheck.report!;
    if (firstReport.status === 'validated' || options.repair === false || options.signal?.aborted) {
      return { instruction, outcome: 'command', prompt, generation: first.generation, report: firstReport, timings: timings() };
    }

    // One second chance: show the model its answer and the validator's errors.
    const feedback = repairMessage(rejectionReasons(firstReport), prompt.layers);
    const repair = { firstGeneration: first.generation, firstReport, feedback };
    const second = await attempt([
      ...prompt.messages,
      { role: 'assistant', content: first.generation.text },
      { role: 'user', content: feedback },
    ]);
    if (!second.generation) return { instruction, outcome: 'generation_error', prompt, repair, error: second.error, timings: timings() };
    if (second.generation.finishReason === 'aborted') return { instruction, outcome: 'aborted', prompt, repair, generation: second.generation, timings: timings() };
    const secondCheck = await check(second.generation);
    return {
      instruction,
      outcome: secondCheck.unsupported ? 'unsupported' : 'command',
      prompt,
      repair,
      generation: second.generation,
      report: secondCheck.report,
      timings: timings(),
    };
  }
}
