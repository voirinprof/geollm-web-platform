import { normalizeLabel } from './LayerResolver';

export interface LayerLabels {
  id: string;
  name: string;
  aliases: readonly string[];
}

const tokens = (text: string): string[] => normalizeLabel(text).split(/[^a-z0-9]+/).filter(Boolean);

/**
 * Finds the map layers mentioned in an instruction, in order of appearance.
 *
 * Deterministic and exact: a layer is mentioned only when one of its labels
 * (id, name, declared alias) appears in the text as a complete word sequence,
 * after accent/case normalization. There is no fuzzy matching ("école" matches
 * only because it is a declared alias). Longer labels take precedence, so a
 * word is never attributed to two labels. An alias shared by several layers
 * yields all of them; the validator then reports the ambiguity.
 */
export function findLayerMentions(instruction: string, layers: readonly LayerLabels[]): string[] {
  const words = tokens(instruction);
  const labels = layers
    .flatMap((l) => [l.id, l.name, ...l.aliases].map((label) => ({ id: l.id, toks: tokens(label) })))
    .filter((l) => l.toks.length > 0)
    .sort((a, b) => b.toks.length - a.toks.length);
  const used = new Array<boolean>(words.length).fill(false);
  const hits: { id: string; pos: number }[] = [];
  for (const { id, toks } of labels) {
    for (let i = 0; i + toks.length <= words.length; i++) {
      if (!toks.every((t, k) => !used[i + k] && words[i + k] === t)) continue;
      for (let k = 0; k < toks.length; k++) used[i + k] = true;
      hits.push({ id, pos: i });
    }
  }
  hits.sort((a, b) => a.pos - b.pos);
  return [...new Set(hits.map((h) => h.id))];
}
