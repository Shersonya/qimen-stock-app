'use client';
import { MarketBoard } from '@/components/MarketBoard';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useId, useState } from 'react';
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  ChartNoAxesColumn,
  ChevronRight,
  Compass,
  Grid2X2,
  RefreshCw,
  ScanSearch,
} from 'lucide-react';
import { EstimatedProgressNotice } from '@/components/EstimatedProgressNotice';
import { ErrorNotice } from '@/components/ErrorNotice';
import { useWorkspaceSettings } from '@/components/providers/WorkspaceSettingsProvider';
import { requestMarketDashboard } from '@/lib/client-api';
import type {
  ApiError,
  IndexSeries,
  MarketDashboardResponse as Dashboard,
} from '@/lib/contracts/qimen';
import { buildDiagnosisPath } from '@/lib/ui';
import { toApiError } from '@/lib/utils/api-error';
import { isDemoMode } from '@/lib/demo-fixtures';

function IndexTile({ series }: { series: IndexSeries }) {
  const id = useId();
  const [hover, setHover] = useState<number | null>(null);
  const points = series.points;
  const prices = points.map((p) => p[1]);
  const max = Math.max(...prices),
    min = Math.min(...prices);
  const idx = Math.min(hover ?? points.length - 1, points.length - 1);
  const price = prices[idx],
    delta = idx ? 100 * (price / prices[idx - 1] - 1) : 0;
  const coords = prices.map((v, i) => [
    (i * 208) / (prices.length - 1),
    38 - (34 * (v - min)) / (max - min || 1),
  ]);
  const path = 'M' + coords.map((p) => p.join(',')).join(' L');
  return (
    <section
      className={'gx-index ' + (delta >= 0 ? 'up' : 'down')}
      onPointerLeave={() => setHover(null)}
    >
      <div>
        <strong>{series.name}</strong>
        <small>{hover === null ? series.code : points[idx][0].slice(5)}</small>
      </div>
      <div>
        <b>{price.toFixed(2)}</b>
        <span>
          {delta > 0 ? '+' : ''}
          {delta.toFixed(2)}%
        </span>
      </div>
      <svg
        viewBox="0 0 208 44"
        preserveAspectRatio="none"
        role="img"
        aria-label={series.name + '近 ' + prices.length + ' 个交易日收盘走势'}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setHover(
            Math.max(
              0,
              Math.round(
                ((e.clientX - r.left) / r.width) * (prices.length - 1),
              ),
            ),
          );
        }}
      >
        <defs>
          <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
            <stop stopColor="currentColor" stopOpacity=".24" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={path + ' L208 44 L0 44 Z'} fill={'url(#' + id + ')'} />
        <path
          d={path}
          stroke="currentColor"
          fill="none"
          vectorEffect="non-scaling-stroke"
          strokeWidth="1.6"
        />
        {hover !== null ? (
          <path
            d={'M' + coords[idx][0] + ' 0v44'}
            stroke="currentColor"
            strokeDasharray="3 2"
          />
        ) : null}
        <circle
          cx={coords[idx][0]}
          cy={coords[idx][1]}
          r="2.5"
          fill="currentColor"
        />
      </svg>
    </section>
  );
}

function Breakdown({ data }: { data: Dashboard }) {
  const counts = data.ratingCounts ?? data.patternHeat;
  const sum = Object.values(counts).reduce((n, v) => n + v, 0) || 1;
  const colors = ['#e4bd7b', '#6ed1b6', '#78a4cc', '#526671'];
  let start = 0;
  const gradient = Object.values(counts)
    .map((n, i) => {
      const a = start;
      start += (100 * n) / sum;
      return colors[i] + ' ' + a + '% ' + start + '%';
    })
    .join(',');
  return (
    <>
      <article className="gx-panel" data-testid="dashboard-heat-chart">
        <header>
          <h3>
            <Grid2X2 /> {data.ratingCounts ? '上市盘评级' : '吉格分布'}
          </h3>
          <small>样本分布</small>
        </header>
        <div className="gx-breakdown">
          <div
            className="gx-ring"
            style={{ background: 'conic-gradient(' + gradient + ')' }}
          >
            <div>
              <b>{data.universeSize.toLocaleString('en-US')}</b>
              <small>样本总数</small>
            </div>
          </div>
          <div>
            {Object.entries(counts).map(([key, n], i) => (
              <p key={key}>
                <i style={{ background: colors[i] }} />
                {key === 'COMPOSITE' ? '复合' : key + ' 级'} <b>{n}</b>
                <small>{((100 * n) / sum).toFixed(1)}%</small>
              </p>
            ))}
          </div>
        </div>
      </article>
      <article className="gx-panel" data-testid="dashboard-sector-chart">
        <header>
          <h3>
            <ChartNoAxesColumn /> 行业分布
          </h3>
          <small>已知行业 · 前五</small>
        </header>
        <div className="gx-sectors">
          {data.topSectors.map((i) => (
            <div key={i.label}>
              <div>
                <span title={i.label}>{i.label}</span>
                <b>{i.count} 只</b>
              </div>
              <div className="gx-track">
                <i
                  style={{
                    width:
                      (100 * i.count) / (data.topSectors[0].count || 1) + '%',
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      </article>
    </>
  );
}

export function DashboardPageClient() {
  const pathname = usePathname();
  const {
    hydrated,
    patternConfigOverride,
    riskConfigOverride,
    dragonHeadConfigOverride,
  } = useWorkspaceSettings();
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    if (!hydrated) return;
    let cancelled = false;
    async function run() {
      setLoading(true);
      setError(null);
      try {
        const result = await requestMarketDashboard({
          patternConfigOverride,
          riskConfigOverride,
          dragonHeadConfigOverride,
        });
        if (!cancelled) {
          setData(result);
          if (!isDemoMode())
            try {
              localStorage.setItem('gx:last-dashboard', JSON.stringify(result));
            } catch {}
        }
      } catch (e) {
        if (!cancelled) {
          setError(toApiError(e, 'API_ERROR', '暂时无法更新市场数据。'));
          try {
            const last = localStorage.getItem('gx:last-dashboard');
            if (last && !isDemoMode()) setData(JSON.parse(last));
          } catch {}
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void run();
    return () => {
      cancelled = true;
    };
  }, [
    hydrated,
    patternConfigOverride,
    riskConfigOverride,
    dragonHeadConfigOverride,
    reload,
  ]);
  const signal = data?.marketSignal;
  const allowed = signal?.hasBAboveGE;
  const strategy = data?.dragonHead.aiAdviceEnabled
    ? '策略建议可用'
    : '策略建议暂停';
  return (
    <section className="workbench-page gx-home">
      <header className="gx-title">
        <div>
          <h2>奇门吉气总览</h2>
          <p>{data?.cache.notice ?? '当前时刻盘与上市日结构研究'}</p>
        </div>
        <div className="gx-flex">
          <button
            type="button"
            aria-label="刷新市场盘"
            className="gx-icon"
            disabled={loading}
            onClick={() => setReload((r) => r + 1)}
          >
            <RefreshCw size={17} className={loading ? 'animate-spin' : ''} />
          </button>
          <Link
            href="/screen?autostart=1"
            className="gx-cta"
            aria-label="按默认条件开始筛选"
            data-hotkey-primary="true"
          >
            开始筛选 <ArrowRight size={16} />
          </Link>
        </div>
      </header>
      {error ? (
        <ErrorNotice
          error={error}
          primaryAction={{
            label: '重新加载仪表盘',
            onClick: () => setReload((x) => x + 1),
          }}
          title={
            data
              ? '更新失败，以下为上次浏览记录，当前状态未知'
              : '仪表盘加载失败'
          }
        />
      ) : null}
      {!data && loading ? (
        <div className="gx-panel">
          <EstimatedProgressNotice
            title="市场仪表盘加载中"
            description="正在读取收盘快照与当前时刻盘。"
            expectedDurationMs={4000}
            expectedRangeLabel="4-8 秒"
            testId="dashboard-progress"
          />
        </div>
      ) : null}
      {data && signal ? (
        <>
          <div className="gx-indices">
            {data.indices?.map((i) => (
              <IndexTile series={i} key={i.code} />
            ))}
          </div>
          <div className="gx-main-grid">
            <article
              className="gx-panel gx-board"
              data-testid="dashboard-decision-summary"
            >
              <header>
                <h3>
                  <Compass /> {error ? '历史市场盘' : '当前市场盘'}
                </h3>
                <span className="gx-tag">
                  <span>{signal.statusLabel}</span> · {signal.referenceRating}{' '}
                  级
                </span>
              </header>
              {data.chart ? (
                <MarketBoard board={data.chart} />
              ) : (
                <p>{signal.summary}</p>
              )}
              <footer>
                <strong>
                  {error
                    ? '离线记录'
                    : allowed
                      ? '市场允许筛选'
                      : '市场条件不足'}
                </strong>
                <span>
                  {Array.from(new Set(signal.referencePatterns)).join(' · ') ||
                    '未见 B 级以上吉格'}
                </span>
                <span className="sr-only">{strategy}</span>
              </footer>
            </article>
            <article
              className="gx-panel gx-ranking"
              data-testid="dashboard-top-stocks"
            >
              <header>
                <h3>
                  <ScanSearch /> 高分标的
                </h3>
                <Link href="/screen">
                  全部筛选 <ChevronRight size={14} />
                </Link>
              </header>
              <p>基于上市时刻盘 · 按规则评分排序</p>
              <div className="rank-head">
                <span>股票名称 / 代码</span>
                <span>评级</span>
                <span>评分</span>
                <span />
              </div>
              {data.topStocks.map((s, i) => (
                <Link
                  className="gx-rank"
                  key={s.code}
                  href={buildDiagnosisPath(s.code, pathname)}
                >
                  <div>
                    <small>0{i + 1}</small>
                    <div>
                      <strong>{s.name}</strong>
                      <small>{s.code}</small>
                    </div>
                  </div>
                  <span>
                    <b>{s.rating}</b>
                  </span>
                  <strong>{s.totalScore}</strong>
                  <ArrowUpRight size={16} />
                </Link>
              ))}
              {!data.topStocks.length ? <p>本期暂无高分标的</p> : null}
            </article>
            <Breakdown data={data} />
          </div>
          <article
            className="gx-panel gx-dragon"
            data-testid="dashboard-dragon-head-card"
          >
            <Activity />
            <div>
              <h3>龙头博弈 · {strategy}</h3>
              <p>{data.dragonHead.summary}</p>
            </div>
            <Link href="/strategy?tab=dragonHead">
              查看策略 <ArrowRight size={15} />
            </Link>
          </article>
        </>
      ) : null}
    </section>
  );
}
