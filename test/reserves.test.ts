import { describe, expect, it } from 'vitest';
import { RESERVES_PATH } from '../src/features/reserves/publish.ts';
import type { ReservesFile } from '../src/features/reserves/contract.ts';
import { choiceList, command, content, isPrivate, makeDeps, run } from './helpers.ts';

const officer = { id: 'officer', officer: true };

async function setup(limit = 2) {
  const ctx = makeDeps();
  const r = await run(command('goat-reserves', 'open', { raid: 'hyjal-summit', night: '2026-12-10 8pm', limit }, officer), ctx.deps);
  expect(content(r)).toContain('Hyjal Summit is taking soft reserves');
  await run(command('goat-iam', '', { character: 'Evil Zebra' }, { id: 'zebra' }), ctx.deps);
  await run(command('goat-iam', '', { character: 'Chieph Beef' }, { id: 'beef' }), ctx.deps);
  return ctx;
}

const published = (p: { files: Map<string, string> }) => JSON.parse(p.files.get(RESERVES_PATH)!) as ReservesFile;

describe('opening a raid night', () => {
  it('creates a lockout in Eastern time and announces it publicly', async () => {
    const { deps, publisher } = makeDeps();
    const r = await run(command('goat-reserves', 'open', { raid: 'hyjal-summit', night: '2026-12-10 8pm', limit: 2 }, officer), deps);
    expect(isPrivate(r)).toBe(false);
    expect(content(r)).toBe(
      'Hyjal Summit is taking soft reserves for Thu, Dec 10, 8:00 PM EST. 2 reserves each. Use /goat-sr add.\n<https://goatguild.gg/raid-team/reserves>',
    );
    const file = published(publisher);
    expect(file.lockouts).toEqual([
      { id: 'hyjal-summit-2026-12-10', raid: 'hyjal-summit', raidNight: '2026-12-11T01:00:00.000Z', status: 'open', softLimit: 2, reserves: [] },
    ]);
    expect(file.source).toBe('goatbot');
  });

  it('refuses a second lockout for the same night and unreadable times', async () => {
    const { deps } = await setup();
    const again = await run(command('goat-reserves', 'open', { raid: 'hyjal-summit', night: '2026-12-10 9pm', limit: 2 }, officer), deps);
    expect(content(again)).toBe('Hyjal Summit already has reserves set up for that night.');
    const bad = await run(command('goat-reserves', 'open', { raid: 'hyjal-summit', night: 'thursday', limit: 2 }, officer), deps);
    expect(content(bad)).toContain(`Couldn't read "thursday"`);
  });

  it('is officers only', async () => {
    const { deps } = makeDeps();
    const r = await run(command('goat-reserves', 'open', { raid: 'hyjal-summit', night: '2026-12-10 8pm', limit: 2 }, { id: 'u9' }), deps);
    expect(content(r)).toBe('That one is for officers.');
  });

  it('uses the officer role when one is configured', async () => {
    const { deps } = makeDeps({ officerRoleId: 'role-officer' });
    const asManager = await run(command('goat-reserves', 'open', { raid: 'hyjal-summit', night: '2026-12-10 8pm', limit: 2 }, officer), deps);
    expect(content(asManager)).toBe('That one is for officers.');
    const withRole = await run(command('goat-reserves', 'open', { raid: 'hyjal-summit', night: '2026-12-10 8pm', limit: 2 }, { id: 'o', roles: ['role-officer'] }), deps);
    expect(content(withRole)).toContain('is taking soft reserves');
  });
});

describe('linking characters', () => {
  it('links to a roster character and refuses one taken by someone else', async () => {
    const { deps } = makeDeps();
    const linked = await run(command('goat-iam', '', { character: 'zet blade' }, { id: 'a' }), deps);
    expect(content(linked)).toBe("Zet Blade is now linked to <@a>. If that's wrong, ask an officer.");
    expect(isPrivate(linked)).toBe(false);
    expect(content(await run(command('goat-iam', '', { character: 'Evil Zebra' }, { id: 'a' }), deps)))
      .toBe('Evil Zebra is now linked to <@a>, replacing Zet Blade. Anything done as Zet Blade stays with Zet Blade.');
    expect(content(await run(command('goat-iam', '', { character: 'Zet Blade' }, { id: 'c' }), deps)))
      .toBe("Zet Blade is now linked to <@c>. If that's wrong, ask an officer.");
    expect(content(await run(command('goat-iam', '', { character: 'Zet Blade' }, { id: 'b' }), deps)))
      .toBe("Zet Blade is already linked to someone else. Ask an officer if that's wrong.");
    expect(content(await run(command('goat-iam', '', { character: 'Nobody Here' }, { id: 'b' }), deps)))
      .toBe("Nobody Here isn't on the guild roster. The roster syncs hourly.");
  });

  it('only lets guild members link when member roles are configured', async () => {
    const { deps, identity } = makeDeps({ memberRoleIds: ['role-new-goat', 'role-pug'] });
    const iam = (who: { id: string; roles?: string[]; officer?: boolean }, character: string) =>
      run(command('goat-iam', '', { character }, who), deps).then(content);
    expect(await iam({ id: 'stranger' }, 'Zet Blade')).toBe('Linking a character needs a guild member role. Ask an officer.');
    expect(await identity.getLinkedCharacter('stranger')).toBeNull();
    expect(await iam({ id: 'pug', roles: ['role-pug'] }, 'Zet Blade')).toBe("Zet Blade is now linked to <@pug>. If that's wrong, ask an officer.");
    expect(await iam({ id: 'goat', roles: ['other', 'role-new-goat'] }, 'Evil Zebra')).toBe("Evil Zebra is now linked to <@goat>. If that's wrong, ask an officer.");
    expect(await iam({ id: 'officer', officer: true }, 'Chieph Beef')).toBe("Chieph Beef is now linked to <@officer>. If that's wrong, ask an officer.");
  });

  it('lets an officer move a character to another account', async () => {
    const { deps, identity } = makeDeps();
    await run(command('goat-iam', '', { character: 'Zet Blade' }, { id: 'a' }), deps);
    const r = await run(command('goat-officer', 'link', { user: 'b', character: 'Zet Blade' }, officer), deps);
    expect(content(r)).toBe('That account is linked to Zet Blade.');
    expect(await identity.getLinkedCharacter('b')).toBe('Zet Blade');
    expect(await identity.getLinkedCharacter('a')).toBeNull();
  });
});

describe('soft reserves', () => {
  it('adds, counts rolls, enforces the limit, and publishes', async () => {
    const { deps, publisher } = await setup(2);
    const first = await run(command('goat-sr', 'add', { item: '12590' }, { id: 'zebra' }), deps);
    expect(isPrivate(first)).toBe(true);
    expect(content(first)).toBe('Reserved Felstriker for Hyjal Summit, Thu, Dec 10. 1 of 2 used.');

    const second = await run(command('goat-sr', 'add', { item: 'felstriker' }, { id: 'beef' }), deps);
    expect(content(second)).toBe('Reserved Felstriker for Hyjal Summit, Thu, Dec 10. 1 of 2 used. 2 rolling on it.');

    expect(content(await run(command('goat-sr', 'add', { item: '12590' }, { id: 'zebra' }), deps)))
      .toBe('You already have Felstriker reserved.');
    await run(command('goat-sr', 'add', { item: 'https://www.wowhead.com/forever/item=11684/ironfoe' }, { id: 'zebra' }), deps);
    expect(content(await run(command('goat-sr', 'add', { item: '12592' }, { id: 'zebra' }), deps)))
      .toBe("You've used 2 of 2. Drop one first with /goat-sr remove.");

    const file = published(publisher);
    expect(file.lockouts[0]!.reserves.map(r => [r.character, r.itemName])).toEqual([
      ['Evil Zebra', 'Felstriker'], ['Chieph Beef', 'Felstriker'], ['Evil Zebra', 'Ironfoe'],
    ]);
    // Discord ids never reach the public file.
    expect(JSON.stringify(file)).not.toContain('zebra"');
  });

  it('needs a linked character and an open raid', async () => {
    const { deps } = makeDeps();
    expect(content(await run(command('goat-sr', 'add', { item: '12590' }, { id: 'x' }), deps))).toBe('Link your character first: /goat-iam.');
    await run(command('goat-iam', '', { character: 'Zet Blade' }, { id: 'x' }), deps);
    expect(content(await run(command('goat-sr', 'add', { item: '12590' }, { id: 'x' }), deps))).toBe('No raids are taking reserves right now.');
  });

  it('asks which raid when more than one is open', async () => {
    const { deps } = await setup();
    await run(command('goat-reserves', 'open', { raid: 'onyxias-lair', night: '2026-12-09 8pm', limit: 1 }, officer), deps);
    expect(content(await run(command('goat-sr', 'add', { item: '12590' }, { id: 'zebra' }), deps)))
      .toBe('More than one raid is open. Pick one with the raid option.');
    const r = await run(command('goat-sr', 'add', { item: '12590', raid: 'onyxias-lair-2026-12-09' }, { id: 'zebra' }), deps);
    expect(content(r)).toBe("Reserved Felstriker for Onyxia's Lair, Wed, Dec 9. 1 of 1 used.");
  });

  it('refuses changes once locked, and the lock is public', async () => {
    const { deps } = await setup();
    const lock = await run(command('goat-reserves', 'lock', { raid: 'hyjal-summit-2026-12-10' }, officer), deps);
    expect(isPrivate(lock)).toBe(false);
    expect(content(lock)).toBe('Reserves for Hyjal Summit, Thu, Dec 10 are locked.');
    expect(content(await run(command('goat-sr', 'add', { item: '12590' }, { id: 'zebra' }), deps)))
      .toBe('Reserves for Hyjal Summit, Thu, Dec 10 are locked.');
  });

  it('removes from the autocomplete value or the typed name', async () => {
    const { deps } = await setup();
    await run(command('goat-sr', 'add', { item: '12590' }, { id: 'zebra' }), deps);
    await run(command('goat-sr', 'add', { item: '11684' }, { id: 'zebra' }), deps);
    const r1 = await run(command('goat-sr', 'remove', { item: 'hyjal-summit-2026-12-10|12590' }, { id: 'zebra' }), deps);
    expect(content(r1)).toBe('Removed Felstriker. 1 of 2 used for Hyjal Summit, Thu, Dec 10.');
    const r2 = await run(command('goat-sr', 'remove', { item: 'Ironfoe' }, { id: 'zebra' }), deps);
    expect(content(r2)).toBe('Removed Ironfoe. 0 of 2 used for Hyjal Summit, Thu, Dec 10.');
    expect(content(await run(command('goat-sr', 'remove', { item: 'Ironfoe' }, { id: 'zebra' }), deps)))
      .toBe("You don't have that reserved in an open raid.");
  });

  it('lists your reserves', async () => {
    const { deps } = await setup();
    await run(command('goat-sr', 'add', { item: '12590' }, { id: 'zebra' }), deps);
    await run(command('goat-sr', 'add', { item: '12590' }, { id: 'beef' }), deps);
    const r = await run(command('goat-sr', 'mine', {}, { id: 'zebra' }), deps);
    expect(content(r)).toBe(
      'Reserves for Evil Zebra:\n\n**Hyjal Summit, Thu, Dec 10**: open, 1 of 2 used\n- Felstriker (2 rolling)\n\n' +
      "Everyone's: <https://goatguild.gg/raid-team/reserves>",
    );
  });
});

describe('help', () => {
  it('explains reserves privately, and shows officer tools only to officers', async () => {
    const { deps } = makeDeps();
    const raider = await run(command('goat-sr', 'help', {}, { id: 'u9' }), deps);
    expect(isPrivate(raider)).toBe(true);
    expect(content(raider)).toContain('/goat-sr add');
    expect(content(raider)).toContain('<https://goatguild.gg/raid-team/reserves>');
    expect(content(raider)).not.toContain('Officer tools');
    const officerHelp = await run(command('goat-sr', 'help', {}, officer), deps);
    expect(content(officerHelp)).toContain('Officer tools');
    expect(content(officerHelp).length).toBeLessThan(2000);
  });
});

describe('/goat help', () => {
  it('lists every command, with officer commands only for officers', async () => {
    const { deps } = makeDeps();
    const raider = content(await run(command('goat', 'help', {}, { id: 'u9' }), deps));
    expect(raider).toContain('**/goat-iam**: Link your Discord account to your character');
    expect(raider).toContain('**/goat-sr**: Soft reserves for raid loot\n- add: Soft reserve an item');
    expect(raider).not.toContain('/goat-reserves');
    expect(raider).not.toContain('/goat-officer');
    expect(raider).not.toContain('**/goat**');
    const officerHelp = content(await run(command('goat', 'help', {}, officer), deps));
    expect(officerHelp).toContain('**Officers**');
    expect(officerHelp).toContain('- lock: Stop changes; reserves are final');
    expect(officerHelp).toContain('**/goat-officer**');
    expect(officerHelp.length).toBeLessThan(2000);
  });
});

describe('hard reserves', () => {
  it('blocks soft reserves on the item from anyone else', async () => {
    const { deps, publisher } = await setup();
    const r = await run(command('goat-reserves', 'hard', { item: '12592', character: 'Zet Blade', raid: 'hyjal-summit-2026-12-10', note: 'Main tank' }, officer), deps);
    expect(content(r)).toBe('Hard reserved Blackblade of Shahram for Zet Blade.');
    expect(content(await run(command('goat-sr', 'add', { item: '12592' }, { id: 'zebra' }), deps)))
      .toBe('Blackblade of Shahram is hard reserved for Zet Blade.');
    const hard = published(publisher).lockouts[0]!.reserves[0]!;
    expect(hard).toMatchObject({ type: 'hard', character: 'Zet Blade', note: 'Main tank', itemName: 'Blackblade of Shahram' });

    const un = await run(command('goat-reserves', 'unhard', { raid: 'hyjal-summit-2026-12-10', item: '12592' }, officer), deps);
    expect(content(un)).toBe('Removed the hard reserve on Blackblade of Shahram.');
  });

  it('points out soft reserves already on the item', async () => {
    const { deps } = await setup();
    await run(command('goat-sr', 'add', { item: '12592' }, { id: 'zebra' }), deps);
    const r = await run(command('goat-reserves', 'hard', { item: '12592', character: 'Zet Blade', raid: 'hyjal-summit-2026-12-10' }, officer), deps);
    expect(content(r)).toBe(
      'Hard reserved Blackblade of Shahram for Zet Blade. Still soft reserved by Evil Zebra; use /goat-reserves drop if they should pick again.',
    );
    const drop = await run(command('goat-reserves', 'drop', { raid: 'hyjal-summit-2026-12-10', character: 'Evil Zebra', item: '12592' }, officer), deps);
    expect(content(drop)).toBe("Dropped Evil Zebra's reserve on Blackblade of Shahram.");
  });
});

describe('loot tables', () => {
  it('only allows items that drop in the raid once loot is known, and records the boss', async () => {
    const ctx = makeDeps({
      raids: [{ key: 'hyjal-summit', name: 'Hyjal Summit', size: 20, totalBosses: 13, bosses: [{ name: 'Archimonde', killed: false, loot: [12590] }] }],
    });
    await run(command('goat-reserves', 'open', { raid: 'hyjal-summit', night: '2026-12-10 8pm', limit: 2 }, officer), ctx.deps);
    await run(command('goat-iam', '', { character: 'Evil Zebra' }, { id: 'zebra' }), ctx.deps);
    expect(content(await run(command('goat-sr', 'add', { item: '11684' }, { id: 'zebra' }), ctx.deps)))
      .toBe("That doesn't drop in Hyjal Summit.");
    await run(command('goat-sr', 'add', { item: '12590' }, { id: 'zebra' }), ctx.deps);
    expect(published(ctx.publisher).lockouts[0]!.reserves[0]!.boss).toBe('Archimonde');

    const ac = await run(command('goat-sr', 'add', { item: '' }, { id: 'zebra' }, 'item'), ctx.deps);
    expect(choiceList(ac)).toEqual([{ name: 'Felstriker (Archimonde)', value: '12590' }]);
  });
});

describe('closing and exporting', () => {
  it('exports soft reserves as CSV and takes closed raids off the site', async () => {
    const { deps, publisher } = await setup();
    await run(command('goat-sr', 'add', { item: '12590' }, { id: 'zebra' }), deps);
    const ex = await run(command('goat-reserves', 'export', { raid: 'hyjal-summit-2026-12-10' }, officer), deps);
    expect(content(ex)).toBe('1 soft reserve for Hyjal Summit, Thu, Dec 10: <https://bot.example/reserves/exports/hyjal-summit-2026-12-10.csv>');
    const csv = publisher.files.get('reserves/exports/hyjal-summit-2026-12-10.csv')!.trim().split('\n');
    expect(csv[0]).toBe('Item,ItemId,From,Name,Class,Spec,Note,Plus,Date');
    expect(csv[1]).toMatch(/^Felstriker,12590,,Evil Zebra,Rogue,,,0,2026-12-08 12:\d\d:00$/);

    await run(command('goat-reserves', 'close', { raid: 'hyjal-summit-2026-12-10' }, officer), deps);
    expect(published(publisher).lockouts).toEqual([]);
  });
});

describe('autocomplete', () => {
  it('offers roster characters, level cap first', async () => {
    const { deps } = makeDeps();
    const r = await run(command('goat-iam', '', { character: 'z' }, {}, 'character'), deps);
    expect(choiceList(r).map(c => c.value)).toEqual(['Evil Zebra', 'Zet Blade', 'Anz Zu']);
  });

  it('searches known items when there are no loot tables', async () => {
    const { deps } = await setup();
    const r = await run(command('goat-sr', 'add', { item: 'bla' }, { id: 'zebra' }, 'item'), deps);
    expect(choiceList(r)).toEqual([{ name: 'Blackblade of Shahram (63)', value: '12592' }]);
  });

  it('offers only your own reserves to remove', async () => {
    const { deps } = await setup();
    await run(command('goat-sr', 'add', { item: '12590' }, { id: 'zebra' }), deps);
    await run(command('goat-sr', 'add', { item: '11684' }, { id: 'beef' }), deps);
    const r = await run(command('goat-sr', 'remove', { item: '' }, { id: 'zebra' }, 'item'), deps);
    expect(choiceList(r)).toEqual([{ name: 'Felstriker (Hyjal Summit, Thu, Dec 10)', value: 'hyjal-summit-2026-12-10|12590' }]);
  });
});
