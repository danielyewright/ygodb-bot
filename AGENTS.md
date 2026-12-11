# Codex Workspace Rules

- **Stack:** Node.js (ES6 modules), `discord.js` v14+, ESLint (`.eslintrc.json`).
- **Layout:** `index.js` (entry), `logger.js` (logging), `commands/` (slash commands), `events/` (listeners), `utils/` (helpers).
- **Scripts:** `npm run lint` (verify), `npm run commands` (deploy slash commands), `npm run dev` (dev).

## Rules
1. **Minimize Context:** Never read `node_modules/`, `package-lock.json`, `.env`, logs, `LICENSE`, or `README.md`. Inspect only the specific file(s) needed for the task—do not list or read unrelated files in `commands/`, `events/`, or `utils/`.
2. **Discord.js v14:** Use `EmbedBuilder`, `ActionRowBuilder`, `ButtonBuilder`, `Events`, `GatewayIntentBits`, and `MessageFlags.Ephemeral`. Guard async handlers with `deferReply()` and check `interaction.replied || interaction.deferred` in `catch` blocks. Log errors with `logger.js`.
3. **Minimal Output & Diffs:** Make surgical edits. Do not touch `package.json`, `.eslintrc.json`, or run `npm run update`/`upgrade` unless asked. Keep final responses brief—skip summarizing code changes the user can already see in the diff.
4. **Verify:** Run `npm run lint` once before finishing; only output errors if it fails.
