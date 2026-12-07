// Raid nights (lockouts) and the reserves on them.
//
// DynamoDB rows (prefix LOCKOUT#):
//   LOCKOUT#<id>   META                                   the lockout
//   LOCKOUT#<id>   RES#<soft|hard>#<itemId>#<character>   one reserve
//
// Listing lockouts scans for META rows. Fine at guild scale; add an index if the table ever gets big.
import { ConditionalCheckFailedException } from '@aws-sdk/client-dynamodb';
import { DeleteCommand, GetCommand, PutCommand, QueryCommand, ScanCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import type { Table } from '../../core/table.ts';
import type { LockoutStatus, Reserve } from './contract.ts';
import type { RaidKey } from '../../core/siteContract.ts';

export interface LockoutRecord {
  id: string;
  raid: RaidKey;
  raidNight: string | null;
  status: LockoutStatus;
  softLimit: number;
  createdAt: string;
  updatedAt: string;
}

export interface ReserveRecord extends Reserve {
  lockoutId: string;
  discordUserId: string | null; // who made it; never published
}

export interface ReservesStore {
  getLockout(id: string): Promise<LockoutRecord | null>;
  listLockouts(): Promise<LockoutRecord[]>;
  /** False when a lockout with that id already exists. */
  createLockout(lockout: LockoutRecord): Promise<boolean>;
  setLockoutStatus(id: string, status: LockoutStatus, at: string): Promise<void>;
  listReserves(lockoutId: string): Promise<ReserveRecord[]>;
  /** False when that character already has that item reserved that way. */
  addReserve(reserve: ReserveRecord): Promise<boolean>;
  /** False when there was nothing to remove. */
  removeReserve(lockoutId: string, type: Reserve['type'], itemId: number, character: string): Promise<boolean>;
}

const reserveKey = (type: string, itemId: number, character: string) => `RES#${type}#${itemId}#${character}`;

export class MemoryReservesStore implements ReservesStore {
  lockouts = new Map<string, LockoutRecord>();
  reserves = new Map<string, ReserveRecord>();

  async getLockout(id: string) {
    return this.lockouts.get(id) ?? null;
  }
  async listLockouts() {
    return [...this.lockouts.values()];
  }
  async createLockout(lockout: LockoutRecord) {
    if (this.lockouts.has(lockout.id)) return false;
    this.lockouts.set(lockout.id, { ...lockout });
    return true;
  }
  async setLockoutStatus(id: string, status: LockoutStatus, at: string) {
    const l = this.lockouts.get(id);
    if (l) this.lockouts.set(id, { ...l, status, updatedAt: at });
  }
  async listReserves(lockoutId: string) {
    return [...this.reserves.values()].filter(r => r.lockoutId === lockoutId);
  }
  async addReserve(r: ReserveRecord) {
    const k = `${r.lockoutId}|${reserveKey(r.type, r.itemId, r.character)}`;
    if (this.reserves.has(k)) return false;
    this.reserves.set(k, { ...r });
    return true;
  }
  async removeReserve(lockoutId: string, type: Reserve['type'], itemId: number, character: string) {
    return this.reserves.delete(`${lockoutId}|${reserveKey(type, itemId, character)}`);
  }
}

const pk = (id: string) => `LOCKOUT#${id}`;

export class DynamoReservesStore implements ReservesStore {
  private t: Table;
  constructor(table: Table) {
    this.t = table;
  }

  async getLockout(id: string) {
    const res = await this.t.db.send(new GetCommand({ TableName: this.t.name, Key: { PK: pk(id), SK: 'META' } }));
    return res.Item ? toLockout(res.Item) : null;
  }

  async listLockouts() {
    const out: LockoutRecord[] = [];
    let start: Record<string, unknown> | undefined;
    do {
      const res = await this.t.db.send(new ScanCommand({
        TableName: this.t.name,
        FilterExpression: 'begins_with(PK, :p) AND SK = :meta',
        ExpressionAttributeValues: { ':p': 'LOCKOUT#', ':meta': 'META' },
        ExclusiveStartKey: start,
      }));
      for (const item of res.Items ?? []) out.push(toLockout(item));
      start = res.LastEvaluatedKey;
    } while (start);
    return out;
  }

  async createLockout(l: LockoutRecord) {
    return this.putIfNew({ PK: pk(l.id), SK: 'META', ...l });
  }

  async setLockoutStatus(id: string, status: LockoutStatus, at: string) {
    await this.t.db.send(new UpdateCommand({
      TableName: this.t.name,
      Key: { PK: pk(id), SK: 'META' },
      UpdateExpression: 'SET #s = :s, updatedAt = :at',
      ConditionExpression: 'attribute_exists(PK)',
      ExpressionAttributeNames: { '#s': 'status' },
      ExpressionAttributeValues: { ':s': status, ':at': at },
    }));
  }

  async listReserves(lockoutId: string) {
    const out: ReserveRecord[] = [];
    let start: Record<string, unknown> | undefined;
    do {
      const res = await this.t.db.send(new QueryCommand({
        TableName: this.t.name,
        KeyConditionExpression: 'PK = :pk AND begins_with(SK, :res)',
        ExpressionAttributeValues: { ':pk': pk(lockoutId), ':res': 'RES#' },
        ExclusiveStartKey: start,
      }));
      for (const item of res.Items ?? []) out.push(toReserve(item));
      start = res.LastEvaluatedKey;
    } while (start);
    return out;
  }

  async addReserve(r: ReserveRecord) {
    return this.putIfNew({ PK: pk(r.lockoutId), SK: reserveKey(r.type, r.itemId, r.character), ...r });
  }

  async removeReserve(lockoutId: string, type: Reserve['type'], itemId: number, character: string) {
    const res = await this.t.db.send(new DeleteCommand({
      TableName: this.t.name,
      Key: { PK: pk(lockoutId), SK: reserveKey(type, itemId, character) },
      ReturnValues: 'ALL_OLD',
    }));
    return res.Attributes != null;
  }

  private async putIfNew(item: Record<string, unknown>) {
    try {
      await this.t.db.send(new PutCommand({ TableName: this.t.name, Item: item, ConditionExpression: 'attribute_not_exists(PK)' }));
      return true;
    } catch (err) {
      if (err instanceof ConditionalCheckFailedException) return false;
      throw err;
    }
  }
}

function toLockout(item: Record<string, unknown>): LockoutRecord {
  return {
    id: item.id as string,
    raid: item.raid as RaidKey,
    raidNight: (item.raidNight as string | null | undefined) ?? null,
    status: item.status as LockoutStatus,
    softLimit: Number(item.softLimit),
    createdAt: item.createdAt as string,
    updatedAt: item.updatedAt as string,
  };
}

function toReserve(item: Record<string, unknown>): ReserveRecord {
  return {
    lockoutId: item.lockoutId as string,
    type: item.type as Reserve['type'],
    itemId: Number(item.itemId),
    itemName: item.itemName as string,
    boss: (item.boss as string | null | undefined) ?? null,
    character: item.character as string,
    at: item.at as string,
    ...(item.note ? { note: item.note as string } : {}),
    discordUserId: (item.discordUserId as string | null | undefined) ?? null,
  };
}
