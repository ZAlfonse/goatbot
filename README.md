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
   gh secret set ALERT_EMAIL -R ZAlfonse/goatbot                              # cost alerts; a secret so it's masked in public logs
   ```
4. **Deploy**: re-run the latest Deploy workflow (`gh workflow run deploy.yml -R ZAlfonse/goatbot`) or push
   to main. Until the AWS secrets and `DISCORD_PUBLIC_KEY` exist, the workflow runs the tests and stops
   without deploying. Once they do, it deploys the stack, prints `ReservesUrl` in the run summary, and
   registers the commands. The run summary is public, so it leaves out the Function URL.
5. **Point Discord at it**: copy the stack's `InteractionsEndpointUrl` output
   (`aws cloudformation describe-stacks --stack-name goatbot --query "Stacks[0].Outputs"`) into the application's
   **Interactions Endpoint URL** (General Information). Discord sends a signed ping to check it; saving
   fails if the signature check or public key is wrong.
6. **Point the site at it**: in goatguild.gg, set `RESERVES_URL` in `src/data/reserves.ts` to the stack's
   `ReservesUrl` output.

If Discord can't reach the endpoint (403 from the Function URL), check the function's resource policy
allows public invocation through the Function URL. AWS has been tightening what a public Function URL
needs.

## Cost limits

GoatBot should never cost more than $100 a month. Discord's signature check keeps strangers from using it,
but the Function URL and the CloudFront distribution are public, and a flood of requests costs money even
when every one is turned away. The limits are in `template.yaml` (`Mappings: Limits`):

- **Concurrency 10.** The bot can't take over the account's Lambda pool.
- **Flood alarms.** More than 5,000 bot invocations, or 5,000 CloudFront requests, in 5 minutes trips the
  kill switch. Normal use is a few hundred a day.
- **Monthly budget of $100** over everything the `goatbot` stack made or tagged `project=goatbot`. Emails
  at 25% and 50% and on a forecast over 100%. At 80% it trips the kill switch. Billing data lags by hours,
  so the alarms are the fast guard and the budget is the backstop. A tag only counts once it's active as a
  cost allocation tag (Billing > Cost allocation tags): `aws:cloudformation:stack-name` is, and `project`
  can be once Billing has seen it.
- **The kill switch** sets the bot's concurrency to 0 (Discord gets no answer) and disables the
  distribution (the site stops showing reserves), then emails `ALERT_EMAIL`. The first email after a deploy
  that adds or changes `ALERT_EMAIL` asks to confirm the subscription.

Nothing comes back on by itself, and a deploy doesn't undo it unless it changes the function's concurrency
or the distribution. Once the traffic is explained:

```sh
aws lambda invoke --function-name "$(aws cloudformation describe-stacks --stack-name goatbot \
  --query "Stacks[0].Outputs[?OutputKey=='KillSwitchFunctionName'].OutputValue" --output text)" \
  --cli-binary-format raw-in-base64-out --payload '{"action":"restore"}' /dev/stdout
```

`{"action":"trip"}` tests it. The deploy user's policy is `docs/deploy-iam-policy.json`. It can't touch
goatguild.gg's distribution, buy provisioned Lambda concurrency, or switch the table to provisioned
capacity.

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
