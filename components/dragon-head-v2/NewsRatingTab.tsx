'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';

import type { DragonHeadCandidate } from '@/lib/contracts/dragon-head';
import type { DragonHeadV2Snapshot, NewsRatingLevel } from '@/lib/contracts/dragon-head-v2';
import {
  formatFlowYuan,
  formatPct,
  newsLevelStyle,
  pctColorVar,
  toDragonHeadPoolCandidate,
} from '@/components/dragon-head-v2/helpers';

type NewsRatingTabProps = {
  snapshot: DragonHeadV2Snapshot;
  poolCodeSet: Set<string>;
  onAddStock: (candidate: DragonHeadCandidate) => void;
  onAddBatch: (candidates: DragonHeadCandidate[], label: string) => void;
};

export function NewsRatingTab({
  snapshot,
  poolCodeSet,
  onAddStock,
  onAddBatch,
}: NewsRatingTabProps) {
  const [levelFilter, setLevelFilter] = useState<'all' | 'strong' | NewsRatingLevel>('all');
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});
  const { newsRating } = snapshot;

  const filteredDirections = useMemo(() => {
    if (levelFilter === 'all') return newsRating.directions;
    if (levelFilter === 'strong') {
      return newsRating.directions.filter((d) => d.level === 's' || d.level === 'a');
    }
    return newsRating.directions.filter((d) => d.level === levelFilter);
  }, [newsRating.directions, levelFilter]);

  return (
    <div className="space-y-4" data-testid="dragon-v2-news-tab">
      {/* Multi-source health strip & filter */}
      <div
        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5"
        style={{ background: 'var(--lift)', borderColor: 'var(--stroke)' }}
      >
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
            多源快讯通道：
          </span>
          {newsRating.sources.map((src) => (
            <span
              className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5"
              key={src.id}
              style={{
                background: 'var(--paper)',
                borderColor: src.ok ? 'var(--jade)' : 'var(--stroke)',
                color: src.ok ? 'var(--jade)' : 'var(--text-muted)',
              }}
              title={src.error ?? `已归类 ${src.count} 条`}
            >
              <span>{src.ok ? '●' : '○'}</span>
              <span>{src.name}</span>
              <strong style={{ fontFamily: 'var(--number)' }}>{src.count}</strong>
            </span>
          ))}
        </div>

        <div className="flex flex-wrap gap-1.5 text-xs">
          {(
            [
              { key: 'all', label: '全部 10 赛道' },
              { key: 'strong', label: 'S / A 强驱动' },
              { key: 'b', label: 'B 中性' },
              { key: 'c', label: 'C 弱' },
              { key: 'n', label: '利空' },
            ] as const
          ).map((pill) => (
            <button
              className="rounded-full border px-2.5 py-1 font-medium"
              key={pill.key}
              onClick={() => setLevelFilter(pill.key)}
              style={
                levelFilter === pill.key
                  ? { background: 'var(--tint)', borderColor: 'var(--jade)', color: 'var(--jade)' }
                  : { background: 'var(--paper)', borderColor: 'var(--stroke)', color: 'var(--text-secondary)' }
              }
              type="button"
            >
              {pill.label}
            </button>
          ))}
        </div>
      </div>

      {/* Direction cards */}
      <div className="space-y-3">
        {filteredDirections.map((dir) => {
          const style = newsLevelStyle(dir.level);
          const isOpen = Boolean(expandedKeys[dir.key]);
          const shownNews = isOpen ? dir.news : dir.news.slice(0, 3);

          return (
            <article
              className="rounded-xl border p-4"
              key={dir.key}
              style={{ background: 'var(--paper)', borderColor: 'var(--stroke)' }}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="rounded-md border px-2.5 py-0.5 text-xs font-bold"
                      style={{ background: style.bg, borderColor: style.border, color: style.text }}
                    >
                      {dir.levelCn}
                    </span>
                    <h4 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
                      {dir.name}
                    </h4>
                    <span className="text-xs" style={{ fontFamily: 'var(--number)', color: style.text }}>
                      综合分 {dir.score}
                    </span>
                  </div>
                  <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                    {dir.levelDesc} · 因子拆分：消息 {dir.factors.msg} / 美股 {dir.factors.us} / 资金 {dir.factors.bk}
                    {dir.factors.neg > 0 ? ` / 利空 −${dir.factors.neg}` : ''}
                  </p>
                </div>

                {dir.matchedDragons.length > 0 ? (
                  <button
                    className="rounded-lg border px-3 py-1.5 text-xs font-medium"
                    onClick={() =>
                      onAddBatch(
                        dir.matchedDragons.map((d) =>
                          toDragonHeadPoolCandidate({
                            code: d.code,
                            name: d.name,
                            market: d.market,
                            price: d.price,
                            pct: d.pct,
                            industry: d.industry,
                            stageTag: '☆消息评级',
                            extraTags: [dir.name, dir.levelCn],
                            score: d.finalScore ?? d.geneScore ?? 0,
                          }),
                        ),
                        `☆ ${dir.name} 关联龙头 (${dir.matchedDragons.length}只)`,
                      )
                    }
                    style={{ background: 'var(--tint)', borderColor: 'var(--jade)', color: 'var(--jade)' }}
                    type="button"
                  >
                    批量入池关联龙头 ({dir.matchedDragons.length})
                  </button>
                ) : null}
              </div>

              {/* US mapping + Sector flow */}
              <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                {dir.sectorFlow ? (
                  <span
                    className="rounded-lg border px-2.5 py-1"
                    style={{ background: 'var(--lift)', borderColor: 'var(--stroke)', color: 'var(--text-secondary)' }}
                  >
                    {dir.sectorFlow.src === 'flow' ? (
                      <>
                        东财板块 {dir.sectorFlow.name ?? dir.bk}：主力{' '}
                        <strong style={{ fontFamily: 'var(--number)', color: pctColorVar(dir.sectorFlow.flowYuan) }}>
                          {formatFlowYuan(dir.sectorFlow.flowYuan)}
                        </strong>
                        {dir.sectorFlow.ratioPct != null ? (
                          <> · 净占比 {formatPct(dir.sectorFlow.ratioPct)}</>
                        ) : null}
                        {' '}· {dir.sectorFlow.up}涨/{dir.sectorFlow.down}跌
                      </>
                    ) : (
                      <>
                        A股广度参考：{dir.sectorFlow.up}涨/{dir.sectorFlow.down}跌 · 均幅{' '}
                        <strong style={{ fontFamily: 'var(--number)', color: pctColorVar(dir.sectorFlow.pct) }}>
                          {formatPct(dir.sectorFlow.pct)}
                        </strong>
                      </>
                    )}
                  </span>
                ) : null}

                {dir.usStocks.map((us) => (
                  <span
                    className="rounded-lg border px-2 py-1"
                    key={us.code}
                    style={{ background: 'var(--lift)', borderColor: 'var(--stroke)', color: 'var(--text-secondary)' }}
                  >
                    美股 {us.name}{' '}
                    <strong style={{ fontFamily: 'var(--number)', color: pctColorVar(us.pct) }}>
                      {formatPct(us.pct)}
                    </strong>
                  </span>
                ))}
              </div>

              {/* Cross-referenced ①②④⑤ dragon candidates */}
              {dir.matchedDragons.length > 0 ? (
                <div className="mt-3 rounded-lg border p-3" style={{ background: 'var(--lift)', borderColor: 'var(--stroke)' }}>
                  <p className="text-xs font-semibold" style={{ color: 'var(--gold)' }}>
                    交叉匹配 ①②④⑤ 龙头候选（点击代码可直达奇门诊断）
                  </p>
                  <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {dir.matchedDragons.map((cand) => {
                      const inPool = poolCodeSet.has(cand.code);
                      return (
                        <div
                          className="flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-xs"
                          key={cand.code}
                          style={{ background: 'var(--paper)', borderColor: 'var(--stroke)' }}
                        >
                          <div className="min-w-0">
                            <Link
                              className="block truncate font-semibold hover:underline"
                              href={`/diagnosis/${cand.code}?from=/strategy`}
                              style={{ color: 'var(--text-primary)' }}
                            >
                              {cand.name}{' '}
                              <span style={{ fontFamily: 'var(--number)', color: 'var(--text-muted)' }}>
                                {cand.code}
                              </span>
                            </Link>
                            <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[10px]">
                              <span style={{ fontFamily: 'var(--number)', color: pctColorVar(cand.pct) }}>
                                {formatPct(cand.pct)}
                              </span>
                              {cand.poolBadges.slice(0, 2).map((badge) => (
                                <span
                                  className="rounded px-1 py-0.2"
                                  key={badge}
                                  style={{ background: 'var(--lift)', color: 'var(--jade)' }}
                                >
                                  {badge}
                                </span>
                              ))}
                            </div>
                          </div>
                          <button
                            className="shrink-0 rounded border px-2 py-1 text-[11px] disabled:opacity-50"
                            disabled={inPool}
                            onClick={() =>
                              onAddStock(
                                toDragonHeadPoolCandidate({
                                  code: cand.code,
                                  name: cand.name,
                                  market: cand.market,
                                  price: cand.price,
                                  pct: cand.pct,
                                  industry: cand.industry,
                                  stageTag: '☆消息评级',
                                  extraTags: [dir.name, ...cand.poolBadges.slice(0, 1)],
                                  score: cand.finalScore ?? cand.geneScore ?? 0,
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
                            {inPool ? '在池' : '+池'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              {/* News list */}
              {shownNews.length > 0 ? (
                <div className="mt-3 space-y-1.5 border-t pt-3" style={{ borderColor: 'var(--stroke)' }}>
                  {shownNews.map((item) => (
                    <div className="flex flex-wrap items-baseline gap-2 text-xs leading-5" key={item.id}>
                      <span className="shrink-0 text-[11px]" style={{ fontFamily: 'var(--number)', color: 'var(--text-muted)' }}>
                        {item.date.slice(5)} {item.time}
                      </span>
                      <span
                        className="shrink-0 rounded px-1.5 py-0.5 text-[10px]"
                        style={{ background: 'var(--lift)', color: 'var(--gold)' }}
                      >
                        {item.src}
                      </span>
                      <span
                        className="min-w-0 flex-1"
                        style={{ color: item.neg ? 'var(--down)' : 'var(--text-primary)' }}
                      >
                        {item.url ? (
                          <a
                            className="hover:underline"
                            href={item.url}
                            rel="noopener noreferrer"
                            target="_blank"
                          >
                            {item.title}
                          </a>
                        ) : (
                          item.title
                        )}
                      </span>
                      {item.tags.map((tag) => (
                        <span
                          className="rounded border px-1.5 py-0.5 text-[10px]"
                          key={`${item.id}-${tag}`}
                          style={{
                            borderColor: tag === '利空' ? 'var(--down)' : 'var(--stroke)',
                            color: tag === '利空' ? 'var(--down)' : 'var(--text-muted)',
                          }}
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  ))}
                  {dir.news.length > 3 ? (
                    <button
                      className="text-xs font-medium"
                      onClick={() =>
                        setExpandedKeys((prev) => ({ ...prev, [dir.key]: !prev[dir.key] }))
                      }
                      style={{ color: 'var(--jade)' }}
                      type="button"
                    >
                      {isOpen ? '收起快讯' : `展开其余 ${dir.news.length - 3} 条快讯`}
                    </button>
                  ) : null}
                </div>
              ) : null}
            </article>
          );
        })}
      </div>
    </div>
  );
}
