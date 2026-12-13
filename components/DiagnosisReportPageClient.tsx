'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import type { KeyboardEvent } from 'react';

import { EstimatedProgressNotice } from '@/components/EstimatedProgressNotice';
import { ErrorNotice } from '@/components/ErrorNotice';
import { ExpandedPalaceGrid } from '@/components/ExpandedPalaceGrid';
import { PlumResult } from '@/components/PlumResult';
import { ReferenceBoardPanel } from '@/components/ReferenceBoardPanel';
import { useWorkspaceSettings } from '@/components/providers/WorkspaceSettingsProvider';
import { MobilePalaceExplorer } from '@/components/MobilePalaceExplorer';
import {HistoryExplorer} from '@/components/HistoryExplorer';
import { requestQimenAnalysis } from '@/lib/client-api';
import type {
  ApiError,
  Market,
  QimenApiSuccessResponse,
} from '@/lib/contracts/qimen';
import { createDiagnosisReportPrintHtml } from '@/lib/diagnosis-report';
import { getDefaultPalaceIndex } from '@/lib/ui';
import { toApiError } from '@/lib/utils/api-error';
import {
  prependRecentStockCode,
  readRecentStockCodes,
  writeRecentStockCodes,
} from '@/lib/recent-stocks';
import { useIsMobileViewport } from '@/components/useIsMobileViewport';

const RETURN_TARGET_LABELS = {
  '/': '仪表盘',
  '/dashboard': '仪表盘',
  '/screen': '筛选页',
  '/strategy': '策略页',
  '/stock-pool': '股票池',
  '/diagnosis': '诊断入口',
} as const;

type ReturnTargetPath = keyof typeof RETURN_TARGET_LABELS;

type DiagnosisTab = 'report' | 'auxiliary';

const DIAGNOSIS_TABS: Array<{
  id: DiagnosisTab;
  label: string;
}> = [
  { id: 'report', label: '诊断报告' },
  { id: 'auxiliary', label: '辅助视角' },
];

const DIAGNOSIS_STEPS = [
  { index: 1, title: '全局定调' },
  { index: 2, title: '用神定位' },
  { index: 3, title: '三宫深度解析' },
  { index: 4, title: '结构研判' },
  { index: 5, title: '最终建议' },
] as const;

function resolveReturnTargetPath(value: string | null): ReturnTargetPath | null {
  if (!value) {
    return null;
  }

  return value in RETURN_TARGET_LABELS ? (value as ReturnTargetPath) : null;
}

function downloadPrintDocument(title: string, html: string) {
  const frame = document.createElement('iframe');

  frame.setAttribute('data-testid', 'diagnosis-print-frame');
  frame.setAttribute('title', title);
  frame.setAttribute('aria-hidden', 'true');
  frame.style.position = 'fixed';
  frame.style.right = '0';
  frame.style.bottom = '0';
  frame.style.width = '0';
  frame.style.height = '0';
  frame.style.border = '0';
  frame.style.visibility = 'hidden';

  const cleanup = () => {
    window.setTimeout(() => {
      frame.remove();
    }, 1000);
  };

  document.body.appendChild(frame);
  frame.srcdoc = html;

  if (navigator.userAgent.includes('jsdom')) {
    return;
  }

  frame.addEventListener('load', () => {
    const printWindow = frame.contentWindow;

    if (!printWindow) {
      cleanup();
      return;
    }

    try {
      printWindow.focus();
      printWindow.print();
    } catch {
      // Some browsers or popup-blocking environments may not allow printing.
    }
    cleanup();
  });
}

function StepCard({
  id,
  index,
  title,
  children,
}: {
  id: string;
  index: number;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section
      className="workbench-card workbench-step-card scroll-mt-24"
      id={id}
    >
      <div className="workbench-step-head">
        <span className="workbench-step-index">{index}</span>
        <div>
          <p className="mystic-section-label">第{index}步</p>
          <h3 className="mt-2 text-xl font-semibold text-[var(--text-primary)] sm:text-2xl">
            {title}
          </h3>
        </div>
      </div>
      <div className="mt-5">{children}</div>
    </section>
  );
}

export function DiagnosisReportPageClient({
  stockCode,
}: {
  stockCode: string;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { patternConfigOverride,hydrated } = useWorkspaceSettings();
  const [result, setResult] = useState<QimenApiSuccessResponse | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedPalaceIndex, setSelectedPalaceIndex] = useState<number | null>(null);
  const [auxiliaryTab, setAuxiliaryTab] = useState<DiagnosisTab>('report');
  const [selectedMarket, setSelectedMarket] = useState<Market>('SH');
  const [requestVersion, setRequestVersion] = useState(0);
  const isMobileViewport = useIsMobileViewport();
  const returnTargetPath = useMemo(
    () => resolveReturnTargetPath(searchParams.get('from')),
    [searchParams],
  );
  const returnTargetLabel = returnTargetPath ? RETURN_TARGET_LABELS[returnTargetPath] : null;

  useEffect(() => {
    if (!hydrated) return;
    let cancelled = false;

    async function run() {
      setIsLoading(true);
      setError(null);

      try {
        const nextResult = await requestQimenAnalysis({
          stockCode,
          patternConfigOverride,
        });

        if (!cancelled) {
          setResult(nextResult);
          setError(null);
          setSelectedMarket(nextResult.stock.market);
          setSelectedPalaceIndex(getDefaultPalaceIndex(nextResult.qimen.palaces));

          const currentRecentCodes = readRecentStockCodes();
          const nextRecentCodes = prependRecentStockCode(
            currentRecentCodes,
            nextResult.stock.code,
          );

          writeRecentStockCodes(nextRecentCodes);
        }
      } catch (nextError) {
        if (!cancelled) {
          setResult(null);
          setError(toApiError(nextError, 'API_ERROR', '诊断加载失败，请稍后重试。'));
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    }

    void run();

    return () => {
      cancelled = true;
    };
  }, [hydrated,patternConfigOverride, requestVersion, stockCode]);

  const selectedPalace = useMemo(() => {
    if (!result) {
      return null;
    }

    return (
      result.qimen.palaces.find((palace) => palace.index === selectedPalaceIndex) ?? null
    );
  }, [result, selectedPalaceIndex]);

  const selectedReading = useMemo(() => {
    if (!result?.deepDiagnosis || !selectedPalace) {
      return null;
    }

    return (
      result.deepDiagnosis.palaceReadings.find(
        (item) => item.palacePosition === selectedPalace.position,
      ) ?? null
    );
  }, [result?.deepDiagnosis, selectedPalace]);

  function handleTabKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    currentTab: DiagnosisTab,
  ) {
    const currentIndex = DIAGNOSIS_TABS.findIndex((tab) => tab.id === currentTab);
    let nextIndex: number | null = null;

    if (event.key === 'ArrowRight') {
      nextIndex = (currentIndex + 1) % DIAGNOSIS_TABS.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex =
        (currentIndex - 1 + DIAGNOSIS_TABS.length) % DIAGNOSIS_TABS.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = DIAGNOSIS_TABS.length - 1;
    }

    if (nextIndex === null) {
      return;
    }

    event.preventDefault();
    const nextTab = DIAGNOSIS_TABS[nextIndex];

    setAuxiliaryTab(nextTab.id);
    document.getElementById(`diagnosis-${nextTab.id}-tab`)?.focus();
  }

  return (
    <section className="workbench-page">
      {error ? (
        <ErrorNotice
          error={error}
          primaryAction={{
            label: '重新生成诊断',
            onClick: () => setRequestVersion((current) => current + 1),
          }}
          title="诊断加载失败"
        />
      ) : null}
      {isLoading && !result ? (
        <div className="workbench-card">
          <EstimatedProgressNotice
            description="正在起局并生成五步结构报告，排盘、吉格分析和规则研判会在结果返回后一次性展开。"
            expectedDurationMs={3000}
            expectedRangeLabel="1-4 秒"
            testId="diagnosis-progress"
            title="个股诊断生成中"
          />
        </div>
      ) : null}

      {result ? (
        <>
          <header className="workbench-page-header">
            <div>
              <p className="mystic-section-label">个股深度诊断</p>
              <h2>
                {result.stock.name} ({result.stock.code})
              </h2>
              <p>
                以上市时刻九宫盘为主盘，围绕全局定调、用神定位、三宫解析和结构研判形成五步报告；它不是实时买卖信号。
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <span className="mystic-chip">
                上市命盘 {new Date(result.deepDiagnosis?.basis.analysisTime ?? result.stock.listingDate).toLocaleString('zh-CN', { hour12: false, timeZone: 'Asia/Shanghai' })}
              </span>
              <span className="mystic-chip">启发式规则评分</span>
              {returnTargetPath ? (
                <button
                  className="mystic-chip"
                  onClick={() => router.push(returnTargetPath)}
                  type="button"
                >
                  返回{returnTargetLabel}
                </button>
              ) : null}
              {returnTargetPath !== '/diagnosis' ? (
                <button
                  className="mystic-button-secondary"
                  onClick={() => router.push('/diagnosis')}
                  type="button"
                >
                  继续诊断其他股票
                </button>
              ) : null}
              <button
                className="mystic-button-secondary"
                onClick={() =>
                  downloadPrintDocument(
                    `${result.stock.name}-奇门诊断报告`,
                    createDiagnosisReportPrintHtml(result),
                  )
                }
                type="button"
              >
                导出 PDF
              </button>
            </div>
          </header>
          <HistoryExplorer key={result.stock.code} code={result.stock.code} />

          {result.deepDiagnosis ? (
            <section
              className="workbench-card mt-6"
              data-testid="diagnosis-conclusion-first"
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="mystic-section-label">结论先行</p>
                  <h3 className="mt-2 text-2xl font-semibold text-[var(--text-primary)]">
                    行动倾向 {result.deepDiagnosis.actionLabel}
                  </h3>
                </div>
                <div className="flex flex-wrap gap-2">
                  <span className="mystic-chip">风险 {result.deepDiagnosis.riskLevel}</span>
                  <span className="mystic-chip">
                    规则评分 {result.deepDiagnosis.successProbability}/100
                  </span>
                </div>
              </div>
              <p className="mt-4 text-sm leading-7 text-[var(--text-secondary)]">
                该数值是显式启发式规则评分，不是胜率、收益概率或交易指令。
              </p>
              <div className="mt-4">
                <p className="mystic-section-label">三条关键依据</p>
                <ol className="mt-3 grid gap-3 text-sm leading-7 text-[var(--text-secondary)] lg:grid-cols-3">
                  {result.deepDiagnosis.decisionRationale.slice(0, 3).map((item, index) => (
                    <li
                      className="rounded-[1rem] border border-[var(--border-soft)] bg-[var(--surface-overlay)] px-4 py-3"
                      key={`${index}-${item}`}
                    >
                      <span className="mr-2 text-[var(--accent-strong)]">{index + 1}.</span>
                      {item}
                    </li>
                  ))}
                </ol>
              </div>
            </section>
          ) : null}

          {isMobileViewport ? (
            <section className="mt-6 workbench-card" data-testid="diagnosis-mobile-board">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="mystic-section-label">移动排盘图</p>
                  <h3 className="mt-2 text-xl font-semibold text-[var(--text-primary)]">
                    {result.qimen.yinYang}遁 {result.qimen.ju}局
                  </h3>
                </div>
                <div className="flex flex-wrap gap-2">
                  <span className="mystic-chip">值符 {result.qimen.valueStar}</span>
                  <span className="mystic-chip">值使 {result.qimen.valueDoor}</span>
                </div>
              </div>
              <MobilePalaceExplorer
                className="mt-5"
                detailCardTestId="diagnosis-mobile-detail-card"
                detailStatus="ready"
                detailTestId="diagnosis-mobile-detail"
                getAnnotation={(palace) =>
                  result.patternAnalysis.palaceAnnotations.find(
                    (item) => item.palacePosition === palace.position,
                  )
                }
                layoutTestId="diagnosis-mobile-layout"
                onSelectPalace={setSelectedPalaceIndex}
                overviewTestId="diagnosis-mobile-overview"
                palaceTestId="diagnosis-mobile-palace"
                palaces={result.qimen.palaces}
                selectedPalaceIndex={selectedPalace?.index ?? null}
                status="ready"
              />
            </section>
          ) : (
            <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1.2fr)_360px]">
              <section className="workbench-card">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <p className="mystic-section-label">交互式排盘图</p>
                    <h3 className="mt-2 text-2xl font-semibold text-[var(--text-primary)]">
                      {result.qimen.yinYang}遁 {result.qimen.ju}局
                    </h3>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <span className="mystic-chip">值符 {result.qimen.valueStar}</span>
                    <span className="mystic-chip">值使 {result.qimen.valueDoor}</span>
                  </div>
                </div>
                <ExpandedPalaceGrid
                  className="mt-5"
                  getAnnotation={(palace) =>
                    result.patternAnalysis.palaceAnnotations.find(
                      (item) => item.palacePosition === palace.position,
                    )
                  }
                  onSelect={setSelectedPalaceIndex}
                  palaces={result.qimen.palaces}
                  selectedPalaceIndex={selectedPalace?.index ?? null}
                  status="ready"
                  testId="diagnosis-palace-grid"
                />
              </section>

              <aside className="workbench-card">
                <p className="mystic-section-label">宫位 Inspector</p>
                <h3 className="mt-2 text-2xl font-semibold text-[var(--text-primary)]">
                  {selectedPalace
                    ? `${selectedPalace.name}宫 · 洛书 ${selectedPalace.position}`
                    : '等待选中宫位'}
                </h3>
                <div className="mt-4 flex flex-wrap gap-2">
                  {selectedPalace ? (
                    <>
                      <span className="mystic-chip">星 {selectedPalace.star}</span>
                      <span className="mystic-chip">门 {selectedPalace.door}</span>
                      <span className="mystic-chip">神 {selectedPalace.god}</span>
                    </>
                  ) : null}
                </div>
                <div className="mt-5 space-y-3 text-sm leading-7 text-[var(--text-secondary)]">
                  {selectedReading ? (
                    <>
                      <p>{selectedReading.summary}</p>
                      <p>
                        生克关系:
                        {' '}
                        {selectedReading.relationToDayStemPalace}
                      </p>
                      <p>天时: {selectedReading.tianShi}</p>
                      <p>地利: {selectedReading.diLi}</p>
                      <p>人和: {selectedReading.renHe}</p>
                      <p>神助: {selectedReading.shenZhu}</p>
                    </>
                  ) : (
                    <p>点击上方宫位后，这里会展示完整符号信息和与日干宫的关系。</p>
                  )}
                </div>
              </aside>
            </div>
          )}

          <div
            aria-label="诊断标签"
            className="mt-6 flex flex-wrap gap-2"
            role="tablist"
          >
            {DIAGNOSIS_TABS.map((tab) => {
              const isActive = auxiliaryTab === tab.id;

              return (
                <button
                  aria-controls={`diagnosis-${tab.id}-panel`}
                  aria-selected={isActive}
                  className={`workbench-tab ${isActive ? 'is-active' : ''}`}
                  id={`diagnosis-${tab.id}-tab`}
                  key={tab.id}
                  onClick={() => setAuxiliaryTab(tab.id)}
                  onKeyDown={(event) => handleTabKeyDown(event, tab.id)}
                  role="tab"
                  tabIndex={isActive ? 0 : -1}
                  type="button"
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div
            aria-labelledby="diagnosis-report-tab"
            className="mt-6 space-y-6"
            data-testid="diagnosis-report-view"
            hidden={auxiliaryTab !== 'report'}
            id="diagnosis-report-panel"
            role="tabpanel"
            tabIndex={0}
          >
              <nav
                aria-label="诊断五步导航"
                className="workbench-card flex flex-wrap gap-2"
              >
                {DIAGNOSIS_STEPS.map((step) => (
                  <a
                    className="mystic-chip"
                    href={`#diagnosis-step-${step.index}`}
                    key={step.index}
                  >
                    第 {step.index} 步：{step.title}
                  </a>
                ))}
              </nav>

              <StepCard id="diagnosis-step-1" index={1} title="全局定调">
                <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
                  <div className="space-y-3 text-sm leading-7 text-[var(--text-secondary)]">
                    <p>{result.deepDiagnosis?.globalPattern.summary}</p>
                    <p>{result.deepDiagnosis?.coreConclusion}</p>
                  </div>
                  <div className="grid gap-3">
                    <div className="workbench-stat-tile">
                      <p className="mystic-section-label">伏吟 / 反吟</p>
                      <p className="mt-3 text-lg text-[var(--text-primary)]">
                        {result.deepDiagnosis?.globalPattern.isFuyin ? '伏吟' : '非伏吟'}
                        {' / '}
                        {result.deepDiagnosis?.globalPattern.isFanyin ? '反吟' : '非反吟'}
                      </p>
                    </div>
                    <div className="workbench-stat-tile">
                      <p className="mystic-section-label">空亡</p>
                      <p className="mt-3 text-lg text-[var(--text-primary)]">
                        日空 {result.deepDiagnosis?.globalPattern.rikong}
                        {' / '}
                        时空 {result.deepDiagnosis?.globalPattern.shikong}
                      </p>
                    </div>
                  </div>
                </div>
              </StepCard>

              <StepCard id="diagnosis-step-2" index={2} title="用神定位">
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
                  {result.deepDiagnosis?.useShen.map((item, index) => (
                    <article className="workbench-stat-tile" key={`${item.kind}-${item.palacePosition}-${index}`}>
                      <p className="mystic-section-label">{item.label}</p>
                      <h4 className="mt-3 text-xl font-semibold text-[var(--text-primary)]">
                        {item.value}
                      </h4>
                      <p className="mt-2 text-sm text-[var(--text-secondary)]">
                        {item.palaceName}{item.palacePosition}宫 · {item.direction}
                      </p>
                      <p className="mt-3 text-sm leading-7 text-[var(--text-secondary)]">
                        {item.summary}
                      </p>
                    </article>
                  ))}
                </div>
              </StepCard>

              <StepCard id="diagnosis-step-3" index={3} title="三宫深度解析">
                <div className="grid gap-4 xl:grid-cols-3">
                  {result.deepDiagnosis?.palaceReadings.map((item, index) => (
                    <article className="workbench-card workbench-subcard" key={`${item.title}-${item.palacePosition}-${index}`}>
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <p className="mystic-section-label">{item.role}</p>
                          <h4 className="mt-2 text-xl font-semibold text-[var(--text-primary)]">
                            {item.title}
                          </h4>
                        </div>
                        <span className="mystic-chip">
                          {item.palaceName}{item.palacePosition}宫
                        </span>
                      </div>
                      <div className="mt-4 space-y-3 text-sm leading-7 text-[var(--text-secondary)]">
                        <p><span className="text-[var(--text-primary)]">天：</span>{item.tianShi}</p>
                        <p><span className="text-[var(--text-primary)]">地：</span>{item.diLi}</p>
                        <p><span className="text-[var(--text-primary)]">人：</span>{item.renHe}</p>
                        <p><span className="text-[var(--text-primary)]">神：</span>{item.shenZhu}</p>
                        <p><span className="text-[var(--text-primary)]">格：</span>{item.stemPattern}</p>
                      </div>
                    </article>
                  ))}
                </div>
              </StepCard>

              <StepCard id="diagnosis-step-4" index={4} title="结构研判">
                <div className="grid gap-4 xl:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
                  <article className="workbench-card workbench-subcard">
                    <p className="mystic-section-label">命盘结构倾向</p>
                    <h4 className="mt-2 text-2xl font-semibold text-[var(--text-primary)]">
                      {result.deepDiagnosis?.actionLabel}
                    </h4>
                    <div className="mt-4 flex flex-wrap gap-2">
                      <span className="mystic-chip">
                        规则评分 {result.deepDiagnosis?.successProbability}/100
                      </span>
                      <span className="mystic-chip">
                        风险 {result.deepDiagnosis?.riskLevel}
                      </span>
                    </div>
                    <div className="mt-4 space-y-3 text-sm leading-7 text-[var(--text-secondary)]">
                      {result.deepDiagnosis?.decisionRationale.map((item, index) => (
                        <p key={`${index}-${item}`}>{item}</p>
                      ))}
                    </div>
                  </article>

                  <article className="workbench-card workbench-subcard">
                    <p className="mystic-section-label">结构周期研判</p>
                    <div className="mt-4 space-y-4">
                      {result.deepDiagnosis?.outlooks.map((item, index) => (
                        <div className="workbench-timeline-row" key={`${item.horizon}-${index}`}>
                          <div className="workbench-timeline-dot" />
                          <div className="workbench-timeline-card">
                            <div className="flex items-center justify-between gap-3">
                              <strong className="text-[var(--text-primary)]">{item.horizon}</strong>
                              <span className="mystic-chip">{item.trend}</span>
                            </div>
                            <p className="mt-2 text-sm leading-7 text-[var(--text-secondary)]">
                              {item.detail}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </article>
                </div>
              </StepCard>

              <StepCard id="diagnosis-step-5" index={5} title="最终建议">
                <div className="grid gap-4 xl:grid-cols-2">
                  <article className="workbench-card workbench-subcard">
                    <p className="mystic-section-label">行动指南</p>
                    <div className="mt-4 space-y-3 text-sm leading-7 text-[var(--text-secondary)]">
                      {result.deepDiagnosis?.actionGuide.map((item, index) => (
                        <p key={`${index}-${item}`}>{item}</p>
                      ))}
                    </div>
                  </article>

                  <article className="workbench-card workbench-subcard">
                    <p className="mystic-section-label">关键应期提示</p>
                    <div className="mt-4 space-y-3 text-sm leading-7 text-[var(--text-secondary)]">
                      {result.deepDiagnosis?.keyTimingHints.map((item, index) => (
                        <p key={`${index}-${item}`}>{item}</p>
                      ))}
                    </div>
                    <p className="mt-4 text-xs leading-6 text-[var(--text-muted)]">
                      {result.deepDiagnosis?.note}
                    </p>
                  </article>
                </div>
              </StepCard>
          </div>

          <div
            aria-labelledby="diagnosis-auxiliary-tab"
            className="mt-6 space-y-6"
            data-testid="diagnosis-aux-view"
            hidden={auxiliaryTab !== 'auxiliary'}
            id="diagnosis-auxiliary-panel"
            role="tabpanel"
            tabIndex={0}
          >
              <section className="workbench-card">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="mystic-section-label">辅助视角</p>
                    <h3 className="mt-2 text-2xl font-semibold text-[var(--text-primary)]">
                      梅花易数
                    </h3>
                  </div>
                </div>
                <div className="mt-5">
                  <PlumResult plum={result.plum} />
                </div>
              </section>

              <ReferenceBoardPanel
                onMarketChange={setSelectedMarket}
                selectedMarket={selectedMarket}
              />
          </div>
        </>
      ) : null}
    </section>
  );
}
