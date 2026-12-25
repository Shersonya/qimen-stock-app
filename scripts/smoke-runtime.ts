type SmokeContext = Record<string, unknown>;

type PageCase = {
  kind: 'page';
  name: string;
  path: string;
  expectText?: string;
};

type ApiCase = {
  kind: 'api';
  name: string;
  path: string;
  method?: 'GET' | 'POST';
  body?: Record<string, unknown> | ((context: SmokeContext) => Record<string, unknown>);
  summarize?: (payload: unknown) => Record<string, unknown>;
};

type SmokeCase = PageCase | ApiCase;

type SmokeResult = {
  name: string;
  status: number | 'FETCH_ERROR';
  durationMs: number;
  ok: boolean;
  details?: Record<string, unknown>;
  error?: string;
};

const DEFAULT_TIMEOUT_MS = 45_000;
const defaultBaseUrl = process.env.SMOKE_BASE_URL || 'http://127.0.0.1:3100';

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object'
    ? (value as Record<string, unknown>)
    : {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function findMissingSummaryFields(details: Record<string, unknown>) {
  return Object.entries(details)
    .filter(([, value]) => value === null || value === undefined)
    .map(([key]) => key);
}

const smokeCases: SmokeCase[] = [
  {
    kind: 'page',
    name: 'page:/',
    path: '/',
    expectText: '奇门量化工作台',
  },
  {
    kind: 'page',
    name: 'page:/dashboard',
    path: '/dashboard',
    expectText: '奇门吉气总览',
  },
  {
    kind: 'page',
    name: 'page:/screen',
    path: '/screen',
    expectText: '四层滤网控制台',
  },
  {
    kind: 'page',
    name: 'page:/strategy',
    path: '/strategy',
    expectText: '多策略选股工作台',
  },
  {
    kind: 'page',
    name: 'page:/chanlun',
    path: '/chanlun',
    expectText: 'A 股缠论可视化与参数调优',
  },
  {
    kind: 'page',
    name: 'page:/stock-pool',
    path: '/stock-pool',
    expectText: '股票池',
  },
  {
    kind: 'page',
    name: 'page:/diagnosis',
    path: '/diagnosis',
    expectText: '个股深度诊断',
  },
  {
    kind: 'page',
    name: 'page:/settings',
    path: '/settings',
    expectText: '系统设置',
  },
  {
    kind: 'api',
    name: 'api:market-dashboard',
    path: '/api/market-dashboard',
    body: {},
    summarize: (payload) => {
      const data = asRecord(payload);
      const cache = asRecord(data.cache);
      const marketSignal = asRecord(data.marketSignal);
      return {
        universeSize: data.universeSize ?? null,
        cacheSource: cache.source ?? null,
        signal: marketSignal.statusLabel ?? null,
      };
    },
  },
  {
    kind: 'api',
    name: 'api:chanlun:kline',
    path: '/api/chanlun/kline?code=300308',
    method: 'GET',
    summarize: (payload) => {
      const data = asRecord(payload);
      const bars = asArray(data.bars);
      if (bars.length < 60) {
        throw new Error('chanlun kline returned insufficient bars');
      }
      return {
        code: data.code ?? null,
        name: data.name ?? null,
        bars: bars.length,
        asOf: data.asOf ?? null,
      };
    },
  },
  {
    kind: 'api',
    name: 'api:dragon-head:v2:snapshot',
    path: '/api/dragon-head/v2/snapshot',
    method: 'GET',
    summarize: (payload) => {
      const data = asRecord(payload);
      const sentiment = asRecord(data.sentiment);
      const funnel = asRecord(data.funnelStats);
      const audit = asRecord(data.policyAudit);
      if (audit.ok !== true) {
        throw new Error('dragon-head v2 policyAudit failed');
      }
      if (!(Number(funnel.flyCount) > 0) || !(Number(funnel.preCount) > 0)) {
        throw new Error('dragon-head v2 funnel pools are empty');
      }
      return {
        mode: data.snapshotMode ?? null,
        degraded: data.degraded ?? null,
        asOf: data.asOf ?? null,
        temp: sentiment.temp ?? null,
        phase: sentiment.phaseCn ?? null,
        flyCount: funnel.flyCount ?? null,
        preCount: funnel.preCount ?? null,
        finalCount: funnel.finalCount ?? null,
      };
    },
  },
  {
    kind: 'api',
    name: 'api:dragon-head:monitor',
    path: '/api/dragon-head/monitor',
    body: {},
    summarize: (payload) => {
      const data = asRecord(payload);
      const trendSwitch = asRecord(data.trendSwitch);
      const circuitBreaker = asRecord(data.circuitBreaker);
      return {
        aiAdviceEnabled: data.aiAdviceEnabled ?? null,
        instruction: trendSwitch.instruction ?? null,
        breaker: circuitBreaker.triggered ?? null,
      };
    },
  },
  {
    kind: 'api',
    name: 'api:dragon-head:candidates',
    path: '/api/dragon-head/candidates',
    body: {},
    summarize: (payload) => {
      const data = asRecord(payload);
      const items = asArray(data.items);
      const firstItem = asRecord(items[0]);
      const strength = asRecord(firstItem.strength);
      return {
        total: data.total ?? null,
        first: firstItem.stockCode ?? '(none)',
        confidence: strength.confidence ?? '(unavailable)',
      };
    },
  },
  {
    kind: 'api',
    name: 'api:market-screen',
    path: '/api/market-screen',
    body: {
      filters: {
        hour: {
          door: '开门',
        },
      },
      page: 1,
      pageSize: 5,
    },
    summarize: (payload) => {
      const data = asRecord(payload);
      const meta = asRecord(data.meta);
      const items = asArray(data.items);
      const firstItem = asRecord(items[0]);
      const stock = asRecord(firstItem.stock);
      return {
        total: data.total ?? null,
        source: meta.source ?? null,
        first: stock.code ?? '(none)',
      };
    },
  },
  {
    kind: 'api',
    name: 'api:tdx-scan',
    path: '/api/tdx-scan',
    body: {
      signalType: 'both',
      page: 1,
      pageSize: 5,
    },
    summarize: (payload) => {
      const data = asRecord(payload);
      const meta = asRecord(data.meta);
      const items = asArray(data.items);
      const firstItem = asRecord(items[0]);
      return {
        total: data.total ?? null,
        cached: meta.cached ?? null,
        universeSource: meta.universeSource ?? null,
        first: firstItem.stockCode ?? '(none)',
      };
    },
  },
  {
    kind: 'api',
    name: 'api:tdx-scan:limit-up-30d',
    path: '/api/tdx-scan',
    body: {
      signalType: 'both',
      requireRecentLimitUp30d: true,
      page: 1,
      pageSize: 5,
    },
    summarize: (payload) => {
      const data = asRecord(payload);
      const items = asArray(data.items);
      const firstItem = asRecord(items[0]);
      const base = asRecord(data.meta);
      if (
        items.some((entry) => !(Number(asRecord(entry).recentLimitUpCount30d) > 0))
      ) {
        throw new Error('近 30 日涨停过滤返回了未命中涨停的标的');
      }
      return {
        total: data.total ?? null,
        universeSource: base.universeSource ?? null,
        first: firstItem.stockCode ?? '(none)',
        firstLimitUpCount: firstItem.recentLimitUpCount30d ?? 0,
      };
    },
  },
  {
    kind: 'api',
    name: 'api:limit-up',
    path: '/api/limit-up',
    body: {
      lookbackDays: 5,
      minLimitUpCount: 1,
      page: 1,
      pageSize: 5,
      sortBy: 'limitUpCount',
      sortOrder: 'desc',
    },
    summarize: (payload) => {
      const data = asRecord(payload);
      const meta = asRecord(data.meta);
      const items = asArray(data.items);
      const firstItem = asRecord(items[0]);
      return {
        total: data.total ?? null,
        source: meta.source ?? 'live',
        filterDate: data.filterDate ?? null,
        first: firstItem.stockCode ?? '(none)',
      };
    },
  },
  {
    kind: 'api',
    name: 'api:qimen',
    path: '/api/qimen',
    body: {
      stockCode: '600519',
    },
    summarize: (payload) => {
      const data = asRecord(payload);
      const stock = asRecord(data.stock);
      const patternAnalysis = asRecord(data.patternAnalysis);
      const deepDiagnosis = asRecord(data.deepDiagnosis);
      return {
        stock: stock.code ?? null,
        rating: patternAnalysis.rating ?? null,
        action: deepDiagnosis.actionLabel ?? null,
      };
    },
  },
  {
    kind: 'api',
    name: 'api:batch-diagnosis',
    path: '/api/batch-diagnosis',
    body: {
      stockCodes: ['600519', '000001'],
    },
    summarize: (payload) => {
      const data = asArray(payload);
      const firstItem = asRecord(data[0]);
      return {
        total: data.length,
        first: firstItem.stockCode ?? null,
      };
    },
  },
  {
    kind: 'api',
    name:'api:history',path:'/api/history',body:{stockCode:'600519'},
    summarize:(payload)=>{
      const rows=asArray(payload);
      if(!rows.length||rows.length>90)throw Error('日线数量异常');
      return {bars:rows.length,asOf:asRecord(rows.at(-1)).tradeDate};
    },
  },
  {
    kind:'api',
    name: 'api:backtest',
    path: '/api/backtest',
    body: {
      items: [{stock:{code:'600519',name:'贵州茅台',market:'SH',listingDate:'2001-08-27'}}],
      lookbackDays: 30,
    },
    summarize: (payload) => {
      const data = asRecord(payload);
      const summary = asRecord(data.summary);
      if (!Number(summary.totalSamples)) throw new Error('回测未生成有效样本');
      return {
        samples: summary.totalSamples ?? null,
        hitRate: summary.hitRate ?? null,
      };
    },
  },
  {
    kind: 'api',
    name: 'api:stock-pool:validate',
    path: '/api/stock-pool',
    body: {
      action: 'validate-pool',
      pool: {
        id: 'smoke_pool',
        name: '冒烟验收池',
        createdAt: '2026-03-21T00:00:00.000Z',
        updatedAt: '2026-03-21T00:00:00.000Z',
        stocks: [
          {
            stockCode: '600519',
            stockName: '贵州茅台',
            market: 'SH',
            addReason: 'manual',
            addDate: '2026-03-21',
          },
        ],
      },
    },
    summarize: (payload) => {
      const data = asRecord(payload);
      const pool = asRecord(data.pool);
      const stocks = asArray(pool.stocks);
      return {
        persistence: data.persistence ?? null,
        stockCount: stocks.length,
      };
    },
  },
];

function printResult(result: SmokeResult) {
  const prefix = result.ok ? 'PASS' : 'FAIL';
  const details = result.details ? ` ${JSON.stringify(result.details)}` : '';
  const error = result.error ? ` ${result.error}` : '';

  console.log(
    `${prefix} ${result.name} status=${result.status} durationMs=${result.durationMs}${details}${error}`,
  );
}

async function fetchWithTimeout(
  input: string,
  init?: RequestInit,
  timeoutMs = DEFAULT_TIMEOUT_MS,
) {
  return fetch(input, {
    ...init,
    signal: AbortSignal.timeout(timeoutMs),
  });
}

async function runPageCase(baseUrl: string, testCase: PageCase): Promise<SmokeResult> {
  const startedAt = Date.now();

  try {
    const response = await fetchWithTimeout(`${baseUrl}${testCase.path}`);
    const html = await response.text();
    const includesExpectedText = testCase.expectText ? html.includes(testCase.expectText) : true;
    const ok = response.ok && includesExpectedText;

    return {
      name: testCase.name,
      status: response.status,
      durationMs: Date.now() - startedAt,
      ok,
      details: {
        expectedText: testCase.expectText ?? null,
        matched: includesExpectedText,
      },
      error: ok ? undefined : 'page smoke assertion failed',
    };
  } catch (error) {
    return {
      name: testCase.name,
      status: 'FETCH_ERROR',
      durationMs: Date.now() - startedAt,
      ok: false,
      error: String(error),
    };
  }
}

async function runApiCase(
  baseUrl: string,
  context: SmokeContext,
  testCase: ApiCase,
): Promise<SmokeResult> {
  const startedAt = Date.now();
  const method = testCase.method ?? 'POST';
  const body = typeof testCase.body === 'function' ? testCase.body(context) : testCase.body;

  try {
    const response = await fetchWithTimeout(`${baseUrl}${testCase.path}`, {
      method,
      ...(method === 'POST'
        ? {
            headers: {
              'content-type': 'application/json',
            },
            body: JSON.stringify(body ?? {}),
          }
        : {}),
    });
    const payload = (await response.json()) as Record<string, unknown>;
    const details = testCase.summarize ? testCase.summarize(payload) : undefined;
    const missingSummaryFields = details
      ? findMissingSummaryFields(details)
      : [];
    const ok = response.ok && missingSummaryFields.length === 0;

    context[testCase.name] = payload;

    return {
      name: testCase.name,
      status: response.status,
      durationMs: Date.now() - startedAt,
      ok,
      details,
      error: !response.ok
        ? JSON.stringify(payload.error ?? payload)
        : missingSummaryFields.length > 0
          ? `missing summary fields: ${missingSummaryFields.join(', ')}`
          : undefined,
    };
  } catch (error) {
    return {
      name: testCase.name,
      status: 'FETCH_ERROR',
      durationMs: Date.now() - startedAt,
      ok: false,
      error: String(error),
    };
  }
}

async function main() {
  const context: SmokeContext = {};
  const results: SmokeResult[] = [];

  console.log(`Running runtime smoke against ${defaultBaseUrl}`);

  for (const testCase of smokeCases) {
    const result =
      testCase.kind === 'page'
        ? await runPageCase(defaultBaseUrl, testCase)
        : await runApiCase(defaultBaseUrl, context, testCase);

    results.push(result);
    printResult(result);
  }

  const passed = results.filter((item) => item.ok).length;
  const failed = results.length - passed;

  console.log(
    `Smoke summary: passed=${passed} failed=${failed} total=${results.length}`,
  );

  if (failed > 0) {
    process.exitCode = 1;
  }
}

void main();
