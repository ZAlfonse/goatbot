// Linking Discord accounts to characters on the guild roster. Other features use requireCharacter,
// rosterMember and characterChoices from here rather than reading the store themselves.
import { OptionType, choices, privateReply, publicReply, userOf, type Choice, type CommandInput, type Interaction } from '../../core/discord.ts';
import { UserError, type Feature } from '../../core/feature.ts';
import { OFFICER_PERMISSIONS, isMember, isOfficer } from '../../core/permissions.ts';
import type { Context } from '../../context.ts';

export const characterOption = (description: string) => ({
  name: 'character', description, type: OptionType.String, required: true, autocomplete: true,
});

/** The caller's linked character, or a reply telling them to link one. */
export async function requireCharacter(userId: string, ctx: Context) {
  const character = await ctx.identity.getLinkedCharacter(userId);
  if (!character) throw new UserError('Link your character first: /goat-iam.');
  return character;
}

/** A roster member by name or slug, case-insensitive. */
export async function rosterMember(input: string | null, ctx: Context) {
  const q = (input ?? '').trim().toLowerCase();
  const member = (await ctx.site.roster()).find(m => m.name.toLowerCase() === q || m.slug === q);
  if (!member) throw new UserError(`${input || 'That'} isn't on the guild roster. The roster syncs hourly.`);
  return member;
}

/** Roster autocomplete: level cap first, then by level. */
export async function characterChoices(query: string, ctx: Context): Promise<Choice[]> {
  return (await ctx.site.roster())
    .filter(m => m.name.toLowerCase().includes(query))
    .sort((a, b) => Number(b.atMax) - Number(a.atMax) || (b.level ?? 0) - (a.level ?? 0) || a.name.localeCompare(b.name))
    .map(m => ({ name: `${m.name}${m.level != null ? ` (${m.level}${m.class ? ` ${m.class}` : ''})` : ''}`, value: m.name }));
}

async function iam(cmd: CommandInput, userId: string, ctx: Context) {
  const member = await rosterMember(cmd.string('character'), ctx);
  const res = await ctx.identity.linkCharacter(userId, member.name, false);
  if (!res.ok) return privateReply(`${member.name} is already linked to someone else. Ask an officer if that's wrong.`);
  if (res.previous === member.name) return privateReply(`You're already linked to ${member.name}.`);
  // Said in the channel, not privately, so a prank link is seen by everyone straight away. <@id> shows the
  // account's name; publicReply never pings.
  const linked = `${member.name} is now linked to <@${userId}>`;
  return publicReply(res.previous
    ? `${linked}, replacing ${res.previous}. Anything done as ${res.previous} stays with ${res.previous}.`
    : `${linked}. If that's wrong, ask an officer.`);
}

async function officerLink(i: Interaction, cmd: CommandInput, ctx: Context) {
  const userId = cmd.string('user');
  if (!userId) throw new UserError('Pick a Discord account.');
  const member = await rosterMember(cmd.string('character'), ctx);
  const res = await ctx.identity.linkCharacter(userId, member.name, true);
  if (!res.ok) throw new UserError(`Couldn't link ${member.name}. Try again.`);
  const who = i.data?.resolved?.users?.[userId];
  const name = who?.global_name || who?.username || 'That account';
  return privateReply(`${name} is linked to ${member.name}.${res.previous && res.previous !== member.name ? ` Was ${res.previous}.` : ''}`);
}

export const identity: Feature = {
  name: 'identity',
  commands: [
    {
      name: 'goat-iam',
      description: 'Link your Discord account to your character',
      dm_permission: false,
      options: [characterOption('Your character, as it appears on the guild roster')],
    },
    {
      // Officer tools that aren't tied to one feature live here.
      name: 'goat-officer',
      description: 'Officer tools',
      dm_permission: false,
      default_member_permissions: OFFICER_PERMISSIONS,
      options: [
        {
          name: 'link', description: 'Link a Discord account to a character, replacing any link', type: OptionType.Subcommand,
          options: [
            { name: 'user', description: 'Discord account', type: OptionType.User, required: true },
            characterOption('Character on the guild roster'),
          ],
        },
      ],
    },
  ],

  async command(i, cmd, ctx) {
    const user = userOf(i);
    if (!user) return privateReply('Run this in the guild server.');
    if (cmd.command === 'goat-iam') {
      // Linking is what lets someone reserve, or drop reserves, as a character. Only guild members get to.
      if (!isMember(i, ctx.memberRoleIds, ctx.officerRoleId)) {
        return privateReply('Linking a character needs a guild member role. Ask an officer.');
      }
      return iam(cmd, user.id, ctx);
    }
    if (cmd.command === 'goat-officer') {
      if (!isOfficer(i, ctx.officerRoleId)) return privateReply('That one is for officers.');
      if (cmd.sub === 'link') return officerLink(i, cmd, ctx);
    }
    return privateReply("GoatBot doesn't know that command.");
  },

  async autocomplete(_i, cmd, ctx) {
    const query = (cmd.focused ? cmd.string(cmd.focused) ?? '' : '').trim().toLowerCase();
    return choices(cmd.focused === 'character' ? await characterChoices(query, ctx) : []);
  },
};
