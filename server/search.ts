import type { SearchEngineConfig, SearchEngineId } from '../src/types.ts';

const DEFAULT_SEARCH_TEMPLATES: Record<SearchEngineId, { label: string; urlTemplate: string }> = {
  google: {
    label: 'Google',
    urlTemplate: 'https://www.google.com/search?q={query}',
  },
  bing: {
    label: 'Bing',
    urlTemplate: 'https://www.bing.com/search?q={query}',
  },
  baidu: {
    label: 'Baidu',
    urlTemplate: 'https://www.baidu.com/s?wd={query}',
  },
};

const VALID_ENGINE_IDS: SearchEngineId[] = ['google', 'bing', 'baidu'];

export function sanitizeSearchTemplate(raw: string | undefined, fallback: string): string {
  const trimmed = raw?.trim();
  if (!trimmed || !trimmed.includes('{query}')) {
    return fallback;
  }

  try {
    const sampleUrl = new URL(trimmed.replaceAll('{query}', 'test'));
    if (sampleUrl.protocol !== 'https:' && sampleUrl.protocol !== 'http:') {
      return fallback;
    }
    return trimmed;
  } catch {
    return fallback;
  }
}

export function resolveDefaultSearch(env: NodeJS.ProcessEnv = process.env): SearchEngineId {
  const raw = env.DEFAULT_SEARCH?.trim().toLowerCase();
  if (raw && VALID_ENGINE_IDS.includes(raw as SearchEngineId)) {
    return raw as SearchEngineId;
  }
  return 'google';
}

export function resolveSearchEngines(env: NodeJS.ProcessEnv = process.env): SearchEngineConfig[] {
  return [
    {
      id: 'google',
      label: DEFAULT_SEARCH_TEMPLATES.google.label,
      urlTemplate: sanitizeSearchTemplate(
        env.GOOGLE_SEARCH,
        DEFAULT_SEARCH_TEMPLATES.google.urlTemplate,
      ),
    },
    {
      id: 'bing',
      label: DEFAULT_SEARCH_TEMPLATES.bing.label,
      urlTemplate: sanitizeSearchTemplate(
        env.BING_SEARCH,
        DEFAULT_SEARCH_TEMPLATES.bing.urlTemplate,
      ),
    },
    {
      id: 'baidu',
      label: DEFAULT_SEARCH_TEMPLATES.baidu.label,
      urlTemplate: sanitizeSearchTemplate(
        env.BAIDU_SEARCH,
        DEFAULT_SEARCH_TEMPLATES.baidu.urlTemplate,
      ),
    },
  ];
}
