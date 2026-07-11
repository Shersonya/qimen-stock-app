/** @jest-environment node */

import type { QimenResult } from '@/lib/contracts/qimen';
import { analyzeStockForMarketScreen } from '@/lib/qimen/analysis';
import { evaluateQimenAuspiciousPatterns } from '@/lib/qimen/auspicious-patterns';
import { generateQimenChart } from '@/lib/qimen/engine';
import { buildQimenPatternAnalysis } from '@/lib/qimen/pattern-report';

const STOCK = {
  code: 'TEST',
  name: '一致性基准',
  market: 'SH' as const,
};

function getExpectedWindow(qimen: QimenResult, ganzhi: string) {
  const stem = Array.from(ganzhi)[0] ?? '';
  const lookupStem = stem === '甲' ? qimen.meta?.xunHeadGan : stem;
  const palace = qimen.palaces.find(
    (item) => item.skyGan === lookupStem || item.skyExtraGan === lookupStem,
  );

  expect(palace).toBeDefined();

  return {
    stem,
    palaceName: palace!.name,
    position: palace!.position,
    door: palace!.door,
    star: palace!.star.endsWith('星') ? palace!.star : `${palace!.star}星`,
    god: palace!.god,
  };
}

describe('canonical QimenResult cross-path consistency', () => {
  it.each([
    ['2001-08-27T09:30:00+08:00', '2001-08-27'],
    ['2001-08-27T11:30:00+08:00', '2001-08-27'],
    ['1991-04-03T09:30:00+08:00', '1991-04-03'],
    ['2024-02-10T00:30:00+08:00', '2024-02-10'],
  ])(
    'keeps all palace fields, three windows, pattern input, and detail aligned at %s',
    (timestamp, listingDate) => {
      const datetime = new Date(timestamp);
      const qimen = generateQimenChart(datetime);
      const snapshot = analyzeStockForMarketScreen(
        { ...STOCK, listingDate },
        datetime,
        qimen,
      );
      const input = snapshot.patternInput.qimen_data;
      const meta = qimen.meta!;

      expect(input.天盘干).toEqual(qimen.palaces.map((palace) => palace.skyGan ?? ''));
      expect(input.天盘寄干).toEqual(
        qimen.palaces.map((palace) => palace.skyExtraGan ?? null),
      );
      expect(input.地盘干).toEqual(
        qimen.palaces.map((palace) => palace.groundGan ?? ''),
      );
      expect(input.地盘寄干).toEqual(
        qimen.palaces.map((palace) => palace.groundExtraGan ?? null),
      );
      expect(input.星盘).toEqual(qimen.palaces.map((palace) => palace.star));
      expect(input.门盘).toEqual(qimen.palaces.map((palace) => palace.door));
      expect(input.神盘).toEqual(qimen.palaces.map((palace) => palace.god));
      expect(
        input.宫位信息.map(({ id, 八卦, 五行 }) => ({ id, 八卦, 五行 })),
      ).toEqual(
        qimen.palaces.map((palace) => ({
          id: palace.position,
          八卦: palace.name,
          五行: palace.wuxing,
        })),
      );

      expect(snapshot.hourWindow).toEqual(getExpectedWindow(qimen, meta.hourGanzhi));
      expect(snapshot.dayWindow).toEqual(getExpectedWindow(qimen, meta.dayGanzhi));
      expect(snapshot.monthWindow).toEqual(getExpectedWindow(qimen, meta.monthGanzhi));

      const evaluation = evaluateQimenAuspiciousPatterns(snapshot.patternInput, {
        invalidatingStates: [],
      });
      const detail = buildQimenPatternAnalysis(qimen, evaluation);

      expect(evaluation.corePalaces.timeStemPalaceId).toBe(
        snapshot.hourWindow.position,
      );
      expect(
        detail.palaceAnnotations.map((palace) => ({
          position: palace.palacePosition,
          name: palace.palaceName,
        })),
      ).toEqual(
        qimen.palaces.map((palace) => ({
          position: palace.position,
          name: palace.name,
        })),
      );
    },
  );
});
