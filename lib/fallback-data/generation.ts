import type { LimitUpFilterResponse } from '@/lib/contracts/strategy';

export function assertLiveLimitUpGenerationSource(
  response: Pick<LimitUpFilterResponse, 'meta'>,
) {
  if (response.meta?.source !== 'live') {
    throw new Error(
      '实时涨停数据不可用，拒绝用旧的内置快照重建并伪装新生成时间。',
    );
  }
}
