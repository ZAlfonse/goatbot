// /goat help: everything GoatBot does, built from the other features' command definitions so it never
// goes stale. Officer commands (default_member_permissions) are listed only for officers.
import { OptionType, privateReply } from '../../core/discord.ts';
import { isOfficer } from '../../core/permissions.ts';
import type { CommandDefinition, Feature } from '../../core/feature.ts';

interface Option {
  name: string;
  description: string;
  type: number;
  options?: Option[];
}

const SubcommandGroup = 2;

/** One line per command, then one per subcommand under it. */
function describe(c: CommandDefinition): string[] {
  const subs: string[] = [];
  for (const o of (c.options ?? []) as Option[]) {
    if (o.type === OptionType.Subcommand) subs.push(`- ${o.name}: ${o.description}`);
    if (o.type === SubcommandGroup) {
      for (const s of o.options ?? []) subs.push(`- ${o.name} ${s.name}: ${s.description}`);
    }
  }
  return [`**/${c.name}**: ${c.description}`, ...subs];
}

export function helpText(features: Feature[], officer: boolean): string {
  const commands = features.flatMap(f => f.commands);
  const everyone = commands.filter(c => !c.default_member_permissions);
  const officers = commands.filter(c => c.default_member_permissions);
  const sections = [
    "GoatBot's commands. Most of them need your character linked first, with /goat-iam.",
    everyone.map(c => describe(c).join('\n')).join('\n\n'),
    ...(officer && officers.length ? ['**Officers**', officers.map(c => describe(c).join('\n')).join('\n\n')] : []),
  ];
  return sections.join('\n\n');
}

/** The help feature. Takes the features to describe, so it doesn't import the list that includes it. */
export function help(features: Feature[]): Feature {
  return {
    name: 'help',
    commands: [
      {
        name: 'goat',
        description: 'GoatBot',
        dm_permission: false,
        options: [{ name: 'help', description: 'Everything GoatBot can do', type: OptionType.Subcommand }],
      },
    ],
    async command(i, cmd, ctx) {
      if (cmd.sub === 'help') return privateReply(helpText(features, isOfficer(i, ctx.officerRoleId)));
      return privateReply("GoatBot doesn't know that command.");
    },
  };
}
