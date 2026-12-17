import path from 'node:path';

import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';

import { getServerEnv } from '@/lib/env';

import { describeDbError } from './describe-error';

/**
 * Applies pending SQL migrations. Used locally, on container start and in the Vercel build.
 * Always over DATABASE_URL (direct), never the pooled URL: DDL and the migration lock need
 * a real session.
 */
async function run() {
  const sql = postgres(getServerEnv().DATABASE_URL, {
    max: 1,
    onnotice: () => undefined, // e.g. "schema already exists" from idempotent migrations
  });
  try {
    await migrate(drizzle({ client: sql }), {
      // MIGRATIONS_DIR is set in the Docker image (SQL files ship next to the server).
      migrationsFolder: process.env.MIGRATIONS_DIR ?? path.join(process.cwd(), 'src/db/migrations'),
    });
    console.info('✓ Migrations applied');
  } finally {
    await sql.end({ timeout: 5 });
  }
}

run().catch((error: unknown) => {
  console.error('✗ Migration failed:', describeDbError(error));
  process.exitCode = 1;
});
