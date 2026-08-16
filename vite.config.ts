import { defineConfig } from 'vite'
import { svelte } from '@sveltejs/vite-plugin-svelte'

// base './' so one dist/ works on GH Pages (/repo/), custom domains and
// arbitrary nginx/Docker subpaths — see docs/research-deploy.md.
export default defineConfig({
  base: './',
  plugins: [svelte()],
})
