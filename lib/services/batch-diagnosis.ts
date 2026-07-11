import {
  MAX_BATCH_DIAGNOSIS_STOCKS,
  type BatchDiagnosisRequest,
  type BatchDiagnosisProgress,
  type ComparisonTableData,
  type PoolStockDiagnosis,
} from '@/lib/contracts/strategy';
import type { QimenPatternConfigOverride } from '@/lib/contracts/qimen';
import { getStockListingInfo } from '@/lib/services/stock-data';
import { generateQimenChart } from '@/lib/qimen/engine';
import { analyzeStockForMarketScreen } from '@/lib/qimen/analysis';
import { evaluateQimenAuspiciousPatterns } from '@/lib/qimen/auspicious-patterns';
import { buildQimenPatternAnalysis } from '@/lib/qimen/pattern-report';
import { buildDeepDiagnosisReport } from '@/lib/qimen/deep-diagnosis';
import { ERROR_CODES } from '@/lib/contracts/qimen';
import { AppError } from '@/lib/errors';

export const DIAGNOSIS_STALE_HOURS = 24;
export { MAX_BATCH_DIAGNOSIS_STOCKS } from '@/lib/contracts/strategy';

function toChinaDate(listingDate: string, listingTime: string) {
  return new Date(`${listingDate}T${listingTime}:00+08:00`);
}

function normalizeStockCodes(stockCodes: unknown) {
  if (!Array.isArray(stockCodes)) {
    throw new AppError(ERROR_CODES.API_ERROR, 400, 'stockCodes 必须是数组。');
  }

  return Array.from(
    new Set(
      stockCodes
        .filter((stockCode): stockCode is string => typeof stockCode === 'string')
        .map((stockCode) => stockCode.trim())
        .filter((stockCode) => /^\d{6}$/.test(stockCode)),
    ),
  );
}

async function diagnoseSingleStock(
  stockCode: string,
  patternConfigOverride?: QimenPatternConfigOverride,
): Promise<PoolStockDiagnosis> {
  const stock = await getStockListingInfo(stockCode);
  const analysisDatetime = toChinaDate(stock.listingDate, stock.listingTime);
  const qimen = generateQimenChart(analysisDatetime);
  const patternSnapshot = analyzeStockForMarketScreen({
    code: stock.code,
    name: stock.name,
    market: stock.market,
    listingDate: stock.listingDate,
    listingTime: stock.listingTime,
  }, analysisDatetime, qimen);
  const patternEvaluation = evaluateQimenAuspiciousPatterns(
    patternSnapshot.patternInput,
    patternConfigOverride,
  );
  const patternAnalysis = buildQimenPatternAnalysis(qimen, patternEvaluation);
  const deepDiagnosis = buildDeepDiagnosisReport(stock, qimen, {
    chartBasis: 'listing_time',
  });

  return {
    stockCode: stock.code,
    stockName: stock.name,
    diagnosisTime: new Date().toISOString(),
    rating: patternAnalysis.rating,
    totalScore: patternAnalysis.totalScore,
    riskLevel: deepDiagnosis.riskLevel,
    action: deepDiagnosis.action,
    actionLabel: deepDiagnosis.actionLabel,
    successProbability: deepDiagnosis.successProbability,
    confidenceBasis: 'heuristic_rule_score',
    actionBasis: 'structural_research_label',
    summary: deepDiagnosis.coreConclusion,
    chartBasis: 'listing_time',
    chartTime: analysisDatetime.toISOString(),
  };
}

export async function batchDiagnose(
  request: BatchDiagnosisRequest,
  onProgress?: (progress: BatchDiagnosisProgress) => void,
): Promise<PoolStockDiagnosis[]> {
  const stockCodes = normalizeStockCodes(request.stockCodes);
  if (stockCodes.length > MAX_BATCH_DIAGNOSIS_STOCKS) {
    throw new AppError(
      ERROR_CODES.API_ERROR,
      400,
      `单次最多诊断 ${MAX_BATCH_DIAGNOSIS_STOCKS} 只股票。`,
    );
  }
  const progress: BatchDiagnosisProgress = {
    total: stockCodes.length,
    completed: 0,
    failed: 0,
    results: [],
  };

  for (const stockCode of stockCodes) {
    progress.currentStock = stockCode;
    onProgress?.({ ...progress, results: [...progress.results] });

    try {
      const result = await diagnoseSingleStock(
        stockCode,
        request.patternConfigOverride,
      );

      progress.results.push(result);
    } catch (error) {
      progress.failed += 1;
      console.warn(`[BatchDiagnosis] Failed to diagnose ${stockCode}:`, error instanceof Error ? error.message : error);
    }

    progress.completed += 1;
    onProgress?.({ ...progress, results: [...progress.results] });
  }

  return [...progress.results];
}

export function isDiagnosisStale(
  diagnosisTime: string,
  now = new Date(),
  thresholdHours = DIAGNOSIS_STALE_HOURS,
) {
  const parsed = Date.parse(diagnosisTime);

  if (!Number.isFinite(parsed)) {
    return true;
  }

  return now.getTime() - parsed > thresholdHours * 60 * 60 * 1000;
}

export function generateComparisonTable(
  results: PoolStockDiagnosis[],
): ComparisonTableData {
  const items = [...results]
    .sort((left, right) => right.totalScore - left.totalScore)
    .map((result) => ({
      stockCode: result.stockCode,
      stockName: result.stockName,
      rating: result.rating,
      totalScore: result.totalScore,
      riskLevel: result.riskLevel,
      action: result.action,
      actionLabel: result.actionLabel,
      successProbability: result.successProbability,
      confidenceBasis: result.confidenceBasis ?? 'heuristic_rule_score',
      actionBasis: result.actionBasis ?? 'structural_research_label',
      summary: result.summary,
      diagnosisTime: result.diagnosisTime,
      stale: isDiagnosisStale(result.diagnosisTime),
    }));

  return {
    generatedAt: new Date().toISOString(),
    sortBy: 'totalScore',
    items,
  };
}
