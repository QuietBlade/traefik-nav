import { Download } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';

export function PWAInstallButton() {
  const { isInstallable, isInstalled, install } = usePWAInstall();

  if (isInstalled || !isInstallable) {
    return null;
  }

  return (
    <button
      type="button"
      onClick={() => void install()}
      aria-label="安装桌面应用"
      title="安装桌面应用"
      className="inline-flex h-[28px] w-[28px] shrink-0 cursor-pointer items-center justify-center rounded-full border border-[#D8DEE4] bg-[#FFFFFF] text-[#57606A] transition-colors hover:border-[#AFB8C1] hover:text-[#1F2328] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0284C7]/50 dark:border-[#2A313E] dark:bg-[#161B24] dark:text-[#8B949E] dark:hover:border-[#3D4756] dark:hover:text-[#E6EDF3] dark:focus-visible:ring-[#38BDF8]/50"
    >
      <Download aria-hidden="true" className="h-3.5 w-3.5" />
    </button>
  );
}
