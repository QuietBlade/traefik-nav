export function SkeletonGrid() {
  return (
    <div className="space-y-10" aria-busy="true" aria-label="正在加载导航列表">
      {[4, 4, 3].map((count, groupIndex) => (
        <section key={groupIndex} className="space-y-3">
          <div className="h-4 w-28 animate-pulse rounded bg-[#E5EBF0] dark:bg-[#161B24]" />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {Array.from({ length: count }).map((_, cardIndex) => (
              <div
                key={cardIndex}
                className="flex min-h-[76px] flex-col justify-between rounded-lg border border-[#D8DEE4] bg-[#FFFFFF] px-4 py-3.5 dark:border-[#1E2430] dark:bg-[#11151C]"
              >
                <div className="h-4 w-24 animate-pulse rounded bg-[#D8DEE4] dark:bg-[#1E2430]" />
                <div className="mt-2 h-3 w-44 max-w-full animate-pulse rounded bg-[#E5EBF0] dark:bg-[#161B24]" />
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
