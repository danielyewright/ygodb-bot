import { Routes } from 'discord.js';
import { requireEnvironment } from './config.js';

export function commandScope(args = process.argv.slice(2), environment = process.env) {
  if (args.length > 1 || (args.length === 1 && !['--guild', '--global'].includes(args[0]))) {
    throw new Error('Usage: pass --guild (default) or --global');
  }
  const scope = args[0] === '--global' ? 'global' : 'guild';
  const required = ['BOT_TOKEN', 'CLIENT_ID'];
  if (scope === 'guild') required.push('GUILD_ID');
  const config = requireEnvironment(required, environment);
  return {
    token: config.BOT_TOKEN,
    scope,
    route: scope === 'global'
      ? Routes.applicationCommands(config.CLIENT_ID)
      : Routes.applicationGuildCommands(config.CLIENT_ID, config.GUILD_ID),
  };
}
