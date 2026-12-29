import { readFile } from 'node:fs/promises';
import pg from 'pg';

const connectionString = process.env.MIGRATION_DATABASE_URL;
if (!connectionString) throw new Error('MIGRATION_DATABASE_URL is required');
const client = new pg.Client({ connectionString, connectionTimeoutMillis: 5000 });

try {
  await client.connect();
  const applied = await client
    .query<{ applied: boolean }>(
      "SELECT EXISTS(SELECT 1 FROM schema_migrations WHERE name='001-initial-schema') AS applied",
    )
    .catch((error) => {
      if ((error as { code?: string }).code === '42P01') return { rows: [{ applied: false }] };
      throw error;
    });
  if (applied.rows[0]?.applied) {
    console.log('Migration 001-initial-schema already applied');
  } else {
    const sql = await readFile(
      new URL('./migrations/001-initial-schema.sql', import.meta.url),
      'utf8',
    );
    await client.query(sql);
    console.log('Migration 001-initial-schema applied');
  }
} finally {
  await client.end();
}
