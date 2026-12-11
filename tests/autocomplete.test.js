import { test } from 'node:test';
import assert from 'node:assert/strict';
import { autocompleteCards } from '../utils/cards.js';
import { autocomplete, data, execute as executeCard } from '../commands/card.js';
import { execute as dispatch } from '../events/interactionCreate.js';
import { logger } from '../logger.js';

logger.silent = true;

test('name suggestions use the configured API, encode input, and cache without images', async () => {
  let calls = 0;
  const cache = new Map();
  const options = {
    baseUrl: 'http://localhost:8000/custom/api', cache,
    request: async (url, { signal }) => {
      calls++;
      assert.equal(url.pathname, '/custom/api/cards');
      assert.equal(url.searchParams.get('name'), 'Dark & Magician');
      assert.equal(url.searchParams.get('limit'), '25');
      assert.ok(signal instanceof AbortSignal);
      return Response.json([{ id: 46986414, name: 'Dark Magician' }]);
    },
  };
  const choices = await autocompleteCards(' Dark & Magician ', options);
  assert.deepEqual(choices, [{ name: 'Dark Magician · 46986414', value: '46986414' }]);
  await autocompleteCards('dark & magician', options);
  assert.equal(calls, 1);
  await autocompleteCards('Dark & Magician', { ...options, baseUrl: 'http://localhost:9000/custom/api/' });
  assert.equal(calls, 2);
  for (const entry of cache.values()) entry.expiresAt = 0;
  await autocompleteCards('Dark & Magician', options);
  assert.equal(calls, 3);
});

test('suggestions prefer exact matches, deduplicate, and obey Discord choice limits', async () => {
  const cards = Array.from({ length: 30 }, (_, index) => ({ id: index + 1, name: 'X'.repeat(150) + index }));
  cards.push({ id: 99, name: 'Wizard' }, { id: 99, name: 'Wizard' }, { id: 'bad', name: 'Bad' }, null);
  const choices = await autocompleteCards('Wizard', {
    cache: new Map(), request: async () => Response.json(cards),
  });
  assert.equal(choices.length, 25);
  assert.equal(choices[0].value, '99');
  assert.equal(new Set(choices.map(choice => choice.value)).size, choices.length);
  assert.ok(choices.every(choice => choice.name.length <= 100 && /^\d{1,8}$/.test(choice.value)));
});

test('empty and short name input skip the API while passcodes remain usable', async () => {
  const options = { request: async () => assert.fail('API should not be requested') };
  for (const query of ['', ' ', 'a']) assert.deepEqual(await autocompleteCards(query, options), []);
  assert.deepEqual(await autocompleteCards('08379983', options), [
    { name: 'Look up passcode 08379983', value: '08379983' },
  ]);
});

test('autocomplete fails gracefully for API errors, malformed data, and timeouts', async () => {
  for (const request of [
    async () => new Response('', { status: 429 }),
    async () => Response.json({ error: 'broken' }),
    async () => { throw new DOMException('Timed out', 'TimeoutError'); },
  ]) {
    let reply;
    await autocomplete({
      options: { getFocused: () => ({ name: 'card_id', value: 'Wizard' }) },
      respond: async choices => { reply = choices; },
    }, query => autocompleteCards(query, { request, cache: new Map() }));
    assert.deepEqual(reply, []);
  }
});

test('command schema enables names and selections still execute by passcode', async () => {
  const option = data.toJSON().options[0];
  assert.equal(option.autocomplete, true);
  assert.equal(option.name, 'card_id');
  assert.equal(option.max_length, 100);
  let suggestions;
  await autocomplete({
    options: { getFocused: () => ({ name: 'card_id', value: 'Lunalight' }) },
    respond: async choices => { suggestions = choices; },
  }, async () => [{ name: 'Lunalight Gold Leo · 08379983', value: '8379983' }]);
  let selected;
  await executeCard({
    deferReply: async () => undefined,
    options: { getString: () => suggestions[0].value },
    editReply: async () => undefined,
  }, async id => { selected = id; return null; });
  assert.equal(selected, '8379983');
});

test('unselected names provide instructions without invoking card detail lookup', async () => {
  let reply;
  await executeCard({
    deferReply: async () => undefined,
    options: { getString: () => 'Dark Magician' },
    editReply: async payload => { reply = payload; },
  }, async () => assert.fail('Name text must not be used as a passcode'));
  assert.match(reply.content, /Select a card from the suggestions/);
});

test('dispatcher routes autocomplete dynamically and does not respond twice', async () => {
  let calls = 0;
  const responses = [];
  const interaction = {
    isAutocomplete: () => true,
    commandName: 'card', responded: false,
    client: { commands: new Map([['card', { autocomplete: async value => {
      calls++;
      await value.respond([{ name: 'Card', value: '1' }]);
    } }]]) },
    respond: async choices => { responses.push(choices); interaction.responded = true; },
  };
  await dispatch(interaction);
  assert.equal(calls, 1);
  assert.equal(responses.length, 1);
});

test('dispatcher handles missing handlers, rejected handlers, and expired autocomplete', async () => {
  for (const handler of [undefined, async () => { throw new Error('Failed'); }]) {
    let reply;
    await dispatch({
      isAutocomplete: () => true, commandName: 'unknown',
      client: { commands: new Map([['unknown', { autocomplete: handler }]]) },
      respond: async choices => { reply = choices; },
    });
    assert.deepEqual(reply, []);
  }
  await dispatch({
    isAutocomplete: () => true, commandName: 'gone',
    client: { commands: new Map() },
    respond: async () => { throw new Error('Unknown interaction'); },
  });
});
