import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { setTimeout } from 'node:timers/promises';

const cacheDirectory = new URL('../.cache/cards/', import.meta.url);
let requestQueue = Promise.resolve();

async function request(url) {
  const pending = requestQueue.then(async () => {
    await setTimeout(100);
    return fetch(url, { signal: AbortSignal.timeout(10000) });
  });
  requestQueue = pending.catch(() => undefined);
  return pending;
}

export async function searchCard(query, options = {}) {
  const directory = options.directory ?? cacheDirectory;
  const get = options.request ?? request;
  let baseUrl;
  try {
    baseUrl = new URL(options.baseUrl ?? process.env.YGODB_API_BASE_URL ?? 'https://db.ygoprodeck.com/api/v7/');
  }
  catch {
    throw new Error('YGODB_API_BASE_URL must be a valid HTTP or HTTPS base URL');
  }
  if (!['http:', 'https:'].includes(baseUrl.protocol) || baseUrl.username || baseUrl.password ||
      baseUrl.search || baseUrl.hash) {
    throw new Error('YGODB_API_BASE_URL must use HTTP or HTTPS without credentials, query parameters, or fragments');
  }
  if (!baseUrl.pathname.endsWith('/')) baseUrl.pathname += '/';
  const key = createHash('sha256').update(`${baseUrl.href}\n${query.toLowerCase()}`).digest('hex');
  const cacheFile = new URL(`${key}.json`, directory);
  let card;
  try {
    const cached = JSON.parse(await readFile(cacheFile, 'utf8'));
    if (Date.now() - cached.savedAt < 86400000) card = cached.card;
  }
  catch (error) {
    if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
  }

  if (!card) {
    for (const parameter of ['name', 'fname']) {
      const url = new URL('cardinfo.php', baseUrl);
      url.searchParams.set(parameter, query);
      url.searchParams.set('num', '1');
      url.searchParams.set('offset', '0');
      url.searchParams.set('sort', 'name');
      const response = await get(url);
      if (response.status === 429) throw new Error('Card API rate limit reached');
      if (!response.ok && response.status !== 400) {
        throw new Error(`Card API returned HTTP ${response.status}`);
      }
      const body = await response.json();
      if (response.status === 400) {
        if (typeof body.error === 'string' && /no card matching/i.test(body.error)) continue;
        throw new Error('Card API rejected the search');
      }
      if (!Array.isArray(body.data)) throw new Error('Invalid card API response');
      card = body.data[0];
      if (card) break;
    }
    if (!card) return null;
    if (!Number.isSafeInteger(card.id) || typeof card.name !== 'string' ||
        typeof card.type !== 'string' || typeof card.desc !== 'string') {
      throw new Error('Invalid card data');
    }
    await mkdir(directory, { recursive: true });
    await writeFile(cacheFile, JSON.stringify({ savedAt: Date.now(), card }));
  }

  let image;
  const imageUrl = card.card_images?.[0]?.image_url;
  if (imageUrl) {
    const url = new URL(imageUrl, baseUrl);
    const sameOrigin = url.origin === baseUrl.origin;
    const publicImage = url.protocol === 'https:' && url.hostname === 'images.ygoprodeck.com';
    if ((!sameOrigin && !publicImage) || url.username || url.password) {
      throw new Error('Unexpected card image host');
    }
    const imageKey = createHash('sha256').update(url.href).digest('hex');
    const imageFile = new URL(`${imageKey}.jpg`, directory);
    try {
      image = await readFile(imageFile);
    }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      const response = await get(url);
      if (!response.ok) throw new Error(`Card image returned HTTP ${response.status}`);
      image = Buffer.from(await response.arrayBuffer());
      await mkdir(directory, { recursive: true });
      await writeFile(imageFile, image);
    }
  }
  return { card, image };
}
