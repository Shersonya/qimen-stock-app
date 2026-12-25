import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { AShareChanlunWorkbench } from '@/components/chanlun/AShareChanlunWorkbench';
import { buildDemoChanlunKline } from '@/lib/chanlun/demo-kline';
import { requestChanlunKline } from '@/lib/client-api';
import { createPool } from '@/lib/services/stock-pool';
import { renderInWorkbench } from '@/tests/ui/render-workbench';

const mockPathname = jest.fn(() => '/chanlun');

jest.mock('next/navigation', () => ({
  usePathname: () => mockPathname(),
}));

jest.mock('@/lib/client-api', () => ({
  requestChanlunKline: jest.fn(),
}));

const mockedRequestChanlunKline = jest.mocked(requestChanlunKline);

describe('AShareChanlunWorkbench', () => {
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
    mockPathname.mockReturnValue('/chanlun');
    mockedRequestChanlunKline.mockReset();
    mockedRequestChanlunKline.mockImplementation(async (code) =>
      buildDemoChanlunKline(code),
    );
  });

  it('loads 300308 chart, switches B0/G1/G3 presets, tunes parameters live, and supports pool quick-jump', async () => {
    const user = userEvent.setup();

    createPool('龙头×缠论观察池', [
      {
        stockCode: '601138',
        stockName: '工业富联',
        market: 'SH',
        addReason: 'dragon_chanlun_auto',
        addDate: '2026-03-21',
        addedAsOf: '2026-03-21',
        chanlunGraft: {
          latestBuyType: '3a',
          latestBuyDate: '2026-03-19',
          signalAgeDays: 2,
          pivotStopPx: 22.1,
          stopWidthPct: 5.5,
          trendDefensePx: 21.8,
          limitUpLocked: false,
          firstYinPullback: false,
          zgBreakout: true,
          graftVerdict: 'ACTIONABLE',
          summaryTag: '三买(3a)',
        },
      },
    ]);

    renderInWorkbench(<AShareChanlunWorkbench initialCode="300308" />);

    expect(await screen.findByTestId('chanlun-stock-summary')).toHaveTextContent('300308');
    expect(screen.getByTestId('chanlun-stock-summary')).toHaveTextContent('中际旭创');
    expect(screen.getByTestId('chanlun-kline-canvas')).toBeInTheDocument();
    expect(screen.getByTestId('chanlun-equity-curve')).toBeInTheDocument();
    expect(screen.getByTestId('chanlun-active-preset-badge')).toHaveTextContent('G3 宽度总闸');

    // Switch to B0 preset and verify independent controls update immediately
    await user.click(screen.getByTestId('chanlun-preset-b0_legacy'));
    expect(screen.getByTestId('chanlun-active-preset-badge')).toHaveTextContent('B0 原版');
    expect(screen.getByTestId('chanlun-buytype-b1')).not.toBeChecked();
    expect(screen.getByTestId('chanlun-toggle-limituplock')).toHaveTextContent('涨停锁仓：关闭');
    expect(screen.getByTestId('chanlun-toggle-breadthgate')).toHaveTextContent('G3 市场宽度总闸：关闭');

    // Switch to G1 preset
    await user.click(screen.getByTestId('chanlun-preset-g1_graft'));
    expect(screen.getByTestId('chanlun-active-preset-badge')).toHaveTextContent('G1 核心嫁接');
    expect(screen.getByTestId('chanlun-buytype-firstYin')).toBeChecked();
    expect(screen.getByTestId('chanlun-toggle-limituplock')).toHaveTextContent('涨停锁仓：开启');

    // Toggle an individual parameter -> marks custom tuning
    await user.click(screen.getByTestId('chanlun-toggle-breadthgate'));
    expect(screen.getByTestId('chanlun-active-preset-badge')).toHaveTextContent('自定义参数');
    expect(screen.getByTestId('chanlun-toggle-breadthgate')).toHaveTextContent('G3 市场宽度总闸：开启');

    // Layer toggles
    const bisLayerBtn = screen.getByTestId('chanlun-layer-bis');
    expect(bisLayerBtn).toHaveAttribute('aria-pressed', 'true');
    await user.click(bisLayerBtn);
    expect(bisLayerBtn).toHaveAttribute('aria-pressed', 'false');

    // Pool quick-jump to 601138
    await user.selectOptions(screen.getByTestId('chanlun-pool-jump-select'), '601138');
    await waitFor(() => {
      expect(mockedRequestChanlunKline).toHaveBeenCalledWith('601138', { refresh: false });
    });
    expect(await screen.findByTestId('chanlun-stock-summary')).toHaveTextContent('工业富联');
  });
});
