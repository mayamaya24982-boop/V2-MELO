import { PermissionsBitField, type ButtonInteraction, type ChatInputCommandInteraction, type GuildMember, type StringSelectMenuInteraction } from 'discord.js';
import type { ServerConfigRecord } from '@melo/shared';
import type { GuildConfigService } from './guild-config.js';

/**
 * Central permission validation.
 * Order: Discord admin/manage → DJ role → session DJ mode → channel checks.
 * Every denial is explainable to the user.
 */

export interface PermissionResult {
  ok: boolean;
  message: string;
}

const OK: PermissionResult = { ok: true, message: '' };

export type ControlArea = 'player' | 'queue' | 'audio' | 'settings';

export class PermissionGuard {
  constructor(
    private readonly configs: GuildConfigService,
    private readonly memberLookup: ((guildId: string, userId: string) => Promise<GuildMember | null>) | null = null
  ) {}

  private async config(guildId: string): Promise<ServerConfigRecord> {
    return this.configs.get(guildId);
  }

  hasManagePermission(member: GuildMember | null): boolean {
    if (!member) return false;
    return member.permissions.has(PermissionsBitField.Flags.ManageGuild) || member.permissions.has(PermissionsBitField.Flags.Administrator);
  }

  isDj(member: GuildMember | null, config: ServerConfigRecord): boolean {
    if (!member) return false;
    if (!config.djRoleIds.length) return true;
    return config.djRoleIds.some((roleId) => member.roles.cache.has(roleId));
  }

  isOwner(member: GuildMember | null, ownerIds: string[]): boolean {
    return Boolean(member && ownerIds.includes(member.id));
  }

  /** Validate control actions with DJ mode + settings restrictions. */
  async assertControl(
    interaction: ChatInputCommandInteraction | ButtonInteraction | StringSelectMenuInteraction | import('discord.js').ModalSubmitInteraction,
    area: ControlArea,
    options: { djModeActive?: boolean } = {}
  ): Promise<PermissionResult> {
    if (!interaction.guildId) return { ok: false, message: 'This command only works inside a server.' };
    const config = await this.config(interaction.guildId);
    const member = interaction.member && 'roles' in interaction.member ? (interaction.member as GuildMember) : null;
    const hasManage = member
      ? this.hasManagePermission(member)
      : (interaction.memberPermissions?.has(PermissionsBitField.Flags.ManageGuild) ?? false);
    if (area === 'settings') {
      return hasManage ? OK : { ok: false, message: 'You need **Manage Server** to change MELO settings.' };
    }
    if (config.restrictToDj && !hasManage && !(member ? this.isDj(member, config) : false)) {
      return { ok: false, message: 'Only members with a DJ role can control playback.' };
    }
    if (options.djModeActive && !hasManage && !(member ? this.isDj(member, config) : false)) {
      return { ok: false, message: 'DJ mode is active — only the DJ can change playback right now.' };
    }
    return OK;
  }

  /** Permission check for dashboard actors (member fetched through the bridge). */
  async assertDashboardControl(guildId: string, actorId: string, area: ControlArea): Promise<PermissionResult> {
    const config = await this.config(guildId);
    const member = this.memberLookup ? await this.memberLookup(guildId, actorId) : null;
    if (!member) return { ok: false, message: 'You are not a member of that server.' };
    const hasManage = this.hasManagePermission(member);
    if (area === 'settings') {
      return hasManage ? OK : { ok: false, message: 'You need **Manage Server** in Discord to change settings.' };
    }
    if (config.restrictToDj && !hasManage && !this.isDj(member, config)) {
      return { ok: false, message: 'Only DJ members can control playback in this server.' };
    }
    return OK;
  }

  /** Gate for /play: DJ-mode blocks non-DJ requests, request channel enforced when set. */
  async assertPlaybackAllowed(interaction: ChatInputCommandInteraction): Promise<PermissionResult> {
    if (!interaction.guildId) return { ok: false, message: 'Music only works inside a server.' };
    const config = await this.config(interaction.guildId);
    const member = interaction.member && 'roles' in interaction.member ? (interaction.member as GuildMember) : null;
    if (config.restrictToDj && !this.hasManagePermission(member) && !this.isDj(member, config)) {
      return { ok: false, message: 'Requests are limited to DJ members in this server.' };
    }
    if (config.requestChannelId && interaction.channelId !== config.requestChannelId && !this.hasManagePermission(member)) {
      return { ok: false, message: `Please request music in <#${config.requestChannelId}>.` };
    }
    return OK;
  }

  /** Voice channel access check for the user issuing a command. */
  assertVoice(member: GuildMember | null): { ok: boolean; channelId: string | null; message: string } {
    const channelId = member?.voice?.channelId ?? null;
    if (!channelId) {
      return { ok: false, channelId: null, message: 'Join a voice channel first, then ask me to play.' };
    }
    if (!member?.voice.channel?.permissionsFor(member.guild.members.me!)?.has(PermissionsBitField.Flags.Connect)) {
      return { ok: false, channelId, message: 'I do not have **Connect** permission for that voice channel.' };
    }
    return { ok: true, channelId, message: '' };
  }
}
