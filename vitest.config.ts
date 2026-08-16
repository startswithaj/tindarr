import { defineConfig } from 'vitest/config'

// Unit layer only (docs/TESTING.md layer 1). No svelte plugin: these specs
// import plain .ts modules, and the e2e layer covers the components.
export default defineConfig({
  test: {
    globals: false,
    restoreMocks: true,
    projects: [
      {
        test: {
          name: 'unit',
          include: ['tests/unit/**/*.test.ts'],
          exclude: ['tests/unit/mixed-content.test.ts'],
          environment: 'jsdom',
          restoreMocks: true,
        },
      },
      {
        // The mixed-content guard reads location.protocol, which jsdom won't
        // let a test redefine — so that file gets a jsdom served over https.
        test: {
          name: 'unit-https',
          include: ['tests/unit/mixed-content.test.ts'],
          environment: 'jsdom',
          environmentOptions: { jsdom: { url: 'https://flickflix.test/' } },
          restoreMocks: true,
        },
      },
    ],
  },
})
