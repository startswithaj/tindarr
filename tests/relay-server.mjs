// Minimal Nostr relay for tests — signaling only.
//
// Trystero's nostr strategy speaks a tiny subset of NIP-01: REQ with a `#x`
// topic filter, EVENT publishes tagged with the same topic. Serving that
// locally makes e2e runs deterministic and offline; WebRTC itself is still
// real (real peer connections, real data channels), only discovery is local.
// Public relays stay the default for the app in production.

import http from 'node:http'
import { WebSocketServer } from 'ws'

const PORT = Number(process.env.RELAY_PORT ?? 5198)
// Slow-signaling simulation. Public Nostr relays on a real network take
// seconds (sometimes tens of seconds) to pair two peers; loopback takes
// milliseconds. Tests flip this on to exercise the slow path.
let delayMs = Number(process.env.RELAY_DELAY_MS ?? 0)

const server = http.createServer((req, res) => {
  // GET /delay/<ms> lets a test slow signaling down mid-run.
  const m = req.url?.match(/^\/delay\/(\d+)$/)
  if (m) delayMs = Number(m[1])
  res.writeHead(200, { 'content-type': 'text/plain' })
  res.end(`flickflix test relay (delay ${delayMs}ms)`)
})

const wss = new WebSocketServer({ server })

/** ws -> Map<subId, Set<topic>> */
const subs = new Map()

wss.on('connection', (ws) => {
  subs.set(ws, new Map())

  ws.on('message', (raw) => {
    let msg
    try {
      msg = JSON.parse(raw.toString())
    } catch {
      return
    }
    const [type] = msg

    if (type === 'REQ') {
      const [, subId, filter] = msg
      subs.get(ws)?.set(subId, new Set(filter?.['#x'] ?? []))
      ws.send(JSON.stringify(['EOSE', subId]))
      return
    }
    if (type === 'CLOSE') {
      subs.get(ws)?.delete(msg[1])
      return
    }
    if (type === 'EVENT') {
      const ev = msg[1]
      const topic = ev?.tags?.find((t) => t[0] === 'x')?.[1]
      ws.send(JSON.stringify(['OK', ev?.id, true, '']))
      if (!topic) return
      const deliver = () => {
        for (const [client, clientSubs] of subs) {
          if (client.readyState !== client.OPEN) continue
          for (const [subId, topics] of clientSubs) {
            if (topics.has(topic)) {
              client.send(JSON.stringify(['EVENT', subId, ev]))
              break
            }
          }
        }
      }
      if (delayMs > 0) setTimeout(deliver, delayMs)
      else deliver()
    }
  })

  ws.on('close', () => subs.delete(ws))
})

server.listen(PORT, () => console.log(`test nostr relay on ws://localhost:${PORT}`))
