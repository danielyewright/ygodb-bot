import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { execute, cardEmbed } from '../commands/card.js';
import { searchCard } from '../utils/cards.js';
import { logger } from '../logger.js';

logger.silent = true;
const card = {
  id: 46986414, name: 'Dark Magician', type: 'Normal Monster',
  desc: 'The ultimate wizard.', race: 'Spellcaster', attribute: 'DARK',
  level: 7, atk: 2500, def: 2100,
  card_images: [{ image_url: 'https://images.ygoprodeck.com/images/cards/46986414.jpg' }],
};

test('lookup encodes input, falls back to partial search, and caches data and images', async t => {
  const directory = pathToFileURL((await mkdtemp(join(tmpdir(), 'deckard-card-'))) + '/');
  t.after(() => rm(directory, { recursive: true, force: true }));
  const requests = [];
  const request = async url => {
    requests.push(url);
    if (url.searchParams.has('name')) {
      assert.equal(url.searchParams.get('name'), 'Dark & Magician');
      return new Response(JSON.stringify({ error: 'No card matching your query was found in the database.' }), { status: 400 });
    }
    if (url.searchParams.has('fname')) return Response.json({ data: [card] });
    return new Response(Buffer.from('image'));
  };
  const result = await searchCard('Dark & Magician', { directory, request });
  assert.equal(result.card.name, 'Dark Magician');
  assert.equal(result.image.toString(), 'image');
  await searchCard('dark & magician', { directory, request });
  assert.equal(requests.length, 3);
});

test('lookup distinguishes no matches from rate limits and invalid responses', async t => {
  const directory = pathToFileURL((await mkdtemp(join(tmpdir(), 'deckard-card-'))) + '/');
  t.after(() => rm(directory, { recursive: true, force: true }));
  const missing = async () => new Response(JSON.stringify({ error: 'No card matching your query was found' }), { status: 400 });
  assert.equal(await searchCard('missing', { directory, request: missing }), null);
  await assert.rejects(searchCard('limited', { directory, request: async () => new Response('', { status: 429 }) }), /rate limit/);
  await assert.rejects(searchCard('broken', { directory, request: async () => Response.json({ unexpected: true }) }), /Invalid card API/);
  await assert.rejects(searchCard('offline', { directory, request: async () => { throw new Error('timeout'); } }), /timeout/);
});

test('configured base URL preserves its path and supports custom images without mixing caches', async t => {
  const directory = pathToFileURL((await mkdtemp(join(tmpdir(), 'deckard-custom-api-'))) + '/');
  t.after(() => rm(directory, { recursive: true, force: true }));
  const requests = [];
  const request = async url => {
    requests.push(url.href);
    if (url.pathname.endsWith('cardinfo.php')) {
      return Response.json({ data: [{ ...card, card_images: [{ image_url: 'images/card.jpg' }] }] });
    }
    return new Response(Buffer.from(url.origin));
  };
  for (const baseUrl of ['http://localhost:3000/custom/api', 'https://cards.example/api/']) {
    const result = await searchCard('Dark Magician', { directory, request, baseUrl });
    assert.equal(result.image.toString(), new URL(baseUrl).origin);
  }
  assert.equal(requests.length, 4);
  assert.equal(new URL(requests[0]).pathname, '/custom/api/cardinfo.php');
  assert.equal(new URL(requests[1]).pathname, '/custom/api/images/card.jpg');
  await searchCard('Dark Magician', { directory, request, baseUrl: 'http://localhost:3000/custom/api/' });
  assert.equal(requests.length, 4);
});

test('lookup reads YGODB_API_BASE_URL from the environment and rejects invalid configuration', async t => {
  const directory = pathToFileURL((await mkdtemp(join(tmpdir(), 'deckard-api-env-'))) + '/');
  const previous = process.env.YGODB_API_BASE_URL;
  t.after(async () => {
    if (previous === undefined) delete process.env.YGODB_API_BASE_URL;
    else process.env.YGODB_API_BASE_URL = previous;
    await rm(directory, { recursive: true, force: true });
  });
  process.env.YGODB_API_BASE_URL = 'https://custom.example/cards';
  await searchCard('missing', { directory, request: async url => {
    assert.equal(url.origin, 'https://custom.example');
    assert.equal(url.pathname, '/cards/cardinfo.php');
    return Response.json({ data: [] });
  } });
  for (const baseUrl of ['not a URL', 'file:///tmp/', 'https://custom.example/api/?key=secret']) {
    await assert.rejects(searchCard('name', { directory, baseUrl }), /YGODB_API_BASE_URL/);
  }
});

test('embeds handle link, XYZ, spell, zero stats, and oversized descriptions', () => {
  const monster = cardEmbed({ ...card, atk: 0, desc: 'x'.repeat(5000) }).toJSON();
  assert.equal(monster.description.length, 4096);
  assert.equal(monster.fields.find(field => field.name === 'ATK').value, '0');
  const link = cardEmbed({ ...card, type: 'Link Monster', level: undefined, def: undefined,
    linkval: 3, linkmarkers: ['Top', 'Bottom-Left'] }).toJSON();
  assert.equal(link.fields.some(field => ['DEF', 'Level'].includes(field.name)), false);
  assert.equal(link.fields.find(field => field.name === 'Link rating').value, '3');
  assert.equal(cardEmbed({ ...card, type: 'XYZ Monster' }).toJSON().fields.some(field => field.name === 'Rank'), true);
  const spell = cardEmbed({ id: 1, name: 'Spell', type: 'Spell Card', desc: 'Effect', race: 'Normal' }).toJSON();
  assert.equal(spell.fields.some(field => field.name === 'ATK'), false);
});

test('command defers before lookup and attaches the card image', async () => {
  let deferred = false;
  let reply;
  await execute({
    deferReply: async () => { deferred = true; },
    options: { getString: () => ' Dark Magician ' },
    editReply: async payload => { reply = payload; },
  }, async query => {
    assert.equal(deferred, true);
    assert.equal(query, 'Dark Magician');
    return { card, image: Buffer.from('image') };
  });
  assert.equal(reply.embeds[0].toJSON().image.url, 'attachment://card.jpg');
  assert.equal(reply.files.length, 1);
});

test('command gives useful replies for empty queries, no matches, and network failures', async () => {
  for (const scenario of ['empty', 'missing', 'failed']) {
    let reply;
    const interaction = {
      deferred: true,
      deferReply: async () => undefined,
      options: { getString: () => scenario === 'empty' ? ' ' : 'name' },
      editReply: async payload => { reply = payload; },
    };
    await execute(interaction, async () => {
      if (scenario === 'failed') throw new Error('Network failure');
      return null;
    });
    assert.match(reply.content, scenario === 'empty' ? /enter a card name/ : scenario === 'missing' ? /No card found/ : /unavailable/);
  }
});
