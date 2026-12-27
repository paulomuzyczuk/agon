import { OverviewScreen } from '@/components/lift/OverviewScreen';

export default async function OverviewPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  return <OverviewScreen code={decodeURIComponent(code)} />;
}
