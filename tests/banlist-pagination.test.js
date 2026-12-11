import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MessageFlags } from 'discord.js';
import { execute } from '../commands/banlist.js';
import { logger } from '../logger.js';

logger.silent = true;
const snapshot = { id: 7, format: 'TCG', effective_date: '2026-10-19', entry_count: 20, unmatched_count: 0 };
const detail = page => ({ snapshot, total: 20, offset: (page - 1) * 10, limit: 10,
  entries: [{ source_name: `Card on page ${page}`, card_id: page, allowed_copies: 1 }] });

async function session(type = 'current', lookup = async query => detail(query.page), values = {}) {
  const handlers = {};
  const replies = [];
  const requests = [];
  const resets = [];
  let config;
  const message = {
    edit: async payload => { replies.push(payload); },
    createMessageComponentCollector: options => {
      config = options;
      return {
        on: (event, handler) => { handlers[event] = handler; },
        resetTimer: optionsValue => { resets.push(optionsValue.time); },
      };
    },
  };
  const interaction = {
    user: { id: 'owner' }, deferred: false,
    deferReply: async () => { interaction.deferred = true; },
    options: {
      getSubcommand: () => type,
      getInteger: name => ({ page: 1, id: 7, ...values })[name] ?? null,
      getString: name => ({ format: 'TCG', ...values })[name] ?? null,
    },
    editReply: async payload => { replies.push(payload); return message; },
  };
  await execute(interaction, async query => {
    assert.equal(interaction.deferred, true);
    requests.push({ ...query });
    return lookup(query);
  });
  function click(customId, owner = 'owner') {
    const responses = [];
    const value = {
      customId, user: { id: owner }, deferred: false,
      deferUpdate: async () => { value.deferred = true; },
      editReply: async payload => { replies.push(payload); },
      reply: async payload => { responses.push(payload); },
      followUp: async payload => { responses.push(payload); },
    };
    return { value, responses };
  }
  return { handlers, replies, requests, resets, config, click };
}

function disabled(reply) {
  return reply.components[0].toJSON().components.map(component => component.disabled);
}

test('current list buttons preserve the initial snapshot and stop at page boundaries', async () => {
  const state = await session();
  assert.deepEqual(disabled(state.replies[0]), [true, false]);
  assert.equal(state.config.filter({ customId: 'card:next' }), false);
  const next = state.click('banlist:next');
  await state.handlers.collect(next.value);
  assert.equal(next.value.deferred, true);
  assert.deepEqual(state.requests[1], { type: 'snapshot', id: 7, page: 2, format: 'TCG' });
  assert.match(state.replies.at(-1).embeds[0].toJSON().footer.text, /Page 2 of 2/);
  assert.deepEqual(disabled(state.replies.at(-1)), [false, true]);
  await state.handlers.collect(state.click('banlist:next').value);
  assert.equal(state.requests.length, 2);
  await state.handlers.collect(state.click('banlist:previous').value);
  assert.equal(state.requests.at(-1).page, 1);
  assert.deepEqual(disabled(state.replies.at(-1)), [true, false]);
  await state.handlers.collect(state.click('banlist:previous').value);
  assert.equal(state.requests.length, 3);
});

test('snapshot lookup keeps its selected ID and initial page', async () => {
  const state = await session('snapshot', async query => detail(query.page), { page: 2, id: 42 });
  assert.deepEqual(disabled(state.replies[0]), [false, true]);
  await state.handlers.collect(state.click('banlist:previous').value);
  assert.equal(state.requests.at(-1).id, 42);
  assert.equal(state.requests.at(-1).page, 1);
});

test('snapshot history probes the next page so exact multiples of ten disable Next', async () => {
  const rows = Array.from({ length: 10 }, (_, index) => ({ ...snapshot, id: index + 1 }));
  const state = await session('list', async query => query.page <= 2 ? rows : [], { format: 'OCG' });
  assert.deepEqual(state.requests.map(query => query.page), [1, 2]);
  assert.deepEqual(disabled(state.replies[0]), [true, false]);
  await state.handlers.collect(state.click('banlist:next').value);
  assert.deepEqual(disabled(state.replies.at(-1)), [false, true]);
  assert.ok(state.requests.every(query => query.format === 'OCG'));
  assert.equal(state.requests.at(-1).page, 3);
});

test('empty or single-page results have disabled controls, and card status has none', async () => {
  const empty = await session('list', async () => []);
  assert.deepEqual(disabled(empty.replies[0]), [true, true]);
  assert.equal(empty.handlers.collect, undefined);
  const single = await session('snapshot', async () => ({ ...detail(1), total: 1 }));
  assert.deepEqual(disabled(single.replies[0]), [true, true]);
  const card = await session('card', async () => [], { card: '1' });
  assert.deepEqual(card.replies[0].components, []);
  assert.equal(card.handlers.collect, undefined);
});

test('only the requester resets the configured timeout and expiration disables both buttons', async t => {
  const previous = process.env.CARD_ARTWORK_TIMEOUT_SECONDS;
  process.env.CARD_ARTWORK_TIMEOUT_SECONDS = '300';
  t.after(() => {
    if (previous === undefined) delete process.env.CARD_ARTWORK_TIMEOUT_SECONDS;
    else process.env.CARD_ARTWORK_TIMEOUT_SECONDS = previous;
  });
  const state = await session();
  assert.equal(state.config.time, 300000);
  const other = state.click('banlist:next', 'other');
  await state.handlers.collect(other.value);
  assert.equal(state.requests.length, 1);
  assert.deepEqual(state.resets, []);
  assert.equal(other.responses[0].flags, MessageFlags.Ephemeral);
  await state.handlers.collect(state.click('banlist:next').value);
  assert.deepEqual(state.resets, [300000]);
  await state.handlers.end();
  assert.deepEqual(disabled(state.replies.at(-1)), [true, true]);
  const count = state.requests.length;
  await state.handlers.collect(state.click('banlist:previous').value);
  assert.equal(state.requests.length, count);
  assert.deepEqual(state.resets, [300000]);
});

test('failed page requests preserve the current page and permit a later retry', async () => {
  let fail = true;
  const state = await session('snapshot', async query => {
    if (query.page === 2 && fail) {
      fail = false;
      throw new Error('Offline');
    }
    return detail(query.page);
  });
  const click = state.click('banlist:next');
  await state.handlers.collect(click.value);
  assert.equal(state.replies.length, 1);
  assert.equal(click.responses[0].flags, MessageFlags.Ephemeral);
  await state.handlers.collect(state.click('banlist:next').value);
  assert.match(state.replies.at(-1).embeds[0].toJSON().footer.text, /Page 2 of 2/);
});

test('rapid clicks serialize without advancing beyond the last page', async () => {
  let release;
  let started;
  const startedPromise = new Promise(resolve => { started = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  const state = await session('snapshot', async query => {
    if (query.page === 2) {
      started();
      await gate;
    }
    return detail(query.page);
  });
  const first = state.handlers.collect(state.click('banlist:next').value);
  await startedPromise;
  const secondClick = state.click('banlist:next');
  const second = state.handlers.collect(secondClick.value);
  assert.equal(secondClick.value.deferred, true);
  release();
  await Promise.all([first, second]);
  assert.deepEqual(state.requests.map(query => query.page), [1, 2]);
  await state.handlers.end();
  assert.deepEqual(disabled(state.replies.at(-1)), [true, true]);
});

test('expiration waits for an in-flight page update before disabling the controls', async () => {
  let release;
  let started;
  const startedPromise = new Promise(resolve => { started = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  const state = await session('snapshot', async query => {
    if (query.page === 2) {
      started();
      await gate;
    }
    return detail(query.page);
  });
  const pending = state.handlers.collect(state.click('banlist:next').value);
  await startedPromise;
  const ending = state.handlers.end();
  release();
  await Promise.all([pending, ending]);
  assert.match(state.replies.at(-2).embeds[0].toJSON().footer.text, /Page 2 of 2/);
  assert.deepEqual(disabled(state.replies.at(-1)), [true, true]);
  const requests = state.requests.length;
  await state.handlers.collect(state.click('banlist:previous').value);
  assert.equal(state.requests.length, requests);
});
