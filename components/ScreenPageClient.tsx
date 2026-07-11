'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';

import { EstimatedProgressNotice } from '@/components/EstimatedProgressNotice';
import { ErrorNotice } from '@/components/ErrorNotice';
import { MarketReportPanel } from '@/components/MarketReportPanel';
import { MobilePalaceExplorer } from '@/components/MobilePalaceExplorer';
import { PalaceCard } from '@/components/PalaceCard';
import { useWorkspaceSettings } from '@/components/providers/WorkspaceSettingsProvider';
import { requestMarketDashboard, requestMarketScreen, requestQimenAnalysis } from '@/lib/client-api';
import { useToast } from '@/lib/hooks/use-toast';
import type {
  ApiError,
  MarketDashboardResponse,
  MarketScreenFilters,
  MarketScreenResultItem,
  MarketScreenSuccessResponse,
  QimenAuspiciousPatternName,
  QimenApiSuccessResponse,
} from '@/lib/contracts/qimen';
import { QIMEN_PATTERN_LIBRARY } from '@/lib/contracts/qimen';
import type { PoolStock } from '@/lib/contracts/strategy';
import { addToPool, createPool, getActivePool } from '@/lib/services/stock-pool';
import { buildDiagnosisPath, getMarketLabel } from '@/lib/ui';
import { toApiError } from '@/lib/utils/api-error';
import { getShanghaiDateString } from '@/lib/utils/date';

type PreviewState = {
  stockCode: string;
  patternName: string;
  palacePosition?: number;
};

type PageProps = {
  autostart?: boolean;
};

type MarketDashboardStatus = 'loading' | 'ready' | 'error';

const ROW_HEIGHT = 108;
const VIEWPORT_HEIGHT = 540;
const MOBILE_VIEWPORT_QUERY = '(max-width: 767px)';
const MODAL_FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

function isModalElementAvailable(element: HTMLElement) {
  let current: HTMLElement | null = element;

  while (current) {
    if (
      current.hidden ||
      current.hasAttribute('inert') ||
      current.getAttribute('aria-hidden') === 'true' ||
      current.classList.contains('hidden') ||
      current.style.display === 'none' ||
      current.style.visibility === 'hidden'
    ) {
      return false;
    }

    current = current.parentElement;
  }

  const style = window.getComputedStyle(element);
  return style.display !== 'none' && style.visibility !== 'hidden';
}

function getModalFocusableElements(container: HTMLElement) {
  return Array.from(
    container.querySelectorAll<HTMLElement>(MODAL_FOCUSABLE_SELECTOR),
  ).filter(isModalElementAvailable);
}

export function ScreenPageClient({ autostart = false }: PageProps) {
  const pathname = usePathname();
  const {
    hydrated,
    patternConfigOverride,
    riskConfigOverride,
    settings,
    setSettings,
  } = useWorkspaceSettings();
  const [selectedPatternNames, setSelectedPatternNames] = useState<QimenAuspiciousPatternName[]>(
    QIMEN_PATTERN_LIBRARY.filter((item) => settings.patternMap[item.name].enabled).map(
      (item) => item.name,
    ),
  );
  const [minScore, setMinScore] = useState<number | undefined>(undefined);
  const [minRating, setMinRating] = useState<'ALL' | 'S' | 'A' | 'B' | 'C'>(
    settings.risk.minRatingDefault,
  );
  const [bullishOnly, setBullishOnly] = useState(false);
  const [onlyEligible, setOnlyEligible] = useState(settings.risk.onlyEligibleDefault);
  const [marketEnvironmentRequired, setMarketEnvironmentRequired] = useState(
    settings.risk.marketEnvironmentRequired,
  );
  const [excludeInvalidCorePalaces, setExcludeInvalidCorePalaces] = useState(
    settings.risk.excludeInvalidCorePalaces,
  );
  const [excludeTopEvilPatterns, setExcludeTopEvilPatterns] = useState(
    settings.risk.excludeTopEvilPatterns,
  );
  const [selectedRows, setSelectedRows] = useState<string[]>([]);
  const [result, setResult] = useState<MarketScreenSuccessResponse | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [toastMessage, setToastMessage] = useToast();
  const [pageSize, setPageSize] = useState(50);
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [previewPayload, setPreviewPayload] = useState<QimenApiSuccessResponse | null>(null);
  const [previewError, setPreviewError] = useState<ApiError | null>(null);
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [marketDashboardState, setMarketDashboardState] = useState<Awaited<
    ReturnType<typeof requestMarketDashboard>
  > | null>(null);
  const [marketDashboardStatus, setMarketDashboardStatus] =
    useState<MarketDashboardStatus>('loading');
  const [marketDashboardError, setMarketDashboardError] = useState<ApiError | null>(null);
  const [marketDashboardRequestVersion, setMarketDashboardRequestVersion] = useState(0);
  const [isAdvancedDrawerOpen, setIsAdvancedDrawerOpen] = useState(false);
  const [isFilterDrawerOpen, setIsFilterDrawerOpen] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(false);
  const [virtualStart, setVirtualStart] = useState(0);
  const [cancelledMessage, setCancelledMessage] = useState<string | null>(null);
  const previewCacheRef = useRef<Record<string, QimenApiSuccessResponse>>({});
  const filtersHydratedRef = useRef(false);
  const autostartStartedRef = useRef(false);
  const requestSequenceRef = useRef(0);
  const activeRequestRef = useRef<number | null>(null);
  const previewRequestSequenceRef = useRef(0);
  const activePreviewRequestRef = useRef<number | null>(null);
  const filterDialogRef = useRef<HTMLElement>(null);
  const filterCloseButtonRef = useRef<HTMLButtonElement>(null);
  const filterTriggerRef = useRef<HTMLButtonElement>(null);
  const previewDialogRef = useRef<HTMLElement>(null);
  const previewCloseButtonRef = useRef<HTMLButtonElement>(null);
  const previewTriggerRef = useRef<HTMLElement | null>(null);
  const advancedDialogRef = useRef<HTMLElement>(null);
  const advancedCloseButtonRef = useRef<HTMLButtonElement>(null);
  const advancedTriggerRef = useRef<HTMLButtonElement>(null);
  const marketDashboardRequestRef = useRef({
    patternConfigOverride,
    riskConfigOverride,
  });
  marketDashboardRequestRef.current = {
    patternConfigOverride,
    riskConfigOverride,
  };
  const marketDashboardConfigKey = useMemo(
    () => JSON.stringify({ patternConfigOverride, riskConfigOverride }),
    [patternConfigOverride, riskConfigOverride],
  );
  const isFilterModalOpen = isMobileViewport && isFilterDrawerOpen;
  const isPreviewOpen = preview !== null;
  const isAnyModalOpen = isFilterModalOpen || isPreviewOpen || isAdvancedDrawerOpen;

  const closeFilterDrawer = useCallback(() => {
    setIsFilterDrawerOpen(false);
  }, []);

  const closePreview = useCallback(() => {
    activePreviewRequestRef.current = null;
    previewRequestSequenceRef.current += 1;
    setPreview(null);
    setPreviewPayload(null);
    setPreviewError(null);
    setIsPreviewLoading(false);
  }, []);

  const closeAdvancedDrawer = useCallback(() => {
    setIsAdvancedDrawerOpen(false);
  }, []);

  const groupedPatterns = useMemo(() => {
    return {
      COMPOSITE: QIMEN_PATTERN_LIBRARY.filter(
        (item) => settings.patternMap[item.name].level === 'COMPOSITE',
      ),
      A: QIMEN_PATTERN_LIBRARY.filter(
        (item) => settings.patternMap[item.name].level === 'A',
      ),
      B: QIMEN_PATTERN_LIBRARY.filter(
        (item) => settings.patternMap[item.name].level === 'B',
      ),
      C: QIMEN_PATTERN_LIBRARY.filter(
        (item) => settings.patternMap[item.name].level === 'C',
      ),
    };
  }, [settings.patternMap]);

  const apiFilters = useMemo<MarketScreenFilters>(() => {
    return {
      hour: {},
      day: {},
      month: {},
      pattern: {
        names: selectedPatternNames,
        minScore,
        bullishOnly,
      },
    };
  }, [bullishOnly, minScore, selectedPatternNames]);

  const hasEffectiveFilters =
    selectedPatternNames.length > 0 || typeof minScore === 'number' || bullishOnly;
  const isMarketGateReady =
    !marketEnvironmentRequired || marketDashboardStatus === 'ready';
  const isSearchDisabled =
    !hydrated || !hasEffectiveFilters || !isMarketGateReady || isSubmitting;
  const conditionSummary = useMemo(() => {
    const ratingLabel = minRating === 'ALL' ? '评级不限' : `最低 ${minRating} 级`;
    const executionLabel = onlyEligible ? '仅可执行' : '含观察标的';
    const marketLabel = marketEnvironmentRequired ? '市场门控开启' : '市场门控关闭';

    return `${selectedPatternNames.length} 个吉格 · ${ratingLabel} · ${executionLabel} · ${marketLabel}`;
  }, [marketEnvironmentRequired, minRating, onlyEligible, selectedPatternNames.length]);

  const visibleItems = useMemo(() => {
    if (!result) {
      return [];
    }

    if (pageSize <= 50) {
      return result.items.map((item, index) => ({
        item,
        index,
      }));
    }

    const overscan = 4;
    const visibleCount = Math.ceil(VIEWPORT_HEIGHT / ROW_HEIGHT) + overscan * 2;
    const startIndex = Math.max(0, virtualStart - overscan);
    const endIndex = Math.min(result.items.length, startIndex + visibleCount);

    return result.items.slice(startIndex, endIndex).map((item, index) => ({
      item,
      index: startIndex + index,
    }));
  }, [pageSize, result, virtualStart]);

  useEffect(() => {
    if (!hydrated || filtersHydratedRef.current) {
      return;
    }

    filtersHydratedRef.current = true;
    setSelectedPatternNames(
      QIMEN_PATTERN_LIBRARY.filter((item) => settings.patternMap[item.name].enabled).map(
        (item) => item.name,
      ),
    );
    setMinRating(settings.risk.minRatingDefault);
    setOnlyEligible(settings.risk.onlyEligibleDefault);
    setMarketEnvironmentRequired(settings.risk.marketEnvironmentRequired);
    setExcludeInvalidCorePalaces(settings.risk.excludeInvalidCorePalaces);
    setExcludeTopEvilPatterns(settings.risk.excludeTopEvilPatterns);
  }, [hydrated, settings]);

  useEffect(() => {
    if (!hydrated) {
      return;
    }

    let cancelled = false;

    setMarketDashboardStatus('loading');
    setMarketDashboardError(null);

    async function run() {
      try {
        const currentConfig = marketDashboardRequestRef.current;
        const dashboard: MarketDashboardResponse = await requestMarketDashboard({
          patternConfigOverride: currentConfig.patternConfigOverride,
          riskConfigOverride: currentConfig.riskConfigOverride,
        });

        if (!cancelled) {
          setMarketDashboardState(dashboard);
          setMarketDashboardStatus('ready');
        }
      } catch (nextError) {
        if (!cancelled) {
          setMarketDashboardState(null);
          setMarketDashboardStatus('error');
          setMarketDashboardError(
            toApiError(
              nextError,
              'API_ERROR',
              '市场状态暂时无法读取，请重试或明确选择不使用市场门控。',
            ),
          );
        }
      }
    }

    void run();

    return () => {
      cancelled = true;
    };
  }, [
    hydrated,
    marketDashboardConfigKey,
    marketDashboardRequestVersion,
  ]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }

    const mediaQuery = window.matchMedia(MOBILE_VIEWPORT_QUERY);
    const updateViewport = () => {
      setIsMobileViewport(mediaQuery.matches);
    };

    updateViewport();

    if (typeof mediaQuery.addEventListener === 'function') {
      mediaQuery.addEventListener('change', updateViewport);

      return () => {
        mediaQuery.removeEventListener('change', updateViewport);
      };
    }

    mediaQuery.addListener(updateViewport);

    return () => {
      mediaQuery.removeListener(updateViewport);
    };
  }, []);

  useEffect(() => {
    if (!isFilterModalOpen) {
      return;
    }

    const trigger = filterTriggerRef.current;
    filterCloseButtonRef.current?.focus();

    return () => {
      trigger?.focus({ preventScroll: true });
    };
  }, [isFilterModalOpen]);

  useEffect(() => {
    if (!isPreviewOpen) {
      return;
    }

    const trigger = previewTriggerRef.current;
    previewCloseButtonRef.current?.focus();

    return () => {
      trigger?.focus({ preventScroll: true });
    };
  }, [isPreviewOpen]);

  useEffect(() => {
    if (!isAdvancedDrawerOpen) {
      return;
    }

    const trigger = advancedTriggerRef.current;
    advancedCloseButtonRef.current?.focus();

    return () => {
      trigger?.focus({ preventScroll: true });
    };
  }, [isAdvancedDrawerOpen]);

  useEffect(() => {
    if (!isAnyModalOpen) {
      return;
    }

    const sidebar = document.querySelector<HTMLElement>('[data-testid="workbench-sidebar"]');
    if (!sidebar) {
      return;
    }

    const previousAriaHidden = sidebar.getAttribute('aria-hidden');
    const previouslyInert = sidebar.hasAttribute('inert');
    const enforceIsolation = () => {
      if (sidebar.getAttribute('aria-hidden') !== 'true') {
        sidebar.setAttribute('aria-hidden', 'true');
      }
      if (!sidebar.hasAttribute('inert')) {
        sidebar.setAttribute('inert', '');
      }
    };
    const observer = new MutationObserver(enforceIsolation);

    enforceIsolation();
    observer.observe(sidebar, {
      attributeFilter: ['aria-hidden', 'inert'],
      attributes: true,
    });

    return () => {
      observer.disconnect();
      if (previousAriaHidden === null) {
        sidebar.removeAttribute('aria-hidden');
      } else {
        sidebar.setAttribute('aria-hidden', previousAriaHidden);
      }

      if (!previouslyInert) {
        sidebar.removeAttribute('inert');
      }
    };
  }, [isAnyModalOpen]);

  function handleModalKeyDown(
    event: ReactKeyboardEvent<HTMLElement>,
    onClose: () => void,
  ) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }

    if (event.key !== 'Tab') {
      return;
    }

    const focusableElements = getModalFocusableElements(event.currentTarget);

    if (focusableElements.length === 0) {
      event.preventDefault();
      event.currentTarget.focus();
      return;
    }

    const firstElement = focusableElements[0];
    const lastElement = focusableElements.at(-1) ?? firstElement;
    const activeElement = document.activeElement;

    if (event.shiftKey) {
      if (activeElement === firstElement || !event.currentTarget.contains(activeElement)) {
        event.preventDefault();
        lastElement.focus();
      }
      return;
    }

    if (activeElement === lastElement || !event.currentTarget.contains(activeElement)) {
      event.preventDefault();
      firstElement.focus();
    }
  }

  function updatePatternSetting(
    name: (typeof QIMEN_PATTERN_LIBRARY)[number]['name'],
    patch: Partial<(typeof settings.patternMap)[typeof name]>,
  ) {
    setSettings({
      ...settings,
      patternMap: {
        ...settings.patternMap,
        [name]: {
          ...settings.patternMap[name],
          ...patch,
        },
      },
    });
  }

  function togglePatternName(name: QimenAuspiciousPatternName) {
    setSelectedPatternNames((current) =>
      current.includes(name)
        ? current.filter((item) => item !== name)
        : [...current, name],
    );
  }

  function toggleGroup(level: keyof typeof groupedPatterns) {
    const names = groupedPatterns[level].map((item) => item.name);
    const allSelected = names.every((name) => selectedPatternNames.includes(name));

    setSelectedPatternNames((current) => {
      if (allSelected) {
        return current.filter((name) => !names.includes(name));
      }

      return Array.from(new Set([...current, ...names]));
    });
  }

  const handleSearch = useCallback(async (nextPage: number) => {
    if (!hasEffectiveFilters || !isMarketGateReady) {
      return;
    }

    const requestId = requestSequenceRef.current + 1;
    requestSequenceRef.current = requestId;
    activeRequestRef.current = requestId;
    setIsSubmitting(true);
    setError(null);
    setCancelledMessage(null);

    try {
      const payload = await requestMarketScreen({
        filters: apiFilters,
        marketSignal: marketEnvironmentRequired && marketDashboardState
          ? {
              hasBAboveGE: marketDashboardState.marketSignal.hasBAboveGE,
            }
          : undefined,
        minRating,
        onlyEligible,
        page: nextPage,
        pageSize,
        patternConfigOverride,
        riskConfigOverride: {
          ...riskConfigOverride,
          excludeInvalidCorePalaces,
          excludeTopEvilPatterns,
        },
      });

      if (activeRequestRef.current !== requestId) {
        return;
      }

      setResult(payload);
      setToastMessage(`扫描完成，共命中 ${payload.total} 只标的。`);
      setSelectedRows([]);
    } catch (nextError) {
      if (activeRequestRef.current !== requestId) {
        return;
      }

      setResult(null);
      setError(toApiError(nextError, 'API_ERROR', '筛选失败，请稍后重试。'));
    } finally {
      if (activeRequestRef.current === requestId) {
        activeRequestRef.current = null;
        setIsSubmitting(false);
      }
    }
  }, [
    apiFilters,
    excludeInvalidCorePalaces,
    excludeTopEvilPatterns,
    hasEffectiveFilters,
    isMarketGateReady,
    marketDashboardState,
    marketEnvironmentRequired,
    minRating,
    onlyEligible,
    pageSize,
    patternConfigOverride,
    riskConfigOverride,
    setToastMessage,
  ]);

  const handleCancelSearch = useCallback(() => {
    if (activeRequestRef.current === null) {
      return;
    }

    activeRequestRef.current = null;
    requestSequenceRef.current += 1;
    setIsSubmitting(false);
    setCancelledMessage('本次筛选已取消，迟到结果不会覆盖页面。');
  }, []);

  useEffect(() => {
    if (
      !autostart ||
      !hydrated ||
      autostartStartedRef.current ||
      !hasEffectiveFilters ||
      !isMarketGateReady
    ) {
      return;
    }

    autostartStartedRef.current = true;
    void handleSearch(1);
  }, [
    autostart,
    handleSearch,
    hasEffectiveFilters,
    hydrated,
    isMarketGateReady,
  ]);

  function retryMarketDashboard() {
    setMarketDashboardRequestVersion((current) => current + 1);
  }

  function bypassMarketDashboard() {
    setMarketEnvironmentRequired(false);
    setToastMessage('已明确关闭市场环境门控，本次筛选将仅使用资金、风控和吉格条件。');
  }

  function resetFilters() {
    setSelectedPatternNames(
      QIMEN_PATTERN_LIBRARY.filter((item) => settings.patternMap[item.name].enabled).map(
        (item) => item.name,
      ),
    );
    setMinScore(undefined);
    setMinRating(settings.risk.minRatingDefault);
    setBullishOnly(false);
    setOnlyEligible(settings.risk.onlyEligibleDefault);
    setMarketEnvironmentRequired(settings.risk.marketEnvironmentRequired);
    setExcludeInvalidCorePalaces(settings.risk.excludeInvalidCorePalaces);
    setExcludeTopEvilPatterns(settings.risk.excludeTopEvilPatterns);
    setToastMessage('已重置为当前系统默认筛选条件。');
  }

  function relaxFilters() {
    setMinScore(undefined);
    setMinRating('ALL');
    setBullishOnly(false);
    setOnlyEligible(false);
    setMarketEnvironmentRequired(false);
    setToastMessage('已放宽评级、执行性和市场门控条件，可再次执行筛选。');
  }

  function mapResultToPoolStock(item: MarketScreenResultItem): PoolStock {
    const patternNames = item.patternSummary?.matchedPatternNames ?? [];

    return {
      stockCode: item.stock.code,
      stockName: item.stock.name,
      market: item.stock.market,
      addReason: 'manual',
      addDate: getShanghaiDateString(),
      addSource: patternNames.length > 0
        ? `吉格筛选 / ${patternNames.slice(0, 3).join('、')}`
        : '吉格筛选',
    };
  }

  function addResultRowsToPool(stockCodes: string[]) {
    if (!result || stockCodes.length === 0) {
      return;
    }

    const codeSet = new Set(stockCodes);
    const targetItems = result.items.filter((item) => codeSet.has(item.stock.code));

    if (targetItems.length === 0) {
      return;
    }

    const targetPool = getActivePool() ?? createPool('策略观察池', []);
    const existingCodes = new Set(targetPool.stocks.map((item) => item.stockCode));
    const newItems = targetItems.filter((item) => !existingCodes.has(item.stock.code));

    if (newItems.length === 0) {
      setToastMessage(`所选标的均已在${targetPool.name}中。`);
      return;
    }

    const updatedPool =
      addToPool(targetPool.id, newItems.map(mapResultToPoolStock)) ?? targetPool;
    setSelectedRows((current) => current.filter((code) => !codeSet.has(code)));
    setToastMessage(`已将 ${newItems.length} 只股票加入${updatedPool.name}。`);
  }

  async function handleOpenPreview(state: PreviewState) {
    const requestId = previewRequestSequenceRef.current + 1;
    previewRequestSequenceRef.current = requestId;
    activePreviewRequestRef.current = requestId;
    setPreview(state);
    setPreviewError(null);

    const cachedPayload = previewCacheRef.current[state.stockCode];
    if (cachedPayload) {
      activePreviewRequestRef.current = null;
      setPreviewPayload(cachedPayload);
      setIsPreviewLoading(false);
      return;
    }

    setPreviewPayload(null);
    setIsPreviewLoading(true);

    try {
      const payload = await requestQimenAnalysis({
        stockCode: state.stockCode,
        patternConfigOverride,
      });

      if (activePreviewRequestRef.current !== requestId) {
        return;
      }

      previewCacheRef.current[state.stockCode] = payload;
      setPreviewPayload(payload);
    } catch (nextError) {
      if (activePreviewRequestRef.current !== requestId) {
        return;
      }

      setPreviewPayload(null);
      setPreviewError(toApiError(nextError, 'API_ERROR', '排盘预览失败，请稍后重试。'));
    } finally {
      if (activePreviewRequestRef.current === requestId) {
        activePreviewRequestRef.current = null;
        setIsPreviewLoading(false);
      }
    }
  }

  const previewSelectedPalaceIndex = useMemo(() => {
    const previewPalaces = previewPayload?.qimen.palaces ?? [];

    if (!preview || previewPalaces.length === 0) {
      return null;
    }

    return previewPalaces.find((palace) => palace.position === preview.palacePosition)?.index ?? null;
  }, [preview, previewPayload]);

  function renderMarketGateFeedback(withActions: boolean) {
    if (marketDashboardStatus === 'loading') {
      return (
        <p className="mt-3 text-sm leading-7 text-[var(--text-secondary)]">
          正在读取市场状态，门控确认前不会自动执行筛选。
        </p>
      );
    }

    if (marketDashboardStatus === 'error' && marketDashboardError) {
      if (!marketEnvironmentRequired) {
        return (
          <p className="mt-3 text-sm leading-7 text-[var(--text-secondary)]">
            市场状态读取失败，但市场门控已由你明确关闭，本次筛选不会使用该状态。
          </p>
        );
      }

      if (!withActions) {
        return (
          <p className="mt-3 text-sm leading-7 text-[var(--text-secondary)]">
            市场状态读取失败，请在顶部状态卡中重试或明确关闭门控。
          </p>
        );
      }

      return (
        <div className="mt-3">
          <ErrorNotice
            error={marketDashboardError}
            primaryAction={{
              label: '重试市场状态',
              onClick: retryMarketDashboard,
            }}
            secondaryAction={{
              label: '不使用市场门控继续',
              onClick: bypassMarketDashboard,
            }}
            title="市场状态读取失败"
          />
        </div>
      );
    }

    return (
      <p className="mt-3 text-sm leading-7 text-[var(--text-secondary)]">
        当前状态：{marketDashboardState?.marketSignal.statusLabel ?? '尚未读取'}
      </p>
    );
  }

  const filterPanel = (
    <div
      className={`workbench-card ${isMobileViewport ? '' : 'workbench-sticky-panel'}`}
      data-testid="screen-filter-panel"
    >
      <div className="space-y-6">
        <section>
          <p className="mystic-section-label">第一层</p>
          <h3 className="mt-2 text-xl font-semibold text-[var(--text-primary)]">
            市场环境
          </h3>
          <label className="mt-4 flex items-center gap-2 text-sm text-[var(--text-secondary)]">
            <input
              checked={marketEnvironmentRequired}
              onChange={(event) => setMarketEnvironmentRequired(event.target.checked)}
              type="checkbox"
            />
            仅在市场存在 B 级以上吉气时执行
          </label>
          {renderMarketGateFeedback(!isMobileViewport)}
        </section>

        <section>
          <p className="mystic-section-label">第二层</p>
          <h3 className="mt-2 text-xl font-semibold text-[var(--text-primary)]">
            资金规则
          </h3>
          <div className="mt-4 space-y-4">
            <label className="block">
              <span className="mb-2 block text-sm text-[var(--text-secondary)]">
                最低分
              </span>
              <input
                className="mystic-input"
                inputMode="numeric"
                onChange={(event) =>
                  setMinScore(event.target.value ? Number(event.target.value) : undefined)
                }
                placeholder="例如 20"
                type="number"
                value={minScore ?? ''}
              />
            </label>
            <label className="block">
              <span className="mb-2 block text-sm text-[var(--text-secondary)]">
                最低评级
              </span>
              <select
                className="mystic-select w-full"
                onChange={(event) =>
                  setMinRating(event.target.value as 'ALL' | 'S' | 'A' | 'B' | 'C')
                }
                value={minRating}
              >
                <option value="ALL">不限</option>
                <option value="S">S</option>
                <option value="A">A 及以上</option>
                <option value="B">B 及以上</option>
                <option value="C">C 及以上</option>
              </select>
            </label>
            <label className="flex items-center gap-2 text-sm text-[var(--text-secondary)]">
              <input
                checked={bullishOnly}
                onChange={(event) => setBullishOnly(event.target.checked)}
                type="checkbox"
              />
              仅看多信号
            </label>
          </div>
        </section>

        <section>
          <p className="mystic-section-label">第三层</p>
          <h3 className="mt-2 text-xl font-semibold text-[var(--text-primary)]">
            风控规则
          </h3>
          <div className="mt-4 space-y-4">
            <label className="flex items-center gap-2 text-sm text-[var(--text-secondary)]">
              <input
                checked={onlyEligible}
                onChange={(event) => setOnlyEligible(event.target.checked)}
                type="checkbox"
              />
              仅保留可执行标的
            </label>
            <label className="flex items-center gap-2 text-sm text-[var(--text-secondary)]">
              <input
                checked={excludeInvalidCorePalaces}
                onChange={(event) => setExcludeInvalidCorePalaces(event.target.checked)}
                type="checkbox"
              />
              剔除失效核心宫
            </label>
            <label className="flex items-center gap-2 text-sm text-[var(--text-secondary)]">
              <input
                checked={excludeTopEvilPatterns}
                onChange={(event) => setExcludeTopEvilPatterns(event.target.checked)}
                type="checkbox"
              />
              剔除顶级凶格
            </label>
          </div>
        </section>

        <section>
          <p className="mystic-section-label">第四层</p>
          <h3 className="mt-2 text-xl font-semibold text-[var(--text-primary)]">
            吉格选择器
          </h3>
          <div className="mt-4 space-y-4">
            {(['COMPOSITE', 'A', 'B', 'C'] as const).map((level) => (
              <div key={level}>
                <div className="mb-2 flex items-center justify-between gap-3">
                  <strong className="text-sm text-[var(--text-primary)]">{level} 组</strong>
                  <button
                    className="mystic-chip"
                    onClick={() => toggleGroup(level)}
                    type="button"
                  >
                    全选 / 反选
                  </button>
                </div>
                <div className="space-y-2">
                  {groupedPatterns[level].map((item) => (
                    <label className="workbench-pattern-checkbox" key={item.name}>
                      <span className="flex items-center gap-2">
                        <input
                          checked={selectedPatternNames.includes(item.name)}
                          onChange={() => togglePatternName(item.name)}
                          type="checkbox"
                        />
                        <span>{item.name}</span>
                      </span>
                      <span className="text-[var(--text-muted)]">
                        [{settings.patternMap[item.name].weight}]
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>
          {!hasEffectiveFilters ? (
            <p className="mt-3 text-sm text-[#f3dfb1]" role="status">
              至少选择一个吉格，或填写最低分/启用看多条件后才能筛选。
            </p>
          ) : null}
        </section>
      </div>
    </div>
  );

  const feedbackSection = (
    <section className="workbench-card" data-testid="screen-feedback-panel">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="mystic-section-label">扫描反馈</p>
          <p className="mt-2 text-sm text-[var(--text-secondary)]">
            这里会显示预计等待时间、已等待时长和异常状态，帮助用户判断这次全量筛选还要多久。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <span className="mystic-chip">预计 6-12 秒</span>
          <label className="text-sm text-[var(--text-secondary)]">
            每页
            {' '}
            <select
              className="mystic-select ml-2"
              onChange={(event) => setPageSize(Number(event.target.value))}
              value={pageSize}
            >
              <option value={50}>50</option>
              <option value={100}>100</option>
              <option value={200}>200</option>
            </select>
          </label>
        </div>
      </div>

      {isSubmitting ? (
        <EstimatedProgressNotice
          cancelLabel="取消本次筛选"
          className="mt-4"
          description="正在执行四层滤网全量筛选，结果会在服务端完成本页计算后一次性返回。"
          expectedDurationMs={9000}
          expectedRangeLabel="6-12 秒"
          onCancel={handleCancelSearch}
          testId="screen-progress"
          title="全市场筛选进行中"
        />
      ) : null}

      {!isSubmitting && !result && !error ? (
        <p className="mt-4 text-sm text-[var(--text-secondary)]">
          点击“执行筛选”后，这里会显示预计进度和等待时长。
        </p>
      ) : null}

      {error ? (
        <div className="mt-4">
          <ErrorNotice
            error={error}
            primaryAction={{
              disabled: isSearchDisabled,
              label: '重试筛选',
              onClick: () => void handleSearch(1),
            }}
            title="筛选异常"
          />
        </div>
      ) : null}

      {cancelledMessage ? (
        <p className="mt-4 text-sm text-[var(--text-secondary)]" role="status">
          {cancelledMessage}
        </p>
      ) : null}
    </section>
  );

  const resultsSection = result ? (
    <>
      <section className="workbench-card" data-testid={isMobileViewport ? 'screen-result-mobile-list' : 'screen-result-table'}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="mystic-section-label">结果区</p>
            <h3 className="mt-2 text-2xl font-semibold text-[var(--text-primary)]">
              共筛得 {result.total} 只标的
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {result.items.length > 0 ? (
              <button
                className="mystic-button-secondary"
                disabled={selectedRows.length === 0}
                onClick={() => addResultRowsToPool(selectedRows)}
                type="button"
              >
                加入当前股票池（{selectedRows.length}）
              </button>
            ) : null}
            <div className="mystic-chip">
              第 {result.page} / {Math.max(1, Math.ceil(result.total / result.pageSize))} 页
            </div>
          </div>
        </div>

        <p className="mt-3 text-sm text-[var(--text-secondary)]">
          当前条件：{conditionSummary}
        </p>

        {result.meta?.notice ? (
          <div className="mt-4 rounded-2xl border border-[rgba(216,179,90,0.35)] bg-[rgba(216,179,90,0.12)] p-4 text-sm text-[var(--text-primary)]">
            {result.meta.notice}
          </div>
        ) : null}

        {result.items.length === 0 ? (
          <div className="mt-5 rounded-[1.25rem] border border-[var(--border-soft)] bg-[var(--surface-overlay)] px-4 py-5">
            <h4 className="text-xl font-semibold text-[var(--text-primary)]">
              当前条件未筛到标的
            </h4>
            <p className="mt-2 text-sm leading-7 text-[var(--text-secondary)]">
              已完成本次查询。可以放宽评级和执行性约束、恢复系统默认条件，或按原条件重试。
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <button className="mystic-button-secondary" onClick={relaxFilters} type="button">
                放宽条件
              </button>
              <button className="mystic-chip" onClick={resetFilters} type="button">
                重置为默认条件
              </button>
              <button
                className="mystic-chip"
                disabled={isSearchDisabled}
                onClick={() => void handleSearch(1)}
                type="button"
              >
                重试当前条件
              </button>
            </div>
          </div>
        ) : isMobileViewport ? (
          <div className="mt-5 space-y-3">
            {result.items.map((item, index) => {
              const primaryMatch = item.patternSummary?.matches[0];
              const corePatternLabel =
                item.patternSummary?.corePatternsLabel?.trim() || primaryMatch?.name || '';

              return (
                <article
                  className="rounded-[1.25rem] border border-[var(--border-soft)] bg-[var(--surface-overlay)] px-4 py-4"
                  key={item.stock.code}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm text-[var(--text-muted)]">#{index + 1}</p>
                      <p className="text-lg font-semibold text-[var(--text-primary)]">
                        {item.stock.name}
                      </p>
                      <p className="mt-1 text-sm text-[var(--text-secondary)]">
                        {item.stock.code} · {getMarketLabel(item.stock.market)}
                        {item.stock.sector ? ` · ${item.stock.sector}` : ''}
                      </p>
                      <p className="mt-1 text-sm text-[var(--text-secondary)]">
                        上市日期 {item.stock.listingDate}
                      </p>
                    </div>
                    <input
                      aria-label={`选择 ${item.stock.code}`}
                      checked={selectedRows.includes(item.stock.code)}
                      onChange={(event) =>
                        setSelectedRows((current) =>
                          event.target.checked
                            ? Array.from(new Set([...current, item.stock.code]))
                            : current.filter((code) => code !== item.stock.code),
                        )
                      }
                      type="checkbox"
                    />
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <span className="mystic-chip">
                      {item.patternSummary?.rating ?? 'C'}级 · {item.patternSummary?.totalScore ?? 0} 分
                    </span>
                    <span className="mystic-chip">
                      规则方向 {item.patternSummary?.predictedDirection ?? '观望'}
                    </span>
                    {item.patternSummary?.matchedPatternNames.slice(0, 2).map((name) => (
                      <span className="mystic-chip" key={`${item.stock.code}-${name}`}>
                        {name}
                      </span>
                    ))}
                  </div>
                  <p className="mt-3 text-sm leading-6 text-[var(--text-secondary)]">
                    {item.patternSummary?.summary ?? '当前暂无吉格摘要。'}
                  </p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    {corePatternLabel ? (
                      <button
                        className="workbench-link-button"
                        onClick={(event) => {
                          previewTriggerRef.current = event.currentTarget;
                          void handleOpenPreview({
                            stockCode: item.stock.code,
                            patternName: corePatternLabel,
                            palacePosition: primaryMatch?.palaceId,
                          });
                        }}
                        title={
                          primaryMatch?.meaning ?? item.patternSummary?.summary ?? '当前暂无说明'
                        }
                        type="button"
                      >
                        {corePatternLabel}
                      </button>
                    ) : (
                      <span className="text-sm text-[var(--text-muted)]">未识别核心吉格</span>
                    )}
                    <Link
                      className="mystic-button-secondary"
                      href={buildDiagnosisPath(item.stock.code, pathname)}
                      target="_blank"
                    >
                      深度诊断
                    </Link>
                    <button
                      aria-label={`加入股票池 ${item.stock.code}`}
                      className="mystic-chip"
                      onClick={() => addResultRowsToPool([item.stock.code])}
                      type="button"
                    >
                      加入股票池
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div aria-label="筛选结果" className="workbench-table mt-5" role="table">
            <div className="workbench-table-header" role="rowgroup">
              <div className="workbench-table-row is-header" role="row">
                <div role="columnheader">选择</div>
                <div role="columnheader">代码 / 名称</div>
                <div role="columnheader">吉格总分</div>
                <div role="columnheader">评级</div>
                <div role="columnheader">核心吉格</div>
                <div role="columnheader">操作</div>
              </div>
            </div>
            <div
              className="workbench-table-body"
              onScroll={(event) => {
                if (pageSize <= 50) {
                  return;
                }

                setVirtualStart(
                  Math.floor(event.currentTarget.scrollTop / ROW_HEIGHT),
                );
              }}
              role="rowgroup"
              style={{
                height: pageSize > 50 ? VIEWPORT_HEIGHT : 'auto',
              }}
            >
              <div
                style={{
                  height:
                    pageSize > 50 ? result.items.length * ROW_HEIGHT : 'auto',
                  position: 'relative',
                }}
              >
                {visibleItems.map(({ item, index }) => {
                  const primaryMatch = item.patternSummary?.matches[0];
                  const corePatternLabel =
                    item.patternSummary?.corePatternsLabel?.trim() || primaryMatch?.name || '';

                  return (
                    <div
                      className="workbench-table-row"
                      key={item.stock.code}
                      role="row"
                      style={{
                        background:
                          settings.visual.ratingColors[item.patternSummary?.rating ?? 'C'],
                        position: pageSize > 50 ? 'absolute' : 'relative',
                        top: pageSize > 50 ? index * ROW_HEIGHT : 'auto',
                        left: 0,
                        right: 0,
                        minHeight: ROW_HEIGHT - 8,
                      }}
                    >
                      <div role="cell">
                        <input
                          aria-label={`选择 ${item.stock.code}`}
                          checked={selectedRows.includes(item.stock.code)}
                          onChange={(event) =>
                            setSelectedRows((current) =>
                              event.target.checked
                                ? Array.from(new Set([...current, item.stock.code]))
                                : current.filter((code) => code !== item.stock.code),
                            )
                          }
                          type="checkbox"
                        />
                      </div>
                      <div role="cell">
                        <p className="font-semibold text-[var(--text-primary)]">
                          {item.stock.code} / {item.stock.name}
                        </p>
                        <p className="mt-1 text-sm text-[var(--text-secondary)]">
                          {item.stock.sector || item.stock.market}
                        </p>
                      </div>
                      <div className="font-semibold text-[var(--text-primary)]" role="cell">
                        {item.patternSummary?.totalScore ?? 0}
                      </div>
                      <div role="cell">
                        <span className="mystic-chip">{item.patternSummary?.rating ?? 'C'}</span>
                      </div>
                      <div role="cell">
                        {corePatternLabel ? (
                          <button
                            className="workbench-link-button"
                            onClick={(event) => {
                              previewTriggerRef.current = event.currentTarget;
                              void handleOpenPreview({
                                stockCode: item.stock.code,
                                patternName: corePatternLabel,
                                palacePosition: primaryMatch?.palaceId,
                              });
                            }}
                            title={
                              primaryMatch?.meaning ?? item.patternSummary?.summary ?? '当前暂无说明'
                            }
                            type="button"
                          >
                            {corePatternLabel}
                          </button>
                        ) : (
                          <span className="text-sm text-[var(--text-muted)]">
                            未识别核心吉格
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-2" role="cell">
                        <Link
                          className="mystic-button-secondary"
                          href={buildDiagnosisPath(item.stock.code, pathname)}
                          target="_blank"
                        >
                          深度诊断
                        </Link>
                        <button
                          aria-label={`加入股票池 ${item.stock.code}`}
                          className="mystic-chip"
                          onClick={() => addResultRowsToPool([item.stock.code])}
                          type="button"
                        >
                          加入股票池
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {result.items.length > 0 ? (
          <div className="mt-5 flex items-center justify-between gap-3">
            <button
              className="mystic-chip"
              disabled={result.page <= 1 || isSubmitting}
              onClick={() => void handleSearch(result.page - 1)}
              type="button"
            >
              上一页
            </button>
            <button
              className="mystic-chip"
              disabled={
                result.page >= Math.max(1, Math.ceil(result.total / result.pageSize)) ||
                isSubmitting
              }
              onClick={() => void handleSearch(result.page + 1)}
              type="button"
            >
              下一页
            </button>
          </div>
        ) : null}
      </section>
    </>
  ) : null;

  const reportSection = result && result.items.length > 0 ? (
    <details className="workbench-card">
      <summary className="workbench-details-summary">策略验证</summary>
      <div className="mt-5">
        <MarketReportPanel
          filters={apiFilters}
          items={result.items}
          page={result.page}
          pageSize={result.pageSize}
          patternConfigOverride={patternConfigOverride}
          riskConfigOverride={{
            ...riskConfigOverride,
            excludeInvalidCorePalaces,
            excludeTopEvilPatterns,
          }}
          total={result.total}
        />
      </div>
    </details>
  ) : null;

  return (
    <section className="workbench-page">
      <div
        aria-hidden={isAnyModalOpen ? true : undefined}
        className="contents"
        data-testid="screen-page-background"
        inert={isAnyModalOpen ? true : undefined}
      >
        <header className="workbench-page-header">
        <div>
          <p className="mystic-section-label">吉格筛选</p>
          <h2>四层滤网控制台</h2>
          <p>先判断市场环境，再叠加资金和风控规则，最后用吉格等级与权重控制筛选结果的质量和可执行性。</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            className="mystic-button-secondary"
            onClick={() => setIsAdvancedDrawerOpen(true)}
            ref={advancedTriggerRef}
            type="button"
          >
            高级权重设置
          </button>
          {!isMobileViewport ? (
            <button
              className="mystic-button-primary"
              data-hotkey-primary="true"
              disabled={isSearchDisabled}
              onClick={() => void handleSearch(1)}
              type="button"
            >
              {isSubmitting ? '扫描中...' : '执行筛选'}
            </button>
          ) : null}
        </div>
      </header>

      {isMobileViewport ? (
        <div className="mt-6 space-y-6">
          <section className="workbench-card" data-testid="screen-mobile-filter-summary">
            <p className="mystic-section-label">当前筛选条件</p>
            <h3 className="mt-2 text-xl font-semibold text-[var(--text-primary)]">
              {conditionSummary}
            </h3>
            {renderMarketGateFeedback(true)}
            {!hasEffectiveFilters ? (
              <p className="mt-3 text-sm text-[#f3dfb1]" role="status">
                至少选择一个吉格，或填写最低分/启用看多条件后才能筛选。
              </p>
            ) : null}
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                className="mystic-button-secondary"
                onClick={() => setIsFilterDrawerOpen(true)}
                ref={filterTriggerRef}
                type="button"
              >
                调整筛选条件
              </button>
              <button
                className="mystic-button-primary"
                data-hotkey-primary="true"
                disabled={isSearchDisabled}
                onClick={() => void handleSearch(1)}
                type="button"
              >
                {isSubmitting ? '扫描中...' : '执行筛选'}
              </button>
            </div>
          </section>
          {feedbackSection}
          {resultsSection}
          {reportSection}
        </div>
      ) : (
        <div className="mt-6 grid gap-6 xl:grid-cols-[340px_minmax(0,1fr)]">
          {filterPanel}
          <div className="space-y-6">
            {feedbackSection}
            {resultsSection}
            {reportSection}
          </div>
        </div>
        )}

        {toastMessage ? (
          <div className="workbench-toast" role="status">
            {toastMessage}
          </div>
        ) : null}
      </div>

      {isFilterModalOpen ? (
        <div className="workbench-overlay workbench-side-overlay">
          <aside
            aria-label="调整筛选条件"
            aria-modal="true"
            className="workbench-drawer"
            onKeyDown={(event) => handleModalKeyDown(event, closeFilterDrawer)}
            ref={filterDialogRef}
            role="dialog"
            tabIndex={-1}
          >
            <div className="mb-5 flex items-start justify-between gap-4">
              <div>
                <p className="mystic-section-label">筛选条件</p>
                <h3 className="mt-2 text-2xl font-semibold text-[var(--text-primary)]">
                  调整四层滤网
                </h3>
              </div>
              <button
                className="mystic-chip"
                data-hotkey-dismiss="true"
                onClick={closeFilterDrawer}
                ref={filterCloseButtonRef}
                type="button"
              >
                完成
              </button>
            </div>
            {filterPanel}
          </aside>
        </div>
      ) : null}

      {preview ? (
        <div className="workbench-overlay workbench-side-overlay">
          <aside
            aria-label="排盘预览"
            aria-modal="true"
            className="workbench-drawer"
            onKeyDown={(event) => handleModalKeyDown(event, closePreview)}
            ref={previewDialogRef}
            role="dialog"
            tabIndex={-1}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="mystic-section-label">看图筛选</p>
                <h3 className="mt-2 text-2xl font-semibold text-[var(--text-primary)]">
                  {preview.patternName}
                </h3>
                <p className="mt-1 text-sm text-[var(--text-secondary)]">
                  股票代码 {preview.stockCode}
                </p>
              </div>
              <button
                className="mystic-chip"
                data-hotkey-dismiss="true"
                onClick={closePreview}
                ref={previewCloseButtonRef}
                type="button"
              >
                关闭
              </button>
            </div>

            {previewError ? (
              <div className="mt-5">
                <ErrorNotice
                  error={previewError}
                  primaryAction={{
                    label: '重试排盘预览',
                    onClick: () => void handleOpenPreview(preview),
                  }}
                  title="排盘预览失败"
                />
              </div>
            ) : null}

            {isPreviewLoading ? (
              <EstimatedProgressNotice
                cancelLabel="取消排盘预览"
                className="mt-5"
                description="正在生成该股的奇门盘与宫位注释，预览会在分析完成后自动展开。"
                expectedDurationMs={2500}
                expectedRangeLabel="1-3 秒"
                onCancel={closePreview}
                testId="screen-preview-progress"
                title="奇门盘预览加载中"
              />
            ) : null}

            {previewPayload ? (
              <div className="mt-5 space-y-5">
                <MobilePalaceExplorer
                  className="sm:hidden"
                  detailCardTestId="screen-preview-mobile-detail-card"
                  detailStatus={isPreviewLoading ? 'loading' : 'ready'}
                  detailTestId="screen-preview-mobile-detail"
                  getAnnotation={(palace) =>
                    previewPayload.patternAnalysis.palaceAnnotations.find(
                      (item) => item.palacePosition === palace.position,
                    )
                  }
                  layoutTestId="screen-preview-mobile-layout"
                  onOverviewPointerLeave={() => {}}
                  onOverviewPointerUp={() => {}}
                  onSelectPalace={(palaceIndex) => {
                    const selectedPalace = previewPayload.qimen.palaces.find(
                      (palace) => palace.index === palaceIndex,
                    );

                    if (!selectedPalace) {
                      return;
                    }

                    setPreview((current) =>
                      current
                        ? {
                            ...current,
                            palacePosition: selectedPalace.position,
                          }
                        : current,
                    );
                  }}
                  overviewTestId="screen-preview-mobile-overview"
                  palaceTestId="screen-preview-mobile-palace"
                  palaces={previewPayload.qimen.palaces}
                  selectedFilterPositions={
                    preview.palacePosition ? [preview.palacePosition] : []
                  }
                  selectedPalaceIndex={previewSelectedPalaceIndex}
                  selectionMode={false}
                  status={isPreviewLoading ? 'loading' : 'ready'}
                />
                <div className="hidden sm:block">
                  <div className="grid gap-3 [grid-template-columns:repeat(3,minmax(0,1fr))] [grid-template-rows:repeat(3,minmax(10rem,auto))]">
                    {previewPayload.qimen.palaces.map((palace) => (
                      <PalaceCard
                        annotation={previewPayload.patternAnalysis.palaceAnnotations.find(
                          (item) => item.palacePosition === palace.position,
                        )}
                        detailMode="compact"
                        isFilterSelected={preview.palacePosition === palace.position}
                        isSelected={preview.palacePosition === palace.position}
                        key={`${palace.index}-${palace.position}`}
                        onPatternClick={() => {}}
                        onSelect={() => {}}
                        onSelectionDragStart={() => {}}
                        onSelectionEnter={() => {}}
                        onSelectionToggle={() => {}}
                        palace={palace}
                        selectionMode={false}
                        status="ready"
                      />
                    ))}
                  </div>
                </div>
                <p className="text-sm leading-7 text-[var(--text-secondary)]">
                  当前高亮宫位会与点击的核心吉格保持同步，方便从结果列表直接回看该股的原始盘面定位。
                </p>
              </div>
            ) : null}
          </aside>
        </div>
      ) : null}

      {isAdvancedDrawerOpen ? (
        <div className="workbench-overlay workbench-side-overlay">
          <aside
            aria-label="高级权重设置"
            aria-modal="true"
            className="workbench-drawer"
            onKeyDown={(event) => handleModalKeyDown(event, closeAdvancedDrawer)}
            ref={advancedDialogRef}
            role="dialog"
            tabIndex={-1}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="mystic-section-label">高级权重设置</p>
                <h3 className="mt-2 text-2xl font-semibold text-[var(--text-primary)]">
                  权重与等级覆盖
                </h3>
              </div>
              <button
                className="mystic-chip"
                data-hotkey-dismiss="true"
                onClick={closeAdvancedDrawer}
                ref={advancedCloseButtonRef}
                type="button"
              >
                关闭
              </button>
            </div>
            <div className="mt-5 overflow-x-auto">
              {isMobileViewport ? (
                <div className="space-y-4" data-testid="screen-advanced-mobile-list">
                  {QIMEN_PATTERN_LIBRARY.map((item) => (
                    <article
                      className="rounded-[1.25rem] border border-[var(--border-soft)] bg-[var(--surface-overlay)] px-4 py-4"
                      key={item.name}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="mystic-section-label">{item.name}</p>
                          <p className="mt-2 text-base leading-6 text-[var(--text-secondary)]">
                            {item.meaning}
                          </p>
                        </div>
                        <label className="flex items-center gap-2 text-sm text-[var(--text-secondary)]">
                          <input
                            checked={settings.patternMap[item.name].enabled}
                            onChange={(event) =>
                              updatePatternSetting(item.name, {
                                enabled: event.target.checked,
                              })
                            }
                            type="checkbox"
                          />
                          启用
                        </label>
                      </div>

                      <div className="mt-4 grid gap-3">
                        <label className="block">
                          <span className="mb-2 block text-sm text-[var(--text-secondary)]">
                            权重
                          </span>
                          <input
                            className="mystic-input workbench-mini-input"
                            inputMode="numeric"
                            onChange={(event) =>
                              updatePatternSetting(item.name, {
                                weight: Number(event.target.value) || 0,
                              })
                            }
                            type="number"
                            value={settings.patternMap[item.name].weight}
                          />
                        </label>
                        <label className="block">
                          <span className="mb-2 block text-sm text-[var(--text-secondary)]">
                            等级
                          </span>
                          <select
                            className="mystic-select w-full"
                            onChange={(event) =>
                              updatePatternSetting(item.name, {
                                level: event.target.value as
                                  | 'COMPOSITE'
                                  | 'A'
                                  | 'B'
                                  | 'C',
                              })
                            }
                            value={settings.patternMap[item.name].level}
                          >
                            <option value="COMPOSITE">COMPOSITE</option>
                            <option value="A">A</option>
                            <option value="B">B</option>
                            <option value="C">C</option>
                          </select>
                        </label>
                      </div>
                    </article>
                  ))}
                </div>
              ) : (
                <table className="workbench-settings-table">
                  <thead>
                    <tr>
                      <th>启用</th>
                      <th>吉格</th>
                      <th>权重</th>
                      <th>等级</th>
                    </tr>
                  </thead>
                  <tbody>
                    {QIMEN_PATTERN_LIBRARY.map((item) => (
                      <tr key={item.name}>
                        <td>
                          <input
                            checked={settings.patternMap[item.name].enabled}
                            onChange={(event) =>
                              updatePatternSetting(item.name, {
                                enabled: event.target.checked,
                              })
                            }
                            type="checkbox"
                          />
                        </td>
                        <td>{item.name}</td>
                        <td>
                          <input
                            className="mystic-input workbench-mini-input"
                            inputMode="numeric"
                            onChange={(event) =>
                              updatePatternSetting(item.name, {
                                weight: Number(event.target.value) || 0,
                              })
                            }
                            type="number"
                            value={settings.patternMap[item.name].weight}
                          />
                        </td>
                        <td>
                          <select
                            className="mystic-select"
                            onChange={(event) =>
                              updatePatternSetting(item.name, {
                                level: event.target.value as
                                  | 'COMPOSITE'
                                  | 'A'
                                  | 'B'
                                  | 'C',
                              })
                            }
                            value={settings.patternMap[item.name].level}
                          >
                            <option value="COMPOSITE">COMPOSITE</option>
                            <option value="A">A</option>
                            <option value="B">B</option>
                            <option value="C">C</option>
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            <div className="mt-4">
              <Link className="mystic-chip" href="/settings">
                前往系统设置查看完整配置
              </Link>
            </div>
          </aside>
        </div>
      ) : null}

    </section>
  );
}
