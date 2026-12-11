import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ComponentType, MessageFlags } from 'discord.js';
import { execute } from '../commands/card.js';
import { loadCardArtwork } from '../utils/cards.js';
import { logger } from '../logger.js';

logger.silent = true;
const card = {
  id: 46986414, name: 'Dark Magician', card_category: 'Monster', card_text: 'A wizard.',
  images: [1, 46986414, 3].map(id => ({ id, image_url: `https://ygodb.com/images/cards/${id}.jpg` })),
};

async function session(loadArtwork = async (value, options) => ({
  card: value, artworkIndex: options.artworkIndex, image: Buffer.from(String(options.artworkIndex)),
})) {
  const handlers = {};
  const replies = [];
  let config;
  let now = 0;
  let deadline;
  const message = {
    edit: async payload => { replies.push(payload); },
    createMessageComponentCollector: options => {
      config = options;
      deadline = options.time;
      return {
        on: (event, handler) => {
          handlers[event] = event === 'collect' ? async click => {
            click.editReply = async payload => { replies.push(payload); };
            await handler(click);
          } : handler;
        },
        resetTimer: ({ time }) => { deadline = now + time; },
      };
    },
  };
  await execute({
    user: { id: 'owner' },
    deferReply: async () => undefined,
    options: { getString: () => String(card.id) },
    editReply: async payload => { replies.push(payload); return message; },
  }, async () => ({ card, image: Buffer.from('initial'), artworkIndex: 1 }), loadArtwork);
  return {
    handlers, replies, config,
    advanceTime: async milliseconds => {
      now += milliseconds;
      if (now >= deadline) await handlers.end();
    },
  };
}

function button(customId, userId = 'owner') {
  const responses = [];
  const interaction = {
    customId, user: { id: userId }, deferred: false,
    deferUpdate: async () => { interaction.deferred = true; },
    reply: async payload => { responses.push(payload); },
    followUp: async payload => { responses.push(payload); },
  };
  return { interaction, responses };
}

test('artwork buttons disable at the boundaries and replace old attachments', async () => {
  const { handlers, replies, config } = await session();
  assert.equal(config.componentType, ComponentType.Button);
  assert.equal(config.time, 120000);
  assert.equal(config.filter({ customId: 'other' }), false);
  assert.equal(replies[0].components[0].toJSON().components.length, 2);
  assert.match(replies[0].embeds[0].toJSON().footer.text, /Artwork 2\/3/);
  assert.deepEqual(replies[0].components[0].toJSON().components.map(component => component.disabled), [false, false]);
  for (const [id, position] of [['card:next', 3], ['card:previous', 2], ['card:previous', 1]]) {
    const click = button(id);
    await handlers.collect(click.interaction);
    assert.equal(click.interaction.deferred, true);
    const reply = replies.at(-1);
    assert.match(reply.embeds[0].toJSON().footer.text, new RegExp(`Artwork ${position}/3`));
    assert.deepEqual(reply.attachments, []);
    assert.equal(reply.files.length, 1);
    assert.deepEqual(reply.components[0].toJSON().components.map(component => component.disabled),
      [position === 1, position === 3]);
  }
});

test('only the original requester can use artwork controls', async () => {
  let loads = 0;
  const { handlers, replies } = await session(async () => { loads++; });
  const click = button('card:next', 'someone-else');
  await handlers.collect(click.interaction);
  assert.equal(loads, 0);
  assert.equal(replies.length, 1);
  assert.equal(click.responses[0].flags, MessageFlags.Ephemeral);
});

test('Previous and Next restart the inactivity timeout without a fixed session limit', async () => {
  const { handlers, replies, advanceTime } = await session();
  await advanceTime(119000);
  await handlers.collect(button('card:next').interaction);
  await advanceTime(119000);
  assert.equal(replies.at(-1).components[0].toJSON().components.every(component => component.disabled), false);
  await handlers.collect(button('card:previous').interaction);
  await advanceTime(119000);
  assert.equal(replies.at(-1).components[0].toJSON().components.every(component => component.disabled), false);
  await advanceTime(1000);
  assert.equal(replies.at(-1).components[0].toJSON().components.every(component => component.disabled), true);
});

test('another user cannot extend the inactivity deadline', async () => {
  const { handlers, replies, advanceTime } = await session();
  await advanceTime(119000);
  await handlers.collect(button('card:next', 'someone-else').interaction);
  await advanceTime(1000);
  assert.equal(replies.at(-1).components[0].toJSON().components.every(component => component.disabled), true);
});

test('configured inactivity interval is used for initial expiration and requester resets', async t => {
  const previous = process.env.CARD_ARTWORK_TIMEOUT_SECONDS;
  process.env.CARD_ARTWORK_TIMEOUT_SECONDS = '300';
  t.after(() => {
    if (previous === undefined) delete process.env.CARD_ARTWORK_TIMEOUT_SECONDS;
    else process.env.CARD_ARTWORK_TIMEOUT_SECONDS = previous;
  });
  const { handlers, replies, config, advanceTime } = await session();
  assert.equal(config.time, 300000);
  await advanceTime(299000);
  await handlers.collect(button('card:next').interaction);
  await advanceTime(299000);
  assert.equal(replies.at(-1).components[0].toJSON().components.every(component => component.disabled), false);
  await advanceTime(1000);
  assert.equal(replies.at(-1).components[0].toJSON().components.every(component => component.disabled), true);
});

test('stale clicks at either boundary are acknowledged without loading or editing', async () => {
  const selected = [];
  const { handlers, replies } = await session(async (value, { artworkIndex }) => {
    selected.push(artworkIndex);
    return { card: value, artworkIndex, image: Buffer.from('art') };
  });
  await handlers.collect(button('card:previous').interaction);
  const firstCount = replies.length;
  const previous = button('card:previous');
  await handlers.collect(previous.interaction);
  assert.equal(previous.interaction.deferred, true);
  assert.equal(replies.length, firstCount);
  await handlers.collect(button('card:next').interaction);
  await handlers.collect(button('card:next').interaction);
  const lastCount = replies.length;
  const next = button('card:next');
  await handlers.collect(next.interaction);
  assert.equal(next.interaction.deferred, true);
  assert.equal(replies.length, lastCount);
  assert.deepEqual(selected, [0, 1, 2]);
});

test('a card initially showing its first or last image has correct disabled controls', async () => {
  for (const index of [0, 2]) {
    let reply;
    await execute({
      user: { id: 'owner' },
      deferReply: async () => undefined,
      options: { getString: () => String(card.id) },
      editReply: async payload => {
        reply = payload;
        return { createMessageComponentCollector: () => ({ on: () => undefined }) };
      },
    }, async () => ({ card, artworkIndex: index, image: Buffer.from('art') }));
    assert.deepEqual(reply.components[0].toJSON().components.map(component => component.disabled),
      [index === 0, index === 2]);
  }
});

test('rapid clicks are acknowledged immediately and processed sequentially', async () => {
  let release;
  let started;
  const startedPromise = new Promise(resolve => { started = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  const selected = [];
  const { handlers, replies } = await session(async (value, { artworkIndex }) => {
    selected.push(artworkIndex);
    if (selected.length === 1) {
      started();
      await gate;
    }
    return { card: value, artworkIndex, image: Buffer.from('art') };
  });
  const first = button('card:next');
  const second = button('card:next');
  const firstTask = handlers.collect(first.interaction);
  await startedPromise;
  const secondTask = handlers.collect(second.interaction);
  assert.equal(second.interaction.deferred, true);
  release();
  await Promise.all([firstTask, secondTask]);
  assert.deepEqual(selected, [2]);
  assert.match(replies.at(-1).embeds[0].toJSON().footer.text, /Artwork 3\/3/);
});

test('expired controls are disabled after any pending edit finishes', async () => {
  let release;
  let started;
  const startedPromise = new Promise(resolve => { started = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  const { handlers, replies } = await session(async (value, { artworkIndex }) => {
    started();
    await gate;
    return { card: value, artworkIndex, image: Buffer.from('art') };
  });
  const pending = handlers.collect(button('card:next').interaction);
  await startedPromise;
  const ended = handlers.end();
  release();
  await Promise.all([pending, ended]);
  assert.equal(replies.at(-1).components[0].toJSON().components.every(component => component.disabled), true);
  assert.equal(replies.at(-1).files, undefined);
  const count = replies.length;
  await handlers.collect(button('card:next').interaction);
  assert.equal(replies.length, count);
});

test('failed navigation preserves the current position and later clicks recover', async () => {
  let failed = false;
  const { handlers, replies } = await session(async (value, { artworkIndex }) => {
    if (!failed) {
      failed = true;
      throw new Error('Unavailable');
    }
    return { card: value, artworkIndex, imageUnavailable: true };
  });
  const click = button('card:next');
  await handlers.collect(click.interaction);
  assert.equal(click.responses[0].flags, MessageFlags.Ephemeral);
  assert.equal(replies.length, 1);
  await handlers.collect(button('card:next').interaction);
  assert.match(replies.at(-1).embeds[0].toJSON().footer.text, /Artwork 3\/3/);
  assert.match(replies.at(-1).content, /image is currently unavailable/);
  assert.equal(replies.at(-1).files.length, 0);
  assert.deepEqual(replies.at(-1).attachments, []);
});

test('cards without alternate artwork do not create collectors or controls', async () => {
  for (const images of [[], card.images.slice(0, 1)]) {
    let reply;
    await execute({
      deferReply: async () => undefined,
      options: { getString: () => String(card.id) },
      editReply: async payload => { reply = payload; },
    }, async () => ({ card: { ...card, images }, artworkIndex: 0 }));
    assert.deepEqual(reply.components, []);
  }
});

test('selected alternate artwork uses its own fallback filename and cache', async t => {
  const directory = pathToFileURL((await mkdtemp(join(tmpdir(), 'deckard-artwork-'))) + '/');
  t.after(() => rm(directory, { recursive: true, force: true }));
  const requested = [];
  const options = {
    directory, baseUrl: 'http://localhost:8000/api/',
    imageBaseUrl: 'http://localhost:5173/images/cards/',
    request: async url => {
      requested.push(url.href);
      if (url.hostname === 'ygodb.com') throw new Error('Offline');
      return new Response(Buffer.from(url.pathname), { headers: { 'content-type': 'image/jpeg' } });
    },
  };
  const first = await loadCardArtwork(card, { ...options, artworkIndex: 0 });
  assert.equal(first.image.toString(), '/images/cards/1.jpg');
  const next = await loadCardArtwork(card, { ...options, artworkIndex: 2 });
  assert.equal(next.image.toString(), '/images/cards/3.jpg');
  await loadCardArtwork(card, { ...options, artworkIndex: 0 });
  assert.equal(requested.length, 4);
  await assert.rejects(loadCardArtwork(card, { ...options, artworkIndex: 3 }), /Invalid artwork index/);
});
