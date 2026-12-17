import { LIMITS } from '../config';

export type ParseErrorCode = 'empty' | 'too_long' | 'no_json' | 'invalid_json' | 'too_deep';

export type ParseResult =
  | {
      ok: true;
      value: unknown;
      /** The JSON text actually parsed (after extraction / repair). */
      json: string;
      /** True when the JSON was extracted from surrounding text or code fences. */
      extracted: boolean;
      /** True when the limited repair step was needed. */
      repaired: boolean;
    }
  | { ok: false; code: ParseErrorCode; detail?: string };

/**
 * Returns the first balanced top-level JSON object found in `text`, honoring
 * string literals and escapes. Returns the unterminated tail when the object
 * is truncated, so the repair step can try to close it.
 */
export function extractJsonObject(text: string): { json: string; complete: boolean } | null {
  const start = text.indexOf('{');
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (c === '\\') escaped = true;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') inString = true;
    else if (c === '{' || c === '[') depth++;
    else if (c === '}' || c === ']') {
      depth--;
      if (depth === 0) return { json: text.slice(start, i + 1), complete: true };
    }
  }
  return { json: text.slice(start), complete: false };
}

/**
 * Limited, deterministic JSON repair (one attempt, no guessing of content):
 *  - typographic quotes → ASCII quotes;
 *  - trailing commas before } or ];
 *  - missing closing brackets at the end of a truncated object.
 * Anything else is left to fail validation.
 */
export function repairJson(json: string): string {
  let s = json.replace(/[“”«»]/g, '"').replace(/,\s*([}\]])/g, '$1');
  const stack: string[] = [];
  let inString = false;
  let escaped = false;
  for (const c of s) {
    if (inString) {
      if (escaped) escaped = false;
      else if (c === '\\') escaped = true;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') inString = true;
    else if (c === '{') stack.push('}');
    else if (c === '[') stack.push(']');
    else if (c === '}' || c === ']') stack.pop();
  }
  if (inString) s += '"';
  s = s.replace(/,\s*$/, '');
  while (stack.length) s += stack.pop();
  return s;
}

function depthOf(value: unknown, depth = 0): number {
  if (value === null || typeof value !== 'object') return depth;
  let max = depth + 1;
  for (const v of Object.values(value)) max = Math.max(max, depthOf(v, depth + 1));
  return max;
}

/** Parses raw text (manual input or, later, model output) into a JSON value. */
export function parseCommandText(raw: string): ParseResult {
  const text = raw.trim();
  if (!text) return { ok: false, code: 'empty' };
  if (text.length > LIMITS.maxCommandChars) {
    return { ok: false, code: 'too_long', detail: `${text.length} > ${LIMITS.maxCommandChars} characters` };
  }
  const found = extractJsonObject(text);
  if (!found) return { ok: false, code: 'no_json' };
  const extracted = found.json.length !== text.length;

  const attempts: Array<{ json: string; repaired: boolean }> = [];
  if (found.complete) attempts.push({ json: found.json, repaired: false });
  const repaired = repairJson(found.json);
  if (!found.complete || repaired !== found.json) attempts.push({ json: repaired, repaired: true });

  let lastError = 'unterminated JSON object';
  for (const attempt of attempts) {
    try {
      const value: unknown = JSON.parse(attempt.json);
      if (depthOf(value) > LIMITS.maxJsonDepth) {
        return { ok: false, code: 'too_deep', detail: `max depth ${LIMITS.maxJsonDepth}` };
      }
      return { ok: true, value, json: attempt.json, extracted, repaired: attempt.repaired };
    } catch (err) {
      lastError = (err as Error).message;
    }
  }
  return { ok: false, code: 'invalid_json', detail: lastError };
}
