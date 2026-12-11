export function requireEnvironment(names, environment = process.env) {
  const missing = names.filter(name => !environment[name]?.trim());
  if (missing.length) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }
  return Object.fromEntries(names.map(name => [name, environment[name].trim()]));
}
