import { z } from 'zod';

/**
 * Envelope shared by every command. The operation-specific `parameters` are
 * validated afterwards against the schema declared by the matching tool.
 */
export const CommandEnvelopeSchema = z.strictObject({
  operation: z.string().min(1).max(64),
  parameters: z.record(z.string().max(64), z.unknown()).default({}),
});

export type CommandEnvelope = z.infer<typeof CommandEnvelopeSchema>;

/** A command that passed every validation stage; parameters are normalized. */
export interface ValidatedCommand {
  operation: string;
  parameters: Record<string, unknown>;
}
