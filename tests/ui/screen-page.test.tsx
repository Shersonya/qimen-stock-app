import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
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
import { getActivePool } from '@/lib/services/stock-pool';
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
  const previewPalace = qimenResponse.qimen.palaces[0];

  if (!previewPalace || !item.patternSummary) {
    throw new Error('Demo 筛选 fixture 需要排盘宫位和格局摘要。');
  }

  const primaryMatch = {
    name: '青龙返首',
    level: 'A' as const,
    weight: 10,
    meaning: '用于验证筛选结果到排盘预览的定位。',
    palaceId: previewPalace.position,
    palaceLabel: `${previewPalace.name}${previewPalace.position}宫`,
  };
  const itemWithCorePattern = {
    ...item,
    patternSummary: {
      ...item.patternSummary,
      corePatternsLabel: primaryMatch.name,
      matchedPatternNames: [primaryMatch.name],
      matches: [primaryMatch],
      palacePositions: [primaryMatch.palaceId],
    },
  };
  const responseWithCorePattern = {
    ...response,
    items: [itemWithCorePattern, ...response.items.slice(1)],
  };

  return {
    response: responseWithCorePattern,
    item: itemWithCorePattern,
    qimenResponse,
    primaryMatch,
    corePatternLabel: primaryMatch.name,
    corePatternTitle:
      primaryMatch.meaning,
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

function getFocusableElements(container: HTMLElement) {
  return Array.from(
    container.querySelectorAll<HTMLElement>(
      'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])',
    ),
  );
}

function getTwoStockPreviewCase() {
  const demo = getDemoScreenCase();
  const secondPayload = getDemoQimenResponse('600519');
  const secondPalace = secondPayload.qimen.palaces[0];

  if (!secondPalace || !demo.item.patternSummary) {
    throw new Error('双股票预览 fixture 缺少宫位或格局摘要。');
  }

  const secondMatch = {
    ...demo.primaryMatch,
    name: '飞鸟跌穴',
    palaceId: secondPalace.position,
    palaceLabel: `${secondPalace.name}${secondPalace.position}宫`,
  };
  const secondItem = {
    ...demo.item,
    stock: {
      ...demo.item.stock,
      code: '600519',
      name: '贵州茅台',
      market: 'SH' as const,
    },
    patternSummary: {
      ...demo.item.patternSummary,
      corePatternsLabel: secondMatch.name,
      matchedPatternNames: [secondMatch.name],
      matches: [secondMatch],
      palacePositions: [secondMatch.palaceId],
    },
  };
  const markFirstPalace = (
    payload: ReturnType<typeof getDemoQimenResponse>,
    star: string,
  ) => ({
    ...payload,
    qimen: {
      ...payload.qimen,
      palaces: payload.qimen.palaces.map((palace, index) =>
        index === 0 ? { ...palace, star } : palace,
      ),
    },
  });

  return {
    response: {
      ...demo.response,
      total: 2,
      items: [demo.item, secondItem],
    },
    firstItem: demo.item,
    firstPayload: markFirstPalace(demo.qimenResponse, '竞态A星'),
    secondItem,
    secondPayload: markFirstPalace(secondPayload, '竞态B星'),
  };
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

    await screen.findByText(/有吉气/);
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
        filters: expect.objectContaining({
          pattern: expect.objectContaining({
            names: expect.arrayContaining([expect.any(String)]),
          }),
        }),
        riskConfigOverride: expect.objectContaining({
          excludeInvalidCorePalaces: expect.any(Boolean),
          excludeTopEvilPatterns: expect.any(Boolean),
        }),
      }),
    );
  });

  it('starts the normal screen with enabled pattern filters so the first request is valid', async () => {
    const user = userEvent.setup();

    renderInWorkbench(<ScreenPageClient />);

    await screen.findByText(/有吉气/);
    await user.click(screen.getByRole('button', { name: '执行筛选' }));

    await waitFor(() => expect(mockedRequestMarketScreen).toHaveBeenCalledTimes(1));
    const request = mockedRequestMarketScreen.mock.calls[0]?.[0];

    expect(request?.filters?.pattern?.names?.length ?? 0).toBeGreaterThan(0);
    expect(screen.queryByText('MARKET_FILTER_REQUIRED')).not.toBeInTheDocument();
  });

  it('waits for the market gate and autostarts exactly once after it becomes ready', async () => {
    const dashboard = createDeferredPromise<ReturnType<typeof getDemoMarketDashboardResponse>>();

    mockedRequestMarketDashboard.mockReturnValueOnce(
      dashboard.promise as ReturnType<typeof mockedRequestMarketDashboard>,
    );

    renderInWorkbench(<ScreenPageClient autostart />);

    expect(screen.getByText(/正在读取市场状态/)).toBeInTheDocument();
    expect(mockedRequestMarketScreen).not.toHaveBeenCalled();

    dashboard.resolve(getDemoMarketDashboardResponse());

    expect(await screen.findByTestId('screen-result-table')).toBeInTheDocument();
    await waitFor(() => expect(mockedRequestMarketScreen).toHaveBeenCalledTimes(1));
  });

  it('fails safe when the market gate cannot load and only autostarts after explicit bypass', async () => {
    const user = userEvent.setup();

    mockedRequestMarketDashboard.mockRejectedValueOnce(new Error('market offline'));

    renderInWorkbench(<ScreenPageClient autostart />);

    await waitFor(() => expect(mockedRequestMarketDashboard).toHaveBeenCalledTimes(1));
    expect(await screen.findByRole('alert')).toHaveTextContent('市场状态读取失败');
    expect(mockedRequestMarketScreen).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: '不使用市场门控继续' }));

    expect(await screen.findByTestId('screen-result-table')).toBeInTheDocument();
    expect(mockedRequestMarketScreen).toHaveBeenCalledTimes(1);
    expect(mockedRequestMarketScreen).toHaveBeenCalledWith(
      expect.objectContaining({ marketSignal: undefined }),
    );
  });

  it('offers retry after a failed screen request', async () => {
    const user = userEvent.setup();

    mockedRequestMarketScreen
      .mockRejectedValueOnce(new Error('scan failed'))
      .mockResolvedValueOnce(getDemoMarketScreenResponse());

    renderInWorkbench(<ScreenPageClient />);

    await screen.findByText(/有吉气/);
    await user.click(screen.getByRole('button', { name: '执行筛选' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('筛选异常');
    await user.click(screen.getByRole('button', { name: '重试筛选' }));

    expect(await screen.findByTestId('screen-result-table')).toBeInTheDocument();
    expect(mockedRequestMarketScreen).toHaveBeenCalledTimes(2);
  });

  it('renders an actionable zero-result state', async () => {
    const user = userEvent.setup();
    const emptyResponse = {
      ...getDemoMarketScreenResponse(),
      total: 0,
      items: [],
    };

    mockedRequestMarketScreen.mockResolvedValue(emptyResponse);

    renderInWorkbench(<ScreenPageClient />);

    await screen.findByText(/有吉气/);
    await user.click(screen.getByRole('button', { name: '执行筛选' }));

    expect(await screen.findByText('当前条件未筛到标的')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '放宽条件' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '重置为默认条件' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '重试当前条件' })).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('adds one or selected result rows to an automatically created pool without duplicates', async () => {
    const user = userEvent.setup();
    const demo = getDemoScreenCase();

    renderInWorkbench(<ScreenPageClient />);

    await screen.findByText(/有吉气/);
    await user.click(screen.getByRole('button', { name: '执行筛选' }));
    await screen.findByTestId('screen-result-table');

    await user.click(
      screen.getByRole('button', { name: `加入股票池 ${demo.item.stock.code}` }),
    );

    expect(await screen.findByRole('status')).toHaveTextContent('已将 1 只股票加入策略观察池');
    expect(getActivePool()?.name).toBe('策略观察池');
    expect(getActivePool()?.stocks.filter((item) => item.stockCode === demo.item.stock.code)).toHaveLength(1);

    await user.click(screen.getByLabelText(`选择 ${demo.item.stock.code}`));
    await user.click(screen.getByRole('button', { name: '加入当前股票池（1）' }));

    expect(await screen.findByRole('status')).toHaveTextContent('所选标的均已在策略观察池中');
    expect(getActivePool()?.stocks.filter((item) => item.stockCode === demo.item.stock.code)).toHaveLength(1);
  });

  it('cancels an in-flight scan and ignores its late response', async () => {
    const user = userEvent.setup();
    const deferred = createDeferredPromise<ReturnType<typeof getDemoMarketScreenResponse>>();

    mockedRequestMarketScreen.mockReturnValueOnce(
      deferred.promise as ReturnType<typeof mockedRequestMarketScreen>,
    );

    renderInWorkbench(<ScreenPageClient />);

    await screen.findByText(/有吉气/);
    await user.click(screen.getByRole('button', { name: '执行筛选' }));
    await user.click(await screen.findByRole('button', { name: '取消本次筛选' }));

    expect(screen.getByRole('button', { name: '执行筛选' })).toBeEnabled();
    deferred.resolve(getDemoMarketScreenResponse());

    await waitFor(() => expect(screen.queryByTestId('screen-result-table')).not.toBeInTheDocument());
    expect(screen.getByText('本次筛选已取消，迟到结果不会覆盖页面。')).toBeInTheDocument();
  });

  it('uses accessible table cells and does not expose a fake core-pattern button', async () => {
    const user = userEvent.setup();
    const response = getDemoMarketScreenResponse();
    const firstItem = response.items[0];

    if (!firstItem) {
      throw new Error('Demo 筛选 fixture 至少需要一只股票。');
    }

    mockedRequestMarketScreen.mockResolvedValueOnce({
      ...response,
      items: [
        {
          ...firstItem,
          patternSummary: firstItem.patternSummary
            ? {
                ...firstItem.patternSummary,
                corePatternsLabel: '',
                matches: [],
              }
            : undefined,
        },
      ],
      total: 1,
    });

    renderInWorkbench(<ScreenPageClient />);

    await screen.findByText(/有吉气/);
    await user.click(screen.getByRole('button', { name: '执行筛选' }));

    const table = await screen.findByRole('table', { name: '筛选结果' });
    expect(within(table).getAllByRole('columnheader')).toHaveLength(6);
    expect(within(table).getAllByRole('cell').length).toBeGreaterThan(0);
    expect(screen.getByLabelText(`选择 ${firstItem.stock.code}`)).toBeInTheDocument();
    expect(screen.getByText('未识别核心吉格')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '--' })).not.toBeInTheDocument();
  });

  it('traps focus in the mobile filter drawer, hides the background, and restores focus on Escape', async () => {
    const user = userEvent.setup();

    mockMatchMedia(true);
    renderInWorkbench(<ScreenPageClient />);

    const trigger = await screen.findByRole('button', { name: '调整筛选条件' });
    await user.click(trigger);

    const dialog = await screen.findByRole('dialog', { name: '调整筛选条件' });
    const closeButton = within(dialog).getByRole('button', { name: '完成' });
    const background = screen.getByTestId('screen-page-background');
    const sidebar = screen.getByTestId('workbench-sidebar');

    await waitFor(() => expect(closeButton).toHaveFocus());
    expect(background).toHaveAttribute('inert');
    expect(background).toHaveAttribute('aria-hidden', 'true');
    expect(sidebar).toHaveAttribute('inert');
    expect(sidebar).toHaveAttribute('aria-hidden', 'true');

    const focusableElements = getFocusableElements(dialog);
    const lastElement = focusableElements.at(-1);

    if (!lastElement) {
      throw new Error('筛选抽屉至少需要一个可聚焦元素。');
    }

    lastElement.focus();
    await user.tab();
    expect(closeButton).toHaveFocus();

    closeButton.focus();
    await user.tab({ shift: true });
    expect(lastElement).toHaveFocus();

    await user.keyboard('{Escape}');

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
    expect(background).not.toHaveAttribute('inert');
    expect(background).not.toHaveAttribute('aria-hidden');
    expect(sidebar).not.toHaveAttribute('inert');
    expect(sidebar).not.toHaveAttribute('aria-hidden');
  });

  it('manages initial focus and restores each preview and advanced drawer trigger', async () => {
    const user = userEvent.setup();
    const demo = getDemoScreenCase();

    mockedRequestMarketScreen.mockResolvedValueOnce(demo.response);
    mockedRequestQimenAnalysis.mockResolvedValueOnce(demo.qimenResponse);

    renderInWorkbench(<ScreenPageClient />);

    const advancedTrigger = screen.getByRole('button', { name: '高级权重设置' });
    await user.click(advancedTrigger);

    const advancedDialog = await screen.findByRole('dialog', { name: '高级权重设置' });
    const advancedClose = within(advancedDialog).getByRole('button', { name: '关闭' });
    await waitFor(() => expect(advancedClose).toHaveFocus());

    const advancedFocusable = getFocusableElements(advancedDialog);
    const advancedLast = advancedFocusable.at(-1);
    if (!advancedLast) {
      throw new Error('高级设置抽屉至少需要一个可聚焦元素。');
    }
    advancedLast.focus();
    await user.tab();
    expect(advancedClose).toHaveFocus();

    await user.click(advancedClose);
    await waitFor(() => expect(advancedTrigger).toHaveFocus());

    await screen.findByText(/有吉气/);
    await user.click(screen.getByRole('button', { name: '执行筛选' }));
    const previewTrigger = await screen.findByRole('button', {
      name: demo.corePatternLabel,
    });
    await user.click(previewTrigger);

    const previewDialog = await screen.findByRole('dialog', { name: '排盘预览' });
    const previewClose = within(previewDialog).getByRole('button', { name: '关闭' });
    await waitFor(() => expect(previewClose).toHaveFocus());
    expect(screen.getByTestId('screen-page-background')).toHaveAttribute('inert');

    await user.keyboard('{Escape}');

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(previewTrigger).toHaveFocus();
  });

  it('clears the previous preview payload immediately when opening another stock', async () => {
    const user = userEvent.setup();
    const previewCase = getTwoStockPreviewCase();
    const secondDeferred = createDeferredPromise<typeof previewCase.secondPayload>();

    mockedRequestMarketScreen.mockResolvedValueOnce(previewCase.response);
    mockedRequestQimenAnalysis.mockImplementation(({ stockCode }) =>
      stockCode === previewCase.firstItem.stock.code
        ? Promise.resolve(previewCase.firstPayload)
        : secondDeferred.promise,
    );

    renderInWorkbench(<ScreenPageClient />);
    await screen.findByText(/有吉气/);
    await user.click(screen.getByRole('button', { name: '执行筛选' }));

    await user.click(
      await screen.findByRole('button', {
        name: previewCase.firstItem.patternSummary?.corePatternsLabel,
      }),
    );
    expect((await screen.findAllByLabelText(/竞态A星/)).length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: '关闭' }));

    await user.click(
      screen.getByRole('button', {
        name: previewCase.secondItem.patternSummary.corePatternsLabel,
      }),
    );

    expect(await screen.findByTestId('screen-preview-progress')).toBeInTheDocument();
    expect(screen.queryAllByLabelText(/竞态A星/)).toHaveLength(0);

    await act(async () => {
      secondDeferred.resolve(previewCase.secondPayload);
      await secondDeferred.promise;
    });
    expect((await screen.findAllByLabelText(/竞态B星/)).length).toBeGreaterThan(0);
  });

  it('ignores a late preview response after switching to another stock', async () => {
    const user = userEvent.setup();
    const previewCase = getTwoStockPreviewCase();
    const firstDeferred = createDeferredPromise<typeof previewCase.firstPayload>();
    const secondDeferred = createDeferredPromise<typeof previewCase.secondPayload>();

    mockedRequestMarketScreen.mockResolvedValueOnce(previewCase.response);
    mockedRequestQimenAnalysis.mockImplementation(({ stockCode }) =>
      stockCode === previewCase.firstItem.stock.code
        ? firstDeferred.promise
        : secondDeferred.promise,
    );

    renderInWorkbench(<ScreenPageClient />);
    await screen.findByText(/有吉气/);
    await user.click(screen.getByRole('button', { name: '执行筛选' }));

    await user.click(
      await screen.findByRole('button', {
        name: previewCase.firstItem.patternSummary?.corePatternsLabel,
      }),
    );
    await user.click(screen.getByRole('button', { name: '关闭' }));
    await user.click(
      screen.getByRole('button', {
        name: previewCase.secondItem.patternSummary.corePatternsLabel,
      }),
    );

    await act(async () => {
      firstDeferred.resolve(previewCase.firstPayload);
      await firstDeferred.promise;
    });

    expect(screen.getByTestId('screen-preview-progress')).toBeInTheDocument();
    expect(screen.queryAllByLabelText(/竞态A星/)).toHaveLength(0);

    await act(async () => {
      secondDeferred.resolve(previewCase.secondPayload);
      await secondDeferred.promise;
    });

    expect((await screen.findAllByLabelText(/竞态B星/)).length).toBeGreaterThan(0);
    expect(screen.queryAllByLabelText(/竞态A星/)).toHaveLength(0);
  });

  it('renders mobile result cards and the mobile palace explorer preview', async () => {
    const user = userEvent.setup();
    const demo = getDemoScreenCase();

    mockedRequestMarketScreen.mockResolvedValueOnce(demo.response);
    mockedRequestQimenAnalysis.mockResolvedValueOnce(demo.qimenResponse);

    mockMatchMedia(true);
    renderInWorkbench(<ScreenPageClient />);

    expect(await screen.findByTestId('screen-mobile-filter-summary')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '调整筛选条件' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '执行筛选' })).toBeInTheDocument();
    await screen.findByText(/有吉气/);

    fireEvent.keyDown(window, { key: 'F5' });

    expect(await screen.findByTestId('screen-result-mobile-list')).toBeInTheDocument();
    expect(screen.queryByTestId('screen-result-table')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '调整筛选条件' }));
    const filterPanel = within(screen.getByRole('dialog', { name: '调整筛选条件' }))
      .getByTestId('screen-filter-panel');
    expect(filterPanel).not.toHaveClass(
      'workbench-sticky-panel',
    );
    await user.click(screen.getByRole('button', { name: '完成' }));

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

    await screen.findByText(/有吉气/);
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

    await screen.findByText(/有吉气/);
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
