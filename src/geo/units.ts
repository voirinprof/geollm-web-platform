import { z } from 'zod';

const UNIT_ALIASES: Record<string, 'meters' | 'kilometers'> = {
  m: 'meters', meter: 'meters', meters: 'meters', metre: 'meters', metres: 'meters', 'mètre': 'meters', 'mètres': 'meters',
  km: 'kilometers', kilometer: 'kilometers', kilometers: 'kilometers', kilometre: 'kilometers', kilometres: 'kilometers',
  'kilomètre': 'kilometers', 'kilomètres': 'kilometers',
};

/**
 * Distance units accepted in commands. Unambiguous spellings and abbreviations
 * ("km", "mètres"…) are normalized deterministically; anything else — notably
 * degrees — is rejected.
 */
export const DistanceUnitSchema = z.preprocess(
  (v) => (typeof v === 'string' ? (UNIT_ALIASES[v.trim().toLowerCase()] ?? v) : v),
  z.enum(['meters', 'kilometers']),
);
export type DistanceUnit = z.output<typeof DistanceUnitSchema>;

const FACTORS: Record<DistanceUnit, number> = {
  meters: 1,
  kilometers: 1000,
};

export function toMeters(value: number, unit: DistanceUnit): number {
  return value * FACTORS[unit];
}
