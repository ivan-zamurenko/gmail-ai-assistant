import { safeErrorMessage } from './errors.js';
/**
 * bot/src/register-commands.js
 * ============================
 * One-off: pushes the slash-command definitions to your Discord server.
 * Guild-scoped registration appears instantly (global takes ~1h), which is
 * what we want during development.
 *
 *   npm run register
 */
import { REST, Routes } from 'discord.js';

import { loadConfig } from '../config/config.js';
import { commands }   from './commands.js';

async function main() {
  const config  = loadConfig();
  const rest = new REST().setToken(config.discordToken);
  const body = commands.map(command => command.toJSON());

  console.log(`Registering ${body.length} guild command(s)…`);
  await rest.put(
    Routes.applicationGuildCommands(config.applicationId, config.guildId),
    { body },
  );
  console.log('✅ Commands registered — they appear immediately in your server.');
}

main().catch((error) => {
  console.error('❌ Registration failed:', safeErrorMessage(error, 'Command registration failed'));
  process.exit(1);
});
