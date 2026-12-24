import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, Search, X } from 'lucide-react';
import { EmptySetupState } from './components/EmptySetupState.tsx';
import { NavCard } from './components/NavCard.tsx';
import { PWAInstallButton } from './components/PWAInstallButton.tsx';
import { SkeletonGrid } from './components/SkeletonGrid.tsx';
import { ThemeSwitch } from './components/ThemeSwitch.tsx';
import { useOnlineStatus } from './hooks/useOnlineStatus.ts';
import type {
  BookmarkItem,
  DashboardPayload,
  NavGroup,
  NavItem,
  SearchEngineConfig,
  SearchEngineId,
  ServiceItem,
} from './types.ts';

type SourceFilter = 'all' | 'docker' | 'bookmark';

interface UnifiedGroup {
  key: string;
  name: string;
  kind: 'docker' | 'bookmark';
  items: NavItem[];
}

const AUTO_REFRESH_INTERVAL_MS = 5000;
const THEME_STORAGE_KEY = 'theme';

function getInitialIsDark(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'dark') return true;
    if (saved === 'light') return false;
  } catch {
    // Ignore storage access errors
  }
  return typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-color-scheme: dark)').matches
    : true;
}

const FALLBACK_SEARCH_ENGINES: SearchEngineConfig[] = [
  { id: 'google', label: 'Google', urlTemplate: 'https://www.google.com/search?q={query}' },
  { id: 'bing', label: 'Bing', urlTemplate: 'https://www.bing.com/search?q={query}' },
  { id: 'baidu', label: 'Baidu', urlTemplate: 'https://www.baidu.com/s?wd={query}' },
];

function buildSearchUrl(template: string, rawQuery: string): string | null {
  const trimmed = rawQuery.trim();
  if (!trimmed || !template.includes('{query}')) return null;

  try {
    const urlStr = template.replaceAll('{query}', encodeURIComponent(trimmed));
    const parsed = new URL(urlStr);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function matchesQuery(item: NavItem, groupName: string, lowerQuery: string): boolean {
  if (!lowerQuery) return true;
  if (item.name.toLowerCase().includes(lowerQuery)) return true;
  if (groupName.toLowerCase().includes(lowerQuery)) return true;
  if (item.source === 'docker') {
    return (
      item.host.toLowerCase().includes(lowerQuery) ||
      (item.description ? item.description.toLowerCase().includes(lowerQuery) : false)
    );
  }
  return (
    item.description.toLowerCase().includes(lowerQuery) ||
    (item.abbr ? item.abbr.toLowerCase().includes(lowerQuery) : false) ||
    item.href.toLowerCase().includes(lowerQuery)
  );
}

function filterGroups<T extends NavItem>(
  groups: NavGroup<T>[],
  lowerQuery: string,
  kind: 'docker' | 'bookmark',
): UnifiedGroup[] {
  const result: UnifiedGroup[] = [];
  for (const group of groups) {
    const matchedItems = group.items.filter((item) => matchesQuery(item, group.name, lowerQuery));
    if (matchedItems.length > 0) {
      result.push({
        key: `${kind}:${group.name}`,
        name: group.name,
        kind,
        items: matchedItems,
      });
    }
  }
  return result;
}

function formatDateTime(timestampMs: number, timeZone: string): string {
  const date = new Date(timestampMs);
  if (Number.isNaN(date.getTime())) return '';

  const buildParts = (tz?: string) => {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      ...(tz ? { timeZone: tz } : {}),
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
    const parts = formatter.formatToParts(date);
    const get = (type: Intl.DateTimeFormatPartTypes) =>
      parts.find((part) => part.type === type)?.value ?? '00';
    const hour = get('hour') === '24' ? '00' : get('hour');
    return `${get('year')}-${get('month')}-${get('day')} ${hour}:${get('minute')}:${get('second')}`;
  };

  try {
    return buildParts(timeZone);
  } catch {
    return buildParts();
  }
}

function openNavItemById(id: string): void {
  const escapedId =
    typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(id) : id;
  const anchor = document.querySelector<HTMLAnchorElement>(`a[data-nav-item-id="${escapedId}"]`);
  anchor?.click();
}

export default function App() {
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<SourceFilter>('all');
  const [selectedEngine, setSelectedEngine] = useState<SearchEngineId>('google');
  const [hasInitializedEngine, setHasInitializedEngine] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [dismissedWarnings, setDismissedWarnings] = useState<string[]>([]);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [isDark, setIsDark] = useState<boolean>(getInitialIsDark);
  const isOnline = useOnlineStatus();

  const searchInputRef = useRef<HTMLInputElement>(null);
  const webSearchAnchorRef = useRef<HTMLAnchorElement>(null);
  const isFetchingRef = useRef(false);
  const wasOfflineRef = useRef(false);

  const loadDashboard = useCallback(
    async (options: { forceRefresh?: boolean; silent?: boolean } = {}) => {
      const { forceRefresh = false, silent = false } = options;
      if (isFetchingRef.current && silent) return;
      isFetchingRef.current = true;

      if (!silent) {
        setError(null);
      }

      try {
        const endpoint = forceRefresh ? '/api/dashboard?refresh=1' : '/api/dashboard';
        const response = await fetch(endpoint, { cache: 'no-store' });
        if (!response.ok) {
          throw new Error(`请求失败（HTTP ${response.status}）`);
        }
        const payload = (await response.json()) as DashboardPayload;
        const serverMs = new Date(payload.updatedAt).getTime();
        if (!Number.isNaN(serverMs)) {
          const localNow = Date.now();
          setClockOffsetMs(serverMs - localNow);
          setNowMs(localNow);
        }
        setData(payload);
        setError(null);
      } catch (err) {
        if (!silent) {
          setError(err instanceof Error ? err.message : '无法加载导航数据');
        }
      } finally {
        isFetchingRef.current = false;
        setLoading(false);
      }
    },
    [],
  );

  // Initial load + 5-second automatic background refresh
  useEffect(() => {
    void loadDashboard();

    const intervalId = window.setInterval(() => {
      if (document.hidden) return;
      void loadDashboard({ silent: true });
    }, AUTO_REFRESH_INTERVAL_MS);

    const handleVisibilityChange = () => {
      if (!document.hidden) {
        void loadDashboard({ silent: true });
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [loadDashboard]);

  // Refresh immediately when connectivity returns after being offline
  useEffect(() => {
    if (!isOnline) {
      wasOfflineRef.current = true;
      return;
    }
    if (wasOfflineRef.current) {
      wasOfflineRef.current = false;
      void loadDashboard({ silent: true });
    }
  }, [isOnline, loadDashboard]);

  // Sync .dark class with state and follow browser theme when no manual override is saved
  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
  }, [isDark]);

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = (event: MediaQueryListEvent) => {
      try {
        const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
        if (saved === 'dark' || saved === 'light') return;
      } catch {
        // Ignore storage access errors
      }
      setIsDark(event.matches);
    };

    mediaQuery.addEventListener('change', handleChange);
    return () => mediaQuery.removeEventListener('change', handleChange);
  }, []);

  const handleToggleTheme = () => {
    setIsDark((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, next ? 'dark' : 'light');
      } catch {
        // Ignore storage access errors
      }
      return next;
    });
  };

  // Apply env-configured DEFAULT_SEARCH once payload arrives
  useEffect(() => {
    if (data && !hasInitializedEngine) {
      setSelectedEngine(data.defaultSearch);
      setHasInitializedEngine(true);
    }
  }, [data, hasInitializedEngine]);

  // Automatically focus search input on initial load
  useEffect(() => {
    searchInputRef.current?.focus();
  }, []);

  // Tick live clock every second using the container timezone
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  // Global keyboard shortcuts: / or Cmd/Ctrl+K focuses search, Esc clears/blurs
  useEffect(() => {
    const handleGlobalKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isTyping =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.isContentEditable;

      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }

      if (event.key === '/' && !isTyping) {
        event.preventDefault();
        searchInputRef.current?.focus();
        return;
      }

      if (event.key === 'Escape' && document.activeElement === searchInputRef.current) {
        if (query) {
          setQuery('');
          setActiveIndex(-1);
        } else {
          searchInputRef.current?.blur();
        }
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [query]);

  const searchEngines =
    data?.searchEngines && data.searchEngines.length > 0
      ? data.searchEngines
      : FALLBACK_SEARCH_ENGINES;

  const activeEngine = useMemo(
    () => searchEngines.find((engine) => engine.id === selectedEngine) ?? searchEngines[0],
    [searchEngines, selectedEngine],
  );

  const trimmedQuery = query.trim();
  const lowerQuery = trimmedQuery.toLowerCase();

  const webSearchUrl = useMemo(
    () => (trimmedQuery ? buildSearchUrl(activeEngine.urlTemplate, trimmedQuery) : null),
    [activeEngine.urlTemplate, trimmedQuery],
  );

  const filteredServiceGroups = useMemo<UnifiedGroup[]>(() => {
    if (!data || filter === 'bookmark') return [];
    return filterGroups<ServiceItem>(data.serviceGroups, lowerQuery, 'docker');
  }, [data, filter, lowerQuery]);

  const filteredBookmarkGroups = useMemo<UnifiedGroup[]>(() => {
    if (!data || filter === 'docker') return [];
    return filterGroups<BookmarkItem>(data.bookmarkGroups, lowerQuery, 'bookmark');
  }, [data, filter, lowerQuery]);

  const visibleGroups = useMemo(
    () => [...filteredServiceGroups, ...filteredBookmarkGroups],
    [filteredServiceGroups, filteredBookmarkGroups],
  );

  const flatVisibleItems = useMemo(
    () => visibleGroups.flatMap((group) => group.items),
    [visibleGroups],
  );

  const itemIndexMap = useMemo(() => {
    const map = new Map<string, number>();
    flatVisibleItems.forEach((item, idx) => map.set(item.id, idx));
    return map;
  }, [flatVisibleItems]);

  const webSearchRowIndex = webSearchUrl ? flatVisibleItems.length : -1;

  const totalServices = useMemo(
    () => data?.serviceGroups.reduce((sum, g) => sum + g.items.length, 0) ?? 0,
    [data],
  );
  const totalBookmarks = useMemo(
    () => data?.bookmarkGroups.reduce((sum, g) => sum + g.items.length, 0) ?? 0,
    [data],
  );

  const visibleWarnings = useMemo(
    () => (data?.warnings ?? []).filter((w) => !dismissedWarnings.includes(`${w.source}:${w.message}`)),
    [data, dismissedWarnings],
  );

  // Reset keyboard cursor when filter or query changes
  useEffect(() => {
    if (lowerQuery && flatVisibleItems.length > 0) {
      setActiveIndex(0);
    } else if (lowerQuery && webSearchUrl) {
      setActiveIndex(flatVisibleItems.length);
    } else {
      setActiveIndex(-1);
    }
  }, [lowerQuery, filter, flatVisibleItems.length, webSearchUrl]);

  const handleSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    // Shift+Enter or Ctrl/Cmd+Enter always triggers external web search
    if (event.key === 'Enter' && (event.shiftKey || event.metaKey || event.ctrlKey)) {
      if (webSearchUrl) {
        event.preventDefault();
        webSearchAnchorRef.current?.click();
        setQuery('');
        setActiveIndex(-1);
      }
      return;
    }

    const totalSelectable = flatVisibleItems.length + (webSearchUrl ? 1 : 0);
    if (totalSelectable === 0) return;

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((prev) => (prev < totalSelectable - 1 ? prev + 1 : 0));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((prev) => (prev > 0 ? prev - 1 : totalSelectable - 1));
    } else if (event.key === 'Enter') {
      if (flatVisibleItems.length === 0 || activeIndex === webSearchRowIndex) {
        if (webSearchUrl) {
          event.preventDefault();
          webSearchAnchorRef.current?.click();
          setQuery('');
          setActiveIndex(-1);
        }
        return;
      }

      const targetIndex = activeIndex >= 0 ? activeIndex : 0;
      const targetItem = flatVisibleItems[targetIndex];
      if (targetItem) {
        event.preventDefault();
        openNavItemById(targetItem.id);
        setQuery('');
        setActiveIndex(-1);
      }
    }
  };

  useEffect(() => {
    if (activeIndex < 0 || activeIndex >= flatVisibleItems.length) return;
    const item = flatVisibleItems[activeIndex];
    if (!item) return;
    const escapedId =
      typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(item.id) : item.id;
    const el = document.querySelector<HTMLAnchorElement>(`a[data-nav-item-id="${escapedId}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, flatVisibleItems]);

  const scrollToGroup = (groupKey: string) => {
    const el = document.getElementById(`group-${encodeURIComponent(groupKey)}`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleResetFilters = () => {
    setQuery('');
    setFilter('all');
    setActiveIndex(-1);
    searchInputRef.current?.focus();
  };

  const handleSelectEngine = (engineId: SearchEngineId) => {
    setSelectedEngine(engineId);
    searchInputRef.current?.focus();
  };

  const hasAnyData = totalServices > 0 || totalBookmarks > 0;
  const isWebSearchActive = webSearchUrl !== null && activeIndex === webSearchRowIndex;

  const navItems: { id: SourceFilter; label: string }[] = [
    { id: 'all', label: '全部' },
    { id: 'docker', label: '服务' },
    { id: 'bookmark', label: '书签' },
  ];

  return (
    <div className="flex min-h-screen flex-col bg-[#F6F8FA] text-[#1F2328] dark:bg-[#0A0C10] dark:text-[#E6EDF3]">
      {/* Strictly 3-zone top bar */}
      <header className="sticky top-0 z-20 border-b border-[#D8DEE4] bg-[#F6F8FA]/95 backdrop-blur-sm dark:border-[#1E2430] dark:bg-[#0A0C10]/95">
        <div className="mx-auto flex h-14 max-w-[1200px] items-center justify-between gap-8 px-4 sm:px-6">
          <a
            href="/"
            className="shrink-0 whitespace-nowrap rounded font-sans text-base font-semibold tracking-tight text-[#1F2328] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#0284C7] dark:text-[#E6EDF3] dark:focus-visible:ring-[#38BDF8]"
          >
            TraefikNav
          </a>

          <nav aria-label="来源筛选" className="flex items-center gap-6">
            {navItems.map((tab) => {
              const isActive = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={[
                    'relative shrink-0 cursor-pointer whitespace-nowrap py-1 text-sm font-medium transition-colors focus-visible:outline-none',
                    isActive
                      ? 'text-[#1F2328] dark:text-[#E6EDF3]'
                      : 'text-[#57606A] hover:text-[#1F2328] dark:text-[#8B949E] dark:hover:text-[#E6EDF3]',
                  ].join(' ')}
                >
                  {tab.label}
                  {isActive ? (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 -bottom-[15px] h-[1px] bg-[#0284C7] dark:bg-[#38BDF8]"
                    />
                  ) : null}
                </button>
              );
            })}
          </nav>

          <div className="flex shrink-0 items-center gap-2">
            <PWAInstallButton />
            <ThemeSwitch isDark={isDark} onToggle={handleToggleTheme} />
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1200px] flex-1 px-4 py-8 pb-14 sm:px-6">
        {/* Search & Summary Bar */}
        <div className="space-y-3">
          <div className="flex items-center gap-2 rounded-lg border border-[#D8DEE4] bg-[#FFFFFF] px-3.5 transition-colors focus-within:border-[#0284C7] sm:gap-3 dark:border-[#1E2430] dark:bg-[#11151C] dark:focus-within:border-[#38BDF8]">
            <Search
              aria-hidden="true"
              className="h-4 w-4 shrink-0 text-[#6E7781] dark:text-[#656D76]"
            />
            <input
              ref={searchInputRef}
              type="text"
              autoFocus
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={handleSearchKeyDown}
              placeholder={`筛选入口或使用 ${activeEngine.label} 搜索...`}
              aria-label="搜索服务、书签或使用搜索引擎"
              className="h-11 min-w-0 flex-1 bg-transparent font-mono text-sm text-[#1F2328] placeholder:font-sans placeholder:text-[#6E7781] focus:outline-none dark:text-[#E6EDF3] dark:placeholder:text-[#656D76]"
            />
            {query ? (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setActiveIndex(-1);
                  searchInputRef.current?.focus();
                }}
                aria-label="清空搜索"
                className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded text-[#57606A] hover:text-[#1F2328] dark:text-[#8B949E] dark:hover:text-[#E6EDF3]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : (
              <span className="hidden shrink-0 whitespace-nowrap font-mono text-[11px] text-[#6E7781] md:inline dark:text-[#656D76]">
                / 或 ⌘K
              </span>
            )}

            <div
              role="group"
              aria-label="搜索引擎"
              className="hidden shrink-0 items-center gap-0.5 rounded-md border border-[#D8DEE4] bg-[#F6F8FA] p-0.5 sm:flex dark:border-[#1E2430] dark:bg-[#0A0C10]"
            >
              {searchEngines.map((engine) => {
                const isSelected = engine.id === activeEngine.id;
                return (
                  <button
                    key={engine.id}
                    type="button"
                    onClick={() => handleSelectEngine(engine.id)}
                    className={[
                      'shrink-0 cursor-pointer whitespace-nowrap rounded px-2 py-1 font-mono text-[11px] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#0284C7] dark:focus-visible:ring-[#38BDF8]',
                      isSelected
                        ? 'bg-[#FFFFFF] text-[#1F2328] shadow-xs dark:bg-[#1E2430] dark:text-[#E6EDF3] dark:shadow-none'
                        : 'text-[#6E7781] hover:text-[#57606A] dark:text-[#656D76] dark:hover:text-[#8B949E]',
                    ].join(' ')}
                  >
                    {engine.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Mobile search engine switcher */}
          <div role="group" aria-label="搜索引擎" className="flex items-center gap-1 sm:hidden">
            {searchEngines.map((engine) => {
              const isSelected = engine.id === activeEngine.id;
              return (
                <button
                  key={engine.id}
                  type="button"
                  onClick={() => handleSelectEngine(engine.id)}
                  className={[
                    'shrink-0 cursor-pointer whitespace-nowrap rounded-md px-2.5 py-1 font-mono text-xs transition-colors',
                    isSelected
                      ? 'bg-[#E5EBF0] text-[#1F2328] dark:bg-[#1E2430] dark:text-[#E6EDF3]'
                      : 'text-[#6E7781] hover:text-[#57606A] dark:text-[#656D76] dark:hover:text-[#8B949E]',
                  ].join(' ')}
                >
                  {engine.label}
                </button>
              );
            })}
          </div>

          {/* Web search action row */}
          {webSearchUrl ? (
            <a
              ref={webSearchAnchorRef}
              href={webSearchUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={[
                'nav-card flex items-center justify-between gap-4 rounded-lg border px-4 py-2.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#0284C7] dark:focus-visible:ring-[#38BDF8]',
                isWebSearchActive
                  ? 'border-[#0284C7] bg-[#F0F3F6] text-[#1F2328] dark:border-[#38BDF8] dark:bg-[#161B24] dark:text-[#E6EDF3]'
                  : 'border-[#D8DEE4] bg-[#FFFFFF] text-[#57606A] hover:border-[#AFB8C1] hover:bg-[#F0F3F6] hover:text-[#1F2328] dark:border-[#1E2430] dark:bg-[#11151C] dark:text-[#8B949E] dark:hover:border-[#334155] dark:hover:bg-[#161B24] dark:hover:text-[#E6EDF3]',
              ].join(' ')}
            >
              <span className="truncate">
                使用 <span className="font-mono text-[#1F2328] dark:text-[#E6EDF3]">{activeEngine.label}</span> 搜索{' '}
                <span className="font-mono text-[#1F2328] dark:text-[#E6EDF3]">“{trimmedQuery}”</span>
              </span>
              <span className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap font-mono text-[11px] text-[#6E7781] dark:text-[#656D76]">
                <span>{flatVisibleItems.length === 0 ? 'Enter' : 'Shift+Enter'}</span>
                <ArrowUpRight aria-hidden="true" className="h-3.5 w-3.5" />
              </span>
            </a>
          ) : null}

          {/* Unboxed metadata summary line */}
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-xs text-[#57606A] dark:text-[#8B949E]">
            <div className="flex flex-wrap items-center gap-2 tabular-nums">
              {data ? (
                <>
                  <span>
                    <span className="font-mono text-[#1F2328] dark:text-[#E6EDF3]">
                      {totalServices}
                    </span>{' '}
                    个服务
                  </span>
                  <span aria-hidden="true" className="text-[#AFB8C1] dark:text-[#334155]">
                    ·
                  </span>
                  <span>
                    <span className="font-mono text-[#1F2328] dark:text-[#E6EDF3]">
                      {totalBookmarks}
                    </span>{' '}
                    个书签
                  </span>
                  <span aria-hidden="true" className="text-[#AFB8C1] dark:text-[#334155]">
                    ·
                  </span>
                  <span className="font-mono tabular-nums">
                    {formatDateTime(nowMs + clockOffsetMs, data.timezone)}
                  </span>
                </>
              ) : (
                <span>正在连接后端接口...</span>
              )}
            </div>

            {visibleGroups.length > 1 ? (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                {visibleGroups.map((group) => (
                  <button
                    key={group.key}
                    type="button"
                    onClick={() => scrollToGroup(group.key)}
                    className="shrink-0 cursor-pointer whitespace-nowrap font-mono text-xs text-[#57606A] transition-colors hover:text-[#1F2328] dark:text-[#8B949E] dark:hover:text-[#E6EDF3]"
                  >
                    {group.name}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </div>

        {/* Offline cache notice */}
        {!isOnline ? (
          <div
            role="status"
            className="mt-5 flex items-center justify-between gap-4 rounded-lg border border-[#D8DEE4] bg-[#FFFFFF] px-4 py-2.5 text-xs text-[#57606A] dark:border-[#1E2430] dark:bg-[#11151C] dark:text-[#8B949E]"
          >
            <span>当前离线，正在展示最近缓存列表</span>
          </div>
        ) : null}

        {/* Inline error notice */}
        {error ? (
          <div
            role="alert"
            className="mt-5 flex items-center justify-between gap-4 rounded-lg border border-red-500/30 bg-red-50 px-4 py-2.5 text-xs text-red-800 dark:bg-red-950/20 dark:text-red-200"
          >
            <span>{error}</span>
            <button
              type="button"
              onClick={() => void loadDashboard({ forceRefresh: true })}
              className="shrink-0 cursor-pointer whitespace-nowrap font-medium text-[#1F2328] underline underline-offset-4 hover:text-[#0284C7] dark:text-[#E6EDF3] dark:hover:text-[#38BDF8]"
            >
              重试
            </button>
          </div>
        ) : null}

        {/* Restrained warnings */}
        {visibleWarnings.length > 0 ? (
          <div className="mt-5 space-y-2">
            {visibleWarnings.map((warning) => {
              const warningKey = `${warning.source}:${warning.message}`;
              return (
                <div
                  key={warningKey}
                  className="flex items-center justify-between gap-4 rounded-lg border border-[#D8DEE4] bg-[#FFFFFF] px-4 py-2.5 text-xs text-[#57606A] dark:border-[#1E2430] dark:bg-[#11151C] dark:text-[#8B949E]"
                >
                  <span>{warning.message}</span>
                  <button
                    type="button"
                    onClick={() => setDismissedWarnings((prev) => [...prev, warningKey])}
                    aria-label="关闭提示"
                    className="shrink-0 cursor-pointer text-[#6E7781] hover:text-[#1F2328] dark:text-[#656D76] dark:hover:text-[#E6EDF3]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        ) : null}

        {/* Main Content */}
        <div className="mt-8">
          {loading ? (
            <SkeletonGrid />
          ) : !hasAnyData && !error ? (
            <EmptySetupState />
          ) : visibleGroups.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-lg border border-[#D8DEE4] bg-[#FFFFFF] px-6 py-12 text-center dark:border-[#1E2430] dark:bg-[#11151C]">
              <p className="text-sm text-[#57606A] dark:text-[#8B949E]">
                {trimmedQuery
                  ? `没有匹配 “${trimmedQuery}” 的本地入口，可直接按 Enter 使用 ${activeEngine.label} 搜索`
                  : '当前分类下暂无条目'}
              </p>
              <button
                type="button"
                onClick={handleResetFilters}
                className="mt-4 cursor-pointer whitespace-nowrap rounded-md border border-[#D8DEE4] bg-[#F6F8FA] px-4 py-1.5 text-xs font-medium text-[#1F2328] transition-colors hover:border-[#AFB8C1] dark:border-[#1E2430] dark:bg-[#0A0C10] dark:text-[#E6EDF3] dark:hover:border-[#334155]"
              >
                清除筛选
              </button>
            </div>
          ) : (
            <div className="space-y-12">
              {filteredServiceGroups.length > 0 ? (
                <div className="space-y-8">
                  {filter === 'all' && filteredBookmarkGroups.length > 0 ? (
                    <div className="border-b border-[#D8DEE4] pb-2 dark:border-[#1E2430]">
                      <h2 className="text-xs font-medium tracking-wide text-[#57606A] dark:text-[#8B949E]">
                        Traefik 服务
                      </h2>
                    </div>
                  ) : null}

                  {filteredServiceGroups.map((group) => (
                    <section
                      key={group.key}
                      id={`group-${encodeURIComponent(group.key)}`}
                      className="scroll-mt-20 space-y-3"
                    >
                      <div className="flex items-baseline gap-2">
                        <h3 className="font-mono text-sm font-medium text-[#1F2328] dark:text-[#E6EDF3]">
                          {group.name}
                        </h3>
                        <span aria-hidden="true" className="text-xs text-[#AFB8C1] dark:text-[#334155]">
                          ·
                        </span>
                        <span className="font-mono text-xs tabular-nums text-[#6E7781] dark:text-[#656D76]">
                          {group.items.length}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                        {group.items.map((item) => (
                          <NavCard
                            key={item.id}
                            item={item}
                            query={query}
                            isKeyboardActive={
                              activeIndex >= 0 && itemIndexMap.get(item.id) === activeIndex
                            }
                          />
                        ))}
                      </div>
                    </section>
                  ))}
                </div>
              ) : null}

              {filteredBookmarkGroups.length > 0 ? (
                <div className="space-y-8">
                  {filter === 'all' && filteredServiceGroups.length > 0 ? (
                    <div className="border-b border-[#D8DEE4] pb-2 dark:border-[#1E2430]">
                      <h2 className="text-xs font-medium tracking-wide text-[#57606A] dark:text-[#8B949E]">
                        书签
                      </h2>
                    </div>
                  ) : null}

                  {filteredBookmarkGroups.map((group) => (
                    <section
                      key={group.key}
                      id={`group-${encodeURIComponent(group.key)}`}
                      className="scroll-mt-20 space-y-3"
                    >
                      <div className="flex items-baseline gap-2">
                        <h3 className="text-sm font-medium text-[#1F2328] dark:text-[#E6EDF3]">
                          {group.name}
                        </h3>
                        <span aria-hidden="true" className="text-xs text-[#AFB8C1] dark:text-[#334155]">
                          ·
                        </span>
                        <span className="font-mono text-xs tabular-nums text-[#6E7781] dark:text-[#656D76]">
                          {group.items.length}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                        {group.items.map((item) => (
                          <NavCard
                            key={item.id}
                            item={item}
                            query={query}
                            isKeyboardActive={
                              activeIndex >= 0 && itemIndexMap.get(item.id) === activeIndex
                            }
                          />
                        ))}
                      </div>
                    </section>
                  ))}
                </div>
              ) : null}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
