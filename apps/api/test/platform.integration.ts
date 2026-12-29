import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import EmbeddedPostgres from 'embedded-postgres';
import { NestFactory } from '@nestjs/core';
import type { INestApplication } from '@nestjs/common';
import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomBytes, randomUUID } from 'node:crypto';
import argon2 from 'argon2';
import pg from 'pg';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.factory.js';

pg.types.setTypeParser(1082, (value: string) => value);
const ORIGIN = 'https://version-platform.test';
const password = `Test-${randomBytes(18).toString('base64url')}-aA1`;
const port = 55400 + Math.floor(Math.random() * 300);
const directory = join(tmpdir(), `version-platform-${randomUUID()}`);
const adminPassword = randomBytes(24).toString('base64url');
const runtimePassword = randomBytes(24).toString('base64url');
const migratorPassword = randomBytes(24).toString('base64url');
let embedded: EmbeddedPostgres;
let app: INestApplication;
let adminDb: pg.Client;
const agents: Record<string, ReturnType<typeof request.agent>> = {};
const users: Record<string, { id: string; lockVersion: number }> = {};
let application: any;
let version: any;

async function createRole(client: pg.Client, name: string, rolePassword: string): Promise<void> {
  const sql = await client.query<{ format: string }>(
    "SELECT format('CREATE ROLE ' || quote_ident($1::text) || ' LOGIN PASSWORD %L', $2::text) AS format",
    [name, rolePassword],
  );
  await client.query(sql.rows[0]!.format);
}

async function login(username: string): Promise<ReturnType<typeof request.agent>> {
  const agent = request.agent(app.getHttpServer());
  const response = await agent
    .post('/api/v1/auth/login')
    .set('Origin', ORIGIN)
    .send({ username, password });
  expect(response.status).toBe(200);
  agents[username] = agent;
  return agent;
}

function write(
  agent: ReturnType<typeof request.agent>,
  method: string,
  path: string,
  body?: unknown,
) {
  return agent[method.toLowerCase() as 'post'](path)
    .set('Origin', ORIGIN)
    .send(body ?? {});
}

beforeAll(async () => {
  embedded = new EmbeddedPostgres({
    databaseDir: directory,
    user: 'postgres',
    password: adminPassword,
    port,
    persistent: false,
    autoRehydrateSymlinks: true,
    onLog: () => undefined,
  });
  await embedded.initialise();
  await embedded.start();
  adminDb = new pg.Client({
    connectionString: `postgresql://postgres:${adminPassword}@127.0.0.1:${port}/postgres`,
  });
  await adminDb.connect();
  await createRole(adminDb, 'version_app', runtimePassword);
  await createRole(adminDb, 'version_migrator', migratorPassword);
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
  process.env.WEB_ORIGIN = ORIGIN;
  process.env.COOKIE_SECURE = 'false';
  process.env.NODE_ENV = 'test';
  process.env.LOGIN_RATE_LIMIT_PER_MINUTE = '1000';
  const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
  for (const [username, platformRole] of [
    ['admin', 'admin'],
    ['owner', 'member'],
    ['maintainer', 'member'],
    ['viewer', 'member'],
    ['outsider', 'member'],
  ] as const) {
    const result = await adminDb.query(
      'INSERT INTO users (username,display_name,password_hash,platform_role) VALUES ($1,$2,$3,$4) RETURNING id,lock_version',
      [username, username, passwordHash, platformRole],
    );
    users[username] = { id: result.rows[0].id, lockVersion: result.rows[0].lock_version };
  }
  app = await NestFactory.create(AppModule, { cors: false, logger: ['error'] });
  configureApp(app);
  await app.init();
});

afterAll(async () => {
  await app?.close();
  await adminDb?.end();
  await embedded?.stop();
  await rm(directory, { recursive: true, force: true });
});

describe('version platform PostgreSQL integration', () => {
  it('requires authentication and issues a hardened session cookie', async () => {
    const anonymous = await request(app.getHttpServer()).get('/api/v1/versions');
    expect(anonymous.status).toBe(401);
    const wrongOrigin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('Origin', 'https://attacker.invalid')
      .send({ username: 'admin', password });
    expect(wrongOrigin.status).toBe(403);
    expect(wrongOrigin.body.code).toBe('ORIGIN_REJECTED');
    const failed = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('Origin', ORIGIN)
      .send({ username: 'admin', password: 'incorrect-password' });
    expect(failed.status).toBe(401);
    await login('admin');
    const session = await agents.admin!.get('/api/v1/auth/session');
    expect(session.body.user.username).toBe('admin');
    const loginAgain = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('Origin', ORIGIN)
      .send({ username: 'admin', password });
    expect(loginAgain.headers['set-cookie']?.[0]).toContain('HttpOnly');
    expect(loginAgain.headers['set-cookie']?.[0]).toContain('SameSite=Strict');
    expect(
      (await adminDb.query('SELECT octet_length(token_hash) AS length FROM auth_sessions')).rows[0]
        .length,
    ).toBe(32);
  });

  it('creates applications atomically, rejects duplicates and manages members', async () => {
    const invalid = await write(agents.admin!, 'post', '/api/v1/applications', {
      appKey: 'order',
      name: '订单服务',
      owners: [],
    });
    expect(invalid.status).toBe(422);
    const created = await write(agents.admin!, 'post', '/api/v1/applications', {
      appKey: ' order-service ',
      name: '订单服务',
      description: '订单核心链路',
      owners: [users.owner!.id],
    });
    expect(created.status).toBe(201);
    expect(created.body.appKey).toBe('order-service');
    expect(created.body.owners).toHaveLength(1);
    application = created.body;
    const duplicate = await write(agents.admin!, 'post', '/api/v1/applications', {
      appKey: 'order-service',
      name: '重复应用',
      owners: [users.owner!.id],
    });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.code).toBe('APP_KEY_CONFLICT');
    await login('owner');
    await login('maintainer');
    await login('viewer');
    await login('outsider');
    for (const [userId, role] of [
      [users.maintainer!.id, 'maintainer'],
      [users.viewer!.id, 'viewer'],
    ]) {
      const member = await write(
        agents.owner!,
        'put',
        `/api/v1/applications/${application.id}/members/${userId}`,
        { role },
      );
      expect(member.status).toBe(200);
    }
    const lastOwner = await write(
      agents.owner!,
      'put',
      `/api/v1/applications/${application.id}/members/${users.owner!.id}`,
      { role: 'viewer', lockVersion: 1 },
    );
    expect(lastOwner.status).toBe(409);
    expect(lastOwner.body.code).toBe('LAST_APPLICATION_OWNER');
    const audits = await adminDb.query(
      "SELECT count(*)::int AS count FROM audit_events WHERE application_id=$1 AND scope='business'",
      [application.id],
    );
    expect(audits.rows[0].count).toBe(4);
  });

  it('enforces version validation, uniqueness, optimistic locking and date side effects', async () => {
    const created = await write(agents.maintainer!, 'post', '/api/v1/versions', {
      applicationId: application.id,
      versionNumber: ' 1.0.0 ',
      ownerId: users.maintainer!.id,
      changeSummary: '支付重复提交修复',
      plannedReleaseDate: '2026-12-30',
    });
    expect(created.status).toBe(201);
    expect(created.body.versionNumber).toBe('1.0.0');
    expect(created.body.status).toBe('unpublished');
    expect(created.body.actualReleaseDate).toBeNull();
    version = created.body;
    const duplicate = await write(agents.maintainer!, 'post', '/api/v1/versions', {
      applicationId: application.id,
      versionNumber: '1.0.0',
      ownerId: users.maintainer!.id,
      changeSummary: '重复',
    });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.fieldErrors.versionNumber).toBeTruthy();
    const missingDate = await write(agents.maintainer!, 'post', '/api/v1/versions', {
      applicationId: application.id,
      versionNumber: '2.0.0',
      ownerId: users.owner!.id,
      status: 'published',
      changeSummary: '发布',
    });
    expect(missingDate.status).toBe(422);
    const published = await write(agents.maintainer!, 'post', '/api/v1/versions', {
      applicationId: application.id,
      versionNumber: '2.0.0',
      ownerId: users.owner!.id,
      status: 'published',
      changeSummary: '支付正式版本',
      plannedReleaseDate: '2026-12-28',
      actualReleaseDate: '2026-12-29',
    });
    expect(published.status).toBe(201);
    expect(published.body.actualReleaseDate).toBe('2026-12-29');
    const firstEdit = await write(agents.maintainer!, 'patch', `/api/v1/versions/${version.id}`, {
      versionNumber: version.versionNumber,
      ownerId: version.owner.id,
      status: version.status,
      changeSummary: '修复支付重复提交问题',
      plannedReleaseDate: version.plannedReleaseDate,
      lockVersion: version.lockVersion,
    });
    expect(firstEdit.status).toBe(200);
    const staleEdit = await write(agents.owner!, 'patch', `/api/v1/versions/${version.id}`, {
      versionNumber: version.versionNumber,
      ownerId: version.owner.id,
      status: version.status,
      changeSummary: '不应覆盖',
      plannedReleaseDate: version.plannedReleaseDate,
      lockVersion: 1,
    });
    expect(staleEdit.status).toBe(409);
    expect(staleEdit.body.code).toBe('CONCURRENT_MODIFICATION');
    const unpublished = await write(
      agents.owner!,
      'patch',
      `/api/v1/versions/${published.body.id}`,
      {
        versionNumber: '2.0.0',
        ownerId: users.owner!.id,
        status: 'unpublished',
        changeSummary: '支付正式版本',
        plannedReleaseDate: '2026-12-28',
        actualReleaseDate: '2026-12-29',
        lockVersion: published.body.lockVersion,
      },
    );
    expect(unpublished.status).toBe(200);
    expect(unpublished.body.actualReleaseDate).toBeNull();
    const history = await agents.viewer!.get(`/api/v1/versions/${published.body.id}/audit`);
    expect(history.body.items[0].changes.actualReleaseDate.before).toBe('2026-12-29');
    expect(history.body.items[0].changes.actualReleaseDate.after).toBeNull();
    version = firstEdit.body;
  });

  it('keeps deprecated versions unique and restores them with date rules', async () => {
    const deprecated = await write(agents.owner!, 'patch', `/api/v1/versions/${version.id}`, {
      versionNumber: version.versionNumber,
      ownerId: version.owner.id,
      status: 'deprecated',
      changeSummary: version.changeSummary,
      plannedReleaseDate: version.plannedReleaseDate,
      lockVersion: version.lockVersion,
    });
    expect(deprecated.status).toBe(200);
    expect(deprecated.body.status).toBe('deprecated');
    const duplicate = await write(agents.maintainer!, 'post', '/api/v1/versions', {
      applicationId: application.id,
      versionNumber: version.versionNumber,
      ownerId: users.owner!.id,
      changeSummary: '已废弃版本仍占用版本号',
    });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.code).toBe('VERSION_NUMBER_CONFLICT');
    const restored = await write(agents.owner!, 'patch', `/api/v1/versions/${version.id}`, {
      versionNumber: version.versionNumber,
      ownerId: version.owner.id,
      status: 'unpublished',
      changeSummary: version.changeSummary,
      plannedReleaseDate: version.plannedReleaseDate,
      actualReleaseDate: '2026-12-29',
      lockVersion: deprecated.body.lockVersion,
    });
    expect(restored.status).toBe(200);
    expect(restored.body.status).toBe('unpublished');
    expect(restored.body.actualReleaseDate).toBeNull();
    const history = await agents.viewer!.get(`/api/v1/versions/${version.id}/audit`);
    expect(history.body.items.some((event: any) => event.action === 'deprecate')).toBe(true);
    expect(history.body.items.some((event: any) => event.action === 'restore')).toBe(true);
    version = restored.body;
  });

  it('isolates reads, combines filters and records denied writes separately', async () => {
    const denied = await write(agents.viewer!, 'patch', `/api/v1/versions/${version.id}`, {
      versionNumber: version.versionNumber,
      ownerId: version.owner.id,
      status: version.status,
      changeSummary: '越权修改',
      plannedReleaseDate: version.plannedReleaseDate,
      lockVersion: version.lockVersion,
    });
    expect(denied.status).toBe(403);
    const business = await agents.viewer!.get(`/api/v1/versions/${version.id}/audit`);
    expect(business.body.items.some((event: any) => event.result === 'denied')).toBe(false);
    const security = await agents.admin!.get('/api/v1/admin/security-audit?objectType=version');
    expect(
      security.body.items.some(
        (event: any) => event.actor.id === users.viewer!.id && event.objectId === version.id,
      ),
    ).toBe(true);
    const filtered = await agents.maintainer!.get(
      `/api/v1/versions?applicationId=${application.id}&status=unpublished&keyword=${encodeURIComponent('支付')}&sortBy=plannedReleaseDate&sortOrder=asc`,
    );
    expect(filtered.status).toBe(200);
    expect(filtered.body.total).toBe(2);
    expect(
      filtered.body.items.every(
        (item: any) => item.applicationId === application.id && item.status === 'unpublished',
      ),
    ).toBe(true);
    const outsider = await agents.outsider!.get('/api/v1/versions');
    expect(outsider.body.total).toBe(0);
    const forbiddenDetail = await agents.outsider!.get(`/api/v1/versions/${version.id}`);
    expect(forbiddenDetail.status).toBe(403);
    expect(JSON.stringify(forbiddenDetail.body)).not.toContain('支付');
  });

  it('rejects direct application edits for every non-administrator role', async () => {
    for (const username of ['owner', 'maintainer', 'viewer', 'outsider']) {
      const response = await write(
        agents[username]!,
        'patch',
        `/api/v1/applications/${application.id}`,
        { name: '越权修改应用', description: '不应保存', lockVersion: application.lockVersion },
      );
      expect(response.status).toBe(403);
      expect(response.body.code).toBe('FORBIDDEN');
    }
    const current = await agents.admin!.get(`/api/v1/applications/${application.id}`);
    expect(current.body.name).toBe('订单服务');
    expect(current.body.description).toBe('订单核心链路');
  });

  it('combines owner and release-date filters with stable pagination', async () => {
    const published = await write(agents.maintainer!, 'post', '/api/v1/versions', {
      applicationId: application.id,
      versionNumber: '4.0.0',
      ownerId: users.owner!.id,
      status: 'published',
      changeSummary: '筛选与分页验收版本',
      plannedReleaseDate: '2026-12-27',
      actualReleaseDate: '2026-12-29',
    });
    expect(published.status).toBe(201);
    const filtered = await agents.viewer!.get(
      `/api/v1/versions?applicationId=${application.id}&ownerId=${users.owner!.id}&actualReleasedFrom=2026-12-29&actualReleasedTo=2026-12-29`,
    );
    expect(filtered.status).toBe(200);
    expect(filtered.body.total).toBe(1);
    expect(filtered.body.items[0].id).toBe(published.body.id);
    const firstPage = await agents.viewer!.get(
      `/api/v1/versions?applicationId=${application.id}&sortBy=plannedReleaseDate&sortOrder=asc&page=1&pageSize=2`,
    );
    const secondPage = await agents.viewer!.get(
      `/api/v1/versions?applicationId=${application.id}&sortBy=plannedReleaseDate&sortOrder=asc&page=2&pageSize=2`,
    );
    expect(firstPage.body.total).toBe(3);
    expect(firstPage.body.items).toHaveLength(2);
    expect(secondPage.body.page).toBe(2);
    expect(secondPage.body.items).toHaveLength(1);
    expect(secondPage.body.items[0].id).toBe(version.id);
    expect([...firstPage.body.items, ...secondPage.body.items].map((item: any) => item.id)).toEqual(
      [published.body.id, expect.any(String), version.id],
    );
  });

  it('validates links, preserves removal history and never needs the remote target', async () => {
    const invalid = await write(
      agents.maintainer!,
      'post',
      `/api/v1/versions/${version.id}/links`,
      { name: '构建记录', type: 'build', url: 'file:///tmp/build' },
    );
    expect(invalid.status).toBe(422);
    const created = await write(
      agents.maintainer!,
      'post',
      `/api/v1/versions/${version.id}/links`,
      { name: '构建记录', type: 'build', url: 'http://127.0.0.1:9/unreachable' },
    );
    expect(created.status).toBe(201);
    const conflict = await write(
      agents.maintainer!,
      'patch',
      `/api/v1/versions/${version.id}/links/${created.body.id}`,
      { name: '构建记录', type: 'build', url: 'https://example.com/build/1', lockVersion: 99 },
    );
    expect(conflict.status).toBe(409);
    const removed = await write(
      agents.maintainer!,
      'delete',
      `/api/v1/versions/${version.id}/links/${created.body.id}?lockVersion=${created.body.lockVersion}`,
    );
    expect(removed.status).toBe(204);
    const history = await agents.maintainer!.get(`/api/v1/versions/${version.id}/audit`);
    const removal = history.body.items.find((event: any) => event.action === 'remove_link');
    expect(removal.changes.link.before.url).toBe('http://127.0.0.1:9/unreachable');
  });

  it('applies role downgrades immediately and serializes writes with archival', async () => {
    const downgraded = await write(
      agents.owner!,
      'put',
      `/api/v1/applications/${application.id}/members/${users.maintainer!.id}`,
      { role: 'viewer', lockVersion: 1 },
    );
    expect(downgraded.status).toBe(200);
    const denied = await write(agents.maintainer!, 'post', '/api/v1/versions', {
      applicationId: application.id,
      versionNumber: '3.0.0',
      ownerId: users.owner!.id,
      changeSummary: '降级后写入',
    });
    expect(denied.status).toBe(403);
    await adminDb.query('BEGIN');
    await adminDb.query('SELECT id FROM applications WHERE id=$1 FOR UPDATE', [application.id]);
    let settled = false;
    const pending = write(agents.owner!, 'post', '/api/v1/versions', {
      applicationId: application.id,
      versionNumber: '3.0.0',
      ownerId: users.owner!.id,
      changeSummary: '与归档竞争',
    });
    void pending.then(() => {
      settled = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(settled).toBe(false);
    await adminDb.query(
      'UPDATE applications SET archived_at=now(),archived_by=$2,lock_version=lock_version+1 WHERE id=$1',
      [application.id, users.admin!.id],
    );
    await adminDb.query('COMMIT');
    const blocked = await pending;
    expect(blocked.status).toBe(409);
    expect(blocked.body.code).toBe('APPLICATION_ARCHIVED');
    const current = await agents.admin!.get(`/api/v1/applications/${application.id}`);
    expect(current.status).toBe(200);
    const unarchived = await write(
      agents.admin!,
      'post',
      `/api/v1/applications/${application.id}/unarchive`,
      { lockVersion: current.body.lockVersion },
    );
    expect(unarchived.status).toBe(200);
    const restored = await write(agents.owner!, 'post', '/api/v1/versions', {
      applicationId: application.id,
      versionNumber: '3.0.0',
      ownerId: users.owner!.id,
      changeSummary: '取消归档后写入',
    });
    expect(restored.status).toBe(201);
  });

  it('revokes disabled users and enforces append-only runtime database privileges', async () => {
    const disabled = await write(agents.admin!, 'patch', `/api/v1/users/${users.maintainer!.id}`, {
      status: 'disabled',
      lockVersion: users.maintainer!.lockVersion,
    });
    expect(disabled.status).toBe(200);
    expect((await agents.maintainer!.get('/api/v1/versions')).status).toBe(401);
    const runtime = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await runtime.connect();
    try {
      await expect(
        runtime.query('UPDATE audit_events SET action=$1', ['tamper']),
      ).rejects.toMatchObject({ code: '42501' });
      await expect(runtime.query('DELETE FROM audit_events')).rejects.toMatchObject({
        code: '42501',
      });
      await expect(runtime.query('TRUNCATE audit_events')).rejects.toMatchObject({ code: '42501' });
      await expect(runtime.query('DELETE FROM versions')).rejects.toMatchObject({ code: '42501' });
      const forbiddenField = await write(agents.owner!, 'patch', `/api/v1/versions/${version.id}`, {
        applicationId: randomUUID(),
        versionNumber: '1.0.0',
        ownerId: users.owner!.id,
        status: 'unpublished',
        changeSummary: '跨应用',
        lockVersion: version.lockVersion,
      });
      expect(forbiddenField.status).toBe(422);
    } finally {
      await runtime.end();
    }
  });

  it('rolls back business and denied writes when audit insertion is unavailable', async () => {
    await adminDb.query('REVOKE INSERT ON audit_events FROM version_app');
    try {
      const created = await write(agents.owner!, 'post', '/api/v1/versions', {
        applicationId: application.id,
        versionNumber: '5.0.0',
        ownerId: users.owner!.id,
        changeSummary: '审计失败必须回滚',
      });
      expect(created.status).toBe(500);
      expect(created.body.code).toBe('AUDIT_WRITE_FAILED');
      expect(
        (
          await adminDb.query(
            'SELECT count(*)::int AS count FROM versions WHERE application_id=$1 AND version_number=$2',
            [application.id, '5.0.0'],
          )
        ).rows[0].count,
      ).toBe(0);
      const before = await adminDb.query(
        'SELECT change_summary,lock_version FROM versions WHERE id=$1',
        [version.id],
      );
      const denied = await write(agents.viewer!, 'patch', `/api/v1/versions/${version.id}`, {
        versionNumber: version.versionNumber,
        ownerId: version.owner.id,
        status: version.status,
        changeSummary: '拒绝审计失败也不能修改',
        plannedReleaseDate: version.plannedReleaseDate,
        lockVersion: version.lockVersion,
      });
      expect(denied.status).toBe(500);
      expect(denied.body.code).toBe('AUDIT_WRITE_FAILED');
      const after = await adminDb.query(
        'SELECT change_summary,lock_version FROM versions WHERE id=$1',
        [version.id],
      );
      expect(after.rows[0]).toEqual(before.rows[0]);
    } finally {
      await adminDb.query('GRANT INSERT ON audit_events TO version_app');
    }
  });
});
