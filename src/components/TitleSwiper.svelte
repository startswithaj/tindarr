<script lang="ts">
  // Draggable tile titles — drag left is out, right is in (concept motion).
  import type { MediaItem } from '../lib/types'
  import { S } from '../lib/state.svelte'
  import { formatRuntime } from '../lib/game'
  import Poster from './Poster.svelte'

  let {
    items,
    onDecide,
    canYes = () => true,
    onYesBlocked,
  }: {
    items: MediaItem[] // remaining queue, first = top tile
    onDecide: (item: MediaItem, yes: boolean) => void
    canYes?: () => boolean // round quota gate — false blocks further yeses
    onYesBlocked?: () => void
  } = $props()

  const top = $derived(items[0])
  const under = $derived(items.slice(1, 3))

  // The description sits over the poster clamped to a few lines; a tap opens
  // the full text. It closes again whenever a new title reaches the top.
  let overviewOpen = $state(false)
  let downOnOverview = false // the press started on the description
  $effect(() => {
    void top?.id
    overviewOpen = false
  })

  let dragging = $state(false)
  let dx = $state(0)
  let flying = $state<false | 'yes' | 'no'>(false)
  let startX = 0

  const yesOpacity = $derived(flying === 'yes' ? 1 : Math.max(0, Math.min(1, dx / 90)))
  const noOpacity = $derived(flying === 'no' ? 1 : Math.max(0, Math.min(1, -dx / 90)))
  const tileStyle = $derived(
    flying
      ? `transition:transform .32s ease-in, opacity .32s;transform:translateX(${flying === 'yes' ? 520 : -520}px) rotate(${flying === 'yes' ? 22 : -22}deg);opacity:0`
      : dragging
        ? `transition:none;transform:translateX(${dx}px) rotate(${dx / 24}deg)`
        : `transition:transform .25s cubic-bezier(.2,1.3,.4,1);transform:translateX(0)`,
  )

  function decide(yes: boolean) {
    if (!top || flying) return
    if (yes && !canYes()) {
      dx = 0
      onYesBlocked?.() // quota reached — caller shakes the counter
      return
    }
    const item = top
    flying = yes ? 'yes' : 'no'
    setTimeout(() => {
      flying = false
      dx = 0
      onDecide(item, yes)
    }, 290)
  }

  function pointerdown(e: PointerEvent) {
    if (flying) return
    dragging = true
    startX = e.clientX
    downOnOverview = !!(e.target as HTMLElement).closest('.tile-overview')
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  }
  function pointermove(e: PointerEvent) {
    if (!dragging) return
    dx = e.clientX - startX
  }
  function pointerup() {
    if (!dragging) return
    dragging = false
    if (Math.abs(dx) > 92) decide(dx > 0)
    else {
      // Pointer capture routes the click to the tile, not the description
      // button underneath, so a no-move tap on it is handled here.
      if (downOnOverview && Math.abs(dx) < 6) overviewOpen = !overviewOpen
      dx = 0
    }
    downOnOverview = false
  }
</script>

<div class="titles">
  {#each under.slice().reverse() as it, i (it.id)}
    <article class="tile" class:s2={under.length - i === 2} class:s1={under.length - i === 1}>
      <div class="poster"><Poster id={it.id} title={it.title} url={S.posters[it.id]} /></div>
    </article>
  {/each}
  {#if top}
    <article
      class="tile top"
      class:dragging
      style={tileStyle}
      onpointerdown={pointerdown}
      onpointermove={pointermove}
      onpointerup={pointerup}
      onpointercancel={pointerup}
    >
      <div class="poster"><Poster id={top.id} title={top.title} url={S.posters[top.id]} /></div>
      <span class="badge" class:movie={top.kind === 'Movie'} class:series={top.kind === 'Series'}>{top.kind}</span>
      <span class="check" aria-label="In your library">
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#06210f" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12.5l5 5L20 6.5" /></svg>
      </span>
      <div class="stamp yes" style="opacity:{yesOpacity}">Yes</div>
      <div class="stamp no" style="opacity:{noOpacity}">Nope</div>
      <div class="tile-info">
        <h3 class="tile-title">{top.seriesName ?? top.title}</h3>
        <div class="facts">
          {#if top.seasonEpisode}<span class="fact">{top.seasonEpisode} · {top.title}</span>{/if}
          {#if top.year}<span class="fact">{top.year}</span>{/if}
          {#if top.runtimeMins}<span class="fact">{formatRuntime(top.runtimeMins)}</span>{/if}
          {#if top.rating}<span class="fact star">★ {top.rating.toFixed(1)}</span>{/if}
          {#if top.genres[0]}<span class="fact">{top.genres[0]}</span>{/if}
        </div>
        {#if top.overview}
          <button
            class="tile-overview"
            class:open={overviewOpen}
            aria-expanded={overviewOpen}
            aria-label={overviewOpen ? 'Show less of the description' : 'Show the full description'}
            onclick={(e) => e.detail === 0 && (overviewOpen = !overviewOpen)}
          >{top.overview}</button>
        {/if}
      </div>
    </article>
  {/if}
</div>

<div class="swipe-row">
  <button class="iconbtn no" aria-label="No thanks" onclick={() => decide(false)} disabled={!top}>
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
  </button>
  <button class="iconbtn yes" aria-label="Yes, I'd watch this" onclick={() => decide(true)} disabled={!top}>
    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12.5l5.5 5.5L20 6.5" /></svg>
  </button>
</div>
