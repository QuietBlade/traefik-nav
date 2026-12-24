import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadBookmarksFile } from './server/bookmarks.ts';
import {
  fetchDockerContainers,
  normalizePort,
  normalizeScheme,
  parseContainersToGroups,
  parseExcludeServices,
  socketExists,
} from './server/docker.ts';
import {
  buildIconResponseHeaders,
  IconCacheService,
  parseSyncIntervalHours,
} from './server/icons.ts';
import { resolveDefaultSearch, resolveSearchEngines } from './server/search.ts';
import type { DashboardPayload, DashboardWarning } from './src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number.parseInt(process.env.PORT ?? '3000', 10) || 3000;
const DOCKER_SOCKET = process.env.DOCKER_SOCKET?.trim() || '/var/run/docker.sock';
const DEFAULT_SCHEME = normalizeScheme(process.env.DEFAULT_SCHEME);
const DEFAULT_PORT = normalizePort(process.env.DEFAULT_PORT);
const EXCLUDE_SERVICES = parseExcludeServices(process.env.EXCLUDE_SERVICE);
const DEFAULT_SEARCH = resolveDefaultSearch(process.env);
const SEARCH_ENGINES = resolveSearchEngines(process.env);
const ICONS_DIR = process.env.ICONS_DIR?.trim() || '/data/icons';
const ICON_SYNC_INTERVAL_HOURS = parseSyncIntervalHours(process.env.ICON_SYNC_INTERVAL_HOURS);
const IS_PRODUCTION = process.env.NODE_ENV === 'production';
const CACHE_TTL_MS = 2000;

const iconService = new IconCacheService({
  iconsDir: ICONS_DIR,
  syncIntervalHours: ICON_SYNC_INTERVAL_HOURS,
});

let cachedPayload: DashboardPayload | null = null;
let cachedAt = 0;
let lastKnownIconSpecs: string[] = [];

function collectIconSpecs(serviceGroups: DashboardPayload['serviceGroups']): string[] {
  const specs = new Set<string>();
  for (const group of serviceGroups) {
    for (const item of group.items) {
      if (item.icon) specs.add(item.icon);
    }
  }
  return Array.from(specs);
}

async function buildDashboardPayload(): Promise<DashboardPayload> {
  const warnings: DashboardWarning[] = [];
  let serviceGroups: DashboardPayload['serviceGroups'] = [];

  if (socketExists(DOCKER_SOCKET)) {
    try {
      const containers = await fetchDockerContainers(DOCKER_SOCKET);
      serviceGroups = parseContainersToGroups(
        containers,
        DEFAULT_SCHEME,
        DEFAULT_PORT,
        EXCLUDE_SERVICES,
      );
    } catch (err) {
      warnings.push({
        source: 'docker',
        message: `无法读取 docker.sock：${err instanceof Error ? err.message : '连接失败'}`,
      });
    }
  }

  const bookmarkResult = await loadBookmarksFile();
  if (bookmarkResult.warning) {
    warnings.push({
      source: 'bookmarks',
      message: bookmarkResult.warning,
    });
  }

  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || process.env.TZ || 'UTC';

  return {
    serviceGroups,
    bookmarkGroups: bookmarkResult.groups,
    warnings,
    updatedAt: new Date().toISOString(),
    timezone,
    defaultScheme: DEFAULT_SCHEME,
    defaultPort: DEFAULT_PORT,
    bookmarksSource: bookmarkResult.sourcePath ? path.basename(bookmarkResult.sourcePath) : null,
    defaultSearch: DEFAULT_SEARCH,
    searchEngines: SEARCH_ENGINES,
  };
}

async function startServer() {
  const app = express();

  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.get('/api/dashboard', async (req, res) => {
    try {
      const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
      const now = Date.now();
      if (!forceRefresh && cachedPayload && now - cachedAt < CACHE_TTL_MS) {
        res.json(cachedPayload);
        return;
      }

      const payload = await buildDashboardPayload();
      cachedPayload = payload;
      cachedAt = now;
      lastKnownIconSpecs = collectIconSpecs(payload.serviceGroups);
      res.setHeader('Cache-Control', 'no-store');
      res.json(payload);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : '加载导航数据失败',
      });
    }
  });

  app.get('/api/icons/:spec', async (req, res) => {
    try {
      const asset = await iconService.resolveIcon(req.params.spec);
      if (!asset) {
        res.setHeader('Cache-Control', 'no-store');
        res.status(404).end();
        return;
      }

      const headers = buildIconResponseHeaders(asset);
      for (const [key, value] of Object.entries(headers)) {
        res.setHeader(key, value);
      }
      res.status(200).send(asset.buffer);
    } catch {
      res.setHeader('Cache-Control', 'no-store');
      res.status(404).end();
    }
  });

  if (!IS_PRODUCTION) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, fs.existsSync(path.resolve(__dirname, '../dist')) ? '../dist' : 'dist');
    app.use(
      express.static(distDir, {
        index: false,
        setHeaders(res, filePath) {
          const base = path.basename(filePath);
          if (base === 'sw.js' || base === 'registerSW.js' || base === 'manifest.webmanifest') {
            res.setHeader('Cache-Control', 'no-cache');
          }
          if (base === 'manifest.webmanifest') {
            res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
          }
        },
      }),
    );
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`TraefikNav listening on http://0.0.0.0:${PORT} (${IS_PRODUCTION ? 'production' : 'development'})`);

    if (iconService.isOutboundEnabled()) {
      // Non-blocking startup sync for explicitly configured homepage.icon entries
      void (async () => {
        try {
          const payload = await buildDashboardPayload();
          cachedPayload = payload;
          cachedAt = Date.now();
          lastKnownIconSpecs = collectIconSpecs(payload.serviceGroups);
          if (lastKnownIconSpecs.length > 0) {
            await iconService.syncIcons(lastKnownIconSpecs);
          }
        } catch {
          // Never block or crash server on startup icon sync errors
        }
      })();

      const intervalMs = iconService.getSyncIntervalMs();
      if (intervalMs > 0) {
        const timer = setInterval(() => {
          void (async () => {
            try {
              const payload = await buildDashboardPayload();
              lastKnownIconSpecs = collectIconSpecs(payload.serviceGroups);
              if (lastKnownIconSpecs.length > 0) {
                await iconService.syncIcons(lastKnownIconSpecs, { resetCooldown: true });
              }
            } catch {
              // Swallow transient errors during periodic sync
            }
          })();
        }, intervalMs);
        timer.unref();
      }
    }
  });
}

startServer().catch((err) => {
  console.error('Failed to start TraefikNav server:', err);
  process.exit(1);
});
