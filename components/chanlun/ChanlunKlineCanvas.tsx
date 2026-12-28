'use client';

import { useEffect, useMemo, useRef, useState } from 'react';

import type { AShareChanlunBacktestTrade } from '@/lib/chanlun/backtest';
import type {
  AShareChanlunSeriesAnalysis,
  AShareChanlunSignal,
} from '@/lib/chanlun/engine';

export type ChanlunLayerVisibility = {
  bis: boolean;
  zhongshus: boolean;
  ma: boolean;
  signals: boolean;
  stops: boolean;
};

type ChanlunKlineCanvasProps = {
  analysis: AShareChanlunSeriesAnalysis;
  layers: ChanlunLayerVisibility;
  visibleCount: number | 'all';
  trades?: readonly AShareChanlunBacktestTrade[];
  selectedTrade?: AShareChanlunBacktestTrade | null;
  activeStopPx?: number | null;
  activeDefensePx?: number | null;
  height?: number;
};

function shortSignalBadge(sig: AShareChanlunSignal): string {
  switch (sig.kind) {
    case '1':
      return '1买';
    case '1p':
      return '1p';
    case '2':
      return '2买';
    case '2s':
      return '类2';
    case '3a':
      return '3a';
    case '3b':
      return '3b';
    case 'first_yin_pullback':
      return '首阴';
    case 'zg_breakout':
      return 'ZG';
    case 'donchian_20d':
      return '20D';
    case 'sell_1':
    case 'sell_1p':
      return '1卖';
    case 'sell_2':
    case 'sell_2s':
      return '2卖';
    case 'sell_3a':
    case 'sell_3b':
      return '3卖';
    default:
      return sig.label;
  }
}

export function ChanlunKlineCanvas({
  analysis,
  layers,
  visibleCount,
  trades = [],
  selectedTrade = null,
  activeStopPx = null,
  activeDefensePx = null,
  height = 410,
}: ChanlunKlineCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [width, setWidth] = useState(760);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const totalBars = analysis.bars.length;

  const { startIdx, endIdx } = useMemo(() => {
    if (totalBars === 0) return { startIdx: 0, endIdx: 0 };
    if (visibleCount === 'all') {
      return { startIdx: 0, endIdx: totalBars - 1 };
    }
    const span = Math.max(30, Math.min(totalBars, visibleCount));
    if (selectedTrade) {
      const center = Math.floor((selectedTrade.entryIdx + selectedTrade.exitIdx) / 2);
      const half = Math.floor(span / 2);
      let s = Math.max(0, center - half);
      let e = s + span - 1;
      if (e >= totalBars) {
        e = totalBars - 1;
        s = Math.max(0, e - span + 1);
      }
      return { startIdx: s, endIdx: e };
    }
    return {
      startIdx: Math.max(0, totalBars - span),
      endIdx: totalBars - 1,
    };
  }, [selectedTrade, totalBars, visibleCount]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateSize = () => {
      const nextW = Math.floor(el.getBoundingClientRect().width);
      if (nextW > 120) {
        setWidth(nextW);
      }
    };

    updateSize();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(updateSize);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, []);

  const signalsByPivot = useMemo(() => {
    const map = new Map<number, AShareChanlunSignal[]>();
    for (const sig of analysis.signals) {
      const bucket = map.get(sig.pivotIdx) ?? [];
      bucket.push(sig);
      map.set(sig.pivotIdx, bucket);
    }
    return map;
  }, [analysis.signals]);

  const zombieExitTrades = useMemo(
    () => trades.filter((tr) => !tr.isOpen && tr.exitTag === 'ZOMBIE_DRY'),
    [trades],
  );

  const zombieExitByIdx = useMemo(() => {
    const map = new Map<number, AShareChanlunBacktestTrade>();
    for (const tr of zombieExitTrades) {
      map.set(tr.exitIdx, tr);
    }
    return map;
  }, [zombieExitTrades]);

  const stopLinePx = activeStopPx ?? analysis.latestGraft.pivotStopPx;
  const defenseLinePx = activeDefensePx ?? analysis.latestGraft.trendDefensePx;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || totalBars === 0 || width <= 0) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const chartHeight = width < 480 ? Math.min(height, 310) : height;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(chartHeight * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${chartHeight}px`;

    ctx.save();
    ctx.scale(dpr, dpr);

    // Resolve live CSS theme tokens
    const rootStyle = window.getComputedStyle(document.documentElement);
    const cssVar = (name: string, fallback: string) =>
      rootStyle.getPropertyValue(name).trim() || fallback;

    const bgPaper = cssVar('--paper', '#111e24');
    const bgLift = cssVar('--lift', '#17272e');
    const strokeCol = cssVar('--stroke', '#25373f');
    const textMuted = cssVar('--text-muted', '#8ba3aa');
    const textPrimary = cssVar('--text-primary', '#e9f0ee');
    const upCol = cssVar('--up', '#ff837d');
    const downCol = cssVar('--down', '#5ec9a1');
    const goldCol = cssVar('--gold', '#e5be7c');
    const jadeCol = cssVar('--jade', '#77d3bd');

    const padLeft = 10;
    const padRight = width < 480 ? 52 : 66;
    const padTop = 36;
    const padBottom = 26;
    const plotW = Math.max(80, width - padLeft - padRight);
    const totalPlotH = Math.max(120, chartHeight - padTop - padBottom);
    const priceH = Math.floor(totalPlotH * 0.8);
    const volTop = padTop + priceH + 8;
    const volH = Math.max(24, totalPlotH - priceH - 8);

    // Background
    ctx.fillStyle = bgPaper;
    ctx.fillRect(0, 0, width, chartHeight);

    const visibleBars = analysis.bars.slice(startIdx, endIdx + 1);
    const count = visibleBars.length;
    if (count === 0) {
      ctx.restore();
      return;
    }

    let minPx = Infinity;
    let maxPx = -Infinity;
    let maxVol = 0;

    for (const b of visibleBars) {
      if (b.low < minPx) minPx = b.low;
      if (b.high > maxPx) maxPx = b.high;
      if (layers.ma && b.ma20 != null) {
        if (b.ma20 < minPx) minPx = b.ma20;
        if (b.ma20 > maxPx) maxPx = b.ma20;
      }
      if (layers.ma && b.ma50 != null) {
        if (b.ma50 < minPx) minPx = b.ma50;
        if (b.ma50 > maxPx) maxPx = b.ma50;
      }
      if (b.volume > maxVol) maxVol = b.volume;
    }

    if (layers.stops) {
      if (stopLinePx && stopLinePx > minPx * 0.72 && stopLinePx < maxPx * 1.15) {
        minPx = Math.min(minPx, stopLinePx);
      }
      if (defenseLinePx && defenseLinePx > minPx * 0.72 && defenseLinePx < maxPx * 1.15) {
        minPx = Math.min(minPx, defenseLinePx);
      }
    }

    if (!Number.isFinite(minPx) || !Number.isFinite(maxPx) || maxPx <= minPx) {
      minPx = 0;
      maxPx = 100;
    }
    const pxMargin = (maxPx - minPx) * 0.08;
    minPx = Math.max(0.01, minPx - pxMargin);
    maxPx += pxMargin;

    const stepX = plotW / Math.max(1, count);
    const xOf = (globalIdx: number) => padLeft + (globalIdx - startIdx + 0.5) * stepX;
    const yOf = (price: number) =>
      padTop + ((maxPx - price) / (maxPx - minPx)) * priceH;

    // 1. Horizontal price grid + right Y-axis labels
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = 1;
    ctx.font = '10px "SF Mono", Menlo, Consolas, monospace';
    ctx.fillStyle = textMuted;
    ctx.textAlign = 'left';
    const gridRows = 5;
    for (let g = 0; g <= gridRows; g += 1) {
      const ratio = g / gridRows;
      const y = Math.round(padTop + ratio * priceH) + 0.5;
      const priceVal = maxPx - ratio * (maxPx - minPx);
      ctx.beginPath();
      ctx.setLineDash([2, 4]);
      ctx.moveTo(padLeft, y);
      ctx.lineTo(padLeft + plotW, y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillText(priceVal.toFixed(2), padLeft + plotW + 6, y + 3);
    }

    // Divider above volume
    ctx.strokeStyle = strokeCol;
    ctx.beginPath();
    ctx.moveTo(padLeft, volTop - 4);
    ctx.lineTo(padLeft + plotW, volTop - 4);
    ctx.stroke();

    // 2. Highlight selected trade window if active
    if (
      selectedTrade &&
      selectedTrade.exitIdx >= startIdx &&
      selectedTrade.entryIdx <= endIdx
    ) {
      const tx1 = xOf(Math.max(startIdx, selectedTrade.entryIdx)) - stepX * 0.4;
      const tx2 = xOf(Math.min(endIdx, selectedTrade.exitIdx)) + stepX * 0.4;
      ctx.fillStyle =
        selectedTrade.returnPct >= 0
          ? 'rgba(119, 211, 189, 0.09)'
          : 'rgba(255, 131, 125, 0.09)';
      ctx.fillRect(tx1, padTop, Math.max(4, tx2 - tx1), priceH);
    }

    // 3. Bi-Zhongshu shaded boxes (ZG/ZD)
    if (layers.zhongshus) {
      for (const zs of analysis.zhongshus) {
        if (zs.endIdx < startIdx || zs.startIdx > endIdx) continue;
        const x1 = xOf(Math.max(startIdx, zs.startIdx));
        const x2 = xOf(Math.min(endIdx, zs.endIdx));
        const yZg = yOf(zs.zg);
        const yZd = yOf(zs.zd);
        const boxH = Math.max(2, yZd - yZg);

        ctx.fillStyle = 'rgba(119, 211, 189, 0.11)';
        ctx.fillRect(x1, yZg, Math.max(4, x2 - x1), boxH);

        ctx.strokeStyle = jadeCol;
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 3]);
        ctx.strokeRect(x1, yZg, Math.max(4, x2 - x1), boxH);
        ctx.setLineDash([]);

        if (x2 - x1 >= 34) {
          ctx.fillStyle = jadeCol;
          ctx.font = '9px "SF Mono", Menlo, Consolas, monospace';
          ctx.fillText(`ZG ${zs.zg.toFixed(2)}`, x1 + 3, Math.max(padTop + 9, yZg - 3));
        }
      }
    }

    // 4. Volume histogram
    if (maxVol > 0) {
      const barW = Math.max(1, Math.min(8, stepX * 0.65));
      for (const b of visibleBars) {
        const cx = xOf(b.idx);
        const vh = Math.max(1, (b.volume / maxVol) * (volH - 4));
        ctx.fillStyle =
          b.close >= b.open
            ? 'rgba(255, 131, 125, 0.35)'
            : 'rgba(94, 201, 161, 0.32)';
        ctx.fillRect(cx - barW / 2, volTop + volH - vh, barW, vh);
      }
    }

    // 5. Candlesticks + Limit-up/Limit-down subtle markers
    const candleW = Math.max(1.5, Math.min(9, stepX * 0.66));
    for (const b of visibleBars) {
      const cx = xOf(b.idx);
      const yO = yOf(b.open);
      const yC = yOf(b.close);
      const yH = yOf(b.high);
      const yL = yOf(b.low);
      const isUp = b.close >= b.open;
      const col = isUp ? upCol : downCol;

      // Wick
      ctx.strokeStyle = col;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx, yH);
      ctx.lineTo(cx, yL);
      ctx.stroke();

      // Body
      const bodyTop = Math.min(yO, yC);
      const bodyH = Math.max(1.2, Math.abs(yC - yO));
      ctx.fillStyle = col;
      ctx.fillRect(cx - candleW / 2, bodyTop, candleW, bodyH);

      // Subtle limit-up / limit-down diamond badge
      if (b.isLimitUp) {
        ctx.fillStyle = upCol;
        ctx.beginPath();
        ctx.moveTo(cx, Math.max(padTop + 2, yH - 7));
        ctx.lineTo(cx + 2.8, Math.max(padTop + 5, yH - 4));
        ctx.lineTo(cx, Math.max(padTop + 8, yH - 1));
        ctx.lineTo(cx - 2.8, Math.max(padTop + 5, yH - 4));
        ctx.closePath();
        ctx.fill();
      } else if (b.isLimitDown) {
        ctx.fillStyle = downCol;
        ctx.beginPath();
        ctx.moveTo(cx, Math.min(padTop + priceH - 2, yL + 7));
        ctx.lineTo(cx + 2.8, Math.min(padTop + priceH - 5, yL + 4));
        ctx.lineTo(cx, Math.min(padTop + priceH - 8, yL + 1));
        ctx.lineTo(cx - 2.8, Math.min(padTop + priceH - 5, yL + 4));
        ctx.closePath();
        ctx.fill();
      }
    }

    // 6. MA20 & MA50 curves
    if (layers.ma) {
      const drawMa = (key: 'ma20' | 'ma50', color: string) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        let started = false;
        for (const b of visibleBars) {
          const val = b[key];
          if (val == null) continue;
          const x = xOf(b.idx);
          const y = yOf(val);
          if (!started) {
            ctx.moveTo(x, y);
            started = true;
          } else {
            ctx.lineTo(x, y);
          }
        }
        ctx.stroke();
      };
      drawMa('ma20', '#f59e0b');
      drawMa('ma50', '#60a5fa');
    }

    // 7. Strict Old-Bi polylines (老笔)
    if (layers.bis) {
      const allStrokes = analysis.formingStroke
        ? [...analysis.strokes, analysis.formingStroke]
        : analysis.strokes;
      for (const st of allStrokes) {
        if (st.x2 < startIdx || st.x1 > endIdx) continue;
        const x1 = xOf(st.x1);
        const y1 = yOf(st.y1);
        const x2 = xOf(st.x2);
        const y2 = yOf(st.y2);

        ctx.strokeStyle = st.isSure ? goldCol : jadeCol;
        ctx.lineWidth = st.isSure ? 1.8 : 1.3;
        if (!st.isSure) ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        ctx.setLineDash([]);

        if (st.x2 >= startIdx && st.x2 <= endIdx) {
          ctx.fillStyle = st.isSure ? goldCol : jadeCol;
          ctx.beginPath();
          ctx.arc(x2, y2, 2.3, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // 8. Active Stop & Defense Lines (笔底实损红虚线 & 趋势防守金虚线)
    if (layers.stops) {
      const drawLevelLine = (
        price: number | null | undefined,
        color: string,
        label: string,
      ) => {
        if (!price || price < minPx || price > maxPx) return;
        const y = Math.round(yOf(price)) + 0.5;
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.25;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(padLeft, y);
        ctx.lineTo(padLeft + plotW, y);
        ctx.stroke();
        ctx.setLineDash([]);

        // Right-axis pill tag
        const tagW = padRight - 4;
        ctx.fillStyle = color;
        ctx.fillRect(padLeft + plotW + 2, y - 8, tagW, 15);
        ctx.fillStyle = '#0a1115';
        ctx.font = 'bold 9px "SF Mono", Menlo, Consolas, monospace';
        ctx.fillText(price.toFixed(2), padLeft + plotW + 5, y + 3);

        // Left-side subtle label
        ctx.fillStyle = bgLift;
        ctx.fillRect(padLeft + 4, y - 14, 78, 13);
        ctx.fillStyle = color;
        ctx.font = '9px sans-serif';
        ctx.fillText(`${label} ${price.toFixed(2)}`, padLeft + 7, y - 4);
      };

      drawLevelLine(stopLinePx, upCol, '笔底实损');
      drawLevelLine(defenseLinePx, goldCol, '趋势防守');
    }

    // 9. Chanlun Buy/Sell & Tactical Signal Markers
    if (layers.signals) {
      ctx.font = 'bold 9px sans-serif';
      const usedPillRects: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];

      for (const sig of analysis.signals) {
        if (sig.pivotIdx < startIdx || sig.pivotIdx > endIdx) continue;
        const bar = analysis.bars[sig.pivotIdx];
        if (!bar) continue;

        const text = shortSignalBadge(sig);
        const textW = Math.max(22, ctx.measureText(text).width + 8);
        const pillH = 14;
        const cx = xOf(sig.pivotIdx);
        let py =
          sig.side === 'buy'
            ? Math.min(padTop + priceH - pillH - 2, yOf(bar.low) + 8)
            : Math.max(padTop + 2, yOf(bar.high) - pillH - 8);
        const px = Math.max(padLeft + 2, Math.min(padLeft + plotW - textW - 2, cx - textW / 2));

        // Stagger if overlapping a previous pill
        for (let tries = 0; tries < 3; tries += 1) {
          const overlaps = usedPillRects.some(
            (r) =>
              px < r.x2 + 2 &&
              px + textW > r.x1 - 2 &&
              py < r.y2 + 1 &&
              py + pillH > r.y1 - 1,
          );
          if (!overlaps) break;
          py += sig.side === 'buy' ? pillH + 2 : -(pillH + 2);
          py = Math.max(padTop + 2, Math.min(padTop + priceH - pillH - 2, py));
        }

        usedPillRects.push({ x1: px, y1: py, x2: px + textW, y2: py + pillH });

        const isTactical =
          sig.kind === 'first_yin_pullback' ||
          sig.kind === 'zg_breakout' ||
          sig.kind === 'donchian_20d';

        ctx.fillStyle =
          sig.side === 'sell'
            ? 'rgba(255, 131, 125, 0.88)'
            : isTactical
              ? 'rgba(229, 190, 124, 0.92)'
              : 'rgba(119, 211, 189, 0.92)';
        ctx.beginPath();
        ctx.roundRect(px, py, textW, pillH, 3);
        ctx.fill();

        ctx.fillStyle = '#0a1115';
        ctx.textAlign = 'center';
        ctx.fillText(text, px + textW / 2, py + 10.5);
      }

      // 9b. V3 Volume-Dry Zombie Time-Stop exit markers
      for (const ztr of zombieExitTrades) {
        if (ztr.exitIdx < startIdx || ztr.exitIdx > endIdx) continue;
        const bar = analysis.bars[ztr.exitIdx];
        if (!bar) continue;

        const text = '僵尸止损';
        const textW = Math.max(42, ctx.measureText(text).width + 8);
        const pillH = 14;
        const cx = xOf(ztr.exitIdx);
        let py = Math.max(padTop + 2, yOf(bar.high) - pillH - 10);
        const px = Math.max(padLeft + 2, Math.min(padLeft + plotW - textW - 2, cx - textW / 2));

        for (let tries = 0; tries < 4; tries += 1) {
          const overlaps = usedPillRects.some(
            (r) =>
              px < r.x2 + 2 &&
              px + textW > r.x1 - 2 &&
              py < r.y2 + 1 &&
              py + pillH > r.y1 - 1,
          );
          if (!overlaps) break;
          py -= pillH + 2;
          py = Math.max(padTop + 2, py);
        }

        usedPillRects.push({ x1: px, y1: py, x2: px + textW, y2: py + pillH });

        ctx.fillStyle = 'rgba(245, 158, 11, 0.94)';
        ctx.beginPath();
        ctx.roundRect(px, py, textW, pillH, 3);
        ctx.fill();

        ctx.fillStyle = '#0a1115';
        ctx.textAlign = 'center';
        ctx.fillText(text, px + textW / 2, py + 10.5);
      }
      ctx.textAlign = 'left';
    }

    // 10. Selected trade entry/exit arrows
    if (selectedTrade) {
      const drawTradeFlag = (idx: number, price: number, text: string, color: string) => {
        if (idx < startIdx || idx > endIdx) return;
        const cx = xOf(idx);
        const cy = yOf(price);
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(cx, cy, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#0a1115';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.fillStyle = color;
        ctx.font = 'bold 10px sans-serif';
        ctx.fillText(text, Math.min(padLeft + plotW - 48, cx + 6), Math.max(padTop + 12, cy - 6));
      };
      drawTradeFlag(selectedTrade.entryIdx, selectedTrade.entryPx, '买点', jadeCol);
      if (!selectedTrade.isOpen) {
        const isZombie = selectedTrade.exitTag === 'ZOMBIE_DRY';
        drawTradeFlag(
          selectedTrade.exitIdx,
          selectedTrade.exitPx,
          isZombie ? '僵尸止损' : '卖点',
          isZombie ? '#f59e0b' : upCol,
        );
      }
    }

    // 11. X-axis date ticks
    ctx.fillStyle = textMuted;
    ctx.font = '10px "SF Mono", Menlo, Consolas, monospace';
    const tickCount = width < 480 ? 4 : 6;
    for (let k = 0; k < tickCount; k += 1) {
      const localI = Math.min(
        count - 1,
        Math.floor((k / Math.max(1, tickCount - 1)) * (count - 1)),
      );
      const b = visibleBars[localI]!;
      const x = xOf(b.idx);
      const label = b.tradeDate.slice(2);
      ctx.fillText(label, Math.max(padLeft, Math.min(padLeft + plotW - 44, x - 20)), chartHeight - 8);
    }

    // 12. Interactive crosshair
    if (hoverIdx !== null && hoverIdx >= startIdx && hoverIdx <= endIdx) {
      const hb = analysis.bars[hoverIdx];
      if (hb) {
        const cx = xOf(hoverIdx);
        const cy = yOf(hb.close);
        ctx.strokeStyle = 'rgba(233, 240, 238, 0.35)';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(cx, padTop);
        ctx.lineTo(cx, padTop + totalPlotH);
        ctx.moveTo(padLeft, cy);
        ctx.lineTo(padLeft + plotW, cy);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = textPrimary;
        ctx.beginPath();
        ctx.arc(cx, cy, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();
  }, [
    analysis,
    defenseLinePx,
    endIdx,
    height,
    hoverIdx,
    layers,
    selectedTrade,
    startIdx,
    stopLinePx,
    totalBars,
    width,
    zombieExitTrades,
  ]);

  const activeBarIdx =
    hoverIdx !== null && hoverIdx >= startIdx && hoverIdx <= endIdx
      ? hoverIdx
      : endIdx;
  const hudBar = analysis.bars[activeBarIdx] ?? null;
  const hudSignals = hudBar ? (signalsByPivot.get(hudBar.idx) ?? []) : [];
  const hudZombieExit = hudBar ? (zombieExitByIdx.get(hudBar.idx) ?? null) : null;

  function handlePointerMove(clientX: number) {
    const canvas = canvasRef.current;
    if (!canvas || totalBars === 0) return;
    const rect = canvas.getBoundingClientRect();
    const padLeft = 10;
    const padRight = width < 480 ? 52 : 66;
    const plotW = Math.max(80, rect.width - padLeft - padRight);
    const relX = clientX - rect.left - padLeft;
    const count = endIdx - startIdx + 1;
    if (relX < 0 || relX > plotW || count <= 0) {
      setHoverIdx(null);
      return;
    }
    const localIdx = Math.max(
      0,
      Math.min(count - 1, Math.floor((relX / plotW) * count)),
    );
    setHoverIdx(startIdx + localIdx);
  }

  return (
    <div
      className="relative w-full min-w-0 overflow-hidden rounded-xl border"
      data-testid="chanlun-kline-canvas-wrap"
      ref={containerRef}
      style={{ background: 'var(--paper)', borderColor: 'var(--stroke)' }}
    >
      {/* Top Crosshair HUD Bar */}
      {hudBar ? (
        <div
          className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-3 py-1.5 text-[11px]"
          data-testid="chanlun-canvas-hud"
          style={{
            background: 'var(--lift)',
            borderColor: 'var(--stroke)',
            fontFamily: 'var(--number)',
            color: 'var(--text-secondary)',
          }}
        >
          <strong style={{ color: 'var(--text-primary)' }}>{hudBar.tradeDate}</strong>
          <span>开 {hudBar.open.toFixed(2)}</span>
          <span>高 {hudBar.high.toFixed(2)}</span>
          <span>低 {hudBar.low.toFixed(2)}</span>
          <span
            style={{
              color: hudBar.pctChg >= 0 ? 'var(--up)' : 'var(--down)',
              fontWeight: 600,
            }}
          >
            收 {hudBar.close.toFixed(2)} ({hudBar.pctChg >= 0 ? '+' : ''}
            {hudBar.pctChg.toFixed(2)}%)
          </span>
          {hudBar.ma20 != null ? (
            <span style={{ color: '#f59e0b' }}>MA20 {hudBar.ma20.toFixed(2)}</span>
          ) : null}
          {hudBar.ma50 != null ? (
            <span style={{ color: '#60a5fa' }}>MA50 {hudBar.ma50.toFixed(2)}</span>
          ) : null}
          {hudBar.isLimitUp ? (
            <span
              className="rounded px-1.5 py-0.5 text-[10px] font-semibold"
              style={{ background: 'color-mix(in srgb, var(--up) 16%, transparent)', color: 'var(--up)' }}
            >
              涨停
            </span>
          ) : null}
          {hudBar.isLimitDown ? (
            <span
              className="rounded px-1.5 py-0.5 text-[10px] font-semibold"
              style={{ background: 'color-mix(in srgb, var(--down) 16%, transparent)', color: 'var(--down)' }}
            >
              跌停
            </span>
          ) : null}
          {hudZombieExit ? (
            <span
              className="rounded px-1.5 py-0.5 text-[10px] font-semibold"
              style={{ background: 'rgba(245, 158, 11, 0.2)', color: '#f59e0b' }}
            >
              缩量僵尸止损
            </span>
          ) : null}
          {hudSignals.map((sig) => (
            <span
              className="rounded px-1.5 py-0.5 text-[10px] font-semibold"
              key={`${sig.idx}-${sig.kind}`}
              style={{
                background:
                  sig.side === 'buy'
                    ? 'var(--tint)'
                    : 'color-mix(in srgb, var(--up) 16%, transparent)',
                color: sig.side === 'buy' ? 'var(--jade)' : 'var(--up)',
              }}
            >
              {sig.label}
            </span>
          ))}
        </div>
      ) : null}

      <canvas
        aria-label={`${analysis.code} A股缠论K线结构图`}
        className="block w-full cursor-crosshair touch-pan-y"
        data-testid="chanlun-kline-canvas"
        onMouseLeave={() => setHoverIdx(null)}
        onMouseMove={(event) => handlePointerMove(event.clientX)}
        onTouchMove={(event) => {
          const touch = event.touches[0];
          if (touch) handlePointerMove(touch.clientX);
        }}
        ref={canvasRef}
      />
    </div>
  );
}
