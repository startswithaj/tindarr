<script lang="ts">
  // Share sheet: real QR (client-side, `qrcode` npm package — no network)
  // encoding the app URL with the code in the hash, plus the link as text.
  import QRCode from 'qrcode'
  let { code, onclose }: { code: string; onclose: () => void } = $props()

  const joinUrl = $derived(
    `${location.origin}${location.pathname}#join=${code}`,
  )
  let qrSvg = $state('')

  $effect(() => {
    QRCode.toString(joinUrl, { type: 'svg', margin: 0, color: { dark: '#0d1420', light: '#f8fafc' } })
      .then((svg) => (qrSvg = svg))
      .catch(() => (qrSvg = ''))
  })

  function onkeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') onclose()
  }

  // Native OS share sheet (SMS/WhatsApp/AirDrop…). navigator.share only
  // exists in secure contexts (https / localhost), so the button is hidden
  // when it's unavailable (e.g. plain http on LAN) — Copy code remains the
  // always-present fallback on the room screen.
  const canNativeShare = typeof navigator !== 'undefined' && !!navigator.share

  function nativeShare() {
    // called directly from the tap handler — share() needs a user gesture
    navigator
      .share({
        title: 'Tindarr',
        text: `Join my Tindarr room — code ${code}`,
        url: joinUrl,
      })
      .catch(() => {
        // user dismissed the sheet, or the OS refused — nothing to clean up
      })
  }
</script>

<svelte:window {onkeydown} />

<div class="sheetwrap" role="dialog" aria-modal="true" aria-label="Share this room">
  <button class="sheetscrim" aria-label="Close" onclick={onclose}></button>
  <div class="sharepanel">
    <button class="sheetclose" aria-label="Close" onclick={onclose}>
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
    </button>
    <p class="eyebrow" style="margin-bottom:2px">Point a camera at this</p>
    <h3 class="sharetitle">Room {code}</h3>
    <div class="qr">
      <!-- eslint-disable-next-line svelte/no-at-html-tags — SVG generated locally by the qrcode package -->
      {@html qrSvg}
    </div>
    <p class="joinlink">{joinUrl}</p>
    <p class="tiny" style="margin-top:8px">Opens Tindarr with the code already filled in. No app to install.</p>
    {#if canNativeShare}
      <button class="btn" style="margin-top:14px" onclick={nativeShare}>
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v13" /><path d="M7 8l5-5 5 5" /><path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" /></svg>
        Share the invite
      </button>
    {/if}
    <button class="btn ghost" style="margin-top:{canNativeShare ? '8px' : '14px'}" onclick={onclose}>Done</button>
  </div>
</div>
