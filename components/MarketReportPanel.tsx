'use client';

import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';

import {
  ERROR_CODES,
  MAX_BACKTEST_ITEMS,
  getErrorMessage,
  isApiErrorResponse,
  type ApiError,
  type BacktestApiResponse,
  type BacktestApiSuccessResponse,
  type MarketScreenFilters,
  type MarketScreenResultItem,
  type QimenPatternConfigOverride,
  type QimenRiskConfigOverride,
} from '@/lib/contracts/qimen';
import {
  getDemoBacktestResponse,
  isDemoAutoplay,
  isDemoMode,
} from '@/lib/demo-fixtures';
import {
  buildMarketReportStats,
  createMarketReportCsv,
  createMarketReportPrintHtml,
  createStrategyLabel,
} from '@/lib/market-report';
import { ErrorNotice } from '@/components/ErrorNotice';

type MarketReportPanelProps = {
  items: MarketScreenResultItem[];
  filters: MarketScreenFilters | null;
  total?: number;
  page?: number;
  pageSize?: number;
  patternConfigOverride?: QimenPatternConfigOverride;
  riskConfigOverride?: QimenRiskConfigOverride;
};

function createFallbackError(): ApiError {
  return {
    code: ERROR_CODES.API_ERROR,
    message: getErrorMessage(ERROR_CODES.API_ERROR),
  };
}

function downloadFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');

  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

function appendCsvScope(content: string, scopeLabel: string) {
  return content
    .split('\n')
    .map((line, index) => {
      const scopeCell = index === 0 ? '数据口径' : scopeLabel;

      return `${line},"${scopeCell.replaceAll('"', '""')}"`;
    })
    .join('\n');
}

function formatSignedPercent(value: number) {
  const percent = value * 100;

  return `${percent > 0 ? '+' : ''}${percent.toFixed(2)}%`;
}

function MetricCard({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <article className="rounded-[1.2rem] border border-[var(--border-soft)] bg-[var(--surface-overlay)] px-4 py-4">
      <p className="mystic-section-label">{label}</p>
      <p className="mt-3 text-2xl font-semibold text-[var(--text-primary)]">{value}</p>
    </article>
  );
}

export function MarketReportPanel({
  items,
  filters,
  total = items.length,
  page = 1,
  pageSize = items.length,
  patternConfigOverride,
  riskConfigOverride,
}: MarketReportPanelProps) {
  const [lookbackDays, setLookbackDays] = useState(60);
  const [isBacktesting, setIsBacktesting] = useState(false);
  const [backtest, setBacktest] = useState<BacktestApiSuccessResponse | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const demoAutoplayRef = useRef(false);
  const stats = useMemo(() => buildMarketReportStats(items, filters), [filters, items]);
  const strategyLabel = useMemo(() => createStrategyLabel(filters), [filters]);
  const scopeLabel = `当前页 ${items.length} 只 / 全部 ${total} 只`;

  async function handleRunBacktest() {
    setIsBacktesting(true);
    setError(null);

    try {
      let payload: BacktestApiResponse | null = null;
      let ok = true;

      if (isDemoMode()) {
        payload = getDemoBacktestResponse();
      } else {
        const response = await fetch('/api/backtest', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            items: items.map((item) => ({
              stock: item.stock,
            })),
            lookbackDays,
            strategyLabel,
            patternConfigOverride,
            riskConfigOverride,
          }),
        });

        ok = response.ok;

        try {
          payload = (await response.json()) as BacktestApiResponse;
        } catch {
          payload = null;
        }
      }

      if (!payload || !ok || isApiErrorResponse(payload)) {
        setBacktest(null);
        setError(payload && isApiErrorResponse(payload) ? payload.error : createFallbackError());
        return;
      }

      setError(null);
      setBacktest(payload);
    } catch {
      setBacktest(null);
      setError(createFallbackError());
    } finally {
      setIsBacktesting(false);
    }
  }

  function handleExportCsv() {
    const timestamp = new Date().toISOString().slice(0, 10);
    downloadFile(
      `qimen-market-report-page-${page}-${timestamp}.csv`,
      appendCsvScope(createMarketReportCsv(items), scopeLabel),
      'text/csv;charset=utf-8',
    );
  }

  function handleExportPdf() {
    const popup = window.open('', '_blank', 'noopener,noreferrer,width=1280,height=900');

    if (!popup) {
      return;
    }

    popup.document.open();
    const reportHtml = createMarketReportPrintHtml({
        items,
        stats,
        backtest,
      }).replace(
        '<body>',
        `<body><p><strong>数据口径：</strong>${scopeLabel}；本报告、统计和历史验证仅使用当前页数据。</p>`,
      );

    popup.document.write(reportHtml);
    popup.document.close();
    popup.focus();
    popup.print();
  }

  const runDemoBacktest = useEffectEvent(() => {
    void handleRunBacktest();
  });

  useEffect(() => {
    if (
      demoAutoplayRef.current ||
      !isDemoAutoplay() ||
      items.length === 0 ||
      isBacktesting ||
      backtest
    ) {
      return;
    }

    demoAutoplayRef.current = true;
    runDemoBacktest();
  }, [backtest, isBacktesting, items]);

  return (
    <section
      className="mt-5 rounded-[1.5rem] border border-[var(--border-soft)] bg-[var(--surface-muted)] px-4 py-4"
      data-testid="market-report-panel"
    >
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border-soft)] pb-4">
        <div className="max-w-3xl">
          <p className="mystic-section-label">吉格报告与统计</p>
          <h3 className="mt-2 text-2xl font-semibold text-[var(--text-primary)]">
            策略回顾与热点简报
          </h3>
          <p className="mt-2 text-sm leading-7 text-[var(--text-secondary)]">
            {stats.brief}
          </p>
          <p className="mt-2 text-sm font-semibold text-[var(--text-primary)]">
            {scopeLabel} · 第 {page} 页（每页上限 {pageSize}）
          </p>
          <p className="mt-1 text-xs leading-6 text-[var(--text-muted)]">
            页面统计、CSV、PDF 与历史验证均仅使用当前页 {items.length} 只标的，不代表全部 {total} 只结果。
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="mystic-chip" onClick={handleExportCsv} type="button">
            导出当前页 CSV（{items.length} 只）
          </button>
          <button className="mystic-chip" onClick={handleExportPdf} type="button">
            导出当前页 PDF（{items.length} 只）
          </button>
        </div>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-4">
        <MetricCard label="当前页命中标的" value={`${stats.totalStocks}`} />
        <MetricCard label="可执行标的" value={`${stats.eligibleStocks}`} />
        <MetricCard
          label="看多占比"
          value={
            stats.totalStocks > 0
              ? `${((stats.bullishStocks / stats.totalStocks) * 100).toFixed(1)}%`
              : '0.0%'
          }
        />
        <MetricCard label="平均得分" value={`${stats.averageScore}`} />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <article className="rounded-[1.25rem] border border-[var(--border-soft)] bg-[var(--surface-overlay)] px-4 py-4">
          <p className="mystic-section-label">吉格分布</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {stats.topPatterns.map((item) => (
              <span className="mystic-chip" key={item.label}>
                {item.label} {item.count}
              </span>
            ))}
          </div>
        </article>
        <article className="rounded-[1.25rem] border border-[var(--border-soft)] bg-[var(--surface-overlay)] px-4 py-4">
          <p className="mystic-section-label">板块/市场分布</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {stats.topSectors.map((item) => (
              <span className="mystic-chip" key={item.label}>
                {item.label} {item.count}
              </span>
            ))}
          </div>
        </article>
        <article className="rounded-[1.25rem] border border-[var(--border-soft)] bg-[var(--surface-overlay)] px-4 py-4">
          <p className="mystic-section-label">热点宫位</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {stats.topPalaces.map((item) => (
              <span className="mystic-chip" key={item.label}>
                {item.label} {item.count}
              </span>
            ))}
          </div>
        </article>
      </div>

      <div className="mt-5 rounded-[1.25rem] border border-[var(--border-soft)] bg-[var(--surface-overlay)] px-4 py-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="mystic-section-label">历史信号验证</p>
            <h4 className="mt-2 text-xl font-semibold text-[var(--text-primary)]">
              {strategyLabel}
            </h4>
            <p className="mt-2 text-sm leading-7 text-[var(--text-secondary)]">
              对当前股票列表逐日重新起局，信号只使用当时可知信息，并与下一交易日结果对齐。
              本次只验证当前页 {items.length} 只（全部命中 {total} 只）；单次最多验证{' '}
              {MAX_BACKTEST_ITEMS} 只，超出部分会明示列入未执行统计。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="历史验证窗口"
              className="mystic-select min-w-[160px]"
              onChange={(event) => setLookbackDays(Number(event.target.value))}
              value={lookbackDays}
            >
              <option value={20}>近 20 日</option>
              <option value={60}>近 60 日</option>
              <option value={120}>近 120 日</option>
            </select>
            <button
              className="mystic-button-secondary"
              disabled={items.length === 0 || isBacktesting}
              onClick={() => void handleRunBacktest()}
              type="button"
            >
              {isBacktesting ? '验证中...' : `运行当前页历史验证（${items.length} 只）`}
            </button>
          </div>
        </div>

        {error ? (
          <div className="mt-4">
            <ErrorNotice
              error={error}
              primaryAction={{
                label: '重试历史验证',
                onClick: () => void handleRunBacktest(),
              }}
              title="历史验证异常"
            />
          </div>
        ) : null}

        {backtest ? (
          <div className="mt-4 space-y-4" data-testid="backtest-summary">
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              <MetricCard label="样本总数" value={`${backtest.summary.totalSamples}`} />
              <MetricCard
                label="方向命中率"
                value={`${(backtest.summary.hitRate * 100).toFixed(1)}%`}
              />
              <MetricCard
                label="策略平均一日收益"
                value={formatSignedPercent(backtest.summary.returnStats.averageStrategyReturn)}
              />
              <MetricCard
                label="全持有基准"
                value={formatSignedPercent(backtest.summary.returnStats.averageBenchmarkReturn)}
              />
              <MetricCard
                label="平均超额收益"
                value={formatSignedPercent(backtest.summary.returnStats.averageExcessReturn)}
              />
              <MetricCard label="纳入股票" value={`${backtest.includedStocks}`} />
              <MetricCard
                label="请求 / 接受"
                value={`${backtest.requestedStocks} / ${backtest.acceptedStocks}`}
              />
              <MetricCard label="验证区间" value={`${backtest.range.from} - ${backtest.range.to}`} />
            </div>
            <div className="rounded-[1.15rem] border border-[var(--border-soft)] bg-[var(--surface-muted)] px-4 py-4">
              <p className="mystic-section-label">无前视验证口径</p>
              <p className="mt-2 text-sm leading-7 text-[var(--text-secondary)]">
                {backtest.predictionRule}
              </p>
              <div className="mt-3 grid gap-2 text-sm leading-6 text-[var(--text-secondary)] lg:grid-cols-2">
                <p>
                  <span className="text-[var(--text-primary)]">信号时点：</span>
                  {backtest.methodology.signalTiming}
                </p>
                <p>
                  <span className="text-[var(--text-primary)]">验证目标：</span>
                  {backtest.methodology.outcomeWindow}
                </p>
                <p>
                  <span className="text-[var(--text-primary)]">策略收益：</span>
                  {backtest.methodology.returnPolicy}
                </p>
                <p>
                  <span className="text-[var(--text-primary)]">基准：</span>
                  {backtest.methodology.benchmark}
                </p>
              </div>
              {backtest.methodology.caveats.map((caveat) => (
                <p className="mt-2 text-xs leading-5 text-[var(--text-muted)]" key={caveat}>
                  口径限制：{caveat}
                </p>
              ))}
              {backtest.skippedStocks.length > 0 ? (
                <p className="mt-2 text-sm text-[var(--text-muted)]">
                  已跳过: {backtest.skippedStocks.join('、')}
                </p>
              ) : null}
              {backtest.truncatedStocks > 0 ? (
                <p className="mt-2 text-sm text-[#f3dfb1]">
                  超出上限：{backtest.truncatedStocks} 只未执行历史验证。
                </p>
              ) : null}
            </div>
            <div className="grid gap-4 xl:grid-cols-2">
              <article className="rounded-[1.15rem] border border-[var(--border-soft)] bg-[var(--surface-overlay)] px-4 py-4">
                <p className="mystic-section-label">个股命中率</p>
                <div className="mt-3 space-y-2">
                  {Object.entries(backtest.byStock).map(([stockId, summary]) => (
                    <div className="flex items-center justify-between gap-3" key={stockId}>
                      <span className="text-sm text-[var(--text-primary)]">{summary.label}</span>
                      <span className="text-sm text-[var(--text-secondary)]">
                        {(summary.hitRate * 100).toFixed(1)}% · {summary.totalSamples} 样本
                      </span>
                    </div>
                  ))}
                </div>
              </article>
              <article className="rounded-[1.15rem] border border-[var(--border-soft)] bg-[var(--surface-overlay)] px-4 py-4">
                <p className="mystic-section-label">筛选方式命中率</p>
                <div className="mt-3 space-y-2">
                  {Object.entries(backtest.byStrategy).map(([strategyId, summary]) => (
                    <div className="flex items-center justify-between gap-3" key={strategyId}>
                      <span className="text-sm text-[var(--text-primary)]">{summary.label}</span>
                      <span className="text-sm text-[var(--text-secondary)]">
                        {(summary.hitRate * 100).toFixed(1)}% · {summary.totalSamples} 样本
                      </span>
                    </div>
                  ))}
                </div>
              </article>
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
