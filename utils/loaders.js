import { readdir } from 'node:fs/promises';
import { Collection } from 'discord.js';
import { logger } from '../logger.js';

async function modulesIn(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = entries.filter(entry => entry.isFile() && entry.name.endsWith('.js'));
  files.sort((a, b) => a.name.localeCompare(b.name));
  return Promise.all(files.map(async file => ({
    file: file.name,
    module: await import(new URL(file.name, directory).href),
  })));
}

export async function loadCommands(directory = new URL('../commands/', import.meta.url)) {
  const commands = new Collection();
  for (const { file, module: command } of await modulesIn(directory)) {
    if (typeof command.data?.toJSON !== 'function' || typeof command.execute !== 'function') {
      throw new Error(`Invalid command ${file}: expected data builder and execute function`);
    }
    const data = command.data.toJSON();
    if (!data.name || commands.has(data.name)) {
      throw new Error(`Missing or duplicate command name in ${file}`);
    }
    commands.set(data.name, command);
  }
  return commands;
}

export function eventHandler(event, log = logger) {
  return (...args) => Promise.resolve()
    .then(() => event.execute(...args))
    .catch(error => {
      log.error('Event execution failed', {
        event: event.name, error: error.message, stack: error.stack,
      });
    });
}

export async function loadEvents(client, directory = new URL('../events/', import.meta.url)) {
  const events = await modulesIn(directory);
  for (const { file, module: event } of events) {
    if (typeof event.name !== 'string' || !event.name ||
        typeof event.once !== 'boolean' || typeof event.execute !== 'function') {
      throw new Error(`Invalid event ${file}: expected name, once, and execute`);
    }
  }
  for (const { module: event } of events) {
    client[event.once ? 'once' : 'on'](event.name, eventHandler(event));
  }
}
