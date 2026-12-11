import { Events, MessageFlags } from 'discord.js';
import { logger } from '../logger.js';

export const once = false;
export const name = Events.InteractionCreate;

export async function execute(interaction) {
  if (!interaction.isChatInputCommand()) return;
  try {
    const command = interaction.client.commands.get(interaction.commandName);
    if (!command) throw new Error('Command is not loaded; redeploy command definitions');
    await command.execute(interaction);
  }
  catch (error) {
    logger.error('Command execution failed', {
      command: interaction.commandName, guildId: interaction.guildId,
      error: error.message, stack: error.stack,
    });
    const content = 'There was an error executing this command.';
    try {
      if (interaction.replied) {
        await interaction.followUp({ content, flags: MessageFlags.Ephemeral });
      }
      else if (interaction.deferred) {
        await interaction.editReply({ content });
      }
      else {
        await interaction.reply({ content, flags: MessageFlags.Ephemeral });
      }
    }
    catch (replyError) {
      logger.error('Unable to send command error response', {
        command: interaction.commandName, error: replyError.message, stack: replyError.stack,
      });
    }
  }
}
