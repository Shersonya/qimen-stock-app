'use client';

import Link from 'next/link';
import { useEffect } from 'react';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <section className="workbench-card mx-auto mt-10 max-w-2xl" role="alert">
      <p className="mystic-section-label">页面异常</p>
      <h2 className="mt-2 text-3xl font-semibold text-[var(--text-primary)]">
        当前页面没有完成加载
      </h2>
      <p className="mt-3 text-sm leading-7 text-[var(--text-secondary)]">
        已保留当前浏览器中的设置和股票池数据。你可以重试本页，或返回仪表盘继续操作。
      </p>
      <div className="mt-6 flex flex-wrap gap-3">
        <button className="mystic-button-primary" onClick={reset} type="button">
          重试本页
        </button>
        <Link className="mystic-button-secondary" href="/">
          返回仪表盘
        </Link>
      </div>
    </section>
  );
}
