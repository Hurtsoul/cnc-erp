# 订单页面改造：加工流程可视化 + 物料跟踪

## 概述

改造现有订单页面，在订单卡片上直接展开/折叠展示完整的工序流程图，新增物料跟踪码体系（类似快递单号），实现物料从到料到各加工环节的全链路可视化追踪。每个工序节点支持开始加工、记录产出、标记完成、备注异常等操作，并记录操作人和时间。平台：mobile（微信小程序）。涉及 Supabase 数据库集成。

## 技术方案

| 维度 | 选择 | 理由 |
|------|------|------|
| 流程展示 | 卡片内展开/折叠 | 用户选择，不跳页，列表即可浏览全流程 |
| 物料跟踪 | 唯一跟踪码 MT-YYYYMMDD-XXXX | 绑定订单号+料号，支持扫码/手动查询 |
| 工序管控 | 节点级操作按钮 | 每个工序可直接开始/完成/记录产出/备注异常 |
| 数据库 | Supabase（已有） | 复用现有 orders / order_processes 表，扩展字段 |
| 后端 | NestJS（已有） | 扩展 order / process 模块 |

## 功能模块

### 1. 物料跟踪码体系

- 订单创建或物料到料时生成唯一跟踪码，格式：`MT-YYYYMMDD-XXXX`（如 MT-20250115-0023）
- 跟踪码绑定订单号 + 料号，全局唯一
- 支持通过跟踪码或订单号查询物料当前位置

**orders 表新增字段**：

| 字段 | 类型 | 说明 |
|------|------|------|
| tracking_no | varchar | 物料跟踪码，唯一 |
| material_status | varchar | 物料状态：pending_arrival / arrived / in_production / completed |
| arrival_time | timestamptz | 实际到料时间（已有 arrival_date，复用或新增） |

### 2. 工序流程图（卡片内展开）

订单卡片改造为两部分：
- **收起态**（默认）：显示订单基本信息 + 当前工序名 + 进度条 + 跟踪码
- **展开态**：显示完整工序流程时间线

展开态工序时间线结构：
```
● 物料到料  ───  2025-01-15 09:00  ───  跟踪码: MT-20250115-0023
│
○ 工序1: 粗车  ───  进行中  ───  张三 / CNC-03  ───  产出: 80/100
│        [开始] [记录产出] [完成] [异常]
│
○ 工序2: 精铣  ───  待处理  ───  未分配
│
○ 工序3: 质检  ───  待处理  ───  未分配
│
○ 工序4: 包装  ───  待处理  ───  未分配
```

每个工序节点显示：
- 工序名称 + 序号
- 状态（待处理/进行中/已完成/异常）
- 操作人 + 设备（进行中/已完成时显示）
- 产出数量 / 计划数量
- 开始时间 / 完成时间
- 操作按钮（根据状态动态显示）

### 3. 工序节点操作

| 操作 | 触发条件 | 行为 |
|------|----------|------|
| 开始加工 | 状态=pending 且前一工序已完成 | 弹窗选择操作人+设备，记录 start_time |
| 记录产出 | 状态=in_progress | 弹窗输入产出数量 |
| 标记完成 | 状态=in_progress | 记录 end_time，产出数量，更新状态 |
| 备注异常 | 任意状态 | 弹窗输入异常描述，标记为 exception 状态 |

### 4. 后端接口扩展

| 接口 | 方法 | 说明 |
|------|------|------|
| /api/orders/:id/tracking | POST | 生成/更新物料跟踪码 |
| /api/orders/tracking/:tracking_no | GET | 通过跟踪码查询订单及工序状态 |
| /api/orders/:id/material-status | PATCH | 更新物料状态（到料确认） |
| /api/processes/:id/start | POST | 开始工序（已有，需扩展异常处理） |
| /api/processes/:id/complete | POST | 完成工序（已有） |
| /api/processes/:id/exception | POST | 标记工序异常 |
| /api/processes/:id/output | PATCH | 记录工序产出 |

## 是否有原型设计

是

## 实施步骤

### 阶段一：原型设计

1. **原型设计** — 加载 `design-canvas` 技能，按 mobile 端规范设计订单页面改造原型，包括：卡片收起态、卡片展开态（工序流程时间线）、工序操作弹窗（开始加工/记录产出/完成/异常）、物料跟踪码展示。原型完成后提示用户验收确认，调用 done 工具提交等候确认。

### 阶段二：代码开发

2. **数据库扩展** — orders 表新增 tracking_no、material_status 字段；order_processes 表新增 exception_note 字段。编写后端接口：生成跟踪码、到料确认、跟踪码查询、工序异常标记、产出记录更新。涉及文件：`server/src/order/order.service.ts`、`server/src/order/order.controller.ts`、`server/src/process/process.controller.ts`、`server/src/process/process.service.ts`

3. **订单卡片改造** — 重写 OrderCard 组件，支持展开/折叠，展开态显示工序流程时间线（物料到料节点 + 各工序节点），每个节点显示状态、操作人、设备、产出、时间。新增物料跟踪码展示区域。涉及文件：`src/components/orders/order-card.tsx`、`src/components/orders/types.ts`

4. **工序操作交互** — 实现工序节点上的操作按钮及对应弹窗：开始加工（选人+设备）、记录产出（输入数量）、标记完成、备注异常。涉及文件：`src/components/orders/process-action-dialog.tsx`（新增）、`src/components/orders/order-card.tsx`

5. **跟踪码功能集成** — 订单页面增加「到料确认」操作生成跟踪码，订单卡片展示跟踪码。支持通过跟踪码搜索订单。涉及文件：`src/pages/orders/index.tsx`、`src/components/orders/order-action-drawer.tsx`

6. **验证与编译** — 执行 `pnpm validate` 校验，修复所有 error，执行 `pnpm build` 编译检查。涉及文件：全局

## 页面规格

##### @nav(mobile-tabbar)
> type: tabbar
> platform: mobile

- @page(/) 打卡 | icon: clock
- @page(/schedule) 排程 | icon: gantt-chart
- @page(/orders) 订单 | icon: clipboard-list
- @page(/profile) 我的 | icon: user

##### @page(/orders) 订单

**核心职责**：展示所有订单及其加工流程进度，支持物料跟踪和工序管控。
**访问路径**：TabBar 直达。
**布局**：
- 顶部：搜索栏 + 筛选按钮
- 统计栏：全部/待处理/生产中/已完成/逾期
- 主体：订单卡片列表（可展开/折叠）
- 每张卡片展开后显示完整工序流程时间线

**列表项字段**：订单号 / 跟踪码 / 料号 / 客户 / 数量 / 优先级 / 物料状态 / 当前工序 / 进度 / 交期

**状态**：
- 空态：显示"暂无订单"提示
- 加载态：Skeleton 骨架屏

**交互说明**

| 元素 | 动作 | 响应 | 传参 | 备注 |
|------|------|------|------|------|
| 订单卡片 | 点击 | 展开/折叠工序流程时间线 | — | 默认收起，点击展开 |
| 卡片更多按钮 | 点击 | 弹出 @sheet(order-actions) | — | 长按也触发 |
| 工序节点-开始 | 点击 | 弹出 @modal(process-start) | process_id | 仅 pending 且前置完成 |
| 工序节点-记录产出 | 点击 | 弹出 @modal(process-output) | process_id | 仅 in_progress |
| 工序节点-完成 | 点击 | 弹出 @modal(process-complete) | process_id | 仅 in_progress |
| 工序节点-异常 | 点击 | 弹出 @modal(process-exception) | process_id | 任意状态 |
| 搜索栏 | 输入 | 按订单号/跟踪码/料号/客户名筛选 | keyword | 支持跟踪码搜索 |
| 统计Tab | 点击 | 切换状态筛选 | status | — |
| 下拉 | 下拉刷新 | 重新加载订单列表 | — | — |
| 筛选按钮 | 点击 | 展开 @sheet(filter-panel) | — | 料号/客户/优先级筛选 |

**弹窗 process-start**：
- 标题："开始加工"
- 内容：选择操作人（下拉）、选择设备（下拉）
- 操作：确认（调用 start 接口，刷新列表）、取消

**弹窗 process-output**：
- 标题："记录产出"
- 内容：输入产出数量（数字输入框）
- 操作：确认（调用 output 接口，刷新列表）、取消

**弹窗 process-complete**：
- 标题："完成工序"
- 内容：确认产出数量（可修改）
- 操作：确认（调用 complete 接口，刷新列表）、取消

**弹窗 process-exception**：
- 标题："备注异常"
- 内容：输入异常描述（多行文本）
- 操作：确认（调用 exception 接口，刷新列表）、取消

**底部面板 order-actions**：
- 操作项：到料确认（生成跟踪码）、工序管理、编辑订单、标记完成、删除订单
- 到料确认仅在 material_status=pending_arrival 时显示

**底部面板 filter-panel**：
- 筛选条件：料号、客户名称、优先级（P0-P3）
- 操作：确认（刷新列表）、重置
