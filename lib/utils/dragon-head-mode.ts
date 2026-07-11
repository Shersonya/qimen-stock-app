import type { DragonHeadMode } from '@/lib/contracts/dragon-head';
import { ERROR_CODES } from '@/lib/contracts/qimen';
import { AppError } from '@/lib/errors';

const DRAGON_HEAD_MODES = new Set<DragonHeadMode>([
  'live',
  'mock_complete',
  'mock_degraded',
  'mock_breaker',
]);

export function parseDragonHeadMode(
  value: unknown,
  options: { allowMock?: boolean } = {},
): DragonHeadMode {
  const mode = value ?? 'live';

  if (typeof mode !== 'string' || !DRAGON_HEAD_MODES.has(mode as DragonHeadMode)) {
    throw new AppError(ERROR_CODES.API_ERROR, 400, '龙头数据模式无效。');
  }

  if (mode !== 'live' && !options.allowMock) {
    throw new AppError(
      ERROR_CODES.API_ERROR,
      400,
      'Mock 龙头数据仅供浏览器 Demo 场景使用。',
    );
  }

  return mode as DragonHeadMode;
}
