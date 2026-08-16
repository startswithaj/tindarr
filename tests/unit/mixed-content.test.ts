/**
 * The mixed-content guard reads `location.protocol`, which jsdom refuses to
 * let a test redefine. So this file gets its own jsdom instance, served from
 * an https origin, where the rule actually applies.
 *
 */
import { describe, it, expect } from 'vitest'
import { isMixedContentBlocked, normalizeServerUrl } from '../../src/lib/jellyfin'

describe('isMixedContentBlocked on an https page', () => {
  it('blocks http servers', () => {
    expect(location.protocol).toBe('https:')
    expect(isMixedContentBlocked('http://box.lan:8096')).toBe(true)
    expect(isMixedContentBlocked('  http://box.lan  ')).toBe(true)
    expect(isMixedContentBlocked('HTTP://BOX.LAN')).toBe(true)
  })

  it('allows https servers', () => {
    expect(isMixedContentBlocked('https://box.lan:8096')).toBe(false)
    expect(isMixedContentBlocked('')).toBe(false)
  })

  it('catches a bare hostname only after normalisation makes it https', () => {
    // typing "box.lan" is not a mixed-content problem — it becomes https://
    expect(isMixedContentBlocked(normalizeServerUrl('box.lan:8096'))).toBe(false)
  })
})
