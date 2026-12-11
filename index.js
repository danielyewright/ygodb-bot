import 'dotenv/config';
import { Client, GatewayIntentBits } from 'discord.js';
import { logger } from './logger.js';
import { getArtworkTimeoutMs, requireEnvironment } from './utils/config.js';
import { loadCommands, loadEvents } from './utils/loaders.js';

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

try {
  const { BOT_TOKEN } = requireEnvironment(['BOT_TOKEN']);
  getArtworkTimeoutMs();
  client.commands = await loadCommands();
  await loadEvents(client);
  await client.login(BOT_TOKEN);
}
catch (error) {
  logger.error('Bot startup failed', { error: error.message, stack: error.stack });
  client.destroy();
  process.exitCode = 1;
}
