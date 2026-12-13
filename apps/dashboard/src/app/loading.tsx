/** Route-level loading UI (Suspense fallback for any page). */
export default function Loading() {
  return (
    <div className="melo-shell flex min-h-screen">
      <div className="hidden w-[248px] shrink-0 flex-col gap-3 border-r border-white/5 p-4 lg:flex">
        <div className="skeleton h-10 w-40" />
        {Array.from({ length: 9 }).map((_, i) => (
          <div key={i} className="skeleton h-9 w-full" />
        ))}
      </div>
      <div className="flex-1 space-y-4 p-6">
        <div className="skeleton h-9 w-64" />
        <div className="grid gap-4 md:grid-cols-3">
          <div className="skeleton h-28" />
          <div className="skeleton h-28" />
          <div className="skeleton h-28" />
        </div>
        <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
          <div className="skeleton h-72" />
          <div className="skeleton h-72" />
        </div>
      </div>
    </div>
  );
}
