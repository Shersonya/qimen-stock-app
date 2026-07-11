import Link from 'next/link';

export default function NotFound() {
  return (
    <section className="workbench-card mx-auto mt-10 max-w-2xl">
      <p className="mystic-section-label">404</p>
      <h2 className="mt-2 text-3xl font-semibold text-[var(--text-primary)]">
        没有找到这个页面
      </h2>
      <p className="mt-3 text-sm leading-7 text-[var(--text-secondary)]">
        链接可能已经失效。返回仪表盘，或直接进入选股和诊断流程。
      </p>
      <div className="mt-6 flex flex-wrap gap-3">
        <Link className="mystic-button-primary" href="/">
          返回仪表盘
        </Link>
        <Link className="mystic-button-secondary" href="/screen">
          进入选股
        </Link>
        <Link className="mystic-button-secondary" href="/diagnosis">
          进入诊断
        </Link>
      </div>
    </section>
  );
}
