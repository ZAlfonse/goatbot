// Lambda entry point behind a Function URL. Discord POSTs every interaction here and expects an answer
// within 3 seconds.
import type { Interaction } from './core/discord.ts';
import { verifyDiscordRequest } from './core/verify.ts';
import { makeRouter } from './core/router.ts';
import { openTable } from './core/table.ts';
import { HttpSiteData } from './core/site.ts';
import { S3Publisher } from './core/publisher.ts';
import { features } from './features/index.ts';
import { DynamoIdentityStore } from './features/identity/store.ts';
import { DynamoReservesStore } from './features/reserves/store.ts';
import type { Context } from './context.ts';

interface FunctionUrlEvent {
  body?: string;
  isBase64Encoded?: boolean;
  headers?: Record<string, string | undefined>;
  requestContext?: { http?: { method?: string } };
}
interface FunctionUrlResult {
  statusCode: number;
  headers?: Record<string, string>;
  body: string;
}

function env(name: string) {
  const v = process.env[name];
  if (!v) throw new Error(`Missing environment variable ${name}`);
  return v;
}

let context: Context | null = null;
function productionContext(): Context {
  if (!context) {
    const table = openTable(env('TABLE_NAME'));
    context = {
      site: new HttpSiteData(env('SITE_URL')),
      publisher: new S3Publisher(env('BUCKET_NAME'), env('PUBLIC_BASE_URL')),
      identity: new DynamoIdentityStore(table),
      reserves: new DynamoReservesStore(table),
      officerRoleId: process.env.OFFICER_ROLE_ID || null,
      memberRoleIds: (process.env.MEMBER_ROLE_IDS ?? '').split(',').map(s => s.trim()).filter(Boolean),
      siteUrl: env('SITE_URL'),
      now: () => new Date(),
    };
  }
  return context;
}

export const route = makeRouter(features);

const json = (statusCode: number, body: unknown): FunctionUrlResult => ({
  statusCode,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

// Lambda passes (event, context): keep the testable version separate so Lambda's context never lands
// where ours is expected.
export const handler = (event: FunctionUrlEvent) => handle(event, productionContext, process.env.DISCORD_PUBLIC_KEY);

export async function handle(event: FunctionUrlEvent, getContext: () => Context, publicKey: string | undefined): Promise<FunctionUrlResult> {
  if (event.requestContext?.http?.method && event.requestContext.http.method !== 'POST') {
    return json(405, { error: 'POST only' });
  }
  const raw = event.isBase64Encoded ? Buffer.from(event.body ?? '', 'base64').toString('utf8') : event.body ?? '';
  const h = event.headers ?? {};
  if (!publicKey || !verifyDiscordRequest(publicKey, h['x-signature-ed25519'], h['x-signature-timestamp'], raw)) {
    return json(401, { error: 'Bad request signature' });
  }

  let interaction: Interaction;
  try {
    interaction = JSON.parse(raw) as Interaction;
  } catch {
    return json(400, { error: 'Bad JSON' });
  }
  try {
    return json(200, await route(interaction, getContext()));
  } catch (err) {
    console.error('Interaction failed', err);
    return json(500, { error: 'Internal error' });
  }
}
