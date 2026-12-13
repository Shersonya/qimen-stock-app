import { Solar } from 'lunar-typescript';

import {
  DEFAULT_LISTING_TIME,
  ERROR_CODES,
  type MarketScreenResultItem,
  type MarketScreenWindow,
  type Market,
  type QimenPalace,
  type QimenResult,
} from '@/lib/contracts/qimen';
import type { RawQimenStockInput } from '@/lib/qimen/auspicious-patterns';
import { generateQimenChart } from '@/lib/qimen/engine';
import { AppError } from '@/lib/errors';

const EMPTY_SLOT = '--';
const PALACE_WUXING_MAP: Record<number, string> = {
  1: '水',
  2: '土',
  3: '木',
  4: '木',
  5: '土',
  6: '金',
  7: '金',
  8: '土',
  9: '火',
};

type ChinaDateParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

type ScreenableStock = {
  code: string;
  name: string;
  market: Market;
  listingDate: string;
  listingTime?: string;
};

export type MarketScreenAnalysisSnapshot = MarketScreenResultItem & {
  patternInput: RawQimenStockInput;
};

type GanzhiSnapshot = {
  monthGanzhi: string;
  dayGanzhi: string;
  hourGanzhi: string;
};

function getChinaDateParts(datetime: Date): ChinaDateParts {
  const formatter = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const parts = formatter.formatToParts(datetime);
  const getPart = (type: Intl.DateTimeFormatPartTypes) => {
    const value = parts.find((part) => part.type === type)?.value;

    if (!value) {
      throw new AppError(ERROR_CODES.API_ERROR, 500, `无法解析中国时区时间片段：${type}`);
    }

    return Number(value);
  };

  return {
    year: getPart('year'),
    month: getPart('month'),
    day: getPart('day'),
    hour: getPart('hour'),
    minute: getPart('minute'),
    second: getPart('second'),
  };
}

function getStem(ganzhi: string): string {
  return Array.from(ganzhi)[0] ?? '';
}

function normalizeStemForLookup(qimen: QimenResult, stem: string): string {
  if (stem === '甲') {
    return qimen.meta?.xunHeadGan ?? stem;
  }

  return stem;
}

function buildSolar(datetime: Date) {
  const chinaDate = getChinaDateParts(datetime);

  return Solar.fromYmdHms(
    chinaDate.year,
    chinaDate.month,
    chinaDate.day,
    chinaDate.hour,
    chinaDate.minute,
    chinaDate.second,
  );
}

export function toChinaDate(
  listingDate: string,
  listingTime: string = DEFAULT_LISTING_TIME,
): Date {
  return new Date(`${listingDate}T${listingTime}:00+08:00`);
}

export function getGanzhiSnapshot(datetime: Date): GanzhiSnapshot {
  const lunar = buildSolar(datetime).getLunar();

  return {
    monthGanzhi: lunar.getMonthInGanZhiExact(),
    dayGanzhi: lunar.getDayInGanZhiExact(),
    hourGanzhi: lunar.getTimeInGanZhi(),
  };
}

function buildPatternInput(
  stock: ScreenableStock,
  qimen: QimenResult,
  ganzhi: GanzhiSnapshot,
): RawQimenStockInput {
  return {
    stock_id: stock.code,
    stock_name: stock.name,
    qimen_data: {
      天盘干: qimen.palaces.map((palace) => palace.skyGan ?? ''),
      天盘寄干: qimen.palaces.map((palace) => palace.skyExtraGan ?? null),
      地盘干: qimen.palaces.map((palace) => palace.groundGan ?? ''),
      地盘寄干: qimen.palaces.map((palace) => palace.groundExtraGan ?? null),
      星盘: qimen.palaces.map((palace) => palace.star),
      门盘: qimen.palaces.map((palace) => palace.door),
      神盘: qimen.palaces.map((palace) => palace.god),
      宫位信息: qimen.palaces.map((palace) => ({
        id: palace.position,
        五行: palace.wuxing ?? PALACE_WUXING_MAP[palace.position] ?? '',
        八卦: palace.name,
        状态: {
          空亡:
            (palace.emptyMarkers?.length ?? 0) > 0 ||
            (palace.palaceFlags?.includes('空亡') ?? false),
          击刑: palace.palaceFlags?.includes('击刑') ?? false,
          入墓: palace.palaceFlags?.includes('入墓') ?? false,
          门迫: palace.palaceFlags?.includes('门迫') ?? false,
        },
      })),
      值使门: qimen.valueDoor,
      全局时间: {
        日干支: qimen.meta?.dayGanzhi ?? ganzhi.dayGanzhi,
        时干支: qimen.meta?.hourGanzhi ?? ganzhi.hourGanzhi,
        旬首干: qimen.meta?.xunHeadGan,
        是否伏吟: qimen.meta?.isFuyin ?? false,
      },
    },
  };
}

function formatWindowStar(star: string) {
  if (!star || star === EMPTY_SLOT || star.endsWith('星')) {
    return star || EMPTY_SLOT;
  }

  return `${star}星`;
}

function toWindowResult(stem: string, palace: QimenPalace): MarketScreenWindow {
  return {
    stem,
    palaceName: palace.name,
    position: palace.position,
    door: palace.door || EMPTY_SLOT,
    star: formatWindowStar(palace.star),
    god: palace.god || EMPTY_SLOT,
  };
}

export function findWindowBySkyStem(
  qimen: QimenResult,
  stem: string,
): MarketScreenWindow {
  const lookupStem = normalizeStemForLookup(qimen, stem);
  const palace = qimen.palaces.find(
    (item) => item.skyGan === lookupStem || item.skyExtraGan === lookupStem,
  );

  if (!palace) {
    throw new AppError(
      ERROR_CODES.API_ERROR,
      500,
      `天盘中未找到干 ${stem} 对应的用神窗口。`,
    );
  }

  return toWindowResult(stem, palace);
}

function resolveAnalysisContext(
  stock: ScreenableStock,
  analysisDatetime?: Date,
  qimenOverride?: QimenResult,
) {
  const datetime =
    analysisDatetime ??
    toChinaDate(stock.listingDate, stock.listingTime ?? DEFAULT_LISTING_TIME);
  const qimen = qimenOverride ?? generateQimenChart(datetime);
  const fallbackGanzhi = getGanzhiSnapshot(datetime);
  const ganzhi: GanzhiSnapshot = {
    monthGanzhi: qimen.meta?.monthGanzhi ?? fallbackGanzhi.monthGanzhi,
    dayGanzhi: qimen.meta?.dayGanzhi ?? fallbackGanzhi.dayGanzhi,
    hourGanzhi: qimen.meta?.hourGanzhi ?? fallbackGanzhi.hourGanzhi,
  };

  return { qimen, ganzhi };
}

export function analyzeStockWindows(
  stock: ScreenableStock,
  analysisDatetime?: Date,
): MarketScreenResultItem {
  const { qimen, ganzhi } = resolveAnalysisContext(stock, analysisDatetime);

  return {
    stock: {
      code: stock.code,
      name: stock.name,
      market: stock.market,
      listingDate: stock.listingDate,
    },
    hourWindow: findWindowBySkyStem(qimen, getStem(ganzhi.hourGanzhi)),
    dayWindow: findWindowBySkyStem(qimen, getStem(ganzhi.dayGanzhi)),
    monthWindow: findWindowBySkyStem(qimen, getStem(ganzhi.monthGanzhi)),
  };
}

export function analyzeStockForMarketScreen(
  stock: ScreenableStock,
  analysisDatetime?: Date,
  qimenOverride?: QimenResult,
): MarketScreenAnalysisSnapshot {
  const { qimen, ganzhi } = resolveAnalysisContext(
    stock,
    analysisDatetime,
    qimenOverride,
  );

  return {
    stock: {
      code: stock.code,
      name: stock.name,
      market: stock.market,
      listingDate: stock.listingDate,
    },
    hourWindow: findWindowBySkyStem(qimen, getStem(ganzhi.hourGanzhi)),
    dayWindow: findWindowBySkyStem(qimen, getStem(ganzhi.dayGanzhi)),
    monthWindow: findWindowBySkyStem(qimen, getStem(ganzhi.monthGanzhi)),
    patternInput: buildPatternInput(stock, qimen, ganzhi),
  };
}
