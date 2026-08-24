# Database

PostgreSQL 初始化文件。

## 文件

- `schema.sql`: 表结构、约束、索引
- `seed.sql`: 系统角色、默认工序、通知规则、标签模板、演示基础数据
- `init.sql`: 使用 `psql` 一次性执行 schema 和 seed
- `migrations/`: 已有数据库的增量升级脚本

## 数据保存位置

完整路径说明见 `../docs/data-storage.md`。
当前项目进度和上次预览验证记录见 `../docs/progress.md`。

本地 Docker PostgreSQL：

- 连接地址：`postgres://factory_flow:factory_flow@127.0.0.1:5432/factory_flow`
- Docker 服务：`factory-flow-postgres`
- Docker volume：`factory-flow-suite_factory_flow_pgdata`
- 容器内数据目录：`/var/lib/postgresql/data`
- 初始化脚本：`database/init.sql`

当前预览如果使用 Neon PostgreSQL，真实连接串只通过 `DATABASE_URL` 环境变量提供，不写入文档和源码。

## 初始化方式

在 `factory-flow-suite` 目录下启动数据库：

```powershell
docker compose up -d postgres
```

然后执行：

```powershell
psql "postgres://factory_flow:factory_flow@127.0.0.1:5432/factory_flow" -f database/init.sql
```

如果本机没有 `psql`，可以用 Docker 容器执行：

```powershell
docker compose exec postgres psql -U factory_flow -d factory_flow -f /work/database/init.sql
```

`docker-compose.yml` 已经把本地 `database` 目录只读挂载到容器的 `/work/database`。

## 已有数据库升级

新库直接执行 `database/init.sql` 即可。已有预览库如需补上后续新增表，按时间顺序执行 `database/migrations` 下的脚本。

当前最新迁移：

```text
database/migrations/20260813_external_readonly_sync.sql
```

该迁移新增外部系统只读同步所需的 `external_systems / external_id_mappings / external_sync_runs / external_sync_run_items`，并写入默认只读来源 `LEGACY_WEAPP`。
