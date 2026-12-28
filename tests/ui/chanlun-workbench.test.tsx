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

  it('loads 300308 chart with V3 default preset, V3 5-state sentiment telemetry card, switches all 5 presets, tunes V3 zombie parameters live, and supports pool quick-jump', async () => {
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
    expect(screen.getByTestId('chanlun-board-badge')).toHaveTextContent('20cm');

    // V3 5-state sentiment telemetry card & metrics
    expect(screen.getByTestId('chanlun-v3-sentiment-card')).toBeInTheDocument();
    expect(screen.getByTestId('chanlun-v3-state-badge')).toHaveTextContent('V3 五态情绪');
    expect(screen.getByTestId('chanlun-v3-budget-slots')).toHaveTextContent('槽');
    expect(screen.getByTestId('chanlun-v3-metric-prem')).toHaveTextContent('昨涨停3日溢价');
    expect(screen.getByTestId('chanlun-v3-metric-blast')).toHaveTextContent('3日炸板率');
    expect(screen.getByTestId('chanlun-v3-metric-limits')).toHaveTextContent('涨停 / 跌停 / 炸板');
    expect(screen.getByTestId('chanlun-v3-metric-breadth')).toHaveTextContent('5日斜率');

    // Legacy V2 diagnostics badges preserved
    expect(screen.getByTestId('chanlun-v2-diagnostics')).toBeInTheDocument();
    expect(screen.getByTestId('chanlun-v2-regime-badge')).toBeInTheDocument();
    expect(screen.getByTestId('chanlun-v2-gene-badge')).toHaveTextContent('涨停基因(20D)');
    expect(screen.getByTestId('chanlun-v2-mid-badge')).toBeInTheDocument();
    expect(screen.getByTestId('chanlun-v2-climax-badge')).toHaveTextContent('高位排雷');
    expect(screen.getByTestId('chanlun-v2-stop-badge')).toHaveTextContent('T+1 止损位');
    expect(screen.getByTestId('chanlun-kline-canvas')).toBeInTheDocument();
    expect(screen.getByTestId('chanlun-equity-curve')).toBeInTheDocument();

    // Default preset is now V3 A股情绪+利用
    expect(screen.getByTestId('chanlun-active-preset-badge')).toHaveTextContent('V3 情绪利用');
    expect(screen.getByTestId('chanlun-toggle-breadthgate')).toHaveTextContent('V3 五态情绪门控：开启');
    expect(screen.getByTestId('chanlun-toggle-zombie')).toHaveTextContent('已开启');
    expect(screen.getByTestId('chanlun-stat-zombie-exits')).toHaveTextContent('僵尸止损');
    expect(screen.getByTestId('chanlun-buytype-b2s')).not.toBeChecked();
    expect(screen.getByTestId('chanlun-buytype-b3a')).not.toBeChecked();
    expect(screen.getByTestId('chanlun-buytype-b3b')).toBeChecked();
    expect(screen.getByTestId('chanlun-buytype-donchian20d')).toBeChecked();
    expect(screen.getByTestId('chanlun-buytype-zgBreakout')).not.toBeChecked();

    // Tune V3 zombie parameters live -> switches preset badge to custom
    await user.click(screen.getByTestId('chanlun-zombie-days-8'));
    expect(screen.getByTestId('chanlun-active-preset-badge')).toHaveTextContent('自定义参数');
    expect(screen.getByTestId('chanlun-zombie-days-8')).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByTestId('chanlun-zombie-vol-0.80'));
    expect(screen.getByTestId('chanlun-zombie-vol-0.80')).toHaveAttribute('aria-pressed', 'true');

    // Switch to V2 preset -> disables zombie stop & switches to V2 dual-index breadth
    await user.click(screen.getByTestId('chanlun-preset-v2_ashare'));
    expect(screen.getByTestId('chanlun-active-preset-badge')).toHaveTextContent('V2 A股原生');
    expect(screen.getByTestId('chanlun-toggle-breadthgate')).toHaveTextContent('V2 双指数宽度门控：开启');
    expect(screen.getByTestId('chanlun-toggle-zombie')).toHaveTextContent('已关闭');

    // Switch to G3 preset and verify legacy G3 configuration
    await user.click(screen.getByTestId('chanlun-preset-g3_breadth'));
    expect(screen.getByTestId('chanlun-active-preset-badge')).toHaveTextContent('G3 宽度总闸');
    expect(screen.getByTestId('chanlun-buytype-b2s')).toBeChecked();
    expect(screen.getByTestId('chanlun-toggle-breadthgate')).toHaveTextContent('G3 市场宽度总闸：开启');

    // Switch to B0 preset and verify independent controls update immediately
    await user.click(screen.getByTestId('chanlun-preset-b0_legacy'));
    expect(screen.getByTestId('chanlun-active-preset-badge')).toHaveTextContent('B0 原版');
    expect(screen.getByTestId('chanlun-buytype-b1')).not.toBeChecked();
    expect(screen.getByTestId('chanlun-toggle-limituplock')).toHaveTextContent('涨停锁仓：关闭');
    expect(screen.getByTestId('chanlun-toggle-breadthgate')).toHaveTextContent('关闭');

    // Switch to G1 preset
    await user.click(screen.getByTestId('chanlun-preset-g1_graft'));
    expect(screen.getByTestId('chanlun-active-preset-badge')).toHaveTextContent('G1 核心嫁接');
    expect(screen.getByTestId('chanlun-buytype-firstYin')).toBeChecked();
    expect(screen.getByTestId('chanlun-toggle-limituplock')).toHaveTextContent('涨停锁仓：开启');

    // Toggle an individual parameter -> marks custom tuning
    await user.click(screen.getByTestId('chanlun-toggle-breadthgate'));
    expect(screen.getByTestId('chanlun-active-preset-badge')).toHaveTextContent('自定义参数');
    expect(screen.getByTestId('chanlun-toggle-breadthgate')).toHaveTextContent('开启');

    // Switch back to V3 preset
    await user.click(screen.getByTestId('chanlun-preset-v3_ashare'));
    expect(screen.getByTestId('chanlun-active-preset-badge')).toHaveTextContent('V3 情绪利用');
    expect(screen.getByTestId('chanlun-toggle-zombie')).toHaveTextContent('已开启');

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
    expect(screen.getByTestId('chanlun-board-badge')).toHaveTextContent('10cm');
  });
});
