import { Moon, Sun } from 'lucide-react';

interface ThemeSwitchProps {
  isDark: boolean;
  onToggle: () => void;
}

export function ThemeSwitch({ isDark, onToggle }: ThemeSwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={isDark}
      aria-label={isDark ? '切换到白天模式' : '切换到暗黑模式'}
      title={isDark ? '切换到白天模式' : '切换到暗黑模式'}
      onClick={onToggle}
      className="group relative inline-flex h-[28px] w-[52px] shrink-0 cursor-pointer items-center rounded-full border border-[#D8DEE4] bg-[#E5EBF0] p-[3px] transition-colors duration-200 hover:border-[#AFB8C1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0284C7]/50 dark:border-[#2A313E] dark:bg-[#161B24] dark:hover:border-[#3D4756] dark:focus-visible:ring-[#38BDF8]/50"
    >
      {/* Subtle fixed background icons */}
      <Sun
        aria-hidden="true"
        className="pointer-events-none absolute left-[7px] h-3 w-3 text-[#8B949E]/60 transition-opacity duration-200 dark:opacity-50 opacity-0"
      />
      <Moon
        aria-hidden="true"
        className="pointer-events-none absolute right-[7px] h-3 w-3 text-[#6E7781]/60 transition-opacity duration-200 opacity-50 dark:opacity-0"
      />

      {/* Sliding knob with cross-fading active icon */}
      <span
        aria-hidden="true"
        className={[
          'relative z-10 flex h-[20px] w-[20px] items-center justify-center rounded-full border shadow-xs transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)]',
          isDark
            ? 'translate-x-[24px] border-[#30363D] bg-[#0A0C10]'
            : 'translate-x-0 border-[#D0D7DE]/80 bg-[#FFFFFF]',
        ].join(' ')}
      >
        <Sun
          className={[
            'absolute h-3 w-3 text-[#D97706] transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)]',
            isDark ? 'scale-50 -rotate-90 opacity-0' : 'scale-100 rotate-0 opacity-100',
          ].join(' ')}
        />
        <Moon
          className={[
            'absolute h-3 w-3 text-[#38BDF8] transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)]',
            isDark ? 'scale-100 rotate-0 opacity-100' : 'scale-50 rotate-90 opacity-0',
          ].join(' ')}
        />
      </span>
    </button>
  );
}
