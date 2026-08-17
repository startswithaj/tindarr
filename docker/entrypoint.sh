#!/bin/sh
# Tindarr container entrypoint: emit runtime config, start the bundled
# signaling relay (supervised), then run nginx in the foreground.
set -eu

# Runtime config the SPA fetches on load (same-origin /tindarr-config.json).
# Default: local relay only — fully private, zero public relay traffic.
# USE_PUBLIC_RELAY=true: local relay PLUS the public Nostr pool, so guests
# using the public (GitHub Pages) app can join the same room.
if [ "${USE_PUBLIC_RELAY:-false}" = "true" ]; then
  relay_mode="local+public"
else
  relay_mode="local"
fi
printf '{"relay":"%s"}\n' "$relay_mode" > /usr/share/nginx/html/tindarr-config.json
echo "tindarr: relay mode ${relay_mode}"

# Relay in a restart loop, independent of nginx: if the relay dies the app is
# still served, and the relay comes back a second later.
(
  while true; do
    node /opt/relay/relay-server.mjs || true
    echo "tindarr: relay exited, restarting in 1s" >&2
    sleep 1
  done
) &

exec nginx -g 'daemon off;'
