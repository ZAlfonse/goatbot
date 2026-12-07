// Loot reserves: /goat-sr for raiders, /goat-reserves for officers. Replies follow the voice in CLAUDE.md.
import { OptionType, choices, privateReply, publicReply, userOf, type Choice, type CommandInput } from '../../core/discord.ts';
import { UserError, type Feature } from '../../core/feature.ts';
import { OFFICER_PERMISSIONS, isOfficer } from '../../core/permissions.ts';
import { RAID_KEYS, raidName, type RaidKey, type SiteItem, type SiteRaid } from '../../core/siteContract.ts';
import { formatRaidNight, formatShortDay, guildDay, parseRaidNight } from '../../core/time.ts';
import { characterChoices, characterOption, requireCharacter, rosterMember } from '../identity/index.ts';
import { exportPath, publishReserves, reservesCsv } from './publish.ts';
import type { LockoutRecord, ReserveRecord } from './store.ts';
import type { Context } from '../../context.ts';

// ---------------------------------------------------------------- command definitions

const lockoutOption = (description: string, required = false) => ({
  name: 'raid', description, type: OptionType.String, required, autocomplete: true,
});
const itemOption = (description: string) => ({
  name: 'item', description, type: OptionType.String, required: true, autocomplete: true,
});

const commands = [
  {
    name: 'goat-sr',
    description: 'Soft reserves for raid loot',
    dm_permission: false,
    options: [
      {
        name: 'add', description: 'Soft reserve an item', type: OptionType.Subcommand,
        options: [itemOption('Item name, id, or Wowhead link'), lockoutOption('Which raid night, if more than one is open')],
      },
      {
        name: 'remove', description: 'Drop one of your soft reserves', type: OptionType.Subcommand,
        options: [itemOption('One of your reserves')],
      },
      { name: 'mine', description: 'Your reserves for the raids coming up', type: OptionType.Subcommand },
      { name: 'help', description: 'How reserves work', type: OptionType.Subcommand },
    ],
  },
  {
    name: 'goat-reserves',
    description: 'Officer tools for raid reserves',
    dm_permission: false,
    default_member_permissions: OFFICER_PERMISSIONS,
    options: [
      {
        name: 'open', description: 'Start taking reserves for a raid night', type: OptionType.Subcommand,
        options: [
          { name: 'raid', description: 'Which raid', type: OptionType.String, required: true, choices: RAID_KEYS.map(k => ({ name: raidName(k), value: k })) },
          { name: 'night', description: 'Start time, Eastern: 2026-12-10 8pm', type: OptionType.String, required: true },
          { name: 'limit', description: 'Soft reserves per character', type: OptionType.Integer, required: true, min_value: 1, max_value: 6 },
        ],
      },
      { name: 'lock', description: 'Stop changes; reserves are final', type: OptionType.Subcommand, options: [lockoutOption('Which raid night', true)] },
      { name: 'unlock', description: 'Take changes again', type: OptionType.Subcommand, options: [lockoutOption('Which raid night', true)] },
      { name: 'close', description: 'Raid is done; take it off the site', type: OptionType.Subcommand, options: [lockoutOption('Which raid night', true)] },
      {
        name: 'hard', description: 'Hard reserve an item for someone', type: OptionType.Subcommand,
        options: [
          itemOption('Item name, id, or Wowhead link'),
          characterOption('Who it goes to'),
          lockoutOption('Which raid night', true),
          { name: 'note', description: 'Why, shown on the site', type: OptionType.String, required: false, max_length: 60 },
        ],
      },
      {
        name: 'unhard', description: 'Remove a hard reserve', type: OptionType.Subcommand,
        options: [lockoutOption('Which raid night', true), itemOption('The hard-reserved item')],
      },
      {
        name: 'drop', description: "Remove someone's soft reserve", type: OptionType.Subcommand,
        options: [lockoutOption('Which raid night', true), characterOption('Whose'), itemOption('Which item')],
      },
      { name: 'export', description: 'Soft reserves as CSV for the loot addon', type: OptionType.Subcommand, options: [lockoutOption('Which raid night', true)] },
    ],
  },
];

// ---------------------------------------------------------------- feature

export const reserves: Feature = {
  name: 'reserves',
  commands,

  async command(i, cmd, ctx) {
    const user = userOf(i);
    if (!user) return privateReply('Run this in the guild server.');
    if (cmd.command === 'goat-sr') {
      switch (cmd.sub) {
        case 'add': return add(cmd, user.id, ctx);
        case 'remove': return remove(cmd, user.id, ctx);
        case 'mine': return mine(user.id, ctx);
        case 'help': return help(isOfficer(i, ctx.officerRoleId), ctx);
      }
    }
    if (cmd.command === 'goat-reserves') {
      if (!isOfficer(i, ctx.officerRoleId)) return privateReply('That one is for officers.');
      switch (cmd.sub) {
        case 'open': return open(cmd, ctx);
        case 'lock': return setStatus(cmd, 'locked', ctx);
        case 'unlock': return setStatus(cmd, 'open', ctx);
        case 'close': return setStatus(cmd, 'closed', ctx);
        case 'hard': return hard(cmd, user.id, ctx);
        case 'unhard': return unhard(cmd, ctx);
        case 'drop': return drop(cmd, ctx);
        case 'export': return exportCsv(cmd, ctx);
      }
    }
    return privateReply("GoatBot doesn't know that command.");
  },

  async autocomplete(i, cmd, ctx) {
    const query = (cmd.focused ? cmd.string(cmd.focused) ?? '' : '').trim().toLowerCase();
    switch (cmd.focused) {
      case 'character': return choices(await characterChoices(query, ctx));
      case 'raid': return choices(await lockoutChoices(query, ctx, cmd.command === 'goat-sr' ? ['open'] : ['open', 'locked']));
      case 'item': {
        if (cmd.command === 'goat-sr' && cmd.sub === 'remove') return choices(await myReserveChoices(query, userOf(i)?.id ?? '', ctx));
        if (cmd.sub === 'unhard') return choices(await reserveChoices(query, cmd.string('raid'), r => r.type === 'hard', ctx));
        if (cmd.sub === 'drop') {
          const who = cmd.string('character');
          return choices(await reserveChoices(query, cmd.string('raid'), r => r.type === 'soft' && r.character === who, ctx));
        }
        return choices(await itemChoices(query, cmd.string('raid'), ctx));
      }
    }
    return choices([]);
  },
};

// ---------------------------------------------------------------- raider commands

const reservesPage = (ctx: Context) => `${ctx.siteUrl}/raid-team/reserves`;
const lockoutLabel = (l: LockoutRecord) => `${raidName(l.raid)}${l.raidNight ? `, ${formatShortDay(l.raidNight)}` : ''}`;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const byNight = (a: LockoutRecord, b: LockoutRecord) => (a.raidNight ?? '9').localeCompare(b.raidNight ?? '9');

async function add(cmd: CommandInput, userId: string, ctx: Context) {
  const character = await requireCharacter(userId, ctx);
  const lockout = await pickLockout(cmd.string('raid'), ctx, { openOnly: true });
  const item = await resolveItem(cmd.string('item'), lockout.raid, ctx);
  const current = await ctx.reserves.listReserves(lockout.id);

  const hardHolder = current.find(r => r.type === 'hard' && r.itemId === item.id);
  if (hardHolder && hardHolder.character !== character) throw new UserError(`${item.name} is hard reserved for ${hardHolder.character}.`);
  const mineNow = current.filter(r => r.type === 'soft' && r.character === character);
  if (mineNow.some(r => r.itemId === item.id)) throw new UserError(`You already have ${item.name} reserved.`);
  if (mineNow.length >= lockout.softLimit) {
    throw new UserError(`You've used ${mineNow.length} of ${lockout.softLimit}. Drop one first with /goat-sr remove.`);
  }

  const added = await ctx.reserves.addReserve({
    lockoutId: lockout.id, type: 'soft', itemId: item.id, itemName: item.name, boss: item.boss,
    character, at: ctx.now().toISOString(), discordUserId: userId,
  });
  if (!added) throw new UserError(`You already have ${item.name} reserved.`);
  const note = await publish(ctx);

  const rolling = current.filter(r => r.type === 'soft' && r.itemId === item.id).length + 1;
  return privateReply(
    `Reserved ${item.name} for ${lockoutLabel(lockout)}. ${mineNow.length + 1} of ${lockout.softLimit} used.` +
    (rolling > 1 ? ` ${rolling} rolling on it.` : '') + note,
  );
}

async function remove(cmd: CommandInput, userId: string, ctx: Context) {
  const character = await requireCharacter(userId, ctx);
  const raw = (cmd.string('item') ?? '').trim();
  const open = (await ctx.reserves.listLockouts()).filter(l => l.status === 'open');

  const mine: { lockout: LockoutRecord; reserve: ReserveRecord }[] = [];
  for (const l of open) {
    for (const r of await ctx.reserves.listReserves(l.id)) {
      if (r.type === 'soft' && r.character === character) mine.push({ lockout: l, reserve: r });
    }
  }
  // Autocomplete sends "<lockoutId>|<itemId>"; typed text matches the item name or id.
  const [lockoutId, itemId] = raw.includes('|') ? raw.split('|') : [null, null];
  const match = lockoutId
    ? mine.filter(m => m.lockout.id === lockoutId && String(m.reserve.itemId) === itemId)
    : mine.filter(m => m.reserve.itemName.toLowerCase() === raw.toLowerCase() || String(m.reserve.itemId) === raw);
  if (match.length === 0) throw new UserError("You don't have that reserved in an open raid.");
  if (match.length > 1) throw new UserError('You have that reserved for more than one raid. Pick it from the list.');

  const { lockout, reserve } = match[0]!;
  await ctx.reserves.removeReserve(lockout.id, 'soft', reserve.itemId, character);
  const note = await publish(ctx);
  const left = mine.filter(m => m.lockout.id === lockout.id).length - 1;
  return privateReply(`Removed ${reserve.itemName}. ${left} of ${lockout.softLimit} used for ${lockoutLabel(lockout)}.${note}`);
}

async function mine(userId: string, ctx: Context) {
  const character = await requireCharacter(userId, ctx);
  const lockouts = (await ctx.reserves.listLockouts()).filter(l => l.status !== 'closed').sort(byNight);
  if (lockouts.length === 0) return privateReply('No raids are taking reserves right now.');

  const sections: string[] = [];
  for (const l of lockouts) {
    const all = await ctx.reserves.listReserves(l.id);
    const own = all.filter(r => r.character === character);
    const lines = own.map(r => {
      if (r.type === 'hard') return `- ${r.itemName} (hard reserve)`;
      const rolling = all.filter(x => x.type === 'soft' && x.itemId === r.itemId).length;
      return `- ${r.itemName}${rolling > 1 ? ` (${rolling} rolling)` : ''}`;
    });
    const used = own.filter(r => r.type === 'soft').length;
    sections.push(`**${lockoutLabel(l)}**: ${l.status}, ${used} of ${l.softLimit} used\n${lines.join('\n') || '- Nothing yet'}`);
  }
  return privateReply(`Reserves for ${character}:\n\n${sections.join('\n\n')}\n\nEveryone's: <${reservesPage(ctx)}>`);
}

function help(officer: boolean, ctx: Context) {
  const raider = [
    '**Soft reserves**',
    'Link your character first with /goat-iam. Reserves go on that character.',
    '- /goat-sr add: reserve an item. Pick it from the list, or paste an item id or Wowhead link. ' +
      'If more than one raid night is open, pick one with the raid option.',
    '- /goat-sr remove: drop one of yours while the raid is still open.',
    '- /goat-sr mine: what you have reserved for the raids coming up.',
    '',
    'Each raid night has a limit per character, set when it opens. Several people can reserve the same item; ' +
      'they roll for it. Reserving does not improve the roll.',
    'A hard reserve means an officer has given the item to someone, so nobody else can reserve it. ' +
      'Once reserves are locked, they are final.',
    '',
    `Everyone's reserves: <${reservesPage(ctx)}>`,
  ];
  const officerTools = [
    '',
    '**Officer tools** (/goat-reserves)',
    '- open: start taking reserves for a raid night. The time is Eastern, like 2026-12-10 8pm.',
    '- lock, unlock: stop changes, or take them again.',
    '- close: the raid is done. Takes it off the site.',
    '- hard, unhard: give an item to one character outright, or undo it.',
    "- drop: remove someone's soft reserve.",
    '- export: soft reserves as CSV for the loot addon.',
  ];
  return privateReply([...raider, ...(officer ? officerTools : [])].join('\n'));
}

// ---------------------------------------------------------------- officer commands

async function open(cmd: CommandInput, ctx: Context) {
  const raid = cmd.string('raid');
  if (!raid || !(RAID_KEYS as readonly string[]).includes(raid)) throw new UserError('Pick a raid from the list.');
  const nightRaw = cmd.string('night') ?? '';
  const night = parseRaidNight(nightRaw);
  if (!night) throw new UserError(`Couldn't read "${nightRaw}" as a time. Use Eastern time, like 2026-12-10 8pm.`);
  const limit = cmd.integer('limit') ?? 1;
  const now = ctx.now().toISOString();
  const lockout: LockoutRecord = {
    id: `${raid}-${guildDay(night)}`, raid: raid as RaidKey, raidNight: night.toISOString(),
    status: 'open', softLimit: limit, createdAt: now, updatedAt: now,
  };
  if (!(await ctx.reserves.createLockout(lockout))) throw new UserError(`${raidName(raid)} already has reserves set up for that night.`);
  const note = await publish(ctx);
  return publicReply(
    `${raidName(raid)} is taking soft reserves for ${formatRaidNight(lockout.raidNight!)}. ` +
    `${plural(limit, 'reserve')} each. Use /goat-sr add.\n<${reservesPage(ctx)}>${note}`,
  );
}

async function setStatus(cmd: CommandInput, status: LockoutRecord['status'], ctx: Context) {
  const lockout = await pickLockout(cmd.string('raid'), ctx, { openOnly: false });
  if (lockout.status === status) return privateReply(`${lockoutLabel(lockout)} is already ${status}.`);
  await ctx.reserves.setLockoutStatus(lockout.id, status, ctx.now().toISOString());
  const note = await publish(ctx);
  if (status === 'locked') return publicReply(`Reserves for ${lockoutLabel(lockout)} are locked.${note}`);
  if (status === 'open') return publicReply(`Reserves for ${lockoutLabel(lockout)} are open again.${note}`);
  return privateReply(`Closed ${lockoutLabel(lockout)}. It's off the site.${note}`);
}

async function hard(cmd: CommandInput, officerId: string, ctx: Context) {
  const lockout = await pickLockout(cmd.string('raid'), ctx, { openOnly: false });
  const member = await rosterMember(cmd.string('character'), ctx);
  const item = await resolveItem(cmd.string('item'), lockout.raid, ctx);
  const current = await ctx.reserves.listReserves(lockout.id);
  const existing = current.find(r => r.type === 'hard' && r.itemId === item.id);
  if (existing) throw new UserError(`${item.name} is already hard reserved for ${existing.character}. Use /goat-reserves unhard first.`);

  const note = cmd.string('note')?.trim();
  await ctx.reserves.addReserve({
    lockoutId: lockout.id, type: 'hard', itemId: item.id, itemName: item.name, boss: item.boss,
    character: member.name, at: ctx.now().toISOString(), discordUserId: officerId, ...(note ? { note } : {}),
  });
  const published = await publish(ctx);
  const soft = current.filter(r => r.type === 'soft' && r.itemId === item.id).map(r => r.character);
  return privateReply(
    `Hard reserved ${item.name} for ${member.name}.` +
    (soft.length ? ` Still soft reserved by ${soft.join(', ')}; use /goat-reserves drop if they should pick again.` : '') + published,
  );
}

async function unhard(cmd: CommandInput, ctx: Context) {
  const lockout = await pickLockout(cmd.string('raid'), ctx, { openOnly: false });
  const target = matchReserve((await ctx.reserves.listReserves(lockout.id)).filter(r => r.type === 'hard'), cmd.string('item'));
  if (!target) throw new UserError('No hard reserve on that item.');
  await ctx.reserves.removeReserve(lockout.id, 'hard', target.itemId, target.character);
  const note = await publish(ctx);
  return privateReply(`Removed the hard reserve on ${target.itemName}.${note}`);
}

async function drop(cmd: CommandInput, ctx: Context) {
  const lockout = await pickLockout(cmd.string('raid'), ctx, { openOnly: false });
  const member = await rosterMember(cmd.string('character'), ctx);
  const theirs = (await ctx.reserves.listReserves(lockout.id)).filter(r => r.type === 'soft' && r.character === member.name);
  const target = matchReserve(theirs, cmd.string('item'));
  if (!target) throw new UserError(`${member.name} doesn't have that reserved.`);
  await ctx.reserves.removeReserve(lockout.id, 'soft', target.itemId, member.name);
  const note = await publish(ctx);
  return privateReply(`Dropped ${member.name}'s reserve on ${target.itemName}.${note}`);
}

async function exportCsv(cmd: CommandInput, ctx: Context) {
  const lockout = await pickLockout(cmd.string('raid'), ctx, { openOnly: false });
  const all = await ctx.reserves.listReserves(lockout.id);
  const softCount = all.filter(r => r.type === 'soft').length;
  if (softCount === 0) throw new UserError(`Nobody has soft reserved anything for ${lockoutLabel(lockout)}.`);
  const path = exportPath(lockout.id);
  await ctx.publisher.put(path, reservesCsv(all, await ctx.site.roster()), 'text/csv');
  return privateReply(`${plural(softCount, 'soft reserve')} for ${lockoutLabel(lockout)}: <${ctx.publisher.url(path)}>`);
}

// ---------------------------------------------------------------- helpers

/** Republish reserves.json. A failure doesn't undo the change; the next change publishes again. */
async function publish(ctx: Context): Promise<string> {
  try {
    await publishReserves(ctx.reserves, ctx.publisher, ctx.now());
    return '';
  } catch (err) {
    console.error('Publish failed', err);
    return "\nSaved, but the site didn't update. It will after the next change.";
  }
}

async function pickLockout(id: string | null, ctx: Context, { openOnly }: { openOnly: boolean }) {
  const all = await ctx.reserves.listLockouts();
  if (id) {
    const l = all.find(x => x.id === id);
    if (!l || l.status === 'closed') throw new UserError('That raid night is not taking reserves.');
    if (openOnly && l.status !== 'open') throw new UserError(`Reserves for ${lockoutLabel(l)} are locked.`);
    return l;
  }
  const open = all.filter(l => l.status === 'open');
  if (open.length === 1) return open[0]!;
  if (open.length === 0) {
    const locked = all.filter(l => l.status === 'locked');
    throw new UserError(locked.length ? `Reserves for ${locked.map(lockoutLabel).join(' and ')} are locked.` : 'No raids are taking reserves right now.');
  }
  throw new UserError('More than one raid is open. Pick one with the raid option.');
}

interface ResolvedItem extends SiteItem {
  boss: string | null;
}

const hasLoot = (raid: SiteRaid | null) => raid?.bosses.some(b => b.loot.length > 0) ?? false;

/** An item from an autocomplete value (an id), a typed id, a Wowhead link, or an exact name. */
async function resolveItem(input: string | null, raidKey: RaidKey, ctx: Context): Promise<ResolvedItem> {
  const raw = (input ?? '').trim();
  if (!raw) throw new UserError('Pick an item.');
  const raid = await ctx.site.raid(raidKey);

  let id: number | null = /^\d+$/.test(raw) ? Number(raw) : Number(raw.match(/item=(\d+)/)?.[1] ?? NaN) || null;
  if (id == null) {
    const lower = raw.toLowerCase();
    const lootIds = new Set(raid?.bosses.flatMap(b => b.loot) ?? []);
    const named = Object.values(await ctx.site.items()).filter(i => i.name.toLowerCase() === lower);
    id = (named.find(i => lootIds.has(i.id)) ?? named[0])?.id ?? null;
  }
  if (id == null) throw new UserError(`Couldn't find "${raw}". Pick it from the list, or paste its Wowhead link.`);

  const found = id;
  const boss = raid?.bosses.find(b => b.loot.includes(found))?.name ?? null;
  if (hasLoot(raid) && !boss) throw new UserError(`That doesn't drop in ${raidName(raidKey)}.`);
  const item = await ctx.site.lookupItem(found);
  if (!item) throw new UserError(`Couldn't find item ${found}. Check the id, or try again if Wowhead is slow.`);
  return { ...item, boss };
}

function matchReserve(list: ReserveRecord[], input: string | null) {
  const q = (input ?? '').trim().toLowerCase();
  return list.find(r => String(r.itemId) === q || r.itemName.toLowerCase() === q) ?? null;
}

// ---------------------------------------------------------------- autocomplete

async function lockoutChoices(query: string, ctx: Context, statuses: LockoutRecord['status'][]): Promise<Choice[]> {
  return (await ctx.reserves.listLockouts())
    .filter(l => statuses.includes(l.status))
    .sort(byNight)
    .map(l => ({ name: `${lockoutLabel(l)} (${l.status})`, value: l.id }))
    .filter(c => c.name.toLowerCase().includes(query));
}

const QUALITY_RANK: Record<string, number> = { LEGENDARY: 0, EPIC: 1, RARE: 2, UNCOMMON: 3, COMMON: 4, POOR: 5 };

async function itemChoices(query: string, lockoutId: string | null, ctx: Context): Promise<Choice[]> {
  const open = (await ctx.reserves.listLockouts()).filter(l => l.status !== 'closed');
  const lockout = (lockoutId ? open.find(l => l.id === lockoutId) : null) ?? (open.length === 1 ? open[0] : null);
  const raid = lockout ? await ctx.site.raid(lockout.raid) : null;
  const items = await ctx.site.items();

  const out: Choice[] = [];
  const typedId = query.match(/^\d+$/)?.[0] ?? query.match(/item=(\d+)/)?.[1];
  if (typedId) out.push({ name: items[typedId]?.name ?? `Item ${typedId}`, value: typedId });

  if (raid && hasLoot(raid)) {
    // Loot table known: offer only what drops here, labeled with the boss.
    for (const b of raid.bosses) {
      for (const id of b.loot) {
        const name = items[id]?.name ?? `Item ${id}`;
        if (name.toLowerCase().includes(query)) out.push({ name: `${name} (${b.name})`, value: String(id) });
      }
    }
  } else if (query.length >= 2) {
    // No loot table yet: search every item the site knows, best quality first.
    const found = Object.values(items)
      .filter(i => i.name.toLowerCase().includes(query))
      .sort((a, b) => (QUALITY_RANK[a.quality ?? ''] ?? 9) - (QUALITY_RANK[b.quality ?? ''] ?? 9) || a.name.localeCompare(b.name));
    for (const i of found) out.push({ name: `${i.name}${i.ilvl ? ` (${i.ilvl})` : ''}`, value: String(i.id) });
  }
  return out;
}

async function myReserveChoices(query: string, userId: string, ctx: Context): Promise<Choice[]> {
  const character = await ctx.identity.getLinkedCharacter(userId);
  if (!character) return [];
  const out: Choice[] = [];
  for (const l of (await ctx.reserves.listLockouts()).filter(x => x.status === 'open')) {
    for (const r of await ctx.reserves.listReserves(l.id)) {
      if (r.type === 'soft' && r.character === character && r.itemName.toLowerCase().includes(query)) {
        out.push({ name: `${r.itemName} (${lockoutLabel(l)})`, value: `${l.id}|${r.itemId}` });
      }
    }
  }
  return out;
}

async function reserveChoices(query: string, lockoutId: string | null, keep: (r: ReserveRecord) => boolean, ctx: Context): Promise<Choice[]> {
  if (!lockoutId) return [];
  return (await ctx.reserves.listReserves(lockoutId))
    .filter(r => keep(r) && r.itemName.toLowerCase().includes(query))
    .map(r => ({ name: r.type === 'hard' ? `${r.itemName} (${r.character})` : r.itemName, value: String(r.itemId) }));
}
