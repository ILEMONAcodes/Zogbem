import type { Metadata, Viewport } from 'next';
import { Inter } from 'next/font/google';
import type { ReactNode } from 'react';
import { BRAND_CONFIG } from '@/config/brand';
import './globals.css';

const inter = Inter({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-inter',
  display: 'swap',
});

export const metadata: Metadata = {
  title: `${BRAND_CONFIG.name} — ${BRAND_CONFIG.shortTagline}`,
  description:
    'Ilorin hyperlocal okada ride-request marketplace — Phase 1 foundation for customers, riders, and administrators.',
  openGraph: {
    title: `${BRAND_CONFIG.name} — ${BRAND_CONFIG.shortTagline}`,
    description:
      'Ilorin hyperlocal okada ride-request marketplace — Phase 1 foundation for customers, riders, and administrators.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: BRAND_CONFIG.tokens.primaryNavy,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={inter.variable} suppressHydrationWarning>
      <body
        suppressHydrationWarning
        className="min-h-screen bg-canvas text-ink font-sans antialiased selection:bg-brand-amber/25 selection:text-brand-navy"
      >
        {children}
      </body>
    </html>
  );
}
