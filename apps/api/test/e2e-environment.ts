import 'reflect-metadata';
import EmbeddedPostgres from 'embedded-postgres';
import { NestFactory } from '@nestjs/core';
import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomBytes, randomUUID } from 'node:crypto';
import argon2 from 'argon2';
import pg from 'pg';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.factory.js';

const username = process.env.E2E_ADMIN_USERNAME;
const password = process.env.E2E_ADMIN_PASSWORD;
if (!username || !password || password.length < 12)
  throw new Error('E2E admin credentials are required');
const port = 55800 + Math.floor(Math.random() * 300);
const directory = join(tmpdir(), `version-platform-e2e-${randomUUID()}`);
const adminPassword = randomBytes(24).toString('base64url');
const runtimePassword = randomBytes(24).toString('base64url');
const migratorPassword = randomBytes(24).toString('base64url');
const embedded = new EmbeddedPostgres({
  databaseDir: directory,
  user: 'postgres',
  password: adminPassword,
  port,
  persistent: false,
  autoRehydrateSymlinks: true,
  onLog: () => undefined,
});
let app: Awaited<ReturnType<typeof NestFactory.create>> | undefined;
let adminDb: pg.Client | undefined;

async function role(client: pg.Client, name: string, value: string): Promise<void> {
  const result = await client.query<{ format: string }>(
    "SELECT format('CREATE ROLE ' || quote_ident($1::text) || ' LOGIN PASSWORD %L', $2::text) AS format",
    [name, value],
  );
  await client.query(result.rows[0]!.format);
}

async function shutdown(): Promise<void> {
  await app?.close();
  await adminDb?.end();
  await embedded.stop();
  await rm(directory, { recursive: true, force: true });
}

try {
  await embedded.initialise();
  await embedded.start();
  adminDb = new pg.Client({
    connectionString: `postgresql://postgres:${adminPassword}@127.0.0.1:${port}/postgres`,
  });
  await adminDb.connect();
  await role(adminDb, 'version_app', runtimePassword);
  await role(adminDb, 'version_migrator', migratorPassword);
  await adminDb.query('GRANT CREATE ON DATABASE postgres TO version_migrator');
  await adminDb.query('GRANT CREATE ON SCHEMA public TO version_migrator');
  const migrator = new pg.Client({
    connectionString: `postgresql://version_migrator:${migratorPassword}@127.0.0.1:${port}/postgres`,
  });
  await migrator.connect();
  await migrator.query(
    await readFile(
      new URL('../src/database/migrations/001-initial-schema.sql', import.meta.url),
      'utf8',
    ),
  );
  await migrator.end();
  process.env.DATABASE_URL = `postgresql://version_app:${runtimePassword}@127.0.0.1:${port}/postgres`;
  process.env.WEB_ORIGIN = 'http://127.0.0.1:5173';
  process.env.COOKIE_SECURE = 'false';
  process.env.PORT = '3000';
  const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
  await adminDb.query(
    "INSERT INTO users (username,display_name,password_hash,platform_role) VALUES ($1,'验收管理员',$2,'admin')",
    [username, passwordHash],
  );
  app = await NestFactory.create(AppModule, { cors: false, logger: false });
  configureApp(app);
  await app.listen(3000, '127.0.0.1');
  console.log('Self-contained E2E API is ready');
} catch {
  await shutdown();
  console.error('Self-contained E2E environment failed to start');
  process.exit(1);
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    void shutdown().finally(() => process.exit(0));
  });
}
