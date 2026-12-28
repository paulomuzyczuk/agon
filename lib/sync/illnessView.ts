import type { ReplicaTables } from './replicaState';
import { live } from './replicaState';
import {
  type IllnessKind,
  type IllnessStatus,
  type IllnessSummary,
  type IllnessTested,
} from '../illness';

// Replica counterpart of services/illnesses.ts listIllnesses (MZY-647): the
// same IllnessSummary shape, rebuilt from the device's rows. Keep in step.

const str = (v: unknown): string | null => (v == null ? null : String(v));

export function illnessesView(tables: ReplicaTables): IllnessSummary[] {
  return live(tables, 'illnesses')
    .sort(
      (a, b) =>
        String(b.onset_date).localeCompare(String(a.onset_date)) ||
        String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')),
    )
    .map((i) => ({
      id: String(i.id),
      onsetDate: String(i.onset_date),
      kind: i.kind as IllnessKind,
      severity: i.severity == null ? null : Number(i.severity),
      status: i.status as IllnessStatus,
      resolvedDate: str(i.resolved_date),
      feverCMax: i.fever_c_max == null ? null : Number(i.fever_c_max),
      symptoms: Array.isArray(i.symptoms) ? (i.symptoms as string[]) : [],
      tested: i.tested as IllnessTested,
      testType: str(i.test_type),
      notes: str(i.notes),
    }));
}
