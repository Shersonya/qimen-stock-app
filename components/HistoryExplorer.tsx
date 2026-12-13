'use client';
import { useState } from 'react';
import { ChartCandlestick } from 'lucide-react';
import { requestHistory, requestQimenAnalysis } from '@/lib/client-api';
import { isDemoMode } from '@/lib/demo-fixtures';
import type { StockHistoryPoint } from '@/lib/services/stock-history';
import type { QimenResult } from '@/lib/contracts/qimen';
import { MarketBoard } from './MarketBoard';

export function HistoryExplorer({ code }: { code: string }) {
  const [rows, setRows] = useState<StockHistoryPoint[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [index, select] = useState(0);
  const [error, setError] = useState('');
  const [board, setBoard] = useState<{ date: string; chart: QimenResult }>();
  const bar = rows[index];
  async function toggle() {
    if (open) {
      setOpen(false);
      return;
    }
    setOpen(true);
    if (rows.length) return;
    setBusy(true);
    setError('');
    try {
      if (isDemoMode()) {
        setError('演示模式未加载历史行情。');
        return;
      }
      const bars = await requestHistory(code);
      if (!bars.length) throw Error();
      setRows(bars);
      select(bars.length - 1);
    } catch {
      setError('日线暂时不可用，请稍后重试。');
    } finally {
      setBusy(false);
    }
  }
  async function inspect() {
    setBusy(true);
    setError('');
    try {
      const { qimen } = await requestQimenAnalysis({
        stockCode: code,
        analysisTime: bar.tradeDate + 'T09:30:00+08:00',
      });
      setBoard({ date: bar.tradeDate, chart: qimen });
    } catch {
      setError('该日排盘暂不可用。');
    } finally {
      setBusy(false);
    }
  }
  const max = Math.max(...rows.map((r) => r.high)),
    min = Math.min(...rows.map((r) => r.low));
  const y = (price: number) => 6 + (148 * (max - price)) / (max - min || 1);
  return (
    <div className="gx-history mt-4">
      <button
        className="mystic-button-secondary"
        type="button"
        aria-expanded={open}
        disabled={busy}
        onClick={toggle}
      >
        <ChartCandlestick size={16} />
        {open ? '收起日线' : '查看日线与历史时刻盘'}
      </button>
      {open ? (
        <article className="gx-panel mt-3">
          {busy ? <p role="status">正在加载…</p> : null}
          {error ? <p role="alert">{error}</p> : null}
          {bar ? (
            <>
              <div className="flex flex-wrap gap-3 text-sm">
                <b>{bar.tradeDate}</b>
                <span>开 {bar.open.toFixed(2)}</span>
                <span>高 {bar.high.toFixed(2)}</span>
                <span>低 {bar.low.toFixed(2)}</span>
                <span>收 {bar.close.toFixed(2)}</span>
              </div>
              <svg
                className="my-3 h-48 w-full cursor-crosshair"
                viewBox={'0 0 ' + rows.length * 8 + ' 160'}
                preserveAspectRatio="none"
                role="img"
                aria-label={code + ' 日线图'}
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  select(
                    Math.min(
                      rows.length - 1,
                      Math.max(
                        0,
                        Math.floor(
                          ((e.clientX - rect.left) * rows.length) / rect.width,
                        ),
                      ),
                    ),
                  );
                }}
              >
                <rect
                  x={index * 8}
                  width="8"
                  height="160"
                  fill="currentColor"
                  opacity=".16"
                />
                {rows.map((r, i) => (
                  <g
                    key={r.tradeDate}
                    color={r.close >= r.open ? '#e7706a' : '#32b594'}
                  >
                    <path
                      d={'M' + (i * 8 + 4) + ' ' + y(r.high) + 'V' + y(r.low)}
                      stroke="currentColor"
                    />
                    <rect
                      x={i * 8 + 1}
                      y={Math.min(y(r.open), y(r.close))}
                      width="6"
                      height={Math.max(1, Math.abs(y(r.open) - y(r.close)))}
                      fill="currentColor"
                    />
                  </g>
                ))}
              </svg>
              <input
                className="w-full"
                type="range"
                aria-label="选择交易日"
                aria-valuetext={bar.tradeDate}
                value={index}
                min={0}
                max={rows.length - 1}
                onChange={(e) => select(Number(e.target.value))}
              />
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <small>
                  {rows[0].tradeDate} 至 {rows.at(-1)?.tradeDate} ·
                  点击日线或拖动滑块选日期
                </small>
                <button
                  type="button"
                  disabled={busy}
                  className="mystic-button-secondary"
                  onClick={inspect}
                >
                  查看当日 09:30 盘
                </button>
              </div>
              {board?.date === bar.tradeDate ? (
                <div className="mx-auto mt-4 max-w-2xl">
                  <p>
                    {bar.tradeDate} 开盘时刻 · 仅供对照，下方上市命盘保持原样
                  </p>
                  <MarketBoard board={board.chart} />
                </div>
              ) : null}
            </>
          ) : null}
        </article>
      ) : null}
    </div>
  );
}
