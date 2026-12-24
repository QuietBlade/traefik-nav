import { ArrowUpRight } from 'lucide-react';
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
  const safeHref = isSafeHttpUrl(item.href) ? item.href : '#';
  const secondaryText =
    item.source === 'docker' ? item.description || item.host : item.description;

  return (
    <a
      href={safeHref}
      target="_blank"
      rel="noopener noreferrer"
      data-nav-card="true"
      data-nav-item-id={item.id}
      className={[
        'nav-card group flex min-h-[76px] flex-col justify-between rounded-lg border px-4 py-3.5 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#0284C7] dark:focus-visible:ring-[#38BDF8]',
        isKeyboardActive
          ? 'border-[#0284C7] bg-[#F0F3F6] dark:border-[#38BDF8] dark:bg-[#161B24]'
          : 'border-[#D8DEE4] bg-[#FFFFFF] hover:border-[#AFB8C1] hover:bg-[#F0F3F6] dark:border-[#1E2430] dark:bg-[#11151C] dark:hover:border-[#334155] dark:hover:bg-[#161B24]',
      ].join(' ')}
    >
      <div className="flex items-center justify-between gap-2 min-w-0">
        <div className="flex items-baseline gap-2 min-w-0">
          {item.source === 'bookmark' && item.abbr ? (
            <span className="shrink-0 font-mono text-[11px] font-medium tracking-wide text-[#6E7781] dark:text-[#656D76]">
              {item.abbr}
            </span>
          ) : null}
          <span
            className={[
              'truncate text-[15px] font-medium leading-snug text-[#1F2328] dark:text-[#E6EDF3]',
              item.source === 'docker' ? 'font-mono' : 'font-sans',
            ].join(' ')}
          >
            <HighlightText text={item.name} query={query} />
          </span>
        </div>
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

      <span className="mt-1.5 truncate font-mono text-xs leading-normal text-[#57606A] dark:text-[#8B949E]">
        <HighlightText text={secondaryText} query={query} />
      </span>
    </a>
  );
}
