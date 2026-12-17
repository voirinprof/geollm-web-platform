import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 30_000,
  use: { baseURL: 'http://127.0.0.1:4791' },
  webServer: {
    command: 'npx vite build && npx vite preview --port 4791 --strictPort --host 127.0.0.1',
    url: 'http://127.0.0.1:4791',
    reuseExistingServer: false,
    timeout: 120_000,
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    {
      // Only for GEOLLM_DEVICE=webgpu runs: new headless Chromium exposes WebGPU
      // (a software SwiftShader adapter when no GPU/display is available). Slower to start.
      name: 'chromium-webgpu',
      testMatch: /model\.spec\.ts/,
      use: {
        ...devices['Desktop Chrome'],
        channel: 'chromium',
        launchOptions: { args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan'] },
      },
    },
  ],
});
