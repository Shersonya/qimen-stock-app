/** @jest-environment node */

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

describe('dragon-lab V1 hardened bundle', () => {
  const htmlPath = join(process.cwd(), 'public', 'dragon-lab', 'index.html');

  it('passes full hardening, syntax, proxyProbe, and LT_CORE.audit() verification', async () => {
    expect(existsSync(htmlPath)).toBe(true);

    const html = readFileSync(htmlPath, 'utf8');
    const { verifyDragonLabHtml } = await import('@/scripts/build-dragon-lab-v1.mjs');
    const report = await verifyDragonLabHtml(html);

    expect(report.errors).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.bytes).toBeGreaterThan(700_000);
    expect(report.scriptCount).toBeGreaterThanOrEqual(8);
    expect(report.auditResult).toEqual(
      expect.objectContaining({
        ok: true,
        hashDrift: false,
        policyHash: '91a9498c',
      }),
    );

    // Explicit security & web-readiness assertions
    expect(html).not.toMatch(/@scope/i);
    expect(html).not.toContain('2026-10-05');
    expect(html).not.toContain('2026-09-30');
    expect(html).not.toMatch(/http:\/\/www\.treeid\//i);
    expect(html).toContain('id="qm-bridge-bar"');
    expect(html).toContain('id="qm-review-tip"');
    expect(html).toContain('定格收盘');
    expect(html).toContain('阶段 A 预告');
    expect(html).toContain('localproxy');
  });

  it('rolls #rt-js DAYS cleanly to today while preserving all 10 tracks', () => {
    const html = readFileSync(htmlPath, 'utf8');
    const pmMatch = html.match(
      /<script id="pm-data" type="application\/json">\/\*PM_DATA_START\*\/([\s\S]*?)\/\*PM_DATA_END\*\/<\/script>/,
    );
    const rtMatch = html.match(/<script id="rt-js">([\s\S]*?)<\/script>/);

    expect(pmMatch).not.toBeNull();
    expect(rtMatch).not.toBeNull();

    const rtBody = rtMatch![1];
    const daysSnippet = rtBody.slice(
      rtBody.indexOf('function $(id)'),
      rtBody.indexOf('var CUR_DATE='),
    );
    const ctx = vm.createContext({
      Date,
      Object,
      Array,
      String,
      parseInt,
      JSON,
      console,
      document: {
        getElementById: () => ({ textContent: pmMatch![0] }),
      },
    });

    vm.runInContext(
      `${daysSnippet}\nthis.__DAYS = DAYS; this.__DATES = DATES; this.__ALLNEWS = ALLNEWS;`,
      ctx,
    );

    const days = ctx.__DAYS as Array<{
      date: string;
      basis: string;
      dirs: unknown[];
      news: unknown[];
    }>;
    const dates = ctx.__DATES as Array<{ date: string; snap: boolean }>;
    const allNews = ctx.__ALLNEWS as unknown[];

    expect(days.length).toBeGreaterThanOrEqual(1);
    expect(days[0]!.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(days[0]!.basis).toBe('实时数据加载中');
    expect(days[0]!.dirs).toHaveLength(10);
    expect(days[0]!.news).toHaveLength(0);
    expect(dates[0]!.date).toBe(days[0]!.date);
    expect(allNews).toHaveLength(0);
  });

  it('rewrites @scope CSS cleanly across :scope, *, @media, @keyframes, comments, and pseudo-elements', async () => {
    const { rewriteScopedCss } = await import('@/scripts/build-dragon-lab-v1.mjs');
    const input = `
      @scope (#rating) {
        /* comment with { braces } and @scope */
        * { box-sizing: border-box; }
        :scope { --tx: #fff; }
        .top, .btn:hover { color: red; }
        @media (max-width: 900px) {
          .top, .kpirow { grid-template-columns: 1fr; }
        }
        @keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.2; } }
        ::-webkit-scrollbar { width: 8px; }
      }
    `;

    const output = rewriteScopedCss(input);

    expect(output).not.toMatch(/@scope/i);
    expect(output).toContain(':where(#rating, #rating *){ box-sizing: border-box; }');
    expect(output).toContain('#rating{ --tx: #fff; }');
    expect(output).toContain('#rating .top,#rating .btn:hover{ color: red; }');
    expect(output).toContain(
      '@media (max-width: 900px){',
    );
    expect(output).toContain('#rating .top,#rating .kpirow{ grid-template-columns: 1fr; }');
    expect(output).toContain('@keyframes pulse{ 0%, 100% { opacity: 1; } 50% { opacity: 0.2; } }');
    expect(output).not.toContain('#rating 0%');
    expect(output).toContain('#rating::-webkit-scrollbar, #rating ::-webkit-scrollbar{ width: 8px; }');
  });
});
