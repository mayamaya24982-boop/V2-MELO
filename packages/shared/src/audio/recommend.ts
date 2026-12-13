import { MOODS, type MoodKey } from '../constants.js';
import type { NormalizedTrack } from '../types/track.js';

/**
 * MELO Music Intelligence.
 *
 * Everything here is explainable: each suggestion carries the reason it was
 * produced, and the engine NEVER fabricates listening history. When a user has
 * too little history we fall back to curated mood seeds and say so explicitly.
 */

export interface ListeningSignal {
  title: string;
  author: string;
  genres?: string[];
  playedAt?: number;
}

export interface SeedCandidate {
  title: string;
  author: string;
  genres?: string[];
  /** where the candidate came from */
  origin?: 'history' | 'similar' | 'mood' | 'seed';
}

export interface ScoredCandidate extends SeedCandidate {
  score: number;
  reason: string;
}

const STOPWORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'of', 'to', 'in', 'on', 'for', 'with', 'my', 'your', 'feat', 'ft', 'remix',
  'official', 'video', 'audio', 'lyrics', 'lyric', 'music', 'song', 'version', 'edit', 'mix', 'original', 'hd',
  'mv', 'visualizer', 'prod', 'explicit'
]);

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[()[\]{}'"`~!@#$%^&*+=|\\/<>?,.:;_-]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 1 && !STOPWORDS.has(t));
}

/** Normalise artist strings: "Alan Walker, Ava Max" → tokens. */
export function artistTokens(author: string): string[] {
  return tokenize(author.split(/\s*(?:,|&|feat\.?|ft\.?|x|×)\s*/i).join(' '));
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const item of a) if (b.has(item)) intersection += 1;
  return intersection / (a.size + b.size - intersection);
}

/** Similarity in [0,1] blending title tokens, artist tokens and genre overlap. */
export function similarity(a: ListeningSignal, b: ListeningSignal): number {
  let score = jaccard(new Set(tokenize(a.title)), new Set(tokenize(b.title))) * 0.45;
  score += jaccard(new Set(artistTokens(a.author)), new Set(artistTokens(b.author))) * 0.4;
  if (a.genres?.length && b.genres?.length) {
    score += jaccard(new Set(a.genres.map((g) => g.toLowerCase())), new Set(b.genres.map((g) => g.toLowerCase()))) * 0.15;
  }
  return Math.min(1, score);
}

export interface TasteProfile {
  topArtists: Array<{ artist: string; plays: number }>;
  topGenres: Array<{ genre: string; weight: number }>;
  sampleSize: number;
}

/** Derive a taste profile from real history only. */
export function buildTasteProfile(history: ListeningSignal[]): TasteProfile {
  const artists = new Map<string, number>();
  const genres = new Map<string, number>();
  let counted = 0;
  for (const entry of history) {
    const artist = (entry.author ?? '').trim();
    if (!artist) continue;
    artists.set(artist, (artists.get(artist) ?? 0) + 1);
    counted += 1;
    for (const g of entry.genres ?? []) {
      const key = g.toLowerCase();
      genres.set(key, (genres.get(key) ?? 0) + 1);
    }
  }
  return {
    topArtists: [...artists.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([artist, plays]) => ({ artist, plays })),
    topGenres: [...genres.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([genre, weight]) => ({ genre, weight })),
    sampleSize: counted
  };
}

export interface RecommendationResult {
  items: ScoredCandidate[];
  /** honest explanation of how this list was built */
  basis: string;
  /** true when there was not enough real history */
  coldStart: boolean;
}

/**
 * Rank candidates against a taste profile.
 * Cold start (< 5 history entries) returns mood seeds and flags `coldStart`.
 */
export function recommend(
  candidates: SeedCandidate[],
  history: ListeningSignal[],
  options: { mood?: MoodKey; limit?: number; excludeKeys?: string[] } = {}
): RecommendationResult {
  const limit = options.limit ?? 10;
  const profile = buildTasteProfile(history);
  const coldStart = profile.sampleSize < 5;
  const mood = options.mood ? MOODS[options.mood] : null;
  const moodTokens = new Set(mood ? mood.genres.flatMap((g) => tokenize(g)) : []);
  const recentArtists = new Set(history.slice(0, 10).map((h) => h.author.toLowerCase()));

  const scored: ScoredCandidate[] = [];
  for (const candidate of candidates) {
    if (options.excludeKeys?.some((k) => k.toLowerCase() === `${candidate.author}::${candidate.title}`.toLowerCase())) {
      continue;
    }
    let score = 0;
    const reasons: string[] = [];

    if (!coldStart) {
      const artistPlays = profile.topArtists.find((a) => a.artist.toLowerCase() === candidate.author.toLowerCase());
      if (artistPlays) {
        score += Math.min(0.5, 0.12 * artistPlays.plays);
        reasons.push(`${artistPlays.plays} plays of ${candidate.author}`);
      }
      const genreHits = profile.topGenres.filter((g) => (candidate.genres ?? []).map((x) => x.toLowerCase()).includes(g.genre));
      if (genreHits.length) {
        const weight = genreHits.reduce((s, g) => s + g.weight, 0);
        score += Math.min(0.35, weight * 0.03);
        reasons.push(`matches your ${genreHits[0]!.genre} listening`);
      }
    }

    if (mood) {
      const inMood = (candidate.genres ?? []).some((g) => moodTokens.has(g.toLowerCase()));
      if (inMood) {
        score += 0.4;
        reasons.push(`${mood.label} mood fit`);
      }
      if (recentArtists.has(candidate.author.toLowerCase())) {
        score += 0.05;
        reasons.push('artist you played recently');
      }
    }

    // gentle freshness bias toward unheard titles
    const heard = history.some((h) => h.title.toLowerCase() === candidate.title.toLowerCase());
    if (!heard) {
      score += 0.08;
      reasons.push('new to you');
    }

    if (score <= 0) {
      score = 0.05;
      reasons.push(candidate.origin === 'seed' ? 'curated starter pick' : 'discovery pick');
    }

    scored.push({
      ...candidate,
      score: Math.round(score * 1000) / 1000,
      reason: [...new Set(reasons)].slice(0, 2).join(' · ')
    });
  }

  scored.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));

  const basis = coldStart
    ? mood
      ? `Not enough listening history yet — showing curated ${mood.label} starters.`
      : 'Not enough listening history yet — showing curated starter picks.'
    : mood
      ? `Built from ${profile.sampleSize} tracks you played, weighted toward ${mood.label}.`
      : `Built from ${profile.sampleSize} tracks you played.`;

  return { items: scored.slice(0, limit), basis, coldStart };
}

/** Build seed candidates for a mood using declared mood seeds (not fake history). */
export function moodSeedCandidates(mood: MoodKey): SeedCandidate[] {
  const def = MOODS[mood];
  return def.seeds.map((seed) => ({
    title: seed,
    author: 'MELO curated',
    genres: def.genres,
    origin: 'seed' as const
  }));
}

/** Similar-track queries for a given track. */
export function similarQueries(track: NormalizedTrack, limit = 5): string[] {
  const artist = track.info.author?.trim();
  const title = track.info.title?.trim();
  const queries: string[] = [];
  if (artist) queries.push(`${artist} radio mix`);
  if (title) queries.push(`${title} similar songs`);
  if (artist) queries.push(`more songs like ${artist}`);
  const album = track.info.albumName?.trim();
  if (album) queries.push(`${album} album mix`);
  return queries.slice(0, limit);
}

/** Compare track identity ignoring punctuation/case accents. */
export function looseTitleMatch(a: string, b: string): boolean {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');
  return norm(a) === norm(b);
}
