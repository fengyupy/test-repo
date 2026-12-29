# test-repo
test for test

## 版本管理平台 MVP

本仓库新增一个独立可用的内部版本信息台账：React 桌面 Web、NestJS REST API、PostgreSQL 16。它管理应用、版本、成员角色、外部链接和字段级审计，**不执行发布、部署、审批、灰度或回滚**。

### 本地开发

要求 Node.js 22 与 pnpm 10（可通过 `corepack enable` 启用）。复制 `.env.example` 为 `.env`，替换所有示例密码；示例不是可用凭据。

```bash
pnpm install
pnpm --filter @version-platform/contracts build
pnpm dev
```

开发 API 为 `http://localhost:3000/api/v1`，Web 为 `http://localhost:5173`。直接开发时需要提供满足 `DATABASE_URL` 的 PostgreSQL 16，并先执行：

```bash
set -a; . ./.env; set +a
pnpm --filter @version-platform/api migration:run
pnpm --filter @version-platform/api bootstrap-admin
```

`WEB_ORIGIN` 必须精确等于浏览器源；使用 Vite 开发时设为 `http://localhost:5173`。首个管理员只能通过交互式 CLI 创建，密码不使用命令参数、不显示输入、不写入日志。

### Docker Compose

```bash
cp .env.example .env
# 编辑 .env，设置高强度且 URL 安全的数据库密码；本地 HTTP 验证设 COOKIE_SECURE=false
docker compose up --build -d
docker compose exec api node dist/cli/bootstrap-admin.js
```

Compose 自动启动 DB、一次性迁移、API 和 Web。只有 Web 暴露 `8080`；API 和 PostgreSQL 不映射宿主机端口。生产必须由受信内网代理提供 HTTPS，设置 `WEB_ORIGIN=https://实际源` 且 `COOKIE_SECURE=true`。运行时为最小权限 `version_app`，迁移使用独立 `version_migrator`。

### 验证

```bash
pnpm typecheck
pnpm test
pnpm build
# 自动启动一次性的真实 PostgreSQL 16，执行约束、锁与权限集成测试
pnpm test:integration
# 首次浏览器测试前安装 Chromium
pnpm --filter @version-platform/web exec playwright install chromium
# 自包含 E2E：自动启动临时 PostgreSQL、API 与 Vite；密码仅注入测试进程
E2E_ADMIN_USERNAME=admin E2E_ADMIN_PASSWORD=<至少12位的临时密码> \
E2E_SELF_CONTAINED=true pnpm test:e2e
# 或对已经运行的完整环境执行
E2E_ADMIN_USERNAME=... E2E_ADMIN_PASSWORD=... pnpm test:e2e
```

数据库集成测试使用 `embedded-postgres` 的一次性 PostgreSQL 16 实例，不会用 SQLite 或 mock 替代，也不会连接开发或生产数据库。完整测试矩阵与需求追踪见 `docs/design/version-management-platform.md` 第 6 节。`OQ-003` 的浏览器矩阵与移动端范围尚未确认，本期只验收桌面 Web 核心体验。

### 备份与恢复

`deploy/postgres/backup.sh` 提供 `pg_dump` 自定义格式备份入口。备份周期、保留期限、RPO/RTO 和恢复演练必须在上线前由运维与安全合规确认。生产出现数据后禁止执行设计文档中的初始空库 DROP 回滚 SQL。
