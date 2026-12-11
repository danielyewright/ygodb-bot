# Repository Guidelines

## Tech Stack & Scope
- **Runtime:** Node.js (ES Modules / Plain JavaScript — update if using TypeScript)
- **Framework:** `discord.js` (v14+)
- **Ignore:** Never read `node_modules/`, lockfiles, `.env`, or local database/log files.

## Project Structure
- `src/commands/` — Slash command definitions (`SlashCommandBuilder`) and `execute(interaction)` handlers.
- `src/events/` — Discord client event listeners (`Events.InteractionCreate`, `Events.ClientReady`, etc.).
- `src/utils/` — Shared helpers, embeds, cooldowns, and API/database wrappers.
- `src/deploy-commands.js` — Script for registering application slash commands via REST.

## Discord.js Conventions
- **v14 Standards:** Use `EmbedBuilder`, `ActionRowBuilder`, `ButtonBuilder`, `Events`, `GatewayIntentBits`, and `MessageFlags.Ephemeral` (avoid deprecated `ephemeral: true` if on v14.17+).
- **Interaction Safety:** Always acknowledge interactions within 3 seconds. If an operation takes longer, call `await interaction.deferReply()` first and use `interaction.editReply()`.
- **Error Handling:** Wrap command executions in `try/catch`. Check `interaction.replied || interaction.deferred` before responding with an error message so the bot never crashes on `InteractionAlreadyReplied`.
- **Intents:** Only request `GatewayIntentBits` strictly required by active features.

## Workflow & Token Rules
- **Targeted Reads:** Inspect only the specific command, event, or utility file relevant to the task. Do not scan the entire `src/` tree unless refactoring cross-cutting architecture.
- **No Unsolicited Changes:** Do not modify `package.json`, `.env.example`, or command registration scripts unless explicitly asked.
- **Verification:** Before finishing, ensure syntax is valid (`node --check <file>`) and that new slash commands follow existing export conventions (`data` and `execute`).
