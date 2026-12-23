import http from 'node:http';
import fs from 'node:fs';
import type { NavGroup, ServiceItem } from '../src/types.ts';

interface DockerContainerSummary {
  Id: string;
  Names?: string[];
  State?: string;
  Labels?: Record<string, string>;
}

const ROUTER_RULE_REGEX = /^traefik\.http\.routers\.([^.]+)\.rule$/;
const HOST_CLAUSE_REGEX = /Host\(([^)]+)\)/gi;
const HOST_VALUE_REGEX = /[`"']([^`"']+)[`"']/g;
const FALLBACK_GROUP = '其他服务';

export function normalizeScheme(value: string | undefined): 'http' | 'https' {
  return value?.trim().toLowerCase() === 'http' ? 'http' : 'https';
}

export function normalizePort(value: string | undefined): string | null {
  const trimmed = value?.trim();
  if (!trimmed || !/^\d+$/.test(trimmed)) return null;
  const num = Number.parseInt(trimmed, 10);
  if (num < 1 || num > 65535) return null;
  return String(num);
}

export function parseExcludeServices(value: string | undefined): Set<string> {
  const result = new Set<string>();
  if (!value) return result;
  for (const part of value.split(',')) {
    const trimmed = part.trim().toLowerCase();
    if (trimmed) {
      result.add(trimmed);
    }
  }
  return result;
}

export function buildServiceAddress(
  host: string,
  scheme: 'http' | 'https',
  defaultPort: string | null,
): { displayHost: string; href: string } {
  const hasExplicitPort = /:\d+$/.test(host);
  const isStandardPort =
    (scheme === 'https' && defaultPort === '443') || (scheme === 'http' && defaultPort === '80');
  const displayHost =
    !hasExplicitPort && defaultPort && !isStandardPort ? `${host}:${defaultPort}` : host;

  return {
    displayHost,
    href: `${scheme}://${displayHost}`,
  };
}

function isValidHost(host: string): boolean {
  const trimmed = host.trim();
  if (!trimmed || trimmed.length > 253) return false;
  if (/[\s/\\?#]/.test(trimmed)) return false;
  return /^[a-zA-Z0-9._-]+(:\d{1,5})?$/.test(trimmed);
}

export function extractHostsFromRule(rule: string): string[] {
  const hosts: string[] = [];
  HOST_CLAUSE_REGEX.lastIndex = 0;

  let clauseMatch: RegExpExecArray | null;
  while ((clauseMatch = HOST_CLAUSE_REGEX.exec(rule)) !== null) {
    const inside = clauseMatch[1];
    HOST_VALUE_REGEX.lastIndex = 0;
    let valueMatch: RegExpExecArray | null;
    while ((valueMatch = HOST_VALUE_REGEX.exec(inside)) !== null) {
      const candidate = valueMatch[1].trim().toLowerCase();
      if (isValidHost(candidate) && !hosts.includes(candidate)) {
        hosts.push(candidate);
      }
    }
  }

  return hosts;
}

function resolveGroup(labels: Record<string, string>): string {
  const candidates = [
    labels['traefiknav.group'],
    labels['homepage.group'],
    labels['com.docker.compose.project'],
  ];

  for (const raw of candidates) {
    const trimmed = raw?.trim();
    if (trimmed) return trimmed;
  }
  return FALLBACK_GROUP;
}

export function parseContainersToGroups(
  containers: DockerContainerSummary[],
  scheme: 'http' | 'https',
  defaultPort: string | null = null,
  excludeServices: Set<string> = new Set(),
): NavGroup<ServiceItem>[] {
  const seenHosts = new Set<string>();
  const groupMap = new Map<string, ServiceItem[]>();

  for (const container of containers) {
    const labels = container.Labels;
    if (!labels || typeof labels !== 'object') continue;

    if (labels['traefik.enable']?.trim().toLowerCase() === 'false') {
      continue;
    }

    const group = resolveGroup(labels);

    const sortedLabelKeys = Object.keys(labels).sort((a, b) => a.localeCompare(b));
    for (const key of sortedLabelKeys) {
      const ruleMatch = ROUTER_RULE_REGEX.exec(key);
      if (!ruleMatch) continue;

      const routerName = ruleMatch[1].trim();
      const ruleValue = labels[key];
      if (!routerName || !ruleValue) continue;
      if (excludeServices.has(routerName.toLowerCase())) continue;

      const hosts = extractHostsFromRule(ruleValue);
      for (const host of hosts) {
        if (seenHosts.has(host)) continue;
        seenHosts.add(host);

        const { displayHost, href } = buildServiceAddress(host, scheme, defaultPort);

        const item: ServiceItem = {
          id: `docker:${routerName}:${displayHost}`,
          name: routerName,
          host: displayHost,
          href,
          group,
          source: 'docker',
        };

        const existing = groupMap.get(group);
        if (existing) {
          existing.push(item);
        } else {
          groupMap.set(group, [item]);
        }
      }
    }
  }

  const groups: NavGroup<ServiceItem>[] = Array.from(groupMap.entries()).map(([name, items]) => ({
    name,
    items: items.sort((a, b) => a.name.localeCompare(b.name) || a.host.localeCompare(b.host)),
  }));

  groups.sort((a, b) => {
    if (a.name === FALLBACK_GROUP) return 1;
    if (b.name === FALLBACK_GROUP) return -1;
    return a.name.localeCompare(b.name);
  });

  return groups;
}

export function socketExists(socketPath: string): boolean {
  try {
    return fs.existsSync(socketPath);
  } catch {
    return false;
  }
}

export function fetchDockerContainers(socketPath: string): Promise<DockerContainerSummary[]> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        socketPath,
        path: '/containers/json',
        method: 'GET',
        timeout: 3000,
      },
      (res) => {
        let raw = '';
        res.setEncoding('utf8');

        res.on('data', (chunk) => {
          raw += chunk;
          if (raw.length > 10 * 1024 * 1024) {
            req.destroy(new Error('Docker API 响应超出大小限制'));
          }
        });

        res.on('end', () => {
          if (res.statusCode !== 200) {
            reject(new Error(`Docker API 返回状态码 ${res.statusCode ?? 'unknown'}`));
            return;
          }
          try {
            const parsed = JSON.parse(raw);
            if (!Array.isArray(parsed)) {
              reject(new Error('Docker API 返回数据格式无效'));
              return;
            }
            resolve(parsed as DockerContainerSummary[]);
          } catch (err) {
            reject(err instanceof Error ? err : new Error('解析 Docker 容器列表失败'));
          }
        });
      },
    );

    req.on('timeout', () => {
      req.destroy(new Error('读取 docker.sock 超时'));
    });

    req.on('error', (err) => {
      reject(err);
    });

    req.end();
  });
}
