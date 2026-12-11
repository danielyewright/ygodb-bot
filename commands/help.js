import { ApplicationCommandOptionType, EmbedBuilder, MessageFlags, SlashCommandBuilder } from 'discord.js';
import { getArtworkTimeoutMs } from '../utils/config.js';

export const data = new SlashCommandBuilder()
  .setName('help')
  .setDescription('List Deckard commands and learn how to browse card artwork.');

export async function execute(interaction) {
  const seconds = getArtworkTimeoutMs() / 1000;
  const duration = seconds % 60 === 0
    ? `${seconds / 60} minute${seconds === 60 ? '' : 's'}`
    : `${seconds} second${seconds === 1 ? '' : 's'}`;
  const commands = [...interaction.client.commands.values()]
    .map(command => command.data.toJSON())
    .sort((a, b) => a.name.localeCompare(b.name));
  const listing = commands.flatMap(command => {
    const subcommands = (command.options ?? []).filter(option => option.type === ApplicationCommandOptionType.Subcommand);
    const entries = subcommands.length ? subcommands.map(subcommand => ({
      ...subcommand, name: `${command.name} ${subcommand.name}`,
    })) : [command];
    return entries.map(entry => {
      const options = (entry.options ?? []).map(option => {
        const usage = `${option.name}:<value>`;
        return option.required ? usage : `[${usage}]`;
      });
      return `\`/${[entry.name, ...options].join(' ')}\` — ${entry.description}`;
    });
  }).join('\n');

  const embed = new EmbedBuilder()
    .setTitle('Deckard Help')
    .setColor(0x9b6de3)
    .setDescription(listing)
    .addFields(
      {
        name: 'Look up a card',
        value: 'Use `/card card:08379983` to look up Lunalight Gold Leo. '
          + 'Enter a 1–8 digit card passcode; leading zeroes are supported. '
          + 'Or type at least two letters of a card name in card and select an autocomplete suggestion. '
          + 'Deckard displays the card details and artwork when available.',
      },
      {
        name: 'Banlist lookups',
        value: 'Use `/banlist current format:TCG` (or OCG) for the latest effective list. '
          + '`/banlist list` shows snapshot IDs; `/banlist snapshot id:1` opens one. '
          + 'Add status:Forbidden, Limited, or Semi-limited to current/snapshot lookups to filter cards. '
          + 'Use their dropdown to switch status; changing it returns to page one. '
          + 'Current lists also have a TCG/OCG dropdown that keeps your status filter and resets to page one. '
          + 'Browse 10 results at a time with Previous/Next buttons or the optional page number. '
          + `Requester clicks reset the ${duration} inactivity timeout. `
          + '`/banlist card card:08379983` checks both formats; card names support autocomplete. '
          + 'An Unknown status is not the same as Unlimited.',
      },
      {
        name: 'Browse alternate artwork',
        value: 'Cards with multiple images show **Previous artwork** and **Next artwork** buttons. '
          + 'Previous disables at the first image; Next disables at the last image. '
          + 'The footer shows your current artwork number. '
          + 'Only the person who ran `/card` can use its buttons. '
          + `Each click resets the inactivity timer to ${duration}. Controls disable after ${duration} without a click; `
          + 'run `/card` again to start a new session.',
      },
    )
    .setFooter({ text: 'Only you can see this help. Square brackets mark optional inputs.' });

  await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
}
