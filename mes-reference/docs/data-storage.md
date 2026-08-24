# 数据库与数据保存路径

本文档记录 Factory Flow Suite 第一版试用环境中，数据库、附件、导入导出、日志、源码和运行副本的保存位置。

## 当前项目路径

- 源码目录：`C:\Users\liuji\Documents\coding\factory-flow-suite`
- 本地运行副本：`C:\Users\liuji\AppData\Local\Temp\factory-flow-suite-run`
- 后端 API 源码：`C:\Users\liuji\Documents\coding\factory-flow-suite\apps\api`
- 后台网页源码：`C:\Users\liuji\Documents\coding\factory-flow-suite\apps\admin-web`
- 微信小程序源码：`C:\Users\liuji\Documents\coding\factory-flow-suite\apps\weapp`
- 数据库脚本目录：`C:\Users\liuji\Documents\coding\factory-flow-suite\database`
- 文档目录：`C:\Users\liuji\Documents\coding\factory-flow-suite\docs`

`C:\Users\liuji\AppData\Local\Temp\factory-flow-suite-run` 只是本机预览副本，可以重新生成；长期保留和继续开发以源码目录为准。

## 数据库

### 当前预览数据库

当前本地预览后端通过环境变量 `DATABASE_URL` 连接 PostgreSQL。预览阶段使用 Neon PostgreSQL：

- Neon project id：`square-night-26425299`
- Neon branch id：`br-broad-bar-a6m2aw43`
- 数据库名：`neondb`
- 连接串保存位置：只放在当前启动进程环境变量 `DATABASE_URL` 或 Neon 控制台，不写入 `.md`、`.env.example`、源码和提交文件。

后端读取位置：

- 配置文件：`C:\Users\liuji\Documents\coding\factory-flow-suite\apps\api\src\config.ts`
- 环境变量名：`DATABASE_URL`
- 健康检查：`GET http://127.0.0.1:3001/api/health`

### 本地 PostgreSQL 备用数据库

本地 Docker 开发默认数据库：

- 连接地址：`postgres://factory_flow:factory_flow@127.0.0.1:5432/factory_flow`
- Docker 服务：`factory-flow-postgres`
- Docker volume：`factory-flow-suite_factory_flow_pgdata`
- 容器内数据目录：`/var/lib/postgresql/data`
- 初始化脚本：`C:\Users\liuji\Documents\coding\factory-flow-suite\database\init.sql`

本机直接启动：

```powershell
docker compose up -d postgres
pnpm db:init
```

## 数据库内保存的重要业务数据

核心业务数据全部保存在 PostgreSQL 表中：

- 主数据：`organizations`、`users`、`roles`、`user_roles`、`customers`、`suppliers`、`machines`、`process_templates`
- 项目链路：`projects`、`parts`、`process_tasks`、`process_reports`、`process_parameters`
- 采购与材料：`material_requirements`、`purchase_requests`、`purchase_quotes`、`purchase_orders`、`purchase_order_items`
- 仓库追踪：`material_batches`、`material_remainders`、`inventory_items`、`inventory_movements`、`material_usages`
- 品质管理：`quality_inspections`、`quality_inspection_items`、`nonconformance_records`
- 外发管理：`outsourcing_orders`、`outsourcing_progress`
- 发货：`shipments`、`shipment_items`
- 成本：`cost_entries`
- 文件元数据：`files`、`file_links`
- 二维码与标签：`qr_codes`、`label_templates`
- 通知：`notification_rules`、`notification_overrides`、`notifications`
- 审批：`approval_requests`、`approval_steps`
- 导入记录：`import_jobs`、`import_job_rows`
- 外部只读同步：`external_systems`、`external_id_mappings`、`external_sync_runs`、`external_sync_run_items`
- 客户确认：`customer_confirmations`
- 审计日志：`audit_logs`

表结构定义：`C:\Users\liuji\Documents\coding\factory-flow-suite\database\schema.sql`

## 文件与附件

文件实体保存在本地文件系统，文件元数据和关联关系保存在 PostgreSQL：

- 文件根目录环境变量：`FILE_STORAGE_ROOT`
- 默认文件根目录：`./storage`
- 源码模式建议路径：`C:\Users\liuji\Documents\coding\factory-flow-suite\storage`
- 运行副本预览路径：`C:\Users\liuji\AppData\Local\Temp\factory-flow-suite-run\storage`
- 文件元数据表：`files`
- 文件关联表：`file_links`

建议目录规划：

```text
storage/
  drawings/              # 图纸、加工资料
  project-attachments/   # 项目附件
  quality/               # 检验照片、NCR 图片、质保书
  outsourcing/           # 外发发出附件、回厂照片
  warehouse/             # 来料照片、材料证明、库存图片
  imports/               # Excel 原始导入文件
  exports/               # Excel/PDF 导出文件
  labels/                # 标签 PDF/图片
  temp/                  # 临时文件
```

当前小程序和后台网页选择图片或文件后，会先上传到后端，文件复制到 `FILE_STORAGE_ROOT` 下，并在 `files / file_links` 中登记；外发、品质等业务单据保存返回的 `storagePath`。

当前上传接口：

- `POST /api/files/upload`：接收 `multipart/form-data`，字段名 `file`，可一次上传多个文件。
- `GET /api/files/:id/download`：按 `files.storage_path` 从 `FILE_STORAGE_ROOT` 下载文件。
- 支持表单字段：`purpose`、`entityType`、`entityId`、`category`、`uploadedBy`、`isPublicToCustomer`、`isPublicToSupplier`。
- `purpose=DRAWING` 保存到 `storage/drawings`。
- `purpose=PROJECT_ATTACHMENT` 保存到 `storage/project-attachments`。
- `purpose=QUALITY` 保存到 `storage/quality`。
- `purpose=OUTSOURCING` 保存到 `storage/outsourcing`。
- `purpose=WAREHOUSE` 保存到 `storage/warehouse`。
- `purpose=IMPORT` 保存到 `storage/imports`。
- `purpose=EXPORT` 保存到 `storage/exports`。
- `purpose=LABEL` 保存到 `storage/labels`。
- 未识别用途保存到 `storage/temp`。

## Excel、标签、导入导出

- Excel 模板说明：`C:\Users\liuji\Documents\coding\factory-flow-suite\templates\excel\import-mapping.md`
- 标签模板说明：`C:\Users\liuji\Documents\coding\factory-flow-suite\templates\labels\README.md`
- Excel 导入原文件建议保存：`storage/imports`
- Excel 导出文件建议保存：`storage/exports`
- 标签 PDF/图片建议保存：`storage/labels`
- 导入任务数据库表：`import_jobs`、`import_job_rows`
- 标签模板数据库表：`label_templates`
- 二维码数据库表：`qr_codes`

## 外部小程序只读同步数据

只读同步相关数据保存在 PostgreSQL，不保存外部系统密码或连接密钥：

- 外部来源：`external_systems`
- 外部 ID 映射：`external_id_mappings`
- 同步批次：`external_sync_runs`
- 批次预览明细：`external_sync_run_items`

旧小程序数据库连接串、API token、云开发密钥只允许放在环境变量、部署平台密钥或对方系统控制台，不写入 `.md`、源码、种子脚本或前端配置。第一版只读同步只用于拉取、预览和映射，不回写旧小程序。

## 运行日志

日志不进入数据库，保存在本地运行目录或启动命令指定位置：

- API 预览日志：`C:\Users\liuji\AppData\Local\Temp\factory-flow-suite-run\api-3001.log`
- 后台网页预览日志：`C:\Users\liuji\AppData\Local\Temp\factory-flow-suite-run\admin-5174.log`
- 通知发送记录：业务状态保存在 PostgreSQL `notifications` 表，具体外部发送日志后续接真实发送器时再落文件或审计表。

## 不应提交的本地数据

以下路径或文件包含运行数据、缓存或敏感信息，不应提交到代码仓库：

- `.env`
- `.env.local`
- `storage/`
- `node_modules/`
- `dist/`
- `.vite/`
- `*.log`
- `C:\Users\liuji\AppData\Local\Temp\factory-flow-suite-run`

## 备份建议

第一版本地试用建议备份三类内容：

1. PostgreSQL 数据库：定期使用 `pg_dump` 或 Neon 备份。
2. 文件根目录：备份 `FILE_STORAGE_ROOT` 指向的整个 `storage` 目录。
3. 配置文件：备份 `.env`，但不要把它提交或发给不需要知道的人。

## 并入其他小程序数据库

并库准备清单见 `database-integration.md`。重点是先确认主库归属、用户/openid 映射、业务编号映射、文件存储迁移和枚举值对齐。
