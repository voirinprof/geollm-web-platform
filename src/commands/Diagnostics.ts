import { LIMITS } from '../config';
import type { Message, ToolResult } from '../tools/types';
import type { ValidatedCommand } from './CommandSchema';
import type { ParseResult } from './CommandParser';
import type { ValidationOutcome } from './CommandValidator';

export type ReportStatus = 'parse_error' | 'invalid' | 'validated' | 'executed' | 'execution_error';

export interface Timings {
  parseMs: number;
  validateMs: number;
  /** Deterministic geoprocessing time (never includes model inference). */
  executeMs?: number;
  totalMs: number;
}

export interface ExecutionReport {
  id: number;
  timestamp: string;
  source: 'manual' | 'model';
  /** Instruction given to the model (source 'model'). */
  instruction?: string;
  /** Raw input, truncated for storage. */
  input: string;
  status: ReportStatus;
  parse: ParseResult;
  validation?: ValidationOutcome;
  command?: ValidatedCommand;
  result?: ToolResult;
  error?: Message;
  timings: Timings;
}

/** Bounded in-memory log of execution reports (newest first). */
export class DiagnosticsLog {
  private readonly reports: ExecutionReport[] = [];
  private readonly listeners = new Set<(r: ExecutionReport) => void>();

  push(report: ExecutionReport): void {
    this.reports.unshift(report);
    if (this.reports.length > LIMITS.maxDiagnostics) this.reports.length = LIMITS.maxDiagnostics;
    for (const l of this.listeners) l(report);
  }

  list(): readonly ExecutionReport[] {
    return this.reports;
  }

  subscribe(listener: (r: ExecutionReport) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  toJSON(): ExecutionReport[] {
    return [...this.reports];
  }
}
