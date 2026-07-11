import { rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import type { StockListingData } from '../lib/contracts/qimen';
import { generatePlumAnalysisFromOpenPrice } from '../lib/plum/engine';
import { analyzeStockForMarketScreen } from '../lib/qimen/analysis';
import { evaluateQimenAuspiciousPatterns } from '../lib/qimen/auspicious-patterns';
import { buildDeepDiagnosisReport } from '../lib/qimen/deep-diagnosis';
import { generateQimenChart } from '../lib/qimen/engine';
import { buildQimenPatternAnalysis } from '../lib/qimen/pattern-report';
import { buildMarketPatternSummary } from '../lib/qimen/pattern-report';

const OUTPUT_PATH = path.resolve(
  process.cwd(),
  'data/demo-qimen.generated.json',
);
const FIXTURE_GENERATED_AT = '2026-07-11T00:00:00.000Z';

const inputs: Array<{ stock: StockListingData; openPrice: string }> = [
  {
    stock: {
      code: '600519',
      name: '贵州茅台',
      market: 'SH',
      listingDate: '2001-08-27',
      listingTime: '09:30',
      timeSource: 'default',
    },
    openPrice: '1468.00',
  },
  {
    stock: {
      code: '000001',
      name: '平安银行',
      market: 'SZ',
      listingDate: '1991-04-03',
      listingTime: '09:30',
      timeSource: 'default',
    },
    openPrice: '10.00',
  },
];

async function main() {
  const fixtures = Object.fromEntries(
    inputs.map(({ stock, openPrice }) => {
      const analysisDatetime = new Date(
        `${stock.listingDate}T${stock.listingTime}:00+08:00`,
      );
      const qimen = generateQimenChart(analysisDatetime);
      const snapshot = analyzeStockForMarketScreen(
        stock,
        analysisDatetime,
        qimen,
      );
      const evaluation = evaluateQimenAuspiciousPatterns(snapshot.patternInput);
      const deepDiagnosis = buildDeepDiagnosisReport(stock, qimen, {
        chartBasis: 'listing_time',
      });

      deepDiagnosis.basis.generatedAt = FIXTURE_GENERATED_AT;

      return [
        stock.code,
        {
          response: {
            stock,
            qimen,
            plum: generatePlumAnalysisFromOpenPrice(openPrice),
            patternAnalysis: buildQimenPatternAnalysis(qimen, evaluation),
            deepDiagnosis,
          },
          marketScreenItem: {
            ...snapshot,
            stock: {
              ...snapshot.stock,
              sector: stock.code === '000001' ? '银行' : '白酒',
            },
            patternSummary: buildMarketPatternSummary(snapshot, evaluation),
          },
        },
      ];
    }),
  );
  const payload = { version: 1, fixtures };
  const temporaryPath = `${OUTPUT_PATH}.tmp-${process.pid}`;

  try {
    await writeFile(temporaryPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
    await rename(temporaryPath, OUTPUT_PATH);
  } finally {
    await rm(temporaryPath, { force: true });
  }

  console.log(`Generated ${Object.keys(fixtures).length} deterministic Qimen demo fixtures.`);
}

void main();
