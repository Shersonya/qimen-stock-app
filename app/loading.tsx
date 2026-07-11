export default function GlobalLoading() {
  return (
    <section className="workbench-card" aria-busy="true" aria-live="polite">
      <p className="mystic-section-label">正在切换工作区</p>
      <h2 className="mt-2 text-2xl font-semibold text-[var(--text-primary)]">
        页面加载中
      </h2>
      <div className="mt-5 h-3 overflow-hidden rounded-full bg-white/10">
        <div className="h-full w-1/2 animate-pulse rounded-full bg-[var(--accent-strong)]" />
      </div>
    </section>
  );
}
