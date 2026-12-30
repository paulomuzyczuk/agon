import type { ReactNode } from 'react';
import './coach.css';

export default function CoachLayout({ children }: { children: ReactNode }) {
  return <main className="coach">{children}</main>;
}
