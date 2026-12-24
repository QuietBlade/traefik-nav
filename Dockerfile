FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm install --legacy-peer-deps --no-audit --no-fund

COPY . .
RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app

RUN apk add --no-cache tzdata

ENV NODE_ENV=production
ENV TZ=UTC
ENV PORT=3000
ENV DOCKER_SOCKET=/var/run/docker.sock
ENV DEFAULT_SCHEME=https
ENV DEFAULT_PORT=""
ENV EXCLUDE_SERVICE=""
ENV DEFAULT_SEARCH=google
ENV GOOGLE_SEARCH="https://www.google.com/search?q={query}"
ENV BING_SEARCH="https://www.bing.com/search?q={query}"
ENV BAIDU_SEARCH="https://www.baidu.com/s?wd={query}"
ENV ICONS_DIR=/data/icons
ENV ICON_SYNC_INTERVAL_HOURS=24

RUN mkdir -p /data/icons

COPY package.json ./
RUN node -e "const fs=require('fs'),p=JSON.parse(fs.readFileSync('package.json','utf8'));fs.writeFileSync('package.json',JSON.stringify({name:p.name,version:p.version,type:'module',dependencies:{dotenv:p.dependencies.dotenv,express:p.dependencies.express,yaml:p.dependencies.yaml}},null,2))" \
  && npm install --omit=dev --no-audit --no-fund \
  && npm cache clean --force

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/dist-server ./dist-server

EXPOSE 3000
CMD ["node", "dist-server/server.js"]
