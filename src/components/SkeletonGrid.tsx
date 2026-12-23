export function SkeletonGrid() {
  return (
    <div className="space-y-10" aria-busy="true" aria-label="正在加载导航列表">
      {[4, 4, 3].map((count, groupIndex) => (
        <section key={groupIndex} className="space-y-3">
          <div className="h-4 w-28 rounded bg-[#161B24] animate-pulse" />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {Array.from({ length: count }).map((_, cardIndex) => (
              <div
                key={cardIndex}
                className="flex min-h-[76px] flex-col justify-between rounded-lg border border-[#1E2430] bg-[#11151C] px-4 py-3.5"
              >
                <div className="h-4 w-24 rounded bg-[#1E2430] animate-pulse" />
                <div className="mt-2 h-3 w-44 max-w-full rounded bg-[#161B24] animate-pulse" />
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
