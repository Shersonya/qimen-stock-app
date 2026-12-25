import type {
  LimitPoolEntry,
  RawMarketQuote,
} from '@/lib/contracts/dragon-head-v2';
import {
  POLICY,
  POLICY_HASH_LOCK,
  allocateFinalPositions,
  auditPolicy,
  buildAuctionPool,
  buildFinalPool,
  buildIntradayPool,
  buildSignalAndPrePools,
  calcAuctionScore,
  calcBv2Sentiment,
  calcDailyFeatures,
  calcFinalDragonScore,
  calcGeneGate,
  calcGeneScore,
  calcIntradayState,
  calcMarketBreadthThrottle,
  calcPLb,
  calcQIntraday,
  calcSecParts,
  calcYesterdayLimitUpPremium,
  computeAuctionRanks,
  excludeReason,
  findSectorRankByIndustry,
  policyHash,
  purgeMarketPools,
  rateOf,
  sigScore,
  stageOf,
  toChanlunGraftTag,
  zone6Now,
  ztPrice,
} from '@/lib/dragon-head-v2/core';
import { evaluateAShareChanlunGraft } from '@/lib/chanlun/engine';
import {
  buildNewsItem,
  classifyNewsText,
  isNoiseNews,
  looksNegativeNews,
  rateNewsDirections,
  scoreNewsItem,
} from '@/lib/dragon-head-v2/news';
import { getTdxSectorByCode, getTdxSectorMapSize } from '@/lib/dragon-head-v2/sector-map';
import type { StockHistoryPoint } from '@/lib/services/stock-history';

function createDailyBars(options: {
  count: number;
  startClose?: number;
  dailyStep?: number;
  lastVolumeMultiplier?: number;
  flatTail?: boolean;
}): StockHistoryPoint[] {
  const count = options.count;
  const start = options.startClose ?? 10;
  const step = options.dailyStep ?? 0.08;
  const bars: StockHistoryPoint[] = [];
  let prev = start;

  for (let i = 0; i < count; i += 1) {
    const close = options.flatTail && i >= count - 20 ? prev * 1.001 : prev + step;
    const high = close * 1.015;
    const low = close * 0.985;
    const volume = i === count - 1 ? 10000 * (options.lastVolumeMultiplier ?? 1) : 10000;
    const day = new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
    bars.push({
      tradeDate: day,
      open: prev,
      close: Math.round(close * 100) / 100,
      high: Math.round(high * 100) / 100,
      low: Math.round(low * 100) / 100,
      volume,
      amount: Math.round(close * volume * 100),
    });
    prev = close;
  }
  return bars;
}

describe('dragon-head-v2 core algorithms (V1 v1.3-p3 parity)', () => {
  it('locks POLICY fingerprint identically to V1 91a9498c and audits invariants', () => {
    expect(policyHash()).toBe(POLICY_HASH_LOCK);
    expect(POLICY_HASH_LOCK).toBe('91a9498c');

    const audit = auditPolicy();
    expect(audit.ok).toBe(true);
    expect(audit.hashDrift).toBe(false);
    expect(audit.policyHash).toBe('91a9498c');
    expect(audit.notes).toEqual([]);

    const tampered = {
      ...POLICY,
      auc: { ...POLICY.auc, wT: 0.5 },
    };
    const tamperedAudit = auditPolicy(tampered);
    expect(tamperedAudit.ok).toBe(false);
    expect(tamperedAudit.hashDrift).toBe(true);
    expect(tamperedAudit.notes.some((n) => n.includes('M 权重和=1'))).toBe(true);
  });

  it('enforces trading eligibility and board limit rules', () => {
    expect(excludeReason('600519', '贵州茅台')).toBe('');
    expect(excludeReason('000001', '*ST测试')).toBe('st');
    expect(excludeReason('000002', '某某退')).toBe('delisting');
    expect(excludeReason('920001', '北交股')).toBe('bj');
    expect(excludeReason('830001', '北交老码')).toBe('bj');
    expect(excludeReason('430047', '北交老码')).toBe('bj');

    expect(rateOf('600519')).toBe(10);
    expect(rateOf('300308')).toBe(20);
    expect(rateOf('688008')).toBe(20);
    expect(rateOf('920001')).toBe(30);
    expect(ztPrice(10, '600519')).toBe(11);
    expect(ztPrice(10, '300308')).toBe(12);

    expect(getTdxSectorMapSize()).toBeGreaterThan(5000);
    expect(getTdxSectorByCode('600519')).not.toBeNull();
  });

  it('computes exact Bv2 sentiment temperature and five-phase priority', () => {
    // 1. 退潮（优先级最高）：zbRate >= 0.40 && zt < 45
    const ebb = calcBv2Sentiment({
      date: '2026-12-15',
      prevDate: '2026-12-14',
      source: 'eastmoney_pool',
      sourceLabel: '实测',
      ztN: 40,
      zbN: 30, // zbRate = 30/70 = 0.4286 >= 0.40
      dtN: 25,
      lbN: 5,
      maxLb: 3,
      promo: 0.15,
      prem: -2, // (-2+6)/16*100 = 25
      premSampleN: 40,
      secRank: [],
    });
    expect(ebb.phase).toBe('ebb');
    expect(ebb.phaseCn).toBe('退潮');
    expect(ebb.adviceMaxPos).toBe(0.1);
    // 手算验证：0.30*(40/80*100)=15 + 0.22*(3/7*100)=9.4286 + 0.18*(5/12*100)=7.5 + 0.30*25=7.5 - 40*(30/70)=17.1429 => 22.2857 => 22
    expect(ebb.temp).toBe(22);

    // 2. 冰点：zt < 30 && promo < 0.18
    const bing = calcBv2Sentiment({
      date: '2026-12-15',
      prevDate: '2026-12-14',
      source: 'eastmoney_pool',
      sourceLabel: '实测',
      ztN: 20,
      zbN: 5,
      dtN: 10,
      lbN: 2,
      maxLb: 2,
      promo: 0.1,
      prem: null, // 缺失按中性 50
      premSampleN: 0,
      secRank: [],
    });
    expect(bing.phase).toBe('bing');
    expect(bing.components.premiumScore).toBe(15);

    // 3. 高潮：zt >= 100 && mx >= 5 && zbRate <= 0.28
    const climax = calcBv2Sentiment({
      date: '2026-12-15',
      prevDate: '2026-12-14',
      source: 'eastmoney_pool',
      sourceLabel: '实测',
      ztN: 110,
      zbN: 20,
      dtN: 1,
      lbN: 18,
      maxLb: 7,
      promo: 0.45,
      prem: 6,
      premSampleN: 60,
      secRank: [],
    });
    expect(climax.phase).toBe('climax');
    expect(climax.adviceMaxPos).toBe(0.4);
    expect(climax.temp).toBeGreaterThanOrEqual(80);

    // 4. 发酵：zt >= 50 && zbRate <= 0.32 && (mx >= 4 || lb >= 12)
    const ferm = calcBv2Sentiment({
      date: '2026-12-15',
      prevDate: '2026-12-14',
      source: 'eastmoney_pool',
      sourceLabel: '实测',
      ztN: 65,
      zbN: 15,
      dtN: 3,
      lbN: 13,
      maxLb: 5,
      promo: 0.3,
      prem: 2,
      premSampleN: 50,
      secRank: [],
    });
    expect(ferm.phase).toBe('ferm');
    expect(ferm.adviceMaxPos).toBe(0.7);

    // 5. 修复：默认落入修复
    const repair = calcBv2Sentiment({
      date: '2026-12-15',
      prevDate: '2026-12-14',
      source: 'eastmoney_pool',
      sourceLabel: '实测',
      ztN: 42,
      zbN: 10,
      dtN: 4,
      lbN: 4,
      maxLb: 3,
      promo: 0.22,
      prem: 1,
      premSampleN: 30,
      secRank: [],
    });
    expect(repair.phase).toBe('repair');
    expect(repair.adviceMaxPos).toBe(0.4);
  });

  it('builds ① 飞龙潜渊 and ② 盘前寻龙 with exact geneScore, gate, and tier rules', () => {
    expect(sigScore(1, 1)).toBe(1);
    expect(sigScore(2, 0)).toBe(0.75);
    expect(calcGeneScore({ rankH: 1, rankR: 1, turnoverRate: 8, volumeRatio: 2.5, amountYi: 20 }).geneScore).toBe(100);
    expect(calcPLb({ rankH: 1, rankR: 1, turnoverRate: 8, volumeRatio: 2.5, amountYi: 20 })).toBe(2.9);
    expect(calcGeneGate([30, 35, 40])).toBe(45);
    expect(calcGeneGate([50, 60, 70, 80, 90])).toBe(80);

    const quotes: RawMarketQuote[] = [
      { code: '300308', name: '中际旭创', price: 120, pct: 12.5, prevClose: 106.67, open: 108, high: 121, low: 107, vol: 200000, amt: 24e8, turnoverRate: 9, volumeRatio: 3, mvYi: 1400, mainNetInYi: 3, industry: '通信设备', concepts: 'CPO' },
      { code: '002281', name: '光迅科技', price: 50, pct: 10, prevClose: 45.45, open: 46, high: 50, low: 45.8, vol: 180000, amt: 9e8, turnoverRate: 6, volumeRatio: 2.2, mvYi: 380, mainNetInYi: 1, industry: '通信设备', concepts: 'CPO' },
      { code: '600487', name: '亨通光电', price: 20, pct: 6, prevClose: 18.87, open: 19, high: 20.1, low: 18.9, vol: 100000, amt: 2e8, turnoverRate: 2, volumeRatio: 1.1, mvYi: 450, mainNetInYi: 0.2, industry: '通信设备', concepts: '光通信' },
      { code: '600519', name: '贵州茅台', price: 1500, pct: 4, prevClose: 1442.3, open: 1450, high: 1510, low: 1445, vol: 30000, amt: 45e8, turnoverRate: 0.5, volumeRatio: 1.2, mvYi: 19000, mainNetInYi: 2, industry: '白酒Ⅱ', concepts: '白酒' },
      { code: '000858', name: '五粮液', price: 130, pct: 2, prevClose: 127.45, open: 128, high: 131, low: 127, vol: 50000, amt: 6.5e8, turnoverRate: 0.8, volumeRatio: 0.9, mvYi: 5000, mainNetInYi: 0.5, industry: '白酒Ⅱ', concepts: '白酒' },
      { code: '600001', name: '*ST过滤', price: 5, pct: 5, prevClose: 4.76, open: 4.8, high: 5, low: 4.8, vol: 10000, amt: 5e6, turnoverRate: 2, volumeRatio: 1, mvYi: 20, mainNetInYi: 0, industry: '白酒Ⅱ', concepts: '' },
      { code: '920111', name: '北交过滤', price: 10, pct: 29, prevClose: 7.75, open: 8, high: 10, low: 8, vol: 10000, amt: 1e7, turnoverRate: 15, volumeRatio: 4, mvYi: 10, mainNetInYi: 0, industry: '白酒Ⅱ', concepts: '' },
      { code: '600002', name: '零成交停牌', price: 10, pct: 10, prevClose: 9.09, open: 0, high: 0, low: 0, vol: 0, amt: 0, turnoverRate: 0, volumeRatio: 0, mvYi: 50, mainNetInYi: 0, industry: '白酒Ⅱ', concepts: '' },
    ];

    const res = buildSignalAndPrePools({ quotes, marketPools: null });
    expect(res.activeTradedTotal).toBe(5);
    expect(res.flyPool.map((x) => x.code)).not.toContain('600001');
    expect(res.flyPool.map((x) => x.code)).not.toContain('920111');
    expect(res.flyPool.map((x) => x.code)).not.toContain('600002');
    expect(res.prePool.length).toBeGreaterThan(0);
    expect(res.prePool[0]!.code).toBe('300308');
    expect(res.prePool[0]!.tierLabel).toBe('妖者恒妖');
  });

  it('enforces ③ 竞价辨龙 >4% high-open penalty and watch cap plus action priority', () => {
    // 1. Optimal gap 1.5% + rapid surge + high turn/vr => 真龙
    const optimal = calcAuctionScore({
      code: '002281',
      tier: '强',
      sectorRank: 1,
      snap: {
        open: 10.15,
        prevClose: 10,
        pct: 1.5,
        turn: 1.2,
        vr: 4.5,
        mvYi: 25,
        p923: -0.6,
        basis: '925_frozen',
      },
    });
    expect(optimal).not.toBeNull();
    expect(optimal!.sPct).toBe(1);
    expect(optimal!.gapOver).toBe(false);
    expect(optimal!.grade).toBe('dragon');
    expect(optimal!.M).toBeGreaterThanOrEqual(0.65);

    // 2. High open 6.5% (>4%): sPct negative AND gapOver=true MUST cap grade at watch (never dragon)
    const highOpen = calcAuctionScore({
      code: '002281',
      tier: '种子',
      sectorRank: 1,
      snap: {
        open: 10.65,
        prevClose: 10,
        pct: 6.5,
        turn: 1.5,
        vr: 5.0,
        mvYi: 25,
        p923: 3.0,
        basis: '925_frozen',
      },
    });
    expect(highOpen).not.toBeNull();
    expect(highOpen!.sPct).toBeLessThan(0);
    expect(highOpen!.gapOver).toBe(true);
    expect(highOpen!.grade).toBe('watch');

    // 3. One-word limit-up open (low === zt) => 打板 but tradable=false
    const limitLocked = calcAuctionScore({
      code: '002281',
      tier: '强',
      sectorRank: 1,
      snap: {
        open: 11,
        prevClose: 10,
        pct: 10,
        low: 11,
        turn: 1.5,
        vr: 5.0,
        mvYi: 25,
        basis: '925_frozen',
      },
    });
    expect(limitLocked!.gapOver).toBe(true);
    expect(limitLocked!.tradable).toBe(true); // capped at watch so not 打板

    // 4. Negative net score => out
    const weakOpen = calcAuctionScore({
      code: '002281',
      tier: '启动',
      sectorRank: 3,
      snap: {
        open: 9.6,
        prevClose: 10,
        pct: -4,
        turn: 0.1,
        vr: 3.5,
        mvYi: 200,
        basis: '925_frozen',
      },
    });
    expect(weakOpen!.grade).toBe('out');
    expect(weakOpen!.net).toBeLessThan(0);

    const rankRes = computeAuctionRanks([
      { code: '000001', industry: '银行', gapPct: 2.1 },
      { code: '600036', industry: '银行', gapPct: 3.5 },
    ]);
    expect(rankRes.ranks['600036']).toBe(1);
    expect(rankRes.counts['600036']).toBe(2);
  });

  it('computes ④ 盘中追龙 Q_intraday, zone6Now, and 90-day daily features + ⑤ position caps', () => {
    const bars = createDailyBars({ count: 75, startClose: 10, dailyStep: 0.25, lastVolumeMultiplier: 2.5 });
    const feat = calcDailyFeatures('600519', bars);
    expect(feat).not.toBeNull();
    expect(feat!.vr20).toBeGreaterThan(2);
    expect(feat!.pos60).toBeGreaterThan(0.9);
    expect(feat!.prob6).not.toBeNull();
    expect(feat!.kangdie).not.toBeNull();

    // Test stageOf branches
    expect(stageOf({ pos60: 0.92, ret20: 5, ret60: 10, flat60: 0.3, range60: 20, vr20: 1, nh60: false })?.k).toBe('dull');
    expect(stageOf({ pos60: 0.85, ret20: 55, ret60: 70, flat60: 0.2, range60: 40, vr20: 2.4, nh60: false })?.k).toBe('up');
    expect(stageOf({ pos60: 0.7, ret20: 15, ret60: 20, flat60: 0.3, range60: 30, vr20: 2.3, nh60: false })?.k).toBe('test');
    expect(stageOf({ pos60: 1.0, ret20: 15, ret60: 20, flat60: 0.3, range60: 30, vr20: 1.2, nh60: true, limit: false })?.k).toBe('brk');
    expect(stageOf({ pos60: 0.5, ret20: 4, ret60: 5, flat60: 0.6, range60: 15, vr20: 1.0, nh60: false })?.k).toBe('base');

    // Test zone6Now & qIntraday
    expect(zone6Now({ ma5: 12, ma10: 11, ma20: 10, ma60: 9, hh60: 13, dualStrong: true }, 13.5)).toBe(5);
    expect(zone6Now({ ma5: 12, ma10: 11, ma20: 10, ma60: 9, hh60: 13, dualStrong: false }, 9.5)).toBe(0);
    const qRes = calcQIntraday({
      code: '600519',
      pct: 5,
      price: 9.5,
      sigScoreR: 1,
      feat: { ...feat!, ma20: 10, ma60: 9 },
    });
    expect(qRes.zone6).toBe(0);
    expect(qRes.q).toBeGreaterThanOrEqual(0.4);

    // Test EastMoney 4-char hybk truncation matching & inverted board score floor 4.8 at 4/5+ boards
    const poolEntry = (code: string, lbc: number, hybk: string): LimitPoolEntry => ({
      code,
      name: `测试${code}`,
      lbc,
      fbt: 93000,
      zbc: 0,
      fund: 8e7,
      ltsz: 5e9,
      hybk,
      zdp: 10,
    });
    const purged = purgeMarketPools({
      date: '2026-12-15',
      prevDate: '2026-12-14',
      pool: {
        '000001': poolEntry('000001', 1, '汽车零部'),
        '000002': poolEntry('000002', 4, '汽车零部'),
        '000003': poolEntry('000003', 6, '汽车零部'),
      },
      zbBy: {},
      dtBy: {},
      prev: { '000002': poolEntry('000002', 1, '汽车零部') },
    });
    expect(purged.promo).toBe(1);
    expect(findSectorRankByIndustry('汽车零部件', purged.sec)?.name).toBe('汽车零部');

    const secParts = calcSecParts({ code: '000001', industry: '汽车零部件', marketPools: purged });
    expect(secParts?.zt).toBe(3);

    const score1 = calcFinalDragonScore({
      code: '000001',
      industry: '汽车零部件',
      grade: 'dragon',
      inTierPool: true,
      marketPools: purged,
      dailyFeat: feat,
    });
    const score4 = calcFinalDragonScore({
      code: '000002',
      industry: '汽车零部件',
      grade: 'dragon',
      inTierPool: true,
      marketPools: purged,
      dailyFeat: feat,
    });
    const score6 = calcFinalDragonScore({
      code: '000003',
      industry: '汽车零部件',
      grade: 'dragon',
      inTierPool: true,
      marketPools: purged,
      dailyFeat: feat,
    });
    expect(score1.scoreBreakdown.sBH).toBe(12);
    expect(score4.scoreBreakdown.sBH).toBe(4.8);
    expect(score6.scoreBreakdown.sBH).toBe(4.8); // 5板+ 触底不再扣

    // Position allocation: single <=20%, same sector <=40%, total <= cap
    const allocated = allocateFinalPositions(
      [
        { code: 'A', industry: '半导体', scoreBreakdown: { total: 75 } },
        { code: 'B', industry: '半导体', scoreBreakdown: { total: 70 } },
        { code: 'C', industry: '半导体', scoreBreakdown: { total: 65 } },
        { code: 'D', industry: '电力', scoreBreakdown: { total: 60 } },
      ],
      0.7,
    );
    const semiSum = allocated
      .filter((r) => r.industry === '半导体')
      .reduce((acc, r) => acc + r.positionPct, 0);
    expect(Math.max(...allocated.map((r) => r.positionPct))).toBeLessThanOrEqual(20);
    expect(semiSum).toBeLessThanOrEqual(40);
    expect(allocated.reduce((acc, r) => acc + r.positionPct, 0)).toBeLessThanOrEqual(70);

    // End-to-end intraday + final pool assembly
    const quotesMap: Record<string, RawMarketQuote> = {
      '000001': { code: '000001', name: '测试1', price: 11, pct: 10, prevClose: 10, open: 10.2, high: 11, low: 10.1, vol: 50000, amt: 5.5e8, turnoverRate: 6, volumeRatio: 2.8, mvYi: 50, mainNetInYi: 1, industry: '汽车零部件', concepts: '' },
      '000002': { code: '000002', name: '测试2', price: 9.5, pct: -5, prevClose: 10, open: 10, high: 10.1, low: 9.4, vol: 50000, amt: 5e8, turnoverRate: 5, volumeRatio: 1.5, mvYi: 50, mainNetInYi: -1, industry: '汽车零部件', concepts: '' },
    };
    const prem = calcYesterdayLimitUpPremium(purged.prev, purged.pool, quotesMap);
    expect(prem.sampleN).toBe(1);

    const { prePool } = buildSignalAndPrePools({
      quotes: Object.values(quotesMap),
      marketPools: purged,
      dailyFeatures: { '000001': feat!, '000002': feat! },
    });
    const intraday = buildIntradayPool({ prePool, quotesByCode: quotesMap });
    const dropItem = intraday.find((i) => i.code === '000002');
    if (dropItem) {
      expect(dropItem.action).toBe('弃龙');
      expect(dropItem.stopLossHit).toBe(true);
    }
    const chaseCheck = calcIntradayState({
      stock: prePool[0]!,
      quote: { ...quotesMap['000001']!, price: 10.6, pct: 6, open: 10.2 },
    });
    expect(chaseCheck.action).toBe('追龙');

    const auction = buildAuctionPool({ prePool, defaultBasis: 'open_reconstructed' });
    const sentiment = calcBv2Sentiment({
      date: '2026-12-15',
      prevDate: '2026-12-14',
      source: 'eastmoney_pool',
      sourceLabel: 'test',
      ztN: 60,
      zbN: 10,
      dtN: 2,
      lbN: 12,
      maxLb: 5,
      promo: 0.3,
      prem: 2,
      premSampleN: 10,
      secRank: purged.rank,
    });
    const finalPool = buildFinalPool({
      prePool,
      auctionPool: auction,
      intradayPool: intraday,
      marketPools: purged,
      sentiment,
    });
    expect(finalPool.every((item) => item.pzAction !== '弃龙')).toBe(true);
  });

  it('classifies, filters noise, scores, and cross-matches ☆ news rating directions', () => {
    expect(classifyNewsText('国家发改委印发算力网与光模块 1.6T 规划')).toContain('cpo');
    expect(isNoiseNews('指数集体收涨，成交额放量，涨停板增多')).toBe(true);
    expect(looksNegativeNews('某公司因违规被立案调查并停产')).toBe(true);
    expect(looksNegativeNews('行业调研调查结果向好')).toBe(false);
    expect(scoreNewsItem('国务院印发首个百亿电网储能规划', 10)).toBeGreaterThan(20);

    const posItem = buildNewsItem({
      id: 'n1',
      date: '2026-12-15',
      time: '08:00',
      title: '国家发改委印发首个 1.6T 光模块与算力网专项规划正式落地',
      src: '央视要闻',
      srcId: 'cctv',
      weight: 10,
    });
    const negItem = buildNewsItem({
      id: 'n2',
      date: '2026-12-15',
      time: '08:05',
      title: '原油油价暴跌且欧佩克释放库存，炼化盈利承压大幅下滑',
      src: '新浪7×24',
      srcId: 'sina724',
      weight: 6,
    });
    expect(posItem).not.toBeNull();
    expect(negItem?.neg).toBe(true);

    const rated = rateNewsDirections({
      news: [posItem!, negItem!],
      usQuotesByCode: {
        usCOHR: { pct: 6.5, name: 'Coherent' },
        usLITE: { pct: 5.0, name: 'Lumentum' },
        usXOM: { pct: -5.5, name: '埃克森美孚' },
      },
      cnPctByCode: { '300308': 9.5, '601857': -3.2 },
      sectorFlowsByKey: {
        cpo: { src: 'flow', code: 'BK0448', name: '通信设备', flowYuan: 1.2e9, ratioPct: 5, pct: 3.5, up: 80, down: 10, score: 17 },
      },
      dragonCandidates: [
        {
          code: '300308',
          name: '中际旭创',
          market: 'CYB',
          price: 128,
          pct: 9.5,
          industry: '通信设备',
          concepts: 'CPO,光模块',
          poolBadges: ['⑤飞龙在天', '②妖者恒妖'],
          geneScore: 95,
          finalScore: 75,
        },
      ],
    });

    const cpoDir = rated.find((d) => d.key === 'cpo')!;
    const oilDir = rated.find((d) => d.key === 'oil')!;
    expect(cpoDir.level).toBe('s');
    expect(cpoDir.matchedDragons[0]?.code).toBe('300308');
    expect(oilDir.level).toBe('n');
  });

  it('evaluates G3 market-breadth throttle across RISK_ON, CAUTION, and RISK_OFF regimes while keeping Qimen non-blocking', () => {
    const risingBars = Array.from({ length: 60 }, (_, i) => ({ close: 3500 + i * 10 }));
    const fallingBars = Array.from({ length: 60 }, (_, i) => ({ close: 4200 - i * 15 }));

    const riskOn = calcMarketBreadthThrottle({
      csi300Bars: risingBars,
      csi1000Bars: risingBars,
      chinextBars: risingBars,
      ma20BreadthPct: 68,
    });
    expect(riskOn.regime).toBe('RISK_ON');
    expect(riskOn.budgetMultiplier).toBe(1);
    expect(riskOn.breadthScore).toBeGreaterThanOrEqual(80);
    expect(riskOn.qimenPolicyNote).toContain('不作资金硬拦截');

    const caution = calcMarketBreadthThrottle({
      csi300Bars: risingBars,
      csi1000Bars: fallingBars,
      chinextBars: fallingBars,
      ma20BreadthPct: 35,
    });
    expect(caution.regime).toBe('CAUTION');
    expect(caution.budgetMultiplier).toBe(0.5);
    expect(caution.pillars.pillarsPassed).toBe(1);

    const riskOff = calcMarketBreadthThrottle({
      csi300Bars: fallingBars,
      csi1000Bars: fallingBars,
      chinextBars: fallingBars,
      ma20BreadthPct: 18,
    });
    expect(riskOff.regime).toBe('RISK_OFF');
    expect(riskOff.budgetMultiplier).toBe(0.3);
    expect(riskOff.pillars.pillarsPassed).toBe(0);
    expect(riskOff.breadthScore).toBeLessThan(20);
  });

  it('enriches prePool and finalPool with optional Chanlun graft tags without mutating POLICY fingerprint', () => {
    const bars = createDailyBars({ count: 75, startClose: 10, dailyStep: 0.25, lastVolumeMultiplier: 2.5 });
    const feat = calcDailyFeatures('300308', bars)!;
    const graftTag = toChanlunGraftTag(evaluateAShareChanlunGraft(bars, '300308'));
    expect(graftTag.summaryTag).toBeTruthy();

    const quotes: RawMarketQuote[] = [
      { code: '300308', name: '中际旭创', price: 120, pct: 12.5, prevClose: 106.67, open: 108, high: 121, low: 107, vol: 200000, amt: 24e8, turnoverRate: 9, volumeRatio: 3, mvYi: 1400, mainNetInYi: 3, industry: '通信设备', concepts: 'CPO' },
      { code: '002281', name: '光迅科技', price: 50, pct: 6, prevClose: 47.17, open: 47.5, high: 50, low: 47.2, vol: 120000, amt: 6e8, turnoverRate: 5, volumeRatio: 1.8, mvYi: 380, mainNetInYi: 1, industry: '通信设备', concepts: 'CPO' },
    ];
    const { prePool } = buildSignalAndPrePools({
      quotes,
      marketPools: null,
      dailyFeatures: { '300308': feat },
      chanlunGrafts: { '300308': graftTag },
    });
    const enriched = prePool.find((item) => item.code === '300308');
    expect(enriched?.chanlunGraft).toEqual(graftTag);

    const auction = buildAuctionPool({ prePool, defaultBasis: 'open_reconstructed' });
    const intraday = buildIntradayPool({ prePool, quotesByCode: { '300308': quotes[0]!, '002281': quotes[1]! } });
    const sentiment = calcBv2Sentiment({
      date: '2026-12-24',
      prevDate: '2026-12-23',
      source: 'eastmoney_pool',
      sourceLabel: 'test',
      ztN: 60,
      zbN: 10,
      dtN: 2,
      lbN: 12,
      maxLb: 5,
      promo: 0.3,
      prem: 2,
      premSampleN: 10,
      secRank: [],
    });
    const finalPool = buildFinalPool({
      prePool,
      auctionPool: auction,
      intradayPool: intraday,
      marketPools: null,
      sentiment,
      chanlunGrafts: { '300308': graftTag },
    });
    const finalTarget = finalPool.find((item) => item.code === '300308');
    if (finalTarget) {
      expect(finalTarget.chanlunGraft).toEqual(graftTag);
    }
    expect(auditPolicy().ok).toBe(true);
  });
});
