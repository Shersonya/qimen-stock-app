import type { AShareChanlunGraftEvaluation } from '@/lib/chanlun/engine';
import type {
  AuctionActionLabel,
  AuctionGradeItem,
  AuctionGradeKey,
  BacktestBucketRow,
  BacktestExitRow,
  BacktestIcRow,
  Bv2PhaseKey,
  Bv2Sentiment,
  ChanlunGraftTag,
  DailyFeatureMetrics,
  DragonHeadV2Policy,
  DragonTierKey,
  DragonTierLabel,
  FinalDragonItem,
  IntradayActionLabel,
  IntradayTrackItem,
  LimitPoolEntry,
  MarketBreadthRegime,
  MarketBreadthThrottle,
  MarketIndexQuote,
  PolicyAuditResult,
  Prob6Result,
  RawMarketQuote,
  SecPartsBreakdown,
  SectorRankItem,
  SignalPoolStock,
  StageInfo,
  StrictGateCheck,
  ZtKind,
} from '@/lib/contracts/dragon-head-v2';
import { getTdxSectorByCode } from '@/lib/dragon-head-v2/sector-map';
import { getSupportedMarketFromStockCode } from '@/lib/markets';
import type { StockHistoryPoint } from '@/lib/services/stock-history';

export const CORE_VERSION = '2.0.0-v1.3-p4';
export const POLICY_VER = 'v1.3-p3';
export const POLICY_HASH_LOCK = '91a9498c';

export const POLICY: DragonHeadV2Policy = {
  gene: { floor: 45, topRatio: 0.2 },
  auc: {
    wT: 0.4,
    wP: 0.3,
    wR: 0.3,
    wPct: 0.5,
    wRank: 0.3,
    wMV: 0.2,
    gapPeak: 0.02,
    gapHigh: 0.04,
    gapPenalty: 0.6,
    dragon: 0.65,
    watch: 0.45,
    catchBoard: 0.5,
  },
  intra: {
    wR: 0.35,
    wG: 0.25,
    wP: 0.4,
    gate: 0.4,
    bonusDouble: 0.05,
    bonusSecond: 0.1,
  },
  held: { main: 6, trend: 10 },
  tier: { lbA: 2.6, lbB: 1.75 },
  pos: { high: 0.85 },
  score: {
    bhMax: 12,
    bhStep: 2.4,
    bhFloor: 4.8,
    bhTech: 5,
    bhZB: 2,
    bhDB: 1.5,
    bhOther: 1,
    bhNeutral: 6,
    secRawMax: 25,
    secMax: 10,
    secNeutral: 5,
    gDragon: 35,
    gWatch: 33,
    gNone: 22,
    gOut: 0,
    stg: [0, 6, 10, 14, 18, 20],
    stgNeutral: 10,
    tIn: 2.5,
    tOut: 2,
    full: 79.5,
  },
  cap: { maxOne: 0.2, maxSec: 0.4, defaultTotal: 0.4, capWan: 50 },
  mkt: {
    temp: { zt: 0.3, mx: 0.22, lb: 0.18, prem: 0.3 },
    zbPenalty: 40,
    ztFull: 80,
    mxFull: 7,
    lbFull: 12,
    ebbZb: 0.4,
    ebbZt: 45,
    bingZt: 30,
    bingPromo: 0.18,
    climaxZt: 100,
    climaxMx: 5,
    climaxZb: 0.28,
    fermZt: 50,
    fermZb: 0.32,
    fermMx: 4,
    fermLb: 12,
  },
};

export const PHASE_DEF: ReadonlyArray<{
  k: Bv2PhaseKey;
  cn: string;
  pos: number;
  range: string;
  desc: string;
}> = [
  {
    k: 'bing',
    cn: '冰点',
    pos: 0.1,
    range: '0–2 成',
    desc: '涨停萎缩、晋级率低：只做观察，不抢反弹',
  },
  {
    k: 'repair',
    cn: '修复',
    pos: 0.4,
    range: '3–5 成',
    desc: '涨停回升、炸板率收敛：可以试仓，优先低位板',
  },
  {
    k: 'ferm',
    cn: '发酵',
    pos: 0.7,
    range: '6–8 成',
    desc: '主线明确、连板梯队完整：正常仓位做主线龙头',
  },
  {
    k: 'climax',
    cn: '高潮',
    pos: 0.4,
    range: '3–5 成',
    desc: '涨停爆量、溢价极高：只减不加，防兑现',
  },
  {
    k: 'ebb',
    cn: '退潮',
    pos: 0.1,
    range: '0–2 成',
    desc: '炸板率飙升、高位断板：空仓或只留最强一只',
  },
];

export const P_SCORE: readonly number[] = [1.0, 0.8, 0.6, 0.4, 0.2, 0.0];

export const ZONE6_LABELS: readonly string[] = [
  '0区·MA20下方',
  '1区·MA20~MA60',
  '2区·站稳MA60',
  '3区·短均多头',
  '4区·双强加速',
  '5区·双强破60高',
];

const PROB6_MODEL = {
  mu: [0.0553, 1.2738, 0.6464, 0.1391, 0.6494] as const,
  sd: [0.3375, 0.8706, 0.2257, 0.1629, 0.4772] as const,
  M: {
    has1: { w: [0.2468, 0.1828, 0.0249, 0.3338, 0.6638] as const, b: -2.6752 },
    has2: { w: [0.2143, 0.1523, 0.1304, 0.1754, 0.4608] as const, b: -4.327 },
    has3: { w: [0.1997, 0.0786, 0.0853, 0.0706, 0.2036] as const, b: -4.9217 },
  },
};

const KANGDIE_BOUNDS = {
  ret20: [-4.4, 43.4] as const,
  pos60: [0.165, 0.988] as const,
  range60: [9.3, 51.1] as const,
};

export const IC_BOARD: readonly BacktestIcRow[] = [
  {
    label: '板高',
    field: 'lianban',
    pooledIc: -0.0603,
    dailyIc: -0.037,
    tStat: -6.59,
    days: 1445,
    quantiles: [-0.383, -0.434, -0.432, -0.32, -1.28],
    usage: '龙头分·板高 12→4.8',
    verdict: '已重排：4板触底4.8，5板+不再扣',
  },
  {
    label: '60日位置',
    field: 'pos60',
    pooledIc: -0.0848,
    dailyIc: -0.0364,
    tStat: -6.32,
    days: 1393,
    quantiles: [0.148, -0.471, -0.662, -1.094, -0.776],
    usage: '仅 ≥0.85 标红（位置安全垫）',
    verdict: '负向显著，由严门槛间接使用，不单独入分',
  },
  {
    label: '相对强度分位',
    field: 'rs_pct',
    pooledIc: -0.0576,
    dailyIc: -0.0341,
    tStat: -5.82,
    days: 1432,
    quantiles: [-0.115, -0.5, -0.757, -0.704, -0.837],
    usage: '未入分',
    verdict: '与 rs20 高度共线，暂不重复计权',
  },
  {
    label: '20日相对强度',
    field: 'rs20',
    pooledIc: -0.081,
    dailyIc: -0.034,
    tStat: -5.81,
    days: 1432,
    quantiles: [0.158, -0.483, -0.753, -0.757, -1.08],
    usage: '未入分',
    verdict: '同上，暂不新增权重',
  },
  {
    label: '20日均线斜率',
    field: 'ma20_slope',
    pooledIc: -0.0686,
    dailyIc: -0.026,
    tStat: -4.49,
    days: 1428,
    quantiles: [0.088, -0.442, -0.751, -0.836, -0.923],
    usage: '阶段判定内部使用',
    verdict: '保留在阶段判定内，不单独入分',
  },
  {
    label: '二现',
    field: 'erxian',
    pooledIc: -0.0532,
    dailyIc: -0.0256,
    tStat: -4.72,
    days: 1407,
    quantiles: [-0.395, -0.592, -0.353, -0.369, -1.138],
    usage: '徽章（仅展示）',
    verdict: '方向为负，仅展示不加分',
  },
  {
    label: '双爆区',
    field: 'double_boom',
    pooledIc: -0.0473,
    dailyIc: -0.0159,
    tStat: -3.17,
    days: 1432,
    quantiles: [-0.44, -0.531, -0.393, -0.677, -0.807],
    usage: '④ Q 的 +0.05 小加成',
    verdict: '保持：④ 内权重极小',
  },
  {
    label: '20日量比',
    field: 'vr20',
    pooledIc: -0.0291,
    dailyIc: 0.015,
    tStat: 2.92,
    days: 1433,
    quantiles: [-0.693, -0.346, -0.426, -0.654, -0.814],
    usage: '仅严门槛展示（≥1.8）',
    verdict: '按日正但 pooled 负，方向不稳，不单独入分',
  },
  {
    label: '当日涨幅',
    field: 'pct',
    pooledIc: -0.0201,
    dailyIc: -0.0042,
    tStat: -0.89,
    days: 1452,
    quantiles: [-0.627, -0.511, -0.435, -0.674, -0.601],
    usage: '③ R 驼峰涨幅分（wPct=0.50）',
    verdict: '已重排：0~2%满分、4%归零、>4%负分且封顶待定',
  },
  {
    label: '主板',
    field: 'is_main',
    pooledIc: 0.0273,
    dailyIc: 0.0009,
    tStat: 0.15,
    days: 1288,
    quantiles: [-0.558, -0.584, -0.668, -0.532, -0.506],
    usage: '未入分',
    verdict: '无信息量（t=0.15），不给主板偏好加分',
  },
];

export const IC_BUCKET: readonly BacktestBucketRow[] = [
  { label: '1 板', samples: 56130, avgReturnPct: -0.392, scoreText: '12.0', note: '样本占八成，期望最好的一档' },
  { label: '2 板', samples: 8554, avgReturnPct: -1.277, scoreText: '9.6', note: '随板高递减，方向与 IC 一致' },
  { label: '3 板', samples: 2661, avgReturnPct: -1.439, scoreText: '7.2', note: '随板高递减，方向与 IC 一致' },
  { label: '4 板', samples: 1203, avgReturnPct: -1.541, scoreText: '4.8', note: '最差一档（−1.54%）：曲线拐点' },
  { label: '5 板+', samples: 1411, avgReturnPct: -0.892, scoreText: '4.8（触底）', note: '反而优于 4 板，在此触底不再扣' },
];

export const EXIT_BOARD: readonly BacktestExitRow[] = [
  { rule: '裸持 T+1→T+1（隔日）', samples: 69186, avgReturnPct: -0.568, winRatePct: 42.6, note: '基准：隔日卖出为负期望' },
  { rule: '裸持 T+1→T+2', samples: 69186, avgReturnPct: -0.939, winRatePct: null, note: '多持一天继续恶化' },
  { rule: '裸持 T+1→T+3', samples: 69186, avgReturnPct: -1.086, winRatePct: null, note: '逐日恶化' },
  { rule: '裸持 T+1→T+6（固定 6 日）', samples: 69186, avgReturnPct: -1.041, winRatePct: 37.9, note: '机械计时，无破位判断' },
  { rule: '裸持 T+1→T+9', samples: 69186, avgReturnPct: -1.903, winRatePct: 37.0, note: '持满 9 日表现最差' },
  { rule: '破 −5% 次日开盘卖（默认 T+2）', samples: 69186, avgReturnPct: -2.682, winRatePct: 30.1, note: '纪律反噬：把正常波动卖在坑里' },
  {
    rule: '破 −5% 或收盘破 MA5（≤10 日）',
    samples: 69186,
    avgReturnPct: -0.07,
    winRatePct: 32.1,
    note: '唯一近打平且右偏：靠趋势骑乘吃大赢家',
    recommended: true,
  },
];

export const BACKTEST_REFERENCE = {
  sampleWindow: '2020-01 ~ 2025-12（T+1 开盘买、双边 0.2% 费、剔除一字板不可成交）',
  sampleCount: 69959,
  tradingDays: 1445,
  icBoard: [...IC_BOARD],
  boardBuckets: [...IC_BUCKET],
  exitBoard: [...EXIT_BOARD],
};

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function round3(v: number): number {
  return Math.round(v * 1000) / 1000;
}

/* ============ 0. 参数指纹与结构自检 ============ */

function collectPolicyLeaves(
  obj: Record<string, unknown>,
  prefix: string,
  out: Array<{ p: string; v: unknown }>,
): Array<{ p: string; v: unknown }> {
  for (const key of Object.keys(obj)) {
    const value = obj[key];
    const path = prefix ? `${prefix}.${key}` : key;
    if (Array.isArray(value)) {
      out.push({ p: path, v: value });
    } else if (value && typeof value === 'object') {
      collectPolicyLeaves(value as Record<string, unknown>, path, out);
    } else {
      out.push({ p: path, v: value });
    }
  }
  return out;
}

export function policyHash(policy: DragonHeadV2Policy = POLICY): string {
  const leaves = collectPolicyLeaves(policy as unknown as Record<string, unknown>, '', []);
  const serialized = leaves
    .map((item) => `${item.p}=${Array.isArray(item.v) ? item.v.join('/') : String(item.v)}`)
    .join('|');
  let h = 0;
  for (let i = 0; i < serialized.length; i += 1) {
    h = (h * 31 + serialized.charCodeAt(i)) >>> 0;
  }
  return `0000000${h.toString(16)}`.slice(-8);
}

export function auditPolicy(
  policy: DragonHeadV2Policy = POLICY,
  hashLock: string = POLICY_HASH_LOCK,
): PolicyAuditResult {
  const hash = policyHash(policy);
  const result: PolicyAuditResult = {
    version: CORE_VERSION,
    policyVer: `${POLICY_VER}·${hash}`,
    policyHash: hash,
    hashLock,
    hashDrift: false,
    ok: true,
    passCount: 0,
    policyCount: 0,
    notes: [],
  };

  const fail = (message: string) => {
    result.ok = false;
    result.notes.push(message);
  };
  const pass = () => {
    result.passCount += 1;
  };

  const leaves = collectPolicyLeaves(policy as unknown as Record<string, unknown>, '', []);
  result.policyCount = leaves.length;
  const leafMap: Record<string, unknown> = {};
  let finiteCount = 0;

  for (const leaf of leaves) {
    leafMap[leaf.p] = leaf.v;
    const values = Array.isArray(leaf.v) ? leaf.v : [leaf.v];
    if (values.every((n) => typeof n === 'number' && Number.isFinite(n))) {
      finiteCount += 1;
    } else {
      fail(`参数 ${leaf.p} 不是有穷数：${String(leaf.v)}`);
    }
  }
  if (finiteCount === leaves.length) pass();

  if (!hashLock) {
    result.notes.push(`参数指纹未登记：本次 = ${hash}`);
  } else if (hashLock === hash) {
    pass();
  } else {
    result.hashDrift = true;
    fail(`参数指纹与登记值不一致：登记 ${hashLock} → 当前 ${hash}`);
  }

  const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;
  const expectEq = (name: string, a: number, b: number) => {
    if (near(a, b)) pass();
    else fail(`${name} 不成立：${a} ≠ ${b}`);
  };

  expectEq('M 权重和=1', policy.auc.wT + policy.auc.wP + policy.auc.wR, 1);
  expectEq('R 权重和=1', policy.auc.wPct + policy.auc.wRank + policy.auc.wMV, 1);
  expectEq('Q 权重和=1', policy.intra.wR + policy.intra.wG + policy.intra.wP, 1);
  expectEq(
    '温度权重和=1',
    policy.mkt.temp.zt + policy.mkt.temp.mx + policy.mkt.temp.lb + policy.mkt.temp.prem,
    1,
  );
  expectEq(
    '龙头分满分',
    policy.score.bhMax +
      policy.score.secMax +
      policy.score.gDragon +
      Math.max(...policy.score.stg) +
      policy.score.tIn,
    policy.score.full,
  );

  if (policy.auc.watch < policy.auc.dragon) pass();
  else fail('竞价门槛顺序反了：watch 必须 < dragon');

  if (policy.auc.gapPeak >= 0 && policy.auc.gapPeak < policy.auc.gapHigh) pass();
  else fail('auc.gapPeak 必须满足 0 ≤ gapPeak < gapHigh');

  if (policy.auc.gapPenalty > 0 && policy.auc.gapPenalty <= 1) pass();
  else fail('auc.gapPenalty 必须落在 (0,1]');

  if (policy.tier.lbB < policy.tier.lbA) pass();
  else fail('档位门槛顺序反了：lbB 必须 < lbA');

  if (policy.held.main < policy.held.trend) pass();
  else fail('持有轨反了：追龙轨必须 < 骑乘轨');

  if (policy.pos.high > 0 && policy.pos.high < 1) pass();
  else fail('pos.high 必须落在 (0,1)');

  if (policy.score.bhFloor > 0 && policy.score.bhFloor <= policy.score.bhMax) pass();
  else fail('score.bhFloor 必须落在 (0, bhMax]');

  if (policy.score.gOut < policy.score.gWatch && policy.score.gWatch < policy.score.gDragon) {
    pass();
  } else {
    fail('③判定分顺序反了：必然 淘汰 < 待定 < 真龙');
  }

  return result;
}

/* ============ 1. 交易资格与涨跌幅 ============ */

export function excludeReason(code: string, name?: string): string {
  const c = String(code || '').trim();
  const n = String(name || '').toUpperCase();
  if (!c) return '';
  if (c.startsWith('920') || c[0] === '8' || c[0] === '4') return 'bj';
  if (n.includes('退')) return 'delisting';
  if (n.includes('ST')) return 'st';
  return '';
}

export function isMainBd(code: string): boolean {
  const c = String(code || '').trim();
  return (c[0] === '6' && !c.startsWith('68')) || (c[0] === '0' && !c.startsWith('30'));
}

export function rateOf(code: string): number {
  const c = String(code || '').trim();
  if (c.startsWith('920') || c[0] === '8' || c[0] === '4') return 30;
  if (c.startsWith('68') || c.startsWith('30')) return 20;
  return 10;
}

export function ztPrice(prevClose: number, code: string): number {
  const r = rateOf(code);
  return Math.round(prevClose * (100 + r)) / 100;
}

export function dtPrice(prevClose: number, code: string): number {
  const r = rateOf(code);
  return Math.round(prevClose * (100 - r)) / 100;
}

export function tierLabelOf(tier: DragonTierKey): DragonTierLabel {
  if (tier === '种子') return '妖者恒妖';
  if (tier === '强') return '强者恒强';
  return '龙头启动';
}

export function tierFromPLb(pLb: number): DragonTierKey {
  if (pLb >= POLICY.tier.lbA) return '种子';
  if (pLb >= POLICY.tier.lbB) return '强';
  return '启动';
}

export function gradeLabelOf(grade: AuctionGradeKey): string {
  switch (grade) {
    case 'dragon':
      return '真龙';
    case 'watch':
      return '待定';
    case 'out':
      return '淘汰';
    default:
      return '未评';
  }
}

/* ============ 2. 涨停池净化、板块聚合与 Bv2 情绪温度 ============ */

export type PurgedMarketPools = {
  date: string;
  prevDate: string;
  ztN: number;
  zbN: number;
  dtN: number;
  lbN: number;
  maxLb: number;
  promo: number | null;
  pool: Record<string, LimitPoolEntry>;
  zbBy: Record<string, LimitPoolEntry>;
  dtBy: Record<string, LimitPoolEntry>;
  prev: Record<string, LimitPoolEntry>;
  sec: Record<string, SectorRankItem>;
  rank: SectorRankItem[];
};

export function aggSec(
  pool: Record<string, LimitPoolEntry>,
  zbBy: Record<string, LimitPoolEntry>,
): { sec: Record<string, SectorRankItem>; rank: SectorRankItem[] } {
  const sec: Record<string, SectorRankItem> = {};
  const touch = (name: string, kind: 'zt' | 'zb', o: LimitPoolEntry) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    let s = sec[trimmed];
    if (!s) {
      s = sec[trimmed] = {
        name: trimmed,
        zt: 0,
        zb: 0,
        maxLb: 0,
        fund: 0,
        seal: 0,
        rank: 0,
        codes: [],
      };
    }
    if (kind === 'zt') {
      s.zt += 1;
      s.fund += o.fund || 0;
      s.maxLb = Math.max(s.maxLb, o.lbc || 1);
      s.codes.push({
        code: o.code,
        lbc: o.lbc || 1,
        fbt: o.fbt || 0,
        fund: o.fund || 0,
      });
    } else {
      s.zb += 1;
    }
  };

  for (const code of Object.keys(pool)) {
    touch(pool[code]!.hybk, 'zt', pool[code]!);
  }
  for (const code of Object.keys(zbBy)) {
    touch(zbBy[code]!.hybk, 'zb', zbBy[code]!);
  }

  const rank = Object.values(sec).sort(
    (a, b) => b.zt - a.zt || b.maxLb - a.maxLb || b.fund - a.fund,
  );
  rank.forEach((s, index) => {
    s.rank = index + 1;
    s.seal = s.zt + s.zb > 0 ? s.zt / (s.zt + s.zb) : 0;
    s.codes.sort((a, b) => b.lbc - a.lbc || a.fbt - b.fbt);
  });

  return { sec, rank };
}

export function purgeMarketPools(input: {
  date: string;
  prevDate: string;
  pool: Record<string, LimitPoolEntry>;
  zbBy: Record<string, LimitPoolEntry>;
  dtBy: Record<string, LimitPoolEntry>;
  prev: Record<string, LimitPoolEntry>;
}): PurgedMarketPools {
  const pool: Record<string, LimitPoolEntry> = {};
  const zbBy: Record<string, LimitPoolEntry> = {};
  const dtBy: Record<string, LimitPoolEntry> = {};
  const prev: Record<string, LimitPoolEntry> = {};

  for (const [code, item] of Object.entries(input.pool)) {
    if (!excludeReason(code, item.name)) pool[code] = item;
  }
  for (const [code, item] of Object.entries(input.zbBy)) {
    if (!excludeReason(code, item.name)) zbBy[code] = item;
  }
  for (const [code, item] of Object.entries(input.dtBy)) {
    if (!excludeReason(code, item.name)) dtBy[code] = item;
  }
  for (const [code, item] of Object.entries(input.prev)) {
    const refName = item.name || pool[code]?.name || zbBy[code]?.name || '';
    if (!excludeReason(code, refName)) prev[code] = item;
  }

  const codes = Object.keys(pool);
  const lbN = codes.filter((c) => (pool[c]!.lbc || 1) >= 2).length;
  const maxLb = codes.reduce((acc, c) => Math.max(acc, pool[c]!.lbc || 1), 0);
  const firstPrev = Object.keys(prev).filter((c) => prev[c]!.lbc === 1);
  const promo =
    firstPrev.length > 0
      ? firstPrev.filter((c) => Boolean(pool[c] && pool[c]!.lbc >= 2)).length / firstPrev.length
      : null;

  const { sec, rank } = aggSec(pool, zbBy);

  return {
    date: input.date,
    prevDate: input.prevDate,
    ztN: codes.length,
    zbN: Object.keys(zbBy).length,
    dtN: Object.keys(dtBy).length,
    lbN,
    maxLb,
    promo,
    pool,
    zbBy,
    dtBy,
    prev,
    sec,
    rank,
  };
}

/**
 * 昨日涨停股今日竞价溢价（按 10cm 等效归一，与 V1 premOf 一致）
 */
export function calcYesterdayLimitUpPremium(
  prevPool: Record<string, LimitPoolEntry>,
  todayPool: Record<string, LimitPoolEntry>,
  quotesByCode: Record<string, RawMarketQuote>,
): { prem: number | null; sampleN: number } {
  const sourcePool = Object.keys(prevPool).length > 0 ? prevPool : todayPool;
  const codes = Object.keys(sourcePool);
  if (codes.length === 0) return { prem: null, sampleN: 0 };

  let sum = 0;
  let count = 0;
  for (const code of codes) {
    const q = quotesByCode[code];
    if (!q || !(q.open > 0) || !(q.prevClose > 0)) continue;
    const lim = rateOf(code);
    const openGapPct = (q.open / q.prevClose - 1) * 100;
    sum += (openGapPct / lim) * 10;
    count += 1;
  }

  return {
    prem: count > 0 ? round2(sum / count) : null,
    sampleN: count,
  };
}

/**
 * 全局 Bv2 情绪温度（0–100）与五阶段周期
 * 温度 = 30%×涨停广度(80家满) + 22%×空间高度(7板满) + 18%×连板梯队(12家满) + 30%×昨涨停溢价(-6%→0,+10%→100) − 40×炸板率
 * 五阶段优先级：退潮 → 冰点 → 高潮 → 发酵 → 修复
 */
export function calcBv2Sentiment(params: {
  date: string;
  prevDate: string;
  source: Bv2Sentiment['source'];
  sourceLabel: string;
  ztN: number;
  zbN: number;
  dtN: number;
  lbN: number;
  maxLb: number;
  promo: number | null;
  prem: number | null;
  premSampleN: number;
  secRank: SectorRankItem[];
}): Bv2Sentiment {
  const MP = POLICY.mkt;
  const zt = params.ztN || 0;
  const zb = params.zbN || 0;
  const dt = params.dtN || 0;
  const lb = params.lbN || 0;
  const mx = params.maxLb || 0;
  const promo = params.promo;
  const zbRate = zt + zb > 0 ? zb / (zt + zb) : 0;

  const b1 = Math.max(0, Math.min(100, (zt / MP.ztFull) * 100));
  const b2 = Math.max(0, Math.min(100, (mx / MP.mxFull) * 100));
  const b3 = Math.max(0, Math.min(100, (lb / MP.lbFull) * 100));
  const b4 =
    params.prem == null ? 50 : Math.max(0, Math.min(100, ((params.prem + 6) / 16) * 100));

  const rawTemp =
    MP.temp.zt * b1 +
    MP.temp.mx * b2 +
    MP.temp.lb * b3 +
    MP.temp.prem * b4 -
    zbRate * MP.zbPenalty;
  const temp = Math.round(Math.max(0, Math.min(100, rawTemp)));

  let phase: Bv2PhaseKey;
  if (zbRate >= MP.ebbZb && zt < MP.ebbZt) phase = 'ebb';
  else if (zt < MP.bingZt && (promo == null || promo < MP.bingPromo)) phase = 'bing';
  else if (zt >= MP.climaxZt && mx >= MP.climaxMx && zbRate <= MP.climaxZb) phase = 'climax';
  else if (zt >= MP.fermZt && zbRate <= MP.fermZb && (mx >= MP.fermMx || lb >= MP.fermLb)) {
    phase = 'ferm';
  } else {
    phase = 'repair';
  }

  const def = PHASE_DEF.find((item) => item.k === phase) ?? PHASE_DEF[1]!;

  return {
    date: params.date,
    prevDate: params.prevDate,
    source: params.source,
    sourceLabel: params.sourceLabel,
    ztN: zt,
    zbN: zb,
    dtN: dt,
    lbN: lb,
    maxLb: mx,
    promo: promo == null ? null : round3(promo),
    zbRate: round3(zbRate),
    prem: params.prem == null ? null : round2(params.prem),
    premSampleN: params.premSampleN,
    temp,
    phase,
    phaseCn: def.cn,
    phaseRange: def.range,
    phaseDesc: def.desc,
    adviceMaxPos: def.pos,
    components: {
      ztBreadthScore: round2(MP.temp.zt * b1),
      spaceHeightScore: round2(MP.temp.mx * b2),
      ladderScore: round2(MP.temp.lb * b3),
      premiumScore: round2(MP.temp.prem * b4),
      zbPenaltyScore: round2(zbRate * MP.zbPenalty),
    },
    secRank: params.secRank,
  };
}

export const QIMEN_OBSERVATIONAL_POLICY_NOTE =
  '真奇门转盘拆补仅保留观象文化与结构辅助视角，不作资金硬拦截总闸';

export type MarketBreadthThrottleInput = {
  csi300Bars?: ReadonlyArray<{ close: number }>;
  csi1000Bars?: ReadonlyArray<{ close: number }>;
  chinextBars?: ReadonlyArray<{ close: number }>;
  csi300AboveMa20?: boolean | null;
  csi300AboveMa50?: boolean | null;
  csi300Ma20Rising?: boolean | null;
  csi1000AboveMa20?: boolean | null;
  chinextAboveMa20?: boolean | null;
  ma20BreadthPct?: number | null;
  marketQuotes?: ReadonlyArray<Pick<RawMarketQuote, 'pct' | 'amt' | 'price'>>;
  dailyFeatures?: Record<string, Pick<DailyFeatureMetrics, 's20'>>;
  indices?: MarketIndexQuote[];
  sentiment?: Pick<Bv2Sentiment, 'phase' | 'temp' | 'zbRate' | 'ztN'>;
};

function evalIndexSmaTrend(bars?: ReadonlyArray<{ close: number }>): {
  above20: boolean;
  above50: boolean;
  ma20Rising: boolean;
} | null {
  if (!Array.isArray(bars) || bars.length < 20) return null;
  const closes = bars.map((b) => b.close).filter((v) => Number.isFinite(v) && v > 0);
  if (closes.length < 20) return null;
  const lastIdx = closes.length - 1;
  const close = closes[lastIdx]!;

  const meanAt = (endIdx: number, period: number): number | null => {
    if (endIdx < period - 1) return null;
    let sum = 0;
    for (let i = endIdx - period + 1; i <= endIdx; i += 1) {
      sum += closes[i]!;
    }
    return sum / period;
  };

  const ma20 = meanAt(lastIdx, 20);
  if (ma20 == null) return null;
  const ma50 = meanAt(lastIdx, 50);
  const ma20Prev5 = lastIdx >= 24 ? meanAt(lastIdx - 5, 20) : null;

  return {
    above20: close >= ma20,
    above50: ma50 != null ? close >= ma50 : close >= ma20,
    ma20Rising: ma20Prev5 != null ? ma20 >= ma20Prev5 : close >= ma20,
  };
}

/**
 * G3 A 股市场宽度与指数动态仓位总闸（严格因果）：
 * 评估沪深300（大盘）+ 中证1000/创业板指（小盘成长）+ MA20 市场宽度三支柱，
 * 输出 RISK_ON (100%) / CAUTION (50%) / RISK_OFF (30%) 仓位节流系数。
 * 奇门盘面仅作观象文化与结构辅助视角，绝不作为资金硬拦截。
 */
export function calcMarketBreadthThrottle(
  input: MarketBreadthThrottleInput = {},
): MarketBreadthThrottle {
  const csi300Trend = evalIndexSmaTrend(input.csi300Bars);
  const csi1000Trend = evalIndexSmaTrend(input.csi1000Bars);
  const chinextTrend = evalIndexSmaTrend(input.chinextBars);
  const usedDailyBars = Boolean(csi300Trend || csi1000Trend || chinextTrend);

  // Pillar 1: CSI 300 >= MA20 OR (CSI 300 >= MA50 && MA20 rising)
  let csi300Ok: boolean | null = null;
  if (csi300Trend) {
    csi300Ok = csi300Trend.above20 || (csi300Trend.above50 && csi300Trend.ma20Rising);
  } else if (input.csi300AboveMa20 != null) {
    const above50 = input.csi300AboveMa50 ?? input.csi300AboveMa20;
    const rising = input.csi300Ma20Rising ?? input.csi300AboveMa20;
    csi300Ok = input.csi300AboveMa20 || (above50 && rising);
  } else if (Array.isArray(input.indices)) {
    const refLarge =
      input.indices.find((i) => i.code === 'sh000300' && i.changePct != null) ??
      input.indices.find((i) => i.code === 'sh000001' && i.changePct != null);
    if (refLarge?.changePct != null) {
      csi300Ok = refLarge.changePct >= -0.35;
    }
  }

  // Pillar 2: CSI 1000 >= MA20 OR ChiNext >= MA20
  let smallGrowthOk: boolean | null = null;
  if (csi1000Trend || chinextTrend) {
    smallGrowthOk = Boolean(csi1000Trend?.above20 || chinextTrend?.above20);
  } else if (input.csi1000AboveMa20 != null || input.chinextAboveMa20 != null) {
    smallGrowthOk = Boolean(input.csi1000AboveMa20 || input.chinextAboveMa20);
  } else if (Array.isArray(input.indices)) {
    const refSmall =
      input.indices.find((i) => i.code === 'sh000852' && i.changePct != null) ??
      input.indices.find((i) => i.code === 'sz399006' && i.changePct != null) ??
      input.indices.find((i) => i.code === 'sz399001' && i.changePct != null);
    if (refSmall?.changePct != null) {
      smallGrowthOk = refSmall.changePct >= -0.35;
    }
  }

  // Pillar 3: Cross-sectional market breadth >= 40%
  // Prefer explicit unbiased MA20 breadth; next full-market active advance ratio (avoids top-gainer selection bias);
  // fallback to dailyFeatures s20 ratio or sentiment temperature proxy.
  let ma20BreadthPct: number | null = null;
  let breadthLabel = 'MA20宽度';
  if (typeof input.ma20BreadthPct === 'number' && Number.isFinite(input.ma20BreadthPct)) {
    ma20BreadthPct = Math.max(0, Math.min(100, round2(input.ma20BreadthPct)));
  } else if (Array.isArray(input.marketQuotes)) {
    const active = input.marketQuotes.filter((q) => q.price > 0 && q.amt > 0 && Number.isFinite(q.pct));
    if (active.length >= 200) {
      const adv = active.filter((q) => q.pct > 0).length;
      ma20BreadthPct = round2((adv / active.length) * 100);
      breadthLabel = '全市场宽度';
    }
  }
  if (ma20BreadthPct == null && input.dailyFeatures) {
    const entries = Object.values(input.dailyFeatures);
    if (entries.length > 0) {
      const aboveCount = entries.filter((item) => item.s20).length;
      ma20BreadthPct = round2((aboveCount / entries.length) * 100);
    }
  }
  if (ma20BreadthPct == null && input.sentiment) {
    ma20BreadthPct = Math.max(0, Math.min(100, round2(input.sentiment.temp)));
  }
  const breadthOk = ma20BreadthPct != null ? ma20BreadthPct >= 40 : null;

  const pillarFlags = [csi300Ok, smallGrowthOk, breadthOk];
  const pillarsEvaluated = pillarFlags.filter((v) => v != null).length;
  const pillarsPassed = pillarFlags.filter((v) => v === true).length;

  let regime: MarketBreadthRegime = 'CAUTION';
  if (pillarsEvaluated > 0) {
    const normalizedPassed =
      pillarsEvaluated === 3
        ? pillarsPassed
        : Math.round((pillarsPassed / pillarsEvaluated) * 3);
    if (
      normalizedPassed >= 3 ||
      (normalizedPassed === 2 && (ma20BreadthPct == null || ma20BreadthPct >= 45))
    ) {
      regime = 'RISK_ON';
    } else if (normalizedPassed >= 1) {
      regime = 'CAUTION';
    } else {
      regime = 'RISK_OFF';
    }
  }

  // Conservative guard when only index quotes (no index MA20 bars) are available during ebb/bing
  if (
    !usedDailyBars &&
    regime === 'RISK_ON' &&
    (input.sentiment?.phase === 'ebb' || input.sentiment?.phase === 'bing')
  ) {
    regime = 'CAUTION';
  }

  const budgetMultiplier: 1 | 0.5 | 0.3 =
    regime === 'RISK_ON' ? 1 : regime === 'CAUTION' ? 0.5 : 0.3;
  const regimeCn: '进攻' | '半仓' | '防守' =
    regime === 'RISK_ON' ? '进攻' : regime === 'CAUTION' ? '半仓' : '防守';

  const pillarScore = (pillarsPassed / Math.max(1, pillarsEvaluated)) * 60;
  const breadthPart = ((ma20BreadthPct ?? 50) / 100) * 40;
  const breadthScore = Math.round(Math.max(0, Math.min(100, pillarScore + breadthPart)));

  const parts: string[] = [];
  if (csi300Ok != null) parts.push(csi300Ok ? '沪深300多头' : '沪深300承压');
  if (smallGrowthOk != null) parts.push(smallGrowthOk ? '小盘/创指站上MA20' : '小盘/创指弱于MA20');
  if (ma20BreadthPct != null) parts.push(`${breadthLabel} ${ma20BreadthPct.toFixed(1)}%`);

  const multPct = Math.round(budgetMultiplier * 100);
  const reason =
    parts.length > 0
      ? `${parts.join(' · ')}（${pillarsPassed}/${pillarsEvaluated} 支柱达标），预算系数 ${multPct}%`
      : `指数日线暂缺，默认保守节流 ${multPct}%`;

  return {
    regime,
    regimeCn,
    budgetMultiplier,
    breadthScore,
    reason,
    qimenPolicyNote: QIMEN_OBSERVATIONAL_POLICY_NOTE,
    pillars: {
      csi300Ok,
      smallGrowthOk,
      breadthOk,
      ma20BreadthPct,
      pillarsPassed,
      pillarsEvaluated,
    },
  };
}

export function toChanlunGraftTag(
  evalRes: AShareChanlunGraftEvaluation,
): ChanlunGraftTag {
  return {
    latestBuyType: evalRes.latestBuyType,
    latestBuyDate: evalRes.latestBuyDate,
    signalAgeDays: evalRes.signalAgeDays,
    pivotStopPx: evalRes.pivotStopPx,
    stopWidthPct: evalRes.stopWidthPct,
    trendDefensePx: evalRes.trendDefensePx,
    limitUpLocked: evalRes.limitUpLocked,
    firstYinPullback: evalRes.firstYinPullback,
    zgBreakout: evalRes.zgBreakout,
    graftVerdict: evalRes.graftVerdict,
    summaryTag: evalRes.summaryTag,
  };
}

/* ============ 3. ① 飞龙潜渊 & ② 盘前寻龙 ============ */

export function sigScore(rankH: number, rankR: number): number {
  const a = rankH ? (rankH === 1 ? 1 : rankH === 2 ? 0.75 : 0.5) : 0;
  const b = rankR ? (rankR === 1 ? 1 : rankR === 2 ? 0.75 : 0.5) : 0;
  return Math.min(1, Math.max(a, b) + (a && b ? 0.15 : 0));
}

export function sigSortKeyOf(rankH: number, rankR: number): number {
  const h = rankH ? 4 - rankH : 0;
  const r = rankR ? 4 - rankR : 0;
  return h * 10 + r;
}

export function sigBadgeLabel(rankH: number, rankR: number): string {
  if (rankH === 1 && rankR === 1) return '双冠';
  if (rankH === 1) return '冠';
  if (rankR === 1) return '龙一';
  if (rankH === 2) return '亚';
  if (rankR === 2) return '龙二';
  if (rankH === 3) return '季';
  if (rankR === 3) return '龙三';
  return '—';
}

export function calcTechActivity(turnoverRate: number, volumeRatio: number, amountYi: number): number {
  return (
    0.4 * Math.min(1, Math.max(0, turnoverRate || 0) / 8) +
    0.3 * Math.min(1, Math.max(0, volumeRatio || 0) / 2.5) +
    0.3 * Math.min(1, Math.max(0, amountYi || 0) / 20)
  );
}

export function calcGeneScore(input: {
  rankH: number;
  rankR: number;
  turnoverRate: number;
  volumeRatio: number;
  amountYi: number;
}): { geneScore: number; signalPart: number; techPart: number } {
  const S = sigScore(input.rankH, input.rankR);
  const T = calcTechActivity(input.turnoverRate, input.volumeRatio, input.amountYi);
  const signalPart = Math.round(50 * S);
  const techPart = Math.round(50 * T);
  return {
    geneScore: Math.round(50 * S + 50 * T),
    signalPart,
    techPart,
  };
}

export function calcPLb(input: {
  rankH: number;
  rankR: number;
  turnoverRate: number;
  volumeRatio: number;
  amountYi: number;
}): number {
  const T = calcTechActivity(input.turnoverRate, input.volumeRatio, input.amountYi);
  const base =
    input.rankH === 1 && input.rankR === 1
      ? 2.65
      : input.rankH === 1
        ? 2.05
        : input.rankR === 1
          ? 1.85
          : input.rankH === 2
            ? 1.5
            : 1.25;
  return round2(Math.max(1, Math.min(4, base + 0.25 * T)));
}

export function calcGeneGate(genes: number[]): number {
  if (genes.length === 0) return POLICY.gene.floor;
  const sorted = [...genes].sort((a, b) => a - b);
  const idx = Math.max(
    0,
    Math.min(sorted.length - 1, Math.ceil(sorted.length * (1 - POLICY.gene.topRatio)) - 1),
  );
  return Math.max(POLICY.gene.floor, sorted[idx]!);
}

export function bhKindOf(
  code: string,
  pools: Pick<PurgedMarketPools, 'pool' | 'zbBy' | 'prev'> | null,
  fallbackLb = 0,
): { kind: ZtKind; lbc: number } {
  if (pools) {
    const zt = pools.pool[code];
    if (zt) return { kind: 'zt', lbc: zt.lbc || 1 };
    if (pools.zbBy[code]) return { kind: 'zb', lbc: 0 };
    if (pools.prev[code]) return { kind: 'db', lbc: 0 };
  }
  if (fallbackLb > 0) {
    return { kind: 'db', lbc: fallbackLb };
  }
  return { kind: 'none', lbc: 0 };
}

/**
 * 构建 ① 飞龙潜渊（全市场行业涨幅前三并集）与 ② 盘前寻龙（基因分前 20% 且 ≥45）
 * 主口径采用动态东财行业 f100（全市场含新股无滞后），并与宽口径行业映射取并集（双料领涨进妖者恒妖）。
 */
export function buildSignalAndPrePools(params: {
  quotes: RawMarketQuote[];
  marketPools: PurgedMarketPools | null;
  dailyFeatures?: Record<string, DailyFeatureMetrics>;
  chanlunGrafts?: Record<string, ChanlunGraftTag>;
  useTdxBroadGrouping?: boolean;
}): {
  flyPool: SignalPoolStock[];
  prePool: SignalPoolStock[];
  geneGate: number;
  activeTradedTotal: number;
} {
  const {
    quotes,
    marketPools,
    dailyFeatures = {},
    chanlunGrafts = {},
    useTdxBroadGrouping = true,
  } = params;
  const groupH: Record<string, Array<[number, string]>> = {};
  const groupR: Record<string, Array<[number, string]>> = {};
  const quoteMap: Record<string, RawMarketQuote> = {};
  let activeTradedTotal = 0;

  for (const q of quotes) {
    if (!q.code || excludeReason(q.code, q.name)) continue;
    if (!Number.isFinite(q.price) || q.price <= 0) continue;
    if (!Number.isFinite(q.pct) || !(q.amt > 0)) continue;
    activeTradedTotal += 1;
    quoteMap[q.code] = q;

    const emInd = q.industry && q.industry !== '-' ? q.industry.trim() : '';
    const tdx = useTdxBroadGrouping ? getTdxSectorByCode(q.code) : null;

    // 宽口径行业（定方向：优先通达信 56 大行业，新股无映射则用动态东财行业）
    const broadGroup = tdx?.broad || emInd;
    // 细分行业（定质量：优先动态东财 f100 128 细分行业，缺失再回退通达信 128 细分）
    const fineGroup = emInd || tdx?.sub || '';

    if (broadGroup) {
      (groupH[broadGroup] ??= []).push([q.pct, q.code]);
    }
    if (fineGroup) {
      (groupR[fineGroup] ??= []).push([q.pct, q.code]);
    }
  }

  const sigMap: Record<
    string,
    { code: string; rankH: number; rankR: number; nameH: string; nameR: string }
  > = {};

  const pickTop3 = (groups: Record<string, Array<[number, string]>>, kind: 'H' | 'R') => {
    for (const [name, list] of Object.entries(groups)) {
      list.sort((a, b) => b[0] - a[0] || a[1].localeCompare(b[1]));
      const topN = Math.min(3, list.length);
      for (let i = 0; i < topN; i += 1) {
        const code = list[i]![1];
        const entry = (sigMap[code] ??= {
          code,
          rankH: 0,
          rankR: 0,
          nameH: '',
          nameR: '',
        });
        if (kind === 'H') {
          entry.rankH = i + 1;
          entry.nameH = name;
        } else {
          entry.rankR = i + 1;
          entry.nameR = name;
        }
      }
    }
  };

  pickTop3(groupH, 'H');
  pickTop3(groupR, 'R');

  const flyRaw: SignalPoolStock[] = [];
  for (const sig of Object.values(sigMap)) {
    const q = quoteMap[sig.code];
    if (!q) continue;
    const market = getSupportedMarketFromStockCode(sig.code);
    if (!market) continue;

    const amountYi = round2(q.amt / 1e8);
    const { geneScore, signalPart, techPart } = calcGeneScore({
      rankH: sig.rankH,
      rankR: sig.rankR,
      turnoverRate: q.turnoverRate,
      volumeRatio: q.volumeRatio,
      amountYi,
    });
    const pLb = calcPLb({
      rankH: sig.rankH,
      rankR: sig.rankR,
      turnoverRate: q.turnoverRate,
      volumeRatio: q.volumeRatio,
      amountYi,
    });
    const tier = tierFromPLb(pLb);
    const feat = dailyFeatures[sig.code] ?? null;
    const bh = bhKindOf(sig.code, marketPools, feat?.lb ?? 0);
    const entityPct = q.open > 0 ? round2((q.price / q.open - 1) * 100) : null;
    const tdx = useTdxBroadGrouping ? getTdxSectorByCode(sig.code) : null;
    const primaryIndustry = (q.industry && q.industry !== '-' ? q.industry : '') || sig.nameR || sig.nameH;
    const subIndustry = tdx?.sub || sig.nameR || primaryIndustry;

    flyRaw.push({
      code: sig.code,
      name: q.name,
      market,
      price: round2(q.price),
      prevClose: round2(q.prevClose),
      open: round2(q.open),
      high: round2(q.high),
      low: round2(q.low),
      pct: round2(q.pct),
      entityPct,
      turnoverRate: round2(q.turnoverRate),
      volumeRatio: round2(q.volumeRatio),
      amountYi,
      mvYi: round2(q.mvYi),
      mainNetInYi: q.mainNetInYi == null ? null : round2(q.mainNetInYi),
      industry: primaryIndustry || '—',
      subIndustry: subIndustry || '—',
      concepts: q.concepts || '',
      rankH: sig.rankH,
      rankR: sig.rankR,
      nameH: sig.nameH,
      nameR: sig.nameR,
      sigLabel: sigBadgeLabel(sig.rankH, sig.rankR),
      sigSortKey: sigSortKeyOf(sig.rankH, sig.rankR),
      sigN: (sig.rankH ? 1 : 0) + (sig.rankR ? 1 : 0) > 1 ? 2 : 1,
      geneScore,
      geneSignalPart: signalPart,
      geneTechPart: techPart,
      gateGap: 0,
      pLb,
      tier,
      tierLabel: tierLabelOf(tier),
      inPrePool: false,
      lbc: bh.lbc,
      ztKind: bh.kind,
      dailyFeat: feat,
      ...(chanlunGrafts[sig.code] ? { chanlunGraft: chanlunGrafts[sig.code] } : {}),
    });
  }

  const geneGate = calcGeneGate(flyRaw.map((item) => item.geneScore));
  for (const item of flyRaw) {
    item.gateGap = round2(item.geneScore - geneGate);
    item.inPrePool = item.geneScore >= geneGate;
  }

  const flyPool = [...flyRaw].sort(
    (a, b) => b.sigSortKey - a.sigSortKey || b.geneScore - a.geneScore || b.pct - a.pct,
  );
  const prePool = flyRaw
    .filter((item) => item.inPrePool)
    .sort((a, b) => b.geneScore - a.geneScore || b.pLb - a.pLb || b.pct - a.pct);

  return {
    flyPool,
    prePool,
    geneGate,
    activeTradedTotal,
  };
}

/* ============ 4. ③ 竞价辨龙（M = 0.40T + 0.30P + 0.30R） ============ */

export function mvScore(mvYi: number | null): number {
  if (mvYi == null || !Number.isFinite(mvYi) || mvYi <= 0) return 0;
  if (mvYi <= 30) return 1.0;
  if (mvYi <= 50) return 0.75;
  if (mvYi <= 100) return 0.5;
  if (mvYi <= 300) return 0.25;
  return 0;
}

export type AuctionSnapInput = {
  open: number;
  prevClose: number;
  pct: number;
  low?: number | null;
  turn?: number | null; // 仅 9:25 真定格可用；今开还原时必须传 null
  vr?: number | null; // 仅 9:25 真定格可用；今开还原时必须传 null
  mvYi?: number | null;
  p923?: number | null;
  p920?: number | null;
  basis: '925_frozen' | 'open_reconstructed' | 't1_open_reconstructed';
};

export function computeAuctionRanks(
  items: Array<{ code: string; industry: string; gapPct: number }>,
): { ranks: Record<string, number>; counts: Record<string, number> } {
  const byIndustry: Record<string, Array<{ code: string; gapPct: number }>> = {};
  for (const item of items) {
    if (!Number.isFinite(item.gapPct)) continue;
    const key = item.industry || '—';
    (byIndustry[key] ??= []).push({ code: item.code, gapPct: item.gapPct });
  }

  const ranks: Record<string, number> = {};
  const counts: Record<string, number> = {};
  for (const list of Object.values(byIndustry)) {
    list.sort((a, b) => b.gapPct - a.gapPct || a.code.localeCompare(b.code));
    list.forEach((entry, idx) => {
      ranks[entry.code] = idx + 1;
      counts[entry.code] = list.length;
    });
  }

  return { ranks, counts };
}

export function calcAuctionScore(params: {
  code: string;
  tier: DragonTierKey;
  snap: AuctionSnapInput;
  sectorRank: number | null;
}): {
  M: number;
  T: number;
  P: number;
  R: number;
  net: number;
  sPct: number;
  gapOver: boolean;
  grade: AuctionGradeKey;
  action: AuctionActionLabel;
  tradable: boolean;
  types: string[];
  reasons: string[];
} | null {
  const { code, tier, snap, sectorRank } = params;
  if (!Number.isFinite(snap.pct) || !(snap.prevClose > 0)) return null;

  const r = rateOf(code);
  const zt = ztPrice(snap.prevClose, code);
  const dt = dtPrice(snap.prevClose, code);
  const O = Number.isFinite(snap.open) && snap.open > 0 ? snap.open : null;
  const pct = snap.pct;
  const vr = snap.vr != null && Number.isFinite(snap.vr) ? snap.vr : null;
  const turn = snap.turn != null && Number.isFinite(snap.turn) ? snap.turn : null;
  const mv = snap.mvYi != null && Number.isFinite(snap.mvYi) ? snap.mvYi : null;
  const rapidBase = snap.p923 != null ? snap.p923 : snap.p920 != null ? snap.p920 : null;

  // ---- T 类型分（八类异动，净分限幅 ±5）----
  let net = 0;
  const types: string[] = [];
  const atLimit = O != null && Math.abs(O - zt) <= 0.005;
  if (atLimit && vr != null && vr >= 2) {
    net += 3;
    types.push('涨停抢筹+3');
  }
  if (pct >= 5 && !atLimit) {
    net += 2;
    types.push('大幅高开+2');
  }
  if (rapidBase != null && pct - rapidBase >= 2) {
    net += 2;
    types.push('急速上涨+2');
  }
  if (vr != null && vr >= 3 && pct >= 2) {
    net += 2;
    types.push('竞价抢筹+2');
  }
  if (O != null && Math.abs(O - dt) <= 0.005) {
    net -= 3;
    types.push('跌停抢跑-3');
  }
  if (pct <= -3) {
    net -= 2;
    types.push('大幅低开-2');
  }
  if (rapidBase != null && pct - rapidBase <= -2) {
    net -= 2;
    types.push('急速下跌-2');
  }
  if (vr != null && vr >= 3 && pct <= -2) {
    net -= 2;
    types.push('竞价砸盘-2');
  }
  net = Math.max(-5, Math.min(5, net));
  const T = (net + 5) / 10;

  // ---- P 过程分（竞价换手 + 竞价量比；全天值禁入防未来函数）----
  const sTurn =
    turn == null ? 0 : turn >= 1 ? 1 : turn >= 0.5 ? 0.67 : turn >= 0.2 ? 0.33 : 0;
  const sVr = vr == null ? 0 : vr >= 4 ? 1 : vr >= 3 ? 0.67 : vr >= 2 ? 0.33 : 0;
  const P = (sTurn + sVr) / 2;

  // ---- R 结果分（v1.3-p3 驼峰涨幅分 + 板块名次 + 小市值）----
  const GAP = pct / 100;
  const PA = POLICY.auc;
  let sPct: number;
  if (GAP < 0) {
    sPct = Math.max(0, 1 + GAP / 0.05);
  } else if (GAP <= PA.gapPeak) {
    sPct = 1;
  } else if (GAP <= PA.gapHigh) {
    sPct = 1 - (GAP - PA.gapPeak) / (PA.gapHigh - PA.gapPeak);
  } else {
    sPct = -PA.gapPenalty * Math.min(1, (GAP - PA.gapHigh) / Math.max(1e-6, r / 100 - PA.gapHigh));
  }
  const gapOver = GAP > PA.gapHigh;
  const sRank =
    sectorRank === 1 ? 1 : sectorRank === 2 ? 0.67 : sectorRank === 3 ? 0.33 : 0;
  const R = PA.wPct * sPct + PA.wRank * sRank + PA.wMV * mvScore(mv);

  const M = PA.wT * T + PA.wP * P + PA.wR * R;

  // ---- 评级（高开 >4% 封顶待定，不加冕真龙）----
  let grade: AuctionGradeKey;
  if (net < 0 || M < PA.watch) grade = 'out';
  else if (M >= PA.dragon && net > 0 && !gapOver) grade = 'dragon';
  else grade = 'watch';

  // ---- 动作优先级：打板 > 追板 > 捉板 > 观察 ----
  const poolAlias = tier === '种子' ? '妖' : tier;
  const limitLine = zt * 0.995;
  let action: AuctionActionLabel = '观察';
  let tradable = true;
  if (grade === 'dragon' && O != null && O >= limitLine) {
    action = '打板';
    if (snap.low != null && Number.isFinite(snap.low) && Math.abs(snap.low - zt) <= 0.005) {
      tradable = false;
    }
  } else if (
    grade === 'dragon' &&
    (poolAlias === '强' || poolAlias === '妖') &&
    pct >= 3 &&
    vr != null &&
    vr >= 2
  ) {
    action = '追板';
  } else if (
    M >= PA.catchBoard &&
    poolAlias === '启动' &&
    O != null &&
    O < limitLine &&
    pct >= 1 &&
    pct <= 7 &&
    vr != null &&
    vr >= 1.5
  ) {
    action = '捉板';
  }

  const reasons = [...types];
  if (!tradable) reasons.push('开盘封死不可成交');
  if (gapOver) {
    reasons.push(`高开过度 ${pct.toFixed(2)}%（>${Math.round(PA.gapHigh * 100)}% 封顶待定）`);
  }
  if (snap.basis !== '925_frozen') {
    reasons.push('非 9:25 定格：用开盘价降级还原（P 过程分按 0 保守计）');
  }

  return {
    M: round3(M),
    T: round3(T),
    P: round3(P),
    R: round3(R),
    net,
    sPct: round3(sPct),
    gapOver,
    grade,
    action,
    tradable,
    types,
    reasons,
  };
}

export function buildAuctionPool(params: {
  prePool: SignalPoolStock[];
  snapByCode?: Record<string, AuctionSnapInput>;
  defaultBasis: '925_frozen' | 'open_reconstructed' | 't1_open_reconstructed';
}): AuctionGradeItem[] {
  const { prePool, snapByCode = {}, defaultBasis } = params;
  const prepared = prePool
    .map((stock) => {
      const explicit = snapByCode[stock.code];
      const snap: AuctionSnapInput | null =
        explicit ??
        (stock.open > 0 && stock.prevClose > 0
          ? {
              open: stock.open,
              prevClose: stock.prevClose,
              pct: ((stock.open / stock.prevClose) - 1) * 100,
              low: stock.low > 0 ? stock.low : null,
              turn: defaultBasis === '925_frozen' ? stock.turnoverRate : null,
              vr: defaultBasis === '925_frozen' ? stock.volumeRatio : null,
              mvYi: stock.mvYi,
              basis: defaultBasis,
            }
          : null);
      return snap ? { stock, snap } : null;
    })
    .filter((entry): entry is { stock: SignalPoolStock; snap: AuctionSnapInput } => Boolean(entry));

  const { ranks, counts } = computeAuctionRanks(
    prepared.map(({ stock, snap }) => ({
      code: stock.code,
      industry: stock.industry,
      gapPct: snap.pct,
    })),
  );

  const items: AuctionGradeItem[] = [];
  for (const { stock, snap } of prepared) {
    const sectorRank = ranks[stock.code] ?? null;
    const sectorCount = counts[stock.code] ?? null;
    const scored = calcAuctionScore({
      code: stock.code,
      tier: stock.tier,
      snap,
      sectorRank,
    });
    if (!scored) continue;

    const snapBasisLabel =
      snap.basis === '925_frozen'
        ? '9:25 竞价定格'
        : snap.basis === 't1_open_reconstructed'
          ? 'T-1 开盘价还原（盘前参考）'
          : '今开价降级还原（P=0 保守口径）';

    items.push({
      code: stock.code,
      name: stock.name,
      market: stock.market,
      price: stock.price,
      open: round2(snap.open),
      prevClose: round2(snap.prevClose),
      pct: stock.pct,
      gapPct: round2(snap.pct),
      mvYi: stock.mvYi,
      industry: stock.industry,
      subIndustry: stock.subIndustry,
      tier: stock.tier,
      tierLabel: stock.tierLabel,
      sigLabel: stock.sigLabel,
      lbc: stock.lbc,
      ztKind: stock.ztKind,
      M: scored.M,
      T: scored.T,
      P: scored.P,
      R: scored.R,
      net: scored.net,
      sPct: scored.sPct,
      gapOver: scored.gapOver,
      sectorRank,
      sectorCount,
      grade: scored.grade,
      gradeCn: gradeLabelOf(scored.grade),
      action: scored.action,
      tradable: scored.tradable,
      types: scored.types,
      reasons: scored.reasons,
      snapBasis: snap.basis,
      snapBasisLabel,
      dailyFeat: stock.dailyFeat,
    });
  }

  const gradeRank: Record<AuctionGradeKey, number> = {
    dragon: 3,
    watch: 2,
    none: 1,
    out: 0,
  };

  return items.sort(
    (a, b) => gradeRank[b.grade] - gradeRank[a.grade] || b.M - a.M || b.gapPct - a.gapPct,
  );
}

/* ============ 5. 90 日 K 线日线特征与阶段判定 ============ */

function rollingMean(values: number[], endIndex: number, window: number): number {
  if (endIndex < window - 1) return Number.NaN;
  let sum = 0;
  for (let i = endIndex - window + 1; i <= endIndex; i += 1) {
    sum += values[i]!;
  }
  return sum / window;
}

export function stageOf(feat: {
  pos60: number | null;
  ret20: number | null;
  ret60: number | null;
  flat60: number | null;
  range60: number | null;
  vr20: number | null;
  nh60: boolean;
  limit?: boolean;
}): StageInfo | null {
  if (feat.pos60 == null || feat.ret20 == null) return null;
  const p = feat.pos60;
  const r20 = feat.ret20;
  const r60 = feat.ret60;
  const f = feat.flat60;
  const rg = feat.range60;

  if (feat.nh60 && !feat.limit) {
    return {
      k: 'brk',
      t: '突破日',
      w: 1,
      tip: '收盘创 60 日新高且当日未涨停（6年实测 −0.20pp/日，涨停票无此效应）',
    };
  }
  if (p >= 0.9 && r20 < 10) {
    return {
      k: 'dull',
      t: '高位钝化',
      w: 0,
      tip: `位置≥0.9 但 20 日仅涨 ${r20.toFixed(1)}%：高位横盘滞涨（实测 −0.55pp/日）`,
    };
  }
  if (r20 >= 50 && p < 0.95) {
    const v = feat.vr20;
    const extra =
      v != null && v >= 2
        ? `；当日放量 ${v.toFixed(2)}×MA20（放量拉升组 +0.70%/日）`
        : v != null
          ? `；当日量比 ${v.toFixed(2)}×MA20`
          : '';
    return {
      k: 'up',
      t: '拉升途中',
      w: 5,
      tip: `20 日涨 ${r20.toFixed(0)}% 且不在 60 日最高位（+0.26pp/日）${extra}`,
    };
  }
  if (feat.vr20 != null && feat.vr20 >= 2 && p < 0.95) {
    return {
      k: 'test',
      t: '试盘放量',
      w: 4,
      tip: `当日量 = ${feat.vr20.toFixed(2)}×MA20 且不在最高位（+0.16pp/日）`,
    };
  }
  if (f != null && rg != null && r60 != null && f >= 0.5 && rg < 25 && r60 < 10) {
    return {
      k: 'base',
      t: '建仓期',
      w: 2,
      tip: `长期横盘（横盘日 ${(f * 100).toFixed(0)}%、60日振幅 ${rg.toFixed(0)}%），观察不追`,
    };
  }
  return { k: 'norm', t: '常规', w: 3, tip: '不满足明确加速/钝化判据' };
}

export function calcProb6(params: {
  code: string;
  lb: number;
  vr20: number | null;
  pos60: number | null;
  ret20: number | null;
}): Prob6Result | null {
  if (params.pos60 == null || params.ret20 == null) return null;
  const f = [
    params.lb,
    params.vr20 ?? 1.27,
    params.pos60,
    params.ret20 / 100,
    isMainBd(params.code) ? 1 : 0,
  ];
  const score = (model: { w: readonly number[]; b: number }) => {
    let z = model.b;
    for (let i = 0; i < 5; i += 1) {
      z += ((f[i]! - PROB6_MODEL.mu[i]!) / PROB6_MODEL.sd[i]!) * model.w[i]!;
    }
    return round3(1 / (1 + Math.exp(-z)));
  };

  return {
    has1: score(PROB6_MODEL.M.has1),
    has2: score(PROB6_MODEL.M.has2),
    has3: score(PROB6_MODEL.M.has3),
  };
}

function normClamp(v: number, lo: number, hi: number): number {
  const z = (v - lo) / (hi - lo);
  return z < 0 ? 0 : z > 1 ? 1 : z;
}

export function calcKangdie(params: {
  ret20: number | null;
  pos60: number | null;
  range60: number | null;
}): number | null {
  if (params.ret20 == null || params.pos60 == null || params.range60 == null) return null;
  const a = normClamp(params.ret20, KANGDIE_BOUNDS.ret20[0], KANGDIE_BOUNDS.ret20[1]);
  const b = normClamp(params.pos60, KANGDIE_BOUNDS.pos60[0], KANGDIE_BOUNDS.pos60[1]);
  const c = normClamp(params.range60, KANGDIE_BOUNDS.range60[0], KANGDIE_BOUNDS.range60[1]);
  return round2(a + b - c);
}

/**
 * 基于 ≥61 根不复权日 K 计算 V1 日线特征层（含双强 gs/ts > 80、pos60、vr20、阶段、6日概率、抗跌度）
 */
export function calcDailyFeatures(
  code: string,
  bars: StockHistoryPoint[],
  options?: { todayDate?: string; shanghaiHHMM?: number },
): DailyFeatureMetrics | null {
  if (!Array.isArray(bars) || bars.length < 61) return null;

  let arr = bars;
  if (options?.todayDate && options.shanghaiHHMM != null && options.shanghaiHHMM < 1500) {
    const lastDate = arr[arr.length - 1]?.tradeDate;
    if (lastDate === options.todayDate) {
      arr = arr.slice(0, -1);
    }
  }
  if (arr.length < 61) return null;

  const n = arr.length;
  const i = n - 1;
  const C = arr.map((b) => b.close);
  const H = arr.map((b) => b.high);
  const L = arr.map((b) => b.low);
  const V = arr.map((b) => b.volume);
  const Ci = C[i]!;
  if (!(Ci > 0)) return null;

  const lim = rateOf(code) / 100;
  const isZtAt = (k: number) => k > 0 && C[k - 1]! > 0 && C[k]! >= C[k - 1]! * (1 + lim * 0.995);

  let lb = 0;
  for (let k = i; k > 0; k -= 1) {
    if (isZtAt(k)) lb += 1;
    else break;
  }

  const v20 = rollingMean(V, i, 20);
  const v5 = rollingMean(V, i, 5);
  const h60 = Math.max(...H.slice(i - 59, i + 1));
  const l60 = Math.min(...L.slice(i - 59, i + 1));

  let flatCount = 0;
  for (let k = i - 59; k <= i; k += 1) {
    if (k > 0 && C[k - 1]! > 0 && Math.abs(C[k]! / C[k - 1]! - 1) < 0.02) {
      flatCount += 1;
    }
  }

  const vr20 = Number.isFinite(v20) && v20 > 0 ? round3(V[i]! / v20) : null;
  const vr5 = Number.isFinite(v5) && v5 > 0 ? round3(V[i]! / v5) : null;
  const pos60 = round3(h60 > l60 ? (Ci - l60) / (h60 - l60) : 0.5);
  const ret20 = i >= 20 && C[i - 20]! > 0 ? round3((Ci / C[i - 20]! - 1) * 100) : null;
  const ret60 = i >= 60 && C[i - 60]! > 0 ? round3((Ci / C[i - 60]! - 1) * 100) : null;
  const range60 = l60 > 0 ? round3(((h60 - l60) / l60) * 100) : null;
  const flat60 = round3(flatCount / 60);
  const nh60 = Ci >= h60 - 1e-9;

  const ma5Raw = rollingMean(C, i, 5);
  const ma10Raw = rollingMean(C, i, 10);
  const ma20Raw = rollingMean(C, i, 20);
  const ma60Raw = rollingMean(C, i, 60);
  const ma5 = Number.isFinite(ma5Raw) ? round3(ma5Raw) : null;
  const ma10 = Number.isFinite(ma10Raw) ? round3(ma10Raw) : null;
  const ma20 = Number.isFinite(ma20Raw) ? round3(ma20Raw) : null;
  const ma60 = Number.isFinite(ma60Raw) ? round3(ma60Raw) : null;

  const s20 = ma20 != null && Ci >= ma20;
  const amp = i > 0 && C[i - 1]! > 0 ? round3(((H[i]! - L[i]!) / C[i - 1]!) * 100) : null;

  let lt20 = 0;
  for (let k = Math.max(1, i - 19); k <= i; k += 1) {
    if (isZtAt(k)) lt20 += 1;
  }
  let zb5 = 0;
  for (let k = Math.max(1, i - 4); k <= i; k += 1) {
    const pu = C[k - 1]! * (1 + lim * 0.995);
    if (H[k]! >= pu && C[k]! < pu) zb5 += 1;
  }
  const yz = H[i] === L[i] && isZtAt(i);

  // 个股强度 gs / 趋势强度 ts（与 V1 完全同口径：ATAN((x/REF(x,1)-1)*100)*180/PI）
  const strong: number[] = new Array(n);
  for (let k = 0; k < n; k += 1) {
    const m30 = rollingMean(C, k, 30);
    strong[k] = k >= 29 && Number.isFinite(m30) && m30 > 0 ? (C[k]! / m30 - 1) * 100 : Number.NaN;
  }
  const ema13: number[] = new Array(n);
  let pe = Number.NaN;
  for (let k = 0; k < n; k += 1) {
    const x = strong[k]!;
    if (!Number.isFinite(x)) {
      ema13[k] = Number.NaN;
      continue;
    }
    pe = Number.isFinite(pe) ? pe + ((x - pe) * 2) / 14 : x;
    ema13[k] = pe;
  }
  const qiang = (arrVal: number[], k: number): number | null => {
    if (k < 1) return null;
    const x = arrVal[k]!;
    const y = arrVal[k - 1]!;
    if (!Number.isFinite(x) || !Number.isFinite(y) || y === 0) return null;
    const sign = x < 0 && y < 0 ? -1 : 1;
    return round3((sign * Math.atan((x / y - 1) * 100) * 180) / Math.PI);
  };
  const gs = qiang(strong, i);
  const ts = qiang(ema13, i);
  const dualStrong = gs != null && ts != null && gs > 80 && ts > 80;

  const limit = isZtAt(i);
  const stg = stageOf({
    pos60,
    ret20,
    ret60,
    flat60,
    range60,
    vr20,
    nh60,
    limit,
  });

  return {
    lb,
    vr20,
    vr5,
    pos60,
    ret20,
    ret60,
    range60,
    flat60,
    nh60,
    ma5,
    ma10,
    ma20,
    ma60,
    hh60: round3(h60),
    gs,
    ts,
    dualStrong,
    s20,
    amp,
    lt20,
    zb5,
    yz,
    prob6: calcProb6({ code, lb, vr20, pos60, ret20 }),
    kangdie: calcKangdie({ ret20, pos60, range60 }),
    stage: stg,
  };
}

/* ============ 6. ④ 盘中追龙（Q_intraday + 均线位置六区 zone6Now） ============ */

export function zone6Now(
  feat: Pick<DailyFeatureMetrics, 'ma5' | 'ma10' | 'ma20' | 'ma60' | 'hh60' | 'dualStrong'> | null,
  price: number,
): number | null {
  if (!feat || !Number.isFinite(price) || feat.ma20 == null) return null;
  const ma20 = feat.ma20;
  const ma60 = feat.ma60 ?? ma20;
  if (price < ma20) return 0;
  if (price < ma60) return 1;
  if (feat.dualStrong && feat.hh60 != null && price >= feat.hh60) return 5;
  if (feat.dualStrong) return 4;
  if (feat.ma5 != null && feat.ma10 != null && feat.ma5 > feat.ma10 && feat.ma10 > ma20) return 3;
  return 2;
}

export function calcQIntraday(params: {
  code: string;
  pct: number;
  price: number;
  sigScoreR: number;
  feat: DailyFeatureMetrics | null;
  doubleBoom?: boolean;
  secondAppear?: boolean;
}): { q: number; qR: number; qG: number; qP: number; qBonus: number; zone6: number | null } {
  const rate = rateOf(params.code);
  const R = Number.isFinite(params.sigScoreR) ? Math.max(0, Math.min(1, params.sigScoreR)) : 0;
  const G = Number.isFinite(params.pct) ? Math.max(0, Math.min(1, params.pct / rate)) : 0;
  const z6 = zone6Now(params.feat, params.price);
  const P = z6 != null ? P_SCORE[z6]! : 0;
  const PI = POLICY.intra;
  const bonus =
    (params.doubleBoom ? PI.bonusDouble : 0) + (params.secondAppear ? PI.bonusSecond : 0);
  const q = Math.max(0, Math.min(1, PI.wR * R + PI.wG * G + PI.wP * P + bonus));

  return {
    q: round3(q),
    qR: round3(R),
    qG: round3(G),
    qP: round3(P),
    qBonus: round3(bonus),
    zone6: z6,
  };
}

/**
 * 盘中异动与追/弃判定（严格执行：仅看 E1 拉升 / E2 放量 / E5 走弱，禁止弱转强、回封入场）
 */
export function calcIntradayState(params: {
  stock: SignalPoolStock;
  quote?: RawMarketQuote;
}): IntradayTrackItem {
  const { stock, quote } = params;
  const price = quote?.price ?? stock.price;
  const open = quote?.open ?? stock.open;
  const high = quote?.high ?? stock.high;
  const low = quote?.low ?? stock.low;
  const prevClose = quote?.prevClose ?? stock.prevClose;
  const pct = quote?.pct ?? stock.pct;
  const vr = quote?.volumeRatio ?? stock.volumeRatio;
  const turn = quote?.turnoverRate ?? stock.turnoverRate;
  const amtYuan = quote?.amt ?? stock.amountYi * 1e8;
  const volHands = quote?.vol ?? (price > 0 ? amtYuan / (price * 100) : 0);

  const zt = prevClose > 0 ? ztPrice(prevClose, stock.code) : Number.NaN;
  const isLimit = Number.isFinite(zt) && Math.abs(price - zt) <= 0.02;
  const openPct = open > 0 ? round2((price / open - 1) * 100) : null;
  const dropFromHighPct = high > 0 && price > 0 ? round2(((high - price) / high) * 100) : null;
  const avgPrice = volHands > 0 && amtYuan > 0 ? amtYuan / (volHands * 100) : null;

  const events: string[] = [];
  if (openPct != null && openPct >= 2) events.push('E1 拉升');
  if (Number.isFinite(vr) && vr >= 2) events.push('E2 放量');
  if (isLimit) events.push('涨停');
  const e5 = avgPrice != null && openPct != null && price < avgPrice && openPct <= -3;
  if (e5) events.push('E5 走弱');

  const qRes = calcQIntraday({
    code: stock.code,
    pct,
    price,
    sigScoreR: sigScore(stock.rankH, stock.rankR),
    feat: stock.dailyFeat,
  });
  const qOk = qRes.q >= POLICY.intra.gate;
  const stopLossHit = open > 0 && price > 0 && price < open * 0.95;

  let action: IntradayActionLabel = '观察';
  let why = '未触发 E1/E2 放量拉升（严禁弱转强、回封入场）';
  if (e5) {
    action = '弃龙';
    why = 'E5 现价低于均价且较开盘 ≤−3%，直接淘汰';
  } else if (isLimit) {
    action = '不追';
    why = '已封涨停：排队成交不确定，不追板';
  } else if (qOk && ((openPct != null && openPct >= 2) || (Number.isFinite(vr) && vr >= 2))) {
    action = '追龙';
    why = `满足 E1/E2 且 Q=${qRes.q.toFixed(2)}≥${POLICY.intra.gate.toFixed(2)}（禁止弱转强/回封）`;
  } else if (!qOk) {
    why = `Q=${qRes.q.toFixed(2)}<${POLICY.intra.gate.toFixed(2)}，不入追龙池`;
  }

  return {
    code: stock.code,
    name: stock.name,
    market: stock.market,
    price: round2(price),
    open: round2(open),
    high: round2(high),
    low: round2(low),
    pct: round2(pct),
    openPct,
    dropFromHighPct,
    volumeRatio: round2(vr),
    turnoverRate: round2(turn),
    amountYi: round2(amtYuan / 1e8),
    mvYi: stock.mvYi,
    industry: stock.industry,
    subIndustry: stock.subIndustry,
    tier: stock.tier,
    tierLabel: stock.tierLabel,
    sigLabel: stock.sigLabel,
    lbc: stock.lbc,
    ztKind: stock.ztKind,
    q: qRes.q,
    qR: qRes.qR,
    qG: qRes.qG,
    qP: qRes.qP,
    qBonus: qRes.qBonus,
    qOk,
    zone6: qRes.zone6,
    zone6Label: qRes.zone6 != null ? (ZONE6_LABELS[qRes.zone6] ?? '—') : '待补日K',
    events,
    action,
    why,
    isLimit,
    stopLossHit,
    dailyFeat: stock.dailyFeat,
  };
}

export function buildIntradayPool(params: {
  prePool: SignalPoolStock[];
  quotesByCode: Record<string, RawMarketQuote>;
}): IntradayTrackItem[] {
  const items = params.prePool.map((stock) =>
    calcIntradayState({ stock, quote: params.quotesByCode[stock.code] }),
  );
  const actionRank: Record<IntradayActionLabel, number> = {
    追龙: 3,
    不追: 2,
    观察: 1,
    弃龙: 0,
  };
  return items.sort(
    (a, b) => actionRank[b.action] - actionRank[a.action] || b.q - a.q || b.pct - a.pct,
  );
}

/* ============ 7. ⑤ 飞龙在天（79.5 满分龙头分 + 仓位分配） ============ */

export function findSectorRankByIndustry(
  industry: string,
  secMap: Record<string, SectorRankItem>,
): SectorRankItem | null {
  const normalized = industry.trim();
  if (!normalized || normalized === '—') return null;
  if (secMap[normalized]) return secMap[normalized]!;
  // 东财涨停池 hybk 常截断为前 4 字（如「汽车零部件」→「汽车零部」）
  const prefix4 = normalized.slice(0, 4);
  if (secMap[prefix4]) return secMap[prefix4]!;
  for (const [key, value] of Object.entries(secMap)) {
    if (normalized.startsWith(key) || key.startsWith(normalized)) {
      return value;
    }
  }
  return null;
}

export function calcSecParts(params: {
  code: string;
  industry: string;
  marketPools: PurgedMarketPools | null;
}): SecPartsBreakdown | null {
  const { code, industry, marketPools } = params;
  if (!marketPools) return null;
  const poolHybk =
    marketPools.pool[code]?.hybk ||
    marketPools.zbBy[code]?.hybk ||
    marketPools.dtBy[code]?.hybk ||
    '';
  const emIndustry = poolHybk || (industry && industry !== '—' ? industry : '');
  if (!emIndustry) return null;

  const s = findSectorRankByIndustry(emIndustry, marketPools.sec);
  if (!s) {
    return { nm: emIndustry, zt: 0, seal: 0, rank: null, idx: null, cnt: 0, score: 4 };
  }

  const n = Math.min(1, s.zt / 10);
  const seal = s.seal || 0;
  const rk = 1 - Math.min(1, (s.rank - 1) / 25);
  let hi = 0;
  let idx: number | null = null;
  const cnt = s.codes.length;
  if (cnt > 0) {
    const pos = s.codes.findIndex((item) => item.code === code);
    if (pos >= 0) {
      idx = pos + 1;
      hi = 1 - pos / Math.max(1, cnt - 1);
    }
  }

  const score = Math.round((0.35 * n + 0.25 * seal + 0.25 * rk + 0.15 * hi) * 25);
  return {
    nm: s.name,
    zt: s.zt,
    seal: round3(seal),
    rank: s.rank,
    idx,
    cnt,
    score,
  };
}

export function buildStrictGateCheck(feat: DailyFeatureMetrics | null): StrictGateCheck {
  const items: StrictGateCheck['items'] = [
    {
      key: 'dragon',
      label: '龙头地位',
      status: 'ok',
      detail: '经 ① 飞龙潜渊行业/细分前三信号层筛出',
    },
  ];

  const stg = feat?.stage ?? null;
  if (stg) {
    if (stg.k === 'dull') {
      items.push({ key: 'stage', label: `✗${stg.t}`, status: 'bad', detail: stg.tip });
    } else if (stg.k === 'up' || stg.k === 'test' || stg.k === 'brk') {
      items.push({ key: 'stage', label: `✓${stg.t}`, status: 'ok', detail: stg.tip });
    } else {
      items.push({ key: 'stage', label: stg.t, status: 'warn', detail: stg.tip });
    }
  } else {
    items.push({ key: 'stage', label: '阶段—', status: 'info', detail: '缺少 90 日 K 线特征' });
  }

  if (feat?.vr20 != null) {
    items.push({
      key: 'vr20',
      label: `量×${feat.vr20.toFixed(2)}`,
      status: feat.vr20 >= 1.8 ? 'ok' : 'warn',
      detail: `20 日量比 ${feat.vr20.toFixed(2)}（≥1.8 放量达标）`,
    });
  } else {
    items.push({ key: 'vr20', label: '量—', status: 'info', detail: '缺少量比数据' });
  }

  if (feat?.pos60 != null) {
    const pct = Math.round(feat.pos60 * 100);
    items.push({
      key: 'pos60',
      label: `位${pct}%`,
      status: feat.pos60 >= POLICY.pos.high ? 'bad' : 'ok',
      detail:
        feat.pos60 >= POLICY.pos.high
          ? `60 日位置 ${pct}% ≥ 85%：高位钝化风险`
          : `60 日位置 ${pct}% < 85%：位置安全垫良好`,
    });
  } else {
    items.push({ key: 'pos60', label: '位—', status: 'info', detail: '缺少 60 日位置数据' });
  }

  if (feat?.gs != null && feat?.ts != null) {
    items.push({
      key: 'dualStrong',
      label: feat.dualStrong ? '双强✓' : '双强✗',
      status: feat.dualStrong ? 'ok' : 'bad',
      detail: `个股强度 ${Math.round(feat.gs)} / 趋势强度 ${Math.round(feat.ts)}（均 >80 为双强）`,
    });
  } else {
    items.push({ key: 'dualStrong', label: '双强—', status: 'info', detail: '缺少日线强度特征' });
  }

  const passed = items.filter((item) => item.status === 'ok').length;
  return { passed, total: items.length, items };
}

export function calcFinalDragonScore(params: {
  code: string;
  industry: string;
  grade: AuctionGradeKey;
  inTierPool: boolean;
  marketPools: PurgedMarketPools | null;
  dailyFeat: DailyFeatureMetrics | null;
}): {
  lbc: number;
  ztKind: ZtKind;
  secParts: SecPartsBreakdown | null;
  scoreBreakdown: FinalDragonItem['scoreBreakdown'];
} {
  const PS = POLICY.score;
  const bh = bhKindOf(params.code, params.marketPools, params.dailyFeat?.lb ?? 0);

  let sBH: number;
  if (!params.marketPools) {
    sBH = PS.bhNeutral;
  } else if (bh.kind === 'zt') {
    sBH =
      bh.lbc > 0
        ? Math.max(PS.bhFloor, PS.bhMax - (Math.floor(bh.lbc) - 1) * PS.bhStep)
        : PS.bhTech;
  } else if (bh.kind === 'zb') {
    sBH = PS.bhZB;
  } else if (bh.kind === 'db' || bh.lbc > 0) {
    sBH = PS.bhDB;
  } else {
    sBH = PS.bhOther;
  }

  const secParts = calcSecParts({
    code: params.code,
    industry: params.industry,
    marketPools: params.marketPools,
  });
  const sSEC = secParts ? secParts.score : null;
  const secW = sSEC == null ? PS.secNeutral : Math.round((sSEC * PS.secMax) / PS.secRawMax);

  const sG =
    params.grade === 'dragon'
      ? PS.gDragon
      : params.grade === 'watch'
        ? PS.gWatch
        : params.grade === 'out'
          ? PS.gOut
          : PS.gNone;

  const stg = params.dailyFeat?.stage ?? null;
  const sSTG = stg ? (PS.stg[stg.w] ?? PS.stgNeutral) : PS.stgNeutral;
  const sT = params.inTierPool ? PS.tIn : PS.tOut;

  const sBHr = round2(sBH);
  const total = round2(sBHr + secW + sG + sSTG + sT);

  return {
    lbc: bh.lbc,
    ztKind: bh.kind,
    secParts,
    scoreBreakdown: {
      sBH: sBHr,
      sSEC,
      secW,
      sG,
      sSTG,
      sT,
      total,
      full: PS.full,
    },
  };
}

/**
 * ⑤ 仓位分配：在 Bv2 情绪总仓上限内按龙头分加权，单票 ≤20%、同板块 ≤40%、向下取整到 0.5%
 */
export function allocateFinalPositions<
  T extends { industry: string; scoreBreakdown: { total: number } },
>(
  rows: T[],
  totalCapRatio: number,
): Array<T & { positionPct: number; rawPositionPct: number; cutReason: string }> {
  if (rows.length === 0) return [];
  const cap = Number.isFinite(totalCapRatio) && totalCapRatio >= 0
    ? totalCapRatio
    : POLICY.cap.defaultTotal;
  const sumScore = rows.reduce((acc, item) => acc + Math.max(0, item.scoreBreakdown.total), 0) || 1;
  const maxOne = POLICY.cap.maxOne;
  const maxSec = POLICY.cap.maxSec;

  const working = rows.map((row) => ({
    row,
    raw: (cap * Math.max(0, row.scoreBreakdown.total)) / sumScore,
    cut: '',
  }));

  // 1. 单票上限截断
  for (const item of working) {
    if (item.raw > maxOne) {
      item.raw = maxOne;
      item.cut = '单票上限';
    }
  }

  // 2. 同板块上限等比压缩（先单票截断再板块缩放，顺序与 V1 一致）
  const bySec: Record<string, typeof working> = {};
  for (const item of working) {
    const key = item.row.industry || '—';
    (bySec[key] ??= []).push(item);
  }
  for (const group of Object.values(bySec)) {
    const secSum = group.reduce((acc, item) => acc + item.raw, 0);
    if (secSum > maxSec + 1e-9) {
      const factor = maxSec / secSum;
      for (const item of group) {
        item.raw *= factor;
        item.cut = item.cut ? `${item.cut}＋板块集中度` : '板块集中度';
      }
    }
  }

  // 3. 向下取整到 0.5%（宁可少买，不可超配）
  return working.map((item) => ({
    ...item.row,
    rawPositionPct: round2(item.raw * 100),
    positionPct: Math.floor(item.raw * 200) / 2,
    cutReason: item.cut,
  }));
}

export function buildFinalPool(params: {
  prePool: SignalPoolStock[];
  auctionPool: AuctionGradeItem[];
  intradayPool: IntradayTrackItem[];
  marketPools: PurgedMarketPools | null;
  sentiment: Bv2Sentiment;
  chanlunGrafts?: Record<string, ChanlunGraftTag>;
}): FinalDragonItem[] {
  const preByCode = new Map(params.prePool.map((item) => [item.code, item]));
  const intraByCode = new Map(params.intradayPool.map((item) => [item.code, item]));
  const graftMap = params.chanlunGrafts ?? {};

  // ③ 辨出（真龙/待定）且 ④ 未弃龙
  const eligible = params.auctionPool.filter((auc) => {
    if (auc.grade !== 'dragon' && auc.grade !== 'watch') return false;
    if (excludeReason(auc.code, auc.name)) return false;
    const intra = intraByCode.get(auc.code);
    if (intra?.action === '弃龙') return false;
    return true;
  });

  // 优先保留 ④ 已确认（追龙 / 已涨停不追）或连板硬事实，若盘前/盘后无追龙确认则保留 ③ 辨出作为趋势骑乘观察池
  const confirmedOrBoard = eligible.filter((auc) => {
    const intra = intraByCode.get(auc.code);
    const hasConsecutiveBoard = auc.lbc >= 1 || (auc.dailyFeat?.lb ?? 0) >= 1;
    return intra?.action === '追龙' || intra?.action === '不追' || hasConsecutiveBoard;
  });
  const selected = confirmedOrBoard.length > 0 ? confirmedOrBoard : eligible;

  const scoredRows = selected.map((auc) => {
    const pre = preByCode.get(auc.code);
    const intra = intraByCode.get(auc.code);
    const pzAction = intra?.action ?? null;
    const confirmed = pzAction === '追龙' || pzAction === '不追';
    const dailyFeat = auc.dailyFeat ?? pre?.dailyFeat ?? null;
    const scoreRes = calcFinalDragonScore({
      code: auc.code,
      industry: auc.industry,
      grade: auc.grade,
      inTierPool: Boolean(pre),
      marketPools: params.marketPools,
      dailyFeat,
    });
    const strictGate = buildStrictGateCheck(dailyFeat);
    const holdTrackDays: 6 | 10 = confirmed ? 6 : 10;
    const stopRefPrice = auc.price > 0 ? round2(auc.price * 0.95) : null;
    const chanlunGraft = graftMap[auc.code] ?? pre?.chanlunGraft ?? null;

    return {
      code: auc.code,
      name: auc.name,
      market: auc.market,
      price: auc.price,
      pct: auc.pct,
      entityPct: pre?.entityPct ?? (auc.open > 0 ? round2((auc.price / auc.open - 1) * 100) : null),
      mvYi: auc.mvYi,
      industry: auc.industry,
      subIndustry: auc.subIndustry,
      tier: auc.tier,
      tierLabel: auc.tierLabel,
      sigLabel: auc.sigLabel,
      grade: auc.grade,
      gradeCn: auc.gradeCn,
      pzAction,
      sourcePath: (confirmed ? '③+④' : '③') as '③+④' | '③',
      confirmed,
      lbc: scoreRes.lbc,
      ztKind: scoreRes.ztKind,
      stage: dailyFeat?.stage ?? null,
      strictGate,
      scoreBreakdown: scoreRes.scoreBreakdown,
      secParts: scoreRes.secParts,
      holdTrackDays,
      stopRefPrice,
      prob6: dailyFeat?.prob6 ?? null,
      kangdie: dailyFeat?.kangdie ?? null,
      dailyFeat,
      ...(chanlunGraft ? { chanlunGraft } : {}),
    };
  });

  scoredRows.sort(
    (a, b) => b.scoreBreakdown.total - a.scoreBreakdown.total || b.pct - a.pct,
  );

  return allocateFinalPositions(scoredRows, params.sentiment.adviceMaxPos);
}
