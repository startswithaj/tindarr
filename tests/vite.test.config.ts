import { defineConfig, mergeConfig } from 'vite'
import base from '../vite.config'

// The e2e server, with hot reloading switched off.
//
// The suite drives long multi-peer flows against a dev server; with HMR on, a
// source edit mid-run reloads the pages under the test and the run fails for
// reasons that have nothing to do with the app's behaviour. Tests want a
// still target.
export default mergeConfig(base, defineConfig({ server: { hmr: false, watch: null } }))
