// reserves.json, read by goatguild.gg's /raid-team/reserves page. See docs/data-contract.md.
// Must match src/data/reserves.ts in the goatguild.gg repo. Bump the version on both sides together.
import type { RaidKey } from '../../core/siteContract.ts';

export const RESERVES_SCHEMA_VERSION = 1;

export interface Reserve {
  type: 'soft' | 'hard';
  itemId: number;
  itemName: string;
  boss: string | null;
  character: string; // roster name
  at: string; // ISO
  note?: string;
}

export type LockoutStatus = 'open' | 'locked' | 'closed';

export interface Lockout {
  id: string; // "<raid>-<YYYY-MM-DD>", the raid night in Eastern time
  raid: RaidKey;
  raidNight: string | null; // ISO
  status: LockoutStatus;
  softLimit: number;
  reserves: Reserve[];
}

export interface ReservesFile {
  schemaVersion: typeof RESERVES_SCHEMA_VERSION;
  updatedAt: string;
  source: 'manual' | 'goatbot';
  sample?: true;
  lockouts: Lockout[];
}
