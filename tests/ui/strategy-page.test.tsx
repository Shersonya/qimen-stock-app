import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import StrategyPage from '@/app/strategy/page';
import { StrategyPageClient } from '@/components/StrategyPageClient';
import { requestDragonHeadV2Snapshot, requestTdxScan } from '@/lib/client-api';
import { getDemoDragonHeadV2Snapshot, getDemoTdxScanResponse } from '@/lib/demo-fixtures';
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
  requestDragonHeadV2Snapshot: jest.fn(),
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
  });

  it('switches between dragon-head and TDX tabs without rendering a limit-up tab', async () => {
    const user = userEvent.setup();

    renderInWorkbench(<StrategyPageClient demoMode />);

    const strategyTablist = screen.getByRole('tablist', { name: '策略工作台切换' });
    expect(within(strategyTablist).getAllByRole('tab')).toHaveLength(2);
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
      'Bv2 情绪温度 + 五级漏斗 + 消息评级',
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

  it('renders ONLY the native fusion Dragon Head view without V1/legacy switchers, switches sub-tabs & modes, and bridges pool/diagnosis', async () => {
    const user = userEvent.setup();

    renderInWorkbench(<StrategyPageClient initialTab="dragonHead" />);

    expect(await screen.findByTestId('dragon-head-native-v2')).toBeInTheDocument();
    expect(screen.getByTestId('dragon-v2-sentiment-ribbon')).toBeInTheDocument();
    expect(screen.getByTestId('dragon-v2-temp-score')).toHaveTextContent('71');
    expect(screen.getByTestId('dragon-v2-phase-badge')).toHaveTextContent('发酵');
    expect(screen.getByTestId('dragon-v2-overview-tab')).toHaveTextContent('中际旭创');

    // Confirm zero version switchers, zero V1 iframe, and zero legacy V0 panel exist
    expect(screen.queryByTestId('dragon-head-view-native')).not.toBeInTheDocument();
    expect(screen.queryByTestId('dragon-head-view-v1')).not.toBeInTheDocument();
    expect(screen.queryByTestId('dragon-head-view-legacy')).not.toBeInTheDocument();
    expect(screen.queryByTestId('dragon-lab-iframe')).not.toBeInTheDocument();
    expect(screen.queryByTestId('dragon-lab-open-fullscreen')).not.toBeInTheDocument();
    expect(screen.queryByTestId('dragon-head-legacy-rules')).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: '龙头博弈视图切换' })).not.toBeInTheDocument();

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
  });

  it('gracefully ignores legacy URL params (?dragonMode=v1|legacy, ?mock=...) and renders native fusion view cleanly', async () => {
    const v1Page = await StrategyPage({
      searchParams: Promise.resolve({
        tab: 'dragonHead',
        dragonMode: 'v1',
        mock: 'mock_degraded',
      }),
    });
    const firstRender = renderInWorkbench(v1Page);

    expect(await screen.findByTestId('dragon-head-native-v2')).toBeInTheDocument();
    expect(screen.queryByTestId('dragon-lab-iframe')).not.toBeInTheDocument();
    expect(screen.queryByTestId('dragon-head-legacy-rules')).not.toBeInTheDocument();
    firstRender.unmount();

    const legacyPage = await StrategyPage({
      searchParams: Promise.resolve({
        tab: 'dragonHead',
        dragonMode: 'legacy',
        demo: '1',
      }),
    });
    renderInWorkbench(legacyPage);

    expect(await screen.findByTestId('dragon-head-native-v2')).toBeInTheDocument();
    expect(screen.queryByTestId('dragon-head-view-legacy')).not.toBeInTheDocument();
  });

  it('displays G3 market-breadth throttle and Chanlun graft badges and degrades gracefully on legacy snapshots', async () => {
    const user = userEvent.setup();

    // 1. Enriched snapshot: G3 RISK_ON 100% + Chanlun badges on overview, prePool, and finalPool
    const enrichedRender = renderInWorkbench(<StrategyPageClient initialTab="dragonHead" />);
    expect(await screen.findByTestId('dragon-v2-g3-throttle')).toBeInTheDocument();
    expect(screen.getByTestId('dragon-v2-g3-regime')).toHaveTextContent('RISK_ON 100%');
    expect(screen.getByTestId('dragon-v2-overview-tab')).toHaveTextContent('三买(3a)');
    expect(screen.getByTestId('dragon-v2-overview-tab')).toHaveTextContent('缩量首阴');
    expect(screen.getByTestId('dragon-v2-overview-tab')).toHaveTextContent('118.40');
    expect(screen.getByTestId('dragon-v2-overview-tab')).toHaveTextContent('114.80');

    await user.click(screen.getByTestId('dragon-v2-tab-final'));
    expect(screen.getByTestId('dragon-v2-final-tab')).toHaveTextContent('三买(3a)');
    enrichedRender.unmount();

    // 2. Legacy snapshot lacking chanlunGraft & with RISK_OFF 30% throttle renders gracefully
    const demo = getDemoDragonHeadV2Snapshot('t1');
    const legacySnapshot = {
      ...demo,
      marketBreadthThrottle: {
        ...demo.marketBreadthThrottle!,
        regime: 'RISK_OFF' as const,
        regimeCn: '防守' as const,
        budgetMultiplier: 0.3 as const,
        breadthScore: 14,
      },
      flyPool: demo.flyPool.map((item) => ({ ...item, chanlunGraft: undefined })),
      prePool: demo.prePool.map((item) => ({ ...item, chanlunGraft: undefined })),
      finalPool: demo.finalPool.map((item) => ({ ...item, chanlunGraft: undefined })),
    };
    mockedRequestDragonHeadV2Snapshot.mockResolvedValueOnce(legacySnapshot);

    renderInWorkbench(<StrategyPageClient initialTab="dragonHead" />);
    expect(await screen.findByTestId('dragon-v2-g3-regime')).toHaveTextContent('RISK_OFF 30%');
    expect(screen.getAllByTestId('chanlun-graft-empty').length).toBeGreaterThan(0);
  });
});
