// Registers every feature's slash commands with Discord (the deploy does this too):
//
//   DISCORD_APP_ID=... DISCORD_BOT_TOKEN=... DISCORD_GUILD_ID=... npm run register
//
// Guild commands update instantly; GoatBot only serves one guild, so there's no need for global ones.
import { allCommands } from '../src/features/index.ts';

const need = (name: string) => {
  const v = process.env[name];
  if (!v) {
    console.error(`Set ${name}.`);
    process.exit(1);
  }
  return v;
};

const appId = need('DISCORD_APP_ID');
const token = need('DISCORD_BOT_TOKEN');
const guildId = need('DISCORD_GUILD_ID');

const res = await fetch(`https://discord.com/api/v10/applications/${appId}/guilds/${guildId}/commands`, {
  method: 'PUT',
  headers: { Authorization: `Bot ${token}`, 'Content-Type': 'application/json' },
  body: JSON.stringify(allCommands()),
});
if (!res.ok) {
  console.error(`Discord said ${res.status}:`, await res.text());
  process.exit(1);
}
const saved = (await res.json()) as { name: string }[];
console.log(`Registered ${saved.map(c => `/${c.name}`).join(', ')}.`);
