# Deckard — YGODB Discord Bot

Deckard is a dynamic Discord bot built with Node.js ES modules and discord.js v14.
It looks up Yu-Gi-Oh! cards through your YGODB API and displays card details and
artwork in Discord embeds.

Its presence is **Watching over the card archives**.
The [Deckard icon](assets/deckard-icon.png) is ready to upload as the bot avatar.

## Setup

1. Install Node.js 22.12 or newer.
2. Run `npm install`.
3. Copy [.env.example](.env.example) to `.env` if you do not already have one,
   then fill in your bot token, application ID, and development server ID.
   Keep the real `.env` private; Git ignores it.
4. Start your YGODB API and image server, or configure their URLs below.
5. Invite the bot with the `bot` and `applications.commands` scopes. Give it
   **View Channels**, **Send Messages**, **Embed Links**, and **Attach Files**.
   Add **Send Messages in Threads** if you intend to use it in threads.
6. Register the commands and start Deckard:

```sh
npm run commands -- --guild
npm start
```

Use `npm run dev` for development with automatic restarts.

## Configuration

Environment variables can be set directly or loaded from a `.env` file in the
working directory.

| Variable | Purpose | Default / requirement |
| --- | --- | --- |
| `BOT_TOKEN` | Discord bot token | Required for startup and command deployment/deletion |
| `CLIENT_ID` | Discord application ID | Required for command deployment/deletion |
| `GUILD_ID` | Development server ID | Required for guild deployment/deletion |
| `YGODB_API_BASE_URL` | Base URL for the YGODB API | `http://localhost:8000/api/` |
| `YGODB_IMAGE_BASE_URL` | Fallback directory for failed `ygodb.com` images | `http://localhost:5173/images/cards/` |
| `CARD_ARTWORK_TIMEOUT_SECONDS` | Artwork button inactivity timeout in whole seconds | `120` (two minutes) |
| `NODE_ENV` | Set to `production` to disable console logging | File logging remains enabled |

Both base URLs accept an optional trailing slash. They must be HTTP or HTTPS URLs
without credentials, query parameters, or fragments. No API authentication header
is sent. `localhost` refers to the machine running Deckard.

## Commands

| Command | Behavior |
| --- | --- |
| `/card card:…` | Type a name and select a suggestion, or enter a 1–8 digit passcode, to display card details and artwork |
| `/hello` or `/hello name:Yugi` | Sends a private greeting |
| `/help` | Privately lists loaded commands and explains card lookup and alternate artwork controls |

`/help` builds its command list from Deckard's loaded modules, including required
and optional inputs. It includes a `/card` passcode example and explains artwork
navigation, requester-only buttons, and their two-minute expiration.

### Card lookup and alternate artwork

`/card` uses the required `card` option for both name autocomplete and direct
passcode entry. The option is named `card`, replacing the former `card_id` option.

Examples:

| Input | What to do |
| --- | --- |
| `/card card:Dark Magician` | While typing the name, select **Dark Magician · 46986414** from the suggestions, then send the command |
| `/card card:46986414` | Send directly to look up Dark Magician by passcode |
| `/card card:08379983` | Send directly to look up Lunalight Gold Leo with a leading zero |

The name example shows what to type while searching; selecting a suggestion is
required before submitting a name. You do not need to know its passcode.

- **Search by name:** type `/card`, select `card`, then enter at least two
  letters of a card name, such as `Dark Magician`. Choose a card from the
  autocomplete suggestions before sending the command. Each suggestion shows
  the card's name and passcode; selecting it submits the passcode automatically.
- **Enter a passcode:** type `/card card:08379983` to look up Lunalight Gold Leo
  directly. Passcodes must contain 1–8 digits; leading zeroes are supported.
  You can submit a passcode without choosing a suggestion.

After updating from the old option name, re-register commands with
`npm run commands -- --guild` (or `--global` for global registration) and restart
the bot so Discord and Deckard both use the renamed option.

Autocomplete shows up to 25 matches, prioritizing an exact name match among the
returned results. Narrow your search if the card you want is not listed. Typing a
name without selecting a suggestion will prompt you to select a card or enter a
passcode. If the API is unavailable, autocomplete returns no suggestions; direct
passcode lookup remains available for cards already cached locally.

The command defers its reply before fetching data, then displays the card text,
category, monster type/traits or spell/trap subtype, attribute, archetype, and
applicable ATK, DEF, level, rank, Link, and Pendulum details.

Cards with multiple images include **Previous artwork** and **Next artwork**
buttons:

- At the **first image**, **Previous artwork** is disabled.
- At the **last image**, **Next artwork** is disabled.
- Between the first and last images, both buttons are enabled.

Navigation stops at the ends of the list instead of wrapping around. Moving away
from either end re-enables the corresponding button. The embed footer shows the
current artwork number.

Only the user who requested the card can use its controls. The buttons use a
**configurable inactivity timeout**, defaulting to two minutes:

- Whenever the requester clicks **Previous artwork** or **Next artwork**, the
  timer resets to the full configured interval.
- Both buttons disable after that interval without a requester click, regardless
  of the current image.
- Clicks from other users do not reset the timer or extend the session.

With the default setting, clicking Next 90 seconds after the last interaction gives
you another full two minutes to browse.

#### Configure the artwork inactivity timeout

Set `CARD_ARTWORK_TIMEOUT_SECONDS` in `.env` using whole seconds. If the variable
is missing or blank, Deckard uses **120 seconds (two minutes)**.

To set the default explicitly:

```dotenv
CARD_ARTWORK_TIMEOUT_SECONDS=120
```

For a five-minute inactivity timeout, replace that value with:

```dotenv
CARD_ARTWORK_TIMEOUT_SECONDS=300
```

Restart Deckard after changing `.env`; command re-registration is not needed.
Requester clicks reset the timer to the configured interval, and `/help` displays
that duration. Values must be whole seconds between 1 and 2147483 (the Node.js
timer limit); zero, negative values, fractions, and other invalid values fail
startup validation.

Once the controls expire, run `/card` again
to start a new session. Cards with one or no images have no buttons.

The initial artwork prefers an image whose ID matches the card passcode.
Alternate images reuse the same download, fallback, and caching behavior.
Images are uploaded as Discord attachments so Discord does not need access to
your local server. If all image sources fail, the card details remain visible with
an image-unavailable message.

### YGODB API contract

With the default configuration, Deckard requests card details by passcode:

```text
GET http://localhost:8000/api/cards/8379983
```

Name autocomplete uses the same API base URL:

```text
GET http://localhost:8000/api/cards?name=Dark%20Magician&limit=25
```

This endpoint must return an array of `CardView` objects with numeric `id` and
string `name` fields. Suggestions are cached in memory for one minute, with a
short request timeout so autocomplete can respond promptly. Selecting a
suggestion then uses the card-details endpoint and the existing artwork
controls.

The API must return a card object directly, using the YGODB `CardDetailView`
format. For example:

```json
{
  "id": 8379983,
  "name": "Lunalight Gold Leo",
  "card_category": "Monster",
  "monster_type": "Beast-Warrior",
  "monster_traits": ["Effect"],
  "card_text": "The card's effect text.",
  "attack": 600,
  "defense": 1600,
  "level": 4,
  "attribute": "DARK",
  "archetype": "Lunalight",
  "images": [
    {
      "id": 8379983,
      "card_id": 8379983,
      "image_url": "https://ygodb.com/images/cards/8379983.jpg"
    }
  ]
}
```

Other supported optional fields include `spell_trap_type`, `rank`,
`link_rating`, `link_arrows`, `pendulum_scale`, and `pendulum_text`.
Missing cards should return HTTP 404.

Image URLs can be relative to the API base URL, on the API's origin, or HTTPS
URLs on `ygodb.com` or `images.ygoprodeck.com`. If a `ygodb.com` image fails,
Deckard retries its filename under `YGODB_IMAGE_BASE_URL`. For example,
`https://ygodb.com/images/cards/8379983.jpg` falls back to
`http://localhost:5173/images/cards/8379983.jpg`.

Card data is cached for 24 hours in `.cache/cards/`. Successful images are
cached by source URL, including fallback images. The cache directory is ignored
by Git.

## Command registration

Registration is separate from bot startup. Run it when adding commands or
changing their names, descriptions, or options. Changes to execution logic,
presence, or artwork buttons only require a bot restart.

```sh
# Register in GUILD_ID (the default scope)
npm run commands -- --guild

# Register globally
npm run commands -- --global

# Delete all commands in the selected scope
npm run delete -- --guild
npm run delete -- --global
```

Guild and global registrations are independent. Deleting guild commands does not
delete global commands.

## Extending Deckard

Commands are discovered from `commands/*.js` at startup. Each exports
`data` (a `SlashCommandBuilder`) and an async `execute(interaction)` function.
Dispatch uses the declared command name rather than the filename. Invalid modules
and duplicate command names fail startup validation.

Events are discovered from `events/*.js` and export `name`, `once` (boolean),
and `execute(...args)`. The ready event sets Deckard's presence, and
`guildCreate` logs when it joins a server.

Discovery uses module-relative URLs and does not depend on the working directory.
Restart the bot after adding or editing modules.

For slow commands, call `await interaction.deferReply()` before the work and
finish with `interaction.editReply()`. Add `flags: MessageFlags.Ephemeral`
when replying or deferring if the response should be private. Command failures
receive an appropriate error reply; rejected event handlers are logged centrally
through `logger.js`.

The current features use only the `Guilds` gateway intent. Add other intents only
when a new feature needs them.

## Verification

```sh
npm run lint
node --test tests/bot.test.js tests/card.test.js tests/artwork.test.js tests/autocomplete.test.js tests/config.test.js
```

The lint script applies ESLint fixes. Tests cover loaders, interaction error
handling, deployment scopes, autocomplete, API responses, image fallback/caching, and artwork
navigation. They use temporary caches and mocks; they do not log into Discord or
register commands.

Dependency maintenance scripts are also available: `npm run update` updates
within the declared dependency ranges, while `npm run upgrade` rewrites dependency
ranges using `npm-check-updates`.
