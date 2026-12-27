import Link from 'next/link';
import type { ReplicaRow } from '@/lib/sync/replicaState';

export function PhysioCard({ routine: _routine }: { routine: ReplicaRow }) {
  return (
    <div className="lift-card">
      <h2>Home physio</h2>
      <p className="small">
        Mon · Wed · Fri until the marathon — hip drills, clamshells and pogo
        jumps.
      </p>
      <Link className="btn secondary" href="/lift/physio">
        Open checklist
      </Link>
    </div>
  );
}
