import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { MarketReportPanel } from '@/components/MarketReportPanel';
import {
  getDemoBacktestResponse,
  getDemoMarketScreenResponse,
} from '@/lib/demo-fixtures';
import { renderInWorkbench } from '@/tests/ui/render-workbench';

jest.mock('next/navigation', () => ({
  usePathname: () => '/screen',
}));

describe('MarketReportPanel historical validation', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('forwards rule overrides and renders methodology, returns, and cap disclosure', async () => {
    const user = userEvent.setup();
    const responsePayload = {
      ...getDemoBacktestResponse(),
      requestedStocks: 50,
      acceptedStocks: 20,
      truncatedStocks: 30,
      skippedStocks: ['超过单次 20 只上限，另有 30 只未执行'],
    };
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => responsePayload,
    }) as typeof fetch;
    const patternConfigOverride = {
      thresholds: { S: 32 },
    };
    const riskConfigOverride = {
      excludeInvalidCorePalaces: false,
      excludeTopEvilPatterns: true,
    };

    renderInWorkbench(
      <MarketReportPanel
        filters={null}
        items={getDemoMarketScreenResponse().items}
        patternConfigOverride={patternConfigOverride}
        riskConfigOverride={riskConfigOverride}
      />,
    );

    await user.selectOptions(screen.getByLabelText('历史验证窗口'), '20');
    await user.click(screen.getByRole('button', { name: '运行历史验证' }));

    expect(await screen.findByTestId('backtest-summary')).toHaveTextContent(
      '无前视验证口径',
    );
    expect(screen.getByTestId('backtest-summary')).toHaveTextContent(
      responsePayload.methodology.outcomeWindow,
    );
    expect(screen.getByTestId('backtest-summary')).toHaveTextContent(
      '策略平均一日收益',
    );
    expect(screen.getByTestId('backtest-summary')).toHaveTextContent(
      '请求 / 接受',
    );
    expect(screen.getByTestId('backtest-summary')).toHaveTextContent('50 / 20');
    expect(screen.getByTestId('backtest-summary')).toHaveTextContent(
      '超出上限：30 只未执行',
    );

    await waitFor(() => expect(global.fetch).toHaveBeenCalledTimes(1));
    const requestInit = (global.fetch as jest.Mock).mock.calls[0]?.[1] as RequestInit;
    const requestBody = JSON.parse(String(requestInit.body));
    expect(requestBody).toMatchObject({
      lookbackDays: 20,
      patternConfigOverride,
      riskConfigOverride,
    });
    expect(requestBody.items[0]).toEqual({
      stock: getDemoMarketScreenResponse().items[0]?.stock,
    });
    expect(requestBody.items[0]).not.toHaveProperty('patternSummary');
  });
});
