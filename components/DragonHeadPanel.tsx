'use client';

import { useMemo } from 'react';

import { DragonHeadV2View } from '@/components/dragon-head-v2/DragonHeadV2View';
import type { DragonHeadCandidate } from '@/lib/contracts/dragon-head';
import type { StockPool } from '@/lib/contracts/strategy';

type DragonHeadPanelProps = {
  demoMode?: boolean;
  activePoolName?: string;
  poolStockCodes?: string[];
  onAddStock?: (item: DragonHeadCandidate) => void;
  onAddAllStocks?: (items: DragonHeadCandidate[]) => void;
  onPoolSynced?: (pool: StockPool) => void;
};

export function DragonHeadPanel({
  demoMode = false,
  activePoolName,
  poolStockCodes = [],
  onAddStock,
  onAddAllStocks,
  onPoolSynced,
}: DragonHeadPanelProps) {
  const poolCodeSet = useMemo(() => new Set(poolStockCodes), [poolStockCodes]);

  return (
    <article className="workbench-card" data-testid="dragon-head-panel">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="mystic-section-label">龙头博弈</p>
          <h3 className="mt-2 text-2xl font-semibold text-[var(--text-primary)]">
            龙头博弈原生融合版（盘前 / 盘后复盘）
          </h3>
          <p className="mt-3 max-w-3xl text-sm text-[var(--text-secondary)]">
            内置 Bv2 情绪温度、①飞龙潜渊 → ⑤飞龙在天五级漏斗、☆消息评级与 6 年纪律台账，服务端多源实时聚合 + 全站共享收盘定格，双主题手机自适应并一键打通奇门诊断、A股缠论与股票池自动同步。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="mystic-chip">
            {demoMode ? '演示数据' : '原生融合版'}
          </span>
          <span className="mystic-chip">
            {activePoolName ? `当前池 ${activePoolName}` : '首次加入将自动建池'}
          </span>
        </div>
      </div>

      <DragonHeadV2View
        onAddAllStocks={(items) => onAddAllStocks?.(items)}
        onAddStock={(item) => onAddStock?.(item)}
        onPoolSynced={onPoolSynced}
        poolCodeSet={poolCodeSet}
      />
    </article>
  );
}
