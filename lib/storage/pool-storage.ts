import type { PoolSnapshot, StockPool } from '@/lib/contracts/strategy';

export const STOCK_POOL_STORAGE_KEY = 'qimen_stock_pools';
export const STOCK_POOL_SNAPSHOT_STORAGE_KEY = 'qimen_pool_snapshots';
export const ACTIVE_POOL_STORAGE_KEY = 'qimen_active_pool_id';
export const AUTO_SYNC_DRAGON_POOL_STORAGE_KEY = 'qimen_auto_sync_dragon_pool';
export const LAST_AUTO_SYNC_ASOF_STORAGE_KEY = 'qimen_dragon_pool_last_sync_asof';
export const STOCK_POOL_SNAPSHOT_RETENTION_DAYS = 30;

const shanghaiClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});
const INERT_STORAGE = {
  getItem: () => null,
  setItem: () => undefined,
  removeItem: () => undefined,
} satisfies Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function hasWindowStorage() {
  return typeof window !== 'undefined' && Boolean(window.localStorage);
}

function getStorage() {
  if (hasWindowStorage()) {
    return window.localStorage;
  }

  // Stock pools are intentionally browser-local. During SSR there is no
  // durable, user-scoped storage available, so expose an inert adapter rather
  // than a process-global Map that could leak data between users.
  return INERT_STORAGE;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const rawValue = getStorage().getItem(key);

    if (!rawValue) {
      return clone(fallback);
    }

    return JSON.parse(rawValue) as T;
  } catch {
    return clone(fallback);
  }
}

function writeJson<T>(key: string, value: T) {
  try {
    getStorage().setItem(key, JSON.stringify(value));
  } catch {
    // Ignore persistence failures so the primary workflow stays usable.
  }
}

function formatTimestamp(date: Date) {
  const { year, month, day, hour, minute, second } = Object.fromEntries(
    shanghaiClock.formatToParts(date).map(({ type, value }) => [type, value]),
  );
  return year + month + day + '_' + hour + minute + second;
}

export function createPoolId(date = new Date()) {
  return `pool_${formatTimestamp(date)}`;
}

export function createSnapshotId(date = new Date()) {
  return `snapshot_${formatTimestamp(date)}`;
}

export function readAllPools(): StockPool[] {
  return clone(readJson<StockPool[]>(STOCK_POOL_STORAGE_KEY, []));
}

export function writeAllPools(pools: StockPool[]) {
  writeJson(STOCK_POOL_STORAGE_KEY, pools);
}

export function readAllSnapshots(): PoolSnapshot[] {
  return clone(readJson<PoolSnapshot[]>(STOCK_POOL_SNAPSHOT_STORAGE_KEY, []));
}

export function writeAllSnapshots(snapshots: PoolSnapshot[]) {
  writeJson(STOCK_POOL_SNAPSHOT_STORAGE_KEY, snapshots);
}

export function readActivePoolId(): string | null {
  try {
    const rawValue = getStorage().getItem(ACTIVE_POOL_STORAGE_KEY);

    return rawValue && rawValue.trim() ? rawValue.trim() : null;
  } catch {
    return null;
  }
}

export function writeActivePoolId(poolId: string | null) {
  try {
    if (!poolId) {
      getStorage().removeItem(ACTIVE_POOL_STORAGE_KEY);
      return;
    }

    getStorage().setItem(ACTIVE_POOL_STORAGE_KEY, poolId);
  } catch {
    // Ignore persistence failures so the primary workflow stays usable.
  }
}

export function readAutoSyncDragonPool(): boolean {
  try {
    const rawValue = getStorage().getItem(AUTO_SYNC_DRAGON_POOL_STORAGE_KEY);
    if (rawValue === null || rawValue === '') {
      return true;
    }
    return rawValue !== '0' && rawValue !== 'false';
  } catch {
    return true;
  }
}

export function writeAutoSyncDragonPool(enabled: boolean) {
  try {
    getStorage().setItem(AUTO_SYNC_DRAGON_POOL_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore persistence failures so the primary workflow stays usable.
  }
}

export function readLastAutoSyncAsOf(): string | null {
  try {
    const rawValue = getStorage().getItem(LAST_AUTO_SYNC_ASOF_STORAGE_KEY);
    return rawValue && rawValue.trim() ? rawValue.trim() : null;
  } catch {
    return null;
  }
}

export function writeLastAutoSyncAsOf(asOf: string | null) {
  try {
    if (!asOf) {
      getStorage().removeItem(LAST_AUTO_SYNC_ASOF_STORAGE_KEY);
      return;
    }
    getStorage().setItem(LAST_AUTO_SYNC_ASOF_STORAGE_KEY, asOf);
  } catch {
    // Ignore persistence failures so the primary workflow stays usable.
  }
}

export function resetPoolStorageForTests() {
  if (hasWindowStorage()) {
    window.localStorage.removeItem(STOCK_POOL_STORAGE_KEY);
    window.localStorage.removeItem(STOCK_POOL_SNAPSHOT_STORAGE_KEY);
    window.localStorage.removeItem(ACTIVE_POOL_STORAGE_KEY);
    window.localStorage.removeItem(AUTO_SYNC_DRAGON_POOL_STORAGE_KEY);
    window.localStorage.removeItem(LAST_AUTO_SYNC_ASOF_STORAGE_KEY);
  }
}

export function isSnapshotExpired(
  snapshot: PoolSnapshot,
  now = new Date(),
  retentionDays = STOCK_POOL_SNAPSHOT_RETENTION_DAYS,
) {
  const timestamp = Date.parse(snapshot.timestamp);

  if (!Number.isFinite(timestamp)) {
    return true;
  }

  return now.getTime() - timestamp > retentionDays * 24 * 60 * 60 * 1000;
}

export function pruneExpiredSnapshots(
  snapshots: PoolSnapshot[],
  now = new Date(),
  retentionDays = STOCK_POOL_SNAPSHOT_RETENTION_DAYS,
) {
  return snapshots.filter(
    (snapshot) => !isSnapshotExpired(snapshot, now, retentionDays),
  );
}
