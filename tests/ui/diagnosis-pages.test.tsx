import { screen, within } from '@testing-library/react';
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

  it('renders the five-step report, auxiliary view, and PDF export flow', async () => {
    const user = userEvent.setup();
    const demo = getDemoDiagnosisCase();

    mockedRequestQimenAnalysis.mockResolvedValueOnce(demo.response);

    mockPathname.mockReturnValue('/diagnosis/600519');

    renderInWorkbench(<DiagnosisReportPageClient stockCode="600519" />);

    expect(await screen.findByText('全局定调')).toBeInTheDocument();
    expect(screen.getByText('用神定位')).toBeInTheDocument();
    expect(screen.getByText('三宫深度解析')).toBeInTheDocument();
    expect(screen.getByText('结构研判')).toBeInTheDocument();
    expect(screen.getByText('最终建议')).toBeInTheDocument();
    expect(
      screen.getByText(`规则置信度 ${demo.diagnosis.successProbability}%`),
    ).toBeInTheDocument();
    expect(screen.getByText(`风险 ${demo.diagnosis.riskLevel}`)).toBeInTheDocument();
    expect(screen.getByText(demo.diagnosis.note)).toBeInTheDocument();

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

    await user.click(patternPalaceCard);

    const detailCard = screen.getByTestId('diagnosis-mobile-detail-card');
    expect(patternPalaceCard).toHaveAttribute('aria-pressed', 'true');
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
});
