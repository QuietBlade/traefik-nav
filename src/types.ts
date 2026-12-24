export type SearchEngineId = 'google' | 'bing' | 'baidu';

export interface SearchEngineConfig {
  id: SearchEngineId;
  label: string;
  urlTemplate: string;
}

export interface ServiceItem {
  id: string;
  name: string;
  host: string;
  href: string;
  description?: string;
  icon?: string;
  group: string;
  source: 'docker';
}

export interface BookmarkItem {
  id: string;
  name: string;
  abbr?: string;
  href: string;
  description: string;
  group: string;
  source: 'bookmark';
}

export type NavItem = ServiceItem | BookmarkItem;

export interface NavGroup<T extends NavItem = NavItem> {
  name: string;
  items: T[];
}

export interface DashboardWarning {
  source: 'docker' | 'bookmarks';
  message: string;
}

export interface DashboardPayload {
  serviceGroups: NavGroup<ServiceItem>[];
  bookmarkGroups: NavGroup<BookmarkItem>[];
  warnings: DashboardWarning[];
  updatedAt: string;
  timezone: string;
  defaultScheme: 'http' | 'https';
  defaultPort: string | null;
  bookmarksSource: string | null;
  defaultSearch: SearchEngineId;
  searchEngines: SearchEngineConfig[];
}
