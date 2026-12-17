import type { z } from 'zod';
import type { LayerStore } from '../map/LayerStore';
import type { BBox, GeometryFamily, LocalizedText } from '../types/geo';

/** View state exposed to tools and to the context builder (EPSG:4326). */
export interface MapViewState {
  center: [number, number];
  zoom: number;
  extent: BBox;
  projection: string;
}

/** Abstraction over the map renderer, so tools never depend on OpenLayers. */
export interface MapController {
  fitExtent(extent: BBox): void;
  getViewState(): MapViewState;
}

export interface ToolContext {
  store: LayerStore;
  map: MapController;
}

/** A translatable message: an i18n key plus interpolation parameters. */
export interface Message {
  key: string;
  params?: Record<string, string | number>;
}

export interface ToolResult {
  summary: Message;
  /** Numeric/text outputs computed deterministically (never by the model). */
  values?: Record<string, number | string>;
  createdLayers?: string[];
}

export type ToolCategory = 'map' | 'spatial' | 'statistics';
export type ToolResultType = 'map_state' | 'count' | 'layer';

export interface ToolExample {
  instruction: LocalizedText;
  command: { operation: string; parameters: Record<string, unknown> };
}

export interface ToolDefinition<S extends z.ZodObject = z.ZodObject> {
  /** Unique operation identifier used in commands, e.g. "buffer". */
  id: string;
  category: ToolCategory;
  description: LocalizedText;
  /** Zod schema of the parameters (strict: unknown keys are rejected). */
  parameters: S;
  /**
   * Parameters that reference an existing layer, with the geometry families
   * each accepts. Used by the validator for existence and compatibility checks.
   */
  layerParameters: Record<string, readonly GeometryFamily[] | 'any'>;
  /** Name of the parameter holding the output layer id, if the tool creates a layer. */
  outputLayerParameter?: string;
  /** Default output layer id computed from (validated) parameters. */
  defaultOutputLayer?: (params: z.infer<S>) => string;
  resultType: ToolResultType;
  examples: ToolExample[];
  constraints?: string[];
  execute(params: z.infer<S>, ctx: ToolContext): ToolResult | Promise<ToolResult>;
}

/** Identity helper that preserves parameter type inference for tool authors. */
export function defineTool<S extends z.ZodObject>(def: ToolDefinition<S>): ToolDefinition<S> {
  return def;
}
