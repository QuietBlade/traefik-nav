import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, RefreshCw, Search, X } from 'lucide-react';
import { EmptySetupState } from './components/EmptySetupState.tsx';
import { NavCard } from './components/NavCard.tsx';
import { SkeletonGrid } from './components/SkeletonGrid.tsx';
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
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<SourceFilter>('all');
  const [selectedEngine, setSelectedEngine] = useState<SearchEngineId>('google');
  const [hasInitializedEngine, setHasInitializedEngine] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [dismissedWarnings, setDismissedWarnings] = useState<string[]>([]);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const searchInputRef = useRef<HTMLInputElement>(null);
  const webSearchAnchorRef = useRef<HTMLAnchorElement>(null);

  const loadDashboard = useCallback(async (forceRefresh = false) => {
    if (forceRefresh) {
      setRefreshing(true);
    }
    setError(null);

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
    } catch (err) {
      setError(err instanceof Error ? err.message : '无法加载导航数据');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard(false);
  }, [loadDashboard]);

  // Apply env-configured default_search once payload arrives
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
        }
        return;
      }

      const targetIndex = activeIndex >= 0 ? activeIndex : 0;
      const targetItem = flatVisibleItems[targetIndex];
      if (targetItem) {
        event.preventDefault();
        openNavItemById(targetItem.id);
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
    <div className="flex min-h-screen flex-col bg-[#0A0C10] text-[#E6EDF3]">
      {/* Strictly 3-zone top bar */}
      <header className="border-b border-[#1E2430] bg-[#0A0C10]/95 backdrop-blur-sm sticky top-0 z-20">
        <div className="mx-auto flex h-14 max-w-[1200px] items-center justify-between gap-8 px-4 sm:px-6">
          <a
            href="/"
            className="font-sans text-base font-semibold tracking-tight text-[#E6EDF3] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#38BDF8] rounded"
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
                    'relative py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:text-[#E6EDF3]',
                    isActive ? 'text-[#E6EDF3]' : 'text-[#8B949E] hover:text-[#E6EDF3]',
                  ].join(' ')}
                >
                  {tab.label}
                  {isActive ? (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 -bottom-[15px] h-[1px] bg-[#38BDF8]"
                    />
                  ) : null}
                </button>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={() => void loadDashboard(true)}
            disabled={refreshing || loading}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#1E2430] bg-[#11151C] px-3 text-xs font-medium text-[#E6EDF3] transition-colors hover:border-[#334155] hover:bg-[#161B24] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#38BDF8]"
          >
            <RefreshCw
              aria-hidden="true"
              className={`h-3.5 w-3.5 text-[#8B949E] ${refreshing ? 'animate-spin' : ''}`}
            />
            <span>刷新</span>
          </button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1200px] flex-1 px-4 py-8 sm:px-6">
        {/* Search & Summary Bar */}
        <div className="space-y-3">
          <div className="flex items-center gap-2 sm:gap-3 rounded-lg border border-[#1E2430] bg-[#11151C] px-3.5 transition-colors focus-within:border-[#38BDF8]">
            <Search aria-hidden="true" className="h-4 w-4 shrink-0 text-[#656D76]" />
            <input
              ref={searchInputRef}
              type="text"
              autoFocus
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={handleSearchKeyDown}
              placeholder={`筛选入口或使用 ${activeEngine.label} 搜索...`}
              aria-label="搜索服务、书签或使用搜索引擎"
              className="h-11 min-w-0 flex-1 bg-transparent font-mono text-sm text-[#E6EDF3] placeholder:font-sans placeholder:text-[#656D76] focus:outline-none"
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
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded text-[#8B949E] hover:text-[#E6EDF3] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : (
              <span className="hidden shrink-0 font-mono text-[11px] text-[#656D76] md:inline whitespace-nowrap">
                / 或 ⌘K
              </span>
            )}

            <div
              role="group"
              aria-label="搜索引擎"
              className="hidden sm:flex shrink-0 items-center gap-0.5 rounded-md border border-[#1E2430] bg-[#0A0C10] p-0.5"
            >
              {searchEngines.map((engine) => {
                const isSelected = engine.id === activeEngine.id;
                return (
                  <button
                    key={engine.id}
                    type="button"
                    onClick={() => handleSelectEngine(engine.id)}
                    className={[
                      'rounded px-2 py-1 font-mono text-[11px] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#38BDF8]',
                      isSelected
                        ? 'bg-[#1E2430] text-[#E6EDF3]'
                        : 'text-[#656D76] hover:text-[#8B949E]',
                    ].join(' ')}
                  >
                    {engine.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Mobile search engine switcher */}
          <div
            role="group"
            aria-label="搜索引擎"
            className="flex sm:hidden items-center gap-1"
          >
            {searchEngines.map((engine) => {
              const isSelected = engine.id === activeEngine.id;
              return (
                <button
                  key={engine.id}
                  type="button"
                  onClick={() => handleSelectEngine(engine.id)}
                  className={[
                    'rounded-md px-2.5 py-1 font-mono text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer',
                    isSelected
                      ? 'bg-[#1E2430] text-[#E6EDF3]'
                      : 'text-[#656D76] hover:text-[#8B949E]',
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
                'nav-card flex items-center justify-between gap-4 rounded-lg border px-4 py-2.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#38BDF8]',
                isWebSearchActive
                  ? 'border-[#38BDF8] bg-[#161B24] text-[#E6EDF3]'
                  : 'border-[#1E2430] bg-[#11151C] text-[#8B949E] hover:border-[#334155] hover:bg-[#161B24] hover:text-[#E6EDF3]',
              ].join(' ')}
            >
              <span className="truncate">
                使用 <span className="font-mono text-[#E6EDF3]">{activeEngine.label}</span> 搜索{' '}
                <span className="font-mono text-[#E6EDF3]">“{trimmedQuery}”</span>
              </span>
              <span className="inline-flex shrink-0 items-center gap-2 font-mono text-[11px] text-[#656D76] whitespace-nowrap">
                <span>
                  {flatVisibleItems.length === 0 ? 'Enter' : 'Shift+Enter'}
                </span>
                <ArrowUpRight aria-hidden="true" className="h-3.5 w-3.5" />
              </span>
            </a>
          ) : null}

          {/* Unboxed metadata summary line */}
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-xs text-[#8B949E]">
            <div className="flex flex-wrap items-center gap-2 tabular-nums">
              {data ? (
                <>
                  <span>
                    <span className="font-mono text-[#E6EDF3]">{totalServices}</span> 个服务
                  </span>
                  <span aria-hidden="true" className="text-[#334155]">
                    ·
                  </span>
                  <span>
                    <span className="font-mono text-[#E6EDF3]">{totalBookmarks}</span> 个书签
                  </span>
                  <span aria-hidden="true" className="text-[#334155]">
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
                    className="font-mono text-xs text-[#8B949E] hover:text-[#E6EDF3] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {group.name}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </div>

        {/* Inline error notice */}
        {error ? (
          <div
            role="alert"
            className="mt-5 flex items-center justify-between gap-4 rounded-lg border border-red-500/30 bg-red-950/20 px-4 py-2.5 text-xs text-red-200"
          >
            <span>{error}</span>
            <button
              type="button"
              onClick={() => void loadDashboard(true)}
              className="font-medium text-[#E6EDF3] underline underline-offset-4 hover:text-[#38BDF8] whitespace-nowrap shrink-0 cursor-pointer"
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
                  className="flex items-center justify-between gap-4 rounded-lg border border-[#1E2430] bg-[#11151C] px-4 py-2.5 text-xs text-[#8B949E]"
                >
                  <span>{warning.message}</span>
                  <button
                    type="button"
                    onClick={() => setDismissedWarnings((prev) => [...prev, warningKey])}
                    aria-label="关闭提示"
                    className="text-[#656D76] hover:text-[#E6EDF3] shrink-0 cursor-pointer"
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
            <div className="flex flex-col items-center justify-center rounded-lg border border-[#1E2430] bg-[#11151C] px-6 py-12 text-center">
              <p className="text-sm text-[#8B949E]">
                {trimmedQuery
                  ? `没有匹配 “${trimmedQuery}” 的本地入口，可直接按 Enter 使用 ${activeEngine.label} 搜索`
                  : '当前分类下暂无条目'}
              </p>
              <button
                type="button"
                onClick={handleResetFilters}
                className="mt-4 rounded-md border border-[#1E2430] bg-[#0A0C10] px-4 py-1.5 text-xs font-medium text-[#E6EDF3] transition-colors hover:border-[#334155] whitespace-nowrap cursor-pointer"
              >
                清除筛选
              </button>
            </div>
          ) : (
            <div className="space-y-12">
              {filteredServiceGroups.length > 0 ? (
                <div className="space-y-8">
                  {filter === 'all' && filteredBookmarkGroups.length > 0 ? (
                    <div className="border-b border-[#1E2430] pb-2">
                      <h2 className="text-xs font-medium tracking-wide text-[#8B949E]">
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
                        <h3 className="font-mono text-sm font-medium text-[#E6EDF3]">
                          {group.name}
                        </h3>
                        <span aria-hidden="true" className="text-xs text-[#334155]">
                          ·
                        </span>
                        <span className="font-mono text-xs text-[#656D76] tabular-nums">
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
                    <div className="border-b border-[#1E2430] pb-2">
                      <h2 className="text-xs font-medium tracking-wide text-[#8B949E]">书签</h2>
                    </div>
                  ) : null}

                  {filteredBookmarkGroups.map((group) => (
                    <section
                      key={group.key}
                      id={`group-${encodeURIComponent(group.key)}`}
                      className="scroll-mt-20 space-y-3"
                    >
                      <div className="flex items-baseline gap-2">
                        <h3 className="text-sm font-medium text-[#E6EDF3]">{group.name}</h3>
                        <span aria-hidden="true" className="text-xs text-[#334155]">
                          ·
                        </span>
                        <span className="font-mono text-xs text-[#656D76] tabular-nums">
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

      <footer className="border-t border-[#1E2430] mt-12">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-4 px-4 py-5 text-xs text-[#656D76] sm:px-6">
          <span className="font-mono">
            默认协议 {data?.defaultScheme ?? 'https'}://
            {data?.defaultPort ? `{host}:${data.defaultPort}` : ''}
          </span>
          {data?.bookmarksSource ? (
            <span>书签只读挂载自 {data.bookmarksSource}</span>
          ) : null}
        </div>
      </footer>
    </div>
  );
}
