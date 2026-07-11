import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { DiagnosisReportPageClient } from '@/components/DiagnosisReportPageClient';
import { DiagnosisSearchPageClient } from '@/components/DiagnosisSearchPageClient';
import { requestQimenAnalysis } from '@/lib/client-api';
import { getDemoQimenResponse } from '@/lib/demo-fixtures';
import { renderInWorkbench } from '@/tests/ui/render-workbench';

const mockPush = jest.fn();
const mockPathname = jest.fn(() => '/diagnosis');
const mockSearchParams = jest.fn(() => new URLSearchParams());

function setViewportWidth(width: number) {
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    value: width,
    writable: true,
  });
  window.dispatchEvent(new Event('resize'));
}

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush }),
  usePathname: () => mockPathname(),
  useSearchParams: () => mockSearchParams(),
}));

jest.mock('@/lib/client-api', () => ({
  requestMarketDashboard: jest.fn(),
  requestMarketScreen: jest.fn(),
  requestQimenAnalysis: jest.fn(),
}));

const mockedRequestQimenAnalysis = jest.mocked(requestQimenAnalysis);

function getDemoDiagnosisCase() {
  const response = getDemoQimenResponse('600519');

  if (!response.deepDiagnosis) {
    throw new Error('Demo 诊断 fixture 必须包含深度诊断。');
  }

  return {
    response,
    diagnosis: response.deepDiagnosis,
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

describe('Diagnosis pages', () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockPush.mockReset();
    mockPathname.mockReturnValue('/diagnosis');
    mockSearchParams.mockReturnValue(new URLSearchParams());
    mockedRequestQimenAnalysis.mockReset();
    mockedRequestQimenAnalysis.mockResolvedValue(getDemoQimenResponse('600519'));
    setViewportWidth(1024);
  });

  it('opens the selected stock report from the diagnosis entry page', async () => {
    const user = userEvent.setup();

    renderInWorkbench(<DiagnosisSearchPageClient />);

    await user.click(screen.getByRole('button', { name: '打开诊断报告' }));

    expect(mockPush).toHaveBeenCalledWith('/diagnosis/600519?from=%2Fdiagnosis');
  });

  it('retries a failed initial diagnosis request', async () => {
    const user = userEvent.setup();

    mockedRequestQimenAnalysis
      .mockRejectedValueOnce(new Error('暂时不可用'))
      .mockResolvedValueOnce(getDemoQimenResponse('600519'));
    mockPathname.mockReturnValue('/diagnosis/600519');

    renderInWorkbench(<DiagnosisReportPageClient stockCode="600519" />);

    await user.click(await screen.findByRole('button', { name: '重新生成诊断' }));

    expect(await screen.findByTestId('diagnosis-conclusion-first')).toBeInTheDocument();
    expect(mockedRequestQimenAnalysis).toHaveBeenCalledTimes(2);
  });

  it('renders the five-step report, auxiliary view, and PDF export flow', async () => {
    const user = userEvent.setup();
    const demo = getDemoDiagnosisCase();

    mockedRequestQimenAnalysis.mockResolvedValueOnce(demo.response);

    mockPathname.mockReturnValue('/diagnosis/600519');

    renderInWorkbench(<DiagnosisReportPageClient stockCode="600519" />);

    const conclusion = await screen.findByTestId('diagnosis-conclusion-first');

    expect(conclusion).toHaveTextContent(`行动倾向 ${demo.diagnosis.actionLabel}`);
    expect(conclusion).toHaveTextContent(`风险 ${demo.diagnosis.riskLevel}`);
    expect(conclusion).toHaveTextContent(
      `规则评分 ${demo.diagnosis.successProbability}/100`,
    );
    expect(conclusion).toHaveTextContent('不是胜率');
    expect(within(conclusion).getAllByRole('listitem')).toHaveLength(3);
    demo.diagnosis.decisionRationale.slice(0, 3).forEach((item) => {
      expect(within(conclusion).getByText(item)).toBeInTheDocument();
    });

    expect(await screen.findByText('全局定调')).toBeInTheDocument();
    expect(screen.getByText('用神定位')).toBeInTheDocument();
    expect(screen.getByText('三宫深度解析')).toBeInTheDocument();
    expect(screen.getByText('结构研判')).toBeInTheDocument();
    expect(screen.getByText('最终建议')).toBeInTheDocument();
    expect(
      screen.getAllByText(`规则评分 ${demo.diagnosis.successProbability}/100`),
    ).toHaveLength(2);
    expect(screen.getAllByText(`风险 ${demo.diagnosis.riskLevel}`)).toHaveLength(2);
    expect(screen.getByText(demo.diagnosis.note)).toBeInTheDocument();

    const desktopBoard = screen.getByTestId('diagnosis-palace-grid');
    expect(
      conclusion.compareDocumentPosition(desktopBoard) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    const stepNavigation = screen.getByRole('navigation', {
      name: '诊断五步导航',
    });
    const stepLinks = within(stepNavigation).getAllByRole('link');
    expect(stepLinks).toHaveLength(5);
    expect(stepLinks.map((link) => link.getAttribute('href'))).toEqual([
      '#diagnosis-step-1',
      '#diagnosis-step-2',
      '#diagnosis-step-3',
      '#diagnosis-step-4',
      '#diagnosis-step-5',
    ]);

    const reportTab = screen.getByRole('tab', { name: '诊断报告' });
    const auxiliaryTab = screen.getByRole('tab', { name: '辅助视角' });
    expect(reportTab).toHaveAttribute('id', 'diagnosis-report-tab');
    expect(reportTab).toHaveAttribute('aria-controls', 'diagnosis-report-panel');
    expect(reportTab).toHaveAttribute('tabindex', '0');
    expect(auxiliaryTab).toHaveAttribute('tabindex', '-1');
    expect(document.getElementById('diagnosis-report-panel')).not.toHaveAttribute('hidden');
    expect(document.getElementById('diagnosis-auxiliary-panel')).toHaveAttribute('hidden');

    reportTab.focus();
    fireEvent.keyDown(reportTab, { key: 'ArrowRight' });
    expect(auxiliaryTab).toHaveFocus();
    expect(auxiliaryTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel')).toHaveAttribute(
      'aria-labelledby',
      'diagnosis-auxiliary-tab',
    );

    fireEvent.keyDown(auxiliaryTab, { key: 'Home' });
    expect(reportTab).toHaveFocus();
    expect(reportTab).toHaveAttribute('aria-selected', 'true');

    fireEvent.keyDown(reportTab, { key: 'End' });
    expect(auxiliaryTab).toHaveFocus();
    fireEvent.keyDown(auxiliaryTab, { key: 'ArrowLeft' });
    expect(reportTab).toHaveFocus();
    expect(reportTab).toHaveAttribute('aria-selected', 'true');

    await user.click(screen.getByRole('tab', { name: '辅助视角' }));

    expect(await screen.findByTestId('diagnosis-aux-view')).toBeInTheDocument();
    expect(screen.getByTestId('reference-board-panel')).toBeInTheDocument();
    expect(screen.getByTestId('diagnosis-palace-grid')).toHaveAttribute(
      'data-grid-layout',
      'expanded-palace-grid',
    );
    expect(screen.getByTestId('reference-desktop-grid')).toHaveAttribute(
      'data-grid-layout',
      'expanded-palace-grid',
    );
    expect(screen.getByTestId('diagnosis-palace-grid').className).toContain(
      '[grid-template-columns:repeat(3,minmax(0,1fr))]',
    );
    expect(screen.getByTestId('diagnosis-palace-grid').className).toContain(
      '[grid-template-rows:repeat(3,minmax(14rem,auto))]',
    );
    expect(screen.getByTestId('reference-desktop-grid').className).toContain(
      '[grid-template-columns:repeat(3,minmax(0,1fr))]',
    );
    expect(screen.getByTestId('reference-desktop-grid').className).toContain(
      '[grid-template-rows:repeat(3,minmax(14rem,auto))]',
    );
    expect(screen.queryByTestId('reference-board-grid')).not.toBeInTheDocument();

    const palaceSelectionButtons = within(desktopBoard).getAllByTestId('qimen-palace');
    expect(
      palaceSelectionButtons.every(
        (button) => button.tagName === 'BUTTON' && button.querySelector('button') === null,
      ),
    ).toBe(true);

    await user.click(screen.getByRole('tab', { name: '诊断报告' }));
    await user.click(screen.getByRole('button', { name: '导出 PDF' }));

    const printFrame = await screen.findByTestId('diagnosis-print-frame');
    expect(printFrame).toHaveAttribute('title', '贵州茅台-奇门诊断报告');
    expect(printFrame).toHaveAttribute('aria-hidden', 'true');
  });

  it('renders the mobile palace explorer on compact screens', async () => {
    const user = userEvent.setup();
    const demo = getDemoDiagnosisCase();

    mockedRequestQimenAnalysis.mockResolvedValueOnce(demo.response);

    setViewportWidth(375);

    renderInWorkbench(<DiagnosisReportPageClient stockCode="600519" />);

    expect(await screen.findByTestId('diagnosis-mobile-layout')).toBeInTheDocument();
    expect(screen.getByTestId('diagnosis-mobile-overview')).toBeInTheDocument();
    expect(screen.getByTestId('diagnosis-mobile-detail-card')).toBeInTheDocument();
    expect(screen.queryByTestId('diagnosis-palace-grid')).not.toBeInTheDocument();

    const patternAnnotation = demo.response.patternAnalysis.palaceAnnotations.find(
      (annotation) => annotation.patternNames.length > 0,
    );

    if (!patternAnnotation) {
      throw new Error('Demo 诊断 fixture 至少需要一个吉格宫位。');
    }

    const patternPalaceIndex = demo.response.qimen.palaces.findIndex(
      (palace) => palace.position === patternAnnotation.palacePosition,
    );
    const palaceCards = screen.getAllByTestId('diagnosis-mobile-palace');
    const patternPalaceCard = palaceCards[patternPalaceIndex];

    if (!patternPalaceCard) {
      throw new Error('Demo 吉格宫位与移动端九宫卡片未对齐。');
    }

    expect(patternPalaceCard.querySelectorAll('[data-mobile-core-field]')).toHaveLength(3);
    expect(
      Array.from(patternPalaceCard.querySelectorAll<HTMLElement>('*')).some((element) =>
        ['text-[9px]', 'text-[10px]', 'text-[11px]'].some((className) =>
          element.className.includes(className),
        ),
      ),
    ).toBe(false);
    for (const patternName of patternAnnotation.patternNames) {
      expect(
        within(screen.getByTestId('diagnosis-mobile-overview')).queryByText(patternName),
      ).not.toBeInTheDocument();
    }

    await user.click(patternPalaceCard);

    const detailCard = screen.getByTestId('diagnosis-mobile-detail-card');
    expect(patternPalaceCard).toHaveAttribute('aria-pressed', 'true');
    ['天盘', '地盘', '外盘', '五行', '地支', '空亡'].forEach((label) => {
      expect(within(detailCard).getByText(label)).toBeInTheDocument();
    });
    for (const patternName of patternAnnotation.patternNames) {
      expect(within(detailCard).getByRole('button', { name: patternName })).toBeInTheDocument();
    }

    const riskAnnotation = demo.response.patternAnalysis.palaceAnnotations.find(
      (annotation) => annotation.invalidReasons.length > 0,
    );

    if (!riskAnnotation) {
      throw new Error('Demo 诊断 fixture 至少需要一个风险宫位。');
    }

    const riskPalaceIndex = demo.response.qimen.palaces.findIndex(
      (palace) => palace.position === riskAnnotation.palacePosition,
    );
    const riskPalaceCard = palaceCards[riskPalaceIndex];

    if (!riskPalaceCard) {
      throw new Error('Demo 风险宫位与移动端九宫卡片未对齐。');
    }

    await user.click(riskPalaceCard);

    expect(riskPalaceCard).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('diagnosis-mobile-detail-card')).toHaveTextContent(
      `失效: ${riskAnnotation.invalidReasons.join('/')}`,
    );
  });

  it('shows estimated progress before the diagnosis request resolves', async () => {
    const deferred = createDeferredPromise<ReturnType<typeof getDemoQimenResponse>>();

    mockedRequestQimenAnalysis.mockReturnValueOnce(
      deferred.promise as ReturnType<typeof mockedRequestQimenAnalysis>,
    );

    renderInWorkbench(<DiagnosisReportPageClient stockCode="600519" />);

    expect(await screen.findByTestId('diagnosis-progress')).toHaveTextContent('预计 1-4 秒');

    deferred.resolve(getDemoQimenResponse('600519'));

    expect(await screen.findByText('全局定调')).toBeInTheDocument();
  });

  it('shows explicit return actions on the diagnosis report page', async () => {
    const user = userEvent.setup();

    mockSearchParams.mockReturnValue(new URLSearchParams('from=/screen'));

    renderInWorkbench(<DiagnosisReportPageClient stockCode="600519" />);

    expect(await screen.findByText('全局定调')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '返回筛选页' }));
    expect(mockPush).toHaveBeenCalledWith('/screen');

    await user.click(screen.getByRole('button', { name: '继续诊断其他股票' }));
    expect(mockPush).toHaveBeenCalledWith('/diagnosis');
  });

  it('shows only one diagnosis-entry action when the report came from diagnosis', async () => {
    const user = userEvent.setup();

    mockSearchParams.mockReturnValue(new URLSearchParams('from=/diagnosis'));

    renderInWorkbench(<DiagnosisReportPageClient stockCode="600519" />);

    const returnButton = await screen.findByRole('button', {
      name: '返回诊断入口',
    });
    expect(
      screen.queryByRole('button', { name: '继续诊断其他股票' }),
    ).not.toBeInTheDocument();

    await user.click(returnButton);
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith('/diagnosis');
  });
});
