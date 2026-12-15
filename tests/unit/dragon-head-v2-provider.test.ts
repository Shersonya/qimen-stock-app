/** @jest-environment node */

import {
  getDragonHeadV2Snapshot,
  resetDragonHeadV2ProviderStateForTests,
} from '@/lib/services/dragon-head-v2-provider';
import {
  decodeT1FreezePacket,
  encodeT1FreezePacket,
  getSharedT1Freeze,
  resetT1FreezeCacheForTests,
} from '@/lib/services/dragon-head-v2-t1';

function buildSyntheticClistDiff(count: number, volZero = false) {
  const industries = ['通信设备', '电力', '半导体', '汽车零部件', '小家电', '通用设备', '塑料', '白酒Ⅱ'];
  const rows: Array<Record<string, unknown>> = [];
  for (let i = 0; i < count; i += 1) {
    const code = String(600001 + i).padStart(6, '0');
    const ind = industries[i % industries.length]!;
    const prev = 10 + (i % 30);
    const pct = volZero ? 0 : Number((((i % 19) - 5) * 0.7).toFixed(2));
    const price = volZero ? prev : Number((prev * (1 + pct / 100)).toFixed(2));
    rows.push({
      f2: price,
      f3: pct,
      f5: volZero ? 0 : 12000 + i * 10,
      f6: volZero ? 0 : 1.5e8 + i * 1e5,
      f8: volZero ? 0 : 3.5 + (i % 7),
      f10: volZero ? 0 : 1.5 + (i % 3) * 0.6,
      f12: code,
      f14: `样本股${i}`,
      f15: Number((price * 1.01).toFixed(2)),
      f16: Number((price * 0.99).toFixed(2)),
      f17: Number((prev * 1.012).toFixed(2)),
      f18: prev,
      f21: 6e9,
      f62: 1.2e7,
      f100: ind,
      f103: '光模块,算力,半导体,电力',
    });
  }
  return rows;
}

function buildSyntheticDailyKlineRows() {
  const rows: unknown[][] = [];
  let price = 10;
  for (let i = 0; i < 70; i += 1) {
    const d = new Date(Date.UTC(2026, 8, 1 + i)).toISOString().slice(0, 10);
    const next = Number((price + 0.12).toFixed(2));
    rows.push([d, String(price), String(next), String(next + 0.15), String(price - 0.1), String(10000 + (i === 69 ? 18000 : 0))]);
    price = next;
  }
  return rows;
}

function createJsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function createTextResponse(text: string, status = 200): Response {
  return new Response(text, {
    status,
    headers: { 'content-type': 'text/plain; charset=utf-8' },
  });
}

describe('dragon-head-v2 provider and shared T-1 close freeze', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    resetDragonHeadV2ProviderStateForTests();
    resetT1FreezeCacheForTests();
  });

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('loads and validates the bundled shared T-1 close freeze packet', async () => {
    const t1 = await getSharedT1Freeze({ skipRemote: true });
    expect(t1).not.toBeNull();
    expect(t1!.packet.schema).toBe(1);
    expect(t1!.packet.flyPool.length).toBeGreaterThan(50);
    expect(t1!.packet.prePool.length).toBeGreaterThan(10);

    const encoded = encodeT1FreezePacket(t1!.packet);
    const decoded = decodeT1FreezePacket(encoded.body);
    expect(decoded.asOf).toBe(t1!.packet.asOf);
  });

  it('aggregates full market, limit pools, daily K features, indices, and multi-source news live', async () => {
    const clistRows = buildSyntheticClistDiff(2100, false);
    const klineRows = buildSyntheticDailyKlineRows();

    global.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/qt/clist/get')) {
        if (url.includes('m%3A1%2Bt%3A2')) {
          return createJsonResponse({ rc: 0, data: { diff: clistRows } });
        }
        return createJsonResponse({ rc: 0, data: { diff: [] } });
      }
      if (url.includes('getTopicZTPool')) {
        return createJsonResponse({
          rc: 0,
          data: {
            qdate: 20261215,
            pool: [
              { c: '600001', n: '样本股0', lbc: 2, fbt: 93200, zbc: 0, fund: 9e7, ltsz: 6e9, hybk: '通信设备', zdp: 10 },
              { c: '600002', n: '样本股1', lbc: 1, fbt: 94500, zbc: 0, fund: 5e7, ltsz: 6e9, hybk: '电力', zdp: 10 },
            ],
          },
        });
      }
      if (url.includes('getTopicZBPool')) {
        return createJsonResponse({ rc: 0, data: { qdate: 20261215, pool: [] } });
      }
      if (url.includes('getTopicDTPool')) {
        return createJsonResponse({ rc: 0, data: { qdate: 20261215, pool: [] } });
      }
      if (url.includes('/api/qt/ulist.np/get')) {
        return createJsonResponse({
          rc: 0,
          data: {
            diff: [{ f12: 'BK0448', f14: '通信设备', f3: 3.1, f62: 9.5e8, f184: 4.2, f104: 72, f105: 18 }],
          },
        });
      }
      if (url.includes('qt.gtimg.cn/q=')) {
        return createTextResponse(
          'v_sh000001="1~上证指数~000001~3630.00~3600.00~3610~1~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~20261215150000";' +
            'v_usIXIC="200~纳指~IXIC~18500.00~18200.00~18300~1~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~2026-12-14 17:00:00";' +
            'v_usCOHR="200~Coherent~COHR~92.00~88.00~89~1~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~2026-12-14 17:00:00";',
        );
      }
      if (url.includes('zhibo.sina.com.cn')) {
        return createJsonResponse({
          result: {
            data: {
              feed: {
                list: [
                  {
                    rich_text: '国家发改委印发首个 1.6T 光模块与算力网专项落地规划',
                    create_time: '2026-12-15 08:20:00',
                    docurl: 'https://finance.sina.com.cn/example',
                  },
                ],
              },
            },
          },
        });
      }
      if (url.includes('feed.mix.sina.com.cn')) {
        return createJsonResponse({ result: { data: [] } });
      }
      if (url.includes('news.cctv.com')) {
        return createTextResponse('china({"data":{"list":[]}})');
      }
      if (url.includes('newsapi.eastmoney.com')) {
        return new Response('blocked', { status: 567 });
      }
      if (url.includes('web.ifzq.gtimg.cn')) {
        const paramMatch = url.match(/param=([a-z0-9]+)/i);
        const sym = paramMatch?.[1] ?? 'sh600001';
        return createJsonResponse({ data: { [sym]: { day: klineRows } } });
      }
      return createJsonResponse({});
    }) as typeof fetch;

    const snapshot = await getDragonHeadV2Snapshot({
      mode: 'auto',
      refresh: true,
      now: new Date('2026-12-15T07:30:00.000Z'), // 15:30 CST post-close
    });

    expect(snapshot.snapshotMode).toBe('post_close');
    expect(snapshot.policyAudit.ok).toBe(true);
    expect(snapshot.sentiment.ztN).toBe(2);
    expect(snapshot.funnelStats.flyCount).toBeGreaterThan(0);
    expect(snapshot.funnelStats.preCount).toBeGreaterThan(0);
    expect(snapshot.newsRating.totalNewsCount).toBe(1);
    // EastMoney news 567 failed gracefully while Sina succeeded
    expect(snapshot.newsRating.sources.find((s) => s.id === 'em102')?.ok).toBe(false);
    expect(snapshot.newsRating.sources.find((s) => s.id === 'sina724')?.ok).toBe(true);
  });

  it('degrades gracefully to quote-estimated sentiment when push2ex limit pool fails', async () => {
    const clistRows = buildSyntheticClistDiff(2100, false);
    // Make first row a clear +10% limit up
    clistRows[0]!.f2 = Number(((clistRows[0]!.f18 as number) * 1.1).toFixed(2));
    clistRows[0]!.f3 = 10;

    global.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/qt/clist/get')) {
        return createJsonResponse({ rc: 0, data: { diff: url.includes('m%3A1%2Bt%3A2') ? clistRows : [] } });
      }
      if (url.includes('push2ex.eastmoney.com')) {
        return new Response('upstream error', { status: 503 });
      }
      if (url.includes('qt.gtimg.cn')) return createTextResponse('');
      if (url.includes('ulist.np')) return createJsonResponse({ rc: 0, data: { diff: [] } });
      if (url.includes('sina') || url.includes('cctv') || url.includes('newsapi')) {
        return new Response('err', { status: 503 });
      }
      return createJsonResponse({});
    }) as typeof fetch;

    const snapshot = await getDragonHeadV2Snapshot({
      mode: 'auto',
      refresh: true,
      now: new Date('2026-12-15T02:15:00.000Z'), // 10:15 CST intraday
    });

    expect(snapshot.snapshotMode).toBe('live');
    expect(snapshot.sentiment.source).toBe('live_estimate');
    expect(snapshot.sentiment.ztN).toBeGreaterThanOrEqual(1);
    expect(snapshot.warnings.some((w) => w.includes('涨停/炸板/跌停池暂不可用'))).toBe(true);
  });

  it('auto-switches to shared T-1 close freeze during pre-market vol=0 and overlays live news & US indices', async () => {
    const volZeroRows = buildSyntheticClistDiff(2100, true);

    global.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/qt/clist/get')) {
        return createJsonResponse({ rc: 0, data: { diff: url.includes('m%3A1%2Bt%3A2') ? volZeroRows : [] } });
      }
      if (url.includes('push2ex.eastmoney.com')) {
        return createJsonResponse({ rc: 0, data: { qdate: 20261215, pool: [] } });
      }
      if (url.includes('qt.gtimg.cn/q=')) {
        return createTextResponse(
          'v_usIXIC="200~纳指~IXIC~18800.00~18400.00~18500~1~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~2026-12-15 05:00:00";',
        );
      }
      if (url.includes('zhibo.sina.com.cn')) {
        return createJsonResponse({
          result: {
            data: {
              feed: {
                list: [
                  {
                    rich_text: '国务院部署全国新型电网与特高压储能投资专项方案',
                    create_time: '2026-12-16 08:15:00',
                    docurl: 'https://finance.sina.com.cn/pre-market',
                  },
                ],
              },
            },
          },
        });
      }
      return new Response('unavailable', { status: 503 });
    }) as typeof fetch;

    const snapshot = await getDragonHeadV2Snapshot({
      mode: 'auto',
      refresh: true,
      now: new Date('2026-12-16T00:45:00.000Z'), // 08:45 CST pre-market!
    });

    expect(snapshot.snapshotMode).toBe('t1_frozen');
    expect(snapshot.modeLabel).toContain('T-1 收盘定格');
    expect(snapshot.flyPool.length).toBeGreaterThan(50);
    expect(snapshot.prePool.length).toBeGreaterThan(10);
    // Live pre-market news & overnight US index overlaid on top of T-1 pools!
    expect(snapshot.newsRating.totalNewsCount).toBe(1);
    const powerDir = snapshot.newsRating.directions.find((d) => d.key === 'power');
    expect(powerDir?.posNewsCount).toBe(1);
    const nasdaq = snapshot.indices.find((i) => i.code === 'usIXIC');
    expect(nasdaq?.changePct).toBeCloseTo(2.17, 1);
  });

  it('falls back seamlessly to shared T-1 snapshot when all live quote upstreams fail', async () => {
    global.fetch = jest.fn(async () => {
      throw new Error('network_blocked');
    }) as typeof fetch;

    const snapshot = await getDragonHeadV2Snapshot({
      mode: 'auto',
      refresh: true,
    });

    expect(snapshot.snapshotMode).toBe('t1_fallback');
    expect(snapshot.flyPool.length).toBeGreaterThan(50);
    expect(snapshot.warnings.length).toBeGreaterThan(0);
  });

  it('overlays live push2ex Bv2 sentiment and activates clist cooldown when clist fails on edge nodes', async () => {
    let clistCalls = 0;
    global.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/qt/clist/get')) {
        clistCalls += 1;
        throw new Error('egress_blocked');
      }
      if (url.includes('getTopicZTPool')) {
        return createJsonResponse({
          rc: 0,
          data: {
            qdate: 20261215,
            pool: [
              { c: '600719', n: '大连热电', lbc: 3, fbt: 93000, zbc: 0, fund: 8e7, ltsz: 3e9, hybk: '电力', zdp: 10 },
            ],
          },
        });
      }
      if (url.includes('getTopicZBPool') || url.includes('getTopicDTPool')) {
        return createJsonResponse({ rc: 0, data: { qdate: 20261215, pool: [] } });
      }
      if (url.includes('qt.gtimg.cn')) return createTextResponse('');
      return new Response('unavailable', { status: 503 });
    }) as typeof fetch;

    const first = await getDragonHeadV2Snapshot({ mode: 'auto', refresh: true });
    expect(first.snapshotMode).toBe('t1_fallback');
    expect(first.sentiment.source).toBe('eastmoney_pool');
    expect(first.sentiment.ztN).toBe(1);
    const callsAfterFirst = clistCalls;

    // Second refresh should short-circuit clist via cooldown without extra network stalls
    const second = await getDragonHeadV2Snapshot({ mode: 'auto', refresh: true });
    expect(second.snapshotMode).toBe('t1_fallback');
    expect(clistCalls).toBe(callsAfterFirst);
  });
});
