# CNC ERP 数据安全与污染防护（DATA_SAFETY）

> 用途：在**重新单独开发网页端**（或其他新系统）前必读。约束"哪些表/字段/枚举可以动、哪些是绝对禁区"，避免破坏正在服役的小程序端与生产数据。
> 适用：所有开发者、后续 Agent、部署人员。

---

## 1. 架构总览（先认清现状）

```
小程序端(微信/抖音) ──┐
                     ├─→ https://erp.humcolor.cn/api/*（NestJS 单后端）
网页端(PC 后台)   ───┘
                               │
                    ┌──────────┴──────────┐
                    │  Supabase（云端唯一数据源）│
                    │  br-savvy-wren-8f434a84.  │
                    │  supabase2.aidap-global-  │
                    │  cn-beijing.volces.com    │
                    └─────────────────────┘
```

- **只有一个数据库实例、一套数据表**，两端共享，无任何副本/缓存拆分。
- 网页端新增的订单，小程序端秒级可见；小程序端打卡/录工序，网页端报表立即可查。
- 每日本地备份：`/opt/cnc-erp/backup/`（`deploy/backup.sh`，每日 03:00，保留 30 份）。
- 部署主机：`47.94.176.144`（旧机 8.134.23.169 已退役）。

---

## 2. 数据域所有权矩阵

### 2.1 🔒 小程序端独有写入 —— 绝对禁区（新网页不得建关联、不得清空、不得改结构）

| 表名 | 写入方 | 说明 |
|------|--------|------|
| `attendance_records` | 小程序打卡 | 车间考勤；网页端只读报表 |
| `user_feedback` | 小程序意见反馈 | 网页端只读列表 |
| `app_crash_logs` | 小程序自动上报 | 端侧崩溃日志 |
| `app_event_logs` | 小程序自动上报 | 端侧事件埋点 |
| `material_tracking_codes` | 小程序扫码使用 | 与机台/物料二维码绑定 |
| `employee_machines` | 小程序绑定 | 员工-机台绑定关系 |

### 2.2 🔗 两端共用核心业务表 —— 高度敏感（DDL 冻结、枚举冻结）

| 数据域 | 表名 |
|--------|------|
| 订单域 | `orders`、`order_items`、`order_status_log`、`order_alert_records` |
| 生产域 | `order_processes`、`process_routes`、`process_templates`、`production_records`、`schedules` |
| 设备域 | `machines`、`cnc_machines`、`machine_production_info`、`machine_usage_records` |
| 主数据 | `employees`、`customers`、`parts`、`suppliers` |
| 供应链 | `purchase_orders`、`purchase_lines`、`purchase_items`、`outsource_orders`、`shipments`、`deliveries`、`customer_stock_orders`、`customer_stock_sync_logs`、`customer_part_prices` |
| 财务域 | `finance_statements`、`finance_statement_items`、`invoices`、`part_costs` |
| 通知/审计 | `notification_settings`、`order_operation_logs` |

> ⚠️ 高频并发读写 Top 表：`orders`、`order_items`、`order_processes`、`employees`、`customers`、`parts`、`shipments`。

### 2.3 🌐 网页端主要使用 / 低风险（重构自由度较大）

| 表名 | 说明 |
|------|------|
| `operation_logs` | 两端操作审计（网页端查询为主） |
| `report_access_log` | 报表访问留痕 |
| `process_reports` | 工序报表统计 |
| `app_settings`、`status_logs`、`order_status_logs` | 通用配置/状态快照，尽量保持兼容 |

---

## 3. 污染防护规则（硬性红线，违反即视为生产事故）

### 3.1 共享表零 DDL
- 对 2.1 / 2.2 的表：**只允许 `SELECT / INSERT / UPDATE / DELETE`（业务数据）**。
- 禁止 `DROP TABLE`、`TRUNCATE`、`ALTER TABLE`（改列名/类型/顺序/删列）。
- 确需演进：只能**新增可空列或带默认值的列**；严禁改变既有列的顺序与含义（小程序 `SELECT *` 按列名解析，顺序变化影响 RLS/ORM 映射）。

### 3.2 枚举与状态值冻结
- `orders.status`、`orders.priority`、`order_items.status`、`employees.role` 等现有枚举值**只能追加、禁止改名/删值**。
- 已知关键枚举：订单状态含 `cancelled`；交期预警 `reason ∈ {overdue, due_soon, stale}`；`remain_days < 0` 表示逾期 —— 均为已上线契约，改动会破坏小程序端解析。

### 3.3 主键与序列不动
- 禁止 `ALTER SEQUENCE ... RESTART`、禁止把 `id` 自增主键迁为 UUID。
- 新增业务需要独立主键 → 新建表，不要复用/篡改既有表主键策略。

### 3.4 外键与级联顺序
- 删除订单等有外键的父记录前，必须按顺序清理子表（参考 `orders → order_items / order_status_log / order_alert_records / order_processes / shipments / production_records / order_operation_logs`）。
- 全库表清单见第 6 节（与 `deploy/backup.sh` 保持一致）。

### 3.5 API 契约冻结
- 小程序端仍调用现后端 `/api/*`（信封结构 `{code, msg, data}`、`data.data.xxx` 解包）。
- **新独立网页建议另起接口路径（如 `/v2/*`）或复用现有后端只重写前端**；禁止直接修改既有 Controller 的路径/参数/响应结构。

---

## 4. 重新开发网页的推荐架构（三选一）

| 方案 | 做法 | 隔离度 | 风险 | 适用 |
|------|------|--------|------|------|
| A. 同库独立 schema | 在同一 Supabase 实例新建 schema（如 `new_web`），新网页专属表放里面，复用现有表只读/受控写 | 中（表隔离，库共享） | 低 | 新网页与小程序数据强关联 |
| B. 复用后端只重写前端 | 保留现 NestJS 全部接口与表，新网页仅替换前端页面/样式 | 低 | 最低 | 只改 UI、不重新设计业务 |
| C. 独立新实例 | 新建 Supabase 实例，迁移需要的表副本 | 高（完全隔离） | 高（双写/同步成本） | 完全独立的产品线 |

**推荐：A 或 B。** 任何方案动手前先执行一次备份。

---

## 5. 上线前安全检查清单

- [ ] 已执行 `bash /opt/cnc-erp/deploy/backup.sh` 并确认 `backup/` 最新包存在
- [ ] 未对 2.1/2.2 表执行任何 `ALTER/DROP/TRUNCATE`
- [ ] 未改动既有枚举值（只追加不删除）
- [ ] 未重置任何自增序列
- [ ] 新代码只通过经过评审的 Service/Repository 访问数据，无裸 SQL 写共享表
- [ ] 若新增列：可为空或有默认值；未改变既有列顺序
- [ ] 小程序端回归自检：订单页 / 交期预警 / 打卡 / 工序列表 均正常
- [ ] 旧机 `8.134.23.169` 不再对外提供任何服务

---

## 6. 全量表清单（44 张，与 `deploy/backup.sh` 对齐）

```
app_crash_logs          app_event_logs          app_settings            attendance_records
cnc_machines            customer_part_prices    customer_stock_orders   customer_stock_sync_logs
customers               deliveries              employee_machines       employees
finance_statement_items finance_statements      invoices                machine_production_info
machine_usage_records   machines                material_tracking_codes notification_settings
operation_logs          order_alert_records     order_items             order_operation_logs
order_processes         order_status_log        order_status_logs       orders
outsource_orders        part_costs              parts                   process_reports
process_routes          process_templates       production_records      purchase_items
purchase_lines          purchase_orders         report_access_log       schedules
shipments               status_logs             suppliers               user_feedback
```

> 注：早期交付的 `deploy/backup.sh` 曾漏掉 `operation_logs`、`customer_part_prices`、`customer_stock_orders`、`customer_stock_sync_logs` 四张表，已补齐为 44 张。