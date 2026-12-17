import type { ValidatedCommand } from '../commands/CommandSchema';
import { DistanceUnitSchema, toMeters } from '../geo/units';
import type { ToolRegistry } from '../tools/ToolRegistry';

export interface NormalizedCommand {
  operation: string;
  parameters: Record<string, unknown>;
}

/**
 * Canonical form used to compare commands semantically rather than as strings:
 *  - `distance` + `unit` → `distance_m` (500 m ≡ 0.5 km);
 *  - output layer names are ignored (naming is free, the result is the same);
 *  - key order is irrelevant (sorted).
 * Input commands must already be validated (aliases resolved, defaults applied).
 */
export function normalizeCommand(cmd: ValidatedCommand, registry: ToolRegistry): NormalizedCommand {
  const params: Record<string, unknown> = { ...cmd.parameters };
  const tool = registry.get(cmd.operation);
  if (tool?.outputLayerParameter) delete params[tool.outputLayerParameter];
  const unit = DistanceUnitSchema.safeParse(params.unit);
  if (typeof params.distance === 'number' && unit.success) {
    params.distance_m = Math.round(toMeters(params.distance, unit.data) * 1000) / 1000;
    delete params.distance;
    delete params.unit;
  }
  const sorted = Object.fromEntries(Object.keys(params).sort().map((k) => [k, params[k]]));
  return { operation: cmd.operation, parameters: sorted };
}

export function sameCommand(a: NormalizedCommand, b: NormalizedCommand): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
