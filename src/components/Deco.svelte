<script lang="ts">
  // Decorative poster shapes from the concept — work with zero library data.
  let { variant }: { variant: 'a' | 'b' | 'c' } = $props()
</script>

<svg viewBox="0 0 200 300" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
  {#if variant === 'a'}
    <defs><linearGradient id="deco-a" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#6366f1" /><stop offset="1" stop-color="#1e1b4b" /></linearGradient></defs>
    <rect width="200" height="300" fill="url(#deco-a)" />
    <circle cx="100" cy="112" r="46" fill="#a855f7" opacity=".45" />
    <rect x="46" y="196" width="108" height="12" rx="6" fill="#0d1420" opacity=".55" />
    <rect x="66" y="222" width="68" height="12" rx="6" fill="#0d1420" opacity=".4" />
  {:else if variant === 'b'}
    <defs><linearGradient id="deco-b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#a855f7" /><stop offset="1" stop-color="#312e81" /></linearGradient></defs>
    <rect width="200" height="300" fill="url(#deco-b)" />
    <g stroke="#0d1420" stroke-width="9" fill="none" opacity=".5"><circle cx="100" cy="126" r="32" /><circle cx="100" cy="126" r="64" /></g>
    <rect x="52" y="212" width="96" height="12" rx="6" fill="#0d1420" opacity=".55" />
  {:else}
    <defs><linearGradient id="deco-c" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#0b1120" /><stop offset="1" stop-color="#3b82f6" /></linearGradient></defs>
    <rect width="200" height="300" fill="url(#deco-c)" />
    <path d="M0 220 L74 108 L124 220 Z" fill="#0d1420" opacity=".6" />
    <circle cx="146" cy="74" r="24" fill="#818cf8" opacity=".85" />
    <rect x="52" y="244" width="96" height="12" rx="6" fill="#0d1420" opacity=".5" />
  {/if}
</svg>
