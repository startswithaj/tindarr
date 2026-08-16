import { defineConfig } from 'vite'
import { svelte } from '@sveltejs/vite-plugin-svelte'

// The e2e server: the app's own config, with hot reloading switched off.
//
// The suite drives long multi-peer flows against a dev server; with HMR on, a
// source edit mid-run reloads the pages under the test and the run fails for
// reasons that have nothing to do with the app's behaviour. Tests want a still
// target. (The few options the app config sets are repeated here rather than
// imported, so this file needs no extension-less TS import at runtime.)
export default defineConfig({
  base: './',
  plugins: [svelte()],
  server: { hmr: false, watch: null },
})
