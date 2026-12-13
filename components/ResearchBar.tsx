'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Moon, Search, Sun, X } from 'lucide-react';
import Link from 'next/link';
import { searchStocks } from '@/lib/stockSearch';
import { buildDiagnosisPath } from '@/lib/ui';

export function Seal() {
  return (
    <svg
      className="gx-seal"
      viewBox="0 0 48 48"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      aria-hidden
    >
      <path d="M24 2 40 9 46 24 40 39 24 46 8 39 2 24 8 9Z" />
      <path d="m24 7 17 17-17 17L7 24Z" strokeWidth="1" />
      <path d="M14 14h20v20H14zM14 21h20m-20 6h20M21 14v20m6-20v20" />
      <path d="M21 21h6v6h-6z" fill="currentColor" />
    </svg>
  );
}

export function ResearchBar({ from, label }: { from: string; label: string }) {
  const [light, setLight] = useState(false);
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const [date, setDate] = useState('');
  const dlg = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const items = query.trim() ? searchStocks(query, undefined, 7) : [];
  function open() {
    setQuery('');
    setCursor(0);
    dlg.current?.showModal();
    input.current?.focus();
  }
  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      if (
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === 'k' &&
        !document.querySelector('[aria-modal="true"]')
      ) {
        e.preventDefault();
        open();
      }
    };
    function tick() {
      setDate(
        new Intl.DateTimeFormat('zh-CN', {
          month: 'long',
          day: 'numeric',
          weekday: 'long',
          timeZone: 'Asia/Shanghai',
        }).format(new Date()),
      );
    }
    tick();
    const timer = setInterval(tick, 60000);
    const frame = requestAnimationFrame(() => {
      try {
        setLight(localStorage.getItem('gx-theme') === 'light');
      } catch {}
    });
    window.addEventListener('keydown', handle);
    return () => {
      cancelAnimationFrame(frame);
      clearInterval(timer);
      window.removeEventListener('keydown', handle);
    };
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = light ? 'light' : 'dark';
  }, [light]);
  return (
    <div className="gx-bar">
      <span className="gx-location">
        <span>研究工作台</span> <i>/</i> {label}
      </span>
      <span className="gx-small-logo">
        <Seal />
        观象
      </span>
      <div className="gx-flex">
        <button
          type="button"
          className="gx-find"
          onClick={open}
          aria-label="全局搜索"
        >
          <Search size={16} /> <span>搜索股票代码或名称</span>
          <kbd>⌘ K</kbd>
        </button>
        <time>{date}</time>
        <button
          type="button"
          onClick={() => {
            setLight(!light);
            try {
              localStorage.setItem('gx-theme', light ? 'dark' : 'light');
            } catch {}
          }}
          className="gx-icon"
          aria-label={light ? '切换深色' : '切换浅色'}
        >
          {light ? <Moon size={18} /> : <Sun size={18} />}
        </button>
      </div>
      <dialog
        ref={dlg}
        className="gx-search"
        aria-label="快速查股"
        onClick={(e) => {
          if (e.target === dlg.current) dlg.current.close();
        }}
      >
        <section>
          <div className="gx-flex">
            <Search size={20} />
            <input
              ref={input}
              type="search"
              placeholder="输入名称、简称或代码"
              aria-label="检索股票"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setCursor(0);
              }}
              onKeyDown={(e) => {
                if (!items.length || e.nativeEvent.isComposing) return;
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                  e.preventDefault();
                  setCursor(
                    (i) =>
                      (i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) %
                      items.length,
                  );
                }
                if (e.key === 'Enter') {
                  e.preventDefault();
                  dlg.current?.querySelectorAll('a')[cursor]?.click();
                }
              }}
            />
            <button
              type="button"
              className="gx-icon"
              aria-label="关闭搜索"
              onClick={() => dlg.current?.close()}
            >
              <X size={18} />
            </button>
          </div>
          {!items.length ? (
            <p>
              {query
                ? '未匹配到股票，请检查名称或代码。'
                : '可搜索「茅台」「宁德」或 6 位股票代码'}
            </p>
          ) : (
            items.map((s, i) => (
              <Link
                key={s.code}
                className={i === cursor ? 'picked' : ''}
                href={buildDiagnosisPath(
                  s.code,
                  from.startsWith('/diagnosis/') ? '/diagnosis' : from,
                )}
                onClick={() => dlg.current?.close()}
              >
                <b>{s.name}</b>
                <span>
                  {s.code} · {s.market}
                </span>
                <ArrowUpRight size={17} />
              </Link>
            ))
          )}
        </section>
      </dialog>
    </div>
  );
}
