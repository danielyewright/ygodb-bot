import { SlashCommandBuilder, MessageFlags } from 'discord.js';

export const data = new SlashCommandBuilder()
  .setName('hello')
  .setDescription('Greets you!')
  .addStringOption(option =>
    option
      .setName('name')
      .setDescription('Who should I greet?'),
  );

export async function execute(interaction) {
  const name = interaction.options.getString('name')
    ?? interaction.user.username;

  await interaction.reply({
    content: `Hello, ${name}!`,
    flags: MessageFlags.Ephemeral,
    allowedMentions: { parse: [] },
  });
}
