import { AShareChanlunWorkbench } from '@/components/chanlun/AShareChanlunWorkbench';

export default async function ChanlunPage({
  searchParams,
}: {
  searchParams: Promise<{ code?: string | string[]; demo?: string | string[] }>;
}) {
  const params = await searchParams;
  const rawCode = Array.isArray(params.code) ? params.code[0] : params.code;
  const rawDemo = Array.isArray(params.demo) ? params.demo[0] : params.demo;
  const initialCode = rawCode && /^\d{6}$/.test(rawCode.trim()) ? rawCode.trim() : '300308';
  const demoMode = rawDemo === '1' || rawDemo === 'true';

  return <AShareChanlunWorkbench demoMode={demoMode} initialCode={initialCode} />;
}
