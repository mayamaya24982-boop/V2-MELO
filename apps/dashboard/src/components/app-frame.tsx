'use client';

import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import clsx from 'clsx';
import { MobileNav, Sidebar, ToastViewport } from './shell';
import { PlayerBar } from './player-bar';
import { useActiveGuild, useGuilds, useLivePlayer } from '@/lib/hooks';

/**
 * Authenticated application frame.
 *
 * One instance owns the live player state (single WebSocket per tab) and
 * exposes it through context so the bottom player bar and every page stay in
 * sync instead of each opening its own socket.
 */

import { createContext, useContext } from 'react';
import type { BridgeGuildSummary } from '@melo/shared';
import type { LivePlayerState } from '@/lib/hooks';

export interface PlayerContextValue extends LivePlayerState {
  positionMs: number;
  guilds: BridgeGuildSummary[];
  guildsLoading: boolean;
  guildsError: string | null;
  activeGuildId: string | null;
  setActiveGuild: (id: string) => void;
  refreshGuilds: () => void;
}

const PlayerContext = createContext<PlayerContextValue | null>(null);

export function usePlayerContext(): PlayerContextValue {
  const context = useContext(PlayerContext);
  if (!context) throw new Error('usePlayerContext must be used inside <AppFrame>');
  return context;
}

/** Pages that manage their own layout (studio, player) can still read state. */
export const MaybePlayerContext = PlayerContext;

export function AppFrame({ children, bare }: { children: ReactNode; bare?: boolean }) {
  const pathname = usePathname();
  const { guilds, loading: guildsLoading, error: guildsError, refresh: refreshGuilds } = useGuilds();
  const [activeGuildId, setActiveGuild] = useActiveGuild(guilds);
  const live = useLivePlayer(activeGuildId);
  const hasPlayer = Boolean(live.snapshot?.current);
  const isPlayerPage = pathname === '/player';

  const value: PlayerContextValue = {
    ...live,
    guilds,
    guildsLoading,
    guildsError,
    activeGuildId,
    setActiveGuild,
    refreshGuilds
  };

  return (
    <PlayerContext.Provider value={value}>
      <div className="melo-shell flex min-h-screen">
        <Sidebar />
        <div className="flex min-h-screen min-w-0 flex-1 flex-col">
          <MobileNav />
          <main className={clsx('mx-auto w-full max-w-[1560px] flex-1 px-4 pb-40 pt-5 sm:px-6 lg:pt-7', hasPlayer && !isPlayerPage ? 'pb-44' : 'pb-24')}>
            {children}
          </main>
          {!bare ? <PlayerBar snapshot={live.snapshot} positionMs={live.positionMs} send={live.send} online={live.bridgeOnline} /> : null}
        </div>
        <ToastViewport />
      </div>
    </PlayerContext.Provider>
  );
}
