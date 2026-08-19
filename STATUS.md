# FlickFlix — build status

## How to run

- `npm install`
- `npm run dev` — local dev server
- `npm run build` — static build in `dist/` (passes: 181 kB JS / 63.6 kB gz)
- `npm run preview` — serve the build
- `npx svelte-check` — 0 errors (5 stock-template tsconfig warnings)

## Tests

`npm test` runs the whole hermetic suite: 56 Vitest units + 42 Playwright e2e, ~2.5 minutes.

| Command | What it runs |
| --- | --- |
| `npm test` | units + mock e2e (chromium and the cross-engine pair) |
| `npm run test:unit` | Vitest only (~0.5s) |
| `npm run test:e2e` | Playwright mock suite only |
| `npm run test:lan` | live Jellyfin from `/Users/jake/Dev/flickflix/.env`, local only |
| `npm run test:public` | the one test on Trystero's real public relays |
| `npm run test:all` | everything, including `lan` and `public` |
| `npx tsc --noEmit -p tsconfig.test.json` | type-checks the tests themselves |

Last run: **59 unit + 43 mock e2e passing, 0 failures, 0 skips** (mock 2.0 min). The `lan` and `public` projects were not part of that run.

**Unit (Vitest, jsdom)** — `tests/unit/`: code alphabet and validation, list building, match computation, keep quota and round mode, survivor intersection with the best-supported fallback, face-off majority/tie (`{winner, tie}`), storage round-trips with the 30-minute inactivity expiry and the legacy `deck` snapshot migration, and the Jellyfin client's URL/query building, ticks→minutes, NextUp client-side sort, availability counts, the API-key user list and the library built from the picked user, and error paths. The mixed-content guard gets its own jsdom served over https, because `location.protocol` can't be patched.

**e2e (Playwright)** — `tests/e2e/`, two real browser contexts, real WebRTC, mock Jellyfin by route interception:

- E1-E3 join by code, `#join=` deep link, delta-gated matches · E4 elimination end to end: quota-stopped re-swipe, tap grid, face-off, coin-flip tie, winner + runners-up · E5/E6 guest and host refresh and resume · E7 late join and the locked room · E8-E10 dead code, empty library, rejected login, mixed content · E11 leave notification · E12 share QR.
- Plus: no-start-gate landing rules, session expiry, failed joins restoring the resume banner, first-run explainer, password guard, API-key sign-in with the choose-a-user step, token-only "Use saved", feature-detected native share, the TV "Which shows?" step, branding/manifest, and a house-style check that no card-dealer language appears.
- `cross-engine.spec.ts` pairs a Chromium host with a **WebKit** guest (the iPhone case).
- `lan.spec.ts` is `@lan`: it reads credentials from `.env` via the environment, never writes them anywhere, self-skips when the server is unreachable, and still signals over the local relay.
- `public-relay.spec.ts` is one test, deliberately — the public Nostr relays rate-limit this IP.

**Infrastructure**: `tests/relay-server.mjs` (local Nostr relay, optional delivery delay), `tests/https-proxy.mjs` (TLS front for the mixed-content case), `tests/vite.test.config.ts` (same app with HMR off, so a source edit can't reload a page mid-test), `tests/fixtures/jellyfin.ts`, `tests/e2e/helpers.ts`.

Two things worth knowing before touching the suite: tests run fully parallel on 4 workers, so nothing may depend on shared state — the slow-signaling regression has its own pre-delayed relay + server pair, and fake "dead" room codes are randomised per test or parallel tests find each other in them. And swipe helpers key off the top title changing, never a sleep or a progress counter.

**CI** (`.github/workflows/test.yml`): type check, units, then the mock e2e on chromium + webkit. The `lan` and `public` projects are excluded by design — no credentials, no rate-limited relays.

## What works (verified)

- Build + type check clean; app loads with zero console errors (checked headless at 390×844).
- Home: join-first card, `#join=CODE` deep link autofill + auto-join (verified, incl. `hashchange`), name prompt (skippable → random animal name, colored initial avatar), 3-step create flow, deck size All/50/100, room code screen with Copy + Share QR (`qrcode` package), mixed-content pre-flight warning + HTTPS explainer view (correctly silent when the app itself is on HTTP).
- Bad-code inline error, code-clash banner, session-locked ("in progress") message.
- Swipe deck: drag gestures + buttons + stamps, progress bar, per-player progress, host straggler override.
- Results (gated behind finishing your own deck): live matches list, elimination rounds — re-swipe with quota counter (pool > 10) / tap-to-keep grid (≤ 10, quota shake verified), face-off vote → winner with confetti + runners-up in elimination order. All stages exercised in a headless browser by driving the state store.
- Host-authoritative results, indexed swipe logs, resync request/response, localStorage snapshots with 24h expiry + resume banner, "waiting for host…" banner, `bye` leave notification.
- Deploy files: GitHub Pages workflow (from research-deploy.md), Dockerfile (nginx:alpine), GHCR publish workflow, `base: './'`.

## Untested (needs real-world conditions)

Most of what used to be listed here is now covered by the suite above: P2P between
two peers (real Trystero signaling, real WebRTC, poster streaming, resync after
refresh, host disconnect and return) runs on every test run, including a
Chromium↔WebKit pair; live Jellyfin login and library fetch are covered by the
`@lan` project against the real server; and the public relay path has its own
test. What is left genuinely needs hardware or scale:

- Real phones on a real LAN: iOS Safari touch feel, drag gestures, resume after a phone lock, poster streaming over wifi rather than loopback.
- Three or more simultaneous peers, and very large libraries (the suite runs 2 peers and up to 50 titles).
- Sustained public-relay use — the suite deliberately touches those relays once per run, because they rate-limit.

Note: WebRTC pairing between two local browser contexts fails outright while a
VPN owns the default route (every candidate is gathered on the tunnel). If every
P2P test suddenly hangs, check the routing table before the code.

## Notes / judgment calls

- Empty round intersection falls back to best-supported titles (capped at quota) so a round can never wipe the pool; if nobody keeps anything, the top two go to a face-off.
- Winner screen has no Jellyfin link, per TECH.md (the concept's "Play on Jellyfin" button was dropped deliberately).
- Late joiners are allowed during round one; once elimination starts (`locked`), resync is refused with "session in progress".
