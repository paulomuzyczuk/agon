import type { ReactNode } from 'react';
import './lift.css';

export default function LiftLayout({ children }: { children: ReactNode }) {
  return <main className="lift">{children}</main>;
}
