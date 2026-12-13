import { analyzeStockForMarketScreen } from '@/lib/qimen/analysis';
import { getMarketFromCurrentAStockCode } from '@/lib/markets';
import { isStStockName } from '@/lib/services/stock-data';
import { mapWithConcurrency } from '@/lib/utils/async';
import { fetchWithTimeout } from '@/lib/utils/fetch';
type Entry = {
  SECURITY_CODE: string;
  LISTING_DATE: string | null;
  INDUSTRY_NAME: string | null;
  SECURITY_NAME: string;
  LATELY_PRICE: number | null;
};
async function load(page: number) {
  try {
    return await loadPage(page);
  } catch {
    return loadPage(page);
  }
}
async function loadPage(page: number) {
  const params = new URLSearchParams({
    reportName: 'RPTA_APP_IPOAPPLY',
    columns:
      'SECURITY_CODE,LISTING_DATE,INDUSTRY_NAME,SECURITY_NAME,LATELY_PRICE',
    pageNumber: String(page),
    pageSize: '500',
    sortColumns: 'LISTING_DATE,SECURITY_CODE',
    sortTypes: '-1,1',
    source: 'WEB',
    client: 'WEB',
  });
  const res = await fetchWithTimeout(
    'https://datacenter-web.eastmoney.com/api/data/v1/get?' + params,
  );
  const result = (await res.json()).result as {
    pages: number;
    count: number;
    data: Entry[];
  };
  if (!res.ok || !result?.data?.length || result.pages > 30)
    throw Error('上市资料下载失败');
  return result;
}
export async function fromListings(end: string) {
  const first = await load(1);
  const pages = await mapWithConcurrency(
    Array.from({ length: first.pages - 1 }, (_, i) => i + 2),
    2,
    load,
  );
  const rows = [first, ...pages].flatMap((p) => p.data);
  if (rows.length !== first.count) throw Error('上市资料缺页');
  const used = new Set<string>();
  return rows.flatMap((row) => {
    const code = row.SECURITY_CODE,
      name = row.SECURITY_NAME?.trim(),
      market = getMarketFromCurrentAStockCode(code);
    const listingDate = row.LISTING_DATE?.slice(0, 10);
    if (
      !name ||
      !market ||
      !listingDate ||
      listingDate > end ||
      !row.LATELY_PRICE ||
      used.has(code) ||
      isStStockName(name) ||
      /退|^PT/.test(name)
    )
      return [];
    used.add(code);
    const board = analyzeStockForMarketScreen({
      code,
      name,
      market,
      listingDate,
    });
    return [{ ...board, stock: { ...board.stock, sector: row.INDUSTRY_NAME } }];
  });
}
