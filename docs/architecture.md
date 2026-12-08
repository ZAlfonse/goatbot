# Architecture

GoatBot is one Lambda that answers every Discord interaction, one DynamoDB table, and one public S3
bucket behind CloudFront. Features plug into that; they don't get their own infrastructure unless they
need something the shared pieces can't do.

```
Discord ──POST──> Function URL ──> handler.ts ──> verify signature ──> router ──> feature
                                                                                    │
                       goatguild.gg/data/*.json <── core/site.ts (read, cached) ────┤
                                     DynamoDB table <── feature store ──────────────┤
                 S3 + CloudFront (public files) <── core/publisher.ts ──────────────┘
                                                          │
                              goatguild.gg pages fetch ───┘
```

## Layout

```
src/
  handler.ts          Lambda entry; builds the Context once per container
  context.ts          what handlers get: site data, publisher, each feature's store, config
  core/               shared by every feature; knows nothing about any one feature
    discord.ts        interaction types, reply helpers, option parsing
    verify.ts         Ed25519 request signatures
    router.ts         sends each command to the feature that owns it
    feature.ts        the Feature interface, UserError
    permissions.ts    who counts as an officer
    site.ts           goatguild.gg's public data, Wowhead fallback for items
    siteContract.ts   shapes of goatguild.gg's /data/*.json, raid keys and names
    publisher.ts      public files (S3)
    table.ts          the shared DynamoDB table
    time.ts           Eastern-time parsing and formatting
  features/
    index.ts          the list of features
    identity/         /goat-iam, /goat-officer link: Discord account <-> character. Other features use its helpers.
    reserves/         /goat-sr, /goat-reserves: loot reserves, reserves.json, CSV exports
    help/             /goat help: lists every other feature's commands from their definitions
```

## Adding a feature

1. Make `src/features/<name>/index.ts` exporting a `Feature`: its command definitions, a `command`
   handler, and `autocomplete` if any option autocompletes. Add it to `described` in
   `src/features/index.ts`.
2. If it stores anything, add `src/features/<name>/store.ts` with an interface, a memory version for
   tests, and a DynamoDB version. Claim its key prefixes in the table below. Add the store to `Context`.
3. If it publishes files, put them under `<name>/` in the bucket and document any the site reads in
   `docs/data-contract.md` (both repos).
4. Need to know who's asking? `requireCharacter` from `features/identity`. Officer-only?
   `isOfficer` from `core/permissions.ts`, plus `default_member_permissions: OFFICER_PERMISSIONS` on
   the command so Discord hides it from everyone else.
5. Tests go through `run()` in `test/helpers.ts`, the same router Discord hits.
6. New commands register on the next deploy, and `/goat help` lists them from their definitions, so
   write command and subcommand descriptions a raider would understand on their own.

## Conventions

**Commands.** Every top-level command starts with `goat-`, so typing `/goat` in Discord lists all of
GoatBot's commands and none collide with another bot's. `/goat` itself is only `/goat help`. Each stays top-level rather than nesting under one
`/goatbot` command: Discord can only hide whole top-level commands from non-officers, and it allows just
two levels below a command (group, subcommand). One command per feature for raiders, one for its officer
tools (`/goat-sr` + `/goat-reserves`). Cross-feature officer tools go under `/goat-officer`. Discord allows
100 guild commands, so there's room, but fewer top-level names are easier to remember.

**DynamoDB keys.** One table, generic `PK`/`SK` string keys. Each feature owns its prefixes:

| Prefix | Owner | Rows |
|---|---|---|
| `USER#<discordId>` | identity | `LINK`: the user's character |
| `CHAR#<character>` | identity | `LINK`: the character's Discord user |
| `LOCKOUT#<id>` | reserves | `META`: the lockout; `RES#<type>#<itemId>#<character>`: one reserve |

Add a global secondary index to the template when a feature needs a query the keys can't answer;
the table name and keys stay as they are.

**Public files.** Feature files go under `<feature>/` in the bucket. `reserves.json` sits at the root
because goatguild.gg already reads that URL. Every JSON file the site reads has a `schemaVersion`.

**Replies.** Private (`privateReply`) unless the whole channel needs to know (`publicReply`: raid opened,
reserves locked). Never ping anyone. Copy follows the voice in CLAUDE.md.

**Discord user ids** stay in DynamoDB. They never go into public files.

**Cost.** GoatBot stays under $100 a month (README > Cost limits). A new resource that bills per request
or per hour gets an alarm on the kill switch topic, or the kill switch learns to turn it off. Stack tags
reach it automatically, so the budget counts it. A scheduled job or a second function needs its own
reserved concurrency.

## When a feature outgrows this

These aren't built yet. This is where each would go.

- **Work that takes longer than 3 seconds** (calling Blizzard, posting several messages). Reply with a
  deferred response (type 5), invoke the same Lambda asynchronously (`InvocationType: Event`) with the
  interaction token, and finish by editing the original reply through
  `PATCH /webhooks/<app id>/<token>/messages/@original`. The token is good for 15 minutes.
- **Scheduled jobs** (raid reminders, a weekly summary). An EventBridge schedule on a second function in
  `template.yaml`, sharing the `core/` code. Put the schedule in the template, not in GitHub Actions, so
  it runs with the bot's permissions.
- **Posting without being asked** (announcements, level-up posts). Needs the bot token at runtime:
  store it in SSM Parameter Store as a SecureString and read it on cold start. Never in an environment
  variable or the template. The bot also needs inviting with the `bot` scope and Send Messages, not just
  `applications.commands`.
- **Reacting to messages or members joining** needs a Gateway connection (a long-running process), which
  Lambda can't hold. That's the point to add a small container (ECS/Fargate) next to the Lambda. Avoid
  it unless a feature really needs it.
- **A nicer URL** for the public files (`bot.goatguild.gg`): an ACM certificate in us-east-1 and an alias
  on the distribution. The site's `RESERVES_URL` changes with it.
