import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import localFont from 'next/font/local';
import './globals.css';
import { BottomNav } from '@/components/BottomNav';
import { DeviceReminders } from '@/components/DeviceReminders';
import { OutboxStatus } from '@/components/OutboxStatus';

// Mobile-first PWA shell (sihha shape). Phase 3 dashboard: read-only views over
// the dbt marts (writes stay in Telegram). The first feature view is
// /training-load (Fitness/Fatigue/Form).

// Brand type (design_system "Organic + Agon"): Caprasimo for display and the
// one hero number of a card, Figtree for everything else. Vendored (OFL 1.1,
// see CREDITS.md) so the PWA stays self-hosted and works offline.
const caprasimo = localFont({
  src: './fonts/Caprasimo-latin.woff2',
  weight: '400',
  variable: '--font-caprasimo',
  display: 'swap',
});
const figtree = localFont({
  src: './fonts/Figtree-latin.woff2',
  weight: '300 900',
  variable: '--font-figtree',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Agon',
  description: 'Personal performance tracking platform for hybrid athletes.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#14120f',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${caprasimo.variable} ${figtree.variable}`}>
      <body>
        <div className="app-shell">
          {children}
          <OutboxStatus />
        </div>
        <BottomNav />
        <DeviceReminders />
      </body>
    </html>
  );
}
