import type { ChatInputCommandInteraction, GuildMember, SlashCommandBuilder, SlashCommandOptionsOnlyBuilder, SlashCommandSubcommandsOnlyBuilder } from 'discord.js';
import type { MusicEngine } from '../music/engine.js';
import type { LavalinkGateway } from '../music/lavalink-gateway.js';
import type { MeloDatabase } from '@melo/db';
import type { LyricsService } from '../lyrics/service.js';
import type { DiscoveryService } from '../services/discovery.js';
import type { GuildConfigService } from '../services/guild-config.js';
import type { PermissionGuard } from '../services/permissions.js';
import type { EmojiManager } from '@melo/shared';
import type { Logger } from '../utils/logger.js';
import type { PanelRouter } from '../player/panel-handlers.js';

/**
 * Shared command execution context.
 * Commands are pure declarative definitions + an execute function, so they can
 * be unit-tested by passing a mocked context.
 */
export interface CommandContext {
  engine: MusicEngine;
  gateway: LavalinkGateway;
  db: MeloDatabase;
  lyrics: LyricsService;
  discovery: DiscoveryService;
  guildConfigs: GuildConfigService;
  permissions: PermissionGuard;
  panels: PanelRouter;
  controller: import('../player/controller.js').NowPlayingController;
  emoji: EmojiManager;
  log: Logger;
  config: {
    defaultSearchSource: string;
    /** DISCORD_CLIENT_ID as configured. Compared with the token's app id at boot. */
    applicationId: string;
    maxUploadBytes: number;
    ownerIds: string[];
    publicUrl: string;
    version: string;
    startedAt: number;
  };
}

export interface Command {
  data: SlashCommandBuilder | SlashCommandOptionsOnlyBuilder | SlashCommandSubcommandsOnlyBuilder;
  /** ephemeral by default for control commands */
  execute(interaction: ChatInputCommandInteraction, ctx: CommandContext): Promise<void>;
}

export function memberOf(interaction: ChatInputCommandInteraction): GuildMember | null {
  return interaction.member && 'roles' in interaction.member ? (interaction.member as GuildMember) : null;
}

export function requesterOf(interaction: ChatInputCommandInteraction): { id: string; username: string; avatarUrl: string | null } {
  return {
    id: interaction.user.id,
    username: interaction.user.displayName ?? interaction.user.username,
    avatarUrl: interaction.user.displayAvatarURL({ size: 128 })
  };
}
