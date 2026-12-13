import type { NextConfig } from 'next';

/**
 * MELO dashboard Next.js configuration.
 *
 * - The shared packages are compiled from source (no separate build step).
 * - Artwork is served from Discord/YouTube CDNs so we allow their hosts.
 * - `ws` and `pg` stay server-side bundling as externals.
 */
const nextConfig: NextConfig = {
  reactStrictMode: true,
  output: 'standalone',
  experimental: {
    optimizePackageImports: ['lucide-react']
  },
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: 'i.ytimg.com' },
      { protocol: 'https', hostname: 'img.youtube.com' },
      { protocol: 'https', hostname: 'cdn.discordapp.com' },
      { protocol: 'https', hostname: 'media.discordapp.net' },
      { protocol: 'https', hostname: 'i.scdn.co' },
      { protocol: 'https', hostname: 'mosaic.scdn.co' },
      { protocol: 'https', hostname: 'i1.sndcdn.com' },
      { protocol: 'https', hostname: '**.sndcdn.com' },
      { protocol: 'https', hostname: 'lh3.googleusercontent.com' }
    ]
  },
  serverExternalPackages: ['pg', 'ws'],
  typescript: {
    ignoreBuildErrors: false
  }
};

export default nextConfig;
