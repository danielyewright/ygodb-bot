import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lookupBanlist, restrictionText } from '../utils/banlists.js';
import { autocomplete, banlistEmbed, data, execute } from '../commands/banlist.js';
import { cardEmbed } from '../commands/card.js';
import { execute as help } from '../commands/help.js';
import { loadCommands } from '../utils/loaders.js';
import { logger } from '../logger.js';

logger.silent = true;
const snapshot = {
  id: 1, format: 'TCG', effective_date: '2026-10-19', fetched_at: '2026-12-11T14:50:53Z',
  source_url: 'https://www.yugioh-card.com/eu/play/forbidden-and-limited-list/',
  entry_count: 11, unmatched_count: 1,
};
const entries = [{ card_id: 21044178, source_name: 'Abyss Dweller', allowed_copies: 0, match_issue: null },
  { card_id: null, source_name: 'Unmapped card', allowed_copies: 1, match_issue: 'card_not_found' }];
const restrictions = [
  { format: 'TCG', status: 'unlimited', allowed_copies: 3, banlist_id: 1, effective_date: '2026-10-19' },
  { format: 'OCG', status: 'unknown', allowed_copies: null, reason: 'unresolved_source_entries', banlist_id: 2 },
];

test('all banlist lookups use documented routes, format filters, and pagination', async () => {
  const cases = [
    [{ type: 'current', format: 'OCG', page: 2 }, '/custom/api/banlists/current/OCG', { snapshot, entries, total: 11, offset: 10, limit: 10 }],
    [{ type: 'snapshot', id: 7, page: 2 }, '/custom/api/banlists/7', { snapshot, entries, total: 11, offset: 10, limit: 10 }],
    [{ type: 'list', format: 'TCG' }, '/custom/api/banlists', [snapshot]],
    [{ type: 'card', cardId: '08379983' }, '/custom/api/cards/8379983/banlists', restrictions],
  ];
  for (const [query, path, response] of cases) {
    const result = await lookupBanlist(query, {
      baseUrl: 'https://example.test/custom/api', cache: new Map(),
      request: async (url, { signal }) => {
        assert.equal(url.pathname, path);
        assert.ok(signal instanceof AbortSignal);
        if (query.type === 'card') {assert.equal(url.search, '');}
        else {
          assert.equal(url.searchParams.get('limit'), '10');
          assert.equal(url.searchParams.get('offset'), query.page === 2 ? '10' : '0');
        }
        if (query.type === 'list') assert.equal(url.searchParams.get('format'), 'TCG');
        return Response.json(response);
      },
    });
    assert.deepEqual(result, response);
  }
});

test('banlist cache refreshes after a minute and is isolated by endpoint and page', async () => {
  const cache = new Map();
  let calls = 0;
  const options = { baseUrl: 'https://one.example/api/', cache, request: async () => {
    calls++;
    return Response.json([snapshot]);
  } };
  await lookupBanlist({ type: 'list' }, options);
  await lookupBanlist({ type: 'list' }, options);
  assert.equal(calls, 1);
  await lookupBanlist({ type: 'list', page: 2 }, options);
  await lookupBanlist({ type: 'list' }, { ...options, baseUrl: 'https://two.example/api/' });
  assert.equal(calls, 3);
  for (const value of cache.values()) value.expiresAt = 0;
  await lookupBanlist({ type: 'list' }, options);
  assert.equal(calls, 4);
});

test('API failures and malformed restriction data are not interpreted as unrestricted', async () => {
  const query = { type: 'card', cardId: '1' };
  const options = { cache: new Map() };
  assert.equal(await lookupBanlist(query, { ...options, request: async () => new Response('', { status: 404 }) }), null);
  for (const status of [429, 500]) {
    await assert.rejects(lookupBanlist(query, { ...options, request: async () => new Response('', { status }) }), /HTTP/);
  }
  for (const body of [{}, [{ format: 'TCG', status: 'unlimited', allowed_copies: null }]]) {
    await assert.rejects(lookupBanlist(query, { ...options, request: async () => Response.json(body) }), /Invalid banlist API/);
  }
  await assert.rejects(lookupBanlist(query, { ...options, request: async () => { throw new Error('timeout'); } }), /timeout/);
  for (const input of [{ type: 'current', format: 'invalid' }, { type: 'snapshot', id: -1 },
    { type: 'list', page: 0 }, { type: 'card', cardId: '../cards' }]) {
    await assert.rejects(lookupBanlist(input, { request: async () => assert.fail('No request expected') }));
  }
});

test('embeds preserve unknown reasons, unresolved entries, source dates, and page counts', () => {
  const card = banlistEmbed({ type: 'card', cardId: '1' }, restrictions).toJSON();
  assert.match(card.fields[0].value, /Unlimited \(3 copies\)/);
  assert.match(card.fields[1].value, /Unknown.*unresolved/);
  assert.doesNotMatch(card.fields[1].value, /Unlimited/);
  const filtered = banlistEmbed({ type: 'card', cardId: '1', format: 'OCG' }, restrictions).toJSON();
  assert.equal(filtered.fields.length, 1);
  const detail = banlistEmbed({ type: 'current', format: 'TCG', page: 2 }, { snapshot, entries, total: 11 }).toJSON();
  assert.match(detail.description, /Abyss Dweller.*Forbidden \(0\)/);
  assert.match(detail.description, /unresolved card/);
  assert.match(detail.title, /2026-10-19/);
  assert.match(detail.fields[0].value, /Official source/);
  assert.match(detail.footer.text, /Page 2 of 2/);
  const empty = banlistEmbed({ type: 'list', page: 3 }, []).toJSON();
  assert.match(empty.description, /No snapshots/);
  assert.match(restrictionText({ status: 'unknown', reason: 'no_snapshot' }), /No effective banlist/);
  assert.match(restrictionText({ status: 'unknown', reason: 'new_reason' }), /Unknown/);
});

function interaction(type, values = {}) {
  const state = { deferred: false, replies: [], user: { id: 'owner' } };
  state.deferReply = async () => { state.deferred = true; };
  state.options = {
    getSubcommand: () => type,
    getString: key => values[key] ?? null,
    getInteger: key => values[key] ?? null,
  };
  state.editReply = async payload => {
    state.replies.push(payload);
    return { createMessageComponentCollector: () => ({ on: () => undefined }) };
  };
  return state;
}

test('command defers before all four lookup types and formats results', async () => {
  for (const type of ['current', 'list', 'snapshot', 'card']) {
    const state = interaction(type, { format: 'TCG', id: 1, card: '08379983', page: 1 });
    await execute(state, async query => {
      assert.equal(state.deferred, true);
      assert.equal(query.type, type);
      if (type === 'card') return restrictions;
      if (type === 'list') return [snapshot];
      return { snapshot, entries, total: 11 };
    });
    assert.equal(state.replies[0].embeds.length, 1);
  }
});

test('command handles missing data, invalid selections, and failed API requests', async () => {
  const invalid = interaction('card', { card: 'Dark Magician' });
  await execute(invalid, async () => assert.fail('Name needs autocomplete selection'));
  assert.match(invalid.replies[0].content, /Select a card/);
  const missing = interaction('current', { format: 'TCG' });
  await execute(missing, async () => null);
  assert.match(missing.replies[0].content, /No banlist found/);
  const failed = interaction('list');
  await execute(failed, async () => { throw new Error('API down'); });
  assert.match(failed.replies[0].content, /unavailable/);
});

test('banlist card autocomplete uses passcode choices and handles failures', async () => {
  for (const fail of [false, true]) {
    let response;
    await autocomplete({
      options: { getFocused: full => full ? { name: 'card', value: 'Wizard' } : 'Wizard' },
      respond: async choices => { response = choices; },
    }, async query => {
      assert.equal(query, 'Wizard');
      if (fail) throw new Error('Timeout');
      return [{ name: 'Wizard', value: '1' }];
    });
    assert.equal(response.length, fail ? 0 : 1);
  }
});

test('card details show reported restrictions without inferring an unlimited status', () => {
  const embed = cardEmbed({ id: 1, name: 'Card', card_category: 'Monster', card_text: 'Text', banlists: restrictions }).toJSON();
  assert.match(embed.fields.find(field => field.name === 'TCG banlist').value, /Unlimited/);
  assert.match(embed.fields.find(field => field.name === 'OCG banlist').value, /Unknown/);
});

test('banlist module is dynamically loaded and help lists its subcommand usage', async () => {
  assert.equal(data.toJSON().options.length, 4);
  const commands = await loadCommands();
  assert.equal(commands.has('banlist'), true);
  let reply;
  await help({ client: { commands }, reply: async payload => { reply = payload; } });
  const embed = reply.embeds[0].toJSON();
  for (const type of ['current', 'list', 'snapshot', 'card']) {
    assert.ok(embed.description.includes(`/banlist ${type}`));
  }
  assert.ok(embed.fields.some(field => field.name === 'Banlist lookups'));
});
