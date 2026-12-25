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

    expect(await screen.findByTestId('stock-pool-page')).toHaveTextContent('演示股票池已就绪');

    await waitFor(() => {
      expect(screen.getByTestId('pool-manager-panel')).toHaveTextContent('核心观察池');
      expect(screen.getByTestId('snapshot-panel')).toHaveTextContent('份快照可对比');
    });

    expect(screen.getByTestId('pool-manager-panel')).toHaveClass('min-w-0');
    expect(screen.getByTestId('pool-manager-content-grid')).toHaveClass(
      'grid-cols-[minmax(0,1fr)]',
    );
    expect(document.getElementById('pool-manager-section')).toHaveClass('min-w-0');
    expect(document.getElementById('pool-diagnosis-section')).toHaveClass('min-w-0');
    expect(document.getElementById('pool-history-section')).toHaveClass('min-w-0');
  });

  it('guides an empty-state user to strategy discovery without exposing storage jargon', async () => {
    renderInWorkbench(<StockPoolPageClient />);

    const manager = await screen.findByTestId('pool-manager-panel');

    expect(manager).toHaveTextContent('先从策略结果加入股票');
    expect(within(manager).getByRole('link', { name: '去策略选股' })).toHaveAttribute(
      'href',
      '/strategy',
    );
    expect(screen.getByTestId('stock-pool-page')).toHaveTextContent('仅保存在当前设备');
    expect(screen.getByTestId('stock-pool-page')).not.toHaveTextContent('LocalStorage');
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
    await user.click(screen.getByRole('button', { name: '移出选中' }));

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

  it('offers a reversible removal action and restores the full stock record', async () => {
    const user = userEvent.setup();

    createPool('撤销验收池', [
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

    await user.click(await screen.findByLabelText('选择 300750'));
    await user.click(screen.getByRole('button', { name: '移出选中' }));

    expect(await screen.findByRole('button', { name: '撤销移出' })).toBeInTheDocument();
    expect(getActivePool()?.stocks).toHaveLength(0);

    await user.click(screen.getByRole('button', { name: '撤销移出' }));

    expect(await screen.findByTestId('stock-pool-table')).toHaveTextContent('宁德时代');
    expect(getActivePool()?.stocks[0]).toMatchObject({
      stockCode: '300750',
      addReason: 'tdx_signal',
      addSource: '美阳阳扫描',
    });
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
      '历史留痕 · 移出与快照',
    );
    expect(screen.getByTestId('removed-stocks-panel')).toBeInTheDocument();
    expect(screen.getByTestId('snapshot-panel')).toBeInTheDocument();
  });

  it('exposes persistent mobile tab panels and supports roving keyboard focus', async () => {
    const user = userEvent.setup();

    setViewportWidth(375);
    renderInWorkbench(<StockPoolPageClient demoMode />);

    await screen.findByTestId('stock-pool-mobile-layout');

    const managerTab = screen.getByRole('tab', { name: '股票池' });
    const diagnosisTab = screen.getByRole('tab', { name: '批量诊断' });
    const historyTab = screen.getByRole('tab', { name: '历史留痕' });
    const managerPanel = document.getElementById('stock-pool-mobile-manager-panel');
    const diagnosisPanel = document.getElementById('stock-pool-mobile-diagnosis-panel');
    const historyPanel = document.getElementById('stock-pool-mobile-history-panel');

    expect(managerTab).toHaveAttribute('id', 'stock-pool-mobile-manager-tab');
    expect(managerTab).toHaveAttribute(
      'aria-controls',
      'stock-pool-mobile-manager-panel',
    );
    expect(managerTab).toHaveAttribute('tabindex', '0');
    expect(diagnosisTab).toHaveAttribute('tabindex', '-1');
    expect(historyTab).toHaveAttribute('tabindex', '-1');
    expect(managerPanel).toHaveAttribute(
      'aria-labelledby',
      'stock-pool-mobile-manager-tab',
    );
    expect(diagnosisPanel).toHaveAttribute(
      'aria-labelledby',
      'stock-pool-mobile-diagnosis-tab',
    );
    expect(historyPanel).toHaveAttribute(
      'aria-labelledby',
      'stock-pool-mobile-history-tab',
    );
    expect(managerPanel).not.toHaveAttribute('hidden');
    expect(diagnosisPanel).toHaveAttribute('hidden');
    expect(historyPanel).toHaveAttribute('hidden');

    managerTab.focus();
    await user.keyboard('{ArrowRight}');
    expect(diagnosisTab).toHaveFocus();
    expect(diagnosisTab).toHaveAttribute('aria-selected', 'true');
    expect(managerPanel).toHaveAttribute('hidden');
    expect(diagnosisPanel).not.toHaveAttribute('hidden');

    await user.keyboard('{End}');
    expect(historyTab).toHaveFocus();
    expect(historyTab).toHaveAttribute('aria-selected', 'true');

    await user.keyboard('{Home}');
    expect(managerTab).toHaveFocus();
    expect(managerTab).toHaveAttribute('aria-selected', 'true');

    await user.keyboard('{ArrowLeft}');
    expect(historyTab).toHaveFocus();
    expect(historyTab).toHaveAttribute('aria-selected', 'true');

    await user.keyboard('{ArrowRight}');
    expect(managerTab).toHaveFocus();
    expect(managerTab).toHaveAttribute('aria-selected', 'true');
  });

  it('displays auto-synced Dragon-Head x Chanlun badges, source tags, stop/defense levels, and Chanlun deep-links', async () => {
    const user = userEvent.setup();

    createPool('龙头×缠论观察池', [
      {
        stockCode: '300308',
        stockName: '中际旭创',
        market: 'CYB',
        addReason: 'dragon_chanlun_auto',
        addDate: '2026-03-21',
        addedAsOf: '2026-03-21',
        addSource: '龙头×缠论自动 · ⑤终选 · 三买(3a)',
        chanlunGraft: {
          latestBuyType: '3a',
          latestBuyDate: '2026-03-19',
          signalAgeDays: 2,
          pivotStopPx: 118.4,
          stopWidthPct: 6.2,
          trendDefensePx: 114.8,
          limitUpLocked: false,
          firstYinPullback: false,
          zgBreakout: true,
          graftVerdict: 'ACTIONABLE',
          summaryTag: '三买(3a)',
        },
      },
    ]);

    renderInWorkbench(<StockPoolPageClient />);

    const poolTable = await screen.findByTestId('stock-pool-table');
    expect(screen.getByTestId('pool-source-tag-300308')).toHaveTextContent('龙头×缠论自动');
    expect(poolTable).toHaveTextContent('三买(3a)');
    expect(poolTable).toHaveTextContent('118.40');
    expect(poolTable).toHaveTextContent('114.80');

    const chanlunLink = within(poolTable).getByRole('link', { name: '缠论工作台' });
    expect(chanlunLink).toHaveAttribute('href', '/chanlun?code=300308&from=%2Fstock-pool');

    const toggleBtn = screen.getByTestId('pool-auto-sync-toggle');
    expect(toggleBtn).toHaveTextContent('龙头×缠论自动入池：已开启');
    await user.click(toggleBtn);
    expect(toggleBtn).toHaveTextContent('龙头×缠论自动入池：已暂停');
  });
});
