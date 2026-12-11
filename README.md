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

## Production with Docker Compose

Install Docker Engine or Docker Desktop with Docker Compose v2. This deployment
uses [compose.yaml](compose.yaml) and the [Dockerfile](Dockerfile); you do not need
Node.js or npm installed on the host. Compose runs Deckard only. Your YGODB API
and image server must be running separately and reachable from the container.

### Configure the environment

Copy [.env.example](.env.example) to `.env` if needed, then replace the credentials
and configure your endpoints. For an API on host port 8000 and an image server on
host port 5173, use:

```dotenv
BOT_TOKEN=your_bot_token_here
CLIENT_ID=your_application_id_here
GUILD_ID=your_server_id_here
YGODB_API_BASE_URL=http://host.docker.internal:8000/api/
YGODB_IMAGE_BASE_URL=http://host.docker.internal:5173/images/cards/
CARD_ARTWORK_TIMEOUT_SECONDS=120
```

Inside a container, `localhost` refers to that container. Use
`host.docker.internal` to reach servers on the Docker host; Compose includes the
host-gateway mapping for Linux as well. Host services must listen on an interface
reachable from Docker. If the API or images run elsewhere, use their reachable
URLs instead.

For the hosted production API and image server, replace the two endpoint values
in `.env` with:

```dotenv
YGODB_API_BASE_URL=https://ygodb-api.danielywright.cloud/api/
YGODB_IMAGE_BASE_URL=https://ygodb.danielywright.cloud/images/cards/
```

`YGODB_IMAGE_BASE_URL` allows images returned directly from its configured origin
and provides a fallback directory for failed `ygodb.com` image requests. The API
and image server can use separate domains. These public HTTPS endpoints do not
need the `extra_hosts` host-gateway mapping; it can be removed when no host-local
services are used.

Compose loads `.env` into the container and forces `NODE_ENV=production`.
The `.env` file is excluded from the image build and remains ignored by Git.
The artwork inactivity timeout defaults to 120 seconds if unset or blank.

### Build, register commands, and start

Run these commands from the repository directory:

```sh
docker compose build

# Register only when adding or changing command definitions/options.
docker compose run --rm deckard npm run commands -- --guild

docker compose up -d
docker compose ps
```

Use `--global` instead of `--guild` for global command registration. Global
registration does not require `GUILD_ID`. Registration is never run automatically
when the container starts.

Deckard runs as a non-root user with a read-only root filesystem and restarts
unless explicitly stopped. It opens no inbound ports; Discord connections and
API/image requests are outbound.

After pulling code changes, rebuild and recreate the service:

```sh
docker compose up -d --build
```

After changing `.env`, run `docker compose up -d --force-recreate` so the container
receives the new environment. A plain `docker compose restart` does not reload it.

### Persistent caches and logs

Compose creates two named volumes, usually prefixed with the Compose project name:

| Volume | Container path | Contents |
| --- | --- | --- |
| `card-cache` | `/app/.cache` | Card metadata and downloaded artwork under `cards/` |
| `bot-logs` | `/app/logs` | Winston `combined.log` and `error.log` files |

The Dockerfile links the logger's existing `/app/combined.log` and `/app/error.log`
paths into `/app/logs`. These volumes survive container rebuilds, recreation, and
`docker compose down`. Existing host caches and logs are not copied into them.

In production, application logs go to files. View them with:

```sh
docker compose exec deckard tail -n 100 -f /app/logs/combined.log
docker compose exec deckard tail -n 100 /app/logs/error.log
```

`docker compose logs -f deckard` shows container stdout/stderr, including uncaught
runtime errors, rather than the application's normal Winston file logs. Compose
limits those container logs to three 10 MB files; this does not rotate the Winston
files in `bot-logs`.

Stop Deckard with `docker compose stop`, or remove its container and network with
`docker compose down`. Adding `--volumes` to `down` deletes the persistent caches
and logs, so use it only when intentionally discarding that data.

## Configuration

Environment variables can be set directly or loaded from a `.env` file in the
working directory.

| Variable | Purpose | Default / requirement |
| --- | --- | --- |
| `BOT_TOKEN` | Discord bot token | Required for startup and command deployment/deletion |
| `CLIENT_ID` | Discord application ID | Required for command deployment/deletion |
| `GUILD_ID` | Development server ID | Required for guild deployment/deletion |
| `YGODB_API_BASE_URL` | Base URL for the YGODB API | `http://localhost:8000/api/` |
| `YGODB_IMAGE_BASE_URL` | Allowed image-server origin and fallback directory for failed `ygodb.com` images | `http://localhost:5173/images/cards/` |
| `CARD_ARTWORK_TIMEOUT_SECONDS` | Artwork and banlist page button inactivity timeout in whole seconds | `120` (two minutes) |
| `NODE_ENV` | Set to `production` to disable console logging | File logging remains enabled |

Both base URLs accept an optional trailing slash. They must be HTTP or HTTPS URLs
without credentials, query parameters, or fragments. No API authentication header
is sent. `localhost` refers to the machine running Deckard.

## Commands

| Command | Behavior |
| --- | --- |
| `/card card:…` | Type a name and select a suggestion, or enter a 1–8 digit passcode, to display card details and artwork |
| `/banlist current`, `list`, `snapshot`, or `card` | Look up current TCG/OCG restrictions, snapshot history, or an individual card's status |
| `/hello` or `/hello name:Yugi` | Sends a private greeting |
| `/help` | Privately lists loaded commands and explains card lookup and alternate artwork controls |

`/help` builds its command list from Deckard's loaded modules, including required
and optional inputs. It includes `/card` and `/banlist` examples and explains
artwork navigation, requester-only buttons, and the configured inactivity timeout.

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

When the API includes banlist data, the embed also shows **TCG banlist** and
**OCG banlist** fields with the reported restriction, allowed copies, and effective
date when available. Missing restriction data is not treated as Unlimited. See
[Banlist lookups and restriction statuses](#banlist-lookups-and-restriction-statuses)
for the status definitions and dedicated lookup commands.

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

Image URLs can be relative to the API base URL, on the API's origin, on the origin
configured by `YGODB_IMAGE_BASE_URL`, or HTTPS URLs on `ygodb.com` or
`images.ygoprodeck.com`. An origin includes the scheme, hostname, and port.

With the production configuration above, an API response containing
`https://ygodb.danielywright.cloud/images/cards/8379983.jpg` is accepted and
downloaded directly, even though the API uses a different domain. Other image
hosts remain disallowed unless they match one of the allowed origins.

If a legacy `https://ygodb.com/images/cards/8379983.jpg` request fails, Deckard
retries its filename under `YGODB_IMAGE_BASE_URL`: in production, this becomes
`https://ygodb.danielywright.cloud/images/cards/8379983.jpg`; with the local default,
it becomes `http://localhost:5173/images/cards/8379983.jpg`.

Card data is cached for 24 hours in `.cache/cards/`, or one minute when the card
response contains banlist data so restrictions refresh promptly. Successful images are
cached by source URL, including fallback images. The cache directory is ignored
by Git.

### Banlist lookups and restriction statuses

`/banlist` uses the same `YGODB_API_BASE_URL` as `/card`. No additional environment
variable is required. Choose one of these subcommands:

| Lookup | Required options | Optional options | Example |
| --- | --- | --- | --- |
| `current` | `format` (`TCG` or `OCG`) | `status`, `page` | `/banlist current format:TCG status:Limited page:2` |
| `list` | None | `format`, `page` | `/banlist list format:OCG` |
| `snapshot` | `id` (snapshot ID) | `status`, `page` | `/banlist snapshot id:1 status:Forbidden page:2` |
| `card` | `card` (autocomplete selection or passcode) | `format` | `/banlist card card:08379983 format:TCG` |

- **Current:** displays the API's latest effective snapshot for the selected
  format. Future snapshots do not become current before their effective date.
- **List:** shows available snapshots, their IDs, formats, effective dates, entry
  counts, and unresolved counts. Omit `format` to include both formats.
- **Snapshot:** displays entries from a specific snapshot. Use an ID from
  `/banlist list`; snapshot IDs are different from card passcodes.
- **Card:** reports current restrictions for an individual card. Type at least
  two letters of a name and select an autocomplete suggestion, or enter its
  1–8 digit passcode directly. Omit `format` to show both TCG and OCG.

`current`, `list`, and `snapshot` show **10 results per page**, starting at page 1.
Use the **Previous** and **Next** buttons to browse without rerunning the command.
The optional `page` argument still lets you start on a specific page, such as
`/banlist current format:TCG page:2`. `/banlist card` has no pagination buttons.

#### Filter entries by restriction status

Add the optional `status` choice to `current` or `snapshot` to show only
**Forbidden** (0 copies), **Limited** (1 copy), or **Semi-limited** (2 copies):

```text
/banlist current format:TCG status:Forbidden
/banlist current format:TCG status:Limited
/banlist current format:OCG status:Semi-limited
/banlist snapshot id:1 status:Limited page:2
```

Choose the status from Discord's provided choices. Omit `status` to show all
entries in the snapshot. The filter is not available on `list` (snapshot metadata)
or `card` (an individual card's status).

Current and snapshot results also include a **status dropdown**, so you can
change the filter without rerunning the command:

| Dropdown choice | Entries shown |
| --- | --- |
| All | Every entry in the selected snapshot |
| Forbidden | Cards reported with 0 allowed copies |
| Limited | Cards reported with 1 allowed copy |
| Semi-limited | Cards reported with 2 allowed copies |

The dropdown initially reflects the command's `status` option, or **All** when
it is omitted. Switching status always resets the results to **page one**, updates
the selected choice, and recalculates the page count and Previous/Next boundaries.
For example, selecting Semi-limited while on page three of All returns to page one
of the Semi-limited results. Selecting All removes the restriction filter.

The dropdown stays enabled for single-page and empty filtered results so you can
choose another status even when both page buttons are disabled. It is not shown
on `list` or `card` lookups. Adding the dropdown only requires a bot restart;
command re-registration is needed only when command definitions or options change.

Deckard filters the **complete snapshot before pagination**, then displays up to
10 matching entries per page. It does not merely hide nonmatching cards from an
unfiltered page. The embed title identifies the selected status, and the total
matching count and page count reflect only that status. Snapshot-wide entry and
unresolved counts remain labeled separately.

**Previous** and **Next** retain the selected status while navigating. Previous
disables on the first filtered page and Next disables on the last filtered page;
navigation does not wrap. If no entries match, the first page reports no matching
entries and both buttons are disabled. A `page` argument refers to the filtered
results when `status` is selected.

The API currently does not apply status filtering to snapshot entries, so
Deckard fetches the complete snapshot in batches of up to 100 entries and caches
it for one minute. The same cached snapshot can serve different status filters
and pages. Re-register commands after upgrading to add the `status` option, then
restart Deckard.

#### Switch between TCG and OCG

`/banlist current` also includes a **format dropdown** with **TCG** and **OCG**.
It initially selects the command's required `format` option. Choose the other
format to load its current effective snapshot without rerunning the command.

Changing format preserves the selected status filter (All, Forbidden, Limited,
or Semi-limited), resets the results to **page one**, and updates the embed,
dropdown selections, page count, and Previous/Next boundaries. For example,
switching from TCG Limited on page three to OCG shows page one of OCG Limited.
You can continue changing status or browsing pages within the selected format.

The format dropdown is available only on `current` sessions, not on `snapshot`,
`list`, or `card` lookups. It remains enabled for single-page or empty filtered
results so you can switch formats. If the requested format has no current
snapshot or its lookup fails, Deckard keeps the existing results and selection
and sends a private error response so you can retry.

Only the requester can use the format dropdown. A valid requester selection
resets the same inactivity timer as the status dropdown and page buttons.
All controls disable after `CARD_ARTWORK_TIMEOUT_SECONDS` without requester
activity: **120 seconds (two minutes)** by default. Other users' interactions
do not reset the timer. Restart the bot to enable the new dropdown; no command
re-registration is needed.

#### Page navigation controls

- **Previous** is disabled on page 1; **Next** is disabled when no later page exists.
  Navigation stops at the boundaries instead of wrapping. Single-page or empty
  first-page results have both buttons disabled.
- Only the user who ran the lookup can use its page buttons, status dropdown, or
  format dropdown (when available). Other users receive a
  private prompt to run their own `/banlist` command.
- Each requester page-button click or valid dropdown selection resets the
  inactivity timer. Both buttons and all dropdowns disable after the configured
  interval without requester activity; other users cannot extend the session.
- The timer uses `CARD_ARTWORK_TIMEOUT_SECONDS`, shared with `/card` artwork
  controls. The default is **120 seconds (two minutes)**. For five minutes, set
  `CARD_ARTWORK_TIMEOUT_SECONDS=300` in `.env` and restart Deckard (or recreate
  the Compose service after changing its environment). No command re-registration
  is needed for timeout changes.

Once the controls expire, rerun the lookup to start a new session. A `current`
lookup stays on the selected format's snapshot while browsing pages or changing
status, even if a newer banlist takes effect. Choosing a format again loads that
format's current snapshot and pins subsequent navigation to it.

Current and snapshot lookups show the total page count; an empty page reports no entries.
Snapshots display their official source link and fetch time when available.
Unresolved entries keep their source names even when a card passcode could not
be matched.

The API's restriction statuses are displayed consistently by `/card` and
`/banlist card`:

| API status | Display | Allowed copies reported by the API |
| --- | --- | --- |
| `forbidden` | Forbidden | 0 |
| `limited` | Limited | 1 |
| `semi_limited` | Semi-limited | 2 |
| `unlimited` | Unlimited | 3 |
| `unknown` | Unknown | Not determined |

**Unknown does not mean Unlimited.** The API may report Unknown because no
effective snapshot exists, source entries remain unresolved, format availability
is unverified, or the card is not a released playable card. Deckard displays the
reported reason instead of inferring that an unlisted card is unrestricted.
Effective dates identify when a snapshot's restrictions apply; fetch times
identify when the API retrieved its source data.

Banlist responses are cached in memory for one minute. The endpoints used are:

| Lookup | API request relative to `YGODB_API_BASE_URL` |
| --- | --- |
| Current | `GET banlists/current/{format}?offset=0&limit=10` |
| Snapshots | `GET banlists?offset=0&limit=10` (optional `format=TCG` or `OCG`) |
| Snapshot entries | `GET banlists/{id}?offset=0&limit=10` |
| Card restrictions | `GET cards/{card_id}/banlists` |

After adding `/banlist`, re-register commands using the deployment instructions
below and restart Deckard.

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
node --test tests/bot.test.js tests/card.test.js tests/artwork.test.js tests/autocomplete.test.js tests/config.test.js tests/banlist.test.js tests/banlist-pagination.test.js tests/banlist-filter.test.js tests/banlist-dropdown.test.js
```

The lint script applies ESLint fixes. Tests cover loaders, interaction error
handling, deployment scopes, autocomplete, banlist lookups and restriction statuses,
API responses, image fallback/caching, and artwork
navigation. They use temporary caches and mocks; they do not log into Discord or
register commands.

Dependency maintenance scripts are also available: `npm run update` updates
within the declared dependency ranges, while `npm run upgrade` rewrites dependency
ranges using `npm-check-updates`.
