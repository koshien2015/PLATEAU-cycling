import { defineConfig, devices } from '@playwright/test'

// ソフトウェア描画では遅く時間切れになるため、GPU を使う
const graphics = ['--enable-gpu', '--ignore-gpu-blocklist', ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : [])]
const viewport = { width: 1210, height: 834 }

export default defineConfig({
  testDir: 'e2e',
  outputDir: 'test-results',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: true,
  workers: 2, // 3D 描画が重く、増やすと互いに時間切れになる
  reporter: 'line',
  use: { viewport, locale: 'ja-JP', trace: 'retain-on-failure' },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], channel: 'chromium', viewport, launchOptions: { args: graphics } },
    },
// WebKit は対象外：Windows 版の Playwright WebKit には OffscreenCanvas がなく Cesium が動かない。
    // iPad の Safari は実機で確認する（docs/device-checklist.md）。
  ],
})
