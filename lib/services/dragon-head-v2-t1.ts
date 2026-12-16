import { gunzipSync, gzipSync } from 'node:zlib';

import packagedT1 from '@/data/dragon-head-t1.json';
import type { PersistedT1FreezePacket } from '@/lib/contracts/dragon-head-v2';
import { getShanghaiDateString } from '@/lib/utils/date';
import { fetchWithTimeout } from '@/lib/utils/fetch';

const REMOTE_T1_URL =
  'https://raw.githubusercontent.com/Shersonya/qimen-stock-app/market-data/data/dragon-head-t1.json';
const MAX_PACKET_BASE64_LENGTH = 4_000_000;
const MAX_DECOMPRESSED_BYTES = 16 * 1024 * 1024;
const REMOTE_CHECK_INTERVAL_MS = 600_000;

export type LoadedT1Freeze = {
  packet: PersistedT1FreezePacket;
  source: 'remote_market_data' | 'bundled_t1';
};

function getShanghaiHHMM(date: Date): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Shanghai',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  return hour * 100 + minute;
}

export function isOfficialPostCloseFreezePacket(
  packet: PersistedT1FreezePacket,
  nowMs = Date.now(),
): boolean {
  const generatedMs = Date.parse(packet.generatedAt);
  if (!Number.isFinite(generatedMs) || generatedMs > nowMs) {
    return false;
  }
  const genDate = getShanghaiDateString(new Date(generatedMs));
  const genHHMM = getShanghaiHHMM(new Date(generatedMs));
  return genDate > packet.asOf || (genDate === packet.asOf && genHHMM >= 1500);
}

export function encodeT1FreezePacket(packet: PersistedT1FreezePacket): { body: string } {
  const json = JSON.stringify(packet);
  const body = gzipSync(json, { level: 9 }).toString('base64');
  return { body };
}

export function decodeT1FreezePacket(body: string): PersistedT1FreezePacket {
  if (!body || body.length > MAX_PACKET_BASE64_LENGTH) {
    throw new Error('dragon_head_t1_size_invalid');
  }

  const parsed = JSON.parse(
    gunzipSync(Buffer.from(body, 'base64'), {
      maxOutputLength: MAX_DECOMPRESSED_BYTES,
    }).toString('utf8'),
  ) as PersistedT1FreezePacket;

  if (
    !parsed ||
    parsed.schema !== 1 ||
    !/^\d{4}-\d{2}-\d{2}$/.test(parsed.asOf) ||
    !Number.isFinite(Date.parse(parsed.generatedAt)) ||
    !parsed.sentiment ||
    !Array.isArray(parsed.flyPool) ||
    !Array.isArray(parsed.prePool) ||
    parsed.flyPool.length === 0
  ) {
    throw new Error('dragon_head_t1_schema_invalid');
  }

  return parsed;
}

let cachedPacket: PersistedT1FreezePacket | null = null;
let cachedSource: LoadedT1Freeze['source'] = 'bundled_t1';
let nextRemoteCheckAt = 0;
let pendingRemoteCheck: Promise<void> | null = null;

export function resetT1FreezeCacheForTests() {
  cachedPacket = null;
  cachedSource = 'bundled_t1';
  nextRemoteCheckAt = 0;
  pendingRemoteCheck = null;
}

function loadBundledPacket(): PersistedT1FreezePacket | null {
  try {
    const rawBody = (packagedT1 as { body?: string }).body;
    if (!rawBody) return null;
    return decodeT1FreezePacket(rawBody);
  } catch {
    return null;
  }
}

export async function getSharedT1Freeze(options?: {
  forceRemoteCheck?: boolean;
  skipRemote?: boolean;
  now?: Date;
}): Promise<LoadedT1Freeze | null> {
  if (!cachedPacket) {
    cachedPacket = loadBundledPacket();
    cachedSource = 'bundled_t1';
  }

  const skipRemote =
    options?.skipRemote === true ||
    process.env.QIMEN_COLLECT === '1' ||
    (process.env.NODE_ENV === 'test' && options?.skipRemote !== false);

  const nowDate = options?.now ?? new Date();
  const nowMs = nowDate.getTime();
  const todayShanghai = getShanghaiDateString(nowDate);
  const nowHHMM = getShanghaiHHMM(nowDate);

  const cachedNeedsUpgrade =
    !cachedPacket ||
    todayShanghai > getShanghaiDateString(new Date(cachedPacket.generatedAt)) ||
    (nowHHMM >= 1505 &&
      (cachedPacket.asOf < todayShanghai ||
        !isOfficialPostCloseFreezePacket(cachedPacket, nowMs)));

  const shouldCheckRemote =
    !skipRemote &&
    (options?.forceRemoteCheck ||
      (nowMs >= nextRemoteCheckAt && cachedNeedsUpgrade));

  if (shouldCheckRemote) {
    pendingRemoteCheck ??= (async () => {
      try {
        const response = await fetchWithTimeout(
          REMOTE_T1_URL,
          { cache: 'no-store' },
          1500,
        );
        if (!response.ok) return;
        const payload = (await response.json()) as { body?: string };
        if (!payload.body) return;
        const incoming = decodeT1FreezePacket(payload.body);
        if (
          !cachedPacket ||
          incoming.asOf > cachedPacket.asOf ||
          (incoming.asOf === cachedPacket.asOf &&
            incoming.generatedAt > cachedPacket.generatedAt)
        ) {
          cachedPacket = incoming;
          cachedSource = 'remote_market_data';
        }
      } catch {
        // Keep validated bundled T-1 packet when offline or remote branch not yet refreshed.
      } finally {
        nextRemoteCheckAt = nowMs + REMOTE_CHECK_INTERVAL_MS;
        pendingRemoteCheck = null;
      }
    })();

    await pendingRemoteCheck;
  }

  if (!cachedPacket) return null;
  return {
    packet: cachedPacket,
    source: cachedSource,
  };
}
