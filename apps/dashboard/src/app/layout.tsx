import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: {
    default: 'MELO — Your Music. Your Space. Your Sound.',
    template: '%s · MELO'
  },
  description:
    'MELO is a premium Discord music platform: real 15-band equalizer, personal playlists, lyrics, discovery, listening analytics and a live dashboard.',
  applicationName: 'MELO',
  icons: {
    icon: [{ url: '/artwork/melo-mark.svg', type: 'image/svg+xml' }],
    apple: [{ url: '/artwork/melo-mark.svg' }]
  },
  openGraph: {
    title: 'MELO — Your Music. Your Space. Your Sound.',
    description: 'A premium Discord music platform with a real audio studio, playlists and live analytics.',
    images: ['/artwork/melo-mark.svg'],
    type: 'website'
  },
  robots: { index: true, follow: true }
};

export const viewport: Viewport = {
  themeColor: '#09090F',
  colorScheme: 'dark',
  width: 'device-width',
  initialScale: 1
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="antialiased">{children}</body>
    </html>
  );
}
