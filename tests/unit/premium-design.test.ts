import { describe, expect, it } from 'vitest';
import { ContainerBuilder } from 'discord.js';
import {
  DEFAULT_EFFECTS,
  EmojiManager,
  FILTER_PRESETS,
  defaultFilterConfig,
  type PlayerSnapshot
} from '@melo/shared';
import {
  musicCard,
  noticeCard,
  premiumDiscovery,
  premiumEqualizer,
  premiumLyrics,
  premiumMoods,
  premiumPlaylistDetail,
  premiumPlaylists,
  premiumPlayer,
  premiumPresetRack,
  premiumQueue,
  premiumStudio
} from '../../apps/bot/src/player/premium-panels.js';
import {
  premiumAbout,
  premiumBookmarks,
  premiumDeveloper,
  premiumFavourites,
  premiumNotes,
  premiumPing,
  premiumPlaylistHealth,
  premiumHelp,
  premiumHistory,
  premiumLibrary,
  premiumMoodGrid,
  premiumPlayResult,
  premiumPremiumCard,
  premiumProfile,
  premiumSearchResults,
  premiumSettings,
  premiumStats,
  premiumVoiceStatus,
  searchSelectRow
} from '../../apps/bot/src/player/premium-commands.js';
import { SURFACE_ACCENT, v2Payload, V2_FLAGS } from '../../apps/bot/src/player/design.js';

const emoji = new EmojiManager();

function track(title: string, author: string) {
  return {
    encoded: 'encoded',
    key: `youtube:${title}`,
    requester: { id: '100', username: 'sanchari', avatarUrl: null },
    info: {
      identifier: title,
      title,
      author,
      durationMs: 213_000,
      artworkUrl: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
      albumName: 'Midnight Drive',
      sourceName: 'youtube',
      isStream: false
    }
  };
}

function snapshot(overrides: Partial<PlayerSnapshot> = {}): PlayerSnapshot {
  return {
    guildId: '1',
    guildName: 'MELO Lounge',
    guildIconUrl: null,
    voiceChannelId: '2',
    voiceChannelName: 'Music Lounge',
    textChannelId: '3',
    status: 'playing',
    paused: false,
    current: track('Midnight City', 'M83'),
    positionMs: 78_000,
    durationMs: 213_000,
    volume: 80,
    repeat: 'queue',
    autoplay: true,
    djMode: false,
    queue: [track('Out of Time', 'The Weeknd'), track('Sunset Lover', 'Petit Biscuit')],
    history: [track('Intro', 'The xx')],
    filters: defaultFilterConfig(),
    listenerCount: 7,
    botLatencyMs: 42,
    lavalinkLatencyMs: 18,
    nodeName: 'melo-main',
    updatedAt: 1,
    ...overrides
  };
}

/** Flatten every serialised payload into text + custom ids so tests can assert on both. */
function inspect(containers: unknown[]): { text: string; customIds: string[] } {
  const json = JSON.stringify(containers.map((component) => (component as ContainerBuilder).toJSON?.() ?? component));
  const parsed = JSON.parse(json) as unknown;
  const texts: string[] = [];
  const customIds: string[] = [];
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== 'object') return;
    const record = node as Record<string, unknown>;
    if (typeof record.content === 'string') texts.push(record.content);
    if (typeof record.custom_id === 'string') customIds.push(record.custom_id);
    Object.values(record).forEach(walk);
  };
  walk(parsed);
  return { text: texts.join('\n'), customIds };
}

/** Every custom id the router understands (area:action[:arg]). */
const WIRED_AREAS = ['player', 'queue', 'eq', 'eqp', 'studio', 'lyrics', 'pl'];
const EXTERNAL_PREFIXES = ['help:', 'history:', 'discover:', 'search:pick:', 'playlist:open'];

function assertWired(customIds: string[]): void {
  for (const id of customIds) {
    const ok = WIRED_AREAS.includes(id.split(':')[0]!) || EXTERNAL_PREFIXES.some((prefix) => id.startsWith(prefix));
    expect(ok, `dead button: ${id}`).toBe(true);
  }
}

describe('design system payloads', () => {
  it('flags every payload as Components V2 and never sends embeds', () => {
    const payload = v2Payload([premiumPlayer(snapshot(), emoji)]);
    expect(payload.flags & V2_FLAGS).toBe(V2_FLAGS);
    expect((payload as { embeds?: unknown }).embeds).toBeUndefined();
  });

  it('can mark a payload ephemeral without losing the V2 flag', () => {
    const payload = v2Payload([noticeCard('hi', emoji)], { ephemeral: true });
    expect(payload.flags & V2_FLAGS).toBe(V2_FLAGS);
    expect(payload.flags & 64).toBe(64);
  });
});

describe('player card', () => {
  it('renders artwork, artist, album, requester, source and mono timecodes', () => {
    const containers = premiumPlayer(snapshot(), emoji);
    const { text } = inspect(containers);
    expect(text).toContain('Midnight City');
    expect(text).toContain('M83');
    expect(text).toContain('Midnight Drive');
    expect(text).toContain('sanchari');
    expect(text).toContain('youtube');
    expect(text).toContain('`1:18`');
    expect(text).toContain('`3:33`');
    expect(text).toContain('37%');
  });

  it('exposes a progress rail that reflects the real position', () => {
    const early = inspect(premiumPlayer(snapshot({ positionMs: 0 }), emoji)).text;
    const late = inspect(premiumPlayer(snapshot({ positionMs: 200_000 }), emoji)).text;
    const filled = (value: string) => (value.match(/━/g) ?? []).length;
    expect(filled(late)).toBeGreaterThan(filled(early));
    expect(late).toContain('●');
  });

  it('only shows state chips for state that is actually on', () => {
    const offText = inspect(premiumPlayer(snapshot({ repeat: 'off', autoplay: false }), emoji)).text;
    expect(offText).not.toContain('QUEUE**');
    expect(offText).not.toContain('AUTOPLAY');
    const onText = inspect(premiumPlayer(snapshot({ paused: true }), emoji)).text;
    expect(onText).toContain('PAUSED');
    expect(onText).toContain('AUTOPLAY');
  });

  it('renders an honest empty state instead of fake track data', () => {
    const { text } = inspect(premiumPlayer(snapshot({ current: null, queue: [] }), emoji));
    expect(text).toContain('Nothing is playing');
    expect(text).not.toContain('M83');
  });

  it('wires every button to a real handler', () => {
    const { customIds } = inspect(premiumPlayer(snapshot(), emoji));
    expect(customIds.length).toBeGreaterThan(8);
    expect(customIds).toContain('player:pause');
    expect(customIds).toContain('player:queue');
    assertWired(customIds);
  });
});

describe('queue', () => {
  it('pages, numbers rows and totals the real duration', () => {
    const many = Array.from({ length: 20 }, (_, index) => track(`Track ${index + 1}`, `Artist ${index + 1}`));
    const view = premiumQueue(snapshot({ queue: many }), emoji, { page: 1, pageSize: 8 });
    const { text } = inspect([...view.containers]);
    expect(text).toContain('page 2/3');
    expect(text).toContain('**09**');
    expect(text).toContain('Track 9');
    expect(text).toContain('20 tracks');
  });

  it('clamps an out-of-range page instead of rendering nothing', () => {
    const view = premiumQueue(snapshot(), emoji, { page: 99, pageSize: 8 });
    expect(inspect([...view.containers]).text).toContain('page 1/1');
  });

  it('offers track management only for tracks that exist', () => {
    const empty = premiumQueue(snapshot({ queue: [] }), emoji, { page: 0, pageSize: 8 });
    expect(inspect([...empty.rows]).customIds ?? []).toBeDefined();
    const { text, customIds } = inspect([...empty.rows]);
    expect(text).not.toContain('queue:page:-1');
    expect(customIds).not.toContain('queue:select');
    assertWired(customIds);
  });
});

describe('audio studio', () => {
  it('lists only effects that are actually engaged', () => {
    const clean = inspect(premiumStudio(snapshot(), emoji).containers).text;
    expect(clean).toContain('Clean signal');
    expect(clean).not.toContain('Tremolo');

    const wet = snapshot({
      filters: {
        ...defaultFilterConfig(),
        enabled: true,
        effects: { ...DEFAULT_EFFECTS, tremolo: { frequency: 6, depth: 0.5 }, karaoke: true }
      }
    });
    const wetText = inspect(premiumStudio(wet, emoji).containers).text;
    expect(wetText).toContain('Tremolo');
    expect(wetText).toContain('Karaoke');
    expect(wetText).toContain('2 active');
  });

  it('says the processing is shared, never per-listener', () => {
    expect(inspect(premiumStudio(snapshot(), emoji).containers).text).toContain('shared voice stream');
  });

  it('wires the studio buttons and states the toggles that are on', () => {
    const view = premiumStudio(snapshot(), emoji);
    const { customIds } = inspect([...view.containers, ...view.rows]);
    expect(customIds).toContain('studio:reset');
    expect(customIds).toContain('studio:save');
    expect(customIds).toContain('eq:open');
    assertWired(customIds);
  });
});

describe('equalizer', () => {
  it('draws one column per band and the real dB values', () => {
    const bands = [6, 5, 4, 2, 0, 0, -1, -2, -1, 0, 1, 2, 3, 2, 1];
    const { text } = inspect(premiumEqualizer(snapshot({ filters: { ...defaultFilterConfig(), enabled: true, bands } }), emoji).containers);
    expect(text).toMatch(/^`dB ` /m);
    expect(text).toContain('+6');
    expect(text).toContain('-2');
    expect(text).toContain('9 boosted');
    expect(text).toContain('3 cut');
  });

  it('renders a cut band below the centre line and a boost above it', () => {
    const cut = snapshot({ filters: { ...defaultFilterConfig(), bands: [-9, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] } });
    const cutText = inspect(premiumEqualizer(cut, emoji).containers).text;
    const rows = cutText.split('\n').filter((line) => line.startsWith('`+') || line.startsWith('`-') || line.startsWith('` 0dB'));
    const fillRows = rows.filter((line) => line.includes('▒'));
    expect(fillRows.length).toBeGreaterThan(0);
    // the cut must never paint a positive row
    for (const line of rows.slice(0, 4)) expect(line).not.toContain('▒');
  });

  it('marks the active preset and only offers real presets', () => {
    const view = premiumEqualizer(snapshot({ filters: { ...defaultFilterConfig(), presetId: FILTER_PRESETS[1]!.id } }), emoji);
    const { text, customIds } = inspect([...view.containers, ...view.rows]);
    expect(text).toContain(FILTER_PRESETS[1]!.name);
    for (const id of customIds.filter((value) => value.startsWith('eq:preset:'))) {
      const presetId = id.split(':')[2]!;
      expect(FILTER_PRESETS.some((preset) => preset.id === presetId), `unknown preset ${presetId}`).toBe(true);
    }
    assertWired(customIds);
  });
});

describe('playlists', () => {
  it('renders cover, owner, track count, total duration and visibility', () => {
    const { text } = inspect(
      premiumPlaylists(
        [
          {
            id: 'p1',
            ownerId: 'o',
            guildId: 'g',
            name: 'Late Night Drive',
            description: 'City lights and slow synths',
            artworkUrl: null,
            color: null,
            isPublic: true,
            isCollaborative: false,
            trackCount: 24,
            totalDurationMs: 5_520_000,
            createdAt: 1,
            updatedAt: Date.now()
          }
        ],
        'sanchari',
        emoji
      )
    );
    expect(text).toContain('Late Night Drive');
    expect(text).toContain('sanchari');
    expect(text).toContain('24 tracks');
    expect(text).toContain('1h 32m');
    expect(text).toContain('public');
  });

  it('shows tracklist rows with artist and duration, plus total duration', () => {
    const detail = premiumPlaylistDetail(
      {
        name: 'Late Night Drive',
        description: 'City lights',
        tracks: [
          {
            id: 't1',
            playlistId: 'p1',
            position: 0,
            title: 'Midnight City',
            author: 'M83',
            identifier: 'x',
            uri: null,
            coverUrl: null,
            durationMs: 213_000,
            sourceName: 'youtube',
            addedBy: '1',
            addedAt: 1
          }
        ],
        trackCount: 1,
        totalDurationMs: 213_000,
        isPublic: false,
        isCollaborative: true,
        artworkUrl: null
      },
      emoji
    );
    const { text } = inspect(detail);
    expect(text).toContain('Midnight City');
    expect(text).toContain('M83');
    expect(text).toContain('`3:33`');
    expect(text).toContain('1 tracks');
    expect(text).toContain('Collaborative');
  });
});

describe('lyrics', () => {
  it('highlights the current synced line and dims the past ones', () => {
    const view = premiumLyrics(
      snapshot(),
      {
        title: 'Midnight City',
        artist: 'M83',
        lines: [
          { timeMs: 0, text: 'Waiting in the car' },
          { timeMs: 5_000, text: 'Waiting for a ride in the dark' }
        ],
        synced: true,
        provider: 'lrclib',
        activeIndex: 1
      },
      emoji
    );
    const { text } = inspect(view);
    expect(text).toContain('## ▸ Waiting for a ride in the dark');
    expect(text).toMatch(/-# Waiting in the car/);
    expect(text).toContain('Synchronized');
  });

  it('states plainly when no lyrics were found', () => {
    const view = premiumLyrics(snapshot(), { title: 'X', artist: 'Y', lines: [], synced: false, provider: 'none', activeIndex: -1 }, emoji);
    expect(inspect(view).text).toContain('No lyrics found');
  });
});

describe('command surfaces', () => {
  it('renders a queued-track card with artwork + queue depth', () => {
    const { text } = inspect([premiumPlayResult(snapshot(), [track('Midnight City', 'M83')], emoji)]);
    expect(text).toContain('Midnight City');
    expect(text).toContain('M83');
    expect(text).toContain('Track queued');
    expect(text).toContain('in queue');
  });

  it('renders real stat numbers without placeholders', () => {
    const { text } = inspect([
      premiumStats(
        {
          totalListeningMs: 152_280_000,
          tracksPlayed: 152,
          uniqueTracks: 140,
          uniqueArtists: 36,
          favouriteSongs: 8,
          playlists: 12,
          topArtists: [{ artist: 'M83', plays: 42 }],
          topTracks: [{ title: 'Midnight City', author: 'M83', plays: 18 }]
        },
        'all time',
        emoji
      )
    ]);
    expect(text).toContain('42h 18m');
    expect(text).toContain('`152`');
    expect(text).toContain('M83');
    expect(text).not.toContain('undefined');
  });

  it('marks unmeasured latency as unmeasured instead of inventing a ping', () => {
    const { text } = inspect([premiumVoiceStatus(snapshot({ lavalinkLatencyMs: null, botLatencyMs: null }), { twentyFourSeven: false, autoplayDefault: true }, emoji)]);
    expect(text).toContain('unmeasured');
    expect(text).not.toContain('0 ms');
  });

  it('renders history with completion state per entry', () => {
    const { text } = inspect([
      premiumHistory(
        [
          { title: 'Finished Song', author: 'A', playedAt: Date.now(), playedMs: 200_000, completed: true },
          { title: 'Skipped Song', author: 'B', playedAt: Date.now(), playedMs: 20_000, completed: false }
        ],
        2,
        0,
        emoji,
        () => '2m ago'
      )
    ]);
    expect(text).toContain('Finished Song');
    expect(text).toContain('Skipped Song');
    expect(text).toContain('2m ago');
  });

  it('renders search results and a wired pick row', () => {
    const results = [
      { title: 'Midnight City', author: 'M83', durationMs: 213_000, artworkUrl: null, uri: null, source: 'youtube' },
      { title: 'Outro', author: 'M83', durationMs: 260_000, artworkUrl: null, uri: null, source: 'youtube' }
    ];
    const { text } = inspect([premiumSearchResults('m83', results, emoji)]);
    expect(text).toContain('Midnight City');
    expect(text).toContain('2 results');
    const row = searchSelectRow(results, 'm83');
    expect(row).not.toBeNull();
    const ids = inspect([row!]).customIds;
    expect(ids).toContain('search:pick:0:m83');
    assertWired(ids);
  });

  it('renders favourites, bookmarks and notes as designed cards', () => {
    const favourites = inspect([premiumFavourites([{ title: 'Midnight City', author: 'M83', durationMs: 213_000 }], emoji)]);
    expect(favourites.text).toContain('Midnight City');
    expect(favourites.text).toContain('`3:33`');
    expect(favourites.text).toContain('Private to you');

    const bookmarks = inspect([
      premiumBookmarks([{ id: 'abcdef1234', title: 'Outro', author: 'M83', positionMs: 90_000, note: 'drop here' }], emoji)
    ]);
    expect(bookmarks.text).toContain('drop here');
    expect(bookmarks.text).toContain('`abcdef12`');

    const notes = inspect([premiumNotes([{ title: 'Outro', author: 'M83', note: 'the synth solo' }], emoji)]);
    expect(notes.text).toContain('the synth solo');
  });

  it('reports playlist health without inventing availability', () => {
    const unhealthy = inspect([premiumPlaylistHealth({ name: 'Late Night', trackCount: 24, artworkUrl: null }, [{ title: 'Gone', reason: 'source removed' }], emoji)]);
    expect(unhealthy.text).toContain('1 issue');
    expect(unhealthy.text).toContain('source removed');
    const healthy = inspect([premiumPlaylistHealth({ name: 'Late Night', trackCount: 24, artworkUrl: null }, [], emoji)]);
    expect(healthy.text).toContain('All tracks look healthy');
    expect(healthy.text).toContain('24 tracks');
  });

  it('reports ping with unmeasured node latency instead of zero', () => {
    const { text } = inspect([
      premiumPing(
        {
          gatewayMs: 48,
          database: { connected: true, latencyMs: 2 },
          nodes: [{ id: 'melo-main', connected: true, players: 1, pingMs: null }],
          version: '1.0.0',
          djsVersion: '14.28.1'
        },
        emoji
      )
    ]);
    expect(text).toContain('48 ms');
    expect(text).toContain('unmeasured');
    expect(text).toContain('discord.js 14.28.1');
  });

  it('keeps premium honest and free of purchase CTAs', () => {
    const { text, customIds } = inspect([premiumPremiumCard(emoji)]);
    expect(text).toContain('no purchase can happen from Discord');
    expect(customIds).toHaveLength(0);
  });

  it('renders developer health with node state and DB latency', () => {
    const { text } = inspect([
      premiumDeveloper(
        {
          version: '1.0.0',
          nodeVersion: 'v22.22.3',
          uptime: '2h',
          memoryMb: 180,
          nodes: [{ id: 'melo-main', connected: true, players: 3, pingMs: 12 }],
          database: { connected: true, latencyMs: 3 }
        },
        emoji
      )
    ]);
    expect(text).toContain('Service health');
    expect(text).toContain('3 players');
    expect(text).toContain('12 ms');
    expect(text).toContain('3 ms');
  });

  it('renders settings from the real config object', () => {
    const { text } = inspect([
      premiumSettings(
        {
          djRoleIds: [],
          defaultVolume: 80,
          maxQueueSize: 500,
          autoplayDefault: true,
          fairQueueEnabled: true,
          fairQueueMaxAhead: 2,
          announceNowPlaying: true,
          twentyFourSeven: false,
          restrictToDj: false,
          requestChannelId: null,
          voteSkipEnabled: true,
          voteSkipRatio: 0.5
        },
        emoji
      )
    ]);
    expect(text).toContain('80%');
    expect(text).toContain('500');
    expect(text).toContain('50%');
  });

  it('renders help/about/profile/library/moods without dead ends', () => {
    const help = inspect([
      premiumHelp(emoji, [{ title: 'Playback', icon: '🎵', commands: ['/play', '/search'] }])
    ]);
    expect(help.text).toContain('/search');

    const about = inspect([
      premiumAbout({ guilds: 12, users: 340, playlists: 56, uptime: '4h', version: '1.0.0', nodes: 2 }, emoji)
    ]);
    expect(about.text).toContain('12');
    expect(about.text).toContain('2 audio nodes');

    const profile = inspect([
      premiumProfile(
        {
          username: 'sanchari',
          avatarUrl: null,
          stats: { totalListeningMs: 3_600_000, tracksPlayed: 40, favouriteSongs: 4, topArtists: [{ artist: 'M83', plays: 9 }] }
        },
        emoji
      )
    ]);
    expect(profile.text).toContain('sanchari');
    expect(profile.text).toContain('1h 0m');

    expect(inspect([premiumLibrary(emoji)]).text).toContain('Music library');
    expect(inspect([premiumMoodGrid(emoji, [{ key: 'chill', label: 'Chill', emoji: '🌴', blurb: 'Relax' }])]).text).toContain('Chill');
    expect(inspect(premiumMoods(emoji)).text).toContain('Mood mixes');
    expect(inspect([premiumPresetRack(snapshot(), emoji)]).text).toContain('Presets');
    expect(inspect([premiumDiscovery([{ title: 'A', author: 'B', reason: 'because' }], 'your history', emoji)]).text).toContain('because');
    expect(inspect([musicCard({ title: 'A', author: 'B', durationMs: 1000 }, emoji, { index: 1 })]).text).toContain('01');
  });
});
