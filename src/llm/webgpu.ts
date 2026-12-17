import type { Device, ModelDType, ModelSpec } from './LanguageModelProvider';

export interface WebGPUSupport {
  available: boolean;
  /** Whether the adapter supports 16-bit floats in shaders (needed for q4f16/fp16). */
  shaderF16: boolean;
  /** Software adapter (e.g. SwiftShader): functional but usually slower than WASM. */
  fallbackAdapter?: boolean;
  adapter?: string;
  reason?: string;
}

interface GPUAdapterLike {
  features: { has(name: string): boolean };
  info?: { vendor?: string; architecture?: string; description?: string; isFallbackAdapter?: boolean };
}

/** Probes WebGPU by actually requesting an adapter (navigator.gpu alone is not enough). */
export async function detectWebGPU(): Promise<WebGPUSupport> {
  const gpu = (globalThis.navigator as { gpu?: { requestAdapter(o?: object): Promise<GPUAdapterLike | null> } } | undefined)?.gpu;
  if (!gpu) return { available: false, shaderF16: false, reason: 'navigator.gpu is not available' };
  try {
    const adapter = await gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) return { available: false, shaderF16: false, reason: 'no WebGPU adapter' };
    const info = adapter.info;
    const name = [info?.vendor, info?.architecture, info?.description].filter(Boolean).join(' ') || 'unknown adapter';
    return { available: true, shaderF16: adapter.features.has('shader-f16'), fallbackAdapter: !!info?.isFallbackAdapter, adapter: name };
  } catch (err) {
    return { available: false, shaderF16: false, reason: (err as Error).message };
  }
}

export type DevicePreference = 'auto' | 'webgpu' | 'wasm';

/** Chooses the device (WebGPU when available, else WASM) and a compatible dtype. */
export function chooseBackend(
  model: ModelSpec,
  preference: DevicePreference,
  support: WebGPUSupport,
): { device: Device; dtype: ModelDType; fallback: boolean } {
  // 'auto' ignores software (fallback) adapters; an explicit 'webgpu' choice still uses them.
  const usable = support.available && (preference === 'webgpu' || !support.fallbackAdapter);
  if (preference !== 'wasm' && usable) {
    let dtype = model.dtype.webgpu;
    if (!support.shaderF16 && (dtype === 'q4f16' || dtype === 'fp16')) dtype = dtype === 'q4f16' ? 'q4' : 'fp32';
    return { device: 'webgpu', dtype, fallback: false };
  }
  return { device: 'wasm', dtype: model.dtype.wasm, fallback: preference !== 'wasm' };
}
