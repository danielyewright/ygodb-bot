import { AttachmentBuilder, EmbedBuilder, SlashCommandBuilder } from 'discord.js';
import { logger } from '../logger.js';
import { searchCard } from '../utils/cards.js';

export const data = new SlashCommandBuilder()
  .setName('card')
  .setDescription('Search for a Yu-Gi-Oh! card and show its details.')
  .addStringOption(option => option
    .setName('name')
    .setDescription('Full or partial card name (exact matches preferred).')
    .setRequired(true)
    .setMinLength(1)
    .setMaxLength(100));

export function cardEmbed(card) {
  const embed = new EmbedBuilder()
    .setTitle(card.name.slice(0, 256))
    .setDescription(card.desc.slice(0, 4096) || 'No description available.')
    .setColor(card.type === 'Spell Card' ? 0x1d9e86 : card.type === 'Trap Card' ? 0xb34a91 : 0x9b6de3)
    .setFooter({ text: `Card ID: ${card.id} • Partial searches show the first alphabetical match` });
  const fields = [['Card type', card.type], ['Race / subtype', card.race],
    ['Attribute', card.attribute], ['Archetype', card.archetype]];
  if (card.level != null) fields.push([card.type.includes('XYZ') ? 'Rank' : 'Level', card.level]);
  if (card.atk != null) fields.push(['ATK', card.atk < 0 ? '?' : card.atk]);
  if (card.def != null) fields.push(['DEF', card.def < 0 ? '?' : card.def]);
  if (card.linkval != null) fields.push(['Link rating', card.linkval]);
  if (card.linkmarkers?.length) fields.push(['Link arrows', card.linkmarkers.join(', ')]);
  if (card.scale != null) fields.push(['Pendulum scale', card.scale]);
  embed.addFields(fields.filter(([, value]) => value != null && value !== '')
    .map(([name, value]) => ({ name, value: String(value).slice(0, 1024), inline: true })));
  return embed;
}

export async function execute(interaction, lookup = searchCard) {
  await interaction.deferReply();
  const query = interaction.options.getString('name', true).trim();
  if (!query) {
    await interaction.editReply({ content: 'Please enter a card name.' });
    return;
  }
  try {
    const result = await lookup(query);
    if (!result) {
      await interaction.editReply({ content: 'No card found. Try another name or part of its name.' });
      return;
    }
    const embed = cardEmbed(result.card);
    const files = [];
    if (result.image) {
      files.push(new AttachmentBuilder(result.image, { name: 'card.jpg' }));
      embed.setImage('attachment://card.jpg');
    }
    await interaction.editReply({ embeds: [embed], files, allowedMentions: { parse: [] } });
  }
  catch (error) {
    logger.error('Card lookup failed', { error: error.message, stack: error.stack });
    if (interaction.replied || interaction.deferred) {
      await interaction.editReply({ content: 'Card lookup is unavailable right now. Please try again shortly.' });
    }
  }
}
