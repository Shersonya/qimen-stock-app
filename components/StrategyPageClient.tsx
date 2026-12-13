'use client';

import Link from 'next/link';
import { useState, useSyncExternalStore, type KeyboardEvent } from 'react';

import { DragonHeadPanel } from '@/components/DragonHeadPanel';
import { LimitUpPanel } from '@/components/LimitUpPanel';
import { TdxScanPanel } from '@/components/TdxScanPanel';
import { useWorkspaceSettings } from '@/components/providers/WorkspaceSettingsProvider';
import type { DragonHeadCandidate, DragonHeadMode } from '@/lib/contracts/dragon-head';
import type { LimitUpStock, PoolStock } from '@/lib/contracts/strategy';
import { useToast } from '@/lib/hooks/use-toast';
import type { TdxScanResult } from '@/lib/tdx/types';
import { addToPool, createPool, getActivePool } from '@/lib/services/stock-pool';
import { getShanghaiDateString } from '@/lib/utils/date';

type StrategyPageClientProps = {
  initialTab?: StrategyTab;
  demoMode?: boolean;
  mockMode?: DragonHeadMode;
};

type StrategyTab = 'dragonHead' | 'tdx' | 'limitUp';

const STRATEGY_TAB_STORAGE_KEY = 'qimen-strategy-active-tab';
const STRATEGY_TAB_CHANGE_EVENT = 'qimen-strategy-tab-change';

const STRATEGY_TABS: Array<{
  id: StrategyTab;
  label: string;
  mobileLabel: string;
  mobileHint: string;
  caption: string;
}> = [
  {
    id: 'dragonHead',
    label: '龙头博弈',
    mobileLabel: '龙头博弈',
    mobileHint: '主线切换',
    caption: '主线切换 + 动态仓位 + 人工复核',
  },
  {
    id: 'tdx',
    label: '通达信美柱美阳阳',
    mobileLabel: 'TDX 扫描',
    mobileHint: '全市场',
    caption: 'TDX 逐行翻译 + 全市场扫描',
  },
  {
    id: 'limitUp',
    label: '涨停板筛选',
    mobileLabel: '涨停回溯',
    mobileHint: '近 30 日',
    caption: '近 30 日涨停信号 + 股票池入口',
  },
];

function isStrategyTab(value: string | null): value is StrategyTab {
  return value === 'dragonHead' || value === 'tdx' || value === 'limitUp';
}

function subscribeToStrategyTab(onStoreChange: () => void) {
  function handleStorage(event: StorageEvent) {
    if (event.key === STRATEGY_TAB_STORAGE_KEY) {
      onStoreChange();
    }
  }

  window.addEventListener('storage', handleStorage);
  window.addEventListener(STRATEGY_TAB_CHANGE_EVENT, onStoreChange);

  return () => {
    window.removeEventListener('storage', handleStorage);
    window.removeEventListener(STRATEGY_TAB_CHANGE_EVENT, onStoreChange);
  };
}

export function StrategyPageClient({ initialTab, demoMode = false, mockMode }: StrategyPageClientProps) {
  const { dragonHeadConfigOverride } = useWorkspaceSettings();
  const defaultTab: StrategyTab = demoMode ? 'dragonHead' : 'tdx';
  const persistedTab = useSyncExternalStore(
    subscribeToStrategyTab,
    () => {
      const storedTab = window.localStorage.getItem(STRATEGY_TAB_STORAGE_KEY);
      return isStrategyTab(storedTab) ? storedTab : defaultTab;
    },
    () => defaultTab,
  );
  const [selectedTab, setSelectedTab] = useState<StrategyTab | null>(initialTab ?? null);
  const activeTab = selectedTab ?? persistedTab;
  const [activePool, setActivePool] = useState(() => getActivePool());
  const [toastMessage, setToastMessage] = useToast();
  const activeTabMeta = STRATEGY_TABS.find((item) => item.id === activeTab) ?? STRATEGY_TABS[0];

  function selectTab(tabId: StrategyTab, moveFocus = false) {
    setSelectedTab(tabId);
    window.localStorage.setItem(STRATEGY_TAB_STORAGE_KEY, tabId);
    window.dispatchEvent(new Event(STRATEGY_TAB_CHANGE_EVENT));

    if (moveFocus) {
      document.getElementById(`${tabId}-tab`)?.focus();
    }
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, tabId: StrategyTab) {
    const currentIndex = STRATEGY_TABS.findIndex((item) => item.id === tabId);
    let nextIndex = currentIndex;

    if (event.key === 'ArrowRight') {
      nextIndex = (currentIndex + 1) % STRATEGY_TABS.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (currentIndex - 1 + STRATEGY_TABS.length) % STRATEGY_TABS.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = STRATEGY_TABS.length - 1;
    } else {
      return;
    }

    event.preventDefault();
    selectTab(STRATEGY_TABS[nextIndex]!.id, true);
  }

  function ensureActivePool() {
    return getActivePool() ?? createPool('策略观察池', []);
  }

  function commitPoolStocks(stocks: PoolStock[]) {
    const targetPool = ensureActivePool();
    const updatedPool = addToPool(targetPool.id, stocks) ?? targetPool;

    setActivePool(updatedPool);
    setToastMessage(`已将 ${stocks.length} 只股票加入 ${updatedPool.name}。`);
  }

  function mapTdxStockToPool(item: TdxScanResult): PoolStock {
    const addDate = getShanghaiDateString();
    const tdxSignalType =
      item.meiZhu && item.meiYangYang
        ? 'both'
        : item.meiYangYang
          ? 'meiYangYang'
          : 'meiZhu';
    const addSource =
      item.meiZhu && item.meiYangYang
        ? `美柱 + 美阳阳共振 / 信号日 ${item.signalDate}`
        : item.meiYangYang
          ? `美阳阳扫描 / 信号日 ${item.signalDate}`
          : `美柱扫描 / 信号日 ${item.signalDate}`;

    return {
      stockCode: item.stockCode,
      stockName: item.stockName,
      market: item.market,
      addReason: 'tdx_signal',
      addDate,
      addSource,
      tdxSignalType,
    };
  }

  function mapLimitUpStockToPool(item: LimitUpStock): PoolStock {
    const addDate = getShanghaiDateString();

    return {
      stockCode: item.stockCode,
      stockName: item.stockName,
      market: item.market,
      addReason: 'limit_up',
      addDate,
      addSource: `近 30 日涨停 ${item.limitUpCount} 次 / 最近涨停 ${item.lastLimitUpDate}`,
      limitUpCount: item.limitUpCount,
    };
  }

  function mapDragonHeadStockToPool(item: DragonHeadCandidate): PoolStock {
    const addDate = getShanghaiDateString();

    return {
      stockCode: item.stockCode,
      stockName: item.stockName,
      market: item.market,
      addReason: 'dragon_head',
      addDate,
      addSource: `龙头博弈 / ${item.strength.score} 分 / ${item.signalTags.join('、')}`,
      dragonHeadTags: item.signalTags,
      dragonHeadReview: {
        strengthScore: item.strength.score,
        confidence: item.strength.confidence,
        missingFactors: item.strength.missingFactors,
        reviewFlags: item.reviewFlags,
        manualStatus: 'pending',
      },
    };
  }

  return (
    <section className="workbench-page" data-testid="strategy-page">
      <header className="workbench-page-header">
        <div>
          <p className="mystic-section-label">策略选股</p>
          <h2>多策略选股工作台</h2>
          <p>
            根据数据可用性选择龙头强度、TDX 信号或涨停回溯，结果可以直接加入股票池继续复核。
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <span className="mystic-chip">{demoMode ? '演示数据模式' : '数据按需加载'}</span>
          <span className="mystic-chip">三种策略</span>
          <span className="mystic-chip">结果可直接入池</span>
          <Link className="mystic-chip" href="/stock-pool">
            {activePool
              ? `${activePool.name} / ${activePool.stocks.length} 只`
              : '首次加入时自动创建观察池'}
          </Link>
        </div>
      </header>

      <div className="mt-6">
        <div
          aria-label="策略工作台切换"
          className="grid grid-cols-2 gap-2 rounded-[1.5rem] border border-white/10 bg-white/5 p-2 sm:flex sm:flex-wrap sm:gap-3"
          role="tablist"
        >
          {STRATEGY_TABS.map((tab) => {
            const isActive = activeTab === tab.id;

            return (
              <button
                aria-label={tab.label}
                aria-controls={`${tab.id}-panel`}
                aria-selected={isActive}
                className={`workbench-tab min-h-[4.5rem] px-4 py-3 text-left sm:flex-1 sm:px-4 sm:py-[0.7rem] ${isActive ? 'is-active' : ''}`}
                id={`${tab.id}-tab`}
                key={tab.id}
                onClick={() => selectTab(tab.id)}
                onKeyDown={(event) => handleTabKeyDown(event, tab.id)}
                role="tab"
                tabIndex={isActive ? 0 : -1}
                type="button"
              >
                <span className="block sm:hidden">
                  <span className="block text-sm font-semibold">{tab.mobileLabel}</span>
                  <span className="mt-1 block text-[0.72rem] leading-4 text-current/70">
                    {tab.mobileHint}
                  </span>
                </span>
                <span className="hidden sm:block">
                  <span className="block text-base font-semibold">{tab.label}</span>
                  <span className="mt-1 block text-xs leading-5 text-current/70">{tab.caption}</span>
                </span>
              </button>
            );
          })}
        </div>
        <div
          className="mt-3 rounded-[1.15rem] border border-white/10 bg-black/10 px-4 py-3 text-sm text-[var(--text-secondary)] sm:hidden"
          data-testid="strategy-mobile-tab-caption"
        >
          {activeTabMeta.caption}
        </div>

        <div className="mt-6">
          <div
            aria-labelledby="dragonHead-tab"
            hidden={activeTab !== 'dragonHead'}
            id="dragonHead-panel"
            role="tabpanel"
          >
            <DragonHeadPanel
              activePoolName={activePool?.name}
              demoMode={demoMode}
              dragonHeadConfig={dragonHeadConfigOverride}
              mockMode={mockMode}
              onAddAllStocks={(items) => commitPoolStocks(items.map(mapDragonHeadStockToPool))}
              onAddStock={(item) => commitPoolStocks([mapDragonHeadStockToPool(item)])}
              poolStockCodes={activePool?.stocks.map((stock) => stock.stockCode)}
            />
          </div>
          <div
            aria-labelledby="tdx-tab"
            hidden={activeTab !== 'tdx'}
            id="tdx-panel"
            role="tabpanel"
          >
            <TdxScanPanel
              activePoolName={activePool?.name}
              demoMode={demoMode}
              onAddAllStocks={(items) => commitPoolStocks(items.map(mapTdxStockToPool))}
              onAddStock={(item) => commitPoolStocks([mapTdxStockToPool(item)])}
              poolStockCodes={activePool?.stocks.map((stock) => stock.stockCode)}
            />
          </div>
          <div
            aria-labelledby="limitUp-tab"
            hidden={activeTab !== 'limitUp'}
            id="limitUp-panel"
            role="tabpanel"
          >
            <LimitUpPanel
              activePoolName={activePool?.name}
              demoMode={demoMode}
              onAddAllStocks={(items) => commitPoolStocks(items.map(mapLimitUpStockToPool))}
              onAddStock={(item) => commitPoolStocks([mapLimitUpStockToPool(item)])}
              poolStockCodes={activePool?.stocks.map((stock) => stock.stockCode)}
            />
          </div>
        </div>
      </div>

      {toastMessage ? (
        <div className="workbench-toast" role="status">
          {toastMessage}
        </div>
      ) : null}
    </section>
  );
}
