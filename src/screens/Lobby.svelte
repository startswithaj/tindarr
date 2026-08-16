<script lang="ts">
  import { S } from '../lib/state.svelte'
  import Avatar from '../components/Avatar.svelte'
  import ShareSheet from '../components/ShareSheet.svelte'

  let shareOpen = $state(false)
  let copied = $state(false)
  const players = $derived(Object.values(S.players))

  function copyCode() {
    if (navigator.clipboard) navigator.clipboard.writeText(S.code).catch(() => {})
    copied = true
    setTimeout(() => (copied = false), 1600)
  }
</script>

<div class="pane">
  <div class="section-head">
    <span class="chev"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7" /></svg></span>
    <h2>Your room</h2>
    <span class="more">
      {#if S.connecting}
        <span class="status amber"><i></i>Connecting</span>
      {:else if S.waitingForHost}
        <span class="status amber"><i></i>Waiting for host</span>
      {:else if S.role === 'host' && S.relayState === 'reconnecting'}
        <span class="status amber"><i></i>Reconnecting</span>
      {:else if S.role === 'host' && S.relayState === 'down'}
        <span class="status amber"><i></i>Unreachable</span>
      {:else}
        <span class="status"><i></i>Room live</span>
      {/if}
    </span>
  </div>

  <div class="panel grad" style="text-align:center">
    <p class="eyebrow" style="margin-bottom:2px">Room code</p>
    <div class="code">
      {#each (S.code || '····').split('') as ch, i (i)}<i>{ch}</i>{/each}
    </div>
    {#if S.role === 'host'}
      <button class="copybtn" class:done={copied} onclick={copyCode}>
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1" /></svg>
        {copied ? `Copied ${S.code}` : 'Copy code'}
      </button>
      <button class="copybtn" onclick={() => (shareOpen = true)}>
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="2.6" /><circle cx="6" cy="12" r="2.6" /><circle cx="18" cy="19" r="2.6" /><path d="M8.4 10.8l7.2-4.1M8.4 13.2l7.2 4.1" /></svg>
        Share
      </button>
    {/if}
    <p class="tiny" style="margin-top:10px">Say it out loud. They type it on their phone.</p>
  </div>

  <div class="section-head" style="margin-top:20px">
    <span class="chev"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7" /></svg></span>
    <h2>Players</h2>
    <span class="more">{players.length} here</span>
  </div>

  <div class="panel" style="padding:6px 16px">
    {#each players as p (p.peerId)}
      <div class="player">
        <Avatar name={p.name} />
        <div>
          <div class="pname">{p.name}</div>
          <div class="pmeta">{p.isHost ? 'Host' : 'Player'}{#if S.role === 'host' && p.isHost}&nbsp;· {S.titles.length} unwatched{/if}</div>
        </div>
        {#if p.connected}
          <span class="status"><i></i>Ready</span>
        {:else}
          <span class="status amber"><i></i>Away</span>
        {/if}
      </div>
    {/each}
    <div class="player">
      <span class="ava wait">+</span>
      <div>
        <div class="pname" style="color:var(--muted-2)">Empty seat</div>
        <div class="pmeta">Share the code to fill it</div>
      </div>
      <span class="status amber"><i></i>Waiting</span>
    </div>
  </div>

  <div class="panel tonight">
    <p class="seglabel" style="margin:0">Tonight</p>
    <span class="badge" class:movie={S.kind === 'Movies'} class:series={S.kind === 'TV'}>{S.kind}</span>
    <span class="more" style="font-size:11px;color:var(--muted)">{S.titles.length} unwatched</span>
  </div>

  {#if S.phase.stage === 'swiping'}
    <button class="btn" onclick={() => (S.screen = 'swipe')} disabled={S.titles.length === 0}>
      {S.myLog.length === 0 ? 'Start choosing' : 'Back to choosing'}
    </button>
    <p class="tiny">Everyone here is choosing already. Share the code and latecomers can still join.</p>
  {:else if S.titles.length === 0}
    <div class="panel" style="display:flex;align-items:center;gap:10px">
      <span class="spin"></span>
      <span style="font-size:13px;color:var(--muted)">Getting your titles…</span>
    </div>
  {/if}
</div>

{#if shareOpen}
  <ShareSheet code={S.code} onclose={() => (shareOpen = false)} />
{/if}
