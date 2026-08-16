<script lang="ts">
  import { avatarGradient, initialOf } from '../lib/game'
  let { name, size = 38 }: { name: string; size?: number } = $props()
</script>

<span
  class="ava"
  style="background:{avatarGradient(name)};width:{size}px;height:{size}px;font-size:{Math.round(size * 0.38)}px"
  >{initialOf(name)}</span
>
