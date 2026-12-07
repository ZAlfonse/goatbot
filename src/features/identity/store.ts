// Which Discord account plays which character. Shared by every feature that needs to know who's asking.
//
// DynamoDB rows (prefixes USER#, CHAR#):
//   USER#<discordId>    LINK   { character }
//   CHAR#<character>    LINK   { discordUserId }   one Discord account per character
import { TransactionCanceledException } from '@aws-sdk/client-dynamodb';
import { GetCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import type { Table } from '../../core/table.ts';

export type LinkResult = { ok: true; previous: string | null } | { ok: false; takenBy: string };

export interface IdentityStore {
  getLinkedCharacter(discordUserId: string): Promise<string | null>;
  /** Without `force`, a character already linked to someone else is refused. */
  linkCharacter(discordUserId: string, character: string, force: boolean): Promise<LinkResult>;
}

export class MemoryIdentityStore implements IdentityStore {
  userToChar = new Map<string, string>();
  charToUser = new Map<string, string>();

  async getLinkedCharacter(discordUserId: string) {
    return this.userToChar.get(discordUserId) ?? null;
  }
  async linkCharacter(discordUserId: string, character: string, force: boolean): Promise<LinkResult> {
    const holder = this.charToUser.get(character);
    if (holder && holder !== discordUserId && !force) return { ok: false, takenBy: holder };
    const previous = this.userToChar.get(discordUserId) ?? null;
    if (previous && previous !== character) this.charToUser.delete(previous);
    if (holder && holder !== discordUserId) this.userToChar.delete(holder);
    this.userToChar.set(discordUserId, character);
    this.charToUser.set(character, discordUserId);
    return { ok: true, previous };
  }
}

export class DynamoIdentityStore implements IdentityStore {
  private t: Table;
  constructor(table: Table) {
    this.t = table;
  }

  async getLinkedCharacter(discordUserId: string) {
    const res = await this.t.db.send(new GetCommand({ TableName: this.t.name, Key: { PK: `USER#${discordUserId}`, SK: 'LINK' } }));
    return (res.Item?.character as string | undefined) ?? null;
  }

  private async holderOf(character: string) {
    const res = await this.t.db.send(new GetCommand({ TableName: this.t.name, Key: { PK: `CHAR#${character}`, SK: 'LINK' } }));
    return (res.Item?.discordUserId as string | undefined) ?? null;
  }

  async linkCharacter(discordUserId: string, character: string, force: boolean): Promise<LinkResult> {
    const [mine, holder] = await Promise.all([this.getLinkedCharacter(discordUserId), this.holderOf(character)]);
    if (holder && holder !== discordUserId && !force) return { ok: false, takenBy: holder };

    const table = this.t.name;
    const writes: NonNullable<ConstructorParameters<typeof TransactWriteCommand>[0]['TransactItems']> = [
      { Put: { TableName: table, Item: { PK: `USER#${discordUserId}`, SK: 'LINK', character } } },
      {
        Put: {
          TableName: table,
          Item: { PK: `CHAR#${character}`, SK: 'LINK', discordUserId },
          // Guard against a race: the character must still be free or already ours.
          ...(force ? {} : {
            ConditionExpression: 'attribute_not_exists(PK) OR discordUserId = :me',
            ExpressionAttributeValues: { ':me': discordUserId },
          }),
        },
      },
    ];
    if (mine && mine !== character) writes.push({ Delete: { TableName: table, Key: { PK: `CHAR#${mine}`, SK: 'LINK' } } });
    if (holder && holder !== discordUserId) writes.push({ Delete: { TableName: table, Key: { PK: `USER#${holder}`, SK: 'LINK' } } });

    try {
      await this.t.db.send(new TransactWriteCommand({ TransactItems: writes }));
    } catch (err) {
      if (err instanceof TransactionCanceledException) return { ok: false, takenBy: (await this.holderOf(character)) ?? 'someone' };
      throw err;
    }
    return { ok: true, previous: mine };
  }
}
