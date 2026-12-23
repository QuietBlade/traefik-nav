import fs from 'node:fs/promises';
import path from 'node:path';
import { parse as parseYaml } from 'yaml';
import type { BookmarkItem, NavGroup } from '../src/types.ts';

export interface BookmarkLoadResult {
  groups: NavGroup<BookmarkItem>[];
  sourcePath: string | null;
  warning: string | null;
  foundFile: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sanitizeHref(raw: unknown): { href: string; hostname: string } | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return {
      href: parsed.toString(),
      hostname: parsed.hostname,
    };
  } catch {
    return null;
  }
}

function extractBookmarkProps(rawValue: unknown): {
  abbr?: string;
  href?: unknown;
  description?: string;
} {
  const result: { abbr?: string; href?: unknown; description?: string } = {};

  // Standard Homepage format: array of single-key objects
  //   - abbr: GH
  //   - href: https://github.com/
  //   - description: Code hosting
  if (Array.isArray(rawValue)) {
    for (const entry of rawValue) {
      if (!isRecord(entry)) continue;
      if ('abbr' in entry && typeof entry.abbr === 'string') {
        result.abbr = entry.abbr.trim();
      }
      if ('href' in entry) {
        result.href = entry.href;
      }
      if ('description' in entry && typeof entry.description === 'string') {
        result.description = entry.description.trim();
      }
    }
    return result;
  }

  // Tolerated flattened object format: { abbr, href, description }
  if (isRecord(rawValue)) {
    if (typeof rawValue.abbr === 'string') {
      result.abbr = rawValue.abbr.trim();
    }
    if ('href' in rawValue) {
      result.href = rawValue.href;
    }
    if (typeof rawValue.description === 'string') {
      result.description = rawValue.description.trim();
    }
  }

  return result;
}

export function parseHomepageBookmarksYaml(content: string): NavGroup<BookmarkItem>[] {
  const doc = parseYaml(content);
  if (doc == null) return [];
  if (!Array.isArray(doc)) {
    throw new Error('bookmarks.yml 顶层必须是分组数组');
  }

  const groups: NavGroup<BookmarkItem>[] = [];

  for (const groupEntry of doc) {
    if (!isRecord(groupEntry)) continue;
    const groupKeys = Object.keys(groupEntry);
    for (const groupNameRaw of groupKeys) {
      const groupName = groupNameRaw.trim();
      const rawItems = groupEntry[groupNameRaw];
      if (!groupName || !Array.isArray(rawItems)) continue;

      const items: BookmarkItem[] = [];
      let index = 0;

      for (const itemEntry of rawItems) {
        if (!isRecord(itemEntry)) continue;
        for (const bookmarkNameRaw of Object.keys(itemEntry)) {
          const bookmarkName = bookmarkNameRaw.trim();
          if (!bookmarkName) continue;

          const props = extractBookmarkProps(itemEntry[bookmarkNameRaw]);
          const validUrl = sanitizeHref(props.href);
          if (!validUrl) continue;

          const description = props.description || validUrl.hostname;
          const abbr = props.abbr ? props.abbr.slice(0, 4) : undefined;

          items.push({
            id: `bookmark:${groupName}:${bookmarkName}:${index}`,
            name: bookmarkName,
            ...(abbr ? { abbr } : {}),
            href: validUrl.href,
            description,
            group: groupName,
            source: 'bookmark',
          });
          index += 1;
        }
      }

      if (items.length > 0) {
        groups.push({ name: groupName, items });
      }
    }
  }

  return groups;
}

export const FIXED_BOOKMARKS_PATH = '/data/bookmarks.yml';

export async function loadBookmarksFile(): Promise<BookmarkLoadResult> {
  try {
    const content = await fs.readFile(FIXED_BOOKMARKS_PATH, 'utf8');
    const groups = parseHomepageBookmarksYaml(content);
    return {
      groups,
      sourcePath: FIXED_BOOKMARKS_PATH,
      warning: null,
      foundFile: true,
    };
  } catch (err) {
    const nodeErr = err as NodeJS.ErrnoException;
    if (nodeErr?.code === 'ENOENT') {
      return {
        groups: [],
        sourcePath: null,
        warning: null,
        foundFile: false,
      };
    }
    return {
      groups: [],
      sourcePath: FIXED_BOOKMARKS_PATH,
      warning: `解析 ${path.basename(FIXED_BOOKMARKS_PATH)} 失败：${err instanceof Error ? err.message : '格式错误'}`,
      foundFile: true,
    };
  }
}
