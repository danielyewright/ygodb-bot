import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lookupBanlist } from '../utils/banlists.js';
import { banlistEmbed, data, execute } from '../commands/banlist.js';
import { logger } from '../logger.js';

logger.silent = true;
const snapshot = { id: 7, format: 'TCG', effective_date: '2026-10-19', entry_count: 240, unmatched_count: 1 };
const entries = Array.from({ length: 240 }, (_, index) => ({
  card_id: index === 95 ? null : index + 1,
  source_name: `Card ${index}`, allowed_copies: index < 90 ? 0 : index < 125 ? 1 : 2,
}));

test('status filtering collects a complete pinned snapshot before paginating matches', async () => {
  const requests = [];
  const options = {
    baseUrl: 'https://test.example/api/', cache: new Map(),
    request: async url => {
      requests.push(url.href);
      assert.equal(url.searchParams.has('status'), false);
      assert.equal(url.searchParams.get('limit'), '100');
      if (requests.length > 1) assert.equal(url.pathname, '/api/banlists/7');
      const offset = Number(url.searchParams.get('offset'));
      return Response.json({ snapshot, entries: entries.slice(offset, offset + 100), offset, limit: 100, total: 240 });
    },
  };
  const first = await lookupBanlist({ type: 'current', format: 'TCG', status: 'limited' }, options);
  assert.equal(first.total, 35);
  assert.equal(first.entries.length, 10);
  assert.equal(first.entries[0].source_name, 'Card 90');
  assert.equal(first.entries[5].card_id, null);
  assert.equal(requests.length, 3);
  const second = await lookupBanlist({ type: 'snapshot', id: 7, status: 'limited', page: 2 }, options);
  assert.equal(second.entries[0].source_name, 'Card 100');
  const last = await lookupBanlist({ type: 'snapshot', id: 7, status: 'limited', page: 4 }, options);
  assert.equal(last.entries.length, 5);
  const forbidden = await lookupBanlist({ type: 'current', format: 'TCG', status: 'forbidden' }, options);
  assert.equal(forbidden.total, 90);
  const semi = await lookupBanlist({ type: 'snapshot', id: 7, status: 'semi_limited' }, options);
  assert.equal(semi.total, 115);
  assert.equal(requests.length, 3);
});

test('empty matches have a zero filtered total and missing snapshots remain missing', async () => {
  const options = { cache: new Map(), request: async () => Response.json({
    snapshot: { ...snapshot, entry_count: 1 },
    entries: [entries[0]], total: 1, offset: 0, limit: 100,
  }) };
  const result = await lookupBanlist({ type: 'snapshot', id: 7, status: 'limited' }, options);
  assert.equal(result.total, 0);
  assert.deepEqual(result.entries, []);
  const embed = banlistEmbed({ type: 'snapshot', id: 7, status: 'limited', page: 1 }, result).toJSON();
  assert.match(embed.description, /No Limited entries/);
  assert.match(embed.title, /Limited/);
  assert.match(embed.footer.text, /Page 1 of 1/);
  assert.equal(await lookupBanlist({ type: 'snapshot', id: 9, status: 'limited' }, {
    cache: new Map(), request: async () => new Response('', { status: 404 }),
  }), null);
});

test('invalid filters, incomplete data, and failed chunk requests never produce partial results', async () => {
  for (const query of [{ type: 'current', format: 'TCG', status: 'unknown' },
    { type: 'list', status: 'limited' }, { type: 'card', cardId: '1', status: 'limited' }]) {
    await assert.rejects(lookupBanlist(query, { request: async () => assert.fail('Invalid query must not fetch') }), /status filter/);
  }
  await assert.rejects(lookupBanlist({ type: 'snapshot', id: 7, status: 'limited' }, {
    cache: new Map(), request: async () => Response.json({ snapshot, entries: [], total: 2, offset: 0, limit: 100 }),
  }), /Incomplete/);
  await assert.rejects(lookupBanlist({ type: 'snapshot', id: 7, status: 'limited' }, {
    cache: new Map(), request: async url => {
      if (url.searchParams.get('offset') === '100') return new Response('', { status: 500 });
      return Response.json({ snapshot, entries: entries.slice(0, 100), total: 240, offset: 0, limit: 100 });
    },
  }), /HTTP 500/);
});

test('filter choices are limited to entry lookups, and page buttons preserve the chosen status', async () => {
  const definitions = data.toJSON().options;
  for (const command of definitions) {
    const status = command.options.find(option => option.name === 'status');
    assert.equal(Boolean(status), ['current', 'snapshot'].includes(command.name));
    if (status) assert.deepEqual(status.choices.map(choice => choice.value), ['forbidden', 'limited', 'semi_limited']);
  }
  const handlers = {};
  const replies = [];
  const requests = [];
  const message = { createMessageComponentCollector: () => ({
    on: (event, handler) => { handlers[event] = handler; }, resetTimer: () => undefined,
  }) };
  await execute({
    user: { id: 'owner' }, deferReply: async () => undefined,
    options: {
      getSubcommand: () => 'current',
      getString: name => ({ format: 'TCG', status: 'limited' })[name] ?? null,
      getInteger: () => 1,
    },
    editReply: async payload => { replies.push(payload); return message; },
  }, async query => {
    requests.push(query);
    return { snapshot, entries: [entries[90]], total: 11, offset: (query.page - 1) * 10, limit: 10 };
  });
  await handlers.collect({
    customId: 'banlist:next', user: { id: 'owner' },
    deferUpdate: async () => undefined,
    editReply: async payload => { replies.push(payload); },
  });
  assert.equal(requests[1].status, 'limited');
  assert.equal(requests[1].type, 'snapshot');
  assert.equal(requests[1].id, 7);
  assert.match(replies.at(-1).embeds[0].toJSON().footer.text, /Page 2 of 2/);
  assert.equal(replies.at(-1).components[0].toJSON().components[1].disabled, true);
});
