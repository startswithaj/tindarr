# FlickFlix — build status

## How to run

- `npm install`
- `npm run dev` — local dev server
- `npm run build` — static build in `dist/` (passes: 181 kB JS / 63.6 kB gz)
- `npm run preview` — serve the build
- `npx svelte-check` — 0 errors (5 stock-template tsconfig warnings)

## What works (verified)

- Build + type check clean; app loads with zero console errors (checked headless at 390×844).
- Home: join-first card, `#join=CODE` deep link autofill + auto-join (verified, incl. `hashchange`), name prompt (skippable → random animal name, colored initial avatar), 3-step create flow, deck size All/50/100, room code screen with Copy + Share QR (`qrcode` package), mixed-content pre-flight warning + HTTPS explainer view (correctly silent when the app itself is on HTTP).
- Bad-code inline error, code-clash banner, session-locked ("in progress") message.
- Swipe deck: drag gestures + buttons + stamps, progress bar, per-player progress, host straggler override.
- Results (gated behind finishing your own deck): live matches list, elimination rounds — re-swipe with quota counter (pool > 10) / tap-to-keep grid (≤ 10, quota shake verified), face-off vote → winner with confetti + runners-up in elimination order. All stages exercised in a headless browser by driving the state store.
- Host-authoritative results, indexed swipe logs, resync request/response, localStorage snapshots with 24h expiry + resume banner, "waiting for host…" banner, `bye` leave notification.
- Deploy files: GitHub Pages workflow (from research-deploy.md), Dockerfile (nginx:alpine), GHCR publish workflow, `base: './'`.

## Untested (needs real-world conditions)

- P2P between two real devices (Trystero/Nostr signaling, poster blob streaming, resync after refresh, host-disconnect/return) — protocol written against the installed package's type definitions, but never run across two peers.
- Live Jellyfin login and library fetch (endpoints follow docs/TECH.md, verified against 10.11 docs only).
- TV NextUp decks, very large decks, iOS Safari touch behavior.

## Notes / judgment calls

- Empty round intersection falls back to best-supported titles (capped at quota) so a round can never wipe the pool; if nobody keeps anything, the top two go to a face-off.
- Winner screen has no Jellyfin link, per TECH.md (the concept's "Play on Jellyfin" button was dropped deliberately).
- Late joiners are allowed during round one; once elimination starts (`locked`), resync is refused with "session in progress".
