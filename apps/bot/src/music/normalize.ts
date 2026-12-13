import { trackKey, type NormalizedTrack, type RequesterInfo, type TrackInfo } from '@melo/shared';

/** Shape of a Lavalink v4 track (subset we rely on). */
export interface LavalinkTrack {
  encoded?: string | null;
  info: {
    identifier: string;
    title: string;
    author?: string;
    duration?: number;
    uri?: string | null;
    artworkUrl?: string | null;
    albumName?: string | null;
    isrc?: string | null;
    sourceName?: string | null;
    isStream?: boolean;
    /** LavaSrc / Spotify plugin extras */
    artistUrl?: string | null;
    albumUrl?: string | null;
  };
  pluginInfo?: Record<string, unknown>;
  userData?: Record<string, unknown> & { requester?: RequesterInfo };
}

function firstString(...values: Array<unknown>): string | undefined {
  for (const value of values) if (typeof value === 'string' && value.length > 0) return value;
  return undefined;
}

/**
 * Extract artwork across plugins:
 *  - youtube-source: `info.artworkUrl`
 *  - LavaSrc (spotify/deezer/apple): `pluginInfo.artworkUrl` / `albumArtUrl`
 *  - SoundCloud: `info.artworkUrl`
 */
export function extractArtwork(track: LavalinkTrack): string | null {
  const plugin = track.pluginInfo ?? {};
  const raw = firstString(track.info.artworkUrl, plugin.artworkUrl, plugin.albumArtUrl, plugin.artwork, plugin.image);
  if (!raw) return null;
  return upgradeArtwork(raw);
}

/** Ask upstream CDNs for a decently sized square cover. */
export function upgradeArtwork(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.hostname.includes('ytimg.com') || parsed.hostname.endsWith('googleusercontent.com')) {
      return url;
    }
    if (parsed.hostname.includes('sndcdn.com')) {
      return url.replace(/-large\.jpg/, '-t500x500.jpg');
    }
    if (parsed.searchParams.has('w')) {
      parsed.searchParams.set('w', '512');
      parsed.searchParams.set('h', '512');
      return parsed.toString();
    }
    return url;
  } catch {
    return url;
  }
}

/** Derive a friendlier source label when the node reports a generic name. */
export function deriveSourceLabel(track: LavalinkTrack): string | null {
  const raw = track.info.sourceName ?? null;
  const uri = track.info.uri ?? '';
  if (raw === 'ytmsearch') return 'youtube';
  if (raw === 'ytsearch' || raw === 'youtube') return 'youtube';
  if (raw === 'soundcloud') return 'soundcloud';
  if (raw === 'spotify') return 'spotify';
  if (raw === 'applemusic' || raw === 'deezer' || raw === 'tidal') return raw;
  if (raw === 'http' || raw === 'local' || raw === null) {
    if (uri.includes('cdn.discordapp.com') || uri.includes('media.discordapp.net')) return 'attachment';
    if (uri) return 'http';
  }
  return raw;
}

export function toTrackInfo(track: LavalinkTrack): TrackInfo {
  const source = deriveSourceLabel(track);
  return {
    identifier: track.info.identifier,
    title: track.info.title || 'Unknown track',
    author: track.info.author || 'Unknown artist',
    durationMs: typeof track.info.duration === 'number' ? track.info.duration : 0,
    uri: track.info.uri ?? null,
    artworkUrl: extractArtwork(track),
    albumName: firstString(track.info.albumName, track.pluginInfo?.albumName) ?? null,
    isrc: firstString(track.info.isrc, track.pluginInfo?.isrc) ?? null,
    sourceName: source,
    isStream: track.info.isStream === true,
    extras: track.pluginInfo
      ? Object.fromEntries(
          Object.entries(track.pluginInfo).filter(([, v]) => ['string', 'number', 'boolean'].includes(typeof v) || v === null)
        ) as Record<string, string | number | boolean | null>
      : undefined
  };
}

export function normalizeTrack(track: LavalinkTrack, requester: RequesterInfo | null): NormalizedTrack {
  const info = toTrackInfo(track);
  return {
    encoded: track.encoded ?? null,
    info,
    requester: requester ?? track.userData?.requester ?? null,
    key: trackKey(info),
    addedAt: Date.now()
  };
}

/** Convert a normalised track back to the flat shape used by the persistence layer. */
export function toPersistence(track: NormalizedTrack): Record<string, unknown> {
  return {
    encoded: track.encoded,
    title: track.info.title,
    author: track.info.author,
    identifier: track.info.identifier,
    uri: track.info.uri,
    coverUrl: track.info.artworkUrl,
    durationMs: track.info.durationMs,
    sourceName: track.info.sourceName,
    requesterId: track.requester?.id ?? null,
    requesterName: track.requester?.username ?? null,
    key: track.key
  };
}
