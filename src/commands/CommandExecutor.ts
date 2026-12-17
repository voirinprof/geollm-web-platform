import type { ToolRegistry } from '../tools/ToolRegistry';
import type { ToolContext } from '../tools/types';
import { parseCommandText } from './CommandParser';
import { CommandValidator } from './CommandValidator';
import { DiagnosticsLog, type ExecutionReport } from './Diagnostics';

const now = () => performance.now();
const round = (ms: number) => Math.round(ms * 100) / 100;

export interface RunOptions {
  source?: 'manual' | 'model';
  /** Validate only (Preview mode): never executes the tool. */
  dryRun?: boolean;
  /** Natural-language instruction that produced this command (model source), for diagnostics. */
  instruction?: string;
  /** Restricts the layers the command may use (see ValidateOptions.allowedLayers). */
  allowedLayers?: readonly string[];
}

/**
 * Pipeline: raw text → parse → validate → execute an allow-listed tool.
 * Nothing is ever evaluated as code; an invalid command is never executed.
 * Validation is always re-run immediately before execution, so a command
 * previewed earlier is checked against the *current* layer state.
 */
export class CommandExecutor {
  private nextId = 1;
  readonly validator: CommandValidator;

  constructor(
    private readonly registry: ToolRegistry,
    private readonly ctx: ToolContext,
    readonly log: DiagnosticsLog = new DiagnosticsLog(),
  ) {
    this.validator = new CommandValidator(registry, ctx.store);
  }

  async run(raw: string, options: RunOptions = {}): Promise<ExecutionReport> {
    const t0 = now();
    const parse = parseCommandText(raw);
    const t1 = now();
    const base = {
      id: this.nextId++,
      timestamp: new Date().toISOString(),
      source: options.source ?? 'manual',
      ...(options.instruction !== undefined ? { instruction: options.instruction.slice(0, 1000) } : {}),
      input: raw.slice(0, 2000),
      parse,
    } as const;

    if (!parse.ok) {
      return this.finish({
        ...base,
        status: 'parse_error',
        error: { key: `parse.${parse.code}`, params: { detail: parse.detail ?? '' } },
        timings: { parseMs: round(t1 - t0), validateMs: 0, totalMs: round(t1 - t0) },
      });
    }

    const validation = this.validator.validate(parse.value, { allowedLayers: options.allowedLayers });
    const t2 = now();
    const timings = { parseMs: round(t1 - t0), validateMs: round(t2 - t1), totalMs: round(t2 - t0) };
    if (!validation.ok || !validation.command) {
      return this.finish({ ...base, status: 'invalid', validation, timings });
    }
    if (options.dryRun) {
      return this.finish({ ...base, status: 'validated', validation, command: validation.command, timings });
    }

    const tool = this.registry.get(validation.command.operation)!;
    try {
      const result = await tool.execute(validation.command.parameters, this.ctx);
      const t3 = now();
      return this.finish({
        ...base,
        status: 'executed',
        validation,
        command: validation.command,
        result,
        timings: { ...timings, executeMs: round(t3 - t2), totalMs: round(t3 - t0) },
      });
    } catch (err) {
      const t3 = now();
      return this.finish({
        ...base,
        status: 'execution_error',
        validation,
        command: validation.command,
        error: { key: 'error.execution', params: { detail: (err as Error).message } },
        timings: { ...timings, executeMs: round(t3 - t2), totalMs: round(t3 - t0) },
      });
    }
  }

  private finish(report: ExecutionReport): ExecutionReport {
    this.log.push(report);
    return report;
  }
}
