<script lang="ts">
  // Poster image when the blob has arrived, otherwise an abstract
  // concept-style placeholder derived from the item id (no network).
  let { id, title, url }: { id: string; title: string; url?: string } = $props()

  function hueOf(s: string): number {
    let h = 0
    for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0
    return h % 360
  }
  const h = $derived(hueOf(id))
</script>

{#if url}
  <img src={url} alt="Poster for {title}" draggable="false" />
{:else}
  <svg viewBox="0 0 200 300" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Poster artwork for {title}">
    <defs>
      <linearGradient id="pg-{id}" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="hsl({h} 60% 42%)" />
        <stop offset="1" stop-color="hsl({(h + 60) % 360} 65% 16%)" />
      </linearGradient>
    </defs>
    <rect width="200" height="300" fill="url(#pg-{id})" />
    <circle cx={60 + (h % 80)} cy={70 + (h % 60)} r="46" fill="hsl({(h + 30) % 360} 70% 60%)" opacity=".4" />
    <rect x="40" y="196" width="120" height="12" rx="6" fill="#0d1420" opacity=".5" />
    <rect x="60" y="222" width="80" height="12" rx="6" fill="#0d1420" opacity=".35" />
  </svg>
{/if}
