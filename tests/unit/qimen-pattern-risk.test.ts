/** @jest-environment node */

import { analyzeStockForMarketScreen, toChinaDate } from '@/lib/qimen/analysis';
import { evaluateQimenAuspiciousPatterns } from '@/lib/qimen/auspicious-patterns';
import { generateQimenChart } from '@/lib/qimen/engine';
import {
  buildMarketPatternSummary,
  buildQimenPatternAnalysis,
} from '@/lib/qimen/pattern-report';

const STOCK = {
  code: '600519',
  name: '贵州茅台',
  market: 'SH' as const,
  listingDate: '2001-08-27',
};

describe('qimen pattern risk and bullish configuration', () => {
  it('records configured top evil patterns even when no invalidating reason exists', () => {
    const snapshot = analyzeStockForMarketScreen(STOCK);
    const safePalace = snapshot.patternInput.qimen_data.宫位信息.find(
      (palace) => !palace.状态?.空亡,
    )!;

    safePalace.状态 = { 顶级凶格: ['白虎猖狂'] };

    const evaluation = evaluateQimenAuspiciousPatterns(snapshot.patternInput);

    expect(evaluation.invalidPalaces).toContainEqual({
      palaceId: safePalace.id,
      palaceLabel: `${safePalace.八卦}${safePalace.id}宫`,
      reasons: [],
      topEvilPatterns: ['白虎猖狂'],
    });
  });

  it.each([
    [['死门'], true],
    [['腾蛇'], true],
    [['天任'], true],
    [['天任星'], true],
    [['生门', '值符'], false],
    [[], false],
  ] as const)(
    'uses bullishUseShen %j for both market and detail bullishSignal',
    (bullishUseShen, expected) => {
      const datetime = toChinaDate(STOCK.listingDate);
      const qimen = generateQimenChart(datetime);
      const snapshot = analyzeStockForMarketScreen(STOCK, datetime);
      const evaluation = evaluateQimenAuspiciousPatterns(snapshot.patternInput, {
        invalidatingStates: [],
        bullishUseShen: [...bullishUseShen],
      });

      const marketSummary = buildMarketPatternSummary(snapshot, evaluation);
      const detailAnalysis = buildQimenPatternAnalysis(qimen, evaluation);

      expect(snapshot.hourWindow).toMatchObject({
        door: '死门',
        god: '腾蛇',
      });
      expect(marketSummary.bullishSignal).toBe(expected);
      expect(detailAnalysis.bullishSignal).toBe(expected);
      expect(marketSummary.predictedDirection).toBe(expected ? '涨' : '观望');
      expect(detailAnalysis.predictedDirection).toBe(expected ? '涨' : '观望');
    },
  );
});
