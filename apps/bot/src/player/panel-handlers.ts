import type { ButtonInteraction, ChatInputCommandInteraction, ModalSubmitInteraction, StringSelectMenuInteraction } from 'discord.js';
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder
} from 'discord.js';
import type { EmojiManager, FilterConfig } from '@melo/shared';
import {
  FILTER_PRESETS,
  MOODS,
  defaultFilterConfig,
  getPreset,
  presetToFilterConfig,
  sanitizeBands,
  truncate,
  type PlaylistDetail
} from '@melo/shared';
import type { MusicEngine } from '../music/engine.js';
import type { MeloDatabase } from '@melo/db';
import type { LyricsService } from '../lyrics/service.js';
import type { Logger } from '../utils/logger.js';
import type { PermissionGuard } from '../services/permissions.js';
import type { GuildConfigService } from '../services/guild-config.js';
import { EphemeralFlags, respond } from '../utils/discord.js';
import {
  premiumEqualizer,
  premiumLyrics,
  premiumPlayer,
  premiumPlaylistDetail,
  premiumPlaylists,
  premiumPresetRack,
  premiumQueue,
  premiumStudio,
  noticeCard,
  musicCard
} from './premium-panels.js';
import { card, text, v2Payload } from './design.js';

/**
 * Interactive panel router (Components V2).
 *
 * Handles every custom_id emitted by the premium surfaces:
 *   player:*  queue:*  eq:*  eqp:*  studio:*  lyrics:*  pl:*
 *
 * Every branch performs a real engine or database operation and re-renders
 * from a fresh snapshot, so what the user sees never drifts from the audio
 * node. Custom ids carry their arguments (`eq:preset:<id>`, `pl:play:<id>`)
 * so no hidden client state is required.
 */

export interface PanelContext {
  engine: MusicEngine;
  db: MeloDatabase;
  lyrics: LyricsService;
  configService: GuildConfigService;
  permissions: PermissionGuard;
  log: Logger;
  emojiFor: (guildId: string | null) => EmojiManager;
  controller: import('./controller.js').NowPlayingController;
}

type AnyInteraction = ButtonInteraction | ChatInputCommandInteraction | StringSelectMenuInteraction;

export class PanelRouter {
  constructor(private readonly ctx: PanelContext) {}

  // ── Entry points ───────────────────────────────────────────────────

  async handleButton(interaction: ButtonInteraction): Promise<void> {
    const [area, action, arg] = interaction.customId.split(':');
    const guildId = interaction.guildId;
    if (!guildId) {
      await interaction.reply({ content: 'This control only works inside a server.', flags: EphemeralFlags });
      return;
    }
    setTimeout(() => {
      this.routeButton(interaction, area!, action!, arg).catch((error) =>
        this.ctx.log.error({ err: (error as Error).message, customId: interaction.customId }, 'button handler failed')
      );
    }, 0);
  }

  private async routeButton(interaction: ButtonInteraction, area: string, action: string, arg?: string): Promise<void> {
    switch (area) {
      case 'player':
        return this.playerControl(interaction, action);
      case 'queue':
        if (action === 'page') return this.renderQueue(interaction, Number(arg ?? 0));
        if (action === 'remove') return this.queueRemove(interaction, Number(arg));
        if (action === 'jump') return this.queueJump(interaction, Number(arg));
        if (action === 'up' || action === 'down') return this.queueMove(interaction, Number(arg), action);
        if (action === 'shuffle') return this.queueShuffle(interaction);
        if (action === 'autoplay') return this.queueAutoplay(interaction);
        if (action === 'clear') return this.queueClear(interaction);
        if (action === 'refresh') return this.renderQueue(interaction, Number(arg ?? 0));
        return;
      case 'eq':
        if (action === 'open') return this.renderEqualizer(interaction);
        if (action === 'preset') return this.applyPresetById(interaction, arg!);
        if (action === 'reset') return this.resetEq(interaction);
        if (action === 'bypass' || action === 'toggle') return this.toggleEq(interaction);
        if (action === 'save') return this.promptSavePreset(interaction);
        if (action === 'custom') return this.promptBandPicker(interaction);
        return;
      case 'eqp':
        if (action === 'load') return this.loadSavedPreset(interaction, arg!);
        if (action === 'delete') return this.deleteSavedPreset(interaction, arg!);
        return;
      case 'studio':
        if (action === 'open') return this.renderStudio(interaction);
        if (action === 'presets') return this.renderPresets(interaction);
        if (action === 'saved') return this.renderSavedPresets(interaction);
        if (action === 'save') return this.promptSavePreset(interaction);
        if (action === 'reset') return this.resetStudio(interaction);
        return this.toggleEffect(interaction, action);
      case 'lyrics':
        if (action === 'refresh') return this.renderLyrics(interaction);
        return;
      case 'pl':
        if (action === 'play') return this.playlistPlay(interaction, arg!, false);
        if (action === 'shuffle') return this.playlistPlay(interaction, arg!, true);
        if (action === 'list') return this.renderPlaylists(interaction, Number(arg ?? 0));
        if (action === 'back') return this.renderPlaylists(interaction, 0);
        return;
      default:
        await interaction.reply({ content: 'Unknown control.', flags: EphemeralFlags });
    }
  }

  // ── Player ─────────────────────────────────────────────────────────

  private async playerControl(interaction: ButtonInteraction, action: string): Promise<void> {
    const guildId = interaction.guildId!;
    const session = this.ctx.engine.getSession(guildId);
    if (!session) {
      await interaction.reply({ content: 'MELO is not in a voice channel right now.', flags: EphemeralFlags });
      return;
    }
    const allowed = await this.ctx.permissions.assertControl(interaction, 'player', { djModeActive: session.djMode });
    if (!allowed.ok) {
      await interaction.reply({ content: allowed.message, flags: EphemeralFlags });
      return;
    }

    switch (action) {
      case 'pause': {
        if (session.status === 'paused') await this.ctx.engine.resume(guildId);
        else await this.ctx.engine.pause(guildId);
        break;
      }
      case 'skip':
        await this.ctx.engine.skip(guildId);
        break;
      case 'previous':
        await this.ctx.engine.previous(guildId);
        break;
      case 'stop':
        await this.ctx.engine.stop(guildId);
        break;
      case 'shuffle':
        await this.ctx.engine.shuffle(guildId);
        break;
      case 'loop': {
        const order = ['off', 'queue', 'track'] as const;
        const next = order[(order.indexOf(session.repeat) + 1) % order.length]!;
        await this.ctx.engine.setRepeat(guildId, next);
        break;
      }
      case 'autoplay':
        await this.ctx.engine.toggleAutoplay(guildId);
        break;
      case 'volume-down':
        await this.ctx.engine.setVolume(guildId, Math.max(0, session.lastKnownVolume - 10));
        break;
      case 'volume-up':
        await this.ctx.engine.setVolume(guildId, Math.min(200, session.lastKnownVolume + 10));
        break;
      case 'lyrics':
        return this.renderLyrics(interaction);
      case 'queue':
        return this.renderQueue(interaction, 0);
      case 'open-eq':
        return this.renderStudio(interaction);
      case 'refresh':
        break;
      case 'bookmark':
        return this.bookmarkCurrent(interaction);
      case 'share':
        return this.shareCurrent(interaction);
      default:
        return;
    }
    await this.refreshPlayer(interaction);
    void this.syncPanel(guildId);
  }

  /** Mirror the change onto the persistent now-playing card, if one exists. */
  private async syncPanel(guildId: string): Promise<void> {
    await this.ctx.controller.refresh(guildId, { force: true }).catch(() => undefined);
  }

  /** Save the current track to the user's "now playing" playlist. */
  private async bookmarkCurrent(interaction: ButtonInteraction): Promise<void> {
    const guildId = interaction.guildId!;
    const snapshot = await this.ctx.engine.snapshot(guildId);
    if (!snapshot?.current) {
      await interaction.reply({ content: 'Nothing is playing right now.', flags: EphemeralFlags });
      return;
    }
    const name = 'Saved from player';
    const lists = await this.ctx.db.playlists.listForUser(interaction.user.id);
    let target = lists.find((list) => list.name === name);
    if (!target) {
      target = await this.ctx.db.playlists.create({ ownerId: interaction.user.id, guildId, name, description: 'Tracks saved straight from the player panel.' });
    }
    const result = await this.ctx.db.playlists.addTracks(target.id, interaction.user.id, [
      {
        title: snapshot.current.info.title,
        author: snapshot.current.info.author,
        identifier: snapshot.current.info.identifier,
        uri: snapshot.current.info.uri ?? null,
        coverUrl: snapshot.current.info.artworkUrl ?? null,
        durationMs: snapshot.current.info.durationMs,
        sourceName: snapshot.current.info.sourceName ?? null
      }
    ]);
    const message = result.duplicates
      ? `**${truncate(snapshot.current.info.title, 60)}** is already in **${name}**.`
      : `Saved **${truncate(snapshot.current.info.title, 60)}** to **${name}** · ${target.trackCount + result.added} tracks.`;
    await this.safeUpdate(interaction, v2Payload([noticeCard(message, this.ctx.emojiFor(guildId), result.duplicates ? 'info' : 'success')]));
  }

  private async shareCurrent(interaction: ButtonInteraction): Promise<void> {
    const guildId = interaction.guildId!;
    const snapshot = await this.ctx.engine.snapshot(guildId);
    const track = snapshot?.current;
    if (!track) {
      await interaction.reply({ content: 'Nothing is playing right now.', flags: EphemeralFlags });
      return;
    }
    const link = track.info.uri;
    const message = link
      ? `🎵 **${track.info.title}** — ${track.info.author}\n${link}`
      : `🎵 **${track.info.title}** — ${track.info.author}\n-# This source does not expose a public link.`;
    await interaction.reply({ content: truncate(message, 1900), flags: EphemeralFlags });
  }

  private async refreshPlayer(interaction: ButtonInteraction | StringSelectMenuInteraction | ModalSubmitInteraction): Promise<void> {
    const guildId = interaction.guildId!;
    const snapshot = await this.ctx.engine.snapshot(guildId);
    const emoji = this.ctx.emojiFor(guildId);
    if (!snapshot) return;
    await this.safeUpdate(interaction, v2Payload(premiumPlayer(snapshot, emoji)));
  }

  // ── Queue ──────────────────────────────────────────────────────────

  async renderQueue(interaction: AnyInteraction, page: number): Promise<void> {
    const guildId = interaction.guildId!;
    const snapshot = await this.ctx.engine.snapshot(guildId);
    const emoji = this.ctx.emojiFor(guildId);
    if (!snapshot) {
      await this.safeUpdateOrReply(interaction, v2Payload([noticeCard('MELO has no active session in this server.', emoji, 'info')]));
      return;
    }
    const view = premiumQueue(snapshot, emoji, { page, pageSize: 8 });
    await this.safeUpdateOrReply(interaction, v2Payload([...view.containers, ...(view.rows as never[])]));
  }

  private async queueRemove(interaction: ButtonInteraction, index: number): Promise<void> {
    const guildId = interaction.guildId!;
    const allowed = await this.ctx.permissions.assertControl(interaction, 'queue');
    if (!allowed.ok) {
      await interaction.reply({ content: allowed.message, flags: EphemeralFlags });
      return;
    }
    const removed = await this.ctx.engine.removeFromQueue(guildId, index);
    if (!removed) {
      await interaction.reply({ content: 'That track is no longer in the queue.', flags: EphemeralFlags });
      return;
    }
    const snapshot = await this.ctx.engine.snapshot(guildId);
    const emoji = this.ctx.emojiFor(guildId);
    if (!snapshot) return;
    const page = Math.max(0, Math.floor(index / 8));
    const view = premiumQueue(snapshot, emoji, { page, pageSize: 8 });
    await this.safeUpdate(interaction, v2Payload([noticeCard(`Removed **${truncate(removed.info.title, 60)}**.`, emoji, 'success'), ...view.containers, ...(view.rows as never[])]));
  }

  private async queueJump(interaction: ButtonInteraction, index: number): Promise<void> {
    const allowed = await this.ctx.permissions.assertControl(interaction, 'queue');
    if (!allowed.ok) {
      await interaction.reply({ content: allowed.message, flags: EphemeralFlags });
      return;
    }
    const ok = await this.ctx.engine.jumpTo(interaction.guildId!, index);
    const emoji = this.ctx.emojiFor(interaction.guildId);
    await this.safeUpdate(interaction, v2Payload([noticeCard(ok ? 'Jumping to the selected track.' : 'That track is no longer available.', emoji, ok ? 'success' : 'error')]));
    if (ok) await this.refreshPlayer(interaction).catch(() => undefined);
  }

  private async queueMove(interaction: ButtonInteraction, index: number, direction: string): Promise<void> {
    const guildId = interaction.guildId!;
    const target = direction === 'up' ? index - 1 : index + 1;
    if (target < 0) {
      await interaction.reply({ content: 'Already at the top of the queue.', flags: EphemeralFlags });
      return;
    }
    const ok = await this.ctx.engine.moveInQueue(guildId, index, target);
    if (!ok) {
      await interaction.reply({ content: 'Could not move that track.', flags: EphemeralFlags });
      return;
    }
    const snapshot = await this.ctx.engine.snapshot(guildId);
    const emoji = this.ctx.emojiFor(guildId);
    if (!snapshot) return;
    const page = Math.max(0, Math.floor(target / 8));
    const view = premiumQueue(snapshot, emoji, { page, pageSize: 8 });
    await this.safeUpdate(interaction, v2Payload([noticeCard(`Moved track to position **${target + 1}**.`, emoji, 'success'), ...view.containers, ...(view.rows as never[])]));
  }

  private async queueShuffle(interaction: ButtonInteraction): Promise<void> {
    const allowed = await this.ctx.permissions.assertControl(interaction, 'queue');
    if (!allowed.ok) {
      await interaction.reply({ content: allowed.message, flags: EphemeralFlags });
      return;
    }
    const guildId = interaction.guildId!;
    const count = await this.ctx.engine.shuffle(guildId);
    const snapshot = await this.ctx.engine.snapshot(guildId);
    const emoji = this.ctx.emojiFor(guildId);
    if (!snapshot) return;
    const view = premiumQueue(snapshot, emoji, { page: 0, pageSize: 8 });
    await this.safeUpdate(interaction, v2Payload([noticeCard(`Shuffled **${count}** tracks.`, emoji, 'success'), ...view.containers, ...(view.rows as never[])]));
  }

  private async queueAutoplay(interaction: ButtonInteraction): Promise<void> {
    const guildId = interaction.guildId!;
    const allowed = await this.ctx.permissions.assertControl(interaction, 'queue');
    if (!allowed.ok) {
      await interaction.reply({ content: allowed.message, flags: EphemeralFlags });
      return;
    }
    const value = await this.ctx.engine.toggleAutoplay(guildId);
    const snapshot = await this.ctx.engine.snapshot(guildId);
    if (!snapshot) return;
    const emoji = this.ctx.emojiFor(guildId);
    const view = premiumQueue(snapshot, emoji, { page: 0, pageSize: 8 });
    await this.safeUpdate(interaction, v2Payload([noticeCard(`Autoplay **${value ? 'enabled' : 'disabled'}**.`, emoji, 'info'), ...view.containers, ...(view.rows as never[])]));
  }

  private async queueClear(interaction: ButtonInteraction): Promise<void> {
    const guildId = interaction.guildId!;
    const allowed = await this.ctx.permissions.assertControl(interaction, 'queue');
    if (!allowed.ok) {
      await interaction.reply({ content: allowed.message, flags: EphemeralFlags });
      return;
    }
    const count = await this.ctx.engine.clearQueue(guildId);
    const snapshot = await this.ctx.engine.snapshot(guildId);
    const emoji = this.ctx.emojiFor(guildId);
    if (!snapshot) return;
    const view = premiumQueue(snapshot, emoji, { page: 0, pageSize: 8 });
    await this.safeUpdate(interaction, v2Payload([noticeCard(`Cleared **${count}** tracks.`, emoji, 'success'), ...view.containers, ...(view.rows as never[])]));
  }

  /** Selected queue row → focused track card with per-track management. */
  async handleQueueSelect(interaction: StringSelectMenuInteraction): Promise<void> {
    const index = Number(interaction.values[0]);
    const guildId = interaction.guildId!;
    const snapshot = await this.ctx.engine.snapshot(guildId);
    const emoji = this.ctx.emojiFor(guildId);
    const track = snapshot?.queue[index];
    if (!track) {
      await interaction.reply({ content: 'That track is no longer in the queue.', flags: EphemeralFlags });
      return;
    }
    const body = musicCard(
      {
        title: `${index + 1}. ${track.info.title}`,
        author: track.info.author,
        durationMs: track.info.durationMs,
        artworkUrl: track.info.artworkUrl,
        album: track.info.albumName,
        requester: track.requester?.username ?? null,
        source: track.info.sourceName
      },
      emoji,
      { footnote: `Position ${index + 1} of ${snapshot.queue.length} — use the buttons to play, move or remove it` }
    );
    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId(`queue:jump:${index}`).setLabel('Play now').setStyle(ButtonStyle.Success).setEmoji(emoji.componentEmoji('play')),
      new ButtonBuilder().setCustomId(`queue:up:${index}`).setLabel('Up').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId(`queue:down:${index}`).setLabel('Down').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId(`queue:remove:${index}`).setLabel('Remove').setStyle(ButtonStyle.Danger).setEmoji(emoji.componentEmoji('trash')),
      new ButtonBuilder().setCustomId('player:queue').setLabel('Back to queue').setStyle(ButtonStyle.Primary).setEmoji(emoji.componentEmoji('queue'))
    );
    await interaction.update(v2Payload([body, row]) as never);
  }

  // ── Equalizer ──────────────────────────────────────────────────────

  async renderEqualizer(interaction: AnyInteraction): Promise<void> {
    const guildId = interaction.guildId!;
    const snapshot = await this.ctx.engine.snapshot(guildId);
    const emoji = this.ctx.emojiFor(guildId);
    if (!snapshot) {
      await this.safeUpdateOrReply(interaction, v2Payload([noticeCard('Start playback first — the equalizer needs an active player.', emoji, 'info')]));
      return;
    }
    const view = premiumEqualizer(snapshot, emoji);
    await this.safeUpdateOrReply(interaction, v2Payload([...view.containers, ...(view.rows as never[])]));
  }

  private async toggleEq(interaction: ButtonInteraction): Promise<void> {
    const guildId = interaction.guildId!;
    const allowed = await this.ctx.permissions.assertControl(interaction, 'audio');
    if (!allowed.ok) {
      await interaction.reply({ content: allowed.message, flags: EphemeralFlags });
      return;
    }
    const session = this.ctx.engine.getSession(guildId);
    if (!session) return;
    await this.ctx.engine.applyFilters(guildId, { ...session.filters, enabled: !session.filters.enabled });
    await this.renderEqualizer(interaction);
  }

  private async resetEq(interaction: ButtonInteraction): Promise<void> {
    const allowed = await this.ctx.permissions.assertControl(interaction, 'audio');
    if (!allowed.ok) {
      await interaction.reply({ content: allowed.message, flags: EphemeralFlags });
      return;
    }
    await this.ctx.engine.resetFilters(interaction.guildId!);
    await this.renderEqualizer(interaction);
    void this.syncPanel(interaction.guildId!);
  }

  private async applyPresetById(interaction: ButtonInteraction, presetId: string): Promise<void> {
    const guildId = interaction.guildId!;
    const allowed = await this.ctx.permissions.assertControl(interaction, 'audio');
    if (!allowed.ok) {
      await interaction.reply({ content: allowed.message, flags: EphemeralFlags });
      return;
    }
    if (!getPreset(presetId)) {
      await interaction.reply({ content: 'That preset is not available.', flags: EphemeralFlags });
      return;
    }
    await this.ctx.engine.applyPreset(guildId, presetId);
    await this.renderEqualizer(interaction);
    void this.syncPanel(guildId);
  }

  /** Preset select menu (legacy entry point kept for the /equalizer command path). */
  async handleEqPreset(interaction: StringSelectMenuInteraction): Promise<void> {
    const allowed = await this.ctx.permissions.assertControl(interaction, 'audio');
    if (!allowed.ok) {
      await interaction.reply({ content: allowed.message, flags: EphemeralFlags });
      return;
    }
    const presetId = interaction.values[0]!;
    const preset = getPreset(presetId);
    if (!preset) {
      await interaction.reply({ content: 'That preset is not available.', flags: EphemeralFlags });
      return;
    }
    await this.ctx.engine.applyPreset(interaction.guildId!, presetId);
    await this.renderEqualizer(interaction);
  }

  /** Band select opens a gain modal with real values (-12..12 dB). */
  async handleEqBand(interaction: StringSelectMenuInteraction): Promise<void> {
    const bandIndex = Number(interaction.values[0]);
    const session = this.ctx.engine.getSession(interaction.guildId!);
    const current = session?.filters.bands[bandIndex] ?? 0;
    const labels = ['25', '40', '63', '100', '160', '250', '400', '630', '1k', '1.6k', '2.5k', '4k', '6.3k', '10k', '16k'];
    const modal = new ModalBuilder()
      .setCustomId(`modal:eq-band:${bandIndex}`)
      .setTitle(`${labels[bandIndex]} Hz gain (-12 to +12 dB)`)
      .addComponents(
        new ActionRowBuilder<TextInputBuilder>().addComponents(
          new TextInputBuilder()
            .setCustomId('gain')
            .setLabel('Gain in dB (e.g. 3.5 or -4)')
            .setStyle(TextInputStyle.Short)
            .setRequired(true)
            .setValue(String(current))
            .setMinLength(1)
            .setMaxLength(5)
        )
      );
    await interaction.showModal(modal);
  }

  /** "Edit band" opens a select with all 15 real frequencies. */
  private async promptBandPicker(interaction: ButtonInteraction): Promise<void> {
    const guildId = interaction.guildId!;
    const snapshot = await this.ctx.engine.snapshot(guildId);
    if (!snapshot) {
      await interaction.reply({ content: 'No active player.', flags: EphemeralFlags });
      return;
    }
    const labels = ['25 Hz', '40 Hz', '63 Hz', '100 Hz', '160 Hz', '250 Hz', '400 Hz', '630 Hz', '1 kHz', '1.6 kHz', '2.5 kHz', '4 kHz', '6.3 kHz', '10 kHz', '16 kHz'];
    const menu = new StringSelectMenuBuilder()
      .setCustomId('eq:band')
      .setPlaceholder('Pick a band to set its gain')
      .addOptions(
        labels.map((label, index) =>
          new StringSelectMenuOptionBuilder()
            .setLabel(`${label} — ${snapshot.filters.bands[index]?.toFixed(1) ?? '0.0'} dB`)
            .setValue(String(index))
            .setDescription('Opens a gain modal (-12 to +12 dB)')
        )
      );
    await this.safeUpdate(interaction, v2Payload([card(0xa78bfa, text('### Edit a band\n-# Pick a frequency — you will type the exact gain.'))], {}));
    await interaction.followUp({ components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu).toJSON()], flags: EphemeralFlags } as never).catch(() => undefined);
  }

  private async promptSavePreset(interaction: ButtonInteraction): Promise<void> {
    const modal = new ModalBuilder()
      .setCustomId('modal:eq-save')
      .setTitle('Save the current signal chain')
      .addComponents(
        new ActionRowBuilder<TextInputBuilder>().addComponents(
          new TextInputBuilder()
            .setCustomId('name')
            .setLabel('Preset name')
            .setStyle(TextInputStyle.Short)
            .setRequired(true)
            .setMaxLength(50)
            .setPlaceholder('e.g. Night Drive Bass')
        )
      );
    await interaction.showModal(modal);
  }

  async handleEqBandModal(interaction: ModalSubmitInteraction, bandIndex: number): Promise<void> {
    const guildId = interaction.guildId!;
    const raw = interaction.fields.getTextInputValue('gain');
    const value = Number(raw.replace(',', '.'));
    if (!Number.isFinite(value) || value < -12 || value > 12) {
      await interaction.reply({ content: 'Gain must be a number between -12 and +12 dB.', flags: EphemeralFlags });
      return;
    }
    const session = this.ctx.engine.getSession(guildId);
    if (!session) {
      await interaction.reply({ content: 'No active player.', flags: EphemeralFlags });
      return;
    }
    const bands = [...session.filters.bands];
    bands[bandIndex] = value;
    await this.ctx.engine.applyFilters(guildId, {
      ...session.filters,
      enabled: true,
      bands: sanitizeBands(bands),
      presetId: 'custom'
    });
    const snapshot = await this.ctx.engine.snapshot(guildId);
    const emoji = this.ctx.emojiFor(guildId);
    if (!snapshot) return;
    const view = premiumEqualizer(snapshot, emoji);
    await this.safeUpdate(interaction, v2Payload([...view.containers, ...(view.rows as never[])]));
  }

  async handleSavePresetModal(interaction: ModalSubmitInteraction): Promise<void> {
    const guildId = interaction.guildId!;
    const name = interaction.fields.getTextInputValue('name').trim();
    const session = this.ctx.engine.getSession(guildId);
    if (!session) {
      await interaction.reply({ content: 'No active player.', flags: EphemeralFlags });
      return;
    }
    if (name.length < 2) {
      await interaction.reply({ content: 'Preset name must be at least 2 characters.', flags: EphemeralFlags });
      return;
    }
    try {
      await this.ctx.db.presets.create({
        ownerId: interaction.user.id,
        guildId,
        name,
        bands: session.filters.bands,
        effects: session.filters.effects as unknown as Record<string, unknown>,
        preamp: session.filters.preamp
      });
      await interaction.reply({
        content: `Saved **${name}** — load it any time with **/studio presets**.`,
        flags: EphemeralFlags
      });
    } catch (error) {
      await interaction.reply({ content: `Could not save preset: ${(error as Error).message}`, flags: EphemeralFlags });
    }
  }

  // ── Saved presets ──────────────────────────────────────────────────

  /** Saved-preset rack: the user's own presets, each with real Load / Delete. */
  async renderSavedPresets(interaction: AnyInteraction): Promise<void> {
    const guildId = interaction.guildId!;
    const emoji = this.ctx.emojiFor(guildId);
    const presets = await this.ctx.db.presets.listForUser(interaction.user.id).catch(() => []);
    const mine = presets.filter((preset) => preset.ownerId === interaction.user.id);

    const rows = mine.slice(0, 8).map((preset) => {
      const active = (preset.bands ?? []).reduce((sum, gain) => sum + Math.abs(gain), 0);
      return `**${truncate(preset.name, 40)}**\n-# ${preset.bands.length} bands · energy ${active.toFixed(1)} dB · saved <t:${Math.floor(preset.createdAt / 1000)}:R>`;
    });

    const body = [
      `## ${emoji.get('download')} Your presets`,
      `-# ${mine.length} saved · applied instantly to the live stream`,
      '',
      mine.length ? rows.join('\n') : '-# *No saved presets yet — tune the equalizer, then press **Save preset**.*'
    ].join('\n');

    const buttons = mine.slice(0, 5).flatMap((preset) => [
      new ButtonBuilder().setCustomId(`eqp:load:${preset.id}`).setLabel(truncate(preset.name, 24)).setStyle(ButtonStyle.Primary).setEmoji(emoji.componentEmoji('play')),
      new ButtonBuilder().setCustomId(`eqp:delete:${preset.id}`).setLabel('×').setStyle(ButtonStyle.Danger)
    ]);

    const payload = [card(0xa78bfa, text(body))];
    if (buttons.length) payload.push(card(0xa78bfa, new ActionRowBuilder<ButtonBuilder>().addComponents(buttons.slice(0, 5))));
    const navRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId('studio:open').setLabel('Studio').setStyle(ButtonStyle.Secondary).setEmoji(emoji.componentEmoji('sparkles')),
      new ButtonBuilder().setCustomId('eq:open').setLabel('Equalizer').setStyle(ButtonStyle.Secondary).setEmoji(emoji.componentEmoji('equalizer')),
      new ButtonBuilder().setCustomId('studio:save').setLabel('Save preset').setStyle(ButtonStyle.Primary).setEmoji(emoji.componentEmoji('download'))
    );
    await this.safeUpdateOrReply(interaction, v2Payload([...payload, navRow]));
  }

  private async loadSavedPreset(interaction: ButtonInteraction, presetId: string): Promise<void> {
    const guildId = interaction.guildId!;
    const allowed = await this.ctx.permissions.assertControl(interaction, 'audio');
    if (!allowed.ok) {
      await interaction.reply({ content: allowed.message, flags: EphemeralFlags });
      return;
    }
    const presets = await this.ctx.db.presets.listForUser(interaction.user.id).catch(() => []);
    const preset = presets.find((candidate) => candidate.id === presetId);
    if (!preset) {
      await interaction.reply({ content: 'That preset no longer exists.', flags: EphemeralFlags });
      return;
    }
    const base = defaultFilterConfig();
    const config: FilterConfig = {
      ...base,
      enabled: true,
      bands: sanitizeBands(preset.bands),
      preamp: preset.preamp,
      presetId: 'custom',
      effects: { ...base.effects, ...((preset.effects ?? {}) as Record<string, unknown>) } as FilterConfig['effects']
    };
    await this.ctx.engine.applyFilters(guildId, config);
    await this.renderEqualizer(interaction);
  }

  private async deleteSavedPreset(interaction: ButtonInteraction, presetId: string): Promise<void> {
    const removed = await this.ctx.db.presets.delete(presetId, interaction.user.id).catch(() => false);
    const emoji = this.ctx.emojiFor(interaction.guildId);
    await this.safeUpdate(interaction, v2Payload([noticeCard(removed ? 'Preset deleted.' : 'That preset no longer exists.', emoji, removed ? 'success' : 'error')]));
  }

  // ── Studio ─────────────────────────────────────────────────────────

  async renderStudio(interaction: AnyInteraction): Promise<void> {
    const guildId = interaction.guildId!;
    const snapshot = await this.ctx.engine.snapshot(guildId);
    const emoji = this.ctx.emojiFor(guildId);
    if (!snapshot) {
      await this.safeUpdateOrReply(interaction, v2Payload([noticeCard('Start playback first — the Audio Studio needs an active player.', emoji, 'info')]));
      return;
    }
    const view = premiumStudio(snapshot, emoji);
    await this.safeUpdateOrReply(interaction, v2Payload([...view.containers, ...(view.rows as never[])]));
  }

  async renderPresets(interaction: AnyInteraction): Promise<void> {
    const guildId = interaction.guildId!;
    const snapshot = await this.ctx.engine.snapshot(guildId);
    const emoji = this.ctx.emojiFor(guildId);
    const presets = FILTER_PRESETS;
    const rows = presets.map((preset) => {
      const active = snapshot?.filters.presetId === preset.id ? ' · `active`' : '';
      const flags = [
        preset.bands.some((gain) => gain !== 0) ? 'EQ curve' : null,
        preset.effects?.karaoke ? 'karaoke' : null,
        preset.effects?.tremolo ? 'tremolo' : null,
        preset.effects?.vibrato ? 'vibrato' : null,
        preset.effects?.rotation ? '8D' : null,
        preset.effects?.lowPass ? 'lo-fi' : null,
        preset.effects?.nightcore ? 'nightcore' : null,
        preset.effects?.vaporwave ? 'vaporwave' : null
      ].filter(Boolean);
      return `**${preset.name}**${active}\n-# ${preset.description}${flags.length ? ` · ${flags.join(' · ')}` : ''}`;
    });
    const container = card(
      0xa78bfa,
      text([`## ${emoji.get('playlist')} Presets`, `-# ${presets.length} tuned configurations · tap one to apply it live`, '', rows.join('\n')].join('\n'))
    );
    const buttons = presets.slice(0, 20).map((preset) =>
      new ButtonBuilder()
        .setCustomId(`eq:preset:${preset.id}`)
        .setLabel(truncate(preset.name, 20))
        .setStyle(snapshot?.filters.presetId === preset.id ? ButtonStyle.Primary : ButtonStyle.Secondary)
    );
    const rowsOut: ActionRowBuilder<ButtonBuilder>[] = [];
    for (let i = 0; i < buttons.length; i += 5) rowsOut.push(new ActionRowBuilder<ButtonBuilder>().addComponents(buttons.slice(i, i + 5)));
    await this.safeUpdateOrReply(interaction, v2Payload([container, ...rowsOut]));
  }

  private async toggleEffect(interaction: ButtonInteraction, effect: string): Promise<void> {
    const guildId = interaction.guildId!;
    const allowed = await this.ctx.permissions.assertControl(interaction, 'audio');
    if (!allowed.ok) {
      await interaction.reply({ content: allowed.message, flags: EphemeralFlags });
      return;
    }
    const session = this.ctx.engine.getSession(guildId);
    if (!session) {
      await interaction.reply({ content: 'No active player.', flags: EphemeralFlags });
      return;
    }
    let next: FilterConfig = { ...session.filters, effects: { ...session.filters.effects }, enabled: true };
    switch (effect) {
      case 'bass': {
        const boosted = next.effects.bassBoost > 0;
        const preset = presetToFilterConfig(getPreset('bass-boost')!);
        next = boosted
          ? { ...next, bands: defaultFilterConfig().bands, presetId: 'flat' }
          : { ...next, bands: preset.bands, presetId: 'bass-boost' };
        next.effects.bassBoost = boosted ? 0 : 1;
        break;
      }
      case 'treble': {
        const boosted = next.effects.trebleBoost > 0;
        const preset = presetToFilterConfig(getPreset('treble-boost')!);
        next = boosted
          ? { ...next, bands: defaultFilterConfig().bands, presetId: 'flat' }
          : { ...next, bands: preset.bands, presetId: 'treble-boost' };
        next.effects.trebleBoost = boosted ? 0 : 1;
        break;
      }
      case 'nightcore': {
        const on = !next.effects.nightcore;
        next.effects.nightcore = on;
        next.effects.vaporwave = false;
        next.effects.timescale = on ? { speed: 1.25, pitch: 1.3, rate: 1 } : null;
        break;
      }
      case 'vaporwave': {
        const on = !next.effects.vaporwave;
        next.effects.vaporwave = on;
        next.effects.nightcore = false;
        next.effects.timescale = on ? { speed: 0.8, pitch: 0.8, rate: 1 } : null;
        break;
      }
      case 'karaoke':
        next.effects.karaoke = !next.effects.karaoke;
        break;
      case '8d':
        next.effects.rotation = next.effects.rotation ? null : { rotationHz: 0.2 };
        break;
      case 'tremolo':
        next.effects.tremolo = next.effects.tremolo ? null : { frequency: 5, depth: 0.6 };
        break;
      case 'vibrato':
        next.effects.vibrato = next.effects.vibrato ? null : { frequency: 5, depth: 0.6 };
        break;
      case 'lofi':
        next.effects.lowPass = next.effects.lowPass ? null : { smoothing: 20 };
        break;
      default:
        return;
    }
    await this.ctx.engine.applyFilters(guildId, next);
    await this.renderStudio(interaction);
    void this.syncPanel(guildId);
  }

  private async resetStudio(interaction: ButtonInteraction): Promise<void> {
    const allowed = await this.ctx.permissions.assertControl(interaction, 'audio');
    if (!allowed.ok) {
      await interaction.reply({ content: allowed.message, flags: EphemeralFlags });
      return;
    }
    await this.ctx.engine.resetFilters(interaction.guildId!);
    await this.renderStudio(interaction);
    void this.syncPanel(interaction.guildId!);
  }

  // ── Lyrics ─────────────────────────────────────────────────────────

  async renderLyrics(interaction: AnyInteraction): Promise<void> {
    const guildId = interaction.guildId!;
    const snapshot = await this.ctx.engine.snapshot(guildId);
    const emoji = this.ctx.emojiFor(guildId);
    if (!snapshot?.current) {
      await this.safeUpdateOrReply(interaction, v2Payload([noticeCard('Nothing is playing — lyrics need a live track.', emoji, 'info')]));
      return;
    }
    const lyrics = await this.ctx.lyrics.forTrack(snapshot.current).catch(() => null);
    const view = lyrics
      ? {
          title: lyrics.title,
          artist: lyrics.artist,
          lines: lyrics.lines,
          synced: lyrics.synced,
          provider: lyrics.provider,
          activeIndex: lyrics.synced ? lyrics.lines.findLastIndex((line: { timeMs: number }) => line.timeMs <= snapshot.positionMs) : -1
        }
      : { title: snapshot.current.info.title, artist: snapshot.current.info.author, lines: [], synced: false, provider: 'none', activeIndex: -1 };
    const rows: ActionRowBuilder<ButtonBuilder>[] = [
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId('lyrics:refresh').setLabel('Resync').setStyle(ButtonStyle.Secondary).setEmoji(emoji.componentEmoji('loop')),
        new ButtonBuilder().setCustomId('player:pause').setStyle(ButtonStyle.Secondary).setEmoji(emoji.componentEmoji('pause')),
        new ButtonBuilder().setCustomId('player:skip').setStyle(ButtonStyle.Secondary).setEmoji(emoji.componentEmoji('skip')),
        new ButtonBuilder().setCustomId('player:queue').setLabel('Queue').setStyle(ButtonStyle.Secondary).setEmoji(emoji.componentEmoji('queue'))
      )
    ];
    await this.safeUpdateOrReply(interaction, v2Payload([...premiumLyrics(snapshot, view, emoji), ...rows]));
  }

  // ── Playlists ──────────────────────────────────────────────────────

  /** The user's playlist gallery (their own + saved public ones). */
  async renderPlaylists(interaction: AnyInteraction, page = 0): Promise<void> {
    const guildId = interaction.guildId!;
    const emoji = this.ctx.emojiFor(guildId);
    const playlists = await this.ctx.db.playlists.listForUser(interaction.user.id, { includePublic: true, guildId });
    const containers = premiumPlaylists(playlists, interaction.user.username ?? interaction.user.id, emoji, page, 4);
    const buttons: ButtonBuilder[] = [];
    for (const playlist of playlists.slice(page * 4, page * 4 + 4)) {
      buttons.push(
        new ButtonBuilder()
          .setCustomId(`pl:play:${playlist.id}`)
          .setLabel(truncate(playlist.name, 22))
          .setStyle(ButtonStyle.Primary)
          .setEmoji(emoji.componentEmoji('play'))
      );
    }
    const rows: ActionRowBuilder<ButtonBuilder>[] = [];
    if (buttons.length) rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(...buttons.slice(0, 5)));
    rows.push(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId(`pl:list:${Math.max(0, page - 1)}`).setStyle(ButtonStyle.Secondary).setEmoji(emoji.componentEmoji('previous')).setDisabled(page <= 0),
        new ButtonBuilder().setCustomId(`pl:list:${page + 1}`).setStyle(ButtonStyle.Secondary).setEmoji(emoji.componentEmoji('skip')).setDisabled((page + 1) * 4 >= playlists.length),
        new ButtonBuilder().setCustomId('studio:open').setLabel('Studio').setStyle(ButtonStyle.Secondary).setEmoji(emoji.componentEmoji('sparkles'))
      )
    );
    await this.safeUpdateOrReply(interaction, v2Payload([...containers, ...rows]));
  }

  /** Queue a playlist (or shuffle it) straight into the live player. */
  private async playlistPlay(interaction: ButtonInteraction, playlistId: string, shuffle: boolean): Promise<void> {
    const guildId = interaction.guildId!;
    const detail = await this.ctx.db.playlists.detail(playlistId, interaction.user.id).catch(() => null);
    if (!detail) {
      await interaction.reply({ content: 'That playlist is not available to you.', flags: EphemeralFlags });
      return;
    }
    if (!detail.tracks.length) {
      await interaction.reply({ content: 'That playlist is empty.', flags: EphemeralFlags });
      return;
    }
    const voiceChannel = interaction.guild?.members.me?.voice.channelId;
    if (!voiceChannel) {
      await interaction.reply({ content: 'Join a voice channel first — then I can queue the playlist.', flags: EphemeralFlags });
      return;
    }
    const session = this.ctx.engine.getSession(guildId);
    if (!session) {
      await interaction.reply({ content: 'MELO is not connected. Use **/play** first, then load the playlist.', flags: EphemeralFlags });
      return;
    }
    const queries = detail.tracks.map((track) => track.uri ?? `${track.title} ${track.author}`);
    const ordered = shuffle ? [...queries].sort(() => Math.random() - 0.5) : queries;
    const requester = { id: interaction.user.id, username: interaction.user.username, avatarUrl: interaction.user.displayAvatarURL({ size: 64 }) };
    let added = 0;
    for (const query of ordered.slice(0, 50)) {
      const result = await this.ctx.engine
        .play({
          guildId,
          guildName: interaction.guild?.name ?? 'Discord',
          guildIconUrl: interaction.guild?.iconURL() ?? null,
          voiceChannelId: voiceChannel,
          voiceChannelName: interaction.guild?.channels.cache.get(voiceChannel)?.name ?? null,
          textChannelId: interaction.channelId,
          requester,
          query,
          skipDuplicateCheck: true
        })
        .catch(() => null);
      if (result) added += 1;
    }
    const emoji = this.ctx.emojiFor(guildId);
    await this.safeUpdate(
      interaction,
      v2Payload([
        noticeCard(
          `${shuffle ? 'Shuffled' : 'Queued'} **${added}** of ${detail.tracks.length} tracks from **${truncate(detail.name, 50)}**.`,
          emoji,
          added ? 'success' : 'error'
        )
      ])
    );
    if (added) await this.refreshPlayer(interaction).catch(() => undefined);
  }

  async renderPlaylistDetail(interaction: AnyInteraction, detail: PlaylistDetail, page = 0): Promise<void> {
    const guildId = interaction.guildId!;
    const emoji = this.ctx.emojiFor(guildId);
    const containers = premiumPlaylistDetail(
      {
        name: detail.name,
        description: detail.description,
        tracks: detail.tracks,
        trackCount: detail.trackCount,
        totalDurationMs: detail.totalDurationMs,
        isPublic: detail.isPublic,
        isCollaborative: detail.isCollaborative,
        artworkUrl: detail.artworkUrl
      },
      emoji,
      page,
      8
    );
    const rows = [
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId(`pl:play:${detail.id}`).setLabel('Play').setStyle(ButtonStyle.Success).setEmoji(emoji.componentEmoji('play')),
        new ButtonBuilder().setCustomId(`pl:shuffle:${detail.id}`).setLabel('Shuffle').setStyle(ButtonStyle.Primary).setEmoji(emoji.componentEmoji('shuffle')),
        new ButtonBuilder().setCustomId('pl:back').setLabel('All playlists').setStyle(ButtonStyle.Secondary).setEmoji(emoji.componentEmoji('playlist'))
      )
    ];
    await this.safeUpdateOrReply(interaction, v2Payload([...containers, ...rows]));
  }

  /** Handler for the `playlist:open` select emitted by slash commands. */
  async handlePlaylistSelect(interaction: StringSelectMenuInteraction): Promise<void> {
    const detail = await this.ctx.db.playlists.detail(interaction.values[0]!, interaction.user.id).catch(() => null);
    if (!detail) {
      await interaction.reply({ content: 'That playlist is not available to you.', flags: EphemeralFlags });
      return;
    }
    await this.renderPlaylistDetail(interaction, detail, 0);
  }

  // ── Legacy entry points used by slash commands ─────────────────────

  async renderMoods(interaction: AnyInteraction): Promise<void> {
    const emoji = this.ctx.emojiFor(interaction.guildId);
    const grid = Object.values(MOODS)
      .map((mood) => `${mood.emoji} **${mood.label}**\n-# ${mood.blurb}`)
      .join('\n');
    await this.safeUpdateOrReply(
      interaction,
      v2Payload([card(0x38bdf8, text([`## ${emoji.get('headphones')} Mood mixes`, '-# Pick a mood — MELO builds a playable mix from live sources.', '', grid].join('\n')))])
    );
  }

  // ── Modals ─────────────────────────────────────────────────────────

  async handleModal(interaction: ModalSubmitInteraction): Promise<void> {
    const [, action, arg] = interaction.customId.split(':');
    if (action === 'eq-band') return this.handleEqBandModal(interaction, Number(arg));
    if (action === 'eq-save') return this.handleSavePresetModal(interaction);
  }

  // ── Helpers ────────────────────────────────────────────────────────

  private async safeUpdate(
    interaction: ButtonInteraction | StringSelectMenuInteraction | ModalSubmitInteraction,
    payload: unknown
  ): Promise<void> {
    if (interaction.deferred || interaction.replied) {
      await interaction.editReply(payload as never).catch(() => undefined);
    } else if ('update' in interaction) {
      await (interaction as ButtonInteraction).update(payload as never).catch(() => undefined);
    } else {
      await interaction.editReply(payload as never).catch(() => undefined);
    }
  }

  private async safeUpdateOrReply(interaction: AnyInteraction, payload: unknown): Promise<void> {
    if (interaction.isChatInputCommand()) {
      if (interaction.deferred || interaction.replied) await interaction.editReply(payload as never);
      else await interaction.reply({ ...(payload as object), flags: EphemeralFlags } as never);
      return;
    }
    if (interaction.deferred || interaction.replied) await interaction.editReply(payload as never).catch(() => undefined);
    else if ('update' in interaction) await interaction.update(payload as never).catch(() => undefined);
    else await (interaction as unknown as { editReply: (p: unknown) => Promise<unknown> }).editReply(payload as never).catch(() => undefined);
  }

}

/** All filter preset ids, exported for slash command autocomplete. */
export const PRESET_CHOICES = FILTER_PRESETS.map((p) => ({ name: p.name, value: p.id }));
export const MOOD_CHOICES = Object.values(MOODS).map((m) => ({ name: `${m.label}`, value: m.key }));

export { respond };
