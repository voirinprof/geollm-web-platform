import { z } from 'zod';
import { LIMITS } from '../config';
import { LAYER_ID_PATTERN } from '../map/LayerStore';

/** Reference to an existing layer (id or declared alias; resolved by the validator). */
export const LayerRefSchema = z.string().min(1).max(64);

/** Identifier for a layer the tool will create. */
export const OutputLayerSchema = z
  .string()
  .regex(LAYER_ID_PATTERN, 'must be lowercase letters, digits and underscores, starting with a letter');

/** Positive, bounded distance value. The unit is checked separately (see units.ts). */
export const DistanceValueSchema = z.number().positive().finite();

export const MAX_DISTANCE_METERS = LIMITS.maxDistanceMeters;
