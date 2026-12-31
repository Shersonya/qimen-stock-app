/**
 * Strictly Causal Pre-Market 08:50 Split-Cap Screening & De-Crowding Engine
 * + 09:30 (巳时) True Zhuanpan Chaibu Qimen Cultural Telemetry.
 *
 * Pure TypeScript, zero Node-only builtins (safe for both SSR and Client Workbench).
 * Reuses the repository's mathematically verified Qimen engine (`@/lib/qimen/engine`),
 * A-share board/ST/stop primitives (`@/lib/chanlun/engine`), and V3 5-state emotion
 * cycle (`@/lib/chanlun/backtest`) with zero duplicated core algorithms.
 *
 * Hard Causal & Empirical Invariants:
 * 1. Strictly <= T-1 close data (any record with `asOfDate > cutoffDate` is dropped).
 * 2. Strict non-ST exclusion (`ST / *ST / SST / PT / 退市` -> `stCount === 0`).
 * 3. Causal circulating market-cap split: Large-Cap Top 30% (right-side momentum)
 *    vs Mid/Small-Cap Bot 70% (non-limit-up ambush, strictly `pctChg < +5%`).
 * 4. Sector de-crowding cap (default max 2 picks per Shenwan Level-1 sector) +
 *    V3 5-state emotion budget & paced batching (`FREEZE_EBB` = 0% hard warning).
 * 5. True 09:30 Si-hour Qimen chart is strictly labeled 「观象与节拍参考 · 不作硬拦截」.
 */

import { Solar } from 'lunar-typescript';

import {
  evaluateV3SentimentFromDragonSnapshot,
  type AShareV3SentimentEvaluation,
  type AShareV3SentimentState,
} from '@/lib/chanlun/backtest';
import {
  computeBoardAdaptiveStopPx,
  getAShareBoardTag,
  getAShareLimitPct,
  isAShareStName,
  type AShareBoardTag,
} from '@/lib/chanlun/engine';
import type {
  ChanlunGraftTag,
  DragonHeadV2Snapshot,
  SignalPoolStock,
  ZtKind,
} from '@/lib/contracts/dragon-head-v2';
import type { Market, QimenPalace } from '@/lib/contracts/qimen';
import { generateQimenChart } from '@/lib/qimen/engine';
import { shiftDateString } from '@/lib/utils/date';

export type WuXingElement = '木' | '火' | '土' | '金' | '水';

export type PremarketSizeTier = 'LARGE_TOP30' | 'MID_SMALL_BOT70';

export const PREMARKET_QIMEN_POLICY_LABEL = '观象与节拍参考 · 不作硬拦截';

export const PREMARKET_QIMEN_POLICY_NOTICE =
  '经 3,000 非 ST 流动 A 股（2021–2026）500× 循环移位置换检验（p=0.3034），09:30 巳时奇门盘面仅作盘前观象与节拍文化参考，不作资金硬拦截；入场与风控严格由 V3 五态情绪 + 缠论量价 + 行业去拥挤节拍驱动。';

export const PREMARKET_EMPIRICAL_FOOTNOTE =
  '实证注脚（3,000 非 ST 流动 A 股盲测 · ST=0 · 零前视）：大盘（Top 30%）适配右侧动量（OOS CAGR +12.6% / PF 1.24）；中小盘（Bot 70%）强制非涨停且 <+5% 潜伏叠加行业去拥挤与分批节拍，将全周期最大回撤由 65.7% 压降至 33.1%（OOS CAGR +16.0% / PF 1.53）；500× 置换检验（p=0.3034）证实超额来自大小盘分治、去拥挤与 V3 五态情绪控仓，09:30 奇门仅作观象与节拍参考。';

export const PREMARKET_WUXING_SHENWAN_GUIDE: Readonly<Record<WuXingElement, string>> =
  Object.freeze({
    木: '医药生物 / 传媒 / 农林牧渔 / 轻工 / 纺服 / 美容',
    火: '电子 / 计算机 / 通信 / 电力设备 / 石化 / 家电',
    土: '房地产 / 建筑装饰 / 建材 / 基础化工 / 煤炭',
    金: '银行 / 非银 / 有色金属 / 国防军工 / 钢铁 / 机械 / 汽车',
    水: '交通运输 / 商贸零售 / 社会服务 / 公用事业 / 环保 / 食品饮料',
  });

const ELEMENTS: readonly WuXingElement[] = ['木', '火', '土', '金', '水'];

const WUXING_PALACES: Readonly<Record<WuXingElement, readonly number[]>> = {
  水: [1],
  木: [3, 4],
  火: [9],
  金: [6, 7],
  土: [2, 8],
};

const STEM_WUXING: Readonly<Record<string, WuXingElement>> = {
  甲: '木',
  乙: '木',
  丙: '火',
  丁: '火',
  戊: '土',
  己: '土',
  庚: '金',
  辛: '金',
  壬: '水',
  癸: '水',
};

const BRANCH_WUXING: Readonly<Record<string, WuXingElement>> = {
  寅: '木',
  卯: '木',
  巳: '火',
  午: '火',
  辰: '土',
  戌: '土',
  丑: '土',
  未: '土',
  申: '金',
  酉: '金',
  亥: '水',
  子: '水',
};

const WX_PRODUCES: Readonly<Record<WuXingElement, WuXingElement>> = {
  木: '火',
  火: '土',
  土: '金',
  金: '水',
  水: '木',
};

const WX_OVERCOMES: Readonly<Record<WuXingElement, WuXingElement>> = {
  木: '土',
  土: '水',
  水: '火',
  火: '金',
  金: '木',
};

const BRANCH_CLASH: Readonly<Record<string, string>> = {
  子: '午',
  午: '子',
  丑: '未',
  未: '丑',
  寅: '申',
  申: '寅',
  卯: '酉',
  酉: '卯',
  辰: '戌',
  戌: '辰',
  巳: '亥',
  亥: '巳',
};

const BRANCH_HARMONY: Readonly<Record<string, string>> = {
  子: '丑',
  丑: '子',
  寅: '亥',
  亥: '寅',
  卯: '戌',
  戌: '卯',
  辰: '酉',
  酉: '辰',
  巳: '申',
  申: '巳',
  午: '未',
  未: '午',
};

const AUSPICIOUS_DOORS = new Set(['开门', '休门', '生门', '景门']);
const SANQI = new Set(['乙', '丙', '丁']);
const MAJOR_8_TERMS = new Set([
  '立春',
  '春分',
  '立夏',
  '夏至',
  '立秋',
  '秋分',
  '立冬',
  '冬至',
]);

const SW2_TO_WUXING: Readonly<Record<string, readonly [string, WuXingElement]>> = {
  // 木 (Wood)
  化学制药: ['医药生物', '木'],
  中药Ⅱ: ['医药生物', '木'],
  生物制品: ['医药生物', '木'],
  医疗器械: ['医药生物', '木'],
  医疗服务: ['医药生物', '木'],
  医药商业: ['医药生物', '木'],
  游戏Ⅱ: ['传媒', '木'],
  影视院线: ['传媒', '木'],
  数字媒体: ['传媒', '木'],
  广告营销: ['传媒', '木'],
  出版: ['传媒', '木'],
  电视广播Ⅱ: ['传媒', '木'],
  养殖业: ['农林牧渔', '木'],
  饲料: ['农林牧渔', '木'],
  农产品加工: ['农林牧渔', '木'],
  种植业: ['农林牧渔', '木'],
  渔业: ['农林牧渔', '木'],
  动物保健Ⅱ: ['农林牧渔', '木'],
  林业Ⅱ: ['农林牧渔', '木'],
  造纸: ['轻工制造', '木'],
  包装印刷: ['轻工制造', '木'],
  家居用品: ['轻工制造', '木'],
  文娱用品: ['轻工制造', '木'],
  纺织制造: ['纺织服饰', '木'],
  服装家纺: ['纺织服饰', '木'],
  饰品: ['纺织服饰', '木'],
  化妆品: ['美容护理', '木'],
  医疗美容: ['美容护理', '木'],
  个护用品: ['美容护理', '木'],
  综合Ⅱ: ['综合', '木'],
  // 火 (Fire)
  半导体: ['电子', '火'],
  消费电子: ['电子', '火'],
  元件: ['电子', '火'],
  光学光电子: ['电子', '火'],
  其他电子Ⅱ: ['电子', '火'],
  电子化学品Ⅱ: ['电子', '火'],
  软件开发: ['计算机', '火'],
  IT服务Ⅱ: ['计算机', '火'],
  计算机设备: ['计算机', '火'],
  通信设备: ['通信', '火'],
  通信服务: ['通信', '火'],
  电池: ['电力设备', '火'],
  光伏设备: ['电力设备', '火'],
  电网设备: ['电力设备', '火'],
  风电设备: ['电力设备', '火'],
  其他电源设备Ⅱ: ['电力设备', '火'],
  电机Ⅱ: ['电力设备', '火'],
  油气开采Ⅱ: ['石油石化', '火'],
  炼化及贸易: ['石油石化', '火'],
  油服工程: ['石油石化', '火'],
  白色家电: ['家用电器', '火'],
  黑色家电: ['家用电器', '火'],
  小家电: ['家用电器', '火'],
  照明设备Ⅱ: ['家用电器', '火'],
  厨卫电器: ['家用电器', '火'],
  家电零部件Ⅱ: ['家用电器', '火'],
  // 土 (Earth)
  房地产开发: ['房地产', '土'],
  房地产服务: ['房地产', '土'],
  基础建设: ['建筑装饰', '土'],
  房屋建设Ⅱ: ['建筑装饰', '土'],
  专业工程: ['建筑装饰', '土'],
  装修装饰Ⅱ: ['建筑装饰', '土'],
  工程咨询服务Ⅱ: ['建筑装饰', '土'],
  水泥: ['建筑材料', '土'],
  玻璃玻纤: ['建筑材料', '土'],
  装修建材: ['建筑材料', '土'],
  化学制品: ['基础化工', '土'],
  化学原料: ['基础化工', '土'],
  农化制品: ['基础化工', '土'],
  化学纤维: ['基础化工', '土'],
  塑料: ['基础化工', '土'],
  橡胶: ['基础化工', '土'],
  非金属材料Ⅱ: ['基础化工', '土'],
  煤炭开采: ['煤炭', '土'],
  焦炭Ⅱ: ['煤炭', '土'],
  // 金 (Metal)
  银行Ⅱ: ['银行', '金'],
  证券Ⅱ: ['非银金融', '金'],
  保险Ⅱ: ['非银金融', '金'],
  多元金融: ['非银金融', '金'],
  工业金属: ['有色金属', '金'],
  贵金属: ['有色金属', '金'],
  小金属: ['有色金属', '金'],
  能源金属: ['有色金属', '金'],
  金属新材料: ['有色金属', '金'],
  航空装备Ⅱ: ['国防军工', '金'],
  航天装备Ⅱ: ['国防军工', '金'],
  航海装备Ⅱ: ['国防军工', '金'],
  地面兵装Ⅱ: ['国防军工', '金'],
  军工电子Ⅱ: ['国防军工', '金'],
  普钢: ['钢铁', '金'],
  特钢Ⅱ: ['钢铁', '金'],
  冶钢原料: ['钢铁', '金'],
  通用设备: ['机械设备', '金'],
  专用设备: ['机械设备', '金'],
  自动化设备: ['机械设备', '金'],
  工程机械: ['机械设备', '金'],
  轨交设备Ⅱ: ['机械设备', '金'],
  乘用车: ['汽车', '金'],
  商用车: ['汽车', '金'],
  汽车零部件: ['汽车', '金'],
  汽车服务: ['汽车', '金'],
  摩托车及其他: ['汽车', '金'],
  // 水 (Water)
  航运港口: ['交通运输', '水'],
  物流: ['交通运输', '水'],
  铁路公路: ['交通运输', '水'],
  航空机场: ['交通运输', '水'],
  一般零售: ['商贸零售', '水'],
  互联网电商: ['商贸零售', '水'],
  旅游零售Ⅱ: ['商贸零售', '水'],
  贸易Ⅱ: ['商贸零售', '水'],
  专业连锁Ⅱ: ['商贸零售', '水'],
  酒店餐饮: ['社会服务', '水'],
  旅游及景区: ['社会服务', '水'],
  教育: ['社会服务', '水'],
  专业服务: ['社会服务', '水'],
  体育Ⅱ: ['社会服务', '水'],
  电力: ['公用事业', '水'],
  燃气Ⅱ: ['公用事业', '水'],
  水务Ⅱ: ['公用事业', '水'],
  环境治理: ['环保', '水'],
  环保设备Ⅱ: ['环保', '水'],
  白酒Ⅱ: ['食品饮料', '水'],
  非白酒: ['食品饮料', '水'],
  饮料乳品: ['食品饮料', '水'],
  调味发酵品Ⅱ: ['食品饮料', '水'],
  食品加工: ['食品饮料', '水'],
  休闲食品: ['食品饮料', '水'],
};

export type PremarketQimenElementRow = {
  element: WuXingElement;
  monthLabel: '旺' | '相' | '休' | '囚' | '死';
  monthScore: number;
  daySupport: number;
  doors: string[];
  hasAuspGate: boolean;
  hasCleanAuspGate: boolean;
  p1Strict: boolean;
  p1Broad: boolean;
  p1Score: number;
  shenwanSectors: string;
};

export type PremarketQimenTelemetry = {
  chartDate: string;
  chartTimeLabel: string;
  policyLabel: string;
  policyNotice: string;
  yinYang: '阳' | '阴';
  ju: number;
  solarTerm: string;
  juLabel: string;
  yearGanzhi: string;
  monthGanzhi: string;
  dayGanzhi: string;
  hourGanzhi: string;
  ganzhiLine: string;
  valueStar: string;
  valueStarPalace: number;
  valueDoor: string;
  valueDoorPalace: number;
  rikong: string;
  shikong: string;
  horseBranch: string;
  nearestTermName: string;
  minSolarTermDistDays: number;
  isSolarTermWin1d: boolean;
  isMajorTermWin1d: boolean;
  dayHourClash: boolean;
  dayHourHarmony: boolean;
  isFuyin: boolean;
  isFanyin: boolean;
  isWubuyushi: boolean;
  zhiShiKong: boolean;
  zhiShiShiKong: boolean;
  shengKong: boolean;
  coreMenPo: boolean;
  rhythmTags: string[];
  wuxingRanking: PremarketQimenElementRow[];
};

export type PremarketCandidateInput = {
  code: string;
  name: string;
  market: Market;
  asOfDate?: string;
  close: number;
  prevClose?: number;
  pctChg: number;
  mvYi: number;
  avgAmt20Yi: number;
  industry: string;
  subIndustry?: string;
  ztKind?: ZtKind;
  lbc?: number;
  ret20Pct?: number | null;
  pos60?: number | null;
  vr20?: number | null;
  ma5?: number | null;
  ma10?: number | null;
  ma20?: number | null;
  geneScore?: number;
  lt20?: number;
  sigLabel?: string;
  tierLabel?: string;
  chanlunGraft?: ChanlunGraftTag | null;
  stopRefPrice?: number | null;
};

export type PremarketWatchItem = {
  code: string;
  name: string;
  market: Market;
  boardTag: AShareBoardTag;
  sizeTier: PremarketSizeTier;
  sizeLabel: '大盘 Top30%' | '中小盘 Bot70%';
  sectorSw1: string;
  sectorRaw: string;
  wuxing: WuXingElement;
  wuxingMonthLabel: PremarketQimenElementRow['monthLabel'];
  wuxingRank: number;
  chanlunTag: string;
  chanlunSource: 'graft' | 'causal_tech';
  pctChg: number;
  close: number;
  avgAmt20Yi: number;
  mvYi: number;
  stopPx: number;
  stopWidthPct: number;
  defensePx: number;
  compositeScore: number;
  sectorOrdinal: number;
  sectorCap: number;
  batchIndex: 0 | 1 | 2 | 3;
  batchBadge: string;
  isLimitUp: boolean;
  chanlunGraft?: ChanlunGraftTag | null;
};

export type PremarketV3BudgetPlan = {
  state: AShareV3SentimentState;
  stateCn: string;
  budgetPct: number;
  newEntryAllowed: boolean;
  recommendedSlots: number;
  recommendedMaxSlots: number;
  batchCadenceLabel: string;
  warningBanner: string | null;
  actionDirective: string;
  telemetry: {
    pctAboveMa20: number | null;
    limitUpCount: number;
    limitDownCount: number;
    explodedCount: number;
    blastRatePct: number;
    yestLuPremPct: number;
  };
};

export type PremarketSplitCapOptions = {
  minLiqYi: number;
  smallCapMaxPct: number;
  largeCapQuantile: number;
  maxPerSector: number;
  maxLargeCapPicks: number;
  maxSmallCapPicks: number;
};

export const DEFAULT_PREMARKET_OPTIONS: Readonly<PremarketSplitCapOptions> = Object.freeze({
  minLiqYi: 0.5,
  smallCapMaxPct: 5.0,
  largeCapQuantile: 0.7,
  maxPerSector: 2,
  maxLargeCapPicks: 8,
  maxSmallCapPicks: 10,
});

export type PremarketSplitCapAudit = {
  totalInputCount: number;
  futureTrimmedCount: number;
  excludedStCount: number;
  excludedLowLiqCount: number;
  validLiquidCount: number;
  stCount: number;
  mvCutoffYi: number;
  largeCapEligibleCount: number;
  smallCapAmbushEligibleCount: number;
  smallCapRejectedLimitOrHotCount: number;
  largeCapDeCrowdedCount: number;
  smallCapDeCrowdedCount: number;
  maxPerSector: number;
  smallCapMaxPctInvariant: number;
};

export type PremarketSplitCapReport = {
  asOfDate: string;
  chartDate: string;
  decisionTimeLabel: string;
  sourceLabel: string;
  qimen: PremarketQimenTelemetry;
  v3Plan: PremarketV3BudgetPlan;
  largeCapPool: PremarketWatchItem[];
  smallCapAmbushPool: PremarketWatchItem[];
  audit: PremarketSplitCapAudit;
  empiricalFootnote: string;
  markdownText: string;
};

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function wxRelation(
  src: WuXingElement,
  dst: WuXingElement,
): '比和' | '生' | '泄' | '克' | '耗' {
  if (src === dst) return '比和';
  if (WX_PRODUCES[src] === dst) return '生';
  if (WX_PRODUCES[dst] === src) return '泄';
  if (WX_OVERCOMES[src] === dst) return '克';
  return '耗';
}

function getMonthWuXingStrength(
  monthBranch: string,
): Record<WuXingElement, { score: number; label: PremarketQimenElementRow['monthLabel'] }> {
  const mEl = BRANCH_WUXING[monthBranch] ?? '土';
  const out = {} as Record<
    WuXingElement,
    { score: number; label: PremarketQimenElementRow['monthLabel'] }
  >;
  for (const el of ELEMENTS) {
    if (el === mEl) out[el] = { score: 2, label: '旺' };
    else if (WX_PRODUCES[mEl] === el) out[el] = { score: 1, label: '相' };
    else if (WX_PRODUCES[el] === mEl) out[el] = { score: 0, label: '休' };
    else if (WX_OVERCOMES[el] === mEl) out[el] = { score: -1, label: '囚' };
    else out[el] = { score: -2, label: '死' };
  }
  return out;
}

/**
 * Strict Non-ST / Non-Delisting hygiene predicate (`ST / *ST / SST / S*ST / PT / 退市 / 退`).
 */
export function isPremarketStOrDelisted(name?: string | null): boolean {
  const normalized = String(name ?? '').trim();
  if (!normalized) return false;
  return isAShareStName(normalized) || /\*?ST|退市|^PT/i.test(normalized);
}

/**
 * Board-exact limit-up predicate (`10cm / 20cm / 30cm`) to prevent post-close limit-up chasing.
 */
export function isPremarketLimitUp(input: {
  code: string;
  pctChg: number;
  ztKind?: ZtKind;
  limitUpLocked?: boolean;
}): boolean {
  if (input.ztKind === 'zt' || input.limitUpLocked === true) {
    return true;
  }
  const limitPct = getAShareLimitPct(input.code);
  return Number.isFinite(input.pctChg) && input.pctChg >= limitPct - 0.35;
}

/**
 * Deterministic Shenwan L2/L1 -> WuXing Sector Mapping (100% aligned with 3,000-stock study).
 */
export function mapIndustryToWuXing(
  industry?: string | null,
  subIndustry?: string | null,
): { sw1: string; sw2: string; wuxing: WuXingElement } {
  const ind = String(industry ?? '').trim();
  const sub = String(subIndustry ?? '').trim();

  if (ind && SW2_TO_WUXING[ind]) {
    const [sw1, wuxing] = SW2_TO_WUXING[ind]!;
    return { sw1, sw2: ind, wuxing };
  }
  if (sub && SW2_TO_WUXING[sub]) {
    const [sw1, wuxing] = SW2_TO_WUXING[sub]!;
    return { sw1, sw2: sub, wuxing };
  }

  const combined = `${ind} ${sub}`.trim();
  if (
    /医药|制药|生物|医疗|中药|传媒|影视|游戏|出版|广告|农|牧|渔|林|造纸|轻工|家居|纺织|服装|美容|化妆/.test(
      combined,
    )
  ) {
    return { sw1: ind || '医药传媒农轻', sw2: sub || ind || '木系行业', wuxing: '木' };
  }
  if (
    /电子|半导体|芯片|计算机|软件|IT|通信|信息|互联网|光模块|电气|电力设备|光伏|电池|风电|电网|石油|油气|炼化|家电|光电|算力/.test(
      combined,
    )
  ) {
    return { sw1: ind || '科技电子电新', sw2: sub || ind || '火系行业', wuxing: '火' };
  }
  if (/地产|建筑|建材|水泥|玻璃|化工|化学|煤炭|焦炭|矿|塑料|橡胶/.test(combined)) {
    return { sw1: ind || '地产建工化工', sw2: sub || ind || '土系行业', wuxing: '土' };
  }
  if (
    /银行|证券|保险|金融|有色|金属|军工|航空|航天|航海|兵装|钢铁|特钢|机械|设备|汽车|车|轨交|磁材/.test(
      combined,
    )
  ) {
    return { sw1: ind || '金融金属军工机械', sw2: sub || ind || '金系行业', wuxing: '金' };
  }
  if (
    /交通|航运|港口|物流|铁路|公路|机场|零售|电商|商贸|旅游|酒店|餐饮|公用|电力|燃气|环保|水务|食品|饮料|白酒|服务|教育/.test(
      combined,
    )
  ) {
    return { sw1: ind || '交运公用商贸食饮', sw2: sub || ind || '水系行业', wuxing: '水' };
  }
  return { sw1: ind || '综合', sw2: sub || ind || '综合', wuxing: '土' };
}

/**
 * Resolve next trading weekday (`YYYY-MM-DD`) strictly after `T-1` close date `asOfDate`.
 */
export function resolveNextTradingWeekday(asOfDate: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(asOfDate)) {
    return asOfDate;
  }
  let candidate = shiftDateString(asOfDate, 1);
  for (let step = 0; step < 5; step += 1) {
    const [y, m, d] = candidate.split('-').map(Number);
    const weekday = new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay();
    if (weekday >= 1 && weekday <= 5) {
      return candidate;
    }
    candidate = shiftDateString(candidate, 1);
  }
  return candidate;
}

/**
 * Compute deterministic 09:30 (巳时) True Zhuanpan Chaibu Qimen telemetry for `chartDate` (`YYYY-MM-DD`).
 * Reuses `generateQimenChart` from `@/lib/qimen/engine` with zero algorithmic duplication.
 */
export function computePremarketQimen0930(chartDate: string): PremarketQimenTelemetry {
  const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(chartDate) ? chartDate : '2026-12-31';
  const [y, m, d] = safeDate.split('-').map(Number);
  const chartDatetime = new Date(`${safeDate}T09:30:00+08:00`);
  const qimen = generateQimenChart(chartDatetime);

  // Exact astronomical distance in days to nearest Solar Term (prev & next)
  const solar = Solar.fromYmdHms(y!, m!, d!, 9, 30, 0);
  const lunar = solar.getLunar();
  const prevJieQi = lunar.getPrevJieQi();
  const nextJieQi = lunar.getNextJieQi();
  const curUtcMs = Date.UTC(y!, m! - 1, d!, 1, 30, 0); // 09:30 CST = 01:30 UTC
  const toUtcMs = (jq: ReturnType<typeof lunar.getPrevJieQi>) => {
    const s = jq.getSolar();
    return Date.UTC(
      s.getYear(),
      s.getMonth() - 1,
      s.getDay(),
      s.getHour() - 8,
      s.getMinute(),
      s.getSecond(),
    );
  };
  const distPrevDays = Math.abs(curUtcMs - toUtcMs(prevJieQi)) / 86_400_000;
  const distNextDays = Math.abs(toUtcMs(nextJieQi) - curUtcMs) / 86_400_000;
  const minSolarTermDistDays = Math.round(Math.min(distPrevDays, distNextDays) * 1000) / 1000;
  const nearestTermName =
    distPrevDays <= distNextDays ? prevJieQi.getName() : nextJieQi.getName();
  const isSolarTermWin1d = minSolarTermDistDays <= 1.25;
  const isMajorTermWin1d = isSolarTermWin1d && MAJOR_8_TERMS.has(nearestTermName);

  const byPos = new Map<number, QimenPalace>(
    qimen.palaces.map((palace) => [palace.position, palace]),
  );

  const meta = qimen.meta;
  if (!meta) {
    throw new Error(`Qimen chart missing metadata for ${safeDate}`);
  }
  const monthBranch = Array.from(meta.monthGanzhi)[1] ?? '子';
  const [dayStem = '甲', dayBranch = '子'] = Array.from(meta.dayGanzhi);
  const hourBranch = Array.from(meta.hourGanzhi)[1] ?? '巳';

  const valueStarPalace = meta.valueStarPalace ?? 2;
  const valueDoorPalace = meta.valueDoorPalace ?? 2;

  let shengPalace = 8;
  for (const palace of qimen.palaces) {
    if (palace.door === '生门') {
      shengPalace = palace.position;
      break;
    }
  }

  const shengCell = byPos.get(shengPalace);
  const zhiFuCell = byPos.get(valueStarPalace);
  const zhiShiCell = byPos.get(valueDoorPalace);
  const shengEl = (shengCell?.wuxing as WuXingElement | undefined) ?? '土';
  const zhifuEl = (zhiFuCell?.wuxing as WuXingElement | undefined) ?? '土';

  const hasBad3 = (cell?: QimenPalace) => {
    const flags = cell?.palaceFlags ?? [];
    if (!cell) return true;
    return flags.includes('空亡') || flags.includes('门迫') || flags.includes('入墓');
  };

  // Locate day stem on sky plate for core MenPo audit
  const actualDayStem = dayStem === '甲' ? meta.xunHeadGan : dayStem;
  const dayStemCell = qimen.palaces.find(
    (p) =>
      p.position !== 5 &&
      (p.skyGan === actualDayStem || p.skyExtraGan === actualDayStem),
  );

  // Pillar 1: WuXing Strength (旺相休囚死) + Clean Auspicious Gates
  const monthWx = getMonthWuXingStrength(monthBranch);
  const dayStemWx = STEM_WUXING[dayStem] ?? '木';
  const dayBranchWx = BRANCH_WUXING[dayBranch] ?? '土';

  const wuxingRanking: PremarketQimenElementRow[] = ELEMENTS.map((el) => {
    const ms = monthWx[el];
    let daySupport = 0;
    const relDS = wxRelation(dayStemWx, el);
    const relDB = wxRelation(dayBranchWx, el);
    if (relDS === '生' || relDS === '比和') daySupport += 1;
    else if (relDS === '克') daySupport -= 1;
    if (relDB === '生' || relDB === '比和') daySupport += 1;
    else if (relDB === '克') daySupport -= 1;

    const pList = WUXING_PALACES[el];
    let hasAuspGate = false;
    let hasCleanAuspGate = false;
    let hasSanQiClean = false;
    let allPalacesBad = true;
    const doors: string[] = [];

    for (const pos of pList) {
      const cell = byPos.get(pos);
      if (!cell) continue;
      doors.push(cell.door);
      const bad3 = hasBad3(cell);
      if (!bad3) allPalacesBad = false;
      if (AUSPICIOUS_DOORS.has(cell.door)) {
        hasAuspGate = true;
        if (!bad3) hasCleanAuspGate = true;
      }
      if (
        ((typeof cell.skyGan === 'string' && SANQI.has(cell.skyGan)) ||
          (typeof cell.skyExtraGan === 'string' && SANQI.has(cell.skyExtraGan))) &&
        !bad3
      ) {
        hasSanQiClean = true;
      }
    }

    const shengRel = wxRelation(shengEl, el);
    const zhifuRel = wxRelation(zhifuEl, el);
    const shengBoost = shengRel === '生' || shengRel === '比和' ? 1 : shengRel === '克' ? -1 : 0;
    const zhifuBoost =
      zhifuRel === '生' || zhifuRel === '比和' ? 1 : zhifuRel === '克' ? -1 : 0;

    const isMonthWangXiang = ms.score >= 1;
    const isMonthDayStrong = ms.score >= 1 || (ms.score === 0 && daySupport >= 1);
    const p1Strict = isMonthWangXiang && hasCleanAuspGate;
    const p1Broad = isMonthDayStrong && hasCleanAuspGate;

    const p1Score = round2(
      ms.score * 1.0 +
        daySupport * 0.5 +
        (hasCleanAuspGate ? 2.0 : hasAuspGate ? 0.5 : -0.5) +
        (hasSanQiClean ? 0.5 : 0) +
        (shengBoost + zhifuBoost) * 0.5 -
        (allPalacesBad ? 0.75 : 0),
    );

    return {
      element: el,
      monthLabel: ms.label,
      monthScore: ms.score,
      daySupport,
      doors,
      hasAuspGate,
      hasCleanAuspGate,
      p1Strict,
      p1Broad,
      p1Score,
      shenwanSectors: PREMARKET_WUXING_SHENWAN_GUIDE[el],
    };
  }).sort((a, b) => {
    if (b.p1Score !== a.p1Score) return b.p1Score - a.p1Score;
    return b.monthScore - a.monthScore;
  });

  const dayHourClash = BRANCH_CLASH[dayBranch] === hourBranch;
  const dayHourHarmony = BRANCH_HARMONY[dayBranch] === hourBranch;
  const zhiShiKong = Boolean(zhiShiCell?.palaceFlags?.includes('空亡'));
  const zhiShiShiKong = Boolean(zhiShiCell?.emptyMarkers?.includes('时空'));
  const shengKong = Boolean(shengCell?.palaceFlags?.includes('空亡'));
  const coreMenPo = Boolean(
    zhiShiCell?.palaceFlags?.includes('门迫') ||
      shengCell?.palaceFlags?.includes('门迫') ||
      dayStemCell?.palaceFlags?.includes('门迫'),
  );

  const rhythmTags: string[] = [];
  if (zhiShiShiKong) rhythmTags.push('值使时空');
  else if (zhiShiKong) rhythmTags.push('值使空亡');
  if (shengKong) rhythmTags.push('生门空亡');
  if (coreMenPo) rhythmTags.push('核心门迫');
  if (isSolarTermWin1d) {
    rhythmTags.push(isMajorTermWin1d ? `八节交节±1日(${nearestTermName})` : `节气窗口(${nearestTermName})`);
  }
  if (dayHourClash) rhythmTags.push('日时相冲(巳亥)');
  if (dayHourHarmony) rhythmTags.push('日时六合(巳申)');
  if (meta.isWubuyushi) rhythmTags.push('五不遇时');
  if (meta.isFuyin) rhythmTags.push('星门伏吟');
  if (meta.isFanyin) rhythmTags.push('星门反吟');
  if (rhythmTags.length === 0) rhythmTags.push('盘面节拍平稳');

  return {
    chartDate: safeDate,
    chartTimeLabel: `${safeDate} 09:30（巳时 · 转盘拆补中五寄坤二）`,
    policyLabel: PREMARKET_QIMEN_POLICY_LABEL,
    policyNotice: PREMARKET_QIMEN_POLICY_NOTICE,
    yinYang: qimen.yinYang,
    ju: qimen.ju,
    solarTerm: meta.solarTerm,
    juLabel: `${meta.solarTerm} · ${qimen.yinYang}遁${qimen.ju}局`,
    yearGanzhi: meta.yearGanzhi,
    monthGanzhi: meta.monthGanzhi,
    dayGanzhi: meta.dayGanzhi,
    hourGanzhi: meta.hourGanzhi,
    ganzhiLine: `${meta.yearGanzhi}年 ${meta.monthGanzhi}月 ${meta.dayGanzhi}日 ${meta.hourGanzhi}时`,
    valueStar: qimen.valueStar,
    valueStarPalace,
    valueDoor: qimen.valueDoor,
    valueDoorPalace,
    rikong: meta.rikong,
    shikong: meta.shikong,
    horseBranch: meta.horseBranch ?? '亥',
    nearestTermName,
    minSolarTermDistDays,
    isSolarTermWin1d,
    isMajorTermWin1d,
    dayHourClash,
    dayHourHarmony,
    isFuyin: Boolean(meta.isFuyin),
    isFanyin: Boolean(meta.isFanyin),
    isWubuyushi: Boolean(meta.isWubuyushi),
    zhiShiKong,
    zhiShiShiKong,
    shengKong,
    coreMenPo,
    rhythmTags,
    wuxingRanking,
  };
}

/**
 * Translate V3 5-state emotion evaluation into an actionable pre-market budget & pacing plan.
 */
export function buildV3EmotionBudgetPlan(
  v3: AShareV3SentimentEvaluation,
): PremarketV3BudgetPlan {
  const budgetPct = Math.max(0, Math.min(100, Math.round(v3.regimeBudgetPct)));
  const newEntryAllowed = budgetPct > 0 && v3.state !== 'FREEZE_EBB';

  let batchCadenceLabel = '0% 严禁追买 · 仅观察';
  let warningBanner: string | null = null;
  let actionDirective = '退潮冰封期严控回撤，不主动开新仓，仅跟踪高辨识度标的待情绪转暖。';

  if (v3.state === 'FREEZE_EBB' || budgetPct === 0) {
    warningBanner = '退潮冰封 · 严禁追买，仅作待转暖观察';
    batchCadenceLabel = '新开仓预算 0% · 空仓待转暖';
    actionDirective =
      '当前处于 V3 退潮冰封状态（新开仓预算 0%），以下大小盘观察单仅作待转暖追踪，严禁竞价或盘中追买。';
  } else if (v3.state === 'MAIN_UP') {
    batchCadenceLabel = '3 批节拍：首批 40% / 次批 35% / 机动 25%';
    actionDirective =
      '主升主潮满额预算（100%）：大盘右侧动量与中小盘未涨停潜伏双轨并行，按行业上限分批建仓。';
  } else if (v3.state === 'LAUNCH') {
    batchCadenceLabel = `3 批节拍：首批 35% / 次批 35% / 机动 ${Math.max(10, budgetPct - 70)}%`;
    actionDirective =
      '结构启动发酵期：优先大盘右侧承接与中小盘 <+5% 缩量首阴/二买潜伏，禁止追高拥挤同行业。';
  } else if (v3.state === 'ICE_REBOUND') {
    batchCadenceLabel = '3 批试错：首批 30% / 次批 30% / 机动 20%（优先 1/1p 底背驰）';
    actionDirective =
      '宽度冰点修复期（80% 预算）：优先聚焦 1 / 1p 底部背驰与深回踩企稳潜伏，不追高连板。';
  } else if (v3.state === 'HIGH_DIVERGENCE') {
    batchCadenceLabel = '2 批控仓：首批 25% / 次批 25%（半仓严控）';
    actionDirective =
      '高位分歧期（50% 半仓上限）：仅保留高胜率结构与紧密止损标的，严控单行业拥挤度。';
  }

  return {
    state: v3.state,
    stateCn: v3.stateCn,
    budgetPct,
    newEntryAllowed,
    recommendedSlots: newEntryAllowed ? v3.recommendedSlots : 0,
    recommendedMaxSlots: v3.recommendedMaxSlots,
    batchCadenceLabel,
    warningBanner,
    actionDirective,
    telemetry: {
      pctAboveMa20:
        v3.pctAboveMa20 !== null && Number.isFinite(v3.pctAboveMa20)
          ? round2(v3.pctAboveMa20 * 100)
          : null,
      limitUpCount: v3.limitUpCount,
      limitDownCount: v3.limitDownCount,
      explodedCount: v3.explodedCount,
      blastRatePct: round2(v3.blastRate3d * 100),
      yestLuPremPct: round2(v3.yestLuPrem3d * 100),
    },
  };
}

function deriveChanlunStructureTag(
  candidate: PremarketCandidateInput,
  mode: 'large_momentum' | 'small_ambush',
): { tag: string; source: 'graft' | 'causal_tech'; structureBonus: number } {
  const graft = candidate.chanlunGraft;
  if (graft) {
    if (graft.firstYinPullback) {
      return {
        tag: '缩量首阴',
        source: 'graft',
        structureBonus: mode === 'small_ambush' ? 28 : 20,
      };
    }
    if (graft.latestBuyType === '2' || graft.latestBuyType === '2s') {
      return {
        tag: graft.latestBuyType === '2' ? '缠论二买(2)' : '类二买(2s)',
        source: 'graft',
        structureBonus: mode === 'small_ambush' ? 26 : 18,
      };
    }
    if (graft.latestBuyType === '3b' || graft.latestBuyType === '3a') {
      return {
        tag: graft.latestBuyType === '3b' ? '三买回踩(3b)' : '三买突破(3a)',
        source: 'graft',
        structureBonus: mode === 'large_momentum' ? 28 : 20,
      };
    }
    if (graft.latestBuyType === '1' || graft.latestBuyType === '1p') {
      return {
        tag: graft.latestBuyType === '1p' ? '盘整底背驰(1p)' : '一买底背驰(1)',
        source: 'graft',
        structureBonus: mode === 'small_ambush' ? 22 : 12,
      };
    }
    if (graft.zgBreakout) {
      return {
        tag: mode === 'small_ambush' ? '箱顶蓄势(ZG)' : 'ZG 颈线突破',
        source: 'graft',
        structureBonus: 22,
      };
    }
    if (graft.summaryTag) {
      return { tag: graft.summaryTag, source: 'graft', structureBonus: 14 };
    }
  }

  // Strictly causal T-1 technical fallback when full K-line Chanlun graft is not pre-computed
  const pct = candidate.pctChg;
  const vr20 = candidate.vr20 ?? null;
  const pos60 = candidate.pos60 ?? null;
  const ma20 = candidate.ma20 ?? null;
  const ma10 = candidate.ma10 ?? null;
  const aboveMa20 = ma20 !== null && ma20 > 0 ? candidate.close >= ma20 : true;
  const aboveMa10 = ma10 !== null && ma10 > 0 ? candidate.close >= ma10 : false;
  const lt20 = candidate.lt20 ?? 0;

  if (mode === 'small_ambush') {
    if (pct < 0 && pct >= -6 && (lt20 >= 1 || (candidate.ret20Pct ?? 0) >= 8) && (vr20 === null || vr20 <= 1.45)) {
      return { tag: '缩量首阴潜伏', source: 'causal_tech', structureBonus: 24 };
    }
    if (aboveMa20 && !aboveMa10 && pct >= -4 && pct <= 2.5) {
      return { tag: '回踩均线(类二买)', source: 'causal_tech', structureBonus: 21 };
    }
    if (pos60 !== null && pos60 >= 0.55 && pos60 <= 0.92 && pct >= -1.5 && pct < 5) {
      return { tag: '箱顶蓄势', source: 'causal_tech', structureBonus: 19 };
    }
    if (aboveMa20 && pct >= 0 && pct < 5) {
      return { tag: '低位启动潜伏', source: 'causal_tech', structureBonus: 15 };
    }
    return { tag: '底部企稳观察', source: 'causal_tech', structureBonus: 10 };
  }

  // Large-cap right-side momentum
  if (aboveMa10 && aboveMa20 && (candidate.ret20Pct ?? 0) >= 10) {
    return { tag: '右侧主升动量', source: 'causal_tech', structureBonus: 24 };
  }
  if (pct < 0 && aboveMa20 && (lt20 >= 1 || (candidate.ret20Pct ?? 0) >= 5)) {
    return { tag: '强趋势缩量回踩', source: 'causal_tech', structureBonus: 20 };
  }
  if (pos60 !== null && pos60 >= 0.65 && aboveMa20) {
    return { tag: '中枢上沿突破', source: 'causal_tech', structureBonus: 18 };
  }
  return { tag: '右侧趋势承接', source: 'causal_tech', structureBonus: 12 };
}

function computeCausalRiskLevels(candidate: PremarketCandidateInput): {
  stopPx: number;
  stopWidthPct: number;
  defensePx: number;
} {
  const close = candidate.close;
  const limitPct = getAShareLimitPct(candidate.code);
  const graft = candidate.chanlunGraft;

  const isB1 = graft?.latestBuyType === '1' || graft?.latestBuyType === '1p';
  const adaptive = computeBoardAdaptiveStopPx({
    close,
    atr14: null,
    limitPct,
    pivotStopPx: graft?.pivotStopPx ?? candidate.stopRefPrice ?? null,
    isB1,
  });

  const rawStopPx =
    graft?.pivotStopPx && graft.pivotStopPx > 0 && graft.pivotStopPx < close
      ? round2(Math.max(adaptive.stopPx, Math.min(graft.pivotStopPx, close * 0.96)))
      : adaptive.stopPx;
  const stopWidthPct =
    close > 0 ? round2(Math.max(0.5, ((close - rawStopPx) / close) * 100)) : adaptive.stopWidthPct;

  const maDefense =
    candidate.ma20 && candidate.ma20 > 0 && candidate.ma20 < close * 1.03
      ? round2(candidate.ma20)
      : candidate.ma10 && candidate.ma10 > 0
        ? round2(candidate.ma10)
        : round2(rawStopPx * 0.985);
  const defensePx =
    graft?.trendDefensePx && graft.trendDefensePx > 0
      ? round2(graft.trendDefensePx)
      : maDefense;

  return {
    stopPx: rawStopPx,
    stopWidthPct,
    defensePx,
  };
}

function computeQuantile(sortedAsc: readonly number[], q: number): number {
  if (sortedAsc.length === 0) return 0;
  if (sortedAsc.length === 1) return sortedAsc[0]!;
  const pos = (sortedAsc.length - 1) * Math.max(0, Math.min(1, q));
  const lower = Math.floor(pos);
  const upper = Math.ceil(pos);
  if (lower === upper) return sortedAsc[lower]!;
  const weight = pos - lower;
  return sortedAsc[lower]! * (1 - weight) + sortedAsc[upper]! * weight;
}

function assignBatchBadge(
  indexInPool: number,
  v3Plan: PremarketV3BudgetPlan,
): { batchIndex: 0 | 1 | 2 | 3; batchBadge: string } {
  if (!v3Plan.newEntryAllowed || v3Plan.budgetPct === 0) {
    return {
      batchIndex: 0,
      batchBadge: '观察待转暖 · 0%仓位',
    };
  }
  if (v3Plan.state === 'HIGH_DIVERGENCE') {
    return indexInPool < 2
      ? { batchIndex: 1, batchBadge: '第1批 · 半仓精选' }
      : { batchIndex: 2, batchBadge: '第2批 · 分歧低吸' };
  }
  if (indexInPool < 3) {
    return { batchIndex: 1, batchBadge: '第1批 · 优先观察' };
  }
  if (indexInPool < 6) {
    return { batchIndex: 2, batchBadge: '第2批 · 分歧低吸' };
  }
  return { batchIndex: 3, batchBadge: '第3批 · 机动替补' };
}

/**
 * Core Strictly Causal Split-Cap Pre-Market Engine.
 *
 * Guarantees:
 * - Physical prefix-truncation zero-drift invariance for any `cutoffDate = asOfDate`.
 * - `audit.stCount === 0` (ST / *ST / PT / 退市 strictly excluded).
 * - Every item in `smallCapAmbushPool` satisfies `!isLimitUp && pctChg < options.smallCapMaxPct` (`< +5%`).
 * - Sector de-crowding strictly caps picks per Shenwan Level-1 industry at `options.maxPerSector`.
 */
export function buildPremarketSplitCapWatchlist(params: {
  candidates: readonly PremarketCandidateInput[];
  asOfDate: string;
  chartDate?: string;
  sourceLabel?: string;
  v3Sentiment: AShareV3SentimentEvaluation;
  options?: Partial<PremarketSplitCapOptions>;
}): PremarketSplitCapReport {
  const opts: PremarketSplitCapOptions = {
    ...DEFAULT_PREMARKET_OPTIONS,
    ...(params.options ?? {}),
  };
  const maxPerSector = Math.max(1, Math.min(5, Math.floor(opts.maxPerSector)));
  const smallCapMaxPct = opts.smallCapMaxPct;
  const asOfDate = params.asOfDate;
  const chartDate = params.chartDate ?? resolveNextTradingWeekday(asOfDate);

  const qimen = computePremarketQimen0930(chartDate);
  const v3Plan = buildV3EmotionBudgetPlan(params.v3Sentiment);

  const wxMetaByElement = new Map(
    qimen.wuxingRanking.map((row, index) => [row.element, { row, rank: index + 1 }]),
  );

  // Step 1: Strictly causal cutoff + deduplication + ST hygiene + liquidity filter
  let futureTrimmedCount = 0;
  let excludedStCount = 0;
  let excludedLowLiqCount = 0;

  const dedupByCode = new Map<string, PremarketCandidateInput>();
  for (const raw of params.candidates) {
    if (raw.asOfDate && raw.asOfDate > asOfDate) {
      futureTrimmedCount += 1;
      continue;
    }
    const existing = dedupByCode.get(raw.code);
    if (!existing) {
      dedupByCode.set(raw.code, raw);
    } else if (
      (raw.asOfDate ?? '') > (existing.asOfDate ?? '') ||
      ((raw.asOfDate ?? '') === (existing.asOfDate ?? '') &&
        (raw.geneScore ?? 0) > (existing.geneScore ?? 0))
    ) {
      dedupByCode.set(raw.code, raw);
    }
  }

  const validLiquid: PremarketCandidateInput[] = [];
  for (const item of dedupByCode.values()) {
    if (isPremarketStOrDelisted(item.name)) {
      excludedStCount += 1;
      continue;
    }
    if (!(item.close > 0) || !Number.isFinite(item.pctChg)) {
      excludedLowLiqCount += 1;
      continue;
    }
    const avgAmt20 = Number.isFinite(item.avgAmt20Yi) ? item.avgAmt20Yi : 0;
    if (avgAmt20 < opts.minLiqYi) {
      excludedLowLiqCount += 1;
      continue;
    }
    validLiquid.push(item);
  }

  // Step 2: Strictly causal circulating market-cap Top 30% / Bot 70% threshold
  const sortedMv = validLiquid
    .map((item) => item.mvYi)
    .filter((v) => Number.isFinite(v) && v > 0)
    .sort((a, b) => a - b);
  const mvCutoffYi =
    sortedMv.length >= 4
      ? round2(computeQuantile(sortedMv, opts.largeCapQuantile))
      : sortedMv.length > 0
        ? round2(Math.max(150, computeQuantile(sortedMv, opts.largeCapQuantile)))
        : 200;

  // Step 3: Split into Large-Cap Right-Side Momentum candidates vs Mid/Small-Cap <+5% Non-Limit-Up Ambush candidates
  type ScoredCandidate = {
    input: PremarketCandidateInput;
    sizeTier: PremarketSizeTier;
    sectorSw1: string;
    sectorRaw: string;
    wuxing: WuXingElement;
    chanlunTag: string;
    chanlunSource: 'graft' | 'causal_tech';
    isLimitUp: boolean;
    score: number;
  };

  const largeScored: ScoredCandidate[] = [];
  const smallScored: ScoredCandidate[] = [];
  let smallCapRejectedLimitOrHotCount = 0;

  for (const item of validLiquid) {
    const isLimitUp = isPremarketLimitUp({
      code: item.code,
      pctChg: item.pctChg,
      ztKind: item.ztKind,
      limitUpLocked: item.chanlunGraft?.limitUpLocked,
    });
    const sectorInfo = mapIndustryToWuXing(item.industry, item.subIndustry);
    const isLargeCap = item.mvYi >= mvCutoffYi;

    if (isLargeCap) {
      const structure = deriveChanlunStructureTag(item, 'large_momentum');
      const genePart = Math.min(30, (item.geneScore ?? 50) * 0.3);
      const ret20Part =
        item.ret20Pct != null && Number.isFinite(item.ret20Pct)
          ? Math.max(-8, Math.min(18, item.ret20Pct * 0.35))
          : 0;
      const ma20Bonus =
        item.ma20 && item.ma20 > 0 && item.close >= item.ma20 ? 10 : -4;
      const liqBonus = Math.min(10, Math.log10(Math.max(1, item.avgAmt20Yi * 10)) * 4);
      const lockPenalty = isLimitUp ? -8 : 0; // Prefer actionable right-side momentum over locked one-word limit-ups
      const iceB1Bonus =
        v3Plan.state === 'ICE_REBOUND' &&
        (item.chanlunGraft?.latestBuyType === '1' || item.chanlunGraft?.latestBuyType === '1p')
          ? 20
          : 0;

      largeScored.push({
        input: item,
        sizeTier: 'LARGE_TOP30',
        sectorSw1: sectorInfo.sw1,
        sectorRaw: item.industry || item.subIndustry || sectorInfo.sw1,
        wuxing: sectorInfo.wuxing,
        chanlunTag: structure.tag,
        chanlunSource: structure.source,
        isLimitUp,
        score: round2(
          structure.structureBonus +
            genePart +
            ret20Part +
            ma20Bonus +
            liqBonus +
            lockPenalty +
            iceB1Bonus,
        ),
      });
    } else {
      // Mid/Small-Cap Bot 70% HARD INVARIANT: strictly non-limit-up AND pctChg < +5%
      if (isLimitUp || item.pctChg >= smallCapMaxPct) {
        smallCapRejectedLimitOrHotCount += 1;
        continue;
      }

      const structure = deriveChanlunStructureTag(item, 'small_ambush');
      const genePart = Math.min(24, (item.geneScore ?? 45) * 0.25);
      const ltBonus = Math.min(12, (item.lt20 ?? 0) * 4);
      const calmPullbackBonus =
        item.pctChg >= -4.5 && item.pctChg <= 3.5
          ? 12
          : item.pctChg > 3.5 && item.pctChg < smallCapMaxPct
            ? 7
            : 2;
      const shrinkBonus =
        item.vr20 != null && Number.isFinite(item.vr20) && item.vr20 >= 0.35 && item.vr20 <= 1.35
          ? 8
          : 0;
      const ma20Bonus =
        item.ma20 && item.ma20 > 0 && item.close >= item.ma20 ? 8 : 0;
      const iceB1Bonus =
        v3Plan.state === 'ICE_REBOUND' &&
        (item.chanlunGraft?.latestBuyType === '1' || item.chanlunGraft?.latestBuyType === '1p')
          ? 24
          : 0;

      smallScored.push({
        input: item,
        sizeTier: 'MID_SMALL_BOT70',
        sectorSw1: sectorInfo.sw1,
        sectorRaw: item.industry || item.subIndustry || sectorInfo.sw1,
        wuxing: sectorInfo.wuxing,
        chanlunTag: structure.tag,
        chanlunSource: structure.source,
        isLimitUp: false,
        score: round2(
          structure.structureBonus +
            genePart +
            ltBonus +
            calmPullbackBonus +
            shrinkBonus +
            ma20Bonus +
            iceB1Bonus,
        ),
      });
    }
  }

  // Deterministic tie-breaking (score desc -> avgAmt20Yi desc -> code asc)
  const compareScored = (a: ScoredCandidate, b: ScoredCandidate) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.input.avgAmt20Yi !== a.input.avgAmt20Yi) return b.input.avgAmt20Yi - a.input.avgAmt20Yi;
    return a.input.code.localeCompare(b.input.code);
  };
  largeScored.sort(compareScored);
  smallScored.sort(compareScored);

  // Step 4: Apply strict Sector De-Crowding Cap (maxPerSector per Shenwan L1 sector)
  const selectWithDeCrowding = (
    ranked: readonly ScoredCandidate[],
    maxPicks: number,
  ): { items: PremarketWatchItem[]; deCrowdedCount: number } => {
    const sectorCounts = new Map<string, number>();
    const selected: PremarketWatchItem[] = [];
    let deCrowdedCount = 0;

    for (const entry of ranked) {
      if (selected.length >= maxPicks) break;
      const currentCount = sectorCounts.get(entry.sectorSw1) ?? 0;
      if (currentCount >= maxPerSector) {
        deCrowdedCount += 1;
        continue;
      }

      const nextCount = currentCount + 1;
      sectorCounts.set(entry.sectorSw1, nextCount);

      const risk = computeCausalRiskLevels(entry.input);
      const wxMeta = wxMetaByElement.get(entry.wuxing);
      const batch = assignBatchBadge(selected.length, v3Plan);

      selected.push({
        code: entry.input.code,
        name: entry.input.name,
        market: entry.input.market,
        boardTag: getAShareBoardTag(entry.input.code),
        sizeTier: entry.sizeTier,
        sizeLabel: entry.sizeTier === 'LARGE_TOP30' ? '大盘 Top30%' : '中小盘 Bot70%',
        sectorSw1: entry.sectorSw1,
        sectorRaw: entry.sectorRaw,
        wuxing: entry.wuxing,
        wuxingMonthLabel: wxMeta?.row.monthLabel ?? '休',
        wuxingRank: wxMeta?.rank ?? 3,
        chanlunTag: entry.chanlunTag,
        chanlunSource: entry.chanlunSource,
        pctChg: round2(entry.input.pctChg),
        close: round2(entry.input.close),
        avgAmt20Yi: round2(entry.input.avgAmt20Yi),
        mvYi: round2(entry.input.mvYi),
        stopPx: risk.stopPx,
        stopWidthPct: risk.stopWidthPct,
        defensePx: risk.defensePx,
        compositeScore: entry.score,
        sectorOrdinal: nextCount,
        sectorCap: maxPerSector,
        batchIndex: batch.batchIndex,
        batchBadge: batch.batchBadge,
        isLimitUp: entry.isLimitUp,
        chanlunGraft: entry.input.chanlunGraft ?? null,
      });
    }

    return { items: selected, deCrowdedCount };
  };

  const largeSelected = selectWithDeCrowding(largeScored, opts.maxLargeCapPicks);
  const smallSelected = selectWithDeCrowding(smallScored, opts.maxSmallCapPicks);

  const stCount = [...largeSelected.items, ...smallSelected.items].filter((item) =>
    isPremarketStOrDelisted(item.name),
  ).length;

  const audit: PremarketSplitCapAudit = {
    totalInputCount: params.candidates.length,
    futureTrimmedCount,
    excludedStCount,
    excludedLowLiqCount,
    validLiquidCount: validLiquid.length,
    stCount,
    mvCutoffYi,
    largeCapEligibleCount: largeScored.length,
    smallCapAmbushEligibleCount: smallScored.length,
    smallCapRejectedLimitOrHotCount,
    largeCapDeCrowdedCount: largeSelected.deCrowdedCount,
    smallCapDeCrowdedCount: smallSelected.deCrowdedCount,
    maxPerSector,
    smallCapMaxPctInvariant: smallCapMaxPct,
  };

  const baseReport: Omit<PremarketSplitCapReport, 'markdownText'> = {
    asOfDate,
    chartDate,
    decisionTimeLabel: `${chartDate} 08:50 盘前决策单`,
    sourceLabel: params.sourceLabel ?? `T-1 收盘快照 (${asOfDate})`,
    qimen,
    v3Plan,
    largeCapPool: largeSelected.items,
    smallCapAmbushPool: smallSelected.items,
    audit,
    empiricalFootnote: PREMARKET_EMPIRICAL_FOOTNOTE,
  };

  return {
    ...baseReport,
    markdownText: formatPremarketWatchlistMarkdown(baseReport),
  };
}

/**
 * Extract strictly causal T-1 candidates from a DragonHeadV2Snapshot (`flyPool` + `prePool` + `finalPool`).
 */
export function extractPremarketCandidatesFromDragonSnapshot(
  snapshot: DragonHeadV2Snapshot,
): PremarketCandidateInput[] {
  const byCode = new Map<string, PremarketCandidateInput>();
  const finalStopByCode = new Map<string, number>();
  for (const fin of snapshot.finalPool ?? []) {
    if (fin.stopRefPrice && fin.stopRefPrice > 0) {
      finalStopByCode.set(fin.code, fin.stopRefPrice);
    }
  }

  const ingestSignalStock = (stock: SignalPoolStock) => {
    const vr20 = stock.dailyFeat?.vr20 ?? null;
    // Reconstruct causal 20D avg daily turnover from T-1 amountYi & vr20 when available
    const avgAmt20Yi =
      vr20 !== null && Number.isFinite(vr20) && vr20 > 0.15
        ? round2(stock.amountYi / vr20)
        : round2(stock.amountYi);

    byCode.set(stock.code, {
      code: stock.code,
      name: stock.name,
      market: stock.market,
      asOfDate: snapshot.asOf,
      close: stock.price,
      prevClose: stock.prevClose,
      pctChg: stock.pct,
      mvYi: stock.mvYi,
      avgAmt20Yi,
      industry: stock.industry || stock.nameH || '',
      subIndustry: stock.subIndustry || stock.nameR || '',
      ztKind: stock.ztKind,
      lbc: stock.lbc,
      ret20Pct: stock.dailyFeat?.ret20 ?? null,
      pos60: stock.dailyFeat?.pos60 ?? null,
      vr20,
      ma5: stock.dailyFeat?.ma5 ?? null,
      ma10: stock.dailyFeat?.ma10 ?? null,
      ma20: stock.dailyFeat?.ma20 ?? null,
      geneScore: stock.geneScore,
      lt20: stock.dailyFeat?.lt20 ?? stock.lbc,
      sigLabel: stock.sigLabel,
      tierLabel: stock.tierLabel,
      chanlunGraft: stock.chanlunGraft ?? null,
      stopRefPrice: finalStopByCode.get(stock.code) ?? null,
    });
  };

  for (const item of snapshot.flyPool ?? []) {
    ingestSignalStock(item);
  }
  for (const item of snapshot.prePool ?? []) {
    if (!byCode.has(item.code)) {
      ingestSignalStock(item);
    }
  }

  return Array.from(byCode.values());
}

/**
 * Convenience wrapper building the complete 08:50 Split-Cap Watchlist directly from a DragonHeadV2Snapshot.
 */
export function buildPremarketSplitCapFromDragonSnapshot(
  snapshot: DragonHeadV2Snapshot,
  options: Partial<PremarketSplitCapOptions> & {
    chartDate?: string;
    v3Override?: AShareV3SentimentEvaluation;
  } = {},
): PremarketSplitCapReport {
  const v3Sentiment =
    options.v3Override ?? evaluateV3SentimentFromDragonSnapshot(snapshot, '10cm');
  const candidates = extractPremarketCandidatesFromDragonSnapshot(snapshot);

  return buildPremarketSplitCapWatchlist({
    candidates,
    asOfDate: snapshot.asOf,
    chartDate: options.chartDate,
    sourceLabel: `${snapshot.modeLabel} · ${snapshot.asOf}`,
    v3Sentiment,
    options,
  });
}

/**
 * Deterministic demo 08:50 Split-Cap report for `/stock-pool?demo=1` without mutating legacy demo fixtures.
 */
export function getDemoPremarketSplitCapReport(
  options: Partial<PremarketSplitCapOptions> & { chartDate?: string } = {},
): PremarketSplitCapReport {
  const asOfDate = '2026-12-25';
  const chartDate = options.chartDate ?? '2026-12-31';

  const demoCandidates: PremarketCandidateInput[] = [
    // Large-Cap Top 30% candidates (Right-Side Momentum)
    {
      code: '601100',
      name: '恒立液压',
      market: 'SH',
      asOfDate,
      close: 78.4,
      pctChg: -2.15,
      mvYi: 1052.4,
      avgAmt20Yi: 12.01,
      industry: '工程机械',
      subIndustry: '工程机械',
      ret20Pct: 25.5,
      pos60: 0.78,
      vr20: 0.92,
      ma10: 76.2,
      ma20: 73.1,
      geneScore: 78,
      lt20: 1,
      chanlunGraft: {
        latestBuyType: '3b',
        latestBuyDate: '2026-12-24',
        signalAgeDays: 1,
        pivotStopPx: 72.8,
        stopWidthPct: 7.14,
        trendDefensePx: 73.1,
        limitUpLocked: false,
        firstYinPullback: true,
        zgBreakout: false,
        graftVerdict: 'ACTIONABLE',
        summaryTag: '缩量首阴',
      },
    },
    {
      code: '300308',
      name: '中际旭创',
      market: 'CYB',
      asOfDate,
      close: 128.5,
      pctChg: 6.42,
      mvYi: 1420.0,
      avgAmt20Yi: 26.4,
      industry: '通信设备',
      subIndustry: '光模块',
      ret20Pct: 34.2,
      pos60: 0.84,
      vr20: 1.65,
      ma10: 121.0,
      ma20: 114.8,
      geneScore: 92,
      lt20: 2,
      chanlunGraft: {
        latestBuyType: '3b',
        latestBuyDate: '2026-12-23',
        signalAgeDays: 2,
        pivotStopPx: 116.4,
        stopWidthPct: 9.42,
        trendDefensePx: 114.8,
        limitUpLocked: false,
        firstYinPullback: false,
        zgBreakout: true,
        graftVerdict: 'ACTIONABLE',
        summaryTag: '三买回踩(3b)',
      },
    },
    {
      code: '688017',
      name: '绿的谐波',
      market: 'STAR',
      asOfDate,
      close: 142.6,
      pctChg: -2.61,
      mvYi: 541.5,
      avgAmt20Yi: 16.7,
      industry: '自动化设备',
      subIndustry: '自动化设备',
      ret20Pct: 24.0,
      pos60: 0.74,
      vr20: 0.85,
      ma10: 138.2,
      ma20: 131.5,
      geneScore: 81,
      lt20: 1,
      chanlunGraft: {
        latestBuyType: '2',
        latestBuyDate: '2026-12-25',
        signalAgeDays: 0,
        pivotStopPx: 128.4,
        stopWidthPct: 9.96,
        trendDefensePx: 131.5,
        limitUpLocked: false,
        firstYinPullback: true,
        zgBreakout: false,
        graftVerdict: 'ACTIONABLE',
        summaryTag: '缩量首阴',
      },
    },
    {
      code: '600578',
      name: '京能电力',
      market: 'SH',
      asOfDate,
      close: 4.82,
      pctChg: 0.42,
      mvYi: 318.2,
      avgAmt20Yi: 1.65,
      industry: '电力',
      subIndustry: '电力',
      ret20Pct: 8.6,
      pos60: 0.68,
      vr20: 0.94,
      ma10: 4.74,
      ma20: 4.65,
      geneScore: 68,
      lt20: 0,
      chanlunGraft: {
        latestBuyType: '1',
        latestBuyDate: '2026-12-24',
        signalAgeDays: 1,
        pivotStopPx: 4.52,
        stopWidthPct: 6.22,
        trendDefensePx: 4.65,
        limitUpLocked: false,
        firstYinPullback: false,
        zgBreakout: false,
        graftVerdict: 'ACTIONABLE',
        summaryTag: '一买底背驰(1)',
      },
    },
    // Mid/Small-Cap Bot 70% candidates (Strictly non-limit-up & < +5%)
    {
      code: '603080',
      name: '新疆火炬',
      market: 'SH',
      asOfDate,
      close: 25.84,
      pctChg: -3.86,
      mvYi: 36.6,
      avgAmt20Yi: 5.28,
      industry: '燃气Ⅱ',
      subIndustry: '燃气Ⅱ',
      ret20Pct: 48.2,
      pos60: 0.81,
      vr20: 0.76,
      ma10: 24.4,
      ma20: 22.8,
      geneScore: 86,
      lt20: 3,
      chanlunGraft: {
        latestBuyType: '2',
        latestBuyDate: '2026-12-25',
        signalAgeDays: 0,
        pivotStopPx: 23.6,
        stopWidthPct: 8.67,
        trendDefensePx: 22.8,
        limitUpLocked: false,
        firstYinPullback: true,
        zgBreakout: false,
        graftVerdict: 'ACTIONABLE',
        summaryTag: '缩量首阴',
      },
    },
    {
      code: '603200',
      name: '上海洗霸',
      market: 'SH',
      asOfDate,
      close: 42.18,
      pctChg: 4.26,
      mvYi: 76.1,
      avgAmt20Yi: 5.22,
      industry: '环境治理',
      subIndustry: '环境治理',
      ret20Pct: 13.8,
      pos60: 0.72,
      vr20: 1.12,
      ma10: 40.1,
      ma20: 38.9,
      geneScore: 76,
      lt20: 1,
      chanlunGraft: {
        latestBuyType: '2',
        latestBuyDate: '2026-12-25',
        signalAgeDays: 0,
        pivotStopPx: 38.5,
        stopWidthPct: 8.72,
        trendDefensePx: 38.9,
        limitUpLocked: false,
        firstYinPullback: false,
        zgBreakout: false,
        graftVerdict: 'ACTIONABLE',
        summaryTag: '缠论二买(2)',
      },
    },
    {
      code: '600366',
      name: '宁波韵升',
      market: 'SH',
      asOfDate,
      close: 9.65,
      pctChg: 2.93,
      mvYi: 105.0,
      avgAmt20Yi: 3.61,
      industry: '金属新材料',
      subIndustry: '金属新材料',
      ret20Pct: 18.4,
      pos60: 0.77,
      vr20: 1.18,
      ma10: 9.21,
      ma20: 8.95,
      geneScore: 74,
      lt20: 1,
      chanlunGraft: {
        latestBuyType: '2s',
        latestBuyDate: '2026-12-24',
        signalAgeDays: 1,
        pivotStopPx: 8.85,
        stopWidthPct: 8.29,
        trendDefensePx: 8.95,
        limitUpLocked: false,
        firstYinPullback: false,
        zgBreakout: true,
        graftVerdict: 'ACTIONABLE',
        summaryTag: '箱顶蓄势(ZG)',
      },
    },
    {
      code: '300488',
      name: '恒锋工具',
      market: 'CYB',
      asOfDate,
      close: 34.12,
      pctChg: 0.7,
      mvYi: 56.3,
      avgAmt20Yi: 3.66,
      industry: '通用设备',
      subIndustry: '通用设备',
      ret20Pct: 28.5,
      pos60: 0.79,
      vr20: 0.88,
      ma10: 32.8,
      ma20: 30.9,
      geneScore: 79,
      lt20: 1,
      chanlunGraft: {
        latestBuyType: '2',
        latestBuyDate: '2026-12-25',
        signalAgeDays: 0,
        pivotStopPx: 30.6,
        stopWidthPct: 10.32,
        trendDefensePx: 30.9,
        limitUpLocked: false,
        firstYinPullback: true,
        zgBreakout: false,
        graftVerdict: 'ACTIONABLE',
        summaryTag: '缩量首阴',
      },
    },
    {
      code: '300969',
      name: '恒帅股份',
      market: 'CYB',
      asOfDate,
      close: 84.3,
      pctChg: -3.12,
      mvYi: 76.2,
      avgAmt20Yi: 4.27,
      industry: '汽车零部件',
      subIndustry: '汽车零部件',
      ret20Pct: 11.4,
      pos60: 0.69,
      vr20: 0.81,
      ma10: 82.4,
      ma20: 79.8,
      geneScore: 73,
      lt20: 0,
      chanlunGraft: {
        latestBuyType: '2s',
        latestBuyDate: '2026-12-25',
        signalAgeDays: 0,
        pivotStopPx: 77.2,
        stopWidthPct: 8.42,
        trendDefensePx: 79.8,
        limitUpLocked: false,
        firstYinPullback: true,
        zgBreakout: false,
        graftVerdict: 'ACTIONABLE',
        summaryTag: '类二买(2s)',
      },
    },
    {
      code: '301234',
      name: '五洲医疗',
      market: 'CYB',
      asOfDate,
      close: 38.4,
      pctChg: 3.12,
      mvYi: 47.97,
      avgAmt20Yi: 2.64,
      industry: '医疗器械',
      subIndustry: '医疗器械',
      ret20Pct: 15.2,
      pos60: 0.71,
      vr20: 1.05,
      ma10: 36.8,
      ma20: 35.4,
      geneScore: 72,
      lt20: 1,
    },
  ];

  const demoV3Freeze: AShareV3SentimentEvaluation = {
    date: asOfDate,
    state: 'FREEZE_EBB',
    stateCn: '退潮冰封',
    mainBull: false,
    smallBull: false,
    ownBoardBull: false,
    allow10: false,
    allow20: false,
    allowOwnTrend: false,
    allowIceB1: false,
    bearFreeze: true,
    highDiv: false,
    slotMult: 0,
    budget: 0,
    regimeBudgetPct: 0,
    recommendedMaxSlots: 8,
    recommendedSlots: 0,
    pctAboveMa20: 0.309,
    dBreadth5: -0.273,
    limitUpCount: 24,
    limitDownCount: 57,
    explodedCount: 13,
    blastRate1d: 0.351,
    blastRate3d: 0.347,
    yestLuPrem1d: 0.0001,
    yestLuPrem3d: 0.0001,
    maxHeight: 3,
    isProxyTelemetry: false,
  };

  return buildPremarketSplitCapWatchlist({
    candidates: demoCandidates,
    asOfDate,
    chartDate,
    sourceLabel: `演示 T-1 收盘基准 (${asOfDate})`,
    v3Sentiment: demoV3Freeze,
    options,
  });
}

function formatSignedPct(value: number): string {
  return `${value >= 0 ? '+' : ''}${value.toFixed(2)}%`;
}

/**
 * 1-Click Copyable 08:50 Pre-Market Watchlist Markdown Briefing Generator (zero fluff).
 */
export function formatPremarketWatchlistMarkdown(
  report: Omit<PremarketSplitCapReport, 'markdownText'>,
): string {
  const { qimen, v3Plan, largeCapPool, smallCapAmbushPool, audit } = report;
  const topWx = qimen.wuxingRanking
    .map(
      (row) =>
        `${row.element}(${row.monthLabel}/${row.p1Score >= 0 ? '+' : ''}${row.p1Score.toFixed(2)}${row.hasCleanAuspGate ? '·净吉门' : ''})`,
    )
    .join(' > ');

  const lines: string[] = [
    `## 📋 每日盘前 08:50 大小盘分治观察单（${report.chartDate}）`,
    `- **数据基准**：T-1 收盘 ${report.asOfDate}（${report.sourceLabel}）｜严守零前视 & ST=0`,
    `- **V3 五态情绪总控**：**${v3Plan.stateCn}（新开仓预算 ${v3Plan.budgetPct}% · 建议 ${v3Plan.recommendedSlots}/${v3Plan.recommendedMaxSlots} 槽）**｜${v3Plan.batchCadenceLabel}`,
  ];

  if (v3Plan.warningBanner) {
    lines.push(`- **⚠️ 风控硬提示**：**${v3Plan.warningBanner}**`);
  }

  lines.push(
    `- **09:30 巳时真奇门（${qimen.policyLabel}）**：${qimen.ganzhiLine}｜${qimen.juLabel}｜值符 ${qimen.valueStar}(${qimen.valueStarPalace}宫) · 值使 ${qimen.valueDoor}(${qimen.valueDoorPalace}宫)｜日空 ${qimen.rikong} · 时空 ${qimen.shikong}｜最近节气 ${qimen.nearestTermName}(距${qimen.minSolarTermDistDays.toFixed(1)}天)`,
    `- **五行旺相排序（参考）**：${topWx}｜节拍提示：${qimen.rhythmTags.join(' / ')}`,
    '',
    `### 1) 大盘右侧动量池（Top 30% · 流通市值 ≥ ${audit.mvCutoffYi.toFixed(1)}亿 · 单行业≤${audit.maxPerSector}）`,
  );

  if (largeCapPool.length === 0) {
    lines.push('- 暂无满足大盘右侧动量与流动性条件的标的。');
  } else {
    for (const item of largeCapPool) {
      lines.push(
        `- \`${item.code}\` **${item.name}**（${item.boardTag}）｜${item.sectorSw1}(${item.wuxing})｜${item.chanlunTag}｜T-1 ${formatSignedPct(item.pctChg)}｜20D均额 ${item.avgAmt20Yi.toFixed(2)}亿｜止损 ${item.stopPx.toFixed(2)}(-${item.stopWidthPct.toFixed(1)}%) / 防守 ${item.defensePx.toFixed(2)}｜${item.batchBadge} · 行业 ${item.sectorOrdinal}/${item.sectorCap}`,
      );
    }
  }

  lines.push(
    '',
    `### 2) 中小盘未涨停潜伏池（Bot 70% · <+${audit.smallCapMaxPctInvariant}% · 非涨停 · ST=${audit.stCount} · 单行业≤${audit.maxPerSector}）`,
  );

  if (smallCapAmbushPool.length === 0) {
    lines.push('- 暂无满足中小盘 <+5% 非涨停潜伏条件的标的。');
  } else {
    for (const item of smallCapAmbushPool) {
      lines.push(
        `- \`${item.code}\` **${item.name}**（${item.boardTag}）｜${item.sectorSw1}(${item.wuxing})｜${item.chanlunTag}｜T-1 ${formatSignedPct(item.pctChg)}｜20D均额 ${item.avgAmt20Yi.toFixed(2)}亿｜止损 ${item.stopPx.toFixed(2)}(-${item.stopWidthPct.toFixed(1)}%) / 防守 ${item.defensePx.toFixed(2)}｜${item.batchBadge} · 行业 ${item.sectorOrdinal}/${item.sectorCap}`,
      );
    }
  }

  lines.push(
    '',
    `> **硬约束核验**：ST=${audit.stCount}（已剔除 ${audit.excludedStCount} 只）｜中小盘全员非涨停且 <+${audit.smallCapMaxPctInvariant}%（过滤涨停/过热 ${audit.smallCapRejectedLimitOrHotCount} 只）｜行业去拥挤剔除 ${audit.largeCapDeCrowdedCount + audit.smallCapDeCrowdedCount} 只｜${report.empiricalFootnote}`,
  );

  return lines.join('\n');
}
