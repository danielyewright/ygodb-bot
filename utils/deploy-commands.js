import 'dotenv/config';
import { REST } from 'discord.js';
import { logger } from '../logger.js';
import { loadCommands } from './loaders.js';
import { commandScope } from './command-scope.js';

try {
  const { token, scope, route } = commandScope();
  const commands = await loadCommands();
  if (!commands.size) throw new Error('No commands found; refusing to clear registered commands');
  const body = [...commands.values()].map(command => command.data.toJSON());
  await new REST().setToken(token).put(route, { body });
  logger.info('Successfully registered commands', { scope, count: body.length });
}
catch (error) {
  logger.error('Command deployment failed', { error: error.message, stack: error.stack });
  process.exitCode = 1;
}
