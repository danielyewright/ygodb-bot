# discordjs-bot-starter

A starter template for NodeJS (ES6) discord bots

Use Node.js 22.12 or newer and install dependencies with `npm install`.
Set `BOT_TOKEN` in your environment (or a `.env` file in the working directory).
Deployment also requires `CLIENT_ID`, and guild deployment requires `GUILD_ID`.
Startup validates configuration and loads modules before connecting to Discord.

Commands are discovered dynamically from `commands/*.js`. Each module exports
`data` (a `SlashCommandBuilder`) and an async `execute(interaction)` function.
The command's declared name is used for dispatch, independently of its filename.
For slow commands, call `await interaction.deferReply()` before the slow work,
then use `interaction.editReply()` to finish the response. Set
`flags: MessageFlags.Ephemeral` when deferring if the response should be private.

Events are discovered from `events/*.js` and export `name`, `once` (boolean),
and `execute(...args)`. Rejected event handlers are logged centrally.
Module discovery uses module-relative URLs, independent of the working directory.

Commands are registered only through deployment scripts, never on bot startup.
`npm run commands -- --guild` (the default) registers commands in `GUILD_ID`;
`npm run commands -- --global` registers them globally.
Deletion supports the same scope flags: `npm run delete -- --guild` or
`npm run delete -- --global`. Each replaces the selected scope's command list
with an empty list. To remove global commands registered by earlier versions,
explicitly run the global deletion command.

Run focused loader, interaction, and deployment-scope tests with
`node --test tests/bot.test.js`. These tests do not log into Discord or register commands.

**For production use**

`npm start`

**Development**

`npm run dev`

**Reconfigure slash(/) commands**

`npm run commands`

**Deletes all guild slash(/) commands**

`npm run delete`

**Lint all files**

`npm run lint`

**Update node modules to latest minor release**

`npm run update`

**Force upgrade all node modules to latest release**

`npm run upgrade`
