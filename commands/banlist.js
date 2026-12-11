import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ComponentType,
  EmbedBuilder, MessageFlags, SlashCommandBuilder, StringSelectMenuBuilder, escapeMarkdown,
} from 'discord.js';
import { autocompleteCards } from '../utils/cards.js';
import { BANLIST_PAGE_SIZE, lookupBanlist, restrictionText } from '../utils/banlists.js';
import { logger } from '../logger.js';
import { getArtworkTimeoutMs } from '../utils/config.js';

const formats = [{ name: 'TCG', value: 'TCG' }, { name: 'OCG', value: 'OCG' }];
const formatOption = (option, required = false) => option.setName('format')
  .setDescription('Banlist format.').setRequired(required).addChoices(...formats);
const pageOption = option => option.setName('page').setDescription('Page number (10 results per page).')
  .setMinValue(1).setMaxValue(100000);
const statusLabels = { forbidden: 'Forbidden', limited: 'Limited', semi_limited: 'Semi-limited' };
const statusOption = option => option.setName('status').setDescription('Show only cards with this restriction.')
  .addChoices(...Object.entries(statusLabels).map(([value, name]) => ({ name, value })));

export const data = new SlashCommandBuilder()
  .setName('banlist').setDescription('Look up banlists and card restrictions.')
  .addSubcommand(command => command.setName('current').setDescription('View the current effective banlist.')
    .addStringOption(option => formatOption(option, true)).addStringOption(statusOption).addIntegerOption(pageOption))
  .addSubcommand(command => command.setName('list').setDescription('List available banlist snapshots.')
    .addStringOption(formatOption).addIntegerOption(pageOption))
  .addSubcommand(command => command.setName('snapshot').setDescription('View a specific banlist snapshot.')
    .addIntegerOption(option => option.setName('id').setDescription('Snapshot ID from /banlist list.')
      .setRequired(true).setMinValue(1)).addStringOption(statusOption).addIntegerOption(pageOption))
  .addSubcommand(command => command.setName('card').setDescription('Check a card’s current TCG and OCG restrictions.')
    .addStringOption(option => option.setName('card').setDescription('Search by name or enter a passcode.')
      .setRequired(true).setAutocomplete(true).setMinLength(1).setMaxLength(100))
    .addStringOption(formatOption));

export async function autocomplete(interaction, suggest = autocompleteCards) {
  let choices = [];
  if (interaction.options.getFocused(true).name === 'card') {
    try {
      choices = await suggest(interaction.options.getFocused());
    }
    catch (error) {
      logger.warn('Banlist card autocomplete failed', { error: error.message });
    }
  }
  await interaction.respond(choices);
}

function sourceLink(url) {
  try {
    const value = new URL(url);
    return ['http:', 'https:'].includes(value.protocol) && !value.username && !value.password ? value.href : null;
  }
  catch { return null; }
}

export function banlistEmbed(query, result) {
  const embed = new EmbedBuilder().setColor(0x9b6de3);
  if (query.type === 'card') {
    const rows = result.filter(row => !query.format || row.format === query.format);
    embed.setTitle(`Banlist status • ${String(query.cardId).padStart(8, '0')}`)
      .setDescription('Restrictions reported by the latest effective API snapshots. Unknown does not mean Unlimited.');
    for (const row of rows) {
      const source = sourceLink(row.source_url);
      embed.addFields({ name: row.format, value: [restrictionText(row),
        row.effective_date ? `Effective: ${row.effective_date}` : null,
        row.banlist_id ? `Snapshot: ${row.banlist_id}` : null,
        source ? `[Official source](${source})` : null].filter(Boolean).join('\n').slice(0, 1024) });
    }
    if (!rows.length) embed.setDescription('No restriction information is available for this card and format.');
  }
  else if (query.type === 'list') {
    embed.setTitle(`Banlist snapshots${query.format ? ` • ${query.format}` : ''}`)
      .setDescription(result.length ? result.slice(0, BANLIST_PAGE_SIZE).map(row =>
        `**#${row.id} • ${row.format} • ${row.effective_date}** — ${row.entry_count} entries, ${row.unmatched_count} unresolved`).join('\n')
        : 'No snapshots on this page.')
      .setFooter({ text: `Page ${query.page} • Use Previous/Next to browse; /banlist snapshot id:<id> opens entries.` });
  }
  else {
    const { snapshot, entries, total } = result;
    const source = sourceLink(snapshot.source_url);
    const status = query.status ? statusLabels[query.status] : null;
    embed.setTitle(`${snapshot.format} banlist • ${snapshot.effective_date} • #${snapshot.id}${status ? ` • ${status}` : ''}`)
      .setDescription(entries.length ? entries.slice(0, BANLIST_PAGE_SIZE).map(entry => {
        const label = ['Forbidden', 'Limited', 'Semi-limited', 'Unlimited'][entry.allowed_copies];
        const passcode = entry.card_id == null ? 'unresolved card' : String(entry.card_id).padStart(8, '0');
        return `**${escapeMarkdown(entry.source_name.slice(0, 80))}** — ${label} (${entry.allowed_copies}) • ${passcode}`;
      }).join('\n') : `No ${status ? `${status} ` : ''}entries on this page.`)
      .addFields({ name: 'Snapshot information', value: [
        status ? `${total} matching entries • ${snapshot.entry_count} entries in the complete snapshot`
          : `${total} entries`,
        `${snapshot.unmatched_count} unresolved entries in the complete snapshot`,
        `Fetched: ${snapshot.fetched_at ?? 'Unknown'}`,
        snapshot.unmatched_count ? 'Unresolved entries can prevent the API from determining whether unlisted cards are Unlimited.' : null,
        source ? `[Official source](${source})` : null,
      ].filter(Boolean).join('\n').slice(0, 1024) })
      .setFooter({ text: `Page ${query.page} of ${Math.max(1, Math.ceil(total / BANLIST_PAGE_SIZE))} • Use Previous/Next to browse. Snapshot dates determine when restrictions take effect.` });
  }
  return embed;
}

function pageButtons(page, hasNext, expired = false) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('banlist:previous').setLabel('Previous')
      .setStyle(ButtonStyle.Secondary).setDisabled(expired || page <= 1),
    new ButtonBuilder().setCustomId('banlist:next').setLabel('Next')
      .setStyle(ButtonStyle.Secondary).setDisabled(expired || !hasNext),
  );
}

function pageComponents(query, hasNext, expired = false, allowFormat = query.type === 'current') {
  if (query.type === 'card') return [];
  const rows = [pageButtons(query.page, hasNext, expired)];
  if (query.type === 'current' || query.type === 'snapshot') {
    rows.push(new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder().setCustomId('banlist:status')
        .setPlaceholder('Filter by restriction status').setMinValues(1).setMaxValues(1)
        .setDisabled(expired)
        .addOptions(Object.entries({ all: 'All', ...statusLabels }).map(([value, label]) => ({
          label, value, default: value === (query.status ?? 'all'),
        }))),
    ));
  }
  if (allowFormat) {
    rows.push(new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder().setCustomId('banlist:format')
        .setPlaceholder('Choose a banlist format').setMinValues(1).setMaxValues(1)
        .setDisabled(expired)
        .addOptions(formats.map(format => ({
          label: format.name, value: format.value, default: format.value === query.format,
        }))),
    ));
  }
  return rows;
}

async function hasNextPage(query, result, lookup) {
  if (query.page >= 100000) return false;
  if (query.type !== 'list') return query.page * BANLIST_PAGE_SIZE < result.total;
  if (result.length < BANLIST_PAGE_SIZE) return false;
  const next = await lookup({ ...query, page: query.page + 1 });
  if (next == null) throw new Error('Banlist snapshot index unavailable');
  return next.length > 0;
}

function pageReply(query, result, hasNext, allowFormat = query.type === 'current') {
  return { embeds: [banlistEmbed(query, result)],
    components: pageComponents(query, hasNext, false, allowFormat),
    allowedMentions: { parse: [] } };
}

function collectPages(message, interaction, initialQuery, initialResult, initialHasNext, lookup) {
  const timeout = getArtworkTimeoutMs();
  const allowFormat = initialQuery.type === 'current';
  const collector = message.createMessageComponentCollector({
    time: timeout,
    filter: component => (component.componentType === ComponentType.Button
      && ['banlist:previous', 'banlist:next'].includes(component.customId))
      || (initialQuery.type !== 'list' && component.componentType === ComponentType.StringSelect
        && component.customId === 'banlist:status')
      || (allowFormat && component.componentType === ComponentType.StringSelect
        && component.customId === 'banlist:format'),
  });
  // Keep a current-list session on its original snapshot if a new list takes effect.
  let query = initialQuery.type === 'current'
    ? { ...initialQuery, type: 'snapshot', id: initialResult.snapshot.id } : { ...initialQuery };
  let hasNext = initialHasNext;
  let expired = false;
  let pending = Promise.resolve();
  collector.on('collect', async button => {
    try {
      if (button.user.id !== interaction.user.id) {
        await button.reply({ content: 'Run /banlist to browse your own results.', flags: MessageFlags.Ephemeral });
        return;
      }
      const changingStatus = button.customId === 'banlist:status';
      const changingFormat = button.customId === 'banlist:format';
      const selectedFormat = changingFormat ? button.values?.[0] : undefined;
      const selectedStatus = changingStatus ? button.values?.[0] : undefined;
      if (changingStatus && (query.type === 'list' || button.values?.length !== 1
          || !['all', ...Object.keys(statusLabels)].includes(selectedStatus))) {
        await button.reply({ content: 'Choose a valid banlist status.', flags: MessageFlags.Ephemeral });
        return;
      }
      if (changingFormat && (!allowFormat || button.values?.length !== 1
          || !formats.some(format => format.value === selectedFormat))) {
        await button.reply({ content: 'Choose TCG or OCG from the format dropdown.', flags: MessageFlags.Ephemeral });
        return;
      }
      if (!expired) collector.resetTimer({ time: timeout });
      await button.deferUpdate();
      pending = pending.catch(() => undefined).then(async () => {
        if (expired) return;
        const changingFilter = changingStatus || changingFormat;
        const previous = button.customId === 'banlist:previous';
        if (!changingFilter && ((previous && query.page <= 1) || (!previous && !hasNext))) return;
        const nextQuery = { ...query, page: changingFilter ? 1 : query.page + (previous ? -1 : 1) };
        if (changingStatus) {
          if (selectedStatus === 'all') delete nextQuery.status;
          else nextQuery.status = selectedStatus;
        }
        if (changingFormat) {
          nextQuery.type = 'current';
          nextQuery.format = selectedFormat;
          delete nextQuery.id;
        }
        const result = await lookup(nextQuery);
        if (result == null) throw new Error('Banlist page no longer available');
        const nextAvailable = await hasNextPage(nextQuery, result, lookup);
        await button.editReply(pageReply(nextQuery, result, nextAvailable, allowFormat));
        query = changingFormat ? { ...nextQuery, type: 'snapshot', id: result.snapshot.id } : nextQuery;
        hasNext = nextAvailable;
      });
      await pending;
    }
    catch (error) {
      logger.error('Banlist page navigation failed', { error: error.message, stack: error.stack });
      try {
        const payload = { content: 'Unable to load that banlist page. Please try again.', flags: MessageFlags.Ephemeral };
        if (button.replied || button.deferred) await button.followUp(payload);
        else await button.reply(payload);
      }
      catch (replyError) {
        logger.warn('Unable to send banlist navigation error', { error: replyError.message });
      }
    }
  });
  collector.on('end', async () => {
    expired = true;
    try {
      await pending.catch(() => undefined);
      await message.edit({ components: pageComponents(query, hasNext, true, allowFormat) });
    }
    catch (error) {
      logger.warn('Unable to disable banlist buttons', { error: error.message });
    }
  });
}

export async function execute(interaction, lookup = lookupBanlist) {
  await interaction.deferReply();
  try {
    const type = interaction.options.getSubcommand();
    const query = { type, page: interaction.options.getInteger('page') ?? 1,
      format: interaction.options.getString('format') ?? undefined };
    if (type === 'current' || type === 'snapshot') {
      const status = interaction.options.getString('status');
      if (status) query.status = status;
    }
    if (type === 'snapshot') query.id = interaction.options.getInteger('id', true);
    if (type === 'card') {
      query.cardId = interaction.options.getString('card', true).trim();
      if (!/^\d{1,8}$/.test(query.cardId)) {
        await interaction.editReply({ content: 'Select a card from the suggestions, or enter a 1–8 digit passcode.' });
        return;
      }
    }
    const result = await lookup(query);
    if (result == null) {
      await interaction.editReply({ content: type === 'card' ? 'Card not found. Check the passcode.' : 'No banlist found for this lookup.' });
      return;
    }
    const hasNext = type !== 'card' && await hasNextPage(query, result, lookup);
    const message = await interaction.editReply(pageReply(query, result, hasNext));
    if (type !== 'card' && (type !== 'list' || query.page > 1 || hasNext)) {
      collectPages(message, interaction, query, result, hasNext, lookup);
    }
  }
  catch (error) {
    logger.error('Banlist lookup failed', { error: error.message, stack: error.stack });
    if (interaction.replied || interaction.deferred) {
      await interaction.editReply({ content: 'Banlist lookup is unavailable right now. Please try again shortly.' });
    }
  }
}
