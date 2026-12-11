import { Events, ActivityType } from 'discord.js';
import { logger } from '../logger.js';

export const once = true;
export const name = Events.ClientReady;

export function execute(client) {
  logger.info('Successfully logged in', { user: client.user.tag });
  client.user.setActivity({ name: 'over the card archives', type: ActivityType.Watching });
}
