import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Kiosk | StockPro',
  manifest: '/kiosk.webmanifest',
};

export default function KioskLayout({ children }: { children: React.ReactNode }) {
  return children;
}
