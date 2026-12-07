// Everything a command handler can use. Built once per Lambda container in handler.ts, and from
// in-memory parts in tests. A new feature with its own storage adds its store here.
import type { SiteData } from './core/site.ts';
import type { Publisher } from './core/publisher.ts';
import type { IdentityStore } from './features/identity/store.ts';
import type { ReservesStore } from './features/reserves/store.ts';

export interface Context {
  site: SiteData;
  publisher: Publisher;
  identity: IdentityStore;
  reserves: ReservesStore;
  officerRoleId: string | null;
  memberRoleIds: string[]; // roles allowed to link a character; empty means everyone
  siteUrl: string; // https://goatguild.gg
  now: () => Date;
}
