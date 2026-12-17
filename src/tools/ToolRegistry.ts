import { z } from 'zod';
import type { ToolDefinition } from './types';

const TOOL_ID_PATTERN = /^[a-z][a-z0-9_]{1,47}$/;

/** Compact description of a tool, suitable for inclusion in a model prompt. */
export interface ToolDescription {
  operation: string;
  description: string;
  parameters: unknown;
  accepted_geometries: Record<string, readonly string[] | 'any'>;
  example: { operation: string; parameters: Record<string, unknown> } | undefined;
}

/**
 * Allow-list of operations. A command whose `operation` is not registered
 * here is rejected before any execution.
 */
export class ToolRegistry {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private readonly tools = new Map<string, ToolDefinition<any>>();

  register<S extends z.ZodObject>(tool: ToolDefinition<S>): this {
    if (!TOOL_ID_PATTERN.test(tool.id)) throw new Error(`Invalid tool id "${tool.id}"`);
    if (this.tools.has(tool.id)) throw new Error(`Tool "${tool.id}" is already registered`);
    for (const p of [...Object.keys(tool.layerParameters), tool.outputLayerParameter].filter(Boolean)) {
      if (!(p! in tool.parameters.shape)) throw new Error(`Tool "${tool.id}" declares unknown parameter "${p}"`);
    }
    this.tools.set(tool.id, tool);
    return this;
  }

  get(id: string): ToolDefinition | undefined {
    return this.tools.get(id);
  }

  has(id: string): boolean {
    return this.tools.has(id);
  }

  list(): ToolDefinition[] {
    return [...this.tools.values()];
  }

  ids(): string[] {
    return [...this.tools.keys()];
  }

  /** Generates the tool catalogue that will be given to the language model (Phase 2). */
  describeForModel(lang: 'en' | 'fr' = 'en'): ToolDescription[] {
    return this.list().map((t) => {
      const schema = z.toJSONSchema(t.parameters) as Record<string, unknown>;
      delete schema.$schema;
      return {
        operation: t.id,
        description: t.description[lang],
        parameters: schema,
        accepted_geometries: t.layerParameters,
        example: t.examples[0]?.command,
      };
    });
  }
}
