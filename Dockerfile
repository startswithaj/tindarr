# FlickFlix — same static files, served over plain HTTP.
# For users whose Jellyfin has no HTTPS: a plain-HTTP page has no
# mixed-content rule, so http:// servers work when self-hosting this.
#
# The image also bundles a tiny Nostr-subset signaling relay (see
# docker/relay-server.mjs) proxied by nginx at /relay, so LAN sessions need no
# internet at all by default. USE_PUBLIC_RELAY=true additionally announces
# rooms on the public Nostr pool.
#
#   docker build -t flickflix .
#   docker run -p 8080:80 flickflix

FROM node:20-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM nginx:alpine
# node runtime for the bundled signaling relay (nginx stays the PID-1 server;
# the relay is supervised by the entrypoint and its death never takes the app
# down)
RUN apk add --no-cache nodejs
COPY --from=build /app/dist /usr/share/nginx/html
# the relay's single dependency (ws, no transitive deps), reused from the
# build stage's npm ci instead of a second install
COPY --from=build /app/node_modules/ws /opt/relay/node_modules/ws
COPY docker/relay-server.mjs /opt/relay/relay-server.mjs
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY docker/entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh
ENTRYPOINT ["/entrypoint.sh"]
EXPOSE 80
