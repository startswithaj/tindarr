// Minimal Nostr-subset relay bundled into the Docker image — signaling only.
//
// Adapted from tests/relay-server.mjs (the e2e suite's proven relay).
// Trystero's nostr strategy speaks a tiny subset of NIP-01: REQ with a `#x`
// topic filter, EVENT publishes tagged with the same topic. Serving that from
// inside the container gives self-hosters fully private LAN signaling with no
// internet dependency; WebRTC itself is unaffected (real peer connections,
// real data channels), only discovery happens here. nginx proxies the
// websocket path /relay to this process — no extra exposed ports.

import http from 'node:http'
import { WebSocketServer } from 'ws'

const PORT = Number(process.env.RELAY_PORT ?? 5198)

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/plain' })
  res.end('tindarr signaling relay')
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
  })

  ws.on('close', () => subs.delete(ws))
})

server.listen(PORT, () => console.log(`tindarr signaling relay on ws://127.0.0.1:${PORT}`))
