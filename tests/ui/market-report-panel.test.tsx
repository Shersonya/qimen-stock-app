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
        page={2}
        pageSize={getDemoMarketScreenResponse().items.length}
        patternConfigOverride={patternConfigOverride}
        riskConfigOverride={riskConfigOverride}
        total={50}
      />,
    );

    expect(screen.getByText(/当前页 1 只 \/ 全部 50 只/)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: '导出当前页 CSV（1 只）' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: '导出当前页 PDF（1 只）' }),
    ).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('历史验证窗口'), '20');
    await user.click(
      screen.getByRole('button', { name: '运行当前页历史验证（1 只）' }),
    );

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

  it('retries a failed current-page historical validation', async () => {
    const user = userEvent.setup();
    const payload = getDemoBacktestResponse();

    global.fetch = jest
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({
        ok: true,
        json: async () => payload,
      }) as typeof fetch;

    renderInWorkbench(
      <MarketReportPanel
        filters={null}
        items={getDemoMarketScreenResponse().items}
        page={1}
        pageSize={2}
        total={20}
      />,
    );

    await user.click(
      screen.getByRole('button', { name: '运行当前页历史验证（1 只）' }),
    );

    expect(await screen.findByRole('alert')).toHaveTextContent('历史验证异常');
    await user.click(screen.getByRole('button', { name: '重试历史验证' }));

    expect(await screen.findByTestId('backtest-summary')).toBeInTheDocument();
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });
});
