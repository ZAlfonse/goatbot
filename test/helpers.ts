import { MemoryPublisher } from '../src/core/publisher.ts';
import { StaticSiteData } from '../src/core/site.ts';
import { InteractionType, OptionType, MANAGE_EVENTS, type Interaction, type InteractionResponse } from '../src/core/discord.ts';
import type { SiteItem, SiteMember, SiteRaid } from '../src/core/siteContract.ts';
import { MemoryIdentityStore } from '../src/features/identity/store.ts';
import { MemoryReservesStore } from '../src/features/reserves/store.ts';
import { route } from '../src/handler.ts';
import type { Context } from '../src/context.ts';

export const members: SiteMember[] = [
  { name: 'Chieph Beef', slug: 'chieph-beef', level: 60, classId: 11, class: 'druid', rank: 0, faction: 'HORDE', atMax: true },
  { name: 'Zet Blade', slug: 'zet-blade', level: 60, classId: 1, class: 'warrior', rank: 1, faction: 'HORDE', atMax: true },
  { name: 'Evil Zebra', slug: 'evil-zebra', level: 60, classId: 4, class: 'rogue', rank: 2, faction: 'HORDE', atMax: true },
  { name: 'Anz Zu', slug: 'anz-zu', level: 13, classId: 5, class: 'priest', rank: 4, faction: 'HORDE', atMax: false },
];

export const items: SiteItem[] = [
  { id: 12590, name: 'Felstriker', quality: 'EPIC', ilvl: 63, icon: 'inv_weapon_shortblade_25' },
  { id: 12592, name: 'Blackblade of Shahram', quality: 'EPIC', ilvl: 63, icon: 'inv_sword_18' },
  { id: 11684, name: 'Ironfoe', quality: 'EPIC', ilvl: 60, icon: 'inv_hammer_04' },
];

export function makeDeps(opts: { raids?: SiteRaid[]; officerRoleId?: string | null; memberRoleIds?: string[] } = {}) {
  const identity = new MemoryIdentityStore();
  const reserves = new MemoryReservesStore();
  const publisher = new MemoryPublisher();
  let clock = new Date('2026-12-08T12:00:00Z');
  const deps: Context = {
    identity,
    reserves,
    publisher,
    site: new StaticSiteData({
      members,
      items,
      raids: opts.raids ?? [
        { key: 'hyjal-summit', name: 'Hyjal Summit', size: 20, totalBosses: 13, bosses: [] },
        { key: 'onyxias-lair', name: "Onyxia's Lair", size: 40, totalBosses: 1, bosses: [] },
        { key: 'barrow-deeps', name: 'Barrow Deeps', size: 10, totalBosses: 8, bosses: [] },
      ],
    }),
    officerRoleId: opts.officerRoleId ?? null,
    memberRoleIds: opts.memberRoleIds ?? [],
    siteUrl: 'https://goatguild.gg',
    now: () => {
      clock = new Date(clock.getTime() + 60_000);
      return clock;
    },
  };
  return { deps, identity, reserves, publisher };
}

type Opt = string | number;
export function command(
  name: string,
  sub: string,
  options: Record<string, Opt> = {},
  who: { id?: string; roles?: string[]; officer?: boolean } = {},
  focused?: string,
): Interaction {
  const opts = Object.entries(options).map(([k, v]) => ({
    name: k,
    type: typeof v === 'number' ? OptionType.Integer : OptionType.String,
    value: v,
    ...(k === focused ? { focused: true } : {}),
  }));
  return {
    type: focused ? InteractionType.Autocomplete : InteractionType.ApplicationCommand,
    guild_id: 'g1',
    member: {
      user: { id: who.id ?? 'u1', username: 'someone' },
      roles: who.roles ?? [],
      permissions: who.officer ? String(MANAGE_EVENTS) : '0',
    },
    data: { name, options: sub ? [{ name: sub, type: OptionType.Subcommand, options: opts }] : opts },
  };
}

export const content = (r: InteractionResponse) => (r.type === 4 ? r.data.content : '');
export const isPrivate = (r: InteractionResponse) => r.type === 4 && r.data.flags === 64;
export const choiceList = (r: InteractionResponse) => (r.type === 8 ? r.data.choices : []);

/** Run an interaction through the real router, like Discord would. */
export const run = (i: Interaction, ctx: Context) => route(i, ctx);
