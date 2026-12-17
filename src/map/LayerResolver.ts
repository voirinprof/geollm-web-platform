import type { LayerStore } from './LayerStore';

/** Lowercase, strip accents and collapse whitespace: "Écoles " -> "ecoles". */
export function normalizeLabel(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[\s-]+/g, ' ');
}

export type ResolveResult =
  | { status: 'found'; id: string; via: 'id' | 'alias' }
  | { status: 'not_found' }
  | { status: 'ambiguous'; candidates: string[] };

/**
 * Resolves a layer reference to a layer id.
 *
 * Only *exact* matches are accepted — on the id itself, the localized names,
 * or a declared alias, after accent/case normalization. There is no fuzzy or
 * semantic matching: "maisons" resolves to buildings only because it is an
 * explicitly declared alias, never because it is "similar". An alias shared by
 * several layers is reported as ambiguous instead of being guessed.
 */
export class LayerResolver {
  constructor(private readonly store: LayerStore) {}

  resolve(reference: string): ResolveResult {
    if (this.store.has(reference)) return { status: 'found', id: reference, via: 'id' };
    const key = normalizeLabel(reference);
    if (!key) return { status: 'not_found' };
    const candidates = new Set<string>();
    for (const layer of this.store.list()) {
      const labels = [layer.id, layer.name.en, layer.name.fr, ...layer.aliases];
      if (labels.some((l) => normalizeLabel(l) === key)) candidates.add(layer.id);
    }
    if (candidates.size === 1) return { status: 'found', id: [...candidates][0]!, via: 'alias' };
    if (candidates.size > 1) return { status: 'ambiguous', candidates: [...candidates] };
    return { status: 'not_found' };
  }
}
