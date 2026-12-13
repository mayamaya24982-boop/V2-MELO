/** Domain models shared by the REST API, bot services and dashboard UI. */

export interface PlaylistRecord {
  id: string;
  ownerId: string;
  guildId: string | null;
  name: string;
  description: string | null;
  artworkUrl: string | null;
  color: string | null;
  isPublic: boolean;
  isCollaborative: boolean;
  trackCount: number;
  totalDurationMs: number;
  createdAt: number;
  updatedAt: number;
}

export interface PlaylistTrackRecord {
  id: string;
  playlistId: string;
  position: number;
  title: string;
  author: string;
  identifier: string;
  uri: string | null;
  coverUrl: string | null;
  durationMs: number;
  sourceName: string | null;
  addedBy: string;
  addedAt: number;
}

export interface PlaylistDetail extends PlaylistRecord {
  tracks: PlaylistTrackRecord[];
  ownerName?: string | null;
  isOwner: boolean;
}

export interface PresetRecord {
  id: string;
  ownerId: string | null;
  guildId: string | null;
  name: string;
  bands: number[];
  effects: Record<string, unknown>;
  preamp: number;
  isPublic: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface HistoryRecord {
  id: string;
  userId: string;
  guildId: string;
  title: string;
  author: string;
  identifier: string;
  uri: string | null;
  coverUrl: string | null;
  durationMs: number;
  sourceName: string | null;
  playedAt: number;
  playedMs: number;
  completed: boolean;
}

export interface StatsOverview {
  totalListeningMs: number;
  tracksPlayed: number;
  uniqueTracks: number;
  uniqueArtists: number;
  favouriteSongs: number;
  playlists: number;
  topArtists: Array<{ artist: string; plays: number; listeningMs: number }>;
  topTracks: Array<{ title: string; author: string; plays: number; coverUrl: string | null }>;
  /** last 28 days of listening, honest zeros included only when data exists */
  daily: Array<{ date: string; listeningMs: number; plays: number }>;
  range: { from: number; to: number };
}

export interface UserProfile {
  id: string;
  username: string | null;
  globalName: string | null;
  avatarUrl: string | null;
  isPremium: boolean;
  createdAt: number;
  bio?: string | null;
}

export interface BookmarkRecord {
  id: string;
  userId: string;
  title: string;
  author: string;
  identifier: string;
  uri: string | null;
  positionMs: number;
  note: string | null;
  createdAt: number;
}

export interface TrackNoteRecord {
  id: string;
  userId: string;
  trackKey: string;
  title: string;
  author: string;
  note: string;
  createdAt: number;
  updatedAt: number;
}

export interface SavedQueueRecord {
  id: string;
  userId: string;
  guildId: string;
  name: string;
  size: number;
  totalDurationMs: number;
  createdAt: number;
}

export interface ServerConfigRecord {
  guildId: string;
  djRoleIds: string[];
  defaultVolume: number;
  maxQueueSize: number;
  requestChannelId: string | null;
  musicChannelIds: string[];
  voteSkipEnabled: boolean;
  voteSkipRatio: number;
  autoplayDefault: boolean;
  fairQueueEnabled: boolean;
  fairQueueMaxAhead: number;
  announceNowPlaying: boolean;
  twentyFourSeven: boolean;
  restrictToDj: boolean;
  customEmojis: Record<string, string>;
  updatedAt: number;
}

export interface AuditLogRecord {
  id: string;
  guildId: string;
  actorId: string;
  action: string;
  detail: string | null;
  createdAt: number;
}

export interface ApiError {
  error: string;
  code: string;
  details?: unknown;
}

export interface Paginated<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  hasMore: boolean;
}
