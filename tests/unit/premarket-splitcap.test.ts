import type { AShareV3SentimentEvaluation } from '@/lib/chanlun/backtest';
import type { DragonHeadV2Snapshot } from '@/lib/contracts/dragon-head-v2';
import {
  PREMARKET_QIMEN_POLICY_LABEL,
  buildPremarketSplitCapFromDragonSnapshot,
  buildPremarketSplitCapWatchlist,
  buildV3EmotionBudgetPlan,
  computePremarketQimen0930,
  formatPremarketWatchlistMarkdown,
  getDemoPremarketSplitCapReport,
  isPremarketLimitUp,
  isPremarketStOrDelisted,
  mapIndustryToWuXing,
  resolveNextTradingWeekday,
  type PremarketCandidateInput,
} from '@/lib/premarket/splitcap';
import { getSharedT1Freeze } from '@/lib/services/dragon-head-v2-t1';
import { auditPolicy, BACKTEST_REFERENCE } from '@/lib/dragon-head-v2/core';

function makeV3Sentiment(
  overrides: Partial<AShareV3SentimentEvaluation> = {},
): AShareV3SentimentEvaluation {
  return {
    date: '2026-12-25',
    state: 'MAIN_UP',
    stateCn: '主升',
    mainBull: true,
    smallBull: true,
    ownBoardBull: true,
    allow10: true,
    allow20: true,
    allowOwnTrend: true,
    allowIceB1: false,
    bearFreeze: false,
    highDiv: false,
    slotMult: 1,
    budget: 1,
    regimeBudgetPct: 100,
    recommendedMaxSlots: 8,
    recommendedSlots: 8,
    pctAboveMa20: 0.64,
    dBreadth5: 0.08,
    limitUpCount: 72,
    limitDownCount: 4,
    explodedCount: 15,
    blastRate1d: 0.17,
    blastRate3d: 0.19,
    yestLuPrem1d: 0.025,
    yestLuPrem3d: 0.022,
    maxHeight: 5,
    isProxyTelemetry: false,
    ...overrides,
  };
}

function makeCandidate(
  overrides: Partial<PremarketCandidateInput> & Pick<PremarketCandidateInput, 'code' | 'name'>,
): PremarketCandidateInput {
  return {
    market: overrides.code.startsWith('68')
      ? 'STAR'
      : overrides.code.startsWith('30')
        ? 'CYB'
        : overrides.code.startsWith('6')
          ? 'SH'
          : 'SZ',
    asOfDate: '2026-12-25',
    close: 20,
    prevClose: 19.6,
    pctChg: 2.04,
    mvYi: 65,
    avgAmt20Yi: 3.2,
    industry: '通用设备',
    subIndustry: '通用设备',
    ztKind: 'none',
    lbc: 0,
    ret20Pct: 14,
    pos60: 0.7,
    vr20: 0.9,
    ma10: 19.2,
    ma20: 18.4,
    geneScore: 75,
    lt20: 1,
    ...overrides,
  };
}

describe('Premarket Split-Cap & 09:30 Qimen Engine', () => {
  it('strictly excludes all ST / *ST / SST / PT / 退市 stocks (ST=0 invariant)', () => {
    expect(isPremarketStOrDelisted('ST东时')).toBe(true);
    expect(isPremarketStOrDelisted('*ST景峰')).toBe(true);
    expect(isPremarketStOrDelisted('SST前锋')).toBe(true);
    expect(isPremarketStOrDelisted('PT水仙')).toBe(true);
    expect(isPremarketStOrDelisted('退市海越')).toBe(true);
    expect(isPremarketStOrDelisted('恒立液压')).toBe(false);

    const candidates: PremarketCandidateInput[] = [
      makeCandidate({ code: '000001', name: 'ST测试一', mvYi: 500, pctChg: 2.1 }),
      makeCandidate({ code: '000002', name: '*ST测试二', mvYi: 40, pctChg: 1.5 }),
      makeCandidate({ code: '000003', name: '退市测试三', mvYi: 35, pctChg: -1.2 }),
      makeCandidate({ code: '000004', name: 'PT测试四', mvYi: 42, pctChg: 0.8 }),
      makeCandidate({ code: '601100', name: '恒立液压', mvYi: 1050, pctChg: 2.4, industry: '工程机械' }),
      makeCandidate({ code: '300308', name: '中际旭创', mvYi: 1420, pctChg: 6.1, industry: '通信设备' }),
      makeCandidate({ code: '603080', name: '新疆火炬', mvYi: 36, pctChg: -2.8, industry: '燃气Ⅱ' }),
      makeCandidate({ code: '603200', name: '上海洗霸', mvYi: 76, pctChg: 3.9, industry: '环境治理' }),
      makeCandidate({ code: '300488', name: '恒锋工具', mvYi: 56, pctChg: 0.7, industry: '通用设备' }),
    ];

    const report = buildPremarketSplitCapWatchlist({
      candidates,
      asOfDate: '2026-12-25',
      chartDate: '2026-12-31',
      v3Sentiment: makeV3Sentiment(),
    });

    expect(report.audit.stCount).toBe(0);
    expect(report.audit.excludedStCount).toBe(4);
    for (const item of [...report.largeCapPool, ...report.smallCapAmbushPool]) {
      expect(isPremarketStOrDelisted(item.name)).toBe(false);
    }
  });

  it('enforces strict non-limit-up and pctChg < +5% invariant for Mid/Small-Cap ambush pool', () => {
    expect(isPremarketLimitUp({ code: '002467', pctChg: 10.0, ztKind: 'none' })).toBe(true);
    expect(isPremarketLimitUp({ code: '300488', pctChg: 19.9, ztKind: 'none' })).toBe(true);
    expect(isPremarketLimitUp({ code: '300488', pctChg: 4.5, ztKind: 'zt' })).toBe(true);
    expect(
      isPremarketLimitUp({ code: '300488', pctChg: 3.2, ztKind: 'none', limitUpLocked: true }),
    ).toBe(true);
    expect(isPremarketLimitUp({ code: '300488', pctChg: 4.99, ztKind: 'none' })).toBe(false);

    const candidates: PremarketCandidateInput[] = [
      // Large-Cap top 30% (>= ~200yi)
      makeCandidate({ code: '601100', name: '恒立液压', mvYi: 1050, pctChg: 7.2, industry: '工程机械' }),
      makeCandidate({ code: '300308', name: '中际旭创', mvYi: 1420, pctChg: 8.5, industry: '通信设备' }),
      makeCandidate({ code: '688017', name: '绿的谐波', mvYi: 540, pctChg: -1.8, industry: '自动化设备' }),
      // Mid/Small-Cap rejected (>= +5% or limit-up)
      makeCandidate({ code: '002001', name: '刚好五点', mvYi: 55, pctChg: 5.0, industry: '化学制品' }),
      makeCandidate({ code: '002002', name: '追高过热', mvYi: 60, pctChg: 7.4, industry: '半导体' }),
      makeCandidate({ code: '002003', name: '主板涨停', mvYi: 48, pctChg: 10.02, ztKind: 'zt', industry: '光伏设备' }),
      makeCandidate({ code: '300004', name: '创业涨停', mvYi: 52, pctChg: 20.0, ztKind: 'zt', industry: '软件开发' }),
      makeCandidate({
        code: '002005',
        name: '锁板标记',
        mvYi: 45,
        pctChg: 3.2,
        chanlunGraft: {
          latestBuyType: '2',
          latestBuyDate: '2026-12-25',
          signalAgeDays: 0,
          pivotStopPx: 18,
          stopWidthPct: 6,
          trendDefensePx: 17.8,
          limitUpLocked: true,
          firstYinPullback: false,
          zgBreakout: false,
          graftVerdict: 'ACTIONABLE',
          summaryTag: '二买',
        },
      }),
      // Mid/Small-Cap valid (< +5% & non-limit-up)
      makeCandidate({ code: '603200', name: '边界合法', mvYi: 76, pctChg: 4.99, industry: '环境治理' }),
      makeCandidate({ code: '603080', name: '首阴回踩', mvYi: 36, pctChg: -3.86, industry: '燃气Ⅱ' }),
    ];

    const report = buildPremarketSplitCapWatchlist({
      candidates,
      asOfDate: '2026-12-25',
      chartDate: '2026-12-31',
      v3Sentiment: makeV3Sentiment(),
    });

    expect(report.audit.smallCapRejectedLimitOrHotCount).toBe(5);
    expect(report.smallCapAmbushPool.map((item) => item.code).sort()).toEqual(['603080', '603200']);
    for (const item of report.smallCapAmbushPool) {
      expect(item.pctChg).toBeLessThan(5);
      expect(item.isLimitUp).toBe(false);
    }
    // Large-Cap right-side momentum is allowed to keep strong >= +5% leaders
    expect(report.largeCapPool.some((item) => item.code === '300308' && item.pctChg >= 5)).toBe(true);
  });

  it('enforces Shenwan Level-1 sector de-crowding cap cleanly across maxPerSector settings', () => {
    const candidates: PremarketCandidateInput[] = [
      // Large-cap anchors
      makeCandidate({ code: '601100', name: '大盘甲', mvYi: 1200, pctChg: 2.1, industry: '电力' }),
      makeCandidate({ code: '600578', name: '大盘乙', mvYi: 900, pctChg: 1.5, industry: '银行Ⅱ' }),
      makeCandidate({ code: '300308', name: '大盘丙', mvYi: 1400, pctChg: 4.0, industry: '通信设备' }),
      // 5 small-cap stocks ALL mapping to Shenwan L1 "电子" (火)
      makeCandidate({ code: '300101', name: '芯片一', mvYi: 50, pctChg: 1.2, industry: '半导体', geneScore: 95 }),
      makeCandidate({ code: '300102', name: '芯片二', mvYi: 52, pctChg: 1.8, industry: '消费电子', geneScore: 90 }),
      makeCandidate({ code: '300103', name: '芯片三', mvYi: 54, pctChg: 2.1, industry: '元件', geneScore: 88 }),
      makeCandidate({ code: '300104', name: '芯片四', mvYi: 56, pctChg: -1.5, industry: '光学光电子', geneScore: 85 }),
      makeCandidate({ code: '300105', name: '芯片五', mvYi: 58, pctChg: 0.4, industry: '半导体', geneScore: 82 }),
      // Plus 2 small-cap stocks in distinct sectors
      makeCandidate({ code: '603080', name: '燃气一', mvYi: 40, pctChg: -2.1, industry: '燃气Ⅱ', geneScore: 70 }),
      makeCandidate({ code: '603200', name: '环保一', mvYi: 44, pctChg: 2.6, industry: '环境治理', geneScore: 68 }),
    ];

    const reportCap2 = buildPremarketSplitCapWatchlist({
      candidates,
      asOfDate: '2026-12-25',
      v3Sentiment: makeV3Sentiment(),
      options: { maxPerSector: 2 },
    });

    const electronicsInCap2 = reportCap2.smallCapAmbushPool.filter(
      (item) => item.sectorSw1 === '电子',
    );
    expect(electronicsInCap2).toHaveLength(2);
    expect(reportCap2.audit.smallCapDeCrowdedCount).toBe(3);

    const reportCap1 = buildPremarketSplitCapWatchlist({
      candidates,
      asOfDate: '2026-12-25',
      v3Sentiment: makeV3Sentiment(),
      options: { maxPerSector: 1 },
    });
    const electronicsInCap1 = reportCap1.smallCapAmbushPool.filter(
      (item) => item.sectorSw1 === '电子',
    );
    expect(electronicsInCap1).toHaveLength(1);
    expect(reportCap1.audit.smallCapDeCrowdedCount).toBe(4);
  });

  it('guarantees bit-exact physical prefix-truncation zero-drift invariance across multiple T cutoffs', () => {
    const timeline: PremarketCandidateInput[] = [
      // T1 = 2026-12-10
      makeCandidate({ code: '601100', name: '恒立液压', asOfDate: '2026-12-10', mvYi: 1000, pctChg: 1.5, industry: '工程机械' }),
      makeCandidate({ code: '300308', name: '中际旭创', asOfDate: '2026-12-10', mvYi: 1300, pctChg: 3.1, industry: '通信设备' }),
      makeCandidate({ code: '603080', name: '新疆火炬', asOfDate: '2026-12-10', mvYi: 35, pctChg: -1.8, industry: '燃气Ⅱ' }),
      makeCandidate({ code: '603200', name: '上海洗霸', asOfDate: '2026-12-10', mvYi: 70, pctChg: 2.2, industry: '环境治理' }),
      makeCandidate({ code: '300488', name: '恒锋工具', asOfDate: '2026-12-10', mvYi: 50, pctChg: 0.9, industry: '通用设备' }),
      // T2 = 2026-12-16 (updates + new stocks)
      makeCandidate({ code: '601100', name: '恒立液压', asOfDate: '2026-12-16', mvYi: 1080, pctChg: -2.4, industry: '工程机械', geneScore: 84 }),
      makeCandidate({ code: '688017', name: '绿的谐波', asOfDate: '2026-12-16', mvYi: 520, pctChg: 2.8, industry: '自动化设备', geneScore: 88 }),
      makeCandidate({ code: '600366', name: '宁波韵升', asOfDate: '2026-12-16', mvYi: 95, pctChg: 3.4, industry: '金属新材料', geneScore: 80 }),
      // T3 = 2026-12-25 (future data relative to T1 & T2)
      makeCandidate({ code: '603080', name: '新疆火炬', asOfDate: '2026-12-25', mvYi: 42, pctChg: 4.8, industry: '燃气Ⅱ', geneScore: 98 }),
      makeCandidate({ code: '300969', name: '恒帅股份', asOfDate: '2026-12-25', mvYi: 76, pctChg: -3.2, industry: '汽车零部件', geneScore: 92 }),
      makeCandidate({ code: '600519', name: '贵州茅台', asOfDate: '2026-12-25', mvYi: 19000, pctChg: 1.9, industry: '白酒Ⅱ', geneScore: 91 }),
    ];

    for (const cutoff of ['2026-12-10', '2026-12-16', '2026-12-25']) {
      const v3 = makeV3Sentiment({ date: cutoff });
      const truncated = timeline.filter((row) => (row.asOfDate ?? '') <= cutoff);

      const fromFull = buildPremarketSplitCapWatchlist({
        candidates: timeline,
        asOfDate: cutoff,
        v3Sentiment: v3,
      });
      const fromTruncated = buildPremarketSplitCapWatchlist({
        candidates: truncated,
        asOfDate: cutoff,
        v3Sentiment: v3,
      });

      expect(fromFull.audit.mvCutoffYi).toBe(fromTruncated.audit.mvCutoffYi);
      expect(fromFull.largeCapPool).toEqual(fromTruncated.largeCapPool);
      expect(fromFull.smallCapAmbushPool).toEqual(fromTruncated.smallCapAmbushPool);
      expect(fromFull.qimen).toEqual(fromTruncated.qimen);
      expect(fromFull.markdownText).toBe(fromTruncated.markdownText);
    }
  });

  it('matches verified 09:30 Si-hour Qimen telemetry bit-for-bit against 3,000-stock study (2026-12-31)', () => {
    const qimen = computePremarketQimen0930('2026-12-31');

    expect(qimen.policyLabel).toBe(PREMARKET_QIMEN_POLICY_LABEL);
    expect(qimen.ganzhiLine).toBe('丙午年 庚子月 己卯日 己巳时');
    expect(qimen.hourGanzhi).toBe('己巳');
    expect(qimen.juLabel).toBe('冬至 · 阳遁1局');
    expect(qimen.valueStar).toBe('天蓬');
    expect(qimen.valueStarPalace).toBe(2);
    expect(qimen.valueDoor).toBe('休门');
    expect(qimen.valueDoorPalace).toBe(6);
    expect(qimen.rikong).toBe('申酉');
    expect(qimen.shikong).toBe('戌亥');
    expect(qimen.nearestTermName).toBe('小寒');
    expect(qimen.minSolarTermDistDays).toBeCloseTo(5.528, 2);
    expect(qimen.zhiShiShiKong).toBe(true);
    expect(qimen.coreMenPo).toBe(true);

    // Exact Pillar 1 WuXing score ranking verification
    expect(qimen.wuxingRanking.map((row) => [row.element, row.monthLabel, row.p1Score])).toEqual([
      ['木', '相', 4.5],
      ['水', '旺', 1.25],
      ['金', '休', 0.75],
      ['土', '囚', -1.75],
      ['火', '死', -2.5],
    ]);
    expect(qimen.wuxingRanking[0]?.hasCleanAuspGate).toBe(true);
    expect(qimen.wuxingRanking[0]?.doors).toEqual(['杜门', '景门']);
    expect(qimen.rhythmTags).toContain('值使时空');
    expect(qimen.rhythmTags).toContain('核心门迫');

    // Weekday resolution helper
    expect(resolveNextTradingWeekday('2026-12-25')).toBe('2026-12-28'); // Fri -> Mon
    expect(resolveNextTradingWeekday('2026-12-30')).toBe('2026-12-31'); // Wed -> Thu
  });

  it('produces exact V3 5-state budget plans and hard FREEZE_EBB 0% warning badge', () => {
    const freezePlan = buildV3EmotionBudgetPlan(
      makeV3Sentiment({ state: 'FREEZE_EBB', stateCn: '退潮冰封', budget: 0, regimeBudgetPct: 0, recommendedSlots: 0 }),
    );
    expect(freezePlan.budgetPct).toBe(0);
    expect(freezePlan.newEntryAllowed).toBe(false);
    expect(freezePlan.recommendedSlots).toBe(0);
    expect(freezePlan.warningBanner).toBe('退潮冰封 · 严禁追买，仅作待转暖观察');

    const highDivPlan = buildV3EmotionBudgetPlan(
      makeV3Sentiment({ state: 'HIGH_DIVERGENCE', stateCn: '高位分歧', budget: 0.5, regimeBudgetPct: 50, recommendedSlots: 4 }),
    );
    expect(highDivPlan.budgetPct).toBe(50);
    expect(highDivPlan.newEntryAllowed).toBe(true);
    expect(highDivPlan.warningBanner).toBeNull();

    const icePlan = buildV3EmotionBudgetPlan(
      makeV3Sentiment({ state: 'ICE_REBOUND', stateCn: '冰点修复', budget: 0.8, regimeBudgetPct: 80, recommendedSlots: 5 }),
    );
    expect(icePlan.budgetPct).toBe(80);
    expect(icePlan.batchCadenceLabel).toContain('1/1p');

    const launchPlan = buildV3EmotionBudgetPlan(
      makeV3Sentiment({ state: 'LAUNCH', stateCn: '启动', budget: 0.9, regimeBudgetPct: 90, recommendedSlots: 7 }),
    );
    expect(launchPlan.budgetPct).toBe(90);

    // Demo report runs in FREEZE_EBB and tags all watch items with 0%-budget observation badge
    const demoReport = getDemoPremarketSplitCapReport();
    expect(demoReport.v3Plan.state).toBe('FREEZE_EBB');
    expect(demoReport.v3Plan.warningBanner).toContain('退潮冰封 · 严禁追买，仅作待转暖观察');
    expect(demoReport.largeCapPool.every((item) => item.batchBadge === '观察待转暖 · 0%仓位')).toBe(
      true,
    );
    expect(
      demoReport.smallCapAmbushPool.every((item) => item.batchBadge === '观察待转暖 · 0%仓位'),
    ).toBe(true);
  });

  it('generates clean copyable 08:50 pre-market Markdown briefing', () => {
    const report = getDemoPremarketSplitCapReport();
    const md = formatPremarketWatchlistMarkdown(report);

    expect(md).toContain('每日盘前 08:50 大小盘分治观察单');
    expect(md).toContain(PREMARKET_QIMEN_POLICY_LABEL);
    expect(md).toContain('退潮冰封 · 严禁追买，仅作待转暖观察');
    expect(md).toContain('大盘右侧动量池（Top 30%');
    expect(md).toContain('中小盘未涨停潜伏池（Bot 70% · <+5% · 非涨停 · ST=0');
    expect(md).toContain('丙午年 庚子月 己卯日 己巳时');
    expect(md).toContain('ST=0');
    expect(md).toBe(report.markdownText);
  });

  it('maps Shenwan L2/L1 industries deterministically to WuXing elements', () => {
    expect(mapIndustryToWuXing('半导体')).toEqual({ sw1: '电子', sw2: '半导体', wuxing: '火' });
    expect(mapIndustryToWuXing('化学制药')).toEqual({ sw1: '医药生物', sw2: '化学制药', wuxing: '木' });
    expect(mapIndustryToWuXing('银行Ⅱ')).toEqual({ sw1: '银行', sw2: '银行Ⅱ', wuxing: '金' });
    expect(mapIndustryToWuXing('燃气Ⅱ')).toEqual({ sw1: '公用事业', sw2: '燃气Ⅱ', wuxing: '水' });
    expect(mapIndustryToWuXing('化学制品')).toEqual({ sw1: '基础化工', sw2: '化学制品', wuxing: '土' });
  });

  it('processes real bundled T-1 A-share snapshot (411 stocks) with zero invariant violations', async () => {
    const loaded = await getSharedT1Freeze({ skipRemote: true });
    expect(loaded).not.toBeNull();
    const pkt = loaded!.packet;

    const syntheticSnapshot: DragonHeadV2Snapshot = {
      version: 'v2',
      snapshotMode: 't1_frozen',
      degraded: false,
      modeLabel: 'T-1 收盘定格 · 盘前可用',
      modeDescription: 'test',
      asOf: pkt.asOf,
      generatedAt: pkt.generatedAt,
      shanghaiTime: `${pkt.asOf} 15:10:00`,
      quoteDateCn: pkt.quoteDateCn,
      quoteDateUs: null,
      policyAudit: auditPolicy(),
      sentiment: pkt.sentiment,
      marketBreadthThrottle: pkt.marketBreadthThrottle,
      indices: pkt.indices,
      funnelStats: {
        scannedTotal: pkt.scannedTotal,
        activeTradedTotal: pkt.activeTradedTotal,
        flyCount: pkt.flyPool.length,
        geneGate: pkt.geneGate,
        preCount: pkt.prePool.length,
        seedCount: 0,
        strongCount: 0,
        startCount: 0,
        auctionEvaluatedCount: pkt.auctionPool.length,
        auctionDragonCount: 0,
        auctionWatchCount: 0,
        auctionOutCount: 0,
        intradayTrackCount: pkt.intradayPool.length,
        intradayChaseCount: 0,
        intradayDropCount: 0,
        finalCount: pkt.finalPool.length,
        finalConfirmedCount: 0,
        finalPositionUsedPct: 0,
        finalPositionCapPct: 0,
        dailyFeatCoveredCount: Object.keys(pkt.dailyFeatures ?? {}).length,
      },
      flyPool: pkt.flyPool,
      prePool: pkt.prePool,
      auctionPool: pkt.auctionPool,
      intradayPool: pkt.intradayPool,
      finalPool: pkt.finalPool,
      newsRating: { updatedAt: pkt.generatedAt, totalNewsCount: 0, sources: [], directions: [] },
      backtestReference: BACKTEST_REFERENCE,
      upstreamStatus: {
        marketQuotes: { ok: true, source: 'bundled_t1', count: pkt.activeTradedTotal },
        limitPools: { ok: true, source: 'bundled_t1', ztCount: pkt.sentiment.ztN },
        dailyFeatures: { ok: true, source: 'bundled_t1', count: 0 },
        indices: { ok: true, source: 'bundled_t1', count: pkt.indices.length },
        sectorFlows: { ok: true, source: 'bundled_t1', count: 0 },
        t1Freeze: { available: true, asOf: pkt.asOf, source: 'bundled_t1' },
      },
      warnings: [],
    };

    const report = buildPremarketSplitCapFromDragonSnapshot(syntheticSnapshot, {
      maxPerSector: 2,
    });

    expect(report.audit.validLiquidCount).toBeGreaterThan(100);
    expect(report.audit.stCount).toBe(0);
    expect(report.largeCapPool.length).toBeGreaterThan(0);
    expect(report.smallCapAmbushPool.length).toBeGreaterThan(0);

    // Every Small/Mid-Cap ambush pick strictly < +5% & non-limit-up
    for (const item of report.smallCapAmbushPool) {
      expect(item.pctChg).toBeLessThan(5);
      expect(item.isLimitUp).toBe(false);
      expect(item.mvYi).toBeLessThan(report.audit.mvCutoffYi);
    }

    // Sector de-crowding strictly <= 2 per Shenwan L1 sector inside each pool
    for (const pool of [report.largeCapPool, report.smallCapAmbushPool]) {
      const counts = new Map<string, number>();
      for (const item of pool) {
        counts.set(item.sectorSw1, (counts.get(item.sectorSw1) ?? 0) + 1);
      }
      for (const count of counts.values()) {
        expect(count).toBeLessThanOrEqual(2);
      }
    }
  });
});
