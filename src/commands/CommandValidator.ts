import type { z } from 'zod';
import { LayerResolver } from '../map/LayerResolver';
import type { LayerStore } from '../map/LayerStore';
import type { ToolRegistry } from '../tools/ToolRegistry';
import type { Message } from '../tools/types';
import { CommandEnvelopeSchema, type ValidatedCommand } from './CommandSchema';

export type ValidationStage = 'envelope' | 'operation' | 'parameters' | 'layers' | 'geometry' | 'output';

export interface ValidationIssue extends Message {
  stage: ValidationStage;
  path?: string;
}

export interface ValidationOutcome {
  ok: boolean;
  command?: ValidatedCommand;
  issues: ValidationIssue[];
  /** Non-blocking information (alias resolution, defaults applied, replacements). */
  notes: Message[];
}

function zodIssues(error: z.ZodError, stage: ValidationStage, prefix = ''): ValidationIssue[] {
  return error.issues.map((i) => {
    const path = [prefix, ...i.path.map(String)].filter(Boolean).join('.');
    return { stage, key: 'issue.invalid_value', params: { path: path || '(root)', detail: i.message }, path };
  });
}

/**
 * Validates an untrusted command, stage by stage. Execution is allowed only
 * when `ok` is true. Validation never mutates application state.
 *
 *  1. envelope shape            ({ operation, parameters }, no extra keys)
 *  2. operation allow-list      (ToolRegistry)
 *  3. parameter schema          (tool's strict Zod schema, units, ranges)
 *  4. layer existence           (ids or declared aliases, exact match only)
 *  5. geometry compatibility    (tool.layerParameters)
 *  6. output layer              (naming, no overwrite of base/input layers)
 */
export interface ValidateOptions {
  /**
   * When set, layer parameters may only reference these layer ids (after alias
   * resolution). Used for model commands: the layers mentioned in the instruction.
   */
  allowedLayers?: readonly string[];
}

export class CommandValidator {
  private readonly resolver: LayerResolver;

  constructor(
    private readonly registry: ToolRegistry,
    private readonly store: LayerStore,
  ) {
    this.resolver = new LayerResolver(store);
  }

  validate(input: unknown, options: ValidateOptions = {}): ValidationOutcome {
    const notes: Message[] = [];
    const fail = (issues: ValidationIssue[]): ValidationOutcome => ({ ok: false, issues, notes });

    // 1. Envelope
    const env = CommandEnvelopeSchema.safeParse(input);
    if (!env.success) return fail(zodIssues(env.error, 'envelope'));
    const { operation } = env.data;

    // 2. Operation allow-list
    const tool = this.registry.get(operation);
    if (!tool) {
      return fail([
        {
          stage: 'operation',
          key: 'issue.unknown_operation',
          params: { operation, available: this.registry.ids().join(', ') },
          path: 'operation',
        },
      ]);
    }

    // 3. Parameter schema
    const parsed = tool.parameters.safeParse(env.data.parameters);
    if (!parsed.success) return fail(zodIssues(parsed.error, 'parameters', 'parameters'));
    const params = { ...(parsed.data as Record<string, unknown>) };

    // 4. Layer existence (with exact alias resolution)
    const issues: ValidationIssue[] = [];
    const inputLayers = new Set<string>();
    for (const [param, accepted] of Object.entries(tool.layerParameters)) {
      const ref = params[param];
      if (typeof ref !== 'string') continue; // optional and absent
      const path = `parameters.${param}`;
      const res = this.resolver.resolve(ref);
      if (res.status === 'not_found') {
        issues.push({
          stage: 'layers',
          key: 'issue.unknown_layer',
          params: { layer: ref, available: (options.allowedLayers ?? this.store.list().map((l) => l.id)).join(', ') || '-' },
          path,
        });
        continue;
      }
      if (res.status === 'ambiguous') {
        issues.push({
          stage: 'layers',
          key: 'issue.ambiguous_layer',
          params: { layer: ref, candidates: res.candidates.join(', ') },
          path,
        });
        continue;
      }
      if (options.allowedLayers && !options.allowedLayers.includes(res.id)) {
        issues.push({
          stage: 'layers',
          key: 'issue.layer_not_requested',
          params: { layer: res.id, allowed: options.allowedLayers.join(', ') || '-' },
          path,
        });
        continue;
      }
      if (res.via === 'alias') notes.push({ key: 'note.alias_resolved', params: { from: ref, to: res.id } });
      params[param] = res.id;
      inputLayers.add(res.id);

      // 5. Geometry compatibility
      const layer = this.store.get(res.id)!;
      if (accepted !== 'any') {
        const gt = layer.geometryType;
        const okGeom = gt !== 'Mixed' && gt !== 'Empty' && accepted.includes(gt);
        if (!okGeom) {
          issues.push({
            stage: 'geometry',
            key: gt === 'Empty' ? 'issue.empty_layer' : 'issue.incompatible_geometry',
            params: { layer: res.id, geometry: gt, accepted: accepted.join(', ') },
            path,
          });
        }
      }
    }
    if (issues.length) return fail(issues);

    // 6. Output layer
    if (tool.outputLayerParameter) {
      const key = tool.outputLayerParameter;
      if (params[key] === undefined && tool.defaultOutputLayer) {
        params[key] = tool.defaultOutputLayer(params as never);
        notes.push({ key: 'note.default_output', params: { layer: String(params[key]) } });
      }
      const out = params[key];
      if (typeof out === 'string') {
        const existing = this.store.get(out);
        if (inputLayers.has(out) || (existing && existing.kind !== 'result')) {
          return fail([{ stage: 'output', key: 'issue.output_conflict', params: { layer: out }, path: `parameters.${key}` }]);
        }
        if (existing) notes.push({ key: 'note.output_replaced', params: { layer: out } });
      }
    }

    return { ok: true, command: { operation, parameters: params }, issues: [], notes };
  }
}
