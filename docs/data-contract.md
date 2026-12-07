# Data contract: goatguild.gg and GoatBot

The site and GoatBot (the Discord bot, a separate project) share data through public JSON files. Each
side publishes files the other reads; neither writes to the other's storage.

This file is kept identical in both repos. `src/...` paths below are in goatguild.gg; GoatBot's side is
`src/core/siteContract.ts` and `src/features/reserves/` in the goatbot repo.

Every file carries a `schemaVersion`. Adding a field is fine without a bump. Removing or renaming a field,
or changing what one means, bumps the version, and readers should refuse a version they don't know.

## Site → bot

Built by Astro from `src/data/publicData.ts`, refreshed on every deploy (at least hourly). Served with
`Cache-Control: max-age=3600`.

### `https://goatguild.gg/data/roster.json`

```ts
{
  schemaVersion: 1,
  updatedAt: string | null,   // ISO, last Blizzard sync
  maxLevel: number,
  members: {
    name: string,             // "Chieph Beef": the key GoatBot links Discord users to
    slug: string,             // "chieph-beef"; page at /wow-forever/<slug>
    level: number | null,
    classId: number | null,   // Blizzard playable class id
    class: string | null,     // "druid"
    rank: number | null,      // guild rank, 0 is guild master
    faction: "ALLIANCE" | "HORDE" | null,
    atMax: boolean,
  }[]                         // sorted by name
}
```

### `https://goatguild.gg/data/items.json`

Every item the site knows a name for: worn by a goat, on a BiS list, or in a raid loot table.

```ts
{
  schemaVersion: 1,
  updatedAt: string | null,
  items: Record<string, {     // keyed by item id
    id: number,
    name: string,
    quality: string | null,   // POOR, COMMON, UNCOMMON, RARE, EPIC, LEGENDARY
    ilvl: number | null,
    icon: string | null,      // https://wow.zamimg.com/images/wow/icons/medium/<icon>.jpg
  }>
}
```

### `https://goatguild.gg/data/raids.json`

```ts
{
  schemaVersion: 1,
  raids: {
    key: "barrow-deeps" | "hyjal-summit" | "onyxias-lair",
    name: string,
    size: number,
    totalBosses: number,
    bosses: {
      name: string,
      killed: boolean,        // a goat has killed it
      loot: number[],         // item ids, details in items.json; empty until known
    }[]
  }[]
}
```

Loot tables are kept by hand in `src/data/raidLoot.ts`. Until a raid has them, the bot has to accept any
item id and use the name it's given.

## Bot → site

### Reserves

The reserves page (`/raid-team/reserves`) fetches `RESERVES_URL` from `src/data/reserves.ts` in the
browser on load, then every 30 seconds while the tab is visible and whenever it becomes visible again.
`RESERVES_URL` is GoatBot's file: the `ReservesUrl` output of the GoatBot stack,
`https://d2vuiljg5wm938.cloudfront.net/reserves.json`. GoatBot serves it from its own S3 bucket through
CloudFront, with CORS allowing `https://goatguild.gg` and `https://www.goatguild.gg` and
`Cache-Control: max-age=30`. It rewrites the whole file after every change; closed lockouts drop out of
it. `/data/reserves.json`, built from the hand-kept `manualReserves`, is the fallback if the bot is down.

The TypeScript types in `src/data/reserves.ts` are the source of truth:

```ts
{
  schemaVersion: 1,
  updatedAt: string,          // ISO, last change
  source: "manual" | "goatbot",
  sample?: true,              // made-up data; the page labels it
  lockouts: {
    id: string,               // stable per raid night, e.g. "hyjal-summit-2026-12-10"
    raid: "barrow-deeps" | "hyjal-summit" | "onyxias-lair",
    raidNight: string | null, // ISO start time
    status: "open" | "locked" | "closed",   // the page hides closed lockouts
    softLimit: number,        // soft reserves per character
    reserves: {
      type: "soft" | "hard",
      itemId: number,
      itemName: string,       // shown when items.json doesn't know the item
      boss: string | null,
      character: string,      // a roster.json name
      at: string,             // ISO, when it was made
      note?: string,          // hard reserves: why
    }[]
  }[]
}
```

`/data/reserves-sample.json` has made-up data in this shape. Open `/raid-team/reserves?sample` to see it
rendered.

### Loot addon exports

`/goat-reserves export` writes `reserves/exports/<lockout id>.csv` in the same bucket: soft reserves in
softres.it's column layout (`Item,ItemId,From,Name,Class,Spec,Note,Plus,Date`). The site doesn't read it.

Names, notes, and item names from the bot are user input. The page renders them as text, never HTML.
