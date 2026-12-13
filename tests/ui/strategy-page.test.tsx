import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { StrategyPageClient } from '@/components/StrategyPageClient';
import {
  requestDragonHeadCandidates,
  requestDragonHeadMonitor,
  requestLimitUp,
  requestTdxScan,
} from '@/lib/client-api';
import {
  getDemoDragonHeadCandidatesResponse,
  getDemoDragonHeadMonitorResponse,
  getDemoLimitUpResponse,
  getDemoTdxScanResponse,
} from '@/lib/demo-fixtures';
import { getActivePool } from '@/lib/services/stock-pool';
import { renderInWorkbench } from '@/tests/ui/render-workbench';

const mockPathname = jest.fn(() => '/strategy');

jest.mock('next/navigation', () => ({
  usePathname: () => mockPathname(),
}));

jest.mock('@/lib/client-api', () => ({
  requestDragonHeadSnapshot: async (payload: Parameters<typeof requestDragonHeadMonitor>[0])=>({
    monitor: await mockedRequestDragonHeadMonitor(payload),
    candidates: await mockedRequestDragonHeadCandidates(payload)
  }),
  requestDragonHeadCandidates: jest.fn(),
  requestDragonHeadMonitor: jest.fn(),
  requestLimitUp: jest.fn(),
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
const mockedRequestLimitUp = jest.mocked(requestLimitUp);
const mockedRequestDragonHeadMonitor = jest.mocked(requestDragonHeadMonitor);
const mockedRequestDragonHeadCandidates = jest.mocked(requestDragonHeadCandidates);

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

function createTdxResponse(page: number) {
  const response = getDemoTdxScanResponse();

  return {
    ...response,
    page,
    items: page === 1 ? response.items : [...response.items].reverse(),
  };
}

function createLimitUpResponse(page: number) {
  const response = getDemoLimitUpResponse();

  return {
    ...response,
    page,
    items: page === 1 ? response.items : [...response.items].reverse(),
  };
}

describe('StrategyPageClient', () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockPathname.mockReturnValue('/strategy');
    mockedRequestTdxScan.mockReset();
    mockedRequestLimitUp.mockReset();
    mockedRequestDragonHeadMonitor.mockReset();
    mockedRequestDragonHeadCandidates.mockReset();
    setViewportWidth(1024);
    mockedRequestTdxScan.mockImplementation(async (payload) => createTdxResponse(payload.page ?? 1));
    mockedRequestLimitUp.mockImplementation(async (payload) => createLimitUpResponse(payload.page ?? 1));
    mockedRequestDragonHeadMonitor.mockImplementation(async (payload) =>
      getDemoDragonHeadMonitorResponse(payload.mode),
    );
    mockedRequestDragonHeadCandidates.mockImplementation(async (payload) =>
      getDemoDragonHeadCandidatesResponse(payload.mode),
    );
  });

  it('switches between tabs and renders both panels', async () => {
    const user = userEvent.setup();

    renderInWorkbench(<StrategyPageClient demoMode />);

    expect(screen.getByRole('tab', { name: /龙头博弈/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByTestId('dragon-head-panel')).toBeInTheDocument();
    expect(document.getElementById('dragonHead-panel')).toBeVisible();
    expect(document.getElementById('tdx-panel')).not.toBeVisible();
    expect(document.getElementById('limitUp-panel')).not.toBeVisible();

    await user.click(screen.getByRole('tab', { name: /通达信美柱美阳阳/ }));

    expect(screen.getByRole('tab', { name: /通达信美柱美阳阳/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByTestId('tdx-scan-panel')).toBeInTheDocument();
    expect(document.getElementById('dragonHead-panel')).not.toBeVisible();
    expect(document.getElementById('tdx-panel')).toBeVisible();

    await user.click(screen.getByRole('tab', { name: /涨停板筛选/ }));

    expect(screen.getByRole('tab', { name: /涨停板筛选/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByTestId('limit-up-panel')).toBeInTheDocument();
    expect(document.getElementById('tdx-panel')).not.toBeVisible();
    expect(document.getElementById('limitUp-panel')).toBeVisible();

    await user.click(screen.getByRole('tab', { name: /通达信美柱美阳阳/ }));

    expect(screen.getByTestId('tdx-scan-panel')).toBeInTheDocument();
  });

  it('opens the executable TDX workflow by default in production and remembers the last strategy', async () => {
    const user = userEvent.setup();
    const firstRender = renderInWorkbench(<StrategyPageClient />);

    expect(screen.getByRole('tab', { name: /通达信美柱美阳阳/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByTestId('strategy-page')).toHaveTextContent('数据按需加载');
    expect(screen.getByTestId('strategy-page')).not.toHaveTextContent('Live API 已就绪');

    await user.click(screen.getByRole('tab', { name: /涨停板筛选/ }));
    firstRender.unmount();

    renderInWorkbench(<StrategyPageClient />);

    expect(await screen.findByRole('tab', { name: /涨停板筛选/ })).toHaveAttribute(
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

  it('runs TDX scan, sorts results, and pages through results', async () => {
    const user = userEvent.setup();

    renderInWorkbench(<StrategyPageClient demoMode />);
    await user.click(screen.getByRole('tab', { name: /通达信美柱美阳阳/ }));

    await user.click(screen.getByRole('button', { name: '开始扫描' }));

    expect(await screen.findByTestId('tdx-result-table')).toBeInTheDocument();
    expect(mockedRequestTdxScan).toHaveBeenCalledWith(
      expect.objectContaining({
        signalType: 'both',
        page: 1,
        pageSize: 5,
      }),
    );

    const sortedRowsBefore = screen.getAllByRole('row');
    expect(sortedRowsBefore[1]).toHaveTextContent('300750');

    await user.click(screen.getByRole('button', { name: /强度/ }));

    const sortedRowsAfter = screen.getAllByRole('row');
    expect(sortedRowsAfter[1]).toHaveTextContent('002594');

    const tdxPanel = screen.getByTestId('tdx-scan-panel');

    await user.selectOptions(within(tdxPanel).getByLabelText('页大小'), '2');
    await user.clear(within(tdxPanel).getByLabelText('页码'));
    await user.type(within(tdxPanel).getByLabelText('页码'), '2');
    await user.click(screen.getByRole('button', { name: '开始扫描' }));

    expect(mockedRequestTdxScan).toHaveBeenLastCalledWith(
      expect.objectContaining({
        page: 2,
        pageSize: 2,
      }),
    );

    await user.click(within(screen.getByTestId('tdx-result-table')).getAllByRole('button', { name: '加入股票池' })[0]!);

    expect(await screen.findByRole('status')).toHaveTextContent('已将 1 只股票加入');
    expect(getActivePool()?.stocks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          stockCode: '002594',
          addReason: 'tdx_signal',
          addDate: '2026-03-21',
          addSource: expect.stringContaining('信号日'),
        }),
      ]),
    );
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

  it('shows limit-up results and error state', async () => {
    const user = userEvent.setup();

    renderInWorkbench(<StrategyPageClient demoMode />);

    await user.click(screen.getByRole('tab', { name: /涨停板筛选/ }));
    await user.click(screen.getByRole('button', { name: '执行筛选' }));

    expect(await screen.findByTestId('limit-up-result-table')).toBeInTheDocument();
    expect(mockedRequestLimitUp).toHaveBeenCalledWith(
      expect.objectContaining({
        lookbackDays: 30,
        minLimitUpCount: 1,
        page: 1,
        pageSize: 5,
        sortBy: 'limitUpCount',
        sortOrder: 'desc',
      }),
    );

    mockedRequestLimitUp.mockRejectedValueOnce({
      code: 'API_ERROR',
      message: '涨停筛选失败，请稍后重试。',
    });

    await user.click(screen.getByRole('button', { name: '执行筛选' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('涨停筛选失败');

    await user.click(screen.getByRole('button', { name: /涨停次数/ }));
    await user.click(screen.getByRole('button', { name: '执行筛选' }));

    expect(mockedRequestLimitUp).toHaveBeenLastCalledWith(
      expect.objectContaining({
        sortBy: 'limitUpCount',
        sortOrder: 'asc',
      }),
    );

    const rowButtons = within(screen.getByTestId('limit-up-result-table')).getAllByRole('button', {
      name: '加入股票池',
    });

    await user.click(rowButtons[0]!);

    expect(await screen.findByRole('status')).toHaveTextContent('已将 1 只股票加入');
    expect(getActivePool()?.stocks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          addReason: 'limit_up',
          addDate: '2026-03-21',
          addSource: expect.stringContaining('最近涨停'),
        }),
      ]),
    );
  });

  it('shows estimated progress while tdx and limit-up requests are in flight', async () => {
    const user = userEvent.setup();
    const tdxDeferred = createDeferredPromise<ReturnType<typeof createTdxResponse>>();
    const limitUpDeferred = createDeferredPromise<ReturnType<typeof createLimitUpResponse>>();

    mockedRequestTdxScan.mockReturnValueOnce(
      tdxDeferred.promise as ReturnType<typeof mockedRequestTdxScan>,
    );
    mockedRequestLimitUp.mockReturnValueOnce(
      limitUpDeferred.promise as ReturnType<typeof mockedRequestLimitUp>,
    );

    renderInWorkbench(<StrategyPageClient demoMode />);
    await user.click(screen.getByRole('tab', { name: /通达信美柱美阳阳/ }));

    await user.click(screen.getByRole('button', { name: '开始扫描' }));

    expect(await screen.findByTestId('tdx-progress')).toHaveTextContent('预计 25-40 秒');

    tdxDeferred.resolve(createTdxResponse(1));

    expect(await screen.findByTestId('tdx-result-table')).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: /涨停板筛选/ }));
    await user.click(screen.getByRole('button', { name: '执行筛选' }));

    expect(await screen.findByTestId('limit-up-progress')).toHaveTextContent('预计 4-10 秒');

    limitUpDeferred.resolve(createLimitUpResponse(1));

    expect(await screen.findByTestId('limit-up-result-table')).toBeInTheDocument();
  });

  it('renders mobile-native result cards for both strategy tabs', async () => {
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

    await user.click(screen.getByRole('tab', { name: /涨停板筛选/ }));
    expect(screen.getByTestId('strategy-mobile-tab-caption')).toHaveTextContent(
      '近 30 日涨停信号 + 股票池入口',
    );
    await user.click(screen.getByRole('button', { name: '执行筛选' }));

    const limitUpMobileList = await screen.findByTestId('limit-up-result-mobile-list');

    expect(limitUpMobileList).toBeInTheDocument();
    expect(screen.queryByTestId('limit-up-result-table')).not.toBeInTheDocument();
    expect(within(limitUpMobileList).getAllByText('涨停 3 次').length).toBeGreaterThan(0);
  });
});
