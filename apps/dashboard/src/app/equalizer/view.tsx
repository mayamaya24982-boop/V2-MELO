'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Check, Info, Loader2, RotateCcw, Save, SlidersHorizontal, Sparkles, Trash2, Users, Waves, Zap
} from 'lucide-react';
import {
  DEFAULT_EFFECTS, EQ_FREQUENCIES, EQ_FREQUENCY_LABELS, FILTER_PRESETS, FLAT_BANDS, computeAntiClipPreamp,
  presetToFilterConfig, type AudioEffectState, type FilterConfig, type PresetRecord
} from '@melo/shared';
import clsx from 'clsx';
import { AppFrame, usePlayerContext } from '@/components/app-frame';
import { Badge, Card, ErrorState, SectionTitle, Skeleton, SparkleHint } from '@/components/ui';
import { GuildSwitcher, toast } from '@/components/shell';
import { describeConfig } from '@/lib/audio-labels';

/**
 * Equalizer screen.
 *
 * The bands are real Lavalink equalizer gains applied to the server audio
 * stream, so every listener in the voice channel hears them. That is stated in
 * the UI in three places (banner, tooltip, save dialog) — MELO never claims it
 * changes an individual user's Discord client audio.
 */

const CATEGORY_LABEL: Record<string, string> = {
  equalizer: 'EQ curves',
  effect: 'Effects',
  signature: 'MELO signatures'
};

export function EqualizerView() {
  return (
    <AppFrame>
      <Body />
    </AppFrame>
  );
}

function Body() {
  const player = usePlayerContext();
  const snapshot = player.snapshot;
  const [bands, setBands] = useState<number[]>(FLAT_BANDS);
  const [effects, setEffects] = useState<AudioEffectState>(DEFAULT_EFFECTS);
  const [activePreset, setActivePreset] = useState<string | null>(null);
  const [pendingPreset, setPendingPreset] = useState<string | null>(null);
  const [savedPresets, setSavedPresets] = useState<PresetRecord[] | null>(null);
  const [applying, setApplying] = useState(false);
  const [presetName, setPresetName] = useState('');
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  // adopt the live filter state when the session loads (or changes server)
  useEffect(() => {
    if (!snapshot) return;
    setBands(snapshot.filters.bands.length === EQ_FREQUENCIES.length ? [...snapshot.filters.bands] : FLAT_BANDS);
    setEffects({ ...DEFAULT_EFFECTS, ...snapshot.filters.effects });
    setActivePreset(snapshot.filters.presetId ?? null);
    setDirty(false);
  }, [snapshot?.guildId, snapshot?.filters.presetId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    fetch('/api/presets')
      .then(async (r) => {
        if (!r.ok) throw new Error('presets unavailable');
        return r.json() as Promise<{ saved: PresetRecord[] }>;
      })
      .then((data) => setSavedPresets(data.saved))
      .catch(() => setSavedPresets([]));
  }, []);

  const preamp = useMemo(() => computeAntiClipPreamp(bands, effects), [bands, effects]);
  const maxBoost = Math.max(0, ...bands);
  const clipping = maxBoost > 0 && preamp < 0.9;

  const changeBand = (index: number, value: number) => {
    setBands((prev) => prev.map((current, i) => (i === index ? value : current)));
    setActivePreset(null);
    setDirty(true);
  };

  const applyConfig = async (config: FilterConfig, label: string) => {
    if (!snapshot) {
      toast('Start a session first — the equalizer needs an active player.', 'error');
      return;
    }
    setApplying(true);
    try {
      const result = await player.send('apply-filters', { filters: config });
      if (!result.ok) throw new Error(result.message);
      setActivePreset(config.presetId ?? null);
      setDirty(false);
      toast(`${label} applied to the server stream`, 'success');
    } catch (error) {
      toast((error as Error).message, 'error');
    } finally {
      setApplying(false);
    }
  };

  const applyBands = () =>
    applyConfig(
      {
        enabled: true,
        bands,
        effects,
        preamp,
        presetId: activePreset
      },
      activePreset ? (FILTER_PRESETS.find((p) => p.id === activePreset)?.name ?? 'Custom curve') : 'Custom curve'
    );

  const choosePreset = (presetId: string) => {
    const preset = FILTER_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setBands([...preset.bands]);
    setEffects({ ...DEFAULT_EFFECTS, ...(preset.effects ?? {}) });
    setActivePreset(preset.id);
    setDirty(true);
    setPendingPreset(preset.id);
    void applyConfig(presetToFilterConfig(preset), preset.name);
  };

  const savePreset = async () => {
    if (presetName.trim().length < 2) {
      toast('Preset name needs at least 2 characters', 'error');
      return;
    }
    setSaving(true);
    try {
      const response = await fetch('/api/presets', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: presetName.trim(), bands, effects, preamp: 1, isPublic: false })
      });
      const data = (await response.json()) as { preset?: PresetRecord; error?: string };
      if (!response.ok) throw new Error(data.error ?? 'Save failed');
      setSavedPresets((prev) => [data.preset!, ...(prev ?? [])]);
      setPresetName('');
      toast('Preset saved to your profile', 'success');
    } catch (error) {
      toast((error as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const deletePreset = async (preset: PresetRecord) => {
    const response = await fetch('/api/presets', {
      method: 'DELETE',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: preset.id }),
    });
    if (response.ok) {
      setSavedPresets((prev) => prev?.filter((p) => p.id !== preset.id) ?? null);
      toast('Preset deleted', 'success');
    } else {
      toast('Could not delete preset', 'error');
    }
  };

  const applySaved = (preset: PresetRecord) =>
    applyConfig(
      {
        enabled: true,
        bands: preset.bands.length === EQ_FREQUENCIES.length ? preset.bands : FLAT_BANDS,
        effects: { ...DEFAULT_EFFECTS, ...(preset.effects as Partial<AudioEffectState>) },
        preamp: preset.preamp,
        presetId: preset.id
      },
      preset.name
    );

  if (player.guildsLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-72" />
        <Skeleton className="h-40" />
      </div>
    );
  }

  return (
    <div className="animate-fade-up">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[11px] uppercase tracking-[0.2em] text-violet-300/80">Audio Studio</p>
          <h1 className="mt-1 flex items-center gap-2 text-2xl font-bold tracking-tight text-white">
            <SlidersHorizontal size={22} className="text-violet-300" /> 15-band Equalizer
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <GuildSwitcher guilds={player.guilds} activeId={player.activeGuildId} onChange={player.setActiveGuild} />
          <button type="button" className="btn btn-ghost !py-1.5 text-xs" onClick={() => { setBands(FLAT_BANDS); setEffects(DEFAULT_EFFECTS); setActivePreset('flat'); setDirty(true); void applyConfig(presetToFilterConfig(FILTER_PRESETS[0]!), 'Flat'); }}>
            <RotateCcw size={13} /> Reset
          </button>
        </div>
      </header>

      <div className="mb-4 flex items-start gap-2 rounded-xl border border-amber-400/20 bg-amber-500/[0.06] px-3 py-2.5 text-[11px] leading-relaxed text-amber-200/90">
        <Info size={14} className="mt-0.5 shrink-0" />
        <span>
          <strong className="text-amber-100">Shared server-stream processing.</strong> These gains are applied by the audio node to the
          stream MELO sends to the voice channel — everyone in that channel hears the same curve. Discord does not expose per-listener
          audio processing to bots, so MELO cannot change only your headphones. Personal presets below store <em>your</em> curves
          and apply them to the shared stream when you save them.
        </span>
      </div>

      {!snapshot ? (
        <ErrorState
          title="No active session"
          description="The equalizer needs a player. Join a voice channel in Discord and run /join (or start a track), then come back — the sliders stay interactive so you can design a curve first."
        />
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[1.75fr_1fr]">
        <div className="space-y-4">
          <Card className="!p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-[14px] font-semibold text-white">Graphic EQ</h2>
                <p className="text-[10.5px] text-[var(--color-dim)]">25 Hz → 16 kHz · ±12 dB · 15 bands</p>
              </div>
              <div className="flex items-center gap-2">
                {activePreset ? <Badge tone="violet">{FILTER_PRESETS.find((p) => p.id === activePreset)?.name ?? 'Custom'}</Badge> : null}
                {dirty ? <Badge tone="yellow">unsaved changes</Badge> : <Badge tone="green"><Check size={9} /> synced</Badge>}
              </div>
            </div>

            <div className="relative overflow-x-auto pb-1">
              <div className="relative mx-auto flex min-w-[560px] items-end justify-between gap-1.5 sm:gap-2.5">
                {/* 0 dB reference line */}
                <div className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed border-white/10" aria-hidden />
                {EQ_FREQUENCIES.map((frequency, index) => (
                  <div key={frequency} className="flex min-w-0 flex-1 flex-col items-center gap-1.5">
                    <span className="text-[9px] tabular-nums text-[var(--color-dim)]">
                      {bands[index]! > 0 ? '+' : ''}
                      {bands[index]!.toFixed(1)}
                    </span>
                    <input
                      type="range"
                      min={-12}
                      max={12}
                      step={0.5}
                      value={bands[index]}
                      onChange={(e) => changeBand(index, Number(e.target.value))}
                      className="eq-slider"
                      aria-label={`${EQ_FREQUENCY_LABELS[index]} hertz gain`}
                      style={{ ['--eq-fill' as string]: `${((bands[index]! + 12) / 24) * 100}%` }}
                    />
                    <span className="text-[9.5px] font-medium text-[var(--color-muted)]">{EQ_FREQUENCY_LABELS[index]}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-white/5 pt-3">
              <div className="flex items-center gap-2 text-[11px]">
                <span className={clsx('inline-flex items-center gap-1 rounded-full border px-2 py-0.5', clipping ? 'border-amber-400/30 bg-amber-500/10 text-amber-300' : 'border-emerald-400/25 bg-emerald-500/10 text-emerald-300')}>
                  <Zap size={10} /> anti-clip preamp {preamp.toFixed(2)}×
                </span>
                <span className="text-[var(--color-dim)]">{maxBoost > 0 ? `peak +${maxBoost.toFixed(1)} dB` : 'no boost'}</span>
              </div>
              <div className="flex items-center gap-2">
                <button type="button" className="btn btn-ghost !py-1.5 text-xs" onClick={() => { setBands(FLAT_BANDS); setActivePreset(null); setDirty(true); }}>
                  Flatten
                </button>
                <button type="button" className="btn btn-primary !py-1.5 text-xs" onClick={() => void applyBands()} disabled={applying || !snapshot}>
                  {applying ? <Loader2 size={13} className="spin" /> : <Waves size={13} />}
                  Apply to server
                </button>
              </div>
            </div>
          </Card>

          <Card className="!p-4">
            <SectionTitle title="Preset catalogue" subtitle={`${FILTER_PRESETS.length} real curves and effect stacks — applied immediately, no save required.`} icon={<Sparkles size={15} className="text-violet-300" />} />
            {(['equalizer', 'signature', 'effect'] as const).map((category) => (
              <div key={category} className="mb-3 last:mb-0">
                <p className="mb-1.5 text-[10px] uppercase tracking-[0.16em] text-[var(--color-dim)]">{CATEGORY_LABEL[category]}</p>
                <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
                  {FILTER_PRESETS.filter((preset) => preset.category === category).map((preset) => {
                    const active = activePreset === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => choosePreset(preset.id)}
                        disabled={!snapshot || applying}
                        className={clsx(
                          'group flex items-start gap-2 rounded-xl border px-2.5 py-2 text-left transition disabled:opacity-50',
                          active ? 'border-violet-400/45 bg-violet-500/12' : 'border-white/6 bg-black/20 hover:border-violet-400/25'
                        )}
                      >
                        <span className={clsx('mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-lg text-[10px]', active ? 'bg-violet-500/30 text-white' : 'bg-white/5 text-violet-300')}>
                          {pendingPreset === preset.id && applying ? <Loader2 size={11} className="spin" /> : preset.signature ? '★' : active ? <Check size={11} /> : '≈'}
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate text-[11.5px] font-medium text-white">{preset.name}</span>
                          <span className="block truncate text-[9.5px] text-[var(--color-dim)]">{preset.description}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </Card>

          <Card className="!p-4">
            <SectionTitle title="Saved presets" subtitle="Stored per Discord account. Anyone in the server hears them after you apply." icon={<Save size={15} className="text-violet-300" />} />
            <div className="flex flex-wrap items-center gap-2">
              <input value={presetName} onChange={(e) => setPresetName(e.target.value)} maxLength={50} placeholder="Name this curve (e.g. My warm bass)" className="input min-w-[200px] flex-1" />
              <button type="button" className="btn btn-primary !py-2 text-xs" onClick={() => void savePreset()} disabled={saving}>
                {saving ? <Loader2 size={12} className="spin" /> : <Save size={12} />} Save current
              </button>
            </div>
            {savedPresets === null ? (
              <Skeleton className="mt-3 h-12" />
            ) : savedPresets.length === 0 ? (
              <p className="mt-3 text-[11px] leading-relaxed text-[var(--color-muted)]">
                You have no saved presets yet. Tune the sliders above and save — presets survive restarts and can be applied from Discord
                with <code className="text-violet-200">/equalizer preset:…</code> once shared.
              </p>
            ) : (
              <ul className="mt-3 grid gap-1.5 sm:grid-cols-2">
                {savedPresets.map((preset) => (
                  <li key={preset.id} className="flex items-center gap-2 rounded-xl border border-white/6 bg-black/20 px-2.5 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[11.5px] font-medium text-white">{preset.name}</p>
                      <p className="text-[9.5px] text-[var(--color-dim)]">
                        {preset.bands.map((b) => (b > 0 ? '▴' : b < 0 ? '▾' : '·')).join('')} · preamp {preset.preamp.toFixed(2)}×
                      </p>
                    </div>
                    <button type="button" className="btn btn-ghost !px-2 !py-1 text-[10px]" onClick={() => void applySaved(preset)} disabled={!snapshot}>
                      Apply
                    </button>
                    <button type="button" className="icon-btn !h-7 !w-7 text-rose-300" onClick={() => void deletePreset(preset)} aria-label={`Delete ${preset.name}`}>
                      <Trash2 size={12} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="space-y-4">
          <Card className="!p-4">
            <SectionTitle title="Effects rack" subtitle="Applied with the EQ in one filter payload." icon={<Waves size={15} className="text-violet-300" />} />
            <div className="space-y-2">
              <EffectToggle label="Bass boost" hint="Low-shelf emphasis before the bands" value={effects.bassBoost} onChange={(v) => { setEffects({ ...effects, bassBoost: v }); setDirty(true); setActivePreset(null); }} />
              <EffectToggle label="Treble boost" hint="High-shelf lift for clarity" value={effects.trebleBoost} onChange={(v) => { setEffects({ ...effects, trebleBoost: v }); setDirty(true); setActivePreset(null); }} />
              <EffectToggle label="Karaoke" hint="Cancels centred vocals (mono phase trick)" value={effects.karaoke ? 1 : 0} max={1} step={1} onChange={(v) => { setEffects({ ...effects, karaoke: v === 1 }); setDirty(true); setActivePreset(null); }} />
              <EffectToggle label="Nightcore" hint="Speeds up and raises pitch" value={effects.nightcore ? 1 : 0} max={1} step={1} onChange={(v) => { setEffects({ ...effects, nightcore: v === 1, vaporwave: false }); setDirty(true); setActivePreset(null); }} />
              <EffectToggle label="Vaporwave" hint="Slows down and lowers pitch" value={effects.vaporwave ? 1 : 0} max={1} step={1} onChange={(v) => { setEffects({ ...effects, vaporwave: v === 1, nightcore: false }); setDirty(true); setActivePreset(null); }} />
              <EffectToggle label="8D rotation" hint="Rotates audio between channels" value={effects.rotation ? 1 : 0} max={1} step={1} onChange={(v) => { setEffects({ ...effects, rotation: v === 1 ? { rotationHz: 0.2 } : null }); setDirty(true); setActivePreset(null); }} />
              <EffectToggle label="Tremolo" hint="Rhythmic volume modulation" value={effects.tremolo ? 1 : 0} max={1} step={1} onChange={(v) => { setEffects({ ...effects, tremolo: v === 1 ? { frequency: 4, depth: 0.6 } : null }); setDirty(true); setActivePreset(null); }} />
              <EffectToggle label="Low-pass haze" hint="Rolls off highs for a muffled feel" value={effects.lowPass ? 1 : 0} max={1} step={1} onChange={(v) => { setEffects({ ...effects, lowPass: v === 1 ? { smoothing: 12 } : null }); setDirty(true); setActivePreset(null); }} />
            </div>
            <button type="button" className="btn btn-primary mt-3 w-full !py-2 text-xs" onClick={() => void applyBands()} disabled={applying || !snapshot}>
              {applying ? <Loader2 size={12} className="spin" /> : <Check size={12} />} Apply EQ + effects
            </button>
          </Card>

          <Card className="!p-4">
            <h2 className="text-[14px] font-semibold text-white">Live configuration</h2>
            <p className="mt-1 text-[11px] leading-relaxed text-[var(--color-muted)]">
              {snapshot ? describeConfig(snapshot.filters) : 'No session — showing the draft curve above.'}
            </p>
            <div className="mt-2 space-y-1 text-[10.5px] text-[var(--color-dim)]">
              <p className="flex justify-between">
                <span>Preamp</span> <span className="text-zinc-300">{snapshot?.filters.preamp.toFixed(2) ?? preamp.toFixed(2)}×</span>
              </p>
              <p className="flex justify-between">
                <span>Peak band</span> <span className="text-zinc-300">{Math.max(...bands).toFixed(1)} dB</span>
              </p>
              <p className="flex justify-between">
                <span>Applied preset</span> <span className="text-zinc-300">{activePreset ?? 'manual'}</span>
              </p>
            </div>
            <div className="mt-3">
              <SparkleHint>
                Apply is atomic: MELO sends the whole band set plus effects as one payload, so the node never hears a half-applied curve.
              </SparkleHint>
            </div>
          </Card>

          <div className="flex items-start gap-2 rounded-2xl border border-violet-400/15 bg-violet-500/[0.05] p-3 text-[10.5px] leading-relaxed text-violet-200/80">
            <Users size={13} className="mt-0.5 shrink-0" />
            <span>
              Anti-clipping trims output when boosts would exceed 0 dBFS. The floor is 0.35× so extreme curves never go silent. Personal
              browser audio (headphone-only processing) is a documented experimental companion — see the developer page.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

function EffectToggle({
  label,
  hint,
  value,
  onChange,
  max = 1,
  step = 0.1
}: {
  label: string;
  hint: string;
  value: number;
  onChange: (value: number) => void;
  max?: number;
  step?: number;
}) {
  return (
    <label className="block rounded-xl border border-white/6 bg-black/20 px-2.5 py-2">
      <div className="flex items-center justify-between">
        <span className="text-[11.5px] font-medium text-white">{label}</span>
        <span className="text-[10px] tabular-nums text-[var(--color-dim)]">{value === 1 && max === 1 && step === 1 ? 'on' : value.toFixed(1)}</span>
      </div>
      <p className="text-[9.5px] text-[var(--color-dim)]">{hint}</p>
      <input
        type="range"
        min={0}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="melo-range mt-1.5"
        style={{ ['--fill' as string]: `${(value / max) * 100}%` }}
        aria-label={label}
      />
    </label>
  );
}
