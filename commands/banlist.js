import { EmbedBuilder, SlashCommandBuilder, escapeMarkdown } from 'discord.js';
import { autocompleteCards } from '../utils/cards.js';
import { BANLIST_PAGE_SIZE, lookupBanlist, restrictionText } from '../utils/banlists.js';
import { logger } from '../logger.js';

const formats = [{ name: 'TCG', value: 'TCG' }, { name: 'OCG', value: 'OCG' }];
const formatOption = (option, required = false) => option.setName('format')
  .setDescription('Banlist format.').setRequired(required).addChoices(...formats);
const pageOption = option => option.setName('page').setDescription('Page number (10 results per page).')
  .setMinValue(1).setMaxValue(100000);

export const data = new SlashCommandBuilder()
  .setName('banlist').setDescription('Look up banlists and card restrictions.')
  .addSubcommand(command => command.setName('current').setDescription('View the current effective banlist.')
    .addStringOption(option => formatOption(option, true)).addIntegerOption(pageOption))
  .addSubcommand(command => command.setName('list').setDescription('List available banlist snapshots.')
    .addStringOption(formatOption).addIntegerOption(pageOption))
  .addSubcommand(command => command.setName('snapshot').setDescription('View a specific banlist snapshot.')
    .addIntegerOption(option => option.setName('id').setDescription('Snapshot ID from /banlist list.')
      .setRequired(true).setMinValue(1)).addIntegerOption(pageOption))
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
      .setFooter({ text: `Page ${query.page} • Use /banlist snapshot id:<id> to view entries. Request the next page for more snapshots.` });
  }
  else {
    const { snapshot, entries, total } = result;
    const source = sourceLink(snapshot.source_url);
    embed.setTitle(`${snapshot.format} banlist • ${snapshot.effective_date} • #${snapshot.id}`)
      .setDescription(entries.length ? entries.slice(0, BANLIST_PAGE_SIZE).map(entry => {
        const label = ['Forbidden', 'Limited', 'Semi-limited', 'Unlimited'][entry.allowed_copies];
        const passcode = entry.card_id == null ? 'unresolved card' : String(entry.card_id).padStart(8, '0');
        return `**${escapeMarkdown(entry.source_name.slice(0, 80))}** — ${label} (${entry.allowed_copies}) • ${passcode}`;
      }).join('\n') : 'No entries on this page.')
      .addFields({ name: 'Snapshot information', value: [
        `${total} entries • ${snapshot.unmatched_count} unresolved`,
        `Fetched: ${snapshot.fetched_at ?? 'Unknown'}`,
        snapshot.unmatched_count ? 'Unresolved entries can prevent the API from determining whether unlisted cards are Unlimited.' : null,
        source ? `[Official source](${source})` : null,
      ].filter(Boolean).join('\n').slice(0, 1024) })
      .setFooter({ text: `Page ${query.page} of ${Math.max(1, Math.ceil(total / BANLIST_PAGE_SIZE))} • Change page to browse. Snapshot dates determine when restrictions take effect.` });
  }
  return embed;
}

export async function execute(interaction, lookup = lookupBanlist) {
  await interaction.deferReply();
  try {
    const type = interaction.options.getSubcommand();
    const query = { type, page: interaction.options.getInteger('page') ?? 1,
      format: interaction.options.getString('format') ?? undefined };
    if (type === 'snapshot') query.id = interaction.options.getInteger('id', true);
    if (type === 'card') {
      query.cardId = interaction.options.getString('card', true).trim();
      if (!/^\d{1,8}$/.test(query.cardId)) {
        await interaction.editReply({ content: 'Select a card from the suggestions, or enter a 1–8 digit passcode.' });
        return;
      }
    }
    const result = await lookup(query);
    await interaction.editReply(result == null
      ? { content: type === 'card' ? 'Card not found. Check the passcode.' : 'No banlist found for this lookup.' }
      : { embeds: [banlistEmbed(query, result)], allowedMentions: { parse: [] } });
  }
  catch (error) {
    logger.error('Banlist lookup failed', { error: error.message, stack: error.stack });
    if (interaction.replied || interaction.deferred) {
      await interaction.editReply({ content: 'Banlist lookup is unavailable right now. Please try again shortly.' });
    }
  }
}
