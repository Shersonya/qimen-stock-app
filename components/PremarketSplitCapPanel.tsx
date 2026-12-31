'use client';

import Link from 'next/link';
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  Compass,
  Copy,
  Layers,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { useEffect, useState } from 'react';

import type { AShareV3SentimentState } from '@/lib/chanlun/backtest';
import {
  PREMARKET_EMPIRICAL_FOOTNOTE,
  PREMARKET_QIMEN_POLICY_LABEL,
  type PremarketQimenTelemetry,
  type PremarketSplitCapReport,
  type PremarketWatchItem,
} from '@/lib/premarket/splitcap';
import { buildChanlunPath, buildDiagnosisPath } from '@/lib/ui';

type PoolViewMode = 'split' | 'large' | 'small';

type PremarketSplitCapPanelProps = {
  report: PremarketSplitCapReport | null;
  fallbackQimen: PremarketQimenTelemetry;
  isLoading?: boolean;
  maxPerSector: number;
  onMaxPerSectorChange: (value: number) => void;
  onRefreshSnapshot?: () => void;
  onAddStockToPool?: (item: PremarketWatchItem) => void;
  pooledCodes?: ReadonlySet<string>;
  fromPath?: string;
  mobileMode?: boolean;
};

function getV3Tone(state: AShareV3SentimentState): {
  bg: string;
  border: string;
  color: string;
} {
  switch (state) {
    case 'MAIN_UP':
      return {
        bg: 'var(--tint)',
        border: 'var(--jade)',
        color: 'var(--jade)',
      };
    case 'LAUNCH':
      return {
        bg: 'color-mix(in srgb, var(--jade) 13%, transparent)',
        border: 'color-mix(in srgb, var(--jade) 55%, var(--stroke))',
        color: 'var(--jade)',
      };
    case 'ICE_REBOUND':
      return {
        bg: 'color-mix(in srgb, #38bdf8 14%, transparent)',
        border: 'color-mix(in srgb, #38bdf8 55%, var(--stroke))',
        color: '#38bdf8',
      };
    case 'HIGH_DIVERGENCE':
      return {
        bg: 'color-mix(in srgb, var(--gold) 15%, transparent)',
        border: 'var(--gold)',
        color: 'var(--gold)',
      };
    case 'FREEZE_EBB':
    default:
      return {
        bg: 'color-mix(in srgb, var(--up) 14%, transparent)',
        border: 'color-mix(in srgb, var(--up) 55%, var(--stroke))',
        color: 'var(--up)',
      };
  }
}

function formatSignedPct(value: number): string {
  return `${value >= 0 ? '+' : ''}${value.toFixed(2)}%`;
}

function pctToneColor(value: number): string {
  if (value > 0) return 'var(--up)';
  if (value < 0) return 'var(--down)';
  return 'var(--text-secondary)';
}

async function copyTextSafe(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }

  if (typeof document === 'undefined') {
    return false;
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', 'true');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function PremarketSplitCapPanel({
  report,
  fallbackQimen,
  isLoading = false,
  maxPerSector,
  onMaxPerSectorChange,
  onRefreshSnapshot,
  onAddStockToPool,
  pooledCodes,
  fromPath = '/stock-pool',
  mobileMode = false,
}: PremarketSplitCapPanelProps) {
  const [poolView, setPoolView] = useState<PoolViewMode>('split');
  const [copied, setCopied] = useState(false);

  const effectivePoolView: PoolViewMode =
    mobileMode && poolView === 'split' ? 'small' : poolView;

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2600);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const qimen = report?.qimen ?? fallbackQimen;
  const v3Plan = report?.v3Plan ?? null;
  const v3Tone = v3Plan ? getV3Tone(v3Plan.state) : null;

  async function handleCopyMarkdown() {
    if (!report) return;
    const ok = await copyTextSafe(report.markdownText);
    if (ok) {
      setCopied(true);
    }
  }

  function renderBatchBadge(item: PremarketWatchItem) {
    const isFrozen = item.batchIndex === 0;
    const isPrimary = item.batchIndex === 1;
    const badgeStyle = isFrozen
      ? {
          background: 'color-mix(in srgb, var(--up) 12%, transparent)',
          borderColor: 'color-mix(in srgb, var(--up) 45%, var(--stroke))',
          color: 'var(--up)',
        }
      : isPrimary
        ? {
            background: 'var(--tint)',
            borderColor: 'var(--jade)',
            color: 'var(--jade)',
          }
        : {
            background: 'color-mix(in srgb, var(--gold) 12%, transparent)',
            borderColor: 'color-mix(in srgb, var(--gold) 42%, var(--stroke))',
            color: 'var(--gold)',
          };

    return (
      <div className="flex flex-wrap items-center gap-1">
        <span
          className="inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-semibold"
          style={badgeStyle}
        >
          {item.batchBadge}
        </span>
        <span
          className="inline-flex items-center rounded border px-1.5 py-0.5 text-[10px]"
          style={{
            background: 'var(--lift)',
            borderColor: 'var(--stroke)',
            color: 'var(--text-muted)',
            fontFamily: 'var(--number)',
          }}
        >
          行业 {item.sectorOrdinal}/{item.sectorCap}
        </span>
      </div>
    );
  }

  function renderCompactCardList(
    items: readonly PremarketWatchItem[],
    emptyText: string,
  ) {
    if (items.length === 0) {
      return (
        <div
          className="rounded-xl border border-dashed px-4 py-6 text-center text-xs"
          style={{ borderColor: 'var(--stroke)', color: 'var(--text-muted)' }}
        >
          {emptyText}
        </div>
      );
    }

    return (
      <div className="space-y-2.5">
        {items.map((item) => {
          const alreadyInPool = Boolean(pooledCodes?.has(item.code));
          return (
            <article
              className="rounded-xl border p-3 transition-colors"
              data-testid={`premarket-row-${item.code}`}
              key={item.code}
              style={{ background: 'var(--lift)', borderColor: 'var(--stroke)' }}
            >
              {/* Row 1: Ticker + Sector/WuXing + T-1 Pct */}
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Link
                      className="text-sm font-semibold hover:underline"
                      href={buildChanlunPath(item.code, fromPath)}
                      style={{ color: 'var(--text-primary)' }}
                    >
                      <span style={{ fontFamily: 'var(--number)' }}>{item.code}</span>{' '}
                      {item.name}
                    </Link>
                    <span
                      className="rounded border px-1.5 py-0.5 text-[10px] font-medium"
                      style={{
                        background: 'var(--paper)',
                        borderColor: 'var(--stroke)',
                        color: 'var(--gold)',
                        fontFamily: 'var(--number)',
                      }}
                    >
                      {item.boardTag}
                    </span>
                    <span
                      className="rounded border px-1.5 py-0.5 text-[10px] font-medium"
                      style={{
                        background: 'var(--tint)',
                        borderColor: 'color-mix(in srgb, var(--jade) 45%, var(--stroke))',
                        color: 'var(--jade)',
                      }}
                    >
                      {item.chanlunTag}
                    </span>
                    {item.isLimitUp ? (
                      <span
                        className="rounded border px-1.5 py-0.5 text-[10px] font-semibold"
                        style={{
                          background: 'color-mix(in srgb, var(--up) 14%, transparent)',
                          borderColor: 'color-mix(in srgb, var(--up) 45%, var(--stroke))',
                          color: 'var(--up)',
                        }}
                      >
                        涨停待分歧
                      </span>
                    ) : null}
                  </div>
                  <div
                    className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <span>
                      {item.sectorSw1}
                      {item.sectorRaw && item.sectorRaw !== item.sectorSw1
                        ? ` · ${item.sectorRaw}`
                        : ''}
                    </span>
                    <span>·</span>
                    <span>
                      五行 {item.wuxing}({item.wuxingMonthLabel})
                    </span>
                  </div>
                </div>

                <div className="shrink-0 text-right" style={{ fontFamily: 'var(--number)' }}>
                  <div
                    className="text-sm font-bold"
                    style={{ color: pctToneColor(item.pctChg) }}
                  >
                    {formatSignedPct(item.pctChg)}
                  </div>
                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    收 {item.close.toFixed(2)}
                  </div>
                </div>
              </div>

              {/* Row 2: 20D Turnover + Causal Stop/Defense */}
              <div
                className="mt-2.5 grid grid-cols-2 gap-2 rounded-lg border px-2.5 py-2 text-[11px]"
                style={{
                  background: 'var(--paper)',
                  borderColor: 'var(--stroke)',
                  fontFamily: 'var(--number)',
                }}
              >
                <div>
                  <span className="block text-[10px]" style={{ color: 'var(--text-muted)' }}>
                    20D 均额 / 流通市值
                  </span>
                  <strong className="mt-0.5 block font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {item.avgAmt20Yi.toFixed(2)}亿 · {item.mvYi.toFixed(0)}亿
                  </strong>
                </div>
                <div>
                  <span className="block text-[10px]" style={{ color: 'var(--text-muted)' }}>
                    因果止损 / 趋势防守
                  </span>
                  <div className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5">
                    <strong className="font-semibold" style={{ color: 'var(--gold)' }}>
                      {item.stopPx.toFixed(2)} (-{item.stopWidthPct.toFixed(1)}%)
                    </strong>
                    <span className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                      守 {item.defensePx.toFixed(2)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Row 3: De-crowding batch badge + quick actions */}
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                {renderBatchBadge(item)}
                <div className="flex items-center gap-1.5">
                  <Link
                    className="rounded border px-2 py-0.5 text-[11px] font-medium hover:opacity-90"
                    href={buildChanlunPath(item.code, fromPath)}
                    style={{
                      background: 'var(--paper)',
                      borderColor: 'var(--stroke)',
                      color: 'var(--jade)',
                    }}
                  >
                    缠论
                  </Link>
                  <Link
                    className="rounded border px-2 py-0.5 text-[11px] font-medium hover:opacity-90"
                    href={buildDiagnosisPath(item.code, fromPath)}
                    style={{
                      background: 'var(--paper)',
                      borderColor: 'var(--stroke)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    诊断
                  </Link>
                  {onAddStockToPool ? (
                    <button
                      className="inline-flex items-center gap-0.5 rounded border px-2 py-0.5 text-[11px] font-medium"
                      data-testid={`premarket-add-pool-${item.code}`}
                      disabled={alreadyInPool}
                      onClick={() => onAddStockToPool(item)}
                      style={
                        alreadyInPool
                          ? {
                              background: 'var(--paper)',
                              borderColor: 'var(--stroke)',
                              color: 'var(--text-muted)',
                            }
                          : {
                              background: 'var(--tint)',
                              borderColor: 'var(--jade)',
                              color: 'var(--jade)',
                            }
                      }
                      type="button"
                    >
                      {alreadyInPool ? (
                        <>已在池</>
                      ) : (
                        <>
                          <Plus className="h-3 w-3" />
                          入池
                        </>
                      )}
                    </button>
                  ) : null}
                </div>
              </div>
            </article>
          );
        })}
      </div>
    );
  }

  function renderFullWidthTable(
    items: readonly PremarketWatchItem[],
    emptyText: string,
  ) {
    if (items.length === 0) {
      return (
        <div
          className="rounded-xl border border-dashed px-4 py-8 text-center text-xs"
          style={{ borderColor: 'var(--stroke)', color: 'var(--text-muted)' }}
        >
          {emptyText}
        </div>
      );
    }

    return (
      <div className="overflow-x-auto rounded-xl border" style={{ borderColor: 'var(--stroke)' }}>
        <table className="w-full min-w-[760px] border-collapse text-left text-xs">
          <thead>
            <tr
              className="border-b text-[11px]"
              style={{
                background: 'var(--lift)',
                borderColor: 'var(--stroke)',
                color: 'var(--text-muted)',
              }}
            >
              <th className="px-3 py-2.5 font-medium">代码 / 名称</th>
              <th className="px-3 py-2.5 font-medium">申万行业 / 五行</th>
              <th className="px-3 py-2.5 font-medium">缠论结构</th>
              <th className="px-3 py-2.5 text-right font-medium">T-1 涨跌</th>
              <th className="px-3 py-2.5 text-right font-medium">20D 均额 / 市值</th>
              <th className="px-3 py-2.5 text-right font-medium">因果止损 / 防守位</th>
              <th className="px-3 py-2.5 font-medium">去拥挤与批次</th>
              <th className="px-3 py-2.5 text-right font-medium">快捷联动</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => {
              const alreadyInPool = Boolean(pooledCodes?.has(item.code));
              return (
                <tr
                  className="border-b last:border-b-0"
                  data-testid={`premarket-row-${item.code}`}
                  key={item.code}
                  style={{ borderColor: 'var(--stroke)' }}
                >
                  <td className="px-3 py-2.5">
                    <div className="flex items-center gap-1.5">
                      <Link
                        className="font-semibold hover:underline"
                        href={buildChanlunPath(item.code, fromPath)}
                        style={{ color: 'var(--text-primary)' }}
                      >
                        <span style={{ fontFamily: 'var(--number)' }}>{item.code}</span>{' '}
                        {item.name}
                      </Link>
                      <span
                        className="rounded border px-1 py-0.5 text-[10px]"
                        style={{
                          background: 'var(--lift)',
                          borderColor: 'var(--stroke)',
                          color: 'var(--gold)',
                          fontFamily: 'var(--number)',
                        }}
                      >
                        {item.boardTag}
                      </span>
                    </div>
                  </td>
                  <td className="px-3 py-2.5">
                    <div style={{ color: 'var(--text-primary)' }}>{item.sectorSw1}</div>
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {item.wuxing}({item.wuxingMonthLabel})
                    </div>
                  </td>
                  <td className="px-3 py-2.5">
                    <span
                      className="inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] font-medium"
                      style={{
                        background: 'var(--tint)',
                        borderColor: 'color-mix(in srgb, var(--jade) 45%, var(--stroke))',
                        color: 'var(--jade)',
                      }}
                    >
                      {item.chanlunTag}
                    </span>
                  </td>
                  <td
                    className="px-3 py-2.5 text-right font-semibold"
                    style={{ fontFamily: 'var(--number)', color: pctToneColor(item.pctChg) }}
                  >
                    <div>{formatSignedPct(item.pctChg)}</div>
                    <div className="text-[10px] font-normal" style={{ color: 'var(--text-muted)' }}>
                      收 {item.close.toFixed(2)}
                    </div>
                  </td>
                  <td
                    className="px-3 py-2.5 text-right"
                    style={{ fontFamily: 'var(--number)', color: 'var(--text-primary)' }}
                  >
                    <div>{item.avgAmt20Yi.toFixed(2)}亿</div>
                    <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                      市值 {item.mvYi.toFixed(0)}亿
                    </div>
                  </td>
                  <td
                    className="px-3 py-2.5 text-right"
                    style={{ fontFamily: 'var(--number)' }}
                  >
                    <div className="font-medium" style={{ color: 'var(--gold)' }}>
                      {item.stopPx.toFixed(2)} (-{item.stopWidthPct.toFixed(1)}%)
                    </div>
                    <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                      防守 {item.defensePx.toFixed(2)}
                    </div>
                  </td>
                  <td className="px-3 py-2.5">{renderBatchBadge(item)}</td>
                  <td className="px-3 py-2.5 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <Link
                        className="rounded border px-2 py-0.5 text-[11px] hover:opacity-90"
                        href={buildChanlunPath(item.code, fromPath)}
                        style={{
                          background: 'var(--lift)',
                          borderColor: 'var(--stroke)',
                          color: 'var(--jade)',
                        }}
                      >
                        缠论
                      </Link>
                      {onAddStockToPool ? (
                        <button
                          className="rounded border px-2 py-0.5 text-[11px] font-medium"
                          data-testid={`premarket-add-pool-${item.code}`}
                          disabled={alreadyInPool}
                          onClick={() => onAddStockToPool(item)}
                          style={
                            alreadyInPool
                              ? {
                                  background: 'var(--lift)',
                                  borderColor: 'var(--stroke)',
                                  color: 'var(--text-muted)',
                                }
                              : {
                                  background: 'var(--tint)',
                                  borderColor: 'var(--jade)',
                                  color: 'var(--jade)',
                                }
                          }
                          type="button"
                        >
                          {alreadyInPool ? '已在池' : '+ 入池'}
                        </button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <section
      aria-label="每日盘前 08:50 大小盘分治观察单"
      className="workbench-card min-w-0"
      data-testid="premarket-splitcap-panel"
    >
      {/* Panel Header */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="mystic-section-label">盘前 08:50 大小盘分治工作台</span>
            <span
              className="rounded border px-2 py-0.5 text-[11px] font-semibold"
              data-testid="premarket-st-zero-badge"
              style={{
                background: 'var(--tint)',
                borderColor: 'color-mix(in srgb, var(--jade) 45%, var(--stroke))',
                color: 'var(--jade)',
                fontFamily: 'var(--number)',
              }}
            >
              ST={report?.audit.stCount ?? 0} · 零前视
            </span>
            {report ? (
              <span
                className="rounded border px-2 py-0.5 text-[11px]"
                style={{
                  background: 'var(--lift)',
                  borderColor: 'var(--stroke)',
                  color: 'var(--text-secondary)',
                  fontFamily: 'var(--number)',
                }}
              >
                T-1 基准 {report.asOfDate} → {report.chartDate} 08:50
              </span>
            ) : null}
          </div>
          <h3 className="mt-1.5 text-xl font-semibold text-[var(--text-primary)]">
            每日盘前 08:50 大小盘分治观察单 · 09:30 巳时观象看板
          </h3>
          <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
            严格基于 ≤ T-1 收盘数据：大盘（Top 30%）聚焦右侧动量承接，中小盘（Bot 70%）强制非涨停且涨幅 &lt;+5% 潜伏，叠加申万单行业去拥挤上限与 V3 五态情绪控仓。
          </p>
        </div>

        {/* Actions */}
        <div className="flex flex-wrap items-center gap-2">
          <div
            aria-label="单行业去拥挤上限"
            className="inline-flex items-center gap-1 rounded-lg border p-1 text-xs"
            style={{ background: 'var(--lift)', borderColor: 'var(--stroke)' }}
          >
            <span className="px-1.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
              单行业上限
            </span>
            {[1, 2, 3].map((cap) => {
              const active = maxPerSector === cap;
              return (
                <button
                  aria-pressed={active}
                  className="rounded px-2 py-0.5 text-[11px] font-semibold transition-colors"
                  data-testid={`premarket-sector-cap-${cap}`}
                  key={cap}
                  onClick={() => onMaxPerSectorChange(cap)}
                  style={
                    active
                      ? { background: 'var(--tint)', color: 'var(--jade)' }
                      : { color: 'var(--text-secondary)' }
                  }
                  type="button"
                >
                  ≤{cap}
                </button>
              );
            })}
          </div>

          {onRefreshSnapshot ? (
            <button
              aria-label="刷新盘前观察单数据"
              className="mystic-button-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs"
              disabled={isLoading}
              onClick={onRefreshSnapshot}
              type="button"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              刷新
            </button>
          ) : null}

          <button
            className="mystic-button-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs"
            data-testid="premarket-copy-watchlist-btn"
            disabled={!report}
            onClick={() => void handleCopyMarkdown()}
            type="button"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5" />
                已复制 08:50 观察单
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                复制 08:50 盘前观察单
              </>
            )}
          </button>
        </div>
      </div>

      {/* Top Bar: V3 Emotion Control Card + 09:30 True Qimen Telemetry Card */}
      <div className="mt-4 grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-12">
        {/* Left: V3 Five-State Emotion Master Control */}
        <div
          className="min-w-0 rounded-xl border p-4 xl:col-span-7"
          data-testid="premarket-v3-control-card"
          style={{ background: 'var(--lift)', borderColor: 'var(--stroke)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4" style={{ color: 'var(--gold)' }} />
              <h4 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                V3 五态情绪总控与新开仓预算
              </h4>
            </div>
            <Link
              className="inline-flex items-center gap-1 text-xs font-medium hover:underline"
              data-testid="premarket-goto-chanlun-link"
              href="/chanlun"
              style={{ color: 'var(--jade)' }}
            >
              A股缠论 V3 工作台
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          {v3Plan && v3Tone ? (
            <>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span
                  className="inline-flex items-center rounded-md border px-2.5 py-1 text-xs font-bold"
                  data-testid="premarket-v3-state-badge"
                  style={{
                    background: v3Tone.bg,
                    borderColor: v3Tone.border,
                    color: v3Tone.color,
                  }}
                >
                  {v3Plan.stateCn} · 新开仓预算 {v3Plan.budgetPct}%
                </span>
                <span
                  className="rounded-md border px-2 py-1 text-xs font-medium"
                  style={{
                    background: 'var(--paper)',
                    borderColor: 'var(--stroke)',
                    color: 'var(--text-primary)',
                    fontFamily: 'var(--number)',
                  }}
                >
                  建议槽位 {v3Plan.recommendedSlots}/{v3Plan.recommendedMaxSlots}
                </span>
                <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                  {v3Plan.batchCadenceLabel}
                </span>
              </div>

              {v3Plan.warningBanner ? (
                <div
                  className="mt-3 flex items-start gap-2 rounded-lg border px-3 py-2.5 text-xs font-semibold"
                  data-testid="premarket-freeze-warning"
                  role="alert"
                  style={{
                    background: 'color-mix(in srgb, var(--up) 15%, var(--paper))',
                    borderColor: 'color-mix(in srgb, var(--up) 60%, var(--stroke))',
                    color: 'var(--up)',
                  }}
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <div>
                    <div>{v3Plan.warningBanner}</div>
                    <p
                      className="mt-0.5 text-[11px] font-normal"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {v3Plan.actionDirective}
                    </p>
                  </div>
                </div>
              ) : (
                <p className="mt-2.5 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  {v3Plan.actionDirective}
                </p>
              )}

              <div
                className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4"
                style={{ fontFamily: 'var(--number)' }}
              >
                <div
                  className="rounded-lg border px-2.5 py-2"
                  style={{ background: 'var(--paper)', borderColor: 'var(--stroke)' }}
                >
                  <span className="block text-[10px]" style={{ color: 'var(--text-muted)' }}>
                    MA20 宽度
                  </span>
                  <strong className="mt-0.5 block text-sm" style={{ color: 'var(--text-primary)' }}>
                    {v3Plan.telemetry.pctAboveMa20 !== null
                      ? `${v3Plan.telemetry.pctAboveMa20.toFixed(1)}%`
                      : '--'}
                  </strong>
                </div>
                <div
                  className="rounded-lg border px-2.5 py-2"
                  style={{ background: 'var(--paper)', borderColor: 'var(--stroke)' }}
                >
                  <span className="block text-[10px]" style={{ color: 'var(--text-muted)' }}>
                    T-1 涨停 / 跌停
                  </span>
                  <strong className="mt-0.5 block text-sm" style={{ color: 'var(--text-primary)' }}>
                    <span style={{ color: 'var(--up)' }}>{v3Plan.telemetry.limitUpCount}</span> /{' '}
                    <span style={{ color: 'var(--down)' }}>{v3Plan.telemetry.limitDownCount}</span>
                  </strong>
                </div>
                <div
                  className="rounded-lg border px-2.5 py-2"
                  style={{ background: 'var(--paper)', borderColor: 'var(--stroke)' }}
                >
                  <span className="block text-[10px]" style={{ color: 'var(--text-muted)' }}>
                    3日炸板率
                  </span>
                  <strong className="mt-0.5 block text-sm" style={{ color: 'var(--gold)' }}>
                    {v3Plan.telemetry.blastRatePct.toFixed(1)}%
                  </strong>
                </div>
                <div
                  className="rounded-lg border px-2.5 py-2"
                  style={{ background: 'var(--paper)', borderColor: 'var(--stroke)' }}
                >
                  <span className="block text-[10px]" style={{ color: 'var(--text-muted)' }}>
                    昨涨停溢价
                  </span>
                  <strong
                    className="mt-0.5 block text-sm"
                    style={{ color: pctToneColor(v3Plan.telemetry.yestLuPremPct) }}
                  >
                    {formatSignedPct(v3Plan.telemetry.yestLuPremPct)}
                  </strong>
                </div>
              </div>
            </>
          ) : (
            <div
              className="mt-3 rounded-lg border border-dashed px-3 py-4 text-xs"
              style={{ borderColor: 'var(--stroke)', color: 'var(--text-secondary)' }}
            >
              {isLoading
                ? '正在同步 T-1 收盘快照与 V3 五态情绪总控…'
                : '等待 T-1 收盘快照就绪；可点击上方「立即同步今日精选」生成当日 08:50 大小盘观察单。'}
            </div>
          )}
        </div>

        {/* Right: 09:30 Si-Hour True Qimen Cultural Telemetry Card */}
        <div
          className="min-w-0 rounded-xl border p-4 xl:col-span-5"
          data-testid="premarket-qimen-card"
          style={{ background: 'var(--lift)', borderColor: 'var(--stroke)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Compass className="h-4 w-4" style={{ color: 'var(--gold)' }} />
              <h4 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                09:30 巳时真奇门观象卡
              </h4>
            </div>
            <span
              className="rounded-md border px-2 py-0.5 text-[10px] font-semibold"
              data-testid="premarket-qimen-policy-badge"
              style={{
                background: 'color-mix(in srgb, var(--gold) 14%, transparent)',
                borderColor: 'color-mix(in srgb, var(--gold) 55%, var(--stroke))',
                color: 'var(--gold)',
              }}
            >
              {qimen.policyLabel || PREMARKET_QIMEN_POLICY_LABEL}
            </span>
          </div>

          <div
            className="mt-2.5 rounded-lg border px-3 py-2 text-xs"
            style={{ background: 'var(--paper)', borderColor: 'var(--stroke)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <strong className="font-semibold" style={{ color: 'var(--gold)' }}>
                {qimen.juLabel}
              </strong>
              <span
                className="text-[11px]"
                style={{ color: 'var(--text-secondary)', fontFamily: 'var(--number)' }}
              >
                {qimen.chartDate} 09:30 巳时
              </span>
            </div>
            <div
              className="mt-1 text-[11px]"
              data-testid="premarket-qimen-ganzhi"
              style={{ color: 'var(--text-primary)' }}
            >
              {qimen.ganzhiLine}
            </div>
            <div
              className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[11px]"
              style={{ color: 'var(--text-muted)' }}
            >
              <span>
                值符 <strong style={{ color: 'var(--text-primary)' }}>{qimen.valueStar}</strong>(
                {qimen.valueStarPalace}宫)
              </span>
              <span>
                值使 <strong style={{ color: 'var(--text-primary)' }}>{qimen.valueDoor}</strong>(
                {qimen.valueDoorPalace}宫)
              </span>
              <span>
                日空 {qimen.rikong} / 时空 {qimen.shikong}
              </span>
              <span>
                近节气 {qimen.nearestTermName}(距{qimen.minSolarTermDistDays.toFixed(1)}天)
              </span>
            </div>
          </div>

          {/* 5-Element Strength Ranking Strip */}
          <div className="mt-2.5 grid grid-cols-5 gap-1.5" data-testid="premarket-qimen-wuxing">
            {qimen.wuxingRanking.map((row, idx) => {
              const isTop = idx === 0;
              return (
                <div
                  className="rounded-lg border px-1.5 py-1.5 text-center"
                  key={row.element}
                  style={{
                    background: isTop ? 'var(--tint)' : 'var(--paper)',
                    borderColor: isTop
                      ? 'color-mix(in srgb, var(--jade) 55%, var(--stroke))'
                      : 'var(--stroke)',
                  }}
                  title={`${row.element}（${row.monthLabel} · 门：${row.doors.join('/')}）→ ${row.shenwanSectors}`}
                >
                  <div
                    className="text-xs font-bold"
                    style={{ color: isTop ? 'var(--jade)' : 'var(--text-primary)' }}
                  >
                    {row.element}·{row.monthLabel}
                  </div>
                  <div
                    className="mt-0.5 text-[10px]"
                    style={{
                      fontFamily: 'var(--number)',
                      color: row.p1Score >= 1 ? 'var(--jade)' : 'var(--text-muted)',
                    }}
                  >
                    {row.p1Score >= 0 ? '+' : ''}
                    {row.p1Score.toFixed(1)}
                  </div>
                  <div className="mt-0.5 truncate text-[9px]" style={{ color: 'var(--text-muted)' }}>
                    {row.hasCleanAuspGate ? '净吉门' : row.doors[0] ?? '--'}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Rhythm Tags + Policy Reminder */}
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            {qimen.rhythmTags.map((tag) => (
              <span
                className="rounded border px-1.5 py-0.5 text-[10px]"
                key={tag}
                style={{
                  background: 'var(--paper)',
                  borderColor: 'var(--stroke)',
                  color: 'var(--text-secondary)',
                }}
              >
                {tag}
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Split-Cap Pools Controls & Audit Strip */}
      {report ? (
        <div className="mt-5 min-w-0" data-testid="premarket-splitcap-pools">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {!mobileMode ? (
                <button
                  aria-pressed={effectivePoolView === 'split'}
                  className={`workbench-tab px-3 py-1.5 text-xs font-semibold ${
                    effectivePoolView === 'split' ? 'is-active' : ''
                  }`}
                  data-testid="premarket-view-split"
                  onClick={() => setPoolView('split')}
                  type="button"
                >
                  <span className="inline-flex items-center gap-1">
                    <Layers className="h-3.5 w-3.5" />
                    双池并排
                  </span>
                </button>
              ) : null}
              <button
                aria-pressed={effectivePoolView === 'large'}
                className={`workbench-tab px-3 py-1.5 text-xs font-semibold ${
                  effectivePoolView === 'large' ? 'is-active' : ''
                }`}
                data-testid="premarket-view-large"
                onClick={() => setPoolView('large')}
                type="button"
              >
                大盘右侧动量 ({report.largeCapPool.length})
              </button>
              <button
                aria-pressed={effectivePoolView === 'small'}
                className={`workbench-tab px-3 py-1.5 text-xs font-semibold ${
                  effectivePoolView === 'small' ? 'is-active' : ''
                }`}
                data-testid="premarket-view-small"
                onClick={() => setPoolView('small')}
                type="button"
              >
                中小盘未涨停潜伏 ({report.smallCapAmbushPool.length})
              </button>
            </div>

            <div
              className="flex flex-wrap items-center gap-2 text-[11px]"
              style={{ color: 'var(--text-muted)', fontFamily: 'var(--number)' }}
            >
              <span>流通市值分位线 {report.audit.mvCutoffYi.toFixed(1)}亿</span>
              <span>·</span>
              <span>过滤过热/涨停 {report.audit.smallCapRejectedLimitOrHotCount} 只</span>
              <span>·</span>
              <span>
                去拥挤剔除{' '}
                {report.audit.largeCapDeCrowdedCount + report.audit.smallCapDeCrowdedCount} 只
              </span>
            </div>
          </div>

          {/* Dual / Single Pool Container */}
          {effectivePoolView === 'split' && !mobileMode ? (
            <div className="mt-4 grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-2">
              {/* Large-Cap Pool */}
              <div
                className="min-w-0 rounded-xl border p-3.5"
                data-testid="premarket-largecap-pool"
                style={{ background: 'var(--paper)', borderColor: 'var(--stroke)' }}
              >
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-semibold text-[var(--text-primary)]">
                      大盘右侧动量观察（Top 30%）
                    </h4>
                    <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                      流通市值 ≥ {report.audit.mvCutoffYi.toFixed(1)}亿 · 右侧趋势承接 · 去拥挤剔除{' '}
                      {report.audit.largeCapDeCrowdedCount} 只
                    </p>
                  </div>
                  <span
                    className="rounded border px-2 py-0.5 text-[11px] font-semibold"
                    style={{
                      background: 'var(--lift)',
                      borderColor: 'var(--stroke)',
                      color: 'var(--gold)',
                      fontFamily: 'var(--number)',
                    }}
                  >
                    {report.largeCapPool.length} 只
                  </span>
                </div>
                {renderCompactCardList(
                  report.largeCapPool,
                  '当前截面暂无满足大盘右侧动量与流动性门槛的标的。',
                )}
              </div>

              {/* Mid/Small-Cap Ambush Pool */}
              <div
                className="min-w-0 rounded-xl border p-3.5"
                data-testid="premarket-smallcap-pool"
                style={{ background: 'var(--paper)', borderColor: 'var(--stroke)' }}
              >
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-semibold text-[var(--text-primary)]">
                      中小盘未涨停潜伏（Bot 70% · &lt;+5% · ST=0）
                    </h4>
                    <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                      流通市值 &lt; {report.audit.mvCutoffYi.toFixed(1)}亿 · 严格非涨停且 &lt;+5% · 优先二买/首阴/蓄势
                    </p>
                  </div>
                  <span
                    className="rounded border px-2 py-0.5 text-[11px] font-semibold"
                    style={{
                      background: 'var(--tint)',
                      borderColor: 'var(--jade)',
                      color: 'var(--jade)',
                      fontFamily: 'var(--number)',
                    }}
                  >
                    {report.smallCapAmbushPool.length} 只
                  </span>
                </div>
                {renderCompactCardList(
                  report.smallCapAmbushPool,
                  '当前截面暂无满足中小盘非涨停且涨幅 <+5% 的潜伏标的。',
                )}
              </div>
            </div>
          ) : effectivePoolView === 'large' ? (
            <div className="mt-4 min-w-0" data-testid="premarket-largecap-pool">
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-semibold text-[var(--text-primary)]">
                  大盘右侧动量观察（Top 30% · 流通市值 ≥ {report.audit.mvCutoffYi.toFixed(1)}亿）
                </h4>
                <span className="text-xs text-[var(--text-muted)]">
                  单行业上限 ≤{report.audit.maxPerSector} · 已去拥挤剔除{' '}
                  {report.audit.largeCapDeCrowdedCount} 只
                </span>
              </div>
              {mobileMode
                ? renderCompactCardList(
                    report.largeCapPool,
                    '当前截面暂无满足大盘右侧动量与流动性门槛的标的。',
                  )
                : renderFullWidthTable(
                    report.largeCapPool,
                    '当前截面暂无满足大盘右侧动量与流动性门槛的标的。',
                  )}
            </div>
          ) : (
            <div className="mt-4 min-w-0" data-testid="premarket-smallcap-pool">
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-semibold text-[var(--text-primary)]">
                  中小盘未涨停潜伏（Bot 70% · &lt;+5% · ST=0）
                </h4>
                <span className="text-xs text-[var(--text-muted)]">
                  严格剔除涨停与 ≥+5% 追高（过滤 {report.audit.smallCapRejectedLimitOrHotCount} 只）· 单行业上限 ≤
                  {report.audit.maxPerSector}
                </span>
              </div>
              {mobileMode
                ? renderCompactCardList(
                    report.smallCapAmbushPool,
                    '当前截面暂无满足中小盘非涨停且涨幅 <+5% 的潜伏标的。',
                  )
                : renderFullWidthTable(
                    report.smallCapAmbushPool,
                    '当前截面暂无满足中小盘非涨停且涨幅 <+5% 的潜伏标的。',
                  )}
            </div>
          )}
        </div>
      ) : null}

      {/* Transparent 1-line Empirical Footnote */}
      <footer
        className="mt-4 flex items-start gap-2 rounded-lg border px-3 py-2 text-[11px] leading-relaxed"
        data-testid="premarket-empirical-footnote"
        style={{
          background: 'var(--lift)',
          borderColor: 'var(--stroke)',
          color: 'var(--text-muted)',
        }}
      >
        <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color: 'var(--gold)' }} />
        <span>{report?.empiricalFootnote ?? PREMARKET_EMPIRICAL_FOOTNOTE}</span>
      </footer>
    </section>
  );
}
