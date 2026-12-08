import { describe, expect, it } from 'vitest';
import { generateKeyPairSync, sign } from 'node:crypto';
import { handle } from '../src/handler.ts';
import { parseRaidNight, guildDay } from '../src/core/time.ts';
import { makeDeps } from './helpers.ts';

const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const publicHex = (publicKey.export({ format: 'der', type: 'spki' }) as Buffer).subarray(12).toString('hex');

function signed(body: string, timestamp = String(Math.floor(Date.now() / 1000))) {
  const signature = sign(null, Buffer.from(timestamp + body), privateKey).toString('hex');
  return { body, headers: { 'x-signature-ed25519': signature, 'x-signature-timestamp': timestamp }, requestContext: { http: { method: 'POST' } } };
}

describe('the Lambda handler', () => {
  const deps = () => makeDeps().deps;

  it('answers a signed ping with a pong', async () => {
    const res = await handle(signed('{"type":1}'), deps, publicHex);
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)).toEqual({ type: 1 });
  });

  it('rejects bad or missing signatures with 401', async () => {
    const good = signed('{"type":1}');
    expect((await handle({ ...good, body: '{"type":2}' }, deps, publicHex)).statusCode).toBe(401);
    expect((await handle({ body: '{"type":1}', headers: {} }, deps, publicHex)).statusCode).toBe(401);
    expect((await handle(good, deps, undefined)).statusCode).toBe(401);
  });

  it('rejects signatures more than five minutes old', async () => {
    const stale = signed('{"type":1}', String(Math.floor(Date.now() / 1000) - 301));
    expect((await handle(stale, deps, publicHex)).statusCode).toBe(401);
    const res = await handle(stale, deps, publicHex, { now: () => Date.now() - 300_000 });
    expect(res.statusCode).toBe(200);
  });

  it('only answers commands from its own server', async () => {
    const opts = { guildId: 'goat-guild' };
    expect(JSON.parse((await handle(signed('{"type":1}'), deps, publicHex, opts)).body)).toEqual({ type: 1 });
    const elsewhere = await handle(signed('{"type":2,"guild_id":"other","data":{"name":"goat-sr"}}'), deps, publicHex, opts);
    expect(JSON.parse(elsewhere.body).data.content).toBe('GoatBot only answers in the Goat Guild server.');
    const dm = await handle(signed('{"type":4,"data":{"name":"goat-sr"}}'), deps, publicHex, opts);
    expect(JSON.parse(dm.body)).toEqual({ type: 8, data: { choices: [] } });
  });

  it('reads base64 bodies', async () => {
    const s = signed('{"type":1}');
    const res = await handle({ ...s, body: Buffer.from(s.body).toString('base64'), isBase64Encoded: true }, deps, publicHex);
    expect(JSON.parse(res.body)).toEqual({ type: 1 });
  });
});

describe('raid night times', () => {
  it('reads Eastern time across DST', () => {
    expect(parseRaidNight('2026-12-10 8pm')?.toISOString()).toBe('2026-12-11T01:00:00.000Z');
    expect(parseRaidNight('2026-12-10 20:30')?.toISOString()).toBe('2026-12-11T01:30:00.000Z');
    expect(parseRaidNight('2026-07-10 8:00 PM')?.toISOString()).toBe('2026-07-11T00:00:00.000Z');
    expect(parseRaidNight('2026-12-10 13pm')).toBeNull();
    expect(parseRaidNight('tomorrow')).toBeNull();
  });

  it('uses the Eastern calendar day for lockout ids', () => {
    expect(guildDay(new Date('2026-12-11T01:00:00Z'))).toBe('2026-12-10');
  });
});

describe('features', () => {
  it('register unique commands that Discord will accept', async () => {
    const { allCommands } = await import('../src/features/index.ts');
    const cmds = allCommands();
    expect(cmds.map(c => c.name).sort()).toEqual(['goat', 'goat-iam', 'goat-officer', 'goat-reserves', 'goat-sr']);
    for (const c of cmds) {
      expect(c.name).toMatch(/^goat(-[a-z-]{1,27})?$/); // goat- prefix: docs/architecture.md
      expect(c.description.length).toBeLessThanOrEqual(100);
      expect(c.description).not.toMatch(/!/);
    }
  });
});
