// The reserves feature's public files: reserves.json for the site, a CSV per lockout for the loot addon.
import { RESERVES_SCHEMA_VERSION, type ReservesFile } from './contract.ts';
import type { ReserveRecord, ReservesStore } from './store.ts';
import type { Publisher } from '../../core/publisher.ts';
import type { SiteMember } from '../../core/siteContract.ts';

// reserves.json stays at the bucket root: it's the URL goatguild.gg reads. Everything else this feature
// publishes goes under reserves/.
export const RESERVES_PATH = 'reserves.json';
export const exportPath = (lockoutId: string) => `reserves/exports/${lockoutId}.csv`;

/** Every lockout that isn't closed, with its reserves, earliest raid night first. */
export async function buildReservesFile(store: ReservesStore, now: Date): Promise<ReservesFile> {
  const lockouts = (await store.listLockouts())
    .filter(l => l.status !== 'closed')
    .sort((a, b) => (a.raidNight ?? '9').localeCompare(b.raidNight ?? '9'));
  return {
    schemaVersion: RESERVES_SCHEMA_VERSION,
    updatedAt: now.toISOString(),
    source: 'goatbot',
    lockouts: await Promise.all(lockouts.map(async l => ({
      id: l.id,
      raid: l.raid,
      raidNight: l.raidNight,
      status: l.status,
      softLimit: l.softLimit,
      reserves: (await store.listReserves(l.id))
        .sort((a, b) => a.at.localeCompare(b.at))
        .map(({ lockoutId: _l, discordUserId: _d, ...r }) => r),
    }))),
  };
}

export async function publishReserves(store: ReservesStore, publisher: Publisher, now: Date) {
  await publisher.put(RESERVES_PATH, JSON.stringify(await buildReservesFile(store, now)), 'application/json');
}

const csvCell = (v: string | number) => {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Soft reserves as CSV in softres.it's column layout (Item, ItemId, From, Name, Class, Spec, Note, Plus,
 * Date), which loot addons import. Check the import in Gargul before relying on it for a raid.
 */
export function reservesCsv(reserves: ReserveRecord[], roster: SiteMember[]) {
  const cls = new Map(roster.map(m => [m.name, m.class ?? '']));
  const rows = reserves
    .filter(r => r.type === 'soft')
    .sort((a, b) => a.at.localeCompare(b.at))
    .map(r => [
      r.itemName, r.itemId, r.boss ?? '', r.character, capitalize(cls.get(r.character) ?? ''), '', r.note ?? '', 0,
      r.at.replace('T', ' ').slice(0, 19),
    ].map(csvCell).join(','));
  return ['Item,ItemId,From,Name,Class,Spec,Note,Plus,Date', ...rows].join('\n') + '\n';
}
