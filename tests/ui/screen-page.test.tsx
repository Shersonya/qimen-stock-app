import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { ScreenPageClient } from '@/components/ScreenPageClient';
import {
  requestMarketDashboard,
  requestMarketScreen,
  requestQimenAnalysis,
} from '@/lib/client-api';
import {
  getDemoMarketDashboardResponse,
  getDemoMarketScreenResponse,
  getDemoQimenResponse,
} from '@/lib/demo-fixtures';
import { createDefaultWorkspaceSettings } from '@/lib/workspace-settings';
import { renderInWorkbench } from '@/tests/ui/render-workbench';

const mockPush = jest.fn();
const mockPathname = jest.fn(() => '/screen');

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
const mockedRequestMarketScreen = jest.mocked(requestMarketScreen);
const mockedRequestQimenAnalysis = jest.mocked(requestQimenAnalysis);

function getDemoScreenCase() {
  const response = getDemoMarketScreenResponse();
  const item = response.items[0];

  if (!item) {
    throw new Error('Demo 筛选 fixture 至少需要一只股票。');
  }

  const qimenResponse = getDemoQimenResponse(item.stock.code);
  const primaryMatch = item.patternSummary?.matches[0];

  return {
    response,
    item,
    qimenResponse,
    primaryMatch,
    corePatternLabel: item.patternSummary?.corePatternsLabel || '--',
    corePatternTitle:
      primaryMatch?.meaning ?? item.patternSummary?.summary ?? '当前暂无说明',
  };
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

function mockMatchMedia(matches: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: jest.fn().mockImplementation((query: string) => ({
      matches,
      media: query,
      onchange: null,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      addListener: jest.fn(),
      removeListener: jest.fn(),
      dispatchEvent: jest.fn(),
    })),
  });
}

describe('ScreenPageClient', () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockPush.mockReset();
    mockPathname.mockReturnValue('/screen');
    mockMatchMedia(false);
    mockedRequestMarketDashboard.mockReset();
    mockedRequestMarketScreen.mockReset();
    mockedRequestQimenAnalysis.mockReset();
    mockedRequestMarketDashboard.mockResolvedValue(getDemoMarketDashboardResponse());
    mockedRequestMarketScreen.mockResolvedValue(getDemoMarketScreenResponse());
    mockedRequestQimenAnalysis.mockResolvedValue(getDemoQimenResponse('000001'));
  });

  it('supports primary hotkey search, result highlighting, preview drawer, and deep diagnosis links', async () => {
    const user = userEvent.setup();
    const demo = getDemoScreenCase();
    const rating = demo.item.patternSummary?.rating ?? 'C';
    const expectedRatingBackground =
      createDefaultWorkspaceSettings().visual.ratingColors[rating];

    mockedRequestMarketScreen.mockResolvedValueOnce(demo.response);
    mockedRequestQimenAnalysis.mockResolvedValueOnce(demo.qimenResponse);

    renderInWorkbench(<ScreenPageClient />);

    fireEvent.keyDown(window, { key: 'F5' });

    expect(await screen.findByTestId('screen-result-table')).toBeInTheDocument();
    expect(mockedRequestMarketScreen).toHaveBeenCalledTimes(1);

    const resultRow = screen
      .getByText(`${demo.item.stock.code} / ${demo.item.stock.name}`)
      .closest('[role="row"]');

    if (!(resultRow instanceof HTMLElement)) {
      throw new Error('Demo 筛选结果行未渲染。');
    }

    expect(within(resultRow).getByText(rating)).toBeInTheDocument();
    expect(resultRow).toHaveStyle({ background: expectedRatingBackground });

    const corePatternButton = screen.getByRole('button', {
      name: demo.corePatternLabel,
    });

    expect(corePatternButton).toHaveAttribute('title', demo.corePatternTitle);

    await user.click(corePatternButton);

    const dialog = await screen.findByRole('dialog');

    expect(dialog).toHaveTextContent('看图筛选');
    expect(mockedRequestQimenAnalysis).toHaveBeenCalledWith(
      expect.objectContaining({ stockCode: demo.item.stock.code }),
    );
    expect(
      await screen.findByText(/当前高亮宫位会与点击的核心吉格保持同步/),
    ).toBeInTheDocument();

    const desktopPalaceCards = within(dialog).getAllByTestId('qimen-palace');

    if (demo.primaryMatch) {
      const expectedPalace = demo.qimenResponse.qimen.palaces.find(
        (palace) => palace.position === demo.primaryMatch?.palaceId,
      );

      if (!expectedPalace) {
        throw new Error('Demo 核心格局宫位与排盘 fixture 不一致。');
      }

      const highlightedCard = desktopPalaceCards.find(
        (card) => card.getAttribute('aria-label') === `${expectedPalace.name}宫 ${expectedPalace.star}`,
      );

      expect(highlightedCard).toHaveAttribute('aria-pressed', 'true');
    } else {
      expect(
        desktopPalaceCards.every((card) => card.getAttribute('aria-pressed') === 'false'),
      ).toBe(true);
    }

    fireEvent.keyDown(window, { key: 'Escape' });

    await waitFor(() => {
      expect(screen.queryByText('当前高亮宫位会与点击的核心吉格保持同步')).not.toBeInTheDocument();
    });

    expect(screen.getByRole('link', { name: '深度诊断' })).toHaveAttribute(
      'target',
      '_blank',
    );
    expect(screen.getByText('策略验证')).toBeInTheDocument();
    expect(mockedRequestMarketScreen).toHaveBeenCalledWith(
      expect.objectContaining({
        riskConfigOverride: expect.objectContaining({
          excludeInvalidCorePalaces: expect.any(Boolean),
          excludeTopEvilPatterns: expect.any(Boolean),
        }),
      }),
    );
  });

  it('renders mobile result cards and the mobile palace explorer preview', async () => {
    const user = userEvent.setup();
    const demo = getDemoScreenCase();

    mockedRequestMarketScreen.mockResolvedValueOnce(demo.response);
    mockedRequestQimenAnalysis.mockResolvedValueOnce(demo.qimenResponse);

    mockMatchMedia(true);
    renderInWorkbench(<ScreenPageClient />);

    fireEvent.keyDown(window, { key: 'F5' });

    expect(await screen.findByTestId('screen-result-mobile-list')).toBeInTheDocument();
    expect(screen.queryByTestId('screen-result-table')).not.toBeInTheDocument();
    expect(screen.getByTestId('screen-filter-panel')).not.toHaveClass(
      'workbench-sticky-panel',
    );

    const corePatternButton = screen.getByRole('button', {
      name: demo.corePatternLabel,
    });

    await user.click(corePatternButton);

    expect(await screen.findByTestId('screen-preview-mobile-layout')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toHaveTextContent(
      '当前高亮宫位会与点击的核心吉格保持同步',
    );

    const targetAnnotation =
      demo.qimenResponse.patternAnalysis.palaceAnnotations.find(
        (annotation) => annotation.patternNames.length > 0,
      ) ??
      demo.qimenResponse.patternAnalysis.palaceAnnotations.find(
        (annotation) => annotation.invalidReasons.length > 0,
      ) ??
      demo.qimenResponse.patternAnalysis.palaceAnnotations[0];

    if (!targetAnnotation) {
      throw new Error('Demo 排盘 fixture 至少需要一个宫位注释。');
    }

    const targetPalaceIndex = demo.qimenResponse.qimen.palaces.findIndex(
      (palace) => palace.position === targetAnnotation.palacePosition,
    );
    const mobilePalaceCards = screen.getAllByTestId('screen-preview-mobile-palace');
    const targetPalaceCard = mobilePalaceCards[targetPalaceIndex];

    if (!targetPalaceCard) {
      throw new Error('Demo 排盘宫位与移动端九宫卡片未对齐。');
    }

    await user.click(targetPalaceCard);

    expect(targetPalaceCard).toHaveAttribute('aria-pressed', 'true');
    const detailCard = screen.getByTestId('screen-preview-mobile-detail-card');
    for (const patternName of targetAnnotation.patternNames) {
      expect(within(detailCard).getByRole('button', { name: patternName })).toBeInTheDocument();
    }
    if (targetAnnotation.invalidReasons.length > 0) {
      expect(detailCard).toHaveTextContent(
        `失效: ${targetAnnotation.invalidReasons.join('/')}`,
      );
    }
  });

  it('shows estimated progress while loading the mobile preview board', async () => {
    const user = userEvent.setup();
    const demo = getDemoScreenCase();
    const deferred = createDeferredPromise<ReturnType<typeof getDemoQimenResponse>>();

    mockedRequestMarketScreen.mockResolvedValueOnce(demo.response);

    mockMatchMedia(true);
    mockedRequestQimenAnalysis.mockReturnValueOnce(
      deferred.promise as ReturnType<typeof mockedRequestQimenAnalysis>,
    );

    renderInWorkbench(<ScreenPageClient />);

    fireEvent.keyDown(window, { key: 'F5' });
    expect(await screen.findByTestId('screen-result-mobile-list')).toBeInTheDocument();

    const corePatternButton = screen.getByRole('button', {
      name: demo.corePatternLabel,
    });

    await user.click(corePatternButton);

    expect(await screen.findByTestId('screen-preview-progress')).toHaveTextContent('预计 1-3 秒');

    deferred.resolve(demo.qimenResponse);

    expect(await screen.findByTestId('screen-preview-mobile-layout')).toBeInTheDocument();
  });

  it('shows estimated progress on the first screen request before results return', async () => {
    const deferred = createDeferredPromise<ReturnType<typeof getDemoMarketScreenResponse>>();

    mockedRequestMarketScreen.mockReturnValueOnce(
      deferred.promise as ReturnType<typeof mockedRequestMarketScreen>,
    );

    renderInWorkbench(<ScreenPageClient />);

    fireEvent.keyDown(window, { key: 'F5' });

    expect(await screen.findByTestId('screen-progress')).toHaveTextContent('预计 6-12 秒');
    expect(screen.queryByTestId('screen-result-table')).not.toBeInTheDocument();

    deferred.resolve(getDemoMarketScreenResponse());

    expect(await screen.findByTestId('screen-result-table')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByTestId('screen-progress')).not.toBeInTheDocument();
    });
  });

  it('renders the advanced pattern drawer as stacked mobile cards on mobile', async () => {
    const user = userEvent.setup();

    mockMatchMedia(true);
    renderInWorkbench(<ScreenPageClient />);

    await user.click(screen.getByRole('button', { name: '高级权重设置' }));

    const dialog = await screen.findByRole('dialog');
    const mobileList = within(dialog).getByTestId('screen-advanced-mobile-list');

    expect(mobileList).toBeInTheDocument();
    expect(within(mobileList).getAllByRole('checkbox').length).toBeGreaterThan(0);
    expect(within(mobileList).getAllByRole('spinbutton').length).toBeGreaterThan(0);
    expect(within(mobileList).getAllByRole('combobox').length).toBeGreaterThan(0);
    expect(within(dialog).queryByRole('table')).not.toBeInTheDocument();
  });
});
