// What goatguild.gg publishes at https://goatguild.gg/data/*.json. See docs/data-contract.md.
// The site owns these shapes; a breaking change there bumps schemaVersion.

export const RAID_KEYS = ['barrow-deeps', 'hyjal-summit', 'onyxias-lair'] as const;
export type RaidKey = (typeof RAID_KEYS)[number];

const RAID_NAMES: Record<RaidKey, string> = {
  'barrow-deeps': 'Barrow Deeps',
  'hyjal-summit': 'Hyjal Summit',
  'onyxias-lair': "Onyxia's Lair",
};
export const raidName = (key: string) => RAID_NAMES[key as RaidKey] ?? key;

export interface SiteMember {
  name: string;
  slug: string;
  level: number | null;
  classId: number | null;
  class: string | null;
  rank: number | null;
  faction: 'ALLIANCE' | 'HORDE' | null;
  atMax: boolean;
}
export interface SiteRoster {
  schemaVersion: 1;
  updatedAt: string | null;
  maxLevel: number;
  members: SiteMember[];
}

export interface SiteItem {
  id: number;
  name: string;
  quality: string | null;
  ilvl: number | null;
  icon: string | null;
}
export interface SiteItems {
  schemaVersion: 1;
  updatedAt: string | null;
  items: Record<string, SiteItem>;
}

export interface SiteRaid {
  key: RaidKey;
  name: string;
  size: number;
  totalBosses: number;
  bosses: { name: string; killed: boolean; loot: number[] }[];
}
export interface SiteRaids {
  schemaVersion: 1;
  raids: SiteRaid[];
}
