import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getArtworkTimeoutMs } from '../utils/config.js';

test('artwork timeout defaults to two minutes when unset or blank', () => {
  assert.equal(getArtworkTimeoutMs({}), 120000);
  assert.equal(getArtworkTimeoutMs({ CARD_ARTWORK_TIMEOUT_SECONDS: ' ' }), 120000);
});

test('artwork timeout converts whole seconds into milliseconds', () => {
  assert.equal(getArtworkTimeoutMs({ CARD_ARTWORK_TIMEOUT_SECONDS: ' 300 ' }), 300000);
  assert.equal(getArtworkTimeoutMs({ CARD_ARTWORK_TIMEOUT_SECONDS: '1' }), 1000);
  assert.equal(getArtworkTimeoutMs({ CARD_ARTWORK_TIMEOUT_SECONDS: '2147483' }), 2147483000);
});

test('artwork timeout rejects invalid values and values exceeding the Node timer limit', () => {
  for (const value of ['0', '-1', '1.5', 'abc', 'Infinity', '1e3', '2147484']) {
    assert.throws(() => getArtworkTimeoutMs({ CARD_ARTWORK_TIMEOUT_SECONDS: value }), /CARD_ARTWORK_TIMEOUT_SECONDS/);
  }
});
