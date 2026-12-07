# GoatBot

Goat Guild's Discord bot. For now it does loot reserves: raiders soft reserve with slash commands, and
goatguild.gg shows who reserved what at `/raid-team/reserves`. More features to come; see
[docs/architecture.md](docs/architecture.md).

## Commands

**Everyone**, replies only visible to you:

| Command | What it does |
|---|---|
| `/goat help` | Everything GoatBot can do. Officers also see the officer commands. |
| `/goat-iam <character>` | Link your Discord account to your character. Once per person; every feature uses it. |
| `/goat-sr add <item> [raid]` | Soft reserve an item. `raid` only matters when more than one night is open. |
| `/goat-sr remove <item>` | Drop a reserve. |
| `/goat-sr mine` | Your reserves for the raids coming up. |

**Officers** (`/goat-officer`, `/goat-reserves`). Discord shows these to members with Manage Events; set
`OFFICER_ROLE_ID` to limit them to a role.

**Linking** (`/goat-iam`) is limited to the roles in `MEMBER_ROLE_IDS` (comma-separated role ids: new-goat,
pug and every rank above them). Officers can always link. Left empty, anyone in the server can link.

| Command | What it does |
|---|---|
| `/goat-reserves open <raid> <night> <limit>` | Start taking reserves. `night` is Eastern time: `2026-12-10 8pm`. Announced in the channel. |
| `/goat-reserves lock` / `unlock` | Freeze or reopen reserves. Announced in the channel. |
| `/goat-reserves close` | Raid's done; takes it off the site. |
| `/goat-reserves hard <item> <character> <raid> [note]` | Hard reserve. Nobody else can soft reserve it. |
| `/goat-reserves unhard`, `/goat-reserves drop` | Remove a hard reserve, or someone's soft reserve. |
| `/goat-reserves export <raid>` | Soft reserves as CSV for the loot addon. |
| `/goat-officer link <user> <character>` | Fix a character link. Replaces whatever was there. |

Items autocomplete from the raid's loot table on goatguild.gg once it has one. Until then, any item the
site knows, a typed item id, or a Wowhead link works.

## Setup

One-time steps, in order.

1. **Discord application.** At https://discord.com/developers/applications create an application named
   GoatBot. Note the **Application ID** and **Public Key** (General Information), and reset and copy the
   **Bot Token** (Bot page). Invite it to the guild server with
   `https://discord.com/oauth2/authorize?client_id=<APP_ID>&scope=applications.commands`
   (no bot permissions are needed; it only answers slash commands).
2. **AWS credentials** for GitHub Actions. The deploy creates a CloudFormation stack (Lambda, IAM role,
   DynamoDB, S3, CloudFront), so it needs more than the site's deploy user, which only syncs S3 and
   invalidates CloudFront. Either widen that user's policy or make a `goatbot-deploy` user. It needs
   CloudFormation, IAM role creation and passing, Lambda, DynamoDB, S3, CloudFront, and CloudWatch Logs.
3. **GitHub secrets and variables.** GitHub won't show a secret's value, even to its owner, so they
   can't be copied from goatguild.gg; set them again here. `gh` prompts for each value, which keeps it
   out of your shell history:
   ```sh
   gh secret set AWS_ACCESS_KEY_ID -R ZAlfonse/goatbot
   gh secret set AWS_SECRET_ACCESS_KEY -R ZAlfonse/goatbot
   gh secret set DISCORD_BOT_TOKEN -R ZAlfonse/goatbot
   gh variable set DISCORD_PUBLIC_KEY -R ZAlfonse/goatbot --body <public key>
   gh variable set DISCORD_APP_ID -R ZAlfonse/goatbot --body <application id>
   gh variable set DISCORD_GUILD_ID -R ZAlfonse/goatbot --body <server id>   # Developer Mode > right-click server > Copy Server ID
   gh variable set OFFICER_ROLE_ID -R ZAlfonse/goatbot --body <role id>      # optional
   gh variable set MEMBER_ROLE_IDS -R ZAlfonse/goatbot --body <id>,<id>,...  # optional: who can /goat-iam
   ```
4. **Deploy**: re-run the latest Deploy workflow (`gh workflow run deploy.yml -R ZAlfonse/goatbot`) or push
   to main. Until the AWS secrets and `DISCORD_PUBLIC_KEY` exist, the workflow runs the tests and stops
   without deploying. Once they do, it deploys the stack, prints its outputs in the run summary, and
   registers the commands.
5. **Point Discord at it**: copy the stack's `InteractionsEndpointUrl` output into the application's
   **Interactions Endpoint URL** (General Information). Discord sends a signed ping to check it; saving
   fails if the signature check or public key is wrong.
6. **Point the site at it**: in goatguild.gg, set `RESERVES_URL` in `src/data/reserves.ts` to the stack's
   `ReservesUrl` output.

If Discord can't reach the endpoint (403 from the Function URL), check the function's resource policy
allows public invocation through the Function URL. AWS has been tightening what a public Function URL
needs.

## Development

```sh
npm install
npm run typecheck
npm test
npm run build      # dist/handler.mjs, what the stack deploys
```

Register commands by hand after changing a feature's commands (the deploy also does this):

```sh
DISCORD_APP_ID=... DISCORD_BOT_TOKEN=... DISCORD_GUILD_ID=... npm run register
```

How the bot and the site share data: [docs/data-contract.md](docs/data-contract.md).
