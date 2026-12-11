import { AttachmentBuilder, EmbedBuilder, SlashCommandBuilder } from 'discord.js';
import { logger } from '../logger.js';
import { searchCard } from '../utils/cards.js';

export const data = new SlashCommandBuilder()
  .setName('card')
  .setDescription('Look up a Yu-Gi-Oh! card by its passcode.')
  .addStringOption(option => option
    .setName('card_id')
    .setDescription('Card passcode (1–8 digits).')
    .setRequired(true)
    .setMinLength(1)
    .setMaxLength(8));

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
  embed.addFields(fields.filter(([, value]) => value != null && value !== '')
    .map(([name, value]) => ({ name, value: String(value).slice(0, 1024), inline: true })));
  return embed;
}

export async function execute(interaction, lookup = searchCard) {
  await interaction.deferReply();
  const cardId = interaction.options.getString('card_id', true).trim();
  if (!/^\d{1,8}$/.test(cardId)) {
    await interaction.editReply({ content: 'Card passcodes must contain 1–8 digits.' });
    return;
  }
  try {
    const result = await lookup(cardId);
    if (!result) {
      await interaction.editReply({ content: 'No card found. Check the card passcode.' });
      return;
    }
    const embed = cardEmbed(result.card);
    const files = [];
    if (result.image) {
      files.push(new AttachmentBuilder(result.image, { name: 'card.jpg' }));
      embed.setImage('attachment://card.jpg');
    }
    await interaction.editReply({
      content: result.imageUnavailable ? 'The card image is currently unavailable.' : null,
      embeds: [embed], files, allowedMentions: { parse: [] },
    });
  }
  catch (error) {
    logger.error('Card lookup failed', { error: error.message, stack: error.stack });
    if (interaction.replied || interaction.deferred) {
      await interaction.editReply({ content: 'Card lookup is unavailable right now. Please try again shortly.' });
    }
  }
}
