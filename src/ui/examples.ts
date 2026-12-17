import type { LocalizedText } from '../types/geo';

export interface CommandExample {
  label: LocalizedText;
  command: unknown;
  /** Expected to be rejected — shown to demonstrate validation. */
  invalid?: boolean;
}

export const COMMAND_EXAMPLES: CommandExample[] = [
  { label: { en: 'Show schools', fr: 'Affiche les écoles' }, command: { operation: 'show_layer', parameters: { layer: 'schools' } } },
  { label: { en: 'Hide buildings', fr: 'Masque les bâtiments' }, command: { operation: 'hide_layer', parameters: { layer: 'buildings' } } },
  { label: { en: 'Zoom to parks', fr: 'Zoome sur les parcs' }, command: { operation: 'zoom_to_layer', parameters: { layer: 'parks' } } },
  { label: { en: 'Count schools', fr: 'Compte les écoles' }, command: { operation: 'count_features', parameters: { layer: 'schools' } } },
  {
    label: { en: '200 m buffer around schools', fr: 'Tampon de 200 m autour des écoles' },
    command: { operation: 'buffer', parameters: { layer: 'schools', distance: 200, unit: 'meters' } },
  },
  {
    label: { en: 'Parks within 500 m of schools', fr: 'Parcs à moins de 500 m des écoles' },
    command: { operation: 'select_within_distance', parameters: { source_layer: 'parks', reference_layer: 'schools', distance: 500, unit: 'meters' } },
  },
  {
    label: { en: 'Buildings within 0.1 km of parks', fr: 'Bâtiments à moins de 0,1 km des parcs' },
    command: { operation: 'select_within_distance', parameters: { source_layer: 'buildings', reference_layer: 'parks', distance: 0.1, unit: 'kilometers' } },
  },
  {
    label: { en: 'French alias "écoles"', fr: 'Alias français « écoles »' },
    command: { operation: 'count_features', parameters: { layer: 'écoles' } },
  },
  { label: { en: 'Unknown operation', fr: 'Opération inconnue' }, command: { operation: 'delete_everything', parameters: {} }, invalid: true },
  { label: { en: 'Unknown layer', fr: 'Couche inconnue' }, command: { operation: 'show_layer', parameters: { layer: 'hospitals' } }, invalid: true },
  {
    label: { en: 'Unit in degrees', fr: 'Unité en degrés' },
    command: { operation: 'buffer', parameters: { layer: 'schools', distance: 0.01, unit: 'degrees' } },
    invalid: true,
  },
  {
    label: { en: 'Distance too large', fr: 'Distance trop grande' },
    command: { operation: 'buffer', parameters: { layer: 'parks', distance: 900, unit: 'kilometers' } },
    invalid: true,
  },
  {
    label: { en: 'Unexpected parameter', fr: 'Paramètre inattendu' },
    command: { operation: 'show_layer', parameters: { layer: 'parks', script: 'alert(1)' } },
    invalid: true,
  },
  {
    label: { en: 'Overwrite a source layer', fr: 'Écraser une couche source' },
    command: { operation: 'buffer', parameters: { layer: 'schools', distance: 100, output_layer: 'parks' } },
    invalid: true,
  },
];
