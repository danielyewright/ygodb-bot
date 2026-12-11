import 'dotenv/config';
import { REST } from 'discord.js';
import { logger } from '../logger.js';
import { commandScope } from './command-scope.js';

try {
  const { token, scope, route } = commandScope();
  await new REST().setToken(token).put(route, { body: [] });
  logger.info('Successfully deleted commands', { scope });
}
catch (error) {
  logger.error('Command deletion failed', { error: error.message, stack: error.stack });
  process.exitCode = 1;
}
