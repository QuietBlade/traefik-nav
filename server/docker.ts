import http from 'node:http';
import fs from 'node:fs';
import { normalizeIconSpec } from './icons.ts';
import type { NavGroup, ServiceItem } from '../src/types.ts';

interface DockerContainerSummary {
  Id: string;
  Names?: string[];
  State?: string;
  Labels?: Record<string, string>;
}

const ROUTER_RULE_REGEX = /^traefik\.http\.routers\.([^.]+)\.rule$/;
const HOST_CLAUSE_REGEX = /Host\(([^)]+)\)/gi;
const PATH_CLAUSE_REGEX = /Path(?:Prefix)?\(([^)]+)\)/gi;
const HOST_VALUE_REGEX = /[`"']([^`"']+)[`"']/g;
const GROUP_ORDER_REGEX = /^(\d+)\.(.*)$/;
const DEFAULT_GROUP = 'traefik';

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
  pathSuffix = '',
): { displayHost: string; href: string } {
  const hasExplicitPort = /:\d+$/.test(host);
  const isStandardPort =
    (scheme === 'https' && defaultPort === '443') || (scheme === 'http' && defaultPort === '80');
  const hostWithPort =
    !hasExplicitPort && defaultPort && !isStandardPort ? `${host}:${defaultPort}` : host;
  const displayHost = `${hostWithPort}${pathSuffix}`;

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

export function extractPathFromRule(rule: string): string {
  PATH_CLAUSE_REGEX.lastIndex = 0;

  let clauseMatch: RegExpExecArray | null;
  while ((clauseMatch = PATH_CLAUSE_REGEX.exec(rule)) !== null) {
    const inside = clauseMatch[1];
    HOST_VALUE_REGEX.lastIndex = 0;
    let valueMatch: RegExpExecArray | null;
    while ((valueMatch = HOST_VALUE_REGEX.exec(inside)) !== null) {
      const candidate = valueMatch[1].trim();
      if (!candidate.startsWith('/') || /[\s\\?#]/.test(candidate)) continue;
      if (candidate === '/') return '';
      return candidate.length > 1 && candidate.endsWith('/')
        ? candidate.slice(0, -1)
        : candidate;
    }
  }

  return '';
}

export function parseCustomHref(
  raw: string | undefined,
): { displayHost: string; href: string } | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    const pathPart = parsed.pathname && parsed.pathname !== '/' ? parsed.pathname : '';
    return {
      displayHost: `${parsed.host}${pathPart}${parsed.search}`,
      href: parsed.toString(),
    };
  } catch {
    return null;
  }
}

export interface ParsedGroup {
  name: string;
  order: number | null;
  isDefault: boolean;
}

export function parseGroupLabel(raw: string | undefined): ParsedGroup {
  const trimmed = raw?.trim();
  if (!trimmed) {
    return { name: DEFAULT_GROUP, order: null, isDefault: true };
  }

  const orderMatch = GROUP_ORDER_REGEX.exec(trimmed);
  if (orderMatch) {
    const order = Number.parseInt(orderMatch[1], 10);
    const rest = orderMatch[2].trim();
    if (!rest || rest === DEFAULT_GROUP) {
      return { name: DEFAULT_GROUP, order: null, isDefault: true };
    }
    return { name: rest, order, isDefault: false };
  }

  if (trimmed === DEFAULT_GROUP) {
    return { name: DEFAULT_GROUP, order: null, isDefault: true };
  }

  return { name: trimmed, order: null, isDefault: false };
}

function compareGroupNames(a: string, b: string): number {
  return a.localeCompare(b, 'zh-CN', { numeric: true, sensitivity: 'base' });
}

interface SortableServiceItem {
  item: ServiceItem;
  baseHost: string;
  hasPath: boolean;
}

interface GroupBucket {
  name: string;
  order: number | null;
  isDefault: boolean;
  entries: SortableServiceItem[];
}

export function parseContainersToGroups(
  containers: DockerContainerSummary[],
  scheme: 'http' | 'https',
  defaultPort: string | null = null,
  excludeServices: Set<string> = new Set(),
): NavGroup<ServiceItem>[] {
  const seenKeys = new Set<string>();
  const groupMap = new Map<string, GroupBucket>();

  for (const container of containers) {
    const labels = container.Labels;
    if (!labels || typeof labels !== 'object') continue;

    if (labels['traefik.enable']?.trim().toLowerCase() === 'false') {
      continue;
    }

    if (Object.prototype.hasOwnProperty.call(labels, 'homepage.ignore')) {
      continue;
    }

    const parsedGroup = parseGroupLabel(labels['homepage.group']);
    const customName = labels['homepage.name']?.trim() || undefined;
    const customDescription = labels['homepage.description']?.trim() || undefined;
    const customIcon = normalizeIconSpec(labels['homepage.icon']);
    const customAddress = parseCustomHref(labels['homepage.href']);

    const sortedLabelKeys = Object.keys(labels).sort((a, b) => a.localeCompare(b));
    for (const key of sortedLabelKeys) {
      const ruleMatch = ROUTER_RULE_REGEX.exec(key);
      if (!ruleMatch) continue;

      const routerName = ruleMatch[1].trim();
      const ruleValue = labels[key];
      if (!routerName || !ruleValue) continue;
      if (excludeServices.has(routerName.toLowerCase())) continue;

      const hosts = extractHostsFromRule(ruleValue);
      const pathSuffix = extractPathFromRule(ruleValue);
      const hasPath = pathSuffix.length > 0;

      for (const host of hosts) {
        const dedupeKey = `${routerName.toLowerCase()}:${host}:${pathSuffix}`;
        if (seenKeys.has(dedupeKey)) continue;
        seenKeys.add(dedupeKey);

        const { displayHost, href } =
          customAddress ?? buildServiceAddress(host, scheme, defaultPort, pathSuffix);

        const item: ServiceItem = {
          id: `docker:${routerName}:${host}${pathSuffix}`,
          name: customName ?? routerName,
          host: displayHost,
          href,
          ...(customDescription ? { description: customDescription } : {}),
          ...(customIcon ? { icon: customIcon } : {}),
          group: parsedGroup.name,
          source: 'docker',
        };

        const entry: SortableServiceItem = { item, baseHost: host, hasPath };
        const existing = groupMap.get(parsedGroup.name);
        if (existing) {
          existing.entries.push(entry);
          if (!existing.isDefault && parsedGroup.order !== null) {
            existing.order =
              existing.order === null ? parsedGroup.order : Math.min(existing.order, parsedGroup.order);
          }
        } else {
          groupMap.set(parsedGroup.name, {
            name: parsedGroup.name,
            order: parsedGroup.isDefault ? null : parsedGroup.order,
            isDefault: parsedGroup.isDefault,
            entries: [entry],
          });
        }
      }
    }
  }

  const sortedBuckets = Array.from(groupMap.values()).sort((a, b) => {
    if (a.isDefault !== b.isDefault) return a.isDefault ? 1 : -1;
    const aHasOrder = a.order !== null;
    const bHasOrder = b.order !== null;
    if (aHasOrder !== bHasOrder) return aHasOrder ? -1 : 1;
    if (a.order !== null && b.order !== null && a.order !== b.order) {
      return a.order - b.order;
    }
    return compareGroupNames(a.name, b.name);
  });

  const groups: NavGroup<ServiceItem>[] = sortedBuckets.map((bucket) => {
    const entries = bucket.entries;
    const hostPrimaryName = new Map<string, string>();
    for (const entry of entries) {
      const current = hostPrimaryName.get(entry.baseHost);
      const candidate = entry.item.name.toLowerCase();
      if (!current || candidate.localeCompare(current) < 0) {
        hostPrimaryName.set(entry.baseHost, candidate);
      }
    }

    const sortedItems = entries
      .sort((a, b) => {
        const primaryA = hostPrimaryName.get(a.baseHost) ?? a.item.name.toLowerCase();
        const primaryB = hostPrimaryName.get(b.baseHost) ?? b.item.name.toLowerCase();
        if (primaryA !== primaryB) return primaryA.localeCompare(primaryB);
        if (a.baseHost !== b.baseHost) return a.baseHost.localeCompare(b.baseHost);
        if (a.hasPath !== b.hasPath) return a.hasPath ? 1 : -1;
        return a.item.name.localeCompare(b.item.name) || a.item.host.localeCompare(b.item.host);
      })
      .map((entry) => entry.item);

    return {
      name: bucket.name,
      items: sortedItems,
    };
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
