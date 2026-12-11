export function requireEnvironment(names, environment = process.env) {
  const missing = names.filter(name => !environment[name]?.trim());
  if (missing.length) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }
  return Object.fromEntries(names.map(name => [name, environment[name].trim()]));
}

export function getArtworkTimeoutMs(environment = process.env) {
  const value = environment.CARD_ARTWORK_TIMEOUT_SECONDS?.trim();
  if (!value) return 120000;
  const seconds = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(seconds) || seconds < 1 || seconds > 2147483) {
    throw new Error('CARD_ARTWORK_TIMEOUT_SECONDS must be a whole number between 1 and 2147483');
  }
  return seconds * 1000;
}
