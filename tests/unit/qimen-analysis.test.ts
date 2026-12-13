/** @jest-environment node */

import type { QimenResult } from '@/lib/contracts/qimen';
import {
  analyzeStockForMarketScreen,
  analyzeStockWindows,
  findWindowBySkyStem,
  getGanzhiSnapshot,
  toChinaDate,
} from '@/lib/qimen/analysis';
import { evaluateQimenAuspiciousPatterns } from '@/lib/qimen/auspicious-patterns';
import { generateQimenChart } from '@/lib/qimen/engine';

const STOCK = {
  code: '600519',
  name: '贵州茅台',
  market: 'SH' as const,
  listingDate: '2001-08-27',
};

describe('qimen analysis helpers', () => {
  it('extracts the exact month, day, and hour ganzhi from China time', () => {
    expect(getGanzhiSnapshot(toChinaDate('2001-08-27'))).toEqual({
      monthGanzhi: '丙申',
      dayGanzhi: '壬戌',
      hourGanzhi: '乙巳',
    });
  });

  it('derives hour, day, and month windows from the canonical QimenResult', () => {
    expect(analyzeStockWindows(STOCK)).toEqual({
      stock: STOCK,
      hourWindow: {
        stem: '乙',
        palaceName: '坎',
        position: 1,
        door: '死门',
        star: '天任星',
        god: '腾蛇',
      },
      dayWindow: {
        stem: '壬',
        palaceName: '艮',
        position: 8,
        door: '惊门',
        star: '天冲星',
        god: '值符',
      },
      monthWindow: {
        stem: '丙',
        palaceName: '巽',
        position: 4,
        door: '休门',
        star: '天英星',
        god: '九地',
      },
    });
  });

  it('maps QimenResult day/hour emptiness markers into invalid 空亡 palaces', () => {
    const datetime = toChinaDate(STOCK.listingDate);
    const qimen = generateQimenChart(datetime);
    const snapshot = analyzeStockForMarketScreen(STOCK, datetime);
    const emptyPalaceIds = qimen.palaces
      .filter((palace) => (palace.emptyMarkers?.length ?? 0) > 0)
      .map((palace) => palace.position);

    expect(emptyPalaceIds.length).toBeGreaterThan(0);
    expect(
      snapshot.patternInput.qimen_data.宫位信息
        .filter((palace) => palace.状态?.空亡)
        .map((palace) => palace.id),
    ).toEqual(emptyPalaceIds);

    const evaluation = evaluateQimenAuspiciousPatterns(snapshot.patternInput);

    expect(
      evaluation.invalidPalaces
        .filter((palace) => palace.reasons.includes('空亡'))
        .map((palace) => palace.palaceId),
    ).toEqual(emptyPalaceIds);
  });

  it('falls back to skyExtraGan when the stem is not found on skyGan', () => {
    const qimen = {
      yinYang: '阳',
      ju: 1,
      valueStar: '天芮',
      valueDoor: '休门',
      meta: { xunHeadGan: '戊' },
      palaces: [
        {
          index: 0,
          name: '巽',
          position: 4,
          skyGan: '戊',
          skyExtraGan: '丁',
          door: '休门',
          star: '天芮',
          god: '太阴',
        },
      ],
    } as QimenResult;

    expect(findWindowBySkyStem(qimen, '丁')).toEqual({
      stem: '丁',
      palaceName: '巽',
      position: 4,
      door: '休门',
      star: '天芮星',
      god: '太阴',
    });
  });

  it('maps 甲 stem to the QimenResult xun head gan before locating the window', () => {
    const qimen = {
      yinYang: '阳',
      ju: 1,
      valueStar: '天芮',
      valueDoor: '伤门',
      meta: { xunHeadGan: '壬' },
      palaces: [
        {
          index: 0,
          name: '乾',
          position: 6,
          skyGan: '壬',
          skyExtraGan: '丙',
          door: '伤门',
          star: '天芮',
          god: '值符',
        },
      ],
    } as QimenResult;

    expect(findWindowBySkyStem(qimen, '甲')).toEqual({
      stem: '甲',
      palaceName: '乾',
      position: 6,
      door: '伤门',
      star: '天芮星',
      god: '值符',
    });
  });
});
