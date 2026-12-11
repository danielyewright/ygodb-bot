import { apiBaseUrl } from './cards.js';

const cache = new Map();
export const BANLIST_PAGE_SIZE = 10;
const labels = ['Forbidden', 'Limited', 'Semi-limited', 'Unlimited'];
const reasons = {
  no_snapshot: 'No effective banlist is available.',
  unresolved_source_entries: 'The source list contains unresolved card entries.',
  not_a_released_playable_card: 'Not a released playable card.',
  catalog_availability_unverified: 'Availability in this format is unverified.',
};

export function restrictionText(restriction) {
  if (restriction.status === 'unknown') {
    return `Unknown — ${reasons[restriction.reason] ?? 'The API could not determine a restriction.'}`;
  }
  const status = { forbidden: 0, limited: 1, semi_limited: 2, unlimited: 3 }[restriction.status];
  if (status === undefined || restriction.allowed_copies !== status) {
    return 'Unknown — invalid restriction data.';
  }
  return `${labels[status]} (${status} ${status === 1 ? 'copy' : 'copies'})`;
}

function snapshotValid(snapshot) {
  return snapshot && Number.isSafeInteger(snapshot.id) && ['TCG', 'OCG'].includes(snapshot.format)
    && typeof snapshot.effective_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(snapshot.effective_date)
    && Number.isSafeInteger(snapshot.entry_count) && snapshot.entry_count >= 0
    && Number.isSafeInteger(snapshot.unmatched_count) && snapshot.unmatched_count >= 0;
}

export async function lookupBanlist(query, options = {}) {
  const { type, format, id, cardId, page = 1 } = query;
  if (format && !['TCG', 'OCG'].includes(format)) throw new Error('Unsupported banlist format');
  if (!Number.isSafeInteger(page) || page < 1 || page > 100000) throw new Error('Invalid banlist page');
  let path;
  if (type === 'current') {
    if (!format) throw new Error('Current banlist requires a format');
    path = `banlists/current/${format}`;
  }
  else if (type === 'snapshot') {
    if (!Number.isSafeInteger(id) || id < 1) throw new Error('Invalid banlist snapshot ID');
    path = `banlists/${id}`;
  }
  else if (type === 'card') {
    if (!/^\d{1,8}$/.test(String(cardId))) throw new Error('Invalid card passcode');
    path = `cards/${Number(cardId)}/banlists`;
  }
  else if (type === 'list') {path = 'banlists';}
  else {throw new Error('Invalid banlist lookup type');}
  const url = new URL(path, apiBaseUrl(options));
  if (type !== 'card') {
    url.searchParams.set('offset', String((page - 1) * BANLIST_PAGE_SIZE));
    url.searchParams.set('limit', String(BANLIST_PAGE_SIZE));
  }
  if (type === 'list' && format) url.searchParams.set('format', format);
  const store = options.cache ?? cache;
  const cached = store.get(url.href);
  if (cached?.expiresAt > Date.now()) return cached.data;
  const response = await (options.request ?? fetch)(url, { signal: AbortSignal.timeout(10000) });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Banlist API returned HTTP ${response.status}`);
  const data = await response.json();
  let valid;
  if (type === 'list') {valid = Array.isArray(data) && data.every(snapshotValid);}
  else if (type === 'card') {
    valid = Array.isArray(data) && data.length <= 2 && new Set(data.map(row => row?.format)).size === data.length
      && data.every(row => row && ['TCG', 'OCG'].includes(row.format)
      && ['forbidden', 'limited', 'semi_limited', 'unlimited', 'unknown'].includes(row.status)
      && (row.status === 'unknown' ? row.allowed_copies == null
        : row.allowed_copies === { forbidden: 0, limited: 1, semi_limited: 2, unlimited: 3 }[row.status]));
  }
  else {
    valid = snapshotValid(data?.snapshot) && Array.isArray(data.entries)
      && Number.isSafeInteger(data.total) && data.total >= 0
      && data.offset === (page - 1) * BANLIST_PAGE_SIZE && data.limit === BANLIST_PAGE_SIZE
      && data.entries.every(entry => entry && typeof entry.source_name === 'string'
        && Number.isInteger(entry.allowed_copies) && entry.allowed_copies >= 0 && entry.allowed_copies <= 3
        && (entry.card_id == null || Number.isSafeInteger(entry.card_id)));
  }
  if (!valid) throw new Error('Invalid banlist API response');
  if (store.size >= 100) store.delete(store.keys().next().value);
  store.set(url.href, { data, expiresAt: Date.now() + 60000 });
  return data;
}
