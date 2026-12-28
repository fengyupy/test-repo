---
spec_id: version-management-platform-mvp
title: 版本管理平台 MVP
status: ready_for_review
template_id: technical-design
schema_version: 1
linked_spec: 版本管理平台需求说明/prd-spec.md
baseline_design: none
depends_on_designs: []
supersedes_designs: []
created_at: 2026-12-28T11:37:01Z
updated_at: 2026-12-28T11:37:01Z
---

# Design: 版本管理平台 MVP

> Spec 回答 What/Why，Design 回答 How。上游需求标识 `REQ-001`～`REQ-007` 与开放项 `OQ-001`～`OQ-004` 沿用，不重新编号。
>
> 输入：`artifacts/需求规划/版本管理平台需求说明/prd-spec.md`（同步版本 1）及同目录 `requirement-clarification.md`。若本文与 Spec 冲突，以 Spec 为准。
>
> 已确认基线：当前 `fengyupy/test-repo` 新建独立平台；React + NestJS + PostgreSQL；内网单机 Docker Compose；平台内置内部账户；版本与审计 MVP 全量保留、不自动清理。
>
> 权限澄清：应用名称和描述仅平台管理员可修改；应用负责人可管理本应用成员和版本，但不能修改基础资料或归档状态。此结论用于统一上游 `REQ-001.5` 与 `REQ-006.3` 的冲突。
>
> 本文中的目录、接口、页面和 SQL 均为规划交付内容，不表示业务代码已实现。

# 1. 方案概述

在空仓库中建立 TypeScript 单仓库：`apps/web` 提供 React 桌面 Web SPA，`apps/api` 提供 NestJS 模块化单体 REST 服务，PostgreSQL 保存账户、应用、版本、外链、成员授权、会话和审计数据。浏览器只访问同源 Nginx 入口，Nginx 托管静态资源并将 `/api` 反向代理到 API；PostgreSQL 不暴露宿主机端口。

所有写操作由 API 在数据库事务内重新执行身份、应用归档状态、应用级角色、字段和状态校验，并在同一事务中写业务数据与成功审计；权限拒绝审计在业务事务回滚后独立保存。版本唯一性由数据库约束兜底，编辑通过 `lock_version` 乐观锁防止静默覆盖。MVP 不引入微服务、消息队列、缓存、外部身份提供方、外部链接抓取或自动清理任务。

## 1.1 影响范围

| 模块 / 层 | 文件或目录 | 改动说明 | 关联需求 |
|-----------|------------|----------|----------|
| Web 页面 | `apps/web/src/` | 新增登录、应用、版本、审计和内置账户管理页面 | REQ-001～REQ-007 |
| API 接口 | `apps/api/src/modules/` | 新增认证、用户、应用、成员、版本、外链、审计模块 | REQ-001～REQ-007 |
| 服务逻辑 | `apps/api/src/modules/*/application/` | 事务、唯一性、状态、权限、并发与异常处理 | REQ-001～REQ-007 |
| 数据模型 | `apps/api/src/database/migrations/` | 新增 7 类业务表及约束、索引、审计防篡改触发器 | REQ-001～REQ-007 |
| 存储 / 数据库 | PostgreSQL 16 | 单库持久化；业务数据与审计全量保留，无 TTL | REQ-002～REQ-007 |
| 外部依赖 | 无新增业务外部依赖 | 外链仅由浏览器打开，服务端不访问目标站点 | REQ-005 |
| 配置 / 部署 | `deploy/`、`docker-compose.yml` | Web、API、DB 三容器；同源 Cookie；内网 HTTPS 代理接入 | REQ-006、NFR |

## 1.2 关键决策

- **模块化单体而非微服务**：当前是空仓库 MVP，应用、版本和审计强事务关联；单进程 NestJS 可降低部署与运维成本，模块边界仍保留后续拆分可能。
- **PostgreSQL 强约束与事务**：版本号唯一、状态日期约束、乐观锁和业务审计必须在数据库层兜底，不能只依赖 DTO 校验。
- **同源 HttpOnly 会话而非浏览器持有 JWT**：登录后签发高熵随机令牌，数据库仅保存 SHA-256 哈希；Cookie 设置 `HttpOnly; Secure; SameSite=Strict; Path=/`，写请求同时校验 `Origin` 与 JSON Content-Type。会话不缓存应用角色，后续请求实时读取账户状态和授权。
- **内置账户仅支持管理员开通、重置和停用**：不开放自助注册；首个管理员通过交互式 CLI 创建，密码从标准输入读取，不使用固定默认凭据，不写入命令参数、日志或仓库。
- **业务审计与拒绝审计同表分域**：`business` 域展示成功的前后值；`security` 域保存权限拒绝，只供平台管理员查看，不混入版本内容历史。
- **权限冲突按本轮澄清收敛**：应用资料编辑和归档仅平台管理员；应用负责人只管理本应用成员、版本和外链，避免两条 Spec 规则导致前后端授权不一致。
- **审计追加写**：运行时数据库角色无审计 `UPDATE/DELETE/TRUNCATE` 权限，并以触发器阻止普通误操作；业务变更与成功审计同事务，审计失败则业务变更失败。
- **编辑使用乐观锁**：应用、版本、外链和授权记录均带 `lock_version`；版本更新必须提交读取时版本号，原子更新失败返回并发冲突。
- **归档和授权变更与版本写入串行化**：版本写事务对应用行加 `FOR SHARE` 锁；归档、取消归档及成员变更加 `FOR UPDATE` 锁，避免归档或角色降级与在途写入交错。
- **全量保留但不无限保留认证临时数据**：版本、应用、成员和审计不做自动删除；登录会话可过期、撤销，会话清理不属于业务审计删除。外链允许按 Spec 移除，但移除内容保留在审计中。
- **列表采用稳定排序和分页**：默认 `updated_at DESC, id DESC`，页大小默认 20、最大 100；查询排序字段使用白名单，所有条件参数化。容量和时延目标尚无使用规模证据，不虚设 SLA。

# 2. 实现设计

## 2.1 文件清单

以下为规划新增文件/目录；研发阶段可按相同职责拆分实现，但不得绕过权限、事务和审计约束。

| 文件路径 | 新增/修改 | 职责 |
|----------|-----------|------|
| `package.json`、`pnpm-workspace.yaml`、`tsconfig.base.json` | 新增 | pnpm 单仓库、统一 TypeScript 与脚本 |
| `apps/web/src/main.tsx`、`app/router.tsx` | 新增 | SPA 入口、路由与登录守卫 |
| `apps/web/src/app/providers.tsx` | 新增 | 查询缓存、会话、通知和错误边界 |
| `apps/web/src/components/` | 新增 | `AppShell`、`FilterBar`、`DataTable`、`StatusBadge`、`ConfirmDialog`、`PermissionGate` 等 |
| `apps/web/src/features/auth/` | 新增 | 登录、当前会话、未认证/无权限反馈 |
| `apps/web/src/features/applications/` | 新增 | 应用列表、详情、资料、归档、成员与历史 |
| `apps/web/src/features/versions/` | 新增 | 跨应用列表、版本表单、详情、状态、并发冲突处理 |
| `apps/web/src/features/external-links/` | 新增 | 外链编辑、协议校验、新标签安全打开 |
| `apps/web/src/features/audit/` | 新增 | 字段级前后值时间线、分页、失败/空态 |
| `apps/web/src/features/users/` | 新增 | 平台管理员开通、重置密码、停用内部账户 |
| `apps/web/src/styles/` | 新增 | 内部桌面工具样式；当前无产品 Design System，不宣称复用既有组件库 |
| `apps/api/src/main.ts`、`app.module.ts` | 新增 | API 引导、全局管道、Cookie/安全头、异常过滤 |
| `apps/api/src/common/database/` | 新增 | DataSource、事务助手、锁与分页约定 |
| `apps/api/src/common/security/` | 新增 | 认证守卫、应用授权、`Origin` 校验、密码散列、安全日志脱敏 |
| `apps/api/src/modules/auth/` | 新增 | 登录、退出、当前会话、令牌哈希与过期撤销 |
| `apps/api/src/modules/users/` | 新增 | 内置账户与平台管理员管理 |
| `apps/api/src/modules/applications/` | 新增 | 应用资料、负责人、归档与成员授权 |
| `apps/api/src/modules/versions/` | 新增 | 版本 CRUD（不含删除）、查询、状态与乐观锁 |
| `apps/api/src/modules/external-links/` | 新增 | 版本外链新增、编辑、移除与 URL 校验 |
| `apps/api/src/modules/audit/` | 新增 | 业务/安全审计写入与分页查询 |
| `apps/api/src/database/migrations/001-initial-schema.ts` | 新增 | 执行本文 2.3 的初始 SQL，不带自动回滚生产数据逻辑 |
| `apps/api/src/cli/bootstrap-admin.ts` | 新增 | 交互式创建首个管理员，禁止回显和记录密码 |
| `packages/contracts/src/` | 新增 | DTO、枚举、错误码和字段约束的共享类型；服务端仍独立校验 |
| `deploy/nginx.conf`、`deploy/postgres/` | 新增 | 同源代理、安全头、数据库初始化/备份脚本说明 |
| `docker-compose.yml`、`.env.example` | 新增 | 三容器编排和非敏感配置样例；不提交真实 `.env` |
| `apps/api/test/`、`apps/web/tests/` | 新增 | 单元、数据库集成、组件与浏览器端到端验证 |

### 页面与路由

| 路由 | 页面 | 关键行为 |
|------|------|----------|
| `/login` | 登录 | 通用失败提示；成功回到原目标或应用列表 |
| `/applications` | 应用列表 | 仅显示可访问应用；管理员可创建；包含归档状态和版本数 |
| `/applications/:appId` | 应用详情 | 资料、版本入口、成员、历史按角色显示；归档只读提示 |
| `/versions` | 跨应用版本列表 | 关键词、应用、状态、负责人、实际发布日期筛选；排序分页 |
| `/versions/:versionId` | 版本详情 | 资料、外链、修改历史；无永久删除或发布执行入口 |
| `/versions/:versionId/edit` | 编辑版本 | 携带 `lockVersion`；保留失败输入；冲突需查看最新后确认 |
| `/admin/users` | 内部账户 | 仅平台管理员；创建、重置密码、停用，不提供物理删除 |

列表筛选、排序、页码写入 URL 查询参数；进入详情时保留来源 URL，显式返回和浏览器后退均恢复上下文。加载中使用局部 Skeleton/进度提示；加载失败提供重试且不将旧数据标记为新结果；筛选无结果保留条件并提供清空；无权限页面不展示目标内容。`PermissionGate` 只控制可见性，不能替代 API 授权。

## 2.2 数据模型

Spec 未定义独立 `FIELD-*` 标识，因此本表追踪到原有 REQ，不虚构字段编号。所有时间戳使用 `timestamptz`；计划/实际发布日期使用不含时区的 `date`，API 格式为 `YYYY-MM-DD`，避免按 UTC 转换造成日期偏移。

| 对象 / 表 | 关键字段 | 类型 / 约束 | 说明 | 关联需求 |
|-----------|----------|-------------|------|----------|
| `users` | `id`、`username`、`display_name`、`password_hash`、`status`、`platform_role` | UUID、文本、枚举 | 内置账户；停用不删除；用户名去空白后唯一 | REQ-006、REQ-007 |
| `auth_sessions` | `id`、`user_id`、`token_hash`、`expires_at`、`revoked_at` | UUID、BYTEA、时间戳 | Cookie 原始令牌只出现一次，DB 保存哈希 | REQ-006 |
| `applications` | `app_key`、名称、描述、`archived_at/by`、`lock_version` | UUID 主键、`app_key` 唯一 | 标识创建后不可改；归档保留历史 | REQ-001 |
| `application_members` | `application_id`、`user_id`、`role`、`lock_version` | 联合主键、角色枚举 | 每用户每应用一个角色；至少一名 owner 由事务保证 | REQ-001、REQ-006 |
| `versions` | `application_id`、`version_number`、`status`、负责人、说明、日期、`lock_version` | `(application_id, version_number)` 唯一 | 已废弃也占用版本号；不提供 DELETE | REQ-002～REQ-004 |
| `external_links` | `version_id`、名称、类型、URL、`lock_version` | 类型 CHECK、协议基础 CHECK | 完整 URL 由应用解析校验；允许移除并写审计 | REQ-005 |
| `audit_events` | 操作者、应用、对象、动作、域、结果、`changes`、`request_id` | UUID、JSONB、追加写 | 成功变更与权限拒绝分域；普通业务不可改删 | REQ-007 |

字段约束：

- `app_key`、版本号保存前执行 `trim`；二者均不强制 SemVer，也不额外做大小写归一。数据库唯一性按 trim 后原值精确匹配。
- 应用名、展示名、版本号、外链名称等空字符串按空白后为空处理；变更说明必须包含非空白内容。
- 版本状态持久化为 `unpublished / published / deprecated`，界面映射“未发布 / 已发布 / 已废弃”。应用角色持久化为 `owner / maintainer / viewer`。
- `published` 必须有 `actual_release_date`；`unpublished` 必须为空；`deprecated` 对日期不做额外限制。恢复已废弃记录仍按目标状态校验。
- 所有外键默认 `ON DELETE RESTRICT`；版本/应用级联路径只允许在空库回滚 SQL 中删除，运行时角色无版本、应用、用户和审计删除权限。
- `audit_events.changes` 仅包含发生变化的字段，结构为 `{ "field": { "before": ..., "after": ... } }`；外链记录包含名称、类型、URL。禁止写入密码、密码散列、会话令牌、Cookie 或请求头。
- 业务审计的 `object_id` 必须非空；安全审计在集合级创建权限拒绝等尚无对象 ID 的场景允许为空，并在 `details` 中仅记录必要的动作和路由摘要，不记录无权读取的内容。

## 2.3 数据库变更

以下为 PostgreSQL 16 初始迁移的完整 SQL。迁移由专用 `version_migrator` 角色执行；运行时角色 `version_app` 由部署环境预先创建并通过环境变量提供凭据。SQL 不包含任何真实密码。

```sql
BEGIN;

CREATE TYPE user_status AS ENUM ('active', 'disabled');
CREATE TYPE platform_role AS ENUM ('member', 'admin');
CREATE TYPE application_role AS ENUM ('owner', 'maintainer', 'viewer');
CREATE TYPE version_status AS ENUM ('unpublished', 'published', 'deprecated');
CREATE TYPE external_link_type AS ENUM ('code', 'build', 'deployment', 'document', 'other');
CREATE TYPE audit_scope AS ENUM ('business', 'security');
CREATE TYPE audit_result AS ENUM ('success', 'denied');

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  username text NOT NULL UNIQUE,
  display_name text NOT NULL,
  password_hash text NOT NULL,
  status user_status NOT NULL DEFAULT 'active',
  platform_role platform_role NOT NULL DEFAULT 'member',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  lock_version integer NOT NULL DEFAULT 1,
  CONSTRAINT users_username_trimmed_ck CHECK (username = btrim(username) AND username <> ''),
  CONSTRAINT users_username_length_ck CHECK (char_length(username) BETWEEN 1 AND 64),
  CONSTRAINT users_display_name_ck CHECK (display_name = btrim(display_name) AND char_length(display_name) BETWEEN 1 AND 120),
  CONSTRAINT users_lock_version_ck CHECK (lock_version > 0)
);

CREATE TABLE auth_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  token_hash bytea NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  CONSTRAINT auth_sessions_expiry_ck CHECK (expires_at > created_at),
  CONSTRAINT auth_sessions_token_hash_ck CHECK (octet_length(token_hash) = 32)
);

CREATE INDEX auth_sessions_user_idx ON auth_sessions(user_id);
CREATE INDEX auth_sessions_expiry_idx ON auth_sessions(expires_at) WHERE revoked_at IS NULL;

CREATE TABLE applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  app_key text NOT NULL UNIQUE,
  name text NOT NULL,
  description text,
  archived_at timestamptz,
  archived_by uuid REFERENCES users(id) ON DELETE RESTRICT,
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  updated_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  lock_version integer NOT NULL DEFAULT 1,
  CONSTRAINT applications_key_ck CHECK (app_key = btrim(app_key) AND char_length(app_key) BETWEEN 1 AND 64),
  CONSTRAINT applications_name_ck CHECK (name = btrim(name) AND char_length(name) BETWEEN 1 AND 120),
  CONSTRAINT applications_archive_ck CHECK (
    (archived_at IS NULL AND archived_by IS NULL)
    OR (archived_at IS NOT NULL AND archived_by IS NOT NULL)
  ),
  CONSTRAINT applications_lock_version_ck CHECK (lock_version > 0)
);

CREATE INDEX applications_archived_idx ON applications(archived_at) WHERE archived_at IS NOT NULL;

CREATE TABLE application_members (
  application_id uuid NOT NULL REFERENCES applications(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  role application_role NOT NULL,
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  updated_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  lock_version integer NOT NULL DEFAULT 1,
  PRIMARY KEY (application_id, user_id),
  CONSTRAINT application_members_lock_version_ck CHECK (lock_version > 0)
);

CREATE INDEX application_members_user_idx ON application_members(user_id, application_id);
CREATE INDEX application_members_owner_idx ON application_members(application_id) WHERE role = 'owner';

CREATE TABLE versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES applications(id) ON DELETE RESTRICT,
  version_number text NOT NULL,
  status version_status NOT NULL DEFAULT 'unpublished',
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  change_summary text NOT NULL,
  planned_release_date date,
  actual_release_date date,
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  updated_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  lock_version integer NOT NULL DEFAULT 1,
  CONSTRAINT versions_number_ck CHECK (version_number = btrim(version_number) AND char_length(version_number) BETWEEN 1 AND 128),
  CONSTRAINT versions_summary_ck CHECK (btrim(change_summary) <> '' AND char_length(change_summary) <= 10000),
  CONSTRAINT versions_status_date_ck CHECK (
    (status = 'published' AND actual_release_date IS NOT NULL)
    OR (status = 'unpublished' AND actual_release_date IS NULL)
    OR status = 'deprecated'
  ),
  CONSTRAINT versions_lock_version_ck CHECK (lock_version > 0),
  CONSTRAINT versions_app_number_uq UNIQUE (application_id, version_number)
);

CREATE INDEX versions_updated_id_idx ON versions(updated_at DESC, id DESC);
CREATE INDEX versions_app_updated_id_idx ON versions(application_id, updated_at DESC, id DESC);
CREATE INDEX versions_owner_idx ON versions(owner_id);
CREATE INDEX versions_actual_release_idx ON versions(actual_release_date);
CREATE INDEX versions_status_idx ON versions(status);

CREATE TABLE external_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  version_id uuid NOT NULL REFERENCES versions(id) ON DELETE RESTRICT,
  name text NOT NULL,
  type external_link_type NOT NULL,
  url text NOT NULL,
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  updated_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  lock_version integer NOT NULL DEFAULT 1,
  CONSTRAINT external_links_name_ck CHECK (name = btrim(name) AND char_length(name) BETWEEN 1 AND 120),
  CONSTRAINT external_links_url_ck CHECK (char_length(url) BETWEEN 1 AND 2048 AND url ~* '^https?://'),
  CONSTRAINT external_links_lock_version_ck CHECK (lock_version > 0)
);

CREATE INDEX external_links_version_idx ON external_links(version_id, created_at, id);

CREATE TABLE audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope audit_scope NOT NULL,
  result audit_result NOT NULL,
  actor_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  application_id uuid REFERENCES applications(id) ON DELETE RESTRICT,
  object_type text NOT NULL,
  object_id uuid,
  action text NOT NULL,
  changes jsonb,
  details jsonb,
  request_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT audit_events_scope_result_ck CHECK (
    (scope = 'business' AND result = 'success')
    OR scope = 'security'
  ),
  CONSTRAINT audit_events_object_id_ck CHECK (scope = 'security' OR object_id IS NOT NULL),
  CONSTRAINT audit_events_object_type_ck CHECK (object_type IN ('user', 'application', 'application_member', 'version', 'external_link', 'auth_session')),
  CONSTRAINT audit_events_action_ck CHECK (action = btrim(action) AND char_length(action) BETWEEN 1 AND 64),
  CONSTRAINT audit_events_changes_object_ck CHECK (changes IS NULL OR jsonb_typeof(changes) = 'object'),
  CONSTRAINT audit_events_details_object_ck CHECK (details IS NULL OR jsonb_typeof(details) = 'object')
);

CREATE INDEX audit_events_business_object_idx
  ON audit_events(object_type, object_id, created_at DESC, id DESC)
  WHERE scope = 'business';
CREATE INDEX audit_events_application_idx
  ON audit_events(application_id, created_at DESC, id DESC);
CREATE INDEX audit_events_security_idx
  ON audit_events(created_at DESC, id DESC)
  WHERE scope = 'security';
CREATE INDEX audit_events_request_idx ON audit_events(request_id);

CREATE OR REPLACE FUNCTION reject_audit_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_events is append-only';
END;
$$;

CREATE TRIGGER audit_events_append_only_trg
BEFORE UPDATE OR DELETE ON audit_events
FOR EACH ROW EXECUTE FUNCTION reject_audit_mutation();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'version_app') THEN
    GRANT SELECT, INSERT, UPDATE ON users, auth_sessions, applications, application_members, versions, external_links TO version_app;
    GRANT DELETE ON application_members, external_links TO version_app;
    GRANT SELECT, INSERT ON audit_events TO version_app;
    REVOKE UPDATE, DELETE, TRUNCATE ON audit_events FROM version_app;
    REVOKE DELETE ON users, applications, versions FROM version_app;
  END IF;
END;
$$;

COMMIT;
```

兼容性与数据影响：

- 这是空平台的初始建表，不修改既有表、不迁移历史数据、不产生回填；MVP 明确不做批量导入。
- 唯一约束包含已废弃版本；重复提交由数据库串行化，服务捕获 `23505` 并返回明确冲突，不会出现重复记录。
- 日期状态约束确保任何写路径都不能保存“已发布但无实际日期”或“未发布但仍带实际日期”。
- `version_app` 只获得运行所需最小权限；迁移角色不用于 API 日常连接。数据库超级用户和迁移所有者属于受控运维账户，不能通过业务页面修改审计。
- 初始部署先在预发布空库执行本 SQL，再运行约束、权限和回滚演练；生产已有数据后禁止执行下述 DROP 回滚。

**回滚 SQL（仅限尚未写入业务数据的初始环境；会永久删除全部平台数据）**：

```sql
BEGIN;
DROP TABLE IF EXISTS audit_events, external_links, versions, application_members,
  applications, auth_sessions, users CASCADE;
DROP FUNCTION IF EXISTS reject_audit_mutation();
DROP TYPE IF EXISTS audit_result, audit_scope, external_link_type, version_status,
  application_role, platform_role, user_status;
COMMIT;
```

生产代码回滚时保留数据库并停止写入，不执行 DROP。上线前必须用 `pg_dump` 完成可恢复备份；若初始迁移在预发布失败，在事务外检查连接角色与扩展权限后整体重跑，事务失败不会留下半套结构。

## 2.4 接口变更

内部 REST 前缀统一为 `/api/v1`，不是对外公开 API/SDK。除登录外均要求有效会话；响应不包含密码散列、原始令牌或无权访问的数据。DTO 使用 `class-validator` 校验，数据库错误映射到稳定错误码。

| 接口 | 类型 | 请求变化 | 响应变化 | 权限 / 兼容性 |
|------|------|----------|----------|---------------|
| `POST /auth/login` | 新增 | `username,password` | 用户摘要、权限摘要；写 HttpOnly Cookie | 匿名；通用失败；限流 |
| `POST /auth/logout` | 新增 | 当前 Cookie | `204`；撤销会话并清 Cookie | 已认证 |
| `GET /auth/session` | 新增 | 当前 Cookie | 用户、平台角色、可访问应用摘要 | 已认证；每次实时查用户状态 |
| `GET /users` | 新增 | 分页、关键词 | 内部账户列表 | 平台管理员 |
| `POST /users` | 新增 | 用户名、姓名、初始密码、平台角色 | 用户摘要，不回传密码 | 平台管理员 |
| `PATCH /users/:id` | 新增 | 姓名、状态、平台角色、`lockVersion` | 更新后用户 | 平台管理员；停用同时撤销会话 |
| `PUT /users/:id/password` | 新增 | 新密码 | `204`；撤销该用户其他会话 | 平台管理员 |
| `GET /applications` | 新增 | 关键词、归档、分页 | 当前用户可见应用、负责人、版本数 | 管理员全部，其他按授权 |
| `POST /applications` | 新增 | `appKey,name,description,owners` | 新应用 | 平台管理员；至少一名 owner |
| `GET /applications/:id` | 新增 | 路径 ID | 应用详情和当前用户能力 | 应用授权成员 |
| `PATCH /applications/:id` | 新增 | 名称、描述、`lockVersion` | 更新后应用 | 仅平台管理员；`appKey` 不可改 |
| `POST /applications/:id/archive` | 新增 | `lockVersion` | 归档后应用 | 仅平台管理员；应用行写锁 |
| `POST /applications/:id/unarchive` | 新增 | `lockVersion` | 恢复后应用 | 仅平台管理员；不改版本状态 |
| `GET /applications/:id/members` | 新增 | 分页 | 成员角色列表 | 应用授权成员 |
| `PUT /applications/:id/members/:userId` | 新增 | `role,lockVersion?` | 新增/更新后成员 | 管理员/owner；保留最后 owner |
| `DELETE /applications/:id/members/:userId?lockVersion=:n` | 新增 | 路径 ID 与查询参数 `lockVersion` | `204` | 管理员/owner；保留最后 owner |
| `GET /versions` | 新增 | 下述组合查询 | 分页版本列表 | 仅授权应用；服务端过滤 |
| `POST /versions` | 新增 | 应用、版本号、负责人、状态、说明、日期 | 新版本 | 管理员/owner/maintainer；未归档 |
| `GET /versions/:id` | 新增 | 路径 ID | 全部版本字段、外链、能力 | 应用授权成员 |
| `PATCH /versions/:id` | 新增 | 可编辑字段、`status,lockVersion` | 更新后版本 | 管理员/owner/maintainer；未归档 |
| `GET /versions/:id/audit` | 新增 | 分页 | 成功业务审计及前后值 | 应用授权成员 |
| `POST /versions/:id/links` | 新增 | 名称、类型、URL | 新外链 | 管理员/owner/maintainer；未归档 |
| `PATCH /versions/:id/links/:linkId` | 新增 | 名称、类型、URL、`lockVersion` | 更新后外链 | 同上 |
| `DELETE /versions/:id/links/:linkId?lockVersion=:n` | 新增 | 路径 ID 与查询参数 `lockVersion` | `204` | 同上；删除前内容进入审计 |
| `GET /applications/:id/audit` | 新增 | 对象类型、分页 | 应用资料与成员权限历史 | 管理员/owner |
| `GET /admin/security-audit` | 新增 | 操作者、对象、时间、分页 | 权限拒绝等安全审计 | 仅平台管理员 |

`GET /versions` 查询参数：

- `keyword`：对 `version_number`、`change_summary` 做参数化 `ILIKE`，转义 `%`、`_` 和转义符；不使用字符串拼接 SQL。
- `applicationId`、`status`、`ownerId`、`actualReleasedFrom`、`actualReleasedTo` 可组合；即使传入未授权应用 ID，也只能返回空集或无权限结果，不能泄露记录。
- `page>=1`、`1<=pageSize<=100`，默认 `page=1&pageSize=20`；`sortBy` 仅允许 `updatedAt|plannedReleaseDate|actualReleaseDate`，`sortOrder` 仅允许 `asc|desc`。
- 排序空值统一 `NULLS LAST`，并始终追加 `id` 作为稳定次序；翻页保留全部条件。响应 `{items,page,pageSize,total}`。

统一错误结构：

```json
{
  "code": "VERSION_NUMBER_CONFLICT",
  "message": "该应用下已存在相同版本号，请修改后重试。",
  "fieldErrors": { "versionNumber": "该应用下已存在相同版本号" },
  "requestId": "服务端生成的 UUID"
}
```

| HTTP / 错误码 | 使用场景 | 前端行为 |
|---------------|----------|----------|
| `401 UNAUTHENTICATED` | 无会话、过期、撤销或账户停用 | 清理查询缓存，回登录并保留安全回跳地址 |
| `403 FORBIDDEN` | 已认证但无目标应用/操作权限 | 通用无权限反馈，不显示对象内容 |
| `404 NOT_FOUND` | 资源不存在或对象关系不匹配 | 返回可访问列表，不伪造详情 |
| `409 VERSION_NUMBER_CONFLICT` | 同应用版本号重复，含已废弃 | 定位版本号，保留其他输入 |
| `409 APP_KEY_CONFLICT` | 应用标识重复 | 定位应用标识，保留输入 |
| `409 CONCURRENT_MODIFICATION` | `lockVersion` 已过期 | 提示他人已更新；查看最新后重新确认 |
| `409 LAST_APPLICATION_OWNER` | 移除/降级最后一名负责人 | 保留成员编辑内容 |
| `422 VALIDATION_FAILED` | 必填、日期状态、URL 协议/格式等错误 | 字段附近展示原因，保留未保存输入 |
| `429 RATE_LIMITED` | 登录或写请求触发限流 | 提示稍后重试，不重试风暴 |
| `500 AUDIT_WRITE_FAILED` | 成功业务审计无法写入 | 整个业务事务回滚，不显示成功 |

## 2.5 核心流程

### 认证与每次请求授权

1. 管理员通过交互式 CLI 创建首个管理员；后续管理员在内部账户页开通用户。密码使用 Argon2id 和独立随机盐散列，原始密码仅存在于请求处理期间。
2. 登录校验活动账户后生成至少 256 位随机令牌；Cookie 保存原令牌，`auth_sessions` 仅保存 SHA-256 哈希、过期和撤销信息。登录失败不区分“用户不存在/密码错误/已停用”。
3. API 每次请求按令牌哈希读取会话并联查用户；检查未过期、未撤销、用户活动。平台角色、应用角色均从当前数据库读取，不依赖登录时快照。
4. 停用账户在同一事务更新状态并撤销全部会话；移除/降级应用成员无需等待重新登录，下一次授权查询即使用新角色。
5. 所有非同源写请求被拒绝；CORS 默认不开放跨域。安全响应头包含 `X-Content-Type-Options: nosniff`、限制性 `Referrer-Policy` 和 CSP；React 默认转义文本，不使用未净化的 `dangerouslySetInnerHTML`。

### 创建应用与成员管理

1. 仅平台管理员进入创建、基础资料编辑、归档和取消归档流程；创建时服务 trim `appKey`，事务插入应用及至少一名活动用户 owner。应用负责人看到的基础资料和归档操作保持只读/隐藏，直接请求同样由服务端拒绝。
2. 创建唯一冲突返回 `APP_KEY_CONFLICT`；成员与审计任一失败均回滚，不留下无负责人应用。基础资料更新使用 `lock_version` 原子更新，`appKey` 不在可编辑字段白名单内。
3. 后续新增、移除、降级成员由管理员/owner发起；事务先 `SELECT applications ... FOR UPDATE`，再校验当前角色并锁定目标成员行。
4. 移除或降级前统计 owner；最后一名 owner 返回 `LAST_APPLICATION_OWNER`。成功后写成员前后角色审计。

### 创建版本

1. 客户端提交应用、trim 后版本号、负责人、状态、变更说明和日期；提交中禁用重复按钮，但不把按钮禁用作为唯一保障。
2. API 事务读取并 `FOR SHARE` 锁定应用，检查未归档及当前用户为管理员/owner/maintainer；版本负责人必须是活动内部用户。
3. 服务执行必填、日期状态校验；`unpublished` 强制实际日期为空，`published` 必须有实际日期。
4. 插入版本；数据库 `(application_id, version_number)` 唯一约束兜底重复提交和并发创建。捕获 `23505` 返回版本号冲突，不生成第二条或成功审计。
5. 同事务插入业务审计 `action=create`，提交后返回详情。保存失败时 React 保留表单值，不用旧缓存覆盖输入。

### 编辑、废弃与恢复版本

1. 详情响应带 `lockVersion`；编辑请求必须回传。API 锁应用行并重新授权后，使用 `UPDATE ... WHERE id=:id AND lock_version=:expected` 原子更新并 `lock_version=lock_version+1`。
2. 影响行数为 0 时，区分不存在与锁冲突；锁冲突返回 `CONCURRENT_MODIFICATION`，不得自动合并或重试覆盖。
3. 状态目标为 `published` 时验证实际日期；目标为 `unpublished` 时服务显式将 `actual_release_date=NULL`；目标为 `deprecated` 保留原日期。
4. 已废弃可通过同一编辑接口恢复为 `unpublished/published`；不存在 `DELETE /versions/:id` 路由，运行时角色也无版本 DELETE 权限。
5. 服务计算字段级 diff，只将实际变化写入审计；版本所属应用不在可编辑 DTO 中，即使传入也由严格白名单拒绝。
6. 归档/取消归档应用只改变应用写状态，不批量更新版本状态；查询继续可用。

### 外部链接

1. API 使用 WHATWG URL 解析器或等价严格解析，要求协议为 `http:` 或 `https:`、URL 完整且长度受限；数据库正则只作为协议底线，不代替完整校验。
2. 新增、编辑、移除均校验版本归属和应用写权限；移除采用实际 DELETE，但在同事务审计中保留删除前名称、类型和 URL。
3. API 从不请求目标 URL，因此外链不可用不会阻塞台账，也不会产生 SSRF 出口依赖。
4. 前端只渲染已保存的 `http/https` 地址，使用 `target="_blank" rel="noopener noreferrer"`；显示“平台仅保存链接，不会同步或校验外部系统状态”。

### 审计

1. 成功业务写操作与审计处于同一事务；任一失败均回滚，不展示虚假成功或虚假历史。
2. 权限拒绝发生在业务事务之外或业务事务回滚后，由安全审计拦截器用独立事务写入 `scope=security,result=denied`；目标对象和动作保存在安全域，不进入版本业务历史。
3. 拒绝审计失败时受控写操作本来就不会执行，接口返回 `AUDIT_WRITE_FAILED` 并输出不含敏感内容的告警日志，避免静默丢失规定的拒绝记录。
4. 版本历史按 `created_at DESC,id DESC` 分页，应用成员可读；应用/成员历史仅管理员/owner；安全审计仅平台管理员。任何业务 API 均无修改、删除审计入口。

## 2.6 状态变化

| 操作 | 前置状态 | 目标状态 | 说明 |
|------|----------|----------|------|
| 创建版本 | 无 | `unpublished`（默认） | 实际发布日期为空；版本号必填且应用内唯一 |
| 创建已发布版本 | 无 | `published` | 实际发布日期必填 |
| 标记已发布 | `unpublished/deprecated` | `published` | 实际发布日期必填；写状态审计 |
| 回到未发布 | `published/deprecated` | `unpublished` | 清空当前实际发布日期；旧值保留在审计 |
| 废弃版本 | `unpublished/published` | `deprecated` | 保留日期、外链和详情；仍可按状态筛选 |
| 恢复版本 | `deprecated` | `unpublished/published` | 按目标状态执行日期规则 |
| 归档应用 | 活动 | 已归档 | 全部版本只读；版本自身状态不变 |
| 取消归档 | 已归档 | 活动 | 恢复角色对应写能力；版本自身状态不变 |
| 停用用户 | `active` | `disabled` | 撤销会话；保留历史操作者和负责人引用 |
| 移除/降级角色 | 任一应用角色 | 新角色或无角色 | 最后 owner 被拒绝；后续请求立即按新授权 |

不允许通过普通业务操作出现版本永久删除、应用标识变更、版本跨应用移动、审计更新/删除。

## 2.7 异步处理

无业务异步任务。审计同步写入事务；外链不抓取；无自动发布、同步、清理或消息队列。部署备份由运维定时执行 `pg_dump`，不在 Web/API 请求链路内，不影响业务数据全量保留语义。

## 2.8 外部依赖

| 依赖 | 用途 | 超时 / 重试 | 降级策略 |
|------|------|-------------|----------|
| PostgreSQL 16 | 业务、会话和审计存储 | 连接池有界，连接/语句超时通过环境配置；写请求不做盲目业务重试 | 数据库不可用时明确失败；不展示旧数据为新结果 |
| 内网反向代理 | HTTPS 终止、转发到 Nginx Web | 使用内网平台标准配置 | 不可用时平台不可访问；恢复代理，不绕过 TLS |
| 外部链接目标 | 用户主动跳转 | 服务端无请求、无超时、无重试 | 目标失效不影响核心台账 |

无第三方认证、Git、CI/CD、部署、文档或制品系统集成。

## 2.9 配置

| 配置项 | 默认值 | 用途 | 生效范围 |
|--------|--------|------|----------|
| `DATABASE_URL` | 无，部署注入 | API 连接 `version_app`；包含凭据，不得提交或写日志 | API |
| `MIGRATION_DATABASE_URL` | 无，部署注入 | 仅迁移使用 `version_migrator` | 一次性迁移任务 |
| `WEB_ORIGIN` | 无，必须显式设置 | 同源 `Origin` 校验与允许回跳源 | API |
| `COOKIE_SECURE` | `true` | 会话 Cookie 仅 HTTPS；本地开发需显式例外 | API |
| `SESSION_TTL_HOURS` | `12` | 会话绝对有效期；同时支持撤销 | API |
| `PORT` | `3000` | API 容器监听，仅 Compose 内网 | API |
| `TRUST_PROXY` | `1` | 仅信任直连内网代理的一层转发信息 | API |
| `LOGIN_RATE_LIMIT_PER_MINUTE` | `10` | 单实例按 IP+用户名登录限流 | API |
| `LOG_LEVEL` | `info` | 结构化运行日志；不记录请求密码、Cookie、连接串 | API/Web |
| `PGDATA` | `/var/lib/postgresql/data` | PostgreSQL 命名卷 | DB |
| `POSTGRES_DB`、`POSTGRES_USER`、`POSTGRES_PASSWORD` | 无，部署注入 | 初始化数据库管理连接；仅 DB/迁移使用 | DB/迁移 |

`.env.example` 只含变量名和非敏感示例；真实 `.env` 加入 `.gitignore`。所有密钥通过部署环境注入，禁止进入 Compose 仓库文件、Git 历史、页面、日志或审计。

# 3. 兼容性与迁移

当前是空仓库新产品，无既有数据、页面、接口调用方或历史任务需要兼容。

| 影响对象 | 兼容策略 | 迁移步骤 |
|----------|----------|----------|
| 既有仓库 README | 保留，不覆盖 | 新增 `apps/`、`packages/`、`deploy/` 和 `docs/` |
| 历史版本数据 | 本期不导入 | 从空台账开始；未来迁移另立 Spec 评估映射、去重和审计 |
| 内部账户 | 初始仅有 CLI 创建的管理员 | 管理员开通用户，再配置应用 owner/maintainer/viewer |
| 数据库 | PostgreSQL 16 新库 | 预发布执行初始 SQL 和约束验证，生产通过迁移角色执行一次 |
| 浏览器 | 内部桌面 Web 优先 | URL 保留查询上下文；具体浏览器矩阵仍按 OQ-003 验收前确认 |
| 数据保留 | 业务与审计无自动删除 | 监控容量，扩容或归档策略变更必须另行评审，不私自清理 |

# 4. 上线与回滚

| 步骤 | 动作 | 备注 |
|------|------|------|
| 1 | 准备内网数据库、命名卷、HTTPS 代理和最小权限角色 | 只发布 Web 入口；API/DB 不暴露公网，DB 不映射宿主机端口 |
| 2 | 在预发布空库执行初始 SQL、应用集成测试和权限验证 | 包含重复版本、状态日期、审计拒绝改删、角色隔离 |
| 3 | 对生产空库做可恢复备份并执行迁移 | 记录迁移版本；不使用 API 运行时账户执行 DDL |
| 4 | 启动 API，执行健康检查和数据库只读/写入自检 | 健康检查不泄露连接串或表内容 |
| 5 | 构建并启动 Web/Nginx，检查同源代理、安全头和静态资源 | 无外网依赖；外链说明可见 |
| 6 | 交互式创建首个管理员，立即验证登录后开通试点用户 | 不设置固定默认密码，不通过聊天或文档传递密码 |
| 7 | 创建试点应用与成员，执行 REQ-001～REQ-007 冒烟验收 | 先验证权限隔离，再开放给内部团队 |
| 8 | 观察错误日志、请求失败、DB 连接/锁等待和磁盘容量 | 属运行观测，不新增产品分析 Dashboard 或经营指标 |
| 9 | 配置每日逻辑备份并定期恢复演练 | 备份频率是运维默认建议；RPO/RTO、备份保留期须上线前由运维确认 |

**回滚预案**：

- 应用异常：停止 Web/API 写入并回滚到上一可用镜像；首版没有上一业务版本时保持服务下线，数据库原样保留。
- 迁移异常：初始 SQL 单事务失败自动回滚；预发布空库可执行 2.3 回滚 SQL。生产一旦产生业务数据，禁止 DROP，优先保留表并修复/前滚兼容代码。
- 数据恢复：需要灾难恢复时先在隔离环境恢复最近 `pg_dump` 并验证，再切换；恢复操作必须有运维审批和审计。本文不承诺未确认的 RPO/RTO。
- 配置回滚：只通过部署环境恢复配置，不在 Git 中保存凭据；回滚后重新验证 `WEB_ORIGIN`、Cookie 和代理链路。

# 5. 风险

| 风险 | 影响 | 缓解 |
|------|------|------|
| 单机部署形成可用性单点 | 宿主机或 DB 故障导致平台不可用 | 明确 MVP 不承诺高可用；持久卷、备份和恢复演练；未来按需求升级托管 DB/多副本 |
| 内置账户缺少企业组织同步 | 离职用户需要管理员手动停用 | 管理员停用并撤销会话；后续对接 IdP 需独立设计，不假装已自动回收 |
| 首个管理员遗失凭据 | 无法管理用户与权限 | 受控运维 CLI 重置流程；禁止共享固定管理员密码；保留恢复操作审计 |
| 全量保留导致表和备份持续增长 | 存储成本、查询与备份时间增加 | 分页与索引；监控容量；任何归档/清理变更另评合规、查询与不可篡改要求 |
| 审计包含外链 URL 或内部敏感说明 | 非授权查看造成信息泄露 | 审计按应用/角色隔离；安全审计仅管理员；日志脱敏；禁止记录凭据和会话数据 |
| 并发事务处理不当导致归档后写入或权限竞态 | 破坏只读和最新授权语义 | 应用行读写锁、事务内重新授权、集成测试覆盖归档/降级与版本写入竞态 |
| 唯一校验只做预查询 | 并发创建重复版本 | 数据库复合唯一约束为最终防线，捕获 `23505` |
| 盲重试写请求 | 重复操作或覆盖新数据 | 创建靠唯一约束，更新靠乐观锁；冲突不自动重放 |
| XSS、Tabnabbing 或 CSRF | 内部账户和数据被滥用 | React 转义、CSP、同源 Strict Cookie、Origin 校验、外链 `noopener noreferrer` |
| 日志或异常泄露密码/连接串 | 凭据泄露 | DTO 日志白名单、错误过滤、Secret 扫描；泄露时停止传播并轮换 |
| 日期被当作时间戳转换 | 发布日期偏差一天 | 使用 PostgreSQL `date` 和 `YYYY-MM-DD` 字符串，不做 UTC 换算 |
| 关键词搜索随数据增长变慢 | 列表体验下降 | 先参数化查询与分页；基于真实执行计划再加 trigram 等索引，不预设无依据容量指标 |

# 6. 测试要点

研发阶段使用单元测试、真实 PostgreSQL 集成测试、React 组件测试和 Playwright 端到端测试。数据库集成测试必须连接真实 PostgreSQL 16，不能用 SQLite 或纯 mock 替代约束与锁验证。

| 场景 | 方法 | 关联 REQ |
|------|------|----------|
| 创建应用成功、重复标识、无负责人 | API 集成：成功提交、重复提交、空 owner；断言事务和审计 | REQ-001 |
| 归档/取消归档与版本写入竞态 | 双事务并发测试；归档后写拒绝、查询仍在，取消后按角色恢复 | REQ-001、REQ-003 |
| 非管理员修改应用 | 四类角色 API 参数化测试；页面隐藏之外直接请求也拒绝 | REQ-001、REQ-006 |
| 版本默认状态、trim、必填与重复 | 边界值和并发创建；包含 `" 1.0.0 "` 与已废弃同号 | REQ-002 |
| 重复点击/网络重放创建 | 并发相同请求；最终仅一行版本、仅一条成功创建审计 | REQ-002、REQ-007 |
| 已发布日期状态组合 | 参数化覆盖三态及恢复；验证 DB CHECK 也无法绕过 | REQ-002、REQ-003 |
| 保存失败保留输入 | 组件/E2E 模拟 409/422/500；断言字段值不丢失、无成功提示 | REQ-002、REQ-003 |
| 乐观锁冲突 | 两个用户读取同一 `lockVersion` 后先后保存；后者收到冲突，前者内容未被覆盖 | REQ-003 |
| 版本归属不可改、无永久删除 | 严格 DTO 未知字段测试；路由扫描和 DB 角色权限验证 | REQ-003 |
| 跨应用组合筛选与授权隔离 | 多应用、多角色夹具；关键词转义、日期范围、排序空值、分页稳定次序 | REQ-004、REQ-006 |
| 返回列表上下文 | E2E 设置筛选/排序/页码，进入详情后后退和显式返回 | REQ-004 |
| 加载、空态和失败重试 | 拦截网络响应；不将旧缓存冒充新结果，重试恢复 | REQ-004、UX 5.3 |
| 外链新增/编辑/移除与协议 | `http/https` 成功，`file/javascript/相对地址` 失败；移除后历史仍有原值 | REQ-005、REQ-007 |
| 外链安全与目标失效 | Playwright 检查新标签和 `noopener`；不可达目标下继续查询/编辑台账 | REQ-005、NFR |
| 四类角色与直接 URL | API 和 E2E 权限矩阵；viewer 无写能力，未授权详情无内容泄露 | REQ-006 |
| 停用、移除、降级即时生效 | 修改权限后不重新登录发起后续请求；旧会话/角色不能绕过 | REQ-006 |
| 业务审计字段级前后值 | 应用、版本、状态、外链、成员变更；检查操作者、时间、对象和 diff | REQ-007 |
| 权限拒绝安全审计 | 拒绝后业务数据无变化；版本业务历史无该条；管理员安全审计可见 | REQ-006、REQ-007 |
| 审计不可改删 | 运行时角色执行 UPDATE/DELETE/TRUNCATE 均失败；业务 API 无入口 | REQ-007 |
| 会话与账户安全 | Cookie 属性、令牌只存哈希、停用撤销、登录限流、日志 Secret 扫描 | REQ-006、NFR |
| 初始 SQL 与空库回滚 | PostgreSQL 16 预发布执行迁移、约束验证；仅在一次性空库验证 DROP | 全部、2.3 |
| 桌面浏览器与移动端 | 按 OQ-003 确认矩阵后执行；未确认前只验收桌面核心体验 | OQ-003 |
| Compose 部署与备份恢复 | 内网预发布启动三容器、验证端口边界；隔离环境恢复 `pg_dump` | NFR、上线 |

## 需求追踪汇总

| REQ | 设计落点 | 可验证结果 |
|-----|----------|------------|
| REQ-001 | 应用模块、成员事务、归档锁、应用约束 | 唯一标识、至少一名 owner、归档只读且历史可查 |
| REQ-002 | 版本表单、唯一约束、事务审计、失败输入保留 | 无重复版本；已发布日期和必填校验可靠 |
| REQ-003 | 乐观锁、状态日期 CHECK、无 DELETE、恢复逻辑 | 无静默覆盖、无永久删除、状态副作用正确 |
| REQ-004 | URL 查询状态、授权过滤、稳定排序分页、错误/空态 | 组合查询准确，返回上下文保留 |
| REQ-005 | 外链模块、URL 解析、安全新标签、无服务端抓取 | 非法协议被拒绝；外链故障不扩散 |
| REQ-006 | 内置账户、会话、实时授权、应用锁和角色矩阵 | 直接请求不可绕过；权限变更立即生效 |
| REQ-007 | 同事务成功审计、独立拒绝审计、追加写权限 | 前后值完整，拒绝可追溯，普通操作不可改删 |

## 已解决与剩余开放项

| ID | 当前状态 | 设计结论 / 下一步 |
|----|----------|-------------------|
| OQ-001 | 已解决 | 平台内置内部账户；管理员开通、重置、停用；会话撤销和实时授权 |
| OQ-002 | MVP 保留策略已解决 | 版本与审计全量保留、不自动清理；上线前仍需安全合规与运维确认备份保留、RPO/RTO 和容量预算 |
| OQ-003 | 仍开放 | 桌面 Web 优先；测试设计前确认浏览器矩阵和是否要求移动端 |
| OQ-004 | 已解决 | `fengyupy/test-repo` 新建 React + NestJS + PostgreSQL 独立平台，内网单机 Compose |

权限补充澄清：`REQ-001.5` 与 `REQ-006.3` 关于应用资料编辑的冲突已由用户选择“仅平台管理员”解决；本设计的接口、页面、测试和审计均按该口径执行，归档/取消归档也仅平台管理员。

剩余事项不阻塞研发主流程，但 OQ-002 的合规/备份确认和 OQ-003 的兼容性范围必须在相应上线或测试验收前关闭，不能写成已经完成。
