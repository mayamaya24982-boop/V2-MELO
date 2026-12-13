'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { BridgeGuildSummary, PlayerSnapshot } from '@melo/shared';

/** Client-side data hooks: session, guild selection, live player socket. */

export interface SessionUser {
  id: string;
  username: string;
  displayName: string;
  avatar: string | null;
  isPremium: boolean;
}

export function useSession(): { user: SessionUser | null; loading: boolean } {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    fetch('/api/me')
      .then((r) => r.json())
      .then((data: { user: SessionUser | null }) => {
        if (active) setUser(data.user);
      })
      .catch(() => undefined)
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, []);
  return { user, loading };
}

export const ACTIVE_GUILD_KEY = 'melo.activeGuild';

export function useGuilds(): {
  guilds: BridgeGuildSummary[];
  loading: boolean;
  error: string | null;
  bridge: 'online' | 'offline' | null;
  refresh: () => void;
} {
  const [guilds, setGuilds] = useState<BridgeGuildSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [bridge, setBridge] = useState<'online' | 'offline' | null>(null);
  const load = useCallback(() => {
    setLoading(true);
    fetch('/api/guilds')
      .then(async (r) => {
        if (r.status === 401) throw new Error('Sign in with Discord to see your servers.');
        if (!r.ok) throw new Error('Could not load servers.');
        return r.json() as Promise<{ guilds: BridgeGuildSummary[]; bridge: 'online' | 'offline' }>;
      })
      .then((data) => {
        setGuilds(data.guilds);
        setBridge(data.bridge);
        setError(null);
      })
      .catch((err: Error) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);
  useEffect(() => load(), [load]);
  return { guilds, loading, error, bridge, refresh: load };
}

export function useActiveGuild(guilds: BridgeGuildSummary[]): [string | null, (guildId: string) => void] {
  const [guildId, setGuildId] = useState<string | null>(null);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const stored = window.localStorage.getItem(ACTIVE_GUILD_KEY);
    if (stored && guilds.some((g) => g.id === stored)) {
      setGuildId(stored);
      return;
    }
    const active = guilds.find((g) => g.active) ?? guilds[0];
    if (active) setGuildId(active.id);
  }, [guilds]);
  const choose = useCallback((id: string) => {
    setGuildId(id);
    try {
      window.localStorage.setItem(ACTIVE_GUILD_KEY, id);
    } catch {
      // storage may be unavailable in private mode
    }
  }, []);
  return [guildId, choose];
}

export interface LivePlayerState {
  snapshot: PlayerSnapshot | null;
  connected: boolean;
  bridgeOnline: boolean;
  error: string | null;
  send: (action: string, params?: Record<string, unknown>) => Promise<{ ok: boolean; message: string }>;
  refresh: () => void;
}

/**
 * Live player state.
 * - initial snapshot through /api/player
 * - realtime updates over /ws (cookie-authenticated proxy to the bot)
 * - a 1s local clock advances the progress bar between server updates so the
 *   bar tracks real playback instead of jumping every heartbeat.
 */
export function useLivePlayer(guildId: string | null): LivePlayerState & { positionMs: number } {
  const [snapshot, setSnapshot] = useState<PlayerSnapshot | null>(null);
  const [connected, setConnected] = useState(false);
  const [bridgeOnline, setBridgeOnline] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const baseRef = useRef<{ position: number; at: number }>({ position: 0, at: 0 });
  const socketRef = useRef<WebSocket | null>(null);

  const applySnapshot = useCallback((next: PlayerSnapshot | null) => {
    setSnapshot(next);
    if (next) baseRef.current = { position: next.positionMs, at: Date.now() };
  }, []);

  const refresh = useCallback(() => {
    if (!guildId) return;
    fetch(`/api/player?guildId=${guildId}`)
      .then(async (r) => {
        if (r.status === 401) throw new Error('Sign in to control playback.');
        if (!r.ok) throw new Error('Player unavailable');
        return r.json() as Promise<{ snapshot: PlayerSnapshot | null; bridge: string }>;
      })
      .then((data) => {
        applySnapshot(data.snapshot);
        setBridgeOnline(data.bridge === 'online');
        setError(null);
      })
      .catch((e: Error) => setError(e.message));
  }, [applySnapshot, guildId]);

  useEffect(() => {
    if (!guildId) return;
    applySnapshot(null);
    refresh();
    const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
    const socket = new WebSocket(`${protocol}://${window.location.host}/ws`);
    socketRef.current = socket;
    socket.onopen = () => {
      setConnected(true);
      socket.send(JSON.stringify({ type: 'subscribe', guildId }));
    };
    socket.onmessage = (event) => {
      try {
        const message = JSON.parse(String(event.data)) as { type: string; guildId?: string; snapshot?: PlayerSnapshot; status?: string; message?: string };
        if (message.type === 'proxy' && message.status === 'offline') setBridgeOnline(false);
        if (message.guildId && message.guildId !== guildId) return;
        if (message.type === 'subscribed' && message.snapshot !== undefined) applySnapshot(message.snapshot ?? null);
        if (message.type === 'player' && message.snapshot) applySnapshot(message.snapshot);
        if (message.type === 'left-voice') applySnapshot(null);
        if (message.type === 'error' && message.message) setError(message.message);
      } catch {
        // ignore malformed frames
      }
    };
    socket.onclose = () => setConnected(false);
    socket.onerror = () => setConnected(false);
    const heartbeat = window.setInterval(() => {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'ping', at: Date.now() }));
    }, 25_000);
    return () => {
      window.clearInterval(heartbeat);
      socket.close();
      socketRef.current = null;
    };
  }, [applySnapshot, guildId, refresh]);

  useEffect(() => {
    const clock = window.setInterval(() => setTick((t) => t + 1), 1000);
    return () => window.clearInterval(clock);
  }, []);

  const send = useCallback(
    async (action: string, params: Record<string, unknown> = {}) => {
      if (!guildId) return { ok: false, message: 'Select a server first.' };
      try {
        const response = await fetch('/api/player', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ guildId, action, params })
        });
        const data = (await response.json()) as { ok?: boolean; message?: string; snapshot?: PlayerSnapshot | null };
        if (data.snapshot !== undefined) applySnapshot(data.snapshot ?? null);
        else refresh();
        return { ok: data.ok ?? response.ok, message: data.message ?? (response.ok ? 'Done' : 'Action failed') };
      } catch {
        return { ok: false, message: 'Network error — the music service may be offline.' };
      }
    },
    [applySnapshot, guildId, refresh]
  );

  const playing = snapshot?.status === 'playing' && !snapshot?.paused;
  const projected = baseRef.current.position + (playing ? Date.now() - baseRef.current.at : 0);
  const positionMs = snapshot ? Math.min(snapshot.durationMs > 0 ? snapshot.durationMs : Number.MAX_SAFE_INTEGER, Math.max(0, projected)) : 0;
  void tick;

  return { snapshot, connected, bridgeOnline, error, send, refresh, positionMs };
}

/** Debounced value helper for search inputs. */
export function useDebounced<T>(value: T, delay = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}
