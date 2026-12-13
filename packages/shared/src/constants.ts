/**
 * MELO brand + product constants.
 * Single source of truth for colours, copy and hard limits used by
 * the bot, the dashboard and the documentation.
 */

export const MELO_VERSION = '1.0.0';
export const MELO_TAGLINE = 'Your Music. Your Space. Your Sound.';
export const MELO_NAME = 'MELO';

export const BRAND = {
  background: '#09090F',
  secondary: '#12121C',
  surface: '#161622',
  primary: '#8B5CF6',
  accent: '#A78BFA',
  highlight: '#D8B4FE',
  text: '#FFFFFF',
  muted: '#A1A1AA',
  success: '#34D399',
  warning: '#FBBF24',
  danger: '#F87171',
  /** Discord embed colour (integer) matching brand primary. */
  embedColor: 0x8b5cf6,
  /** Secondary embed tint for lists / secondary surfaces. */
  embedColorSoft: 0x6d28d9,
} as const;

/** Default hard limits. Overridable through environment variables. */
export const LIMITS = {
  maxQueueSize: 500,
  maxPlaylistTracks: 1000,
  maxPlaylistsPerUser: 100,
  maxUploadMb: 25,
  maxVolume: 200,
  defaultVolume: 80,
  maxBands: 15,
  bandMinDb: -12,
  bandMaxDb: 12,
  commandCooldownMs: 1500,
  queuePageSize: 10,
  playlistPageSize: 8,
  historyPageSize: 10,
  /** seconds a finished track is kept in session memory for /previous */
  previousStackLimit: 10,
} as const;

/** 15-band equalizer centre frequencies (Lavalink native order). */
export const EQ_FREQUENCIES = [
  25, 40, 63, 100, 160, 250, 400, 630, 1000, 1600, 2500, 4000, 6300, 10000, 16000
] as const;

export const EQ_FREQUENCY_LABELS = [
  '25', '40', '63', '100', '160', '250', '400', '630', '1k', '1.6k', '2.5k', '4k', '6.3k', '10k', '16k'
] as const;

/** Supported user-upload audio formats (decoded by Lavalink providers). */
export const UPLOAD_FORMATS = ['mp3', 'wav', 'flac', 'ogg', 'm4a', 'aac'] as const;

export const MOOD_KEYS = [
  'chill',
  'gaming',
  'party',
  'focus',
  'night-drive',
  'workout',
  'romantic',
  'rainy'
] as const;

export type MoodKey = (typeof MOOD_KEYS)[number];

export interface MoodDefinition {
  key: MoodKey;
  label: string;
  emoji: string;
  color: number;
  blurb: string;
  /** Deterministic seed queries used to build a mood mix when history is thin. */
  seeds: string[];
  /** Genres used to score the user's own history for personalisation. */
  genres: string[];
}

export const MOODS: Record<MoodKey, MoodDefinition> = {
  chill: {
    key: 'chill',
    label: 'Chill',
    emoji: '🌴',
    color: 0x38bdf8,
    blurb: 'Relax & unwind — soft, low-tempo selections.',
    seeds: ['lofi chill mix', 'chill acoustic playlist', 'downtempo chill', 'soft indie chill'],
    genres: ['lofi', 'chill', 'ambient', 'downtempo', 'acoustic', 'indie']
  },
  gaming: {
    key: 'gaming',
    label: 'Gaming',
    emoji: '🎮',
    color: 0x8b5cf6,
    blurb: 'Power up — driving electronic energy for matches.',
    seeds: ['gaming music mix', 'electronic gaming playlist', 'epic game soundtrack', 'edm gaming'],
    genres: ['electronic', 'edm', 'drum and bass', 'synthwave', 'rock', 'house']
  },
  party: {
    key: 'party',
    label: 'Party',
    emoji: '🪩',
    color: 0xf472b6,
    blurb: "Let's dance — high-energy, sing-along favourites.",
    seeds: ['party hits mix', 'dance party playlist', 'club anthems', 'disco party'],
    genres: ['dance', 'disco', 'pop', 'house', 'funk']
  },
  focus: {
    key: 'focus',
    label: 'Focus',
    emoji: '🎧',
    color: 0x34d399,
    blurb: 'Stay productive — steady, low-distraction sound.',
    seeds: ['focus instrumental', 'study music no lyrics', 'deep focus ambient', 'calm piano study'],
    genres: ['instrumental', 'ambient', 'classical', 'piano', 'electronic']
  },
  'night-drive': {
    key: 'night-drive',
    label: 'Night Drive',
    emoji: '🌙',
    color: 0x6366f1,
    blurb: 'Neon roads — moody synths for late journeys.',
    seeds: ['night drive synthwave', 'midnight city pop', 'dark synth playlist', 'late night drive'],
    genres: ['synthwave', 'city pop', 'electronic', 'synthpop', 'dream pop']
  },
  workout: {
    key: 'workout',
    label: 'Workout',
    emoji: '💪',
    color: 0xf59e0b,
    blurb: 'Push harder — fast tempo, big energy.',
    seeds: ['workout motivation mix', 'gym hip hop', 'high bpm running music', 'training rock'],
    genres: ['hip-hop', 'rap', 'rock', 'electronic', 'metal']
  },
  romantic: {
    key: 'romantic',
    label: 'Romantic',
    emoji: '💜',
    color: 0xa855f7,
    blurb: 'Soft lights — warm love songs and slow jams.',
    seeds: ['love songs playlist', 'romantic slow jams', 'soul love songs', 'acoustic love'],
    genres: ['soul', 'r&b', 'pop', 'acoustic', 'jazz']
  },
  rainy: {
    key: 'rainy',
    label: 'Rainy',
    emoji: '🌧️',
    color: 0x64748b,
    blurb: 'Window rain — quiet, introspective selections.',
    seeds: ['rainy day playlist', 'melancholic indie', 'rain ambience music', 'sad piano'],
    genres: ['indie', 'ambient', 'slowcore', 'acoustic', 'post-rock']
  }
};

export const DISCORD_LIMITS = {
  embedDescription: 4096,
  embedFieldValue: 1024,
  embedTitle: 256,
  embedFields: 25,
  embedTotal: 6000,
  selectOptions: 25,
  messageContent: 2000
} as const;

/** CDN artwork placeholder used when a track has no artwork. */
export const FALLBACK_ARTWORK = '/artwork/fallback-cover.png';
