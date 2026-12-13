import { Solar } from 'lunar-typescript';

import type { PalaceFlag, QimenPalace, QimenResult } from '@/lib/contracts/qimen';
import { AppError } from '@/lib/errors';

const EMPTY_SLOT = '--';
const STEMS = ['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛', '壬', '癸'] as const;
const BRANCHES = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'] as const;
const SANQI_LIUYI = ['戊', '己', '庚', '辛', '壬', '癸', '丁', '丙', '乙'] as const;
const GRID_ORDER = [4, 9, 2, 3, 5, 7, 8, 1, 6] as const;

// 洛书外八宫顺时针环（南离上、北坎下视角：坎1→艮8→震3→巽4→离9→坤2→兑7→乾6）
const RING_CLOCKWISE: readonly number[] = [1, 8, 3, 4, 9, 2, 7, 6];
// 洛书外八宫逆时针环（坎1→乾6→兑7→坤2→离9→巽4→震3→艮8）
const RING_COUNTER_CLOCKWISE: readonly number[] = [1, 6, 7, 2, 9, 4, 3, 8];

const DEITIES = ['值符', '腾蛇', '太阴', '六合', '白虎', '玄武', '九地', '九天'] as const;

const PALACE_NAMES: Record<number, string> = {
  1: '坎',
  2: '坤',
  3: '震',
  4: '巽',
  5: '中',
  6: '乾',
  7: '兑',
  8: '艮',
  9: '离',
};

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

const PALACE_BRANCH_MAP: Record<number, string[]> = {
  1: ['子'],
  2: ['未', '申'],
  3: ['卯'],
  4: ['辰', '巳'],
  5: [],
  6: ['戌', '亥'],
  7: ['酉'],
  8: ['丑', '寅'],
  9: ['午'],
};

const OPPOSITE_PALACE_MAP: Record<number, number> = {
  1: 9,
  2: 8,
  3: 7,
  4: 6,
  5: 5,
  6: 4,
  7: 3,
  8: 2,
  9: 1,
};

const WU_BU_YU_SHI_MAP: Record<string, string> = {
  甲: '庚',
  乙: '辛',
  丙: '壬',
  丁: '癸',
  戊: '甲',
  己: '乙',
  庚: '丙',
  辛: '丁',
  壬: '戊',
  癸: '己',
};

const LIUJIA_XUN: Record<string, string> = {
  甲子: '戊',
  甲戌: '己',
  甲申: '庚',
  甲午: '辛',
  甲辰: '壬',
  甲寅: '癸',
};

const HOME_STAR_BY_PALACE: Record<number, string> = {
  1: '天蓬',
  2: '天芮',
  3: '天冲',
  4: '天辅',
  5: '天禽',
  6: '天心',
  7: '天柱',
  8: '天任',
  9: '天英',
};

const HOME_DOOR_BY_PALACE: Record<number, string> = {
  1: '休门',
  2: '死门',
  3: '伤门',
  4: '杜门',
  6: '开门',
  7: '惊门',
  8: '生门',
  9: '景门',
};

const DOOR_WUXING_MAP: Record<string, string> = {
  休门: '水',
  生门: '土',
  伤门: '木',
  杜门: '木',
  景门: '火',
  死门: '土',
  惊门: '金',
  开门: '金',
};

// 五行相克：key 克 value
const WUXING_OVERCOME_MAP: Record<string, string> = {
  木: '土',
  土: '水',
  水: '火',
  火: '金',
  金: '木',
};

// 六仪击刑：戊(甲子)落震3、己(甲戌)落坤2、庚(甲申)落艮8、辛(甲午)落离9、壬(甲辰)落巽4、癸(甲寅)落巽4
const JIXING_PALACE_BY_STEM: Record<string, number> = {
  戊: 3,
  己: 2,
  庚: 8,
  辛: 9,
  壬: 4,
  癸: 4,
};

// 十干入墓（传统四维墓宫）：乙丙戊墓乾6(戌)、丁己庚墓艮8(丑)、辛壬墓巽4(辰)、癸墓坤2(未)
const RUMU_PALACE_BY_STEM: Record<string, number> = {
  乙: 6,
  丙: 6,
  戊: 6,
  丁: 8,
  己: 8,
  庚: 8,
  辛: 4,
  壬: 4,
  癸: 2,
};

// 三合驿马：申子辰→寅、寅午戌→申、巳酉丑→亥、亥卯未→巳
const HORSE_BRANCH_BY_BRANCH: Record<string, string> = {
  申: '寅',
  子: '寅',
  辰: '寅',
  寅: '申',
  午: '申',
  戌: '申',
  巳: '亥',
  酉: '亥',
  丑: '亥',
  亥: '巳',
  卯: '巳',
  未: '巳',
};

const YANG_DUN_TERMS = new Set([
  '冬至',
  '小寒',
  '大寒',
  '立春',
  '雨水',
  '惊蛰',
  '春分',
  '清明',
  '谷雨',
  '立夏',
  '小满',
  '芒种',
]);

const YANG_DUN_TABLE: Record<string, readonly [number, number, number]> = {
  冬至: [1, 7, 4],
  小寒: [2, 8, 5],
  大寒: [3, 9, 6],
  立春: [8, 5, 2],
  雨水: [9, 6, 3],
  惊蛰: [1, 7, 4],
  春分: [3, 9, 6],
  清明: [4, 1, 7],
  谷雨: [5, 2, 8],
  立夏: [4, 1, 7],
  小满: [5, 2, 8],
  芒种: [6, 3, 9],
};

const YIN_DUN_TABLE: Record<string, readonly [number, number, number]> = {
  夏至: [9, 3, 6],
  小暑: [8, 2, 5],
  大暑: [7, 1, 4],
  立秋: [2, 5, 8],
  处暑: [1, 4, 7],
  白露: [9, 3, 6],
  秋分: [7, 1, 4],
  寒露: [6, 9, 3],
  霜降: [5, 8, 2],
  立冬: [6, 9, 3],
  小雪: [5, 8, 2],
  大雪: [4, 7, 1],
};

type YinYang = '阳' | '阴';

type ChinaDateParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

type PalaceBoardState = {
  star: string;
  door: string;
  god: string;
  skyGan: string;
  skyExtraGan: string | null;
  groundGan: string;
  groundExtraGan: string | null;
  outGan: string | null;
  outExtraGan: string | null;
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
      throw new AppError('API_ERROR', 500, `无法解析中国时区时间片段：${type}`);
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

function getStemAndBranch(ganzhi: string): { stem: string; branch: string } {
  const [stem = '', branch = ''] = Array.from(ganzhi);
  return { stem, branch };
}

function hasAnyBranch(branches: string[], targetValue: string) {
  return Array.from(targetValue).some((item) => branches.includes(item));
}

function getXunShou(ganzhi: string): string {
  const jiaZi = Array.from({ length: 60 }, (_, index) => {
    return STEMS[index % STEMS.length]! + BRANCHES[index % BRANCHES.length]!;
  });
  const index = jiaZi.indexOf(ganzhi);

  if (index < 0) {
    throw new AppError('API_ERROR', 500, `无法识别干支：${ganzhi}`);
  }

  return jiaZi[Math.floor(index / 10) * 10]!;
}

function getYuanIndex(branch: string): 0 | 1 | 2 {
  if (['子', '午', '卯', '酉'].includes(branch)) {
    return 0;
  }

  if (['寅', '申', '巳', '亥'].includes(branch)) {
    return 1;
  }

  return 2;
}

function resolveChartMeta(datetime: Date) {
  const solar = buildSolar(datetime);
  const lunar = solar.getLunar();
  const prevJieQi = lunar.getPrevJieQi();

  if (!prevJieQi) {
    throw new AppError('API_ERROR', 500, '无法获取排盘所需节气。');
  }

  const solarTerm = prevJieQi.getName();
  const yearGanzhi = lunar.getYearInGanZhiExact();
  const monthGanzhi = lunar.getMonthInGanZhiExact();
  // lunar.getDayInGanZhiExact() 已在 23:00（晚子时）自动切日，不得再手动 +1。
  const dayGanzhi = lunar.getDayInGanZhiExact();
  const hourGanzhi = lunar.getTimeInGanZhi();
  const rikong = lunar.getDayXunKongExact();
  const shikong = lunar.getTimeXunKong();

  const { stem, branch } = getStemAndBranch(dayGanzhi);
  const stemIndex = STEMS.indexOf(stem as (typeof STEMS)[number]);
  const branchIndex = BRANCHES.indexOf(branch as (typeof BRANCHES)[number]);

  if (stemIndex < 0 || branchIndex < 0) {
    throw new AppError('API_ERROR', 500, '无法解析排盘所需日柱。');
  }

  const fuTouOffset = stemIndex % 5;
  const fuTouBranch = BRANCHES[
    ((branchIndex - fuTouOffset) % BRANCHES.length + BRANCHES.length) %
      BRANCHES.length
  ]!;
  const yuanIndex = getYuanIndex(fuTouBranch);
  const yinYang: YinYang = YANG_DUN_TERMS.has(solarTerm) ? '阳' : '阴';
  const juTable =
    yinYang === '阳' ? YANG_DUN_TABLE[solarTerm] : YIN_DUN_TABLE[solarTerm];

  if (!juTable) {
    throw new AppError('API_ERROR', 500, `当前节气暂不支持排盘：${solarTerm}`);
  }

  return {
    solarTerm,
    yearGanzhi,
    monthGanzhi,
    dayGanzhi,
    hourGanzhi,
    rikong,
    shikong,
    yinYang,
    ju: juTable[yuanIndex],
  };
}

function stepPalace1To9(startPalace: number, stepCount: number, yinYang: YinYang): number {
  const offset = yinYang === '阳' ? stepCount : -stepCount;
  return (((startPalace - 1 + offset) % 9) + 9) % 9 + 1;
}

function buildEarthPlate(ju: number, yinYang: YinYang): Map<number, string> {
  const earthPlate = new Map<number, string>();

  SANQI_LIUYI.forEach((stem, index) => {
    earthPlate.set(stepPalace1To9(ju, index, yinYang), stem);
  });

  return earthPlate;
}

function findStemPalace(earthPlate: Map<number, string>, stem: string): number {
  for (const [palace, itemStem] of earthPlate.entries()) {
    if (itemStem === stem) {
      return palace;
    }
  }

  throw new AppError('API_ERROR', 500, `地盘中未找到天干：${stem}`);
}

function getValueStarOrigin(hourGanzhi: string, earthPlate: Map<number, string>) {
  const xunShou = getXunShou(hourGanzhi);
  const xunHeadGan = LIUJIA_XUN[xunShou];

  if (!xunHeadGan) {
    throw new AppError('API_ERROR', 500, `无法映射旬首六仪：${xunShou}`);
  }

  const originPalace = findStemPalace(earthPlate, xunHeadGan);
  const originEffectivePalace = originPalace === 5 ? 2 : originPalace;
  const valueStar = HOME_STAR_BY_PALACE[originPalace] ?? '天禽';

  return {
    xunShou,
    xunHeadGan,
    valueStar,
    originPalace,
    originEffectivePalace,
  };
}

function getValueStarPalace(
  hourGanzhi: string,
  xunHeadGan: string,
  earthPlate: Map<number, string>,
): { actualHourStem: string; rawHourPalace: number; valueStarPalace: number } {
  const { stem } = getStemAndBranch(hourGanzhi);
  const actualHourStem = stem === '甲' ? xunHeadGan : stem;
  const rawHourPalace = findStemPalace(earthPlate, actualHourStem);

  return {
    actualHourStem,
    rawHourPalace,
    valueStarPalace: rawHourPalace === 5 ? 2 : rawHourPalace,
  };
}

function getValueDoor(
  hourGanzhi: string,
  xunShou: string,
  originPalace: number,
  originEffectivePalace: number,
  yinYang: YinYang,
): { valueDoor: string; rawDoorPalace: number; valueDoorPalace: number } {
  const valueDoor = HOME_DOOR_BY_PALACE[originEffectivePalace] ?? '死门';
  const { branch } = getStemAndBranch(hourGanzhi);
  const { branch: xunBranch } = getStemAndBranch(xunShou);
  const stepCount =
    (BRANCHES.indexOf(branch as (typeof BRANCHES)[number]) -
      BRANCHES.indexOf(xunBranch as (typeof BRANCHES)[number]) +
      BRANCHES.length) %
    BRANCHES.length;
  // 标准飞宫寻值使：中五宫须计为一步，仅当最终停落中五宫时寄坤二宫。
  const rawDoorPalace = stepPalace1To9(originPalace, stepCount, yinYang);

  return {
    valueDoor,
    rawDoorPalace,
    valueDoorPalace: rawDoorPalace === 5 ? 2 : rawDoorPalace,
  };
}

function buildHiddenStems(
  actualHourStem: string,
  valueDoorPalace: number,
  earthPlate: Map<number, string>,
  yinYang: YinYang,
): { outGan: Map<number, string>; centerOutGan: string } {
  const startStemIndex = SANQI_LIUYI.indexOf(
    actualHourStem as (typeof SANQI_LIUYI)[number],
  );

  if (startStemIndex < 0) {
    throw new AppError('API_ERROR', 500, `无法排布暗干：${actualHourStem}`);
  }

  const doorEarthStem = earthPlate.get(valueDoorPalace);
  const collidesWithEarth = doorEarthStem === actualHourStem;
  const startPalace = collidesWithEarth ? 5 : valueDoorPalace;
  const outGan = new Map<number, string>();

  for (let index = 0; index < SANQI_LIUYI.length; index += 1) {
    const palace = stepPalace1To9(startPalace, index, yinYang);
    const stem = SANQI_LIUYI[(startStemIndex + index) % SANQI_LIUYI.length]!;
    outGan.set(palace, stem);
  }

  return {
    outGan,
    centerOutGan: outGan.get(5)!,
  };
}

function buildPalaceBoard(
  earthPlate: Map<number, string>,
  originEffectivePalace: number,
  valueStarPalace: number,
  valueDoorPalace: number,
  actualHourStem: string,
  yinYang: YinYang,
): Map<number, PalaceBoardState> {
  const centerEarthGan = earthPlate.get(5)!;
  const board = new Map<number, PalaceBoardState>();

  for (let position = 1; position <= 9; position += 1) {
    board.set(position, {
      star: position === 5 ? '天禽' : EMPTY_SLOT,
      door: EMPTY_SLOT,
      god: EMPTY_SLOT,
      skyGan: '',
      skyExtraGan: null,
      groundGan: position === 5 ? '' : earthPlate.get(position) ?? '',
      groundExtraGan: position === 2 ? centerEarthGan : null,
      outGan: null,
      outExtraGan: null,
    });
  }

  // 1. 天盘（九星 + 天盘干 + 天禽寄干）：无论阳遁阴遁，一律顺时针旋转。
  const starOriginIdx = RING_CLOCKWISE.indexOf(originEffectivePalace);
  const starTargetIdx = RING_CLOCKWISE.indexOf(valueStarPalace);

  for (let offset = 0; offset < RING_CLOCKWISE.length; offset += 1) {
    const srcPalace = RING_CLOCKWISE[(starOriginIdx + offset) % RING_CLOCKWISE.length]!;
    const dstPalace = RING_CLOCKWISE[(starTargetIdx + offset) % RING_CLOCKWISE.length]!;
    const cell = board.get(dstPalace)!;

    cell.star = HOME_STAR_BY_PALACE[srcPalace]!;
    cell.skyGan = earthPlate.get(srcPalace)!;
    cell.skyExtraGan = srcPalace === 2 ? centerEarthGan : null;
  }

  // 2. 人盘（八门）：无论阳遁阴遁，一律顺时针旋转。
  const doorOriginIdx = RING_CLOCKWISE.indexOf(originEffectivePalace);
  const doorTargetIdx = RING_CLOCKWISE.indexOf(valueDoorPalace);

  for (let offset = 0; offset < RING_CLOCKWISE.length; offset += 1) {
    const srcPalace = RING_CLOCKWISE[(doorOriginIdx + offset) % RING_CLOCKWISE.length]!;
    const dstPalace = RING_CLOCKWISE[(doorTargetIdx + offset) % RING_CLOCKWISE.length]!;
    board.get(dstPalace)!.door = HOME_DOOR_BY_PALACE[srcPalace]!;
  }

  // 3. 神盘（八神）：小值符追大值符，阳遁顺时针、阴遁逆时针。
  const godRing = yinYang === '阳' ? RING_CLOCKWISE : RING_COUNTER_CLOCKWISE;
  const godStartIdx = godRing.indexOf(valueStarPalace);

  DEITIES.forEach((god, offset) => {
    const dstPalace = godRing[(godStartIdx + offset) % godRing.length]!;
    board.get(dstPalace)!.god = god;
  });

  // 4. 暗干：时干入值使门宫阳顺阴逆飞布，逢伏吟/同干入中五宫飞布，中五寄坤二。
  const { outGan, centerOutGan } = buildHiddenStems(
    actualHourStem,
    valueDoorPalace,
    earthPlate,
    yinYang,
  );

  for (const position of RING_CLOCKWISE) {
    const cell = board.get(position)!;
    cell.outGan = outGan.get(position) ?? null;
    cell.outExtraGan = position === 2 ? centerOutGan : null;
  }

  return board;
}

function computePalaceFlags(
  position: number,
  skyGan: string,
  skyExtraGan: string | null,
  door: string,
  emptyMarkers: string[],
): PalaceFlag[] {
  if (position === 5) {
    return [];
  }

  const flags: PalaceFlag[] = [];
  const stems = [skyGan, skyExtraGan].filter((item): item is string => Boolean(item));

  if (emptyMarkers.length > 0) {
    flags.push('空亡');
  }

  if (stems.some((stem) => JIXING_PALACE_BY_STEM[stem] === position)) {
    flags.push('击刑');
  }

  if (stems.some((stem) => RUMU_PALACE_BY_STEM[stem] === position)) {
    flags.push('入墓');
  }

  const doorElement = DOOR_WUXING_MAP[door];
  const palaceElement = PALACE_WUXING_MAP[position];

  if (doorElement && palaceElement && WUXING_OVERCOME_MAP[doorElement] === palaceElement) {
    flags.push('门迫');
  }

  return flags;
}

function formatValueStar(valueStar: string): string {
  return valueStar === '天芮' ? '禽芮' : valueStar;
}

export function generateQimenChart(datetime: Date): QimenResult {
  const {
    solarTerm,
    yearGanzhi,
    monthGanzhi,
    dayGanzhi,
    hourGanzhi,
    rikong,
    shikong,
    yinYang,
    ju,
  } = resolveChartMeta(datetime);
  const earthPlate = buildEarthPlate(ju, yinYang);
  const {
    xunShou,
    xunHeadGan,
    valueStar,
    originPalace,
    originEffectivePalace,
  } = getValueStarOrigin(hourGanzhi, earthPlate);
  const { actualHourStem, valueStarPalace } = getValueStarPalace(
    hourGanzhi,
    xunHeadGan,
    earthPlate,
  );
  const { valueDoor, valueDoorPalace } = getValueDoor(
    hourGanzhi,
    xunShou,
    originPalace,
    originEffectivePalace,
    yinYang,
  );
  const board = buildPalaceBoard(
    earthPlate,
    originEffectivePalace,
    valueStarPalace,
    valueDoorPalace,
    actualHourStem,
    yinYang,
  );

  const { stem: hourStem, branch: hourBranch } = getStemAndBranch(hourGanzhi);
  const { stem: dayStem } = getStemAndBranch(dayGanzhi);
  const isFuyin =
    valueStarPalace === originEffectivePalace &&
    valueDoorPalace === originEffectivePalace;
  const isFanyin =
    OPPOSITE_PALACE_MAP[valueStarPalace] === originEffectivePalace &&
    OPPOSITE_PALACE_MAP[valueDoorPalace] === originEffectivePalace;
  const isWubuyushi = WU_BU_YU_SHI_MAP[dayStem] === hourStem;
  const horseBranch = HORSE_BRANCH_BY_BRANCH[hourBranch];

  const mappedPalaces: QimenPalace[] = GRID_ORDER.map((position, index) => {
    const cell = board.get(position);

    if (!cell) {
      throw new AppError('API_ERROR', 500, `奇门盘缺少宫位：${position}`);
    }

    const branches = PALACE_BRANCH_MAP[position] ?? [];
    const emptyMarkers = [
      ...(hasAnyBranch(branches, rikong) ? ['日空'] : []),
      ...(hasAnyBranch(branches, shikong) ? ['时空'] : []),
    ];
    const palaceFlags = computePalaceFlags(
      position,
      cell.skyGan,
      cell.skyExtraGan,
      cell.door,
      emptyMarkers,
    );

    return {
      index,
      position,
      name: PALACE_NAMES[position]!,
      star: cell.star,
      door: cell.door,
      god: cell.god,
      skyGan: cell.skyGan,
      skyExtraGan: cell.skyExtraGan,
      groundGan: cell.groundGan,
      groundExtraGan: cell.groundExtraGan,
      outGan: cell.outGan,
      outExtraGan: cell.outExtraGan,
      branches,
      wuxing: PALACE_WUXING_MAP[position] ?? '',
      emptyMarkers,
      palaceFlags,
    };
  });

  return {
    yinYang,
    ju,
    valueStar: formatValueStar(valueStar),
    valueDoor,
    palaces: mappedPalaces,
    meta: {
      analysisTime: datetime.toISOString(),
      solarTerm,
      xunHead: xunShou,
      xunHeadGan,
      yearGanzhi,
      monthGanzhi,
      dayGanzhi,
      hourGanzhi,
      rikong,
      shikong,
      horseBranch,
      isFuyin,
      isFanyin,
      isWubuyushi,
      valueStarPalace,
      valueDoorPalace,
    },
  };
}
