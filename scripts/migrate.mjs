import pg from 'pg';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { readRecord, writeRecord } from '../src/server/storage/postgres.mjs';

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
const sql = await readFile(new URL('../db/migrations/002_relational.sql', import.meta.url), 'utf8');
const checksum = createHash('sha256').update(sql).digest('hex');
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 });
const client = await pool.connect();
try {
  await client.query('BEGIN');
  await client.query("SET LOCAL lock_timeout = '10s'");
  await client.query('SELECT pg_advisory_xact_lock(71624102)');
  await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())');
  const applied = (await client.query("SELECT checksum FROM schema_migrations WHERE name='002_relational'")).rows[0];
  if (applied) {
    if (applied.checksum !== checksum) throw new Error('Applied migration checksum changed');
    console.log('Database already up to date.');
  } else {
    const legacyExists = (await client.query("SELECT to_regclass('public.app_records') AS name")).rows[0].name;
    let records = [];
    if (legacyExists) {
      await client.query('LOCK TABLE app_records IN ACCESS EXCLUSIVE MODE');
      records = (await client.query("SELECT * FROM app_records ORDER BY CASE kind WHEN 'user' THEN 0 WHEN 'plan' THEN 1 ELSE 2 END, id")).rows;
      const directory = new URL('../.data/', import.meta.url);
      await mkdir(directory, { recursive: true });
      await writeFile(new URL(`postgres-before-relational-${Date.now()}.json`, directory), JSON.stringify(records), { mode: 0o600, flag: 'wx' });
    }
    await client.query(sql);
    for (const row of records) {
      row.updated = new Date(row.updated).toISOString();
      if (!await writeRecord(client, row, 0)) throw new Error('Migration conflict; transaction cancelled');
      const saved = await readRecord(client, row.id);
      if (!isDeepStrictEqual(saved, row)) throw new Error('Migration round-trip mismatch; transaction cancelled');
    }
    if (legacyExists) await client.query('ALTER TABLE app_records RENAME TO app_records_legacy');
    await client.query("INSERT INTO schema_migrations(name,checksum) VALUES('002_relational',$1)", [checksum]);
    console.log(`Migrated and verified ${records.length} records; legacy table retained as app_records_legacy.`);
  }
  await client.query('COMMIT');
  console.log('Database migration completed.');
} catch (error) {
  await client.query('ROLLBACK');
  throw error;
} finally {
  client.release();
  await pool.end();
}
