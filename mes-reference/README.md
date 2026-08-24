# Factory Flow Suite

工程项目管理小程序与后台管理系统代码骨架。

## 目标

第一版做完整业务闭环基础版：

订单 / 项目创建 -> 添加多个零件 -> 配置工艺路线 -> 生成材料需求 -> 采购 -> 原材料入库 / 领用 -> 工序流转 -> 外发跟踪 -> 品质检验 -> 成品入库 -> 发货 -> 报表查看 -> 通知相关角色

## 工作区结构

- `apps/api`: 后端 API 服务，连接 PostgreSQL
- `apps/admin-web`: 后台管理网页
- `apps/weapp`: 微信小程序前端
- `packages/shared`: 前后端共享的业务类型、枚举、常量
- `database`: PostgreSQL schema、种子数据和后续迁移脚本
- `templates`: Excel 导入模板和二维码标签模板说明
- `docs`: 架构、接口、页面和需求补充文档

## 数据保存位置

当前进度、预览状态和下一步待确认问题记录在 `docs/progress.md`。
数据库、附件、导入导出、运行日志和预览副本路径统一记录在 `docs/data-storage.md`。
并入其他小程序数据库前的准备清单记录在 `docs/database-integration.md`。
嵌入另一个原生微信小程序的步骤记录在 `docs/weapp-embedding.md`。
外部小程序第一版按只读同步接入：只保存来源、映射、同步批次和预览明细，不回写旧系统。

关键位置：

- 源码目录：`C:\Users\liuji\Documents\coding\factory-flow-suite`
- 本地运行副本：`C:\Users\liuji\AppData\Local\Temp\factory-flow-suite-run`
- 数据库脚本：`database/schema.sql`、`database/seed.sql`、`database/init.sql`
- 最新进度：`docs/progress.md`
- 文件附件根目录：由 `FILE_STORAGE_ROOT` 指定，默认 `./storage`
- 业务数据：PostgreSQL，连接串只通过 `DATABASE_URL` 环境变量提供

## 本地开发规划

1. 启动 PostgreSQL：`docker compose up -d postgres`
2. 安装依赖：`pnpm install`
3. 初始化数据库：`pnpm db:init`，或参考 `database/README.md`
4. 启动后端：`pnpm --filter @factory-flow/api dev`
5. 启动后台：`pnpm --filter @factory-flow/admin-web dev`
6. 小程序用微信开发者工具打开 `apps/weapp`

当前已进入本地试用预览阶段，已完成进度见 `docs/progress.md`。

## Windows 受限目录运行方式

如果在 `Documents` 目录下运行 `pnpm install` 出现 `_tmp_... ENOENT`，通常是 shell 启动的 Node.js 不能在该目录创建临时文件。可以用临时运行副本脚本，把源码复制到 `%TEMP%\factory-flow-suite-run` 后安装依赖、检查或启动服务：

```powershell
powershell -ExecutionPolicy Bypass -File scripts/run-local-temp.ps1 -Command typecheck
powershell -ExecutionPolicy Bypass -File scripts/run-local-temp.ps1 -Command dev-api
powershell -ExecutionPolicy Bypass -File scripts/run-local-temp.ps1 -Command dev-admin
```

当前项目目录仍然是源码位置，`%TEMP%\factory-flow-suite-run` 只是本地可运行副本。

## 数据库初始化

本地已有 `psql` 时：

```powershell
pnpm db:init
```

或直接执行：

```powershell
psql "postgres://factory_flow:factory_flow@127.0.0.1:5432/factory_flow" -f database/init.sql
```

本机没有 `psql` 时，可以通过 Docker 容器执行：

```powershell
docker compose exec postgres psql -U factory_flow -d factory_flow -f /work/database/init.sql
```
