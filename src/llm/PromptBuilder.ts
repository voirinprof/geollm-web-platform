import { z } from 'zod';
import { findDistancesInMeters } from '../geo/distanceMentions';
import { findLayerMentions } from '../map/LayerMentions';
import type { MapContext } from '../map/MapContextBuilder';
import type { ToolRegistry } from '../tools/ToolRegistry';
import type { ToolDefinition } from '../tools/types';
import type { ChatMessage } from './LanguageModelProvider';

/** Reserved answer when no registered operation fits the request. */
export const UNSUPPORTED_OPERATION = 'unsupported';

/** Text the assistant turn is pre-filled with: forces a JSON object answer. */
export const JSON_PREFILL = '{"operation": "';

export interface PromptOptions {
  /** Include few-shot example turns (default true). */
  fewShot?: boolean;
}

export interface BuiltPrompt {
  messages: ChatMessage[];
  /** Suggested prefill for the assistant turn. */
  prefill: string;
  /**
   * Ids of the map layers mentioned in the instruction (deterministic extraction).
   * They are the only layers given to the model, and the only ones a command
   * produced from this prompt may use.
   */
  layers: string[];
}

/**
 * User turn: the instruction followed by the exact ids of the layers it
 * mentions. The model never sees the full layer list, so it cannot pick an
 * unrelated layer, and it does not have to translate "écoles" into "schools".
 */
export function requestMessage(instruction: string, layerIds: readonly string[]): string {
  const ids = layerIds.map((id) => sanitizeLabel(id)).filter(Boolean);
  const distances = findDistancesInMeters(instruction);
  return [
    `Request: ${instruction.trim()}`,
    `Layers: ${ids.length ? ids.join(', ') : 'none'}`,
    ...(distances.length ? [`Distance: ${distances.map((d) => `${d} meters`).join(', ')}`] : []),
  ].join('\n');
}

/**
 * Layer names, aliases and attributes are untrusted data (they may come from
 * imported files): keep only a safe character set and cap their length, so
 * they cannot break the prompt structure or smuggle instructions.
 */
export function sanitizeLabel(text: string, max = 48): string {
  return text
    .replace(/[\u0000-\u001f\u007f"`\\{}[\]<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

interface JsonSchemaProp {
  type?: string;
  enum?: string[];
  default?: unknown;
}

/** Compact signature, e.g. `buffer(layer, distance:number, unit?:"meters"|"kilometers", output_layer?)`. */
export function toolSignature(tool: ToolDefinition): string {
  const schema = z.toJSONSchema(tool.parameters, { io: 'input' }) as {
    properties?: Record<string, JsonSchemaProp>;
    required?: string[];
  };
  const required = new Set(schema.required ?? []);
  const args = Object.entries(schema.properties ?? {}).map(([name, p]) => {
    const opt = required.has(name) ? '' : '?';
    let type = '';
    if (p.enum) type = `:${p.enum.map((v) => `"${v}"`).join('|')}`;
    else if (p.type === 'number' || p.type === 'integer') type = ':number';
    return `${name}${opt}${type}`;
  });
  return `${tool.id}(${args.join(', ')})`;
}

/** Few-shot turns: one example per tool, alternating French and English, plus an unsupported request. */
function exampleTurns(registry: ToolRegistry): ChatMessage[] {
  const turns: ChatMessage[] = [];
  registry.list().forEach((tool, i) => {
    const ex = tool.examples[0];
    if (!ex) return;
    const params = ex.command.parameters as Record<string, unknown>;
    const layers = Object.keys(tool.layerParameters).map((k) => params[k]).filter((v): v is string => typeof v === 'string');
    turns.push({ role: 'user', content: requestMessage(i % 2 === 0 ? ex.instruction.fr : ex.instruction.en, layers) });
    turns.push({ role: 'assistant', content: JSON.stringify(ex.command) });
  });
  const unsupported = JSON.stringify({ operation: UNSUPPORTED_OPERATION, parameters: {} });
  turns.push({ role: 'user', content: requestMessage('Quel temps fait-il demain ?', []) }, { role: 'assistant', content: unsupported });
  turns.push({ role: 'user', content: requestMessage('Show the fire stations', []) }, { role: 'assistant', content: unsupported });
  return turns;
}

/**
 * Builds the chat messages for one instruction: a constant system prompt
 * (output contract, tool signatures generated from the registry, rules),
 * few-shot examples, then the request with the ids of the layers it mentions
 * (found deterministically from the map context — metadata only).
 */
export class PromptBuilder {
  constructor(private readonly registry: ToolRegistry) {}

  /**
   * Constant system prompt (no map-dependent content), so that its KV cache
   * stays valid when layers are added, removed or hidden.
   */
  systemPrompt(): string {
    const tools = this.registry
      .list()
      .map((t) => `- ${toolSignature(t)}: ${t.description.en} / ${t.description.fr}`)
      .join('\n');
    return [
      'You translate map requests (French or English) into exactly one JSON command.',
      'Answer with JSON only, no explanation: {"operation": "<name>", "parameters": {...}}',
      '',
      'Operations:',
      tools,
      '',
      'Each request is followed by "Layers:", the exact ids of the map layers it mentions, and "Distance:", the distance already converted to meters.',
      '',
      'Rules:',
      '- Use only the operations listed above and the layer ids given with the request, written exactly. Never invent operations, layers or parameters.',
      '- Copy the distance given with the request, with "unit": "meters".',
      `- If no operation fits the request, or if the request needs a layer and "Layers" is none, answer {"operation": "${UNSUPPORTED_OPERATION}", "parameters": {}}.`,
    ].join('\n');
  }

  build(instruction: string, context: MapContext, options: PromptOptions = {}): BuiltPrompt {
    const layers = findLayerMentions(instruction, context.layers);
    const messages: ChatMessage[] = [{ role: 'system', content: this.systemPrompt() }];
    if (options.fewShot !== false) messages.push(...exampleTurns(this.registry));
    messages.push({ role: 'user', content: requestMessage(instruction, layers) });
    return { messages, prefill: JSON_PREFILL, layers };
  }
}

/**
 * Follow-up user turn for the single repair attempt: the validator's errors
 * (already in English, sanitized) and the layer ids again.
 */
export function repairMessage(errors: readonly string[], layerIds: readonly string[]): string {
  const ids = layerIds.map((id) => sanitizeLabel(id)).filter(Boolean);
  const list = errors.map((e) => `- ${sanitizeLabel(e, 200)}`).slice(0, 4).join('\n');
  return [
    'This command was rejected:',
    list,
    `Use exactly these layer ids: ${ids.length ? ids.join(', ') : 'none'}.`,
    'Write the corrected JSON command.',
  ].join('\n');
}
