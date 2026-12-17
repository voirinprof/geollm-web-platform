/**
 * Distances written in an instruction ("300 m", "1,5 km", "2 kilomètres"),
 * converted to meters deterministically. Given to the model as a hint so that
 * it does not have to convert units itself (a frequent small-model error:
 * `"distance": 2000, "unit": "km"`).
 */
const DISTANCE_RE =
  /(\d+(?:[.,]\d+)?)\s*(km|kilom[eè]tres?|kilometers?|kilometres?|m|m[eè]tres?|meters?|metres?)(?![\p{L}\d])/giu;

export function findDistancesInMeters(instruction: string): number[] {
  const out: number[] = [];
  for (const [, value, unit] of instruction.matchAll(DISTANCE_RE)) {
    const n = Number(value!.replace(',', '.'));
    if (!Number.isFinite(n)) continue;
    const meters = unit!.toLowerCase().startsWith('k') ? n * 1000 : n;
    out.push(Math.round(meters * 1000) / 1000);
  }
  return out;
}
