'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';

import { DragonHeadV2View } from '@/components/dragon-head-v2/DragonHeadV2View';
import { ErrorNotice } from '@/components/ErrorNotice';
import { EstimatedProgressNotice } from '@/components/EstimatedProgressNotice';
import { requestDragonHeadSnapshot } from '@/lib/client-api';
import type {
  DragonHeadCandidate,
  DragonHeadMode,
  DragonHeadMonitorResponse,
  DragonHeadProviderName,
  DragonHeadProviderStatus,
  DragonHeadSettings,
} from '@/lib/contracts/dragon-head';
import type { ApiError } from '@/lib/contracts/qimen';
import { getSupportedMarketFromStockCode } from '@/lib/markets';
import { toApiError } from '@/lib/utils/api-error';

type DragonHeadViewMode = 'nativeV2' | 'v1Preview' | 'legacyRules';

type DragonLabBridgeStockPayload = {
  stockCode?: unknown;
  stockName?: unknown;
  latestPrice?: unknown;
  latestChangePct?: unknown;
  sector?: unknown;
  poolStage?: unknown;
  signalTags?: unknown;
};

type DragonHeadPanelProps = {
  demoMode?: boolean;
  activePoolName?: string;
  poolStockCodes?: string[];
  dragonHeadConfig: DragonHeadSettings;
  mockMode?: DragonHeadMode;
  onAddStock?: (item: DragonHeadCandidate) => void;
  onAddAllStocks?: (items: DragonHeadCandidate[]) => void;
};

const STOCK_CODE_RE = /^\d{6}$/;
const DRAGON_LAB_URL = '/dragon-lab/index.html';
const DEFAULT_IFRAME_HEIGHT = 960;
const MIN_IFRAME_HEIGHT = 780;
const MAX_IFRAME_HEIGHT = 2600;

function normalizeBridgeText(value: unknown, maxLength = 40): string {
  if (typeof value !== 'string') {
    return '';
  }

  return value.replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

function normalizeBridgeStockCode(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }

  const trimmed = value.trim();
  return STOCK_CODE_RE.test(trimmed) ? trimmed : null;
}

function buildDragonLabCandidate(
  payload: DragonLabBridgeStockPayload,
): DragonHeadCandidate | null {
  const stockCode = normalizeBridgeStockCode(payload.stockCode);
  if (!stockCode) {
    return null;
  }

  const market = getSupportedMarketFromStockCode(stockCode);
  if (!market) {
    return null;
  }

  const stockName = normalizeBridgeText(payload.stockName, 32) || stockCode;
  const sector = normalizeBridgeText(payload.sector, 32) || null;
  const poolStage = normalizeBridgeText(payload.poolStage, 24);
  const rawPrice = Number(payload.latestPrice);
  const latestPrice = Number.isFinite(rawPrice) && rawPrice > 0 ? rawPrice : 0;
  const rawPct = Number(payload.latestChangePct);
  const latestChangePct = Number.isFinite(rawPct) ? rawPct : null;

  const incomingTags = Array.isArray(payload.signalTags)
    ? payload.signalTags
        .map((tag) => normalizeBridgeText(tag, 24))
        .filter(Boolean)
    : [];
  const signalTags = Array.from(
    new Set(
      incomingTags.length > 0
        ? incomingTags
        : ['龙头量化V1', ...(poolStage ? [poolStage] : [])],
    ),
  );

  return {
    stockCode,
    stockName,
    market,
    sector,
    latestPrice,
    latestChangePct,
    boardChangePct: null,
    signalTags,
    isNewThemeLeader: false,
    isOldCoreLeader: false,
    isTopBoard: false,
    canAddToPool: true,
    reviewFlags: ['来自龙头量化 V1 实时看板，建议结合奇门诊断复核'],
    strength: {
      score: 0,
      formulaVersion: 'dragon-lab-v1',
      factorBreakdown: [],
      missingFactors: [],
      confidence: 1,
      sourceStatus: [],
    },
  };
}

function formatProviderStatus(data: DragonHeadMonitorResponse['sourceStatus']) {
  const availableCount = data.filter((item) => item.available).length;

  return `数据源 ${availableCount}/${data.length} 可用`;
}

function formatNullableMetric(value: number | null, suffix = '') {
  return value === null ? '不可用' : `${value}${suffix}`;
}

function getProviderLabel(provider: DragonHeadProviderName) {
  switch (provider) {
    case 'intradayQuote':
      return '盘中行情';
    case 'orderBook':
      return '盘口封单';
    case 'sectorBreadth':
      return '板块广度';
    case 'themeFlow':
      return '题材资金';
    default:
      return provider;
  }
}

function getProviderState(item: DragonHeadProviderStatus) {
  if (!item.available) {
    return {
      label: '不可用',
      className: 'border-rose-400/40 bg-rose-500/10 text-rose-100',
    };
  }

  if (item.degradedReason) {
    return {
      label: '代理/降级',
      className: 'border-amber-400/40 bg-amber-500/10 text-amber-100',
    };
  }

  return {
    label: '可用',
    className: 'border-emerald-400/40 bg-emerald-500/10 text-emerald-100',
  };
}

function getScoreQuality(item: DragonHeadCandidate) {
  const missingCount = item.strength.missingFactors.length;
  const hasProxy = item.strength.factorBreakdown.some((factor) => factor.proxy);
  const confidence = item.strength.confidence;

  if (confidence <= 0.45 || missingCount >= 3) {
    return {
      label: '严重缺失',
      detail: `${missingCount} 项关键因子不可用，需先人工复核`,
      className: 'border-rose-400/40 bg-rose-500/10 text-rose-100',
    };
  }

  if (missingCount > 0) {
    return {
      label: '降级评分',
      detail: `${missingCount} 项实时因子不可用`,
      className: 'border-amber-400/40 bg-amber-500/10 text-amber-100',
    };
  }

  if (hasProxy) {
    return {
      label: '代理评分',
      detail: '含代理数据，保留复核',
      className: 'border-sky-400/40 bg-sky-500/10 text-sky-100',
    };
  }

  return {
    label: '完整评分',
    detail: '关键因子已齐备',
    className: 'border-emerald-400/40 bg-emerald-500/10 text-emerald-100',
  };
}

function getPoolActionReason(
  item: DragonHeadCandidate,
  poolCodeSet: Set<string>,
): string | null {
  if (poolCodeSet.has(item.stockCode)) {
    return '已在股票池，无需重复加入。';
  }

  if (item.canAddToPool) {
    return null;
  }

  if (item.reviewFlags.length > 0) {
    return item.reviewFlags.join(' / ');
  }

  if (item.strength.missingFactors.length > 0) {
    return `缺失 ${item.strength.missingFactors.join(' / ')}，暂不建议入池。`;
  }

  return '当前评分或风控条件未达到入池阈值。';
}

export function DragonHeadPanel({
  demoMode = false,
  activePoolName,
  poolStockCodes = [],
  dragonHeadConfig,
  mockMode,
  onAddStock,
  onAddAllStocks,
}: DragonHeadPanelProps) {
  const router = useRouter();
  const panelRef = useRef<HTMLElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [viewMode, setViewMode] = useState<DragonHeadViewMode>(
    mockMode ? 'legacyRules' : 'nativeV2',
  );
  const [iframeHeight, setIframeHeight] = useState<number>(DEFAULT_IFRAME_HEIGHT);
  const [bridgeFeedback, setBridgeFeedback] = useState<string | null>(null);
  const [monitor, setMonitor] = useState<DragonHeadMonitorResponse | null>(null);
  const [candidates, setCandidates] = useState<DragonHeadCandidate[]>([]);
  const [error, setError] = useState<ApiError | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const poolCodeSet = useMemo(() => new Set(poolStockCodes), [poolStockCodes]);

  const onAddStockRef = useRef(onAddStock);
  const onAddAllStocksRef = useRef(onAddAllStocks);

  useEffect(() => {
    onAddStockRef.current = onAddStock;
    onAddAllStocksRef.current = onAddAllStocks;
  }, [onAddStock, onAddAllStocks]);

  useEffect(() => {
    function sendAck(message: string) {
      const targetWindow = iframeRef.current?.contentWindow;
      if (!targetWindow) {
        return;
      }

      try {
        targetWindow.postMessage(
          { type: 'qimen:dragon-lab:ack', message },
          window.location.origin,
        );
      } catch {
        // Ignore cross-frame ack errors during unload or jsdom teardown.
      }
    }

    function handleBridgeMessage(event: MessageEvent) {
      if (event.origin !== window.location.origin) {
        return;
      }

      const frameWindow = iframeRef.current?.contentWindow;
      if (frameWindow && event.source && event.source !== frameWindow) {
        return;
      }

      const payload = event.data as Record<string, unknown> | null;
      if (!payload || typeof payload !== 'object' || typeof payload.type !== 'string') {
        return;
      }

      if (payload.type === 'qimen:dragon-lab:resize') {
        const rawHeight = Number(payload.height);
        if (Number.isFinite(rawHeight)) {
          const clamped = Math.max(
            MIN_IFRAME_HEIGHT,
            Math.min(MAX_IFRAME_HEIGHT, Math.round(rawHeight)),
          );
          setIframeHeight(clamped);
        }
        return;
      }

      if (payload.type === 'qimen:dragon-lab:back') {
        panelRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
        return;
      }

      if (payload.type === 'qimen:dragon-lab:diagnose') {
        const stockCode = normalizeBridgeStockCode(payload.stockCode);
        if (!stockCode || !getSupportedMarketFromStockCode(stockCode)) {
          return;
        }

        const stockName = normalizeBridgeText(payload.stockName, 32);
        setBridgeFeedback(
          `正在打开奇门个股诊断：${stockCode}${stockName && stockName !== stockCode ? ` ${stockName}` : ''}`,
        );
        router.push(`/diagnosis/${stockCode}?from=/strategy`);
        return;
      }

      if (payload.type === 'qimen:dragon-lab:add-to-pool') {
        const rawStock = payload.stock as DragonLabBridgeStockPayload | undefined;
        if (!rawStock || typeof rawStock !== 'object') {
          return;
        }

        const candidate = buildDragonLabCandidate(rawStock);
        if (!candidate) {
          return;
        }

        onAddStockRef.current?.(candidate);
        const notice = `已将 ${candidate.stockCode} ${candidate.stockName} 加入奇门股票池`;
        setBridgeFeedback(notice);
        sendAck(notice);
        return;
      }

      if (payload.type === 'qimen:dragon-lab:add-to-pool-batch') {
        const rawList = Array.isArray(payload.stocks) ? payload.stocks.slice(0, 50) : [];
        const candidatesToAdd = rawList
          .map((item) =>
            item && typeof item === 'object'
              ? buildDragonLabCandidate(item as DragonLabBridgeStockPayload)
              : null,
          )
          .filter((item): item is DragonHeadCandidate => Boolean(item));

        if (candidatesToAdd.length === 0) {
          return;
        }

        onAddAllStocksRef.current?.(candidatesToAdd);
        const notice = `已将 ${candidatesToAdd.length} 只龙头标的加入奇门股票池`;
        setBridgeFeedback(notice);
        sendAck(notice);
      }
    }

    window.addEventListener('message', handleBridgeMessage);
    return () => {
      window.removeEventListener('message', handleBridgeMessage);
    };
  }, [router]);

  async function loadDragonHeadData() {
    setIsLoading(true);
    setError(null);

    try {
      const {monitor:nextMonitor, candidates:nextCandidates}=await requestDragonHeadSnapshot({
        mode:mockMode, dragonHeadConfigOverride:dragonHeadConfig,
      });
      setMonitor(nextMonitor);
      setCandidates(nextCandidates.items);
    } catch (nextError) {
      setError(toApiError(nextError, 'API_ERROR', '龙头博弈数据加载失败，请稍后重试。'));
    } finally {
      setIsLoading(false);
    }
  }

  const executableCandidates = candidates.filter((item) => item.canAddToPool);

  return (
    <article className="workbench-card" data-testid="dragon-head-panel" ref={panelRef}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="mystic-section-label">龙头博弈</p>
          <h3 className="mt-2 text-2xl font-semibold text-[var(--text-primary)]">
            {viewMode === 'nativeV2'
              ? '龙头博弈原生融合版（盘前 / 盘后复盘）'
              : viewMode === 'v1Preview'
                ? '龙头量化 V1 实时看板（阶段 B 预览版）'
                : '主线/情绪监测与候选强度'}
          </h3>
          <p className="mt-3 max-w-3xl text-sm text-[var(--text-secondary)]">
            {viewMode === 'nativeV2'
              ? '原生移植 V1 量化内核（Bv2 情绪温度、①飞龙潜渊 → ⑤飞龙在天五级漏斗、☆消息评级与 6 年纪律台账），服务端统一实时聚合 + 15:05 全站共享 T-1 收盘定格，双主题手机自适应并一键打通奇门诊断与股票池。'
              : viewMode === 'v1Preview'
                ? '内置全局 Bv2 情绪温度、五级递进漏斗（①飞龙潜渊 → ⑤飞龙在天）与消息评级，并支持一键跳转奇门深度诊断或加入奇门股票池。'
                : '固定流程为主线切换监测、强度评分、动态仓位建议，再把可执行候选加入股票池交给奇门继续复核。'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="mystic-chip">
            {viewMode === 'nativeV2'
              ? '阶段 A 原生融合'
              : viewMode === 'v1Preview'
                ? '阶段 B 独立原版'
                : demoMode
                  ? '演示数据'
                  : '实时数据按需检查'}
          </span>
          <span className="mystic-chip">
            {activePoolName ? `当前池 ${activePoolName}` : '首次加入将自动建池'}
          </span>
        </div>
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-[1.15rem] border border-[var(--stroke)] bg-[var(--lift)] p-2">
        <div className="flex flex-wrap gap-2" role="group" aria-label="龙头博弈视图切换">
          <button
            aria-pressed={viewMode === 'nativeV2'}
            className={`workbench-tab px-4 py-2 text-sm ${viewMode === 'nativeV2' ? 'is-active' : ''}`}
            data-testid="dragon-head-view-native"
            onClick={() => setViewMode('nativeV2')}
            type="button"
          >
            原生融合版（推荐）
          </button>
          <button
            aria-pressed={viewMode === 'v1Preview'}
            className={`workbench-tab px-4 py-2 text-sm ${viewMode === 'v1Preview' ? 'is-active' : ''}`}
            data-testid="dragon-head-view-v1"
            onClick={() => setViewMode('v1Preview')}
            type="button"
          >
            V1 原版独立看板（阶段 B）
          </button>
          <button
            aria-pressed={viewMode === 'legacyRules'}
            className={`workbench-tab px-4 py-2 text-sm ${viewMode === 'legacyRules' ? 'is-active' : ''}`}
            data-testid="dragon-head-view-legacy"
            onClick={() => setViewMode('legacyRules')}
            type="button"
          >
            旧奇门规则面板
          </button>
        </div>
        {viewMode === 'v1Preview' ? (
          <a
            className="mystic-button-secondary text-sm"
            data-testid="dragon-lab-open-fullscreen"
            href={DRAGON_LAB_URL}
            rel="noopener noreferrer"
            target="_blank"
          >
            新窗口全屏打开
          </a>
        ) : null}
      </div>

      {viewMode === 'nativeV2' ? (
        <DragonHeadV2View
          onAddAllStocks={(items) => onAddAllStocks?.(items)}
          onAddStock={(item) => onAddStock?.(item)}
          poolCodeSet={poolCodeSet}
        />
      ) : viewMode === 'v1Preview' ? (
        <div className="mt-5 space-y-4" data-testid="dragon-head-v1-preview">
          <div className="grid gap-3 lg:grid-cols-2">
            <div
              className="rounded-[1rem] border border-amber-400/30 bg-amber-500/10 p-4 text-sm leading-6 text-[var(--text-secondary)]"
              data-testid="dragon-head-review-guide"
            >
              <p className="font-semibold text-[var(--text-primary)]">
                盘前 / 盘后复盘使用提示
              </p>
              <p className="mt-1">
                15:00 收盘后看板会自动拉取全市场实时收盘数据，建议在「① 飞龙潜渊」点击「⏺ 定格收盘」保存本机快照，次日 09:25 盘前打开即可直接复用 T-1 信号；点任意股票代码可一键发起奇门深度诊断，点「池」或顶部按钮可直接加入奇门股票池。
              </p>
            </div>
            <div
              className="rounded-[1rem] border border-sky-400/30 bg-sky-500/10 p-4 text-sm leading-6 text-[var(--text-secondary)]"
              data-testid="dragon-head-phase-a-preview"
            >
              <p className="font-semibold text-[var(--text-primary)]">
                阶段 A 原生融合预告
              </p>
              <p className="mt-1">
                下一阶段将把 V1 评分内核与五级漏斗原生融合进奇门工作台，并升级为服务端每日 15:05 全站共享收盘定格与 09:25 竞价快照，手机端与换设备盘前打开即看。
              </p>
            </div>
          </div>

          {bridgeFeedback ? (
            <div
              className="rounded-[0.95rem] border border-emerald-400/35 bg-emerald-500/10 px-4 py-2.5 text-sm text-[var(--text-primary)]"
              data-testid="dragon-lab-bridge-feedback"
              role="status"
            >
              {bridgeFeedback}
            </div>
          ) : null}

          <div className="overflow-hidden rounded-[1.15rem] border border-white/10 bg-[#0b1019]">
            <iframe
              className="block w-full border-0 bg-[#0b1019]"
              data-testid="dragon-lab-iframe"
              ref={iframeRef}
              src={DRAGON_LAB_URL}
              style={{ height: `${iframeHeight}px`, minHeight: `${MIN_IFRAME_HEIGHT}px` }}
              title="龙头量化 V1 实时看板（阶段 B 预览版）"
            />
          </div>
        </div>
      ) : (
        <div data-testid="dragon-head-legacy-rules">
      <div className="mt-6 flex flex-wrap gap-3">
        <button
          className="mystic-button-primary"
          data-hotkey-primary="true"
          disabled={isLoading}
          onClick={() => void loadDragonHeadData()}
          type="button"
        >
          {isLoading ? '加载中…' : '加载龙头候选'}
        </button>
        <button
          className="mystic-button-secondary"
          disabled={executableCandidates.length === 0}
          onClick={() => onAddAllStocks?.(executableCandidates)}
          type="button"
        >
          加入全部可执行候选 ({executableCandidates.length})
        </button>
      </div>

      {error ? <ErrorNotice error={error} title="龙头博弈加载失败" /> : null}
      {isLoading ? (
        <EstimatedProgressNotice
          description="正在汇总主线切换、强度评分、熔断与候选观察结果。"
          expectedDurationMs={3500}
          expectedRangeLabel="2-5 秒"
          testId="dragon-head-progress"
          title="龙头博弈生成中"
        />
      ) : null}

      {monitor ? (
        <div className="mt-6 grid gap-4 xl:grid-cols-[minmax(0,0.95fr),minmax(0,1.05fr)]">
          <section className="workbench-card workbench-subcard" data-testid="dragon-head-monitor-card">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="mystic-section-label">市场状态 / 主线切换</p>
                <h4 className="mt-2 text-xl font-semibold text-[var(--text-primary)]">
                  {monitor.aiAdviceEnabled
                    ? '策略建议可用'
                    : monitor.circuitBreaker.triggered
                      ? '熔断已触发'
                      : '关键数据不足，仅供观察'}
                </h4>
              </div>
              <span className="mystic-chip">切换指令 {monitor.trendSwitch.instruction}</span>
            </div>
            <p className="mt-3 text-sm text-[var(--text-secondary)]">{monitor.summary}</p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div className="workbench-stat-tile">
                <span className="text-sm text-[var(--text-secondary)]">新题材</span>
                <p className="mt-2 text-xl font-semibold text-[var(--text-primary)]">
                  {monitor.newTheme.label}
                </p>
                <p className="mt-2 text-sm text-[var(--text-secondary)]">
                  首板 {formatNullableMetric(monitor.newTheme.firstBoardCount)} / 均分{' '}
                  {formatNullableMetric(monitor.newTheme.averageStrength)}
                </p>
              </div>
              <div className="workbench-stat-tile">
                <span className="text-sm text-[var(--text-secondary)]">老主线</span>
                <p className="mt-2 text-xl font-semibold text-[var(--text-primary)]">
                  {monitor.oldTheme.label}
                </p>
                <p className="mt-2 text-sm text-[var(--text-secondary)]">
                  龙头 {formatNullableMetric(monitor.oldTheme.leaderStrength)} / 弱化{' '}
                  {formatNullableMetric(monitor.oldTheme.weakDays, '天')}
                </p>
              </div>
            </div>
            <div className="mt-4 rounded-[1rem] border border-white/10 bg-white/5 p-4 text-sm text-[var(--text-secondary)]">
              <p>{monitor.trendSwitch.summary}</p>
              <p className="mt-2">{formatProviderStatus(monitor.sourceStatus)}</p>
            </div>
            <div
              className="mt-4 grid gap-3 sm:grid-cols-2"
              data-testid="dragon-head-source-status"
            >
              {monitor.sourceStatus.map((item) => {
                const state = getProviderState(item);

                return (
                  <div
                    className="rounded-[1rem] border border-white/10 bg-white/5 p-3 text-sm"
                    key={item.provider}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="font-semibold text-[var(--text-primary)]">
                          {getProviderLabel(item.provider)}
                        </p>
                        <p className="mt-1 text-xs text-[var(--text-secondary)]">
                          {item.source}
                        </p>
                      </div>
                      <span className={`rounded-full border px-2 py-1 text-xs ${state.className}`}>
                        {state.label}
                      </span>
                    </div>
                    {item.degradedReason ? (
                      <p className="mt-2 text-xs leading-5 text-[var(--text-secondary)]">
                        {item.degradedReason}
                      </p>
                    ) : null}
                  </div>
                );
              })}
            </div>
            {monitor.decisionMetricStatus && monitor.decisionMetricStatus.length > 0 ? (
              <div
                className="mt-4 grid gap-3 sm:grid-cols-2"
                data-testid="dragon-head-decision-metrics"
              >
                {monitor.decisionMetricStatus.map((item) => (
                  <div
                    className="rounded-[1rem] border border-amber-400/30 bg-amber-500/10 p-3 text-sm"
                    key={item.key}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="font-semibold text-[var(--text-primary)]">{item.label}</p>
                        <p className="mt-1 text-xs text-[var(--text-secondary)]">
                          来源 {item.source}
                        </p>
                      </div>
                      <span className="rounded-full border border-amber-400/40 px-2 py-1 text-xs text-amber-100">
                        {item.available ? formatNullableMetric(item.value) : '不可用'}
                      </span>
                    </div>
                    {item.degradedReason ? (
                      <p className="mt-2 text-xs leading-5 text-[var(--text-secondary)]">
                        {item.degradedReason}
                      </p>
                    ) : null}
                  </div>
                ))}
              </div>
            ) : null}
            {monitor.circuitBreaker.triggered ? (
              <div className="mt-4 rounded-[1rem] border border-amber-400/40 bg-amber-500/10 p-4 text-sm text-[var(--text-primary)]">
                {monitor.circuitBreaker.reasons.join(' / ')}
              </div>
            ) : monitor.circuitBreaker.evaluable === false ? (
              <div className="mt-4 rounded-[1rem] border border-amber-400/40 bg-amber-500/10 p-4 text-sm text-[var(--text-primary)]">
                熔断指标不完整，当前不能得出“未触发”结论，已按观察模式处理。
              </div>
            ) : null}
          </section>

          <section className="workbench-card workbench-subcard" data-testid="dragon-head-position-card">
            <p className="mystic-section-label">动态仓位建议</p>
            <h4 className="mt-2 text-xl font-semibold text-[var(--text-primary)]">
              新主线 {monitor.positionAllocation.newLeaderPercent}% / 老核心 {monitor.positionAllocation.oldCorePercent}% / 最高标 {monitor.positionAllocation.topBoardPercent}%
            </h4>
            <p className="mt-3 text-sm text-[var(--text-secondary)]">
              {monitor.positionAllocation.reason}
            </p>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <div className="workbench-stat-tile">
                <span className="text-sm text-[var(--text-secondary)]">跌停家数</span>
                <p className="mt-2 text-xl font-semibold text-[var(--text-primary)]">
                  {formatNullableMetric(monitor.circuitBreaker.metrics.limitDownCount)}
                </p>
              </div>
              <div className="workbench-stat-tile">
                <span className="text-sm text-[var(--text-secondary)]">昨日涨停今均幅</span>
                <p className="mt-2 text-xl font-semibold text-[var(--text-primary)]">
                  {formatNullableMetric(
                    monitor.circuitBreaker.metrics.yesterdayLimitUpAvgReturn,
                    '%',
                  )}
                </p>
              </div>
              <div className="workbench-stat-tile">
                <span className="text-sm text-[var(--text-secondary)]">空间板高度</span>
                <p className="mt-2 text-xl font-semibold text-[var(--text-primary)]">
                  {formatNullableMetric(monitor.circuitBreaker.metrics.maxBoardHeight, '板')}
                </p>
              </div>
            </div>
          </section>
        </div>
      ) : null}

      {candidates.length > 0 ? (
        <section className="mt-6 workbench-card workbench-subcard" data-testid="dragon-head-candidates-table">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="mystic-section-label">龙头候选</p>
              <h4 className="mt-2 text-xl font-semibold text-[var(--text-primary)]">
                候选强度表
              </h4>
              <p className="mt-2 text-sm text-[var(--text-secondary)]">
                缺失实时因子会自动记 0，并在数据可信度与复核提示中明确展示。
              </p>
            </div>
            {monitor ? (
              <span className="mystic-chip">
                {monitor.topBoard.label} / {formatNullableMetric(monitor.topBoard.strength, ' 分')}
              </span>
            ) : null}
          </div>
          <div className="mt-4 overflow-x-auto">
            <table className="workbench-settings-table">
              <thead>
                <tr>
                  <th>股票</th>
                  <th>标签</th>
                  <th>强度 / 数据可信度</th>
                  <th>缺失因子</th>
                  <th>复核</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {candidates.map((item) => (
                  <tr key={item.stockCode}>
                    <td>
                      <div className="font-semibold text-[var(--text-primary)]">
                        {item.stockCode} {item.stockName}
                      </div>
                      <div className="mt-1 text-sm text-[var(--text-secondary)]">
                        {item.sector ?? item.market} / 现价 {item.latestPrice}
                      </div>
                    </td>
                    <td>{item.signalTags.join(' / ')}</td>
                    <td>
                      <div>{item.strength.score} 分</div>
                      <div className="mt-1 text-sm text-[var(--text-secondary)]">
                        数据可信度 {Math.round(item.strength.confidence * 100)}%
                      </div>
                      {(() => {
                        const quality = getScoreQuality(item);

                        return (
                          <div
                            className={`mt-2 rounded-[0.8rem] border px-2 py-1 text-xs ${quality.className}`}
                          >
                            <span className="font-semibold">{quality.label}</span>
                            <span className="ml-2">{quality.detail}</span>
                          </div>
                        );
                      })()}
                    </td>
                    <td>
                      {item.strength.missingFactors.length > 0
                        ? item.strength.missingFactors.join(' / ')
                        : '无'}
                    </td>
                    <td>{item.reviewFlags.join(' / ') || '无'}</td>
                    <td>
                      {(() => {
                        const actionReason = getPoolActionReason(item, poolCodeSet);

                        return (
                          <div className="min-w-[8rem]">
                            <button
                              className="mystic-chip"
                              disabled={!item.canAddToPool || poolCodeSet.has(item.stockCode)}
                              onClick={() => onAddStock?.(item)}
                              type="button"
                            >
                              {poolCodeSet.has(item.stockCode) ? '已在股票池' : '加入股票池'}
                            </button>
                            {actionReason ? (
                              <p className="mt-2 text-xs leading-5 text-[var(--text-secondary)]">
                                {actionReason}
                              </p>
                            ) : null}
                          </div>
                        );
                      })()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {monitor ? (
        <section className="mt-6 workbench-card workbench-subcard" data-testid="dragon-head-review-card">
          <p className="mystic-section-label">人工复核提醒</p>
          <div className="mt-4 flex flex-wrap gap-2">
            {monitor.manualReviewChecklist.map((item, index) => (
              <span className="mystic-chip" key={`${item}-${index}`}>
                {item}
              </span>
            ))}
          </div>
        </section>
      ) : null}
        </div>
      )}
    </article>
  );
}
