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
import { toApiError } from '@/lib/utils/api-error';

type DragonHeadV2ViewProps = {
  poolCodeSet: Set<string>;
  onAddStock: (candidate: DragonHeadCandidate) => void;
  onAddAllStocks: (candidates: DragonHeadCandidate[]) => void;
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
}: DragonHeadV2ViewProps) {
  const [activeTab, setActiveTab] = useState<DragonV2SubTab>('overview');
  const [requestMode, setRequestMode] = useState<'auto' | 't1'>('auto');
  const [snapshot, setSnapshot] = useState<DragonHeadV2Snapshot | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const hasSnapshotRef = useRef(false);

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
        toApiError(nextError, 'API_ERROR', '龙头博弈原生数据加载失败，请点击重试或切换 V1 独立看板。'),
      );
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadSnapshot(requestMode, false);
  }, [loadSnapshot, requestMode]);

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
        isRefreshing={isRefreshing}
        onChangeMode={(nextMode) => setRequestMode(nextMode)}
        onRefresh={() => void loadSnapshot(requestMode, true)}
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
