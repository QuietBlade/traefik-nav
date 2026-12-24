import { useState } from 'react';
import { Check, Copy } from 'lucide-react';

const COMPOSE_SNIPPET = `services:
  wechat:
    image: your-image
    labels:
      - "traefik.http.routers.wechat.rule=Host(\`wechat.example.com\`)"`;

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
    <div className="rounded-lg border border-[#D8DEE4] bg-[#FFFFFF] dark:border-[#1E2430] dark:bg-[#11151C]">
      <div className="flex items-center justify-between border-b border-[#D8DEE4] px-4 py-2.5 dark:border-[#1E2430]">
        <span className="font-mono text-xs text-[#57606A] dark:text-[#8B949E]">{label}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap text-xs text-[#57606A] transition-colors hover:text-[#1F2328] dark:text-[#8B949E] dark:hover:text-[#E6EDF3]"
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-[#0284C7] dark:text-[#38BDF8]" />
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
      <pre className="overflow-x-auto px-4 py-3 font-mono text-xs leading-relaxed text-[#1F2328] dark:text-[#E6EDF3]">
        {content}
      </pre>
    </div>
  );
}

export function EmptySetupState() {
  return (
    <div className="space-y-6 py-10">
      <div className="space-y-1.5">
        <h2 className="text-base font-medium text-[#1F2328] dark:text-[#E6EDF3]">
          未检测到任何路由或书签
        </h2>
        <p className="text-sm text-[#57606A] dark:text-[#8B949E]">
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
