<script lang="ts">
  import { S, iAmDone, resumeSession, dismissResume, startNew } from './lib/state.svelte'
  import Home from './screens/Home.svelte'
  import Lobby from './screens/Lobby.svelte'
  import Swipe from './screens/Swipe.svelte'
  import Results from './screens/Results.svelte'
  import { decisionsOf } from './lib/game'
  import markUrl from './assets/tindarr-mark.svg'

  const pill = $derived(
    !S.code
      ? 'Not connected'
      : S.phase.stage === 'lobby'
        ? `Room ${S.code}`
        : S.phase.stage === 'swiping'
          ? `Swiping · ${S.code}`
          : S.phase.stage === 'round'
            // +1: displayed numbering counts the initial swipe pass as round 1
            ? `Round ${S.phase.roundN + 1} · ${S.code}`
            : S.phase.stage === 'winner'
              ? `Winner · ${S.code}`
              : `Results · ${S.code}`,
  )

  const inSession = $derived(!!S.code)
  const resultsUnlocked = $derived(iAmDone() || S.phase.stage === 'winner')
  const resumeProgress = $derived(
    S.resume ? `${decisionsOf(S.resume.myLog).size}/${S.resume.titles.length} swiped` : '',
  )

  function nav(screen: typeof S.screen) {
    S.screen = screen
  }
</script>

<div class="screen">
  <header class="bar">
    <img class="mark" src={markUrl} alt="" width="30" height="30" />
    <div class="brand">Tin<span>darr</span></div>
    <div class="searchbar">{pill}</div>
  </header>
  <!-- in-flow spacer the height of the fixed header, so content starts clear
       of it while still sliding under it on scroll -->
  <div class="chrome-gap"></div>

  {#if S.resume && !inSession}
    <div class="banner">
      Resume session {S.resume.code} ({resumeProgress})?
      <span class="bnr-act">
        <button onclick={resumeSession}>Resume</button>
        <button class="quiet" onclick={dismissResume}>Start new</button>
      </span>
    </div>
  {/if}
  {#if inSession && S.role === 'host' && S.relayState === 'reconnecting'}
    <div class="banner amber"><span class="spin"></span> Reconnecting to the relay…</div>
  {:else if inSession && S.role === 'host' && S.relayState === 'down'}
    <div class="banner rose">Room unreachable — players can't join. Retrying…</div>
  {/if}
  {#if S.waitingForHost && inSession}
    <div class="banner amber"><span class="spin"></span> Waiting for host… the session resumes if they return.</div>
  {/if}
  {#if S.partnerLeft}
    <div class="banner rose">
      {S.partnerLeft}
      <span class="bnr-act"><button class="quiet" onclick={() => (S.partnerLeft = '')}>OK</button></span>
    </div>
  {/if}
  {#if S.codeClash}
    <div class="banner rose">
      Code clash — another host has this code. Start a new room.
      <span class="bnr-act"><button onclick={startNew}>Start new</button></span>
    </div>
  {/if}

  {#if S.screen === 'home'}
    <Home />
  {:else if S.screen === 'lobby'}
    <Lobby />
  {:else if S.screen === 'swipe'}
    <Swipe />
  {:else}
    <Results />
  {/if}

  {#if S.toast}
    <div class="toast">{S.toast}</div>
  {/if}

  <nav class="navbar">
    <button class="navitem" class:on={S.screen === 'home'} onclick={() => nav('home')}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" /></svg>
      Home
    </button>
    <button class="navitem" class:on={S.screen === 'lobby'} onclick={() => nav('lobby')} disabled={!inSession}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.2" /><path d="M3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5" /><path d="M16.5 6.2a3.2 3.2 0 0 1 0 6" /><path d="M18 14.9c2 .7 3.5 2.5 3.5 5.1" /></svg>
      Room
    </button>
    <button class="navitem" class:on={S.screen === 'swipe'} onclick={() => nav('swipe')} disabled={!inSession || S.phase.stage === 'lobby'}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="3.5" width="12" height="17" rx="2.5" /><path d="M3.4 7.5A2.5 2.5 0 0 0 2 9.8v4.4c0 .9.5 1.7 1.4 2.3" /><path d="M20.6 7.5a2.5 2.5 0 0 1 1.4 2.3v4.4c0 .9-.5 1.7-1.4 2.3" /></svg>
      Swipe
    </button>
    <button class="navitem" class:on={S.screen === 'results'} onclick={() => nav('results')} disabled={!inSession || !resultsUnlocked}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4h10v5a5 5 0 0 1-10 0z" /><path d="M7 5.5H4v1.8A3.7 3.7 0 0 0 7 11" /><path d="M17 5.5h3v1.8A3.7 3.7 0 0 1 17 11" /><path d="M9.5 20h5" /><path d="M12 14v6" /></svg>
      Results
    </button>
  </nav>
</div>
