import { render, screen, fireEvent } from '@testing-library/react';
import { HistoryExplorer } from '@/components/HistoryExplorer';
import { requestHistory, requestQimenAnalysis } from '@/lib/client-api';
import { getDemoQimenResponse } from '@/lib/demo-fixtures';
jest.mock('@/lib/client-api', () => ({
  requestHistory: jest.fn(),
  requestQimenAnalysis: jest.fn(),
}));
it('loads only on demand, uses the selected trading date and hides a previous chart on change', async () => {
  const rows = ['2026-01-06', '2026-01-07'].map((tradeDate) => ({
    tradeDate,
    open: 2,
    high: 4,
    low: 1,
    close: 3,
    volume: 1,
    amount: 2,
  }));
  jest.mocked(requestHistory).mockResolvedValue(rows);
  jest
    .mocked(requestQimenAnalysis)
    .mockResolvedValue(getDemoQimenResponse('600519'));
  render(<HistoryExplorer code="600519" />);
  expect(requestHistory).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('查看日线与历史时刻盘'));
  const slider = await screen.findByRole('slider');
  fireEvent.change(slider, { target: { value: '0' } });
  fireEvent.click(screen.getByText('查看当日 09:30 盘'));
  expect(requestQimenAnalysis).toHaveBeenCalledWith({
    stockCode: '600519',
    analysisTime: '2026-01-06T09:30:00+08:00',
  });
  expect(await screen.findByText(/仅供对照/)).toBeVisible();
  fireEvent.change(slider, { target: { value: '1' } });
  expect(screen.queryByText(/仅供对照/)).toBeNull();
});
