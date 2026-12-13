'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import {
  Bell, Bot, Check, Command, Copy, FileAudio, Gauge, Hash, Loader2, Save, Settings2, ShieldCheck, Smile, Volume2, Wand2
} from 'lucide-react';
import clsx from 'clsx';
import { AppFrame } from '@/components/app-frame';
import { Badge, Card, SectionTitle, SparkleHint } from '@/components/ui';
import { GuildSwitcher, toast } from '@/components/shell';

/**
 * Bot settings screen.
 *
 * Two scopes are shown separately:
 *  - Personal: preferences that follow the Discord user.
 *  - Server: configuration that requires Manage Server (enforced by the bot).
 * Emoji IDs are *always* optional with unicode fallbacks — MELO never hardcodes
 * custom emoji.
 */

export function SettingsView() {
  return (
    <AppFrame>
      <Body />
    </AppFrame>
  );
}

interface Prefs {
  defaultVolume: number;
  autoplay: boolean;
  filterPresetId: string | null;
  theme: string;
}

interface ServerConfig {
  guildId: string;
  requestChannelId: string | null;
  musicChannelIds: string[];
  customEmojis: Record<string, string>;
  announceNowPlaying: boolean;
  twentyFourSeven: boolean;
  restrictToDj: boolean;
}

const EMOJI_SLOTS = ['play', 'pause', 'skip', 'queue', 'heart', 'crown', 'note', 'playlist'] as const;

function Body() {
  const [tab, setTab] = useState<'personal' | 'server' | 'commands'>('personal');
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [savingPrefs, setSavingPrefs] = useState(false);

  useEffect(() => {
    fetch('/api/prefs')
      .then(async (r) => (r.ok ? ((await r.json()) as { prefs: Prefs }) : Promise.reject(new Error('Could not load preferences'))))
      .then((data) => setPrefs(data.prefs))
      .catch(() => setPrefs({ defaultVolume: 80, autoplay: false, filterPresetId: null, theme: 'dark' }));
  }, []);

  const savePrefs = async () => {
    if (!prefs) return;
    setSavingPrefs(true);
    try {
      const response = await fetch('/api/prefs', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ defaultVolume: prefs.defaultVolume, autoplay: prefs.autoplay, filterPresetId: prefs.filterPresetId })
      });
      if (!response.ok) throw new Error('Save failed');
      toast('Preferences saved', 'success');
    } catch (error) {
      toast((error as Error).message, 'error');
    } finally {
      setSavingPrefs(false);
    }
  };

  return (
    <div className="animate-fade-up">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[11px] uppercase tracking-[0.2em] text-violet-300/80">Settings</p>
          <h1 className="mt-1 flex items-center gap-2 text-2xl font-bold tracking-tight text-white">
            <Settings2 size={22} className="text-violet-300" /> Bot settings
          </h1>
        </div>
        <div className="flex items-center gap-1 rounded-xl border border-white/6 bg-black/25 p-1">
          {([
            ['personal', 'Personal'],
            ['server', 'Server'],
            ['commands', 'Commands']
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={clsx('rounded-lg px-3 py-1.5 text-[11.5px] font-medium transition', tab === key ? 'bg-violet-500/20 text-white' : 'text-[var(--color-muted)] hover:text-white')}
            >
              {label}
            </button>
          ))}
        </div>
      </header>

      {tab === 'personal' ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="!p-4">
            <SectionTitle title="Playback defaults" subtitle="Applied to new sessions you start." icon={<Volume2 size={15} className="text-violet-300" />} />
            {!prefs ? (
              <div className="skeleton h-32" />
            ) : (
              <div className="space-y-3">
                <div>
                  <div className="flex justify-between text-[11px]">
                    <span className="text-[var(--color-muted)]">Default volume</span>
                    <span className="font-mono text-zinc-200">{prefs.defaultVolume}%</span>
                  </div>
                  <input type="range" min={10} max={150} step={5} value={prefs.defaultVolume} onChange={(e) => setPrefs({ ...prefs, defaultVolume: Number(e.target.value) })} className="melo-range mt-1.5" style={{ ['--fill' as string]: `${((prefs.defaultVolume - 10) / 140) * 100}%` }} aria-label="Default volume" />
                </div>
                <Toggle label="Autoplay when the queue empties" checked={prefs.autoplay} onChange={(autoplay) => setPrefs({ ...prefs, autoplay })} />
                <label className="block">
                  <span className="text-[11px] font-medium text-[var(--color-muted)]">Default equalizer preset</span>
                  <input value={prefs.filterPresetId ?? ''} onChange={(e) => setPrefs({ ...prefs, filterPresetId: e.target.value.trim() || null })} placeholder="flat" className="input mt-1 w-full" />
                </label>
                <button type="button" className="btn btn-primary w-full !py-2 text-xs" onClick={() => void savePrefs()} disabled={savingPrefs}>
                  {savingPrefs ? <Loader2 size={12} className="spin" /> : <Save size={12} />} Save
                </button>
              </div>
            )}
          </Card>

          <Card className="!p-4">
            <SectionTitle title="Notifications" subtitle="What MELO tells you about." icon={<Bell size={15} className="text-violet-300" />} />
            <ul className="space-y-1.5 text-[11px] text-[var(--color-muted)]">
              {[
                ['Now playing announcements', 'posted to the music channel when configured'],
                ['Queue warnings', 'when your queue is nearly full'],
                ['Session recovery', 'when a restart restored your session'],
                ['Permission problems', 'when MELO lacks “Set Voice Channel Status”']
              ].map(([title, detail]) => (
                <li key={title} className="flex items-start gap-2 rounded-lg border border-white/5 bg-black/20 p-2">
                  <Check size={12} className="mt-0.5 shrink-0 text-emerald-400" />
                  <span>
                    <strong className="text-white">{title}</strong> — {detail}
                  </span>
                </li>
              ))}
            </ul>
            <div className="mt-3">
              <SparkleHint>Notifications are posted by the bot in Discord. The dashboard does not send email or push notifications.</SparkleHint>
            </div>
          </Card>
        </div>
      ) : tab === 'server' ? (
        <ServerTab />
      ) : (
        <CommandsTab />
      )}
    </div>
  );
}

function ServerTab() {
  const [guildId, setGuildId] = useState<string | null>(null);
  const [guilds, setGuilds] = useState<Array<{ id: string; name: string; iconUrl: string | null; active: boolean }>>([]);
  const [config, setConfig] = useState<ServerConfig | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [emojiKey, setEmojiKey] = useState<string>('play');
  const [emojiValue, setEmojiValue] = useState('');

  useEffect(() => {
    fetch('/api/guilds')
      .then(async (r) => (r.ok ? ((await r.json()) as { guilds: Array<{ id: string; name: string; iconUrl: string | null; active: boolean }> }) : { guilds: [] }))
      .then((data) => {
        setGuilds(data.guilds);
        if (data.guilds[0]) setGuildId(data.guilds[0].id);
      })
      .catch(() => setError('Could not load servers'));
  }, []);

  useEffect(() => {
    if (!guildId) return;
    setLoading(true);
    setError(null);
    fetch(`/api/config?guildId=${guildId}`)
      .then(async (r) => {
        if (r.status === 403) throw new Error('You are not a member of that server.');
        if (!r.ok) throw new Error('Could not load server configuration');
        return r.json() as Promise<{ config: ServerConfig }>;
      })
      .then((data) => setConfig(data.config))
      .catch((err: Error) => {
        setError(err.message);
        setConfig(null);
      })
      .finally(() => setLoading(false));
  }, [guildId]);

  const save = async () => {
    if (!config || !guildId) return;
    const response = await fetch('/api/config', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...config, guildId })
    });
    const data = (await response.json()) as { config?: ServerConfig; error?: string };
    if (!response.ok) {
      toast(data.error ?? 'Save failed — Manage Server required', 'error');
      return;
    }
    setConfig(data.config!);
    toast('Server settings saved', 'success');
  };

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card className="!p-4">
        <SectionTitle
          title="Server configuration"
          subtitle="Requires the Manage Server permission."
          icon={<Bot size={15} className="text-violet-300" />}
          action={<GuildSwitcher guilds={guilds} activeId={guildId} onChange={setGuildId} />}
        />
        {error ? (
          <p className="rounded-lg border border-rose-400/25 bg-rose-500/[0.07] px-3 py-2 text-[11px] text-rose-200">{error}</p>
        ) : loading ? (
          <div className="skeleton h-40" />
        ) : !config ? (
          <p className="text-[11px] text-[var(--color-muted)]">Add MELO to a server to configure it.</p>
        ) : (
          <div className="space-y-2">
            <Toggle label="Announce now playing in the music channel" checked={config.announceNowPlaying} onChange={(announceNowPlaying) => setConfig({ ...config, announceNowPlaying })} />
            <Toggle label="Stay connected 24/7" checked={config.twentyFourSeven} onChange={(twentyFourSeven) => setConfig({ ...config, twentyFourSeven })} />
            <Toggle label="Only DJs can use controls" checked={config.restrictToDj} onChange={(restrictToDj) => setConfig({ ...config, restrictToDj })} />
            <label className="block">
              <span className="flex items-center gap-1 text-[11px] font-medium text-[var(--color-muted)]">
                <Hash size={11} /> Music request channel
              </span>
              <input value={config.requestChannelId ?? ''} onChange={(e) => setConfig({ ...config, requestChannelId: e.target.value.trim() || null })} placeholder="channel id" className="input mt-1 w-full" />
            </label>
            <label className="block">
              <span className="flex items-center gap-1 text-[11px] font-medium text-[var(--color-muted)]">
                <Hash size={11} /> Music panel channels (comma separated)
              </span>
              <input
                value={config.musicChannelIds.join(', ')}
                onChange={(e) => setConfig({ ...config, musicChannelIds: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })}
                placeholder="channel ids"
                className="input mt-1 w-full"
              />
            </label>
            <div className="flex justify-end pt-1">
              <button type="button" className="btn btn-primary !py-2 text-xs" onClick={() => void save()}>
                <Save size={12} /> Save server settings
              </button>
            </div>
            <Link href="/servers" className="block pt-1 text-[10.5px] text-violet-300 hover:text-violet-200">
              More server options (DJ roles, fair queue, vote skip) →
            </Link>
          </div>
        )}
      </Card>

      <Card className="!p-4">
        <SectionTitle title="Custom emoji manager" subtitle="Optional IDs — unicode fallbacks are always used when unset." icon={<Smile size={15} className="text-violet-300" />} />
        <div className="flex gap-1.5">
          <select value={emojiKey} onChange={(e) => setEmojiKey(e.target.value)} className="input flex-1" aria-label="Emoji slot">
            {EMOJI_SLOTS.map((slot) => (
              <option key={slot} value={slot} className="bg-[#12121C]">
                {slot}
              </option>
            ))}
          </select>
          <input value={emojiValue} onChange={(e) => setEmojiValue(e.target.value)} placeholder="123456789012345678" className="input flex-1" aria-label="Emoji id" />
          <button
            type="button"
            className="btn btn-primary !px-3 !py-2 text-xs"
            disabled={!config || !/^\d{5,}$/.test(emojiValue.trim())}
            onClick={() => {
              if (!config) return;
              setConfig({ ...config, customEmojis: { ...config.customEmojis, [emojiKey]: emojiValue.trim() } });
              setEmojiValue('');
            }}
          >
            Add
          </button>
        </div>
        <p className="mt-1.5 text-[10px] leading-relaxed text-[var(--color-dim)]">
          MELO validates that an emoji renders before writing it. Invalid or deleted ids automatically fall back to unicode — a broken id
          never breaks a panel.
        </p>
        {config && Object.keys(config.customEmojis).length > 0 ? (
          <ul className="mt-2 space-y-1">
            {Object.entries(config.customEmojis).map(([slot, id]) => (
              <li key={slot} className="flex items-center justify-between rounded-lg border border-white/6 bg-black/20 px-2.5 py-1.5 text-[11px]">
                <span className="text-white">{slot}</span>
                <code className="text-[10px] text-[var(--color-dim)]">{id}</code>
                <button
                  type="button"
                  className="text-[10px] text-rose-300 hover:text-rose-200"
                  onClick={() => {
                    const next = { ...config.customEmojis };
                    delete next[slot];
                    setConfig({ ...config, customEmojis: next });
                  }}
                >
                  remove
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-[10.5px] text-[var(--color-muted)]">No custom emoji configured for this server. Everything uses default MELO marks.</p>
        )}
      </Card>
    </div>
  );
}

function CommandsTab() {
  const groups = [
    {
      title: 'Playback',
      icon: <Command size={13} />,
      commands: ['/play', '/pause', '/resume', '/skip', '/previous', '/stop', '/nowplaying', '/seek', '/volume', '/loop', '/shuffle']
    },
    {
      title: 'Queue & voice',
      icon: <Gauge size={13} />,
      commands: ['/queue', '/clear', '/join', '/leave', '/autoplay', '/save', '/vote', '/dj']
    },
    {
      title: 'Library',
      icon: <Wand2 size={13} />,
      commands: ['/playlist create', '/playlist add', '/playlist play', '/playlist import', '/playlist export', '/favourite', '/history', '/bookmark', '/note']
    },
    {
      title: 'Audio',
      icon: <FileAudio size={13} />,
      commands: ['/equalizer', '/studio', '/lyrics', '/lyrics search', '/discover', '/moods']
    },
    {
      title: 'Account & info',
      icon: <ShieldCheck size={13} />,
      commands: ['/profile', '/stats', '/status', '/settings', '/ping', '/premium', '/help', '/melo', '/developer', '/shortcut']
    }
  ];
  return (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {groups.map((group) => (
        <Card key={group.title} className="!p-4">
          <h2 className="flex items-center gap-2 text-[13px] font-semibold text-white">
            <span className="text-violet-300">{group.icon}</span> {group.title}
          </h2>
          <ul className="mt-2 flex flex-wrap gap-1">
            {group.commands.map((command) => (
              <li key={command} className="rounded-md border border-white/6 bg-black/25 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
                {command}
              </li>
            ))}
          </ul>
        </Card>
      ))}
      <Card className="!p-4 md:col-span-2 xl:col-span-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[12px] font-medium text-white">Need the exact command list?</p>
            <p className="text-[10.5px] text-[var(--color-muted)]">Run /help in Discord — it renders live from the same registry, including cooldowns and DJ requirements.</p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              className="btn btn-ghost !py-1.5 text-xs"
              onClick={async () => {
                await navigator.clipboard.writeText('/help');
                toast('Copied /help', 'success');
              }}
            >
              <Copy size={12} /> Copy /help
            </button>
            <Link href="/developer" className="btn btn-ghost !py-1.5 text-xs">
              Diagnostics
            </Link>
          </div>
        </div>
      </Card>
    </div>
  );
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <label className="flex items-center justify-between rounded-xl border border-white/6 bg-black/20 px-3 py-2">
      <span className="text-[11.5px] text-white">{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={clsx('relative h-5 w-9 shrink-0 rounded-full transition', checked ? 'bg-violet-500' : 'bg-white/12')}
      >
        <span className={clsx('absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all', checked ? 'left-[18px]' : 'left-0.5')} />
      </button>
    </label>
  );
}
