<script lang="ts">
  // First-run explainer: what the evening actually looks like. Shown once per
  // device unless the viewer ticks "Don't show me again", in which case it
  // never comes back.
  import { setIntroSeen } from '../lib/storage'

  let { onclose }: { onclose: () => void } = $props()
  let dontShow = $state(false)

  function done() {
    if (dontShow) setIntroSeen()
    onclose()
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') done()
  }
</script>

<svelte:window {onkeydown} />

<div class="sheetwrap" role="dialog" aria-modal="true" aria-label="How Tindarr works">
  <button class="sheetscrim" aria-label="Close" onclick={done}></button>
  <div class="sharepanel">
    <p class="eyebrow" style="margin-bottom:2px">How this works</p>
    <h3 class="sharetitle">Three passes, tops</h3>

    <ol class="passlist">
      <li>
        <span class="passn">1</span>
        <div>
          <b>Swipe</b>
          <p>Yes or no on your unwatched titles. Anything you all say yes to is a match.</p>
        </div>
      </li>
      <li>
        <span class="passn">2</span>
        <div>
          <b>Narrow it down</b>
          <p>Too many matches? Everyone keeps their favourite half, and it repeats until only a couple are left.</p>
        </div>
      </li>
      <li>
        <span class="passn">3</span>
        <div>
          <b>Final two</b>
          <p>Last pass is a straight vote between the two survivors. Then you watch.</p>
        </div>
      </li>
    </ol>

    <label class="dontshow">
      <input type="checkbox" bind:checked={dontShow} />
      Don't show me again
    </label>

    <button class="btn" style="margin-top:12px" onclick={done}>Got it</button>
  </div>
</div>
