'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  AudioWaveform, Check, Gauge, Info, Loader2, Mic2, RotateCw, Sparkles, Timer, Waves, Wind, Zap, Radio
} from 'lucide-react';
import { DEFAULT_EFFECTS, computeAntiClipPreamp, type AudioEffectState, type FilterConfig } from '@melo/shared';
import clsx from 'clsx';
import { AppFrame, usePlayerContext } from '@/components/app-frame';
import { Badge, Card, EqualizerBars, ErrorState, SectionTitle, SparkleHint } from '@/components/ui';
import { GuildSwitcher, toast } from '@/components/shell';
import { describeConfig } from '@/lib/audio-labels';

/**
 * Audio Studio — effects that go beyond the 15 bands.
 *
 * Every control maps to a Lavalink v4 audio filter and is sent inside one
 * `FilterConfig` payload. The preview panel visualises the *effect settings*
 * (it is not a fake spectrum analyser of the audio stream — it animates from
 * the real playback state: paused tracks freeze it).
 */

type TimescaleMode = 'off' | 'nightcore' | 'vaporwave' | 'custom';

interface StudioState {
  timescaleMode: TimescaleMode;
  speed: number;
  pitch: number;
  rate: number;
  tremoloOn: boolean;
  tremoloFrequency: number;
  tremoloDepth: number;
  vibratoOn: boolean;
  vibratoFrequency: number;
  vibratoDepth: number;
  rotationOn: boolean;
  rotationHz: number;
  lowPassOn: boolean;
  lowPassSmoothing: number;
  karaokeOn: boolean;
  karaokeLevel: number;
  channelMixOn: boolean;
  channelMix: { leftToLeft: number; leftToRight: number; rightToLeft: number; rightToRight: number };
  distortionOn: boolean;
  distortionDrive: number;
}

const DEFAULTS: StudioState = {
  timescaleMode: 'off',
  speed: 1,
  pitch: 1,
  rate: 1,
  tremoloOn: false,
  tremoloFrequency: 4,
  tremoloDepth: 0.6,
  vibratoOn: false,
  vibratoFrequency: 5,
  vibratoDepth: 0.5,
  rotationOn: false,
  rotationHz: 0.2,
  lowPassOn: false,
  lowPassSmoothing: 12,
  karaokeOn: false,
  karaokeLevel: 1,
  channelMixOn: false,
  channelMix: { leftToLeft: 1, leftToRight: 0, rightToLeft: 0, rightToRight: 1 },
  distortionOn: false,
  distortionDrive: 0.3
};

function stateToEffects(state: StudioState): AudioEffectState {
  const timescale =
    state.timescaleMode === 'nightcore'
      ? { speed: 1.25, pitch: 1.3, rate: 1 }
      : state.timescaleMode === 'vaporwave'
        ? { speed: 0.8, pitch: 0.8, rate: 1 }
        : state.timescaleMode === 'custom'
          ? { speed: state.speed, pitch: state.pitch, rate: state.rate }
          : null;
  return {
    ...DEFAULT_EFFECTS,
    timescale,
    nightcore: state.timescaleMode === 'nightcore',
    vaporwave: state.timescaleMode === 'vaporwave',
    tremolo: state.tremoloOn ? { frequency: state.tremoloFrequency, depth: state.tremoloDepth } : null,
    vibrato: state.vibratoOn ? { frequency: state.vibratoFrequency, depth: state.vibratoDepth } : null,
    rotation: state.rotationOn ? { rotationHz: state.rotationHz } : null,
    lowPass: state.lowPassOn ? { smoothing: state.lowPassSmoothing } : null,
    karaoke: state.karaokeOn,
    channelMix: state.channelMixOn ? state.channelMix : null,
    distortion: state.distortionOn
      ? { sinOffset: 0, sinScale: state.distortionDrive, cosOffset: 0, cosScale: state.distortionDrive, tanOffset: 0, tanScale: state.distortionDrive, offset: 0, scale: 1 }
      : null
  };
}

function effectsToState(effects: AudioEffectState): StudioState {
  const timescaleMode: TimescaleMode = effects.nightcore ? 'nightcore' : effects.vaporwave ? 'vaporwave' : effects.timescale ? 'custom' : 'off';
  return {
    ...DEFAULTS,
    timescaleMode,
    speed: effects.timescale?.speed ?? 1,
    pitch: effects.timescale?.pitch ?? 1,
    rate: effects.timescale?.rate ?? 1,
    tremoloOn: Boolean(effects.tremolo),
    tremoloFrequency: effects.tremolo?.frequency ?? 4,
    tremoloDepth: effects.tremolo?.depth ?? 0.6,
    vibratoOn: Boolean(effects.vibrato),
    vibratoFrequency: effects.vibrato?.frequency ?? 5,
    vibratoDepth: effects.vibrato?.depth ?? 0.5,
    rotationOn: Boolean(effects.rotation),
    rotationHz: effects.rotation?.rotationHz ?? 0.2,
    lowPassOn: Boolean(effects.lowPass),
    lowPassSmoothing: effects.lowPass?.smoothing ?? 12,
    karaokeOn: effects.karaoke,
    channelMixOn: Boolean(effects.channelMix),
    channelMix: effects.channelMix ?? DEFAULTS.channelMix,
    distortionOn: Boolean(effects.distortion),
    distortionDrive: effects.distortion?.sinScale ?? 0.3
  };
}

export function StudioView() {
  return (
    <AppFrame>
      <Body />
    </AppFrame>
  );
}

function Body() {
  const player = usePlayerContext();
  const snapshot = player.snapshot;
  const [state, setState] = useState<StudioState>(DEFAULTS);
  const [applying, setApplying] = useState(false);

  useEffect(() => {
    if (!snapshot) return;
    setState(effectsToState({ ...DEFAULT_EFFECTS, ...snapshot.filters.effects }));
  }, [snapshot?.guildId, snapshot?.filters.presetId]); // eslint-disable-line react-hooks/exhaustive-deps

  const effects = useMemo(() => stateToEffects(state), [state]);
  const bands = snapshot?.filters.bands ?? [];
  const preamp = computeAntiClipPreamp(bands, effects);
  const update = (patch: Partial<StudioState>) => setState((prev) => ({ ...prev, ...patch }));

  const apply = async () => {
    if (!snapshot) {
      toast('Start a session in Discord first (/join), then apply effects.', 'error');
      return;
    }
    setApplying(true);
    const config: FilterConfig = {
      enabled: true,
      bands: snapshot.filters.bands,
      effects,
      preamp,
      presetId: null
    };
    try {
      const result = await player.send('apply-filters', { filters: config });
      if (!result.ok) throw new Error(result.message);
      toast('Studio effects applied to the server stream', 'success');
    } catch (error) {
      toast((error as Error).message, 'error');
    } finally {
      setApplying(false);
    }
  };

  const reset = async () => {
    setState(DEFAULTS);
    if (!snapshot) return;
    setApplying(true);
    try {
      const result = await player.send('apply-filters', {
        filters: { enabled: true, bands: snapshot.filters.bands, effects: { ...DEFAULT_EFFECTS }, preamp: 1, presetId: null }
      });
      toast(result.ok ? 'Effects cleared' : result.message, result.ok ? 'success' : 'error');
    } finally {
      setApplying(false);
    }
  };

  const activeCount = [
    state.timescaleMode !== 'off',
    state.tremoloOn,
    state.vibratoOn,
    state.rotationOn,
    state.lowPassOn,
    state.karaokeOn,
    state.channelMixOn,
    state.distortionOn
  ].filter(Boolean).length;

  return (
    <div className="animate-fade-up">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[11px] uppercase tracking-[0.2em] text-violet-300/80">Audio Studio</p>
          <h1 className="mt-1 flex items-center gap-2 text-2xl font-bold tracking-tight text-white">
            <AudioWaveform size={22} className="text-violet-300" /> Effects rack
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <GuildSwitcher guilds={player.guilds} activeId={player.activeGuildId} onChange={player.setActiveGuild} />
          <Badge tone={activeCount ? 'violet' : 'neutral'}>{activeCount} active</Badge>
          <button type="button" className="btn btn-ghost !py-1.5 text-xs" onClick={() => void reset()} disabled={applying}>
            Clear all
          </button>
          <button type="button" className="btn btn-primary !py-1.5 text-xs" onClick={() => void apply()} disabled={applying}>
            {applying ? <Loader2 size={13} className="spin" /> : <Check size={13} />} Apply to server
          </button>
        </div>
      </header>

      <div className="mb-4 flex items-start gap-2 rounded-xl border border-amber-400/20 bg-amber-500/[0.06] px-3 py-2.5 text-[11px] leading-relaxed text-amber-200/90">
        <Info size={14} className="mt-0.5 shrink-0" />
        <span>
          Effects are processed by the Lavalink node on the <strong className="text-amber-100">shared server stream</strong>. They combine
          with whatever equalizer curve is active. Applying is atomic — one payload replaces the previous effect set.
        </span>
      </div>

      {!snapshot ? (
        <div className="mb-4">
          <ErrorState
            title="No session to preview"
            description="The controls work as a draft designer. Join a voice channel and run /join in Discord to apply them live."
          />
        </div>
      ) : null}

      {/* Preview strip */}
      <Card className="mb-4 overflow-hidden !p-0">
        <div className="relative flex flex-wrap items-center gap-4 bg-[radial-gradient(600px_200px_at_10%_0%,rgba(139,92,246,0.18),transparent_70%)] p-4">
          <div className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl border border-violet-400/25 bg-violet-500/10 text-violet-300">
            <Radio size={22} className={snapshot && !snapshot.paused ? 'animate-pulse' : ''} />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[10px] uppercase tracking-[0.16em] text-[var(--color-dim)]">Studio monitor</p>
            <p className="truncate text-[13px] font-medium text-white">
              {snapshot?.current?.info.title ?? 'No track loaded'}
            </p>
            <p className="truncate text-[10.5px] text-[var(--color-muted)]">{snapshot ? describeConfig({ enabled: true, bands, effects, preamp, presetId: null }) : 'Draft configuration'}</p>
          </div>
          <div className="w-full max-w-[220px]">
            <EqualizerBars paused={!snapshot || snapshot.paused} bars={16} />
          </div>
          <div className="flex gap-3 text-[10px] text-[var(--color-dim)]">
            <span>preamp {preamp.toFixed(2)}×</span>
            <span>bands {bands.length || 15}</span>
            <span>{state.timescaleMode}</span>
          </div>
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
        {/* Timescale */}
        <Card className="!p-4">
          <SectionTitle title="Timescale" subtitle="Speed, pitch and playback rate" icon={<Gauge size={15} className="text-violet-300" />} />
          <div className="mb-3 grid grid-cols-2 gap-1.5">
            {(['off', 'nightcore', 'vaporwave', 'custom'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => update({ timescaleMode: mode })}
                className={clsx(
                  'rounded-xl border px-2 py-1.5 text-[11px] capitalize transition',
                  state.timescaleMode === mode ? 'border-violet-400/45 bg-violet-500/15 text-white' : 'border-white/6 bg-black/20 text-[var(--color-muted)] hover:text-white'
                )}
              >
                {mode}
              </button>
            ))}
          </div>
          <div className={clsx('space-y-2 transition', state.timescaleMode !== 'custom' && 'pointer-events-none opacity-40')}>
            <Slider label="Speed" value={state.speed} min={0.5} max={2} step={0.05} onChange={(speed) => update({ speed })} />
            <Slider label="Pitch" value={state.pitch} min={0.5} max={2} step={0.05} onChange={(pitch) => update({ pitch })} />
            <Slider label="Rate" value={state.rate} min={0.5} max={2} step={0.05} onChange={(rate) => update({ rate })} />
          </div>
          <p className="mt-2 text-[9.5px] leading-relaxed text-[var(--color-dim)]">
            Nightcore = 1.25× speed / 1.3× pitch. Vaporwave = 0.8× / 0.8×. Custom lets you separate them.
          </p>
        </Card>

        {/* Modulation */}
        <Card className="!p-4">
          <SectionTitle title="Modulation" subtitle="Tremolo, vibrato and rotation" icon={<Waves size={15} className="text-violet-300" />} />
          <div className="space-y-2">
            <SwitchRow label="Tremolo" hint="Amplitude wobble" checked={state.tremoloOn} onChange={(tremoloOn) => update({ tremoloOn })} />
            {state.tremoloOn ? (
              <div className="space-y-1.5 rounded-lg border border-white/5 bg-black/20 p-2">
                <Slider label="Frequency (Hz)" value={state.tremoloFrequency} min={1} max={14} step={0.5} onChange={(tremoloFrequency) => update({ tremoloFrequency })} />
                <Slider label="Depth" value={state.tremoloDepth} min={0.1} max={1} step={0.05} onChange={(tremoloDepth) => update({ tremoloDepth })} />
              </div>
            ) : null}
            <SwitchRow label="Vibrato" hint="Pitch wobble" checked={state.vibratoOn} onChange={(vibratoOn) => update({ vibratoOn })} />
            {state.vibratoOn ? (
              <div className="space-y-1.5 rounded-lg border border-white/5 bg-black/20 p-2">
                <Slider label="Frequency (Hz)" value={state.vibratoFrequency} min={1} max={14} step={0.5} onChange={(vibratoFrequency) => update({ vibratoFrequency })} />
                <Slider label="Depth" value={state.vibratoDepth} min={0.1} max={1} step={0.05} onChange={(vibratoDepth) => update({ vibratoDepth })} />
              </div>
            ) : null}
            <SwitchRow label="8D rotation" hint="Spins the stereo field" checked={state.rotationOn} onChange={(rotationOn) => update({ rotationOn })} />
            {state.rotationOn ? (
              <div className="rounded-lg border border-white/5 bg-black/20 p-2">
                <Slider label="Rotation speed (Hz)" value={state.rotationHz} min={0.05} max={1} step={0.05} onChange={(rotationHz) => update({ rotationHz })} />
              </div>
            ) : null}
          </div>
        </Card>

        {/* Tone shaping */}
        <Card className="!p-4">
          <SectionTitle title="Tone shaping" subtitle="Filters that change the tone colour" icon={<Wind size={15} className="text-violet-300" />} />
          <div className="space-y-2">
            <SwitchRow label="Karaoke" hint="Removes centre-panned vocals" checked={state.karaokeOn} onChange={(karaokeOn) => update({ karaokeOn })} />
            {state.karaokeOn ? (
              <div className="rounded-lg border border-white/5 bg-black/20 p-2">
                <Slider label="Cancellation level" value={state.karaokeLevel} min={0.3} max={1} step={0.1} onChange={(karaokeLevel) => update({ karaokeLevel })} />
              </div>
            ) : null}
            <SwitchRow label="Low-pass" hint="Muffled, underwater tone" checked={state.lowPassOn} onChange={(lowPassOn) => update({ lowPassOn })} />
            {state.lowPassOn ? (
              <div className="rounded-lg border border-white/5 bg-black/20 p-2">
                <Slider label="Smoothing" value={state.lowPassSmoothing} min={1} max={20} step={1} onChange={(lowPassSmoothing) => update({ lowPassSmoothing })} />
              </div>
            ) : null}
            <SwitchRow label="Distortion" hint="Soft saturation drive" checked={state.distortionOn} onChange={(distortionOn) => update({ distortionOn })} />
            {state.distortionOn ? (
              <div className="rounded-lg border border-white/5 bg-black/20 p-2">
                <Slider label="Drive" value={state.distortionDrive} min={0.05} max={1} step={0.05} onChange={(distortionDrive) => update({ distortionDrive })} />
              </div>
            ) : null}
          </div>
        </Card>

        {/* Channel mix */}
        <Card className="!p-4 lg:col-span-2 xl:col-span-1">
          <SectionTitle title="Channel mix" subtitle="Rewrite the stereo matrix" icon={<RotateCw size={15} className="text-violet-300" />} />
          <SwitchRow label="Enable channel mix" hint="Custom left/right routing" checked={state.channelMixOn} onChange={(channelMixOn) => update({ channelMixOn })} />
          <div className={clsx('mt-3 grid grid-cols-2 gap-2', !state.channelMixOn && 'pointer-events-none opacity-40')}>
            {([
              ['leftToLeft', 'L → L'],
              ['leftToRight', 'L → R'],
              ['rightToLeft', 'R → L'],
              ['rightToRight', 'R → R']
            ] as const).map(([key, label]) => (
              <Slider
                key={key}
                label={label}
                value={state.channelMix[key]}
                min={0}
                max={1}
                step={0.05}
                onChange={(value) => update({ channelMix: { ...state.channelMix, [key]: value } })}
              />
            ))}
          </div>
          <div className="mt-3 space-y-1.5">
            <button type="button" className="btn btn-ghost w-full !py-1.5 text-[11px]" onClick={() => update({ channelMix: { leftToLeft: 0, leftToRight: 1, rightToLeft: 1, rightToRight: 0 } })}>
              Swap channels
            </button>
            <button type="button" className="btn btn-ghost w-full !py-1.5 text-[11px]" onClick={() => update({ channelMix: { leftToLeft: 0.5, leftToRight: 0.5, rightToLeft: 0.5, rightToRight: 0.5 } })}>
              Mono fold
            </button>
            <button type="button" className="btn btn-ghost w-full !py-1.5 text-[11px]" onClick={() => update({ channelMix: { leftToLeft: 0, leftToRight: 0.7, rightToLeft: 0.7, rightToRight: 0 } })}>
              Wide (karaoke aid)
            </button>
          </div>
        </Card>

        {/* Singer / companion */}
        <Card className="!p-4">
          <SectionTitle title="Vocal tools" subtitle="Karaoke-first helpers" icon={<Mic2 size={15} className="text-violet-300" />} />
          <ul className="space-y-2 text-[11px] leading-relaxed text-[var(--color-muted)]">
            <li className="flex gap-2">
              <span className="mt-0.5 text-violet-300"><Zap size={12} /></span>
              <span><strong className="text-white">Instant karaoke:</strong> enable Karaoke + Wide channel mix, then apply. Vocals drop to the centre where cancellation works best.</span>
            </li>
            <li className="flex gap-2">
              <span className="mt-0.5 text-violet-300"><Sparkles size={12} /></span>
              <span><strong className="text-white">Sing-along:</strong> open the lyrics page while a track plays; lines highlight in time with the audio node position.</span>
            </li>
            <li className="flex gap-2">
              <span className="mt-0.5 text-violet-300"><Timer size={12} /></span>
              <span><strong className="text-white">Personal monitoring:</strong> a browser companion player that processes <em>only your</em> headphones is a documented experimental feature — it cannot change what others hear. See Developer → roadmap.</span>
            </li>
          </ul>
          <div className="mt-3">
            <SparkleHint>Studio settings are persisted per session and survive bot restarts via the session snapshot.</SparkleHint>
          </div>
        </Card>

        {/* Anti-clip + limits */}
        <Card className="!p-4">
          <SectionTitle title="Signal safety" subtitle="Anti-clipping and node limits" icon={<Check size={15} className="text-emerald-400" />} />
          <div className="space-y-2 text-[11px]">
            <div className="flex items-center justify-between rounded-lg border border-white/6 bg-black/20 px-2.5 py-2">
              <span className="text-[var(--color-muted)]">Anti-clip preamp</span>
              <span className="font-mono text-emerald-300">{preamp.toFixed(2)}×</span>
            </div>
            <div className="flex items-center justify-between rounded-lg border border-white/6 bg-black/20 px-2.5 py-2">
              <span className="text-[var(--color-muted)]">Active effects</span>
              <span className="font-mono text-violet-200">{activeCount}</span>
            </div>
            <div className="flex items-center justify-between rounded-lg border border-white/6 bg-black/20 px-2.5 py-2">
              <span className="text-[var(--color-muted)]">Session</span>
              <span className="font-mono text-zinc-300">{snapshot ? snapshot.guildName : 'none'}</span>
            </div>
          </div>
          <p className="mt-2 text-[9.5px] leading-relaxed text-[var(--color-dim)]">
            Lavalink applies filters server-side; extreme combinations can increase CPU on the audio node. MELO caps values to safe ranges
            and keeps a single atomic payload so the stream never glitches mid-change.
          </p>
        </Card>
      </div>
    </div>
  );
}

function Slider({ label, value, min, max, step, onChange }: { label: string; value: number; min: number; max: number; step: number; onChange: (value: number) => void }) {
  return (
    <label className="block">
      <span className="flex items-center justify-between text-[10.5px] text-[var(--color-muted)]">
        {label}
        <span className="font-mono text-[10px] text-zinc-300">{Number.isInteger(step) ? value : value.toFixed(2)}</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="melo-range mt-1"
        style={{ ['--fill' as string]: `${((value - min) / (max - min)) * 100}%` }}
        aria-label={label}
      />
    </label>
  );
}

function SwitchRow({ label, hint, checked, onChange }: { label: string; hint: string; checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-2 rounded-lg border border-white/5 bg-black/15 px-2.5 py-1.5">
      <div className="min-w-0">
        <p className="text-[11px] font-medium text-white">{label}</p>
        <p className="text-[9.5px] text-[var(--color-dim)]">{hint}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={clsx('relative h-4.5 w-8 shrink-0 rounded-full transition', checked ? 'bg-violet-500' : 'bg-white/12')}
        style={{ height: 18, width: 32 }}
      >
        <span className={clsx('absolute top-0.5 h-3.5 w-3.5 rounded-full bg-white transition-all', checked ? 'left-[15px]' : 'left-0.5')} style={{ height: 14, width: 14 }} />
      </button>
    </div>
  );
}
