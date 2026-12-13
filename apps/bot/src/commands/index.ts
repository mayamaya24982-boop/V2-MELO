import type { Command } from './types.js';
import { playCommand } from './music/play.js';
import { searchCommand } from './music/search.js';
import {
  autoplayCommand,
  clearCommand,
  joinCommand,
  leaveCommand,
  loopCommand,
  nowPlayingCommand,
  pauseCommand,
  previousCommand,
  queueCommand,
  resumeCommand,
  seekCommand,
  shuffleCommand,
  skipCommand,
  stopCommand,
  volumeCommand
} from './music/controls.js';
import { bookmarkCommand, favouriteCommand, historyCommand, noteCommand, profileCommand, statsCommand } from './music/personal.js';
import { playlistCommand } from './playlists/playlist.js';
import { discoverCommand, equalizerCommand, lyricsCommand, moodsCommand, studioCommand } from './audio/equalizer.js';
import {
  aboutCommand,
  developerCommand,
  helpCommand,
  pingCommand,
  premiumCommand,
  settingsCommand,
  shortcutsCommand,
  statusCommand
} from './utility/misc.js';

/** Every registered slash command (names must match /docs/commands.md). */
export const commands: Command[] = [
  // playback
  playCommand,
  searchCommand,
  nowPlayingCommand,
  pauseCommand,
  resumeCommand,
  skipCommand,
  previousCommand,
  stopCommand,
  volumeCommand,
  seekCommand,
  loopCommand,
  shuffleCommand,
  autoplayCommand,
  joinCommand,
  leaveCommand,
  clearCommand,
  queueCommand,
  // personal
  favouriteCommand,
  playlistCommand,
  historyCommand,
  statsCommand,
  profileCommand,
  bookmarkCommand,
  noteCommand,
  // audio
  equalizerCommand,
  studioCommand,
  lyricsCommand,
  // discovery
  discoverCommand,
  moodsCommand,
  // utility
  helpCommand,
  aboutCommand,
  premiumCommand,
  statusCommand,
  settingsCommand,
  pingCommand,
  developerCommand,
  shortcutsCommand
];

export const commandMap = new Map(commands.map((command) => [command.data.name, command]));
