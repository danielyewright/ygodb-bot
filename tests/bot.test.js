import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { MessageFlags, Routes } from 'discord.js';
import { execute } from '../events/interactionCreate.js';
import { eventHandler, loadCommands, loadEvents } from '../utils/loaders.js';
import { commandScope } from '../utils/command-scope.js';
import { requireEnvironment } from '../utils/config.js';
import { logger } from '../logger.js';

logger.silent = true;

test('command failures use the appropriate response for each acknowledgement state', async () => {
  for (const state of ['fresh', 'deferred', 'replied', 'both']) {
    const calls = [];
    const interaction = {
      isAutocomplete: () => false,
      isChatInputCommand: () => true,
      commandName: 'failing',
      client: { commands: new Map([['failing', {
        execute: async () => { throw new Error('Command failed'); },
      }]]) },
      deferred: state === 'deferred' || state === 'both',
      replied: state === 'replied' || state === 'both',
      reply: async payload => calls.push(['reply', payload]),
      editReply: async payload => calls.push(['editReply', payload]),
      followUp: async payload => calls.push(['followUp', payload]),
    };
    await execute(interaction);
    const expected = interaction.replied ? 'followUp' : interaction.deferred ? 'editReply' : 'reply';
    assert.equal(calls.length, 1);
    assert.equal(calls[0][0], expected);
    if (expected !== 'editReply') assert.equal(calls[0][1].flags, MessageFlags.Ephemeral);
  }
});

test('unknown commands and rejected error replies are contained', async () => {
  let attempts = 0;
  await execute({
    isAutocomplete: () => false,
    isChatInputCommand: () => true,
    commandName: 'missing',
    client: { commands: new Map() },
    reply: async () => {
      attempts++;
      throw new Error('Interaction expired');
    },
  });
  assert.equal(attempts, 1);
  await execute({ isAutocomplete: () => false, isChatInputCommand: () => false });
});

test('event boundary catches synchronous throws and asynchronous rejections', async () => {
  const errors = [];
  const log = { error: (...args) => errors.push(args) };
  await eventHandler({ name: 'sync', execute: () => { throw new Error('sync'); } }, log)();
  await eventHandler({ name: 'async', execute: async () => { throw new Error('async'); } }, log)();
  assert.deepEqual(errors.map(([, details]) => details.event), ['sync', 'async']);
});

test('command loader uses declared names and rejects invalid or duplicate modules', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'discord-commands-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const url = pathToFileURL(directory + '/');
  const valid = 'export const data = { toJSON: () => ({ name: \'declared\' }) }; export async function execute() { return; }';
  await writeFile(join(directory, 'different-name.js'), valid);
  const commands = await loadCommands(url);
  assert.equal(commands.has('declared'), true);
  await writeFile(join(directory, 'duplicate.js'), valid);
  await assert.rejects(loadCommands(url), /duplicate command name/);
  await rm(join(directory, 'duplicate.js'));
  await writeFile(join(directory, 'invalid.js'), 'export const data = {};');
  await assert.rejects(loadCommands(url), /Invalid command/);
});

test('event loader validates all modules before registering listeners', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'discord-events-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const url = pathToFileURL(directory + '/');
  const calls = [];
  const client = { on: (...args) => calls.push(args), once: (...args) => calls.push(args) };
  await writeFile(join(directory, 'a.js'), 'export const name = \'ready\'; export const once = true; export function execute() { return; }');
  await writeFile(join(directory, 'b.js'), 'export const name = \'invalid\';');
  await assert.rejects(loadEvents(client, url), /Invalid event/);
  assert.equal(calls.length, 0);
  await rm(join(directory, 'b.js'));
  await loadEvents(client, url);
  assert.equal(calls[0][0], 'ready');
});

test('deployment scope defaults to guild and global does not require a guild id', () => {
  const environment = { BOT_TOKEN: 'test-token', CLIENT_ID: '123', GUILD_ID: '456' };
  assert.equal(commandScope([], environment).route, Routes.applicationGuildCommands('123', '456'));
  assert.equal(commandScope(['--guild'], environment).scope, 'guild');
  assert.equal(commandScope(['--global'], { BOT_TOKEN: 'test-token', CLIENT_ID: '123' }).route,
    Routes.applicationCommands('123'));
  assert.throws(() => commandScope(['--unknown'], environment), /Usage/);
  assert.throws(() => commandScope([], { BOT_TOKEN: 'test-token', CLIENT_ID: '123' }), /GUILD_ID/);
  assert.throws(() => requireEnvironment(['BOT_TOKEN'], { BOT_TOKEN: ' ' }), /BOT_TOKEN/);
});
