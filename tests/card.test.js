import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { execute, cardEmbed, data } from '../commands/card.js';
import { searchCard } from '../utils/cards.js';
import { logger } from '../logger.js';

logger.silent = true;
const card = {
  id: 8379983, name: 'Lunalight Gold Leo', card_category: 'Monster',
  card_text: 'If this card is Normal or Special Summoned: You can add 1 "Lunalight" monster.',
  monster_type: 'Beast-Warrior', monster_traits: ['Effect'], attribute: 'DARK',
  archetype: 'Lunalight', level: 4, attack: 600, defense: 1600,
  rank: null, link_rating: null, pendulum_scale: null,
  images: [{ id: 8379983, card_id: 8379983, image_url: 'https://ygodb.com/images/cards/8379983.jpg' }],
};

async function temporaryDirectory(t) {
  const directory = pathToFileURL((await mkdtemp(join(tmpdir(), 'deckard-card-'))) + '/');
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

test('passcode lookup uses the plural cards route and caches native API data and images', async t => {
  const directory = await temporaryDirectory(t);
  const requests = [];
  const request = async url => {
    requests.push(url);
    if (url.pathname === '/api/cards/8379983') return Response.json(card);
    assert.equal(url.href, card.images[0].image_url);
    return new Response(Buffer.from('image'));
  };
  const result = await searchCard('08379983', { directory, request, baseUrl: 'http://localhost:8000/api/' });
  assert.equal(result.card.name, 'Lunalight Gold Leo');
  assert.equal(result.image.toString(), 'image');
  await searchCard('8379983', { directory, request, baseUrl: 'http://localhost:8000/api/' });
  assert.equal(requests.length, 2);
  assert.equal(requests[0].search, '');
});

test('lookup distinguishes missing IDs, rate limits, HTTP failures, and invalid data', async t => {
  const directory = await temporaryDirectory(t);
  const baseUrl = 'http://localhost:8000/api/';
  assert.equal(await searchCard('1', { directory, baseUrl, request: async () => new Response('', { status: 404 }) }), null);
  await assert.rejects(searchCard('2', { directory, baseUrl, request: async () => new Response('', { status: 429 }) }), /rate limit/);
  await assert.rejects(searchCard('3', { directory, baseUrl, request: async () => new Response('', { status: 500 }) }), /HTTP 500/);
  await assert.rejects(searchCard('4', { directory, baseUrl, request: async () => Response.json({ data: [card] }) }), /Invalid card API/);
  await assert.rejects(searchCard('5', { directory, baseUrl, request: async () => { throw new Error('timeout'); } }), /timeout/);
  await assert.rejects(searchCard('../cards', { directory, baseUrl }), /Invalid card lookup/);
});

test('configured base URL preserves its path and isolates endpoint and image caches', async t => {
  const directory = await temporaryDirectory(t);
  const requests = [];
  const request = async url => {
    requests.push(url.href);
    if (url.pathname.endsWith('cards/8379983')) {
      return Response.json({ ...card, images: [{ id: card.id, image_url: 'images/card.jpg' }] });
    }
    return new Response(Buffer.from(url.origin));
  };
  for (const baseUrl of ['http://localhost:3000/custom/api', 'https://cards.example/api/']) {
    const result = await searchCard('8379983', { directory, request, baseUrl });
    assert.equal(result.image.toString(), new URL(baseUrl).origin);
  }
  assert.equal(requests.length, 4);
  assert.equal(new URL(requests[0]).pathname, '/custom/api/cards/8379983');
  assert.equal(new URL(requests[1]).pathname, '/custom/api/images/card.jpg');
  await searchCard('8379983', { directory, request, baseUrl: 'http://localhost:3000/custom/api/' });
  assert.equal(requests.length, 4);
});

test('lookup reads the environment base URL and rejects invalid configuration', async t => {
  const directory = await temporaryDirectory(t);
  const previous = process.env.YGODB_API_BASE_URL;
  t.after(() => {
    if (previous === undefined) delete process.env.YGODB_API_BASE_URL;
    else process.env.YGODB_API_BASE_URL = previous;
  });
  process.env.YGODB_API_BASE_URL = 'https://custom.example/api';
  await searchCard('1', { directory, request: async url => {
    assert.equal(url.href, 'https://custom.example/api/cards/1');
    return new Response('', { status: 404 });
  } });
  for (const baseUrl of ['not a URL', 'file:///tmp/', 'https://custom.example/api/?key=secret']) {
    await assert.rejects(searchCard('1', { directory, baseUrl }), /YGODB_API_BASE_URL/);
  }
});

test('embeds map native fields for monsters, XYZ, link, pendulum, and spells', () => {
  const monster = cardEmbed({ ...card, attack: 0, card_text: 'x'.repeat(5000) }).toJSON();
  assert.equal(monster.description.length, 4096);
  assert.equal(monster.fields.find(field => field.name === 'ATK').value, '0');
  assert.equal(monster.fields.find(field => field.name === 'Monster type').value, 'Beast-Warrior');
  assert.match(monster.footer.text, /08379983/);
  const link = cardEmbed({ ...card, level: null, defense: null,
    link_rating: 3, link_arrows: ['Top', 'Bottom-Left'] }).toJSON();
  assert.equal(link.fields.some(field => ['DEF', 'Level'].includes(field.name)), false);
  assert.equal(link.fields.find(field => field.name === 'Link rating').value, '3');
  assert.equal(cardEmbed({ ...card, level: null, rank: 4 }).toJSON().fields.some(field => field.name === 'Rank'), true);
  const pendulum = cardEmbed({ ...card, pendulum_scale: 0, pendulum_text: 'Pendulum effect.' }).toJSON();
  assert.match(pendulum.description, /^Pendulum effect/);
  assert.equal(pendulum.fields.find(field => field.name === 'Pendulum scale').value, '0');
  const spell = cardEmbed({ id: 1, name: 'Spell', card_category: 'Spell', card_text: 'Effect', spell_trap_type: 'Normal' }).toJSON();
  assert.equal(spell.fields.some(field => field.name === 'ATK'), false);
});

test('command defines required passcode input, defers before lookup, and attaches the image', async () => {
  assert.equal(data.toJSON().options.length, 1);
  assert.equal(data.toJSON().options[0].name, 'card');
  assert.equal(data.toJSON().options[0].required, true);
  let deferred = false;
  let reply;
  await execute({
    deferReply: async () => { deferred = true; },
    options: { getString: name => { assert.equal(name, 'card'); return ' 08379983 '; } },
    editReply: async payload => { reply = payload; },
  }, async query => {
    assert.equal(deferred, true);
    assert.equal(query, '08379983');
    return { card, image: Buffer.from('image') };
  });
  assert.equal(reply.embeds[0].toJSON().image.url, 'attachment://card.jpg');
  assert.equal(reply.files.length, 1);
});

test('command handles invalid passcodes, no matches, and network failures', async () => {
  for (const scenario of ['invalid', 'missing', 'failed']) {
    let reply;
    const interaction = {
      deferred: true,
      deferReply: async () => undefined,
      options: { getString: () => scenario === 'invalid' ? 'Dark Magician' : '8379983' },
      editReply: async payload => { reply = payload; },
    };
    await execute(interaction, async () => {
      if (scenario === 'invalid') assert.fail('Invalid input must not reach API');
      if (scenario === 'failed') throw new Error('Network failure');
      return null;
    });
    assert.match(reply.content, scenario === 'invalid' ? /Select a card from the suggestions/ : scenario === 'missing' ? /No card found/ : /unavailable/);
  }
});

test('lookup prefers passcode artwork and rejects unexpected image hosts', async t => {
  const directory = await temporaryDirectory(t);
  const baseUrl = 'http://localhost:8000/api/';
  await assert.rejects(searchCard('1', { directory, baseUrl, request: async () =>
    Response.json({ ...card, images: [{ id: 1, image_url: 'http://untrusted.example/image.jpg' }] }),
  }), /Unexpected card image host/);
  const urls = [];
  const request = async url => {
    urls.push(url.href);
    if (url.pathname.endsWith('cards/8379983')) {
      return Response.json({ ...card, images: [{ id: 2, image_url: 'https://ygodb.com/alternate.jpg' }, ...card.images] });
    }
    return new Response(Buffer.from('image'));
  };
  await searchCard('8379983', { directory, baseUrl, request });
  assert.equal(urls[1], card.images[0].image_url);
});

test('unreachable image URLs preserve card details and produce a helpful command response', async t => {
  const directory = await temporaryDirectory(t);
  const result = await searchCard('8379983', {
    directory, baseUrl: 'http://localhost:8000/api/',
    request: async url => {
      if (url.pathname.endsWith('cards/8379983')) return Response.json(card);
      throw new Error('Image host unavailable');
    },
  });
  assert.equal(result.card.id, card.id);
  assert.equal(result.image, undefined);
  assert.equal(result.imageUnavailable, true);
  let reply;
  await execute({
    deferReply: async () => undefined,
    options: { getString: () => '8379983' },
    editReply: async payload => { reply = payload; },
  }, async () => result);
  assert.match(reply.content, /image is currently unavailable/);
  assert.equal(reply.embeds[0].toJSON().title, card.name);
});

test('ygodb image failures retry the local server and cache the successful image', async t => {
  for (const failure of ['dns', 'timeout', 'http', 'html']) {
    const directory = await temporaryDirectory(t);
    const requests = [];
    const request = async url => {
      requests.push(url.href);
      if (url.pathname.endsWith('cards/8379983') && url.port === '8000') return Response.json(card);
      if (url.hostname === 'ygodb.com') {
        if (failure === 'http') return new Response('', { status: 503 });
        if (failure === 'html') return new Response('<html>Not an image</html>', { headers: { 'content-type': 'text/html' } });
        throw new Error(failure === 'dns' ? 'getaddrinfo ENOTFOUND ygodb.com' : 'Request timed out');
      }
      assert.equal(url.href, 'http://localhost:5173/images/cards/8379983.jpg');
      return new Response(Buffer.from('local image'), { headers: { 'content-type': 'image/jpeg' } });
    };
    const options = {
      directory, request, baseUrl: 'http://localhost:8000/api/',
      imageBaseUrl: 'http://localhost:5173/images/cards/',
    };
    const result = await searchCard('8379983', options);
    assert.equal(result.image.toString(), 'local image');
    assert.equal(result.imageUnavailable, false);
    await searchCard('8379983', options);
    assert.equal(requests.length, 3);
    let reply;
    await execute({
      deferReply: async () => undefined,
      options: { getString: () => '8379983' },
      editReply: async payload => { reply = payload; },
    }, async () => result);
    assert.equal(reply.content, null);
    assert.equal(reply.embeds[0].toJSON().image.url, 'attachment://card.jpg');
  }
});

test('fallback reads its environment URL, preserves artwork filename, and isolates caches', async t => {
  const directory = await temporaryDirectory(t);
  const previous = process.env.YGODB_IMAGE_BASE_URL;
  t.after(() => {
    if (previous === undefined) delete process.env.YGODB_IMAGE_BASE_URL;
    else process.env.YGODB_IMAGE_BASE_URL = previous;
  });
  const requests = [];
  const request = async url => {
    requests.push(url.href);
    if (url.pathname.endsWith('cards/8379983') && url.port === '8000') {
      return Response.json({ ...card, images: [{ id: 123, image_url: 'https://ygodb.com/images/cards/123.jpg' }] });
    }
    if (url.hostname === 'ygodb.com') throw new Error('Offline');
    assert.equal(url.pathname, '/custom/cards/123.jpg');
    return new Response(Buffer.from(url.origin));
  };
  for (const origin of ['http://localhost:5173', 'http://localhost:5174']) {
    process.env.YGODB_IMAGE_BASE_URL = `${origin}/custom/cards`;
    const result = await searchCard('8379983', { directory, request, baseUrl: 'http://localhost:8000/api/' });
    assert.equal(result.image.toString(), origin);
  }
  assert.equal(requests.length, 5);
});

test('invalid fallback URLs are rejected without fetching an untrusted location', async t => {
  const directory = await temporaryDirectory(t);
  for (const imageBaseUrl of ['not a URL', 'file:///tmp/', 'http://user:password@localhost/images/']) {
    await assert.rejects(searchCard('8379983', {
      directory, baseUrl: 'http://localhost:8000/api/', imageBaseUrl,
      request: async () => Response.json(card),
    }), /YGODB_IMAGE_BASE_URL/);
  }
});

test('production API may return images directly from the configured image server', async t => {
  const directory = await temporaryDirectory(t);
  const imageUrl = 'https://ygodb.danielywright.cloud/images/cards/8379983.jpg';
  const urls = [];
  const options = {
    directory,
    baseUrl: 'https://ygodb-api.danielywright.cloud/api/',
    imageBaseUrl: 'https://ygodb.danielywright.cloud/images/cards/',
    request: async url => {
      urls.push(url.href);
      if (url.pathname.endsWith('cards/8379983')) {
        return Response.json({ ...card, images: [{ id: card.id, image_url: imageUrl }] });
      }
      assert.equal(url.href, imageUrl);
      return new Response(Buffer.from('production image'), { headers: { 'content-type': 'image/jpeg' } });
    },
  };
  const result = await searchCard('8379983', options);
  assert.equal(result.image.toString(), 'production image');
  assert.equal(result.imageUnavailable, false);
  await searchCard('8379983', options);
  assert.equal(urls.length, 2);
});
