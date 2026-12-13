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
  // NOTE: deliberately NOT `output: 'standalone'`. The dashboard is served by
  // apps/dashboard/server.js from the full repo checkout, so a standalone copy
  // would be dead weight (~66 MB) against the server's disk quota, and next
  // warns on every boot that `next start` is unsupported with it.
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
