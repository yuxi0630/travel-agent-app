import type { Pool, PoolClient } from 'pg';
import type { RecordValue } from './store';
type DB = Pool | PoolClient;
export function readRecord<T>(db: DB, id: string): Promise<RecordValue<T> | null>;
export function findRecords<T>(db: DB, kind: string, owner: string): Promise<RecordValue<T>[]>;
export function writeRecord<T>(db: DB, row: RecordValue<T>, expected: number): Promise<boolean>;
export function removeRecord(db: DB, id: string, owner: string): Promise<void>;
