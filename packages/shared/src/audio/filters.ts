import { EQ_FREQUENCIES } from '../constants.js';
import type { AudioEffectState, FilterConfig } from '../types/track.js';

/**
 * Filter preset catalogue.
 *
 * Every preset is a *real* filter payload: bands are 15 Lavalink equalizer
 * gains in dB (-12..12) and effects map 1:1 to Lavalink v4 audio filters.
 * Nothing here is cosmetic — the values are shipped to the audio node.
 */
export interface FilterPreset {
  id: string;
  name: string;
  description: string;
  category: 'equalizer' | 'effect' | 'signature';
  bands: number[];
  effects?: Partial<AudioEffectState>;
  preamp?: number;
  /** true when the values are hand-tuned MELO signatures (vs conventional curves) */
  signature?: boolean;
}

const zeros = (): number[] => EQ_FREQUENCIES.map(() => 0);

export const DEFAULT_EFFECTS: AudioEffectState = {
  bassBoost: 0,
  trebleBoost: 0,
  karaoke: false,
  nightcore: false,
  vaporwave: false,
  timescale: null,
  tremolo: null,
  vibrato: null,
  rotation: null,
  lowPass: null,
  channelMix: null,
  distortion: null
};

export const FLAT_BANDS = zeros();

/** Build bands from [frequency, gain] pairs, keeping frequencies in canonical order. */
function bands(partial: Array<[number, number]>): number[] {
  const map = new Map(partial);
  return EQ_FREQUENCIES.map((f) => map.get(f) ?? 0);
}

export const FILTER_PRESETS: FilterPreset[] = [
  {
    id: 'flat',
    name: 'Flat',
    description: 'No colouration — exactly what the artist mastered.',
    category: 'equalizer',
    bands: zeros()
  },
  {
    id: 'bass-boost',
    name: 'Bass Boost',
    description: '+5.5 dB low shelf rolling off by 250 Hz.',
    category: 'equalizer',
    bands: bands([
      [25, 5.5], [40, 5.5], [63, 5], [100, 4.5], [160, 3.5], [250, 2], [400, 1], [630, 0], [1000, 0],
      [1600, 0], [2500, 0], [4000, 0.5], [6300, 0.5], [10000, 1], [16000, 1]
    ])
  },
  {
    id: 'deep-bass',
    name: 'Deep Bass',
    description: 'Sub-heavy 25–63 Hz lift for bass-heads.',
    category: 'signature',
    bands: bands([
      [25, 9], [40, 8], [63, 6], [100, 3.5], [160, 1.5], [250, 0], [400, -0.5], [630, -1], [1000, -1],
      [1600, -0.5], [2500, 0], [4000, 1], [6300, 2], [10000, 2.5], [16000, 2.5]
    ]),
    signature: true
  },
  {
    id: 'vocal-boost',
    name: 'Vocal Boost',
    description: 'Presence lift at 1–4 kHz, gentle low-end cut.',
    category: 'equalizer',
    bands: bands([
      [25, -1], [40, -1], [63, -0.5], [100, 0], [160, 1], [250, 2], [400, 3], [630, 3.5], [1000, 4],
      [1600, 4.5], [2500, 4], [4000, 3], [6300, 1.5], [10000, 0.5], [16000, 0]
    ])
  },
  {
    id: 'treble-boost',
    name: 'Treble Boost',
    description: 'Air and sparkle from 6.3 kHz upward.',
    category: 'equalizer',
    bands: bands([
      [25, 0], [40, 0], [63, 0], [100, 0], [160, -0.5], [250, -1], [400, -1], [630, 0], [1000, 1],
      [1600, 2], [2500, 3], [4000, 4], [6300, 5], [10000, 5.5], [16000, 5.5]
    ])
  },
  {
    id: 'rock',
    name: 'Rock',
    description: 'Scooped mids with crunchy upper-mid attack.',
    category: 'equalizer',
    bands: bands([
      [25, 3], [40, 3], [63, 2.5], [100, 1.5], [160, 0], [250, -1], [400, -1.5], [630, -1], [1000, 0.5],
      [1600, 1.5], [2500, 2], [4000, 3], [6300, 3.5], [10000, 2.5], [16000, 2]
    ])
  },
  {
    id: 'pop',
    name: 'Pop',
    description: 'Smiley curve: warm lows, bright top, clear vocal.',
    category: 'equalizer',
    bands: bands([
      [25, 1.5], [40, 1.5], [63, 2], [100, 2], [160, 1], [250, -0.5], [400, -1], [630, 0], [1000, 1],
      [1600, 2], [2500, 2.5], [4000, 3], [6300, 3], [10000, 2], [16000, 1.5]
    ])
  },
  {
    id: 'classical',
    name: 'Classical',
    description: 'Natural room tone, slight high roll-off preserved.',
    category: 'equalizer',
    bands: bands([
      [25, 2], [40, 2], [63, 1.5], [100, 0.5], [160, 0], [250, 0], [400, -0.5], [630, -0.5], [1000, 0],
      [1600, 0.5], [2500, 1], [4000, 1.5], [6300, 2], [10000, 1.5], [16000, 1]
    ])
  },
  {
    id: 'jazz',
    name: 'Jazz',
    description: 'Round low end, articulate horns and brushes.',
    category: 'equalizer',
    bands: bands([
      [25, 2], [40, 2], [63, 1.5], [100, 1], [160, 0.5], [250, 0], [400, -0.5], [630, 0], [1000, 0.5],
      [1600, 0.5], [2500, 1], [4000, 1.5], [6300, 1.5], [10000, 1], [16000, 1]
    ])
  },
  {
    id: 'electronic',
    name: 'Electronic',
    description: 'Punchy kick and bright synth sparkle.',
    category: 'equalizer',
    bands: bands([
      [25, 5], [40, 4.5], [63, 3], [100, 2], [160, 0.5], [250, -0.5], [400, -1], [630, 0.5], [1000, 1.5],
      [1600, 2], [2500, 2.5], [4000, 3], [6300, 3], [10000, 3.5], [16000, 3]
    ])
  },
  {
    id: 'hip-hop',
    name: 'Hip-Hop',
    description: '808 weight plus vocal clarity around 2.5 kHz.',
    category: 'equalizer',
    bands: bands([
      [25, 6], [40, 5.5], [63, 4.5], [100, 3], [160, 1.5], [250, 0], [400, 0.5], [630, 1], [1000, 1.5],
      [1600, 2], [2500, 2.5], [4000, 2], [6300, 1.5], [10000, 1], [16000, 0.5]
    ])
  },
  {
    id: 'acoustic',
    name: 'Acoustic',
    description: 'Wood-body warmth, high strings preserved.',
    category: 'equalizer',
    bands: bands([
      [25, 1], [40, 1], [63, 1], [100, 1.5], [160, 2], [250, 2], [400, 1.5], [630, 1], [1000, 0.5],
      [1600, 0], [2500, -0.5], [4000, 0], [6300, 1], [10000, 1.5], [16000, 1.5]
    ])
  },
  {
    id: 'cinema',
    name: 'Cinema',
    description: 'Theatrical sub shelf and wide top — MELO signature.',
    category: 'signature',
    bands: bands([
      [25, 7], [40, 6], [63, 4], [100, 2], [160, 0], [250, -1], [400, -1.5], [630, -1], [1000, 0.5],
      [1600, 1.5], [2500, 2], [4000, 2.5], [6300, 3.5], [10000, 3], [16000, 2.5]
    ]),
    signature: true
  },
  {
    id: 'night-mode',
    name: 'Night Mode',
    description: 'Compressed, low-volume safe curve for late listening.',
    category: 'equalizer',
    bands: bands([
      [25, 3], [40, 2.5], [63, 2], [100, 1], [160, 0.5], [250, 0], [400, 0], [630, 0], [1000, 0],
      [1600, -1], [2500, -1.5], [4000, -1], [6300, 0], [10000, 1], [16000, 1]
    ]),
    effects: { lowPass: { smoothing: 14 } }
  },
  {
    id: 'studio-reference',
    name: 'Studio Reference',
    description: 'Neutral monitoring curve with mild correction.',
    category: 'equalizer',
    bands: bands([
      [25, 4], [40, 4], [63, 3], [100, 2], [160, 1], [250, 0], [400, 0], [630, 0], [1000, 0],
      [1600, 0], [2500, 0], [4000, 1], [6300, 1.5], [10000, 2], [16000, 2]
    ])
  },
  // ── Signature effect presets ──────────────────────────────
  {
    id: 'nightcore',
    name: 'Nightcore',
    description: 'Speed + pitch lift powered by Lavalink timescale.',
    category: 'effect',
    bands: zeros(),
    effects: { timescale: { speed: 1.2, pitch: 1.25, rate: 1.0 }, nightcore: true }
  },
  {
    id: 'vaporwave',
    name: 'Vaporwave',
    description: 'Slowed, detuned and wide — the classic 800% 音.',
    category: 'effect',
    bands: zeros(),
    effects: { timescale: { speed: 0.82, pitch: 0.82, rate: 1.0 }, vaporwave: true }
  },
  {
    id: 'karaoke',
    name: 'Karaoke',
    description: 'Vocal cancel via Lavalink karaoke filter.',
    category: 'effect',
    bands: zeros(),
    effects: { karaoke: true }
  },
  {
    id: '8d-audio',
    name: '8D Rotation',
    description: 'Auto-rotating stereo field.',
    category: 'effect',
    bands: zeros(),
    effects: { rotation: { rotationHz: 0.2 } }
  },
  {
    id: 'tremolo',
    name: 'Tremolo',
    description: 'Amplitude wobble at 4 Hz.',
    category: 'effect',
    bands: zeros(),
    effects: { tremolo: { frequency: 4, depth: 0.7 } }
  },
  {
    id: 'vibrato',
    name: 'Vibrato',
    description: 'Pitch wobble at 6 Hz.',
    category: 'effect',
    bands: zeros(),
    effects: { vibrato: { frequency: 6, depth: 0.5 } }
  },
  {
    id: 'warm-lofi',
    name: 'Warm Lo-Fi',
    description: 'Low-pass haze plus a mid lift — MELO signature.',
    category: 'signature',
    bands: bands([
      [25, 3], [40, 2.5], [63, 2], [100, 1.5], [160, 1.5], [250, 1.5], [400, 2], [630, 1], [1000, 0],
      [1600, -1], [2500, -2], [4000, -3], [6300, -3.5], [10000, -3], [16000, -2.5]
    ]),
    effects: { lowPass: { smoothing: 20 } },
    signature: true
  }
];

export const PRESET_MAP: Map<string, FilterPreset> = new Map(FILTER_PRESETS.map((p) => [p.id, p]));

export function getPreset(id: string): FilterPreset | undefined {
  return PRESET_MAP.get(id) ?? PRESET_MAP.get(id.toLowerCase());
}

export function clampBand(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(Math.max(-12, Math.min(12, value)) * 10) / 10;
}

/** Clamp/normalise a 15-band array. Throws on wrong length so bugs surface early. */
export function sanitizeBands(input: unknown): number[] {
  if (!Array.isArray(input) || input.length !== EQ_FREQUENCIES.length) {
    throw new RangeError(`Equalizer requires exactly ${EQ_FREQUENCIES.length} bands`);
  }
  return input.map((v) => clampBand(typeof v === 'number' ? v : Number(v)));
}

export function defaultFilterConfig(): FilterConfig {
  return {
    enabled: false,
    bands: zeros(),
    effects: { ...DEFAULT_EFFECTS },
    preamp: 1,
    presetId: 'flat'
  };
}

export function presetToFilterConfig(preset: FilterPreset): FilterConfig {
  return {
    enabled: true,
    bands: [...preset.bands],
    effects: { ...DEFAULT_EFFECTS, ...(preset.effects ?? {}) },
    preamp: preset.preamp ?? 1,
    presetId: preset.id
  };
}

/**
 * Anti-clipping preamp: if the loudest boost would push a 0 dBFS signal
 * above unity, trim output by that amount so boosts don't distort.
 */
export function computeAntiClipPreamp(bands: number[], effects?: Partial<AudioEffectState>): number {
  const peak = Math.max(0, ...bands.map((b) => Math.max(0, b)));
  const effectPeakBoost = (effects?.bassBoost ?? 0) > 0 ? (effects?.bassBoost as number) * 6 : 0;
  const totalPeak = peak + effectPeakBoost;
  if (totalPeak <= 0.5) return 1;
  // converts dB headroom to a linear multiplier; clamps at 0.35 (-9 dB) trim
  const trim = Math.pow(10, -totalPeak / 20);
  return Math.round(Math.max(0.35, Math.min(1, trim)) * 100) / 100;
}

/** True if any band or effect would audibly change the stream. */
export function hasActiveProcessing(config: FilterConfig | null | undefined): boolean {
  if (!config || !config.enabled) return false;
  if (config.bands.some((b) => Math.abs(b) > 0.05)) return true;
  const e = config.effects;
  return Boolean(
    e.bassBoost || e.trebleBoost || e.karaoke || e.nightcore || e.vaporwave || e.timescale || e.tremolo ||
      e.vibrato || e.rotation || e.lowPass || e.channelMix || e.distortion
  );
}

/** Small human summary used in embeds ("Bass Boost · 15 bands · -1.2 dB preamp"). */
export function describeFilterConfig(config: FilterConfig): string {
  const preset = config.presetId ? getPreset(config.presetId) : undefined;
  const parts = [preset ? preset.name : 'Manual'];
  const activeEffects: string[] = [];
  const e = config.effects;
  if (e.karaoke) activeEffects.push('Karaoke');
  if (e.nightcore || e.timescale) activeEffects.push('Timescale');
  if (e.tremolo) activeEffects.push('Tremolo');
  if (e.vibrato) activeEffects.push('Vibrato');
  if (e.rotation) activeEffects.push('Rotation');
  if (e.lowPass) activeEffects.push('Low-pass');
  if (e.distortion) activeEffects.push('Distortion');
  if (e.bassBoost) activeEffects.push(`Bass +${e.bassBoost.toFixed(1)}`);
  if (activeEffects.length) parts.push(activeEffects.join(' · '));
  if (config.preamp < 0.99) parts.push(`Preamp -${(20 * Math.log10(1 / config.preamp)).toFixed(1)} dB`);
  return parts.join(' · ');
}
