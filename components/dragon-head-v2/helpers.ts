import type { DragonHeadCandidate } from '@/lib/contracts/dragon-head';
import type {
  AuctionGradeKey,
  Bv2PhaseKey,
  ChanlunGraftTag,
  DragonTierKey,
  IntradayActionLabel,
  MarketBreadthRegime,
  NewsRatingLevel,
} from '@/lib/contracts/dragon-head-v2';
import type { Market } from '@/lib/contracts/qimen';

export function formatPct(value: number | null | undefined, digits = 2): string {
  if (value == null || !Number.isFinite(value)) return '—';
  return `${value > 0 ? '+' : ''}${value.toFixed(digits)}%`;
}

export function formatPrice(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value) || value <= 0) return '—';
  return value.toFixed(2);
}

export function formatYi(value: number | null | undefined, digits = 1): string {
  if (value == null || !Number.isFinite(value)) return '—';
  return `${value.toFixed(digits)}亿`;
}

export function formatFlowYuan(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—';
  const sign = value > 0 ? '+' : '';
  const abs = Math.abs(value);
  if (abs >= 1e8) return `${sign}${(value / 1e8).toFixed(2)}亿`;
  if (abs >= 1e4) return `${sign}${(value / 1e4).toFixed(0)}万`;
  return `${sign}${value.toFixed(0)}`;
}

export function pctColorVar(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return 'var(--text-muted)';
  if (value > 0.001) return 'var(--up)';
  if (value < -0.001) return 'var(--down)';
  return 'var(--text-secondary)';
}

export function phaseTone(phase: Bv2PhaseKey): {
  bg: string;
  border: string;
  text: string;
} {
  switch (phase) {
    case 'ferm':
      return {
        bg: 'var(--tint)',
        border: 'var(--jade)',
        text: 'var(--jade)',
      };
    case 'climax':
      return {
        bg: 'color-mix(in srgb, var(--up) 14%, transparent)',
        border: 'color-mix(in srgb, var(--up) 55%, var(--stroke))',
        text: 'var(--up)',
      };
    case 'ebb':
    case 'bing':
      return {
        bg: 'color-mix(in srgb, var(--down) 14%, transparent)',
        border: 'color-mix(in srgb, var(--down) 50%, var(--stroke))',
        text: 'var(--down)',
      };
    case 'repair':
    default:
      return {
        bg: 'color-mix(in srgb, var(--gold) 14%, transparent)',
        border: 'color-mix(in srgb, var(--gold) 55%, var(--stroke))',
        text: 'var(--gold)',
      };
  }
}

export function tierBadgeStyle(tier: DragonTierKey): {
  bg: string;
  border: string;
  text: string;
} {
  if (tier === '种子') {
    return {
      bg: 'color-mix(in srgb, var(--up) 14%, transparent)',
      border: 'color-mix(in srgb, var(--up) 45%, var(--stroke))',
      text: 'var(--up)',
    };
  }
  if (tier === '强') {
    return {
      bg: 'color-mix(in srgb, var(--gold) 16%, transparent)',
      border: 'color-mix(in srgb, var(--gold) 50%, var(--stroke))',
      text: 'var(--gold)',
    };
  }
  return {
    bg: 'var(--tint)',
    border: 'color-mix(in srgb, var(--jade) 45%, var(--stroke))',
    text: 'var(--jade)',
  };
}

export function gradeBadgeStyle(grade: AuctionGradeKey): {
  bg: string;
  border: string;
  text: string;
} {
  if (grade === 'dragon') {
    return {
      bg: 'color-mix(in srgb, var(--up) 14%, transparent)',
      border: 'color-mix(in srgb, var(--up) 50%, var(--stroke))',
      text: 'var(--up)',
    };
  }
  if (grade === 'watch') {
    return {
      bg: 'color-mix(in srgb, var(--gold) 15%, transparent)',
      border: 'color-mix(in srgb, var(--gold) 45%, var(--stroke))',
      text: 'var(--gold)',
    };
  }
  return {
    bg: 'var(--lift)',
    border: 'var(--stroke)',
    text: 'var(--text-muted)',
  };
}

export function intradayActionStyle(action: IntradayActionLabel | null): {
  bg: string;
  border: string;
  text: string;
} {
  if (action === '追龙') {
    return {
      bg: 'var(--tint)',
      border: 'var(--jade)',
      text: 'var(--jade)',
    };
  }
  if (action === '弃龙') {
    return {
      bg: 'color-mix(in srgb, var(--down) 14%, transparent)',
      border: 'color-mix(in srgb, var(--down) 45%, var(--stroke))',
      text: 'var(--down)',
    };
  }
  if (action === '不追') {
    return {
      bg: 'color-mix(in srgb, var(--up) 12%, transparent)',
      border: 'color-mix(in srgb, var(--up) 40%, var(--stroke))',
      text: 'var(--up)',
    };
  }
  return {
    bg: 'var(--lift)',
    border: 'var(--stroke)',
    text: 'var(--text-secondary)',
  };
}

export function breadthRegimeStyle(regime: MarketBreadthRegime): {
  bg: string;
  border: string;
  text: string;
  label: string;
} {
  if (regime === 'RISK_ON') {
    return {
      bg: 'var(--tint)',
      border: 'var(--jade)',
      text: 'var(--jade)',
      label: 'RISK_ON 100%',
    };
  }
  if (regime === 'RISK_OFF') {
    return {
      bg: 'color-mix(in srgb, var(--down) 14%, transparent)',
      border: 'color-mix(in srgb, var(--down) 50%, var(--stroke))',
      text: 'var(--down)',
      label: 'RISK_OFF 30%',
    };
  }
  return {
    bg: 'color-mix(in srgb, var(--gold) 15%, transparent)',
    border: 'color-mix(in srgb, var(--gold) 50%, var(--stroke))',
    text: 'var(--gold)',
    label: 'CAUTION 50%',
  };
}

export function chanlunVerdictStyle(verdict: ChanlunGraftTag['graftVerdict']): {
  bg: string;
  border: string;
  text: string;
} {
  if (verdict === 'ACTIONABLE') {
    return {
      bg: 'var(--tint)',
      border: 'color-mix(in srgb, var(--jade) 55%, var(--stroke))',
      text: 'var(--jade)',
    };
  }
  if (verdict === 'DEFENSE') {
    return {
      bg: 'color-mix(in srgb, var(--down) 14%, transparent)',
      border: 'color-mix(in srgb, var(--down) 45%, var(--stroke))',
      text: 'var(--down)',
    };
  }
  if (verdict === 'WATCH') {
    return {
      bg: 'color-mix(in srgb, var(--gold) 14%, transparent)',
      border: 'color-mix(in srgb, var(--gold) 45%, var(--stroke))',
      text: 'var(--gold)',
    };
  }
  return {
    bg: 'var(--lift)',
    border: 'var(--stroke)',
    text: 'var(--text-muted)',
  };
}

export function newsLevelStyle(level: NewsRatingLevel): {
  bg: string;
  border: string;
  text: string;
} {
  if (level === 's') {
    return {
      bg: 'color-mix(in srgb, var(--up) 18%, transparent)',
      border: 'var(--up)',
      text: 'var(--up)',
    };
  }
  if (level === 'a') {
    return {
      bg: 'color-mix(in srgb, var(--gold) 18%, transparent)',
      border: 'var(--gold)',
      text: 'var(--gold)',
    };
  }
  if (level === 'b') {
    return {
      bg: 'var(--tint)',
      border: 'color-mix(in srgb, var(--jade) 50%, var(--stroke))',
      text: 'var(--jade)',
    };
  }
  if (level === 'n') {
    return {
      bg: 'color-mix(in srgb, var(--down) 16%, transparent)',
      border: 'var(--down)',
      text: 'var(--down)',
    };
  }
  return {
    bg: 'var(--lift)',
    border: 'var(--stroke)',
    text: 'var(--text-muted)',
  };
}

export function toDragonHeadPoolCandidate(input: {
  code: string;
  name: string;
  market: Market;
  price: number;
  pct: number | null;
  industry?: string;
  stageTag: string;
  extraTags?: string[];
  score?: number;
  lbc?: number;
  chanlunGraft?: ChanlunGraftTag | null;
}): DragonHeadCandidate {
  const signalTags = Array.from(
    new Set([input.stageTag, ...(input.extraTags ?? [])].filter(Boolean)),
  );
  return {
    stockCode: input.code,
    stockName: input.name,
    market: input.market,
    sector: input.industry && input.industry !== '—' ? input.industry : null,
    latestPrice: input.price > 0 ? input.price : 0,
    latestChangePct: input.pct,
    boardChangePct: null,
    ...(input.lbc && input.lbc > 0 ? { limitUpCount: input.lbc } : {}),
    signalTags,
    isNewThemeLeader: false,
    isOldCoreLeader: false,
    isTopBoard: (input.lbc ?? 0) >= 2,
    canAddToPool: true,
    reviewFlags: ['来自龙头博弈原生 V2，建议结合奇门排盘复核'],
    strength: {
      score: input.score ?? 0,
      formulaVersion: 'dragon-head-v2',
      factorBreakdown: [],
      missingFactors: [],
      confidence: 1,
      sourceStatus: [],
    },
    ...(input.chanlunGraft ? { chanlunGraft: input.chanlunGraft } : {}),
  };
}
