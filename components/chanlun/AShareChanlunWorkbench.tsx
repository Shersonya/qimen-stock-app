'use client';

import Link from 'next/link';
import { RefreshCw, SlidersHorizontal, TrendingUp } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';

import type { ChanlunKlineResponse } from '@/app/api/chanlun/kline/route';
import {
  ChanlunKlineCanvas,
  type ChanlunLayerVisibility,
} from '@/components/chanlun/ChanlunKlineCanvas';
import { ChanlunGraftBadge } from '@/components/dragon-head-v2/ChanlunGraftBadge';
import { formatPct, formatPrice, pctColorVar } from '@/components/dragon-head-v2/helpers';
import { ErrorNotice } from '@/components/ErrorNotice';
import {
  CHANLUN_BACKTEST_PRESETS,
  DEFAULT_ASHARE_CHANLUN_BACKTEST_CONFIG,
  computeCausalBreadthSeries,
  createChanlunBacktestConfigFromPreset,
  runAShareChanlunBacktest,
  type AShareChanlunBacktestConfig,
  type AShareChanlunBacktestTrade,
  type AShareChanlunLookbackYears,
  type AShareChanlunMaxStopLossPct,
  type AShareChanlunPresetId,
  type AShareChanlunRegimeGateMode,
  type AShareV2RegimeTier,
  type AShareV3SentimentState,
} from '@/lib/chanlun/backtest';
import { buildDemoChanlunKline } from '@/lib/chanlun/demo-kline';
import {
  analyzeAShareChanlunSeries,
  computeBoardAdaptiveStopPx,
} from '@/lib/chanlun/engine';
import { requestChanlunKline } from '@/lib/client-api';
import type { ApiError } from '@/lib/contracts/qimen';
import type { PoolStock } from '@/lib/contracts/strategy';
import { useToast } from '@/lib/hooks/use-toast';
import { addToPool, createPool, getActivePool } from '@/lib/services/stock-pool';
import { toApiError } from '@/lib/utils/api-error';
import { getShanghaiDateString } from '@/lib/utils/date';

const QUICK_ASHARE_SAMPLES = [
  { code: '300308', name: '中际旭创' },
  { code: '601138', name: '工业富联' },
  { code: '300059', name: '东方财富' },
  { code: '002594', name: '比亚迪' },
  { code: '600519', name: '贵州茅台' },
  { code: '601012', name: '隆基绿能' },
] as const;

type FineBuyTypeKey =
  | 'b1'
  | 'b2'
  | 'b2s'
  | 'b3b'
  | 'b3a'
  | 'firstYin'
  | 'donchian20d'
  | 'zgBreakout';

const BUY_TYPE_OPTIONS: Array<{
  key: FineBuyTypeKey;
  label: string;
  hint: string;
}> = [
  { key: 'b1', label: '一买 / 1p', hint: '冰点底背驰' },
  { key: 'b2', label: '二买', hint: '回踩不破前低' },
  { key: 'b2s', label: '类二买 (2s)', hint: 'V3/V2默认剪枝' },
  { key: 'b3b', label: '三买 (3b)', hint: '离中枢回踩' },
  { key: 'b3a', label: '三买 (3a)', hint: 'V3/V2默认剪枝' },
  { key: 'firstYin', label: '缩量首阴', hint: '强股首阴回踩' },
  { key: 'donchian20d', label: '20D 突破', hint: '放量趋势突破' },
  { key: 'zgBreakout', label: 'ZG / 颈线', hint: 'V3/V2默认剪枝' },
];

function isFineBuyTypeChecked(
  cfg: AShareChanlunBacktestConfig['buyTypes'],
  key: FineBuyTypeKey,
): boolean {
  switch (key) {
    case 'b3a':
      return cfg.b3a ?? cfg.b3;
    case 'b3b':
      return cfg.b3b ?? cfg.b3;
    case 'zgBreakout':
      return cfg.zgBreakout ?? cfg.breakout;
    case 'donchian20d':
      return cfg.donchian20d ?? cfg.breakout;
    default:
      return cfg[key];
  }
}

function v3SentimentStyle(state: AShareV3SentimentState): {
  bg: string;
  border: string;
  color: string;
  hint: string;
} {
  switch (state) {
    case 'MAIN_UP':
      return {
        bg: 'var(--tint)',
        border: 'var(--jade)',
        color: 'var(--jade)',
        hint: '双指共振或强接力主升，满额释放仓位',
      };
    case 'LAUNCH':
      return {
        bg: 'color-mix(in srgb, var(--jade) 14%, transparent)',
        border: 'color-mix(in srgb, var(--jade) 60%, var(--stroke))',
        color: 'var(--jade)',
        hint: '结构启动发酵，按本板块趋势放行',
      };
    case 'ICE_REBOUND':
      return {
        bg: 'color-mix(in srgb, #38bdf8 14%, transparent)',
        border: 'color-mix(in srgb, #38bdf8 55%, var(--stroke))',
        color: '#38bdf8',
        hint: '宽度冰点修复，仅放行 1 / 1p 底部背驰买点',
      };
    case 'HIGH_DIVERGENCE':
      return {
        bg: 'color-mix(in srgb, var(--gold) 16%, transparent)',
        border: 'var(--gold)',
        color: 'var(--gold)',
        hint: '高位炸板分歧，半仓谨慎且仅放行 TightGene ≥ 4.0',
      };
    case 'FREEZE_EBB':
    default:
      return {
        bg: 'color-mix(in srgb, var(--up) 14%, transparent)',
        border: 'color-mix(in srgb, var(--up) 50%, var(--stroke))',
        color: 'var(--up)',
        hint: '退潮冰封严格防守，新开仓预算 0% 空仓等待',
      };
  }
}

function formatSignedPctDecimal(val: number, digits = 2): string {
  const pct = val * 100;
  return `${pct >= 0 ? '+' : ''}${pct.toFixed(digits)}%`;
}

function v2TierStyle(tier: AShareV2RegimeTier): {
  bg: string;
  border: string;
  color: string;
} {
  switch (tier) {
    case 'ATTACK':
      return { bg: 'var(--tint)', border: 'var(--jade)', color: 'var(--jade)' };
    case 'SELECTIVE':
      return {
        bg: 'color-mix(in srgb, var(--gold) 15%, transparent)',
        border: 'var(--gold)',
        color: 'var(--gold)',
      };
    case 'ICE_RECOVERY':
      return {
        bg: 'color-mix(in srgb, var(--jade) 12%, transparent)',
        border: 'color-mix(in srgb, var(--jade) 55%, var(--stroke))',
        color: 'var(--jade)',
      };
    case 'FREEZE':
    default:
      return {
        bg: 'color-mix(in srgb, var(--up) 12%, transparent)',
        border: 'color-mix(in srgb, var(--up) 45%, var(--stroke))',
        color: 'var(--up)',
      };
  }
}

const VIEW_RANGE_OPTIONS: Array<{ value: number | 'all'; label: string }> = [
  { value: 60, label: '近60日' },
  { value: 120, label: '近120日' },
  { value: 250, label: '近250日' },
  { value: 'all', label: '全部' },
];

type AShareChanlunWorkbenchProps = {
  initialCode?: string;
  demoMode?: boolean;
};

function EquityCurveChart({
  points,
}: {
  points: Array<{ date: string; nav: number; buyHoldNav: number }>;
}) {
  if (points.length < 2) {
    return (
      <div
        className="flex h-36 items-center justify-center rounded-xl border text-xs"
        style={{ background: 'var(--lift)', borderColor: 'var(--stroke)', color: 'var(--text-muted)' }}
      >
        样本区间不足，无法绘制净值曲线
      </div>
    );
  }

  const W = 560;
  const H = 156;
  const padL = 8;
  const padR = 46;
  const padT = 14;
  const padB = 20;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  let minV = Infinity;
  let maxV = -Infinity;
  for (const pt of points) {
    minV = Math.min(minV, pt.nav, pt.buyHoldNav);
    maxV = Math.max(maxV, pt.nav, pt.buyHoldNav);
  }
  const span = Math.max(0.05, maxV - minV);
  minV = Math.max(0.05, minV - span * 0.08);
  maxV += span * 0.08;

  const xOf = (i: number) => padL + (i / (points.length - 1)) * plotW;
  const yOf = (v: number) => padT + ((maxV - v) / (maxV - minV)) * plotH;

  const navPath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${xOf(i).toFixed(1)},${yOf(p.nav).toFixed(1)}`)
    .join(' ');
  const bhPath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${xOf(i).toFixed(1)},${yOf(p.buyHoldNav).toFixed(1)}`)
    .join(' ');
  const areaPath = `${navPath} L${xOf(points.length - 1).toFixed(1)},${(padT + plotH).toFixed(1)} L${xOf(0).toFixed(1)},${(padT + plotH).toFixed(1)} Z`;

  const last = points.at(-1)!;
  const first = points[0]!;
  const yOne = yOf(1);

  return (
    <div
      className="w-full min-w-0 overflow-hidden rounded-xl border p-2.5"
      data-testid="chanlun-equity-curve"
      style={{ background: 'var(--lift)', borderColor: 'var(--stroke)' }}
    >
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
          零前视策略净值曲线（起始 = 1.00）
        </span>
        <div className="flex items-center gap-3" style={{ fontFamily: 'var(--number)' }}>
          <span style={{ color: 'var(--jade)' }}>
            ● 策略 {last.nav.toFixed(2)}x
          </span>
          <span style={{ color: 'var(--gold)' }}>
            ┄ 买入持有 {last.buyHoldNav.toFixed(2)}x
          </span>
        </div>
      </div>

      <svg
        aria-label="策略净值与买入持有对比曲线"
        className="block h-36 w-full"
        preserveAspectRatio="none"
        viewBox={`0 0 ${W} ${H}`}
      >
        <defs>
          <linearGradient id="chanlunNavFill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="var(--jade)" stopOpacity="0.28" />
            <stop offset="100%" stopColor="var(--jade)" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {/* Baseline 1.0 */}
        {yOne >= padT && yOne <= padT + plotH ? (
          <line
            stroke="var(--stroke)"
            strokeDasharray="3 3"
            x1={padL}
            x2={padL + plotW}
            y1={yOne}
            y2={yOne}
          />
        ) : null}

        <path d={areaPath} fill="url(#chanlunNavFill)" />
        <path
          d={bhPath}
          fill="none"
          stroke="var(--gold)"
          strokeDasharray="4 3"
          strokeOpacity="0.78"
          strokeWidth="1.5"
        />
        <path d={navPath} fill="none" stroke="var(--jade)" strokeWidth="2" />

        <text
          fill="var(--text-muted)"
          fontFamily="var(--number)"
          fontSize="10"
          x={padL + plotW + 4}
          y={padT + 9}
        >
          {maxV.toFixed(2)}
        </text>
        <text
          fill="var(--text-muted)"
          fontFamily="var(--number)"
          fontSize="10"
          x={padL + plotW + 4}
          y={padT + plotH}
        >
          {minV.toFixed(2)}
        </text>
        <text
          fill="var(--text-muted)"
          fontFamily="var(--number)"
          fontSize="10"
          x={padL}
          y={H - 4}
        >
          {first.date}
        </text>
        <text
          fill="var(--text-muted)"
          fontFamily="var(--number)"
          fontSize="10"
          textAnchor="end"
          x={padL + plotW}
          y={H - 4}
        >
          {last.date}
        </text>
      </svg>
    </div>
  );
}

export function AShareChanlunWorkbench({
  initialCode = '300308',
  demoMode = false,
}: AShareChanlunWorkbenchProps) {
  const normalizedInitial = /^\d{6}$/.test(initialCode.trim())
    ? initialCode.trim()
    : '300308';

  const [activeCode, setActiveCode] = useState(normalizedInitial);
  const [inputCode, setInputCode] = useState(normalizedInitial);
  const [klineData, setKlineData] = useState<ChanlunKlineResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<ApiError | null>(null);
  const [poolStocks, setPoolStocks] = useState<PoolStock[]>([]);
  const [toastMessage, setToastMessage] = useToast();

  // Chart layers & zoom
  const [layers, setLayers] = useState<ChanlunLayerVisibility>({
    bis: true,
    zhongshus: true,
    ma: true,
    signals: true,
    stops: true,
  });
  const [visibleCount, setVisibleCount] = useState<number | 'all'>(120);
  const [selectedTradeId, setSelectedTradeId] = useState<number | null>(null);

  // Tunable backtest configuration (default: V3 A股情绪+利用)
  const [config, setConfig] = useState<AShareChanlunBacktestConfig>(
    DEFAULT_ASHARE_CHANLUN_BACKTEST_CONFIG,
  );

  // Sync stock pool quick-jump list on mount
  const refreshPoolStocks = useCallback(() => {
    const active = getActivePool();
    setPoolStocks(active?.stocks ?? []);
  }, []);

  useEffect(() => {
    refreshPoolStocks();
  }, [refreshPoolStocks]);

  const loadTicker = useCallback(
    async (code: string, refresh = false) => {
      setIsLoading(true);
      setError(null);
      setSelectedTradeId(null);

      try {
        const data = demoMode
          ? buildDemoChanlunKline(code)
          : await requestChanlunKline(code, { refresh });
        setKlineData(data);
        setActiveCode(data.code);
        setInputCode(data.code);
      } catch (nextError) {
        setError(
          toApiError(
            nextError,
            'DATA_SOURCE_ERROR',
            `无法获取 ${code} 的前复权日K数据，请检查代码或稍后重试。`,
          ),
        );
      } finally {
        setIsLoading(false);
      }
    },
    [demoMode],
  );

  useEffect(() => {
    void loadTicker(normalizedInitial, false);
  }, [loadTicker, normalizedInitial]);

  // 1. Precompute full strictly-causal Chanlun structure ONCE per loaded ticker
  const seriesAnalysis = useMemo(() => {
    if (!klineData || klineData.bars.length === 0) return null;
    return analyzeAShareChanlunSeries(klineData.bars, klineData.code, {
      stockName: klineData.name,
    });
  }, [klineData]);

  // 2. Precompute strictly-causal historical market-breadth series ONCE per loaded ticker
  const breadthSeries = useMemo(() => {
    if (!klineData) return [];
    return computeCausalBreadthSeries({
      csi300Bars: klineData.benchmarks.csi300,
      chinextBars: klineData.benchmarks.chinext,
      csi1000Bars: klineData.benchmarks.csi1000,
      liveBreadthSnapshot: klineData.liveBreadth ?? null,
    });
  }, [klineData]);

  // 3. Re-run real-constraint causal backtest in <1ms whenever ANY parameter toggles!
  const backtestResult = useMemo(() => {
    if (!klineData || !seriesAnalysis) return null;
    return runAShareChanlunBacktest(klineData.bars, klineData.code, config, {
      breadthSeries,
      precomputedSeries: seriesAnalysis,
      stockName: klineData.name,
    });
  }, [breadthSeries, config, klineData, seriesAnalysis]);

  const selectedTrade: AShareChanlunBacktestTrade | null = useMemo(() => {
    if (!backtestResult || selectedTradeId === null) return null;
    return backtestResult.trades.find((tr) => tr.id === selectedTradeId) ?? null;
  }, [backtestResult, selectedTradeId]);

  function handleSearchSubmit(event: FormEvent) {
    event.preventDefault();
    const cleaned = inputCode.trim();
    if (!/^\d{6}$/.test(cleaned)) {
      setError({
        code: 'INVALID_STOCK_CODE',
        message: '请输入 6 位 A 股代码（例如 300308、601138、600519）。',
      });
      return;
    }
    void loadTicker(cleaned, false);
  }

  function applyPreset(presetId: Exclude<AShareChanlunPresetId, 'custom'>) {
    setConfig((current) =>
      createChanlunBacktestConfigFromPreset(presetId, {
        lookbackYears: current.lookbackYears,
      }),
    );
    setSelectedTradeId(null);
  }

  function updateConfig(
    updater: (prev: AShareChanlunBacktestConfig) => AShareChanlunBacktestConfig,
  ) {
    setConfig((prev) => ({
      ...updater(prev),
      preset: 'custom',
    }));
    setSelectedTradeId(null);
  }

  function toggleBuyType(key: FineBuyTypeKey) {
    updateConfig((prev) => {
      const next = { ...prev.buyTypes };
      const curVal = isFineBuyTypeChecked(prev.buyTypes, key);
      if (key === 'b3a' || key === 'b3b') {
        const nextB3a = key === 'b3a' ? !curVal : (prev.buyTypes.b3a ?? prev.buyTypes.b3);
        const nextB3b = key === 'b3b' ? !curVal : (prev.buyTypes.b3b ?? prev.buyTypes.b3);
        next.b3a = nextB3a;
        next.b3b = nextB3b;
        next.b3 = nextB3a || nextB3b;
      } else if (key === 'zgBreakout' || key === 'donchian20d') {
        const nextZg =
          key === 'zgBreakout' ? !curVal : (prev.buyTypes.zgBreakout ?? prev.buyTypes.breakout);
        const nextDon =
          key === 'donchian20d' ? !curVal : (prev.buyTypes.donchian20d ?? prev.buyTypes.breakout);
        next.zgBreakout = nextZg;
        next.donchian20d = nextDon;
        next.breakout = nextZg || nextDon;
      } else {
        next[key] = !curVal;
      }
      return {
        ...prev,
        buyTypes: next,
      };
    });
  }

  function toggleLayer(key: keyof ChanlunLayerVisibility) {
    setLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  function handleAddToPool() {
    if (!klineData || !seriesAnalysis) return;
    const pool = getActivePool() ?? createPool('龙头×缠论观察池', []);
    const g = seriesAnalysis.latestGraft;
    const today = getShanghaiDateString();
    addToPool(pool.id, [
      {
        stockCode: klineData.code,
        stockName: klineData.name,
        market: klineData.market,
        addReason: 'manual',
        addDate: today,
        addedAsOf: klineData.asOf,
        addSource: `A股缠论工作台 · ${g.summaryTag}`,
        chanlunGraft: {
          latestBuyType: g.latestBuyType,
          latestBuyDate: g.latestBuyDate,
          signalAgeDays: g.signalAgeDays,
          pivotStopPx: g.pivotStopPx,
          stopWidthPct: g.stopWidthPct,
          trendDefensePx: g.trendDefensePx,
          limitUpLocked: g.limitUpLocked,
          firstYinPullback: g.firstYinPullback,
          zgBreakout: g.zgBreakout,
          graftVerdict: g.graftVerdict,
          summaryTag: g.summaryTag,
        },
      },
    ]);
    refreshPoolStocks();
    setToastMessage(`已将 ${klineData.code} ${klineData.name} 加入股票池「${pool.name}」。`);
  }

  const latestBar = seriesAnalysis?.bars.at(-1) ?? null;
  const latestState = seriesAnalysis?.dailyStates.at(-1) ?? null;
  const latestGraft = seriesAnalysis?.latestGraft ?? null;
  const liveAdaptiveStop = useMemo(() => {
    if (!latestBar || !latestState || !seriesAnalysis) return null;
    const isB1Latest =
      latestGraft?.latestBuyType === '1' || latestGraft?.latestBuyType === '1p';
    return computeBoardAdaptiveStopPx({
      close: latestBar.close,
      atr14: latestState.atr14,
      limitPct: seriesAnalysis.limitPct,
      pivotStopPx: latestGraft?.pivotStopPx ?? null,
      isB1: isB1Latest,
    });
  }, [latestBar, latestGraft, latestState, seriesAnalysis]);
  const inPool = poolStocks.some((s) => s.stockCode === activeCode);

  return (
    <section className="workbench-page min-w-0" data-testid="chanlun-workbench-page">
      {/* Page Header */}
      <header className="workbench-page-header">
        <div>
          <p className="mystic-section-label">A股缠论工作台 · V3</p>
          <h2>A 股缠论可视化与参数调优</h2>
          <p>
            展示严格老笔、笔中枢 ZG/ZD、MA20/50、涨停板标记与因果买卖点；默认启用 V3 A股情绪+利用（严格 T-1 5态情绪周期门控 + 缩量僵尸仓位时间止损 + V2分板双核与分期印花税），可一键与 V2/G3/G1/B0 并排对比并毫秒级零前视重算。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            className="mystic-chip font-semibold"
            data-testid="chanlun-premarket-link"
            href="/stock-pool#premarket-splitcap-section"
            style={{
              background: 'var(--tint)',
              borderColor: 'var(--jade)',
              color: 'var(--jade)',
            }}
          >
            盘前 08:50 大小盘观察单 →
          </Link>
          <span className="mystic-chip">V3 5态情绪 · 零前视</span>
          <span className="mystic-chip">A股微观约束</span>
          <span className="mystic-chip">
            {klineData ? `基准日 ${klineData.asOf}` : '加载中'}
          </span>
        </div>
      </header>

      {/* Ticker Search Bar + Pool Quick-Jump + Samples */}
      <section
        className="mt-5 rounded-[14px] border p-4"
        style={{ background: 'var(--paper)', borderColor: 'var(--stroke)' }}
      >
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={handleSearchSubmit}
          >
            <input
              aria-label="输入6位A股代码"
              className="mystic-input w-40 sm:w-48"
              data-testid="chanlun-code-input"
              maxLength={6}
              onChange={(event) => setInputCode(event.target.value)}
              placeholder="6位代码 如 300308"
              type="text"
              value={inputCode}
            />
            <button
              className="mystic-button-primary px-4 py-2 text-xs"
              data-testid="chanlun-load-btn"
              disabled={isLoading}
              type="submit"
            >
              {isLoading ? '加载中…' : '加载标的'}
            </button>
            <button
              aria-label="刷新日K线"
              className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium"
              disabled={isLoading}
              onClick={() => void loadTicker(activeCode, true)}
              style={{
                background: 'var(--lift)',
                borderColor: 'var(--stroke)',
                color: 'var(--text-primary)',
              }}
              type="button"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              刷新
            </button>
          </form>

          {/* Pool Quick-Jump Dropdown */}
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
              <span className="shrink-0">股票池快跳</span>
              <select
                aria-label="从股票池快速切换标的"
                className="mystic-select min-w-[11rem] text-xs"
                data-testid="chanlun-pool-jump-select"
                onChange={(event) => {
                  const next = event.target.value;
                  if (next) void loadTicker(next, false);
                }}
                value={inPool ? activeCode : ''}
              >
                <option value="">
                  {poolStocks.length > 0
                    ? `选择池内标的（共 ${poolStocks.length} 只）`
                    : '股票池暂无标的'}
                </option>
                {poolStocks.map((stock) => (
                  <option key={stock.stockCode} value={stock.stockCode}>
                    {stock.stockCode} {stock.stockName}
                    {stock.chanlunGraft?.summaryTag
                      ? ` · ${stock.chanlunGraft.summaryTag}`
                      : ''}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        {/* Quick A-share samples */}
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            常用样本：
          </span>
          {QUICK_ASHARE_SAMPLES.map((sample) => {
            const isCurrent = activeCode === sample.code;
            return (
              <button
                className="rounded-full border px-2.5 py-1 text-xs font-medium transition-colors"
                data-testid={`chanlun-sample-${sample.code}`}
                key={sample.code}
                onClick={() => void loadTicker(sample.code, false)}
                style={
                  isCurrent
                    ? { background: 'var(--tint)', borderColor: 'var(--jade)', color: 'var(--jade)' }
                    : { background: 'var(--lift)', borderColor: 'var(--stroke)', color: 'var(--text-secondary)' }
                }
                type="button"
              >
                <span style={{ fontFamily: 'var(--number)' }}>{sample.code}</span> {sample.name}
              </button>
            );
          })}
        </div>
      </section>

      {error ? (
        <div className="mt-4">
          <ErrorNotice error={error} title="缠论K线加载异常" />
        </div>
      ) : null}

      {/* Main Content */}
      {isLoading && !seriesAnalysis ? (
        <div
          className="mt-5 animate-pulse rounded-[14px] border p-6"
          data-testid="chanlun-loading-skeleton"
          style={{ background: 'var(--paper)', borderColor: 'var(--stroke)' }}
        >
          <div className="h-5 w-48 rounded" style={{ background: 'var(--lift)' }} />
          <div className="mt-4 h-72 w-full rounded-xl" style={{ background: 'var(--lift)' }} />
        </div>
      ) : null}

      {klineData && seriesAnalysis && backtestResult ? (
        <div className="mt-5 space-y-5">
          {/* Stock Summary + Graft Status + Actions */}
          <section
            className="rounded-[14px] border p-4"
            data-testid="chanlun-stock-summary"
            style={{ background: 'var(--paper)', borderColor: 'var(--stroke)' }}
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <TrendingUp className="h-4 w-4" style={{ color: 'var(--gold)' }} />
                  <h3 className="text-xl font-bold" style={{ color: 'var(--text-primary)' }}>
                    <span style={{ fontFamily: 'var(--number)' }}>{klineData.code}</span>{' '}
                    {klineData.name}
                  </h3>
                  <span
                    className="rounded border px-2 py-0.5 text-[11px] font-medium"
                    data-testid="chanlun-board-badge"
                    style={{ background: 'var(--lift)', borderColor: 'var(--stroke)', color: 'var(--gold)' }}
                  >
                    {seriesAnalysis.boardTag} · {klineData.market} · ±{klineData.limitPct}% 涨跌停
                  </span>
                  {latestBar ? (
                    <span
                      className="text-base font-bold"
                      style={{ fontFamily: 'var(--number)', color: pctColorVar(latestBar.pctChg) }}
                    >
                      {formatPrice(latestBar.close)} ({formatPct(latestBar.pctChg)})
                    </span>
                  ) : null}
                </div>

                {latestGraft ? (
                  <div className="mt-2">
                    <ChanlunGraftBadge graft={latestGraft} layout="card" />
                  </div>
                ) : null}

                {/* Live A-Share V2 Diagnostics Badge Strip */}
                {latestState ? (
                  <div
                    className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]"
                    data-testid="chanlun-v2-diagnostics"
                  >
                    {(() => {
                      const tierTone = v2TierStyle(backtestResult.latestV2Regime.tier);
                      const pctAb = backtestResult.latestV2Regime.pctAboveMa20;
                      return (
                        <span
                          className="rounded border px-2 py-0.5 font-semibold"
                          data-testid="chanlun-v2-regime-badge"
                          style={{
                            background: tierTone.bg,
                            borderColor: tierTone.border,
                            color: tierTone.color,
                          }}
                        >
                          V2 {backtestResult.latestV2Regime.tier} · {backtestResult.latestV2Regime.tierCn} (
                          {Math.round(backtestResult.latestV2Regime.weightMultiplier * 100)}%)
                          {pctAb !== null ? ` · 宽度${Math.round(pctAb * 100)}%` : ''}
                        </span>
                      );
                    })()}

                    <span
                      className="rounded border px-2 py-0.5 font-medium"
                      data-testid="chanlun-v2-gene-badge"
                      style={
                        latestState.strongGeneCount20 >= 1
                          ? { background: 'var(--tint)', borderColor: 'var(--jade)', color: 'var(--jade)' }
                          : { background: 'var(--lift)', borderColor: 'var(--stroke)', color: 'var(--text-muted)' }
                      }
                    >
                      涨停基因(20D)：
                      {latestState.strongGeneCount20 >= 1
                        ? `${latestState.strongGeneCount20}次${latestState.luCount20 >= 1 ? `(涨停${latestState.luCount20})` : ''}`
                        : '无'}
                    </span>

                    <span
                      className="rounded border px-2 py-0.5 font-medium"
                      data-testid="chanlun-v2-mid-badge"
                      style={
                        latestState.lastGeneMid === null
                          ? { background: 'var(--lift)', borderColor: 'var(--stroke)', color: 'var(--text-muted)' }
                          : latestState.holdsGeneMid
                            ? { background: 'var(--tint)', borderColor: 'var(--jade)', color: 'var(--jade)' }
                            : {
                                background: 'color-mix(in srgb, var(--up) 12%, transparent)',
                                borderColor: 'color-mix(in srgb, var(--up) 40%, var(--stroke))',
                                color: 'var(--up)',
                              }
                      }
                    >
                      {latestState.lastGeneMid === null
                        ? '半位守住：无锚点'
                        : latestState.holdsGeneMid
                          ? `半位守住 ≥${formatPrice(latestState.lastGeneMid)}`
                          : `跌破半位 <${formatPrice(latestState.lastGeneMid)}`}
                    </span>

                    <span
                      className="rounded border px-2 py-0.5 font-medium"
                      data-testid="chanlun-v2-climax-badge"
                      style={
                        latestState.climaxTrap
                          ? {
                              background: 'color-mix(in srgb, var(--up) 14%, transparent)',
                              borderColor: 'var(--up)',
                              color: 'var(--up)',
                            }
                          : latestState.hiZone
                            ? {
                                background: 'color-mix(in srgb, var(--gold) 14%, transparent)',
                                borderColor: 'var(--gold)',
                                color: 'var(--gold)',
                              }
                            : { background: 'var(--lift)', borderColor: 'var(--stroke)', color: 'var(--jade)' }
                      }
                    >
                      高位排雷：
                      {latestState.climaxTrap
                        ? `${latestState.climaxTrapReason ?? '派发预警'}(1/1p豁免)`
                        : latestState.hiZone
                          ? '高位关注(无派发)'
                          : '安全'}
                    </span>

                    {liveAdaptiveStop ? (
                      <span
                        className="rounded border px-2 py-0.5 font-medium"
                        data-testid="chanlun-v2-stop-badge"
                        style={{
                          fontFamily: 'var(--number)',
                          background: 'var(--lift)',
                          borderColor: 'var(--stroke)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        T+1 止损位 {formatPrice(liveAdaptiveStop.stopPx)} (−
                        {liveAdaptiveStop.stopWidthPct.toFixed(1)}% / 上限
                        {liveAdaptiveStop.maxStopLossPct}%)
                      </span>
                    ) : null}

                    {latestState.avgAmt20 !== null || latestState.turnoverRate !== null ? (
                      <span
                        className="rounded border px-2 py-0.5"
                        style={{
                          fontFamily: 'var(--number)',
                          background: 'var(--lift)',
                          borderColor: 'var(--stroke)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        {latestState.avgAmt20 !== null
                          ? `20D均额 ${(latestState.avgAmt20 / 1e8).toFixed(2)}亿`
                          : ''}
                        {latestState.avgAmt20 !== null && latestState.turnoverRate !== null ? ' · ' : ''}
                        {latestState.turnoverRate !== null
                          ? `换手 ${latestState.turnoverRate.toFixed(2)}%`
                          : ''}
                      </span>
                    ) : null}
                  </div>
                ) : null}

                <div
                  className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs"
                  style={{ fontFamily: 'var(--number)', color: 'var(--text-muted)' }}
                >
                  <span>日K {seriesAnalysis.stats.rawBars} 根</span>
                  <span>严格老笔 {seriesAnalysis.stats.sureStrokes} 笔</span>
                  <span>笔中枢 {seriesAnalysis.stats.zhongshusCount} 个</span>
                  {latestGraft?.zgLevel != null && latestGraft?.zdLevel != null ? (
                    <span>
                      最新中枢 [{formatPrice(latestGraft.zdLevel)} ~ {formatPrice(latestGraft.zgLevel)}]
                    </span>
                  ) : null}
                  <span>
                    因果信号 买{seriesAnalysis.stats.buySignalsCount} / 卖{seriesAnalysis.stats.sellSignalsCount}
                  </span>
                  <span>涨停日 {seriesAnalysis.stats.limitUpDays} 天</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  className="mystic-button-secondary px-3 py-1.5 text-xs"
                  data-testid="chanlun-add-pool-btn"
                  onClick={handleAddToPool}
                  type="button"
                >
                  {inPool ? '更新池内缠论数据' : '+ 加入股票池'}
                </button>
                <Link
                  className="mystic-chip"
                  href={`/diagnosis/${klineData.code}?from=/chanlun`}
                >
                  奇门深度诊断
                </Link>
              </div>
            </div>
          </section>

          {/* Live V3 5-State A-Share Sentiment Telemetry Card */}
          {(() => {
            const s = backtestResult.latestV3Sentiment;
            const tone = v3SentimentStyle(s.state);
            return (
              <section
                className="min-w-0 rounded-[14px] border p-4"
                data-testid="chanlun-v3-sentiment-card"
                style={{ background: 'var(--paper)', borderColor: tone.border }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="rounded-md border px-2.5 py-1 text-xs font-bold"
                      data-testid="chanlun-v3-state-badge"
                      style={{
                        background: tone.bg,
                        borderColor: tone.border,
                        color: tone.color,
                      }}
                    >
                      V3 五态情绪：{s.stateCn} ({s.state})
                    </span>
                    <span
                      className="rounded-md border px-2 py-1 text-xs font-semibold"
                      data-testid="chanlun-v3-budget-slots"
                      style={{
                        fontFamily: 'var(--number)',
                        background: 'var(--lift)',
                        borderColor: 'var(--stroke)',
                        color: s.regimeBudgetPct > 0 ? 'var(--gold)' : 'var(--up)',
                      }}
                    >
                      预算 {s.regimeBudgetPct}% · 推荐 {s.recommendedSlots}/{s.recommendedMaxSlots} 槽
                    </span>
                    <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                      {tone.hint}
                    </span>
                  </div>
                  <span
                    className="rounded border px-2 py-0.5 text-[10px]"
                    style={{
                      background: 'var(--lift)',
                      borderColor: 'var(--stroke)',
                      color: 'var(--text-muted)',
                      fontFamily: 'var(--number)',
                    }}
                  >
                    {s.date ? `T-1 ${s.date}` : 'T-1 因果'} · {s.isProxyTelemetry ? '指数代理遥测' : '跨截面实测'}
                  </span>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
                  <div
                    className="min-w-0 rounded-xl border px-2.5 py-2"
                    data-testid="chanlun-v3-metric-prem"
                    style={{ background: 'var(--lift)', borderColor: 'var(--stroke)' }}
                  >
                    <span className="block truncate text-[10px]" style={{ color: 'var(--text-muted)' }}>
                      昨涨停3日溢价
                    </span>
                    <strong
                      className="mt-0.5 block text-sm font-bold"
                      style={{
                        fontFamily: 'var(--number)',
                        color: s.yestLuPrem3d >= 0 ? 'var(--up)' : 'var(--down)',
                      }}
                    >
                      {formatSignedPctDecimal(s.yestLuPrem3d, 2)}
                    </strong>
                    <span
                      className="block truncate text-[10px]"
                      style={{ fontFamily: 'var(--number)', color: 'var(--text-muted)' }}
                    >
                      1日 {formatSignedPctDecimal(s.yestLuPrem1d, 2)}
                    </span>
                  </div>

                  <div
                    className="min-w-0 rounded-xl border px-2.5 py-2"
                    data-testid="chanlun-v3-metric-blast"
                    style={{ background: 'var(--lift)', borderColor: 'var(--stroke)' }}
                  >
                    <span className="block truncate text-[10px]" style={{ color: 'var(--text-muted)' }}>
                      3日炸板率
                    </span>
                    <strong
                      className="mt-0.5 block text-sm font-bold"
                      style={{
                        fontFamily: 'var(--number)',
                        color: s.blastRate3d >= 0.45 ? 'var(--up)' : 'var(--text-primary)',
                      }}
                    >
                      {(s.blastRate3d * 100).toFixed(1)}%
                    </strong>
                    <span
                      className="block truncate text-[10px]"
                      style={{ fontFamily: 'var(--number)', color: 'var(--text-muted)' }}
                    >
                      1日 {(s.blastRate1d * 100).toFixed(1)}%
                    </span>
                  </div>

                  <div
                    className="min-w-0 rounded-xl border px-2.5 py-2"
                    data-testid="chanlun-v3-metric-limits"
                    style={{ background: 'var(--lift)', borderColor: 'var(--stroke)' }}
                  >
                    <span className="block truncate text-[10px]" style={{ color: 'var(--text-muted)' }}>
                      涨停 / 跌停 / 炸板
                    </span>
                    <strong
                      className="mt-0.5 block text-sm font-bold"
                      style={{ fontFamily: 'var(--number)', color: 'var(--text-primary)' }}
                    >
                      <span style={{ color: 'var(--up)' }}>{s.limitUpCount}</span>
                      {' / '}
                      <span style={{ color: 'var(--down)' }}>{s.limitDownCount}</span>
                      {' / '}
                      <span style={{ color: 'var(--gold)' }}>{s.explodedCount}</span>
                    </strong>
                    <span
                      className="block truncate text-[10px]"
                      style={{ fontFamily: 'var(--number)', color: 'var(--text-muted)' }}
                    >
                      最高连板 {s.maxHeight} 板
                    </span>
                  </div>

                  <div
                    className="min-w-0 rounded-xl border px-2.5 py-2"
                    data-testid="chanlun-v3-metric-breadth"
                    style={{ background: 'var(--lift)', borderColor: 'var(--stroke)' }}
                  >
                    <span className="block truncate text-[10px]" style={{ color: 'var(--text-muted)' }}>
                      宽度 %&gt;MA20
                    </span>
                    <strong
                      className="mt-0.5 block text-sm font-bold"
                      style={{ fontFamily: 'var(--number)', color: 'var(--jade)' }}
                    >
                      {s.pctAboveMa20 !== null ? `${(s.pctAboveMa20 * 100).toFixed(1)}%` : '—'}
                    </strong>
                    <span
                      className="block truncate text-[10px]"
                      style={{
                        fontFamily: 'var(--number)',
                        color: s.dBreadth5 >= 0 ? 'var(--up)' : 'var(--down)',
                      }}
                    >
                      5日斜率 {formatSignedPctDecimal(s.dBreadth5, 1)}
                    </span>
                  </div>

                  <div
                    className="min-w-0 rounded-xl border px-2.5 py-2"
                    data-testid="chanlun-v3-metric-boards"
                    style={{ background: 'var(--lift)', borderColor: 'var(--stroke)' }}
                  >
                    <span className="block truncate text-[10px]" style={{ color: 'var(--text-muted)' }}>
                      双板指数路由
                    </span>
                    <strong
                      className="mt-0.5 block text-xs font-bold leading-5"
                      style={{
                        color: s.allowOwnTrend || s.allowIceB1 ? 'var(--jade)' : 'var(--up)',
                      }}
                    >
                      {seriesAnalysis.boardTag}{' '}
                      {s.allowOwnTrend ? '趋势放行' : s.allowIceB1 ? '仅1/1p冰点' : '禁开新仓'}
                    </strong>
                    <span className="block truncate text-[10px]" style={{ color: 'var(--text-muted)' }}>
                      10cm:{s.mainBull ? '多' : '空'} · 20cm:{s.smallBull ? '多' : '空'}
                    </span>
                  </div>

                  <div
                    className="min-w-0 rounded-xl border px-2.5 py-2"
                    data-testid="chanlun-v3-metric-slots"
                    style={{ background: 'var(--lift)', borderColor: 'var(--stroke)' }}
                  >
                    <span className="block truncate text-[10px]" style={{ color: 'var(--text-muted)' }}>
                      8槽仓位利用建议
                    </span>
                    <strong
                      className="mt-0.5 block text-sm font-bold"
                      style={{
                        fontFamily: 'var(--number)',
                        color: s.regimeBudgetPct > 0 ? 'var(--gold)' : 'var(--up)',
                      }}
                    >
                      {s.recommendedSlots} / {s.recommendedMaxSlots} 槽 ({s.regimeBudgetPct}%)
                    </strong>
                    <span className="block truncate text-[10px]" style={{ color: 'var(--text-muted)' }}>
                      {config.zombieExitEnabled
                        ? `僵尸止损≥${config.zombieMinHoldDays ?? 7}d`
                        : '僵尸止损已关'}
                    </span>
                  </div>
                </div>
              </section>
            );
          })()}

          {/* Interactive Canvas K-Line Chart + Layer Toggles */}
          <section
            className="rounded-[14px] border p-4"
            style={{ background: 'var(--paper)', borderColor: 'var(--stroke)' }}
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="图表图层开关">
                {(
                  [
                    ['bis', '老笔'],
                    ['zhongshus', '中枢'],
                    ['ma', 'MA20/50'],
                    ['signals', '买卖点'],
                    ['stops', '止损/防守'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    aria-pressed={layers[key]}
                    className="rounded-full border px-2.5 py-1 text-xs font-medium transition-colors"
                    data-testid={`chanlun-layer-${key}`}
                    key={key}
                    onClick={() => toggleLayer(key)}
                    style={
                      layers[key]
                        ? { background: 'var(--tint)', borderColor: 'var(--jade)', color: 'var(--jade)' }
                        : { background: 'var(--lift)', borderColor: 'var(--stroke)', color: 'var(--text-muted)' }
                    }
                    type="button"
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1" role="group" aria-label="K线视图范围">
                {VIEW_RANGE_OPTIONS.map((opt) => (
                  <button
                    aria-pressed={visibleCount === opt.value}
                    className="rounded-md border px-2.5 py-1 text-xs font-medium"
                    key={String(opt.value)}
                    onClick={() => {
                      setSelectedTradeId(null);
                      setVisibleCount(opt.value);
                    }}
                    style={
                      visibleCount === opt.value
                        ? { background: 'color-mix(in srgb, var(--gold) 16%, transparent)', borderColor: 'var(--gold)', color: 'var(--gold)' }
                        : { background: 'var(--lift)', borderColor: 'var(--stroke)', color: 'var(--text-secondary)' }
                    }
                    type="button"
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <ChanlunKlineCanvas
              activeDefensePx={
                selectedTrade?.defensePx ??
                backtestResult.kpis.currentPosition?.defensePx ??
                latestGraft?.trendDefensePx
              }
              activeStopPx={
                selectedTrade?.stopPx ??
                backtestResult.kpis.currentPosition?.stopPx ??
                (config.stopLossMode === 'board_adaptive'
                  ? liveAdaptiveStop?.stopPx
                  : latestGraft?.pivotStopPx) ??
                latestGraft?.pivotStopPx
              }
              analysis={seriesAnalysis}
              layers={layers}
              selectedTrade={selectedTrade}
              trades={backtestResult.trades}
              visibleCount={visibleCount}
            />

            {selectedTrade ? (
              <div
                className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-1.5 text-xs"
                style={{ background: 'var(--lift)', borderColor: 'var(--jade)', color: 'var(--text-secondary)' }}
              >
                <span>
                  正在聚焦第 #{selectedTrade.id} 笔交易：{selectedTrade.entryDate} 买 ({selectedTrade.entryReason}) →{' '}
                  {selectedTrade.exitDate} 卖 ({selectedTrade.exitReason})，净收益{' '}
                  <strong style={{ color: pctColorVar(selectedTrade.netPnlPct) }}>
                    {formatPct(selectedTrade.netPnlPct)}
                  </strong>
                </span>
                <button
                  className="text-xs underline"
                  onClick={() => setSelectedTradeId(null)}
                  style={{ color: 'var(--gold)' }}
                  type="button"
                >
                  清除聚焦
                </button>
              </div>
            ) : null}
          </section>

          {/* Live Tunable Parameters + Backtest KPI Dashboard */}
          <div className="grid min-w-0 grid-cols-1 gap-5 xl:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)]">
            {/* Tunable Parameter Control Panel */}
            <section
              className="min-w-0 rounded-[14px] border p-4"
              data-testid="chanlun-param-panel"
              style={{ background: 'var(--paper)', borderColor: 'var(--stroke)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <SlidersHorizontal className="h-4 w-4" style={{ color: 'var(--jade)' }} />
                  <h3 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
                    实时参数调优面板
                  </h3>
                </div>
                <span
                  className="rounded border px-2 py-0.5 text-[11px] font-medium"
                  data-testid="chanlun-active-preset-badge"
                  style={{
                    background: 'var(--lift)',
                    borderColor: 'var(--stroke)',
                    color: 'var(--gold)',
                  }}
                >
                  {config.preset === 'custom'
                    ? '自定义参数'
                    : CHANLUN_BACKTEST_PRESETS[config.preset].shortName}
                </span>
              </div>

              {/* 5 One-Click Presets (V3 Default + V2 / G3 / G1 / B0 Side-by-Side) */}
              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {(['v3_ashare', 'v2_ashare', 'g3_breadth', 'g1_graft', 'b0_legacy'] as const).map(
                  (presetId) => {
                    const meta = CHANLUN_BACKTEST_PRESETS[presetId];
                    const isActive = config.preset === presetId;
                    return (
                      <button
                        aria-pressed={isActive}
                        className={`rounded-xl border p-2.5 text-left transition-colors ${
                          presetId === 'v3_ashare' ? 'sm:col-span-2' : ''
                        }`}
                        data-testid={`chanlun-preset-${presetId}`}
                        key={presetId}
                        onClick={() => applyPreset(presetId)}
                        style={
                          isActive
                            ? {
                                background: 'var(--tint)',
                                borderColor: 'var(--jade)',
                                color: 'var(--jade)',
                              }
                            : {
                                background: 'var(--lift)',
                                borderColor: 'var(--stroke)',
                                color: 'var(--text-secondary)',
                              }
                        }
                        type="button"
                      >
                        <div className="flex items-center justify-between gap-1.5 text-xs font-semibold">
                          <span>{meta.name}</span>
                          {presetId === 'v3_ashare' ? (
                            <span
                              className="rounded px-1.5 py-0.5 text-[10px] font-medium"
                              style={{
                                background: 'color-mix(in srgb, var(--gold) 20%, transparent)',
                                color: 'var(--gold)',
                              }}
                            >
                              V3 默认推荐
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-1 text-[11px] leading-4 opacity-80">
                          {meta.description}
                        </p>
                      </button>
                    );
                  },
                )}
              </div>

              {/* Buy Type Checkboxes */}
              <div className="mt-4">
                <p className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                  买点信号勾选（V3/V2 默认保留 1/1p/2/3b/首阴/20D，其余可在自定义模式启用）
                </p>
                <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {BUY_TYPE_OPTIONS.map((opt) => {
                    const checked = isFineBuyTypeChecked(config.buyTypes, opt.key);
                    return (
                      <label
                        className="flex cursor-pointer items-start gap-2 rounded-lg border px-2 py-1.5 text-xs"
                        key={opt.key}
                        style={{
                          background: checked ? 'var(--tint)' : 'var(--lift)',
                          borderColor: checked ? 'var(--jade)' : 'var(--stroke)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        <input
                          checked={checked}
                          className="mt-0.5 shrink-0"
                          data-testid={`chanlun-buytype-${opt.key}`}
                          onChange={() => toggleBuyType(opt.key)}
                          type="checkbox"
                        />
                        <span className="min-w-0">
                          <span className="block truncate font-medium">{opt.label}</span>
                          <span className="block truncate text-[10px]" style={{ color: 'var(--text-muted)' }}>
                            {opt.hint}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Stop Loss Mode + Max Stop Loss Width + Lookback */}
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <div>
                  <span className="block text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                    止损基准模式
                  </span>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {(
                      [
                        ['board_adaptive', '分板自适应'],
                        ['pivot_bottom', '笔底实损'],
                        ['structural', '结构止损'],
                      ] as const
                    ).map(([mode, label]) => (
                      <button
                        aria-pressed={config.stopLossMode === mode}
                        className="flex-1 rounded-lg border px-2 py-1.5 text-xs font-medium whitespace-nowrap"
                        data-testid={`chanlun-stopmode-${mode}`}
                        key={mode}
                        onClick={() => updateConfig((p) => ({ ...p, stopLossMode: mode }))}
                        style={
                          config.stopLossMode === mode
                            ? { background: 'var(--tint)', borderColor: 'var(--jade)', color: 'var(--jade)' }
                            : { background: 'var(--lift)', borderColor: 'var(--stroke)', color: 'var(--text-secondary)' }
                        }
                        type="button"
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="block text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                    最大止损宽度上限
                  </span>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {(
                      [
                        ['board_adaptive', '分板14/20%'],
                        [15, '15%'],
                        [20, '20%'],
                        [null, '不限'],
                      ] as Array<[AShareChanlunMaxStopLossPct, string]>
                    ).map(([val, label]) => (
                      <button
                        aria-pressed={config.maxStopLossPct === val}
                        className="flex-1 rounded-lg border px-2 py-1.5 text-xs font-medium whitespace-nowrap"
                        data-testid={`chanlun-maxstop-${val ?? 'none'}`}
                        key={String(val)}
                        onClick={() => updateConfig((p) => ({ ...p, maxStopLossPct: val }))}
                        style={
                          config.maxStopLossPct === val
                            ? { background: 'var(--tint)', borderColor: 'var(--jade)', color: 'var(--jade)' }
                            : { background: 'var(--lift)', borderColor: 'var(--stroke)', color: 'var(--text-secondary)' }
                        }
                        type="button"
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Exit Mode + Lookback */}
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <div>
                  <span className="block text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                    离场防守机制
                  </span>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {(
                      [
                        ['ashare_swing_v2', 'V2波段'],
                        ['trend_defense', '趋势防守'],
                        ['chanlun_sell', '缠论卖点'],
                      ] as const
                    ).map(([mode, label]) => (
                      <button
                        aria-pressed={config.exitMode === mode}
                        className="flex-1 rounded-lg border px-2 py-1.5 text-xs font-medium whitespace-nowrap"
                        data-testid={`chanlun-exitmode-${mode}`}
                        key={mode}
                        onClick={() => updateConfig((p) => ({ ...p, exitMode: mode }))}
                        style={
                          config.exitMode === mode
                            ? { background: 'var(--tint)', borderColor: 'var(--jade)', color: 'var(--jade)' }
                            : { background: 'var(--lift)', borderColor: 'var(--stroke)', color: 'var(--text-secondary)' }
                        }
                        type="button"
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="block text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                    回测窗口
                  </span>
                  <div className="mt-1.5 flex gap-1.5">
                    {([1, 2, 3] as AShareChanlunLookbackYears[]).map((yr) => (
                      <button
                        aria-pressed={config.lookbackYears === yr}
                        className="flex-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium"
                        data-testid={`chanlun-lookback-${yr}y`}
                        key={yr}
                        onClick={() =>
                          setConfig((p) => ({ ...p, lookbackYears: yr }))
                        }
                        style={
                          config.lookbackYears === yr
                            ? { background: 'color-mix(in srgb, var(--gold) 16%, transparent)', borderColor: 'var(--gold)', color: 'var(--gold)' }
                            : { background: 'var(--lift)', borderColor: 'var(--stroke)', color: 'var(--text-secondary)' }
                        }
                        type="button"
                      >
                        {yr}Y
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Limit-Up Lock, Market Gate & V2/V3 Guard Switches */}
              <div className="mt-3 flex flex-wrap gap-1.5">
                <button
                  aria-pressed={config.limitUpLock}
                  className="rounded-full border px-2.5 py-1 text-xs font-medium transition-colors"
                  data-testid="chanlun-toggle-limituplock"
                  onClick={() => updateConfig((p) => ({ ...p, limitUpLock: !p.limitUpLock }))}
                  style={
                    config.limitUpLock
                      ? { background: 'var(--tint)', borderColor: 'var(--jade)', color: 'var(--jade)' }
                      : { background: 'var(--lift)', borderColor: 'var(--stroke)', color: 'var(--text-muted)' }
                  }
                  type="button"
                >
                  涨停锁仓：{config.limitUpLock ? '开启' : '关闭'}
                </button>
                <button
                  aria-pressed={config.enableBreadthGate}
                  className="rounded-full border px-2.5 py-1 text-xs font-medium transition-colors"
                  data-testid="chanlun-toggle-breadthgate"
                  onClick={() =>
                    updateConfig((p) => {
                      const nextOn = !p.enableBreadthGate;
                      const activeMode: AShareChanlunRegimeGateMode = nextOn
                        ? p.sentimentGateMode && p.sentimentGateMode !== 'none'
                          ? p.sentimentGateMode
                          : p.regimeGateMode && p.regimeGateMode !== 'none'
                            ? p.regimeGateMode
                            : 'v3_5state'
                        : 'none';
                      return {
                        ...p,
                        enableBreadthGate: nextOn,
                        regimeGateMode: activeMode,
                        sentimentGateMode: activeMode,
                      };
                    })
                  }
                  style={
                    config.enableBreadthGate
                      ? { background: 'var(--tint)', borderColor: 'var(--jade)', color: 'var(--jade)' }
                      : { background: 'var(--lift)', borderColor: 'var(--stroke)', color: 'var(--text-muted)' }
                  }
                  type="button"
                >
                  {(config.sentimentGateMode ?? config.regimeGateMode) === 'v3_5state'
                    ? 'V3 五态情绪门控'
                    : (config.sentimentGateMode ?? config.regimeGateMode) === 'v2_dual_breadth'
                      ? 'V2 双指数宽度门控'
                      : 'G3 市场宽度总闸'}
                  ：{config.enableBreadthGate ? '开启' : '关闭'}
                </button>
                <button
                  aria-pressed={Boolean(config.enableClimaxGuard)}
                  className="rounded-full border px-2.5 py-1 text-xs font-medium transition-colors"
                  data-testid="chanlun-toggle-climaxguard"
                  onClick={() =>
                    updateConfig((p) => ({ ...p, enableClimaxGuard: !p.enableClimaxGuard }))
                  }
                  style={
                    config.enableClimaxGuard
                      ? { background: 'var(--tint)', borderColor: 'var(--jade)', color: 'var(--jade)' }
                      : { background: 'var(--lift)', borderColor: 'var(--stroke)', color: 'var(--text-muted)' }
                  }
                  type="button"
                >
                  高位排雷：{config.enableClimaxGuard ? '开启' : '关闭'}
                </button>
                <button
                  aria-pressed={Boolean(config.enableGeneFilter)}
                  className="rounded-full border px-2.5 py-1 text-xs font-medium transition-colors"
                  data-testid="chanlun-toggle-genefilter"
                  onClick={() =>
                    updateConfig((p) => ({ ...p, enableGeneFilter: !p.enableGeneFilter }))
                  }
                  style={
                    config.enableGeneFilter
                      ? { background: 'var(--tint)', borderColor: 'var(--jade)', color: 'var(--jade)' }
                      : { background: 'var(--lift)', borderColor: 'var(--stroke)', color: 'var(--text-muted)' }
                  }
                  type="button"
                >
                  涨停基因+半位：{config.enableGeneFilter ? '开启' : '关闭'}
                </button>
                <button
                  aria-pressed={Boolean(config.enableHygieneFilter)}
                  className="rounded-full border px-2.5 py-1 text-xs font-medium transition-colors"
                  data-testid="chanlun-toggle-hygienefilter"
                  onClick={() =>
                    updateConfig((p) => ({ ...p, enableHygieneFilter: !p.enableHygieneFilter }))
                  }
                  style={
                    config.enableHygieneFilter
                      ? { background: 'var(--tint)', borderColor: 'var(--jade)', color: 'var(--jade)' }
                      : { background: 'var(--lift)', borderColor: 'var(--stroke)', color: 'var(--text-muted)' }
                  }
                  type="button"
                >
                  流动性/换手过滤：{config.enableHygieneFilter ? '开启' : '关闭'}
                </button>
              </div>

              {/* V3 Sentiment Gate Mode & Volume-Dry Zombie Time-Stop Tuning Strip */}
              <div
                className="mt-3 rounded-xl border p-3"
                data-testid="chanlun-v3-zombie-controls"
                style={{ background: 'var(--lift)', borderColor: 'var(--stroke)' }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold" style={{ color: 'var(--gold)' }}>
                    V3 情绪周期门控 &amp; 缩量僵尸止损参数
                  </span>
                  <span
                    className="text-[11px]"
                    style={{ fontFamily: 'var(--number)', color: 'var(--text-muted)' }}
                  >
                    8槽预算参考：{backtestResult.latestV3Sentiment.recommendedSlots}/
                    {backtestResult.latestV3Sentiment.recommendedMaxSlots} 槽 (
                    {backtestResult.latestV3Sentiment.regimeBudgetPct}%)
                  </span>
                </div>

                <div className="mt-2.5 space-y-2.5">
                  <div>
                    <span className="block text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      情绪 / 宽度门控引擎
                    </span>
                    <div className="mt-1 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                      {(
                        [
                          ['v3_5state', 'V3 五态情绪'],
                          ['v2_dual_breadth', 'V2 双指数'],
                          ['g3_legacy', 'G3 宽度总闸'],
                          ['none', '关闭门控'],
                        ] as const
                      ).map(([mode, label]) => {
                        const active =
                          (config.enableBreadthGate
                            ? (config.sentimentGateMode ?? config.regimeGateMode ?? 'none')
                            : 'none') === mode;
                        return (
                          <button
                            aria-pressed={active}
                            className="rounded-lg border px-2 py-1 text-[11px] font-medium whitespace-nowrap"
                            data-testid={`chanlun-gatemode-${mode}`}
                            key={mode}
                            onClick={() =>
                              updateConfig((p) => ({
                                ...p,
                                enableBreadthGate: mode !== 'none',
                                regimeGateMode: mode,
                                sentimentGateMode: mode,
                              }))
                            }
                            style={
                              active
                                ? {
                                    background: 'var(--tint)',
                                    borderColor: 'var(--jade)',
                                    color: 'var(--jade)',
                                  }
                                : {
                                    background: 'var(--paper)',
                                    borderColor: 'var(--stroke)',
                                    color: 'var(--text-secondary)',
                                  }
                            }
                            type="button"
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        缩量僵尸时间止损（收益&lt;2% 且破MA10）
                      </span>
                      <button
                        aria-pressed={Boolean(config.zombieExitEnabled)}
                        className="shrink-0 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-semibold"
                        data-testid="chanlun-toggle-zombie"
                        onClick={() =>
                          updateConfig((p) => ({
                            ...p,
                            zombieExitEnabled: !p.zombieExitEnabled,
                          }))
                        }
                        style={
                          config.zombieExitEnabled
                            ? {
                                background: 'rgba(245, 158, 11, 0.16)',
                                borderColor: '#f59e0b',
                                color: '#f59e0b',
                              }
                            : {
                                background: 'var(--paper)',
                                borderColor: 'var(--stroke)',
                                color: 'var(--text-muted)',
                              }
                        }
                        type="button"
                      >
                        {config.zombieExitEnabled ? '已开启' : '已关闭'}
                      </button>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px]">
                      <div className="flex items-center gap-1">
                        <span className="whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>
                          持仓≥
                        </span>
                        {([6, 7, 8, 10] as const).map((days) => {
                          const active = (config.zombieMinHoldDays ?? 7) === days;
                          return (
                            <button
                              aria-pressed={active}
                              className="whitespace-nowrap rounded border px-2 py-0.5 font-medium"
                              data-testid={`chanlun-zombie-days-${days}`}
                              disabled={!config.zombieExitEnabled}
                              key={days}
                              onClick={() =>
                                updateConfig((p) => ({ ...p, zombieMinHoldDays: days }))
                              }
                              style={
                                active && config.zombieExitEnabled
                                  ? {
                                      background: 'rgba(245, 158, 11, 0.18)',
                                      borderColor: '#f59e0b',
                                      color: '#f59e0b',
                                      fontFamily: 'var(--number)',
                                    }
                                  : {
                                      background: 'var(--paper)',
                                      borderColor: 'var(--stroke)',
                                      color: 'var(--text-muted)',
                                      fontFamily: 'var(--number)',
                                      opacity: config.zombieExitEnabled ? 1 : 0.55,
                                    }
                              }
                              type="button"
                            >
                              {days}日
                            </button>
                          );
                        })}
                      </div>
                      <div className="flex items-center gap-1">
                        <span className="whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>
                          量比&lt;
                        </span>
                        {([0.8, 0.85, 0.9] as const).map((vr) => {
                          const active =
                            Math.abs((config.zombieMaxVolRatio ?? 0.85) - vr) < 0.001;
                          return (
                            <button
                              aria-pressed={active}
                              className="whitespace-nowrap rounded border px-2 py-0.5 font-medium"
                              data-testid={`chanlun-zombie-vol-${vr.toFixed(2)}`}
                              disabled={!config.zombieExitEnabled}
                              key={vr}
                              onClick={() =>
                                updateConfig((p) => ({ ...p, zombieMaxVolRatio: vr }))
                              }
                              style={
                                active && config.zombieExitEnabled
                                  ? {
                                      background: 'rgba(245, 158, 11, 0.18)',
                                      borderColor: '#f59e0b',
                                      color: '#f59e0b',
                                      fontFamily: 'var(--number)',
                                    }
                                  : {
                                      background: 'var(--paper)',
                                      borderColor: 'var(--stroke)',
                                      color: 'var(--text-muted)',
                                      fontFamily: 'var(--number)',
                                      opacity: config.zombieExitEnabled ? 1 : 0.55,
                                    }
                              }
                              type="button"
                            >
                              {vr.toFixed(2)}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* Backtest KPI Dashboard + Equity Curve */}
            <section
              className="min-w-0 space-y-3 rounded-[14px] border p-4"
              data-testid="chanlun-backtest-dashboard"
              style={{ background: 'var(--paper)', borderColor: 'var(--stroke)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
                  零前视 A 股实盘约束回测表现
                </h3>
                <span
                  className="text-[11px]"
                  style={{ fontFamily: 'var(--number)', color: 'var(--text-muted)' }}
                >
                  {backtestResult.evalStartDate} ~ {backtestResult.evalEndDate} ({backtestResult.tradingDays} 日)
                </span>
              </div>

              {/* 4 Core KPI Tiles */}
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div
                  className="rounded-xl border p-3"
                  data-testid="chanlun-kpi-return"
                  style={{ background: 'var(--lift)', borderColor: 'var(--stroke)' }}
                >
                  <span className="block text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    策略总收益
                  </span>
                  <strong
                    className="mt-1 block text-lg font-bold"
                    style={{
                      fontFamily: 'var(--number)',
                      color: pctColorVar(backtestResult.kpis.totalReturnPct),
                    }}
                  >
                    {formatPct(backtestResult.kpis.totalReturnPct)}
                  </strong>
                  <span className="block text-[10px]" style={{ fontFamily: 'var(--number)', color: 'var(--text-muted)' }}>
                    买入持有 {formatPct(backtestResult.kpis.buyHoldReturnPct)}
                  </span>
                </div>

                <div
                  className="rounded-xl border p-3"
                  data-testid="chanlun-kpi-pf"
                  style={{ background: 'var(--lift)', borderColor: 'var(--stroke)' }}
                >
                  <span className="block text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    盈亏比 PF
                  </span>
                  <strong
                    className="mt-1 block text-lg font-bold"
                    style={{ fontFamily: 'var(--number)', color: 'var(--gold)' }}
                  >
                    {backtestResult.kpis.profitFactor != null
                      ? backtestResult.kpis.profitFactor.toFixed(2)
                      : '—'}
                  </strong>
                  <span className="block text-[10px]" style={{ fontFamily: 'var(--number)', color: 'var(--text-muted)' }}>
                    超额 {formatPct(backtestResult.kpis.excessReturnPct)}
                  </span>
                </div>

                <div
                  className="rounded-xl border p-3"
                  data-testid="chanlun-kpi-mdd"
                  style={{ background: 'var(--lift)', borderColor: 'var(--stroke)' }}
                >
                  <span className="block text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    最大回撤
                  </span>
                  <strong
                    className="mt-1 block text-lg font-bold"
                    style={{ fontFamily: 'var(--number)', color: 'var(--down)' }}
                  >
                    -{backtestResult.kpis.maxDrawdownPct.toFixed(2)}%
                  </strong>
                  <span className="block text-[10px]" style={{ fontFamily: 'var(--number)', color: 'var(--text-muted)' }}>
                    买入持有 -{backtestResult.kpis.buyHoldMaxDrawdownPct.toFixed(1)}%
                  </span>
                </div>

                <div
                  className="rounded-xl border p-3"
                  data-testid="chanlun-kpi-winrate"
                  style={{ background: 'var(--lift)', borderColor: 'var(--stroke)' }}
                >
                  <span className="block text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    胜率 / 笔数
                  </span>
                  <strong
                    className="mt-1 block text-lg font-bold"
                    style={{ fontFamily: 'var(--number)', color: 'var(--jade)' }}
                  >
                    {backtestResult.kpis.winRatePct.toFixed(1)}%
                  </strong>
                  <span className="block text-[10px]" style={{ fontFamily: 'var(--number)', color: 'var(--text-muted)' }}>
                    {backtestResult.kpis.tradeCount} 笔 · 均持 {backtestResult.kpis.avgHoldDays} 日
                  </span>
                </div>
              </div>

              {/* A-Share Microstructure Constraint Telemetry Strip */}
              <div
                className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl border px-3 py-2 text-[11px]"
                data-testid="chanlun-microstructure-stats"
                style={{
                  background: 'var(--nav)',
                  borderColor: 'var(--stroke)',
                  fontFamily: 'var(--number)',
                  color: 'var(--text-secondary)',
                }}
              >
                <span>
                  涨停阻断 <strong style={{ color: 'var(--up)' }}>{backtestResult.kpis.limitUpBlockedCount}</strong> 次
                </span>
                <span>
                  跌停延后 <strong style={{ color: 'var(--down)' }}>{backtestResult.kpis.limitDownDeferredCount}</strong> 次
                  {backtestResult.kpis.limitDownExtraGapLossPct !== 0
                    ? ` (${formatPct(backtestResult.kpis.limitDownExtraGapLossPct)})`
                    : ''}
                </span>
                <span>
                  涨停锁仓 <strong style={{ color: 'var(--gold)' }}>{backtestResult.kpis.limitUpLockHoldDays}</strong> 天
                </span>
                <span>
                  情绪门控 <strong style={{ color: 'var(--jade)' }}>{backtestResult.kpis.breadthThrottledCount}</strong> 次
                </span>
                <span data-testid="chanlun-stat-zombie-exits">
                  僵尸止损 <strong style={{ color: '#f59e0b' }}>{backtestResult.kpis.zombieExitCount}</strong> 次
                </span>
                <span>
                  高位排雷 <strong style={{ color: 'var(--up)' }}>{backtestResult.kpis.climaxTrapBlockedCount}</strong> 次
                </span>
                <span>
                  基因过滤 <strong>{backtestResult.kpis.geneFilteredCount}</strong> 次
                </span>
                <span>
                  卫生过滤 <strong>{backtestResult.kpis.hygieneFilteredCount}</strong> 次
                </span>
                <span>
                  止损超宽 <strong>{backtestResult.kpis.stopTooWideCount}</strong> 次
                </span>
              </div>

              <EquityCurveChart points={backtestResult.equityCurve} />
            </section>
          </div>

          {/* Clickable Trade Ledger */}
          <section
            className="min-w-0 rounded-[14px] border p-4"
            data-testid="chanlun-trade-ledger"
            style={{ background: 'var(--paper)', borderColor: 'var(--stroke)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
                  交易流水台账（点击任意一笔可在 K 线图高亮聚焦）
                </h3>
                <p className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                  严格 T 日收盘确认信号、T+1 开盘撮合，计入双边佣金+过户费 + 历史分期印花税（2023-08-28 前 0.10% / 当日起 0.05%）+ 0.05% 滑点。
                  {backtestResult.kpis.stampDutyPreCutoverTrades > 0 ||
                  backtestResult.kpis.stampDutyPostCutoverTrades > 0 ? (
                    <span className="ml-1.5" style={{ fontFamily: 'var(--number)' }}>
                      [分期成交：0.10% {backtestResult.kpis.stampDutyPreCutoverTrades} 笔 / 0.05%{' '}
                      {backtestResult.kpis.stampDutyPostCutoverTrades} 笔]
                    </span>
                  ) : null}
                </p>
              </div>
              <span className="mystic-chip">共 {backtestResult.trades.length} 笔</span>
            </div>

            {backtestResult.trades.length > 0 ? (
              <>
                {/* Desktop Table */}
                <div className="mt-3 hidden overflow-x-auto md:block">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr style={{ borderBottom: '1px solid var(--stroke)', color: 'var(--text-muted)' }}>
                        <th className="px-2 py-2">#</th>
                        <th className="px-2 py-2">买入日 / 价</th>
                        <th className="px-2 py-2">买点信号</th>
                        <th className="px-2 py-2">卖出日 / 价</th>
                        <th className="px-2 py-2">离场原因</th>
                        <th className="px-2 py-2 text-right">仓位</th>
                        <th className="px-2 py-2 text-right">实损位</th>
                        <th className="px-2 py-2 text-right">持仓</th>
                        <th className="px-2 py-2 text-right">净收益</th>
                      </tr>
                    </thead>
                    <tbody>
                      {backtestResult.trades.slice().reverse().map((tr) => {
                        const isSelected = selectedTradeId === tr.id;
                        return (
                          <tr
                            className="cursor-pointer transition-colors"
                            data-testid={`chanlun-trade-row-${tr.id}`}
                            key={tr.id}
                            onClick={() =>
                              setSelectedTradeId((cur) => (cur === tr.id ? null : tr.id))
                            }
                            style={{
                              borderBottom: '1px solid var(--stroke)',
                              background: isSelected ? 'var(--tint)' : 'transparent',
                            }}
                          >
                            <td className="px-2 py-2" style={{ fontFamily: 'var(--number)', color: 'var(--text-muted)' }}>
                              #{tr.id}
                            </td>
                            <td className="px-2 py-2" style={{ fontFamily: 'var(--number)', color: 'var(--text-primary)' }}>
                              {tr.entryDate} · {tr.entryPx.toFixed(2)}
                            </td>
                            <td className="px-2 py-2">
                              <span
                                className="rounded border px-1.5 py-0.5 text-[10px] font-medium"
                                style={{ background: 'var(--tint)', borderColor: 'var(--jade)', color: 'var(--jade)' }}
                              >
                                {tr.entryReason}
                              </span>
                            </td>
                            <td className="px-2 py-2" style={{ fontFamily: 'var(--number)', color: 'var(--text-secondary)' }}>
                              {tr.isOpen ? `持仓中 (${tr.exitPx.toFixed(2)})` : `${tr.exitDate} · ${tr.exitPx.toFixed(2)}`}
                            </td>
                            <td className="px-2 py-2" style={{ color: 'var(--text-secondary)' }}>
                              {tr.exitTag === 'ZOMBIE_DRY' ? (
                                <span
                                  className="inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold"
                                  data-testid={`chanlun-zombie-badge-${tr.id}`}
                                  style={{
                                    background: 'rgba(245, 158, 11, 0.16)',
                                    borderColor: '#f59e0b',
                                    color: '#f59e0b',
                                  }}
                                >
                                  {tr.exitReason} · ZOMBIE_DRY
                                </span>
                              ) : (
                                tr.exitReason
                              )}
                            </td>
                            <td className="px-2 py-2 text-right" style={{ fontFamily: 'var(--number)', color: 'var(--gold)' }}>
                              {Math.round(tr.weight * 100)}%
                            </td>
                            <td className="px-2 py-2 text-right" style={{ fontFamily: 'var(--number)', color: 'var(--text-muted)' }}>
                              {tr.stopPx.toFixed(2)}
                            </td>
                            <td className="px-2 py-2 text-right" style={{ fontFamily: 'var(--number)', color: 'var(--text-secondary)' }}>
                              {tr.holdDays}日
                            </td>
                            <td
                              className="px-2 py-2 text-right font-semibold"
                              style={{ fontFamily: 'var(--number)', color: pctColorVar(tr.netPnlPct) }}
                            >
                              {formatPct(tr.netPnlPct)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Compact Cards */}
                <div className="mt-3 space-y-2 md:hidden">
                  {backtestResult.trades.slice().reverse().map((tr) => {
                    const isSelected = selectedTradeId === tr.id;
                    return (
                      <button
                        className="w-full rounded-xl border p-3 text-left text-xs"
                        key={tr.id}
                        onClick={() =>
                          setSelectedTradeId((cur) => (cur === tr.id ? null : tr.id))
                        }
                        style={{
                          background: isSelected ? 'var(--tint)' : 'var(--lift)',
                          borderColor: isSelected ? 'var(--jade)' : 'var(--stroke)',
                        }}
                        type="button"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                            #{tr.id} {tr.entryReason} · 仓位 {Math.round(tr.weight * 100)}%
                          </span>
                          <strong style={{ fontFamily: 'var(--number)', color: pctColorVar(tr.netPnlPct) }}>
                            {formatPct(tr.netPnlPct)}
                          </strong>
                        </div>
                        <div className="mt-1.5 flex flex-wrap justify-between gap-1 text-[11px]" style={{ fontFamily: 'var(--number)', color: 'var(--text-secondary)' }}>
                          <span>买 {tr.entryDate} ({tr.entryPx.toFixed(2)})</span>
                          <span>卖 {tr.isOpen ? '持仓中' : `${tr.exitDate} (${tr.exitPx.toFixed(2)})`}</span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          {tr.exitTag === 'ZOMBIE_DRY' ? (
                            <span
                              className="rounded border px-1.5 py-0.5 text-[10px] font-semibold"
                              style={{
                                background: 'rgba(245, 158, 11, 0.16)',
                                borderColor: '#f59e0b',
                                color: '#f59e0b',
                              }}
                            >
                              {tr.exitReason} · ZOMBIE_DRY
                            </span>
                          ) : (
                            <span>{tr.exitReason}</span>
                          )}
                          <span>
                            · 实损 {tr.stopPx.toFixed(2)} · 持仓 {tr.holdDays}日
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </>
            ) : (
              <p className="mt-3 text-xs" style={{ color: 'var(--text-muted)' }}>
                当前参数组合在选定回测窗口内暂无触发交易；可尝试放宽基因/高位过滤、开启更多买点类型或切换至 V3 / V2 / G3 / G1 预设对比。
              </p>
            )}
          </section>
        </div>
      ) : null}

      {toastMessage ? (
        <div className="workbench-toast" role="status">
          {toastMessage}
        </div>
      ) : null}
    </section>
  );
}
