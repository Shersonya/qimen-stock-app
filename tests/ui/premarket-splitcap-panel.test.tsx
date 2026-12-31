import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { PremarketSplitCapPanel } from '@/components/PremarketSplitCapPanel';
import { StockPoolPageClient } from '@/components/StockPoolPageClient';
import { AShareChanlunWorkbench } from '@/components/chanlun/AShareChanlunWorkbench';
import { buildDemoChanlunKline } from '@/lib/chanlun/demo-kline';
import {
  PREMARKET_QIMEN_POLICY_LABEL,
  buildPremarketSplitCapWatchlist,
  computePremarketQimen0930,
  getDemoPremarketSplitCapReport,
} from '@/lib/premarket/splitcap';
import { getActivePool } from '@/lib/services/stock-pool';
import { renderInWorkbench } from '@/tests/ui/render-workbench';

const mockPathname = jest.fn(() => '/stock-pool');

jest.mock('next/navigation', () => ({
  usePathname: () => mockPathname(),
}));

jest.mock('@/lib/client-api', () => ({
  requestBatchDiagnosis: jest.fn(async () => []),
  requestChanlunKline: jest.fn(async (code: string) => buildDemoChanlunKline(code)),
}));

describe('PremarketSplitCapPanel & Workbench Integration', () => {
  let getContextSpy: jest.SpyInstance;

  beforeAll(() => {
    getContextSpy = jest
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValue(null);
  });

  afterAll(() => {
    getContextSpy.mockRestore();
  });

  beforeEach(() => {
    window.localStorage.clear();
    mockPathname.mockReturnValue('/stock-pool');
  });

  it('renders 09:30 Qimen policy badge, FREEZE_EBB 0%-budget warning, dual pools, empirical footnote, and copies 08:50 Markdown', async () => {
    const user = userEvent.setup();
    const writeText = jest.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    const report = getDemoPremarketSplitCapReport();
    const onMaxPerSectorChange = jest.fn();
    const onAddStockToPool = jest.fn();

    renderInWorkbench(
      <PremarketSplitCapPanel
        fallbackQimen={report.qimen}
        maxPerSector={2}
        onAddStockToPool={onAddStockToPool}
        onMaxPerSectorChange={onMaxPerSectorChange}
        report={report}
      />,
    );

    expect(screen.getByTestId('premarket-splitcap-panel')).toBeInTheDocument();
    expect(screen.getByTestId('premarket-qimen-policy-badge')).toHaveTextContent(
      PREMARKET_QIMEN_POLICY_LABEL,
    );
    expect(screen.getByTestId('premarket-qimen-ganzhi')).toHaveTextContent(
      '丙午年 庚子月 己卯日 己巳时',
    );
    expect(screen.getByTestId('premarket-freeze-warning')).toHaveTextContent(
      '退潮冰封 · 严禁追买，仅作待转暖观察',
    );
    expect(screen.getByTestId('premarket-largecap-pool')).toBeInTheDocument();
    expect(screen.getByTestId('premarket-smallcap-pool')).toBeInTheDocument();
    expect(screen.getByTestId('premarket-empirical-footnote')).toHaveTextContent('3,000');

    // Copy 08:50 watchlist
    await user.click(screen.getByTestId('premarket-copy-watchlist-btn'));
    expect(writeText).toHaveBeenCalledWith(report.markdownText);
    expect(screen.getByTestId('premarket-copy-watchlist-btn')).toHaveTextContent(
      '已复制 08:50 观察单',
    );

    // Switch sector cap
    await user.click(screen.getByTestId('premarket-sector-cap-1'));
    expect(onMaxPerSectorChange).toHaveBeenCalledWith(1);

    // Switch pool view to full-width Large-Cap table & Small-Cap table
    await user.click(screen.getByTestId('premarket-view-large'));
    expect(screen.getByTestId('premarket-largecap-pool')).toBeInTheDocument();
    expect(screen.queryByTestId('premarket-smallcap-pool')).not.toBeInTheDocument();

    await user.click(screen.getByTestId('premarket-view-small'));
    expect(screen.getByTestId('premarket-smallcap-pool')).toBeInTheDocument();
    expect(screen.queryByTestId('premarket-largecap-pool')).not.toBeInTheDocument();

    // Add candidate to pool
    const firstSmall = report.smallCapAmbushPool[0]!;
    await user.click(screen.getByTestId(`premarket-add-pool-${firstSmall.code}`));
    expect(onAddStockToPool).toHaveBeenCalledWith(
      expect.objectContaining({ code: firstSmall.code }),
    );
  });

  it('hides freeze warning and displays active batch pacing in MAIN_UP regime', () => {
    const base = getDemoPremarketSplitCapReport();
    const activeReport = buildPremarketSplitCapWatchlist({
      candidates: [
        {
          code: '300308',
          name: '中际旭创',
          market: 'CYB',
          close: 128.5,
          pctChg: 5.2,
          mvYi: 1420,
          avgAmt20Yi: 26.4,
          industry: '通信设备',
          geneScore: 90,
        },
        {
          code: '601100',
          name: '恒立液压',
          market: 'SH',
          close: 78.4,
          pctChg: 1.8,
          mvYi: 1052,
          avgAmt20Yi: 12.0,
          industry: '工程机械',
          geneScore: 82,
        },
        {
          code: '603080',
          name: '新疆火炬',
          market: 'SH',
          close: 25.8,
          pctChg: -2.5,
          mvYi: 36.6,
          avgAmt20Yi: 5.2,
          industry: '燃气Ⅱ',
          geneScore: 86,
        },
        {
          code: '603200',
          name: '上海洗霸',
          market: 'SH',
          close: 42.1,
          pctChg: 3.1,
          mvYi: 76.1,
          avgAmt20Yi: 5.1,
          industry: '环境治理',
          geneScore: 80,
        },
      ],
      asOfDate: '2026-12-25',
      chartDate: '2026-12-31',
      v3Sentiment: {
        date: '2026-12-25',
        state: 'MAIN_UP',
        stateCn: '主升',
        mainBull: true,
        smallBull: true,
        ownBoardBull: true,
        allow10: true,
        allow20: true,
        allowOwnTrend: true,
        allowIceB1: false,
        bearFreeze: false,
        highDiv: false,
        slotMult: 1,
        budget: 1,
        regimeBudgetPct: 100,
        recommendedMaxSlots: 8,
        recommendedSlots: 8,
        pctAboveMa20: 0.68,
        dBreadth5: 0.09,
        limitUpCount: 82,
        limitDownCount: 3,
        explodedCount: 14,
        blastRate1d: 0.14,
        blastRate3d: 0.17,
        yestLuPrem1d: 0.032,
        yestLuPrem3d: 0.028,
        maxHeight: 6,
        isProxyTelemetry: false,
      },
    });

    renderInWorkbench(
      <PremarketSplitCapPanel
        fallbackQimen={base.qimen}
        maxPerSector={2}
        onMaxPerSectorChange={jest.fn()}
        report={activeReport}
      />,
    );

    expect(screen.queryByTestId('premarket-freeze-warning')).not.toBeInTheDocument();
    expect(screen.getByTestId('premarket-v3-state-badge')).toHaveTextContent('主升 · 新开仓预算 100%');
    expect(screen.getByTestId('premarket-row-603080')).toHaveTextContent('第1批 · 优先观察');
  });

  it('integrates inside /stock-pool demo mode and lets users add pre-market candidates into the active pool', async () => {
    const user = userEvent.setup();
    renderInWorkbench(<StockPoolPageClient demoMode />);

    expect(await screen.findByTestId('premarket-splitcap-panel')).toBeInTheDocument();
    expect(screen.getByTestId('premarket-qimen-policy-badge')).toHaveTextContent(
      PREMARKET_QIMEN_POLICY_LABEL,
    );

    await user.click(screen.getByTestId('premarket-add-pool-603080'));

    await waitFor(() => {
      expect(getActivePool()?.stocks.some((s) => s.stockCode === '603080')).toBe(true);
    });
  });

  it('exposes seamless navigation link from /chanlun directly to /stock-pool 08:50 split-cap section', async () => {
    mockPathname.mockReturnValue('/chanlun');

    renderInWorkbench(<AShareChanlunWorkbench initialCode="300308" />);

    const link = await screen.findByTestId('chanlun-premarket-link');
    expect(link).toHaveAttribute('href', '/stock-pool#premarket-splitcap-section');
    expect(link).toHaveTextContent('盘前 08:50 大小盘观察单');
  });

  it('renders graceful awaiting-snapshot state when report is null while keeping Qimen card intact', () => {
    const fallbackQimen = computePremarketQimen0930('2026-12-31');

    renderInWorkbench(
      <PremarketSplitCapPanel
        fallbackQimen={fallbackQimen}
        maxPerSector={2}
        onMaxPerSectorChange={jest.fn()}
        report={null}
      />,
    );

    expect(screen.getByTestId('premarket-qimen-card')).toBeInTheDocument();
    expect(screen.getByTestId('premarket-copy-watchlist-btn')).toBeDisabled();
    expect(screen.getByTestId('premarket-v3-control-card')).toHaveTextContent('等待 T-1 收盘快照');
  });
});
