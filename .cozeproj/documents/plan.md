# CNC 工厂管理 — PC Web 管理后台

## 概述

基于现有 CNC 工厂管理小程序的后端接口（NestJS + Supabase），新建一套 PC 端 Web 管理后台。采用左侧导航 + 右侧内容区的桌面布局，覆盖登录、数据看板、订单管理、排程管理、工序管理、报表统计六大模块。后端接口完全复用，仅新增前端页面。平台：web。

## 技术方案

| 维度 | 选择 | 理由 |
|------|------|------|
| 前端框架 | Taro H5（现有） | 复用组件库、Network、状态管理，零额外配置 |
| 布局模式 | 左侧 Sidebar + 顶栏 + 内容区 | PC 管理后台标准布局，信息密度高 |
| 样式方案 | Tailwind CSS（现有） | 跨端一致，开发效率高 |
| 状态管理 | Zustand（现有） | 管理登录态、全局筛选条件 |
| 后端接口 | 完全复用现有 NestJS API | 零后端改动 |
| 认证方式 | 复用现有 auth 模块 | 工号+密码登录，localStorage 存 token |

## 功能模块

### 1. 登录模块

复用 `/api/auth/login` 接口。Web 端登录页为独立全屏页面，登录后跳转看板。

### 2. 数据看板（Dashboard）

首页概览，调用 `/api/statistics/report`、`/api/orders/overview` 等接口，展示：
- 今日关键指标卡片（在产订单数、今日产出、出勤人数、设备利用率）
- 近期订单状态分布
- 排程日历概览（今日/明日任务数）

### 3. 订单管理

调用 `/api/orders` 系列接口，PC 端以表格为主：
- 订单列表（表格：订单号、客户、产品、数量、优先级、状态、交期）
- 多条件筛选（关键词、状态、优先级、客户）
- 订单详情抽屉（含工序流程图、生产记录）
- 新建/编辑订单弹窗
- Excel 导入/导出

### 4. 排程管理

调用 `/api/schedules` 系列接口：
- 排程列表/日历视图
- 按日期、机台、状态筛选
- 新建/编辑排程弹窗（选择订单、机台、工序、时间）
- 排程状态更新

### 5. 工序管理

调用 `/api/processes` 系列接口：
- 按订单查看工序流程（时间线/表格）
- 工序操作（开始、完成、记录产出、标记异常）
- 工序状态概览

### 6. 报表统计

调用 `/api/reports` 系列接口，PC 端充分利用宽屏展示：
- 生产日报（按日期+班次，表格+汇总）
- 考勤报表（按班组+日期范围，表格）
- 物料台账（按订单+日期，表格）
- 设备运行报表（按机台+日期，表格）
- 各报表支持 Excel 导出

## 是否有原型设计

否

## 页面规格

##### @nav(web-sidebar)
> type: sidebar
> platform: web

- @page(/pages/web-login/index) 登录（全屏，无侧边栏）
- @page(/pages/web-dashboard/index) 看板 | icon: LayoutDashboard
- @page(/pages/web-orders/index) 订单 | icon: ClipboardList
- @page(/pages/web-schedule/index) 排程 | icon: CalendarDays
- @page(/pages/web-process/index) 工序 | icon: GitBranch
- @page(/pages/web-reports/index) 报表 | icon: BarChart3

---

##### @page(/pages/web-login/index) 登录

**核心职责**：管理员/员工通过工号+密码登录 Web 管理后台。
**访问路径**：直接访问，或未登录时从任意页面重定向至此。
**布局**：全屏居中卡片，左侧品牌区域 + 右侧登录表单。

**交互说明**

| 元素 | 动作 | 响应 | 传参 | 备注 |
|------|------|------|------|------|
| 工号输入框 | 输入 | 实时更新 state | — | — |
| 密码输入框 | 输入 | 实时更新 state | — | — |
| 登录按钮 | 点击 | POST /api/auth/login，成功跳转 @page(/pages/web-dashboard/index) | employee_no, password | — |
| 注册入口 | 点击 | 展开注册表单 | — | 复用现有 register-auto 接口 |

---

##### @page(/pages/web-dashboard/index) 数据看板

**核心职责**：一屏展示工厂当日核心运营指标。
**访问路径**：侧边栏导航直达。
**布局**：顶栏（用户信息+退出）+ 四宫格指标卡片 + 订单状态概览 + 今日排程摘要。

**交互说明**

| 元素 | 动作 | 响应 | 传参 | 备注 |
|------|------|------|------|------|
| Logo | 点击 | 跳转 @page(/pages/web-dashboard/index) | — | — |
| 日期选择器 | 切换 | 刷新看板数据 | date | 默认今日 |
| 指标卡片-在产订单 | 点击 | 跳转 @page(/pages/web-orders/index)?status=in_production | — | — |
| 指标卡片-出勤人数 | 点击 | 跳转考勤报表 | — | — |
| 订单状态分布 | 点击某状态 | 跳转 @page(/pages/web-orders/index)?status=xxx | status | — |
| 侧边导航项 | 点击 | 跳转对应页面 | — | — |

---

##### @page(/pages/web-orders/index) 订单管理

**核心职责**：管理所有生产订单，支持筛选、新建、导入导出、查看详情。
**访问路径**：侧边栏导航直达。
**布局**：顶栏 + 筛选区（搜索框+状态+优先级+客户） + 操作栏（新建/导入/导出） + 订单表格 + 分页。

**列表项字段**：订单号 / 客户名称 / 产品名称 / 料号 / 数量 / 优先级 / 状态 / 交期 / 操作

**交互说明**

| 元素 | 动作 | 响应 | 传参 | 备注 |
|------|------|------|------|------|
| Logo | 点击 | 跳转 @page(/pages/web-dashboard/index) | — | — |
| 搜索框 | 输入 | 防抖搜索（关键词/料号/客户） | keyword, part_number, customer_name | — |
| 状态筛选 | 选择 | 刷新列表 | status | 下拉：全部/待处理/生产中/已完成 |
| 优先级筛选 | 选择 | 刷新列表 | priority | — |
| 新建订单按钮 | 点击 | 弹出 @modal(order-form) | — | — |
| 导入按钮 | 点击 | 弹出 @modal(import-dialog) | — | 上传 Excel |
| 导出按钮 | 点击 | 下载 Excel | status/ids | — |
| 订单行 | 点击 | 展开 @sheet(order-detail) | order_id | 右侧抽屉 |
| 操作列-编辑 | 点击 | 弹出 @modal(order-form) | order_id | — |
| 分页 | 翻页 | 刷新列表 | page, pageSize | — |

**弹窗 order-form**：
- 标题：新建订单 / 编辑订单
- 字段：订单号、客户名称、产品名称、料号、数量、优先级、交期、备注
- 操作：保存（POST/PUT）、取消

**弹窗 import-dialog**：
- 标题：导入订单
- 内容：上传 Excel 文件 + 下载模板链接
- 操作：确认导入、取消

**抽屉 order-detail**：
- 标题：订单详情（订单号）
- 内容：基本信息 + 工序流程时间线 + 生产记录表格
- 操作：关闭

---

##### @page(/pages/web-schedule/index) 排程管理

**核心职责**：管理生产排程，安排机台和人员任务。
**访问路径**：侧边栏导航直达。
**布局**：顶栏 + 日期选择 + 筛选（机台/状态） + 排程表格 + 新建按钮。

**列表项字段**：排程ID / 订单号 / 工序名 / 机台号 / 操作人 / 开始时间 / 结束时间 / 状态 / 进度 / 操作

**交互说明**

| 元素 | 动作 | 响应 | 传参 | 备注 |
|------|------|------|------|------|
| Logo | 点击 | 跳转 @page(/pages/web-dashboard/index) | — | — |
| 日期选择器 | 切换 | 刷新列表 | date | 默认今日 |
| 机台筛选 | 选择 | 刷新列表 | machine_id | — |
| 状态筛选 | 选择 | 刷新列表 | status | — |
| 新建排程按钮 | 点击 | 弹出 @modal(schedule-form) | — | — |
| 排程行-编辑 | 点击 | 弹出 @modal(schedule-form) | schedule_id | — |
| 排程行-删除 | 点击 | 弹出 @modal(confirm-delete) | schedule_id | — |
| 排程行-更新状态 | 点击 | 下拉选择状态 | status | 内联操作 |

**弹窗 schedule-form**：
- 标题：新建排程 / 编辑排程
- 字段：订单（下拉选择）、机台（下拉选择）、工序名、开始时间、结束时间、操作人、备注
- 操作：保存、取消

**弹窗 confirm-delete**：
- 标题：确认删除
- 内容：确认删除该排程？
- 操作：确认（删除并刷新）、取消

---

##### @page(/pages/web-process/index) 工序管理

**核心职责**：查看和管理所有订单的工序流程，支持工序操作。
**访问路径**：侧边栏导航直达。
**布局**：顶栏 + 订单选择（搜索下拉） + 工序列表（表格/时间线切换）。

**列表项字段**：序号 / 工序名 / 状态 / 机台 / 操作人 / 产出数量 / 开始时间 / 完成时间 / 操作

**交互说明**

| 元素 | 动作 | 响应 | 传参 | 备注 |
|------|------|------|------|------|
| Logo | 点击 | 跳转 @page(/pages/web-dashboard/index) | — | — |
| 订单搜索 | 输入/选择 | 加载该订单工序列表 | order_id | 搜索下拉 |
| 视图切换 | 点击 | 表格/时间线切换 | — | Toggle |
| 工序行-开始 | 点击 | 弹出 @modal(process-start) | process_id | 仅 pending 状态 |
| 工序行-完成 | 点击 | 弹出 @modal(process-complete) | process_id | 仅 in_progress |
| 工序行-记录产出 | 点击 | 弹出 @modal(process-output) | process_id | 仅 in_progress |
| 工序行-标记异常 | 点击 | 弹出 @modal(process-exception) | process_id | — |

**弹窗 process-start**：
- 字段：选择机台、选择操作人
- 操作：确认开始、取消

**弹窗 process-complete**：
- 字段：产出数量
- 操作：确认完成、取消

**弹窗 process-output**：
- 字段：本次产出数量
- 操作：保存、取消

**弹窗 process-exception**：
- 字段：异常描述
- 操作：确认标记、取消

---

##### @page(/pages/web-reports/index) 报表统计

**核心职责**：多维度查看和导出生产数据报表。
**访问路径**：侧边栏导航直达。
**布局**：顶栏 + 报表类型 Tabs（生产日报/考勤报表/物料台账/设备报表） + 筛选条件 + 数据表格 + 导出按钮。

**交互说明**

| 元素 | 动作 | 响应 | 传参 | 备注 |
|------|------|------|------|------|
| Logo | 点击 | 跳转 @page(/pages/web-dashboard/index) | — | — |
| Tabs-生产日报 | 点击 | 切换至生产日报 | — | POST /api/reports/production |
| Tabs-考勤报表 | 点击 | 切换至考勤报表 | — | POST /api/reports/attendance |
| Tabs-物料台账 | 点击 | 切换至物料台账 | — | POST /api/reports/material |
| Tabs-设备报表 | 点击 | 切换至设备报表 | — | POST /api/reports/equipment |
| 日期选择 | 切换 | 刷新报表 | date | — |
| 班次选择 | 选择 | 刷新报表 | shift | 白班/夜班 |
| 班组筛选 | 选择 | 刷新报表 | team | 仅考勤报表 |
| 机台选择 | 选择 | 刷新报表 | machine_id | 仅设备报表 |
| 导出按钮 | 点击 | 下载 Excel | — | 各报表对应导出接口 |
| 班次管理按钮 | 点击 | 弹出 @modal(shift-management) | — | 仅考勤报表 Tab |

**弹窗 shift-management**：
- 标题：员工班次管理
- 内容：员工列表（姓名、当前班组、当前班次），支持批量修改
- 操作：保存、取消

## 实施步骤

1. **搭建 Web 布局框架**：创建 Sidebar 布局组件、WebLogin 页面、注册 Web 端路由（修改 app.config.ts 添加 Web 页面）、实现登录逻辑。关键文件：`src/web/layout.tsx`、`src/pages/web-login/index.tsx`、`src/app.config.ts`

2. **开发数据看板**：实现 Dashboard 页面，调用统计接口展示指标卡片和概览数据。关键文件：`src/pages/web-dashboard/index.tsx`

3. **开发订单管理**：实现订单列表（表格+筛选）、新建/编辑弹窗、详情抽屉、导入导出功能。关键文件：`src/pages/web-orders/index.tsx`

4. **开发排程管理**：实现排程列表、日期/机台筛选、新建/编辑/删除排程。关键文件：`src/pages/web-schedule/index.tsx`

5. **开发工序管理**：实现订单工序查看、工序操作（开始/完成/产出/异常）。关键文件：`src/pages/web-process/index.tsx`

6. **开发报表统计**：实现四类报表（生产/考勤/物料/设备）Tabs 切换、筛选、数据表格、Excel 导出。关键文件：`src/pages/web-reports/index.tsx`

7. **验证与构建**：执行 `pnpm validate` 校验、`pnpm build` 编译检查、修复问题。
