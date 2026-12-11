import { Events } from 'discord.js';
import { logger } from '../logger.js';

export const name = Events.GuildCreate;
export const once = false;

export async function execute(guild) {
  logger.info('Joined a server', {
    guildId: guild.id,
    guildName: guild.name,
  });
}
