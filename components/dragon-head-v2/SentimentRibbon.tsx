'use client';

import { RefreshCw } from 'lucide-react';

import type { DragonHeadV2Snapshot } from '@/lib/contracts/dragon-head-v2';
import {
  breadthRegimeStyle,
  formatPct,
  pctColorVar,
  phaseTone,
} from '@/components/dragon-head-v2/helpers';

type SentimentRibbonProps = {
  snapshot: DragonHeadV2Snapshot;
  requestMode: 'auto' | 't1';
  isRefreshing: boolean;
  onChangeMode: (nextMode: 'auto' | 't1') => void;
  onRefresh: () => void;
  autoSyncEnabled?: boolean;
  onToggleAutoSync?: () => void;
  onSyncNow?: () => void;
  autoSyncSummary?: string | null;
};

export function SentimentRibbon({
  snapshot,
  requestMode,
  isRefreshing,
  onChangeMode,
  onRefresh,
  autoSyncEnabled,
  onToggleAutoSync,
  onSyncNow,
  autoSyncSummary,
}: SentimentRibbonProps) {
  const { sentiment, marketBreadthThrottle, indices, warnings } = snapshot;
  const tone = phaseTone(sentiment.phase);
  const g3Tone = marketBreadthThrottle ? breadthRegimeStyle(marketBreadthThrottle.regime) : null;
  const effectiveCapPct = marketBreadthThrottle
    ? Math.round(sentiment.adviceMaxPos * marketBreadthThrottle.budgetMultiplier * 100)
    : Math.round(sentiment.adviceMaxPos * 100);
  const cnIndices = indices.filter((item) => item.group === 'cn');
  const usIndices = indices.filter((item) => item.group === 'us');

  return (
    <section
      className="rounded-[14px] border p-4 sm:p-5"
      data-testid="dragon-v2-sentiment-ribbon"
      style={{
        background: 'var(--paper)',
        borderColor: 'var(--stroke)',
      }}
    >
      {/* Top row: Mode badge + asOf + mode toggle + refresh */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-3" style={{ borderColor: 'var(--stroke)' }}>
        <div className="flex flex-wrap items-center gap-2">
          <span
            className="inline-flex items-center rounded-md border px-2.5 py-1 text-xs font-semibold"
            data-testid="dragon-v2-mode-badge"
            style={{
              background:
                snapshot.snapshotMode === 't1_frozen' || snapshot.snapshotMode === 't1_fallback'
                  ? 'color-mix(in srgb, var(--gold) 15%, transparent)'
                  : 'var(--tint)',
              borderColor:
                snapshot.snapshotMode === 't1_frozen' || snapshot.snapshotMode === 't1_fallback'
                  ? 'var(--gold)'
                  : 'var(--jade)',
              color:
                snapshot.snapshotMode === 't1_frozen' || snapshot.snapshotMode === 't1_fallback'
                  ? 'var(--gold)'
                  : 'var(--jade)',
            }}
          >
            {snapshot.modeLabel}
          </span>
          <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            基准交易日 <strong style={{ color: 'var(--text-primary)' }}>{snapshot.asOf}</strong>
          </span>
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
            上海时间 {snapshot.shanghaiTime}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex rounded-lg border p-0.5 text-xs"
            role="group"
            aria-label="行情口径切换"
            style={{ borderColor: 'var(--stroke)', background: 'var(--lift)' }}
          >
            <button
              aria-pressed={requestMode === 'auto'}
              className="rounded-md px-2.5 py-1 font-medium transition-colors"
              data-testid="dragon-v2-mode-auto"
              onClick={() => onChangeMode('auto')}
              style={
                requestMode === 'auto'
                  ? { background: 'var(--tint)', color: 'var(--jade)' }
                  : { color: 'var(--text-secondary)' }
              }
              type="button"
            >
              自动实时
            </button>
            <button
              aria-pressed={requestMode === 't1'}
              className="rounded-md px-2.5 py-1 font-medium transition-colors"
              data-testid="dragon-v2-mode-t1"
              onClick={() => onChangeMode('t1')}
              style={
                requestMode === 't1'
                  ? { background: 'var(--tint)', color: 'var(--jade)' }
                  : { color: 'var(--text-secondary)' }
              }
              type="button"
            >
              T-1 定格复盘
            </button>
          </div>

          <button
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-opacity disabled:opacity-60"
            data-testid="dragon-v2-refresh-btn"
            disabled={isRefreshing}
            onClick={onRefresh}
            style={{
              background: 'var(--lift)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-primary)',
            }}
            type="button"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
            {isRefreshing ? '刷新中…' : '刷新'}
          </button>

          {typeof autoSyncEnabled === 'boolean' && onToggleAutoSync ? (
            <button
              aria-pressed={autoSyncEnabled}
              className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors"
              data-testid="dragon-auto-sync-toggle"
              onClick={onToggleAutoSync}
              style={
                autoSyncEnabled
                  ? { background: 'var(--tint)', borderColor: 'var(--jade)', color: 'var(--jade)' }
                  : { background: 'var(--lift)', borderColor: 'var(--stroke)', color: 'var(--text-muted)' }
              }
              type="button"
            >
              <span>龙头×缠论自动入池：{autoSyncEnabled ? '已开启' : '已暂停'}</span>
            </button>
          ) : null}

          {onSyncNow ? (
            <button
              className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-opacity"
              data-testid="dragon-sync-now-btn"
              onClick={onSyncNow}
              style={{
                background: 'color-mix(in srgb, var(--gold) 14%, transparent)',
                borderColor: 'color-mix(in srgb, var(--gold) 50%, var(--stroke))',
                color: 'var(--gold)',
              }}
              type="button"
            >
              立即同步今日精选
            </button>
          ) : null}
        </div>
      </div>

      {autoSyncSummary ? (
        <div
          className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-1.5 text-[11px]"
          data-testid="dragon-auto-sync-status"
          style={{
            background: 'var(--lift)',
            borderColor: 'var(--stroke)',
            color: 'var(--text-secondary)',
          }}
        >
          <span>{autoSyncSummary}</span>
        </div>
      ) : null}

      {/* Main Bv2 Sentiment Score + Phase + Breadth Metrics */}
      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1.9fr)]">
        {/* Left: Temperature gauge & phase advice */}
        <div
          className="rounded-xl border p-3.5"
          style={{ background: 'var(--lift)', borderColor: 'var(--stroke)' }}
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                Bv2 全局情绪温度
              </p>
              <div className="mt-1 flex items-baseline gap-2.5">
                <span
                  className="text-3xl font-bold tracking-tight"
                  data-testid="dragon-v2-temp-score"
                  style={{ fontFamily: 'var(--number)', color: tone.text }}
                >
                  {sentiment.temp}
                </span>
                <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  / 100
                </span>
                <span
                  className="rounded-md border px-2 py-0.5 text-xs font-semibold"
                  data-testid="dragon-v2-phase-badge"
                  style={{
                    background: tone.bg,
                    borderColor: tone.border,
                    color: tone.text,
                  }}
                >
                  {sentiment.phaseCn} · 建议总仓 {sentiment.phaseRange}
                </span>
              </div>
            </div>
            <div className="text-right text-xs">
              <span style={{ color: 'var(--text-muted)' }}>仓位上限</span>
              <p
                className="mt-0.5 text-base font-semibold"
                style={{ fontFamily: 'var(--number)', color: 'var(--gold)' }}
              >
                ≤ {Math.round(sentiment.adviceMaxPos * 100)}%
              </p>
            </div>
          </div>

          <div
            className="mt-3 h-2 w-full overflow-hidden rounded-full"
            style={{ background: 'var(--stroke)' }}
          >
            <div
              className="h-full rounded-full transition-all"
              style={{
                width: `${Math.max(4, Math.min(100, sentiment.temp))}%`,
                background:
                  sentiment.temp >= 65
                    ? 'var(--up)'
                    : sentiment.temp >= 40
                      ? 'var(--gold)'
                      : 'var(--down)',
              }}
            />
          </div>

          <p className="mt-2.5 text-xs leading-5" style={{ color: 'var(--text-secondary)' }}>
            {sentiment.phaseDesc}
          </p>
          <p className="mt-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
            拆分：广度 {sentiment.components.ztBreadthScore} + 高度 {sentiment.components.spaceHeightScore} + 梯队{' '}
            {sentiment.components.ladderScore} + 溢价 {sentiment.components.premiumScore} − 炸板扣分{' '}
            {sentiment.components.zbPenaltyScore}
          </p>
        </div>

        {/* Right: Key breadth tiles + CN/US indices */}
        <div className="flex flex-col justify-between gap-3">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7">
            {[
              {
                label: '涨停家数',
                value: `${sentiment.ztN}`,
                sub: '80家打满',
                color: 'var(--up)',
              },
              {
                label: '连板梯队',
                value: `${sentiment.lbN}`,
                sub: '≥2板家数',
                color: 'var(--gold)',
              },
              {
                label: '空间高度',
                value: sentiment.maxLb > 0 ? `${sentiment.maxLb}板` : '—',
                sub: '最高连板',
                color: 'var(--up)',
              },
              {
                label: '炸板率',
                value: `${Math.round(sentiment.zbRate * 100)}%`,
                sub: `炸板 ${sentiment.zbN}家`,
                color: sentiment.zbRate >= 0.4 ? 'var(--down)' : 'var(--text-primary)',
              },
              {
                label: '跌停家数',
                value: `${sentiment.dtN}`,
                sub: '风险提示',
                color: sentiment.dtN >= 25 ? 'var(--down)' : 'var(--text-primary)',
              },
              {
                label: '昨涨停溢价',
                value: sentiment.prem != null ? formatPct(sentiment.prem) : '—',
                sub: sentiment.premSampleN > 0 ? `${sentiment.premSampleN}只样本` : '按中性50计',
                color: pctColorVar(sentiment.prem),
              },
              {
                label: '首板晋级率',
                value: sentiment.promo != null ? `${Math.round(sentiment.promo * 100)}%` : '—',
                sub: '1进2比例',
                color: 'var(--jade)',
              },
            ].map((tile) => (
              <div
                className="rounded-lg border px-2.5 py-2"
                key={tile.label}
                style={{ background: 'var(--lift)', borderColor: 'var(--stroke)' }}
              >
                <span className="block text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {tile.label}
                </span>
                <strong
                  className="mt-0.5 block text-base font-semibold"
                  style={{ fontFamily: 'var(--number)', color: tile.color }}
                >
                  {tile.value}
                </strong>
                <span className="block text-[10px]" style={{ color: 'var(--text-muted)' }}>
                  {tile.sub}
                </span>
              </div>
            ))}
          </div>

          {/* G3 A-Share Market Breadth Risk Throttle */}
          {marketBreadthThrottle && g3Tone ? (
            <div
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs"
              data-testid="dragon-v2-g3-throttle"
              style={{ background: 'var(--lift)', borderColor: 'var(--stroke)' }}
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                  G3 市场宽度仓位总闸
                </span>
                <span
                  className="rounded border px-2 py-0.5 text-[11px] font-semibold"
                  data-testid="dragon-v2-g3-regime"
                  style={{
                    background: g3Tone.bg,
                    borderColor: g3Tone.border,
                    color: g3Tone.text,
                    fontFamily: 'var(--number)',
                  }}
                >
                  {g3Tone.label} · {marketBreadthThrottle.regimeCn}
                </span>
                <span
                  className="text-[11px]"
                  style={{ fontFamily: 'var(--number)', color: 'var(--text-secondary)' }}
                >
                  宽度分 {marketBreadthThrottle.breadthScore}/100 · 执行上限 ≤{effectiveCapPct}%
                </span>
              </div>
              <p className="w-full text-[11px] leading-4" style={{ color: 'var(--text-muted)' }}>
                {marketBreadthThrottle.reason} · {marketBreadthThrottle.qimenPolicyNote}
              </p>
            </div>
          ) : null}

          {/* A-share + Overnight US Indices Strip */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border px-3 py-2 text-xs" style={{ background: 'var(--nav)', borderColor: 'var(--stroke)' }}>
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-semibold" style={{ color: 'var(--gold)' }}>
                A股{snapshot.quoteDateCn ? ` (${snapshot.quoteDateCn.slice(5)})` : ''}
              </span>
              {cnIndices.map((idx) => (
                <span className="inline-flex items-center gap-1" key={idx.code}>
                  <span style={{ color: 'var(--text-secondary)' }}>{idx.name}</span>
                  <strong style={{ fontFamily: 'var(--number)', color: pctColorVar(idx.changePct) }}>
                    {formatPct(idx.changePct)}
                  </strong>
                </span>
              ))}
            </div>
            <span className="hidden h-3 w-px sm:inline-block" style={{ background: 'var(--stroke)' }} />
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-semibold" style={{ color: 'var(--jade)' }}>
                隔夜美股{snapshot.quoteDateUs ? ` (${snapshot.quoteDateUs.slice(5)})` : ''}
              </span>
              {usIndices.map((idx) => (
                <span className="inline-flex items-center gap-1" key={idx.code}>
                  <span style={{ color: 'var(--text-secondary)' }}>{idx.name}</span>
                  <strong style={{ fontFamily: 'var(--number)', color: pctColorVar(idx.changePct) }}>
                    {formatPct(idx.changePct)}
                  </strong>
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Mode explanation & warnings */}
      <p className="mt-3 text-xs leading-5" style={{ color: 'var(--text-secondary)' }}>
        {snapshot.modeDescription}
      </p>
      {warnings.length > 0 ? (
        <div
          className="mt-2.5 rounded-lg border px-3 py-2 text-xs leading-5"
          style={{
            background: 'color-mix(in srgb, var(--gold) 10%, transparent)',
            borderColor: 'color-mix(in srgb, var(--gold) 45%, var(--stroke))',
            color: 'var(--text-primary)',
          }}
        >
          {warnings.join(' · ')}
        </div>
      ) : null}
    </section>
  );
}
