import type { ChanlunBspType, ChanlunGraftVerdict } from '@/lib/chanlun/engine';
import type { Market } from '@/lib/contracts/qimen';

export type DragonHeadV2SnapshotMode =
  | 'live'
  | 'post_close'
  | 't1_frozen'
  | 't1_fallback';

export type Bv2PhaseKey = 'ebb' | 'bing' | 'climax' | 'ferm' | 'repair';

export type DragonTierKey = '种子' | '强' | '启动';

export type DragonTierLabel = '妖者恒妖' | '强者恒强' | '龙头启动';

export type AuctionGradeKey = 'dragon' | 'watch' | 'out' | 'none';

export type AuctionActionLabel = '打板' | '追板' | '捉板' | '观察';

export type IntradayActionLabel = '追龙' | '弃龙' | '不追' | '观察';

export type ZtKind = 'zt' | 'zb' | 'db' | 'none';

export type NewsRatingLevel = 's' | 'a' | 'b' | 'c' | 'n';

export type StageKey = 'brk' | 'dull' | 'up' | 'test' | 'base' | 'norm';

export type MarketBreadthRegime = 'RISK_ON' | 'CAUTION' | 'RISK_OFF';

export type MarketBreadthPillarStatus = {
  csi300Ok: boolean | null;
  smallGrowthOk: boolean | null;
  breadthOk: boolean | null;
  ma20BreadthPct: number | null;
  pillarsPassed: number;
  pillarsEvaluated: number;
};

export type MarketBreadthThrottle = {
  regime: MarketBreadthRegime;
  regimeCn: '进攻' | '半仓' | '防守';
  budgetMultiplier: 1 | 0.5 | 0.3;
  breadthScore: number;
  reason: string;
  qimenPolicyNote: string;
  pillars: MarketBreadthPillarStatus;
};

export type ChanlunGraftTag = {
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
};

export type DragonHeadV2Policy = {
  gene: { floor: number; topRatio: number };
  auc: {
    wT: number;
    wP: number;
    wR: number;
    wPct: number;
    wRank: number;
    wMV: number;
    gapPeak: number;
    gapHigh: number;
    gapPenalty: number;
    dragon: number;
    watch: number;
    catchBoard: number;
  };
  intra: {
    wR: number;
    wG: number;
    wP: number;
    gate: number;
    bonusDouble: number;
    bonusSecond: number;
  };
  held: { main: number; trend: number };
  tier: { lbA: number; lbB: number };
  pos: { high: number };
  score: {
    bhMax: number;
    bhStep: number;
    bhFloor: number;
    bhTech: number;
    bhZB: number;
    bhDB: number;
    bhOther: number;
    bhNeutral: number;
    secRawMax: number;
    secMax: number;
    secNeutral: number;
    gDragon: number;
    gWatch: number;
    gNone: number;
    gOut: number;
    stg: readonly [number, number, number, number, number, number];
    stgNeutral: number;
    tIn: number;
    tOut: number;
    full: number;
  };
  cap: { maxOne: number; maxSec: number; defaultTotal: number; capWan: number };
  mkt: {
    temp: { zt: number; mx: number; lb: number; prem: number };
    zbPenalty: number;
    ztFull: number;
    mxFull: number;
    lbFull: number;
    ebbZb: number;
    ebbZt: number;
    bingZt: number;
    bingPromo: number;
    climaxZt: number;
    climaxMx: number;
    climaxZb: number;
    fermZt: number;
    fermZb: number;
    fermMx: number;
    fermLb: number;
  };
};

export type PolicyAuditResult = {
  version: string;
  policyVer: string;
  policyHash: string;
  hashLock: string;
  hashDrift: boolean;
  ok: boolean;
  passCount: number;
  policyCount: number;
  notes: string[];
};

export type LimitPoolEntry = {
  code: string;
  name: string;
  lbc: number;
  fbt: number;
  zbc: number;
  fund: number;
  ltsz: number;
  hybk: string;
  zdp: number;
};

export type SectorRankItem = {
  name: string;
  zt: number;
  zb: number;
  maxLb: number;
  fund: number;
  seal: number;
  rank: number;
  codes: Array<{ code: string; lbc: number; fbt: number; fund: number }>;
};

export type Bv2Sentiment = {
  date: string;
  prevDate: string;
  source: 'eastmoney_pool' | 'live_estimate' | 't1_frozen';
  sourceLabel: string;
  ztN: number;
  zbN: number;
  dtN: number;
  lbN: number;
  maxLb: number;
  promo: number | null;
  zbRate: number;
  prem: number | null;
  premSampleN: number;
  temp: number;
  phase: Bv2PhaseKey;
  phaseCn: string;
  phaseRange: string;
  phaseDesc: string;
  adviceMaxPos: number;
  components: {
    ztBreadthScore: number;
    spaceHeightScore: number;
    ladderScore: number;
    premiumScore: number;
    zbPenaltyScore: number;
  };
  secRank: SectorRankItem[];
};

export type MarketIndexQuote = {
  code: string;
  name: string;
  group: 'cn' | 'us';
  price: number | null;
  prevClose: number | null;
  changePct: number | null;
  tradeDate: string | null;
};

export type StageInfo = {
  k: StageKey;
  t: string;
  w: number;
  tip: string;
};

export type Prob6Result = {
  has1: number;
  has2: number;
  has3: number;
};

export type DailyFeatureMetrics = {
  lb: number;
  vr20: number | null;
  vr5: number | null;
  pos60: number | null;
  ret20: number | null;
  ret60: number | null;
  range60: number | null;
  flat60: number | null;
  nh60: boolean;
  ma5: number | null;
  ma10: number | null;
  ma20: number | null;
  ma60: number | null;
  hh60: number | null;
  gs: number | null;
  ts: number | null;
  dualStrong: boolean;
  s20: boolean;
  amp: number | null;
  lt20: number;
  zb5: number;
  yz: boolean;
  prob6: Prob6Result | null;
  kangdie: number | null;
  stage: StageInfo | null;
};

export type RawMarketQuote = {
  code: string;
  name: string;
  price: number;
  pct: number;
  prevClose: number;
  open: number;
  high: number;
  low: number;
  vol: number; // hands (手)
  amt: number; // yuan (元)
  turnoverRate: number; // %
  volumeRatio: number;
  mvYi: number; // circulating market cap (亿元)
  mainNetInYi: number | null; // main net inflow (亿元)
  industry: string; // EastMoney f100
  concepts: string; // EastMoney f103
};

export type SignalPoolStock = {
  code: string;
  name: string;
  market: Market;
  price: number;
  prevClose: number;
  open: number;
  high: number;
  low: number;
  pct: number;
  entityPct: number | null;
  turnoverRate: number;
  volumeRatio: number;
  amountYi: number;
  mvYi: number;
  mainNetInYi: number | null;
  industry: string;
  subIndustry: string;
  concepts: string;
  rankH: number;
  rankR: number;
  nameH: string;
  nameR: string;
  sigLabel: string;
  sigSortKey: number;
  sigN: number;
  geneScore: number;
  geneSignalPart: number;
  geneTechPart: number;
  gateGap: number;
  pLb: number;
  tier: DragonTierKey;
  tierLabel: DragonTierLabel;
  inPrePool: boolean;
  lbc: number;
  ztKind: ZtKind;
  dailyFeat: DailyFeatureMetrics | null;
  chanlunGraft?: ChanlunGraftTag | null;
};

export type AuctionGradeItem = {
  code: string;
  name: string;
  market: Market;
  price: number;
  open: number;
  prevClose: number;
  pct: number;
  gapPct: number;
  mvYi: number;
  industry: string;
  subIndustry: string;
  tier: DragonTierKey;
  tierLabel: DragonTierLabel;
  sigLabel: string;
  lbc: number;
  ztKind: ZtKind;
  M: number;
  T: number;
  P: number;
  R: number;
  net: number;
  sPct: number;
  gapOver: boolean;
  sectorRank: number | null;
  sectorCount: number | null;
  grade: AuctionGradeKey;
  gradeCn: string;
  action: AuctionActionLabel;
  tradable: boolean;
  types: string[];
  reasons: string[];
  snapBasis: '925_frozen' | 'open_reconstructed' | 't1_open_reconstructed';
  snapBasisLabel: string;
  dailyFeat: DailyFeatureMetrics | null;
};

export type IntradayTrackItem = {
  code: string;
  name: string;
  market: Market;
  price: number;
  open: number;
  high: number;
  low: number;
  pct: number;
  openPct: number | null;
  dropFromHighPct: number | null;
  volumeRatio: number;
  turnoverRate: number;
  amountYi: number;
  mvYi: number;
  industry: string;
  subIndustry: string;
  tier: DragonTierKey;
  tierLabel: DragonTierLabel;
  sigLabel: string;
  lbc: number;
  ztKind: ZtKind;
  q: number;
  qR: number;
  qG: number;
  qP: number;
  qBonus: number;
  qOk: boolean;
  zone6: number | null;
  zone6Label: string;
  events: string[];
  action: IntradayActionLabel;
  why: string;
  isLimit: boolean;
  stopLossHit: boolean;
  dailyFeat: DailyFeatureMetrics | null;
};

export type StrictGateCheck = {
  passed: number;
  total: number;
  items: Array<{
    key: string;
    label: string;
    status: 'ok' | 'warn' | 'bad' | 'info';
    detail: string;
  }>;
};

export type SecPartsBreakdown = {
  nm: string;
  zt: number;
  seal: number;
  rank: number | null;
  idx: number | null;
  cnt: number;
  score: number;
};

export type FinalDragonItem = {
  code: string;
  name: string;
  market: Market;
  price: number;
  pct: number;
  entityPct: number | null;
  mvYi: number;
  industry: string;
  subIndustry: string;
  tier: DragonTierKey;
  tierLabel: DragonTierLabel;
  sigLabel: string;
  grade: AuctionGradeKey;
  gradeCn: string;
  pzAction: IntradayActionLabel | null;
  sourcePath: '③+④' | '③';
  confirmed: boolean;
  lbc: number;
  ztKind: ZtKind;
  stage: StageInfo | null;
  strictGate: StrictGateCheck;
  scoreBreakdown: {
    sBH: number;
    sSEC: number | null;
    secW: number;
    sG: number;
    sSTG: number;
    sT: number;
    total: number;
    full: number;
  };
  secParts: SecPartsBreakdown | null;
  positionPct: number;
  rawPositionPct: number;
  cutReason: string;
  holdTrackDays: 6 | 10;
  stopRefPrice: number | null;
  prob6: Prob6Result | null;
  kangdie: number | null;
  dailyFeat: DailyFeatureMetrics | null;
  chanlunGraft?: ChanlunGraftTag | null;
};

export type NewsItem = {
  id: string;
  date: string;
  time: string;
  title: string;
  digest: string;
  dirs: string[];
  neg: boolean;
  src: string;
  srcId: string;
  url: string;
  weight: number;
  tags: string[];
  score: number;
};

export type NewsSourceStatus = {
  id: string;
  name: string;
  ok: boolean;
  count: number;
  error?: string;
};

export type NewsDirectionSectorFlow = {
  src: 'flow' | 'breadth';
  code?: string;
  name?: string;
  flowYuan?: number;
  ratioPct?: number | null;
  pct?: number | null;
  up: number;
  down: number;
  score: number;
};

export type NewsDirectionCandidate = {
  code: string;
  name: string;
  market: Market;
  price: number;
  pct: number;
  industry: string;
  poolBadges: string[];
  geneScore?: number;
  finalScore?: number;
};

export type NewsRatingDirection = {
  key: string;
  name: string;
  bk: string;
  level: NewsRatingLevel;
  levelCn: string;
  levelDesc: string;
  score: number;
  factors: {
    msg: number;
    us: number;
    bk: number;
    neg: number;
  };
  reasons: Array<{ k: string; v: string }>;
  usStocks: Array<{ code: string; name: string; pct: number }>;
  sectorFlow: NewsDirectionSectorFlow | null;
  refStocks: Array<{ code: string; name: string; pct: number | null }>;
  matchedDragons: NewsDirectionCandidate[];
  posNewsCount: number;
  negNewsCount: number;
  news: NewsItem[];
};

export type BacktestIcRow = {
  label: string;
  field: string;
  pooledIc: number;
  dailyIc: number;
  tStat: number;
  days: number;
  quantiles: [number, number, number, number, number];
  usage: string;
  verdict: string;
};

export type BacktestBucketRow = {
  label: string;
  samples: number;
  avgReturnPct: number;
  scoreText: string;
  note: string;
};

export type BacktestExitRow = {
  rule: string;
  samples: number;
  avgReturnPct: number;
  winRatePct: number | null;
  note: string;
  recommended?: boolean;
};

export type DragonHeadV2Snapshot = {
  version: 'v2';
  snapshotMode: DragonHeadV2SnapshotMode;
  degraded: boolean;
  modeLabel: string;
  modeDescription: string;
  asOf: string;
  generatedAt: string;
  shanghaiTime: string;
  quoteDateCn: string | null;
  quoteDateUs: string | null;
  policyAudit: PolicyAuditResult;
  sentiment: Bv2Sentiment;
  marketBreadthThrottle?: MarketBreadthThrottle;
  indices: MarketIndexQuote[];
  funnelStats: {
    scannedTotal: number;
    activeTradedTotal: number;
    flyCount: number;
    geneGate: number;
    preCount: number;
    seedCount: number;
    strongCount: number;
    startCount: number;
    auctionEvaluatedCount: number;
    auctionDragonCount: number;
    auctionWatchCount: number;
    auctionOutCount: number;
    intradayTrackCount: number;
    intradayChaseCount: number;
    intradayDropCount: number;
    finalCount: number;
    finalConfirmedCount: number;
    finalPositionUsedPct: number;
    finalPositionCapPct: number;
    dailyFeatCoveredCount: number;
    chanlunGraftCoveredCount?: number;
  };
  flyPool: SignalPoolStock[];
  prePool: SignalPoolStock[];
  auctionPool: AuctionGradeItem[];
  intradayPool: IntradayTrackItem[];
  finalPool: FinalDragonItem[];
  newsRating: {
    updatedAt: string;
    totalNewsCount: number;
    sources: NewsSourceStatus[];
    directions: NewsRatingDirection[];
  };
  backtestReference: {
    sampleWindow: string;
    sampleCount: number;
    tradingDays: number;
    icBoard: BacktestIcRow[];
    boardBuckets: BacktestBucketRow[];
    exitBoard: BacktestExitRow[];
  };
  upstreamStatus: {
    marketQuotes: { ok: boolean; source: string; count: number; error?: string };
    limitPools: { ok: boolean; source: string; ztCount: number; error?: string };
    dailyFeatures: { ok: boolean; source: string; count: number; error?: string };
    indices: { ok: boolean; source: string; count: number; error?: string };
    sectorFlows: { ok: boolean; source: string; count: number; error?: string };
    t1Freeze: { available: boolean; asOf: string | null; source: string };
  };
  warnings: string[];
};

export type PersistedT1FreezePacket = {
  schema: 1;
  asOf: string;
  generatedAt: string;
  quoteDateCn: string | null;
  scannedTotal: number;
  activeTradedTotal: number;
  sentiment: Bv2Sentiment;
  indices: MarketIndexQuote[];
  geneGate: number;
  flyPool: SignalPoolStock[];
  prePool: SignalPoolStock[];
  auctionPool: AuctionGradeItem[];
  intradayPool: IntradayTrackItem[];
  finalPool: FinalDragonItem[];
  dailyFeatures: Record<string, DailyFeatureMetrics>;
  chanlunGrafts?: Record<string, ChanlunGraftTag>;
  marketBreadthThrottle?: MarketBreadthThrottle;
  sectorFlows?: Record<string, NewsDirectionSectorFlow>;
};
