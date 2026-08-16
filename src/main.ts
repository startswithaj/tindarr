import { mount } from 'svelte'
import './app.css'
import App from './App.svelte'

const app = mount(App, {
  target: document.getElementById('app')!,
})

// iOS Safari slides the keyboard over an unchanged layout viewport, so the
// bottom tab bar would sit under (or float over) it. Hide it while typing —
// the pragmatic pattern from docs/research-ios-chrome.md §5d.
const NON_TEXT = new Set(['checkbox', 'radio', 'button', 'submit', 'range', 'file', 'color'])
const isTextInput = (el: EventTarget | null): boolean =>
  el instanceof HTMLTextAreaElement ||
  (el instanceof HTMLInputElement && !NON_TEXT.has(el.type))
addEventListener('focusin', (e) => {
  if (isTextInput(e.target)) document.body.classList.add('kb-open')
})
addEventListener('focusout', (e) => {
  if (isTextInput(e.target)) document.body.classList.remove('kb-open')
})

// Dev-only screen driver for device/simulator layout checks, where nothing can
// synthesize taps: `#dev=<screen>` seeds canned state and jumps straight to a
// screen. Stripped from production builds by the DEV guard.
// (No top-level await: it changes module evaluation for the whole entry and
// has broken page mounts on some engines — keep the driver fire-and-forget.)
async function devDrive() {
  const { S } = await import('./lib/state.svelte')
  const which = location.hash.slice(5)
  const fake = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      id: `dev${i}`,
      title: `Sample Title ${i + 1}`,
      year: `${1990 + i}`,
      runtimeMins: 96 + i,
      rating: 7.1,
      official: 'PG-13',
      genres: ['Drama'],
      overview: 'Dev layout check.',
      kind: 'Movie' as const,
    }))
  const titles = fake(6)
  S.code = 'DEMO'
  S.role = 'host'
  S.name = 'Jake'
  S.titles = titles
  S.players = {
    me: { peerId: 'me', name: 'Jake', isHost: true, swiped: 6, total: 6, done: true, connected: true },
    p2: { peerId: 'p2', name: 'Robin', isHost: false, swiped: 3, total: 6, done: false, connected: true },
  }
  const ids = titles.map((t) => t.id)
  if (which === 'lobby') {
    S.screen = 'lobby'
  } else if (which === 'swipe') {
    S.phase = { stage: 'swiping', roundN: 0, pool: ids, matches: [], locked: false, seq: 1 }
    S.screen = 'swipe'
  } else if (which === 'matches') {
    S.myLog = ids.map((itemId, index) => ({ itemId, yes: true, index }))
    S.phase = { stage: 'matches', roundN: 0, pool: ids, matches: ids.slice(0, 4), locked: false, seq: 2 }
    S.screen = 'results'
  } else if (which === 'waitkeeps') {
    S.myLog = ids.map((itemId, index) => ({ itemId, yes: true, index }))
    S.myKeeps = ids.slice(0, 2)
    S.myKeepsDone = true
    S.phase = { stage: 'round', roundN: 0, pool: ids.slice(0, 4), matches: ids.slice(0, 4), locked: true, seq: 3 }
    S.screen = 'results'
  } else if (which === 'winner') {
    S.myLog = ids.map((itemId, index) => ({ itemId, yes: true, index }))
    S.phase = {
      stage: 'winner', roundN: 1, pool: [ids[0]], matches: ids.slice(0, 4),
      winnerId: ids[0], runnersUp: ids.slice(1, 3), locked: true, seq: 4,
    }
    S.screen = 'results'
  } else if (which === 'viewport') {
    // On-page measurement overlay: simulators can't run the JS console, so a
    // screenshot has to carry the numbers.
    const panel = document.createElement('pre')
    panel.style.cssText =
      'position:fixed;left:8px;top:100px;z-index:9999;background:rgba(0,0,0,.85);' +
      'color:#4ade80;font:12px/1.6 monospace;padding:10px;border-radius:8px;pointer-events:none'
    const update = () => {
      const shell = document.querySelector('.screen')
      const nav = document.querySelector('.navbar')
      const r = shell?.getBoundingClientRect()
      const nr = nav?.getBoundingClientRect()
      const vv = window.visualViewport
      panel.textContent = [
        `innerW/H       ${innerWidth} x ${innerHeight}`,
        `doc scroll W/H ${document.documentElement.scrollWidth} x ${document.documentElement.scrollHeight}`,
        `.screen rect   ${r ? `${Math.round(r.width)} x ${Math.round(r.height)} @ x${Math.round(r.left)} y${Math.round(r.top)}` : 'n/a'}`,
        `.navbar bottom ${nr ? `${Math.round(nr.bottom)} (gap ${Math.round(innerHeight - nr.bottom)})` : 'n/a'}`,
        `vv scale       ${vv ? vv.scale : 'n/a'}`,
        `vv W/H         ${vv ? `${Math.round(vv.width)} x ${Math.round(vv.height)}` : 'n/a'}`,
        `vv offsetTop   ${vv ? Math.round(vv.offsetTop) : 'n/a'}`,
        `sab bottom     ${getComputedStyle(document.documentElement).getPropertyValue('--dev-sab') || '(probe below)'}`,
      ].join('\n')
    }
    // expose the live env() value via a probe custom property
    const probe = document.createElement('div')
    probe.style.cssText = 'position:fixed;height:env(safe-area-inset-bottom, 0px);width:0'
    document.body.append(probe, panel)
    const sync = () => {
      document.documentElement.style.setProperty('--dev-sab', `${probe.getBoundingClientRect().height}px`)
      update()
    }
    sync()
    addEventListener('resize', sync)
    window.visualViewport?.addEventListener('resize', sync)
    setInterval(sync, 800)
  } else if (which === 'signin') {
    S.code = ''
    S.players = {}
    S.homeEntry = 'signin'
    S.screen = 'home'
  }
}

if (import.meta.env.DEV && location.hash.startsWith('#dev=')) {
  void devDrive()
}

export default app
