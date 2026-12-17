import type { InstructionInterpreter } from './InstructionInterpreter';

/** Probe instruction and the only acceptable answer. */
export const SELF_TEST = {
  instruction: 'Show the schools',
  expected: { operation: 'show_layer', parameters: { layer: 'schools' } },
} as const;

export interface SelfTestResult {
  passed: boolean;
  /**
   * Why it failed: 'degenerate' = unparsable output (suspect the backend/quantization,
   * e.g. fp16 overflow on a GPU); 'wrong_answer' = well-formed JSON but wrong command
   * (the model itself is too weak for the task).
   */
  failure?: 'degenerate' | 'wrong_answer';
  /** Raw model output, for the diagnostic message. */
  raw: string;
  durationMs: number;
}

/**
 * Runs one known instruction right after loading. Some backend/quantization
 * combinations produce degenerate text (e.g. fp16 activations on some GPUs);
 * this detects it before the user relies on the model. On CPU/WASM it also
 * builds the prompt-prefix cache, so the first real request is fast.
 * Requires the demo "schools" layer; returns null when it is absent.
 */
export async function runSelfTest(interpreter: InstructionInterpreter, hasSchools: boolean): Promise<SelfTestResult | null> {
  if (!hasSchools) return null;
  const r = await interpreter.interpret(SELF_TEST.instruction);
  const cmd = r.report?.status === 'validated' ? r.report.command : undefined;
  const passed = cmd?.operation === SELF_TEST.expected.operation && cmd.parameters.layer === SELF_TEST.expected.parameters.layer;
  const wellFormed = r.outcome === 'unsupported' || r.report?.parse.ok === true;
  return {
    passed,
    ...(passed ? {} : { failure: wellFormed ? 'wrong_answer' : 'degenerate' }),
    raw: r.generation?.text ?? r.error ?? '',
    durationMs: r.timings.totalMs,
  };
}
