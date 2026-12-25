import type { ChanlunBspType, ChanlunGraftVerdict } from '@/lib/chanlun/engine';
import type {
  ChanlunGraftTag,
  DragonHeadV2Snapshot,
} from '@/lib/contracts/dragon-head-v2';
import {
  ERROR_CODES,
  type QimenDeepDiagnosisAction,
  type Market,
  type QimenStockRating,
} from '@/lib/contracts/qimen';
import {
  AppError,
} from '@/lib/errors';
import type {
  BatchDiagnosisProgress,
  PoolSnapshot,
  PoolStock,
  PoolStockDiagnosis,
  RemovedStock,
  StockPool,
} from '@/lib/contracts/strategy';
import {
  MAX_DIAGNOSIS_RULE_CONFIDENCE,
  MAX_DRAGON_HEAD_STRENGTH_SCORE,
  MAX_QIMEN_PATTERN_SCORE,
} from '@/lib/contracts/strategy';
import {
  createPoolId,
  createSnapshotId,
  pruneExpiredSnapshots,
  readActivePoolId,
  readAllPools,
  readAllSnapshots,
  readAutoSyncDragonPool,
  readLastAutoSyncAsOf,
  writeActivePoolId,
  writeAllPools,
  writeAllSnapshots,
  writeAutoSyncDragonPool,
  writeLastAutoSyncAsOf,
} from '@/lib/storage/pool-storage';
import { getSupportedMarketFromStockCode } from '@/lib/markets';
import { getShanghaiDateString } from '@/lib/utils/date';

const VALID_ADD_REASONS = new Set<PoolStock['addReason']>([
  'limit_up',
  'tdx_signal',
  'dragon_head',
  'dragon_chanlun_auto',
  'manual',
]);

const VALID_CHANLUN_BUY_TYPES = new Set<ChanlunBspType>([
  '1',
  '1p',
  '2',
  '2s',
  '3a',
  '3b',
]);

const VALID_CHANLUN_VERDICTS = new Set<ChanlunGraftVerdict>([
  'ACTIONABLE',
  'WATCH',
  'DEFENSE',
  'NEUTRAL',
]);

export const DEFAULT_DRAGON_CHANLUN_AUTO_POOL_NAME = '龙头×缠论观察池';
export const DEFAULT_DRAGON_CHANLUN_SYNC_LIMIT = 10;

const VALID_REMOVE_REASONS = new Set<RemovedStock['removeReason']>([
  'manual',
  'expired',
  'stop_loss',
]);

const STOCK_CODE_PATTERN = /^\d{6}$/;
const DEFAULT_POOL_NAME = '股票池';
const DEFAULT_TODAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const DEFAULT_RETENTION_DAYS = 30;

function hasWindowStorage() {
  return typeof window !== 'undefined' && Boolean(window.localStorage);
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function now() {
  return new Date();
}

function todayString(date = now()) {
  return getShanghaiDateString(date);
}

function nowIsoString(date = now()) {
  return date.toISOString();
}

function isMarket(value: unknown): value is Market {
  return value === 'SH' || value === 'SZ' || value === 'CYB' || value === 'STAR' || value === 'BJ';
}

function normalizeText(value: unknown) {
  if (typeof value !== 'string') {
    return '';
  }

  return value.replace(/\s+/g, ' ').trim();
}

export function normalizePoolName(value: unknown) {
  const normalized = normalizeText(value);

  return normalized || DEFAULT_POOL_NAME;
}

export function normalizePoolId(value: unknown) {
  const normalized = normalizeText(value);

  return normalized || null;
}

export function normalizeStockCode(value: unknown) {
  const normalized = normalizeText(value).replace(/\s+/g, '');

  return STOCK_CODE_PATTERN.test(normalized) ? normalized : null;
}

export function normalizeMarket(value: unknown, stockCode?: string) {
  if (stockCode) {
    return getSupportedMarketFromStockCode(stockCode);
  }

  if (isMarket(value)) {
    return value;
  }

  if (typeof value === 'string') {
    const normalized = value.trim().toUpperCase();

    if (isMarket(normalized)) {
      return normalized;
    }
  }

  return null;
}

export function normalizeAddReason(value: unknown): PoolStock['addReason'] {
  return value === 'limit_up' ||
    value === 'tdx_signal' ||
    value === 'dragon_head' ||
    value === 'dragon_chanlun_auto' ||
    value === 'manual'
    ? value
    : 'manual';
}

export function normalizeRemoveReason(
  value: unknown,
): RemovedStock['removeReason'] {
  return value === 'manual' || value === 'expired' || value === 'stop_loss'
    ? value
    : 'manual';
}

export function normalizeSignalType(
  value: unknown,
): PoolStock['tdxSignalType'] | undefined {
  return value === 'meiZhu' || value === 'meiYangYang' || value === 'both'
    ? value
    : undefined;
}

export function normalizeDragonHeadManualStatus(
  value: unknown,
): NonNullable<PoolStock['dragonHeadReview']>['manualStatus'] {
  return value === 'confirmed' || value === 'rejected' || value === 'pending'
    ? value
    : 'pending';
}

export function normalizeDateString(value: unknown, fallback = todayString()) {
  const normalized = normalizeText(value);

  return DEFAULT_TODAY_PATTERN.test(normalized) ? normalized : fallback;
}

export function normalizeTimestamp(value: unknown, fallback = nowIsoString()) {
  const normalized = normalizeText(value);

  return Number.isFinite(Date.parse(normalized)) ? normalized : fallback;
}

function normalizeStringList(value: unknown) {
  return Array.isArray(value)
    ? value
        .filter((item): item is string => typeof item === 'string')
        .map((item) => normalizeText(item))
        .filter(Boolean)
    : [];
}

function normalizeNumberInRange(
  value: unknown,
  minimum: number,
  maximum: number,
) {
  if (
    (typeof value !== 'number' && typeof value !== 'string') ||
    (typeof value === 'string' && value.trim() === '')
  ) {
    return null;
  }

  const parsed = Number(value);

  return Number.isFinite(parsed) && parsed >= minimum && parsed <= maximum
    ? parsed
    : null;
}

export function normalizeDragonHeadReview(
  value: unknown,
): PoolStock['dragonHeadReview'] | undefined {
  if (!value || typeof value !== 'object') {
    return undefined;
  }

  const candidate = value as Record<string, unknown>;
  const strengthScore = normalizeNumberInRange(
    candidate.strengthScore,
    0,
    MAX_DRAGON_HEAD_STRENGTH_SCORE,
  );
  const confidence = normalizeNumberInRange(candidate.confidence, 0, 1);

  if (strengthScore === null || confidence === null) {
    return undefined;
  }

  const manualNote = normalizeText(candidate.manualNote);
  const reviewedAt = normalizeText(candidate.reviewedAt);

  return {
    strengthScore,
    confidence,
    missingFactors: normalizeStringList(candidate.missingFactors),
    reviewFlags: normalizeStringList(candidate.reviewFlags),
    manualStatus: normalizeDragonHeadManualStatus(candidate.manualStatus),
    manualNote: manualNote || undefined,
    reviewedAt: Number.isFinite(Date.parse(reviewedAt)) ? reviewedAt : undefined,
  };
}

export function normalizeDiagnosisResult(
  value: unknown,
  stockCode: string,
): PoolStockDiagnosis | undefined {
  if (!value || typeof value !== 'object') {
    return undefined;
  }

  const candidate = value as Record<string, unknown>;
  const diagnosisTime = normalizeTimestamp(candidate.diagnosisTime);
  const rating = candidate.rating;
  const riskLevel = candidate.riskLevel;
  const action = candidate.action;
  const totalScore = normalizeNumberInRange(
    candidate.totalScore,
    0,
    MAX_QIMEN_PATTERN_SCORE,
  );
  const successProbability = normalizeNumberInRange(
    candidate.successProbability,
    0,
    MAX_DIAGNOSIS_RULE_CONFIDENCE,
  );

  if (
    rating !== 'S' &&
    rating !== 'A' &&
    rating !== 'B' &&
    rating !== 'C'
  ) {
    return undefined;
  }

  if (riskLevel !== '低' && riskLevel !== '中' && riskLevel !== '高') {
    return undefined;
  }

  if (action !== 'BUY' && action !== 'WATCH' && action !== 'SELL') {
    return undefined;
  }

  if (totalScore === null || successProbability === null) {
    return undefined;
  }

  return {
    stockCode,
    stockName: normalizeText(candidate.stockName) || stockCode,
    diagnosisTime,
    rating: rating as QimenStockRating,
    totalScore,
    riskLevel: riskLevel as '低' | '中' | '高',
    action: action as QimenDeepDiagnosisAction,
    actionLabel: normalizeText(candidate.actionLabel) || '观望',
    successProbability,
    confidenceBasis:
      candidate.confidenceBasis === 'heuristic_rule_score'
        ? 'heuristic_rule_score'
        : undefined,
    actionBasis:
      candidate.actionBasis === 'structural_research_label'
        ? 'structural_research_label'
        : undefined,
    summary: normalizeText(candidate.summary),
    chartBasis: candidate.chartBasis === 'listing_time' ? 'listing_time' : undefined,
    chartTime:
      typeof candidate.chartTime === 'string' &&
      Number.isFinite(Date.parse(candidate.chartTime))
        ? candidate.chartTime
        : undefined,
  };
}

export function normalizeChanlunGraft(
  value: unknown,
): ChanlunGraftTag | undefined {
  if (!value || typeof value !== 'object') {
    return undefined;
  }

  const candidate = value as Record<string, unknown>;
  const summaryTag = normalizeText(candidate.summaryTag);
  const verdictRaw = candidate.graftVerdict;

  if (!summaryTag || !VALID_CHANLUN_VERDICTS.has(verdictRaw as ChanlunGraftVerdict)) {
    return undefined;
  }

  const latestBuyTypeRaw = candidate.latestBuyType;
  const latestBuyType =
    typeof latestBuyTypeRaw === 'string' &&
    VALID_CHANLUN_BUY_TYPES.has(latestBuyTypeRaw as ChanlunBspType)
      ? (latestBuyTypeRaw as ChanlunBspType)
      : null;

  const latestBuyDateRaw = normalizeText(candidate.latestBuyDate);
  const latestBuyDate = DEFAULT_TODAY_PATTERN.test(latestBuyDateRaw)
    ? latestBuyDateRaw
    : null;

  const signalAgeDays = normalizeNumberInRange(candidate.signalAgeDays, 0, 5000);
  const pivotStopPx = normalizeNumberInRange(candidate.pivotStopPx, 0.01, 1_000_000);
  const stopWidthPct = normalizeNumberInRange(candidate.stopWidthPct, 0, 100);
  const trendDefensePx = normalizeNumberInRange(candidate.trendDefensePx, 0.01, 1_000_000);

  return {
    latestBuyType,
    latestBuyDate,
    signalAgeDays,
    pivotStopPx,
    stopWidthPct,
    trendDefensePx,
    limitUpLocked: Boolean(candidate.limitUpLocked),
    firstYinPullback: Boolean(candidate.firstYinPullback),
    zgBreakout: Boolean(candidate.zgBreakout),
    graftVerdict: verdictRaw as ChanlunGraftVerdict,
    summaryTag,
  };
}

export function normalizePoolStock(
  value: unknown,
  fallbackAddReason: PoolStock['addReason'] = 'manual',
): PoolStock | null {
  if (!value || typeof value !== 'object') {
    return null;
  }

  const candidate = value as Record<string, unknown>;
  const stockCode = normalizeStockCode(candidate.stockCode);

  if (!stockCode) {
    return null;
  }

  const stockName = normalizeText(candidate.stockName) || stockCode;
  const market = normalizeMarket(candidate.market, stockCode);

  if (!market) {
    return null;
  }

  const addReason = normalizeAddReason(candidate.addReason ?? fallbackAddReason);
  const addDate = normalizeDateString(candidate.addDate);
  const addedAsOfRaw = normalizeText(candidate.addedAsOf);
  const addedAsOf = DEFAULT_TODAY_PATTERN.test(addedAsOfRaw) ? addedAsOfRaw : undefined;
  const addSource = normalizeText(candidate.addSource) || undefined;
  const limitUpCountRaw = Number(candidate.limitUpCount);
  const tdxSignalType = normalizeSignalType(candidate.tdxSignalType);
  const dragonHeadTags = Array.isArray(candidate.dragonHeadTags)
    ? normalizeStringList(candidate.dragonHeadTags)
    : undefined;
  const dragonHeadReview = normalizeDragonHeadReview(candidate.dragonHeadReview);
  const chanlunGraft = normalizeChanlunGraft(candidate.chanlunGraft);
  const diagnosisResult = normalizeDiagnosisResult(
    candidate.diagnosisResult,
    stockCode,
  );

  return {
    stockCode,
    stockName,
    market,
    addReason,
    addDate,
    ...(addedAsOf ? { addedAsOf } : {}),
    addSource,
    limitUpCount: Number.isFinite(limitUpCountRaw) && limitUpCountRaw >= 0
      ? limitUpCountRaw
      : undefined,
    tdxSignalType,
    dragonHeadTags: dragonHeadTags?.length ? dragonHeadTags : undefined,
    dragonHeadReview,
    ...(chanlunGraft ? { chanlunGraft } : {}),
    diagnosisResult,
  };
}

export function normalizePoolStocks(value: unknown) {
  if (!Array.isArray(value)) {
    return [];
  }

  const seen = new Set<string>();
  const stocks: PoolStock[] = [];

  for (const item of value) {
    const normalized = normalizePoolStock(item);

    if (!normalized || seen.has(normalized.stockCode)) {
      continue;
    }

    seen.add(normalized.stockCode);
    stocks.push(normalized);
  }

  return stocks;
}

export function normalizeRemovedStock(value: unknown): RemovedStock | null {
  if (!value || typeof value !== 'object') {
    return null;
  }

  const candidate = value as Record<string, unknown>;
  const stockCode = normalizeStockCode(candidate.stockCode);

  if (!stockCode) {
    return null;
  }

  const stockName = normalizeText(candidate.stockName) || stockCode;
  const stock = normalizePoolStock(candidate.stock);

  return {
    stockCode,
    stockName,
    removeDate: normalizeDateString(candidate.removeDate),
    removeReason: normalizeRemoveReason(candidate.removeReason),
    stock: stock?.stockCode === stockCode ? stock : undefined,
  };
}

export function normalizeRemovedStocks(value: unknown) {
  if (!Array.isArray(value)) {
    return [];
  }

  const seen = new Set<string>();
  const removedStocks: RemovedStock[] = [];

  for (const item of value) {
    const normalized = normalizeRemovedStock(item);

    if (!normalized || seen.has(normalized.stockCode)) {
      continue;
    }

    seen.add(normalized.stockCode);
    removedStocks.push(normalized);
  }

  return removedStocks;
}

export function normalizePoolSnapshot(value: unknown): PoolSnapshot | null {
  if (!value || typeof value !== 'object') {
    return null;
  }

  const candidate = value as Record<string, unknown>;
  const snapshotId = normalizePoolId(candidate.snapshotId) || createSnapshotId();
  const poolId = normalizePoolId(candidate.poolId);

  if (!poolId) {
    return null;
  }

  const timestamp = normalizeTimestamp(candidate.timestamp);
  const stocks = normalizePoolStocks(candidate.stocks);
  return {
    snapshotId,
    poolId,
    timestamp,
    stockCount: stocks.length,
    stocks,
  };
}

export function normalizeStockPool(value: unknown): StockPool | null {
  if (!value || typeof value !== 'object') {
    return null;
  }

  const candidate = value as Record<string, unknown>;
  const id = normalizePoolId(candidate.id) || createPoolId();
  const name = normalizePoolName(candidate.name);
  const createdAt = normalizeTimestamp(candidate.createdAt);
  const updatedAt = normalizeTimestamp(candidate.updatedAt, createdAt);

  return {
    id,
    name,
    createdAt,
    updatedAt,
    stocks: normalizePoolStocks(candidate.stocks),
    removedStocks: normalizeRemovedStocks(candidate.removedStocks),
  };
}

export function normalizeStockPools(value: unknown) {
  if (!Array.isArray(value)) {
    return [];
  }

  const seen = new Set<string>();
  const pools: StockPool[] = [];

  for (const item of value) {
    const normalized = normalizeStockPool(item);

    if (!normalized || seen.has(normalized.id)) {
      continue;
    }

    seen.add(normalized.id);
    pools.push(normalized);
  }

  return pools;
}

function resolvePools() {
  return normalizeStockPools(readAllPools());
}

function resolveSnapshots() {
  return normalizeStockSnapshots(readAllSnapshots());
}

function persistPools(pools: StockPool[]) {
  writeAllPools(normalizeStockPools(pools));
}

function persistSnapshots(snapshots: PoolSnapshot[]) {
  writeAllSnapshots(normalizeStockSnapshots(snapshots));
}

function normalizeStockSnapshots(value: unknown) {
  if (!Array.isArray(value)) {
    return [];
  }

  const seen = new Set<string>();
  const snapshots: PoolSnapshot[] = [];

  for (const item of value) {
    const normalized = normalizePoolSnapshot(item);

    if (!normalized || seen.has(normalized.snapshotId)) {
      continue;
    }

    seen.add(normalized.snapshotId);
    snapshots.push(normalized);
  }

  return snapshots;
}

function mergeStockLists(existing: PoolStock[], incoming: PoolStock[]) {
  const merged = new Map<string, PoolStock>();

  for (const item of existing) {
    merged.set(item.stockCode, item);
  }

  for (const item of incoming) {
    const prev = merged.get(item.stockCode);
    if (!prev) {
      merged.set(item.stockCode, item);
      continue;
    }

    merged.set(item.stockCode, {
      ...prev,
      ...item,
      chanlunGraft: item.chanlunGraft ?? prev.chanlunGraft,
      diagnosisResult: item.diagnosisResult ?? prev.diagnosisResult,
      dragonHeadReview: item.dragonHeadReview ?? prev.dragonHeadReview,
    });
  }

  return Array.from(merged.values());
}

function removeStocksByCode(existing: PoolStock[], codes: string[]) {
  const codeSet = new Set(codes);
  const removedStocks: RemovedStock[] = [];

  const remaining = existing.filter((stock) => {
    if (!codeSet.has(stock.stockCode)) {
      return true;
    }

    removedStocks.push({
      stockCode: stock.stockCode,
      stockName: stock.stockName,
      removeDate: todayString(),
      removeReason: 'manual',
      stock,
    });

    return false;
  });

  return {
    remaining,
    removedStocks,
  };
}

export function getAllPools() {
  return clone(resolvePools());
}

export function getPoolById(poolId: string) {
  const normalizedPoolId = normalizePoolId(poolId);

  if (!normalizedPoolId) {
    return null;
  }

  const pool = resolvePools().find((item) => item.id === normalizedPoolId) ?? null;

  return pool ? clone(pool) : null;
}

export function getActivePool() {
  const pools = resolvePools();
  const activePoolId = readActivePoolId();
  const activePool =
    pools.find((pool) => pool.id === activePoolId) ??
    pools[0] ??
    null;

  if (activePool && activePool.id !== activePoolId) {
    writeActivePoolId(activePool.id);
  }

  return activePool ? clone(activePool) : null;
}

export function setActivePool(poolId: string) {
  const normalizedPoolId = normalizePoolId(poolId);

  if (!normalizedPoolId) {
    return null;
  }

  const pool = resolvePools().find((item) => item.id === normalizedPoolId) ?? null;

  if (!pool) {
    return null;
  }

  writeActivePoolId(pool.id);

  return clone(pool);
}

export function createPool(name: string, stocks: PoolStock[] = []) {
  const nextPool: StockPool = {
    id: createPoolId(),
    name: normalizePoolName(name),
    createdAt: nowIsoString(),
    updatedAt: nowIsoString(),
    stocks: normalizePoolStocks(stocks),
    removedStocks: [],
  };

  const nextPools = [...resolvePools(), nextPool];
  persistPools(nextPools);
  writeActivePoolId(nextPool.id);

  return clone(nextPool);
}

export function addToPool(poolId: string, stocks: PoolStock[]) {
  const normalizedPoolId = normalizePoolId(poolId);

  if (!normalizedPoolId) {
    return null;
  }

  const nextStocks = normalizePoolStocks(stocks);
  if (!nextStocks.length) {
    return setActivePool(normalizedPoolId);
  }

  const pools = resolvePools();
  const index = pools.findIndex((pool) => pool.id === normalizedPoolId);

  if (index < 0) {
    return null;
  }

  const pool = pools[index];
  const updatedPool: StockPool = {
    ...pool,
    updatedAt: nowIsoString(),
    stocks: mergeStockLists(pool.stocks, nextStocks),
  };

  pools[index] = updatedPool;
  persistPools(pools);

  return clone(updatedPool);
}

export function removeFromPool(
  poolId: string,
  stockCodes: string[],
  reason: RemovedStock['removeReason'],
) {
  const normalizedPoolId = normalizePoolId(poolId);

  if (!normalizedPoolId) {
    return null;
  }

  const normalizedReason = VALID_REMOVE_REASONS.has(reason) ? reason : 'manual';
  const normalizedCodes = Array.from(
    new Set(
      stockCodes
        .map((stockCode) => normalizeStockCode(stockCode))
        .filter((stockCode): stockCode is string => Boolean(stockCode)),
    ),
  );

  const pools = resolvePools();
  const index = pools.findIndex((pool) => pool.id === normalizedPoolId);

  if (index < 0 || !normalizedCodes.length) {
    return index < 0 ? null : clone(pools[index]);
  }

  const pool = pools[index];
  const { remaining, removedStocks } = removeStocksByCode(
    pool.stocks,
    normalizedCodes,
  );
  const updatedRemovedStocks = [
    ...pool.removedStocks,
    ...removedStocks.map((item) => ({
      ...item,
      removeReason: normalizedReason,
    })),
  ];
  const updatedPool: StockPool = {
    ...pool,
    updatedAt: nowIsoString(),
    stocks: remaining,
    removedStocks: updatedRemovedStocks,
  };

  pools[index] = updatedPool;
  persistPools(pools);

  return clone(updatedPool);
}

export function restoreRemovedStock(poolId: string, stockCode: string) {
  const normalizedPoolId = normalizePoolId(poolId);
  const normalizedStockCode = normalizeStockCode(stockCode);

  if (!normalizedPoolId || !normalizedStockCode) {
    return null;
  }

  const pools = resolvePools();
  const poolIndex = pools.findIndex((pool) => pool.id === normalizedPoolId);

  if (poolIndex < 0) {
    return null;
  }

  const pool = pools[poolIndex];
  const removedIndex = pool.removedStocks.findLastIndex(
    (item) => item.stockCode === normalizedStockCode,
  );

  if (removedIndex < 0) {
    return clone(pool);
  }

  const removed = pool.removedStocks[removedIndex]!;
  const market = normalizeMarket(undefined, removed.stockCode);
  const restoredStock = removed.stock ?? (market
    ? {
        stockCode: removed.stockCode,
        stockName: removed.stockName,
        market,
        addReason: 'manual' as const,
        addDate: todayString(),
        addSource: '从移出记录恢复',
      }
    : null);

  if (!restoredStock) {
    return clone(pool);
  }

  const updatedPool: StockPool = {
    ...pool,
    updatedAt: nowIsoString(),
    stocks: mergeStockLists(pool.stocks, [restoredStock]),
    removedStocks: pool.removedStocks.filter((_item, index) => index !== removedIndex),
  };

  pools[poolIndex] = updatedPool;
  persistPools(pools);
  writeActivePoolId(updatedPool.id);

  return clone(updatedPool);
}

export function deletePool(poolId: string) {
  const normalizedPoolId = normalizePoolId(poolId);

  if (!normalizedPoolId) {
    return false;
  }

  const pools = resolvePools();
  const nextPools = pools.filter((pool) => pool.id !== normalizedPoolId);

  if (nextPools.length === pools.length) {
    return false;
  }

  persistPools(nextPools);

  const nextSnapshots = resolveSnapshots().filter(
    (snapshot) => snapshot.poolId !== normalizedPoolId,
  );
  persistSnapshots(nextSnapshots);

  const nextActivePool = nextPools[0] ?? null;
  writeActivePoolId(nextActivePool?.id ?? null);

  return true;
}

export function saveSnapshot(poolId: string) {
  const normalizedPoolId = normalizePoolId(poolId);

  if (!normalizedPoolId) {
    return null;
  }

  const pool = resolvePools().find((item) => item.id === normalizedPoolId) ?? null;

  if (!pool) {
    return null;
  }

  const snapshot: PoolSnapshot = {
    snapshotId: createSnapshotId(),
    poolId: pool.id,
    timestamp: nowIsoString(),
    stockCount: pool.stocks.length,
    stocks: clone(pool.stocks),
  };

  persistSnapshots([...resolveSnapshots(), snapshot]);

  return clone(snapshot);
}

export function getSnapshots(poolId?: string) {
  const normalizedPoolId = poolId ? normalizePoolId(poolId) : null;
  const snapshots = resolveSnapshots();

  return clone(
    normalizedPoolId
      ? snapshots.filter((snapshot) => snapshot.poolId === normalizedPoolId)
      : snapshots,
  );
}

export function exportPool(poolId: string) {
  const normalizedPoolId = normalizePoolId(poolId);

  if (!normalizedPoolId) {
    throw new AppError(ERROR_CODES.API_ERROR, 400, '股票池 ID 无效。');
  }

  const pool = resolvePools().find((item) => item.id === normalizedPoolId) ?? null;

  if (!pool) {
    throw new AppError(ERROR_CODES.API_ERROR, 404, '股票池不存在。');
  }

  return JSON.stringify(pool, null, 2);
}

export function importPool(jsonStr: string) {
  try {
    const parsed = JSON.parse(jsonStr) as unknown;
    const normalized = normalizeStockPool(parsed);

    if (!normalized) {
      throw new AppError(ERROR_CODES.API_ERROR, 400, '股票池 JSON 格式无效。');
    }

    const pools = resolvePools();
    const index = pools.findIndex((pool) => pool.id === normalized.id);

    if (index >= 0) {
      pools[index] = normalized;
    } else {
      pools.push(normalized);
    }

    persistPools(pools);
    writeActivePoolId(normalized.id);

    return clone(normalized);
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }

    throw new AppError(ERROR_CODES.API_ERROR, 400, '股票池 JSON 格式无效。');
  }
}

export function cleanupExpiredData(retentionDays = DEFAULT_RETENTION_DAYS) {
  const snapshots = resolveSnapshots();
  const nextSnapshots = pruneExpiredSnapshots(snapshots, now(), retentionDays);

  if (nextSnapshots.length !== snapshots.length) {
    persistSnapshots(nextSnapshots);
  }
}

export function normalizePoolMutationReason(value: unknown) {
  return VALID_ADD_REASONS.has(value as PoolStock['addReason'])
    ? (value as PoolStock['addReason'])
    : 'manual';
}

export function normalizeBatchDiagnosisProgress(
  value: unknown,
): BatchDiagnosisProgress | null {
  if (!value || typeof value !== 'object') {
    return null;
  }

  const candidate = value as Record<string, unknown>;
  const results = Array.isArray(candidate.results) ? candidate.results : [];

  return {
    total: Number(candidate.total) || 0,
    completed: Number(candidate.completed) || 0,
    failed: Number(candidate.failed) || 0,
    currentStock: normalizeText(candidate.currentStock) || undefined,
    results: results.filter(
      (item): item is BatchDiagnosisProgress['results'][number] =>
        Boolean(item) && typeof item === 'object',
    ) as BatchDiagnosisProgress['results'],
  };
}

export function shouldUseFallbackReason(value: unknown) {
  return !VALID_REMOVE_REASONS.has(value as RemovedStock['removeReason']);
}

export function hasPoolStorage() {
  return hasWindowStorage();
}

export type DragonChanlunAutoSyncResult = {
  synced: boolean;
  skippedReason?: 'disabled' | 'no_candidates';
  asOf: string;
  addedCount: number;
  updatedCount: number;
  totalSelected: number;
  pool: StockPool | null;
};

export function getAutoSyncDragonPoolEnabled() {
  return readAutoSyncDragonPool();
}

export function setAutoSyncDragonPoolEnabled(enabled: boolean) {
  writeAutoSyncDragonPool(enabled);
  return enabled;
}

export function getLastAutoSyncDragonPoolAsOf() {
  return readLastAutoSyncAsOf();
}

function verdictRank(verdict?: ChanlunGraftVerdict): number {
  switch (verdict) {
    case 'ACTIONABLE':
      return 3;
    case 'WATCH':
      return 2;
    case 'NEUTRAL':
      return 1;
    case 'DEFENSE':
      return 0;
    default:
      return -1;
  }
}

export function selectDragonHeadChanlunPoolCandidates(
  snapshot: DragonHeadV2Snapshot,
  maxItems = DEFAULT_DRAGON_CHANLUN_SYNC_LIMIT,
): PoolStock[] {
  const cap = Math.max(1, Math.min(30, Math.floor(maxItems)));
  const asOf = normalizeDateString(snapshot.asOf);
  const byCode = new Map<
    string,
    {
      stock: PoolStock;
      isFinal: boolean;
      verdictPriority: number;
      score: number;
      order: number;
    }
  >();

  let seq = 0;

  for (const item of snapshot.finalPool ?? []) {
    const code = normalizeStockCode(item.code);
    if (!code || byCode.has(code)) continue;
    const market = normalizeMarket(item.market, code);
    if (!market) continue;

    const chanlunGraft = normalizeChanlunGraft(item.chanlunGraft);
    const score = Number.isFinite(item.scoreBreakdown?.total)
      ? Math.min(MAX_DRAGON_HEAD_STRENGTH_SCORE, Math.max(0, item.scoreBreakdown.total))
      : 0;
    const tags = Array.from(
      new Set(
        [
          '⑤终选',
          item.tierLabel,
          item.sigLabel,
          chanlunGraft?.summaryTag ?? '',
        ].filter(Boolean),
      ),
    );
    const sourceDetail = chanlunGraft?.summaryTag
      ? `龙头×缠论自动 · ⑤终选 · ${chanlunGraft.summaryTag}`
      : `龙头×缠论自动 · ⑤终选 · ${item.tierLabel}`;

    byCode.set(code, {
      stock: {
        stockCode: code,
        stockName: normalizeText(item.name) || code,
        market,
        addReason: 'dragon_chanlun_auto',
        addDate: asOf,
        addedAsOf: asOf,
        addSource: sourceDetail,
        ...(item.lbc > 0 ? { limitUpCount: item.lbc } : {}),
        dragonHeadTags: tags,
        dragonHeadReview: {
          strengthScore: score,
          confidence: 1,
          missingFactors: [],
          reviewFlags: ['龙头×缠论自动同步入池，支持一键进入缠论工作台与奇门复核'],
          manualStatus: 'pending',
        },
        ...(chanlunGraft ? { chanlunGraft } : {}),
      },
      isFinal: true,
      verdictPriority: verdictRank(chanlunGraft?.graftVerdict),
      score,
      order: seq++,
    });
  }

  for (const item of snapshot.prePool ?? []) {
    const code = normalizeStockCode(item.code);
    if (!code) continue;
    const existing = byCode.get(code);
    if (existing) {
      if (!existing.stock.chanlunGraft && item.chanlunGraft) {
        const normalizedGraft = normalizeChanlunGraft(item.chanlunGraft);
        if (normalizedGraft) {
          existing.stock.chanlunGraft = normalizedGraft;
          existing.verdictPriority = verdictRank(normalizedGraft.graftVerdict);
          existing.stock.addSource = `龙头×缠论自动 · ⑤终选 · ${normalizedGraft.summaryTag}`;
        }
      }
      continue;
    }

    const market = normalizeMarket(item.market, code);
    if (!market) continue;

    const chanlunGraft = normalizeChanlunGraft(item.chanlunGraft);
    const score = Number.isFinite(item.geneScore)
      ? Math.min(MAX_DRAGON_HEAD_STRENGTH_SCORE, Math.max(0, item.geneScore))
      : 0;
    const tags = Array.from(
      new Set(
        [
          '②寻龙',
          item.tierLabel,
          item.sigLabel,
          chanlunGraft?.summaryTag ?? '',
        ].filter(Boolean),
      ),
    );
    const sourceDetail = chanlunGraft?.summaryTag
      ? `龙头×缠论自动 · ②寻龙 · ${chanlunGraft.summaryTag}`
      : `龙头×缠论自动 · ②寻龙 · ${item.tierLabel}`;

    byCode.set(code, {
      stock: {
        stockCode: code,
        stockName: normalizeText(item.name) || code,
        market,
        addReason: 'dragon_chanlun_auto',
        addDate: asOf,
        addedAsOf: asOf,
        addSource: sourceDetail,
        ...(item.lbc > 0 ? { limitUpCount: item.lbc } : {}),
        dragonHeadTags: tags,
        dragonHeadReview: {
          strengthScore: score,
          confidence: 1,
          missingFactors: [],
          reviewFlags: ['龙头×缠论自动同步入池，支持一键进入缠论工作台与奇门复核'],
          manualStatus: 'pending',
        },
        ...(chanlunGraft ? { chanlunGraft } : {}),
      },
      isFinal: false,
      verdictPriority: verdictRank(chanlunGraft?.graftVerdict),
      score,
      order: seq++,
    });
  }

  return Array.from(byCode.values())
    .sort((a, b) => {
      const aActionable = a.verdictPriority === 3 ? 1 : 0;
      const bActionable = b.verdictPriority === 3 ? 1 : 0;
      if (bActionable !== aActionable) return bActionable - aActionable;
      if (a.isFinal !== b.isFinal) return a.isFinal ? -1 : 1;
      if (b.verdictPriority !== a.verdictPriority) return b.verdictPriority - a.verdictPriority;
      if (b.score !== a.score) return b.score - a.score;
      return a.order - b.order;
    })
    .slice(0, cap)
    .map((entry) => entry.stock);
}

export function syncDragonHeadChanlunToPool(
  snapshot: DragonHeadV2Snapshot,
  options: {
    maxItems?: number;
    force?: boolean;
    respectPreference?: boolean;
  } = {},
): DragonChanlunAutoSyncResult {
  const asOf = normalizeDateString(snapshot.asOf);
  const respectPreference = options.respectPreference ?? true;

  if (respectPreference && !readAutoSyncDragonPool()) {
    return {
      synced: false,
      skippedReason: 'disabled',
      asOf,
      addedCount: 0,
      updatedCount: 0,
      totalSelected: 0,
      pool: getActivePool(),
    };
  }

  const candidates = selectDragonHeadChanlunPoolCandidates(
    snapshot,
    options.maxItems ?? DEFAULT_DRAGON_CHANLUN_SYNC_LIMIT,
  );

  if (candidates.length === 0) {
    return {
      synced: false,
      skippedReason: 'no_candidates',
      asOf,
      addedCount: 0,
      updatedCount: 0,
      totalSelected: 0,
      pool: getActivePool(),
    };
  }

  const targetPool =
    getActivePool() ?? createPool(DEFAULT_DRAGON_CHANLUN_AUTO_POOL_NAME, []);
  const pools = resolvePools();
  const poolIndex = pools.findIndex((pool) => pool.id === targetPool.id);

  if (poolIndex < 0) {
    return {
      synced: false,
      skippedReason: 'no_candidates',
      asOf,
      addedCount: 0,
      updatedCount: 0,
      totalSelected: candidates.length,
      pool: null,
    };
  }

  const currentPool = pools[poolIndex]!;
  const removedTodayCodes = new Set(
    currentPool.removedStocks
      .filter((item) => item.removeDate === asOf)
      .map((item) => item.stockCode),
  );
  const nextStocks = [...currentPool.stocks];
  const indexByCode = new Map(
    nextStocks.map((stock, idx) => [stock.stockCode, idx]),
  );

  let addedCount = 0;
  let updatedCount = 0;

  for (const incoming of candidates) {
    const existingIdx = indexByCode.get(incoming.stockCode);
    if (existingIdx !== undefined) {
      const existing = nextStocks[existingIdx]!;
      const isAutoOrDragon =
        existing.addReason === 'dragon_chanlun_auto' ||
        existing.addReason === 'dragon_head';
      const mergedReview = existing.dragonHeadReview
        ? {
            ...existing.dragonHeadReview,
            strengthScore:
              incoming.dragonHeadReview?.strengthScore ??
              existing.dragonHeadReview.strengthScore,
          }
        : incoming.dragonHeadReview;
      const mergedTags = Array.from(
        new Set([
          ...(existing.dragonHeadTags ?? []),
          ...(incoming.dragonHeadTags ?? []),
        ]),
      );

      nextStocks[existingIdx] = {
        ...existing,
        stockName: incoming.stockName || existing.stockName,
        addedAsOf: asOf,
        ...(isAutoOrDragon
          ? {
              addSource: incoming.addSource ?? existing.addSource,
              addReason:
                existing.addReason === 'dragon_chanlun_auto'
                  ? 'dragon_chanlun_auto'
                  : existing.addReason,
            }
          : {}),
        ...(incoming.limitUpCount !== undefined
          ? { limitUpCount: incoming.limitUpCount }
          : {}),
        dragonHeadTags: mergedTags.length ? mergedTags : existing.dragonHeadTags,
        dragonHeadReview: mergedReview,
        chanlunGraft: incoming.chanlunGraft ?? existing.chanlunGraft,
      };
      updatedCount += 1;
      continue;
    }

    if (!options.force && removedTodayCodes.has(incoming.stockCode)) {
      continue;
    }

    indexByCode.set(incoming.stockCode, nextStocks.length);
    nextStocks.push(incoming);
    addedCount += 1;
  }

  const updatedPool: StockPool = {
    ...currentPool,
    updatedAt: nowIsoString(),
    stocks: nextStocks,
  };

  pools[poolIndex] = updatedPool;
  persistPools(pools);
  writeActivePoolId(updatedPool.id);
  writeLastAutoSyncAsOf(asOf);

  return {
    synced: true,
    asOf,
    addedCount,
    updatedCount,
    totalSelected: candidates.length,
    pool: clone(updatedPool),
  };
}
