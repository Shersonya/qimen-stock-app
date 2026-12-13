'use client';
import { Compass } from 'lucide-react';
import { useState } from 'react';
import type { QimenResult } from '@/lib/contracts/qimen';

export function MarketBoard({ board }: { board: QimenResult }) {
  const [picked, setPicked] = useState<number | null>(null);
  const meta = board.meta;
  const selected = board.palaces.find((p) => p.position === picked);
  return (
    <div className="gx-clock">
      <div className="gx-grid" aria-label="市场九宫盘">
        {board.palaces.map((p) =>
          p.position === 5 ? (
            <button
              type="button"
              className="gx-mid"
              key={5}
              aria-label="查看全盘"
              onClick={() => setPicked(null)}
            >
              <Compass size={29} strokeWidth={1.35} />
              <b>
                {board.yinYang}遁{board.ju}局
              </b>
            </button>
          ) : (
            <button
              type="button"
              key={p.position}
              aria-pressed={p.position === picked}
              onClick={() =>
                setPicked(p.position === picked ? null : p.position)
              }
            >
              <span>
                {p.name}
                {p.position}
                <em>{p.god}</em>
              </span>
              <b
                className={
                  ['生门', '开门', '休门'].includes(p.door) ? 'good' : ''
                }
              >
                {p.door}
              </b>
              <span>
                {p.star}
                <i>
                  {p.skyGan} · {p.groundGan}
                </i>
              </span>
            </button>
          ),
        )}
      </div>
      <div className="gx-context">
        <small>
          {selected
            ? '宫位详解'
            : '北京时间 · ' +
              (meta
                ? new Date(meta.analysisTime).toLocaleTimeString('zh-CN', {
                    hour: '2-digit',
                    minute: '2-digit',
                    hour12: false,
                    timeZone: 'Asia/Shanghai',
                  })
                : '')}
        </small>
        <h3>
          {selected
            ? selected.name + '宫 · ' + selected.wuxing
            : meta?.solarTerm + ' · ' + meta?.hourGanzhi + '时'}
        </h3>
        {selected ? (
          <>
            <p>
              {selected.god}　{selected.star}　{selected.door}
            </p>
            <dl>
              <dt>天盘干</dt>
              <dd>
                {selected.skyGan}
                {selected.skyExtraGan}
              </dd>
              <dt>地盘干</dt>
              <dd>
                {selected.groundGan}
                {selected.groundExtraGan}
              </dd>
              <dt>空亡</dt>
              <dd>{selected.emptyMarkers?.join('、') || '无'}</dd>
            </dl>
            <button type="button" onClick={() => setPicked(null)}>
              返回全盘 ↗
            </button>
          </>
        ) : (
          <>
            <p>
              {meta?.yearGanzhi}年　{meta?.monthGanzhi}月　{meta?.dayGanzhi}日
            </p>
            <dl>
              <dt>值符</dt>
              <dd>{board.valueStar}</dd>
              <dt>值使</dt>
              <dd>{board.valueDoor}</dd>
              <dt>旬首</dt>
              <dd>{meta?.xunHead}</dd>
              <dt>时空</dt>
              <dd>{meta?.shikong}</dd>
            </dl>
            <small>点选九宫查看详情</small>
          </>
        )}
      </div>
    </div>
  );
}
