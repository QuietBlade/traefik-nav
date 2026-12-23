import { useState } from 'react';
import { Check, Copy } from 'lucide-react';

const COMPOSE_SNIPPET = `services:
  wechat:
    image: your-image
    labels:
      - "traefik.http.routers.wechat.rule=Host(\`wechat.dns.yuanzhangzcc.com\`)"`;

const BOOKMARKS_SNIPPET = `- Developer:
    - GitHub:
        - abbr: GH
        - href: https://github.com/
        - description: Code hosting`;

function CopyBlock({ label, content }: { label: string; content: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="rounded-lg border border-[#1E2430] bg-[#11151C]">
      <div className="flex items-center justify-between border-b border-[#1E2430] px-4 py-2.5">
        <span className="font-mono text-xs text-[#8B949E]">{label}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 text-xs text-[#8B949E] hover:text-[#E6EDF3] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-[#38BDF8]" />
              <span>已复制</span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" />
              <span>复制</span>
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto px-4 py-3 font-mono text-xs leading-relaxed text-[#E6EDF3]">
        {content}
      </pre>
    </div>
  );
}

export function EmptySetupState() {
  return (
    <div className="py-10 space-y-6">
      <div className="space-y-1.5">
        <h2 className="text-base font-medium text-[#E6EDF3]">未检测到任何路由或书签</h2>
        <p className="text-sm text-[#8B949E]">
          为容器添加 Traefik Host 标签并挂载 docker.sock，或挂载只读的 bookmarks.yml 文件即可自动显示。
        </p>
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <CopyBlock label="docker-compose.yml labels" content={COMPOSE_SNIPPET} />
        <CopyBlock label="bookmarks.yml" content={BOOKMARKS_SNIPPET} />
      </div>
    </div>
  );
}
