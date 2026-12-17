import 'server-only';

import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';

import { getServerEnv } from '@/lib/env';

import * as schema from './schema';

export type Database = PostgresJsDatabase<typeof schema>;

type DbGlobal = { __vaultSql?: postgres.Sql; __vaultDb?: Database; __vaultDirect?: boolean };
const globalForDb = globalThis as unknown as DbGlobal;

/**
 * Connections per instance. Serverless (Vercel) runs many small instances, each with its own
 * pool, so keep this low and let the pooled URL (if any) fan in.
 */
const MAX_CONNECTIONS = 3;

// Pool and client live on globalThis: one per process, and dev hot reloads don't leak them.
function createDb(): Database {
  const env = getServerEnv();
  // The app prefers the pooled URL; CLI scripts (seed, rotate-key, prune-audit) opt into the
  // direct one, and migrations open their own direct connection (migrate.ts).
  const pooled = globalForDb.__vaultDirect ? undefined : env.DATABASE_URL_POOLED;
  globalForDb.__vaultSql ??= postgres(pooled ?? env.DATABASE_URL, {
    max: MAX_CONNECTIONS,
    // Transaction-mode poolers (PgBouncer and friends) can't keep prepared statements.
    prepare: !pooled,
    idle_timeout: 20,
    onnotice: () => undefined, // e.g. "schema already exists" from idempotent migrations
  });
  return drizzle({ client: globalForDb.__vaultSql, schema });
}

/** Lazily-initialized Drizzle client (no connection is opened at import/build time). */
export function getDb(): Database {
  globalForDb.__vaultDb ??= createDb();
  return globalForDb.__vaultDb;
}

/**
 * For CLI scripts: connect over DATABASE_URL, never the pooled URL, like migrations do.
 * Call before the first `getDb()`.
 */
export function preferDirectConnection(): void {
  globalForDb.__vaultDirect = true;
}

/** Closes the pool — for CLI scripts only. */
export async function closeDb(): Promise<void> {
  await globalForDb.__vaultSql?.end({ timeout: 5 });
  globalForDb.__vaultSql = undefined;
  globalForDb.__vaultDb = undefined;
}

export { schema };
