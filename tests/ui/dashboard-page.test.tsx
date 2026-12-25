import { fireEvent, screen, waitFor, within } from '@testing-library/react';

import { DashboardPageClient } from '@/components/DashboardPageClient';
import { requestMarketDashboard } from '@/lib/client-api';
import { getDemoMarketDashboardResponse } from '@/lib/demo-fixtures';
import { renderInWorkbench } from '@/tests/ui/render-workbench';

const mockPush = jest.fn();
const mockPathname = jest.fn(() => '/');

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush }),
  usePathname: () => mockPathname(),
}));

jest.mock('@/lib/client-api', () => ({
  requestMarketDashboard: jest.fn(),
  requestMarketScreen: jest.fn(),
  requestQimenAnalysis: jest.fn(),
}));

const mockedRequestMarketDashboard = jest.mocked(requestMarketDashboard);

function createDeferredPromise<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((nextResolve, nextReject) => {
    resolve = nextResolve;
    reject = nextReject;
  });

  return { promise, resolve, reject };
}

describe('DashboardPageClient', () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockPush.mockReset();
    mockPathname.mockReturnValue('/');
    mockedRequestMarketDashboard.mockReset();
    mockedRequestMarketDashboard.mockResolvedValue(getDemoMarketDashboardResponse());
  });

  it('renders the dashboard with seven-item navigation and shortcut help', async () => {
    renderInWorkbench(<DashboardPageClient />);

    expect(await screen.findByText('有吉气')).toBeInTheDocument();

    const nav = screen.getByRole('navigation', { name: '主导航' });
    const navLinks = within(nav).getAllByRole('link');

    expect(navLinks).toHaveLength(7);
    expect(navLinks.map((link) => link.getAttribute('aria-label'))).toEqual([
      '市场仪表盘',
      '吉格筛选',
      '策略选股',
      'A股缠论',
      '股票池',
      '个股诊断',
      '系统设置',
    ]);

    expect(screen.getByTestId('dashboard-heat-chart')).toBeInTheDocument();
    expect(screen.getByTestId('dashboard-sector-chart')).toBeInTheDocument();
    expect(screen.getByTestId('dashboard-decision-summary')).toHaveTextContent('市场允许筛选');
    expect(screen.getByTestId('dashboard-decision-summary')).toHaveTextContent('策略建议可用');
    expect(screen.getByTestId('dashboard-dragon-head-card')).toHaveTextContent('策略建议可用');
    expect(screen.getByTestId('dashboard-top-stocks')).toHaveTextContent('平安银行');
    expect(screen.getByTestId('dashboard-top-stocks')).toHaveTextContent('基于上市时刻盘');
    expect(
      screen.getAllByRole('link', { name: '按默认条件开始筛选' })[0],
    ).toHaveAttribute('href', '/screen?autostart=1');

    fireEvent.keyDown(window, { key: '?' });

    expect(await screen.findByRole('dialog')).toHaveTextContent('键盘高效操作');
  });

  it('loads market data through the dashboard API wrapper', async () => {
    renderInWorkbench(<DashboardPageClient />);

    await waitFor(() => {
      expect(mockedRequestMarketDashboard).toHaveBeenCalled();
    });
    expect(mockedRequestMarketDashboard).toHaveBeenCalledTimes(1);
  });

  it('shows estimated progress before the dashboard request resolves', async () => {
    const deferred = createDeferredPromise<ReturnType<typeof getDemoMarketDashboardResponse>>();

    mockedRequestMarketDashboard.mockReturnValueOnce(
      deferred.promise as ReturnType<typeof mockedRequestMarketDashboard>,
    );

    renderInWorkbench(<DashboardPageClient />);

    expect(await screen.findByTestId('dashboard-progress')).toHaveTextContent('预计 4-8 秒');

    deferred.resolve(getDemoMarketDashboardResponse());

    expect(await screen.findByText('有吉气')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByTestId('dashboard-progress')).not.toBeInTheDocument();
    });
  });

  it('retries the initial dashboard request after a recoverable error', async () => {
    mockedRequestMarketDashboard
      .mockRejectedValueOnce(new Error('暂时不可用'))
      .mockResolvedValueOnce(getDemoMarketDashboardResponse());

    renderInWorkbench(<DashboardPageClient />);

    const retryButton = await screen.findByRole('button', { name: '重新加载仪表盘' });
    fireEvent.click(retryButton);

    expect(await screen.findByText('有吉气')).toBeInTheDocument();
    expect(mockedRequestMarketDashboard).toHaveBeenCalledTimes(2);
  });
});
