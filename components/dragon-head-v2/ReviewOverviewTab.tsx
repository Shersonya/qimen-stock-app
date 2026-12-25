'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';

import type { DragonHeadCandidate } from '@/lib/contracts/dragon-head';
import type {
  DragonHeadV2Snapshot,
  DragonTierKey,
} from '@/lib/contracts/dragon-head-v2';
import { ChanlunGraftBadge } from '@/components/dragon-head-v2/ChanlunGraftBadge';
import {
  formatFlowYuan,
  formatPct,
  formatPrice,
  formatYi,
  newsLevelStyle,
  pctColorVar,
  tierBadgeStyle,
  toDragonHeadPoolCandidate,
} from '@/components/dragon-head-v2/helpers';

export type DragonV2SubTab =
  | 'overview'
  | 'news'
  | 'fly'
  | 'pre'
  | 'auction'
  | 'intraday'
  | 'final';

type ReviewOverviewTabProps = {
  snapshot: DragonHeadV2Snapshot;
  poolCodeSet: Set<string>;
  onSelectTab: (tab: DragonV2SubTab) => void;
  onAddStock: (candidate: DragonHeadCandidate) => void;
  onAddBatch: (candidates: DragonHeadCandidate[], label: string) => void;
};

export function ReviewOverviewTab({
  snapshot,
  poolCodeSet,
  onSelectTab,
  onAddStock,
  onAddBatch,
}: ReviewOverviewTabProps) {
  const [tierFilter, setTierFilter] = useState<'all' | DragonTierKey>('all');
  const { funnelStats, newsRating, prePool, finalPool } = snapshot;

  const topDirections = useMemo(() => newsRating.directions.slice(0, 4), [newsRating.directions]);

  const filteredPre = useMemo(() => {
    const base =
      tierFilter === 'all' ? prePool : prePool.filter((item) => item.tier === tierFilter);
    return base.slice(0, 12);
  }, [prePool, tierFilter]);

  const topFinal = useMemo(() => finalPool.slice(0, 8), [finalPool]);

  const pipelineCards: Array<{
    tab: DragonV2SubTab;
    step: string;
    count: string;
    detail: string;
  }> = [
    {
      tab: 'fly',
      step: '① 飞龙潜渊',
      count: `${funnelStats.flyCount} 只`,
      detail: `全市场 ${funnelStats.activeTradedTotal} 有成交股行业前三`,
    },
    {
      tab: 'pre',
      step: '② 盘前寻龙',
      count: `${funnelStats.preCount} 只`,
      detail: `门槛 ≥${funnelStats.geneGate} · 妖${funnelStats.seedCount}/强${funnelStats.strongCount}/启${funnelStats.startCount}`,
    },
    {
      tab: 'auction',
      step: '③ 竞价辨龙',
      count: `${funnelStats.auctionDragonCount + funnelStats.auctionWatchCount} 只`,
      detail: `真龙 ${funnelStats.auctionDragonCount} / 待定 ${funnelStats.auctionWatchCount} / 淘汰 ${funnelStats.auctionOutCount}`,
    },
    {
      tab: 'intraday',
      step: '④ 盘中追龙',
      count: `${funnelStats.intradayChaseCount} 追龙`,
      detail: `追踪 ${funnelStats.intradayTrackCount} · 弃龙 ${funnelStats.intradayDropCount}`,
    },
    {
      tab: 'final',
      step: '⑤ 飞龙在天',
      count: `${funnelStats.finalCount} 只`,
      detail: `日K覆盖 ${funnelStats.dailyFeatCoveredCount} · 总仓上限 ${funnelStats.finalPositionCapPct}%`,
    },
  ];

  return (
    <div className="space-y-5" data-testid="dragon-v2-overview-tab">
      {/* 5-stage clickable funnel overview */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
        {pipelineCards.map((card) => (
          <button
            className="rounded-xl border p-3 text-left transition-colors hover:opacity-95"
            key={card.tab}
            onClick={() => onSelectTab(card.tab)}
            style={{ background: 'var(--lift)', borderColor: 'var(--stroke)' }}
            type="button"
          >
            <span className="block text-xs font-medium" style={{ color: 'var(--gold)' }}>
              {card.step}
            </span>
            <strong
              className="mt-1 block text-lg font-semibold"
              style={{ fontFamily: 'var(--number)', color: 'var(--text-primary)' }}
            >
              {card.count}
            </strong>
            <span className="mt-1 block text-[11px] leading-4" style={{ color: 'var(--text-muted)' }}>
              {card.detail}
            </span>
          </button>
        ))}
      </div>

      {/* Block 1: ☆ Top News Catalysts */}
      <section
        className="rounded-xl border p-4"
        style={{ background: 'var(--paper)', borderColor: 'var(--stroke)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
              ☆ 盘前 / 隔夜消息催化热点（Top 4 赛道）
            </h4>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>
              聚合 {newsRating.sources.filter((s) => s.ok).length}/{newsRating.sources.length} 路财经快讯（共{' '}
              {newsRating.totalNewsCount} 条归类）+ 隔夜美股映射 + 东财板块资金流，自动交叉匹配 ①②④⑤ 龙头池
            </p>
          </div>
          <button
            className="rounded-lg border px-3 py-1.5 text-xs font-medium"
            onClick={() => onSelectTab('news')}
            style={{ background: 'var(--lift)', borderColor: 'var(--stroke)', color: 'var(--jade)' }}
            type="button"
          >
            查看全部 10 赛道评级 →
          </button>
        </div>

        <div className="mt-3 grid gap-3 md:grid-cols-2">
          {topDirections.map((dir) => {
            const style = newsLevelStyle(dir.level);
            const firstNews = dir.news[0];
            return (
              <div
                className="rounded-xl border p-3.5"
                key={dir.key}
                style={{ background: 'var(--lift)', borderColor: 'var(--stroke)' }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className="rounded-md border px-2 py-0.5 text-xs font-bold"
                      style={{ background: style.bg, borderColor: style.border, color: style.text }}
                    >
                      {dir.levelCn}
                    </span>
                    <strong className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                      {dir.name}
                    </strong>
                  </div>
                  <span className="text-xs font-semibold" style={{ fontFamily: 'var(--number)', color: style.text }}>
                    评分 {dir.score}
                  </span>
                </div>

                <div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
                  {dir.reasons.map((r) => (
                    <span
                      className="rounded border px-1.5 py-0.5"
                      key={`${dir.key}-${r.k}`}
                      style={{ borderColor: 'var(--stroke)', color: 'var(--text-secondary)', background: 'var(--paper)' }}
                    >
                      {r.k} <strong style={{ color: 'var(--text-primary)' }}>{r.v}</strong>
                    </span>
                  ))}
                  {dir.sectorFlow?.src === 'flow' && dir.sectorFlow.flowYuan != null ? (
                    <span
                      className="rounded border px-1.5 py-0.5"
                      style={{ borderColor: 'var(--stroke)', color: pctColorVar(dir.sectorFlow.flowYuan), background: 'var(--paper)' }}
                    >
                      主力 {formatFlowYuan(dir.sectorFlow.flowYuan)}
                    </span>
                  ) : null}
                </div>

                {firstNews ? (
                  <p className="mt-2 line-clamp-2 text-xs leading-5" style={{ color: 'var(--text-secondary)' }}>
                    <span className="mr-1.5 rounded px-1 py-0.5 text-[10px]" style={{ background: 'var(--paper)', color: 'var(--gold)' }}>
                      {firstNews.src}
                    </span>
                    {firstNews.title}
                  </p>
                ) : (
                  <p className="mt-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                    当前窗口暂无该方向强催化快讯
                  </p>
                )}

                {dir.matchedDragons.length > 0 ? (
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      关联龙头：
                    </span>
                    {dir.matchedDragons.slice(0, 3).map((d) => (
                      <Link
                        className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] hover:underline"
                        href={`/diagnosis/${d.code}?from=/strategy`}
                        key={d.code}
                        style={{
                          background: 'var(--paper)',
                          borderColor: 'var(--stroke)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        <span>{d.name}</span>
                        <span style={{ fontFamily: 'var(--number)', color: pctColorVar(d.pct) }}>
                          {formatPct(d.pct, 1)}
                        </span>
                      </Link>
                    ))}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </section>

      {/* Block 2: ② 盘前寻龙 · 三档精选 */}
      <section
        className="rounded-xl border p-4"
        style={{ background: 'var(--paper)', borderColor: 'var(--stroke)' }}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h4 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
              ② 盘前寻龙 · 基因分三档精选（门槛 ≥{funnelStats.geneGate} 分）
            </h4>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>
              50% 信号名次 + 50% 活跃度（换手/量比/成交额）取 ① 前 20%，可直接一键批量加入奇门股票池做排盘共振
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              className="mystic-button-primary px-3 py-1.5 text-xs"
              data-testid="dragon-v2-overview-batch-pre"
              disabled={filteredPre.length === 0}
              onClick={() => {
                const top10 = filteredPre.slice(0, 10).map((item) =>
                  toDragonHeadPoolCandidate({
                    code: item.code,
                    name: item.name,
                    market: item.market,
                    price: item.price,
                    pct: item.pct,
                    industry: item.industry,
                    stageTag: '②盘前寻龙',
                    extraTags: [item.tierLabel, item.sigLabel],
                    score: item.geneScore,
                    lbc: item.lbc,
                    chanlunGraft: item.chanlunGraft,
                  }),
                );
                onAddBatch(top10, `② 盘前寻龙 Top ${top10.length}`);
              }}
              type="button"
            >
              一键批量入池 Top {Math.min(10, filteredPre.length)}
            </button>
            <button
              className="rounded-lg border px-3 py-1.5 text-xs font-medium"
              onClick={() => onSelectTab('pre')}
              style={{ background: 'var(--lift)', borderColor: 'var(--stroke)', color: 'var(--jade)' }}
              type="button"
            >
              查看全部 {funnelStats.preCount} 只 →
            </button>
          </div>
        </div>

        {/* Tier filter pills */}
        <div className="mt-3 flex flex-wrap gap-1.5">
          {(
            [
              { key: 'all', label: `全部 (${funnelStats.preCount})` },
              { key: '种子', label: `妖者恒妖 (${funnelStats.seedCount})` },
              { key: '强', label: `强者恒强 (${funnelStats.strongCount})` },
              { key: '启动', label: `龙头启动 (${funnelStats.startCount})` },
            ] as const
          ).map((item) => (
            <button
              className="rounded-full border px-3 py-1 text-xs font-medium"
              key={item.key}
              onClick={() => setTierFilter(item.key)}
              style={
                tierFilter === item.key
                  ? { background: 'var(--tint)', borderColor: 'var(--jade)', color: 'var(--jade)' }
                  : { background: 'var(--lift)', borderColor: 'var(--stroke)', color: 'var(--text-secondary)' }
              }
              type="button"
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Desktop table */}
        <div className="mt-3 hidden overflow-x-auto md:block">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr style={{ borderBottom: '1px solid var(--stroke)', color: 'var(--text-muted)' }}>
                <th className="px-2 py-2">代码 / 名称</th>
                <th className="px-2 py-2">档位 / 信号</th>
                <th className="px-2 py-2">行业 / 阶段</th>
                <th className="px-2 py-2">缠论结构 / 实损防守</th>
                <th className="px-2 py-2 text-right">现价 / 涨幅</th>
                <th className="px-2 py-2 text-right">基因分</th>
                <th className="px-2 py-2 text-right">换手 / 量比 / 成交</th>
                <th className="px-2 py-2 text-right">奇门操作</th>
              </tr>
            </thead>
            <tbody>
              {filteredPre.map((item) => {
                const tStyle = tierBadgeStyle(item.tier);
                const inPool = poolCodeSet.has(item.code);
                return (
                  <tr
                    key={item.code}
                    style={{ borderBottom: '1px solid var(--stroke)' }}
                  >
                    <td className="px-2 py-2.5">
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
                    </td>
                    <td className="px-2 py-2.5">
                      <span
                        className="rounded border px-1.5 py-0.5 text-[11px] font-medium"
                        style={{ background: tStyle.bg, borderColor: tStyle.border, color: tStyle.text }}
                      >
                        {item.tierLabel}
                      </span>
                      <span className="ml-1.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                        {item.sigLabel}
                      </span>
                    </td>
                    <td className="px-2 py-2.5" style={{ color: 'var(--text-secondary)' }}>
                      <div>{item.industry}</div>
                      <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        {item.dailyFeat?.stage?.t ?? '—'}
                        {item.dailyFeat?.dualStrong ? ' · 双强✓' : ''}
                      </div>
                    </td>
                    <td className="px-2 py-2.5">
                      <ChanlunGraftBadge graft={item.chanlunGraft} layout="table" />
                    </td>
                    <td className="px-2 py-2.5 text-right" style={{ fontFamily: 'var(--number)' }}>
                      <div style={{ color: 'var(--text-primary)' }}>{formatPrice(item.price)}</div>
                      <div className="font-semibold" style={{ color: pctColorVar(item.pct) }}>
                        {formatPct(item.pct)}
                      </div>
                    </td>
                    <td className="px-2 py-2.5 text-right" style={{ fontFamily: 'var(--number)' }}>
                      <strong className="text-sm" style={{ color: 'var(--gold)' }}>
                        {item.geneScore}
                      </strong>
                      <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                        信{item.geneSignalPart}+技{item.geneTechPart}
                      </div>
                    </td>
                    <td className="px-2 py-2.5 text-right" style={{ fontFamily: 'var(--number)', color: 'var(--text-secondary)' }}>
                      {item.turnoverRate.toFixed(1)}% / {item.volumeRatio.toFixed(2)} / {formatYi(item.amountYi)}
                    </td>
                    <td className="px-2 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <Link
                          className="rounded-md border px-2 py-1 text-[11px] font-medium"
                          href={`/chanlun?code=${item.code}&from=/strategy`}
                          style={{ background: 'var(--lift)', borderColor: 'var(--stroke)', color: 'var(--gold)' }}
                        >
                          缠论图
                        </Link>
                        <Link
                          className="rounded-md border px-2 py-1 text-[11px] font-medium"
                          href={`/diagnosis/${item.code}?from=/strategy`}
                          style={{ background: 'var(--lift)', borderColor: 'var(--stroke)', color: 'var(--jade)' }}
                        >
                          奇门诊断
                        </Link>
                        <button
                          className="rounded-md border px-2 py-1 text-[11px] font-medium disabled:opacity-50"
                          disabled={inPool}
                          onClick={() =>
                            onAddStock(
                              toDragonHeadPoolCandidate({
                                code: item.code,
                                name: item.name,
                                market: item.market,
                                price: item.price,
                                pct: item.pct,
                                industry: item.industry,
                                stageTag: '②盘前寻龙',
                                extraTags: [item.tierLabel, item.sigLabel],
                                score: item.geneScore,
                                lbc: item.lbc,
                              }),
                            )
                          }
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
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Mobile cards */}
        <div className="mt-3 grid gap-2.5 md:hidden" data-testid="dragon-v2-overview-pre-mobile">
          {filteredPre.slice(0, 8).map((item) => {
            const tStyle = tierBadgeStyle(item.tier);
            const inPool = poolCodeSet.has(item.code);
            return (
              <div
                className="rounded-xl border p-3"
                key={item.code}
                style={{ background: 'var(--lift)', borderColor: 'var(--stroke)' }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5">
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
                    </div>
                    <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
                      {item.industry} · {item.sigLabel}
                      {item.dailyFeat?.stage ? ` · ${item.dailyFeat.stage.t}` : ''}
                    </p>
                    <ChanlunGraftBadge graft={item.chanlunGraft} layout="card" />
                  </div>
                  <div className="text-right" style={{ fontFamily: 'var(--number)' }}>
                    <div className="text-sm font-semibold" style={{ color: pctColorVar(item.pct) }}>
                      {formatPct(item.pct)}
                    </div>
                    <div className="text-xs" style={{ color: 'var(--gold)' }}>
                      基因 {item.geneScore}
                    </div>
                  </div>
                </div>
                <div className="mt-2.5 flex items-center justify-between gap-2 border-t pt-2" style={{ borderColor: 'var(--stroke)' }}>
                  <span className="text-[11px]" style={{ fontFamily: 'var(--number)', color: 'var(--text-muted)' }}>
                    换手 {item.turnoverRate.toFixed(1)}% · 量比 {item.volumeRatio.toFixed(2)} · {formatYi(item.amountYi)}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Link
                      className="rounded-md border px-2 py-1 text-[11px]"
                      href={`/chanlun?code=${item.code}&from=/strategy`}
                      style={{ background: 'var(--paper)', borderColor: 'var(--stroke)', color: 'var(--gold)' }}
                    >
                      缠论图
                    </Link>
                    <Link
                      className="rounded-md border px-2 py-1 text-[11px]"
                      href={`/diagnosis/${item.code}?from=/strategy`}
                      style={{ background: 'var(--paper)', borderColor: 'var(--stroke)', color: 'var(--jade)' }}
                    >
                      诊断
                    </Link>
                    <button
                      className="rounded-md border px-2 py-1 text-[11px] disabled:opacity-50"
                      disabled={inPool}
                      onClick={() =>
                        onAddStock(
                          toDragonHeadPoolCandidate({
                            code: item.code,
                            name: item.name,
                            market: item.market,
                            price: item.price,
                            pct: item.pct,
                            industry: item.industry,
                            stageTag: '②盘前寻龙',
                            extraTags: [item.tierLabel, item.sigLabel],
                            score: item.geneScore,
                            lbc: item.lbc,
                          }),
                        )
                      }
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
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Block 3: ⑤ 飞龙在天终选 & 6 年回测纪律摘要 */}
      <section
        className="rounded-xl border p-4"
        style={{ background: 'var(--paper)', borderColor: 'var(--stroke)' }}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h4 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
              ⑤ 飞龙在天 · 终选龙头与 6 年纪律摘要
            </h4>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>
              ③ 辨出（真龙/待定）∩ ④ 未弃龙，按 79.5 满分龙头分排序；单票 ≤20% / 同板块 ≤40% / 总仓不超情绪周期上限
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              className="mystic-button-secondary px-3 py-1.5 text-xs"
              disabled={topFinal.length === 0}
              onClick={() =>
                onAddBatch(
                  topFinal.map((item) =>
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
                  `⑤ 飞龙在天 Top ${topFinal.length}`,
                )
              }
              type="button"
            >
              一键入池终选 Top {topFinal.length}
            </button>
            <button
              className="rounded-lg border px-3 py-1.5 text-xs font-medium"
              onClick={() => onSelectTab('final')}
              style={{ background: 'var(--lift)', borderColor: 'var(--stroke)', color: 'var(--jade)' }}
              type="button"
            >
              完整仓位与 6 年 IC 看板 →
            </button>
          </div>
        </div>

        {/* 6-year discipline reminder banner */}
        <div
          className="mt-3 grid gap-2 rounded-xl border p-3 text-xs sm:grid-cols-3"
          style={{ background: 'var(--lift)', borderColor: 'var(--stroke)' }}
        >
          <div>
            <strong style={{ color: 'var(--gold)' }}>趋势骑乘离场（唯一近打平）</strong>
            <p className="mt-0.5 leading-5" style={{ color: 'var(--text-secondary)' }}>
              破 −5% 或收盘破 MA5 离场（≤10 日），69,186 笔实测 −0.07%/笔，优于裸持隔日 −0.57%。
            </p>
          </div>
          <div>
            <strong style={{ color: 'var(--up)' }}>竞价高开 &gt;4% 扣分封顶</strong>
            <p className="mt-0.5 leading-5" style={{ color: 'var(--text-secondary)' }}>
              9:25 高开 0–2% 收益最优，&gt;4% 负期望加剧，系统自动扣分并封顶「待定」。
            </p>
          </div>
          <div>
            <strong style={{ color: 'var(--jade)' }}>盘中硬纪律 + 奇门复核</strong>
            <p className="mt-0.5 leading-5" style={{ color: 'var(--text-secondary)' }}>
              严禁追弱转强、严禁回封入场；终选标的建议入池后叠加奇门吉格排盘二次共振过滤。
            </p>
          </div>
        </div>

        {topFinal.length === 0 ? (
          <p className="mt-3 text-xs" style={{ color: 'var(--text-muted)' }}>
            当前暂无通过 ③∩④ 双重验证的终选标的，可先在「② 盘前寻龙」或「☆ 消息评级」储备盘前观察池。
          </p>
        ) : (
          <div className="mt-3 grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
            {topFinal.map((item) => {
              const inPool = poolCodeSet.has(item.code);
              return (
                <div
                  className="rounded-xl border p-3"
                  key={item.code}
                  style={{ background: 'var(--lift)', borderColor: 'var(--stroke)' }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <Link
                        className="text-sm font-semibold hover:underline"
                        href={`/diagnosis/${item.code}?from=/strategy`}
                        style={{ color: 'var(--text-primary)' }}
                      >
                        {item.name}
                      </Link>
                      <span className="ml-1.5 text-xs" style={{ fontFamily: 'var(--number)', color: 'var(--text-muted)' }}>
                        {item.code}
                      </span>
                    </div>
                    <span
                      className="rounded px-1.5 py-0.5 text-xs font-bold"
                      style={{
                        fontFamily: 'var(--number)',
                        background: 'color-mix(in srgb, var(--gold) 15%, transparent)',
                        color: 'var(--gold)',
                      }}
                    >
                      {item.scoreBreakdown.total.toFixed(1)}分
                    </span>
                  </div>

                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span style={{ color: 'var(--text-secondary)' }}>{item.industry}</span>
                    <span style={{ color: pctColorVar(item.pct), fontFamily: 'var(--number)' }}>
                      {formatPct(item.pct)}
                    </span>
                    <span className="rounded px-1.5 py-0.5" style={{ background: 'var(--paper)', color: 'var(--jade)' }}>
                      {item.stage?.t ?? '阶段—'}
                    </span>
                    <span className="rounded px-1.5 py-0.5" style={{ background: 'var(--paper)', color: 'var(--text-secondary)' }}>
                      严门槛 {item.strictGate.passed}/{item.strictGate.total}
                    </span>
                  </div>

                  <ChanlunGraftBadge graft={item.chanlunGraft} layout="card" />

                  <div className="mt-2 flex items-center justify-between text-[11px]" style={{ fontFamily: 'var(--number)', color: 'var(--text-muted)' }}>
                    <span>
                      仓位 <strong style={{ color: 'var(--text-primary)' }}>{item.positionPct.toFixed(1)}%</strong>
                      {item.positionPct === 0 && item.rawPositionPct > 0 ? ` (原始${item.rawPositionPct.toFixed(1)}%)` : ''}
                    </span>
                    <span>
                      {item.holdTrackDays}日轨 · 止损 {formatPrice(item.stopRefPrice)}
                    </span>
                  </div>

                  <div className="mt-2.5 flex items-center gap-1.5 border-t pt-2" style={{ borderColor: 'var(--stroke)' }}>
                    <Link
                      className="flex-1 rounded-md border py-1 text-center text-[11px] font-medium"
                      href={`/diagnosis/${item.code}?from=/strategy`}
                      style={{ background: 'var(--paper)', borderColor: 'var(--stroke)', color: 'var(--jade)' }}
                    >
                      奇门诊断
                    </Link>
                    <button
                      className="flex-1 rounded-md border py-1 text-center text-[11px] font-medium disabled:opacity-50"
                      disabled={inPool}
                      onClick={() =>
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
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
