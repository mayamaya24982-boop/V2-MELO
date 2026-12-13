import { FILTER_PRESETS, PRESET_MAP, type FilterConfig } from '@melo/shared';

/** Human-readable summary of a live filter configuration (mirrors bot embeds). */
export function describeConfig(config: FilterConfig): string {
  const preset = config.presetId ? (PRESET_MAP.get(config.presetId) ?? FILTER_PRESETS.find((p) => p.id === config.presetId)) : undefined;
  const activeEffects: string[] = [];
  const e = config.effects;
  if (e.bassBoost > 0) activeEffects.push(`Bass ${(e.bassBoost * 100).toFixed(0)}%`);
  if (e.trebleBoost > 0) activeEffects.push(`Treble ${(e.trebleBoost * 100).toFixed(0)}%`);
  if (e.karaoke) activeEffects.push('Karaoke');
  if (e.nightcore) activeEffects.push('Nightcore');
  if (e.vaporwave) activeEffects.push('Vaporwave');
  if (e.timescale) activeEffects.push(`Timescale ${e.timescale.speed.toFixed(2)}×`);
  if (e.tremolo) activeEffects.push('Tremolo');
  if (e.vibrato) activeEffects.push('Vibrato');
  if (e.rotation) activeEffects.push('8D');
  if (e.lowPass) activeEffects.push('Low-pass');
  if (e.channelMix) activeEffects.push('Channel mix');
  if (e.distortion) activeEffects.push('Distortion');

  const peak = Math.max(...config.bands.map((b) => Math.abs(b)));
  const parts: string[] = [];
  parts.push(preset ? preset.name : peak > 0.05 ? 'Custom curve' : 'Flat');
  if (activeEffects.length) parts.push(activeEffects.join(', '));
  parts.push(`${config.bands.length} bands`);
  if (config.preamp < 1) parts.push(`anti-clip ${config.preamp.toFixed(2)}×`);
  return parts.join(' · ');
}
