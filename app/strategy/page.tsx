import { StrategyPageClient } from '@/components/StrategyPageClient';

export default async function StrategyPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const demoMode = params.demo === '1';
  const mockMode =
    demoMode &&
    (params.mock === 'mock_degraded' || params.mock === 'mock_breaker')
      ? params.mock
      : undefined;

  return (
    <StrategyPageClient
      initialTab={
        params.tab === 'dragonHead' ||
        params.tab === 'tdx' ||
        params.tab === 'limitUp'
          ? params.tab
          : undefined
      }
      demoMode={demoMode}
      mockMode={mockMode}
    />
  );
}
