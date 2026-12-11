# Repository Guidelines

## Tech Stack & Scope
- **Runtime:** Node.js (ES6 / ES Modules)
- **Framework:** `discord.js` (v14+)
- **Linting & Formatting:** ESLint (`.eslintrc.json`) and `.editorconfig`
- **Ignore:** Never read `node_modules/`, `package-lock.json`, `.env`, or log files.

## Project Structure
- `index.js` — Main bot entry point, client initialization, and command/event loading.
- `logger.js` — Centralized logging utility (use this instead of raw `console.log` where appropriate).
- `commands/` — Slash command modules (`SlashCommandBuilder` `data` and `execute` handlers).
- `events/` — Discord client event listeners.
- `utils/` — Shared helper modules and utilities.

## Available Scripts
- `npm start` — Run the bot in production mode.
- `npm run dev` — Run the bot in development mode.
- `npm run commands` — Register/reconfigure slash (`/`) commands.
- `npm run delete` — Delete all guild slash (`/`) commands.
- `npm run lint` — Lint all files against `.eslintrc.json`.

## Discord.js Conventions
- **v14 Standards:** Use `EmbedBuilder`, `ActionRowBuilder`, `ButtonBuilder`, `Events`, `GatewayIntentBits`, and `MessageFlags.Ephemeral` (avoid deprecated `ephemeral: true` on v14.17+).
- **Interaction Safety:** Acknowledge interactions within 3 seconds. For async work exceeding 3 seconds, call `await interaction.deferReply()` first and follow up with `interaction.editReply()`.
- **Error Handling:** Wrap command executions in `try/catch`, log errors via `logger.js`, and check `interaction.replied || interaction.deferred` before sending error replies to avoid `InteractionAlreadyReplied` crashes.
- **Intents:** Request only the `GatewayIntentBits` required by active features in `index.js`.

## Workflow & Token Rules
- **Targeted Reads:** Only read the specific files inside `commands/`, `events/`, or `utils/` relevant to the requested change. Avoid scanning unrelated commands.
- **No Unsolicited Changes:** Do not modify `package.json`, `package-lock.json`, `.eslintrc.json`, or run `npm run update` / `npm run upgrade` unless explicitly requested.
- **Verification:** Before finishing any task, run `npm run lint` to ensure all modified code passes ESLint rules.
