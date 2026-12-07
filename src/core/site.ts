// Guild data from goatguild.gg's public files, plus Wowhead for items the site doesn't know yet.
// Cached in memory for a few minutes; Lambda keeps the cache warm between interactions.
import type { RaidKey, SiteItem, SiteItems, SiteMember, SiteRaid, SiteRaids, SiteRoster } from './siteContract.ts';

export interface SiteData {
  roster(): Promise<SiteMember[]>;
  items(): Promise<Record<string, SiteItem>>;
  raid(key: RaidKey): Promise<SiteRaid | null>;
  /** Item details by id: the site's catalog first, then Wowhead. Null when neither knows it. */
  lookupItem(id: number): Promise<SiteItem | null>;
}

const TTL_MS = 5 * 60 * 1000;
const QUALITY_BY_NUMBER = ['POOR', 'COMMON', 'UNCOMMON', 'RARE', 'EPIC', 'LEGENDARY', 'ARTIFACT'];

export class HttpSiteData implements SiteData {
  private cache = new Map<string, { at: number; value: unknown }>();
  private wowhead = new Map<number, SiteItem | null>();

  private baseUrl: string;
  private fetchImpl: typeof fetch;
  constructor(baseUrl: string, fetchImpl: typeof fetch = fetch) {
    this.baseUrl = baseUrl;
    this.fetchImpl = fetchImpl;
  }

  private async getJson<T extends { schemaVersion: number }>(path: string): Promise<T> {
    const hit = this.cache.get(path);
    if (hit && Date.now() - hit.at < TTL_MS) return hit.value as T;
    try {
      const res = await this.fetchImpl(`${this.baseUrl}${path}`, { signal: AbortSignal.timeout(1500) });
      if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
      const value = (await res.json()) as T;
      if (value.schemaVersion !== 1) throw new Error(`${path}: unknown schemaVersion ${value.schemaVersion}`);
      this.cache.set(path, { at: Date.now(), value });
      return value;
    } catch (err) {
      // A stale copy beats failing the interaction.
      if (hit) return hit.value as T;
      throw err;
    }
  }

  async roster() {
    return (await this.getJson<SiteRoster>('/data/roster.json')).members;
  }
  async items() {
    return (await this.getJson<SiteItems>('/data/items.json')).items;
  }
  async raid(key: RaidKey) {
    return (await this.getJson<SiteRaids>('/data/raids.json')).raids.find(r => r.key === key) ?? null;
  }

  async lookupItem(id: number) {
    const known = (await this.items())[id];
    if (known) return known;
    if (this.wowhead.has(id)) return this.wowhead.get(id) ?? null;
    // Works for Forever-only items too. The ?dataEnv=forever form does not.
    try {
      const res = await this.fetchImpl(`https://nether.wowhead.com/forever/tooltip/item/${id}`, { signal: AbortSignal.timeout(1500) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const t = (await res.json()) as { name?: string; quality?: number; icon?: string; tooltip?: string; error?: string };
      if (!t.name || t.error) {
        this.wowhead.set(id, null);
        return null;
      }
      const ilvl = t.tooltip?.match(/Item Level <!--ilvl-->(\d+)/)?.[1];
      const item: SiteItem = {
        id,
        name: t.name,
        quality: QUALITY_BY_NUMBER[t.quality ?? -1] ?? null,
        ilvl: ilvl ? Number(ilvl) : null,
        icon: t.icon ?? null,
      };
      this.wowhead.set(id, item);
      return item;
    } catch {
      return null; // not cached: Wowhead may just be slow
    }
  }
}

/** Fixed data for tests. */
export class StaticSiteData implements SiteData {
  private data: { members: SiteMember[]; items: SiteItem[]; raids: SiteRaid[] };
  constructor(data: StaticSiteData['data']) {
    this.data = data;
  }
  async roster() {
    return this.data.members;
  }
  async items() {
    return Object.fromEntries(this.data.items.map(i => [String(i.id), i]));
  }
  async raid(key: RaidKey) {
    return this.data.raids.find(r => r.key === key) ?? null;
  }
  async lookupItem(id: number) {
    return this.data.items.find(i => i.id === id) ?? null;
  }
}
