'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';

import type { DragonHeadCandidate } from '@/lib/contracts/dragon-head';
import type {
  AuctionGradeKey,
  DragonHeadV2Snapshot,
  DragonTierKey,
  IntradayActionLabel,
} from '@/lib/contracts/dragon-head-v2';
import { ChanlunGraftBadge } from '@/components/dragon-head-v2/ChanlunGraftBadge';
import {
  formatPct,
  formatPrice,
  formatYi,
  gradeBadgeStyle,
  intradayActionStyle,
  pctColorVar,
  tierBadgeStyle,
  toDragonHeadPoolCandidate,
} from '@/components/dragon-head-v2/helpers';

type FunnelTabProps = {
  snapshot: DragonHeadV2Snapshot;
  poolCodeSet: Set<string>;
  onAddStock: (candidate: DragonHeadCandidate) => void;
  onAddBatch: (candidates: DragonHeadCandidate[], label: string) => void;
};

function matchesKeyword(query: string, fields: Array<string | null | undefined>): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return fields.some((f) => (f ?? '').toLowerCase().includes(q));
}

function PoolActionButtons({
  code,
  inPool,
  onAdd,
  compact = false,
}: {
  code: string;
  inPool: boolean;
  onAdd: () => void;
  compact?: boolean;
}) {
  return (
    <div className="inline-flex items-center gap-1.5">
      <Link
        className={`rounded-md border font-medium ${compact ? 'px-2 py-1 text-[11px]' : 'px-2.5 py-1 text-xs'}`}
        href={`/chanlun?code=${code}&from=/strategy`}
        style={{ background: 'var(--lift)', borderColor: 'var(--stroke)', color: 'var(--gold)' }}
      >
        缠论图
      </Link>
      <Link
        className={`rounded-md border font-medium ${compact ? 'px-2 py-1 text-[11px]' : 'px-2.5 py-1 text-xs'}`}
        href={`/diagnosis/${code}?from=/strategy`}
        style={{ background: 'var(--lift)', borderColor: 'var(--stroke)', color: 'var(--jade)' }}
      >
        奇门诊断
      </Link>
      <button
        className={`rounded-md border font-medium disabled:opacity-50 ${compact ? 'px-2 py-1 text-[11px]' : 'px-2.5 py-1 text-xs'}`}
        disabled={inPool}
        onClick={onAdd}
        style={{
          background: inPool ? 'var(--nav)' : 'var(--tint)',
          borderColor: inPool ? 'var(--stroke)' : 'var(--jade)',
          color: inPool ? 'var(--text-muted)' : 'var(--jade)',
        }}
        type="button"
      >
        {inPool ? '已在池' : '+ 入池'}
      </button>
    </div>
  );
}

/* ============ ① 飞龙潜渊 & ② 盘前寻龙 共用组件 ============ */

export function SignalOrPreTab({
  stage,
  snapshot,
  poolCodeSet,
  onAddStock,
  onAddBatch,
}: FunnelTabProps & { stage: 'fly' | 'pre' }) {
  const [query, setQuery] = useState('');
  const [tierFilter, setTierFilter] = useState<'all' | DragonTierKey>('all');
  const [sortBy, setSortBy] = useState<'default' | 'gene' | 'pct' | 'turn' | 'amt'>(
    stage === 'fly' ? 'default' : 'gene',
  );
  const [showAll, setShowAll] = useState(false);

  const sourceList = stage === 'fly' ? snapshot.flyPool : snapshot.prePool;
  const stageTag = stage === 'fly' ? '①飞龙潜渊' : '②盘前寻龙';

  const filtered = useMemo(() => {
    const base = sourceList.filter(
      (item) =>
        (tierFilter === 'all' || item.tier === tierFilter) &&
        matchesKeyword(query, [item.code, item.name, item.industry, item.subIndustry, item.sigLabel]),
    );
    return [...base].sort((a, b) => {
      if (sortBy === 'gene') return b.geneScore - a.geneScore || b.pLb - a.pLb;
      if (sortBy === 'pct') return b.pct - a.pct;
      if (sortBy === 'turn') return b.turnoverRate - a.turnoverRate;
      if (sortBy === 'amt') return b.amountYi - a.amountYi;
      return b.sigSortKey - a.sigSortKey || b.geneScore - a.geneScore;
    });
  }, [sourceList, tierFilter, query, sortBy]);

  const visible = showAll ? filtered : filtered.slice(0, 50);
  const batchLimit = Math.min(stage === 'pre' ? 15 : 10, filtered.length);

  return (
    <div className="space-y-4" data-testid={`dragon-v2-${stage}-tab`}>
      <div
        className="rounded-xl border p-3.5"
        style={{ background: 'var(--lift)', borderColor: 'var(--stroke)' }}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h4 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
              {stage === 'fly'
                ? `① 飞龙潜渊 · 全市场行业涨幅前三信号层（共 ${snapshot.flyPool.length} 只）`
                : `② 盘前寻龙 · 基因分前 20% 精选（共 ${snapshot.prePool.length} 只，门槛 ≥${snapshot.funnelStats.geneGate} 分）`}
            </h4>
            <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
              {stage === 'fly'
                ? '剔除 ST / 退市 / 北交（4/8/920）与零成交，按动态东财行业 f100 与大类行业并集各取涨幅前三。'
                : '基因分 = 50% 信号名次 + 50% 技术活跃度（换手/量比/成交额），按外推板高分为妖者恒妖 / 强者恒强 / 龙头启动。'}
            </p>
          </div>
          <button
            className="mystic-button-primary px-3 py-1.5 text-xs"
            data-testid={`dragon-v2-${stage}-batch-btn`}
            disabled={batchLimit === 0}
            onClick={() =>
              onAddBatch(
                filtered.slice(0, batchLimit).map((item) =>
                  toDragonHeadPoolCandidate({
                    code: item.code,
                    name: item.name,
                    market: item.market,
                    price: item.price,
                    pct: item.pct,
                    industry: item.industry,
                    stageTag,
                    extraTags: [item.tierLabel, item.sigLabel],
                    score: item.geneScore,
                    lbc: item.lbc,
                    chanlunGraft: item.chanlunGraft,
                  }),
                ),
                `${stageTag} Top ${batchLimit}`,
              )
            }
            type="button"
          >
            一键批量入池 Top {batchLimit}
          </button>
        </div>

        {/* Search + Tier + Sort */}
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
          <input
            aria-label="筛选代码名称或行业"
            className="rounded-lg border px-3 py-1.5 text-xs outline-none"
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索代码 / 名称 / 行业…"
            style={{
              background: 'var(--paper)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-primary)',
              minWidth: '180px',
            }}
            type="search"
            value={query}
          />
          <div className="flex flex-wrap gap-1">
            {(
              [
                { key: 'all', label: '全部档位' },
                { key: '种子', label: '妖者恒妖' },
                { key: '强', label: '强者恒强' },
                { key: '启动', label: '龙头启动' },
              ] as const
            ).map((opt) => (
              <button
                className="rounded-full border px-2.5 py-1 font-medium"
                key={opt.key}
                onClick={() => setTierFilter(opt.key)}
                style={
                  tierFilter === opt.key
                    ? { background: 'var(--tint)', borderColor: 'var(--jade)', color: 'var(--jade)' }
                    : { background: 'var(--paper)', borderColor: 'var(--stroke)', color: 'var(--text-secondary)' }
                }
                type="button"
              >
                {opt.label}
              </button>
            ))}
          </div>
          <select
            aria-label="排序方式"
            className="ml-auto rounded-lg border px-2.5 py-1.5 text-xs"
            onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
            style={{ background: 'var(--paper)', borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
            value={sortBy}
          >
            <option value="default">按信号名次排序</option>
            <option value="gene">按基因分降序</option>
            <option value="pct">按涨幅降序</option>
            <option value="turn">按换手率降序</option>
            <option value="amt">按成交额降序</option>
          </select>
        </div>
      </div>

      {/* Desktop table */}
      <div
        className="hidden overflow-x-auto rounded-xl border md:block"
        style={{ background: 'var(--paper)', borderColor: 'var(--stroke)' }}
      >
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr style={{ borderBottom: '1px solid var(--stroke)', color: 'var(--text-muted)', background: 'var(--lift)' }}>
              <th className="px-3 py-2.5">代码 / 名称</th>
              <th className="px-2 py-2.5">档位 / 龙头信号</th>
              <th className="px-2 py-2.5">行业 / 细分</th>
              <th className="px-2 py-2.5 text-right">现价 / 涨幅</th>
              <th className="px-2 py-2.5 text-right">基因分 / 距门槛</th>
              <th className="px-2 py-2.5 text-right">外推板高</th>
              <th className="px-2 py-2.5 text-right">换手 / 量比 / 成交</th>
              <th className="px-2 py-2.5">日线阶段</th>
              <th className="px-2 py-2.5">缠论结构 / 实损防守</th>
              <th className="px-3 py-2.5 text-right">操作</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((item) => {
              const tStyle = tierBadgeStyle(item.tier);
              const inPool = poolCodeSet.has(item.code);
              return (
                <tr key={item.code} style={{ borderBottom: '1px solid var(--stroke)' }}>
                  <td className="px-3 py-2.5">
                    <Link
                      className="font-semibold hover:underline"
                      href={`/diagnosis/${item.code}?from=/strategy`}
                      style={{ color: 'var(--text-primary)' }}
                    >
                      <span style={{ fontFamily: 'var(--number)' }}>{item.code}</span> {item.name}
                    </Link>
                    {item.lbc > 0 ? (
                      <span
                        className="ml-1.5 rounded px-1.5 py-0.5 text-[10px] font-semibold"
                        style={{ background: 'color-mix(in srgb, var(--up) 15%, transparent)', color: 'var(--up)' }}
                      >
                        {item.lbc}板
                      </span>
                    ) : null}
                    <div className="mt-0.5 text-[10px]" style={{ color: 'var(--text-muted)' }}>
                      流通 {formatYi(item.mvYi, 0)}
                    </div>
                  </td>
                  <td className="px-2 py-2.5">
                    <span
                      className="rounded border px-1.5 py-0.5 text-[11px] font-medium"
                      style={{ background: tStyle.bg, borderColor: tStyle.border, color: tStyle.text }}
                    >
                      {item.tierLabel}
                    </span>
                    <span className="ml-1.5 font-semibold" style={{ color: 'var(--gold)' }}>
                      {item.sigLabel}
                    </span>
                  </td>
                  <td className="px-2 py-2.5" style={{ color: 'var(--text-secondary)' }}>
                    <div>{item.industry}</div>
                    {item.subIndustry && item.subIndustry !== item.industry ? (
                      <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                        细分：{item.subIndustry}
                      </div>
                    ) : null}
                  </td>
                  <td className="px-2 py-2.5 text-right" style={{ fontFamily: 'var(--number)' }}>
                    <div style={{ color: 'var(--text-primary)' }}>{formatPrice(item.price)}</div>
                    <div className="font-semibold" style={{ color: pctColorVar(item.pct) }}>
                      {formatPct(item.pct)}
                    </div>
                  </td>
                  <td
                    className="px-2 py-2.5 text-right"
                    style={{ fontFamily: 'var(--number)' }}
                    title={`基因分 ${item.geneScore} = 信号 ${item.geneSignalPart} + 技术 ${item.geneTechPart}`}
                  >
                    <strong className="text-sm" style={{ color: 'var(--gold)' }}>
                      {item.geneScore}
                    </strong>
                    <div
                      className="text-[10px]"
                      style={{ color: item.gateGap >= 0 ? 'var(--jade)' : 'var(--text-muted)' }}
                    >
                      {item.gateGap >= 0 ? `+${item.gateGap}` : item.gateGap}
                    </div>
                  </td>
                  <td className="px-2 py-2.5 text-right" style={{ fontFamily: 'var(--number)', color: 'var(--text-primary)' }}>
                    {item.pLb.toFixed(2)}
                  </td>
                  <td className="px-2 py-2.5 text-right" style={{ fontFamily: 'var(--number)', color: 'var(--text-secondary)' }}>
                    <div>
                      {item.turnoverRate.toFixed(1)}% · 量比 {item.volumeRatio.toFixed(2)}
                    </div>
                    <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                      成交 {formatYi(item.amountYi)}
                    </div>
                  </td>
                  <td className="px-2 py-2.5 text-xs">
                    {item.dailyFeat?.stage ? (
                      <div>
                        <span style={{ color: item.dailyFeat.stage.k === 'dull' ? 'var(--down)' : 'var(--jade)' }}>
                          {item.dailyFeat.stage.t}
                        </span>
                        <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                          {item.dailyFeat.dualStrong ? '双强✓ ' : ''}
                          {item.dailyFeat.pos60 != null ? `位${Math.round(item.dailyFeat.pos60 * 100)}%` : ''}
                        </div>
                      </div>
                    ) : (
                      <span style={{ color: 'var(--text-muted)' }}>—</span>
                    )}
                  </td>
                  <td className="px-2 py-2.5">
                    <ChanlunGraftBadge graft={item.chanlunGraft} layout="table" />
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <PoolActionButtons
                      code={item.code}
                      compact
                      inPool={inPool}
                      onAdd={() =>
                        onAddStock(
                          toDragonHeadPoolCandidate({
                            code: item.code,
                            name: item.name,
                            market: item.market,
                            price: item.price,
                            pct: item.pct,
                            industry: item.industry,
                            stageTag,
                            extraTags: [item.tierLabel, item.sigLabel],
                            score: item.geneScore,
                            lbc: item.lbc,
                          }),
                        )
                      }
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile cards */}
      <div className="grid gap-2.5 md:hidden">
        {visible.map((item) => {
          const tStyle = tierBadgeStyle(item.tier);
          const inPool = poolCodeSet.has(item.code);
          return (
            <div
              className="rounded-xl border p-3"
              key={item.code}
              style={{ background: 'var(--paper)', borderColor: 'var(--stroke)' }}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <strong className="text-sm" style={{ color: 'var(--text-primary)' }}>
                      {item.name}
                    </strong>
                    <span className="text-xs" style={{ fontFamily: 'var(--number)', color: 'var(--text-muted)' }}>
                      {item.code}
                    </span>
                    <span
                      className="rounded border px-1.5 py-0.5 text-[10px] font-medium"
                      style={{ background: tStyle.bg, borderColor: tStyle.border, color: tStyle.text }}
                    >
                      {item.tierLabel}
                    </span>
                    <span className="text-xs font-semibold" style={{ color: 'var(--gold)' }}>
                      {item.sigLabel}
                    </span>
                  </div>
                  <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
                    {item.industry} · 外推 {item.pLb.toFixed(2)} · 基因 {item.geneScore}（距门槛{' '}
                    {item.gateGap >= 0 ? `+${item.gateGap}` : item.gateGap}）
                  </p>
                  <ChanlunGraftBadge graft={item.chanlunGraft} layout="card" />
                </div>
                <div className="text-right" style={{ fontFamily: 'var(--number)' }}>
                  <div className="text-sm font-semibold" style={{ color: pctColorVar(item.pct) }}>
                    {formatPct(item.pct)}
                  </div>
                  <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                    {formatPrice(item.price)}
                  </div>
                </div>
              </div>
              <div className="mt-2.5 flex items-center justify-between gap-2 border-t pt-2" style={{ borderColor: 'var(--stroke)' }}>
                <span className="text-[11px]" style={{ fontFamily: 'var(--number)', color: 'var(--text-muted)' }}>
                  换手 {item.turnoverRate.toFixed(1)}% · 量比 {item.volumeRatio.toFixed(2)} · {formatYi(item.amountYi)}
                </span>
                <PoolActionButtons
                  code={item.code}
                  compact
                  inPool={inPool}
                  onAdd={() =>
                    onAddStock(
                      toDragonHeadPoolCandidate({
                        code: item.code,
                        name: item.name,
                        market: item.market,
                        price: item.price,
                        pct: item.pct,
                        industry: item.industry,
                        stageTag,
                        extraTags: [item.tierLabel, item.sigLabel],
                        score: item.geneScore,
                        lbc: item.lbc,
                      }),
                    )
                  }
                />
              </div>
            </div>
          );
        })}
      </div>

      {filtered.length > visible.length ? (
        <div className="text-center">
          <button
            className="rounded-lg border px-4 py-2 text-xs font-medium"
            onClick={() => setShowAll(true)}
            style={{ background: 'var(--lift)', borderColor: 'var(--stroke)', color: 'var(--jade)' }}
            type="button"
          >
            展开全部 {filtered.length} 条记录
          </button>
        </div>
      ) : null}
    </div>
  );
}

/* ============ ③ 竞价辨龙 ============ */

export function AuctionTab({
  snapshot,
  poolCodeSet,
  onAddStock,
  onAddBatch,
}: FunnelTabProps) {
  const [gradeFilter, setGradeFilter] = useState<'all' | AuctionGradeKey>('all');
  const [query, setQuery] = useState('');

  const filtered = useMemo(
    () =>
      snapshot.auctionPool.filter(
        (item) =>
          (gradeFilter === 'all' || item.grade === gradeFilter) &&
          matchesKeyword(query, [item.code, item.name, item.industry, item.action]),
      ),
    [snapshot.auctionPool, gradeFilter, query],
  );

  const validPicks = useMemo(
    () => snapshot.auctionPool.filter((item) => item.grade === 'dragon' || item.grade === 'watch'),
    [snapshot.auctionPool],
  );

  const firstBasis = snapshot.auctionPool[0]?.snapBasisLabel ?? '今开价降级还原（P=0 保守口径）';

  return (
    <div className="space-y-4" data-testid="dragon-v2-auction-tab">
      <div className="rounded-xl border p-3.5" style={{ background: 'var(--lift)', borderColor: 'var(--stroke)' }}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h4 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
              ③ 竞价辨龙 · 三维分 M = 0.40T + 0.30P + 0.30R（共 {snapshot.auctionPool.length} 只）
            </h4>
            <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
              口径：<strong style={{ color: 'var(--gold)' }}>{firstBasis}</strong> · 9:25 高开 0~2% 满分，&gt;4% 自动扣分且封顶「待定」；动作优先级：打板 &gt; 追板 &gt; 捉板。
            </p>
          </div>
          <button
            className="mystic-button-primary px-3 py-1.5 text-xs"
            disabled={validPicks.length === 0}
            onClick={() =>
              onAddBatch(
                validPicks.slice(0, 20).map((item) =>
                  toDragonHeadPoolCandidate({
                    code: item.code,
                    name: item.name,
                    market: item.market,
                    price: item.price,
                    pct: item.pct,
                    industry: item.industry,
                    stageTag: '③竞价辨龙',
                    extraTags: [item.gradeCn, item.action],
                    score: Math.round(item.M * 100),
                    lbc: item.lbc,
                  }),
                ),
                `③ 竞价真龙+待定 (${Math.min(20, validPicks.length)}只)`,
              )
            }
            type="button"
          >
            一键入池真龙/待定 ({Math.min(20, validPicks.length)})
          </button>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
          <input
            aria-label="筛选竞价标的"
            className="rounded-lg border px-3 py-1.5 text-xs outline-none"
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索代码 / 名称 / 行业…"
            style={{ background: 'var(--paper)', borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
            type="search"
            value={query}
          />
          {(
            [
              { key: 'all', label: `全部 (${snapshot.auctionPool.length})` },
              { key: 'dragon', label: `真龙 (${snapshot.funnelStats.auctionDragonCount})` },
              { key: 'watch', label: `待定 (${snapshot.funnelStats.auctionWatchCount})` },
              { key: 'out', label: `淘汰 (${snapshot.funnelStats.auctionOutCount})` },
            ] as const
          ).map((opt) => (
            <button
              className="rounded-full border px-2.5 py-1 font-medium"
              key={opt.key}
              onClick={() => setGradeFilter(opt.key)}
              style={
                gradeFilter === opt.key
                  ? { background: 'var(--tint)', borderColor: 'var(--jade)', color: 'var(--jade)' }
                  : { background: 'var(--paper)', borderColor: 'var(--stroke)', color: 'var(--text-secondary)' }
              }
              type="button"
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Desktop */}
      <div className="hidden overflow-x-auto rounded-xl border md:block" style={{ background: 'var(--paper)', borderColor: 'var(--stroke)' }}>
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr style={{ borderBottom: '1px solid var(--stroke)', color: 'var(--text-muted)', background: 'var(--lift)' }}>
              <th className="px-3 py-2.5">代码 / 名称</th>
              <th className="px-2 py-2.5">评级 / 动作</th>
              <th className="px-2 py-2.5 text-right">竞价高开 / 现涨</th>
              <th className="px-2 py-2.5 text-right">三维分 M (T/P/R)</th>
              <th className="px-2 py-2.5">板块位次</th>
              <th className="px-2 py-2.5">异动与风控说明</th>
              <th className="px-3 py-2.5 text-right">操作</th>
            </tr>
          </thead>
          <tbody>
            {filtered.slice(0, 60).map((item) => {
              const gStyle = gradeBadgeStyle(item.grade);
              const inPool = poolCodeSet.has(item.code);
              return (
                <tr key={item.code} style={{ borderBottom: '1px solid var(--stroke)' }}>
                  <td className="px-3 py-2.5">
                    <Link
                      className="font-semibold hover:underline"
                      href={`/diagnosis/${item.code}?from=/strategy`}
                      style={{ color: 'var(--text-primary)' }}
                    >
                      <span style={{ fontFamily: 'var(--number)' }}>{item.code}</span> {item.name}
                    </Link>
                    <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                      {item.industry} · {item.tierLabel}
                    </div>
                  </td>
                  <td className="px-2 py-2.5">
                    <span
                      className="rounded border px-1.5 py-0.5 text-[11px] font-semibold"
                      style={{ background: gStyle.bg, borderColor: gStyle.border, color: gStyle.text }}
                    >
                      {item.gradeCn}
                    </span>
                    <span className="ml-1.5 font-medium" style={{ color: 'var(--text-primary)' }}>
                      {item.action}
                    </span>
                    {!item.tradable ? (
                      <span className="ml-1 text-[10px]" style={{ color: 'var(--down)' }}>
                        (一字封死)
                      </span>
                    ) : null}
                  </td>
                  <td className="px-2 py-2.5 text-right" style={{ fontFamily: 'var(--number)' }}>
                    <div className="font-semibold" style={{ color: pctColorVar(item.gapPct) }}>
                      开 {formatPct(item.gapPct)}
                    </div>
                    <div className="text-[10px]" style={{ color: pctColorVar(item.pct) }}>
                      现 {formatPct(item.pct)}
                    </div>
                  </td>
                  <td className="px-2 py-2.5 text-right" style={{ fontFamily: 'var(--number)' }}>
                    <strong className="text-sm" style={{ color: 'var(--gold)' }}>
                      {item.M.toFixed(2)}
                    </strong>
                    <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                      T{item.T.toFixed(2)} · P{item.P.toFixed(2)} · R{item.R.toFixed(2)}
                    </div>
                  </td>
                  <td className="px-2 py-2.5" style={{ fontFamily: 'var(--number)', color: 'var(--text-secondary)' }}>
                    {item.sectorRank != null && item.sectorCount != null
                      ? `#${item.sectorRank} / ${item.sectorCount}`
                      : '—'}
                  </td>
                  <td className="px-2 py-2.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    {item.gapOver ? (
                      <span className="mr-1.5 rounded px-1.5 py-0.5 font-semibold" style={{ background: 'color-mix(in srgb, var(--down) 14%, transparent)', color: 'var(--down)' }}>
                        高开&gt;4%封顶待定
                      </span>
                    ) : null}
                    {item.types.length > 0 ? item.types.join('、') : `类型净分 ${item.net}`}
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <PoolActionButtons
                      code={item.code}
                      compact
                      inPool={inPool}
                      onAdd={() =>
                        onAddStock(
                          toDragonHeadPoolCandidate({
                            code: item.code,
                            name: item.name,
                            market: item.market,
                            price: item.price,
                            pct: item.pct,
                            industry: item.industry,
                            stageTag: '③竞价辨龙',
                            extraTags: [item.gradeCn, item.action],
                            score: Math.round(item.M * 100),
                            lbc: item.lbc,
                          }),
                        )
                      }
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile */}
      <div className="grid gap-2.5 md:hidden">
        {filtered.slice(0, 40).map((item) => {
          const gStyle = gradeBadgeStyle(item.grade);
          const inPool = poolCodeSet.has(item.code);
          return (
            <div className="rounded-xl border p-3" key={item.code} style={{ background: 'var(--paper)', borderColor: 'var(--stroke)' }}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5">
                    <strong className="text-sm" style={{ color: 'var(--text-primary)' }}>{item.name}</strong>
                    <span className="text-xs" style={{ fontFamily: 'var(--number)', color: 'var(--text-muted)' }}>{item.code}</span>
                    <span className="rounded border px-1.5 py-0.5 text-[10px] font-semibold" style={{ background: gStyle.bg, borderColor: gStyle.border, color: gStyle.text }}>
                      {item.gradeCn} · {item.action}
                    </span>
                  </div>
                  <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
                    {item.industry} · M={item.M.toFixed(2)} (T{item.T.toFixed(2)}/P{item.P.toFixed(2)}/R{item.R.toFixed(2)})
                  </p>
                </div>
                <div className="text-right" style={{ fontFamily: 'var(--number)' }}>
                  <div className="text-sm font-semibold" style={{ color: pctColorVar(item.gapPct) }}>
                    开 {formatPct(item.gapPct)}
                  </div>
                  <div className="text-xs" style={{ color: pctColorVar(item.pct) }}>
                    现 {formatPct(item.pct)}
                  </div>
                </div>
              </div>
              {item.gapOver ? (
                <p className="mt-1.5 text-[11px]" style={{ color: 'var(--down)' }}>
                  ⚠ 高开过度（&gt;4%），按 v1.3-p3 纪律自动扣分并封顶待定
                </p>
              ) : null}
              <div className="mt-2 flex items-center justify-between border-t pt-2" style={{ borderColor: 'var(--stroke)' }}>
                <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {item.types.join('、') || `净分 ${item.net}`}
                </span>
                <PoolActionButtons
                  code={item.code}
                  compact
                  inPool={inPool}
                  onAdd={() =>
                    onAddStock(
                      toDragonHeadPoolCandidate({
                        code: item.code,
                        name: item.name,
                        market: item.market,
                        price: item.price,
                        pct: item.pct,
                        industry: item.industry,
                        stageTag: '③竞价辨龙',
                        extraTags: [item.gradeCn, item.action],
                        score: Math.round(item.M * 100),
                        lbc: item.lbc,
                      }),
                    )
                  }
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ============ ④ 盘中追龙 ============ */

export function IntradayTab({
  snapshot,
  poolCodeSet,
  onAddStock,
  onAddBatch,
}: FunnelTabProps) {
  const [actionFilter, setActionFilter] = useState<'all' | IntradayActionLabel>('all');
  const [query, setQuery] = useState('');

  const filtered = useMemo(
    () =>
      snapshot.intradayPool.filter(
        (item) =>
          (actionFilter === 'all' || item.action === actionFilter) &&
          matchesKeyword(query, [item.code, item.name, item.industry, item.zone6Label]),
      ),
    [snapshot.intradayPool, actionFilter, query],
  );

  const chaseList = useMemo(
    () => snapshot.intradayPool.filter((item) => item.action === '追龙'),
    [snapshot.intradayPool],
  );

  return (
    <div className="space-y-4" data-testid="dragon-v2-intraday-tab">
      <div className="rounded-xl border p-3.5" style={{ background: 'var(--lift)', borderColor: 'var(--stroke)' }}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h4 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
              ④ 盘中追龙 · 质量分 Q = 0.35R + 0.25G + 0.40P（追踪 {snapshot.intradayPool.length} 只）
            </h4>
            <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
              严格纪律：E1 拉升（较开盘 ≥+2%）或 E2 放量（量比 ≥2）且 Q≥0.40 触发追龙；E5 破均价且较开盘 ≤−3% 触发弃龙；
              <strong style={{ color: 'var(--up)' }}>明确禁止弱转强、禁止回封入场</strong>。
            </p>
          </div>
          <button
            className="mystic-button-primary px-3 py-1.5 text-xs"
            disabled={chaseList.length === 0}
            onClick={() =>
              onAddBatch(
                chaseList.slice(0, 15).map((item) =>
                  toDragonHeadPoolCandidate({
                    code: item.code,
                    name: item.name,
                    market: item.market,
                    price: item.price,
                    pct: item.pct,
                    industry: item.industry,
                    stageTag: '④盘中追龙',
                    extraTags: [item.action, ...item.events.slice(0, 2)],
                    score: Math.round(item.q * 100),
                    lbc: item.lbc,
                  }),
                ),
                `④ 盘中追龙 (${Math.min(15, chaseList.length)}只)`,
              )
            }
            type="button"
          >
            一键入池追龙 ({Math.min(15, chaseList.length)})
          </button>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
          <input
            aria-label="筛选盘中追踪标的"
            className="rounded-lg border px-3 py-1.5 text-xs outline-none"
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索代码 / 名称 / 行业…"
            style={{ background: 'var(--paper)', borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
            type="search"
            value={query}
          />
          {(
            [
              { key: 'all', label: `全部 (${snapshot.intradayPool.length})` },
              { key: '追龙', label: `追龙 (${snapshot.funnelStats.intradayChaseCount})` },
              { key: '不追', label: '已涨停不追' },
              { key: '观察', label: '观察' },
              { key: '弃龙', label: `弃龙 (${snapshot.funnelStats.intradayDropCount})` },
            ] as const
          ).map((opt) => (
            <button
              className="rounded-full border px-2.5 py-1 font-medium"
              key={opt.key}
              onClick={() => setActionFilter(opt.key)}
              style={
                actionFilter === opt.key
                  ? { background: 'var(--tint)', borderColor: 'var(--jade)', color: 'var(--jade)' }
                  : { background: 'var(--paper)', borderColor: 'var(--stroke)', color: 'var(--text-secondary)' }
              }
              type="button"
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Desktop */}
      <div className="hidden overflow-x-auto rounded-xl border md:block" style={{ background: 'var(--paper)', borderColor: 'var(--stroke)' }}>
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr style={{ borderBottom: '1px solid var(--stroke)', color: 'var(--text-muted)', background: 'var(--lift)' }}>
              <th className="px-3 py-2.5">代码 / 名称</th>
              <th className="px-2 py-2.5">盘中判定 / 信号</th>
              <th className="px-2 py-2.5 text-right">现价 / 涨幅 / 较开盘</th>
              <th className="px-2 py-2.5 text-right">质量分 Q (R/G/P)</th>
              <th className="px-2 py-2.5">均线位置六区</th>
              <th className="px-2 py-2.5 text-right">量比 / 回落</th>
              <th className="px-3 py-2.5 text-right">操作</th>
            </tr>
          </thead>
          <tbody>
            {filtered.slice(0, 60).map((item) => {
              const aStyle = intradayActionStyle(item.action);
              const inPool = poolCodeSet.has(item.code);
              return (
                <tr key={item.code} style={{ borderBottom: '1px solid var(--stroke)' }}>
                  <td className="px-3 py-2.5">
                    <Link
                      className="font-semibold hover:underline"
                      href={`/diagnosis/${item.code}?from=/strategy`}
                      style={{ color: 'var(--text-primary)' }}
                    >
                      <span style={{ fontFamily: 'var(--number)' }}>{item.code}</span> {item.name}
                    </Link>
                    <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                      {item.industry} · {item.tierLabel}
                    </div>
                  </td>
                  <td className="px-2 py-2.5">
                    <span
                      className="rounded border px-1.5 py-0.5 text-[11px] font-semibold"
                      style={{ background: aStyle.bg, borderColor: aStyle.border, color: aStyle.text }}
                    >
                      {item.action}
                    </span>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {item.events.map((ev) => (
                        <span className="rounded px-1 py-0.2 text-[10px]" key={ev} style={{ background: 'var(--lift)', color: 'var(--text-secondary)' }}>
                          {ev}
                        </span>
                      ))}
                      {item.stopLossHit ? (
                        <span className="rounded px-1 py-0.2 text-[10px] font-semibold" style={{ color: 'var(--down)' }}>
                          ⚠ 触−5%止损线
                        </span>
                      ) : null}
                    </div>
                  </td>
                  <td className="px-2 py-2.5 text-right" style={{ fontFamily: 'var(--number)' }}>
                    <div style={{ color: 'var(--text-primary)' }}>{formatPrice(item.price)}</div>
                    <div className="font-semibold" style={{ color: pctColorVar(item.pct) }}>
                      {formatPct(item.pct)}
                    </div>
                    <div className="text-[10px]" style={{ color: pctColorVar(item.openPct) }}>
                      较开 {formatPct(item.openPct)}
                    </div>
                  </td>
                  <td className="px-2 py-2.5 text-right" style={{ fontFamily: 'var(--number)' }}>
                    <strong className="text-sm" style={{ color: item.qOk ? 'var(--jade)' : 'var(--text-muted)' }}>
                      {item.q.toFixed(2)}
                    </strong>
                    <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                      R{item.qR.toFixed(2)} · G{item.qG.toFixed(2)} · P{item.qP.toFixed(2)}
                    </div>
                  </td>
                  <td className="px-2 py-2.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                    {item.zone6Label}
                  </td>
                  <td className="px-2 py-2.5 text-right" style={{ fontFamily: 'var(--number)' }}>
                    <div style={{ color: 'var(--text-primary)' }}>量比 {item.volumeRatio.toFixed(2)}</div>
                    <div className="text-[10px]" style={{ color: (item.dropFromHighPct ?? 0) >= 3 ? 'var(--down)' : 'var(--text-muted)' }}>
                      回落 {item.dropFromHighPct != null ? `−${item.dropFromHighPct.toFixed(2)}%` : '—'}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <PoolActionButtons
                      code={item.code}
                      compact
                      inPool={inPool}
                      onAdd={() =>
                        onAddStock(
                          toDragonHeadPoolCandidate({
                            code: item.code,
                            name: item.name,
                            market: item.market,
                            price: item.price,
                            pct: item.pct,
                            industry: item.industry,
                            stageTag: '④盘中追龙',
                            extraTags: [item.action, ...item.events.slice(0, 1)],
                            score: Math.round(item.q * 100),
                            lbc: item.lbc,
                          }),
                        )
                      }
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile */}
      <div className="grid gap-2.5 md:hidden">
        {filtered.slice(0, 40).map((item) => {
          const aStyle = intradayActionStyle(item.action);
          const inPool = poolCodeSet.has(item.code);
          return (
            <div className="rounded-xl border p-3" key={item.code} style={{ background: 'var(--paper)', borderColor: 'var(--stroke)' }}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5">
                    <strong className="text-sm" style={{ color: 'var(--text-primary)' }}>{item.name}</strong>
                    <span className="text-xs" style={{ fontFamily: 'var(--number)', color: 'var(--text-muted)' }}>{item.code}</span>
                    <span className="rounded border px-1.5 py-0.5 text-[10px] font-semibold" style={{ background: aStyle.bg, borderColor: aStyle.border, color: aStyle.text }}>
                      {item.action}
                    </span>
                  </div>
                  <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
                    Q={item.q.toFixed(2)} · {item.zone6Label} · {item.events.join(' / ') || '无异动'}
                  </p>
                </div>
                <div className="text-right" style={{ fontFamily: 'var(--number)' }}>
                  <div className="text-sm font-semibold" style={{ color: pctColorVar(item.pct) }}>
                    {formatPct(item.pct)}
                  </div>
                  <div className="text-xs" style={{ color: pctColorVar(item.openPct) }}>
                    较开 {formatPct(item.openPct)}
                  </div>
                </div>
              </div>
              <div className="mt-2 flex items-center justify-between border-t pt-2" style={{ borderColor: 'var(--stroke)' }}>
                <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{item.why}</span>
                <PoolActionButtons
                  code={item.code}
                  compact
                  inPool={inPool}
                  onAdd={() =>
                    onAddStock(
                      toDragonHeadPoolCandidate({
                        code: item.code,
                        name: item.name,
                        market: item.market,
                        price: item.price,
                        pct: item.pct,
                        industry: item.industry,
                        stageTag: '④盘中追龙',
                        extraTags: [item.action],
                        score: Math.round(item.q * 100),
                        lbc: item.lbc,
                      }),
                    )
                  }
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ============ ⑤ 飞龙在天 & 6 年回测纪律看板 ============ */

export function FinalDragonTab({
  snapshot,
  poolCodeSet,
  onAddStock,
  onAddBatch,
}: FunnelTabProps) {
  const [showBacktest, setShowBacktest] = useState(true);
  const { finalPool, funnelStats, backtestReference, policyAudit } = snapshot;

  return (
    <div className="space-y-4" data-testid="dragon-v2-final-tab">
      <div className="rounded-xl border p-3.5" style={{ background: 'var(--lift)', borderColor: 'var(--stroke)' }}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h4 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
              ⑤ 飞龙在天 · 双重验证终选与仓位分配（共 {finalPool.length} 只）
            </h4>
            <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
              79.5 满分龙头分（板高 12 + 板块 10 + ③判定 35 + 阶段 20 + 档位 2.5）；总仓上限 ≤{' '}
              <strong style={{ color: 'var(--gold)' }}>{funnelStats.finalPositionCapPct}%</strong>，单票 ≤20%、同板块 ≤40%、向下取整到 0.5%。
              {funnelStats.finalPositionUsedPct === 0 && finalPool.length > 0
                ? '（当前情绪周期总仓上限较严且候选较多，单票原始权重低于 0.5% 步进，按宁可少买不可超配原则建议空仓或精选前 1–2 只结合奇门复核）'
                : ''}
            </p>
          </div>
          <button
            className="mystic-button-primary px-3 py-1.5 text-xs"
            data-testid="dragon-v2-final-batch-btn"
            disabled={finalPool.length === 0}
            onClick={() =>
              onAddBatch(
                finalPool.slice(0, 20).map((item) =>
                  toDragonHeadPoolCandidate({
                    code: item.code,
                    name: item.name,
                    market: item.market,
                    price: item.price,
                    pct: item.pct,
                    industry: item.industry,
                    stageTag: '⑤飞龙在天',
                    extraTags: [item.gradeCn, item.stage?.t ?? '常规'],
                    score: item.scoreBreakdown.total,
                    lbc: item.lbc,
                  }),
                ),
                `⑤ 飞龙在天终选 (${Math.min(20, finalPool.length)}只)`,
              )
            }
            type="button"
          >
            一键批量入池终选 ({Math.min(20, finalPool.length)})
          </button>
        </div>
      </div>

      {/* Desktop Final Table */}
      <div className="hidden overflow-x-auto rounded-xl border md:block" style={{ background: 'var(--paper)', borderColor: 'var(--stroke)' }}>
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr style={{ borderBottom: '1px solid var(--stroke)', color: 'var(--text-muted)', background: 'var(--lift)' }}>
              <th className="px-3 py-2.5">代码 / 名称</th>
              <th className="px-2 py-2.5">行业 / 路径</th>
              <th className="px-2 py-2.5 text-right">现价 / 涨幅</th>
              <th className="px-2 py-2.5">90日阶段 / 严门槛</th>
              <th className="px-2 py-2.5">缠论结构 / 实损防守</th>
              <th className="px-2 py-2.5 text-right">龙头分 (/79.5)</th>
              <th className="px-2 py-2.5">五项打分拆分</th>
              <th className="px-2 py-2.5 text-right">建议仓位 / 持有轨</th>
              <th className="px-2 py-2.5 text-right">6日首板 / 抗跌</th>
              <th className="px-3 py-2.5 text-right">操作</th>
            </tr>
          </thead>
          <tbody>
            {finalPool.map((item) => {
              const inPool = poolCodeSet.has(item.code);
              const sb = item.scoreBreakdown;
              return (
                <tr key={item.code} style={{ borderBottom: '1px solid var(--stroke)' }}>
                  <td className="px-3 py-2.5">
                    <Link
                      className="font-semibold hover:underline"
                      href={`/diagnosis/${item.code}?from=/strategy`}
                      style={{ color: 'var(--text-primary)' }}
                    >
                      <span style={{ fontFamily: 'var(--number)' }}>{item.code}</span> {item.name}
                    </Link>
                    {item.lbc > 0 ? (
                      <span className="ml-1.5 rounded px-1.5 py-0.5 text-[10px] font-semibold" style={{ background: 'color-mix(in srgb, var(--up) 15%, transparent)', color: 'var(--up)' }}>
                        {item.lbc}板
                      </span>
                    ) : null}
                    <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                      {item.tierLabel} · {item.sigLabel}
                    </div>
                  </td>
                  <td className="px-2 py-2.5">
                    <div style={{ color: 'var(--text-secondary)' }}>{item.industry}</div>
                    <div className="text-[10px]" style={{ color: 'var(--jade)' }}>
                      {item.gradeCn} → {item.pzAction ?? '待盯盘'} ({item.sourcePath})
                    </div>
                  </td>
                  <td className="px-2 py-2.5 text-right" style={{ fontFamily: 'var(--number)' }}>
                    <div style={{ color: 'var(--text-primary)' }}>{formatPrice(item.price)}</div>
                    <div className="font-semibold" style={{ color: pctColorVar(item.pct) }}>
                      {formatPct(item.pct)}
                    </div>
                  </td>
                  <td className="px-2 py-2.5">
                    <div style={{ color: item.stage?.k === 'dull' ? 'var(--down)' : 'var(--jade)' }}>
                      {item.stage?.t ?? '阶段—'}
                    </div>
                    <div
                      className="text-[10px]"
                      style={{ color: 'var(--text-muted)' }}
                      title={item.strictGate.items.map((g) => `${g.label}: ${g.detail}`).join('\n')}
                    >
                      严门槛 ✓{item.strictGate.passed}/{item.strictGate.total}
                      {item.dailyFeat?.dualStrong ? ' · 双强✓' : ''}
                    </div>
                  </td>
                  <td className="px-2 py-2.5">
                    <ChanlunGraftBadge graft={item.chanlunGraft} layout="table" />
                  </td>
                  <td className="px-2 py-2.5 text-right" style={{ fontFamily: 'var(--number)' }}>
                    <strong className="text-sm" style={{ color: 'var(--gold)' }}>
                      {sb.total.toFixed(1)}
                    </strong>
                  </td>
                  <td className="px-2 py-2.5 text-[11px]" style={{ fontFamily: 'var(--number)', color: 'var(--text-secondary)' }}>
                    板{sb.sBH.toFixed(1)} + 块{sb.secW} + 判{sb.sG} + 阶{sb.sSTG} + 位{sb.sT}
                  </td>
                  <td className="px-2 py-2.5 text-right" style={{ fontFamily: 'var(--number)' }}>
                    <div className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                      {item.positionPct.toFixed(1)}%
                      {item.cutReason ? (
                        <span className="ml-1 text-[10px]" style={{ color: 'var(--gold)' }}>
                          ({item.cutReason})
                        </span>
                      ) : null}
                    </div>
                    <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                      {item.holdTrackDays}日轨 · 止损 {formatPrice(item.stopRefPrice)}
                    </div>
                  </td>
                  <td className="px-2 py-2.5 text-right" style={{ fontFamily: 'var(--number)' }}>
                    <div style={{ color: 'var(--jade)' }}>
                      {item.prob6 ? `${Math.round(item.prob6.has1 * 100)}%` : '—'}
                    </div>
                    <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                      抗跌 {item.kangdie != null ? (item.kangdie >= 0 ? `+${item.kangdie.toFixed(2)}` : item.kangdie.toFixed(2)) : '—'}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <PoolActionButtons
                      code={item.code}
                      compact
                      inPool={inPool}
                      onAdd={() =>
                        onAddStock(
                          toDragonHeadPoolCandidate({
                            code: item.code,
                            name: item.name,
                            market: item.market,
                            price: item.price,
                            pct: item.pct,
                            industry: item.industry,
                            stageTag: '⑤飞龙在天',
                            extraTags: [item.gradeCn, item.stage?.t ?? '常规'],
                            score: item.scoreBreakdown.total,
                            lbc: item.lbc,
                          }),
                        )
                      }
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile cards */}
      <div className="grid gap-2.5 md:hidden">
        {finalPool.map((item) => {
          const inPool = poolCodeSet.has(item.code);
          const sb = item.scoreBreakdown;
          return (
            <div className="rounded-xl border p-3" key={item.code} style={{ background: 'var(--paper)', borderColor: 'var(--stroke)' }}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <strong className="text-sm" style={{ color: 'var(--text-primary)' }}>{item.name}</strong>
                  <span className="ml-1.5 text-xs" style={{ fontFamily: 'var(--number)', color: 'var(--text-muted)' }}>{item.code}</span>
                  <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                    {item.industry} · {item.stage?.t ?? '—'} · 严门槛 ✓{item.strictGate.passed}/{item.strictGate.total}
                  </p>
                </div>
                <div className="text-right" style={{ fontFamily: 'var(--number)' }}>
                  <div className="text-sm font-bold" style={{ color: 'var(--gold)' }}>{sb.total.toFixed(1)}分</div>
                  <div className="text-xs" style={{ color: pctColorVar(item.pct) }}>{formatPct(item.pct)}</div>
                </div>
              </div>
              <p className="mt-1.5 text-[11px]" style={{ fontFamily: 'var(--number)', color: 'var(--text-muted)' }}>
                板{sb.sBH.toFixed(1)} + 块{sb.secW} + 判{sb.sG} + 阶{sb.sSTG} + 位{sb.sT} · 仓位 {item.positionPct.toFixed(1)}% · {item.holdTrackDays}日轨 · 止损 {formatPrice(item.stopRefPrice)}
              </p>
              <ChanlunGraftBadge graft={item.chanlunGraft} layout="card" />
              <div className="mt-2 flex items-center justify-end border-t pt-2" style={{ borderColor: 'var(--stroke)' }}>
                <PoolActionButtons
                  code={item.code}
                  compact
                  inPool={inPool}
                  onAdd={() =>
                    onAddStock(
                      toDragonHeadPoolCandidate({
                        code: item.code,
                        name: item.name,
                        market: item.market,
                        price: item.price,
                        pct: item.pct,
                        industry: item.industry,
                        stageTag: '⑤飞龙在天',
                        extraTags: [item.gradeCn, item.stage?.t ?? '常规'],
                        score: item.scoreBreakdown.total,
                        lbc: item.lbc,
                      }),
                    )
                  }
                />
              </div>
            </div>
          );
        })}
      </div>

      {/* 2020–2025 6-Year Backtest IC Board & Exit Comparison */}
      <section
        className="rounded-xl border p-4"
        data-testid="dragon-v2-backtest-board"
        style={{ background: 'var(--paper)', borderColor: 'var(--stroke)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
              2020–2025 六年回测 IC 看板与退出纪律对照（{backtestReference.sampleCount.toLocaleString()} 笔 / {backtestReference.tradingDays} 交易日）
            </h4>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>
              {backtestReference.sampleWindow}
            </p>
          </div>
          <button
            className="rounded-lg border px-2.5 py-1 text-xs"
            onClick={() => setShowBacktest((prev) => !prev)}
            style={{ background: 'var(--lift)', borderColor: 'var(--stroke)', color: 'var(--text-secondary)' }}
            type="button"
          >
            {showBacktest ? '收起回测台账' : '展开回测台账'}
          </button>
        </div>

        {showBacktest ? (
          <div className="mt-4 space-y-4">
            {/* Exit Rules Comparison */}
            <div>
              <h5 className="text-xs font-semibold" style={{ color: 'var(--gold)' }}>
                趋势骑乘退出规则对照（核心实盘风控）
              </h5>
              <div className="mt-2 overflow-x-auto">
                <table className="w-full min-w-[560px] border-collapse text-left text-xs">
                  <thead>
                    <tr style={{ borderBottom: '1px solid var(--stroke)', color: 'var(--text-muted)' }}>
                      <th className="px-2 py-2">退出规则</th>
                      <th className="px-2 py-2 text-right">样本</th>
                      <th className="px-2 py-2 text-right">均值 (%/笔)</th>
                      <th className="px-2 py-2 text-right">胜率</th>
                      <th className="px-2 py-2">实证读法</th>
                    </tr>
                  </thead>
                  <tbody>
                    {backtestReference.exitBoard.map((row) => (
                      <tr
                        key={row.rule}
                        style={{
                          borderBottom: '1px solid var(--stroke)',
                          background: row.recommended ? 'var(--tint)' : 'transparent',
                        }}
                      >
                        <td className="px-2 py-2 font-medium" style={{ color: row.recommended ? 'var(--jade)' : 'var(--text-primary)' }}>
                          {row.recommended ? '✓ ' : ''}
                          {row.rule}
                        </td>
                        <td className="px-2 py-2 text-right" style={{ fontFamily: 'var(--number)', color: 'var(--text-secondary)' }}>
                          {row.samples.toLocaleString()}
                        </td>
                        <td
                          className="px-2 py-2 text-right font-semibold"
                          style={{ fontFamily: 'var(--number)', color: row.recommended ? 'var(--jade)' : 'var(--down)' }}
                        >
                          {row.avgReturnPct.toFixed(3)}%
                        </td>
                        <td className="px-2 py-2 text-right" style={{ fontFamily: 'var(--number)', color: 'var(--text-secondary)' }}>
                          {row.winRatePct != null ? `${row.winRatePct.toFixed(1)}%` : '—'}
                        </td>
                        <td className="px-2 py-2" style={{ color: 'var(--text-secondary)' }}>
                          {row.note}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Factor IC Board */}
            <div>
              <h5 className="text-xs font-semibold" style={{ color: 'var(--gold)' }}>
                截面因子按日 IC 台账（验证为何 4 板封底、高开 &gt;4% 扣分）
              </h5>
              <div className="mt-2 overflow-x-auto">
                <table className="w-full min-w-[640px] border-collapse text-left text-xs">
                  <thead>
                    <tr style={{ borderBottom: '1px solid var(--stroke)', color: 'var(--text-muted)' }}>
                      <th className="px-2 py-2">因子</th>
                      <th className="px-2 py-2 text-right">按日 IC</th>
                      <th className="px-2 py-2 text-right">t 统计量</th>
                      <th className="px-2 py-2">系统现用途</th>
                      <th className="px-2 py-2">处置结论</th>
                    </tr>
                  </thead>
                  <tbody>
                    {backtestReference.icBoard.map((row) => (
                      <tr key={row.field} style={{ borderBottom: '1px solid var(--stroke)' }}>
                        <td className="px-2 py-2 font-medium" style={{ color: 'var(--text-primary)' }}>
                          {row.label} <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>({row.field})</span>
                        </td>
                        <td
                          className="px-2 py-2 text-right font-semibold"
                          style={{ fontFamily: 'var(--number)', color: row.dailyIc > 0 ? 'var(--jade)' : 'var(--text-secondary)' }}
                        >
                          {row.dailyIc.toFixed(4)}
                        </td>
                        <td className="px-2 py-2 text-right" style={{ fontFamily: 'var(--number)', color: 'var(--text-secondary)' }}>
                          {row.tStat.toFixed(2)}
                        </td>
                        <td className="px-2 py-2" style={{ color: 'var(--text-secondary)' }}>
                          {row.usage}
                        </td>
                        <td className="px-2 py-2" style={{ color: 'var(--text-secondary)' }}>
                          {row.verdict}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ) : null}

        {/* Policy self-check line */}
        <div
          className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-[11px]"
          style={{ borderColor: 'var(--stroke)', color: 'var(--text-muted)' }}
        >
          <span>
            内核自检：{policyAudit.ok ? '✓ 通过' : '⚠ 异常'} · 策略口径{' '}
            <strong style={{ fontFamily: 'var(--number)', color: 'var(--text-primary)' }}>
              {policyAudit.policyVer}
            </strong>{' '}
            ({policyAudit.passCount} 项恒等式通过 · {policyAudit.policyCount} 个参数锁定)
          </span>
          <span>数据仅供量化复盘与奇门结构研究参考，不构成投资建议</span>
        </div>
      </section>
    </div>
  );
}
