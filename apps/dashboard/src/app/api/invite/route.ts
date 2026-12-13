import { json, handler, requireUser } from '@/lib/http';
import { getEnv } from '@/lib/env';

/**
 * Bot invite URL built from the configured client id.
 * The client id is public information (it appears in every OAuth URL), so it is
 * safe to expose to signed-in users; the secret never leaves the server.
 */
const SCOPES = ['bot', 'applications.commands'];
const PERMISSIONS = [
  'ViewChannel',
  'SendMessages',
  'EmbedLinks',
  'ReadMessageHistory',
  'ManageMessages',
  'UseExternalEmojis',
  'AddReactions',
  'Connect',
  'Speak',
  'UseVAD',
  'ManageChannels'
].join(' ');

/** Permissions integer computed from the named scopes above (Discord docs table). */
const PERMISSION_BITS: Record<string, bigint> = {
  ViewChannel: 1n << 10n,
  SendMessages: 1n << 11n,
  ManageMessages: 1n << 13n,
  EmbedLinks: 1n << 14n,
  ReadMessageHistory: 1n << 16n,
  AddReactions: 1n << 6n,
  UseExternalEmojis: 1n << 18n,
  Connect: 1n << 20n,
  Speak: 1n << 21n,
  ManageChannels: 1n << 4n,
  UseVAD: 1n << 25n
};

export const GET = handler(async () => {
  await requireUser();
  const env = getEnv();
  if (!/^\d{17,20}$/.test(env.DISCORD_CLIENT_ID)) {
    return json({ error: 'DISCORD_CLIENT_ID is not configured with a valid application id.' }, 503);
  }
  const permissions = PERMISSIONS.split(' ')
    .map((name) => PERMISSION_BITS[name] ?? 0n)
    .reduce((acc, bit) => acc | bit, 0n)
    .toString();
  const url = `https://discord.com/oauth2/authorize?${new URLSearchParams({
    client_id: env.DISCORD_CLIENT_ID,
    scope: SCOPES.join(' '),
    permissions
  }).toString()}`;
  return json({ url, permissions, scopes: SCOPES });
});
