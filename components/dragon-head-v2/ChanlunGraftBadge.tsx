'use client';

import type { ChanlunGraftTag } from '@/lib/contracts/dragon-head-v2';
import { chanlunVerdictStyle, formatPrice } from '@/components/dragon-head-v2/helpers';

type ChanlunGraftBadgeProps = {
  graft?: ChanlunGraftTag | null;
  layout?: 'table' | 'card';
};

export function ChanlunGraftBadge({ graft, layout = 'table' }: ChanlunGraftBadgeProps) {
  if (!graft) {
    if (layout === 'card') {
      return (
        <div
          className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]"
          data-testid="chanlun-graft-empty"
          style={{ color: 'var(--text-muted)' }}
        >
          <span
            className="rounded border px-1.5 py-0.5 text-[10px]"
            style={{ background: 'var(--paper)', borderColor: 'var(--stroke)' }}
          >
            缠论结构：待日K补齐
          </span>
        </div>
      );
    }
    return (
      <span className="text-[11px]" data-testid="chanlun-graft-empty" style={{ color: 'var(--text-muted)' }}>
        待日K补齐
      </span>
    );
  }

  const tone = chanlunVerdictStyle(graft.graftVerdict);
  const stopWidthText =
    graft.stopWidthPct != null && Number.isFinite(graft.stopWidthPct)
      ? ` (−${graft.stopWidthPct.toFixed(1)}%)`
      : '';
  const showLockPill = graft.limitUpLocked && !graft.summaryTag.includes('涨停锁仓');

  if (layout === 'card') {
    return (
      <div
        className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]"
        data-testid="chanlun-graft-badge"
      >
        <span
          className="rounded border px-1.5 py-0.5 text-[10px] font-semibold"
          style={{ background: tone.bg, borderColor: tone.border, color: tone.text }}
        >
          {graft.summaryTag}
        </span>
        {showLockPill ? (
          <span
            className="rounded border px-1.5 py-0.5 text-[10px] font-medium"
            style={{
              background: 'color-mix(in srgb, var(--up) 12%, transparent)',
              borderColor: 'color-mix(in srgb, var(--up) 40%, var(--stroke))',
              color: 'var(--up)',
            }}
          >
            涨停锁仓
          </span>
        ) : null}
        {graft.pivotStopPx != null ? (
          <span
            className="rounded px-1.5 py-0.5 text-[10px]"
            style={{
              fontFamily: 'var(--number)',
              background: 'var(--paper)',
              color: 'var(--text-secondary)',
            }}
          >
            笔底实损 {formatPrice(graft.pivotStopPx)}
            {stopWidthText}
          </span>
        ) : null}
        {graft.trendDefensePx != null ? (
          <span
            className="rounded px-1.5 py-0.5 text-[10px]"
            style={{
              fontFamily: 'var(--number)',
              background: 'var(--paper)',
              color: 'var(--text-muted)',
            }}
          >
            趋势防守 {formatPrice(graft.trendDefensePx)}
          </span>
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-0.5" data-testid="chanlun-graft-badge">
      <div className="flex flex-wrap items-center gap-1">
        <span
          className="inline-block rounded border px-1.5 py-0.5 text-[10px] font-semibold leading-4"
          style={{ background: tone.bg, borderColor: tone.border, color: tone.text }}
        >
          {graft.summaryTag}
        </span>
        {showLockPill ? (
          <span
            className="inline-block rounded border px-1 py-0.5 text-[10px] font-medium leading-4"
            style={{
              background: 'color-mix(in srgb, var(--up) 12%, transparent)',
              borderColor: 'color-mix(in srgb, var(--up) 40%, var(--stroke))',
              color: 'var(--up)',
            }}
          >
            涨停锁仓
          </span>
        ) : null}
      </div>
      <div
        className="text-[10px] leading-4"
        style={{ fontFamily: 'var(--number)', color: 'var(--text-secondary)' }}
      >
        实损 {formatPrice(graft.pivotStopPx)}
        {stopWidthText}
      </div>
      <div
        className="text-[10px] leading-4"
        style={{ fontFamily: 'var(--number)', color: 'var(--text-muted)' }}
      >
        防守 {formatPrice(graft.trendDefensePx)}
      </div>
    </div>
  );
}
