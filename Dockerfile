FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm install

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

COPY package.json package-lock.json* ./
RUN npm install --omit=dev && npm cache clean --force

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/dist-server ./dist-server

EXPOSE 3000
CMD ["node", "dist-server/server.js"]
