import { useEffect, useState } from 'react';
import { ArrowUpRight, Globe, Server } from 'lucide-react';
import type { NavItem } from '../types.ts';
import { HighlightText } from './HighlightText.tsx';

interface NavCardProps {
  item: NavItem;
  query: string;
  isKeyboardActive: boolean;
}

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function NavCard({ item, query, isKeyboardActive }: NavCardProps) {
  const iconSpec = item.source === 'docker' ? item.icon : undefined;
  const [failedIconSpec, setFailedIconSpec] = useState<string | null>(null);

  useEffect(() => {
    setFailedIconSpec(null);
  }, [iconSpec]);

  const safeHref = isSafeHttpUrl(item.href) ? item.href : '#';
  const secondaryText =
    item.source === 'docker' ? item.description || item.host : item.description;
  const shouldShowImage = Boolean(iconSpec) && failedIconSpec !== iconSpec;

  return (
    <a
      href={safeHref}
      target="_blank"
      rel="noopener noreferrer"
      data-nav-card="true"
      data-nav-item-id={item.id}
      className={[
        'nav-card group flex min-h-[76px] items-center gap-3 rounded-lg border px-3.5 py-3 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#0284C7] dark:focus-visible:ring-[#38BDF8]',
        isKeyboardActive
          ? 'border-[#0284C7] bg-[#F0F3F6] dark:border-[#38BDF8] dark:bg-[#161B24]'
          : 'border-[#D8DEE4] bg-[#FFFFFF] hover:border-[#AFB8C1] hover:bg-[#F0F3F6] dark:border-[#1E2430] dark:bg-[#11151C] dark:hover:border-[#334155] dark:hover:bg-[#161B24]',
      ].join(' ')}
    >
      <div
        aria-hidden="true"
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-[#D8DEE4] bg-[#F6F8FA] dark:border-[#1E2430] dark:bg-[#0A0C10]"
      >
        {shouldShowImage && iconSpec ? (
          <img
            key={iconSpec}
            src={`/api/icons/${encodeURIComponent(iconSpec)}`}
            alt=""
            loading="lazy"
            decoding="async"
            onError={() => setFailedIconSpec(iconSpec)}
            className="h-[22px] w-[22px] object-contain"
          />
        ) : item.source === 'docker' ? (
          <Server className="h-4 w-4 text-[#6E7781] dark:text-[#656D76]" />
        ) : (
          <Globe className="h-4 w-4 text-[#6E7781] dark:text-[#656D76]" />
        )}
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2 min-w-0">
          <span
            className={[
              'truncate text-[15px] font-medium leading-snug text-[#1F2328] dark:text-[#E6EDF3]',
              item.source === 'docker' ? 'font-mono' : 'font-sans',
            ].join(' ')}
          >
            <HighlightText text={item.name} query={query} />
          </span>
          <ArrowUpRight
            aria-hidden="true"
            className={[
              'h-3.5 w-3.5 shrink-0 transition-opacity duration-150',
              isKeyboardActive
                ? 'text-[#0284C7] opacity-100 dark:text-[#38BDF8]'
                : 'text-[#6E7781] opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 dark:text-[#656D76]',
            ].join(' ')}
          />
        </div>

        <span className="mt-1 block truncate font-mono text-xs leading-normal text-[#57606A] dark:text-[#8B949E]">
          <HighlightText text={secondaryText} query={query} />
        </span>
      </div>
    </a>
  );
}
