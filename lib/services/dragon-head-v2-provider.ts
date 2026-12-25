import { evaluateAShareChanlunGraft } from '@/lib/chanlun/engine';
import type {
  ChanlunGraftTag,
  DailyFeatureMetrics,
  DragonHeadV2Snapshot,
  DragonHeadV2SnapshotMode,
  LimitPoolEntry,
  MarketIndexQuote,
  NewsDirectionCandidate,
  NewsDirectionSectorFlow,
  NewsItem,
  NewsSourceStatus,
  PersistedT1FreezePacket,
  RawMarketQuote,
} from '@/lib/contracts/dragon-head-v2';
import {
  BACKTEST_REFERENCE,
  auditPolicy,
  buildAuctionPool,
  buildFinalPool,
  buildIntradayPool,
  buildSignalAndPrePools,
  calcBv2Sentiment,
  calcDailyFeatures,
  calcMarketBreadthThrottle,
  calcYesterdayLimitUpPremium,
  dtPrice,
  excludeReason,
  purgeMarketPools,
  toChanlunGraftTag,
  ztPrice,
  type AuctionSnapInput,
  type PurgedMarketPools,
} from '@/lib/dragon-head-v2/core';
import {
  NEWS_DIRECTIONS,
  buildNewsItem,
  rateNewsDirections,
} from '@/lib/dragon-head-v2/news';
import { getTdxSectorByCode } from '@/lib/dragon-head-v2/sector-map';
import {
  getSharedT1Freeze,
  isOfficialPostCloseFreezePacket,
  type LoadedT1Freeze,
} from '@/lib/services/dragon-head-v2-t1';
import type { StockHistoryPoint } from '@/lib/services/stock-history';
import { mapWithConcurrency } from '@/lib/utils/async';
import { getShanghaiDateString, shiftDateString } from '@/lib/utils/date';
import { fetchWithTimeout } from '@/lib/utils/fetch';

const EM_UT = 'c92c50e6b0fab2c17cd5e276e9a79c42';
const EM_POOL_UT = '7eea3edcaed734bea9cbfc24409ed989';
const CLIST_PARTS = ['m:1+t:2', 'm:0+t:6', 'm:1+t:23', 'm:0+t:80'] as const;
const CLIST_FIELDS = 'f2,f3,f5,f6,f8,f10,f12,f14,f15,f16,f17,f18,f21,f62,f100,f103';

const SNAPSHOT_CACHE_TTL_MS = 45_000;
const AUX_CACHE_TTL_MS = 180_000;
const CLIST_TIMEOUT_MS = 3_200;
const CLIST_COLLECT_TIMEOUT_MS = 10_000;
const LIMIT_POOL_TIMEOUT_MS = 3_200;
const LIMIT_POOL_COLLECT_TIMEOUT_MS = 8_000;
const TENCENT_BATCH_TIMEOUT_MS = 3_500;
const TENCENT_BATCH_SIZE = 80;
const SINA_HQ_TIMEOUT_MS = 2_200;
const SECTOR_FLOW_TIMEOUT_MS = 3_000;
const NEWS_TIMEOUT_MS = 3_200;
const UPSTREAM_FAILURE_COOLDOWN_MS = 300_000;
const LIVE_MIN_ACTIVE_STOCKS = 100;
const LIVE_DAILY_FEAT_MAX_FETCH = 42;
const LIVE_DAILY_FEAT_BUDGET_MS = 3_500;

const CN_INDEX_DEFS = [
  { code: 'sh000001', name: '上证指数' },
  { code: 'sz399001', name: '深证成指' },
  { code: 'sz399006', name: '创业板指' },
] as const;

const US_INDEX_DEFS = [
  { code: 'usIXIC', name: '纳指' },
  { code: 'usINX', name: '标普500' },
  { code: 'usDJI', name: '道指' },
] as const;

const REQUEST_HEADERS = {
  accept: 'application/json,text/plain,*/*',
  'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8',
  'user-agent':
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
};

type CachedValue<T> = {
  expiresAt: number;
  value: T;
};

type AuxMarketData = {
  indices: MarketIndexQuote[];
  usQuotesByCode: Record<string, { pct: number | null; name?: string }>;
  quoteDateCn: string | null;
  quoteDateUs: string | null;
  sectorFlowsByKey: Record<string, NewsDirectionSectorFlow>;
  news: NewsItem[];
  newsSources: NewsSourceStatus[];
  indicesStatus: { ok: boolean; source: string; count: number; error?: string };
  sectorFlowStatus: { ok: boolean; source: string; count: number; error?: string };
  updatedAt: string;
};

const snapshotCache = new Map<string, CachedValue<DragonHeadV2Snapshot>>();
const inflightSnapshot = new Map<string, Promise<DragonHeadV2Snapshot>>();
let auxCache: CachedValue<AuxMarketData> | null = null;
let inflightAux: Promise<AuxMarketData> | null = null;

let dailyFeatCacheDate = '';
const dailyFeatCache = new Map<string, DailyFeatureMetrics>();
const chanlunGraftCache = new Map<string, ChanlunGraftTag>();

let auctionFreezeDate = '';
const auctionFreezeMap = new Map<string, AuctionSnapInput>();
let clistDisabledUntil = 0;
let limitPoolDisabledUntil = 0;
let sinaQuotesDisabledUntil = 0;
let sectorFlowDisabledUntil = 0;
const newsSourceDisabledUntil = new Map<string, number>();

export function resetDragonHeadV2ProviderStateForTests() {
  snapshotCache.clear();
  inflightSnapshot.clear();
  auxCache = null;
  inflightAux = null;
  dailyFeatCacheDate = '';
  dailyFeatCache.clear();
  chanlunGraftCache.clear();
  auctionFreezeDate = '';
  auctionFreezeMap.clear();
  clistDisabledUntil = 0;
  limitPoolDisabledUntil = 0;
  sinaQuotesDisabledUntil = 0;
  sectorFlowDisabledUntil = 0;
  newsSourceDisabledUntil.clear();
}

export function getExpectedCompletedTradingDate(
  clock: ReturnType<typeof getShanghaiClock>,
): string {
  const { date, weekday, hhmm } = clock;
  if (weekday >= 1 && weekday <= 5) {
    if (hhmm >= 1505) return date;
    return shiftDateString(date, weekday === 1 ? -3 : -1);
  }
  return shiftDateString(date, weekday === 6 ? -1 : -2);
}

export function getShanghaiClock(now = new Date()): {
  date: string;
  compactDate: string;
  hhmm: number;
  timeText: string;
  weekday: number; // 0=Sun..6=Sat
} {
  const date = getShanghaiDateString(now);
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Shanghai',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    weekday: 'short',
    hour12: false,
  }).formatToParts(now);

  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  const second = parts.find((p) => p.type === 'second')?.value ?? '00';
  const weekdayStr = parts.find((p) => p.type === 'weekday')?.value ?? 'Mon';
  const weekdayMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };

  return {
    date,
    compactDate: date.replaceAll('-', ''),
    hhmm: hour * 100 + minute,
    timeText: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:${second}`,
    weekday: weekdayMap[weekdayStr] ?? 1,
  };
}

function toFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed || trimmed === '-') return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function parseEastMoneyClistRow(raw: Record<string, unknown>): RawMarketQuote | null {
  const code = String(raw.f12 ?? '').trim();
  const name = String(raw.f14 ?? '').trim();
  if (!/^\d{6}$/.test(code) || !name) return null;

  const price = toFiniteNumber(raw.f2) ?? 0;
  const pct = toFiniteNumber(raw.f3) ?? 0;
  const vol = toFiniteNumber(raw.f5) ?? 0;
  const amt = toFiniteNumber(raw.f6) ?? 0;
  const turnoverRate = toFiniteNumber(raw.f8) ?? 0;
  const volumeRatio = toFiniteNumber(raw.f10) ?? 0;
  const high = toFiniteNumber(raw.f15) ?? 0;
  const low = toFiniteNumber(raw.f16) ?? 0;
  const open = toFiniteNumber(raw.f17) ?? 0;
  const prevClose = toFiniteNumber(raw.f18) ?? 0;
  const mvYuan = toFiniteNumber(raw.f21) ?? 0;
  const mainNetInYuan = toFiniteNumber(raw.f62);
  const industryRaw = typeof raw.f100 === 'string' ? raw.f100.trim() : '';
  const conceptsRaw = typeof raw.f103 === 'string' ? raw.f103.trim() : '';

  return {
    code,
    name,
    price,
    pct,
    prevClose,
    open,
    high,
    low,
    vol,
    amt,
    turnoverRate,
    volumeRatio,
    mvYi: mvYuan > 0 ? mvYuan / 1e8 : 0,
    mainNetInYi: mainNetInYuan != null ? mainNetInYuan / 1e8 : null,
    industry: industryRaw && industryRaw !== '-' ? industryRaw : '',
    concepts: conceptsRaw && conceptsRaw !== '-' ? conceptsRaw : '',
  };
}

type StockQuoteMeta = {
  industry?: string;
  concepts?: string;
};

function getClistTimeoutMs(): number {
  return process.env.QIMEN_COLLECT === '1' ? CLIST_COLLECT_TIMEOUT_MS : CLIST_TIMEOUT_MS;
}

function getLimitPoolTimeoutMs(): number {
  return process.env.QIMEN_COLLECT === '1'
    ? LIMIT_POOL_COLLECT_TIMEOUT_MS
    : LIMIT_POOL_TIMEOUT_MS;
}

async function fetchClistFromHost(host: string): Promise<RawMarketQuote[]> {
  const timeoutMs = getClistTimeoutMs();
  const settled = await Promise.allSettled(
    CLIST_PARTS.map(async (fsParam) => {
      const url =
        `https://${host}/api/qt/clist/get?fs=${encodeURIComponent(fsParam)}` +
        `&fltt=2&invt=2&fields=${CLIST_FIELDS}&fid=f12&po=1&pn=1&pz=6000&np=1&ut=${EM_UT}`;
      const response = await fetchWithTimeout(
        url,
        {
          cache: 'no-store',
          headers: { ...REQUEST_HEADERS, referer: 'https://quote.eastmoney.com/' },
        },
        timeoutMs,
      );
      if (!response.ok) {
        throw new Error(`http_${response.status}`);
      }
      const payload = (await response.json()) as {
        rc?: number;
        data?: { diff?: Array<Record<string, unknown>> };
      };
      if (!payload || payload.rc !== 0 || !Array.isArray(payload.data?.diff)) {
        throw new Error(`rc_${payload?.rc ?? 'unknown'}`);
      }
      return payload.data.diff;
    }),
  );

  const seen = new Set<string>();
  const quotes: RawMarketQuote[] = [];
  let firstError = '';
  for (const res of settled) {
    if (res.status !== 'fulfilled') {
      if (!firstError) {
        firstError = res.reason instanceof Error ? res.reason.message : String(res.reason);
      }
      continue;
    }
    for (const row of res.value) {
      const parsed = parseEastMoneyClistRow(row);
      if (!parsed || seen.has(parsed.code)) continue;
      seen.add(parsed.code);
      quotes.push(parsed);
    }
  }
  if (quotes.length === 0 && firstError) {
    throw new Error(firstError);
  }
  return quotes;
}

export function parseTencentStockQuoteLine(
  body: string,
  metaByCode?: Record<string, StockQuoteMeta>,
): { quote: RawMarketQuote; tradeDate: string | null } | null {
  const parts = body.split('~');
  if (parts.length < 40) return null;

  const name = (parts[1] ?? '').trim();
  const code = (parts[2] ?? '').trim();
  if (!/^\d{6}$/.test(code) || !name) return null;

  const price = toFiniteNumber(parts[3]) ?? 0;
  const prevClose = toFiniteNumber(parts[4]) ?? 0;
  const open = toFiniteNumber(parts[5]) ?? 0;
  const rawVol = toFiniteNumber(parts[6]) ?? 0;
  const pctRaw = toFiniteNumber(parts[32]);
  const pct =
    pctRaw != null
      ? pctRaw
      : price > 0 && prevClose > 0
        ? Math.round(((price - prevClose) / prevClose) * 10000) / 100
        : 0;
  const high = toFiniteNumber(parts[33]) ?? 0;
  const low = toFiniteNumber(parts[34]) ?? 0;

  const slash35 = (parts[35] ?? '').split('/');
  const amtFrom35 = slash35.length >= 3 ? toFiniteNumber(slash35[2]) : null;
  const amtWan37 = toFiniteNumber(parts[37]);
  const amt = amtFrom35 != null && amtFrom35 >= 0 ? amtFrom35 : (amtWan37 ?? 0) * 1e4;

  // STAR board (688xxx) reports raw volume in shares on qt.gtimg.cn instead of 100-share hands.
  let vol = rawVol;
  if (rawVol > 0 && price > 0 && amt > 0) {
    const ratioAsShares = (rawVol * price) / amt;
    const ratioAsHands = (rawVol * 100 * price) / amt;
    if (Math.abs(ratioAsShares - 1) < Math.abs(ratioAsHands - 1) && ratioAsHands > 10) {
      vol = Math.round(rawVol / 100);
    }
  }

  const turnoverRate = toFiniteNumber(parts[38]) ?? 0;
  const mvYi = toFiniteNumber(parts[44]) ?? 0;
  const volumeRatio = toFiniteNumber(parts[49]) ?? 0;

  const rawTs = parts[30] ?? '';
  const digits8 = rawTs.replace(/\D/g, '').slice(0, 8);
  const tradeDate = /^\d{8}$/.test(digits8) ? compactToDashed(digits8) : null;

  const meta = metaByCode?.[code];
  const tdx = getTdxSectorByCode(code);
  const industry = meta?.industry || tdx?.sub || tdx?.broad || '';
  const concepts = meta?.concepts || '';

  return {
    quote: {
      code,
      name,
      price,
      pct,
      prevClose,
      open,
      high,
      low,
      vol,
      amt,
      turnoverRate,
      volumeRatio,
      mvYi,
      mainNetInYi: null,
      industry,
      concepts,
    },
    tradeDate,
  };
}

export async function fetchTencentBatchQuotes(
  codes: string[],
  metaByCode?: Record<string, StockQuoteMeta>,
): Promise<{
  ok: boolean;
  quotes: RawMarketQuote[];
  quoteDateCn: string | null;
  error?: string;
}> {
  const uniqueCodes = Array.from(
    new Set(codes.filter((c) => /^\d{6}$/.test(c))),
  );
  if (uniqueCodes.length === 0) {
    return { ok: false, quotes: [], quoteDateCn: null, error: 'empty_codes' };
  }

  const chunks: string[][] = [];
  for (let i = 0; i < uniqueCodes.length; i += TENCENT_BATCH_SIZE) {
    chunks.push(uniqueCodes.slice(i, i + TENCENT_BATCH_SIZE));
  }

  const quotes: RawMarketQuote[] = [];
  const seen = new Set<string>();
  let quoteDateCn: string | null = null;
  let lastError: string | undefined;

  await mapWithConcurrency(chunks, 8, async (chunk) => {
    const syms = chunk.map(getTencentSymbol).join(',');
    try {
      const response = await fetchWithTimeout(
        `https://qt.gtimg.cn/q=${syms}`,
        { cache: 'no-store', headers: REQUEST_HEADERS },
        TENCENT_BATCH_TIMEOUT_MS,
      );
      if (!response.ok) {
        lastError = `http_${response.status}`;
        return;
      }
      const text = decodeGbkBuffer(await response.arrayBuffer());
      const lineRegex = /v_([a-zA-Z0-9_]+)="([^"]*)"/g;
      let match: RegExpExecArray | null = lineRegex.exec(text);
      while (match) {
        const parsed = parseTencentStockQuoteLine(match[2]!, metaByCode);
        if (parsed && !seen.has(parsed.quote.code)) {
          seen.add(parsed.quote.code);
          quotes.push(parsed.quote);
          if (parsed.tradeDate && (!quoteDateCn || parsed.tradeDate > quoteDateCn)) {
            quoteDateCn = parsed.tradeDate;
          }
        }
        match = lineRegex.exec(text);
      }
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
  });

  return {
    ok: quotes.length > 0,
    quotes,
    quoteDateCn,
    ...(quotes.length === 0 ? { error: lastError ?? 'tencent_empty' } : {}),
  };
}

export async function fetchSinaMarketQuotes(
  metaByCode?: Record<string, StockQuoteMeta>,
): Promise<{
  ok: boolean;
  quotes: RawMarketQuote[];
  error?: string;
}> {
  if (Date.now() < sinaQuotesDisabledUntil) {
    return { ok: false, quotes: [], error: 'sina_quotes_cooldown_active' };
  }

  const queries = [
    { page: 1, sort: 'changepercent', asc: 0 },
    { page: 2, sort: 'changepercent', asc: 0 },
    { page: 3, sort: 'changepercent', asc: 0 },
    { page: 4, sort: 'changepercent', asc: 0 },
    { page: 1, sort: 'changepercent', asc: 1 },
    { page: 1, sort: 'amount', asc: 0 },
    { page: 2, sort: 'amount', asc: 0 },
  ] as const;

  const settled = await Promise.allSettled(
    queries.map(async ({ page, sort, asc }) => {
      const url =
        'https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/Market_Center.getHQNodeData' +
        `?page=${page}&num=100&sort=${sort}&asc=${asc}&node=hs_a`;
      const response = await fetchWithTimeout(
        url,
        {
          cache: 'no-store',
          headers: { ...REQUEST_HEADERS, referer: 'https://finance.sina.com.cn/' },
        },
        SINA_HQ_TIMEOUT_MS,
      );
      if (!response.ok) {
        throw new Error(`http_${response.status}`);
      }
      const rows = (await response.json()) as Array<Record<string, unknown>> | null;
      if (!Array.isArray(rows)) {
        throw new Error('invalid_json');
      }
      return rows;
    }),
  );

  const seen = new Set<string>();
  const quotes: RawMarketQuote[] = [];
  let firstError = '';

  for (const res of settled) {
    if (res.status !== 'fulfilled') {
      if (!firstError) {
        firstError = res.reason instanceof Error ? res.reason.message : String(res.reason);
      }
      continue;
    }
    for (const raw of res.value) {
      const code = String(raw.code ?? '').trim();
      const name = String(raw.name ?? '').trim();
      if (!/^\d{6}$/.test(code) || !name || seen.has(code)) continue;
      seen.add(code);

      const price = toFiniteNumber(raw.trade) ?? 0;
      const pct = toFiniteNumber(raw.changepercent) ?? 0;
      const prevClose = toFiniteNumber(raw.settlement) ?? 0;
      const open = toFiniteNumber(raw.open) ?? 0;
      const high = toFiniteNumber(raw.high) ?? 0;
      const low = toFiniteNumber(raw.low) ?? 0;
      const volShares = toFiniteNumber(raw.volume) ?? 0;
      const amt = toFiniteNumber(raw.amount) ?? 0;
      const turnoverRate = toFiniteNumber(raw.turnoverratio) ?? 0;
      const nmcWan = toFiniteNumber(raw.nmc) ?? 0;
      const meta = metaByCode?.[code];
      const tdx = getTdxSectorByCode(code);

      quotes.push({
        code,
        name,
        price,
        pct,
        prevClose,
        open,
        high,
        low,
        vol: Math.round(volShares / 100),
        amt,
        turnoverRate,
        volumeRatio: 0,
        mvYi: nmcWan > 0 ? nmcWan / 1e4 : 0,
        mainNetInYi: null,
        industry: meta?.industry || tdx?.sub || tdx?.broad || '',
        concepts: meta?.concepts || '',
      });
    }
  }

  if (quotes.length === 0) {
    if (process.env.QIMEN_COLLECT !== '1') {
      sinaQuotesDisabledUntil = Date.now() + UPSTREAM_FAILURE_COOLDOWN_MS;
    }
    return { ok: false, quotes: [], error: firstError || 'sina_empty' };
  }

  sinaQuotesDisabledUntil = 0;
  return { ok: true, quotes };
}

export async function fetchAllAShareQuotes(options?: {
  seedCodes?: string[];
  metaByCode?: Record<string, StockQuoteMeta>;
  allowMultiSourceFallback?: boolean;
}): Promise<{
  ok: boolean;
  source: string;
  quotes: RawMarketQuote[];
  error?: string;
}> {
  let clistError = '';
  const clistInCooldown = Date.now() < clistDisabledUntil;

  if (!clistInCooldown) {
    const host = 'push2dycalc.eastmoney.com';
    try {
      const quotes = await fetchClistFromHost(host);
      if (quotes.length >= 2000) {
        clistDisabledUntil = 0;
        return { ok: true, source: host, quotes };
      }
      clistError = `${host}:too_few_rows_${quotes.length}`;
    } catch (error) {
      clistError = `${host}:${error instanceof Error ? error.message : String(error)}`;
    }

    if (process.env.QIMEN_COLLECT !== '1') {
      clistDisabledUntil = Date.now() + UPSTREAM_FAILURE_COOLDOWN_MS;
    }
  } else {
    clistError = 'clist_cooldown_active';
  }

  // Tier 2 / Tier 3: Cloud-resilient multi-source live quotes (Tencent qt.gtimg.cn + Sina HQ)
  if (options?.allowMultiSourceFallback !== false && process.env.QIMEN_COLLECT !== '1') {
    const seedCodes = Array.from(
      new Set([
        ...(options?.seedCodes ?? []),
        ...NEWS_DIRECTIONS.flatMap((dir) => dir.refs.map((r) => r.c)),
      ]),
    );
    const metaByCode = options?.metaByCode;

    const [tencentSeedRes, sinaRes] = await Promise.all([
      seedCodes.length > 0
        ? fetchTencentBatchQuotes(seedCodes, metaByCode)
        : Promise.resolve({ ok: false, quotes: [] as RawMarketQuote[], quoteDateCn: null, error: 'no_seeds' }),
      fetchSinaMarketQuotes(metaByCode),
    ]);

    const mergedByCode = new Map<string, RawMarketQuote>();
    for (const q of sinaRes.quotes) {
      mergedByCode.set(q.code, q);
    }
    const tencentSeen = new Set<string>();
    for (const q of tencentSeedRes.quotes) {
      tencentSeen.add(q.code);
      const prev = mergedByCode.get(q.code);
      mergedByCode.set(q.code, {
        ...q,
        industry: q.industry || prev?.industry || '',
        concepts: q.concepts || prev?.concepts || '',
      });
    }

    // Enrich top Sina gainers missing from Tencent seed batch so volumeRatio is exact.
    if (sinaRes.ok && sinaRes.quotes.length > 0) {
      const extraSinaCodes = sinaRes.quotes
        .filter((q) => !tencentSeen.has(q.code) && !excludeReason(q.code, q.name))
        .sort((a, b) => b.pct - a.pct)
        .slice(0, 240)
        .map((q) => q.code);
      if (extraSinaCodes.length > 0) {
        const extraRes = await fetchTencentBatchQuotes(extraSinaCodes, metaByCode);
        for (const q of extraRes.quotes) {
          const prev = mergedByCode.get(q.code);
          mergedByCode.set(q.code, {
            ...q,
            industry: q.industry || prev?.industry || '',
            concepts: q.concepts || prev?.concepts || '',
          });
        }
      }
    }

    const mergedQuotes = Array.from(mergedByCode.values());
    if (mergedQuotes.length >= LIVE_MIN_ACTIVE_STOCKS) {
      const source =
        sinaRes.ok && tencentSeedRes.ok
          ? 'sina+qt.gtimg.cn'
          : tencentSeedRes.ok
            ? 'qt.gtimg.cn'
            : 'sina_hq';
      return { ok: true, source, quotes: mergedQuotes };
    }

    const fallbackErrors = [
      clistError,
      tencentSeedRes.ok ? '' : `tencent:${tencentSeedRes.error ?? 'empty'}`,
      sinaRes.ok ? '' : `sina:${sinaRes.error ?? 'empty'}`,
    ]
      .filter(Boolean)
      .join('; ');

    return {
      ok: false,
      source: clistInCooldown ? 'cooldown_t1_fallback' : 'unavailable',
      quotes: [],
      error: fallbackErrors || 'all_quote_sources_unavailable',
    };
  }

  return {
    ok: false,
    source: clistInCooldown ? 'cooldown_t1_fallback' : 'unavailable',
    quotes: [],
    error: clistError || 'unavailable',
  };
}

type EastMoneyTopicPoolPayload = {
  rc?: number;
  data?: {
    qdate?: number | string;
    tc?: number;
    pool?: Array<Record<string, unknown>>;
  };
};

function parseLimitPoolItems(
  rows: Array<Record<string, unknown>> | undefined,
): Record<string, LimitPoolEntry> {
  const out: Record<string, LimitPoolEntry> = {};
  for (const raw of rows ?? []) {
    const code = String(raw.c ?? '').trim();
    if (!/^\d{6}$/.test(code)) continue;
    out[code] = {
      code,
      name: String(raw.n ?? '').trim(),
      lbc: Math.max(0, Math.floor(toFiniteNumber(raw.lbc) ?? 0)),
      fbt: Math.max(0, Math.floor(toFiniteNumber(raw.fbt) ?? 0)),
      zbc: Math.max(0, Math.floor(toFiniteNumber(raw.zbc) ?? 0)),
      fund: toFiniteNumber(raw.fund) ?? 0,
      ltsz: toFiniteNumber(raw.ltsz) ?? 0,
      hybk: String(raw.hybk ?? '').trim(),
      zdp: toFiniteNumber(raw.zdp) ?? 0,
    };
  }
  return out;
}

async function fetchTopicPool(
  endpoint: 'getTopicZTPool' | 'getTopicZBPool' | 'getTopicDTPool',
  compactDate: string,
): Promise<{ qdate: string; entries: Record<string, LimitPoolEntry> }> {
  const sort = endpoint === 'getTopicDTPool' ? 'fund:asc' : 'fbt:asc';
  const url =
    `https://push2ex.eastmoney.com/${endpoint}?ut=${EM_POOL_UT}` +
    `&dpt=wz.ztzt&Pageindex=0&Pagesize=500&sort=${encodeURIComponent(sort)}&date=${compactDate}`;
  const response = await fetchWithTimeout(
    url,
    {
      cache: 'no-store',
      headers: { ...REQUEST_HEADERS, referer: 'https://quote.eastmoney.com/' },
    },
    getLimitPoolTimeoutMs(),
  );
  if (!response.ok) {
    throw new Error(`http_${response.status}`);
  }
  const payload = (await response.json()) as EastMoneyTopicPoolPayload;
  if (!payload || payload.rc !== 0) {
    throw new Error(`rc_${payload?.rc ?? 'unknown'}`);
  }
  const qdate = payload.data?.qdate ? String(payload.data.qdate) : compactDate;
  return {
    qdate,
    entries: parseLimitPoolItems(payload.data?.pool),
  };
}

function compactToDashed(compact: string): string {
  if (/^\d{8}$/.test(compact)) {
    return `${compact.slice(0, 4)}-${compact.slice(4, 6)}-${compact.slice(6, 8)}`;
  }
  return compact;
}

export async function fetchEastMoneyLimitPools(targetDate: string): Promise<{
  ok: boolean;
  source: string;
  pools: PurgedMarketPools | null;
  error?: string;
}> {
  if (Date.now() < limitPoolDisabledUntil) {
    return {
      ok: false,
      source: 'push2ex.eastmoney.com',
      pools: null,
      error: 'limit_pool_cooldown_active',
    };
  }

  try {
    let resolvedDate = targetDate;
    let ztRes = await fetchTopicPool('getTopicZTPool', targetDate.replaceAll('-', ''));

    // 非交易日或刚开盘涨停池为空时，向前回溯最近 7 天找到最近交易日涨停池
    if (Object.keys(ztRes.entries).length === 0) {
      for (let back = 1; back <= 7; back += 1) {
        const candidateDate = shiftDateString(targetDate, -back);
        const probe = await fetchTopicPool('getTopicZTPool', candidateDate.replaceAll('-', ''));
        if (Object.keys(probe.entries).length > 0) {
          ztRes = probe;
          resolvedDate = compactToDashed(probe.qdate);
          break;
        }
      }
    } else {
      resolvedDate = compactToDashed(ztRes.qdate);
    }

    if (Object.keys(ztRes.entries).length === 0) {
      return {
        ok: false,
        source: 'push2ex.eastmoney.com',
        pools: null,
        error: 'empty_zt_pool',
      };
    }

    const compactResolved = resolvedDate.replaceAll('-', '');
    const [zbResult, dtResult] = await Promise.allSettled([
      fetchTopicPool('getTopicZBPool', compactResolved),
      fetchTopicPool('getTopicDTPool', compactResolved),
    ]);

    // 查找上一交易日涨停池，计算真实首板晋级率 promo 与昨涨停今溢价 prem
    let prevDate = '';
    let prevEntries: Record<string, LimitPoolEntry> = {};
    for (let back = 1; back <= 7; back += 1) {
      const candidate = shiftDateString(resolvedDate, -back);
      try {
        const probe = await fetchTopicPool('getTopicZTPool', candidate.replaceAll('-', ''));
        if (Object.keys(probe.entries).length > 0) {
          prevDate = compactToDashed(probe.qdate);
          prevEntries = probe.entries;
          break;
        }
      } catch {
        // Keep walking back on transient failure.
      }
    }

    const pools = purgeMarketPools({
      date: resolvedDate,
      prevDate,
      pool: ztRes.entries,
      zbBy: zbResult.status === 'fulfilled' ? zbResult.value.entries : {},
      dtBy: dtResult.status === 'fulfilled' ? dtResult.value.entries : {},
      prev: prevEntries,
    });

    limitPoolDisabledUntil = 0;
    return {
      ok: true,
      source: 'push2ex.eastmoney.com',
      pools,
    };
  } catch (error) {
    if (process.env.QIMEN_COLLECT !== '1') {
      limitPoolDisabledUntil = Date.now() + UPSTREAM_FAILURE_COOLDOWN_MS;
    }
    return {
      ok: false,
      source: 'push2ex.eastmoney.com',
      pools: null,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export function estimateLimitPoolsFromQuotes(
  quotes: RawMarketQuote[],
  date: string,
): PurgedMarketPools {
  const pool: Record<string, LimitPoolEntry> = {};
  const zbBy: Record<string, LimitPoolEntry> = {};
  const dtBy: Record<string, LimitPoolEntry> = {};

  for (const q of quotes) {
    if (excludeReason(q.code, q.name) || !(q.prevClose > 0) || !(q.price > 0) || !(q.amt > 0)) {
      continue;
    }
    const zt = ztPrice(q.prevClose, q.code);
    const dt = dtPrice(q.prevClose, q.code);
    if (q.price >= zt - 0.015) {
      pool[q.code] = {
        code: q.code,
        name: q.name,
        lbc: 1,
        fbt: 0,
        zbc: 0,
        fund: 0,
        ltsz: q.mvYi * 1e8,
        hybk: q.industry,
        zdp: q.pct,
      };
    } else if (q.high > 0 && q.high >= zt - 0.015) {
      zbBy[q.code] = {
        code: q.code,
        name: q.name,
        lbc: 0,
        fbt: 0,
        zbc: 1,
        fund: 0,
        ltsz: q.mvYi * 1e8,
        hybk: q.industry,
        zdp: q.pct,
      };
    } else if (q.price <= dt + 0.015) {
      dtBy[q.code] = {
        code: q.code,
        name: q.name,
        lbc: 0,
        fbt: 0,
        zbc: 0,
        fund: 0,
        ltsz: q.mvYi * 1e8,
        hybk: q.industry,
        zdp: q.pct,
      };
    }
  }

  return purgeMarketPools({
    date,
    prevDate: '',
    pool,
    zbBy,
    dtBy,
    prev: {},
  });
}

function decodeGbkBuffer(buffer: ArrayBuffer): string {
  try {
    return new TextDecoder('gbk').decode(buffer);
  } catch {
    return new TextDecoder('utf-8').decode(buffer);
  }
}

export async function fetchTencentIndicesAndUs(): Promise<{
  ok: boolean;
  indices: MarketIndexQuote[];
  usQuotesByCode: Record<string, { pct: number | null; name?: string }>;
  quoteDateCn: string | null;
  quoteDateUs: string | null;
  error?: string;
}> {
  const usDirCodes = Array.from(
    new Set(NEWS_DIRECTIONS.flatMap((dir) => dir.us.map((u) => u.c))),
  );
  const allCodes = [
    ...CN_INDEX_DEFS.map((i) => i.code),
    ...US_INDEX_DEFS.map((i) => i.code),
    ...usDirCodes,
  ];

  try {
    const response = await fetchWithTimeout(
      `https://qt.gtimg.cn/q=${allCodes.join(',')}`,
      { cache: 'no-store', headers: REQUEST_HEADERS },
      5_500,
    );
    if (!response.ok) {
      throw new Error(`http_${response.status}`);
    }
    const text = decodeGbkBuffer(await response.arrayBuffer());
    const parsedMap = new Map<
      string,
      { name: string; price: number | null; prevClose: number | null; pct: number | null; date: string | null }
    >();

    let quoteDateCn: string | null = null;
    let quoteDateUs: string | null = null;

    const lineRegex = /v_([a-zA-Z0-9_]+)="([^"]*)"/g;
    let match: RegExpExecArray | null = lineRegex.exec(text);
    while (match) {
      const key = match[1]!;
      const parts = match[2]!.split('~');
      if (parts.length >= 6) {
        const price = toFiniteNumber(parts[3]);
        const prevClose = toFiniteNumber(parts[4]);
        const pct =
          price != null && prevClose != null && prevClose > 0
            ? Math.round(((price - prevClose) / prevClose) * 10000) / 100
            : null;
        const rawTs = parts[30] ?? '';
        const digits8 = rawTs.replace(/\D/g, '').slice(0, 8);
        const dateStr = /^\d{8}$/.test(digits8) ? compactToDashed(digits8) : null;
        if (dateStr) {
          if (key.startsWith('us')) {
            if (!quoteDateUs || dateStr > quoteDateUs) quoteDateUs = dateStr;
          } else if (!quoteDateCn || dateStr > quoteDateCn) {
            quoteDateCn = dateStr;
          }
        }
        parsedMap.set(key, {
          name: parts[1] || key,
          price,
          prevClose,
          pct,
          date: dateStr,
        });
      }
      match = lineRegex.exec(text);
    }

    const indices: MarketIndexQuote[] = [
      ...CN_INDEX_DEFS.map((def): MarketIndexQuote => {
        const hit = parsedMap.get(def.code);
        return {
          code: def.code,
          name: def.name,
          group: 'cn',
          price: hit?.price ?? null,
          prevClose: hit?.prevClose ?? null,
          changePct: hit?.pct ?? null,
          tradeDate: hit?.date ?? null,
        };
      }),
      ...US_INDEX_DEFS.map((def): MarketIndexQuote => {
        const hit = parsedMap.get(def.code);
        return {
          code: def.code,
          name: def.name,
          group: 'us',
          price: hit?.price ?? null,
          prevClose: hit?.prevClose ?? null,
          changePct: hit?.pct ?? null,
          tradeDate: hit?.date ?? null,
        };
      }),
    ];

    const usQuotesByCode: Record<string, { pct: number | null; name?: string }> = {};
    for (const code of usDirCodes) {
      const hit = parsedMap.get(code);
      if (hit) {
        usQuotesByCode[code] = { pct: hit.pct, name: hit.name };
      }
    }

    return {
      ok: parsedMap.size > 0,
      indices,
      usQuotesByCode,
      quoteDateCn,
      quoteDateUs,
    };
  } catch (error) {
    return {
      ok: false,
      indices: [
        ...CN_INDEX_DEFS.map((d) => ({
          code: d.code,
          name: d.name,
          group: 'cn' as const,
          price: null,
          prevClose: null,
          changePct: null,
          tradeDate: null,
        })),
        ...US_INDEX_DEFS.map((d) => ({
          code: d.code,
          name: d.name,
          group: 'us' as const,
          price: null,
          prevClose: null,
          changePct: null,
          tradeDate: null,
        })),
      ],
      usQuotesByCode: {},
      quoteDateCn: null,
      quoteDateUs: null,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function fetchEastMoneySectorFlows(): Promise<{
  ok: boolean;
  flows: Record<string, NewsDirectionSectorFlow>;
  error?: string;
}> {
  if (Date.now() < sectorFlowDisabledUntil) {
    return { ok: false, flows: {}, error: 'sector_flow_cooldown_active' };
  }

  const mappings: Array<{ secid: string; key: string }> = [];
  for (const dir of NEWS_DIRECTIONS) {
    if (dir.bk) mappings.push({ secid: `90.${dir.bk}`, key: dir.key });
    for (const bk2 of dir.bk2) {
      if (bk2) mappings.push({ secid: `90.${bk2}`, key: dir.key });
    }
  }
  const uniqueSecids = Array.from(new Set(mappings.map((m) => m.secid)));

  try {
    const url =
      `https://push2dycalc.eastmoney.com/api/qt/ulist.np/get?secids=${encodeURIComponent(uniqueSecids.join(','))}` +
      `&fltt=2&invt=2&fields=f12,f14,f3,f62,f184,f104,f105&ut=${EM_UT}`;
    const response = await fetchWithTimeout(
      url,
      {
        cache: 'no-store',
        headers: { ...REQUEST_HEADERS, referer: 'https://quote.eastmoney.com/' },
      },
      SECTOR_FLOW_TIMEOUT_MS,
    );
    if (!response.ok) throw new Error(`http_${response.status}`);
    const payload = (await response.json()) as {
      rc?: number;
      data?: { diff?: Array<Record<string, unknown>> };
    };
    if (!payload || payload.rc !== 0 || !Array.isArray(payload.data?.diff)) {
      throw new Error(`rc_${payload?.rc ?? 'unknown'}`);
    }

    const byCode = new Map<string, Record<string, unknown>>();
    for (const row of payload.data.diff) {
      const code = String(row.f12 ?? '').toUpperCase();
      if (code) byCode.set(code, row);
    }

    const agg: Record<
      string,
      {
        code: string;
        name: string;
        flow: number;
        ratioSum: number;
        ratioN: number;
        up: number;
        down: number;
        pctSum: number;
        pctN: number;
      }
    > = {};

    for (const { secid, key } of mappings) {
      const bare = secid.split('.').pop()?.toUpperCase() ?? '';
      const q = byCode.get(bare);
      if (!q) continue;
      const bucket = (agg[key] ??= {
        code: String(q.f12 ?? bare),
        name: String(q.f14 ?? ''),
        flow: 0,
        ratioSum: 0,
        ratioN: 0,
        up: 0,
        down: 0,
        pctSum: 0,
        pctN: 0,
      });
      const f62 = toFiniteNumber(q.f62);
      const f184 = toFiniteNumber(q.f184);
      const f104 = toFiniteNumber(q.f104);
      const f105 = toFiniteNumber(q.f105);
      const f3 = toFiniteNumber(q.f3);
      if (f62 != null) bucket.flow += f62;
      if (f184 != null) {
        bucket.ratioSum += f184;
        bucket.ratioN += 1;
      }
      if (f104 != null) bucket.up += f104;
      if (f105 != null) bucket.down += f105;
      if (f3 != null) {
        bucket.pctSum += f3;
        bucket.pctN += 1;
      }
    }

    const flows: Record<string, NewsDirectionSectorFlow> = {};
    for (const [key, b] of Object.entries(agg)) {
      const ratio = b.ratioN > 0 ? b.ratioSum / b.ratioN : null;
      const pct = b.pctN > 0 ? b.pctSum / b.pctN : null;
      const clampedRatio = ratio == null ? 0 : Math.max(-8, Math.min(8, ratio));
      const breadth = b.up + b.down > 0 ? (b.up / (b.up + b.down) - 0.5) * 10 : 0;
      flows[key] = {
        src: 'flow',
        code: b.code,
        name: b.name,
        flowYuan: Math.round(b.flow),
        ratioPct: ratio == null ? null : Math.round(ratio * 100) / 100,
        pct: pct == null ? null : Math.round(pct * 100) / 100,
        up: b.up,
        down: b.down,
        score: Math.round((clampedRatio * 2.6 + breadth) * 100) / 100,
      };
    }

    sectorFlowDisabledUntil = 0;
    return { ok: Object.keys(flows).length > 0, flows };
  } catch (error) {
    if (process.env.QIMEN_COLLECT !== '1') {
      sectorFlowDisabledUntil = Date.now() + UPSTREAM_FAILURE_COOLDOWN_MS;
    }
    return {
      ok: false,
      flows: {},
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function fetchMultiSourceNews(todayDate: string): Promise<{
  news: NewsItem[];
  sources: NewsSourceStatus[];
}> {
  const sourceTasks: Array<{
    id: string;
    name: string;
    weight: number;
    run: () => Promise<Array<{ title: string; digest: string; date: string; time: string; url: string }>>;
  }> = [
    {
      id: 'sina724',
      name: '新浪7×24',
      weight: 6,
      run: async () => {
        const res = await fetchWithTimeout(
          'https://zhibo.sina.com.cn/api/zhibo/feed?page=1&page_size=50&zhibo_id=152&tag_id=0&dire=f&dpc=1',
          { cache: 'no-store', headers: REQUEST_HEADERS },
          NEWS_TIMEOUT_MS,
        );
        if (!res.ok) throw new Error(`http_${res.status}`);
        const json = (await res.json()) as {
          result?: { data?: { feed?: { list?: Array<Record<string, unknown>> } } };
        };
        const list = json.result?.data?.feed?.list ?? [];
        return list.map((item) => {
          const text = String(item.rich_text ?? '').replace(/<[^>]+>/g, '').trim();
          const ct = String(item.create_time ?? '');
          return {
            title: text.slice(0, 160),
            digest: '',
            date: ct.slice(0, 10) || todayDate,
            time: ct.slice(11, 16) || '',
            url: String(item.docurl ?? ''),
          };
        });
      },
    },
    {
      id: 'sinaroll',
      name: '新浪滚动',
      weight: 5,
      run: async () => {
        const res = await fetchWithTimeout(
          'https://feed.mix.sina.com.cn/api/roll/get?pageid=155&lid=1686&num=40&page=1',
          { cache: 'no-store', headers: REQUEST_HEADERS },
          NEWS_TIMEOUT_MS,
        );
        if (!res.ok) throw new Error(`http_${res.status}`);
        const json = (await res.json()) as {
          result?: { data?: Array<Record<string, unknown>> };
        };
        const list = json.result?.data ?? [];
        return list.map((item) => {
          const ctimeSec = Number(item.ctime ?? 0);
          const d = Number.isFinite(ctimeSec) && ctimeSec > 0 ? new Date(ctimeSec * 1000) : null;
          const date = d ? getShanghaiDateString(d) : todayDate;
          const time = d
            ? new Intl.DateTimeFormat('en-GB', {
                timeZone: 'Asia/Shanghai',
                hour: '2-digit',
                minute: '2-digit',
                hour12: false,
              }).format(d)
            : '';
          return {
            title: String(item.title ?? '').trim(),
            digest: String(item.summary ?? '').trim(),
            date,
            time,
            url: String(item.url ?? ''),
          };
        });
      },
    },
    {
      id: 'cctv',
      name: '央视要闻',
      weight: 10,
      run: async () => {
        const res = await fetchWithTimeout(
          `https://news.cctv.com/2019/07/gaiban/cmsdatainterface/page/china_1.jsonp?_=${Date.now()}`,
          { cache: 'no-store', headers: REQUEST_HEADERS },
          NEWS_TIMEOUT_MS,
        );
        if (!res.ok) throw new Error(`http_${res.status}`);
        const raw = (await res.text()).trim();
        const match = raw.match(/^china\(([\s\S]*)\);?$/);
        if (!match) throw new Error('invalid_jsonp');
        const json = JSON.parse(match[1]!) as {
          data?: { list?: Array<Record<string, unknown>> };
        };
        const list = json.data?.list ?? [];
        return list.map((item) => {
          const fd = String(item.focus_date ?? '');
          return {
            title: String(item.title ?? '').trim(),
            digest: String(item.brief ?? '').trim(),
            date: fd.slice(0, 10) || todayDate,
            time: fd.slice(11, 16) || '',
            url: String(item.url ?? ''),
          };
        });
      },
    },
    {
      id: 'em102',
      name: '东财快讯',
      weight: 7,
      run: async () => {
        const res = await fetchWithTimeout(
          'https://newsapi.eastmoney.com/kuaixun/v1/getlist_102_ajaxResult_50_1_.html',
          { cache: 'no-store', headers: REQUEST_HEADERS },
          NEWS_TIMEOUT_MS,
        );
        if (!res.ok) throw new Error(`http_${res.status}`);
        const raw = (await res.text()).trim();
        const match = raw.match(/ajaxResult\s*=\s*([\s\S]+?);?$/);
        if (!match) throw new Error('invalid_var');
        const json = JSON.parse(match[1]!) as {
          LivesList?: Array<Record<string, unknown>>;
        };
        return (json.LivesList ?? []).map((item) => {
          const st = String(item.showtime ?? '');
          return {
            title: String(item.title ?? '').trim(),
            digest: String(item.digest ?? '').replace(/^【[^】]*】/, '').trim(),
            date: st.slice(0, 10) || todayDate,
            time: st.slice(11, 16) || '',
            url: String(item.url_w ?? item.url_m ?? ''),
          };
        });
      },
    },
  ];

  const settled = await Promise.allSettled(
    sourceTasks.map((task) => {
      const disabledUntil = newsSourceDisabledUntil.get(task.id) ?? 0;
      if (Date.now() < disabledUntil) {
        return Promise.reject(new Error('news_source_cooldown_active'));
      }
      return task.run();
    }),
  );
  const seen = new Set<string>();
  const news: NewsItem[] = [];
  const sources: NewsSourceStatus[] = [];

  settled.forEach((result, index) => {
    const task = sourceTasks[index]!;
    if (result.status !== 'fulfilled') {
      const errMsg = result.reason instanceof Error ? result.reason.message : String(result.reason);
      if (process.env.QIMEN_COLLECT !== '1' && errMsg !== 'news_source_cooldown_active') {
        newsSourceDisabledUntil.set(task.id, Date.now() + UPSTREAM_FAILURE_COOLDOWN_MS);
      }
      sources.push({
        id: task.id,
        name: task.name,
        ok: false,
        count: 0,
        error: errMsg,
      });
      return;
    }

    newsSourceDisabledUntil.delete(task.id);

    let matchedCount = 0;
    result.value.forEach((entry, rowIdx) => {
      const built = buildNewsItem({
        id: `${task.id}-${rowIdx}-${entry.date}`,
        date: entry.date,
        time: entry.time,
        title: entry.title,
        digest: entry.digest,
        src: task.name,
        srcId: task.id,
        url: entry.url,
        weight: task.weight,
      });
      if (!built) return;
      const dedupeKey = `${built.date}|${built.title.slice(0, 48)}`;
      if (seen.has(dedupeKey)) return;
      seen.add(dedupeKey);
      news.push(built);
      matchedCount += 1;
    });

    sources.push({
      id: task.id,
      name: task.name,
      ok: true,
      count: matchedCount,
    });
  });

  news.sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`) || b.score - a.score);
  return { news, sources };
}

async function fetchAuxMarketData(
  todayDate: string,
  refresh: boolean,
  options?: { skipSectorFlow?: boolean },
): Promise<AuxMarketData> {
  if (!refresh && auxCache && Date.now() < auxCache.expiresAt) {
    return auxCache.value;
  }
  if (!refresh && inflightAux) {
    return inflightAux;
  }

  const job = (async (): Promise<AuxMarketData> => {
    const [indicesRes, sectorFlowRes, newsRes] = await Promise.all([
      fetchTencentIndicesAndUs(),
      options?.skipSectorFlow
        ? Promise.resolve<{
            ok: boolean;
            flows: Record<string, NewsDirectionSectorFlow>;
            error?: string;
          }>({ ok: true, flows: {} })
        : fetchEastMoneySectorFlows(),
      fetchMultiSourceNews(todayDate),
    ]);

    const data: AuxMarketData = {
      indices: indicesRes.indices,
      usQuotesByCode: indicesRes.usQuotesByCode,
      quoteDateCn: indicesRes.quoteDateCn,
      quoteDateUs: indicesRes.quoteDateUs,
      sectorFlowsByKey: sectorFlowRes.flows,
      news: newsRes.news,
      newsSources: newsRes.sources,
      indicesStatus: {
        ok: indicesRes.ok,
        source: 'qt.gtimg.cn',
        count: indicesRes.indices.filter((i) => i.price != null).length,
        error: indicesRes.error,
      },
      sectorFlowStatus: {
        ok: sectorFlowRes.ok,
        source: options?.skipSectorFlow ? 't1_close_freeze' : 'push2dycalc.eastmoney.com',
        count: Object.keys(sectorFlowRes.flows).length,
        error: sectorFlowRes.error,
      },
      updatedAt: new Date().toISOString(),
    };

    auxCache = { expiresAt: Date.now() + AUX_CACHE_TTL_MS, value: data };
    return data;
  })();

  inflightAux = job;
  try {
    return await job;
  } finally {
    if (inflightAux === job) inflightAux = null;
  }
}

function getTencentSymbol(code: string): string {
  if (/^(43|83|87|88|92)/.test(code)) return `bj${code}`;
  if (/^[69]/.test(code)) return `sh${code}`;
  return `sz${code}`;
}

async function fetchIndexDailyCloses(
  tencentSym: string,
  emSecid: string,
): Promise<Array<{ close: number }> | null> {
  try {
    const res = await fetchWithTimeout(
      `https://web.ifzq.gtimg.cn/appstock/app/kline/kline?param=${tencentSym},day,,,90`,
      { cache: 'no-store', headers: REQUEST_HEADERS },
      3_000,
    );
    if (res.ok) {
      const json = (await res.json()) as {
        data?: Record<string, { day?: unknown[][]; qfqday?: unknown[][] }>;
      };
      const rows = json.data?.[tencentSym]?.day ?? json.data?.[tencentSym]?.qfqday ?? [];
      const points = rows
        .map((r) => ({ close: Number(r[2]) }))
        .filter((p) => Number.isFinite(p.close) && p.close > 0);
      if (points.length >= 20) return points;
    }
  } catch {
    // Fall through to EastMoney index kline fallback.
  }

  try {
    const res = await fetchWithTimeout(
      `https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=${emSecid}&klt=101&fqt=0&lmt=90&end=20500101&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56`,
      { cache: 'no-store', headers: { ...REQUEST_HEADERS, referer: 'https://quote.eastmoney.com/' } },
      3_000,
    );
    if (!res.ok) return null;
    const json = (await res.json()) as { data?: { klines?: string[] } };
    const points = (json.data?.klines ?? [])
      .map((line) => ({ close: Number(line.split(',')[2]) }))
      .filter((p) => Number.isFinite(p.close) && p.close > 0);
    return points.length >= 20 ? points : null;
  } catch {
    return null;
  }
}

export async function fetchMarketBreadthIndexBars(): Promise<{
  csi300Bars: Array<{ close: number }> | null;
  csi1000Bars: Array<{ close: number }> | null;
  chinextBars: Array<{ close: number }> | null;
}> {
  const [csi300Bars, csi1000Bars, chinextBars] = await Promise.all([
    fetchIndexDailyCloses('sh000300', '1.000300'),
    fetchIndexDailyCloses('sh000852', '1.000852'),
    fetchIndexDailyCloses('sz399006', '0.399006'),
  ]);
  return { csi300Bars, csi1000Bars, chinextBars };
}

async function fetchUnadjustedDailyBars(code: string): Promise<StockHistoryPoint[] | null> {
  const tgSym = getTencentSymbol(code);
  try {
    const res = await fetchWithTimeout(
      `https://web.ifzq.gtimg.cn/appstock/app/kline/kline?param=${tgSym},day,,,240`,
      { cache: 'no-store', headers: REQUEST_HEADERS },
      3_200,
    );
    if (res.ok) {
      const json = (await res.json()) as {
        data?: Record<string, { day?: unknown[][]; qfqday?: unknown[][] }>;
      };
      const rows = json.data?.[tgSym]?.day ?? json.data?.[tgSym]?.qfqday ?? [];
      if (rows.length >= 61) {
        const bars: StockHistoryPoint[] = [];
        for (const r of rows) {
          const tradeDate = String(r[0] ?? '').trim();
          const open = Number(r[1]);
          const close = Number(r[2]);
          const high = Number(r[3]);
          const low = Number(r[4]);
          const volume = Number(r[5]);
          if (
            tradeDate &&
            Number.isFinite(open) &&
            Number.isFinite(close) &&
            Number.isFinite(high) &&
            Number.isFinite(low) &&
            Number.isFinite(volume)
          ) {
            bars.push({
              tradeDate,
              open,
              close,
              high,
              low,
              volume,
              amount: Math.round(close * volume * 100),
            });
          }
        }
        if (bars.length >= 61) return bars;
      }
    }
  } catch {
    // Fallback to EastMoney push2his below.
  }

  try {
    const secid = `${code.startsWith('6') || code.startsWith('9') ? '1' : '0'}.${code}`;
    const res = await fetchWithTimeout(
      `https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=${secid}&klt=101&fqt=0&lmt=240&end=20500101&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56,f57,f58`,
      { cache: 'no-store', headers: { ...REQUEST_HEADERS, referer: 'https://quote.eastmoney.com/' } },
      3_200,
    );
    if (!res.ok) return null;
    const json = (await res.json()) as { data?: { klines?: string[] } };
    const klines = json.data?.klines ?? [];
    if (klines.length < 61) return null;
    const bars: StockHistoryPoint[] = [];
    for (const line of klines) {
      const [tradeDate = '', o, c, h, l, v, a] = line.split(',');
      const open = Number(o);
      const close = Number(c);
      const high = Number(h);
      const low = Number(l);
      const volume = Number(v);
      const amount = Number(a);
      if (
        tradeDate &&
        Number.isFinite(open) &&
        Number.isFinite(close) &&
        Number.isFinite(high) &&
        Number.isFinite(low) &&
        Number.isFinite(volume)
      ) {
        bars.push({
          tradeDate,
          open,
          close,
          high,
          low,
          volume,
          amount: Number.isFinite(amount) ? amount : Math.round(close * volume * 100),
        });
      }
    }
    return bars.length >= 61 ? bars : null;
  } catch {
    return null;
  }
}

export async function hydrateDailyFeaturesForCodes(params: {
  codes: string[];
  todayDate: string;
  shanghaiHHMM: number;
  t1AsOf?: string;
  t1Features?: Record<string, DailyFeatureMetrics>;
  t1ChanlunGrafts?: Record<string, ChanlunGraftTag>;
  maxFetch?: number;
  timeBudgetMs?: number;
}): Promise<{
  features: Record<string, DailyFeatureMetrics>;
  chanlunGrafts: Record<string, ChanlunGraftTag>;
  fetchedCount: number;
}> {
  if (dailyFeatCacheDate !== params.todayDate) {
    dailyFeatCacheDate = params.todayDate;
    dailyFeatCache.clear();
    chanlunGraftCache.clear();
  }

  const out: Record<string, DailyFeatureMetrics> = {};
  const grafts: Record<string, ChanlunGraftTag> = {};
  const missing: string[] = [];

  for (const code of params.codes) {
    const mem = dailyFeatCache.get(code);
    const memGraft = chanlunGraftCache.get(code);
    if (mem) {
      out[code] = mem;
      if (memGraft) grafts[code] = memGraft;
      continue;
    }
    const fromT1 = params.t1Features?.[code];
    const fromT1Graft = params.t1ChanlunGrafts?.[code];
    if (fromT1 && (params.shanghaiHHMM < 1500 || params.t1AsOf === params.todayDate)) {
      out[code] = fromT1;
      if (fromT1Graft) grafts[code] = fromT1Graft;
      continue;
    }
    if (fromT1 && params.maxFetch === 0) {
      out[code] = fromT1;
      if (fromT1Graft) grafts[code] = fromT1Graft;
      continue;
    }
    missing.push(code);
  }

  const maxFetch = params.maxFetch ?? LIVE_DAILY_FEAT_MAX_FETCH;
  const toFetch = missing.slice(0, maxFetch);
  let fetchedCount = 0;

  if (toFetch.length > 0) {
    const deadline = Date.now() + (params.timeBudgetMs ?? LIVE_DAILY_FEAT_BUDGET_MS);
    await mapWithConcurrency(toFetch, 8, async (code) => {
      if (Date.now() > deadline) return;
      const bars = await fetchUnadjustedDailyBars(code);
      if (!bars) return;
      const feat = calcDailyFeatures(code, bars, {
        todayDate: params.todayDate,
        shanghaiHHMM: params.shanghaiHHMM,
      });
      if (feat) {
        dailyFeatCache.set(code, feat);
        out[code] = feat;
        fetchedCount += 1;
      }
      const causalBars =
        params.shanghaiHHMM < 1500 && bars[bars.length - 1]?.tradeDate === params.todayDate
          ? bars.slice(0, -1)
          : bars;
      if (causalBars.length >= 21) {
        const tag = toChanlunGraftTag(evaluateAShareChanlunGraft(causalBars, code));
        chanlunGraftCache.set(code, tag);
        grafts[code] = tag;
      }
    });
  }

  // Fallback to T-1 feature & graft for any remaining code not fetched within budget
  for (const code of params.codes) {
    if (!out[code] && params.t1Features?.[code]) {
      out[code] = params.t1Features[code]!;
    }
    if (!grafts[code] && params.t1ChanlunGrafts?.[code]) {
      grafts[code] = params.t1ChanlunGrafts[code]!;
    }
  }

  return { features: out, chanlunGrafts: grafts, fetchedCount };
}

function buildCrossRefCandidates(params: {
  flyPool: DragonHeadV2Snapshot['flyPool'];
  prePool: DragonHeadV2Snapshot['prePool'];
  intradayPool: DragonHeadV2Snapshot['intradayPool'];
  finalPool: DragonHeadV2Snapshot['finalPool'];
}): Array<NewsDirectionCandidate & { concepts?: string }> {
  const byCode = new Map<string, NewsDirectionCandidate & { concepts?: string }>();

  const ensure = (
    code: string,
    base: {
      name: string;
      market: NewsDirectionCandidate['market'];
      price: number;
      pct: number;
      industry: string;
      concepts?: string;
    },
  ) => {
    let entry = byCode.get(code);
    if (!entry) {
      entry = {
        code,
        name: base.name,
        market: base.market,
        price: base.price,
        pct: base.pct,
        industry: base.industry,
        concepts: base.concepts,
        poolBadges: [],
      };
      byCode.set(code, entry);
    }
    return entry;
  };

  for (const item of params.finalPool) {
    const entry = ensure(item.code, item);
    entry.poolBadges.push('⑤飞龙在天');
    entry.finalScore = item.scoreBreakdown.total;
  }
  for (const item of params.intradayPool) {
    if (item.action === '追龙' || item.action === '不追') {
      const entry = ensure(item.code, item);
      entry.poolBadges.push(`④${item.action}`);
    }
  }
  for (const item of params.prePool) {
    const entry = ensure(item.code, item);
    entry.poolBadges.push(`②${item.tierLabel}`);
    entry.geneScore = item.geneScore;
    if (item.concepts) entry.concepts = item.concepts;
  }
  for (const item of params.flyPool.slice(0, 120)) {
    const entry = ensure(item.code, item);
    if (entry.poolBadges.length === 0) {
      entry.poolBadges.push(`①${item.sigLabel}`);
    }
    if (entry.geneScore == null) entry.geneScore = item.geneScore;
    if (!entry.concepts && item.concepts) entry.concepts = item.concepts;
  }

  return Array.from(byCode.values());
}

function buildSnapshotFromT1Freeze(params: {
  t1: LoadedT1Freeze;
  aux: AuxMarketData;
  snapshotMode: 'post_close' | 't1_frozen' | 't1_fallback';
  clock: ReturnType<typeof getShanghaiClock>;
  warnings: string[];
  marketQuotesStatus: DragonHeadV2Snapshot['upstreamStatus']['marketQuotes'];
  limitPoolsStatus: DragonHeadV2Snapshot['upstreamStatus']['limitPools'];
  liveLimitPools?: PurgedMarketPools | null;
}): DragonHeadV2Snapshot {
  const { packet, source } = params.t1;
  const cnPctByCode: Record<string, number | null> = {};
  for (const stock of packet.flyPool) {
    cnPctByCode[stock.code] = stock.pct;
  }

  const sectorFlowsMerged: Record<string, NewsDirectionSectorFlow> = {
    ...(packet.sectorFlows ?? {}),
    ...params.aux.sectorFlowsByKey,
  };

  const dragonCandidates = buildCrossRefCandidates({
    flyPool: packet.flyPool,
    prePool: packet.prePool,
    intradayPool: packet.intradayPool,
    finalPool: packet.finalPool,
  });

  const directions = rateNewsDirections({
    news: params.aux.news,
    usQuotesByCode: params.aux.usQuotesByCode,
    cnPctByCode,
    sectorFlowsByKey: sectorFlowsMerged,
    dragonCandidates,
  });

  // 若实时涨停池在云节点可用，则在降级兜底时用实时涨停/炸板/跌停池刷新 Bv2 情绪条！
  const livePools = params.liveLimitPools;
  const effectiveSentiment =
    params.snapshotMode === 't1_fallback' && livePools && livePools.ztN > 0
      ? calcBv2Sentiment({
          date: livePools.date || packet.asOf,
          prevDate: livePools.prevDate || packet.sentiment.prevDate,
          source: 'eastmoney_pool',
          sourceLabel: '东财涨停池实时 + T-1 全市场定格',
          ztN: livePools.ztN,
          zbN: livePools.zbN,
          dtN: livePools.dtN,
          lbN: livePools.lbN,
          maxLb: livePools.maxLb,
          promo: livePools.promo,
          prem: livePools.date === packet.asOf ? packet.sentiment.prem : null,
          premSampleN: livePools.date === packet.asOf ? packet.sentiment.premSampleN : 0,
          secRank: livePools.rank,
        })
      : {
          ...packet.sentiment,
          source:
            params.snapshotMode === 'post_close'
              ? packet.sentiment.source
              : ('t1_frozen' as const),
          sourceLabel:
            params.snapshotMode === 'post_close'
              ? `全站共享 ${packet.asOf} 官方收盘定格`
              : `全站共享 ${packet.asOf} 收盘定格`,
        };

  // 合并指数：A 股优先采用有价数据（盘前无价时保留 T-1 收盘指数），美股始终用最新隔夜实时！
  const t1IndexByCode = new Map(packet.indices.map((i) => [i.code, i]));
  const mergedIndices: MarketIndexQuote[] = params.aux.indices.map((liveIdx) => {
    if (liveIdx.group === 'us' && liveIdx.price != null) return liveIdx;
    if (liveIdx.price != null) return liveIdx;
    return t1IndexByCode.get(liveIdx.code) ?? liveIdx;
  });

  const seedCount = packet.prePool.filter((x) => x.tier === '种子').length;
  const strongCount = packet.prePool.filter((x) => x.tier === '强').length;
  const startCount = packet.prePool.filter((x) => x.tier === '启动').length;
  const auctionDragonCount = packet.auctionPool.filter((x) => x.grade === 'dragon').length;
  const auctionWatchCount = packet.auctionPool.filter((x) => x.grade === 'watch').length;
  const auctionOutCount = packet.auctionPool.filter((x) => x.grade === 'out').length;
  const intradayChaseCount = packet.intradayPool.filter((x) => x.action === '追龙').length;
  const intradayDropCount = packet.intradayPool.filter((x) => x.action === '弃龙').length;
  const finalConfirmedCount = packet.finalPool.filter((x) => x.confirmed).length;
  const finalPositionUsedPct =
    Math.round(packet.finalPool.reduce((acc, item) => acc + item.positionPct, 0) * 10) / 10;

  const isOfficialClose = params.snapshotMode === 'post_close';
  const isPreMarketFrozen = params.snapshotMode === 't1_frozen';
  const degraded = params.snapshotMode === 't1_fallback';
  const modeLabel = isOfficialClose
    ? '盘后官方收盘定格'
    : isPreMarketFrozen
      ? 'T-1 收盘定格 · 盘前可用'
      : 'T-1 共享兜底快照';
  const modeDescription = isOfficialClose
    ? `当前展示全站共享 ${packet.asOf} 官方收盘定格（覆盖 ${packet.scannedTotal} 只全市场收盘聚合），并实时叠加最新隔夜美股与「☆ 消息评级」，盘后与盘前复盘秒级直出。`
    : isPreMarketFrozen
      ? `当前处于盘前/非交易时段（或已手动切换 T-1 复盘模式），①②⑤ 龙头池与 Bv2 情绪采用全站共享 ${packet.asOf} 收盘定格，并实时叠加最新「☆ 消息评级」与隔夜美股指数。`
      : `实时行情上游暂不可用，已自动无缝切换至全站共享 ${packet.asOf} 收盘定格并叠加最新消息评级，保障盘前/盘后复盘不中断。`;

  // 兼容历史 T-1 快照：若旧快照缺少 marketBreadthThrottle / chanlunGraft，优雅补齐 G3 节流并保留空态回退
  const marketBreadthThrottle =
    packet.marketBreadthThrottle ??
    calcMarketBreadthThrottle({
      dailyFeatures: packet.dailyFeatures,
      indices: mergedIndices,
      sentiment: effectiveSentiment,
    });

  const packetGrafts = packet.chanlunGrafts;
  const hydrateSignalGraft = <T extends { code: string; chanlunGraft?: ChanlunGraftTag | null }>(
    list: T[],
  ): T[] => {
    if (!packetGrafts) return list;
    return list.map((item) =>
      item.chanlunGraft !== undefined
        ? item
        : packetGrafts[item.code]
          ? { ...item, chanlunGraft: packetGrafts[item.code] }
          : item,
    );
  };

  const flyPoolHydrated = hydrateSignalGraft(packet.flyPool);
  const prePoolHydrated = hydrateSignalGraft(packet.prePool);
  const finalPoolHydrated = hydrateSignalGraft(packet.finalPool);
  const chanlunGraftCoveredCount = packetGrafts
    ? Object.keys(packetGrafts).length
    : prePoolHydrated.filter((item) => Boolean(item.chanlunGraft)).length;

  return {
    version: 'v2',
    snapshotMode: params.snapshotMode,
    degraded,
    modeLabel,
    modeDescription,
    asOf: packet.asOf,
    generatedAt: new Date().toISOString(),
    shanghaiTime: `${params.clock.date} ${params.clock.timeText}`,
    quoteDateCn: packet.quoteDateCn ?? packet.asOf,
    quoteDateUs: params.aux.quoteDateUs,
    policyAudit: auditPolicy(),
    sentiment: effectiveSentiment,
    marketBreadthThrottle,
    indices: mergedIndices,
    funnelStats: {
      scannedTotal: packet.scannedTotal,
      activeTradedTotal: packet.activeTradedTotal,
      flyCount: flyPoolHydrated.length,
      geneGate: packet.geneGate,
      preCount: prePoolHydrated.length,
      seedCount,
      strongCount,
      startCount,
      auctionEvaluatedCount: packet.auctionPool.length,
      auctionDragonCount,
      auctionWatchCount,
      auctionOutCount,
      intradayTrackCount: packet.intradayPool.length,
      intradayChaseCount,
      intradayDropCount,
      finalCount: finalPoolHydrated.length,
      finalConfirmedCount,
      finalPositionUsedPct,
      finalPositionCapPct: Math.round(packet.sentiment.adviceMaxPos * 100),
      dailyFeatCoveredCount: Object.keys(packet.dailyFeatures).length,
      chanlunGraftCoveredCount,
    },
    flyPool: flyPoolHydrated,
    prePool: prePoolHydrated,
    auctionPool: packet.auctionPool,
    intradayPool: packet.intradayPool,
    finalPool: finalPoolHydrated,
    newsRating: {
      updatedAt: params.aux.updatedAt,
      totalNewsCount: params.aux.news.length,
      sources: params.aux.newsSources,
      directions,
    },
    backtestReference: BACKTEST_REFERENCE,
    upstreamStatus: {
      marketQuotes: params.marketQuotesStatus,
      limitPools: params.limitPoolsStatus,
      dailyFeatures: {
        ok: true,
        source: `t1_precomputed(${source})`,
        count: Object.keys(packet.dailyFeatures).length,
      },
      indices: params.aux.indicesStatus,
      sectorFlows: params.aux.sectorFlowStatus,
      t1Freeze: {
        available: true,
        asOf: packet.asOf,
        source,
      },
    },
    warnings: params.warnings,
  };
}

export async function buildLivePipelinePacket(options?: {
  now?: Date;
  maxDailyFeatFetch?: number;
  dailyFeatBudgetMs?: number;
  t1AsOf?: string;
  t1Features?: Record<string, DailyFeatureMetrics>;
  t1Packet?: PersistedT1FreezePacket | null;
  skipAux?: boolean;
}): Promise<{
  ok: boolean;
  isVolZeroPreMarket: boolean;
  clock: ReturnType<typeof getShanghaiClock>;
  marketRes: Awaited<ReturnType<typeof fetchAllAShareQuotes>>;
  limitRes: Awaited<ReturnType<typeof fetchEastMoneyLimitPools>>;
  packet: PersistedT1FreezePacket | null;
  warnings: string[];
}> {
  const clock = getShanghaiClock(options?.now ?? new Date());
  const warnings: string[] = [];

  const metaByCode: Record<string, StockQuoteMeta> = {};
  const seedCodes: string[] = [];
  if (options?.t1Packet) {
    for (const s of options.t1Packet.flyPool) {
      seedCodes.push(s.code);
      metaByCode[s.code] = {
        industry: s.industry && s.industry !== '—' ? s.industry : undefined,
        concepts: s.concepts || undefined,
      };
    }
    for (const s of options.t1Packet.prePool) {
      seedCodes.push(s.code);
    }
  }

  const [marketRes, limitRes] = await Promise.all([
    fetchAllAShareQuotes({ seedCodes, metaByCode }),
    fetchEastMoneyLimitPools(clock.date),
  ]);

  if (!marketRes.ok || marketRes.quotes.length === 0) {
    warnings.push(`实时全市场行情拉取失败（${marketRes.error ?? 'unknown'}）`);
    return {
      ok: false,
      isVolZeroPreMarket: false,
      clock,
      marketRes,
      limitRes,
      packet: null,
      warnings,
    };
  }

  // When running via Tier 2/3 multi-source quotes, top up any live limit-pool codes
  // (today's ZT/ZB/DT + yesterday's limit-ups) via Tencent batch so prem & lbc stay exact.
  let effectiveQuotes = marketRes.quotes;
  if (
    marketRes.source !== 'push2dycalc.eastmoney.com' &&
    limitRes.ok &&
    limitRes.pools
  ) {
    const existingCodes = new Set(effectiveQuotes.map((q) => q.code));
    const missingPoolCodes: string[] = [];
    const poolMeta: Record<string, StockQuoteMeta> = { ...metaByCode };
    for (const dict of [
      limitRes.pools.pool,
      limitRes.pools.zbBy,
      limitRes.pools.dtBy,
      limitRes.pools.prev,
    ]) {
      for (const entry of Object.values(dict)) {
        if (entry.hybk && !poolMeta[entry.code]?.industry) {
          poolMeta[entry.code] = {
            ...poolMeta[entry.code],
            industry: entry.hybk,
          };
        }
        if (!existingCodes.has(entry.code)) {
          existingCodes.add(entry.code);
          missingPoolCodes.push(entry.code);
        }
      }
    }
    if (missingPoolCodes.length > 0) {
      const topUp = await fetchTencentBatchQuotes(missingPoolCodes, poolMeta);
      if (topUp.ok && topUp.quotes.length > 0) {
        effectiveQuotes = [...effectiveQuotes, ...topUp.quotes];
        marketRes.quotes = effectiveQuotes;
      }
    }
  }

  const eligibleQuotes = effectiveQuotes.filter((q) => !excludeReason(q.code, q.name));
  const activeCount = eligibleQuotes.filter(
    (q) => q.price > 0 && q.amt > 0 && q.vol > 0,
  ).length;
  const isVolZeroPreMarket =
    eligibleQuotes.length > 0 &&
    (activeCount < LIVE_MIN_ACTIVE_STOCKS || activeCount / eligibleQuotes.length < 0.05);

  if (isVolZeroPreMarket) {
    warnings.push(
      `当前全市场有效成交仅 ${activeCount}/${eligibleQuotes.length} 只（盘前 09:25 前零成交），已自动切换全站共享 T-1 收盘定格。`,
    );
    return {
      ok: false,
      isVolZeroPreMarket: true,
      clock,
      marketRes,
      limitRes,
      packet: null,
      warnings,
    };
  }

  const quotesByCode: Record<string, RawMarketQuote> = {};
  for (const q of effectiveQuotes) {
    quotesByCode[q.code] = q;
  }

  const marketPools =
    limitRes.ok && limitRes.pools
      ? limitRes.pools
      : estimateLimitPoolsFromQuotes(effectiveQuotes, clock.date);

  if (!limitRes.ok) {
    warnings.push(
      `东财涨停/炸板/跌停池暂不可用（${limitRes.error ?? 'unknown'}），情绪温度已降级为全市场实时估算口径。`,
    );
  }

  const premRes = calcYesterdayLimitUpPremium(
    marketPools.prev,
    marketPools.pool,
    quotesByCode,
  );

  const sentiment = calcBv2Sentiment({
    date: marketPools.date || clock.date,
    prevDate: marketPools.prevDate,
    source: limitRes.ok ? 'eastmoney_pool' : 'live_estimate',
    sourceLabel: limitRes.ok ? '东财涨停/炸板/跌停池实测' : '全市场行情估算（降级）',
    ztN: marketPools.ztN,
    zbN: marketPools.zbN,
    dtN: marketPools.dtN,
    lbN: marketPools.lbN,
    maxLb: marketPools.maxLb,
    promo: marketPools.promo,
    prem: premRes.prem,
    premSampleN: premRes.sampleN,
    secRank: marketPools.rank,
  });

  const t1AsOf = options?.t1AsOf ?? options?.t1Packet?.asOf;
  const t1Features = options?.t1Features ?? options?.t1Packet?.dailyFeatures;
  const t1ChanlunGrafts = options?.t1Packet?.chanlunGrafts;

  // 第一遍先构建 ①② 以确定需要补齐日 K 特征与缠论结构的核心候选代码（优先 ② 全部）
  const initialPools = buildSignalAndPrePools({
    quotes: effectiveQuotes,
    marketPools,
    dailyFeatures: t1Features ?? {},
    chanlunGrafts: t1ChanlunGrafts ?? {},
  });

  const candidateCodes = Array.from(
    new Set([
      ...initialPools.prePool.map((s) => s.code),
      ...initialPools.flyPool.slice(0, 60).map((s) => s.code),
    ]),
  );

  const [{ features: dailyFeatures, chanlunGrafts }, breadthBars] = await Promise.all([
    hydrateDailyFeaturesForCodes({
      codes: candidateCodes,
      todayDate: clock.date,
      shanghaiHHMM: clock.hhmm,
      t1AsOf,
      t1Features,
      t1ChanlunGrafts,
      maxFetch: options?.maxDailyFeatFetch ?? LIVE_DAILY_FEAT_MAX_FETCH,
      timeBudgetMs: options?.dailyFeatBudgetMs ?? LIVE_DAILY_FEAT_BUDGET_MS,
    }),
    fetchMarketBreadthIndexBars(),
  ]);

  const marketBreadthThrottle = calcMarketBreadthThrottle({
    csi300Bars: breadthBars.csi300Bars ?? undefined,
    csi1000Bars: breadthBars.csi1000Bars ?? undefined,
    chinextBars: breadthBars.chinextBars ?? undefined,
    marketQuotes: eligibleQuotes,
    dailyFeatures,
    sentiment,
  });

  // 回填日线特征与缠论嫁接标签到 ①②
  const { flyPool, prePool, geneGate, activeTradedTotal } = buildSignalAndPrePools({
    quotes: effectiveQuotes,
    marketPools,
    dailyFeatures,
    chanlunGrafts,
  });

  // ③ 竞价辨龙：09:25–09:29 捕获真实 9:25 竞价快照；其余时段用今开价保守还原（P=0）
  if (auctionFreezeDate !== clock.date) {
    auctionFreezeDate = clock.date;
    auctionFreezeMap.clear();
  }
  const isAuctionWindow =
    clock.weekday >= 1 && clock.weekday <= 5 && clock.hhmm >= 925 && clock.hhmm <= 929;
  if (isAuctionWindow) {
    for (const stock of prePool) {
      if (stock.open > 0 && stock.prevClose > 0 && !auctionFreezeMap.has(stock.code)) {
        auctionFreezeMap.set(stock.code, {
          open: stock.open,
          prevClose: stock.prevClose,
          pct: ((stock.open / stock.prevClose) - 1) * 100,
          low: stock.low > 0 ? stock.low : null,
          turn: stock.turnoverRate,
          vr: stock.volumeRatio,
          mvYi: stock.mvYi,
          basis: '925_frozen',
        });
      }
    }
  }

  const frozenSnapRecord: Record<string, AuctionSnapInput> = {};
  for (const [code, snap] of auctionFreezeMap.entries()) {
    frozenSnapRecord[code] = snap;
  }

  const defaultAuctionBasis =
    isAuctionWindow || auctionFreezeMap.size > 0 ? '925_frozen' : 'open_reconstructed';

  const auctionPool = buildAuctionPool({
    prePool,
    snapByCode: frozenSnapRecord,
    defaultBasis: defaultAuctionBasis === '925_frozen' && auctionFreezeMap.size === 0
      ? '925_frozen'
      : 'open_reconstructed',
  });

  const intradayPool = buildIntradayPool({
    prePool,
    quotesByCode,
  });

  const finalPool = buildFinalPool({
    prePool,
    auctionPool,
    intradayPool,
    marketPools,
    sentiment,
    chanlunGrafts,
  });

  const packet: PersistedT1FreezePacket = {
    schema: 1,
    asOf: marketPools.date || clock.date,
    generatedAt: new Date().toISOString(),
    quoteDateCn: marketPools.date || clock.date,
    scannedTotal: marketRes.quotes.length,
    activeTradedTotal,
    sentiment,
    marketBreadthThrottle,
    indices: [],
    geneGate,
    flyPool,
    prePool,
    auctionPool,
    intradayPool,
    finalPool,
    dailyFeatures,
    chanlunGrafts,
  };

  return {
    ok: true,
    isVolZeroPreMarket: false,
    clock,
    marketRes,
    limitRes,
    packet,
    warnings,
  };
}

export async function getDragonHeadV2Snapshot(options?: {
  mode?: 'auto' | 'live' | 't1';
  refresh?: boolean;
  now?: Date;
}): Promise<DragonHeadV2Snapshot> {
  const mode = options?.mode ?? 'auto';
  const refresh = options?.refresh === true;
  const cacheKey = `${mode}`;

  if (!refresh) {
    const cached = snapshotCache.get(cacheKey);
    if (cached && Date.now() < cached.expiresAt) {
      return cached.value;
    }
    const existing = inflightSnapshot.get(cacheKey);
    if (existing) return existing;
  }

  const job = (async (): Promise<DragonHeadV2Snapshot> => {
    const nowDate = options?.now ?? new Date();
    const nowMs = nowDate.getTime();
    const clock = getShanghaiClock(nowDate);
    const t1 = await getSharedT1Freeze({ forceRemoteCheck: refresh, now: nowDate });
    const hasT1SectorFlows = Object.keys(t1?.packet.sectorFlows ?? {}).length > 0;

    // 1. 显式请求 T-1 共享收盘定格模式
    if (mode === 't1' && t1) {
      const aux = await fetchAuxMarketData(clock.date, refresh, {
        skipSectorFlow: hasT1SectorFlows,
      });
      const snapshot = buildSnapshotFromT1Freeze({
        t1,
        aux,
        snapshotMode: 't1_frozen',
        clock,
        warnings: [],
        marketQuotesStatus: {
          ok: true,
          source: `t1_freeze(${t1.source})`,
          count: t1.packet.scannedTotal,
        },
        limitPoolsStatus: {
          ok: true,
          source: `t1_freeze(${t1.source})`,
          ztCount: t1.packet.sentiment.ztN,
        },
      });
      snapshotCache.set(cacheKey, {
        expiresAt: Date.now() + SNAPSHOT_CACHE_TTL_MS,
        value: snapshot,
      });
      return snapshot;
    }

    // 2. 非交易时段智能模式（盘前 <09:15 / 盘后 >=15:05 / 周末）：
    //    若全站共享官方收盘定格已覆盖最近一个完整交易日，直接秒级输出并叠加最新指数与消息，
    //    避免在休市时段盲目访问易被云节点限流的东财全市场接口并误报降级错误！
    const isWeekday = clock.weekday >= 1 && clock.weekday <= 5;
    const isPreMarket = isWeekday && clock.hhmm < 915;
    const isPostCloseOrWeekend = !isWeekday || clock.hhmm >= 1505;
    const expectedClosedDate = getExpectedCompletedTradingDate(clock);

    if (mode === 'auto' && t1) {
      if (isPreMarket && t1.packet.asOf < clock.date) {
        const aux = await fetchAuxMarketData(clock.date, refresh, {
          skipSectorFlow: hasT1SectorFlows,
        });
        const snapshot = buildSnapshotFromT1Freeze({
          t1,
          aux,
          snapshotMode: 't1_frozen',
          clock,
          warnings: [],
          marketQuotesStatus: {
            ok: true,
            source: `shared_close_freeze(${t1.source})`,
            count: t1.packet.scannedTotal,
          },
          limitPoolsStatus: {
            ok: true,
            source: `shared_close_freeze(${t1.source})`,
            ztCount: t1.packet.sentiment.ztN,
          },
        });
        snapshotCache.set(cacheKey, {
          expiresAt: Date.now() + SNAPSHOT_CACHE_TTL_MS,
          value: snapshot,
        });
        return snapshot;
      }

      if (
        isPostCloseOrWeekend &&
        t1.packet.asOf >= expectedClosedDate &&
        isOfficialPostCloseFreezePacket(t1.packet, nowMs)
      ) {
        const aux = await fetchAuxMarketData(clock.date, refresh, {
          skipSectorFlow: hasT1SectorFlows,
        });
        const snapshot = buildSnapshotFromT1Freeze({
          t1,
          aux,
          snapshotMode: 'post_close',
          clock,
          warnings: [],
          marketQuotesStatus: {
            ok: true,
            source: `shared_close_freeze(${t1.source})`,
            count: t1.packet.scannedTotal,
          },
          limitPoolsStatus: {
            ok: true,
            source: `shared_close_freeze(${t1.source})`,
            ztCount: t1.packet.sentiment.ztN,
          },
        });
        snapshotCache.set(cacheKey, {
          expiresAt: Date.now() + SNAPSHOT_CACHE_TTL_MS,
          value: snapshot,
        });
        return snapshot;
      }
    }

    // 3. 交易时段 / 当日收盘定格尚未就绪 / 显式 mode=live：
    //    并行拉取多源高可用实时行情链路与消息/指数/资金流
    const [aux, liveRes] = await Promise.all([
      fetchAuxMarketData(clock.date, refresh),
      buildLivePipelinePacket({
        now: nowDate,
        t1AsOf: t1?.packet.asOf,
        t1Features: t1?.packet.dailyFeatures,
        t1Packet: t1?.packet,
      }),
    ]);

    if (!liveRes.ok || !liveRes.packet) {
      if (t1) {
        const fallbackMode: 't1_frozen' | 't1_fallback' = liveRes.isVolZeroPreMarket
          ? 't1_frozen'
          : 't1_fallback';
        const snapshot = buildSnapshotFromT1Freeze({
          t1,
          aux,
          snapshotMode: fallbackMode,
          clock,
          warnings: liveRes.isVolZeroPreMarket ? [] : liveRes.warnings,
          marketQuotesStatus: {
            ok: liveRes.isVolZeroPreMarket ? true : liveRes.marketRes.ok,
            source: liveRes.marketRes.source,
            count: liveRes.marketRes.quotes.length,
            error: liveRes.isVolZeroPreMarket ? undefined : liveRes.marketRes.error,
          },
          limitPoolsStatus: {
            ok: liveRes.limitRes.ok,
            source: liveRes.limitRes.source,
            ztCount: liveRes.limitRes.pools?.ztN ?? 0,
            error: liveRes.limitRes.error,
          },
          liveLimitPools: liveRes.limitRes.ok ? liveRes.limitRes.pools : null,
        });
        snapshotCache.set(cacheKey, {
          expiresAt: Date.now() + SNAPSHOT_CACHE_TTL_MS,
          value: snapshot,
        });
        return snapshot;
      }

      throw new Error(
        `龙头博弈实时数据与共享 T-1 快照均不可用：${liveRes.warnings.join('；') || 'upstream_unavailable'}`,
      );
    }

    const packet = liveRes.packet;
    const isIntraday = isWeekday && clock.hhmm >= 925 && clock.hhmm < 1500;
    const isPrimaryFullMarket = liveRes.marketRes.source === 'push2dycalc.eastmoney.com';
    const snapshotMode: DragonHeadV2SnapshotMode = isIntraday ? 'live' : 'post_close';
    const modeLabel = isPrimaryFullMarket
      ? isIntraday
        ? '盘中实时聚合'
        : '盘后实时收盘'
      : isIntraday
        ? '盘中多源实时聚合'
        : '盘后多源实时收盘';
    const modeDescription = isPrimaryFullMarket
      ? isIntraday
        ? '服务端实时聚合全市场 5,300+ 行情、东财涨停/炸板/跌停池与多源快讯（45 秒全站共享缓存）。'
        : `当前展示 ${packet.asOf} 盘后实时收盘全市场聚合结果（可用于盘后复盘与次日盘前预案）。`
      : isIntraday
        ? `服务端通过高可用多源行情链路（${liveRes.marketRes.source}，实时覆盖 ${liveRes.marketRes.quotes.length} 只活跃核心标的）聚合盘中信号与消息评级。`
        : `当前展示 ${packet.asOf} 盘后多源实时收盘聚合结果（${liveRes.marketRes.source}，覆盖 ${liveRes.marketRes.quotes.length} 只活跃核心标的，可用于盘后复盘与次日盘前预案）。`;

    const cnPctByCode: Record<string, number | null> = {};
    for (const q of liveRes.marketRes.quotes) {
      cnPctByCode[q.code] = q.pct;
    }

    const dragonCandidates = buildCrossRefCandidates({
      flyPool: packet.flyPool,
      prePool: packet.prePool,
      intradayPool: packet.intradayPool,
      finalPool: packet.finalPool,
    });

    const directions = rateNewsDirections({
      news: aux.news,
      usQuotesByCode: aux.usQuotesByCode,
      cnPctByCode,
      sectorFlowsByKey: aux.sectorFlowsByKey,
      dragonCandidates,
    });

    const seedCount = packet.prePool.filter((x) => x.tier === '种子').length;
    const strongCount = packet.prePool.filter((x) => x.tier === '强').length;
    const startCount = packet.prePool.filter((x) => x.tier === '启动').length;
    const auctionDragonCount = packet.auctionPool.filter((x) => x.grade === 'dragon').length;
    const auctionWatchCount = packet.auctionPool.filter((x) => x.grade === 'watch').length;
    const auctionOutCount = packet.auctionPool.filter((x) => x.grade === 'out').length;
    const intradayChaseCount = packet.intradayPool.filter((x) => x.action === '追龙').length;
    const intradayDropCount = packet.intradayPool.filter((x) => x.action === '弃龙').length;
    const finalConfirmedCount = packet.finalPool.filter((x) => x.confirmed).length;
    const finalPositionUsedPct =
      Math.round(packet.finalPool.reduce((acc, item) => acc + item.positionPct, 0) * 10) / 10;

    const snapshot: DragonHeadV2Snapshot = {
      version: 'v2',
      snapshotMode,
      degraded: false,
      modeLabel,
      modeDescription,
      asOf: packet.asOf,
      generatedAt: packet.generatedAt,
      shanghaiTime: `${clock.date} ${clock.timeText}`,
      quoteDateCn: aux.quoteDateCn ?? packet.asOf,
      quoteDateUs: aux.quoteDateUs,
      policyAudit: auditPolicy(),
      sentiment: packet.sentiment,
      marketBreadthThrottle:
        packet.marketBreadthThrottle ??
        calcMarketBreadthThrottle({
          dailyFeatures: packet.dailyFeatures,
          indices: aux.indices,
          sentiment: packet.sentiment,
        }),
      indices: aux.indices,
      funnelStats: {
        scannedTotal: packet.scannedTotal,
        activeTradedTotal: packet.activeTradedTotal,
        flyCount: packet.flyPool.length,
        geneGate: packet.geneGate,
        preCount: packet.prePool.length,
        seedCount,
        strongCount,
        startCount,
        auctionEvaluatedCount: packet.auctionPool.length,
        auctionDragonCount,
        auctionWatchCount,
        auctionOutCount,
        intradayTrackCount: packet.intradayPool.length,
        intradayChaseCount,
        intradayDropCount,
        finalCount: packet.finalPool.length,
        finalConfirmedCount,
        finalPositionUsedPct,
        finalPositionCapPct: Math.round(packet.sentiment.adviceMaxPos * 100),
        dailyFeatCoveredCount: Object.keys(packet.dailyFeatures).length,
        chanlunGraftCoveredCount: Object.keys(packet.chanlunGrafts ?? {}).length,
      },
      flyPool: packet.flyPool,
      prePool: packet.prePool,
      auctionPool: packet.auctionPool,
      intradayPool: packet.intradayPool,
      finalPool: packet.finalPool,
      newsRating: {
        updatedAt: aux.updatedAt,
        totalNewsCount: aux.news.length,
        sources: aux.newsSources,
        directions,
      },
      backtestReference: BACKTEST_REFERENCE,
      upstreamStatus: {
        marketQuotes: {
          ok: liveRes.marketRes.ok,
          source: liveRes.marketRes.source,
          count: liveRes.marketRes.quotes.length,
        },
        limitPools: {
          ok: liveRes.limitRes.ok,
          source: liveRes.limitRes.source,
          ztCount: packet.sentiment.ztN,
          error: liveRes.limitRes.error,
        },
        dailyFeatures: {
          ok: Object.keys(packet.dailyFeatures).length > 0,
          source: 'server_kline_batch',
          count: Object.keys(packet.dailyFeatures).length,
        },
        indices: aux.indicesStatus,
        sectorFlows: aux.sectorFlowStatus,
        t1Freeze: {
          available: Boolean(t1),
          asOf: t1?.packet.asOf ?? null,
          source: t1?.source ?? 'none',
        },
      },
      warnings: liveRes.warnings,
    };

    snapshotCache.set(cacheKey, {
      expiresAt: Date.now() + SNAPSHOT_CACHE_TTL_MS,
      value: snapshot,
    });
    return snapshot;
  })();

  inflightSnapshot.set(cacheKey, job);
  try {
    return await job;
  } finally {
    if (inflightSnapshot.get(cacheKey) === job) {
      inflightSnapshot.delete(cacheKey);
    }
  }
}
