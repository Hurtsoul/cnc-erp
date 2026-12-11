# ERP 托工单统一进订单管理系统

## 概述

把恩耐尔 ERP 的托工制令（TW 单，现有 86 张 / 67 个料号）全量、幂等地同步为订单管理系统中的订单：**一张托工单一条订单，订单号直接用 TW 单号**，初始状态统一为「待接单」，之后由计划员按现有流程推进（评审 → 排产 → 生产…）。订单页新增「来源」维度（手工录入 / Excel 导入 / ERP 托工单），可筛选、可识别；重复同步只更新不重复建单，客户在库对账页的"订单未匹配"可一键按 TW 单建单。平台：web（小程序端同步保留对应页面入口）。

## 技术方案

| 维度 | 选择 | 理由 |
|------|------|------|
| 数据来源 | `customer_stock_orders`（ERP 全量导出已落库，86 行） | 不再重复登录 ERP，同步链路短、可回查；空表时先触发 `customer-stock` 同步 |
| 建单粒度 | 1 张 TW 托工单 = 1 条订单（`tw_no` 在表内唯一，已核实 86 行 = 86 个 TW 单） | 与 ERP 对账一对一，回查零歧义 |
| 订单号 | `order_no = tw_no`（如 `TW261209B016`，≤50 字符） | 直接可回查 ERP，人工核对最快 |
| 幂等策略 | 按 `order_no` upsert：已存在则只更新料号/规格/客户/数量/交期，**不覆盖 status、claimed_by_*、工序进度** | 避免第二次同步冲掉计划员已推进的状态与领取人 |
| 初始状态 | `status='pending'`（待接单），`order_type='enner'`，`priority=3` | 与现有状态机、排程候选池一致 |
| 数量口径 | `quantity = round(actual_issue_qty || issue_qty || 1)`；ERP 可缴/结存另存参考字段 | 以实际投产数作为订单数量，可缴数与在库对账页保持同源 |
| 交期 | `deadline = deliver_to || null`，`order_date = tw_date` | ERP 未给交期时留空，不凭空造日期 |
| 留痕 | 同步结果 `logBatch`（entity_type=`order`、action=`import`、batch_id=`erp-order-sync-<ts>`） | 满足"每个环节都留痕"，可追溯是谁触发的同步 |
| 工序 | 新建订单后复用 `ensureDefaultProcesses()` | 同步进来的订单可直接进排产/报工，不断链 |
| 权限 | 复用现有 `JwtAuthGuard` + `resolveOperator` | 操作人来自登录账号，不接受前端明文 |

## 功能模块

### 1. 数据结构（orders 扩展）

```sql
alter table orders add column data_source text default 'manual';  -- manual | excel | erp
alter table orders add column erp_tw_no text;
alter table orders add column erp_synced_at timestamptz;
alter table orders add column erp_can_ship_qty numeric;
alter table orders add column erp_balance_qty numeric;
create index idx_orders_data_source on orders(data_source);
create index idx_orders_erp_tw_no on orders(erp_tw_no);
```

历史 3 条客户 PO 单回填 `data_source='manual'`；Excel 导入路径写入 `'excel'`。

### 2. 后端：ERP 订单同步服务

- `ErpOrderSyncService.syncFromStock(options)`：
  - 读取 `customer_stock_orders`（可选按 `twNos` 过滤），按 `tw_no` 去重
  - 逐单 upsert，返回 `{ total, created, updated, skipped, errors[] }`
  - 新单：`ensureDefaultProcesses`；同步留痕（批量，一条汇总 + 逐单可选）
- 接口：
  - `POST /api/orders/sync-erp` — body `{ tw_nos?: string[] }`，返回统计
  - `GET /api/orders/source-stats` — 各来源订单数（供订单页来源筛选显示计数）
- `getOrders` 支持 `dataSource` 过滤；订单列表返回 `data_source` / `erp_tw_no`。

### 3. 前端：订单管理页（`web-orders`）

- 筛选栏新增「来源」下拉：全部 / 手工录入 / Excel 导入 / ERP 托工单
- 右上新增「同步 ERP 托工单」按钮（RefreshCw 图标 + loading），完成 Toast：`新增 X 张 / 更新 Y 张`
- 订单号旁按来源打标：ERP 显示 `ERP` 徽标（点击可看到 TW 单号提示）
- 详情抽屉补充「数据来源 / TW 单号 / 最近同步时间」

### 4. 前端：客户在库对账页（`web-customer-stock`）

- 差异核对中「订单未匹配」旁的「一键建单」：把未匹配的 TW 单批量同步为订单（调用 `POST /api/orders/sync-erp`，传 tw_nos），成功后 Toast + 可跳订单页
- 明细行「关联订单」列在同步后自动显示 TW 单号（已有 `linked_order_no` 逻辑）

## 是否有原型设计

是

## 实施步骤

1. **阶段一：原型设计** — 加载 `design-canvas` 技能，产出本次改动的 2 张界面原型（订单管理页「来源筛选 + 同步入口 + ERP 来源标识」、客户在库对账「订单未匹配一键建单」），完成后提交确认。
2. **阶段二：数据结构与后端同步服务** — `orders` 扩展来源字段并回填历史数据；新增 `ErpOrderSyncService`（按 TW 单幂等 upsert + 默认工序 + 留痕）与 `POST /api/orders/sync-erp`、来源统计接口；`getOrders` 支持来源过滤。涉及 `server/src/order/erp-order-sync.service.ts`、`order.service.ts`、`order.controller.ts`。
3. **阶段二：订单页来源维度** — 订单列表加来源筛选/ERP 徽标/同步按钮/详情来源信息。涉及 `src/pages/web-orders/index.tsx`、`src/components/orders/types.ts`。
4. **阶段二：在库对账一键建单** — 差异核对「订单未匹配」批量按 TW 单建单，与关联订单列联动。涉及 `src/pages/web-customer-stock/index.tsx`。
5. **阶段二：验证** — 接口 curl 校验（首次同步 86/或增量 0 新增、幂等重跑、来源统计）、前后端字段匹配核对，`pnpm validate` + `pnpm build:web`，并实测订单页可筛出 ERP 订单。

## 页面规格

### 全局导航

##### @nav(web-sidebar)
> type: sidebar
> platform: web

- @page(/web-dashboard) 看板
- @page(/web-orders) 订单管理
- @page(/web-schedule) 排程管理
- @page(/web-customer-stock) 客户在库对账
- @page(/web-audit-logs) 操作留痕

### 页面详情

##### @page(/web-orders) 订单管理

**核心职责**：统一维护所有来源的订单（手工 / Excel / ERP 托工单），并进行领取与流程推进。
**访问路径**：侧边栏「生产执行 → 订单管理」直达；从在库对账「关联订单」跳入时默认按 TW 单号搜索。
**布局**：顶部筛选栏（关键词 / 状态 / 优先级 / **来源** / 同步按钮 / 批量新增 / 新增订单 / 导出）→ 统计或批量条 → 表格（订单号 / 客户 / 产品 / 数量 / 交期 / 状态 / 领取人 / 操作）→ 底部分页。
**列表项字段**：订单号（ERP 单带徽标）/ 客户 / 料号 / 产品名称 / 数量 / 交期 / 状态 / 领取人 / 操作。
**状态**：
- 空态：无订单时展示"暂无订单，可新增或同步 ERP 托工单"
- 加载态：表格骨架 / 同步按钮转圈

**交互说明**

| 元素 | 动作 | 响应 | 传参 | 备注 |
|------|------|------|------|------|
| 来源下拉 | 选择 | 按 `data_source` 重新加载列表 | dataSource | 选项：全部/手工/Excel/ERP |
| 同步 ERP 托工单按钮 | 点击 | 调 `POST /api/orders/sync-erp`，Toast 显示新增/更新张数后刷新列表 | — | 按钮 loading，防重复点击 |
| ERP 徽标 | 点击 | 弹出轻提示展示 TW 单号与最近同步时间 | — | 仅 `data_source='erp'` |
| 订单行 | 点击 | 打开详情抽屉（含来源、TW 单号、操作留痕） | order_id | — |
| 详情抽屉来源区 | 展示 | 显示数据来源 / TW 单号 / 同步时间 / 可缴与结存数量 | — | 只读 |
| 领取 / 释放 | 点击 | 调 claim/release 接口并刷新 | order_id | 已留痕 |

##### @page(/web-customer-stock) 客户在库对账

**核心职责**：核对 ERP 在库数量与工厂对账数量，并把缺失料号/缺失订单补齐。
**访问路径**：侧边栏「财务与对账 → 客户在库对账」直达。
**布局**：同步状态卡 → 汇总卡 → 差异核对条（差异 / 料号缺失 / **订单未匹配** / 一键建档 / **一键建单**）→ Tabs（在库明细 / 差异核对 / 同步日志）→ 表格 → 分页。
**列表项字段**：TW 单号 / 料号 / 规格 / 投产数 / 已出货 / 可缴 / 结存 / 对账数量 / 对账状态 / 关联订单。

**交互说明**

| 元素 | 动作 | 响应 | 传参 | 备注 |
|------|------|------|------|------|
| 一键建单（N） | 点击 | 将未匹配的 TW 单同步为订单，Toast 统计并刷新关联订单列 | tw_nos | 无未匹配时按钮禁用 |
| 关联订单（TW 号） | 点击 | 跳转 @page(/web-orders) 并按该单号搜索 | order_no | 未建单时显示红色"未建单" |
| 一键建档（N） | 点击 | 调 `POST /api/parts/from-stock` 建零件档案 | partNumbers | 已实现 |
| 行留痕图标 | 点击 | 打开留痕抽屉 | entity_no=tw_no | 已实现 |
