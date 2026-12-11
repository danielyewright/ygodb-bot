import { Events, MessageFlags } from 'discord.js';
import { logger } from '../logger.js';

export const once = false;
export const name = Events.InteractionCreate;

export async function execute(interaction) {
  if (interaction.isAutocomplete()) {
    try {
      const command = interaction.client.commands.get(interaction.commandName);
      if (typeof command?.autocomplete === 'function') await command.autocomplete(interaction);
      if (!interaction.responded) await interaction.respond([]);
    }
    catch (error) {
      logger.warn('Autocomplete interaction failed', { command: interaction.commandName, error: error.message });
      if (!interaction.responded) {
        try {
          await interaction.respond([]);
        }
        catch (responseError) {
          logger.warn('Unable to respond to autocomplete', { error: responseError.message });
        }
      }
    }
    return;
  }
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
