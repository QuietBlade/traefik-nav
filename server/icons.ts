import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const DASHBOARD_ICONS_BASE = 'https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons';
const SAFE_SPEC_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/;
const EXPLICIT_EXT_REGEX = /\.(svg|png|webp|ico)$/i;
const LOCAL_PROBE_EXTS = ['svg', 'png', 'webp', 'ico'] as const;
const UPSTREAM_FALLBACK_EXTS = ['svg', 'png'] as const;
const MAX_ICON_BYTES = 512 * 1024;
const UPSTREAM_TIMEOUT_MS = 3500;
const NOT_FOUND_COOLDOWN_MS = 6 * 60 * 60 * 1000;
const CIRCUIT_OPEN_DURATION_MS = 5 * 60 * 1000;
const CIRCUIT_FAILURE_THRESHOLD = 2;

const MIME_TYPES: Record<string, string> = {
  svg: 'image/svg+xml; charset=utf-8',
  png: 'image/png',
  webp: 'image/webp',
  ico: 'image/x-icon',
};

export interface IconAsset {
  buffer: Buffer;
  contentType: string;
  ext: string;
  source: 'local' | 'proxy';
}

export interface IconServiceOptions {
  iconsDir: string;
  syncIntervalHours: number;
  fetchImpl?: typeof fetch;
  nowImpl?: () => number;
}

export function normalizeIconSpec(raw: string | undefined): string | undefined {
  const trimmed = raw?.trim();
  if (!trimmed) return undefined;
  if (!SAFE_SPEC_REGEX.test(trimmed)) return undefined;
  if (trimmed.includes('..')) return undefined;
  return trimmed;
}

export function parseSyncIntervalHours(raw: string | undefined): number {
  const trimmed = raw?.trim();
  if (!trimmed) return 24;
  const parsed = Number.parseFloat(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) return 24;
  return parsed;
}

function getExtLower(filename: string): string {
  const match = EXPLICIT_EXT_REGEX.exec(filename);
  return match ? match[1].toLowerCase() : '';
}

function isAllowedUpstreamExt(ext: string): ext is 'svg' | 'png' | 'webp' {
  return ext === 'svg' || ext === 'png' || ext === 'webp';
}

function resolveInsideDir(baseDir: string, filename: string): string | null {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, filename);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    return null;
  }
  return resolvedTarget;
}

export class IconCacheService {
  private readonly iconsDir: string;
  private readonly syncIntervalHours: number;
  private readonly fetchImpl: typeof fetch;
  private readonly nowImpl: () => number;
  private readonly inFlight = new Map<string, Promise<IconAsset | null>>();
  private readonly notFoundUntil = new Map<string, number>();
  private consecutiveNetworkFailures = 0;
  private circuitOpenUntil = 0;

  constructor(options: IconServiceOptions) {
    this.iconsDir = path.resolve(options.iconsDir);
    this.syncIntervalHours = options.syncIntervalHours;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.nowImpl = options.nowImpl ?? Date.now;
  }

  public isOutboundEnabled(): boolean {
    return this.syncIntervalHours > 0;
  }

  public getSyncIntervalMs(): number {
    return this.syncIntervalHours > 0 ? Math.round(this.syncIntervalHours * 60 * 60 * 1000) : 0;
  }

  public resetCooldowns(): void {
    this.notFoundUntil.clear();
    this.consecutiveNetworkFailures = 0;
    this.circuitOpenUntil = 0;
  }

  private async readLocalFile(filename: string): Promise<IconAsset | null> {
    const ext = getExtLower(filename);
    const contentType = MIME_TYPES[ext];
    if (!contentType) return null;

    const fullPath = resolveInsideDir(this.iconsDir, filename);
    if (!fullPath) return null;

    try {
      const stat = await fs.stat(fullPath);
      if (!stat.isFile() || stat.size <= 0 || stat.size > MAX_ICON_BYTES) {
        return null;
      }
      const buffer = await fs.readFile(fullPath);
      return {
        buffer,
        contentType,
        ext,
        source: 'local',
      };
    } catch {
      return null;
    }
  }

  public async findLocal(spec: string): Promise<IconAsset | null> {
    if (EXPLICIT_EXT_REGEX.test(spec)) {
      return this.readLocalFile(spec);
    }

    for (const ext of LOCAL_PROBE_EXTS) {
      const hit = await this.readLocalFile(`${spec}.${ext}`);
      if (hit) return hit;
    }
    return null;
  }

  private async writeLocalAtomic(filename: string, buffer: Buffer): Promise<void> {
    const targetPath = resolveInsideDir(this.iconsDir, filename);
    if (!targetPath) return;

    try {
      // Never overwrite user-uploaded or already-existing files
      try {
        await fs.access(targetPath);
        return;
      } catch {
        // File does not exist yet; proceed to write
      }

      await fs.mkdir(this.iconsDir, { recursive: true });
      const tmpName = `.tmp-${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
      const tmpPath = path.join(this.iconsDir, tmpName);

      try {
        await fs.writeFile(tmpPath, buffer);
        await fs.rename(tmpPath, targetPath);
      } catch (err) {
        await fs.unlink(tmpPath).catch(() => {});
        throw err;
      }
    } catch {
      // Gracefully ignore read-only mount (EROFS) or permission errors (EACCES)
    }
  }

  private isCircuitOpen(): boolean {
    const now = this.nowImpl();
    if (this.circuitOpenUntil <= 0) return false;
    if (now >= this.circuitOpenUntil) {
      this.circuitOpenUntil = 0;
      this.consecutiveNetworkFailures = 0;
      return false;
    }
    return true;
  }

  private recordNetworkFailure(): void {
    this.consecutiveNetworkFailures += 1;
    if (this.consecutiveNetworkFailures >= CIRCUIT_FAILURE_THRESHOLD) {
      this.circuitOpenUntil = this.nowImpl() + CIRCUIT_OPEN_DURATION_MS;
    }
  }

  private recordNetworkSuccess(): void {
    this.consecutiveNetworkFailures = 0;
    this.circuitOpenUntil = 0;
  }

  private async fetchSingleUpstream(
    ext: 'svg' | 'png' | 'webp',
    slugLower: string,
  ): Promise<{ buffer: Buffer; status: 'ok' } | { status: 'not_found' } | { status: 'network_error' }> {
    const url = `${DASHBOARD_ICONS_BASE}/${ext}/${encodeURIComponent(slugLower)}.${ext}`;

    try {
      const response = await this.fetchImpl(url, {
        method: 'GET',
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
        headers: {
          Accept: MIME_TYPES[ext],
        },
      });

      if (response.status === 404) {
        this.recordNetworkSuccess();
        return { status: 'not_found' };
      }

      if (!response.ok) {
        this.recordNetworkFailure();
        return { status: 'network_error' };
      }

      const contentLength = Number.parseInt(response.headers.get('content-length') ?? '0', 10);
      if (Number.isFinite(contentLength) && contentLength > MAX_ICON_BYTES) {
        this.recordNetworkSuccess();
        return { status: 'not_found' };
      }

      const arrayBuffer = await response.arrayBuffer();
      if (arrayBuffer.byteLength === 0 || arrayBuffer.byteLength > MAX_ICON_BYTES) {
        this.recordNetworkSuccess();
        return { status: 'not_found' };
      }

      const buffer = Buffer.from(arrayBuffer);
      const rawType = (response.headers.get('content-type') ?? '').toLowerCase();
      if (rawType.includes('text/html')) {
        this.recordNetworkSuccess();
        return { status: 'not_found' };
      }

      this.recordNetworkSuccess();
      return { buffer, status: 'ok' };
    } catch {
      this.recordNetworkFailure();
      return { status: 'network_error' };
    }
  }

  private async proxyAndCache(spec: string): Promise<IconAsset | null> {
    if (!this.isOutboundEnabled() || this.isCircuitOpen()) {
      return null;
    }

    const cooldownUntil = this.notFoundUntil.get(spec) ?? 0;
    if (cooldownUntil > this.nowImpl()) {
      return null;
    }

    const hasExplicitExt = EXPLICIT_EXT_REGEX.test(spec);
    if (hasExplicitExt) {
      const ext = getExtLower(spec);
      if (!isAllowedUpstreamExt(ext)) {
        return null;
      }
      const baseSlug = spec.slice(0, -(ext.length + 1)).toLowerCase();
      if (!baseSlug) return null;

      const fetched = await this.fetchSingleUpstream(ext, baseSlug);
      if (fetched.status === 'ok') {
        void this.writeLocalAtomic(spec, fetched.buffer);
        return {
          buffer: fetched.buffer,
          contentType: MIME_TYPES[ext],
          ext,
          source: 'proxy',
        };
      }

      if (fetched.status === 'not_found') {
        this.notFoundUntil.set(spec, this.nowImpl() + NOT_FOUND_COOLDOWN_MS);
      }
      return null;
    }

    const slugLower = spec.toLowerCase();
    let sawNetworkError = false;
    for (const ext of UPSTREAM_FALLBACK_EXTS) {
      if (this.isCircuitOpen()) {
        sawNetworkError = true;
        break;
      }
      const fetched = await this.fetchSingleUpstream(ext, slugLower);
      if (fetched.status === 'ok') {
        void this.writeLocalAtomic(`${spec}.${ext}`, fetched.buffer);
        return {
          buffer: fetched.buffer,
          contentType: MIME_TYPES[ext],
          ext,
          source: 'proxy',
        };
      }
      if (fetched.status === 'network_error') {
        sawNetworkError = true;
        break;
      }
    }

    if (!sawNetworkError) {
      this.notFoundUntil.set(spec, this.nowImpl() + NOT_FOUND_COOLDOWN_MS);
    }
    return null;
  }

  public async resolveIcon(rawSpec: string): Promise<IconAsset | null> {
    const spec = normalizeIconSpec(rawSpec);
    if (!spec) return null;

    // 1. Always prefer local files (user uploads or cached icons)
    const localHit = await this.findLocal(spec);
    if (localHit) return localHit;

    // 2. If outbound proxy is disabled or circuit is open, fail immediately
    if (!this.isOutboundEnabled() || this.isCircuitOpen()) {
      return null;
    }

    // 3. Single-flight deduplication for concurrent misses
    const pending = this.inFlight.get(spec);
    if (pending) return pending;

    const promise = this.proxyAndCache(spec).finally(() => {
      this.inFlight.delete(spec);
    });
    this.inFlight.set(spec, promise);
    return promise;
  }

  public async syncIcons(rawSpecs: Iterable<string>, options: { resetCooldown?: boolean } = {}): Promise<void> {
    if (!this.isOutboundEnabled()) return;
    if (options.resetCooldown) {
      this.resetCooldowns();
    }

    const uniqueSpecs = new Set<string>();
    for (const raw of rawSpecs) {
      const normalized = normalizeIconSpec(raw);
      if (normalized) uniqueSpecs.add(normalized);
    }

    for (const spec of uniqueSpecs) {
      if (this.isCircuitOpen()) {
        break;
      }
      const localHit = await this.findLocal(spec);
      if (localHit) continue;
      await this.resolveIcon(spec);
    }
  }
}

export function buildIconResponseHeaders(asset: IconAsset): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': asset.contentType,
    'Cache-Control': 'public, max-age=86400',
    'X-Content-Type-Options': 'nosniff',
  };
  if (asset.ext === 'svg') {
    headers['Content-Security-Policy'] = "sandbox; default-src 'none'; style-src 'unsafe-inline'";
  }
  return headers;
}
