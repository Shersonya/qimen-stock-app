'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';

import { BatchDiagnosisPanel } from '@/components/BatchDiagnosisPanel';
import { DiagnosisCompareTable } from '@/components/DiagnosisCompareTable';
import { ErrorNotice } from '@/components/ErrorNotice';
import { PoolManagerPanel } from '@/components/PoolManagerPanel';
import { PremarketSplitCapPanel } from '@/components/PremarketSplitCapPanel';
import { useWorkspaceSettings } from '@/components/providers/WorkspaceSettingsProvider';
import { useIsMobileViewport } from '@/components/useIsMobileViewport';
import {
  evaluateV3SentimentFromDragonSnapshot,
  type AShareV3SentimentEvaluation,
} from '@/lib/chanlun/backtest';
import { requestBatchDiagnosis, requestDragonHeadV2Snapshot } from '@/lib/client-api';
import type { DragonHeadV2Snapshot } from '@/lib/contracts/dragon-head-v2';
import { useToast } from '@/lib/hooks/use-toast';
import type { ApiError } from '@/lib/contracts/qimen';
import {
  buildPremarketSplitCapFromDragonSnapshot,
  computePremarketQimen0930,
  getDemoPremarketSplitCapReport,
  resolveNextTradingWeekday,
  type PremarketWatchItem,
} from '@/lib/premarket/splitcap';
import { getShanghaiDateString } from '@/lib/utils/date';
import {
  type BatchDiagnosisProgress,
  type ComparisonTableData,
  type DragonHeadManualReviewStatus,
  type PoolStockDiagnosis,
  type PoolSnapshot,
  type StockPool,
  MAX_BATCH_DIAGNOSIS_STOCKS_PER_RUN,
} from '@/lib/contracts/strategy';
import { planBatchDiagnosisRequests } from '@/lib/batch-diagnosis-plan';
import { getDemoStockPools } from '@/lib/demo-fixtures';
import { isDiagnosisStale } from '@/lib/services/batch-diagnosis';
import {
  cleanupExpiredData,
  createPool,
  deletePool,
  exportPool,
  getActivePool,
  getAllPools,
  getAutoSyncDragonPoolEnabled,
  getLastAutoSyncDragonPoolAsOf,
  getSnapshots,
  importPool,
  removeFromPool,
  restoreRemovedStock,
  saveSnapshot,
  setActivePool,
  setAutoSyncDragonPoolEnabled,
  syncDragonHeadChanlunToPool,
  addToPool,
} from '@/lib/services/stock-pool';
import { toApiError } from '@/lib/utils/api-error';
import { buildChanlunPath, buildDiagnosisPath } from '@/lib/ui';

type StockPoolPageClientProps = {
  demoMode?: boolean;
};

type MobileSection = 'manager' | 'diagnosis' | 'history';

type SnapshotComparison = {
  added: string[];
  removed: string[];
};

function downloadFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');

  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

function sanitizeFileName(value: string) {
  return value.replace(/[^\w\u4e00-\u9fa5-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
}

function formatDateLabel(value?: string) {
  if (!value) {
    return '--';
  }

  const parsed = new Date(value);

  if (Number.isNaN(parsed.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(parsed);
}

function createComparisonTableData(pool: StockPool | null): ComparisonTableData {
  const items = (pool?.stocks ?? [])
    .filter(
      (
        stock,
      ): stock is StockPool['stocks'][number] & {
        diagnosisResult: NonNullable<StockPool['stocks'][number]['diagnosisResult']>;
      } => Boolean(stock.diagnosisResult),
    )
    .map((stock) => ({
      stockCode: stock.stockCode,
      stockName: stock.stockName,
      rating: stock.diagnosisResult.rating,
      totalScore: stock.diagnosisResult.totalScore,
      riskLevel: stock.diagnosisResult.riskLevel,
      action: stock.diagnosisResult.action,
      actionLabel: stock.diagnosisResult.actionLabel,
      successProbability: stock.diagnosisResult.successProbability,
      confidenceBasis: stock.diagnosisResult.confidenceBasis,
      actionBasis: stock.diagnosisResult.actionBasis,
      summary: stock.diagnosisResult.summary,
      diagnosisTime: stock.diagnosisResult.diagnosisTime,
      stale: isDiagnosisStale(stock.diagnosisResult.diagnosisTime),
    }))
    .sort((left, right) => right.totalScore - left.totalScore);

  return {
    generatedAt: pool?.updatedAt ?? new Date().toISOString(),
    sortBy: 'totalScore',
    items,
  };
}

function createSnapshotComparison(
  pool: StockPool | null,
  snapshot: PoolSnapshot | null,
): SnapshotComparison | null {
  if (!pool || !snapshot) {
    return null;
  }

  const currentCodes = new Set(pool.stocks.map((stock) => stock.stockCode));
  const snapshotCodes = new Set(snapshot.stocks.map((stock) => stock.stockCode));

  return {
    added: pool.stocks
      .filter((stock) => !snapshotCodes.has(stock.stockCode))
      .map((stock) => `${stock.stockCode} ${stock.stockName}`),
    removed: snapshot.stocks
      .filter((stock) => !currentCodes.has(stock.stockCode))
      .map((stock) => `${stock.stockCode} ${stock.stockName}`),
  };
}

export function StockPoolPageClient({
  demoMode = false,
}: StockPoolPageClientProps) {
  const pathname = usePathname();
  const { patternConfigOverride } = useWorkspaceSettings();
  const [pools, setPools] = useState<StockPool[]>([]);
  const [activePool, setActivePoolState] = useState<StockPool | null>(null);
  const [snapshots, setSnapshots] = useState<PoolSnapshot[]>([]);
  const [selectedCodes, setSelectedCodes] = useState<string[]>([]);
  const [selectedSnapshotId, setSelectedSnapshotId] = useState<string>('');
  const [newPoolName, setNewPoolName] = useState('策略观察池');
  const [importValue, setImportValue] = useState('');
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [toastMessage, setToastMessage] = useToast();
  const [error, setError] = useState<ApiError | null>(null);
  const [diagnosisError, setDiagnosisError] = useState<ApiError | null>(null);
  const [progress, setProgress] = useState<BatchDiagnosisProgress | null>(null);
  const [isRunningDiagnosis, setIsRunningDiagnosis] = useState(false);
  const [lastRemoval, setLastRemoval] = useState<{
    poolId: string;
    stockCodes: string[];
  } | null>(null);
  const [mobileSection, setMobileSection] = useState<MobileSection>('manager');
  const [autoSyncEnabled, setAutoSyncEnabled] = useState<boolean>(true);
  const [isSyncingDragonPool, setIsSyncingDragonPool] = useState(false);
  const [lastSyncAsOf, setLastSyncAsOf] = useState<string | null>(null);
  const [v3RegimeSummary, setV3RegimeSummary] = useState<AShareV3SentimentEvaluation | null>(null);
  const [dragonSnapshot, setDragonSnapshot] = useState<DragonHeadV2Snapshot | null>(null);
  const [premarketMaxPerSector, setPremarketMaxPerSector] = useState<number>(2);
  const [isLoadingPremarket, setIsLoadingPremarket] = useState<boolean>(false);
  const hasAutoSyncedOnMountRef = useRef(false);
  const isMobileViewport = useIsMobileViewport();

  const syncPoolState = useCallback((seedDemo = false) => {
    cleanupExpiredData();

    if (seedDemo && getAllPools().length === 0) {
      for (const pool of getDemoStockPools()) {
        importPool(JSON.stringify(pool));
      }

      const seededActivePool = getActivePool();

      if (seededActivePool && getSnapshots(seededActivePool.id).length === 0) {
        saveSnapshot(seededActivePool.id);
      }
    }

    const nextPools = getAllPools();
    const nextActivePool = getActivePool();
    const nextSnapshots = nextActivePool
      ? [...getSnapshots(nextActivePool.id)].sort(
          (left, right) => Date.parse(right.timestamp) - Date.parse(left.timestamp),
        )
      : [];

    setPools(nextPools);
    setActivePoolState(nextActivePool);
    setSnapshots(nextSnapshots);
    setAutoSyncEnabled(getAutoSyncDragonPoolEnabled());
    setLastSyncAsOf(getLastAutoSyncDragonPoolAsOf());
    setSelectedCodes((current) =>
      current.filter((stockCode) =>
        Boolean(nextActivePool?.stocks.some((stock) => stock.stockCode === stockCode)),
      ),
    );
    setSelectedSnapshotId((current) => {
      if (!nextSnapshots.length) {
        return '';
      }

      return nextSnapshots.some((snapshot) => snapshot.snapshotId === current)
        ? current
        : nextSnapshots[0]!.snapshotId;
    });
  }, []);

  const loadPremarketSnapshotOnly = useCallback(async () => {
    if (typeof requestDragonHeadV2Snapshot !== 'function') {
      return;
    }

    setIsLoadingPremarket(true);
    try {
      const snapshot = await requestDragonHeadV2Snapshot({ mode: 'auto' });
      setDragonSnapshot(snapshot);
      if (snapshot?.sentiment) {
        setV3RegimeSummary(evaluateV3SentimentFromDragonSnapshot(snapshot, '10cm'));
      }
    } catch {
      // Keep fallback Qimen telemetry visible when snapshot endpoint is unavailable.
    } finally {
      setIsLoadingPremarket(false);
    }
  }, []);

  const syncTodayDragonChanlun = useCallback(
    async (options: { force?: boolean; silent?: boolean } = {}) => {
      if (typeof requestDragonHeadV2Snapshot !== 'function') {
        return;
      }

      setIsSyncingDragonPool(true);
      setIsLoadingPremarket(true);
      try {
        const snapshot = await requestDragonHeadV2Snapshot({ mode: 'auto' });
        setDragonSnapshot(snapshot);
        if (snapshot?.sentiment) {
          setV3RegimeSummary(evaluateV3SentimentFromDragonSnapshot(snapshot, '10cm'));
        }
        const result = syncDragonHeadChanlunToPool(snapshot, {
          force: options.force,
          respectPreference: !options.force,
        });
        syncPoolState();
        if (result.synced && result.pool) {
          setLastSyncAsOf(result.asOf);
          if (!options.silent) {
            setToastMessage(
              `已同步 ${result.asOf} 龙头×缠论精选 Top ${result.totalSelected} 至「${result.pool.name}」（新增 ${result.addedCount} / 刷新 ${result.updatedCount}）。`,
            );
          }
        } else if (!options.silent) {
          setToastMessage('当前快照暂无新的龙头×缠论标的需要同步。');
        }
      } catch (nextError) {
        if (!options.silent) {
          setError(
            toApiError(nextError, 'API_ERROR', '同步今日龙头×缠论精选失败，请稍后重试。'),
          );
        }
      } finally {
        setIsSyncingDragonPool(false);
        setIsLoadingPremarket(false);
      }
    },
    [setToastMessage, syncPoolState],
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      syncPoolState(demoMode);
      if (
        !demoMode &&
        !hasAutoSyncedOnMountRef.current &&
        typeof requestDragonHeadV2Snapshot === 'function'
      ) {
        hasAutoSyncedOnMountRef.current = true;
        if (getAutoSyncDragonPoolEnabled()) {
          void syncTodayDragonChanlun({ force: false, silent: true });
        } else {
          void loadPremarketSnapshotOnly();
        }
      }
    }, 0);

    return () => {
      window.clearTimeout(timer);
    };
  }, [demoMode, loadPremarketSnapshotOnly, syncPoolState, syncTodayDragonChanlun]);

  function handleToggleAutoSync() {
    const next = !autoSyncEnabled;
    setAutoSyncDragonPoolEnabled(next);
    setAutoSyncEnabled(next);
    if (next) {
      showToast('已开启龙头×缠论自动入池。');
      void syncTodayDragonChanlun({ force: false, silent: false });
    } else {
      showToast('已暂停龙头×缠论自动入池，仍可随时点击「立即同步今日精选」。');
    }
  }

  const comparisonData = useMemo(() => createComparisonTableData(activePool), [activePool]);
  const staleCount = useMemo(
    () => comparisonData.items.filter((item) => item.stale).length,
    [comparisonData.items],
  );
  const selectedSnapshot = useMemo(
    () => snapshots.find((snapshot) => snapshot.snapshotId === selectedSnapshotId) ?? null,
    [selectedSnapshotId, snapshots],
  );
  const snapshotComparison = useMemo(
    () => createSnapshotComparison(activePool, selectedSnapshot),
    [activePool, selectedSnapshot],
  );
  const fallbackPremarketQimen = useMemo(
    () => computePremarketQimen0930(resolveNextTradingWeekday(getShanghaiDateString())),
    [],
  );
  const premarketReport = useMemo(() => {
    if (dragonSnapshot) {
      return buildPremarketSplitCapFromDragonSnapshot(dragonSnapshot, {
        maxPerSector: premarketMaxPerSector,
      });
    }
    if (demoMode) {
      return getDemoPremarketSplitCapReport({
        maxPerSector: premarketMaxPerSector,
      });
    }
    return null;
  }, [demoMode, dragonSnapshot, premarketMaxPerSector]);
  const pooledCodes = useMemo(
    () => new Set((activePool?.stocks ?? []).map((stock) => stock.stockCode)),
    [activePool],
  );

  function handleAddPremarketStock(item: PremarketWatchItem) {
    withPoolRefresh(() => {
      const targetPool = getActivePool() ?? createPool('盘前08:50观察池', []);
      const asOf = premarketReport?.asOfDate ?? getShanghaiDateString();
      addToPool(targetPool.id, [
        {
          stockCode: item.code,
          stockName: item.name,
          market: item.market,
          addReason: 'manual',
          addDate: asOf,
          addedAsOf: asOf,
          addSource: `盘前08:50 · ${item.sizeLabel} · ${item.chanlunTag}`,
          ...(item.chanlunGraft ? { chanlunGraft: item.chanlunGraft } : {}),
        },
      ]);
    }, `已将 ${item.code} ${item.name} 加入当前观察池。`);
  }

  function showToast(message: string) {
    setToastMessage(message);
  }

  function withPoolRefresh(action: () => void, successMessage?: string) {
    try {
      setError(null);
      action();
      syncPoolState();

      if (successMessage) {
        showToast(successMessage);
      }
    } catch (nextError) {
      setError(toApiError(nextError, 'API_ERROR', '股票池操作失败，请稍后重试。'));
    }
  }

  function handleCreatePool() {
    withPoolRefresh(() => {
      const pool = createPool(newPoolName, []);

      setNewPoolName(`${pool.name}-扩展池`);
    }, '已创建新的空股票池。');
  }

  function handleSelectPool(poolId: string) {
    withPoolRefresh(() => {
      setActivePool(poolId);
    });
  }

  function handleDeletePool() {
    if (!activePool) {
      return;
    }

    if (!window.confirm(`确认删除股票池“${activePool.name}”吗？`)) {
      return;
    }

    withPoolRefresh(() => {
      deletePool(activePool.id);
    }, '已删除当前股票池。');
  }

  function handleExportPool() {
    if (!activePool) {
      return;
    }

    try {
      setError(null);

      const payload = exportPool(activePool.id);
      const filename = `${sanitizeFileName(activePool.name) || 'stock-pool'}-${new Date()
        .toISOString()
        .slice(0, 10)}.json`;

      downloadFile(filename, payload, 'application/json;charset=utf-8');
      showToast('已导出当前股票池 JSON。');
    } catch (nextError) {
      setError(toApiError(nextError, 'API_ERROR', '导出股票池失败，请稍后重试。'));
    }
  }

  function handleImportPool() {
    if (!importValue.trim()) {
      setError({
        code: 'API_ERROR',
        message: '请先粘贴股票池 JSON，再执行导入。',
      });
      return;
    }

    withPoolRefresh(() => {
      importPool(importValue);
      setImportValue('');
      setIsImportOpen(false);
    }, '已导入股票池 JSON。');
  }

  function handleSaveSnapshot() {
    if (!activePool) {
      return;
    }

    withPoolRefresh(() => {
      saveSnapshot(activePool.id);
    }, '已保存当前股票池快照。');
  }

  function handleToggleStock(stockCode: string) {
    setSelectedCodes((current) =>
      current.includes(stockCode)
        ? current.filter((item) => item !== stockCode)
        : [...current, stockCode],
    );
  }

  function handleToggleAll() {
    if (!activePool?.stocks.length) {
      setSelectedCodes([]);
      return;
    }

    setSelectedCodes((current) =>
      current.length === activePool.stocks.length
        ? []
        : activePool.stocks.map((stock) => stock.stockCode),
    );
  }

  function handleRemoveSelected() {
    if (!activePool || selectedCodes.length === 0) {
      return;
    }

    const stockCodes = [...selectedCodes];

    withPoolRefresh(() => {
      removeFromPool(activePool.id, stockCodes, 'manual');
      setLastRemoval({ poolId: activePool.id, stockCodes });
      setSelectedCodes([]);
    }, `已从股票池移出 ${stockCodes.length} 只股票，可随时撤销。`);
  }

  function handleRemoveStock(stockCode: string) {
    if (!activePool) {
      return;
    }

    withPoolRefresh(() => {
      removeFromPool(activePool.id, [stockCode], 'manual');
      setLastRemoval({ poolId: activePool.id, stockCodes: [stockCode] });
    }, `已移出 ${stockCode}，可随时撤销。`);
  }

  function handleUndoRemoval() {
    if (!lastRemoval) {
      return;
    }

    withPoolRefresh(() => {
      lastRemoval.stockCodes.forEach((stockCode) => {
        restoreRemovedStock(lastRemoval.poolId, stockCode);
      });
      setLastRemoval(null);
    }, '已恢复刚才移出的股票。');
  }

  function handleRestoreStock(stockCode: string) {
    if (!activePool) {
      return;
    }

    withPoolRefresh(() => {
      restoreRemovedStock(activePool.id, stockCode);
    }, `已将 ${stockCode} 恢复到当前股票池。`);
  }

  function handleUpdateDragonHeadReview(
    stockCode: string,
    patch: {
      manualStatus?: DragonHeadManualReviewStatus;
      manualNote?: string;
    },
  ) {
    if (!activePool) {
      return;
    }

    const stock = activePool.stocks.find((item) => item.stockCode === stockCode);

    if (!stock?.dragonHeadReview) {
      return;
    }

    const updatedStock = {
      ...stock,
      dragonHeadReview: {
        ...stock.dragonHeadReview,
        ...patch,
        reviewedAt: new Date().toISOString(),
      },
    };

    addToPool(activePool.id, [updatedStock]);
    syncPoolState();
  }

  async function runDiagnosis(stockCodes: string[]) {
    if (!activePool || stockCodes.length === 0 || isRunningDiagnosis) {
      return;
    }

    const diagnosisPlan = planBatchDiagnosisRequests(stockCodes);
    const uniqueStockCodes = diagnosisPlan.acceptedStockCodes;
    const nextResults: PoolStockDiagnosis[] = [];
    let failedCount = 0;

    setDiagnosisError(null);
    setIsRunningDiagnosis(true);
    setProgress({
      total: uniqueStockCodes.length,
      completed: 0,
      failed: 0,
      results: [],
    });

    let offset = 0;
    for (const stockCodeBatch of diagnosisPlan.batches) {
      setProgress({
        total: uniqueStockCodes.length,
        completed: offset,
        failed: failedCount,
        currentStock: stockCodeBatch[0],
        results: [...nextResults],
      });

      try {
        const response = await requestBatchDiagnosis({
          stockCodes: stockCodeBatch,
          poolId: activePool.id,
          patternConfigOverride,
        });
        nextResults.push(...response);
        failedCount += stockCodeBatch.length - response.length;
      } catch {
        failedCount += stockCodeBatch.length;
      }

      setProgress({
        total: uniqueStockCodes.length,
        completed: Math.min(
          offset + stockCodeBatch.length,
          uniqueStockCodes.length,
        ),
        failed: failedCount,
        currentStock: stockCodeBatch.at(-1),
        results: [...nextResults],
      });
      offset += stockCodeBatch.length;
    }

    if (nextResults.length > 0) {
      const resultMap = new Map(nextResults.map((result) => [result.stockCode, result]));
      const updatedStocks = activePool.stocks
        .filter((stock) => resultMap.has(stock.stockCode))
        .map((stock) => ({
          ...stock,
          diagnosisResult: resultMap.get(stock.stockCode),
        }));

      addToPool(activePool.id, updatedStocks);
      syncPoolState();
    }

    if (failedCount > 0 || diagnosisPlan.overflowCount > 0) {
      const failureMessage = failedCount > 0
        ? `有 ${failedCount} 只股票诊断失败，已保留成功结果。`
        : '';
      const overflowMessage = diagnosisPlan.overflowCount > 0
        ? `单次页面运行最多处理 ${MAX_BATCH_DIAGNOSIS_STOCKS_PER_RUN} 只，另有 ${diagnosisPlan.overflowCount} 只未执行。`
        : '';
      setDiagnosisError({
        code: 'API_ERROR',
        message: [failureMessage, overflowMessage].filter(Boolean).join(' '),
      });
    }

    showToast(`批量诊断完成：成功 ${nextResults.length} / ${diagnosisPlan.requestedCount}。`);
    setIsRunningDiagnosis(false);
  }

  const removedStocks = activePool?.removedStocks ?? [];

  const mobileSectionItems = [
    {
      id: 'manager' as const,
      label: '股票池',
      shortLabel: '股票池',
      hint: '增删、导入、快照',
    },
    {
      id: 'diagnosis' as const,
      label: '批量诊断',
      shortLabel: '诊断',
      hint: '执行与对比',
    },
    {
      id: 'history' as const,
      label: '历史留痕',
      shortLabel: '留痕',
      hint: '移出与快照',
    },
  ];
  const activeMobileSection =
    mobileSectionItems.find((item) => item.id === mobileSection) ?? mobileSectionItems[0];

  function handleMobileSectionKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    currentSection: MobileSection,
  ) {
    const currentIndex = mobileSectionItems.findIndex(
      (item) => item.id === currentSection,
    );
    let nextIndex: number | null = null;

    if (event.key === 'ArrowRight') {
      nextIndex = (currentIndex + 1) % mobileSectionItems.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex =
        (currentIndex - 1 + mobileSectionItems.length) % mobileSectionItems.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = mobileSectionItems.length - 1;
    }

    if (nextIndex === null) {
      return;
    }

    const nextSection = mobileSectionItems[nextIndex];

    if (!nextSection) {
      return;
    }

    event.preventDefault();
    setMobileSection(nextSection.id);
    document.getElementById(`stock-pool-mobile-${nextSection.id}-tab`)?.focus();
  }

  return (
    <section className="workbench-page" data-testid="stock-pool-page">
      <header className="workbench-page-header">
        <div>
          <p className="mystic-section-label">股票池</p>
          <h2>观察池与批量诊断</h2>
          <p>
            汇总不同策略发现的标的，统一完成批量诊断、历史对比和人工复核。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="mystic-chip">{demoMode ? '演示股票池已就绪' : '仅保存在当前设备'}</span>
          <button
            aria-pressed={autoSyncEnabled}
            className="mystic-chip"
            data-testid="pool-auto-sync-toggle"
            onClick={handleToggleAutoSync}
            style={
              autoSyncEnabled
                ? {
                    background: 'var(--tint)',
                    borderColor: 'var(--jade)',
                    color: 'var(--jade)',
                  }
                : undefined
            }
            type="button"
          >
            龙头×缠论自动入池：{autoSyncEnabled ? '已开启' : '已暂停'}
          </button>
          <button
            className="mystic-button-secondary px-3 py-1.5 text-xs"
            data-testid="pool-sync-now-btn"
            disabled={isSyncingDragonPool}
            onClick={() => void syncTodayDragonChanlun({ force: true, silent: false })}
            type="button"
          >
            {isSyncingDragonPool ? '同步中…' : '立即同步今日精选'}
          </button>
          {lastSyncAsOf ? (
            <span className="mystic-chip" data-testid="pool-last-sync-asof">
              同步基准 {lastSyncAsOf}
            </span>
          ) : null}
          {v3RegimeSummary ? (
            <Link
              className="mystic-chip"
              data-testid="pool-v3-regime-badge"
              href="/chanlun"
              style={
                v3RegimeSummary.state === 'FREEZE_EBB'
                  ? {
                      background: 'color-mix(in srgb, var(--up) 14%, transparent)',
                      borderColor: 'color-mix(in srgb, var(--up) 50%, var(--stroke))',
                      color: 'var(--up)',
                    }
                  : v3RegimeSummary.state === 'HIGH_DIVERGENCE'
                    ? {
                        background: 'color-mix(in srgb, var(--gold) 15%, transparent)',
                        borderColor: 'var(--gold)',
                        color: 'var(--gold)',
                      }
                    : {
                        background: 'var(--tint)',
                        borderColor: 'var(--jade)',
                        color: 'var(--jade)',
                      }
              }
            >
              V3情绪：{v3RegimeSummary.stateCn} ({v3RegimeSummary.regimeBudgetPct}% ·{' '}
              {v3RegimeSummary.recommendedSlots}/{v3RegimeSummary.recommendedMaxSlots}槽)
            </Link>
          ) : null}
        </div>
      </header>

      {error ? (
        <div className="mt-6">
          <ErrorNotice error={error} title="股票池操作异常" />
        </div>
      ) : null}

      {lastRemoval ? (
        <div
          className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300/30 bg-amber-300/10 px-4 py-3 text-sm text-[var(--text-primary)]"
          role="status"
        >
          <span>已移出 {lastRemoval.stockCodes.length} 只股票。</span>
          <button className="mystic-chip" onClick={handleUndoRemoval} type="button">
            撤销移出
          </button>
        </div>
      ) : null}

      {!isMobileViewport ? (
        <nav aria-label="股票池分区" className="mt-6 flex flex-wrap gap-2">
          <a className="mystic-chip" href="#premarket-splitcap-section">盘前 08:50 观察单</a>
          <a className="mystic-chip" href="#pool-manager-section">股票管理</a>
          <a className="mystic-chip" href="#pool-diagnosis-section">批量诊断</a>
          <a className="mystic-chip" href="#pool-history-section">历史与快照</a>
        </nav>
      ) : null}

      <div className="mt-6 min-w-0" id="premarket-splitcap-section">
        <PremarketSplitCapPanel
          fallbackQimen={fallbackPremarketQimen}
          fromPath={pathname}
          isLoading={isLoadingPremarket || isSyncingDragonPool}
          maxPerSector={premarketMaxPerSector}
          mobileMode={isMobileViewport}
          onAddStockToPool={handleAddPremarketStock}
          onMaxPerSectorChange={setPremarketMaxPerSector}
          onRefreshSnapshot={
            !demoMode && typeof requestDragonHeadV2Snapshot === 'function'
              ? () => void loadPremarketSnapshotOnly()
              : undefined
          }
          pooledCodes={pooledCodes}
          report={premarketReport}
        />
      </div>

      {isMobileViewport ? (
        <div className="mt-6 space-y-6" data-testid="stock-pool-mobile-layout">
          <section className="workbench-card" data-testid="stock-pool-mobile-switcher">
            <p className="mystic-section-label">移动工作台</p>
            <h3 className="mt-2 text-2xl font-semibold text-[var(--text-primary)]">
              先选区块，再做操作
            </h3>
            <div
              className="mt-4 flex gap-2 overflow-x-auto pb-1"
              role="tablist"
              aria-label="股票池移动分区"
            >
              {mobileSectionItems.map((item) => (
                <button
                  aria-controls={`stock-pool-mobile-${item.id}-panel`}
                  aria-label={item.label}
                  aria-selected={mobileSection === item.id}
                  className={`workbench-tab min-w-[5.4rem] flex-none px-4 py-3 text-center ${
                    mobileSection === item.id ? 'is-active' : ''
                  }`}
                  id={`stock-pool-mobile-${item.id}-tab`}
                  key={item.id}
                  onClick={() => setMobileSection(item.id)}
                  onKeyDown={(event) => handleMobileSectionKeyDown(event, item.id)}
                  role="tab"
                  tabIndex={mobileSection === item.id ? 0 : -1}
                  type="button"
                >
                  <span className="text-sm font-semibold">{item.shortLabel}</span>
                </button>
              ))}
            </div>
            <div
              className="mt-3 rounded-[1.15rem] border border-white/10 bg-black/10 px-4 py-3 text-sm text-[var(--text-secondary)]"
              data-testid="stock-pool-mobile-section-caption"
            >
              <span className="font-semibold text-[var(--text-primary)]">
                {activeMobileSection.label}
              </span>
              {' · '}
              {activeMobileSection.hint}
            </div>
          </section>

          <div
            aria-labelledby="stock-pool-mobile-manager-tab"
            hidden={mobileSection !== 'manager'}
            id="stock-pool-mobile-manager-panel"
            role="tabpanel"
            tabIndex={0}
          >
            {mobileSection === 'manager' ? (
              <PoolManagerPanel
                activePool={activePool}
                getChanlunHref={(stockCode) => buildChanlunPath(stockCode, pathname)}
                getDiagnosisHref={(stockCode) => buildDiagnosisPath(stockCode, pathname)}
                importValue={importValue}
                isDiagnosing={isRunningDiagnosis}
                isImportOpen={isImportOpen}
                mobileMode={isMobileViewport}
                newPoolName={newPoolName}
                onCreatePool={handleCreatePool}
                onDeletePool={handleDeletePool}
                onExportPool={handleExportPool}
                onImportPool={handleImportPool}
                onImportValueChange={setImportValue}
                onNewPoolNameChange={setNewPoolName}
                onRemoveSelected={handleRemoveSelected}
                onRemoveStock={handleRemoveStock}
                onUpdateDragonHeadReview={handleUpdateDragonHeadReview}
                onRunStockDiagnosis={(stockCode) => {
                  void runDiagnosis([stockCode]);
                }}
                onSaveSnapshot={handleSaveSnapshot}
                onSelectPool={handleSelectPool}
                onToggleAll={handleToggleAll}
                onToggleImport={() => setIsImportOpen((current) => !current)}
                onToggleStock={handleToggleStock}
                pools={pools}
                selectedCodes={selectedCodes}
              />
            ) : null}
          </div>

          <div
            aria-labelledby="stock-pool-mobile-diagnosis-tab"
            hidden={mobileSection !== 'diagnosis'}
            id="stock-pool-mobile-diagnosis-panel"
            role="tabpanel"
            tabIndex={0}
          >
            {mobileSection === 'diagnosis' ? (
              <div className="space-y-6">
                <BatchDiagnosisPanel
                  error={diagnosisError}
                  isRunning={isRunningDiagnosis}
                  onRunAll={() => {
                    void runDiagnosis(activePool?.stocks.map((stock) => stock.stockCode) ?? []);
                  }}
                  onRunSelected={() => {
                    void runDiagnosis(selectedCodes);
                  }}
                  progress={progress}
                  selectedCount={selectedCodes.length}
                  staleCount={staleCount}
                  totalCount={activePool?.stocks.length ?? 0}
                />

                {comparisonData.items.length > 0 ? (
                  <DiagnosisCompareTable data={comparisonData} />
                ) : (
                  <section className="workbench-card" data-testid="diagnosis-compare-empty">
                    <p className="mystic-section-label">诊断对比</p>
                    <h3 className="mt-2 text-2xl font-semibold text-[var(--text-primary)]">
                      等待批量诊断结果
                    </h3>
                    <p className="mt-3 text-sm text-[var(--text-secondary)]">
                      先勾选股票并执行诊断，排序对比表会在这里展示得分、风险和规则评分。
                    </p>
                  </section>
                )}
              </div>
            ) : null}
          </div>

          <div
            aria-labelledby="stock-pool-mobile-history-tab"
            hidden={mobileSection !== 'history'}
            id="stock-pool-mobile-history-panel"
            role="tabpanel"
            tabIndex={0}
          >
            {mobileSection === 'history' ? (
              <div className="space-y-6">
              <section className="workbench-card" data-testid="removed-stocks-panel">
                <p className="mystic-section-label">已移出股票</p>
                <h3 className="mt-2 text-2xl font-semibold text-[var(--text-primary)]">
                  {removedStocks.length} 条历史记录
                </h3>
                {removedStocks.length > 0 ? (
                  <ul className="mt-5 space-y-3 text-sm text-[var(--text-secondary)]">
                    {removedStocks.slice().reverse().map((stock) => (
                      <li
                        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-black/10 px-4 py-3"
                        key={`${stock.stockCode}-${stock.removeDate}`}
                      >
                        <div>
                          <div className="font-semibold text-[var(--text-primary)]">
                            {stock.stockCode} {stock.stockName}
                          </div>
                          <div className="mt-1 text-xs text-[var(--text-muted)]">
                            {stock.removeReason} / {stock.removeDate}
                          </div>
                        </div>
                        <button className="mystic-chip" onClick={() => handleRestoreStock(stock.stockCode)} type="button">
                          恢复入池
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-4 text-sm text-[var(--text-secondary)]">
                    还没有移出记录，手动移出股票后会在这里留痕。
                  </p>
                )}
              </section>

              <section className="workbench-card" data-testid="snapshot-panel">
                <p className="mystic-section-label">历史快照</p>
                <h3 className="mt-2 text-2xl font-semibold text-[var(--text-primary)]">
                  {snapshots.length} 份快照可对比
                </h3>

                {snapshots.length > 0 ? (
                  <>
                    <label className="mt-4 block">
                      <span className="mb-2 block text-sm text-[var(--text-secondary)]">
                        选择快照
                      </span>
                      <select
                        className="mystic-select w-full"
                        onChange={(event) => setSelectedSnapshotId(event.target.value)}
                        value={selectedSnapshotId}
                      >
                        {snapshots.map((snapshot) => (
                          <option key={snapshot.snapshotId} value={snapshot.snapshotId}>
                            {formatDateLabel(snapshot.timestamp)} / {snapshot.stockCount} 只
                          </option>
                        ))}
                      </select>
                    </label>

                    <div className="mt-5 grid gap-3 sm:grid-cols-2">
                      <div className="workbench-subcard">
                        <p className="mystic-section-label">当前新增</p>
                        <strong className="mt-2 block text-2xl text-[var(--text-primary)]">
                          {snapshotComparison?.added.length ?? 0}
                        </strong>
                        <p className="mt-2 text-xs text-[var(--text-muted)]">
                          相比快照新增的股票
                        </p>
                      </div>
                      <div className="workbench-subcard">
                        <p className="mystic-section-label">当前缺失</p>
                        <strong className="mt-2 block text-2xl text-[var(--text-primary)]">
                          {snapshotComparison?.removed.length ?? 0}
                        </strong>
                        <p className="mt-2 text-xs text-[var(--text-muted)]">
                          快照里有、当前池已无的股票
                        </p>
                      </div>
                    </div>

                    <div className="mt-5 space-y-3 text-sm text-[var(--text-secondary)]">
                      <div className="rounded-2xl border border-white/10 bg-black/10 px-4 py-3">
                        <div className="font-semibold text-[var(--text-primary)]">新增股票</div>
                        <div className="mt-2">
                          {snapshotComparison?.added.length
                            ? snapshotComparison.added.join('，')
                            : '与快照一致，无新增。'}
                        </div>
                      </div>
                      <div className="rounded-2xl border border-white/10 bg-black/10 px-4 py-3">
                        <div className="font-semibold text-[var(--text-primary)]">已移除股票</div>
                        <div className="mt-2">
                          {snapshotComparison?.removed.length
                            ? snapshotComparison.removed.join('，')
                            : '与快照一致，无移除。'}
                        </div>
                      </div>
                    </div>
                  </>
                ) : (
                  <p className="mt-4 text-sm text-[var(--text-secondary)]">
                    还没有历史快照。点击上方“保存快照”即可沉淀一份对比基线。
                  </p>
                )}
              </section>
              </div>
            ) : null}
          </div>
        </div>
      ) : (
        <>
          <div className="mt-6 min-w-0" id="pool-manager-section">
            <PoolManagerPanel
              activePool={activePool}
              getChanlunHref={(stockCode) => buildChanlunPath(stockCode, pathname)}
              getDiagnosisHref={(stockCode) => buildDiagnosisPath(stockCode, pathname)}
              importValue={importValue}
              isDiagnosing={isRunningDiagnosis}
              isImportOpen={isImportOpen}
              newPoolName={newPoolName}
              onCreatePool={handleCreatePool}
              onDeletePool={handleDeletePool}
              onExportPool={handleExportPool}
              onImportPool={handleImportPool}
              onImportValueChange={setImportValue}
              onNewPoolNameChange={setNewPoolName}
              onRemoveSelected={handleRemoveSelected}
              onRemoveStock={handleRemoveStock}
              onUpdateDragonHeadReview={handleUpdateDragonHeadReview}
              onRunStockDiagnosis={(stockCode) => {
                void runDiagnosis([stockCode]);
              }}
              onSaveSnapshot={handleSaveSnapshot}
              onSelectPool={handleSelectPool}
              onToggleAll={handleToggleAll}
              onToggleImport={() => setIsImportOpen((current) => !current)}
              onToggleStock={handleToggleStock}
              pools={pools}
              selectedCodes={selectedCodes}
            />
          </div>

          <div className="mt-6 grid min-w-0 grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-[minmax(0,1.2fr),minmax(0,0.8fr)]">
            <div className="min-w-0 space-y-6" id="pool-diagnosis-section">
              <BatchDiagnosisPanel
                error={diagnosisError}
                isRunning={isRunningDiagnosis}
                onRunAll={() => {
                  void runDiagnosis(activePool?.stocks.map((stock) => stock.stockCode) ?? []);
                }}
                onRunSelected={() => {
                  void runDiagnosis(selectedCodes);
                }}
                progress={progress}
                selectedCount={selectedCodes.length}
                staleCount={staleCount}
                totalCount={activePool?.stocks.length ?? 0}
              />

              {comparisonData.items.length > 0 ? (
                <DiagnosisCompareTable data={comparisonData} />
              ) : (
                <section className="workbench-card" data-testid="diagnosis-compare-empty">
                  <p className="mystic-section-label">诊断对比</p>
                  <h3 className="mt-2 text-2xl font-semibold text-[var(--text-primary)]">
                    等待批量诊断结果
                  </h3>
                  <p className="mt-3 text-sm text-[var(--text-secondary)]">
                    先勾选股票并执行诊断，排序对比表会在这里展示得分、风险和规则评分。
                  </p>
                </section>
              )}
            </div>

            <aside className="min-w-0 space-y-6" id="pool-history-section">
              <section className="workbench-card" data-testid="removed-stocks-panel">
                <p className="mystic-section-label">已移出股票</p>
                <h3 className="mt-2 text-2xl font-semibold text-[var(--text-primary)]">
                  {removedStocks.length} 条历史记录
                </h3>
                {removedStocks.length > 0 ? (
                  <ul className="mt-5 space-y-3 text-sm text-[var(--text-secondary)]">
                    {removedStocks.slice().reverse().map((stock) => (
                      <li
                        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-black/10 px-4 py-3"
                        key={`${stock.stockCode}-${stock.removeDate}`}
                      >
                        <div>
                          <div className="font-semibold text-[var(--text-primary)]">
                            {stock.stockCode} {stock.stockName}
                          </div>
                          <div className="mt-1 text-xs text-[var(--text-muted)]">
                            {stock.removeReason} / {stock.removeDate}
                          </div>
                        </div>
                        <button className="mystic-chip" onClick={() => handleRestoreStock(stock.stockCode)} type="button">
                          恢复入池
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-4 text-sm text-[var(--text-secondary)]">
                    还没有移出记录，手动移出股票后会在这里留痕。
                  </p>
                )}
              </section>

              <section className="workbench-card" data-testid="snapshot-panel">
                <p className="mystic-section-label">历史快照</p>
                <h3 className="mt-2 text-2xl font-semibold text-[var(--text-primary)]">
                  {snapshots.length} 份快照可对比
                </h3>

                {snapshots.length > 0 ? (
                  <>
                    <label className="mt-4 block">
                      <span className="mb-2 block text-sm text-[var(--text-secondary)]">
                        选择快照
                      </span>
                      <select
                        className="mystic-select w-full"
                        onChange={(event) => setSelectedSnapshotId(event.target.value)}
                        value={selectedSnapshotId}
                      >
                        {snapshots.map((snapshot) => (
                          <option key={snapshot.snapshotId} value={snapshot.snapshotId}>
                            {formatDateLabel(snapshot.timestamp)} / {snapshot.stockCount} 只
                          </option>
                        ))}
                      </select>
                    </label>

                    <div className="mt-5 grid gap-3 sm:grid-cols-2">
                      <div className="workbench-subcard">
                        <p className="mystic-section-label">当前新增</p>
                        <strong className="mt-2 block text-2xl text-[var(--text-primary)]">
                          {snapshotComparison?.added.length ?? 0}
                        </strong>
                        <p className="mt-2 text-xs text-[var(--text-muted)]">
                          相比快照新增的股票
                        </p>
                      </div>
                      <div className="workbench-subcard">
                        <p className="mystic-section-label">当前缺失</p>
                        <strong className="mt-2 block text-2xl text-[var(--text-primary)]">
                          {snapshotComparison?.removed.length ?? 0}
                        </strong>
                        <p className="mt-2 text-xs text-[var(--text-muted)]">
                          快照里有、当前池已无的股票
                        </p>
                      </div>
                    </div>

                    <div className="mt-5 space-y-3 text-sm text-[var(--text-secondary)]">
                      <div className="rounded-2xl border border-white/10 bg-black/10 px-4 py-3">
                        <div className="font-semibold text-[var(--text-primary)]">新增股票</div>
                        <div className="mt-2">
                          {snapshotComparison?.added.length
                            ? snapshotComparison.added.join('，')
                            : '与快照一致，无新增。'}
                        </div>
                      </div>
                      <div className="rounded-2xl border border-white/10 bg-black/10 px-4 py-3">
                        <div className="font-semibold text-[var(--text-primary)]">已移除股票</div>
                        <div className="mt-2">
                          {snapshotComparison?.removed.length
                            ? snapshotComparison.removed.join('，')
                            : '与快照一致，无移除。'}
                        </div>
                      </div>
                    </div>
                  </>
                ) : (
                  <p className="mt-4 text-sm text-[var(--text-secondary)]">
                    还没有历史快照。点击上方“保存快照”即可沉淀一份对比基线。
                  </p>
                )}
              </section>
            </aside>
          </div>
        </>
      )}

      {toastMessage ? (
        <div className="workbench-toast" role="status">
          {toastMessage}
        </div>
      ) : null}
    </section>
  );
}
