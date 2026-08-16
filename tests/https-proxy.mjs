// HTTPS front for the test server.
//
// Mixed-content behaviour (E10) only exists on a real https:// origin, and
// `location.protocol` can't be redefined from a test. So the suite serves the
// same Vite app through a self-signed TLS proxy and browses that origin with
// ignoreHTTPSErrors.

import https from 'node:https'
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const PORT = Number(process.env.HTTPS_PORT ?? 5197)
const TARGET = Number(process.env.FLICKFLIX_TEST_PORT ?? 5199)

const dir = path.join(os.tmpdir(), 'flickflix-test-tls')
fs.mkdirSync(dir, { recursive: true })
const keyPath = path.join(dir, 'key.pem')
const certPath = path.join(dir, 'cert.pem')

if (!fs.existsSync(keyPath) || !fs.existsSync(certPath)) {
  execFileSync('openssl', [
    'req', '-x509', '-newkey', 'rsa:2048', '-nodes',
    '-keyout', keyPath, '-out', certPath,
    '-days', '365', '-subj', '/CN=localhost',
    '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1',
  ])
}

const server = https.createServer(
  { key: fs.readFileSync(keyPath), cert: fs.readFileSync(certPath) },
  (req, res) => {
    const proxied = http.request(
      { host: 'localhost', port: TARGET, path: req.url, method: req.method, headers: req.headers },
      (upstream) => {
        res.writeHead(upstream.statusCode ?? 502, upstream.headers)
        upstream.pipe(res)
      },
    )
    proxied.on('error', () => {
      res.writeHead(502)
      res.end('upstream down')
    })
    req.pipe(proxied)
  },
)

server.listen(PORT, () => console.log(`https test proxy on https://localhost:${PORT} -> ${TARGET}`))
