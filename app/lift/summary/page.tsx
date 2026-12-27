import { Suspense } from 'react';
import { SummaryScreen } from '@/components/lift/SummaryScreen';

// Query-string id (not a dynamic segment) so the page can be precached and
// opened offline at the end of a workout.
export default function SummaryPage() {
  return (
    <Suspense fallback={null}>
      <SummaryScreen />
    </Suspense>
  );
}
