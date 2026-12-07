// The one DynamoDB table every feature shares. Each feature claims PK prefixes in docs/architecture.md
// so they never collide.
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';

export interface Table {
  name: string;
  db: DynamoDBDocumentClient;
}

export function openTable(name: string, client = new DynamoDBClient({})): Table {
  return { name, db: DynamoDBDocumentClient.from(client, { marshallOptions: { removeUndefinedValues: true } }) };
}
