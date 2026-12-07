# GoatBot

Goat Guild's Discord bot. It does more than one thing, or will: each thing is a feature in
`src/features/`. The first is loot reserves for WoW: Forever raids, which goatguild.gg displays.
Companion to the site repo at `~/code/goatguild.gg` (GitHub: ZAlfonse/goatguild.gg). This repo:
ZAlfonse/goatbot (public, so nothing secret goes in it).

## How it fits together

- **Discord writes, the site reads.** Slash commands are how guild members change bot data. Site pages
  fetch the JSON the bot publishes, in the browser, so changes show up within about 30 seconds without a
  site rebuild. Reserves work this way today.
- **Neither side writes to the other's storage.** The site's deploy runs `aws s3 sync --delete` on its own
  bucket, so anything the bot put there would be wiped. The bot has its own bucket and CloudFront.
- **The bot reads guild data from the site**: `https://goatguild.gg/data/roster.json`, `items.json`,
  `raids.json`. The site owns Blizzard and Wowhead syncing and the raid loot tables
  (`src/data/raidLoot.ts` there). The bot owns what people tell it in Discord: character links, reserves.
- **The contract** is `docs/data-contract.md` (kept identical in both repos). A breaking change bumps
  `schemaVersion` and ships on both sides together. `src/features/reserves/contract.ts` must match the
  site's `src/data/reserves.ts`; `src/core/siteContract.ts` mirrors the site's `/data/*.json`.

## Code

Read `docs/architecture.md` before adding a feature: layout, the feature checklist, DynamoDB key
prefixes, and where things go when a feature needs more than a quick reply (deferred replies, schedules,
posting unprompted).

- `src/handler.ts`: Lambda entry behind a Function URL. Verifies Discord's signature, then
  `core/router.ts` sends the interaction to the feature that owns the command. Discord wants an answer
  within 3 seconds; keep handlers to a few store calls and one publish.
- `src/core/`: shared plumbing. Nothing in it knows about a specific feature.
- `src/features/identity/`: `/goat-iam` and `/goat-officer link`. Other features get the caller's character with
  `requireCharacter` rather than reading the store.
- `src/features/reserves/`: `/goat-sr` and `/goat-reserves`, `reserves.json`, CSV exports.
- `src/features/help/`: `/goat help`, built from every other feature's command definitions.
- `template.yaml`: AWS SAM stack (Lambda, DynamoDB, S3, CloudFront). `.github/workflows/deploy.yml`
  deploys it on every push to main, like the site, and re-registers the slash commands.

TypeScript runs three ways: esbuild for the Lambda bundle, vitest for tests, and Node's type stripping
for `scripts/`. Keep to erasable syntax (no parameter properties, enums, or namespaces); `tsc` enforces it.

Check work with `npm run typecheck && npm test && npm run build`. A push to main deploys to production.

## Facts that matter

- Raid nights are entered and shown in US Eastern time (`src/core/time.ts`). Lockout ids are
  `<raid>-<YYYY-MM-DD>`, the Eastern calendar day.
- Raid keys: `barrow-deeps` (10-man, 8 bosses), `hyjal-summit` (20-man, 13 bosses), `onyxias-lair`
  (40-man, 1 boss). The raids open 2026-12-09, 3:00 pm PST.
- Character names must match the site roster exactly ("Chieph Beef"); the site colors and links by name.
- Discord user ids never go into public files.
- Replies never ping anyone (`allowed_mentions: { parse: [] }`).
- The CSV export uses softres.it's column layout so loot addons can import it. That import into Gargul
  hasn't been tested yet; check it before the first raid that depends on it.

## Voice and copy

Every reply the bot sends, command and option descriptions, and announcements follow this. It's the
same voice as goatguild.gg.

**Voice: dry, understated humor.** Mostly plain and factual, like a guild that's been around long enough not
to oversell itself. The occasional deadpan line is welcome; one per message at most, never forced.

**Goat and herd puns are part of the identity. Keep them.** "The herd", "goats leveling", "the climb",
"hooves optional" are on-brand. Use them the same deadpan way, not with a wink and an exclamation mark.

**Don't:**
- **Hype or exclamation marks.** No "GG everyone!", "Ding!", "AOTC!", "Come join us!", no all-caps
  shouting. Big news gets stated plainly; the fact is the excitement. Exclamation marks: effectively never.
- **Emoji.** None in replies, announcements, or command descriptions.
- **Wordy or try-hard lines.** No marketing taglines, no atmospheric fluff. If a sentence works without an
  adjective, drop the adjective. Prefer short sentences.

**Examples:**

| Instead of | Write |
|---|---|
| ✅ Success! You reserved Felstriker! | Reserved Felstriker for Hyjal Summit, Thu, Dec 10. 1 of 2 used. |
| ❌ Oops! You've hit your limit! | You've used 2 of 2. Drop one first with /goat-sr remove. |
| 🔒 RESERVES ARE NOW LOCKED! | Reserves for Hyjal Summit, Thu, Dec 10 are locked. |
| Uh oh, something broke 😬 | Something went wrong on our end. Try again in a minute. |

Facts stay exact: names, items, counts, and times come from the data, never invented for a joke.

## Working on goatguild.gg from here

The site's daily curator and hourly data sync push to its main branch. `git pull --rebase` there before
changing anything, and a push to its main deploys straight to production (there is no preview).
