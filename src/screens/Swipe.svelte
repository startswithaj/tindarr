<script lang="ts">
  import { S, swipeCurrent, myDecisions, iAmDone, hostForceMatches, hasCompany } from '../lib/state.svelte'
  import TitleSwiper from '../components/TitleSwiper.svelte'
  import FormatIntro from '../components/FormatIntro.svelte'
  import { introSeen } from '../lib/storage'
  import Avatar from '../components/Avatar.svelte'
  import type { MediaItem } from '../lib/types'

  const decided = $derived(myDecisions())
  const queue = $derived(S.titles.filter((it) => !decided.has(it.id)))
  const done = $derived(iAmDone())
  const swipedCount = $derived(decided.size)
  const others = $derived(Object.values(S.players).filter((p) => S.titles.length && p.peerId !== undefined))
  const everyoneDone = $derived(
    others.length > 0 && others.filter((p) => p.connected).every((p) => p.done),
  )
  // Nobody else has joined yet: there is no one to match against, so the
  // session holds here rather than running the rounds with a single player.
  const alone = $derived(!hasCompany())

  // First visit to the choosing screen gets the format explainer.
  let showIntro = $state(!introSeen())

  function onDecide(item: MediaItem, yes: boolean) {
    swipeCurrent(item.id, yes)
  }
</script>

{#if showIntro}
  <FormatIntro onclose={() => (showIntro = false)} />
{/if}

<div class="pane">
  <div class="progress">
    <div class="track"><div class="fill" style="width:{S.titles.length ? (swipedCount / S.titles.length) * 100 : 0}%"></div></div>
    <span class="count">{swipedCount} / {S.titles.length}</span>
  </div>

  {#if S.titles.length === 0}
    <div class="panel" style="display:flex;align-items:center;gap:10px">
      <span class="spin"></span>
      <span style="font-size:13px;color:var(--muted)">Waiting for the titles to arrive…</span>
    </div>
  {:else if !done}
    <TitleSwiper items={queue} {onDecide} />
  {:else}
    <div class="panel grad" style="text-align:center;padding:26px 16px">
      <p class="eyebrow">Titles finished</p>
      <h2 style="font-size:24px;font-weight:800;letter-spacing:-.03em;margin:0 0 8px">That's all {S.titles.length} titles</h2>
      <p class="lede" style="margin-bottom:0">
        {#if alone}Nobody else has joined yet — share the code <b>{S.code}</b> and matching starts once they finish too.{:else if !everyoneDone}Results open the moment everyone else is done too.{:else}Everyone's done — check Results for the matches.{/if}
      </p>
    </div>

    {#if everyoneDone && S.role !== 'host'}
      <!-- everyone finished but the session hasn't moved yet: the guest needs
           a live cue, not stale "waiting for the others" copy -->
      <div class="panel" style="display:flex;align-items:center;gap:10px">
        <span class="spin"></span>
        <span style="font-size:13px;color:var(--muted)">Everyone is done — the next round starts in a moment…</span>
      </div>
    {/if}

    <div class="panel" style="padding:6px 16px">
      {#each others as p (p.peerId)}
        <div class="player">
          <Avatar name={p.name} size={30} />
          <div>
            <div class="pname">{p.name}</div>
            <div class="pmeta">{p.done ? 'Finished' : `${p.swiped} of ${p.total || S.titles.length} swiped`}</div>
          </div>
          {#if p.done}
            <span class="status"><i></i>Done</span>
          {:else}
            <span class="status amber"><i></i>Swiping</span>
          {/if}
        </div>
      {/each}
    </div>

    {#if S.role === 'host' && !alone}
      <button class="btn ghost" onclick={hostForceMatches}>
        Skip the stragglers — show matches
      </button>
    {/if}
  {/if}
</div>
