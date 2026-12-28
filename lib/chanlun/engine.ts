/**
 * Zero-Dependency Strictly Causal A-Share Chanlun Grafting Engine.
 *
 * Implements deterministic textbook Chanlun geometry and A-share tactical launch/defense rules:
 * 1. Directional K-line inclusion merge anchored to exact raw candle extremes
 * 2. Strict 3-bar top/bottom fractals (顶分型 / 底分型)
 * 3. Strict Old Bi (老笔: >=5 merged K-lines, strict non-sharing 3-bar fractal clearance, true span extreme)
 * 4. Eigen-sequence segments (特征序列线段) with gap revert-fractal verification
 * 5. Multi-bi stroke Zhongshus (笔中枢 [ZD, ZG] + [DD, GG], >=3 overlapping strokes)
 * 6. Canonical structural Buy/Sell Points (1 / 1p / 2 / 2s / 3a / 3b) + pivot_bottom tactical stop
 * 7. Causal locked-stroke trendlines (TL_up / TL_dn) and neckline
 * 8. A-share native launch & risk detectors:
 *    - 缩量首阴回踩 (firstYinPullback)
 *    - ZG / 颈线 / 20D 放量突破 (zgBreakout)
 *    - 涨停锁仓 (limitUpLocked) + MA20 / 确认笔底 / ATR 趋势防守位 (trendDefensePx)
 *
 * Strictly causal: evaluating bars[0..k] never inspects any bar > k, guaranteeing bit-exact
 * physical prefix-truncation invariance.
 */

export const DIR_UP = 1 as const;
export const DIR_DOWN = -1 as const;
export const FX_UNKNOWN = 0 as const;
export const FX_TOP = 1 as const;
export const FX_BOTTOM = -1 as const;

const KLINE_COMBINE = 0 as const;
const KLINE_INCLUDED = 2 as const;

export type AShareBoardTag = '10cm' | '20cm' | '30cm';

export type ChanlunBarInput = {
  tradeDate?: string;
  d?: string;
  date?: string;
  open?: number;
  o?: number;
  high?: number;
  h?: number;
  low?: number;
  l?: number;
  close?: number;
  c?: number;
  volume?: number;
  v?: number;
  turnoverRate?: number;
  amount?: number;
  rawOpen?: number;
  rawHigh?: number;
  rawLow?: number;
  rawClose?: number;
  preCloseEx?: number;
};

export type ChanlunConfig = {
  biStrict: boolean;
  biFxCheck: 'strict';
  biEndIsPeak: boolean;
  biAllowSubPeak: boolean;
  zsCombine: boolean;
  zsCombineMode: 'zs';
  divergenceRate: number;
  minZsCnt: number;
  maxBs2Rate: number;
  bs1Peak: boolean;
  bsp2Follow1: boolean;
  bsp3Follow1: boolean;
  bsp3Peak: boolean;
  bsp2sFollow2: boolean;
  strictBsp3: boolean;
  bsp3aMaxZsCnt: number;
};

export const DEFAULT_CHANLUN_CONFIG: Readonly<ChanlunConfig> = Object.freeze({
  biStrict: true,
  biFxCheck: 'strict',
  biEndIsPeak: true,
  biAllowSubPeak: true,
  zsCombine: true,
  zsCombineMode: 'zs',
  divergenceRate: 0.9,
  minZsCnt: 1,
  maxBs2Rate: 0.85,
  bs1Peak: true,
  bsp2Follow1: false,
  bsp3Follow1: false,
  bsp3Peak: false,
  bsp2sFollow2: false,
  strictBsp3: false,
  bsp3aMaxZsCnt: 2,
});

export type ChanlunBspType = '1' | '1p' | '2' | '2s' | '3a' | '3b';
export type ChanlunGraftVerdict = 'ACTIONABLE' | 'WATCH' | 'DEFENSE' | 'NEUTRAL';
export type ChanlunBreakoutKind = 'zg' | 'neckline' | 'high20';

export type ChanlunStroke = {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  startDate: string;
  endDate: string;
  dir: 'up' | 'down';
  isSure: boolean;
  klcSpan?: number;
  biIdx?: number;
  isLiveTail?: boolean;
};

export type ChanlunSegment = {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  startDate: string;
  endDate: string;
  dir: 'up' | 'down';
  isSure: boolean;
  startBiIdx: number;
  endBiIdx: number;
  biCount: number;
};

export type ChanlunZhongshu = {
  x1: number;
  x2: number;
  startDate: string;
  endDate: string;
  zd: number;
  zg: number;
  dd: number;
  gg: number;
  biCount: number;
  startBiIdx: number;
  endBiIdx: number;
  isSure: boolean;
  isCombined: boolean;
};

export type ChanlunMarker = {
  idx: number;
  confirmIdx: number;
  date: string;
  confirmDate: string;
  price: number;
  invalidationPx: number;
  invalidationRule: string;
  type: ChanlunBspType;
  allTypes: ChanlunBspType[];
  label: string;
  isBuy: boolean;
  intact: boolean;
  isSure: boolean;
  biIdx: number;
};

export type ChanlunTrendline = {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  anchor1: { x: number; y: number };
  anchor2: { x: number; y: number };
  currentLevel: number;
};

export type ChanlunNeckline = {
  x1: number;
  x2: number;
  y: number;
};

export type ChanlunGeometry = {
  strokes: ChanlunStroke[];
  formingStroke: ChanlunStroke | null;
  segments: ChanlunSegment[];
  zhongshus: ChanlunZhongshu[];
  markers: ChanlunMarker[];
  tlUp: ChanlunTrendline | null;
  tlDn: ChanlunTrendline | null;
  neckline: ChanlunNeckline | null;
  stats: {
    rawBars: number;
    mergedBars: number;
    sureStrokes: number;
    segmentsCount: number;
    zhongshusCount: number;
    markersCount: number;
  };
};

export type AShareChanlunGraftEvaluation = {
  latestBuyType: ChanlunBspType | null;
  latestBuyDate: string | null;
  signalAgeDays: number | null;
  pivotStopPx: number | null;
  stopWidthPct: number | null;
  trendDefensePx: number | null;
  limitUpLocked: boolean;
  firstYinPullback: boolean;
  zgBreakout: boolean;
  graftVerdict: ChanlunGraftVerdict;
  summaryTag: string;
  breakoutKind: ChanlunBreakoutKind | null;
  zgLevel: number | null;
  zdLevel: number | null;
  necklineLevel: number | null;
  ma10: number | null;
  ma20: number | null;
  atr14: number | null;
};

export type AShareChanlunGraftOptions = {
  causalWindow?: number;
  maxSignalAgeDays?: number;
  configOverrides?: Partial<ChanlunConfig>;
};

type UnitBar = {
  idx: number;
  d: string;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
  macd: number;
  dif: number;
  dea: number;
  klc: MergedKLine | null;
};

type BoundLike = {
  h?: number;
  l?: number;
  getHigh?: () => number;
  getLow?: () => number;
};

type CombineTestCode =
  | typeof KLINE_COMBINE
  | typeof KLINE_INCLUDED
  | typeof DIR_UP
  | typeof DIR_DOWN;

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function round4(v: number): number {
  return Math.round(v * 10000) / 10000;
}

function hasOverlap(l1: number, h1: number, l2: number, h2: number, equal = false): boolean {
  return equal ? h2 >= l1 && h1 >= l2 : h2 > l1 && h1 > l2;
}

function normalizeBar(raw: ChanlunBarInput, idx: number): UnitBar {
  const d = String(raw.tradeDate ?? raw.d ?? raw.date ?? '');
  const o = Number(raw.open ?? raw.o ?? 0);
  const h = Number(raw.high ?? raw.h ?? 0);
  const l = Number(raw.low ?? raw.l ?? 0);
  const c = Number(raw.close ?? raw.c ?? 0);
  const v = Number(raw.volume ?? raw.v ?? 0) || 0;
  return { idx, d, o, h, l, c, v, macd: 0, dif: 0, dea: 0, klc: null };
}

function computeUnitMacd(units: UnitBar[], fast = 12, slow = 26, signal = 9): void {
  let fastEma = 0;
  let slowEma = 0;
  let dea = 0;
  for (let i = 0; i < units.length; i += 1) {
    const unit = units[i]!;
    const val = unit.c;
    if (i === 0) {
      fastEma = val;
      slowEma = val;
      dea = 0;
      unit.dif = 0;
      unit.dea = 0;
      unit.macd = 0;
    } else {
      fastEma = (2 * val + (fast - 1) * fastEma) / (fast + 1);
      slowEma = (2 * val + (slow - 1) * slowEma) / (slow + 1);
      const dif = fastEma - slowEma;
      dea = (2 * dif + (signal - 1) * dea) / (signal + 1);
      unit.dif = dif;
      unit.dea = dea;
      unit.macd = 2 * (dif - dea);
    }
  }
}

function itemBounds(unit: BoundLike): { high: number; low: number } {
  if (typeof unit.getHigh === 'function' && typeof unit.getLow === 'function') {
    return { high: unit.getHigh(), low: unit.getLow() };
  }
  return { high: unit.h ?? 0, low: unit.l ?? 0 };
}

class Combiner<T extends BoundLike> {
  high: number;
  low: number;
  lst: T[];
  dir: typeof DIR_UP | typeof DIR_DOWN;
  fx: typeof FX_UNKNOWN | typeof FX_TOP | typeof FX_BOTTOM;
  pre: this | null;
  next: this | null;

  constructor(unit: T, dir: typeof DIR_UP | typeof DIR_DOWN = DIR_UP) {
    const b = itemBounds(unit);
    this.high = b.high;
    this.low = b.low;
    this.lst = [unit];
    this.dir = dir;
    this.fx = FX_UNKNOWN;
    this.pre = null;
    this.next = null;
  }

  testCombine(
    item: { high: number; low: number },
    excludeIncluded = false,
    allowTopEqual: 1 | -1 | null = null,
  ): CombineTestCode {
    if (this.high >= item.high && this.low <= item.low) {
      return KLINE_COMBINE;
    }
    if (this.high <= item.high && this.low >= item.low) {
      if (allowTopEqual === 1 && this.high === item.high && this.low > item.low) {
        return DIR_DOWN;
      }
      if (allowTopEqual === -1 && this.low === item.low && this.high < item.high) {
        return DIR_UP;
      }
      return excludeIncluded ? KLINE_INCLUDED : KLINE_COMBINE;
    }
    if (this.high > item.high && this.low > item.low) {
      return DIR_DOWN;
    }
    if (this.high < item.high && this.low < item.low) {
      return DIR_UP;
    }
    return KLINE_COMBINE;
  }

  tryAdd(
    unit: T,
    options: {
      excludeIncluded?: boolean;
      allowTopEqual?: 1 | -1 | null;
      bindKlc?: boolean;
    } = {},
  ): CombineTestCode {
    const { excludeIncluded = false, allowTopEqual = null, bindKlc = false } = options;
    const item = itemBounds(unit);
    const dir = this.testCombine(item, excludeIncluded, allowTopEqual);
    if (dir === KLINE_COMBINE) {
      this.lst.push(unit);
      if (bindKlc && 'klc' in unit) {
        (unit as unknown as UnitBar).klc = this as unknown as MergedKLine;
      }
      if (this.dir === DIR_UP) {
        if (item.high !== item.low || item.high !== this.high) {
          this.high = Math.max(this.high, item.high);
          this.low = Math.max(this.low, item.low);
        }
      } else if (item.high !== item.low || item.low !== this.low) {
        this.high = Math.min(this.high, item.high);
        this.low = Math.min(this.low, item.low);
      }
    }
    return dir;
  }

  getPeakUnit(isHigh: boolean): T {
    for (let i = this.lst.length - 1; i >= 0; i -= 1) {
      const u = this.lst[i]!;
      const b = itemBounds(u);
      if (isHigh ? b.high === this.high : b.low === this.low) {
        return u;
      }
    }
    let best = this.lst[this.lst.length - 1]!;
    let bestVal = isHigh ? itemBounds(best).high : itemBounds(best).low;
    for (let i = this.lst.length - 2; i >= 0; i -= 1) {
      const u = this.lst[i]!;
      const v = isHigh ? itemBounds(u).high : itemBounds(u).low;
      if (isHigh ? v > bestVal : v < bestVal) {
        best = u;
        bestVal = v;
      }
    }
    return best;
  }

  updateFx(
    pre: this,
    next: this,
    options: { excludeIncluded?: boolean; allowTopEqual?: 1 | -1 | null } = {},
  ): void {
    const { excludeIncluded = false, allowTopEqual = null } = options;
    this.next = next;
    this.pre = pre;
    next.pre = this;
    if (excludeIncluded) {
      if (pre.high < this.high && next.high <= this.high && next.low < this.low) {
        if (allowTopEqual === 1 || next.high < this.high) {
          this.fx = FX_TOP;
        }
      } else if (next.high > this.high && pre.low > this.low && next.low >= this.low) {
        if (allowTopEqual === -1 || next.low > this.low) {
          this.fx = FX_BOTTOM;
        }
      }
    } else if (
      pre.high < this.high &&
      next.high < this.high &&
      pre.low < this.low &&
      next.low < this.low
    ) {
      this.fx = FX_TOP;
    } else if (
      pre.high > this.high &&
      next.high > this.high &&
      pre.low > this.low &&
      next.low > this.low
    ) {
      this.fx = FX_BOTTOM;
    }
  }
}

class MergedKLine extends Combiner<UnitBar> {
  idx: number;

  constructor(unit: UnitBar, idx: number, dir: typeof DIR_UP | typeof DIR_DOWN = DIR_UP) {
    super(unit, dir);
    this.idx = idx;
    unit.klc = this;
  }

  checkFxValid(item2: MergedKLine, forVirtual = false): boolean {
    if (!this.pre || !this.next || !item2.pre || item2.idx <= this.idx) {
      return false;
    }
    if (this.fx === FX_TOP) {
      if (!forVirtual && (item2.fx !== FX_BOTTOM || !item2.next)) return false;
      if (forVirtual && item2.dir !== DIR_DOWN) return false;
      const item2High = forVirtual
        ? Math.max(item2.pre.high, item2.high)
        : Math.max(item2.pre.high, item2.high, item2.next!.high);
      const selfLow = Math.min(this.pre.low, this.low, this.next.low);
      return this.high > item2High && item2.low < selfLow;
    }
    if (this.fx === FX_BOTTOM) {
      if (!forVirtual && (item2.fx !== FX_TOP || !item2.next)) return false;
      if (forVirtual && item2.dir !== DIR_UP) return false;
      const item2Low = forVirtual
        ? Math.min(item2.pre.low, item2.low)
        : Math.min(item2.pre.low, item2.low, item2.next!.low);
      const curHigh = Math.max(this.pre.high, this.high, this.next.high);
      return this.low < item2Low && item2.high > curHigh;
    }
    return false;
  }
}

function endIsPeak(lastEnd: MergedKLine, curEnd: MergedKLine): boolean {
  if (lastEnd.fx === FX_BOTTOM) {
    const cmp = curEnd.high;
    let klc = lastEnd.next;
    while (klc) {
      if (klc.idx >= curEnd.idx) return true;
      if (klc.high > cmp) return false;
      klc = klc.next;
    }
    return true;
  }
  if (lastEnd.fx === FX_TOP) {
    const cmp = curEnd.low;
    let klc = lastEnd.next;
    while (klc) {
      if (klc.idx >= curEnd.idx) return true;
      if (klc.low < cmp) return false;
      klc = klc.next;
    }
    return true;
  }
  return true;
}

type BspRecord = {
  bi: Bi;
  isBuy: boolean;
  types: ChanlunBspType[];
  relateBsp1: BspRecord | null;
  refZs: Zhongshu | null;
};

class Bi {
  idx: number;
  beginKlc: MergedKLine;
  endKlc: MergedKLine;
  dir: typeof DIR_UP | typeof DIR_DOWN;
  isSure: boolean;
  usedToBeSure: boolean;
  sureEnd: MergedKLine[];
  segIdx: number | null;
  parentSeg: Seg | null;
  bsp: BspRecord | null;
  pre: Bi | null;
  next: Bi | null;

  constructor(beginKlc: MergedKLine, endKlc: MergedKLine, idx: number, isSure = true) {
    this.idx = idx;
    this.beginKlc = beginKlc;
    this.endKlc = endKlc;
    this.dir = beginKlc.fx === FX_BOTTOM ? DIR_UP : DIR_DOWN;
    this.isSure = isSure;
    this.usedToBeSure = isSure;
    this.sureEnd = [];
    this.segIdx = null;
    this.parentSeg = null;
    this.bsp = null;
    this.pre = null;
    this.next = null;
  }

  isUp(): boolean {
    return this.dir === DIR_UP;
  }

  isDown(): boolean {
    return this.dir === DIR_DOWN;
  }

  isUsedToBeSure(): boolean {
    return this.isSure || this.usedToBeSure;
  }

  getBeginVal(): number {
    return this.isUp() ? this.beginKlc.low : this.beginKlc.high;
  }

  getEndVal(): number {
    return this.isUp() ? this.endKlc.high : this.endKlc.low;
  }

  getHigh(): number {
    return this.isUp() ? this.endKlc.high : this.beginKlc.high;
  }

  getLow(): number {
    return this.isUp() ? this.beginKlc.low : this.endKlc.low;
  }

  amp(): number {
    return Math.abs(this.getEndVal() - this.getBeginVal());
  }

  getBeginKlu(): UnitBar {
    return this.beginKlc.getPeakUnit(!this.isUp());
  }

  getEndKlu(): UnitBar {
    return this.endKlc.getPeakUnit(this.isUp());
  }

  updateNewEnd(newKlc: MergedKLine): void {
    this.endKlc = newKlc;
  }

  updateVirtualEnd(newKlc: MergedKLine): void {
    this.sureEnd.push(this.endKlc);
    this.endKlc = newKlc;
    this.usedToBeSure = this.isSure;
    this.isSure = false;
  }

  restoreFromVirtualEnd(sureEndKlc: MergedKLine): void {
    this.isSure = true;
    this.usedToBeSure = true;
    this.endKlc = sureEndKlc;
    this.sureEnd = [];
  }

  calMacdPeak(): number {
    let peak = 1e-7;
    let klc: MergedKLine | null = this.beginKlc;
    while (klc && klc.idx <= this.endKlc.idx) {
      for (let i = 0; i < klc.lst.length; i += 1) {
        const m = klc.lst[i]!.macd;
        const absM = Math.abs(m);
        if (absM > peak) {
          if ((this.isDown() && m < 0) || (this.isUp() && m > 0)) {
            peak = absM;
          }
        }
      }
      klc = klc.next;
    }
    return peak;
  }
}

class BiList {
  cfg: ChanlunConfig;
  list: Bi[];
  lastEnd: MergedKLine | null;
  freeKlcList: MergedKLine[];

  constructor(cfg: ChanlunConfig = DEFAULT_CHANLUN_CONFIG) {
    this.cfg = cfg;
    this.list = [];
    this.lastEnd = null;
    this.freeKlcList = [];
  }

  canMakeBi(klc: MergedKLine, lastEnd: MergedKLine, forVirtual = false): boolean {
    if (klc.idx - lastEnd.idx < 4) return false;
    if (!lastEnd.checkFxValid(klc, forVirtual)) return false;
    if (this.cfg.biEndIsPeak && !endIsPeak(lastEnd, klc)) return false;
    if (lastEnd.fx === FX_TOP && !(lastEnd.high > klc.low)) return false;
    if (lastEnd.fx === FX_BOTTOM && !(lastEnd.low < klc.high)) return false;
    return true;
  }

  addNewBi(preKlc: MergedKLine, curKlc: MergedKLine, isSure = true): void {
    const bi = new Bi(preKlc, curKlc, this.list.length, isSure);
    this.list.push(bi);
    if (this.list.length >= 2) {
      const prev = this.list[this.list.length - 2]!;
      prev.next = bi;
      bi.pre = prev;
    }
  }

  tryCreateFirstBi(klc: MergedKLine): boolean {
    for (let i = 0; i < this.freeKlcList.length; i += 1) {
      const exist = this.freeKlcList[i]!;
      if (exist.fx === klc.fx) continue;
      if (this.canMakeBi(klc, exist, false)) {
        this.addNewBi(exist, klc, true);
        this.lastEnd = klc;
        return true;
      }
    }
    this.freeKlcList.push(klc);
    this.lastEnd = klc;
    return false;
  }

  tryUpdateEnd(klc: MergedKLine, forVirtual = false): boolean {
    if (this.list.length === 0) return false;
    const lastBi = this.list[this.list.length - 1]!;
    const topOk = forVirtual ? klc.dir === DIR_UP : klc.fx === FX_TOP;
    const botOk = forVirtual ? klc.dir === DIR_DOWN : klc.fx === FX_BOTTOM;
    if (
      (lastBi.isUp() && topOk && klc.high >= lastBi.getEndVal()) ||
      (lastBi.isDown() && botOk && klc.low <= lastBi.getEndVal())
    ) {
      if (forVirtual) lastBi.updateVirtualEnd(klc);
      else lastBi.updateNewEnd(klc);
      this.lastEnd = klc;
      return true;
    }
    return false;
  }

  canUpdatePeak(klc: MergedKLine): boolean {
    if (this.cfg.biAllowSubPeak || this.list.length < 2) return false;
    const last = this.list[this.list.length - 1]!;
    const prev = this.list[this.list.length - 2]!;
    if (last.isDown() && klc.high < last.getBeginVal()) return false;
    if (last.isUp() && klc.low > last.getBeginVal()) return false;
    if (!endIsPeak(prev.beginKlc, klc)) return false;
    if (last.isDown() && last.getEndVal() < prev.getBeginVal()) return false;
    if (last.isUp() && last.getEndVal() > prev.getBeginVal()) return false;
    return true;
  }

  updatePeak(klc: MergedKLine, forVirtual = false): boolean {
    if (!this.canUpdatePeak(klc)) return false;
    const tmp = this.list.pop()!;
    if (!this.tryUpdateEnd(klc, forVirtual)) {
      this.list.push(tmp);
      return false;
    }
    if (forVirtual) {
      this.list[this.list.length - 1]!.sureEnd.push(tmp.endKlc);
    }
    return true;
  }

  deleteVirtualBi(): void {
    if (this.list.length > 0 && !this.list[this.list.length - 1]!.isSure) {
      const last = this.list[this.list.length - 1]!;
      if (last.sureEnd.length > 0) {
        const sureEnds = [...last.sureEnd];
        last.restoreFromVirtualEnd(sureEnds[0]!);
        this.lastEnd = last.endKlc;
        for (let i = 1; i < sureEnds.length; i += 1) {
          this.addNewBi(this.lastEnd, sureEnds[i]!, true);
          this.lastEnd = this.list[this.list.length - 1]!.endKlc;
        }
      } else {
        this.list.pop();
      }
    }
    this.lastEnd = this.list.length > 0 ? this.list[this.list.length - 1]!.endKlc : null;
    if (this.list.length > 0) {
      this.list[this.list.length - 1]!.next = null;
    }
  }

  updateBiSure(klc: MergedKLine): boolean {
    this.deleteVirtualBi();
    if (klc.fx === FX_UNKNOWN) return false;
    if (!this.lastEnd || this.list.length === 0) {
      return this.tryCreateFirstBi(klc);
    }
    if (klc.fx === this.lastEnd.fx) {
      return this.tryUpdateEnd(klc, false);
    }
    if (this.canMakeBi(klc, this.lastEnd, false)) {
      this.addNewBi(this.lastEnd, klc, true);
      this.lastEnd = klc;
      return true;
    }
    if (this.updatePeak(klc, false)) {
      return true;
    }
    return false;
  }

  tryAddVirtualBi(klc: MergedKLine): boolean {
    if (this.list.length === 0) return false;
    const last = this.list[this.list.length - 1]!;
    if (klc.idx === last.endKlc.idx) return false;
    if (
      (last.isUp() && klc.high >= last.endKlc.high) ||
      (last.isDown() && klc.low <= last.endKlc.low)
    ) {
      last.updateVirtualEnd(klc);
      return true;
    }
    let cur: MergedKLine | null = klc;
    while (cur && cur.idx > last.endKlc.idx) {
      if (this.canMakeBi(cur, last.endKlc, true) && this.lastEnd) {
        this.addNewBi(this.lastEnd, cur, false);
        return true;
      }
      if (this.updatePeak(cur, true)) {
        return true;
      }
      cur = cur.pre;
    }
    return false;
  }
}

class Eigen extends Combiner<Bi> {
  gap: boolean;

  constructor(bi: Bi, dir: typeof DIR_UP | typeof DIR_DOWN) {
    super(bi, dir);
    this.gap = false;
  }

  override updateFx(
    pre: this,
    next: this,
    options: { excludeIncluded?: boolean; allowTopEqual?: 1 | -1 | null } = {},
  ): void {
    super.updateFx(pre, next, options);
    if (
      (this.fx === FX_TOP && pre.high < this.low) ||
      (this.fx === FX_BOTTOM && pre.low > this.high)
    ) {
      this.gap = true;
    }
  }

  getPeakBiIdx(): number {
    const biDir = this.lst[0]!.dir;
    return biDir === DIR_UP
      ? this.getPeakUnit(false).idx - 1
      : this.getPeakUnit(true).idx - 1;
  }
}

class EigenFX {
  dir: typeof DIR_UP | typeof DIR_DOWN;
  ele: [Eigen | null, Eigen | null, Eigen | null];
  lst: Bi[];
  excludeIncluded: boolean;
  klDir: typeof DIR_UP | typeof DIR_DOWN;
  lastEvidenceBi: Bi | null;
  lastEvidenceBiIsSure: boolean;
  actualBreakFlag: boolean;

  constructor(dir: typeof DIR_UP | typeof DIR_DOWN, excludeIncluded = true) {
    this.dir = dir;
    this.ele = [null, null, null];
    this.lst = [];
    this.excludeIncluded = excludeIncluded;
    this.klDir = dir === DIR_UP ? DIR_UP : DIR_DOWN;
    this.lastEvidenceBi = null;
    this.lastEvidenceBiIsSure = false;
    this.actualBreakFlag = true;
  }

  isUp(): boolean {
    return this.dir === DIR_UP;
  }

  isDown(): boolean {
    return this.dir === DIR_DOWN;
  }

  clear(): void {
    this.ele = [null, null, null];
    this.lst = [];
    this.actualBreakFlag = true;
  }

  add(bi: Bi): boolean {
    this.lst.push(bi);
    if (this.ele[0] === null) {
      this.ele[0] = new Eigen(bi, this.klDir);
      return false;
    }
    if (this.ele[1] === null) {
      const cDir = this.ele[0].tryAdd(bi, { excludeIncluded: this.excludeIncluded });
      if (cDir !== KLINE_COMBINE) {
        this.ele[1] = new Eigen(bi, this.klDir);
        if (
          (this.isUp() && this.ele[1].high < this.ele[0].high) ||
          (this.isDown() && this.ele[1].low > this.ele[0].low)
        ) {
          return this.reset();
        }
      }
      return false;
    }
    if (this.ele[2] === null) {
      this.lastEvidenceBi = bi;
      this.lastEvidenceBiIsSure = bi.isUsedToBeSure();
      const allowTopEqual: 1 | -1 | null = this.excludeIncluded ? (bi.isDown() ? 1 : -1) : null;
      const cDir = this.ele[1].tryAdd(bi, { allowTopEqual });
      if (cDir === KLINE_COMBINE) return false;
      const eigenDir = cDir === DIR_DOWN ? DIR_DOWN : DIR_UP;
      this.ele[2] = new Eigen(bi, eigenDir);
      if (!this.actualBreak()) {
        return this.reset();
      }
      this.ele[1].updateFx(this.ele[0], this.ele[2], {
        excludeIncluded: this.excludeIncluded,
        allowTopEqual,
      });
      const fx = this.ele[1].fx;
      const isFx = (this.isUp() && fx === FX_TOP) || (this.isDown() && fx === FX_BOTTOM);
      return isFx ? true : this.reset();
    }
    return false;
  }

  reset(): boolean {
    const tmpList = this.lst.slice(1);
    if (this.excludeIncluded) {
      this.clear();
      for (let i = 0; i < tmpList.length; i += 1) {
        if (this.add(tmpList[i]!)) return true;
      }
    } else if (this.ele[1]) {
      const ele2BeginIdx = this.ele[1].lst[0]!.idx;
      this.ele = [this.ele[1], this.ele[2], null];
      this.lst = tmpList.filter((b) => b.idx >= ele2BeginIdx);
    }
    return false;
  }

  actualBreak(): boolean {
    if (!this.excludeIncluded) return true;
    const e1 = this.ele[1]!;
    const e2 = this.ele[2]!;
    const e1Last = e1.lst[e1.lst.length - 1]!;
    if (
      (this.isUp() && e2.low < e1Last.getLow()) ||
      (this.isDown() && e2.high > e1Last.getHigh())
    ) {
      return true;
    }
    const ele2Bi = e2.lst[0]!;
    if (ele2Bi.next && ele2Bi.next.next) {
      const nn = ele2Bi.next.next;
      if (ele2Bi.isDown()) {
        if (nn.getLow() < ele2Bi.getLow()) {
          this.lastEvidenceBi = nn;
          this.lastEvidenceBiIsSure = nn.isUsedToBeSure();
          return true;
        }
        if (!nn.isUsedToBeSure() || nn.next === null) {
          this.actualBreakFlag = false;
          return true;
        }
      } else if (ele2Bi.isUp()) {
        if (nn.getHigh() > ele2Bi.getHigh()) {
          this.lastEvidenceBi = nn;
          this.lastEvidenceBiIsSure = nn.isUsedToBeSure();
          return true;
        }
        if (!nn.isUsedToBeSure() || nn.next === null) {
          this.actualBreakFlag = false;
          return true;
        }
      }
    } else if (ele2Bi.next) {
      if (
        (this.isUp() && ele2Bi.next.getHigh() > e1.high) ||
        (this.isDown() && ele2Bi.next.getLow() < e1.low)
      ) {
        return false;
      }
      this.actualBreakFlag = false;
      return true;
    } else {
      this.actualBreakFlag = false;
      return true;
    }
    return false;
  }

  getPeakBiIdx(): number {
    return this.ele[1]!.getPeakBiIdx();
  }

  allBiIsSure(): boolean {
    if (!this.lastEvidenceBiIsSure) return false;
    for (let i = 0; i < this.lst.length; i += 1) {
      if (!this.lst[i]!.isUsedToBeSure()) return false;
    }
    return true;
  }

  canBeEnd(biList: Bi[]): boolean | null {
    if (this.ele[1]?.gap) {
      const endBiIdx = this.getPeakBiIdx();
      return this.findRevertFx(biList, endBiIdx + 2);
    }
    if (!this.actualBreakFlag) return null;
    return true;
  }

  findRevertFx(biList: Bi[], beginIdx: number): boolean | null {
    if (beginIdx >= biList.length) return null;
    const firstBiDir = biList[beginIdx]!.dir;
    const revDir = firstBiDir === DIR_UP ? DIR_DOWN : DIR_UP;
    const revFx = new EigenFX(revDir, true);
    for (let i = beginIdx; i < biList.length; i += 2) {
      if (revFx.add(biList[i]!)) {
        while (true) {
          let test = revFx.canBeEnd(biList);
          if (!revFx.actualBreakFlag) test = null;
          if (test === true || test === null) {
            const revEle2 = revFx.ele[2]!;
            this.lastEvidenceBi = revEle2.lst[revEle2.lst.length - 1]!;
            if (test === true) {
              this.lastEvidenceBiIsSure =
                this.lastEvidenceBi.isUsedToBeSure() && revFx.lastEvidenceBiIsSure;
            }
            return test;
          }
          if (!revFx.reset()) break;
        }
      }
    }
    return null;
  }
}

class Seg {
  idx: number;
  startBi: Bi;
  endBi: Bi;
  isSure: boolean;
  dir: typeof DIR_UP | typeof DIR_DOWN;
  zsList: Zhongshu[];
  biList: Bi[];
  pre: Seg | null;
  next: Seg | null;
  eigenFx: EigenFX | null;

  constructor(
    idx: number,
    startBi: Bi,
    endBi: Bi,
    isSure = true,
    segDir: typeof DIR_UP | typeof DIR_DOWN | null = null,
  ) {
    this.idx = idx;
    this.startBi = startBi;
    this.endBi = endBi;
    this.isSure = endBi.idx - startBi.idx < 2 ? false : isSure;
    this.dir = segDir === null ? endBi.dir : segDir;
    this.zsList = [];
    this.biList = [];
    this.pre = null;
    this.next = null;
    this.eigenFx = null;
  }

  isUp(): boolean {
    return this.dir === DIR_UP;
  }

  isDown(): boolean {
    return this.dir === DIR_DOWN;
  }

  isValidEndValue(): boolean {
    if (!this.isSure) return true;
    if (this.isDown()) return this.startBi.getBeginVal() >= this.endBi.getEndVal();
    return this.startBi.getBeginVal() <= this.endBi.getEndVal();
  }

  addZsFront(zs: Zhongshu): void {
    this.zsList.unshift(zs);
  }

  getMultiBiZsList(): Zhongshu[] {
    return this.zsList.filter((z) => !z.isOneBiZs());
  }

  getFirstMultiBiZs(): Zhongshu | null {
    for (let i = 0; i < this.zsList.length; i += 1) {
      if (!this.zsList[i]!.isOneBiZs()) return this.zsList[i]!;
    }
    return null;
  }

  getFinalMultiBiZs(): Zhongshu | null {
    for (let i = this.zsList.length - 1; i >= 0; i -= 1) {
      if (!this.zsList[i]!.isOneBiZs()) return this.zsList[i]!;
    }
    return null;
  }

  getMultiBiZsCnt(): number {
    let c = 0;
    for (let i = 0; i < this.zsList.length; i += 1) {
      if (!this.zsList[i]!.isOneBiZs()) c += 1;
    }
    return c;
  }
}

function findPeakBi(slice: Bi[], isHigh: boolean): Bi | null {
  let peakVal = isHigh ? -Infinity : Infinity;
  let peakBi: Bi | null = null;
  for (let i = 0; i < slice.length; i += 1) {
    const bi = slice[i]!;
    const cond = isHigh
      ? bi.getEndVal() >= peakVal && bi.isUp()
      : bi.getEndVal() <= peakVal && bi.isDown();
    if (cond) {
      if (
        bi.pre &&
        bi.pre.pre &&
        ((isHigh && bi.pre.pre.getEndVal() > bi.getEndVal()) ||
          (!isHigh && bi.pre.pre.getEndVal() < bi.getEndVal()))
      ) {
        continue;
      }
      peakVal = bi.getEndVal();
      peakBi = bi;
    }
  }
  return peakBi;
}

function buildSegments(biList: Bi[]): Seg[] {
  const segs: Seg[] = [];

  const addNewSeg = (
    endBiIdx: number,
    isSure = true,
    segDir: typeof DIR_UP | typeof DIR_DOWN | null = null,
    splitFirstSeg = true,
  ): boolean => {
    if (segs.length === 0 && splitFirstSeg && endBiIdx >= 3) {
      const revSlice = biList.slice(0, endBiIdx - 2).reverse();
      const peakBi = findPeakBi(revSlice, biList[endBiIdx]!.isDown());
      if (peakBi) {
        if (
          (peakBi.isDown() && (peakBi.getLow() < biList[0]!.getLow() || peakBi.idx === 0)) ||
          (peakBi.isUp() && (peakBi.getHigh() > biList[0]!.getHigh() || peakBi.idx === 0))
        ) {
          addNewSeg(peakBi.idx, false, peakBi.dir, false);
          addNewSeg(endBiIdx, false, null, false);
          return true;
        }
      }
    }
    const bi1Idx = segs.length === 0 ? 0 : segs[segs.length - 1]!.endBi.idx + 1;
    if (bi1Idx > endBiIdx || endBiIdx >= biList.length) return false;
    const seg = new Seg(segs.length, biList[bi1Idx]!, biList[endBiIdx]!, isSure, segDir);
    if (!seg.isValidEndValue()) {
      if (segs.length === 0) return false;
      seg.isSure = false;
    }
    segs.push(seg);
    if (segs.length >= 2) {
      segs[segs.length - 2]!.next = seg;
      seg.pre = segs[segs.length - 2]!;
    }
    for (let k = bi1Idx; k <= endBiIdx; k += 1) {
      biList[k]!.parentSeg = seg;
      seg.biList.push(biList[k]!);
    }
    return true;
  };

  let beginIdx = 0;
  let guard = 0;
  const maxIter = Math.max(64, biList.length * 4);
  while (beginIdx < biList.length && guard < maxIter) {
    guard += 1;
    const upEigen = new EigenFX(DIR_UP, true);
    const downEigen = new EigenFX(DIR_DOWN, true);
    let lastSegDir: typeof DIR_UP | typeof DIR_DOWN | null =
      segs.length === 0 ? null : segs[segs.length - 1]!.dir;
    let foundFx: EigenFX | null = null;

    for (let i = beginIdx; i < biList.length; i += 1) {
      const bi = biList[i]!;
      let fxEigen: EigenFX | null = null;
      if (bi.isDown() && lastSegDir !== DIR_UP) {
        if (upEigen.add(bi)) fxEigen = upEigen;
      } else if (bi.isUp() && lastSegDir !== DIR_DOWN) {
        if (downEigen.add(bi)) fxEigen = downEigen;
      }
      if (segs.length === 0) {
        if (upEigen.ele[1] !== null && bi.isDown()) {
          lastSegDir = DIR_DOWN;
          downEigen.clear();
        } else if (downEigen.ele[1] !== null && bi.isUp()) {
          upEigen.clear();
          lastSegDir = DIR_UP;
        }
        if (upEigen.ele[1] === null && lastSegDir === DIR_DOWN && bi.dir === DIR_DOWN) {
          lastSegDir = null;
        } else if (downEigen.ele[1] === null && lastSegDir === DIR_UP && bi.dir === DIR_UP) {
          lastSegDir = null;
        }
      }
      if (fxEigen) {
        foundFx = fxEigen;
        break;
      }
    }

    if (!foundFx) break;
    const test = foundFx.canBeEnd(biList);
    const endBiIdx = foundFx.getPeakBiIdx();
    if (test === true || test === null) {
      const isTrue = test !== null;
      const added = addNewSeg(endBiIdx, isTrue && foundFx.allBiIsSure());
      if (!added) {
        beginIdx = endBiIdx + 1;
        continue;
      }
      segs[segs.length - 1]!.eigenFx = foundFx;
      if (isTrue) {
        beginIdx = endBiIdx + 1;
        continue;
      }
      break;
    } else {
      beginIdx = foundFx.lst[1] ? foundFx.lst[1].idx : beginIdx + 1;
    }
  }

  const collectLeftAsSeg = (): void => {
    if (segs.length === 0 || biList.length === 0) return;
    const lastBi = biList[biList.length - 1]!;
    const lastSegEndBi = segs[segs.length - 1]!.endBi;
    if (lastSegEndBi.idx + 1 >= biList.length) return;
    if (lastSegEndBi.dir === lastBi.dir) {
      addNewSeg(lastBi.idx - 1, false);
    } else {
      addNewSeg(lastBi.idx, false);
    }
  };

  const collectLeftPeak = (): void => {
    for (let step = 0; step < biList.length; step += 1) {
      const lastSegEndBi = segs[segs.length - 1]!.endBi;
      let foundNew = false;
      if (lastSegEndBi.isDown()) {
        const peakBi = findPeakBi(biList.slice(lastSegEndBi.idx + 3), true);
        if (peakBi && peakBi.idx - lastSegEndBi.idx >= 3) {
          addNewSeg(peakBi.idx, false, DIR_UP);
          foundNew = true;
        }
      } else {
        const peakBi = findPeakBi(biList.slice(lastSegEndBi.idx + 3), false);
        if (peakBi && peakBi.idx - lastSegEndBi.idx >= 3) {
          addNewSeg(peakBi.idx, false, DIR_DOWN);
          foundNew = true;
        }
      }
      if (!foundNew) {
        collectLeftAsSeg();
        break;
      }
    }
  };

  const collectSegs = (): void => {
    for (let step = 0; step < biList.length; step += 1) {
      const lastBi = biList[biList.length - 1]!;
      const lastSegEndBi = segs[segs.length - 1]!.endBi;
      if (lastBi.idx - lastSegEndBi.idx < 3) return;
      if (lastSegEndBi.isDown() && lastBi.getEndVal() <= lastSegEndBi.getEndVal()) {
        const peakBi = findPeakBi(biList.slice(lastSegEndBi.idx + 3), true);
        if (peakBi) {
          addNewSeg(peakBi.idx, false, DIR_UP);
          continue;
        }
        return;
      }
      if (lastSegEndBi.isUp() && lastBi.getEndVal() >= lastSegEndBi.getEndVal()) {
        const peakBi = findPeakBi(biList.slice(lastSegEndBi.idx + 3), false);
        if (peakBi) {
          addNewSeg(peakBi.idx, false, DIR_DOWN);
          continue;
        }
        return;
      }
      collectLeftPeak();
      return;
    }
  };

  for (let pass = 0; pass < 32; pass += 1) {
    if (segs.length === 0) {
      if (biList.length < 3) break;
      let maxH = -Infinity;
      let minL = Infinity;
      for (let i = 0; i < biList.length; i += 1) {
        if (biList[i]!.getHigh() > maxH) maxH = biList[i]!.getHigh();
        if (biList[i]!.getLow() < minL) minL = biList[i]!.getLow();
      }
      const b0 = biList[0]!.getBeginVal();
      if (Math.abs(maxH - b0) >= Math.abs(minL - b0)) {
        const peakBi = findPeakBi(biList, true);
        if (peakBi) addNewSeg(peakBi.idx, false, DIR_UP, false);
      } else {
        const peakBi = findPeakBi(biList, false);
        if (peakBi) addNewSeg(peakBi.idx, false, DIR_DOWN, false);
      }
      collectLeftAsSeg();
      break;
    } else {
      collectSegs();
      const tailSeg = segs[segs.length - 1];
      if (
        biList.length > 0 &&
        tailSeg &&
        tailSeg.biList.length > 0 &&
        biList[biList.length - 1]!.idx - tailSeg.biList[tailSeg.biList.length - 1]!.idx > 2 &&
        !tailSeg.isSure
      ) {
        const removed = segs.pop()!;
        for (const b of removed.biList) b.parentSeg = null;
        if (segs.length > 0) segs[segs.length - 1]!.next = null;
        continue;
      }
      break;
    }
  }

  if (segs.length === 0) {
    for (let i = 0; i < biList.length; i += 1) biList[i]!.segIdx = 0;
  } else {
    let curSeg = segs[segs.length - 1]!;
    for (let i = biList.length - 1; i >= 0; i -= 1) {
      const bi = biList[i]!;
      if (bi.idx > curSeg.endBi.idx) {
        bi.segIdx = curSeg.idx + 1;
        continue;
      }
      while (bi.idx < curSeg.startBi.idx && curSeg.pre) {
        curSeg = curSeg.pre;
      }
      bi.segIdx = curSeg.idx;
    }
  }

  return segs;
}

class Zhongshu {
  isSure: boolean;
  beginBi: Bi;
  endBi: Bi;
  begin: UnitBar;
  end: UnitBar;
  low: number;
  high: number;
  mid: number;
  peakHigh: number;
  peakLow: number;
  biIn: Bi | null;
  biOut: Bi | null;
  biList: Bi[];
  isCombined: boolean;

  constructor(lst: Bi[], isSure = true) {
    this.isSure = isSure;
    this.beginBi = lst[0]!;
    this.begin = lst[0]!.getBeginKlu();
    this.low = Math.max(...lst.map((b) => b.getLow()));
    this.high = Math.min(...lst.map((b) => b.getHigh()));
    this.mid = (this.low + this.high) / 2;
    this.peakHigh = -Infinity;
    this.peakLow = Infinity;
    this.endBi = lst[0]!;
    this.end = lst[0]!.getEndKlu();
    for (let i = 0; i < lst.length; i += 1) {
      this.updateZsEnd(lst[i]!);
    }
    this.biIn = null;
    this.biOut = null;
    this.biList = [];
    this.isCombined = false;
  }

  isOneBiZs(): boolean {
    return this.beginBi.idx === this.endBi.idx;
  }

  updateZsEnd(item: Bi): void {
    this.end = item.getEndKlu();
    this.endBi = item;
    if (item.getLow() < this.peakLow) this.peakLow = item.getLow();
    if (item.getHigh() > this.peakHigh) this.peakHigh = item.getHigh();
  }

  inRange(item: Bi): boolean {
    return hasOverlap(this.low, this.high, item.getLow(), item.getHigh(), false);
  }

  tryAddToEnd(item: Bi): boolean {
    if (!this.inRange(item)) return false;
    this.updateZsEnd(item);
    return true;
  }

  combine(zs2: Zhongshu): boolean {
    if (zs2.isOneBiZs()) return false;
    if (this.beginBi.segIdx !== zs2.beginBi.segIdx) return false;
    if (!hasOverlap(this.low, this.high, zs2.low, zs2.high, true)) return false;
    this.low = Math.min(this.low, zs2.low);
    this.high = Math.max(this.high, zs2.high);
    this.mid = (this.low + this.high) / 2;
    this.peakLow = Math.min(this.peakLow, zs2.peakLow);
    this.peakHigh = Math.max(this.peakHigh, zs2.peakHigh);
    this.end = zs2.end;
    this.endBi = zs2.endBi;
    this.biOut = zs2.biOut;
    this.isCombined = true;
    return true;
  }

  isInside(seg: Seg): boolean {
    return seg.startBi.idx <= this.beginBi.idx && this.beginBi.idx <= seg.endBi.idx;
  }

  endBiBreak(outBi: Bi | null = null): boolean {
    const ob = outBi || this.biOut;
    if (!ob) return false;
    return (ob.isDown() && ob.getLow() < this.low) || (ob.isUp() && ob.getHigh() > this.high);
  }

  outBiIsPeak(endBiIdx: number): boolean {
    if (!this.biOut || this.biList.length === 0) return false;
    for (let i = 0; i < this.biList.length; i += 1) {
      const bi = this.biList[i]!;
      if (bi.idx > endBiIdx) break;
      if (this.biOut.isDown() && bi.getLow() < this.biOut.getLow()) return false;
      if (this.biOut.isUp() && bi.getHigh() > this.biOut.getHigh()) return false;
    }
    return true;
  }

  isDivergence(
    divergenceRate: number,
    outBi: Bi | null = null,
  ): { isDiver: boolean; rate: number | null } {
    const ob = outBi || this.biOut;
    if (!ob || !this.biIn || !this.endBiBreak(ob)) return { isDiver: false, rate: null };
    const inM = this.biIn.calMacdPeak();
    const outM = ob.calMacdPeak();
    const rate = outM / inM;
    return { isDiver: outM <= divergenceRate * inM, rate };
  }
}

function buildZhongshus(
  biList: Bi[],
  segList: Seg[],
  cfg: ChanlunConfig = DEFAULT_CHANLUN_CONFIG,
): Zhongshu[] {
  const zsList: Zhongshu[] = [];
  let freeList: Bi[] = [];

  const tryCombine = (): void => {
    if (!cfg.zsCombine) return;
    while (zsList.length >= 2 && zsList[zsList.length - 2]!.combine(zsList[zsList.length - 1]!)) {
      zsList.pop();
    }
  };

  const addToFree = (bi: Bi, isSure: boolean): void => {
    if (freeList.length > 0 && bi.idx === freeList[freeList.length - 1]!.idx) {
      freeList.pop();
    }
    freeList.push(bi);
    if (freeList.length < 2) return;
    const pair = freeList.slice(-2);
    const minH = Math.min(pair[0]!.getHigh(), pair[1]!.getHigh());
    const maxL = Math.max(pair[0]!.getLow(), pair[1]!.getLow());
    if (minH > maxL && pair[0]!.idx > 0) {
      zsList.push(new Zhongshu(pair, isSure));
      freeList = [];
      tryCombine();
    }
  };

  const addRange = (segBis: Bi[], segDir: typeof DIR_UP | typeof DIR_DOWN, segIsSure: boolean) => {
    let dealCnt = 0;
    for (let i = 0; i < segBis.length; i += 1) {
      const bi = segBis[i]!;
      if (bi.dir === segDir) continue;
      if (dealCnt < 1) {
        addToFree(bi, segIsSure);
        dealCnt += 1;
      } else if (
        freeList.length === 0 &&
        zsList.length > 0 &&
        zsList[zsList.length - 1]!.tryAddToEnd(bi)
      ) {
        tryCombine();
      } else {
        addToFree(bi, segIsSure);
      }
    }
  };

  for (let s = 0; s < segList.length; s += 1) {
    const seg = segList[s]!;
    freeList = [];
    const segBis = biList.slice(seg.startBi.idx, seg.endBi.idx + 1);
    addRange(segBis, seg.dir, seg.isSure);
  }
  if (segList.length > 0) {
    const lastSeg = segList[segList.length - 1]!;
    freeList = [];
    const revDir = lastSeg.dir === DIR_UP ? DIR_DOWN : DIR_UP;
    addRange(biList.slice(lastSeg.endBi.idx + 1), revDir, false);
  }

  for (let s = segList.length - 1; s >= 0; s -= 1) {
    const seg = segList[s]!;
    seg.zsList = [];
    for (let z = zsList.length - 1; z >= 0; z -= 1) {
      const zs = zsList[z]!;
      if (zs.end.idx < seg.startBi.getBeginKlu().idx) break;
      if (zs.isInside(seg)) {
        seg.addZsFront(zs);
      }
      if (zs.beginBi.idx > 0) {
        zs.biIn = biList[zs.beginBi.idx - 1]!;
      }
      if (zs.endBi.idx + 1 < biList.length) {
        zs.biOut = biList[zs.endBi.idx + 1]!;
      }
      zs.biList = biList.slice(zs.beginBi.idx, zs.endBi.idx + 1);
    }
  }
  for (let z = 0; z < zsList.length; z += 1) {
    const zs = zsList[z]!;
    if (!zs.biIn && zs.beginBi.idx > 0) zs.biIn = biList[zs.beginBi.idx - 1]!;
    if (!zs.biOut && zs.endBi.idx + 1 < biList.length) zs.biOut = biList[zs.endBi.idx + 1]!;
    if (zs.biList.length === 0) zs.biList = biList.slice(zs.beginBi.idx, zs.endBi.idx + 1);
  }

  return zsList;
}

function primaryBspType(types: ChanlunBspType[]): ChanlunBspType {
  const order: ChanlunBspType[] = ['3b', '3a', '1', '1p', '2', '2s'];
  for (let i = 0; i < order.length; i += 1) {
    if (types.includes(order[i]!)) return order[i]!;
  }
  return types[0] ?? '2';
}

function locateBsp3Zs(
  segList: Seg[],
  zsList: Zhongshu[],
  bi: Bi,
  ptype: ChanlunBspType,
): Zhongshu | null {
  if (bi.segIdx === null || bi.segIdx >= segList.length) {
    return zsList.length > 0 ? zsList[zsList.length - 1]! : null;
  }
  const seg = segList[bi.segIdx]!;
  if (ptype === '3a') {
    const multiZs = seg.getMultiBiZsList();
    for (let i = 0; i < multiZs.length; i += 1) {
      const z = multiZs[i]!;
      if (z.biOut && z.biOut.idx + 1 === bi.idx) return z;
    }
    if (multiZs.length > 0) return multiZs[multiZs.length - 1]!;
  } else if (ptype === '3b') {
    if (seg.pre) {
      const z = seg.pre.getFinalMultiBiZs();
      if (z) return z;
    }
  }
  return zsList.length > 0 ? zsList[zsList.length - 1]! : null;
}

function buildBsPoints(
  biList: Bi[],
  segList: Seg[],
  units: UnitBar[],
  cfg: ChanlunConfig = DEFAULT_CHANLUN_CONFIG,
  zsList: Zhongshu[] = [],
): ChanlunMarker[] {
  const byBiIdx = new Map<number, BspRecord>();
  const bsp1Dict = new Map<number, BspRecord>();

  const addBs = (
    bsType: ChanlunBspType,
    bi: Bi,
    relateBsp1: BspRecord | null = null,
    isTarget = true,
    refZs: Zhongshu | null = null,
  ): void => {
    const isBuy = bi.isDown();
    const exist = byBiIdx.get(bi.idx);
    if (exist) {
      if (!exist.types.includes(bsType)) exist.types.push(bsType);
      if (relateBsp1 && !exist.relateBsp1) exist.relateBsp1 = relateBsp1;
      if (refZs && !exist.refZs) exist.refZs = refZs;
      return;
    }
    const rec: BspRecord = {
      bi,
      isBuy,
      types: [bsType],
      relateBsp1,
      refZs,
    };
    if (isTarget) {
      byBiIdx.set(bi.idx, rec);
      bi.bsp = rec;
    }
    if (bsType === '1' || bsType === '1p') {
      bsp1Dict.set(bi.idx, rec);
    }
  };

  // 1. 1B / 1S & 1pB / 1pS
  for (let s = 0; s < segList.length; s += 1) {
    const seg = segList[s]!;
    const zsCnt = seg.getMultiBiZsCnt();
    let isTarget = cfg.minZsCnt <= 0 || zsCnt >= cfg.minZsCnt;
    const lastZs = seg.zsList.length > 0 ? seg.zsList[seg.zsList.length - 1]! : null;
    if (
      lastZs &&
      !lastZs.isOneBiZs() &&
      ((lastZs.biOut && lastZs.biOut.idx >= seg.endBi.idx) ||
        (lastZs.biList.length > 0 && lastZs.biList[lastZs.biList.length - 1]!.idx >= seg.endBi.idx)) &&
      lastZs.biIn &&
      seg.endBi.idx - lastZs.biIn.idx > 2
    ) {
      const breakPeak = lastZs.outBiIsPeak(seg.endBi.idx);
      if (cfg.bs1Peak && !breakPeak) isTarget = false;
      const { isDiver } = lastZs.isDivergence(cfg.divergenceRate, seg.endBi);
      if (!isDiver) isTarget = false;
      addBs('1', seg.endBi, null, isTarget, lastZs);
    } else {
      const lastBi = seg.endBi;
      if (lastBi.idx >= 2) {
        const preBi = biList[lastBi.idx - 2]!;
        if (
          lastBi.segIdx === preBi.segIdx &&
          lastBi.dir === seg.dir &&
          !(lastBi.isDown() && lastBi.getLow() > preBi.getLow()) &&
          !(lastBi.isUp() && lastBi.getHigh() < preBi.getHigh())
        ) {
          const inM = preBi.calMacdPeak();
          const outM = lastBi.calMacdPeak();
          if (outM > cfg.divergenceRate * inM) isTarget = false;
          addBs('1p', lastBi, null, isTarget, lastZs);
        }
      }
    }
  }

  // 2. 2B / 2S & 2sB / 2sS
  for (let s = 0; s < segList.length; s += 1) {
    const seg = segList[s]!;
    let bsp1Bi: Bi | null = null;
    let realBsp1: BspRecord | null = null;
    let breakBi: Bi;
    let bsp2Bi: Bi;
    if (segList.length > 1) {
      bsp1Bi = seg.endBi;
      realBsp1 = bsp1Dict.get(bsp1Bi.idx) ?? null;
      if (bsp1Bi.idx + 2 >= biList.length) continue;
      breakBi = biList[bsp1Bi.idx + 1]!;
      bsp2Bi = biList[bsp1Bi.idx + 2]!;
    } else {
      if (biList.length <= 1) continue;
      breakBi = biList[0]!;
      bsp2Bi = biList[1]!;
    }
    if (cfg.bsp2Follow1 && (!bsp1Bi || !byBiIdx.has(bsp1Bi.idx))) continue;
    const breakAmp = breakBi.amp();
    if (breakAmp <= 1e-12) continue;
    const retraceRate = bsp2Bi.amp() / breakAmp;
    if (retraceRate <= cfg.maxBs2Rate) {
      addBs('2', bsp2Bi, realBsp1, true);
    } else if (cfg.bsp2sFollow2) {
      continue;
    }

    let bias = 2;
    let ovLow = 0;
    let ovHigh = 0;
    while (bsp2Bi.idx + bias < biList.length) {
      const bsp2sBi = biList[bsp2Bi.idx + bias]!;
      if (
        bsp2sBi.segIdx !== bsp2Bi.segIdx &&
        ((bsp2sBi.segIdx ?? 0) < segList.length - 1 ||
          (bsp2sBi.segIdx ?? 0) - (bsp2Bi.segIdx ?? 0) >= 2 ||
          (bsp2Bi.segIdx !== null && segList[bsp2Bi.segIdx]?.isSure))
      ) {
        break;
      }
      if (bias === 2) {
        if (!hasOverlap(bsp2Bi.getLow(), bsp2Bi.getHigh(), bsp2sBi.getLow(), bsp2sBi.getHigh(), false)) {
          break;
        }
        ovLow = Math.max(bsp2Bi.getLow(), bsp2sBi.getLow());
        ovHigh = Math.min(bsp2Bi.getHigh(), bsp2sBi.getHigh());
      } else if (!hasOverlap(ovLow, ovHigh, bsp2sBi.getLow(), bsp2sBi.getHigh(), false)) {
        break;
      }
      const breaksBsp1 =
        (bsp2sBi.isDown() && bsp2sBi.getLow() < breakBi.getLow()) ||
        (bsp2sBi.isUp() && bsp2sBi.getHigh() > breakBi.getHigh());
      if (breaksBsp1) break;
      const r2s = Math.abs(bsp2sBi.getEndVal() - breakBi.getEndVal()) / breakAmp;
      if (r2s > cfg.maxBs2Rate) break;
      addBs('2s', bsp2sBi, realBsp1, true);
      bias += 2;
    }
  }

  // 3. 3a & 3b
  const bsp3Back2Zs = (bi: Bi, zs: Zhongshu): boolean =>
    (bi.isDown() && bi.getLow() < zs.high) || (bi.isUp() && bi.getHigh() > zs.low);

  const calBsp3EndIdx = (seg: Seg | null): number => {
    if (!seg) return Infinity;
    if (seg.getMultiBiZsCnt() === 0 && !seg.next) return Infinity;
    let endIdx = seg.endBi.idx - 1;
    for (let i = 0; i < seg.zsList.length; i += 1) {
      const z = seg.zsList[i]!;
      if (z.isOneBiZs()) continue;
      if (z.biOut) {
        endIdx = z.biOut.idx;
        break;
      }
    }
    return endIdx;
  };

  for (let s = 0; s < segList.length; s += 1) {
    const seg = segList[s]!;
    let bsp1Bi: Bi | null = null;
    let bsp1BiIdx = -1;
    let realBsp1: BspRecord | null = null;
    let nextSeg: Seg | null = null;
    let nextSegIdx = seg.idx;
    if (segList.length > 1) {
      bsp1Bi = seg.endBi;
      bsp1BiIdx = bsp1Bi.idx;
      realBsp1 = bsp1Dict.get(bsp1BiIdx) ?? null;
      nextSegIdx = seg.idx + 1;
      nextSeg = seg.next;
    } else {
      nextSeg = seg;
      nextSegIdx = seg.idx;
    }
    if (cfg.bsp3Follow1 && (!bsp1Bi || !byBiIdx.has(bsp1BiIdx))) continue;

    if (nextSeg) {
      const firstZs = nextSeg.getFirstMultiBiZs();
      if (firstZs && (!cfg.strictBsp3 || (firstZs.biIn && firstZs.biIn.idx === bsp1BiIdx + 1))) {
        const multiZs = nextSeg.getMultiBiZsList();
        for (let zi = 0; zi < multiZs.length && zi < cfg.bsp3aMaxZsCnt; zi += 1) {
          const zs = multiZs[zi]!;
          if (!zs.biOut || zs.biOut.idx + 1 >= biList.length) break;
          const bsp3Bi = biList[zs.biOut.idx + 1]!;
          if (!bsp3Bi.parentSeg) {
            if (nextSeg.idx !== segList.length - 1) break;
          } else if (bsp3Bi.parentSeg.idx !== nextSeg.idx) {
            if (bsp3Bi.parentSeg.biList.length >= 3) break;
          }
          if (bsp3Bi.dir === nextSeg.dir) break;
          if (bsp3Bi.segIdx !== nextSegIdx && nextSegIdx < segList.length - 2) break;
          if (bsp3Back2Zs(bsp3Bi, zs)) continue;
          addBs('3a', bsp3Bi, realBsp1, true, zs);
        }
      }
    }

    const cmpZs = seg.getFinalMultiBiZs();
    if (cmpZs && bsp1Bi) {
      if (!cfg.strictBsp3 || (cmpZs.biOut && cmpZs.biOut.idx === bsp1Bi.idx)) {
        const endBiIdx = calBsp3EndIdx(nextSeg);
        for (let biIdx = bsp1Bi.idx + 2; biIdx < biList.length; biIdx += 2) {
          if (biIdx > endBiIdx) break;
          const bsp3Bi = biList[biIdx]!;
          if (
            bsp3Bi.segIdx !== nextSegIdx &&
            (bsp3Bi.segIdx ?? 0) < segList.length - 1
          ) {
            break;
          }
          if (bsp3Back2Zs(bsp3Bi, cmpZs)) continue;
          addBs('3b', bsp3Bi, realBsp1, true, cmpZs);
          break;
        }
      }
    }
  }

  const sorted = Array.from(byBiIdx.values()).sort((a, b) => a.bi.idx - b.bi.idx);
  const lastUnit = units[units.length - 1];
  const markers: ChanlunMarker[] = [];
  const seenPivot = new Set<number>();

  for (let i = 0; i < sorted.length; i += 1) {
    const item = sorted[i]!;
    const bi = item.bi;
    const endKlu = bi.getEndKlu();
    const pivotIdx = endKlu.idx;
    if (seenPivot.has(pivotIdx)) continue;
    seenPivot.add(pivotIdx);

    const ptype = primaryBspType(item.types);
    const isBuy = item.isBuy;
    const price = isBuy ? units[pivotIdx]!.l : units[pivotIdx]!.h;
    const confirmKlu = bi.endKlc.next ? bi.endKlc.next.lst[0]! : endKlu;
    const confirmIdx = Math.min(units.length - 1, Math.max(pivotIdx, confirmKlu.idx));

    let invPx = price;
    let invalidationRule = '突破极值点即失效';
    if (ptype === '3a' || ptype === '3b') {
      const refZs = item.refZs || locateBsp3Zs(segList, zsList, bi, ptype);
      if (refZs) {
        const rawInv = isBuy ? refZs.high : refZs.low;
        invPx = isBuy ? Math.min(price, rawInv) : Math.max(price, rawInv);
        invalidationRule = isBuy
          ? `跌回中枢上沿 ZG=${round4(invPx)} 以下即失效`
          : `升回中枢下沿 ZD=${round4(invPx)} 以上即失效`;
      }
    } else if (ptype === '2' || ptype === '2s') {
      if (item.relateBsp1) {
        invPx = item.relateBsp1.bi.getEndVal();
      } else if (bi.idx >= 1) {
        invPx = biList[bi.idx - 1]!.getBeginVal();
      }
      invalidationRule = isBuy
        ? `跌破前低(一买位) ${round4(invPx)} 即失效`
        : `升破前高(一卖位) ${round4(invPx)} 即失效`;
    } else {
      invalidationRule = isBuy
        ? `跌破一买极值低点 ${round4(invPx)} 即背驰延续/失效`
        : `升破一卖极值高点 ${round4(invPx)} 即背驰延续/失效`;
    }

    let intact = true;
    for (let k = confirmIdx + 1; k < units.length; k += 1) {
      if (isBuy && units[k]!.l <= invPx) {
        intact = false;
        break;
      }
      if (!isBuy && units[k]!.h >= invPx) {
        intact = false;
        break;
      }
    }
    if (intact && isBuy && lastUnit && lastUnit.c <= invPx) intact = false;

    markers.push({
      idx: pivotIdx,
      confirmIdx,
      date: units[pivotIdx]!.d,
      confirmDate: units[confirmIdx]?.d || units[pivotIdx]!.d,
      price,
      invalidationPx: round4(invPx),
      invalidationRule,
      type: ptype,
      allTypes: [...item.types],
      label: `${ptype}${isBuy ? '买' : '卖'}`,
      isBuy,
      intact,
      isSure: bi.isSure,
      biIdx: bi.idx,
    });
  }

  return markers;
}

export function computeLockedTrendlines(
  units: Array<{ l: number; h: number }>,
  sureStrokes: ChanlunStroke[],
): {
  tlUp: ChanlunTrendline | null;
  tlDn: ChanlunTrendline | null;
  neckline: ChanlunNeckline | null;
} {
  if (!Array.isArray(units) || units.length < 5 || !Array.isArray(sureStrokes) || sureStrokes.length === 0) {
    return { tlUp: null, tlDn: null, neckline: null };
  }
  const bs = sureStrokes.slice(-5);
  const lastIdx = units.length - 1;
  const b0 = bs[0]!;
  const pts: Array<{ x: number; y: number; side: 1 | -1 }> = [
    { x: b0.x1, y: b0.y1, side: b0.dir === 'up' ? -1 : 1 },
  ];
  for (let i = 0; i < bs.length; i += 1) {
    const st = bs[i]!;
    pts.push({ x: st.x2, y: st.y2, side: st.dir === 'up' ? 1 : -1 });
  }

  let tlUp: ChanlunTrendline | null = null;
  let tlDn: ChanlunTrendline | null = null;
  let neckline: ChanlunNeckline | null = null;

  for (const side of [-1, 1] as const) {
    const ends = pts.filter((p) => p.side === side);
    if (side === 1 && ends.length > 0) {
      const lastTop = ends[ends.length - 1]!;
      neckline = {
        x1: lastTop.x,
        x2: lastIdx,
        y: round4(lastTop.y),
      };
    }
    if (ends.length < 2) continue;
    const p1 = ends[ends.length - 2]!;
    const p2 = ends[ends.length - 1]!;
    if (p2.x - p1.x < 4) continue;
    if (side * (p2.y - p1.y) >= 0) continue;
    const slope = (p2.y - p1.y) / (p2.x - p1.x);
    const endY = p2.y + (lastIdx - p2.x) * slope;
    const lineObj: ChanlunTrendline = {
      x1: p1.x,
      y1: round4(p1.y),
      x2: lastIdx,
      y2: round4(endY),
      anchor1: { x: p1.x, y: round4(p1.y) },
      anchor2: { x: p2.x, y: round4(p2.y) },
      currentLevel: round4(endY),
    };
    if (side < 0) tlUp = lineObj;
    else tlDn = lineObj;
  }

  return { tlUp, tlDn, neckline };
}

export function computeChanlunGeometry(
  rawBars: readonly ChanlunBarInput[],
  configOverrides?: Partial<ChanlunConfig>,
): ChanlunGeometry {
  if (!Array.isArray(rawBars) || rawBars.length < 5) {
    return {
      strokes: [],
      formingStroke: null,
      segments: [],
      zhongshus: [],
      markers: [],
      tlUp: null,
      tlDn: null,
      neckline: null,
      stats: {
        rawBars: Array.isArray(rawBars) ? rawBars.length : 0,
        mergedBars: 0,
        sureStrokes: 0,
        segmentsCount: 0,
        zhongshusCount: 0,
        markersCount: 0,
      },
    };
  }

  const cfg: ChanlunConfig = configOverrides
    ? { ...DEFAULT_CHANLUN_CONFIG, ...configOverrides }
    : DEFAULT_CHANLUN_CONFIG;
  const units = rawBars.map((b, i) => normalizeBar(b, i));
  computeUnitMacd(units);

  const klcList: MergedKLine[] = [];
  const biListObj = new BiList(cfg);

  for (let i = 0; i < units.length; i += 1) {
    const klu = units[i]!;
    if (klcList.length === 0) {
      klcList.push(new MergedKLine(klu, 0, DIR_UP));
    } else {
      const lastKlc = klcList[klcList.length - 1]!;
      const dir = lastKlc.tryAdd(klu, { bindKlc: true });
      if (dir !== KLINE_COMBINE) {
        const nextDir = dir === DIR_DOWN ? DIR_DOWN : DIR_UP;
        const nextKlc = new MergedKLine(klu, klcList.length, nextDir);
        lastKlc.next = nextKlc;
        nextKlc.pre = lastKlc;
        klcList.push(nextKlc);
        if (klcList.length >= 3) {
          klcList[klcList.length - 2]!.updateFx(
            klcList[klcList.length - 3]!,
            klcList[klcList.length - 1]!,
          );
        }
        if (klcList.length >= 2) {
          biListObj.updateBiSure(klcList[klcList.length - 2]!);
        }
      }
    }
  }

  if (klcList.length > 0) {
    biListObj.tryAddVirtualBi(klcList[klcList.length - 1]!);
  }

  const allBis = biListObj.list;
  const segList = buildSegments(allBis);
  const zsList = buildZhongshus(allBis, segList, cfg);
  const markers = buildBsPoints(allBis, segList, units, cfg, zsList);

  const strokes: ChanlunStroke[] = [];
  let formingStroke: ChanlunStroke | null = null;
  for (let i = 0; i < allBis.length; i += 1) {
    const bi = allBis[i]!;
    const sKlu = bi.getBeginKlu();
    const eKlu = bi.getEndKlu();
    const dir: 'up' | 'down' = bi.isUp() ? 'up' : 'down';
    const y1 = dir === 'up' ? units[sKlu.idx]!.l : units[sKlu.idx]!.h;
    const y2 = dir === 'up' ? units[eKlu.idx]!.h : units[eKlu.idx]!.l;
    const rec: ChanlunStroke = {
      x1: sKlu.idx,
      y1,
      x2: eKlu.idx,
      y2,
      startDate: units[sKlu.idx]!.d,
      endDate: units[eKlu.idx]!.d,
      dir,
      isSure: bi.isSure,
      klcSpan: bi.endKlc.idx - bi.beginKlc.idx + 1,
      biIdx: bi.idx,
    };
    if (bi.isSure) strokes.push(rec);
    else formingStroke = rec;
  }

  if (!formingStroke && strokes.length > 0) {
    const lastSure = strokes[strokes.length - 1]!;
    const tailCount = units.length - 1 - lastSure.x2;
    if (tailCount >= 2) {
      if (lastSure.dir === 'up') {
        let minIdx = -1;
        let minLow = lastSure.y2;
        for (let k = lastSure.x2 + 1; k < units.length; k += 1) {
          if (units[k]!.l < minLow) {
            minLow = units[k]!.l;
            minIdx = k;
          }
        }
        if (minIdx > lastSure.x2) {
          formingStroke = {
            x1: lastSure.x2,
            y1: lastSure.y2,
            x2: minIdx,
            y2: units[minIdx]!.l,
            startDate: units[lastSure.x2]!.d,
            endDate: units[minIdx]!.d,
            dir: 'down',
            isSure: false,
            isLiveTail: true,
          };
        }
      } else {
        let maxIdx = -1;
        let maxHigh = lastSure.y2;
        for (let k = lastSure.x2 + 1; k < units.length; k += 1) {
          if (units[k]!.h > maxHigh) {
            maxHigh = units[k]!.h;
            maxIdx = k;
          }
        }
        if (maxIdx > lastSure.x2) {
          formingStroke = {
            x1: lastSure.x2,
            y1: lastSure.y2,
            x2: maxIdx,
            y2: units[maxIdx]!.h,
            startDate: units[lastSure.x2]!.d,
            endDate: units[maxIdx]!.d,
            dir: 'up',
            isSure: false,
            isLiveTail: true,
          };
        }
      }
    }
  }

  const segments: ChanlunSegment[] = segList.map((seg) => {
    const sKlu = seg.startBi.getBeginKlu();
    const eKlu = seg.endBi.getEndKlu();
    const dir: 'up' | 'down' = seg.isUp() ? 'up' : 'down';
    return {
      x1: sKlu.idx,
      y1: dir === 'up' ? units[sKlu.idx]!.l : units[sKlu.idx]!.h,
      x2: eKlu.idx,
      y2: dir === 'up' ? units[eKlu.idx]!.h : units[eKlu.idx]!.l,
      startDate: units[sKlu.idx]!.d,
      endDate: units[eKlu.idx]!.d,
      dir,
      isSure: seg.isSure,
      startBiIdx: seg.startBi.idx,
      endBiIdx: seg.endBi.idx,
      biCount: seg.endBi.idx - seg.startBi.idx + 1,
    };
  });

  const zhongshus: ChanlunZhongshu[] = zsList
    .filter((zs) => zs.high > zs.low && zs.end.idx > zs.begin.idx && zs.biList.length >= 3)
    .map((zs) => ({
      x1: zs.begin.idx,
      x2: zs.end.idx,
      startDate: units[zs.begin.idx]?.d ?? '',
      endDate: units[zs.end.idx]?.d ?? '',
      zd: round4(zs.low),
      zg: round4(zs.high),
      dd: round4(zs.peakLow),
      gg: round4(zs.peakHigh),
      biCount: zs.biList.length,
      startBiIdx: zs.beginBi.idx,
      endBiIdx: zs.endBi.idx,
      isSure: zs.isSure,
      isCombined: zs.isCombined,
    }));

  const { tlUp, tlDn, neckline } = computeLockedTrendlines(units, strokes);

  return {
    strokes,
    formingStroke,
    segments,
    zhongshus,
    markers,
    tlUp,
    tlDn,
    neckline,
    stats: {
      rawBars: units.length,
      mergedBars: klcList.length,
      sureStrokes: strokes.length,
      segmentsCount: segments.length,
      zhongshusCount: zhongshus.length,
      markersCount: markers.length,
    },
  };
}

export function verifyChanlunInvariants(
  rawBars: readonly ChanlunBarInput[],
  geom: ChanlunGeometry,
): { ok: boolean; violations: string[] } {
  const violations: string[] = [];
  const bars = rawBars.map((b, i) => normalizeBar(b, i));
  const allStrokes = [...geom.strokes];
  if (geom.formingStroke) allStrokes.push(geom.formingStroke);

  for (let i = 0; i < allStrokes.length; i += 1) {
    const st = allStrokes[i]!;
    if (st.x1 < 0 || st.x2 >= bars.length || st.x2 <= st.x1) {
      violations.push(`stroke[${i}] invalid x span [${st.x1}, ${st.x2}]`);
      continue;
    }
    const exp1 = st.dir === 'up' ? bars[st.x1]!.l : bars[st.x1]!.h;
    const exp2 = st.dir === 'up' ? bars[st.x2]!.h : bars[st.x2]!.l;
    if (Math.abs(st.y1 - exp1) > 1e-6) {
      violations.push(`stroke[${i}] y1=${st.y1} !== raw candle extreme ${exp1} at idx=${st.x1}`);
    }
    if (Math.abs(st.y2 - exp2) > 1e-6) {
      violations.push(`stroke[${i}] y2=${st.y2} !== raw candle extreme ${exp2} at idx=${st.x2}`);
    }
    if (st.dir === 'up' && !(st.y2 > st.y1)) {
      violations.push(`stroke[${i}] up stroke y2=${st.y2} <= y1=${st.y1}`);
    }
    if (st.dir === 'down' && !(st.y2 < st.y1)) {
      violations.push(`stroke[${i}] down stroke y2=${st.y2} >= y1=${st.y1}`);
    }
    if (st.isSure && st.klcSpan !== undefined && st.klcSpan < 5) {
      violations.push(`stroke[${i}] confirmed klcSpan=${st.klcSpan} < 5`);
    }
    if (i > 0) {
      const prev = allStrokes[i - 1]!;
      if (prev.dir === st.dir) {
        violations.push(`stroke[${i}] does not alternate direction with stroke[${i - 1}]`);
      }
      if (prev.x2 !== st.x1 || Math.abs(prev.y2 - st.y1) > 1e-6) {
        violations.push(`stroke[${i}] discontinuous from stroke[${i - 1}]`);
      }
    }
  }

  const biByIdx = new Map<number, ChanlunStroke>();
  for (const st of allStrokes) {
    if (st.biIdx !== undefined) biByIdx.set(st.biIdx, st);
  }
  for (let i = 0; i < geom.zhongshus.length; i += 1) {
    const zs = geom.zhongshus[i]!;
    if (!(zs.zg > zs.zd)) violations.push(`zs[${i}] zg=${zs.zg} <= zd=${zs.zd}`);
    if (!(zs.gg >= zs.zg - 1e-6 && zs.zd >= zs.dd - 1e-6)) {
      violations.push(`zs[${i}] envelope violated`);
    }
    if (!(zs.x2 > zs.x1)) violations.push(`zs[${i}] invalid x span`);
    if (!(zs.biCount >= 3)) violations.push(`zs[${i}] biCount=${zs.biCount} < 3`);
    let overlapCount = 0;
    for (let bIdx = zs.startBiIdx; bIdx <= zs.endBiIdx; bIdx += 1) {
      const bi = biByIdx.get(bIdx);
      if (!bi) continue;
      const bLo = Math.min(bi.y1, bi.y2);
      const bHi = Math.max(bi.y1, bi.y2);
      const overlaps = hasOverlap(zs.zd - 1e-6, zs.zg + 1e-6, bLo, bHi, true);
      if (overlaps) {
        overlapCount += 1;
      } else {
        const isBoundaryTrio = bIdx <= zs.startBiIdx + 2 || bIdx >= zs.endBiIdx - 2;
        if (!zs.isCombined || isBoundaryTrio) {
          violations.push(`zs[${i}] constituent bi[${bIdx}] does not intersect [zd,zg]`);
        }
      }
    }
    if (overlapCount < 3) {
      violations.push(`zs[${i}] only ${overlapCount} strokes intersect [zd,zg] (< 3)`);
    }
  }

  const markerPivots = new Set<number>();
  for (let i = 0; i < geom.markers.length; i += 1) {
    const mk = geom.markers[i]!;
    if (markerPivots.has(mk.idx)) {
      violations.push(`marker[${i}] duplicate pivotIdx=${mk.idx}`);
    }
    markerPivots.add(mk.idx);
    if (mk.idx < 0 || mk.idx >= bars.length) {
      violations.push(`marker[${i}] out of range idx=${mk.idx}`);
      continue;
    }
    const expPx = mk.isBuy ? bars[mk.idx]!.l : bars[mk.idx]!.h;
    if (Math.abs(mk.price - expPx) > 1e-6) {
      violations.push(`marker[${i}] price=${mk.price} !== raw candle extreme ${expPx}`);
    }
  }

  return { ok: violations.length === 0, violations };
}

/* ============ A-Share Native Grafting Layer (G1 Causal Rules) ============ */

export function getAShareLimitPct(code: string): number {
  const c = String(code || '').trim();
  if (c.startsWith('920') || c[0] === '8' || c[0] === '4') return 30;
  if (c.startsWith('68') || c.startsWith('30')) return 20;
  return 10;
}

export function getAShareBoardTag(code: string): AShareBoardTag {
  const pct = getAShareLimitPct(code);
  if (pct >= 30) return '30cm';
  if (pct >= 20) return '20cm';
  return '10cm';
}

export function isAShareStName(name?: string | null): boolean {
  return /ST|退|PT/i.test(String(name ?? ''));
}

export function computeBoardAdaptiveStopPx(params: {
  close: number;
  atr14: number | null;
  limitPct: number;
  pivotStopPx?: number | null;
  structuralStopPx?: number | null;
  pivotPrice?: number | null;
  isB1?: boolean;
}): { stopPx: number; stopWidthPct: number; maxStopLossPct: number } {
  const { close, atr14, limitPct, pivotStopPx, structuralStopPx, pivotPrice, isB1 = false } = params;
  const is20cm = limitPct >= 20;
  const maxStopLossPct = is20cm ? 20 : 14;
  if (!(close > 0)) {
    return { stopPx: 0, stopWidthPct: 0, maxStopLossPct };
  }

  let stopPx: number;
  if (isB1) {
    const atrVal = atr14 !== null && atr14 > 0 ? atr14 : close * 0.03;
    const basePivot =
      pivotPrice !== null && pivotPrice !== undefined && pivotPrice > 0
        ? pivotPrice
        : pivotStopPx ?? null;
    const b1Raw =
      basePivot !== null && basePivot > 0
        ? Math.min(basePivot * 0.985, close - (is20cm ? 2.2 : 1.8) * atrVal)
        : close * 0.9;
    stopPx = round2(Math.max(close * (is20cm ? 0.82 : 0.88), Math.min(b1Raw, close * 0.94)));
  } else {
    const atrStop =
      atr14 !== null && atr14 > 0
        ? close - (is20cm ? 2.8 : 2.3) * atr14
        : close * (is20cm ? 0.86 : 0.91);
    const pS = pivotStopPx ?? structuralStopPx ?? null;
    stopPx = round2(
      pS !== null && pS > 0 && pS < close * 0.96
        ? Math.max(atrStop, Math.min(pS, close * 0.95))
        : atrStop,
    );
  }

  const stopWidthPct = round2(((close - stopPx) / close) * 100);
  return { stopPx, stopWidthPct, maxStopLossPct };
}

export function isAShareLimitUpClose(
  close: number,
  prevClose: number,
  limitPct: number,
): boolean {
  if (!(close > 0) || !(prevClose > 0)) return false;
  const pennyZt = Math.round(prevClose * (100 + limitPct)) / 100;
  return close >= pennyZt - 0.015 || close >= prevClose * (1 + (limitPct / 100) * 0.995);
}

export function isAShareLimitDownClose(
  close: number,
  prevClose: number,
  limitPct: number,
): boolean {
  if (!(close > 0) || !(prevClose > 0)) return false;
  const pennyDt = Math.round(prevClose * (100 - limitPct)) / 100;
  return close <= pennyDt + 0.015 || close <= prevClose * (1 - (limitPct / 100) * 0.995);
}

function isLimitUpClose(close: number, prevClose: number, limitPct: number): boolean {
  return isAShareLimitUpClose(close, prevClose, limitPct);
}

function isLimitDownClose(close: number, prevClose: number, limitPct: number): boolean {
  return isAShareLimitDownClose(close, prevClose, limitPct);
}

function computeSmaSeries(values: number[], period: number): Array<number | null> {
  const n = values.length;
  const out = new Array<number | null>(n).fill(null);
  let sum = 0;
  for (let i = 0; i < n; i += 1) {
    sum += values[i]!;
    if (i >= period) sum -= values[i - period]!;
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

function computeAtrSeries(bars: UnitBar[], period = 14): Array<number | null> {
  const n = bars.length;
  const out = new Array<number | null>(n).fill(null);
  const trs = new Array<number>(n);
  let sum = 0;
  for (let i = 0; i < n; i += 1) {
    const bar = bars[i]!;
    const prevC = i > 0 ? bars[i - 1]!.c : bar.o;
    const tr = Math.max(bar.h, prevC) - Math.min(bar.l, prevC);
    trs[i] = tr;
    sum += tr;
    if (i >= period) sum -= trs[i - period]!;
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

export function formatChanlunBuyLabel(type: ChanlunBspType | null): string {
  switch (type) {
    case '3b':
      return '三买(3b)';
    case '3a':
      return '三买(3a)';
    case '2s':
      return '类二买';
    case '2':
      return '二买';
    case '1':
      return '一买';
    case '1p':
      return '盘背一买';
    default:
      return '';
  }
}

/**
 * Evaluate strictly causal A-share Chanlun + launch/defense grafting snapshot on `bars[0..n-1]`.
 */
export function evaluateAShareChanlunGraft(
  rawBars: readonly ChanlunBarInput[],
  code: string,
  options: AShareChanlunGraftOptions = {},
): AShareChanlunGraftEvaluation {
  const causalWindow = Math.max(60, Math.floor(options.causalWindow ?? 750));
  const maxSignalAgeDays = Math.max(1, Math.floor(options.maxSignalAgeDays ?? 20));

  if (!Array.isArray(rawBars) || rawBars.length < 2) {
    return {
      latestBuyType: null,
      latestBuyDate: null,
      signalAgeDays: null,
      pivotStopPx: null,
      stopWidthPct: null,
      trendDefensePx: null,
      limitUpLocked: false,
      firstYinPullback: false,
      zgBreakout: false,
      graftVerdict: 'NEUTRAL',
      summaryTag: '数据不足',
      breakoutKind: null,
      zgLevel: null,
      zdLevel: null,
      necklineLevel: null,
      ma10: null,
      ma20: null,
      atr14: null,
    };
  }

  const sliced = rawBars.length > causalWindow ? rawBars.slice(-causalWindow) : rawBars;
  const units = sliced.map((b, idx) => normalizeBar(b, idx));
  const n = units.length;
  const lastIdx = n - 1;
  const last = units[lastIdx]!;
  const prev = units[lastIdx - 1]!;
  const limitPct = getAShareLimitPct(code);

  const closes = units.map((u) => u.c);
  const ma10Arr = computeSmaSeries(closes, 10);
  const ma20Arr = computeSmaSeries(closes, 20);
  const ma50Arr = computeSmaSeries(closes, 50);
  const atr14Arr = computeAtrSeries(units, 14);

  const ma10 = ma10Arr[lastIdx] ?? null;
  const ma20 = ma20Arr[lastIdx] ?? null;
  const ma20Prev = lastIdx >= 1 ? (ma20Arr[lastIdx - 1] ?? null) : null;
  const ma20Prev5 = lastIdx >= 5 ? (ma20Arr[lastIdx - 5] ?? null) : null;
  const ma50 = ma50Arr[lastIdx] ?? null;
  const atr14 = atr14Arr[lastIdx] ?? null;

  const limitUpLocked = isLimitUpClose(last.c, prev.c, limitPct);
  const limitDownLocked = isLimitDownClose(last.c, prev.c, limitPct);

  const geom = computeChanlunGeometry(sliced, options.configOverrides);

  // Latest confirmed down-stroke bottom (确认笔底)
  let lastSureLowPx: number | null = null;
  for (let k = geom.strokes.length - 1; k >= 0; k -= 1) {
    const st = geom.strokes[k]!;
    if (st.dir === 'down' && st.isSure) {
      lastSureLowPx = st.y2;
      break;
    }
  }

  const lastZs = geom.zhongshus.length > 0 ? geom.zhongshus[geom.zhongshus.length - 1]! : null;
  const zgLevel = lastZs && lastZs.zg > 0 ? round2(lastZs.zg) : null;
  const zdLevel = lastZs && lastZs.zd > 0 ? round2(lastZs.zd) : null;
  const necklineLevel = geom.neckline && geom.neckline.y > 0 ? round2(geom.neckline.y) : null;

  // Latest confirmed Chanlun buy & sell markers
  const sureBuys = geom.markers.filter((m) => m.isSure && m.isBuy);
  const sureSells = geom.markers.filter((m) => m.isSure && !m.isBuy);
  const recentIntactBuys = sureBuys.filter(
    (m) => m.intact && lastIdx - m.idx <= maxSignalAgeDays,
  );
  const chosenBuy =
    recentIntactBuys.length > 0
      ? recentIntactBuys[recentIntactBuys.length - 1]!
      : sureBuys.length > 0
        ? sureBuys[sureBuys.length - 1]!
        : null;
  const latestSell = sureSells.length > 0 ? sureSells[sureSells.length - 1]! : null;

  const latestBuyType = chosenBuy?.type ?? null;
  const latestBuyDate = chosenBuy?.date ?? null;
  const signalAgeDays = chosenBuy ? lastIdx - chosenBuy.idx : null;
  const activeChanlunBuy =
    chosenBuy !== null && chosenBuy.intact && signalAgeDays !== null && signalAgeDays <= maxSignalAgeDays;

  // Compute 20D avg volume & prev 20D high (strictly excluding today for breakout comparison)
  let prev20High = -Infinity;
  let sumVol20 = 0;
  if (lastIdx >= 20) {
    for (let k = lastIdx - 20; k < lastIdx; k += 1) {
      if (units[k]!.h > prev20High) prev20High = units[k]!.h;
      sumVol20 += units[k]!.v;
    }
  }
  const avgVol20 = lastIdx >= 20 ? sumVol20 / 20 : 0;

  // 1. 缩量首阴回踩 (firstYinPullback):
  //    Recent 10-day strong/limit-up gene + single contracted-volume down/yin pullback day
  //    holding above MA10 / confirmed stroke support & MA20
  let firstYinPullback = false;
  let firstYinSurgeLow: number | null = null;
  if (lastIdx >= 20 && ma10 !== null && ma20 !== null && !limitDownLocked) {
    const surgeMinPct = limitPct * 0.65;
    let hasGene10 = false;
    for (let k = Math.max(1, lastIdx - 10); k < lastIdx; k += 1) {
      const bk = units[k]!;
      const pk = units[k - 1]!;
      const dayPct = pk.c > 0 ? ((bk.c / pk.c) - 1) * 100 : 0;
      if (
        isLimitUpClose(bk.c, pk.c, limitPct) ||
        (dayPct >= surgeMinPct && (avgVol20 <= 0 || bk.v >= 1.35 * avgVol20))
      ) {
        hasGene10 = true;
        break;
      }
    }

    if (hasGene10) {
      let surgeIdx = -1;
      for (let k = lastIdx - 1; k >= Math.max(1, lastIdx - 4); k -= 1) {
        const bk = units[k]!;
        const pk = units[k - 1]!;
        const dayPct = pk.c > 0 ? ((bk.c / pk.c) - 1) * 100 : 0;
        if (
          isLimitUpClose(bk.c, pk.c, limitPct) ||
          (dayPct >= surgeMinPct && (avgVol20 <= 0 || bk.v >= 1.35 * avgVol20))
        ) {
          surgeIdx = k;
          break;
        }
      }

      if (surgeIdx >= 0) {
        const surgeBar = units[surgeIdx]!;
        let priorYin = false;
        for (let k = surgeIdx + 1; k < lastIdx; k += 1) {
          if (units[k]!.c < units[k]!.o || units[k]!.c < units[k - 1]!.c) {
            priorYin = true;
            break;
          }
        }
        const isYinPullback = last.c < last.o || last.c < prev.c;
        const shrinkingVol =
          surgeBar.v > 0 &&
          prev.v > 0 &&
          last.v > 0 &&
          last.v < surgeBar.v * 0.85 &&
          last.v < prev.v;
        const supportFloor =
          lastSureLowPx !== null && lastSureLowPx < last.c ? Math.min(ma10, lastSureLowPx) : ma10;
        const holdsSupport =
          last.c >= supportFloor &&
          last.c > ma20 &&
          last.l >= surgeBar.o * 0.97 &&
          last.c >= surgeBar.c * 0.92;

        if (!priorYin && isYinPullback && shrinkingVol && holdsSupport) {
          firstYinPullback = true;
          firstYinSurgeLow = surgeBar.l;
        }
      }
    }
  }

  // 2. ZG / 颈线 / 20D 放量突破 (zgBreakout)
  let zgBreakout = false;
  let breakoutKind: ChanlunBreakoutKind | null = null;
  if (lastIdx >= 20 && ma20 !== null && ma20Prev5 !== null && prev20High > 0) {
    const ma20Rising = ma20 > ma20Prev5;
    const ma50Ok = ma50 !== null ? last.c > ma50 : true;
    const bullishCandle = last.c > last.o;
    const volConfirm = avgVol20 <= 0 || last.v >= 1.15 * avgVol20;

    if (last.c > ma20 && ma20Rising && ma50Ok && bullishCandle && volConfirm) {
      const brokeZg =
        lastZs !== null &&
        lastZs.zg > 0 &&
        prev.c <= lastZs.zg &&
        last.c > lastZs.zg &&
        last.c >= prev20High * 0.95;
      const brokeNeck =
        geom.neckline !== null &&
        geom.neckline.y > 0 &&
        prev.c <= geom.neckline.y &&
        last.c > geom.neckline.y &&
        last.c >= prev20High * 0.97;
      const broke20d = prev.c <= prev20High && last.c > prev20High;

      if (brokeZg) {
        zgBreakout = true;
        breakoutKind = 'zg';
      } else if (brokeNeck) {
        zgBreakout = true;
        breakoutKind = 'neckline';
      } else if (broke20d) {
        zgBreakout = true;
        breakoutKind = 'high20';
      }
    }
  }

  // 3. 笔底实损 (pivotStopPx) & 止损宽度 (stopWidthPct)
  let low10 = Infinity;
  for (let k = Math.max(0, lastIdx - 10); k <= lastIdx; k += 1) {
    if (units[k]!.l < low10) low10 = units[k]!.l;
  }

  let pivotStopPx: number | null = null;
  if (activeChanlunBuy && chosenBuy) {
    const rawStop = Math.max(chosenBuy.invalidationPx, chosenBuy.price * 0.995);
    if (rawStop > 0 && rawStop < last.c) {
      pivotStopPx = round2(rawStop);
    }
  }
  if (pivotStopPx === null && firstYinPullback && atr14 !== null && Number.isFinite(low10)) {
    const anchorLow = firstYinSurgeLow !== null ? Math.min(last.l, firstYinSurgeLow) : last.l;
    const rawStop = Math.max(anchorLow * 0.99, low10 * 0.99, last.c - 2.5 * atr14);
    const clamped = Math.min(rawStop, last.c * 0.985);
    if (clamped > 0 && clamped < last.c) pivotStopPx = round2(clamped);
  }
  if (pivotStopPx === null && zgBreakout && atr14 !== null && Number.isFinite(low10)) {
    const rawStop = Math.max(low10 * 0.99, last.c - 2.5 * atr14);
    const clamped = Math.min(rawStop, last.c * 0.985);
    if (clamped > 0 && clamped < last.c) pivotStopPx = round2(clamped);
  }
  if (pivotStopPx === null && lastSureLowPx !== null && lastSureLowPx > 0 && lastSureLowPx < last.c) {
    pivotStopPx = round2(lastSureLowPx * 0.995);
  }
  if (pivotStopPx === null && Number.isFinite(low10) && low10 > 0 && low10 < last.c) {
    pivotStopPx = round2(low10 * 0.99);
  }

  const stopWidthPct =
    pivotStopPx !== null && last.c > 0
      ? round2(((last.c - pivotStopPx) / last.c) * 100)
      : null;

  // 4. 趋势防守位 (trendDefensePx): MA20 / 确认笔底 / ATR 20日峰值回撤 3×ATR
  let peakClose20 = last.c;
  for (let k = Math.max(0, lastIdx - 19); k <= lastIdx; k += 1) {
    if (units[k]!.c > peakClose20) peakClose20 = units[k]!.c;
  }
  const defenseCandidates: number[] = [];
  if (ma20 !== null && ma20 > 0 && ma20 < last.c) {
    defenseCandidates.push(ma20);
  }
  if (lastSureLowPx !== null && lastSureLowPx > 0 && lastSureLowPx < last.c * 0.98) {
    defenseCandidates.push(lastSureLowPx * 0.99);
  }
  if (atr14 !== null && atr14 > 0) {
    const atrDef = peakClose20 - 3.0 * atr14;
    if (atrDef > 0 && atrDef < last.c) {
      defenseCandidates.push(atrDef);
    }
  }
  const trendDefensePx =
    defenseCandidates.length > 0
      ? round2(Math.max(...defenseCandidates))
      : ma20 !== null && ma20 > 0
        ? round2(ma20)
        : null;

  // 5. Verdict & concise institutional summaryTag (zero decorative emojis)
  const sellAge = latestSell ? lastIdx - latestSell.idx : null;
  const recentSellBelowMa20 =
    !limitUpLocked &&
    sellAge !== null &&
    sellAge <= 5 &&
    ma20 !== null &&
    last.c < ma20;
  const twoBelowMa20 =
    !limitUpLocked &&
    ma20 !== null &&
    ma20Prev !== null &&
    last.c < ma20 &&
    prev.c < ma20Prev;
  const stopWidthActionable =
    stopWidthPct === null || (stopWidthPct >= 1.0 && stopWidthPct <= 15.0);

  let graftVerdict: ChanlunGraftVerdict = 'NEUTRAL';
  if (recentSellBelowMa20 || twoBelowMa20) {
    graftVerdict = 'DEFENSE';
  } else if (
    (activeChanlunBuy && stopWidthActionable && !limitUpLocked) ||
    firstYinPullback ||
    zgBreakout
  ) {
    graftVerdict = 'ACTIONABLE';
  } else if (
    limitUpLocked ||
    activeChanlunBuy ||
    (ma20 !== null && last.c >= ma20)
  ) {
    graftVerdict = 'WATCH';
  }

  let summaryTag = '结构观察';
  if (firstYinPullback) {
    summaryTag = '缩量首阴';
  } else if (activeChanlunBuy && latestBuyType) {
    const buyText = formatChanlunBuyLabel(latestBuyType);
    summaryTag = limitUpLocked ? `${buyText}·涨停锁仓` : buyText;
  } else if (zgBreakout) {
    summaryTag =
      breakoutKind === 'zg'
        ? 'ZG突破'
        : breakoutKind === 'neckline'
          ? '颈线突破'
          : '20D放量突破';
  } else if (limitUpLocked) {
    summaryTag = '涨停锁仓';
  } else if (graftVerdict === 'DEFENSE') {
    summaryTag = recentSellBelowMa20 ? '顶背离破MA20' : 'MA20破位防守';
  } else if (ma20 !== null && last.c >= ma20) {
    summaryTag = 'MA20趋势多头';
  }

  return {
    latestBuyType,
    latestBuyDate,
    signalAgeDays,
    pivotStopPx,
    stopWidthPct,
    trendDefensePx,
    limitUpLocked,
    firstYinPullback,
    zgBreakout,
    graftVerdict,
    summaryTag,
    breakoutKind,
    zgLevel,
    zdLevel,
    necklineLevel,
    ma10: ma10 !== null ? round2(ma10) : null,
    ma20: ma20 !== null ? round2(ma20) : null,
    atr14: atr14 !== null ? round2(atr14) : null,
  };
}

/**
 * Evaluate strictly causal grafting snapshots bar-by-bar on prefix `bars[0..t]` for each `t >= startIdx`.
 * Used for zero-lookahead forward testing and prefix-truncation invariance verification.
 */
export function evaluateAShareChanlunGraftSeries(
  bars: readonly ChanlunBarInput[],
  code: string,
  startIdx = 0,
  options: AShareChanlunGraftOptions = {},
): Array<AShareChanlunGraftEvaluation | null> {
  const n = bars.length;
  const out = new Array<AShareChanlunGraftEvaluation | null>(n).fill(null);
  const begin = Math.max(0, Math.floor(startIdx));
  for (let t = begin; t < n; t += 1) {
    out[t] = evaluateAShareChanlunGraft(bars.slice(0, t + 1), code, options);
  }
  return out;
}

/* ============ Full Causal Chart Geometry & Series Export ============ */

export type AShareChanlunChartBar = {
  idx: number;
  tradeDate: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  pctChg: number;
  ma5: number | null;
  ma10: number | null;
  ma20: number | null;
  ma50: number | null;
  ma60: number | null;
  atr14: number | null;
  isLimitUp: boolean;
  isLimitDown: boolean;
  isLimitUpOpen: boolean;
  isLimitDownOpen: boolean;
  isLockedLimitUp: boolean;
  isLockedLimitDown: boolean;
  isExplodedLimitUp: boolean;
  limitPct: number;
  boardTag: AShareBoardTag;
  turnoverRate: number | null;
  amount: number | null;
  rawOpen?: number;
  rawHigh?: number;
  rawLow?: number;
  rawClose?: number;
  preCloseEx?: number;
};

export type ChanlunBiVertex = {
  idx: number;
  date: string;
  price: number;
  dir: 'top' | 'bottom';
  isSure: boolean;
};

export type AShareChanlunZhongshuBox = {
  startIdx: number;
  endIdx: number;
  startDate: string;
  endDate: string;
  zg: number;
  zd: number;
  gg: number;
  dd: number;
  biCount: number;
  isSure: boolean;
  isCombined: boolean;
};

export type AShareChanlunSignalKind =
  | ChanlunBspType
  | 'first_yin_pullback'
  | 'zg_breakout'
  | 'donchian_20d'
  | 'sell_1'
  | 'sell_1p'
  | 'sell_2'
  | 'sell_2s'
  | 'sell_3a'
  | 'sell_3b';

export type AShareChanlunSignal = {
  idx: number;
  pivotIdx: number;
  date: string;
  pivotDate: string;
  kind: AShareChanlunSignalKind;
  side: 'buy' | 'sell';
  label: string;
  price: number;
  closePx: number;
  pivotStopPx: number | null;
  structuralStopPx: number | null;
  trendDefensePx: number | null;
  stopWidthPct: number | null;
};

export type AShareChanlunCausalBarState = {
  idx: number;
  date: string;
  close: number;
  ma5: number | null;
  ma10: number | null;
  ma20: number | null;
  ma50: number | null;
  ma60: number | null;
  atr14: number | null;
  isLimitUp: boolean;
  isLimitDown: boolean;
  isLimitUpOpen: boolean;
  isLimitDownOpen: boolean;
  isLockedLimitUp: boolean;
  isLockedLimitDown: boolean;
  isExplodedLimitUp: boolean;
  turnoverRate: number | null;
  amount: number | null;
  avgAmt20: number | null;
  avgTurn20: number | null;
  turnRatio20: number | null;
  volRatio20: number | null;
  upperShadowRatio: number;
  isBearish: boolean;
  ret1: number;
  ret5: number | null;
  ret10: number | null;
  rs20: number | null;
  rs60: number | null;
  luCount20: number;
  strongGeneCount20: number;
  lastGeneMid: number | null;
  lastGeneDaysAgo: number | null;
  pullbackVolToGene: number | null;
  holdsGeneMid: boolean;
  hiZone: boolean;
  climaxTrap: boolean;
  climaxTrapReason: string | null;
  lastSureLowPx: number | null;
  zgLevel: number | null;
  zdLevel: number | null;
  necklineLevel: number | null;
  trendDefensePx: number | null;
  buySignals: AShareChanlunSignal[];
  sellSignals: AShareChanlunSignal[];
};

export type AShareChanlunSeriesAnalysis = {
  code: string;
  limitPct: number;
  boardTag: AShareBoardTag;
  isST: boolean;
  bars: AShareChanlunChartBar[];
  bis: ChanlunBiVertex[];
  strokes: ChanlunStroke[];
  formingStroke: ChanlunStroke | null;
  zhongshus: AShareChanlunZhongshuBox[];
  tlUp: ChanlunTrendline | null;
  tlDn: ChanlunTrendline | null;
  neckline: ChanlunNeckline | null;
  signals: AShareChanlunSignal[];
  dailyStates: AShareChanlunCausalBarState[];
  latestGraft: AShareChanlunGraftEvaluation;
  stats: {
    rawBars: number;
    mergedBars: number;
    sureStrokes: number;
    zhongshusCount: number;
    buySignalsCount: number;
    sellSignalsCount: number;
    limitUpDays: number;
    limitDownDays: number;
    explodedLimitUpDays: number;
  };
};

function formatSellLabel(type: ChanlunBspType): string {
  switch (type) {
    case '3b':
      return '三卖(3b)';
    case '3a':
      return '三卖(3a)';
    case '2s':
      return '类二卖';
    case '2':
      return '二卖';
    case '1p':
      return '盘背一卖';
    case '1':
    default:
      return '一卖';
  }
}

function buildBiVertices(
  strokes: ChanlunStroke[],
  formingStroke: ChanlunStroke | null,
): ChanlunBiVertex[] {
  const all = formingStroke ? [...strokes, formingStroke] : [...strokes];
  if (all.length === 0) return [];

  const first = all[0]!;
  const vertices: ChanlunBiVertex[] = [
    {
      idx: first.x1,
      date: first.startDate,
      price: round4(first.y1),
      dir: first.dir === 'up' ? 'bottom' : 'top',
      isSure: first.isSure,
    },
  ];

  for (const st of all) {
    vertices.push({
      idx: st.x2,
      date: st.endDate,
      price: round4(st.y2),
      dir: st.dir === 'up' ? 'top' : 'bottom',
      isSure: st.isSure,
    });
  }

  return vertices;
}

/**
 * Strictly causal full-series A-share Chanlun analyzer.
 *
 * Streams K-line inclusion and Old-Bi state forward 1 bar at a time (0..n-1) without
 * ever peeking past bar `t`, guaranteeing bit-exact physical prefix-truncation invariance
 * for every emitted signal, stop level, defense level, and daily state.
 */
export function analyzeAShareChanlunSeries(
  rawBars: readonly ChanlunBarInput[],
  code: string,
  options: { configOverrides?: Partial<ChanlunConfig>; stockName?: string } = {},
): AShareChanlunSeriesAnalysis {
  const limitPct = getAShareLimitPct(code);
  const boardTag = getAShareBoardTag(code);
  const isST = isAShareStName(options.stockName);
  const effLimitPct = isST && limitPct === 10 ? 5 : limitPct;
  const is20cm = limitPct >= 20;
  const cfg: ChanlunConfig = options.configOverrides
    ? { ...DEFAULT_CHANLUN_CONFIG, ...options.configOverrides }
    : DEFAULT_CHANLUN_CONFIG;

  if (!Array.isArray(rawBars) || rawBars.length === 0) {
    return {
      code,
      limitPct,
      boardTag,
      isST,
      bars: [],
      bis: [],
      strokes: [],
      formingStroke: null,
      zhongshus: [],
      tlUp: null,
      tlDn: null,
      neckline: null,
      signals: [],
      dailyStates: [],
      latestGraft: evaluateAShareChanlunGraft([], code),
      stats: {
        rawBars: 0,
        mergedBars: 0,
        sureStrokes: 0,
        zhongshusCount: 0,
        buySignalsCount: 0,
        sellSignalsCount: 0,
        limitUpDays: 0,
        limitDownDays: 0,
        explodedLimitUpDays: 0,
      },
    };
  }

  const units = rawBars.map((b, i) => normalizeBar(b, i));
  const n = units.length;
  computeUnitMacd(units);

  const closes = units.map((u) => u.c);
  const ma5Arr = computeSmaSeries(closes, 5);
  const ma10Arr = computeSmaSeries(closes, 10);
  const ma20Arr = computeSmaSeries(closes, 20);
  const ma50Arr = computeSmaSeries(closes, 50);
  const ma60Arr = computeSmaSeries(closes, 60);
  const atr14Arr = computeAtrSeries(units, 14);

  const bars: AShareChanlunChartBar[] = new Array(n);
  let limitUpDays = 0;
  let limitDownDays = 0;
  let explodedLimitUpDays = 0;

  for (let i = 0; i < n; i += 1) {
    const raw = rawBars[i]!;
    const prevRaw = i > 0 ? rawBars[i - 1]! : null;
    const u = units[i]!;
    const prevC = i > 0 ? units[i - 1]!.c : u.o;

    const turnoverRate =
      typeof raw.turnoverRate === 'number' && Number.isFinite(raw.turnoverRate) && raw.turnoverRate >= 0
        ? round4(raw.turnoverRate)
        : null;
    const amount =
      typeof raw.amount === 'number' && Number.isFinite(raw.amount) && raw.amount >= 0
        ? Math.round(raw.amount)
        : null;

    const rawOpen =
      typeof raw.rawOpen === 'number' && Number.isFinite(raw.rawOpen) && raw.rawOpen > 0
        ? raw.rawOpen
        : undefined;
    const rawHigh =
      typeof raw.rawHigh === 'number' && Number.isFinite(raw.rawHigh) && raw.rawHigh > 0
        ? raw.rawHigh
        : undefined;
    const rawLow =
      typeof raw.rawLow === 'number' && Number.isFinite(raw.rawLow) && raw.rawLow > 0
        ? raw.rawLow
        : undefined;
    const rawClose =
      typeof raw.rawClose === 'number' && Number.isFinite(raw.rawClose) && raw.rawClose > 0
        ? raw.rawClose
        : undefined;
    const preCloseEx =
      typeof raw.preCloseEx === 'number' && Number.isFinite(raw.preCloseEx) && raw.preCloseEx > 0
        ? raw.preCloseEx
        : undefined;
    const prevRawClose =
      prevRaw && typeof prevRaw.rawClose === 'number' && Number.isFinite(prevRaw.rawClose) && prevRaw.rawClose > 0
        ? prevRaw.rawClose
        : undefined;

    const refRawPrev = preCloseEx ?? prevRawClose;
    const hasExactRaw =
      i > 0 &&
      rawOpen !== undefined &&
      rawHigh !== undefined &&
      rawLow !== undefined &&
      rawClose !== undefined &&
      refRawPrev !== undefined &&
      refRawPrev > 0;

    let pctChg = 0;
    let isLimitUp = false;
    let isLimitDown = false;
    let isLimitUpOpen = false;
    let isLimitDownOpen = false;
    let isLockedLimitUp = false;
    let isLockedLimitDown = false;
    let isExplodedLimitUp = false;

    if (hasExactRaw) {
      const preRound = round2(refRawPrev);
      const limitUpPx = round2(preRound * (1 + effLimitPct / 100));
      const limitDownPx = round2(preRound * (1 - effLimitPct / 100));
      pctChg = round2(((rawClose - refRawPrev) / refRawPrev) * 100);
      isLimitUp = rawClose >= limitUpPx - 0.005;
      isLimitDown = rawClose <= limitDownPx + 0.005;
      isLimitUpOpen = rawOpen >= limitUpPx - 0.005;
      isLimitDownOpen = rawOpen <= limitDownPx + 0.005;
      isLockedLimitUp = isLimitUpOpen && rawLow >= limitUpPx - 0.005;
      isLockedLimitDown = isLimitDownOpen && rawHigh <= limitDownPx + 0.005;
      isExplodedLimitUp = rawHigh >= limitUpPx - 0.005 && !isLimitUp;
    } else {
      pctChg = prevC > 0 ? round2(((u.c - prevC) / prevC) * 100) : 0;
      isLimitUp = i > 0 ? isAShareLimitUpClose(u.c, prevC, effLimitPct) : false;
      isLimitDown = i > 0 ? isAShareLimitDownClose(u.c, prevC, effLimitPct) : false;
      isLimitUpOpen = i > 0 ? isAShareLimitUpClose(u.o, prevC, effLimitPct) : false;
      isLimitDownOpen = i > 0 ? isAShareLimitDownClose(u.o, prevC, effLimitPct) : false;
      isLockedLimitUp = isLimitUpOpen && isAShareLimitUpClose(u.l, prevC, effLimitPct);
      isLockedLimitDown = isLimitDownOpen && isAShareLimitDownClose(u.h, prevC, effLimitPct);
      isExplodedLimitUp = i > 0 && isAShareLimitUpClose(u.h, prevC, effLimitPct) && !isLimitUp;
    }

    if (isLimitUp) limitUpDays += 1;
    if (isLimitDown) limitDownDays += 1;
    if (isExplodedLimitUp) explodedLimitUpDays += 1;

    bars[i] = {
      idx: i,
      tradeDate: u.d,
      open: u.o,
      high: u.h,
      low: u.l,
      close: u.c,
      volume: u.v,
      pctChg,
      ma5: ma5Arr[i] != null ? round2(ma5Arr[i]!) : null,
      ma10: ma10Arr[i] != null ? round2(ma10Arr[i]!) : null,
      ma20: ma20Arr[i] != null ? round2(ma20Arr[i]!) : null,
      ma50: ma50Arr[i] != null ? round2(ma50Arr[i]!) : null,
      ma60: ma60Arr[i] != null ? round2(ma60Arr[i]!) : null,
      atr14: atr14Arr[i] != null ? round2(atr14Arr[i]!) : null,
      isLimitUp,
      isLimitDown,
      isLimitUpOpen,
      isLimitDownOpen,
      isLockedLimitUp,
      isLockedLimitDown,
      isExplodedLimitUp,
      limitPct: effLimitPct,
      boardTag,
      turnoverRate,
      amount,
      ...(rawOpen !== undefined ? { rawOpen } : {}),
      ...(rawHigh !== undefined ? { rawHigh } : {}),
      ...(rawLow !== undefined ? { rawLow } : {}),
      ...(rawClose !== undefined ? { rawClose } : {}),
      ...(preCloseEx !== undefined ? { preCloseEx } : {}),
    };
  }

  // Strictly causal rolling microstructure accumulators (Module A/B/D/E)
  const avgAmt20Arr: Array<number | null> = new Array(n).fill(null);
  const avgTurn20Arr: Array<number | null> = new Array(n).fill(null);
  const avgVol20IncArr: number[] = new Array(n).fill(0);
  const avgVol20PrevArr: Array<number | null> = new Array(n).fill(null);
  let sumAmt20 = 0;
  let cntAmt20 = 0;
  let sumTurn20 = 0;
  let cntTurn20 = 0;
  let sumVol20Inc = 0;
  let sumVol20Prev = 0;

  for (let i = 0; i < n; i += 1) {
    const b = bars[i]!;
    if (i >= 20) {
      avgVol20PrevArr[i] = sumVol20Prev / 20;
    } else if (i > 0) {
      avgVol20PrevArr[i] = sumVol20Prev / i;
    }
    sumVol20Prev += b.volume;
    if (i >= 20) {
      sumVol20Prev -= bars[i - 20]!.volume;
    }

    if (b.amount !== null) {
      sumAmt20 += b.amount;
      cntAmt20 += 1;
    }
    if (b.turnoverRate !== null) {
      sumTurn20 += b.turnoverRate;
      cntTurn20 += 1;
    }
    sumVol20Inc += b.volume;
    if (i >= 20) {
      const drop = bars[i - 20]!;
      if (drop.amount !== null) {
        sumAmt20 -= drop.amount;
        cntAmt20 -= 1;
      }
      if (drop.turnoverRate !== null) {
        sumTurn20 -= drop.turnoverRate;
        cntTurn20 -= 1;
      }
      sumVol20Inc -= drop.volume;
    }
    avgAmt20Arr[i] = cntAmt20 > 0 ? Math.round(sumAmt20 / cntAmt20) : null;
    avgTurn20Arr[i] = cntTurn20 > 0 ? round4(sumTurn20 / cntTurn20) : null;
    avgVol20IncArr[i] = sumVol20Inc / Math.min(20, i + 1);
  }

  const klcList: MergedKLine[] = [];
  const biListObj = new BiList(cfg);
  const emittedStructuralKeys = new Set<string>();
  const allSignals: AShareChanlunSignal[] = [];
  const dailyStates: AShareChanlunCausalBarState[] = new Array(n);

  let finalStrokes: ChanlunStroke[] = [];
  let finalFormingStroke: ChanlunStroke | null = null;
  let finalZhongshus: AShareChanlunZhongshuBox[] = [];
  let finalTlUp: ChanlunTrendline | null = null;
  let finalTlDn: ChanlunTrendline | null = null;
  let finalNeckline: ChanlunNeckline | null = null;

  for (let t = 0; t < n; t += 1) {
    const klu = units[t]!;

    // Restore exact pre-virtual state before consuming bar `t`
    biListObj.deleteVirtualBi();

    if (klcList.length === 0) {
      klcList.push(new MergedKLine(klu, 0, DIR_UP));
    } else {
      const lastKlc = klcList[klcList.length - 1]!;
      const dir = lastKlc.tryAdd(klu, { bindKlc: true });
      if (dir !== KLINE_COMBINE) {
        const nextDir = dir === DIR_DOWN ? DIR_DOWN : DIR_UP;
        const nextKlc = new MergedKLine(klu, klcList.length, nextDir);
        lastKlc.next = nextKlc;
        nextKlc.pre = lastKlc;
        klcList.push(nextKlc);
        if (klcList.length >= 3) {
          klcList[klcList.length - 2]!.updateFx(
            klcList[klcList.length - 3]!,
            klcList[klcList.length - 1]!,
          );
        }
        if (klcList.length >= 2) {
          biListObj.updateBiSure(klcList[klcList.length - 2]!);
        }
      }
    }

    if (klcList.length > 0) {
      biListObj.tryAddVirtualBi(klcList[klcList.length - 1]!);
    }

    const allBis = biListObj.list;
    for (let biI = 0; biI < allBis.length; biI += 1) {
      const bi = allBis[biI]!;
      bi.segIdx = null;
      bi.parentSeg = null;
      bi.bsp = null;
    }

    const prefixUnits = units.slice(0, t + 1);
    const shouldEvalStructure = t >= 4 && allBis.length > 0;
    const segList = shouldEvalStructure ? buildSegments(allBis) : [];
    const zsList = shouldEvalStructure ? buildZhongshus(allBis, segList, cfg) : [];
    const markers = shouldEvalStructure
      ? buildBsPoints(allBis, segList, prefixUnits, cfg, zsList)
      : [];

    const strokesAtT: ChanlunStroke[] = [];
    let formingAtT: ChanlunStroke | null = null;
    for (let biI = 0; biI < allBis.length; biI += 1) {
      const bi = allBis[biI]!;
      const sKlu = bi.getBeginKlu();
      const eKlu = bi.getEndKlu();
      const dir: 'up' | 'down' = bi.isUp() ? 'up' : 'down';
      const rec: ChanlunStroke = {
        x1: sKlu.idx,
        y1: dir === 'up' ? prefixUnits[sKlu.idx]!.l : prefixUnits[sKlu.idx]!.h,
        x2: eKlu.idx,
        y2: dir === 'up' ? prefixUnits[eKlu.idx]!.h : prefixUnits[eKlu.idx]!.l,
        startDate: prefixUnits[sKlu.idx]!.d,
        endDate: prefixUnits[eKlu.idx]!.d,
        dir,
        isSure: bi.isSure,
        klcSpan: bi.endKlc.idx - bi.beginKlc.idx + 1,
        biIdx: bi.idx,
      };
      if (bi.isSure) strokesAtT.push(rec);
      else formingAtT = rec;
    }

    if (!formingAtT && strokesAtT.length > 0) {
      const lastSure = strokesAtT[strokesAtT.length - 1]!;
      const tailCount = t - lastSure.x2;
      if (tailCount >= 2) {
        if (lastSure.dir === 'up') {
          let minIdx = -1;
          let minLow = lastSure.y2;
          for (let k = lastSure.x2 + 1; k <= t; k += 1) {
            if (prefixUnits[k]!.l < minLow) {
              minLow = prefixUnits[k]!.l;
              minIdx = k;
            }
          }
          if (minIdx > lastSure.x2) {
            formingAtT = {
              x1: lastSure.x2,
              y1: lastSure.y2,
              x2: minIdx,
              y2: prefixUnits[minIdx]!.l,
              startDate: prefixUnits[lastSure.x2]!.d,
              endDate: prefixUnits[minIdx]!.d,
              dir: 'down',
              isSure: false,
              isLiveTail: true,
            };
          }
        } else {
          let maxIdx = -1;
          let maxHigh = lastSure.y2;
          for (let k = lastSure.x2 + 1; k <= t; k += 1) {
            if (prefixUnits[k]!.h > maxHigh) {
              maxHigh = prefixUnits[k]!.h;
              maxIdx = k;
            }
          }
          if (maxIdx > lastSure.x2) {
            formingAtT = {
              x1: lastSure.x2,
              y1: lastSure.y2,
              x2: maxIdx,
              y2: prefixUnits[maxIdx]!.h,
              startDate: prefixUnits[lastSure.x2]!.d,
              endDate: prefixUnits[maxIdx]!.d,
              dir: 'up',
              isSure: false,
              isLiveTail: true,
            };
          }
        }
      }
    }

    const zhongshusAtT: AShareChanlunZhongshuBox[] = zsList
      .filter((zs) => zs.high > zs.low && zs.end.idx > zs.begin.idx && zs.biList.length >= 3)
      .map((zs) => ({
        startIdx: zs.begin.idx,
        endIdx: zs.end.idx,
        startDate: prefixUnits[zs.begin.idx]?.d ?? '',
        endDate: prefixUnits[zs.end.idx]?.d ?? '',
        zd: round4(zs.low),
        zg: round4(zs.high),
        dd: round4(zs.peakLow),
        gg: round4(zs.peakHigh),
        biCount: zs.biList.length,
        isSure: zs.isSure,
        isCombined: zs.isCombined,
      }));

    const { tlUp, tlDn, neckline } = computeLockedTrendlines(prefixUnits, strokesAtT);

    // Causal defense & support levels at bar `t`
    const ma10 = ma10Arr[t] ?? null;
    const ma20 = ma20Arr[t] ?? null;
    const ma20Prev5 = t >= 5 ? (ma20Arr[t - 5] ?? null) : null;
    const ma50 = ma50Arr[t] ?? null;
    const atr14 = atr14Arr[t] ?? null;
    const barAtT = bars[t]!;
    const prevUnit = t > 0 ? units[t - 1]! : null;

    let lastSureLowPx: number | null = null;
    for (let k = strokesAtT.length - 1; k >= 0; k -= 1) {
      const st = strokesAtT[k]!;
      if (st.dir === 'down' && st.isSure) {
        lastSureLowPx = st.y2;
        break;
      }
    }

    const lastZs = zhongshusAtT.length > 0 ? zhongshusAtT[zhongshusAtT.length - 1]! : null;
    const zgLevel = lastZs && lastZs.zg > 0 ? round2(lastZs.zg) : null;
    const zdLevel = lastZs && lastZs.zd > 0 ? round2(lastZs.zd) : null;
    const necklineLevel = neckline && neckline.y > 0 ? round2(neckline.y) : null;

    let peakClose20 = klu.c;
    for (let k = Math.max(0, t - 19); k <= t; k += 1) {
      if (units[k]!.c > peakClose20) peakClose20 = units[k]!.c;
    }
    const defenseCandidates: number[] = [];
    if (ma20 !== null && ma20 > 0 && ma20 < klu.c) defenseCandidates.push(ma20);
    if (lastSureLowPx !== null && lastSureLowPx > 0 && lastSureLowPx < klu.c * 0.98) {
      defenseCandidates.push(lastSureLowPx * 0.99);
    }
    if (atr14 !== null && atr14 > 0) {
      const atrDef = peakClose20 - 3.0 * atr14;
      if (atrDef > 0 && atrDef < klu.c) defenseCandidates.push(atrDef);
    }
    const trendDefensePx =
      defenseCandidates.length > 0
        ? round2(Math.max(...defenseCandidates))
        : ma20 !== null && ma20 > 0
          ? round2(ma20)
          : null;

    let low10 = Infinity;
    for (let k = Math.max(0, t - 10); k <= t; k += 1) {
      if (units[k]!.l < low10) low10 = units[k]!.l;
    }

    const buySignalsAtT: AShareChanlunSignal[] = [];
    const sellSignalsAtT: AShareChanlunSignal[] = [];

    // 1) Newly confirmed structural Chanlun buy/sell markers at bar `t`
    for (let mi = 0; mi < markers.length; mi += 1) {
      const mk = markers[mi]!;
      if (!mk.isSure) continue;
      const key = `${mk.isBuy ? 'B' : 'S'}:${mk.idx}:${mk.type}`;
      if (emittedStructuralKeys.has(key)) continue;
      emittedStructuralKeys.add(key);

      if (mk.isBuy) {
        if (!mk.intact) continue;
        const pivotStopRaw = Math.max(mk.invalidationPx, mk.price * 0.995);
        const pivotStopPx =
          pivotStopRaw > 0 && pivotStopRaw < klu.c
            ? round2(pivotStopRaw)
            : lastSureLowPx && lastSureLowPx < klu.c
              ? round2(lastSureLowPx * 0.995)
              : null;
        const structuralStopPx =
          mk.invalidationPx > 0 && mk.invalidationPx < klu.c
            ? round2(mk.invalidationPx)
            : pivotStopPx;
        const stopWidthPct =
          pivotStopPx !== null && klu.c > 0
            ? round2(((klu.c - pivotStopPx) / klu.c) * 100)
            : null;
        const sig: AShareChanlunSignal = {
          idx: t,
          pivotIdx: mk.idx,
          date: klu.d,
          pivotDate: mk.date,
          kind: mk.type,
          side: 'buy',
          label: formatChanlunBuyLabel(mk.type),
          price: round2(mk.price),
          closePx: round2(klu.c),
          pivotStopPx,
          structuralStopPx,
          trendDefensePx,
          stopWidthPct,
        };
        buySignalsAtT.push(sig);
        allSignals.push(sig);
      } else {
        const sellKind = `sell_${mk.type}` as AShareChanlunSignalKind;
        const sig: AShareChanlunSignal = {
          idx: t,
          pivotIdx: mk.idx,
          date: klu.d,
          pivotDate: mk.date,
          kind: sellKind,
          side: 'sell',
          label: formatSellLabel(mk.type),
          price: round2(mk.price),
          closePx: round2(klu.c),
          pivotStopPx: null,
          structuralStopPx: null,
          trendDefensePx,
          stopWidthPct: null,
        };
        sellSignalsAtT.push(sig);
        allSignals.push(sig);
      }
    }

    // 2) Causal A-share tactical launch signals at bar `t`:
    //    - 缩量首阴回踩 (first_yin_pullback)
    //    - ZG / 颈线突破 (zg_breakout)
    //    - 20D 放量突破 (donchian_20d)
    if (t >= 20 && prevUnit) {
      let prev20High = -Infinity;
      let sumVol20 = 0;
      for (let k = t - 20; k < t; k += 1) {
        if (units[k]!.h > prev20High) prev20High = units[k]!.h;
        sumVol20 += units[k]!.v;
      }
      const avgVol20 = sumVol20 / 20;

      // 2a. 缩量首阴回踩
      if (ma10 !== null && ma20 !== null && !barAtT.isLimitDown) {
        const surgeMinPct = limitPct * 0.65;
        let hasGene10 = false;
        for (let k = Math.max(1, t - 10); k < t; k += 1) {
          const bk = units[k]!;
          const pk = units[k - 1]!;
          const dayPct = pk.c > 0 ? ((bk.c / pk.c) - 1) * 100 : 0;
          if (
            isAShareLimitUpClose(bk.c, pk.c, limitPct) ||
            (dayPct >= surgeMinPct && (avgVol20 <= 0 || bk.v >= 1.35 * avgVol20))
          ) {
            hasGene10 = true;
            break;
          }
        }
        if (hasGene10) {
          let surgeIdx = -1;
          for (let k = t - 1; k >= Math.max(1, t - 4); k -= 1) {
            const bk = units[k]!;
            const pk = units[k - 1]!;
            const dayPct = pk.c > 0 ? ((bk.c / pk.c) - 1) * 100 : 0;
            if (
              isAShareLimitUpClose(bk.c, pk.c, limitPct) ||
              (dayPct >= surgeMinPct && (avgVol20 <= 0 || bk.v >= 1.35 * avgVol20))
            ) {
              surgeIdx = k;
              break;
            }
          }
          if (surgeIdx >= 0) {
            const surgeBar = units[surgeIdx]!;
            let priorYin = false;
            for (let k = surgeIdx + 1; k < t; k += 1) {
              if (units[k]!.c < units[k]!.o || units[k]!.c < units[k - 1]!.c) {
                priorYin = true;
                break;
              }
            }
            const isYinPullback = klu.c < klu.o || klu.c < prevUnit.c;
            const shrinkingVol =
              surgeBar.v > 0 &&
              prevUnit.v > 0 &&
              klu.v > 0 &&
              klu.v < surgeBar.v * 0.85 &&
              klu.v < prevUnit.v;
            const supportFloor =
              lastSureLowPx !== null && lastSureLowPx < klu.c
                ? Math.min(ma10, lastSureLowPx)
                : ma10;
            const holdsSupport =
              klu.c >= supportFloor &&
              klu.c > ma20 &&
              klu.l >= surgeBar.o * 0.97 &&
              klu.c >= surgeBar.c * 0.92;

            if (!priorYin && isYinPullback && shrinkingVol && holdsSupport) {
              const anchorLow = Math.min(klu.l, surgeBar.l);
              const rawStop =
                atr14 !== null
                  ? Math.max(anchorLow * 0.99, low10 * 0.99, klu.c - 2.5 * atr14)
                  : Math.max(anchorLow * 0.99, low10 * 0.99);
              const clamped = Math.min(rawStop, klu.c * 0.985);
              const pivotStopPx = clamped > 0 && clamped < klu.c ? round2(clamped) : null;
              const stopWidthPct =
                pivotStopPx !== null && klu.c > 0
                  ? round2(((klu.c - pivotStopPx) / klu.c) * 100)
                  : null;
              const sig: AShareChanlunSignal = {
                idx: t,
                pivotIdx: t,
                date: klu.d,
                pivotDate: klu.d,
                kind: 'first_yin_pullback',
                side: 'buy',
                label: '缩量首阴',
                price: round2(klu.l),
                closePx: round2(klu.c),
                pivotStopPx,
                structuralStopPx:
                  lastSureLowPx && lastSureLowPx < klu.c
                    ? round2(lastSureLowPx * 0.995)
                    : pivotStopPx,
                trendDefensePx,
                stopWidthPct,
              };
              buySignalsAtT.push(sig);
              allSignals.push(sig);
            }
          }
        }
      }

      // 2b. ZG / 颈线 / 20D 放量突破
      if (ma20 !== null && ma20Prev5 !== null && prev20High > 0) {
        const ma20Rising = ma20 > ma20Prev5;
        const ma50Ok = ma50 !== null ? klu.c > ma50 : true;
        const bullishCandle = klu.c > klu.o;
        const volConfirm = avgVol20 <= 0 || klu.v >= 1.15 * avgVol20;

        if (klu.c > ma20 && ma20Rising && ma50Ok && bullishCandle && volConfirm) {
          const brokeZg =
            lastZs !== null &&
            lastZs.zg > 0 &&
            prevUnit.c <= lastZs.zg &&
            klu.c > lastZs.zg &&
            klu.c >= prev20High * 0.95;
          const brokeNeck =
            neckline !== null &&
            neckline.y > 0 &&
            prevUnit.c <= neckline.y &&
            klu.c > neckline.y &&
            klu.c >= prev20High * 0.97;
          const broke20d = prevUnit.c <= prev20High && klu.c > prev20High;

          if (brokeZg || brokeNeck || broke20d) {
            const rawStop =
              atr14 !== null
                ? Math.max(low10 * 0.99, klu.c - 2.5 * atr14)
                : low10 * 0.99;
            const clamped = Math.min(rawStop, klu.c * 0.985);
            const pivotStopPx = clamped > 0 && clamped < klu.c ? round2(clamped) : null;
            const structuralStopPx =
              brokeZg && lastZs && lastZs.zd < klu.c
                ? round2(lastZs.zd * 0.995)
                : lastSureLowPx && lastSureLowPx < klu.c
                  ? round2(lastSureLowPx * 0.995)
                  : pivotStopPx;
            const stopWidthPct =
              pivotStopPx !== null && klu.c > 0
                ? round2(((klu.c - pivotStopPx) / klu.c) * 100)
                : null;
            const kind: AShareChanlunSignalKind =
              brokeZg || brokeNeck ? 'zg_breakout' : 'donchian_20d';
            const label = brokeZg ? 'ZG突破' : brokeNeck ? '颈线突破' : '20D放量突破';
            const sig: AShareChanlunSignal = {
              idx: t,
              pivotIdx: t,
              date: klu.d,
              pivotDate: klu.d,
              kind,
              side: 'buy',
              label,
              price: round2(klu.c),
              closePx: round2(klu.c),
              pivotStopPx,
              structuralStopPx,
              trendDefensePx,
              stopWidthPct,
            };
            buySignalsAtT.push(sig);
            allSignals.push(sig);
          }
        }
      }
    }

    // Strictly causal V2 microstructure features at bar `t`
    const ret1 = t > 0 && units[t - 1]!.c > 0 ? round4(klu.c / units[t - 1]!.c - 1) : 0;
    const ret5 = t >= 5 && units[t - 5]!.c > 0 ? round4(klu.c / units[t - 5]!.c - 1) : null;
    const ret10 = t >= 10 && units[t - 10]!.c > 0 ? round4(klu.c / units[t - 10]!.c - 1) : null;
    const rs20 = t >= 20 && units[t - 20]!.c > 0 ? round4(klu.c / units[t - 20]!.c - 1) : null;
    const rs60 = t >= 60 && units[t - 60]!.c > 0 ? round4(klu.c / units[t - 60]!.c - 1) : null;

    const avgAmt20 = avgAmt20Arr[t] ?? null;
    const avgTurn20 = avgTurn20Arr[t] ?? null;
    const avgVol20Prev = avgVol20PrevArr[t] ?? null;
    const volRatio20 =
      avgVol20Prev !== null && avgVol20Prev > 0 && klu.v >= 0
        ? round4(klu.v / avgVol20Prev)
        : null;
    const turnRatio20 =
      barAtT.turnoverRate !== null && avgTurn20 !== null && avgTurn20 > 0
        ? round4(barAtT.turnoverRate / avgTurn20)
        : barAtT.turnoverRate === null && avgVol20IncArr[t]! > 0 && klu.v > 0
          ? round4(klu.v / avgVol20IncArr[t]!)
          : null;
    const rangeAtT = Math.max(klu.h - klu.l, 1e-8);
    const upperShadowRatio = round4((klu.h - Math.max(klu.o, klu.c)) / rangeAtT);
    const isBearish = klu.c < klu.o;

    // 20-day limit-up / strong-surge gene strictly in [t-20..t-1]
    const geneSurgeThresh = effLimitPct * 0.7;
    let luCount20 = 0;
    let strongGeneCount20 = 0;
    let lastGeneIdx = -1;
    for (let k = Math.max(0, t - 20); k < t; k += 1) {
      const bk = bars[k]!;
      if (bk.isLimitUp) {
        luCount20 += 1;
        strongGeneCount20 += 1;
        lastGeneIdx = k;
      } else if (bk.pctChg >= geneSurgeThresh) {
        strongGeneCount20 += 1;
        lastGeneIdx = k;
      }
    }
    let lastGeneMid: number | null = null;
    let lastGeneDaysAgo: number | null = null;
    let pullbackVolToGene: number | null = null;
    if (lastGeneIdx >= 0) {
      const gb = units[lastGeneIdx]!;
      lastGeneMid = round4((gb.o + gb.c) / 2);
      lastGeneDaysAgo = t - lastGeneIdx;
      pullbackVolToGene = gb.v > 0 ? round4(klu.v / gb.v) : null;
    }
    const holdsGeneMid =
      lastGeneMid !== null && lastGeneMid > 0 && klu.c >= lastGeneMid * 0.985;

    // High-zone climax / exploded-board trap guard (entry-only, exempts 1/1p in backtest)
    const hiZone =
      (rs20 !== null && rs20 >= (is20cm ? 0.3 : 0.18)) ||
      (ret10 !== null && ret10 >= (is20cm ? 0.25 : 0.15));
    const climaxTurnTrap =
      turnRatio20 !== null &&
      turnRatio20 >= 2.5 &&
      (isBearish || upperShadowRatio >= 0.4);
    const climaxTrap = hiZone && (barAtT.isExplodedLimitUp || climaxTurnTrap);
    const climaxTrapReason = !climaxTrap
      ? null
      : barAtT.isExplodedLimitUp
        ? '高位炸板派发陷阱'
        : isBearish
          ? '高位放量阴线派发'
          : '高位放量长上影滞涨';

    dailyStates[t] = {
      idx: t,
      date: klu.d,
      close: round2(klu.c),
      ma5: barAtT.ma5,
      ma10: barAtT.ma10,
      ma20: barAtT.ma20,
      ma50: barAtT.ma50,
      ma60: barAtT.ma60,
      atr14: barAtT.atr14,
      isLimitUp: barAtT.isLimitUp,
      isLimitDown: barAtT.isLimitDown,
      isLimitUpOpen: barAtT.isLimitUpOpen,
      isLimitDownOpen: barAtT.isLimitDownOpen,
      isLockedLimitUp: barAtT.isLockedLimitUp,
      isLockedLimitDown: barAtT.isLockedLimitDown,
      isExplodedLimitUp: barAtT.isExplodedLimitUp,
      turnoverRate: barAtT.turnoverRate,
      amount: barAtT.amount,
      avgAmt20,
      avgTurn20,
      turnRatio20,
      volRatio20,
      upperShadowRatio,
      isBearish,
      ret1,
      ret5,
      ret10,
      rs20,
      rs60,
      luCount20,
      strongGeneCount20,
      lastGeneMid,
      lastGeneDaysAgo,
      pullbackVolToGene,
      holdsGeneMid,
      hiZone,
      climaxTrap,
      climaxTrapReason,
      lastSureLowPx: lastSureLowPx !== null ? round2(lastSureLowPx) : null,
      zgLevel,
      zdLevel,
      necklineLevel,
      trendDefensePx,
      buySignals: buySignalsAtT,
      sellSignals: sellSignalsAtT,
    };

    if (t === n - 1) {
      finalStrokes = strokesAtT;
      finalFormingStroke = formingAtT;
      finalZhongshus = zhongshusAtT;
      finalTlUp = tlUp;
      finalTlDn = tlDn;
      finalNeckline = neckline;
    }
  }

  const latestGraft = evaluateAShareChanlunGraft(rawBars, code, {
    causalWindow: Math.max(750, n),
    configOverrides: options.configOverrides,
  });

  const buySignalsCount = allSignals.filter((s) => s.side === 'buy').length;
  const sellSignalsCount = allSignals.length - buySignalsCount;

  return {
    code,
    limitPct,
    boardTag,
    isST,
    bars,
    bis: buildBiVertices(finalStrokes, finalFormingStroke),
    strokes: finalStrokes,
    formingStroke: finalFormingStroke,
    zhongshus: finalZhongshus,
    tlUp: finalTlUp,
    tlDn: finalTlDn,
    neckline: finalNeckline,
    signals: allSignals,
    dailyStates,
    latestGraft,
    stats: {
      rawBars: n,
      mergedBars: klcList.length,
      sureStrokes: finalStrokes.length,
      zhongshusCount: finalZhongshus.length,
      buySignalsCount,
      sellSignalsCount,
      limitUpDays,
      limitDownDays,
      explodedLimitUpDays,
    },
  };
}
