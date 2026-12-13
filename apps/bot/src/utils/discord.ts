import { MessageFlags, PermissionsBitField, type ChatInputCommandInteraction, type GuildMember } from 'discord.js';

/** Ephemeral reply flag (typed as BitField for discord.js v14.28). */
export const EphemeralFlags = MessageFlags.Ephemeral;

export const BOT_PERMISSIONS = {
  basic: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.EmbedLinks, PermissionsBitField.Flags.ReadMessageHistory],
  voice: [PermissionsBitField.Flags.Connect, PermissionsBitField.Flags.Speak, PermissionsBitField.Flags.UseVAD],
  recommended: [PermissionsBitField.Flags.ManageMessages, PermissionsBitField.Flags.AttachFiles]
} as const;

/** Reply helper that works whether or not the interaction was deferred. */
export async function respond(
  interaction: ChatInputCommandInteraction,
  payload: Parameters<ChatInputCommandInteraction['reply']>[0] | { components: unknown[]; flags: number; allowedMentions?: unknown }
): Promise<void> {
  if (interaction.deferred) await interaction.editReply(payload as never);
  else if (interaction.replied) await interaction.followUp(payload as never);
  else await interaction.reply(payload as never);
}

export async function respondEphemeral(interaction: ChatInputCommandInteraction, content: string): Promise<void> {
  await respond(interaction, { content, flags: EphemeralFlags } as never);
}

export async function deferEphemeral(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.deferred && !interaction.replied) {
    await interaction.deferReply({ flags: EphemeralFlags });
  }
}

export async function deferPublic(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.deferred && !interaction.replied) {
    await interaction.deferReply();
  }
}

/** Avatar URL from a member/user object with a sensible size. */
export function memberAvatar(member: GuildMember | null, fallbackId: string, avatarHash: string | null): string | null {
  if (member?.displayAvatarURL) return member.displayAvatarURL({ extension: 'png', size: 128 });
  if (!avatarHash) return null;
  return `https://cdn.discordapp.com/avatars/${fallbackId}/${avatarHash}.png?size=128`;
}

export function isVoiceMember(member: GuildMember | null): boolean {
  return Boolean(member?.voice?.channelId);
}

/** Truncate without breaking surrogate pairs. */
export function safeSlice(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, Math.max(0, max - 1))}…`;
}
