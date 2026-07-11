import { NextRequest, NextResponse } from 'next/server';

import type {
  QimenApiRequest,
  QimenApiSuccessResponse,
  PlumResult,
} from '@/lib/contracts/qimen';
import { ERROR_CODES, getErrorMessage } from '@/lib/contracts/qimen';
import { generatePlumAnalysisFromOpenPrice } from '@/lib/plum/engine';
import { generateQimenChart } from '@/lib/qimen/engine';
import { evaluateQimenAuspiciousPatterns } from '@/lib/qimen/auspicious-patterns';
import { analyzeStockForMarketScreen } from '@/lib/qimen/analysis';
import { buildDeepDiagnosisReport } from '@/lib/qimen/deep-diagnosis';
import { buildQimenPatternAnalysis } from '@/lib/qimen/pattern-report';
import { getStockListingInfo } from '@/lib/services/stock-data';
import { getStockOpenPrice } from '@/lib/services/stock-quote';
import { AppError, toErrorResponse } from '@/lib/errors';
import { readGuardedJson } from '@/lib/utils/api-guard';

export const runtime = 'nodejs';

function toChinaDate(listingDate: string, listingTime: string): Date {
  return new Date(`${listingDate}T${listingTime}:00+08:00`);
}

const ISO_DATETIME_WITH_TIMEZONE =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|([+-])(\d{2}):(\d{2}))$/;

export function parseAnalysisTime(value: unknown): Date {
  const match = typeof value === 'string'
    ? value.match(ISO_DATETIME_WITH_TIMEZONE)
    : null;
  if (!match) {
    throw new AppError(
      ERROR_CODES.API_ERROR,
      400,
      '分析时间必须是带时区的 ISO 8601，例如 2026-07-11T09:30:00+08:00。',
    );
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6] ?? '0');
  const offsetHour = Number(match[10] ?? '0');
  const offsetMinute = Number(match[11] ?? '0');
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();

  if (
    year < 1000 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > daysInMonth ||
    hour > 23 ||
    minute > 59 ||
    second > 59 ||
    offsetHour > 14 ||
    offsetMinute > 59 ||
    (offsetHour === 14 && offsetMinute !== 0)
  ) {
    throw new AppError(ERROR_CODES.API_ERROR, 400, '分析时间格式无效。');
  }

  const parsed = new Date(match[0]);
  if (Number.isNaN(parsed.getTime())) {
    throw new AppError(ERROR_CODES.API_ERROR, 400, '分析时间格式无效。');
  }

  return parsed;
}

async function getPlumResult(
  stockCode: string,
  market: QimenApiSuccessResponse['stock']['market'],
): Promise<PlumResult> {
  let openPrice: string | null;

  try {
    openPrice = await getStockOpenPrice(stockCode, market);
  } catch {
    return {
      status: 'unavailable',
      code: ERROR_CODES.PLUM_DATA_SOURCE_ERROR,
      message: getErrorMessage(ERROR_CODES.PLUM_DATA_SOURCE_ERROR),
    };
  }

  if (!openPrice) {
    return {
      status: 'unavailable',
      code: ERROR_CODES.PLUM_PRICE_UNAVAILABLE,
      message: getErrorMessage(ERROR_CODES.PLUM_PRICE_UNAVAILABLE),
    };
  }

  return generatePlumAnalysisFromOpenPrice(openPrice);
}

export async function POST(request: NextRequest) {
  try {
    const payload = await readGuardedJson<QimenApiRequest>(request, {
      rateLimit: { scope: 'qimen', maxRequests: 30 },
    });

    const hasCustomAnalysisTime = payload.analysisTime !== undefined;
    const customAnalysisDatetime = hasCustomAnalysisTime
      ? parseAnalysisTime(payload.analysisTime)
      : null;
    const stock = await getStockListingInfo(payload.stockCode ?? '');
    const analysisDatetime = customAnalysisDatetime
      ?? toChinaDate(stock.listingDate, stock.listingTime);
    const qimen = generateQimenChart(
      analysisDatetime,
    );
    const plum = await getPlumResult(stock.code, stock.market);
    const patternSnapshot = analyzeStockForMarketScreen({
      code: stock.code,
      name: stock.name,
      market: stock.market,
      listingDate: stock.listingDate,
      listingTime: stock.listingTime,
    }, analysisDatetime, qimen);
    const patternEvaluation = evaluateQimenAuspiciousPatterns(
      patternSnapshot.patternInput,
      payload.patternConfigOverride,
    );
    const patternAnalysis = buildQimenPatternAnalysis(qimen, patternEvaluation);
    const deepDiagnosis = buildDeepDiagnosisReport(stock, qimen, {
      chartBasis: hasCustomAnalysisTime ? 'custom_time' : 'listing_time',
    });

    return NextResponse.json<QimenApiSuccessResponse>({
      stock,
      qimen,
      plum,
      patternAnalysis,
      deepDiagnosis,
    });
  } catch (error) {
    const { statusCode, body } = toErrorResponse(error);

    return NextResponse.json(body, { status: statusCode });
  }
}
