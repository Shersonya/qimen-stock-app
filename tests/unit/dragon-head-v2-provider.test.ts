/** @jest-environment node */

import {
  getDragonHeadV2Snapshot,
  getExpectedCompletedTradingDate,
  getShanghaiClock,
  parseTencentStockQuoteLine,
  resetDragonHeadV2ProviderStateForTests,
} from '@/lib/services/dragon-head-v2-provider';
import {
  decodeT1FreezePacket,
  encodeT1FreezePacket,
  getSharedT1Freeze,
  isOfficialPostCloseFreezePacket,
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

function buildSyntheticTencentBatchResponse(symbols: string[], dateCompact = '20261217') {
  return symbols
    .map((sym, idx) => {
      const code = sym.replace(/^[a-z]+/i, '');
      const prev = 15 + (idx % 20);
      const pct = Number((((idx % 17) - 3) * 0.65).toFixed(2));
      const price = Number((prev * (1 + pct / 100)).toFixed(2));
      const open = Number((prev * 1.008).toFixed(2));
      const high = Number((price * 1.015).toFixed(2));
      const low = Number((price * 0.985).toFixed(2));
      const volHands = 15000 + idx * 120;
      const amtYuan = Math.round(price * volHands * 100);
      const fields = new Array<string>(55).fill('');
      fields[0] = sym.startsWith('sh') ? '1' : '51';
      fields[1] = `腾讯样本${idx}`;
      fields[2] = code;
      fields[3] = price.toFixed(2);
      fields[4] = prev.toFixed(2);
      fields[5] = open.toFixed(2);
      fields[6] = String(volHands);
      fields[30] = `${dateCompact}101500`;
      fields[32] = pct.toFixed(2);
      fields[33] = high.toFixed(2);
      fields[34] = low.toFixed(2);
      fields[35] = `${price.toFixed(2)}/${volHands}/${amtYuan}`;
      fields[37] = String(Math.round(amtYuan / 1e4));
      fields[38] = (3.8 + (idx % 6)).toFixed(2);
      fields[44] = (85 + (idx % 60)).toFixed(2);
      fields[49] = (1.6 + (idx % 4) * 0.4).toFixed(2);
      return `v_${sym}="${fields.join('~')}";`;
    })
    .join('\n');
}

function buildSyntheticSinaRows(count: number) {
  const rows: Array<Record<string, unknown>> = [];
  for (let i = 0; i < count; i += 1) {
    const code = String(600100 + i).padStart(6, '0');
    const prev = 12 + (i % 25);
    const pct = Number((8.5 - i * 0.04).toFixed(3));
    const price = Number((prev * (1 + pct / 100)).toFixed(2));
    rows.push({
      symbol: `sh${code}`,
      code,
      name: `新浪样本${i}`,
      trade: price.toFixed(2),
      changepercent: pct,
      settlement: prev.toFixed(2),
      open: (prev * 1.01).toFixed(2),
      high: (price * 1.01).toFixed(2),
      low: (price * 0.99).toFixed(2),
      volume: 1_800_000 + i * 5000,
      amount: Math.round(price * (1_800_000 + i * 5000)),
      turnoverratio: 4.5 + (i % 5),
      nmc: 750_000,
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

  it('normalizes STAR board share volumes to 100-share hands while preserving main-board hand volumes', () => {
    // 688981 中芯国际: price 119.72, rawVol 37,037,915 shares, amt 4,478,152,472 yuan -> 370,379 hands
    const starFields = new Array<string>(55).fill('');
    starFields[1] = '中芯国际';
    starFields[2] = '688981';
    starFields[3] = '119.72';
    starFields[4] = '121.16';
    starFields[5] = '120.00';
    starFields[6] = '37037915';
    starFields[30] = '20261216150000';
    starFields[32] = '-1.19';
    starFields[33] = '122.58';
    starFields[34] = '119.11';
    starFields[35] = '119.72/37037915/4478152472';
    starFields[38] = '1.85';
    starFields[44] = '2395.11';
    starFields[49] = '0.82';

    const parsedStar = parseTencentStockQuoteLine(starFields.join('~'));
    expect(parsedStar).not.toBeNull();
    expect(parsedStar!.quote.vol).toBe(370379);
    expect(parsedStar!.quote.volumeRatio).toBeCloseTo(0.82, 2);
    expect(parsedStar!.quote.industry).toBeTruthy();

    // 600519 贵州茅台: price 1514.02, rawVol 28,209 hands, amt 4,272,482,854 yuan -> stays 28,209 hands
    const shFields = new Array<string>(55).fill('');
    shFields[1] = '贵州茅台';
    shFields[2] = '600519';
    shFields[3] = '1514.02';
    shFields[4] = '1525.00';
    shFields[5] = '1521.11';
    shFields[6] = '28209';
    shFields[30] = '20261216150000';
    shFields[32] = '-0.72';
    shFields[33] = '1528.85';
    shFields[34] = '1503.88';
    shFields[35] = '1514.02/28209/4272482854';
    shFields[38] = '0.23';
    shFields[44] = '18926.49';
    shFields[49] = '0.81';

    const parsedSh = parseTencentStockQuoteLine(shFields.join('~'));
    expect(parsedSh).not.toBeNull();
    expect(parsedSh!.quote.vol).toBe(28209);
  });

  it('re-checks remote market-data after 15:05 CST when cached packet was intraday', async () => {
    const base = (await getSharedT1Freeze({ skipRemote: true }))!.packet;
    const postClosePacket = {
      ...base,
      asOf: '2026-12-17',
      generatedAt: '2026-12-17T07:12:00.000Z', // 15:12 CST post-close!
    };
    const encodedPostClose = encodeT1FreezePacket(postClosePacket);

    let remoteCalls = 0;
    global.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('raw.githubusercontent.com')) {
        remoteCalls += 1;
        return createJsonResponse(encodedPostClose);
      }
      return createJsonResponse({});
    }) as typeof fetch;

    const loaded = await getSharedT1Freeze({
      skipRemote: false,
      now: new Date('2026-12-17T07:20:00.000Z'), // 15:20 CST
    });

    expect(remoteCalls).toBe(1);
    expect(loaded?.source).toBe('remote_market_data');
    expect(loaded?.packet.asOf).toBe('2026-12-17');
    expect(
      isOfficialPostCloseFreezePacket(
        loaded!.packet,
        Date.parse('2026-12-17T07:20:00.000Z'),
      ),
    ).toBe(true);
  });

  it('immediately serves official close freeze post-close (15:29 CST) and weekends without calling EastMoney clist', async () => {
    const t1 = (await getSharedT1Freeze({ skipRemote: true }))!.packet;
    const asOfDate = t1.asOf;
    // Pick a time safely after t1.generatedAt and >= 15:05 CST on asOfDate
    const postCloseNow = new Date(
      Math.max(
        Date.parse(`${asOfDate}T07:29:00.000Z`), // 15:29 CST
        Date.parse(t1.generatedAt) + 60_000,
      ),
    );

    let clistCalls = 0;
    let limitPoolCalls = 0;
    global.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/qt/clist/get')) {
        clistCalls += 1;
        throw new Error('upstream_timeout_6000ms');
      }
      if (url.includes('push2ex.eastmoney.com')) {
        limitPoolCalls += 1;
        throw new Error('upstream_timeout_6000ms');
      }
      if (url.includes('qt.gtimg.cn/q=')) {
        return createTextResponse(
          'v_sh000001="1~上证指数~000001~3622.14~3627.50~3620~1~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~20261216150000";' +
            'v_usIXIC="200~纳指~IXIC~23106.43~23310.00~23200~1~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~2026-12-15 17:00:00";',
        );
      }
      if (url.includes('news.cctv.com')) {
        return createTextResponse(
          'china({"data":{"list":[{"title":"工信部发布算力基础设施与光模块升级行动计划","brief":"明确1.6T光模块规模部署","focus_date":"2026-12-16 15:15:00","url":"https://news.cctv.com/demo"}]}})',
        );
      }
      return new Response('unavailable', { status: 503 });
    }) as typeof fetch;

    const snapshot = await getDragonHeadV2Snapshot({
      mode: 'auto',
      refresh: true,
      now: postCloseNow,
    });

    expect(clistCalls).toBe(0);
    expect(limitPoolCalls).toBe(0);
    expect(snapshot.snapshotMode).toBe('post_close');
    expect(snapshot.degraded).toBe(false);
    expect(snapshot.modeLabel).toBe('盘后官方收盘定格');
    expect(snapshot.warnings).toEqual([]);
    expect(snapshot.upstreamStatus.marketQuotes.ok).toBe(true);
    expect(snapshot.upstreamStatus.limitPools.ok).toBe(true);
    expect(snapshot.flyPool.length).toBeGreaterThan(50);
    expect(snapshot.newsRating.totalNewsCount).toBe(1);

    // Also verify expected completed trading date helper across pre-market, post-close, and weekend windows
    expect(
      getExpectedCompletedTradingDate(getShanghaiClock(new Date('2026-12-16T07:29:00.000Z'))),
    ).toBe('2026-12-16'); // Wed 15:29 CST -> Wed
    expect(
      getExpectedCompletedTradingDate(getShanghaiClock(new Date('2026-12-14T00:45:00.000Z'))),
    ).toBe('2026-12-11'); // Mon 08:45 CST -> previous Fri
    expect(
      getExpectedCompletedTradingDate(getShanghaiClock(new Date('2026-12-19T06:00:00.000Z'))),
    ).toBe('2026-12-18'); // Sat 14:00 CST -> Fri
    expect(
      getExpectedCompletedTradingDate(getShanghaiClock(new Date('2026-12-20T06:00:00.000Z'))),
    ).toBe('2026-12-18'); // Sun 14:00 CST -> Fri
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
            qdate: 20261217,
            pool: [
              { c: '600001', n: '样本股0', lbc: 2, fbt: 93200, zbc: 0, fund: 9e7, ltsz: 6e9, hybk: '通信设备', zdp: 10 },
              { c: '600002', n: '样本股1', lbc: 1, fbt: 94500, zbc: 0, fund: 5e7, ltsz: 6e9, hybk: '电力', zdp: 10 },
            ],
          },
        });
      }
      if (url.includes('getTopicZBPool')) {
        return createJsonResponse({ rc: 0, data: { qdate: 20261217, pool: [] } });
      }
      if (url.includes('getTopicDTPool')) {
        return createJsonResponse({ rc: 0, data: { qdate: 20261217, pool: [] } });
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
          'v_sh000001="1~上证指数~000001~3630.00~3600.00~3610~1~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~20261217150000";' +
            'v_usIXIC="200~纳指~IXIC~18500.00~18200.00~18300~1~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~2026-12-16 17:00:00";' +
            'v_usCOHR="200~Coherent~COHR~92.00~88.00~89~1~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~2026-12-16 17:00:00";',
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
                    create_time: '2026-12-17 08:20:00',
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
      now: new Date('2026-12-17T07:30:00.000Z'), // 15:30 CST post-close on a newer trading day
    });

    expect(snapshot.snapshotMode).toBe('post_close');
    expect(snapshot.degraded).toBe(false);
    expect(snapshot.policyAudit.ok).toBe(true);
    expect(snapshot.sentiment.ztN).toBe(2);
    expect(snapshot.funnelStats.flyCount).toBeGreaterThan(0);
    expect(snapshot.funnelStats.preCount).toBeGreaterThan(0);
    expect(snapshot.newsRating.totalNewsCount).toBe(1);
    expect(snapshot.newsRating.sources.find((s) => s.id === 'em102')?.ok).toBe(false);
    expect(snapshot.newsRating.sources.find((s) => s.id === 'sina724')?.ok).toBe(true);
  });

  it('falls back seamlessly to Sina + Tencent batch live quotes when EastMoney clist fails during trading hours', async () => {
    const sinaRows = buildSyntheticSinaRows(140);
    const klineRows = buildSyntheticDailyKlineRows();

    global.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/qt/clist/get')) {
        throw new Error('upstream_timeout_3200ms');
      }
      if (url.includes('Market_Center.getHQNodeData')) {
        return createJsonResponse(url.includes('page=1&num=100&sort=changepercent&asc=0') ? sinaRows : []);
      }
      if (url.includes('qt.gtimg.cn/q=')) {
        const rawList = url.split('/q=')[1] ?? '';
        const syms = rawList.split(',').filter(Boolean);
        if (syms.some((s) => s.startsWith('us'))) {
          return createTextResponse(
            'v_sh000001="1~上证指数~000001~3635.00~3620.00~3622~1~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~20261217101500";',
          );
        }
        return createTextResponse(buildSyntheticTencentBatchResponse(syms, '20261217'));
      }
      if (url.includes('getTopicZTPool')) {
        return createJsonResponse({
          rc: 0,
          data: {
            qdate: 20261217,
            pool: [
              { c: '600100', n: '新浪样本0', lbc: 2, fbt: 93100, zbc: 0, fund: 1.1e8, ltsz: 7.5e9, hybk: '通信设备', zdp: 10 },
            ],
          },
        });
      }
      if (url.includes('getTopicZBPool') || url.includes('getTopicDTPool')) {
        return createJsonResponse({ rc: 0, data: { qdate: 20261217, pool: [] } });
      }
      if (url.includes('web.ifzq.gtimg.cn')) {
        const paramMatch = url.match(/param=([a-z0-9]+)/i);
        const sym = paramMatch?.[1] ?? 'sh600100';
        return createJsonResponse({ data: { [sym]: { day: klineRows } } });
      }
      return new Response('unavailable', { status: 503 });
    }) as typeof fetch;

    const snapshot = await getDragonHeadV2Snapshot({
      mode: 'auto',
      refresh: true,
      now: new Date('2026-12-17T02:15:00.000Z'), // 10:15 CST intraday
    });

    expect(snapshot.snapshotMode).toBe('live');
    expect(snapshot.degraded).toBe(false);
    expect(snapshot.warnings).toEqual([]);
    expect(snapshot.upstreamStatus.marketQuotes.ok).toBe(true);
    expect(snapshot.upstreamStatus.marketQuotes.source).toBe('sina+qt.gtimg.cn');
    expect(snapshot.upstreamStatus.marketQuotes.count).toBeGreaterThanOrEqual(140);
    expect(snapshot.flyPool.length).toBeGreaterThan(20);
    expect(snapshot.prePool.length).toBeGreaterThan(5);
  });

  it('recovers via pure Tencent qt.gtimg.cn batch quotes on EdgeOne when BOTH EastMoney clist and Sina fail', async () => {
    global.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/qt/clist/get') || url.includes('sina.com.cn')) {
        throw new Error('egress_tarpitted');
      }
      if (url.includes('qt.gtimg.cn/q=')) {
        const rawList = url.split('/q=')[1] ?? '';
        const syms = rawList.split(',').filter(Boolean);
        if (syms.some((s) => s.startsWith('us'))) {
          return createTextResponse(
            'v_sh000001="1~上证指数~000001~3640.00~3620.00~3625~1~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~20261217101500";',
          );
        }
        return createTextResponse(buildSyntheticTencentBatchResponse(syms, '20261217'));
      }
      if (url.includes('getTopicZTPool')) {
        return createJsonResponse({
          rc: 0,
          data: {
            qdate: 20261217,
            pool: [
              { c: '300308', n: '中际旭创', lbc: 2, fbt: 93500, zbc: 0, fund: 1.5e8, ltsz: 1.2e11, hybk: '通信设备', zdp: 20 },
            ],
          },
        });
      }
      if (url.includes('getTopicZBPool') || url.includes('getTopicDTPool')) {
        return createJsonResponse({ rc: 0, data: { qdate: 20261217, pool: [] } });
      }
      return new Response('unavailable', { status: 503 });
    }) as typeof fetch;

    const snapshot = await getDragonHeadV2Snapshot({
      mode: 'live',
      refresh: true,
      now: new Date('2026-12-17T02:15:00.000Z'), // 10:15 CST intraday
    });

    expect(snapshot.snapshotMode).toBe('live');
    expect(snapshot.degraded).toBe(false);
    expect(snapshot.warnings).toEqual([]);
    expect(snapshot.upstreamStatus.marketQuotes.ok).toBe(true);
    expect(snapshot.upstreamStatus.marketQuotes.source).toBe('qt.gtimg.cn');
    expect(snapshot.upstreamStatus.marketQuotes.count).toBeGreaterThanOrEqual(200);
    expect(snapshot.flyPool.length).toBeGreaterThan(20);
    expect(snapshot.prePool.length).toBeGreaterThan(5);
  });

  it('degrades gracefully to quote-estimated sentiment when push2ex limit pool fails', async () => {
    const clistRows = buildSyntheticClistDiff(2100, false);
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
      now: new Date('2026-12-17T02:15:00.000Z'), // 10:15 CST intraday
    });

    expect(snapshot.snapshotMode).toBe('live');
    expect(snapshot.degraded).toBe(false);
    expect(snapshot.sentiment.source).toBe('live_estimate');
    expect(snapshot.sentiment.ztN).toBeGreaterThanOrEqual(1);
    expect(snapshot.warnings.some((w) => w.includes('涨停/炸板/跌停池暂不可用'))).toBe(true);
  });

  it('auto-switches to shared T-1 close freeze during pre-market without hitting EastMoney clist and overlays live news & US indices', async () => {
    let clistCalls = 0;

    global.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/qt/clist/get')) {
        clistCalls += 1;
        return new Response('should not be called pre-market', { status: 500 });
      }
      if (url.includes('qt.gtimg.cn/q=')) {
        return createTextResponse(
          'v_usIXIC="200~纳指~IXIC~18800.00~18400.00~18500~1~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~2026-12-16 05:00:00";',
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
                    create_time: '2026-12-17 08:15:00',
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
      now: new Date('2026-12-17T00:45:00.000Z'), // 08:45 CST pre-market!
    });

    expect(clistCalls).toBe(0);
    expect(snapshot.snapshotMode).toBe('t1_frozen');
    expect(snapshot.degraded).toBe(false);
    expect(snapshot.warnings).toEqual([]);
    expect(snapshot.modeLabel).toContain('T-1 收盘定格');
    expect(snapshot.flyPool.length).toBeGreaterThan(50);
    expect(snapshot.prePool.length).toBeGreaterThan(10);
    expect(snapshot.newsRating.totalNewsCount).toBe(1);
    const powerDir = snapshot.newsRating.directions.find((d) => d.key === 'power');
    expect(powerDir?.posNewsCount).toBe(1);
    const nasdaq = snapshot.indices.find((i) => i.code === 'usIXIC');
    expect(nasdaq?.changePct).toBeCloseTo(2.17, 1);
  });

  it('auto-switches to shared T-1 close freeze during 09:20 pre-auction vol=0', async () => {
    const volZeroRows = buildSyntheticClistDiff(2100, true);

    global.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/qt/clist/get')) {
        return createJsonResponse({ rc: 0, data: { diff: url.includes('m%3A1%2Bt%3A2') ? volZeroRows : [] } });
      }
      if (url.includes('push2ex.eastmoney.com')) {
        return createJsonResponse({ rc: 0, data: { qdate: 20261217, pool: [] } });
      }
      if (url.includes('qt.gtimg.cn/q=')) {
        return createTextResponse('');
      }
      return new Response('unavailable', { status: 503 });
    }) as typeof fetch;

    const snapshot = await getDragonHeadV2Snapshot({
      mode: 'auto',
      refresh: true,
      now: new Date('2026-12-17T01:20:00.000Z'), // 09:20 CST early auction vol=0
    });

    expect(snapshot.snapshotMode).toBe('t1_frozen');
    expect(snapshot.degraded).toBe(false);
    expect(snapshot.warnings).toEqual([]);
  });

  it('falls back seamlessly to shared T-1 snapshot when all live quote upstreams fail', async () => {
    global.fetch = jest.fn(async () => {
      throw new Error('network_blocked');
    }) as typeof fetch;

    const snapshot = await getDragonHeadV2Snapshot({
      mode: 'auto',
      refresh: true,
      now: new Date('2026-12-17T02:15:00.000Z'), // 10:15 CST intraday
    });

    expect(snapshot.snapshotMode).toBe('t1_fallback');
    expect(snapshot.degraded).toBe(true);
    expect(snapshot.flyPool.length).toBeGreaterThan(50);
    expect(snapshot.warnings.length).toBeGreaterThan(0);
  });

  it('overlays live push2ex Bv2 sentiment and activates clist cooldown when all quote upstreams fail on edge nodes', async () => {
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
            qdate: 20261217,
            pool: [
              { c: '600719', n: '大连热电', lbc: 3, fbt: 93000, zbc: 0, fund: 8e7, ltsz: 3e9, hybk: '电力', zdp: 10 },
            ],
          },
        });
      }
      if (url.includes('getTopicZBPool') || url.includes('getTopicDTPool')) {
        return createJsonResponse({ rc: 0, data: { qdate: 20261217, pool: [] } });
      }
      if (url.includes('qt.gtimg.cn')) return createTextResponse('');
      return new Response('unavailable', { status: 503 });
    }) as typeof fetch;

    const intradayNow = new Date('2026-12-17T02:15:00.000Z');
    const first = await getDragonHeadV2Snapshot({ mode: 'auto', refresh: true, now: intradayNow });
    expect(first.snapshotMode).toBe('t1_fallback');
    expect(first.degraded).toBe(true);
    expect(first.sentiment.source).toBe('eastmoney_pool');
    expect(first.sentiment.ztN).toBe(1);
    const callsAfterFirst = clistCalls;
    expect(callsAfterFirst).toBeGreaterThan(0);

    // Second refresh should short-circuit clist via cooldown without extra network stalls
    const second = await getDragonHeadV2Snapshot({ mode: 'auto', refresh: true, now: intradayNow });
    expect(second.snapshotMode).toBe('t1_fallback');
    expect(clistCalls).toBe(callsAfterFirst);
  });

  it('maintains backward compatibility with legacy dragon-head-t1.json lacking chanlunGraft and marketBreadthThrottle while enriching live runs', async () => {
    // 1. Bundled legacy T-1 packet lacks chanlunGraft / marketBreadthThrottle -> snapshot derives G3 fallback cleanly
    global.fetch = jest.fn(async () => new Response('offline', { status: 503 })) as typeof fetch;
    const t1Snap = await getDragonHeadV2Snapshot({
      mode: 't1',
      refresh: true,
      now: new Date('2026-12-17T00:45:00.000Z'),
    });
    expect(t1Snap.marketBreadthThrottle).toBeDefined();
    expect(['RISK_ON', 'CAUTION', 'RISK_OFF']).toContain(t1Snap.marketBreadthThrottle!.regime);
    expect([1, 0.5, 0.3]).toContain(t1Snap.marketBreadthThrottle!.budgetMultiplier);
    expect(t1Snap.prePool.length).toBeGreaterThan(0);

    // 2. Live pipeline populates both G3 marketBreadthThrottle and per-stock chanlunGraft tags
    resetDragonHeadV2ProviderStateForTests();
    const clistRows = buildSyntheticClistDiff(2100, false);
    const klineRows = buildSyntheticDailyKlineRows();
    global.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/qt/clist/get')) {
        return createJsonResponse({ rc: 0, data: { diff: url.includes('m%3A1%2Bt%3A2') ? clistRows : [] } });
      }
      if (url.includes('getTopicZTPool')) {
        return createJsonResponse({
          rc: 0,
          data: {
            qdate: 20261217,
            pool: [
              { c: '600001', n: '样本股0', lbc: 2, fbt: 93200, zbc: 0, fund: 9e7, ltsz: 6e9, hybk: '通信设备', zdp: 10 },
            ],
          },
        });
      }
      if (url.includes('getTopicZBPool') || url.includes('getTopicDTPool')) {
        return createJsonResponse({ rc: 0, data: { qdate: 20261217, pool: [] } });
      }
      if (url.includes('web.ifzq.gtimg.cn')) {
        const paramMatch = url.match(/param=([a-z0-9]+)/i);
        const sym = paramMatch?.[1] ?? 'sh600001';
        return createJsonResponse({ data: { [sym]: { day: klineRows } } });
      }
      return createJsonResponse({});
    }) as typeof fetch;

    const liveSnap = await getDragonHeadV2Snapshot({
      mode: 'live',
      refresh: true,
      now: new Date('2026-12-17T07:30:00.000Z'),
    });
    expect(liveSnap.marketBreadthThrottle).toBeDefined();
    expect(liveSnap.marketBreadthThrottle!.regime).toBe('RISK_ON');
    expect(liveSnap.marketBreadthThrottle!.budgetMultiplier).toBe(1);
    expect(liveSnap.funnelStats.chanlunGraftCoveredCount).toBeGreaterThan(0);
    expect(liveSnap.prePool.some((item) => Boolean(item.chanlunGraft?.summaryTag))).toBe(true);
  });
});
