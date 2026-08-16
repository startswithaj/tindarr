# FlickFlix — same static files, served over plain HTTP.
# For users whose Jellyfin has no HTTPS: a plain-HTTP page has no
# mixed-content rule, so http:// servers work when self-hosting this.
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
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
