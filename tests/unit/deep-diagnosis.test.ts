/** @jest-environment node */

import { buildDeepDiagnosisReport } from '@/lib/qimen/deep-diagnosis';
import { generateQimenChart } from '@/lib/qimen/engine';

describe('buildDeepDiagnosisReport', () => {
  it('builds a structured report from an enriched qimen chart', () => {
    const qimen = generateQimenChart(new Date('2001-08-27T09:30:00+08:00'));
    const report = buildDeepDiagnosisReport(
      {
        code: '600519',
        name: '贵州茅台',
      },
      qimen,
    );

    expect(report.basis.stockCode).toBe('600519');
    expect(report.basis.dayGanzhi).toBeTruthy();
    expect(report.coreConclusion).toContain('生门');
    expect(report.useShen).toHaveLength(4);
    expect(report.palaceReadings).toHaveLength(3);
    expect(report.outlooks.map((item) => item.horizon)).toEqual([
      '短线结构',
      '波段结构',
      '中期结构',
      '长期结构',
    ]);
    expect(report.basis).toMatchObject({
      chartBasis: 'listing_time',
      generatedAt: expect.any(String),
    });
    expect(report.confidenceBasis).toBe('heuristic_rule_score');
    expect(report.actionBasis).toBe('structural_research_label');
    expect(report.note).toContain('不是历史胜率');
    expect(report.keyTimingHints.join(' ')).not.toMatch(/第 \d+ 个交易日|\d+ 日\/周/);
    expect(report.actionGuide.length).toBeGreaterThan(0);
    expect(report.successProbability).toBeGreaterThanOrEqual(15);
    expect(report.successProbability).toBeLessThanOrEqual(85);
  });

  it('describes a custom-time chart without calling it a listing-time natal chart', () => {
    const qimen = generateQimenChart(new Date('2026-07-11T09:30:00+08:00'));
    const report = buildDeepDiagnosisReport(
      { code: '600519', name: '贵州茅台' },
      qimen,
      { chartBasis: 'custom_time' },
    );

    expect(report.basis.chartBasis).toBe('custom_time');
    expect(report.note).toContain('用户指定时点');
    expect(report.note).not.toContain('上市命盘结构研究');
  });
});
