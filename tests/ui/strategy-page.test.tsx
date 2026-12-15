import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { StrategyPageClient } from '@/components/StrategyPageClient';
import {
  requestDragonHeadCandidates,
  requestDragonHeadMonitor,
  requestDragonHeadV2Snapshot,
  requestTdxScan,
} from '@/lib/client-api';
import {
  getDemoDragonHeadCandidatesResponse,
  getDemoDragonHeadMonitorResponse,
  getDemoDragonHeadV2Snapshot,
  getDemoTdxScanResponse,
} from '@/lib/demo-fixtures';
import { getActivePool } from '@/lib/services/stock-pool';
import { renderInWorkbench } from '@/tests/ui/render-workbench';

const mockPathname = jest.fn(() => '/strategy');
const mockPush = jest.fn();

jest.mock('next/navigation', () => ({
  usePathname: () => mockPathname(),
  useRouter: () => ({
    push: mockPush,
  }),
}));

jest.mock('@/lib/client-api', () => ({
  requestDragonHeadSnapshot: async (payload: Parameters<typeof requestDragonHeadMonitor>[0]) => ({
    monitor: await mockedRequestDragonHeadMonitor(payload),
    candidates: await mockedRequestDragonHeadCandidates(payload),
  }),
  requestDragonHeadV2Snapshot: jest.fn(),
  requestDragonHeadCandidates: jest.fn(),
  requestDragonHeadMonitor: jest.fn(),
  requestTdxScan: jest.fn(),
}));

jest.mock('@/lib/utils/date', () => {
  const actual = jest.requireActual('@/lib/utils/date');

  return {
    ...actual,
    getShanghaiDateString: jest.fn(() => '2026-03-21'),
  };
});

const mockedRequestTdxScan = jest.mocked(requestTdxScan);
const mockedRequestDragonHeadMonitor = jest.mocked(requestDragonHeadMonitor);
const mockedRequestDragonHeadCandidates = jest.mocked(requestDragonHeadCandidates);
const mockedRequestDragonHeadV2Snapshot = jest.mocked(requestDragonHeadV2Snapshot);

function setViewportWidth(width: number) {
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    value: width,
    writable: true,
  });
  window.dispatchEvent(new Event('resize'));
}

function createDeferredPromise<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((nextResolve, nextReject) => {
    resolve = nextResolve;
    reject = nextReject;
  });

  return { promise, resolve, reject };
}

function createTdxResponse(
  page: number,
  options?: { requireRecentLimitUp30d?: boolean; pageSize?: number },
) {
  const response = getDemoTdxScanResponse(
    options?.requireRecentLimitUp30d !== undefined
      ? {
          signalType: 'both',
          requireRecentLimitUp30d: options.requireRecentLimitUp30d,
          page: 1,
          pageSize: 50,
        }
      : undefined,
  );

  return {
    ...response,
    page,
    pageSize: options?.pageSize ?? response.pageSize,
    items: page === 1 ? response.items : [...response.items].reverse(),
  };
}

describe('StrategyPageClient', () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockPathname.mockReturnValue('/strategy');
    mockPush.mockReset();
    mockedRequestTdxScan.mockReset();
    mockedRequestDragonHeadMonitor.mockReset();
    mockedRequestDragonHeadCandidates.mockReset();
    mockedRequestDragonHeadV2Snapshot.mockReset();
    setViewportWidth(1024);
    mockedRequestDragonHeadV2Snapshot.mockImplementation(async (options) =>
      getDemoDragonHeadV2Snapshot(options?.mode ?? 'auto'),
    );
    mockedRequestTdxScan.mockImplementation(async (payload) =>
      createTdxResponse(payload.page ?? 1, {
        requireRecentLimitUp30d: payload.requireRecentLimitUp30d,
        pageSize: payload.pageSize,
      }),
    );
    mockedRequestDragonHeadMonitor.mockImplementation(async (payload) =>
      getDemoDragonHeadMonitorResponse(payload.mode),
    );
    mockedRequestDragonHeadCandidates.mockImplementation(async (payload) =>
      getDemoDragonHeadCandidatesResponse(payload.mode),
    );
  });

  it('switches between dragon-head and TDX tabs without rendering a limit-up tab', async () => {
    const user = userEvent.setup();

    renderInWorkbench(<StrategyPageClient demoMode />);

    expect(screen.getAllByRole('tab')).toHaveLength(2);
    expect(screen.queryByRole('tab', { name: /涨停板筛选/ })).not.toBeInTheDocument();
    expect(screen.queryByTestId('limit-up-panel')).not.toBeInTheDocument();

    expect(screen.getByRole('tab', { name: /龙头博弈/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByTestId('dragon-head-panel')).toBeInTheDocument();
    expect(document.getElementById('dragonHead-panel')).toBeVisible();
    expect(document.getElementById('tdx-panel')).not.toBeVisible();

    await user.click(screen.getByRole('tab', { name: /通达信美柱美阳阳/ }));

    expect(screen.getByRole('tab', { name: /通达信美柱美阳阳/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByTestId('tdx-scan-panel')).toBeInTheDocument();
    expect(document.getElementById('dragonHead-panel')).not.toBeVisible();
    expect(document.getElementById('tdx-panel')).toBeVisible();
  });

  it('opens the executable TDX workflow by default, remembers the last tab, and falls back from legacy limitUp storage', async () => {
    const user = userEvent.setup();
    window.localStorage.setItem('qimen-strategy-active-tab', 'limitUp');

    const firstRender = renderInWorkbench(<StrategyPageClient />);

    expect(screen.getByRole('tab', { name: /通达信美柱美阳阳/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByTestId('strategy-page')).toHaveTextContent('数据按需加载');
    expect(screen.getByTestId('strategy-page')).toHaveTextContent('两种策略');
    expect(screen.getByTestId('strategy-page')).not.toHaveTextContent('Live API 已就绪');

    await user.click(screen.getByRole('tab', { name: /龙头博弈/ }));
    firstRender.unmount();

    renderInWorkbench(<StrategyPageClient />);

    expect(await screen.findByRole('tab', { name: /龙头博弈/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  it('supports arrow-key navigation across strategy tabs', async () => {
    const user = userEvent.setup();

    renderInWorkbench(<StrategyPageClient demoMode />);

    const dragonTab = screen.getByRole('tab', { name: /龙头博弈/ });
    dragonTab.focus();
    await user.keyboard('{ArrowRight}');

    expect(screen.getByRole('tab', { name: /通达信美柱美阳阳/ })).toHaveFocus();
    expect(screen.getByRole('tab', { name: /通达信美柱美阳阳/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  it('loads degraded dragon-head data as observation-only and blocks pool actions', async () => {
    const user = userEvent.setup();

    renderInWorkbench(<StrategyPageClient demoMode mockMode="mock_degraded" />);

    await user.click(screen.getByRole('button', { name: '加载龙头候选' }));

    expect(await screen.findByTestId('dragon-head-monitor-card')).toHaveTextContent('切换指令');
    expect(screen.getByTestId('dragon-head-source-status')).toHaveTextContent('盘中行情');
    expect(screen.getByTestId('dragon-head-source-status')).toHaveTextContent('代理/降级');
    expect(screen.getByTestId('dragon-head-source-status')).toHaveTextContent('盘口封单');
    expect(screen.getByTestId('dragon-head-source-status')).toHaveTextContent('不可用');
    expect(screen.getByTestId('dragon-head-candidates-table')).toHaveTextContent('长安汽车');
    expect(screen.getByTestId('dragon-head-candidates-table')).toHaveTextContent('严重缺失');
    expect(screen.getByTestId('dragon-head-candidates-table')).toHaveTextContent(
      '3 项关键因子不可用，需先人工复核',
    );
    expect(mockedRequestDragonHeadMonitor).toHaveBeenCalledWith(
      expect.objectContaining({ mode: 'mock_degraded' }),
    );

    expect(screen.getByTestId('dragon-head-monitor-card')).toHaveTextContent(
      '关键数据不足，仅供观察',
    );
    expect(
      within(screen.getByTestId('dragon-head-candidates-table')).getAllByRole('button', {
        name: '加入股票池',
      })[0],
    ).toBeDisabled();
    expect(
      (getActivePool()?.stocks ?? []).some((stock) => stock.stockCode === '000625'),
    ).toBe(false);
  });

  it('shows disabled pool reasons when dragon-head circuit breaker is active', async () => {
    const user = userEvent.setup();

    renderInWorkbench(<StrategyPageClient demoMode mockMode="mock_breaker" />);

    await user.click(screen.getByRole('button', { name: '加载龙头候选' }));

    expect(await screen.findByTestId('dragon-head-monitor-card')).toHaveTextContent('熔断已触发');
    expect(screen.getByTestId('dragon-head-candidates-table')).toHaveTextContent(
      '熔断生效，暂停 AI 入池建议',
    );
    expect(
      within(screen.getByTestId('dragon-head-candidates-table')).getAllByRole('button', {
        name: '加入股票池',
      })[0],
    ).toBeDisabled();
  });

  it('renders unavailable decision metrics and keeps observation candidates non-executable', async () => {
    const user = userEvent.setup();
    const baseMonitor = getDemoDragonHeadMonitorResponse('mock_degraded');
    const baseCandidates = getDemoDragonHeadCandidatesResponse('mock_degraded');
    const decisionMetricStatus = [
      {
        key: 'maxBoardHeight' as const,
        label: '市场最高连板高度',
        value: null,
        available: false,
        source: 'limit_up_30d_activity_only',
        degradedReason: '近 30 日累计涨停次数不等于连续板高度。',
      },
    ];

    mockedRequestDragonHeadMonitor.mockResolvedValueOnce({
      ...baseMonitor,
      aiAdviceEnabled: false,
      summary: '关键决策数据不足，候选仅供观察。',
      trendSwitch: {
        ...baseMonitor.trendSwitch,
        instruction: 'UNAVAILABLE',
        newThemeFirstBoardCount: null,
        oldLeaderWeakDays: null,
        topBoardStrength: null,
        themeTurnoverGrowthPct: null,
        evaluable: false,
        missingMetrics: ['newThemeFirstBoardCount', 'oldLeaderWeakDays'],
      },
      circuitBreaker: {
        triggered: false,
        reasons: [],
        evaluable: false,
        missingMetrics: [
          'limitDownCount',
          'yesterdayLimitUpAvgReturn',
          'maxBoardHeight',
        ],
        metrics: {
          limitDownCount: null,
          yesterdayLimitUpAvgReturn: null,
          maxBoardHeight: null,
        },
      },
      newTheme: {
        ...baseMonitor.newTheme,
        firstBoardCount: null,
      },
      oldTheme: {
        ...baseMonitor.oldTheme,
        weakDays: null,
      },
      topBoard: {
        label: '连续板数据不可用',
        strength: null,
      },
      decisionMetricStatus,
    });
    mockedRequestDragonHeadCandidates.mockResolvedValueOnce({
      ...baseCandidates,
      aiAdviceEnabled: false,
      decisionMetricStatus,
      items: baseCandidates.items.map((item) => ({
        ...item,
        canAddToPool: false,
        isTopBoard: false,
        reviewFlags: [...item.reviewFlags, '关键决策数据不足，仅供观察'],
      })),
    });

    renderInWorkbench(<StrategyPageClient />);
    await user.click(screen.getByRole('tab', { name: /龙头博弈/ }));
    expect(await screen.findByTestId('dragon-head-native-v2')).toBeInTheDocument();
    await user.click(screen.getByTestId('dragon-head-view-legacy'));
    await user.click(screen.getByRole('button', { name: '加载龙头候选' }));

    expect(await screen.findByTestId('dragon-head-monitor-card')).toHaveTextContent(
      '关键数据不足，仅供观察',
    );
    expect(screen.getByTestId('dragon-head-decision-metrics')).toHaveTextContent(
      '近 30 日累计涨停次数不等于连续板高度',
    );
    expect(screen.getByTestId('dragon-head-position-card')).toHaveTextContent('不可用');
    expect(
      within(screen.getByTestId('dragon-head-candidates-table')).getAllByRole('button', {
        name: '加入股票池',
      })[0],
    ).toBeDisabled();
  });

  it('runs TDX scan with optional 30-day limit-up close filter, sorts, paginates, and resets', async () => {
    const user = userEvent.setup();

    renderInWorkbench(<StrategyPageClient demoMode />);
    await user.click(screen.getByRole('tab', { name: /通达信美柱美阳阳/ }));

    const tdxPanel = screen.getByTestId('tdx-scan-panel');
    const limitUpCheckbox = within(tdxPanel).getByRole('checkbox', {
      name: /过去 30 日以涨停收盘/,
    });
    expect(limitUpCheckbox).not.toBeChecked();

    await user.click(screen.getByRole('button', { name: '开始扫描' }));

    expect(await screen.findByTestId('tdx-result-table')).toBeInTheDocument();
    expect(mockedRequestTdxScan).toHaveBeenCalledWith(
      expect.objectContaining({
        signalType: 'both',
        requireRecentLimitUp30d: false,
        page: 1,
        pageSize: 5,
      }),
    );

    const sortedRowsBefore = screen.getAllByRole('row');
    expect(sortedRowsBefore[1]).toHaveTextContent('300750');
    expect(sortedRowsBefore[1]).toHaveTextContent('涨停 2 次');

    await user.click(screen.getByRole('button', { name: /强度/ }));

    const sortedRowsAfter = screen.getAllByRole('row');
    expect(sortedRowsAfter[1]).toHaveTextContent('002594');

    await user.click(limitUpCheckbox);
    expect(limitUpCheckbox).toBeChecked();
    await user.click(screen.getByRole('button', { name: '开始扫描' }));

    expect(mockedRequestTdxScan).toHaveBeenLastCalledWith(
      expect.objectContaining({
        requireRecentLimitUp30d: true,
      }),
    );
    const filteredTable = screen.getByTestId('tdx-result-table');
    expect(filteredTable).toHaveTextContent('300750');
    expect(filteredTable).toHaveTextContent('600036');
    expect(filteredTable).not.toHaveTextContent('002594');

    await user.selectOptions(within(tdxPanel).getByLabelText('页大小'), '2');
    await user.clear(within(tdxPanel).getByLabelText('页码'));
    await user.type(within(tdxPanel).getByLabelText('页码'), '2');
    await user.click(screen.getByRole('button', { name: '开始扫描' }));

    expect(mockedRequestTdxScan).toHaveBeenLastCalledWith(
      expect.objectContaining({
        requireRecentLimitUp30d: true,
        page: 2,
        pageSize: 2,
      }),
    );

    await user.click(
      within(screen.getByTestId('tdx-result-table')).getAllByRole('button', {
        name: '加入股票池',
      })[0]!,
    );

    expect(await screen.findByRole('status')).toHaveTextContent('已将 1 只股票加入');
    expect(getActivePool()?.stocks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          stockCode: '600036',
          addReason: 'tdx_signal',
          addDate: '2026-03-21',
          limitUpCount: 1,
          addSource: expect.stringContaining('信号日'),
        }),
      ]),
    );

    await user.click(screen.getByRole('button', { name: '重置条件' }));
    expect(limitUpCheckbox).not.toBeChecked();
    expect(screen.queryByTestId('tdx-result-table')).not.toBeInTheDocument();
  });

  it('shows scan source and cache notice when the service degrades gracefully', async () => {
    const user = userEvent.setup();

    mockedRequestTdxScan.mockResolvedValueOnce({
      ...createTdxResponse(1),
      meta: {
        cached: true,
        universeSource: 'limit_up_fallback',
        universeSize: 87,
        notice: '主市场池暂不可用，当前展示的是最近涨停活跃股降级结果，并命中了 10 分钟内缓存。',
      },
    });

    renderInWorkbench(<StrategyPageClient demoMode />);
    await user.click(screen.getByRole('tab', { name: /通达信美柱美阳阳/ }));

    await user.click(screen.getByRole('button', { name: '开始扫描' }));

    expect(await screen.findByTestId('tdx-scan-notice')).toHaveTextContent('主市场池暂不可用');
    expect(screen.getByText('扫描宇宙 涨停活跃降级')).toBeInTheDocument();
    expect(screen.getByText('宇宙样本 87')).toBeInTheDocument();
    expect(screen.getByText('短期缓存命中')).toBeInTheDocument();
  });

  it('shows estimated progress while tdx scan request is in flight', async () => {
    const user = userEvent.setup();
    const tdxDeferred = createDeferredPromise<ReturnType<typeof createTdxResponse>>();

    mockedRequestTdxScan.mockReturnValueOnce(
      tdxDeferred.promise as ReturnType<typeof mockedRequestTdxScan>,
    );

    renderInWorkbench(<StrategyPageClient demoMode />);
    await user.click(screen.getByRole('tab', { name: /通达信美柱美阳阳/ }));

    await user.click(screen.getByRole('button', { name: '开始扫描' }));

    expect(await screen.findByTestId('tdx-progress')).toHaveTextContent('预计 25-40 秒');

    tdxDeferred.resolve(createTdxResponse(1));

    expect(await screen.findByTestId('tdx-result-table')).toBeInTheDocument();
  });

  it('renders mobile-native result cards with recent limit-up badges for TDX scan', async () => {
    const user = userEvent.setup();

    setViewportWidth(375);
    renderInWorkbench(<StrategyPageClient demoMode />);

    expect(screen.getByTestId('strategy-mobile-tab-caption')).toHaveTextContent(
      '主线切换 + 动态仓位 + 人工复核',
    );

    await user.click(screen.getByRole('tab', { name: /通达信美柱美阳阳/ }));
    expect(screen.getByTestId('strategy-mobile-tab-caption')).toHaveTextContent(
      'TDX 逐行翻译 + 全市场扫描',
    );

    await user.click(screen.getByRole('button', { name: '开始扫描' }));

    const tdxMobileList = await screen.findByTestId('tdx-result-mobile-list');

    expect(tdxMobileList).toBeInTheDocument();
    expect(screen.queryByTestId('tdx-result-table')).not.toBeInTheDocument();
    expect(within(tdxMobileList).getAllByText('信号日 2026-03-20').length).toBeGreaterThan(0);
    expect(within(tdxMobileList).getByText(/近30日涨停 2 次/)).toBeInTheDocument();
  });

  it('defaults dragon-head tab to Phase A native V2 fusion view, auto-loads data, switches sub-tabs & modes, and bridges pool/diagnosis', async () => {
    const user = userEvent.setup();

    renderInWorkbench(<StrategyPageClient initialTab="dragonHead" />);

    expect(await screen.findByTestId('dragon-head-native-v2')).toBeInTheDocument();
    expect(screen.getByTestId('dragon-v2-sentiment-ribbon')).toBeInTheDocument();
    expect(screen.getByTestId('dragon-v2-temp-score')).toHaveTextContent('71');
    expect(screen.getByTestId('dragon-v2-phase-badge')).toHaveTextContent('发酵');
    expect(screen.getByTestId('dragon-v2-overview-tab')).toHaveTextContent('中际旭创');

    // Switch to T-1 mode
    await user.click(screen.getByTestId('dragon-v2-mode-t1'));
    expect(mockedRequestDragonHeadV2Snapshot).toHaveBeenCalledWith({
      mode: 't1',
      refresh: false,
    });
    expect(await screen.findByTestId('dragon-v2-mode-badge')).toHaveTextContent('T-1 收盘定格');

    // Batch add ② pre-pool top stocks into Qimen pool
    await user.click(screen.getByTestId('dragon-v2-overview-batch-pre'));
    expect(getActivePool()?.stocks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          stockCode: '300308',
          stockName: '中际旭创',
          addReason: 'dragon_head',
          addSource: expect.stringContaining('龙头博弈 V2'),
        }),
      ]),
    );

    // Verify diagnosis deep link exists
    const diagnosisLinks = screen.getAllByRole('link', { name: /奇门诊断/ });
    expect(diagnosisLinks[0]).toHaveAttribute('href', '/diagnosis/300308?from=/strategy');

    // Walk across sub-tabs (☆ / ① / ② / ③ / ④ / ⑤)
    await user.click(screen.getByTestId('dragon-v2-tab-news'));
    expect(screen.getByTestId('dragon-v2-news-tab')).toHaveTextContent('光模块/CPO');

    await user.click(screen.getByTestId('dragon-v2-tab-fly'));
    expect(screen.getByTestId('dragon-v2-fly-tab')).toBeInTheDocument();

    await user.click(screen.getByTestId('dragon-v2-tab-pre'));
    expect(screen.getByTestId('dragon-v2-pre-tab')).toBeInTheDocument();

    await user.click(screen.getByTestId('dragon-v2-tab-auction'));
    expect(screen.getByTestId('dragon-v2-auction-tab')).toHaveTextContent('真龙');

    await user.click(screen.getByTestId('dragon-v2-tab-intraday'));
    expect(screen.getByTestId('dragon-v2-intraday-tab')).toHaveTextContent('追龙');

    await user.click(screen.getByTestId('dragon-v2-tab-final'));
    expect(screen.getByTestId('dragon-v2-final-tab')).toBeInTheDocument();
    expect(screen.getByTestId('dragon-v2-backtest-board')).toHaveTextContent('91a9498c');

    // Switch cleanly to Phase B V1 standalone dashboard and legacy rules
    await user.click(screen.getByTestId('dragon-head-view-v1'));
    expect(screen.getByTestId('dragon-head-v1-preview')).toBeInTheDocument();
    const fullscreenLink = screen.getByTestId('dragon-lab-open-fullscreen');
    expect(fullscreenLink).toHaveAttribute('href', '/dragon-lab/index.html');
    expect(fullscreenLink).toHaveAttribute('target', '_blank');
    expect(screen.getByTestId('dragon-lab-iframe')).toHaveAttribute('src', '/dragon-lab/index.html');

    await user.click(screen.getByTestId('dragon-head-view-legacy'));
    expect(screen.getByTestId('dragon-head-legacy-rules')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '加载龙头候选' })).toBeInTheDocument();

    await user.click(screen.getByTestId('dragon-head-view-native'));
    expect(await screen.findByTestId('dragon-head-native-v2')).toBeInTheDocument();
  });

  it('enforces same-origin postMessage validation and bridges diagnosis, pool additions, and iframe resize in Phase B V1 view', async () => {
    const user = userEvent.setup();
    renderInWorkbench(<StrategyPageClient initialTab="dragonHead" />);
    await screen.findByTestId('dragon-head-native-v2');
    await user.click(screen.getByTestId('dragon-head-view-v1'));

    const iframe = screen.getByTestId('dragon-lab-iframe') as HTMLIFrameElement;

    // 1. Reject cross-origin messages completely
    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: 'https://evil.example',
          data: {
            type: 'qimen:dragon-lab:diagnose',
            stockCode: '600519',
            stockName: '贵州茅台',
          },
        }),
      );
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: 'https://evil.example',
          data: {
            type: 'qimen:dragon-lab:add-to-pool',
            stock: {
              stockCode: '300308',
              stockName: '中际旭创',
            },
          },
        }),
      );
    });

    expect(mockPush).not.toHaveBeenCalled();
    expect(getActivePool()).toBeNull();

    // 2. Reject invalid stock codes even on same origin
    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: window.location.origin,
          data: {
            type: 'qimen:dragon-lab:diagnose',
            stockCode: '../etc/passwd',
          },
        }),
      );
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: window.location.origin,
          data: {
            type: 'qimen:dragon-lab:add-to-pool',
            stock: {
              stockCode: '12345',
              stockName: '非法代码',
            },
          },
        }),
      );
    });

    expect(mockPush).not.toHaveBeenCalled();
    expect(getActivePool()).toBeNull();

    // 3. Accept valid same-origin diagnosis jump
    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: window.location.origin,
          data: {
            type: 'qimen:dragon-lab:diagnose',
            stockCode: '600519',
            stockName: '贵州茅台',
          },
        }),
      );
    });

    expect(mockPush).toHaveBeenCalledWith('/diagnosis/600519?from=/strategy');

    // 4. Accept valid same-origin single & batch add-to-pool
    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: window.location.origin,
          data: {
            type: 'qimen:dragon-lab:add-to-pool',
            stock: {
              stockCode: '300308',
              stockName: '中际旭创',
              latestPrice: 128.5,
              latestChangePct: 9.8,
              sector: '通信设备',
              poolStage: '②盘前寻龙',
            },
          },
        }),
      );
    });

    expect(getActivePool()?.stocks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          stockCode: '300308',
          stockName: '中际旭创',
          market: 'CYB',
          addReason: 'dragon_head',
          addSource: expect.stringContaining('龙头量化 V1'),
        }),
      ]),
    );

    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: window.location.origin,
          data: {
            type: 'qimen:dragon-lab:add-to-pool-batch',
            stocks: [
              { stockCode: '002594', stockName: '比亚迪', poolStage: '☆消息评级' },
              { stockCode: 'bad', stockName: '忽略项' },
            ],
          },
        }),
      );
    });

    expect(getActivePool()?.stocks.map((s) => s.stockCode)).toEqual(
      expect.arrayContaining(['300308', '002594']),
    );

    // 5. Accept valid same-origin resize within clamped bounds
    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: window.location.origin,
          data: {
            type: 'qimen:dragon-lab:resize',
            height: 1320,
          },
        }),
      );
    });
    expect(iframe.style.height).toBe('1320px');

    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: window.location.origin,
          data: {
            type: 'qimen:dragon-lab:resize',
            height: 99999,
          },
        }),
      );
    });
    expect(iframe.style.height).toBe('2600px');
  });
});
