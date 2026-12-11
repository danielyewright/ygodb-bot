import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ComponentType, MessageFlags } from 'discord.js';
import { execute } from '../commands/banlist.js';
import { logger } from '../logger.js';

logger.silent = true;
const snapshot = { id: 7, format: 'TCG', effective_date: '2026-10-19', entry_count: 25, unmatched_count: 0 };
function result(query) {
  const total = { forbidden: 1, limited: 11, semi_limited: 0 }[query.status] ?? 25;
  return { snapshot, total, offset: (query.page - 1) * 10, limit: 10,
    entries: total ? [{ source_name: 'Card', card_id: 1,
      allowed_copies: { forbidden: 0, limited: 1, semi_limited: 2 }[query.status] ?? 0 }] : [] };
}

async function session(values = {}, lookup = async query => result(query)) {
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
        resetTimer: ({ time }) => { resets.push(time); },
      };
    },
  };
  await execute({
    user: { id: 'owner' }, deferReply: async () => undefined,
    options: {
      getSubcommand: () => 'current',
      getString: name => ({ format: 'TCG', ...values })[name] ?? null,
      getInteger: name => name === 'page' ? values.page ?? 1 : null,
    },
    editReply: async payload => { replies.push(payload); return message; },
  }, async query => {
    requests.push({ ...query });
    return lookup(query);
  });
  function interaction(customId, selected, user = 'owner') {
    const responses = [];
    const value = {
      customId, values: selected === undefined ? undefined : [selected], user: { id: user },
      deferred: false, deferUpdate: async () => { value.deferred = true; },
      editReply: async payload => { replies.push(payload); },
      reply: async payload => { responses.push(payload); },
      followUp: async payload => { responses.push(payload); },
    };
    return { value, responses };
  }
  return { handlers, replies, requests, resets, config, interaction };
}

const menu = reply => reply.components[1].toJSON().components[0];
const buttons = reply => reply.components[0].toJSON().components;
const selected = reply => menu(reply).options.find(option => option.default).value;

test('dropdown has all four choices and changing status resets the page on the pinned snapshot', async () => {
  const state = await session({ page: 2, status: 'limited' });
  assert.deepEqual(menu(state.replies[0]).options.map(option => option.label), ['All', 'Forbidden', 'Limited', 'Semi-limited']);
  assert.equal(selected(state.replies[0]), 'limited');
  assert.equal(state.config.filter({ customId: 'banlist:status', componentType: ComponentType.StringSelect }), true);
  assert.equal(state.config.filter({ customId: 'banlist:status', componentType: ComponentType.Button }), false);
  const change = state.interaction('banlist:status', 'forbidden');
  await state.handlers.collect(change.value);
  assert.equal(change.value.deferred, true);
  assert.deepEqual(state.requests.at(-1), { type: 'snapshot', id: 7, format: 'TCG', status: 'forbidden', page: 1 });
  assert.equal(selected(state.replies.at(-1)), 'forbidden');
  assert.deepEqual(buttons(state.replies.at(-1)).map(button => button.disabled), [true, true]);
  assert.equal(menu(state.replies.at(-1)).disabled, false);
  await state.handlers.collect(state.interaction('banlist:status', 'all').value);
  assert.equal(state.requests.at(-1).status, undefined);
  assert.equal(state.requests.at(-1).page, 1);
  assert.equal(selected(state.replies.at(-1)), 'all');
  await state.handlers.collect(state.interaction('banlist:next').value);
  assert.equal(state.requests.at(-1).page, 2);
  assert.equal(state.requests.at(-1).status, undefined);
});

test('empty and single-page filters keep the dropdown active so another status can be selected', async () => {
  for (const status of ['semi_limited', 'forbidden']) {
    const state = await session({ status });
    assert.ok(state.handlers.collect);
    assert.deepEqual(buttons(state.replies[0]).map(button => button.disabled), [true, true]);
    assert.equal(menu(state.replies[0]).disabled, false);
    await state.handlers.collect(state.interaction('banlist:status', 'limited').value);
    assert.equal(selected(state.replies.at(-1)), 'limited');
    assert.deepEqual(buttons(state.replies.at(-1)).map(button => button.disabled), [true, false]);
  }
});

test('dropdown is requester-only, validates selections, and shares the inactivity timer', async () => {
  const state = await session();
  const other = state.interaction('banlist:status', 'limited', 'other');
  await state.handlers.collect(other.value);
  assert.equal(other.responses[0].flags, MessageFlags.Ephemeral);
  const invalid = state.interaction('banlist:status', 'unknown');
  await state.handlers.collect(invalid.value);
  assert.equal(invalid.responses[0].flags, MessageFlags.Ephemeral);
  assert.equal(state.requests.length, 1);
  assert.deepEqual(state.resets, []);
  await state.handlers.collect(state.interaction('banlist:status', 'limited').value);
  assert.deepEqual(state.resets, [state.config.time]);
  await state.handlers.end();
  assert.equal(menu(state.replies.at(-1)).disabled, true);
  assert.ok(buttons(state.replies.at(-1)).every(button => button.disabled));
  const count = state.requests.length;
  await state.handlers.collect(state.interaction('banlist:status', 'all').value);
  assert.equal(state.requests.length, count);
  assert.equal(state.resets.length, 1);
});

test('a failed status change preserves the old selection and can be retried', async () => {
  let failed = false;
  const state = await session({}, async query => {
    if (query.status === 'limited' && !failed) {
      failed = true;
      throw new Error('Offline');
    }
    return result(query);
  });
  const change = state.interaction('banlist:status', 'limited');
  await state.handlers.collect(change.value);
  assert.equal(change.responses[0].flags, MessageFlags.Ephemeral);
  assert.equal(selected(state.replies.at(-1)), 'all');
  await state.handlers.collect(state.interaction('banlist:status', 'limited').value);
  assert.equal(selected(state.replies.at(-1)), 'limited');
});

test('a page click queued during a status change uses the new filtered page count', async () => {
  let release;
  let started;
  const startedPromise = new Promise(resolve => { started = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  const state = await session({}, async query => {
    if (query.status === 'limited' && query.page === 1) {
      started();
      await gate;
    }
    return result(query);
  });
  const change = state.handlers.collect(state.interaction('banlist:status', 'limited').value);
  await startedPromise;
  const next = state.interaction('banlist:next');
  const page = state.handlers.collect(next.value);
  assert.equal(next.value.deferred, true);
  release();
  await Promise.all([change, page]);
  assert.deepEqual(state.requests.map(query => [query.status, query.page]), [[undefined, 1], ['limited', 1], ['limited', 2]]);
  assert.equal(selected(state.replies.at(-1)), 'limited');
  assert.equal(buttons(state.replies.at(-1))[1].disabled, true);
});
