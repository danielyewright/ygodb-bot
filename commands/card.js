import {
  ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle,
  ComponentType, EmbedBuilder, MessageFlags, SlashCommandBuilder,
} from 'discord.js';
import { logger } from '../logger.js';
import { autocompleteCards, loadCardArtwork, searchCard } from '../utils/cards.js';
import { getArtworkTimeoutMs } from '../utils/config.js';
import { restrictionText } from '../utils/banlists.js';

export const data = new SlashCommandBuilder()
  .setName('card')
  .setDescription('Find a Yu-Gi-Oh! card by name or passcode.')
  .addStringOption(option => option
    .setName('card')
    .setDescription('Type a card name and select a suggestion, or enter a passcode.')
    .setAutocomplete(true)
    .setRequired(true)
    .setMinLength(1)
    .setMaxLength(100));

export async function autocomplete(interaction, suggest = autocompleteCards) {
  const focused = interaction.options.getFocused(true);
  let choices = [];
  if (focused.name === 'card') {
    try {
      choices = await suggest(focused.value);
    }
    catch (error) {
      logger.warn('Card autocomplete failed', { error: error.message });
    }
  }
  await interaction.respond(choices);
}

export function cardEmbed(card) {
  const embed = new EmbedBuilder()
    .setTitle(card.name.slice(0, 256))
    .setDescription([card.pendulum_text, card.card_text].filter(Boolean).join('\n\n').slice(0, 4096) || 'No description available.')
    .setColor(card.card_category === 'Spell' ? 0x1d9e86 : card.card_category === 'Trap' ? 0xb34a91 : 0x9b6de3)
    .setFooter({ text: `YGODB • Passcode: ${String(card.id).padStart(8, '0')}` });
  const fields = [['Card category', card.card_category], ['Monster type', card.monster_type],
    ['Traits', card.monster_traits?.join(' / ')], ['Spell / trap type', card.spell_trap_type],
    ['Attribute', card.attribute], ['Archetype', card.archetype]];
  if (card.level != null) fields.push(['Level', card.level]);
  if (card.rank != null) fields.push(['Rank', card.rank]);
  if (card.attack != null) fields.push(['ATK', card.attack < 0 ? '?' : card.attack]);
  if (card.defense != null) fields.push(['DEF', card.defense < 0 ? '?' : card.defense]);
  if (card.link_rating != null) fields.push(['Link rating', card.link_rating]);
  if (card.link_arrows?.length) fields.push(['Link arrows', card.link_arrows.join(', ')]);
  if (card.pendulum_scale != null) fields.push(['Pendulum scale', card.pendulum_scale]);
  for (const row of (card.banlists ?? []).slice(0, 2)) {
    if (!['TCG', 'OCG'].includes(row.format)) continue;
    fields.push([`${row.format} banlist`, `${restrictionText(row)}${row.effective_date ? `\nEffective: ${row.effective_date}` : ''}`]);
  }
  embed.addFields(fields.filter(([, value]) => value != null && value !== '')
    .map(([name, value]) => ({ name, value: String(value).slice(0, 1024), inline: true })));
  return embed;
}

function artworkButtons(index, count, disabled = false) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('card:previous').setLabel('Previous artwork')
      .setStyle(ButtonStyle.Secondary).setDisabled(disabled || index === 0),
    new ButtonBuilder().setCustomId('card:next').setLabel('Next artwork')
      .setStyle(ButtonStyle.Secondary).setDisabled(disabled || index === count - 1),
  );
}

function artworkReply(result) {
  const embed = cardEmbed(result.card);
  const count = result.card.images?.length ?? 0;
  if (count > 1) {
    embed.setFooter({ text: `${embed.data.footer.text} • Artwork ${result.artworkIndex + 1}/${count}` });
  }
  const files = [];
  if (result.image) {
    files.push(new AttachmentBuilder(result.image, { name: 'card.jpg' }));
    embed.setImage('attachment://card.jpg');
  }
  return {
    content: result.imageUnavailable ? 'The card image is currently unavailable.' : null,
    embeds: [embed], files, attachments: [],
    components: count > 1 ? [artworkButtons(result.artworkIndex, count)] : [],
    allowedMentions: { parse: [] },
  };
}

function collectArtworkButtons(message, interaction, result, loadArtwork) {
  const timeout = getArtworkTimeoutMs();
  const collector = message.createMessageComponentCollector({
    componentType: ComponentType.Button,
    filter: button => ['card:previous', 'card:next'].includes(button.customId),
    time: timeout,
  });
  let index = result.artworkIndex;
  let pending = Promise.resolve();
  let expired = false;

  collector.on('collect', async button => {
    try {
      if (button.user.id !== interaction.user.id) {
        await button.reply({ content: 'Run /card to browse artwork on your own card.', flags: MessageFlags.Ephemeral });
        return;
      }
      if (!expired) collector.resetTimer({ time: timeout });
      await button.deferUpdate();
      pending = pending.catch(() => undefined).then(async () => {
        if (expired) return;
        const count = result.card.images.length;
        const next = index + (button.customId === 'card:next' ? 1 : -1);
        if (next < 0 || next >= count) return;
        const artwork = await loadArtwork(result.card, { artworkIndex: next });
        await button.editReply(artworkReply(artwork));
        index = next;
      });
      await pending;
    }
    catch (error) {
      logger.error('Artwork navigation failed', { cardId: result.card.id, error: error.message, stack: error.stack });
      try {
        const payload = { content: 'Unable to change artwork. Please try again.', flags: MessageFlags.Ephemeral };
        if (button.replied || button.deferred) await button.followUp(payload);
        else await button.reply(payload);
      }
      catch (replyError) {
        logger.warn('Unable to send artwork error response', { error: replyError.message });
      }
    }
  });
  collector.on('end', async () => {
    expired = true;
    try {
      await pending.catch(() => undefined);
      await message.edit({ components: [artworkButtons(index, result.card.images.length, true)] });
    }
    catch (error) {
      logger.warn('Unable to disable artwork buttons', { cardId: result.card.id, error: error.message });
    }
  });
}

export async function execute(interaction, lookup = searchCard, loadArtwork = loadCardArtwork) {
  await interaction.deferReply();
  const cardId = interaction.options.getString('card', true).trim();
  if (!/^\d{1,8}$/.test(cardId)) {
    await interaction.editReply({ content: 'Select a card from the suggestions, or enter a 1–8 digit passcode.' });
    return;
  }
  try {
    const result = await lookup(cardId);
    if (!result) {
      await interaction.editReply({ content: 'No card found. Check the card passcode.' });
      return;
    }
    const message = await interaction.editReply(artworkReply(result));
    if (result.card.images?.length > 1) collectArtworkButtons(message, interaction, result, loadArtwork);
  }
  catch (error) {
    logger.error('Card lookup failed', { error: error.message, stack: error.stack });
    if (interaction.replied || interaction.deferred) {
      await interaction.editReply({ content: 'Card lookup is unavailable right now. Please try again shortly.' });
    }
  }
}
