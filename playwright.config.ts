import { defineConfig, devices } from '@playwright/test'

// Dev servers already occupy 5173/5174 — the test server gets its own port.
const PORT = Number(process.env.FLICKFLIX_TEST_PORT ?? 5199)
// Local Nostr relay so signaling is deterministic and works offline.
const RELAY_PORT = Number(process.env.RELAY_PORT ?? 5198)
// https origin for the mixed-content scenario.
const HTTPS_PORT = Number(process.env.HTTPS_PORT ?? 5197)
// Same app, no relay override — exercises Trystero's real public relay pool.
const PUBLIC_PORT = Number(process.env.PUBLIC_PORT ?? 5196)
// A second relay + app pair, permanently slowed to public-relay latency. The
// slow-signaling regression used to reach into the shared relay's /delay knob,
// which meant nothing else could run beside it; with its own pair, the whole
// suite parallelises.
const SLOW_RELAY_PORT = Number(process.env.SLOW_RELAY_PORT ?? 5195)
const SLOW_PORT = Number(process.env.SLOW_PORT ?? 5194)
const SLOW_DELAY_MS = Number(process.env.SLOW_DELAY_MS ?? 9000)

/**
 * Chromium-only WebRTC flags. Without the first, Chromium hides local IPs
 * behind mDNS hostnames the test host can't resolve: SDP is exchanged fine,
 * then ICE never completes. The second lets peers pair over 127.0.0.1, which
 * keeps the suite working when a VPN owns the default route.
 *
 * These live on the Chromium projects rather than the shared `use` block
 * because launch options set there reach every browser the runner starts —
 * including a WebKit one — and WebKit on Linux refuses to start at all with
 * Chromium switches ("Cannot parse arguments: Unknown option ..."). macOS
 * WebKit quietly tolerates them, so this only ever failed in CI.
 */
const chromiumWebRtcFlags = {
  launchOptions: {
    args: [
      '--disable-features=WebRtcHideLocalIpsWithMdns',
      '--allow-loopback-in-peer-connection',
    ],
  },
}

export default defineConfig({
  testDir: './tests/e2e',
  // Real Trystero over public relays: give handshakes room to breathe.
  timeout: 120_000,
  expect: { timeout: 45_000 },
  // Each test builds its own rooms with random codes, so nothing is shared
  // between them any more (see SLOW_* above) and they can overlap freely.
  // This matters: several tests can only wait out the app's 45s join timeout,
  // and serially that alone was minutes of the run.
  fullyParallel: true,
  workers: process.env.CI ? 2 : 4,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : [['list']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 390, height: 844 }, // mobile-first
    permissions: [],
    trace: 'retain-on-failure',
  },
  projects: [
    {
      // The default suite: mock Jellyfin, local relay, runs anywhere.
      name: 'chromium',
      testIgnore: [/cross-engine\.spec\.ts/, /lan\.spec\.ts/, /public-relay\.spec\.ts/],
      use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 }, ...chromiumWebRtcFlags },
    },
    {
      // Cross-engine pairing: host Chromium + guest WebKit (mirrors the iPhone
      // guest). The WebKit half is launched inside the test itself.
      name: 'cross-engine',
      testMatch: /cross-engine\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 }, ...chromiumWebRtcFlags },
    },
    {
      // Live Jellyfin from .env. Local only — never in CI, and self-skipping
      // when the server isn't reachable.
      name: 'lan',
      testMatch: /lan\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 }, ...chromiumWebRtcFlags },
    },
    {
      // Trystero's real public relays. One test, run at most once per full
      // run: these relays rate-limit this IP.
      name: 'public',
      testMatch: /public-relay\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 }, ...chromiumWebRtcFlags },
    },
  ],
  webServer: [
    {
      command: `node tests/relay-server.mjs`,
      env: { RELAY_PORT: String(RELAY_PORT) },
      url: `http://localhost:${RELAY_PORT}`,
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
    },
    {
      command: `npx vite --config tests/vite.test.config.ts --port ${PORT} --strictPort`,
      env: { VITE_TRYSTERO_RELAYS: `ws://localhost:${RELAY_PORT}` },
      url: `http://localhost:${PORT}`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      // https origin for the mixed-content scenario (E10)
      command: `node tests/https-proxy.mjs`,
      env: { HTTPS_PORT: String(HTTPS_PORT), FLICKFLIX_TEST_PORT: String(PORT) },
      url: `https://localhost:${HTTPS_PORT}`,
      ignoreHTTPSErrors: true,
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
    {
      // slow relay: same app, signaling delayed to real-world latency
      command: `node tests/relay-server.mjs`,
      env: { RELAY_PORT: String(SLOW_RELAY_PORT), RELAY_DELAY_MS: String(SLOW_DELAY_MS) },
      url: `http://localhost:${SLOW_RELAY_PORT}`,
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
    },
    {
      command: `npx vite --config tests/vite.test.config.ts --port ${SLOW_PORT} --strictPort`,
      env: { VITE_TRYSTERO_RELAYS: `ws://localhost:${SLOW_RELAY_PORT}` },
      url: `http://localhost:${SLOW_PORT}`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      // production signaling path: no relay override, Trystero's public relays
      command: `npx vite --config tests/vite.test.config.ts --port ${PUBLIC_PORT} --strictPort`,
      url: `http://localhost:${PUBLIC_PORT}`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
})
