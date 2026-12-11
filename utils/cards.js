import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { setTimeout } from 'node:timers/promises';
import { logger } from '../logger.js';

const cacheDirectory = new URL('../.cache/cards/', import.meta.url);
let requestQueue = Promise.resolve();
const suggestionCache = new Map();

async function request(url) {
  const pending = requestQueue.then(async () => {
    await setTimeout(100);
    return fetch(url, { signal: AbortSignal.timeout(10000) });
  });
  requestQueue = pending.catch(() => undefined);
  return pending;
}

function validateCard(card) {
  if (!card || !Number.isSafeInteger(card.id) || typeof card.name !== 'string' ||
      typeof card.card_category !== 'string' || typeof card.card_text !== 'string') {
    throw new Error('Invalid card API response');
  }
  return card;
}

export function apiBaseUrl(options = {}) {
  let baseUrl;
  try {
    baseUrl = new URL(options.baseUrl ?? process.env.YGODB_API_BASE_URL ?? 'http://localhost:8000/api/');
  }
  catch {
    throw new Error('YGODB_API_BASE_URL must be a valid HTTP or HTTPS base URL');
  }
  if (!['http:', 'https:'].includes(baseUrl.protocol) || baseUrl.username || baseUrl.password ||
      baseUrl.search || baseUrl.hash) {
    throw new Error('YGODB_API_BASE_URL must use HTTP or HTTPS without credentials, query parameters, or fragments');
  }
  if (!baseUrl.pathname.endsWith('/')) baseUrl.pathname += '/';
  return baseUrl;
}

function imageBaseUrl(options) {
  let baseUrl;
  try {
    baseUrl = new URL(options.imageBaseUrl ?? process.env.YGODB_IMAGE_BASE_URL ?? 'http://localhost:5173/images/cards/');
  }
  catch {
    throw new Error('YGODB_IMAGE_BASE_URL must be a valid HTTP or HTTPS base URL');
  }
  if (!['http:', 'https:'].includes(baseUrl.protocol) || baseUrl.username || baseUrl.password ||
      baseUrl.search || baseUrl.hash) {
    throw new Error('YGODB_IMAGE_BASE_URL must use HTTP or HTTPS without credentials, query parameters, or fragments');
  }
  if (!baseUrl.pathname.endsWith('/')) baseUrl.pathname += '/';
  return baseUrl;
}

export async function autocompleteCards(query, options = {}) {
  query = String(query).trim();
  if (!query || query.length > 100) return [];
  if (/^\d{1,8}$/.test(query)) {
    return [{ name: `Look up passcode ${query.padStart(8, '0')}`, value: query }];
  }
  if (query.length < 2) return [];
  const baseUrl = apiBaseUrl(options);
  const cache = options.cache ?? suggestionCache;
  const key = `${baseUrl.href}\n${query.toLowerCase()}`;
  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.choices;

  const url = new URL('cards', baseUrl);
  url.searchParams.set('name', query);
  url.searchParams.set('limit', '25');
  const get = options.request ?? fetch;
  const response = await get(url, { signal: AbortSignal.timeout(1500) });
  if (!response.ok) throw new Error(`Card autocomplete returned HTTP ${response.status}`);
  const cards = await response.json();
  if (!Array.isArray(cards)) throw new Error('Invalid card autocomplete response');
  const unique = new Map();
  for (const card of cards) {
    if (!Number.isSafeInteger(card?.id) || card.id < 0 || card.id > 99999999 ||
        typeof card.name !== 'string' || !card.name.trim()) continue;
    unique.set(card.id, card);
  }
  const choices = [...unique.values()]
    .sort((a, b) => Number(b.name.toLowerCase() === query.toLowerCase())
      - Number(a.name.toLowerCase() === query.toLowerCase()) || a.name.localeCompare(b.name))
    .slice(0, 25)
    .map(card => {
      const suffix = ` · ${String(card.id).padStart(8, '0')}`;
      return { name: card.name.slice(0, 100 - suffix.length) + suffix, value: String(card.id) };
    });
  if (cache.size >= 100) cache.delete(cache.keys().next().value);
  cache.set(key, { expiresAt: Date.now() + 60000, choices });
  return choices;
}

export async function searchCard(query, options = {}) {
  const directory = options.directory ?? cacheDirectory;
  const get = options.request ?? request;
  query = String(query).trim();
  if (!/^\d{1,8}$/.test(query)) {
    throw new Error('Invalid card lookup value');
  }
  query = String(Number(query));
  const baseUrl = apiBaseUrl(options);
  const key = createHash('sha256').update(`cards-v3\n${baseUrl.href}\n${query}`).digest('hex');
  const cacheFile = new URL(`${key}.json`, directory);
  let card;
  try {
    const cached = JSON.parse(await readFile(cacheFile, 'utf8'));
    const maxAge = cached.card?.banlists ? 60000 : 86400000;
    if (Date.now() - cached.savedAt < maxAge) card = validateCard(cached.card);
  }
  catch (error) {
    if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
  }

  async function json(url) {
    const response = await get(url);
    if (response.status === 404) return null;
    if (response.status === 429) throw new Error('Card API rate limit reached');
    if (!response.ok) throw new Error(`Card API returned HTTP ${response.status}`);
    return response.json();
  }

  if (!card) {
    const detail = await json(new URL(`cards/${encodeURIComponent(query)}`, baseUrl));
    if (!detail) return null;
    card = validateCard(detail);
    await mkdir(directory, { recursive: true });
    await writeFile(cacheFile, JSON.stringify({ savedAt: Date.now(), card }));
  }

  return loadCardArtwork(card, options);
}

export async function loadCardArtwork(card, options = {}) {
  const directory = options.directory ?? cacheDirectory;
  const get = options.request ?? request;
  const baseUrl = apiBaseUrl(options);
  const preferred = card.images?.findIndex(entry => entry.id === card.id) ?? -1;
  const artworkIndex = options.artworkIndex ?? Math.max(0, preferred);
  if (!Number.isInteger(artworkIndex) || artworkIndex < 0 ||
      (card.images?.length ? artworkIndex >= card.images.length : artworkIndex !== 0)) {
    throw new Error('Invalid artwork index');
  }
  let image;
  let imageUnavailable = false;
  const artwork = card.images?.[artworkIndex];
  const imageUrl = artwork?.image_url;
  if (imageUrl) {
    const imageBase = imageBaseUrl(options);
    const url = new URL(imageUrl, baseUrl);
    const sameOrigin = url.origin === baseUrl.origin;
    const configuredImageOrigin = url.origin === imageBase.origin;
    const publicImage = url.protocol === 'https:' && ['ygodb.com', 'images.ygoprodeck.com'].includes(url.hostname);
    if ((!sameOrigin && !configuredImageOrigin && !publicImage) || url.username || url.password) {
      throw new Error('Unexpected card image host');
    }
    const candidates = [url];
    if (url.hostname === 'ygodb.com' && !sameOrigin) {
      const fallback = new URL(url.pathname.split('/').pop(), imageBase);
      if (fallback.href !== url.href) candidates.push(fallback);
    }
    const sources = candidates.map(candidate => ({
      url: candidate,
      file: new URL(`${createHash('sha256').update(candidate.href).digest('hex')}.jpg`, directory),
    }));
    for (const source of sources) {
      try {
        image = await readFile(source.file);
        break;
      }
      catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    }
    if (!image) {
      let lastError;
      for (const source of sources) {
        try {
          const response = await get(source.url);
          if (!response.ok) throw new Error(`Card image returned HTTP ${response.status}`);
          const contentType = response.headers.get('content-type');
          if (contentType && !contentType.toLowerCase().startsWith('image/')) {
            throw new Error('Card image response is not an image');
          }
          const downloaded = Buffer.from(await response.arrayBuffer());
          if (!downloaded.length) throw new Error('Card image response is empty');
          await mkdir(directory, { recursive: true });
          await writeFile(source.file, downloaded);
          image = downloaded;
          break;
        }
        catch (imageError) {
          lastError = imageError;
        }
      }
      if (!image) {
        imageUnavailable = true;
        logger.warn('Card image unavailable', { cardId: card.id, error: lastError.message });
      }
    }
  }
  return { card, image, imageUnavailable, artworkIndex };
}
