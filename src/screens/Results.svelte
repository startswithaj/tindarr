<script lang="ts">
  import {
    S,
    itemById,
    iAmDone,
    toggleKeep,
    lockInKeeps,
    castVote,
    startNew,
  } from '../lib/state.svelte'
  import { keepQuota, roundMode, formatRuntime } from '../lib/game'
  import Poster from '../components/Poster.svelte'
  import Avatar from '../components/Avatar.svelte'
  import TitleSwiper from '../components/TitleSwiper.svelte'
  import type { MediaItem } from '../lib/types'

  const gateOpen = $derived(
    iAmDone() || S.phase.stage === 'winner' || S.phase.stage === 'coinflip',
  )
  const stage = $derived(S.phase.stage)
  const players = $derived(Object.values(S.players))
  const everyoneDone = $derived(players.length > 0 && players.filter((p) => p.connected).every((p) => p.done))

  const matchItems = $derived(S.phase.matches.map(itemById).filter((x): x is MediaItem => !!x))
  const poolItems = $derived(S.phase.pool.map(itemById).filter((x): x is MediaItem => !!x))
  const quota = $derived(keepQuota(S.phase.pool.length))
  const mode = $derived(roundMode(S.phase.pool.length))

  // round re-swipe mode: which pool titles I've answered this round
  let roundSeen = $state<string[]>([])
  let lastRound = $state(-1)
  $effect(() => {
    if (S.phase.roundN !== lastRound) {
      lastRound = S.phase.roundN
      roundSeen = []
    }
  })
  const roundQueue = $derived(poolItems.filter((it) => !roundSeen.includes(it.id)))

  let shake = $state(false)
  function quotaShake() {
    shake = true
    setTimeout(() => (shake = false), 450)
  }

  function roundSwipeDecide(item: MediaItem, yes: boolean) {
    if (yes) {
      if (!toggleKeep(item.id)) {
        quotaShake()
        return
      }
    }
    roundSeen = [...roundSeen, item.id]
    if (S.myKeepsDone) return
    // Spending your last yes ends the pass there and then — no pointless
    // swiping "no" through whatever is left. The remainder auto-passes.
    if (S.myKeeps.length >= quota || roundSeen.length >= poolItems.length) lockInKeeps()
  }

  function gridToggle(id: string) {
    if (S.myKeepsDone) return
    if (!toggleKeep(id)) quotaShake()
  }

  const winner = $derived(S.phase.winnerId ? itemById(S.phase.winnerId) : undefined)
  const runnersUp = $derived((S.phase.runnersUp ?? []).map(itemById).filter((x): x is MediaItem => !!x))

  function meta(it: MediaItem): string {
    return [it.year, formatRuntime(it.runtimeMins), it.genres[0]].filter(Boolean).join(' · ')
  }

  // confetti pieces
  const CONFETTI = ['#6366f1', '#a855f7', '#22c55e', '#3b82f6', '#f59e0b', '#f8fafc']
  const pieces = Array.from({ length: 42 }, (_, n) => ({
    left: Math.random() * 100,
    color: CONFETTI[n % CONFETTI.length],
    delay: Math.random() * 2.4,
    dur: 2.1 + Math.random() * 1.5,
  }))
</script>

<div class="pane">
  {#if !gateOpen}
    <!-- results are gated: no peeking until your own titles is finished -->
    <div class="panel grad" style="text-align:center;padding:26px 16px">
      <p class="eyebrow">No peeking</p>
      <h2 style="font-size:22px;font-weight:800;letter-spacing:-.03em;margin:0 0 8px">Finish your titles first</h2>
      <p class="lede" style="margin-bottom:0">Matches unlock the moment you swipe your last title.</p>
    </div>
    <button class="btn ghost" onclick={() => (S.screen = 'swipe')}>Back to swiping</button>
  {:else if stage === 'nomatch'}
    <div class="panel grad" style="text-align:center;padding:26px 16px">
      <p class="eyebrow">Well then</p>
      <h2 style="font-size:22px;font-weight:800;letter-spacing:-.03em;margin:0 0 8px">Nobody agreed on anything</h2>
      <p class="lede" style="margin-bottom:0">Not one title got a yes from everyone. Start a new session — or find braver friends.</p>
    </div>
    <button class="btn" onclick={startNew}>Start new session</button>
  {:else if stage === 'swiping' || stage === 'matches'}
    <div class="section-head">
      <span class="chev"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7" /></svg></span>
      <h2>Preliminary matches</h2>
      <span class="more">{matchItems.length} of {S.titles.length}</span>
    </div>
    <p class="lede">
      {#if !everyoneDone}Matches land here live as the others keep swiping.{:else}Everything below got a yes from everyone.{/if}
    </p>

    <!-- No host button here: the first elimination starts itself, exactly like
         every later round chains automatically. This panel is the short beat
         everyone gets to see their matches before it moves. -->
    {#if stage === 'matches'}
      <div class="panel" style="display:flex;align-items:center;gap:10px;margin-bottom:14px">
        <span class="spin"></span>
        <span style="font-size:13px;color:var(--muted)">
          {matchItems.length > 2 ? 'Everyone is done — the next round starts in a moment…' : matchItems.length > 0 ? 'Everyone is done — heading to the face-off…' : 'Everyone is done — tallying up…'}
        </span>
      </div>
    {/if}

    {#each matchItems as it (it.id)}
      <div class="row">
        <div class="backdrop"><Poster id={it.id} title={it.title} url={S.posters[it.id]} /></div>
        <div class="mini"><Poster id={it.id} title={it.title} url={S.posters[it.id]} /></div>
        <div class="rowbody">
          <div class="rt">{it.seriesName ?? it.title}</div>
          <div class="rs">{meta(it)}</div>
          <div class="rowfoot">
            <div class="avarow">
              {#each players as p (p.peerId)}<Avatar name={p.name} size={24} />{/each}
            </div>
            <span class="status"><i></i>Everyone's yes</span>
          </div>
        </div>
      </div>
    {:else}
      <div class="panel" style="display:flex;align-items:center;gap:10px">
        <span class="spin"></span>
        <span style="font-size:13px;color:var(--muted)">No matches yet — they appear the moment the last yes lands.</span>
      </div>
    {/each}

    {#if !everyoneDone}
      <div class="panel" style="padding:6px 16px;margin-top:14px">
        {#each players.filter((p) => !p.done) as p (p.peerId)}
          <div class="player">
            <Avatar name={p.name} size={30} />
            <div><div class="pname">{p.name}</div><div class="pmeta">{p.swiped} of {p.total || S.titles.length} swiped</div></div>
            <span class="status amber"><i></i>Swiping</span>
          </div>
        {/each}
      </div>
    {/if}

  {:else if stage === 'round'}
    <div class="section-head">
      <span class="chev"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7" /></svg></span>
      <h2>Keep {quota}</h2>
      <!-- displayed numbering counts the initial swipe pass as round 1 -->
      <span class="more"><span class="badge round">Round {S.phase.roundN + 1}</span></span>
    </div>

    {#if S.myKeepsDone}
      <p class="lede">Locked in. Only titles everyone kept survive the round.</p>
      <div class="panel" style="display:flex;align-items:center;gap:10px">
        <span class="spin"></span>
        <span style="font-size:13px;color:var(--muted)">Waiting for the others to lock in…</span>
      </div>
    {:else if mode === 'swipe'}
      <p class="lede">Swipe the survivors again. You may keep at most {quota} — once your last yes is spent, you're done and the rest pass automatically.</p>
      <div class="budget" class:over={shake}><b>{S.myKeeps.length}</b> of {quota} kept</div>
      <TitleSwiper
        items={roundQueue}
        onDecide={roundSwipeDecide}
        canYes={() => S.myKeeps.length < quota}
        onYesBlocked={quotaShake}
      />
    {:else}
      <p class="lede">Tap the ones you'd still happily watch. You may keep at most half. Anything nobody keeps is out.</p>
      <div class="budget" class:over={shake}><b>{S.myKeeps.length}</b> of {quota} kept</div>

      {#each poolItems as it (it.id)}
        <button class="row elim" class:kept={S.myKeeps.includes(it.id)} onclick={() => gridToggle(it.id)}>
          <div class="backdrop"><Poster id={it.id} title={it.title} url={S.posters[it.id]} /></div>
          <div class="mini"><Poster id={it.id} title={it.title} url={S.posters[it.id]} /></div>
          <div class="rowbody">
            <div class="rt">{it.seriesName ?? it.title}</div>
            <div class="rs">{meta(it)}</div>
          </div>
          <div class="keepmark">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12.5l5.5 5.5L20 6.5" /></svg>
          </div>
        </button>
      {/each}

      <button class="btn" style="margin-top:6px" onclick={lockInKeeps} disabled={S.myKeeps.length === 0}>
        Lock in my {S.myKeeps.length || quota}
      </button>
    {/if}
  {:else if stage === 'faceoff'}
    <div class="section-head">
      <span class="chev"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7" /></svg></span>
      <h2>The face-off</h2>
      <span class="more"><span class="badge round">Final 2</span></span>
    </div>
    <p class="lede">Two titles left. Tap the one you're watching tonight — majority wins.</p>

    <div class="faceoff">
      {#each poolItems as it, i (it.id)}
        {#if i > 0}<div class="vs">VS</div>{/if}
        <button class="foopt" class:on={S.myVote === it.id} onclick={() => !S.myVote && castVote(it.id)}>
          <span class="foart" aria-hidden="true"><Poster id={it.id} title={it.title} url={S.posters[it.id]} /></span>
          <span class="fobody">
            <span class="foname">{it.seriesName ?? it.title}</span>
            <span class="fosub">{meta(it)}</span>
          </span>
        </button>
      {/each}
    </div>

    {#if S.myVote}
      <div class="panel" style="display:flex;align-items:center;gap:10px">
        <span class="spin"></span>
        <span style="font-size:13px;color:var(--muted)">Vote is in. Waiting for the others…</span>
      </div>
    {/if}
  {:else if stage === 'coinflip'}
    <!-- tied face-off: the host already flipped once and broadcast the result;
         this is the shared moment before the identical reveal for everyone -->
    <div class="panel grad" style="text-align:center;padding:34px 16px">
      <span class="coin" aria-hidden="true"></span>
      <p class="eyebrow" style="margin-top:16px">It's a tie!</p>
      <h2 style="font-size:24px;font-weight:800;letter-spacing:-.03em;margin:0 0 6px">Flipping a coin…</h2>
      <p class="lede" style="margin-bottom:0">Dead-even vote, so fate picks tonight's title.</p>
    </div>
  {:else if stage === 'winner' && winner}
    <div class="winner-wrap">
      <div class="confetti" aria-hidden="true">
        {#each pieces as pc, i (i)}
          <i style="left:{pc.left}%;background:{pc.color};animation-delay:{pc.delay}s;animation-duration:{pc.dur}s"></i>
        {/each}
      </div>
      <span class="crown">Tonight you're watching</span>
      <div class="trophy">
        <Poster id={winner.id} title={winner.title} url={S.posters[winner.id]} />
        <span class="badge" class:movie={winner.kind === 'Movie'} class:series={winner.kind === 'Series'}>{winner.kind}</span>
        <span class="check"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#06210f" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12.5l5 5L20 6.5" /></svg></span>
      </div>
      <h2 class="winner-title">{winner.seriesName ?? winner.title}</h2>
      <div class="facts" style="justify-content:center;margin-bottom:14px">
        {#if winner.year}<span class="fact">{winner.year}</span>{/if}
        {#if winner.runtimeMins}<span class="fact">{formatRuntime(winner.runtimeMins)}</span>{/if}
        {#if winner.rating}<span class="fact star">★ {winner.rating.toFixed(1)}</span>{/if}
      </div>
      <!-- +1: the initial swipe pass counts as round 1 -->
      <p class="lede">Survived {S.titles.length} titles, {S.phase.matches.length} matches and {S.phase.roundN + 1} round{S.phase.roundN + 1 === 1 ? '' : 's'}. Nobody has to pick again.</p>
      <button class="btn ghost" style="margin-top:10px" onclick={startNew}>Start a new session</button>
    </div>

    {#if runnersUp.length > 0}
      <div class="section-head" style="margin-top:24px">
        <span class="chev"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7" /></svg></span>
        <h2>Runners-up</h2>
        <span class="more">save these for next time</span>
      </div>
      {#each runnersUp as it (it.id)}
        <div class="row">
          <div class="backdrop"><Poster id={it.id} title={it.title} url={S.posters[it.id]} /></div>
          <div class="mini"><Poster id={it.id} title={it.title} url={S.posters[it.id]} /></div>
          <div class="rowbody">
            <div class="rt">{it.seriesName ?? it.title}</div>
            <div class="rs">{meta(it)}</div>
          </div>
        </div>
      {/each}
    {/if}
  {/if}
</div>
