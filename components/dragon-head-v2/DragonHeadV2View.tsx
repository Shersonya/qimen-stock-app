'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { ErrorNotice } from '@/components/ErrorNotice';
import {
  AuctionTab,
  FinalDragonTab,
  IntradayTab,
  SignalOrPreTab,
} from '@/components/dragon-head-v2/FunnelTables';
import { NewsRatingTab } from '@/components/dragon-head-v2/NewsRatingTab';
import {
  ReviewOverviewTab,
  type DragonV2SubTab,
} from '@/components/dragon-head-v2/ReviewOverviewTab';
import { SentimentRibbon } from '@/components/dragon-head-v2/SentimentRibbon';
import { requestDragonHeadV2Snapshot } from '@/lib/client-api';
import type { DragonHeadCandidate } from '@/lib/contracts/dragon-head';
import type { DragonHeadV2Snapshot } from '@/lib/contracts/dragon-head-v2';
import type { ApiError } from '@/lib/contracts/qimen';
import type { StockPool } from '@/lib/contracts/strategy';
import {
  getAutoSyncDragonPoolEnabled,
  setAutoSyncDragonPoolEnabled,
  syncDragonHeadChanlunToPool,
} from '@/lib/services/stock-pool';
import { toApiError } from '@/lib/utils/api-error';

type DragonHeadV2ViewProps = {
  poolCodeSet: Set<string>;
  onAddStock: (candidate: DragonHeadCandidate) => void;
  onAddAllStocks: (candidates: DragonHeadCandidate[]) => void;
  onPoolSynced?: (pool: StockPool) => void;
};

const SUB_TABS: Array<{ id: DragonV2SubTab; label: string; shortLabel: string }> = [
  { id: 'overview', label: '复盘总览（盘前/盘后）', shortLabel: '复盘总览' },
  { id: 'news', label: '☆ 消息评级', shortLabel: '☆ 消息' },
  { id: 'fly', label: '① 飞龙潜渊', shortLabel: '① 潜渊' },
  { id: 'pre', label: '② 盘前寻龙', shortLabel: '② 寻龙' },
  { id: 'auction', label: '③ 竞价辨龙', shortLabel: '③ 竞价' },
  { id: 'intraday', label: '④ 盘中追龙', shortLabel: '④ 追龙' },
  { id: 'final', label: '⑤ 飞龙在天 & 6年纪律', shortLabel: '⑤ 终选' },
];

export function DragonHeadV2View({
  poolCodeSet,
  onAddStock,
  onAddAllStocks,
  onPoolSynced,
}: DragonHeadV2ViewProps) {
  const [activeTab, setActiveTab] = useState<DragonV2SubTab>('overview');
  const [requestMode, setRequestMode] = useState<'auto' | 't1'>('auto');
  const [snapshot, setSnapshot] = useState<DragonHeadV2Snapshot | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [autoSyncEnabled, setAutoSyncEnabled] = useState<boolean>(() =>
    getAutoSyncDragonPoolEnabled(),
  );
  const [autoSyncSummary, setAutoSyncSummary] = useState<string | null>(null);
  const hasSnapshotRef = useRef(false);
  const autoSyncedAsOfRef = useRef<string | null>(null);

  const runPoolSync = useCallback(
    (
      nextSnapshot: DragonHeadV2Snapshot,
      options: { force?: boolean; respectPreference?: boolean } = {},
    ) => {
      const result = syncDragonHeadChanlunToPool(nextSnapshot, {
        force: options.force,
        respectPreference: options.respectPreference ?? true,
      });
      if (result.synced && result.pool) {
        onPoolSynced?.(result.pool);
        autoSyncedAsOfRef.current = result.asOf;
        setAutoSyncSummary(
          `已按 ${result.asOf} 同步 Top ${result.totalSelected} 龙头×缠论标的至「${result.pool.name}」（新增 ${result.addedCount} / 刷新 ${result.updatedCount}，严格去重）`,
        );
      }
      return result;
    },
    [onPoolSynced],
  );

  const loadSnapshot = useCallback(async (mode: 'auto' | 't1', refresh = false) => {
    if (hasSnapshotRef.current) {
      setIsRefreshing(true);
    } else {
      setIsLoading(true);
    }
    setError(null);

    try {
      const data = await requestDragonHeadV2Snapshot({ mode, refresh });
      hasSnapshotRef.current = true;
      setSnapshot(data);
    } catch (nextError) {
      setError(
        toApiError(nextError, 'API_ERROR', '龙头博弈数据加载失败，请点击重试。'),
      );
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadSnapshot(requestMode, false);
  }, [loadSnapshot, requestMode]);

  useEffect(() => {
    if (!snapshot || !autoSyncEnabled) {
      return;
    }
    if (autoSyncedAsOfRef.current === `${snapshot.asOf}:${snapshot.generatedAt}`) {
      return;
    }
    const result = runPoolSync(snapshot, { respectPreference: true });
    if (result.synced) {
      autoSyncedAsOfRef.current = `${snapshot.asOf}:${snapshot.generatedAt}`;
    }
  }, [autoSyncEnabled, runPoolSync, snapshot]);

  function handleToggleAutoSync() {
    const next = !autoSyncEnabled;
    setAutoSyncDragonPoolEnabled(next);
    setAutoSyncEnabled(next);
    if (next && snapshot) {
      const result = runPoolSync(snapshot, { respectPreference: false });
      if (result.synced) {
        setFeedback(`已恢复龙头×缠论自动入池，并同步 ${result.asOf} 精选 Top ${result.totalSelected}。`);
      }
    } else {
      setAutoSyncSummary('自动入池已暂停；点击「立即同步今日精选」仍可手动触发同步。');
      setFeedback('已暂停龙头×缠论自动入池，原有股票池记录保持不变。');
    }
  }

  function handleSyncNow() {
    if (!snapshot) return;
    const result = runPoolSync(snapshot, { force: true, respectPreference: false });
    if (result.synced && result.pool) {
      setFeedback(
        `已立即同步 ${result.asOf} 龙头×缠论精选至「${result.pool.name}」（新增 ${result.addedCount} / 原位刷新 ${result.updatedCount}）。`,
      );
    } else {
      setFeedback('当前快照暂无可同步的龙头×缠论候选标的。');
    }
  }

  function handleAddSingle(candidate: DragonHeadCandidate) {
    onAddStock(candidate);
    setFeedback(`已将 ${candidate.stockCode} ${candidate.stockName} 加入奇门股票池，可前往「股票池」一键批量排盘复核。`);
  }

  function handleAddBatch(candidates: DragonHeadCandidate[], label: string) {
    if (candidates.length === 0) return;
    onAddAllStocks(candidates);
    setFeedback(`已批量加入 ${candidates.length} 只（${label}）至奇门股票池。`);
  }

  if (isLoading && !snapshot) {
    return (
      <div className="mt-5 space-y-4" data-testid="dragon-v2-skeleton">
        <div
          className="animate-pulse rounded-[14px] border p-5"
          style={{ background: 'var(--paper)', borderColor: 'var(--stroke)' }}
        >
          <div className="h-5 w-48 rounded" style={{ background: 'var(--lift)' }} />
          <div className="mt-4 grid gap-3 sm:grid-cols-4">
            {[0, 1, 2, 3].map((k) => (
              <div className="h-16 rounded-lg" key={k} style={{ background: 'var(--lift)' }} />
            ))}
          </div>
        </div>
        <div
          className="animate-pulse rounded-[14px] border p-5"
          style={{ background: 'var(--paper)', borderColor: 'var(--stroke)' }}
        >
          <div className="h-4 w-64 rounded" style={{ background: 'var(--lift)' }} />
          <div className="mt-3 space-y-2">
            {[0, 1, 2, 3, 4].map((k) => (
              <div className="h-10 rounded-lg" key={k} style={{ background: 'var(--lift)' }} />
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (error && !snapshot) {
    return (
      <div className="mt-5 space-y-3" data-testid="dragon-v2-error">
        <ErrorNotice error={error} title="龙头博弈数据加载失败" />
        <button
          className="mystic-button-primary px-4 py-2 text-sm"
          onClick={() => void loadSnapshot(requestMode, true)}
          type="button"
        >
          重新加载
        </button>
      </div>
    );
  }

  if (!snapshot) return null;

  return (
    <div className="mt-5 space-y-4" data-testid="dragon-head-native-v2">
      <SentimentRibbon
        autoSyncEnabled={autoSyncEnabled}
        autoSyncSummary={autoSyncSummary}
        isRefreshing={isRefreshing}
        onChangeMode={(nextMode) => setRequestMode(nextMode)}
        onRefresh={() => void loadSnapshot(requestMode, true)}
        onSyncNow={handleSyncNow}
        onToggleAutoSync={handleToggleAutoSync}
        requestMode={requestMode}
        snapshot={snapshot}
      />

      {error ? <ErrorNotice error={error} title="本次刷新失败（当前展示最近一次成功快照）" /> : null}

      {feedback ? (
        <div
          className="rounded-xl border px-3.5 py-2.5 text-xs font-medium"
          data-testid="dragon-v2-feedback"
          role="status"
          style={{
            background: 'var(--tint)',
            borderColor: 'var(--jade)',
            color: 'var(--jade)',
          }}
        >
          {feedback}
        </div>
      ) : null}

      {/* 7 Sub-tabs */}
      <div
        aria-label="龙头博弈五级漏斗与消息评级"
        className="flex gap-1.5 overflow-x-auto rounded-xl border p-1.5"
        role="tablist"
        style={{ background: 'var(--lift)', borderColor: 'var(--stroke)' }}
      >
        {SUB_TABS.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              aria-selected={isActive}
              className="shrink-0 rounded-lg border px-3 py-2 text-xs font-medium transition-colors"
              data-testid={`dragon-v2-tab-${tab.id}`}
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              role="tab"
              style={
                isActive
                  ? { background: 'var(--tint)', borderColor: 'var(--jade)', color: 'var(--jade)' }
                  : { background: 'transparent', borderColor: 'transparent', color: 'var(--text-secondary)' }
              }
              type="button"
            >
              <span className="hidden sm:inline">{tab.label}</span>
              <span className="sm:hidden">{tab.shortLabel}</span>
            </button>
          );
        })}
      </div>

      {/* Active sub-tab panel */}
      <div>
        {activeTab === 'overview' ? (
          <ReviewOverviewTab
            onAddBatch={handleAddBatch}
            onAddStock={handleAddSingle}
            onSelectTab={setActiveTab}
            poolCodeSet={poolCodeSet}
            snapshot={snapshot}
          />
        ) : null}
        {activeTab === 'news' ? (
          <NewsRatingTab
            onAddBatch={handleAddBatch}
            onAddStock={handleAddSingle}
            poolCodeSet={poolCodeSet}
            snapshot={snapshot}
          />
        ) : null}
        {activeTab === 'fly' ? (
          <SignalOrPreTab
            onAddBatch={handleAddBatch}
            onAddStock={handleAddSingle}
            poolCodeSet={poolCodeSet}
            snapshot={snapshot}
            stage="fly"
          />
        ) : null}
        {activeTab === 'pre' ? (
          <SignalOrPreTab
            onAddBatch={handleAddBatch}
            onAddStock={handleAddSingle}
            poolCodeSet={poolCodeSet}
            snapshot={snapshot}
            stage="pre"
          />
        ) : null}
        {activeTab === 'auction' ? (
          <AuctionTab
            onAddBatch={handleAddBatch}
            onAddStock={handleAddSingle}
            poolCodeSet={poolCodeSet}
            snapshot={snapshot}
          />
        ) : null}
        {activeTab === 'intraday' ? (
          <IntradayTab
            onAddBatch={handleAddBatch}
            onAddStock={handleAddSingle}
            poolCodeSet={poolCodeSet}
            snapshot={snapshot}
          />
        ) : null}
        {activeTab === 'final' ? (
          <FinalDragonTab
            onAddBatch={handleAddBatch}
            onAddStock={handleAddSingle}
            poolCodeSet={poolCodeSet}
            snapshot={snapshot}
          />
        ) : null}
      </div>
    </div>
  );
}
