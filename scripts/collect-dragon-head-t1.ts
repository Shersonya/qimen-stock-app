import { renameSync, writeFileSync } from 'node:fs';

import {
  buildLivePipelinePacket,
  fetchEastMoneySectorFlows,
  fetchMarketBreadthIndexBars,
  fetchTencentIndicesAndUs,
} from '@/lib/services/dragon-head-v2-provider';
import { calcMarketBreadthThrottle } from '@/lib/dragon-head-v2/core';
import {
  decodeT1FreezePacket,
  encodeT1FreezePacket,
} from '@/lib/services/dragon-head-v2-t1';

async function collectT1Freeze() {
  const startedAt = Date.now();
  const [liveRes, indicesRes, sectorFlowsRes, breadthBars] = await Promise.all([
    buildLivePipelinePacket({
      maxDailyFeatFetch: 160,
      dailyFeatBudgetMs: 25_000,
    }),
    fetchTencentIndicesAndUs(),
    fetchEastMoneySectorFlows(),
    fetchMarketBreadthIndexBars(),
  ]);

  if (!liveRes.ok || !liveRes.packet) {
    throw new Error(
      `采集龙头博弈 T-1 收盘定格失败：${liveRes.warnings.join('；') || 'market_unavailable'}`,
    );
  }

  const marketBreadthThrottle =
    liveRes.packet.marketBreadthThrottle ??
    calcMarketBreadthThrottle({
      csi300Bars: breadthBars.csi300Bars ?? undefined,
      csi1000Bars: breadthBars.csi1000Bars ?? undefined,
      chinextBars: breadthBars.chinextBars ?? undefined,
      dailyFeatures: liveRes.packet.dailyFeatures,
      indices: indicesRes.indices,
      sentiment: liveRes.packet.sentiment,
    });

  const packet = {
    ...liveRes.packet,
    quoteDateCn: indicesRes.quoteDateCn ?? liveRes.packet.asOf,
    indices: indicesRes.indices,
    sectorFlows: sectorFlowsRes.flows,
    marketBreadthThrottle,
    // T-1 定格中的 ③ 竞价标注为 T-1 开盘价还原（盘前参考）
    auctionPool: liveRes.packet.auctionPool.map((item) => ({
      ...item,
      snapBasis: 't1_open_reconstructed' as const,
      snapBasisLabel: 'T-1 开盘价还原（盘前参考）',
    })),
  };

  const encoded = encodeT1FreezePacket(packet);
  // 写盘前自检解码
  const verified = decodeT1FreezePacket(encoded.body);
  const outputPath = process.env.DRAGON_T1_FILE || 'data/dragon-head-t1.json';
  writeFileSync(`${outputPath}.tmp`, `${JSON.stringify(encoded)}\n`, 'utf8');
  renameSync(`${outputPath}.tmp`, outputPath);

  console.log(
    JSON.stringify({
      ok: true,
      asOf: verified.asOf,
      scannedTotal: verified.scannedTotal,
      flyCount: verified.flyPool.length,
      preCount: verified.prePool.length,
      auctionCount: verified.auctionPool.length,
      finalCount: verified.finalPool.length,
      dailyFeatCount: Object.keys(verified.dailyFeatures).length,
      chanlunGraftCount: Object.keys(verified.chanlunGrafts ?? {}).length,
      breadthRegime: verified.marketBreadthThrottle?.regime ?? 'CAUTION',
      breadthMultiplier: verified.marketBreadthThrottle?.budgetMultiplier ?? 0.5,
      sentimentTemp: verified.sentiment.temp,
      sentimentPhase: verified.sentiment.phaseCn,
      bytes: encoded.body.length,
      durationMs: Date.now() - startedAt,
    }),
  );
}

void collectT1Freeze().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
