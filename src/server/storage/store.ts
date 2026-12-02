import "server-only";
import { Pool } from "pg";
import { RequestError } from "@/server/http/request";
import { readRecord, findRecords, writeRecord, removeRecord } from './postgres.mjs';
export type RecordValue<T> = { id: string; kind: string; owner: string; revision: number; data: T; updated: string };
const globals = globalThis as typeof globalThis & { travelPool?: Pool };
export function storageMode() { return "postgres" as const; }
function pool() {
  if (!process.env.DATABASE_URL) throw new RequestError("DATABASE_NOT_CONFIGURED", "请配置 PostgreSQL 并执行数据库迁移。", 503);
  return globals.travelPool ??= new Pool({ connectionString: process.env.DATABASE_URL, max: 8, connectionTimeoutMillis: 5000, statement_timeout: 10000 });
}
export async function getRecord<T>(id: string): Promise<RecordValue<T> | null> {
  return readRecord<T>(pool(), id);
}
export async function listRecords<T>(kind: string, owner: string): Promise<RecordValue<T>[]> {
  return findRecords<T>(pool(), kind, owner);
}
export async function putRecord<T>(id: string, kind: string, owner: string, data: T, expected: number): Promise<boolean> {
  const record = { id, kind, owner, revision: expected + 1, data, updated: new Date().toISOString() };
  const client = await pool().connect();
  try {
    await client.query('BEGIN');
    const saved = await writeRecord(client, record, expected);
    await client.query('COMMIT');
    return saved;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}
export async function deleteRecord(id: string, owner: string) {
  await removeRecord(pool(), id, owner);
}
