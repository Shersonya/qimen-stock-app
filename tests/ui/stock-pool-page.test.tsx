import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { StockPoolPageClient } from '@/components/StockPoolPageClient';
import { requestBatchDiagnosis } from '@/lib/client-api';
import type { PoolStockDiagnosis } from '@/lib/contracts/strategy';
import { createPool, getActivePool } from '@/lib/services/stock-pool';
import { renderInWorkbench } from '@/tests/ui/render-workbench';

const mockPathname = jest.fn(() => '/stock-pool');

function setViewportWidth(width: number) {
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    value: width,
    writable: true,
  });
  window.dispatchEvent(new Event('resize'));
}

jest.mock('next/navigation', () => ({
  usePathname: () => mockPathname(),
}));

jest.mock('@/lib/client-api', () => ({
  requestBatchDiagnosis: jest.fn(),
}));

const mockedRequestBatchDiagnosis = jest.mocked(requestBatchDiagnosis);

function createDiagnosis(stockCode: string, overrides: Partial<PoolStockDiagnosis> = {}): PoolStockDiagnosis {
  return {
    stockCode,
    stockName: stockCode === '600519' ? '贵州茅台' : stockCode === '300750' ? '宁德时代' : stockCode,
    diagnosisTime: '2026-03-21T10:00:00.000Z',
    rating: 'A',
    totalScore: 28,
    riskLevel: '中',
    action: 'WATCH',
    actionLabel: '观察',
    successProbability: 74,
    confidenceBasis: 'heuristic_rule_score',
    actionBasis: 'structural_research_label',
    summary: '结构偏强',
    chartBasis: 'listing_time',
    chartTime: '2001-08-27T01:30:00.000Z',
    ...overrides,
  };
}

describe('StockPoolPageClient', () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockPathname.mockReset();
    mockPathname.mockReturnValue('/stock-pool');
    mockedRequestBatchDiagnosis.mockReset();
    setViewportWidth(1024);
    mockedRequestBatchDiagnosis.mockImplementation(async ({ stockCodes }) =>
      stockCodes.map((stockCode, index) =>
        createDiagnosis(stockCode, {
          rating: index === 0 ? 'S' : 'A',
          totalScore: index === 0 ? 42 : 28,
          action: index === 0 ? 'BUY' : 'WATCH',
          actionLabel: index === 0 ? '买入' : '观察',
          successProbability: index === 0 ? 85 : 74,
        }),
      ),
    );
  });

  it('renders a demo pool with seeded data', async () => {
    renderInWorkbench(<StockPoolPageClient demoMode />);

    expect(await screen.findByTestId('stock-pool-page')).toHaveTextContent('Demo 股票池已就绪');

    await waitFor(() => {
      expect(screen.getByTestId('pool-manager-panel')).toHaveTextContent('核心观察池');
      expect(screen.getByTestId('snapshot-panel')).toHaveTextContent('份快照可对比');
    });
  });

  it('removes selected stocks and runs diagnosis for the remaining pool', async () => {
    const user = userEvent.setup();

    createPool('验收池', [
      {
        stockCode: '600519',
        stockName: '贵州茅台',
        market: 'SH',
        addReason: 'manual',
        addDate: '2026-03-21',
      },
      {
        stockCode: '300750',
        stockName: '宁德时代',
        market: 'CYB',
        addReason: 'tdx_signal',
        addDate: '2026-03-21',
        addSource: '美阳阳扫描',
        tdxSignalType: 'meiYangYang',
      },
    ]);

    renderInWorkbench(<StockPoolPageClient />);

    const poolTable = await screen.findByTestId('stock-pool-table');

    expect(poolTable).toHaveTextContent('600519');
    expect(poolTable).toHaveTextContent('300750');

    await user.click(screen.getByLabelText('选择 300750'));
    await user.click(screen.getByRole('button', { name: '剔除选中' }));

    await waitFor(() => {
      expect(screen.getByTestId('removed-stocks-panel')).toHaveTextContent('300750');
    });

    expect(screen.getByTestId('pool-manager-panel')).not.toHaveTextContent('300750 宁德时代');

    await user.click(screen.getByLabelText('选择 600519'));
    await user.click(screen.getByRole('button', { name: '诊断选中 (1)' }));

    expect(await screen.findByTestId('diagnosis-compare-table')).toHaveTextContent('贵州茅台');
    expect(screen.getByTestId('diagnosis-compare-table')).toHaveTextContent(
      '结构标签 / 规则分',
    );

    const activePool = getActivePool();

    expect(activePool?.stocks[0]?.diagnosisResult?.rating).toBe('S');
    expect(activePool?.stocks[0]?.diagnosisResult?.stockName).toBe('贵州茅台');
    expect(activePool?.stocks[0]?.diagnosisResult).toMatchObject({
      confidenceBasis: 'heuristic_rule_score',
      actionBasis: 'structural_research_label',
      chartBasis: 'listing_time',
      chartTime: '2001-08-27T01:30:00.000Z',
    });
    expect(mockedRequestBatchDiagnosis).toHaveBeenCalledWith(expect.objectContaining({
      stockCodes: ['600519'],
      poolId: activePool?.id,
      patternConfigOverride: expect.any(Object),
    }));
  });

  it('supports saving snapshots after pool changes', async () => {
    const user = userEvent.setup();

    createPool('快照池', [
      {
        stockCode: '000001',
        stockName: '平安银行',
        market: 'SZ',
        addReason: 'manual',
        addDate: '2026-03-21',
      },
    ]);

    renderInWorkbench(<StockPoolPageClient />);

    await user.click(screen.getByRole('button', { name: '保存快照' }));

    await waitFor(() => {
      expect(screen.getByTestId('snapshot-panel')).toHaveTextContent('1 份快照可对比');
    });

    const snapshotPanel = screen.getByTestId('snapshot-panel');

    expect(within(snapshotPanel).getByText(/当前新增/)).toBeInTheDocument();
  });

  it('submits a multi-stock pool in one bounded batch instead of exhausting route limits', async () => {
    const user = userEvent.setup();

    createPool('批量池', [
      {
        stockCode: '600519',
        stockName: '贵州茅台',
        market: 'SH',
        addReason: 'manual',
        addDate: '2026-03-21',
      },
      {
        stockCode: '300750',
        stockName: '宁德时代',
        market: 'CYB',
        addReason: 'manual',
        addDate: '2026-03-21',
      },
    ]);

    renderInWorkbench(<StockPoolPageClient />);
    await user.click(
      await screen.findByRole('button', { name: '诊断整个股票池 (2)' }),
    );

    await waitFor(() => {
      expect(mockedRequestBatchDiagnosis).toHaveBeenCalledTimes(1);
    });
    expect(mockedRequestBatchDiagnosis).toHaveBeenCalledWith(
      expect.objectContaining({ stockCodes: ['600519', '300750'] }),
    );
    expect(await screen.findByTestId('diagnosis-compare-table')).toHaveTextContent(
      '宁德时代',
    );
  });

  it('chunks eleven stocks as 10 + 1 and preserves the successful chunk on failure', async () => {
    const user = userEvent.setup();
    const stocks = Array.from({ length: 11 }, (_unused, index) => {
      const stockCode = String(index + 1).padStart(6, '0');

      return {
        stockCode,
        stockName: `样本${index + 1}`,
        market: 'SZ' as const,
        addReason: 'manual' as const,
        addDate: '2026-03-21',
      };
    });
    createPool('十一只验收池', stocks);
    mockedRequestBatchDiagnosis
      .mockImplementationOnce(async ({ stockCodes }) =>
        stockCodes.map((stockCode) => createDiagnosis(stockCode)),
      )
      .mockRejectedValueOnce(new Error('second chunk failed'));

    renderInWorkbench(<StockPoolPageClient />);
    await user.click(
      await screen.findByRole('button', { name: '诊断整个股票池 (11)' }),
    );

    await waitFor(() => {
      expect(mockedRequestBatchDiagnosis).toHaveBeenCalledTimes(2);
    });
    expect(mockedRequestBatchDiagnosis.mock.calls[0]?.[0].stockCodes).toHaveLength(10);
    expect(mockedRequestBatchDiagnosis.mock.calls[1]?.[0].stockCodes).toEqual([
      '000011',
    ]);
    expect(await screen.findByText(/1 只股票诊断失败/)).toBeInTheDocument();
    expect(getActivePool()?.stocks.filter((stock) => stock.diagnosisResult)).toHaveLength(10);
  });

  it('exposes a real diagnosis link for each pooled stock and keeps rating refresh separate', async () => {
    const user = userEvent.setup();

    createPool('诊断跳转池', [
      {
        stockCode: '600519',
        stockName: '贵州茅台',
        market: 'SH',
        addReason: 'manual',
        addDate: '2026-03-21',
      },
    ]);

    renderInWorkbench(<StockPoolPageClient />);

    const poolTable = await screen.findByTestId('stock-pool-table');
    const diagnosisLink = within(poolTable).getByRole('link', { name: '诊断' });

    expect(diagnosisLink).toHaveAttribute('href', '/diagnosis/600519?from=%2Fstock-pool');

    await user.click(within(poolTable).getByRole('button', { name: '刷新评级' }));

    await waitFor(() => {
      expect(mockedRequestBatchDiagnosis).toHaveBeenCalledWith(expect.objectContaining({
        stockCodes: ['600519'],
        poolId: getActivePool()?.id,
        patternConfigOverride: expect.any(Object),
      }));
    });
  });

  it('edits dragon-head manual review state and preserves it in the pool', async () => {
    const user = userEvent.setup();

    createPool('龙头复核池', [
      {
        stockCode: '000625',
        stockName: '长安汽车',
        market: 'SZ',
        addReason: 'dragon_head',
        addDate: '2026-03-21',
        addSource: '龙头博弈 / 41 分 / 新题材首板',
        dragonHeadTags: ['新题材首板'],
        dragonHeadReview: {
          strengthScore: 41,
          confidence: 0.45,
          missingFactors: ['speed10m', 'sealRatio'],
          reviewFlags: ['当前为降级评分'],
          manualStatus: 'pending',
        },
      },
    ]);

    renderInWorkbench(<StockPoolPageClient />);

    const reviewCard = await screen.findByTestId('dragon-head-review-000625');

    expect(reviewCard).toHaveTextContent('龙头 41 分');
    expect(reviewCard).toHaveTextContent('缺失因子: speed10m / sealRatio');

    await user.selectOptions(screen.getByLabelText('000625 人工复核状态'), 'confirmed');
    await user.type(screen.getByLabelText('000625 人工复核备注'), '政策与龙虎榜已复核');

    await waitFor(() => {
      expect(getActivePool()?.stocks[0]?.dragonHeadReview).toMatchObject({
        manualStatus: 'confirmed',
        manualNote: '政策与龙虎榜已复核',
      });
    });
  });

  it('switches between mobile stock-pool sections without long scrolling', async () => {
    const user = userEvent.setup();

    setViewportWidth(375);
    renderInWorkbench(<StockPoolPageClient demoMode />);

    expect(await screen.findByTestId('stock-pool-mobile-layout')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /股票池/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await waitFor(() => {
      expect(screen.getByTestId('pool-manager-panel')).toHaveTextContent('核心观察池');
    });
    expect(screen.getByTestId('stock-pool-mobile-section-caption')).toHaveTextContent(
      '股票池 · 增删、导入、快照',
    );
    const mobileList = screen.getByTestId('stock-pool-mobile-stock-list');
    expect(mobileList).toBeInTheDocument();
    expect(screen.queryByTestId('stock-pool-table')).not.toBeInTheDocument();
    expect(within(mobileList).getAllByRole('link', { name: '诊断' })[0]).toHaveAttribute(
      'href',
      expect.stringContaining('?from=%2Fstock-pool'),
    );
    expect(within(mobileList).getAllByRole('button', { name: '刷新评级' })[0]).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: /批量诊断/ }));

    expect(screen.getByTestId('stock-pool-mobile-section-caption')).toHaveTextContent(
      '批量诊断 · 执行与对比',
    );
    expect(screen.getByTestId('batch-diagnosis-panel')).toBeInTheDocument();
    expect(screen.queryByTestId('stock-pool-table')).not.toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: /历史留痕/ }));

    expect(screen.getByTestId('stock-pool-mobile-section-caption')).toHaveTextContent(
      '历史留痕 · 剔除与快照',
    );
    expect(screen.getByTestId('removed-stocks-panel')).toBeInTheDocument();
    expect(screen.getByTestId('snapshot-panel')).toBeInTheDocument();
  });
});
