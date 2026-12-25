'use client';

import {LayoutDashboard, ListFilter, ChartCandlestick, Activity, Layers3, ScanSearch, Settings2, Keyboard, Ellipsis} from 'lucide-react';
import {ResearchBar,Seal} from './ResearchBar';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useWorkspaceSettings } from '@/components/providers/WorkspaceSettingsProvider';

const NAV_ITEMS = [
  {
    href: '/',
    label: '市场仪表盘',
    shortLabel: '仪表盘',
    icon: <LayoutDashboard size={19} strokeWidth={1.7}/>,
    matches: ['/', '/dashboard'],
  },
  {
    href: '/screen',
    label: '吉格筛选',
    shortLabel: '筛选',
    icon: <ListFilter size={19} strokeWidth={1.7}/>,
    matches: ['/screen'],
  },
  {
    href: '/strategy',
    label: '策略选股',
    shortLabel: '策略',
    icon: <ChartCandlestick size={19} strokeWidth={1.7}/>,
    matches: ['/strategy'],
  },
  {
    href: '/chanlun',
    label: 'A股缠论',
    shortLabel: '缠论',
    icon: <Activity size={19} strokeWidth={1.7}/>,
    matches: ['/chanlun'],
  },
  {
    href: '/stock-pool',
    label: '股票池',
    shortLabel: '股票池',
    icon: <Layers3 size={19} strokeWidth={1.7}/>,
    matches: ['/stock-pool'],
  },
  {
    href: '/diagnosis',
    label: '个股诊断',
    shortLabel: '诊断',
    icon: <ScanSearch size={19} strokeWidth={1.7}/>,
    matches: ['/diagnosis'],
  },
  {
    href: '/settings',
    label: '系统设置',
    shortLabel: '设置',
    icon: <Settings2 size={19} strokeWidth={1.7}/>,
    matches: ['/settings'],
  },
] as const;

const SHORTCUT_ITEMS = [
  ['F5', '执行当前页主操作'],
  ['Esc', '关闭抽屉 / 弹窗'],
  ['?', '打开快捷键帮助'],
] as const;

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'summary',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

type HotkeyElement = HTMLButtonElement | HTMLAnchorElement;
type MobileMenu = 'stock-selection' | 'more' | null;

function isTypingTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) {
    return false;
  }

  const tagName = target.tagName.toLowerCase();

  return (
    tagName === 'input' ||
    tagName === 'textarea' ||
    tagName === 'select' ||
    target.isContentEditable
  );
}

function matchesPath(pathname: string, matches: readonly string[]) {
  return matches.some((match) =>
    match === '/'
      ? pathname === '/' || pathname === '/dashboard'
      : pathname.startsWith(match),
  );
}

function isElementAvailable(element: HTMLElement) {
  if (
    element.getAttribute('aria-disabled') === 'true' ||
    (element instanceof HTMLButtonElement && element.disabled)
  ) {
    return false;
  }

  let current: HTMLElement | null = element;

  while (current) {
    if (
      current.hidden ||
      current.hasAttribute('inert') ||
      current.getAttribute('aria-hidden') === 'true' ||
      current.classList.contains('hidden') ||
      current.style.display === 'none' ||
      current.style.visibility === 'hidden'
    ) {
      return false;
    }

    current = current.parentElement;
  }

  const style = window.getComputedStyle(element);
  return style.display !== 'none' && style.visibility !== 'hidden';
}

function getFocusableElements(container: HTMLElement) {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    isElementAvailable,
  );
}

export function WorkbenchShell({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const { settings } = useWorkspaceSettings();
  const [isShortcutHelpOpen, setIsShortcutHelpOpen] = useState(false);
  const [mobileMenu, setMobileMenu] = useState<MobileMenu>(null);
  const shortcutCloseButtonRef = useRef<HTMLButtonElement>(null);
  const shortcutDialogRef = useRef<HTMLElement>(null);
  const shortcutTriggerRef = useRef<HTMLElement | null>(null);

  const currentNavItem = NAV_ITEMS.find((item) => matchesPath(pathname, item.matches));
  const currentPageLabel = currentNavItem?.label ?? '工作区页面';
  const isStockSelectionRoute =
    pathname.startsWith('/screen') ||
    pathname.startsWith('/strategy') ||
    pathname.startsWith('/chanlun');
  const isMoreRoute = pathname.startsWith('/settings');

  const openShortcutHelp = useCallback((trigger?: HTMLElement | null) => {
    shortcutTriggerRef.current =
      trigger ??
      (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    setMobileMenu(null);
    setIsShortcutHelpOpen(true);
  }, []);

  const closeShortcutHelp = useCallback(() => {
    setIsShortcutHelpOpen(false);
  }, []);

  useEffect(() => {
    if (!isShortcutHelpOpen) {
      return;
    }

    const trigger = shortcutTriggerRef.current;
    shortcutCloseButtonRef.current?.focus();

    return () => {
      trigger?.focus({ preventScroll: true });
      shortcutTriggerRef.current = null;
    };
  }, [isShortcutHelpOpen]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'F5') {
        if (
          isTypingTarget(event.target) ||
          document.querySelector('[role="dialog"][aria-modal="true"]')
        ) {
          return;
        }

        event.preventDefault();
        const primaryAction = Array.from(
          document.querySelectorAll<HotkeyElement>('[data-hotkey-primary="true"]'),
        ).find(isElementAvailable);

        primaryAction?.click();
        return;
      }

      if (event.key === 'Escape') {
        if (isShortcutHelpOpen) {
          event.preventDefault();
          closeShortcutHelp();
          return;
        }

        if (mobileMenu) {
          event.preventDefault();
          setMobileMenu(null);
          return;
        }

        const dismissActions = Array.from(
          document.querySelectorAll<HotkeyElement>('[data-hotkey-dismiss="true"]'),
        ).filter(isElementAvailable);
        dismissActions.at(-1)?.click();
        return;
      }

      if (
        event.key === '?' &&
        !isTypingTarget(event.target) &&
        !document.querySelector('[role="dialog"][aria-modal="true"]')
      ) {
        event.preventDefault();
        openShortcutHelp();
      }
    }

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [closeShortcutHelp, isShortcutHelpOpen, mobileMenu, openShortcutHelp]);

  const shellStyle = useMemo<React.CSSProperties>(() => {
    return {
      ['--rating-s-bg' as string]: settings.visual.ratingColors.S,
      ['--rating-a-bg' as string]: settings.visual.ratingColors.A,
      ['--rating-b-bg' as string]: settings.visual.ratingColors.B,
      ['--rating-c-bg' as string]: settings.visual.ratingColors.C,
      ['--board-accent' as string]: settings.visual.boardAccentColor,
    };
  }, [settings.visual]);

  function handleShortcutDialogKeyDown(event: React.KeyboardEvent<HTMLElement>) {
    if (event.key !== 'Tab' || !shortcutDialogRef.current) {
      return;
    }

    const focusableElements = getFocusableElements(shortcutDialogRef.current);
    if (focusableElements.length === 0) {
      event.preventDefault();
      return;
    }

    const firstElement = focusableElements[0];
    const lastElement = focusableElements.at(-1) ?? firstElement;
    const activeElement = document.activeElement;

    if (event.shiftKey) {
      if (activeElement === firstElement || !shortcutDialogRef.current.contains(activeElement)) {
        event.preventDefault();
        lastElement.focus();
      }
      return;
    }

    if (activeElement === lastElement || !shortcutDialogRef.current.contains(activeElement)) {
      event.preventDefault();
      firstElement.focus();
    }
  }

  return (
    <div className="workbench-shell" style={shellStyle}>
      <aside
        aria-hidden={isShortcutHelpOpen ? true : undefined}
        className="workbench-sidebar"
        data-testid="workbench-sidebar"
        inert={isShortcutHelpOpen ? true : undefined}
      >
        <Link href="/" className="workbench-brand" aria-label="观象首页">
          <Seal/><div><b>观象</b><span>奇门量化工作台</span></div>
        </Link>
        <nav
          aria-label="主导航"
          className="workbench-nav workbench-desktop-nav"
          data-testid="workbench-desktop-nav"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = matchesPath(pathname, item.matches);

            return (
              <Link
                aria-current={isActive ? 'page' : undefined}
                aria-label={item.label}
                className={`workbench-nav-link ${isActive ? 'is-active' : ''}`}
                href={item.href}
                key={item.href}
              >
                <span aria-hidden="true" className="workbench-nav-icon">
                  {item.icon}
                </span>
                <span className="workbench-nav-label-full">{item.label}</span>
                <span aria-hidden="true" className="workbench-nav-label-short">
                  {item.shortLabel}
                </span>
              </Link>
            );
          })}
        </nav>

        <button
          className="workbench-shortcut-button"
          onClick={(event) => openShortcutHelp(event.currentTarget)}
          type="button"
        >
          <Keyboard size={17}/> 快捷键帮助
        </button>

        <div className="workbench-mobile-navigation">
          <nav
            aria-label="移动主导航"
            className="workbench-mobile-nav"
            data-testid="workbench-mobile-nav"
          >
            <Link
              aria-current={matchesPath(pathname, NAV_ITEMS[0].matches) ? 'page' : undefined}
              aria-label="总览"
              className={`workbench-mobile-nav-item ${
                matchesPath(pathname, NAV_ITEMS[0].matches) ? 'is-active' : ''
              }`}
              href="/"
            >
              <span aria-hidden="true" className="workbench-mobile-nav-icon"><LayoutDashboard size={19}/></span>
              <span>总览</span>
            </Link>
            <button
              aria-controls="workbench-stock-selection-menu"
              aria-current={isStockSelectionRoute ? 'page' : undefined}
              aria-expanded={mobileMenu === 'stock-selection'}
              aria-haspopup="menu"
              aria-label="选股"
              className={`workbench-mobile-nav-item ${isStockSelectionRoute ? 'is-active' : ''}`}
              onClick={() =>
                setMobileMenu((current) =>
                  current === 'stock-selection' ? null : 'stock-selection',
                )
              }
              type="button"
            >
              <span aria-hidden="true" className="workbench-mobile-nav-icon"><ChartCandlestick size={19}/></span>
              <span>选股</span>
            </button>
            <Link
              aria-current={pathname.startsWith('/stock-pool') ? 'page' : undefined}
              aria-label="股票池"
              className={`workbench-mobile-nav-item ${
                pathname.startsWith('/stock-pool') ? 'is-active' : ''
              }`}
              href="/stock-pool"
            >
              <span aria-hidden="true" className="workbench-mobile-nav-icon"><Layers3 size={19}/></span>
              <span>股票池</span>
            </Link>
            <Link
              aria-current={pathname.startsWith('/diagnosis') ? 'page' : undefined}
              aria-label="诊断"
              className={`workbench-mobile-nav-item ${
                pathname.startsWith('/diagnosis') ? 'is-active' : ''
              }`}
              href="/diagnosis"
            >
              <span aria-hidden="true" className="workbench-mobile-nav-icon"><ScanSearch size={19}/></span>
              <span>诊断</span>
            </Link>
            <button
              aria-controls="workbench-more-menu"
              aria-current={isMoreRoute ? 'page' : undefined}
              aria-expanded={mobileMenu === 'more'}
              aria-haspopup="menu"
              aria-label="更多"
              className={`workbench-mobile-nav-item ${isMoreRoute ? 'is-active' : ''}`}
              onClick={() =>
                setMobileMenu((current) => (current === 'more' ? null : 'more'))
              }
              type="button"
            >
              <span aria-hidden="true" className="workbench-mobile-nav-icon"><Ellipsis size={19}/></span>
              <span>更多</span>
            </button>
          </nav>

          {mobileMenu === 'stock-selection' ? (
            <div
              aria-label="选股方式"
              className="workbench-mobile-nav-menu"
              id="workbench-stock-selection-menu"
              role="menu"
            >
              <Link
                aria-current={pathname.startsWith('/screen') ? 'page' : undefined}
                aria-label="吉格筛选"
                className="workbench-mobile-menu-item"
                href="/screen"
                onClick={() => setMobileMenu(null)}
                role="menuitem"
              >
                <span aria-hidden="true"><ListFilter size={19}/></span>
                <span>
                  <strong>吉格筛选</strong>
                  <small>四层滤网与奇门吉格</small>
                </span>
              </Link>
              <Link
                aria-current={pathname.startsWith('/strategy') ? 'page' : undefined}
                aria-label="策略选股"
                className="workbench-mobile-menu-item"
                href="/strategy"
                onClick={() => setMobileMenu(null)}
                role="menuitem"
              >
                <span aria-hidden="true"><ChartCandlestick size={19}/></span>
                <span>
                  <strong>策略选股</strong>
                  <small>龙头博弈与 TDX 扫描</small>
                </span>
              </Link>
              <Link
                aria-current={pathname.startsWith('/chanlun') ? 'page' : undefined}
                aria-label="A股缠论"
                className="workbench-mobile-menu-item"
                href="/chanlun"
                onClick={() => setMobileMenu(null)}
                role="menuitem"
              >
                <span aria-hidden="true"><Activity size={19}/></span>
                <span>
                  <strong>A股缠论</strong>
                  <small>老笔中枢图与参数回测</small>
                </span>
              </Link>
            </div>
          ) : null}

          {mobileMenu === 'more' ? (
            <div
              aria-label="更多功能"
              className="workbench-mobile-nav-menu"
              id="workbench-more-menu"
              role="menu"
            >
              <Link
                aria-current={pathname.startsWith('/settings') ? 'page' : undefined}
                aria-label="系统设置"
                className="workbench-mobile-menu-item"
                href="/settings"
                onClick={() => setMobileMenu(null)}
                role="menuitem"
              >
                <span aria-hidden="true"><Settings2 size={19}/></span>
                <span>
                  <strong>系统设置</strong>
                  <small>筛选、风控与显示配置</small>
                </span>
              </Link>
              <button
                aria-label="快捷键帮助"
                className="workbench-mobile-menu-item"
                onClick={(event) => openShortcutHelp(event.currentTarget)}
                role="menuitem"
                type="button"
              >
                <span aria-hidden="true">⌨️</span>
                <span>
                  <strong>快捷键帮助</strong>
                  <small>查看全局键盘操作</small>
                </span>
              </button>
            </div>
          ) : null}
        </div>
      </aside>

      <main
        aria-hidden={isShortcutHelpOpen ? true : undefined}
        aria-labelledby="workbench-page-title"
        className="workbench-content"
        inert={isShortcutHelpOpen ? true : undefined}
      >
        <h1 className="workbench-page-title" id="workbench-page-title">
          {currentPageLabel}
        </h1>
        <ResearchBar from={pathname} label={currentPageLabel}/>
        {children}
      </main>

      {isShortcutHelpOpen ? (
        <div className="workbench-overlay">
          <section
            aria-label="键盘快捷键帮助"
            aria-modal="true"
            className="workbench-dialog"
            onKeyDown={handleShortcutDialogKeyDown}
            ref={shortcutDialogRef}
            role="dialog"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="mystic-section-label">快捷键</p>
                <h2
                  className="mt-2 text-2xl font-semibold text-[var(--text-primary)]"
                  id="workbench-shortcut-dialog-title"
                >
                  键盘高效操作
                </h2>
              </div>
              <button
                className="mystic-chip"
                data-hotkey-dismiss="true"
                onClick={closeShortcutHelp}
                ref={shortcutCloseButtonRef}
                type="button"
              >
                关闭
              </button>
            </div>
            <div className="mt-5 space-y-3">
              {SHORTCUT_ITEMS.map(([hotkey, description], index) => (
                <div className="workbench-shortcut-row" key={`${hotkey}-${index}`}>
                  <span className="workbench-shortcut-key">{hotkey}</span>
                  <span>{description}</span>
                </div>
              ))}
            </div>
          </section>
        </div>
      ) : null}
    </div>
  );
}
