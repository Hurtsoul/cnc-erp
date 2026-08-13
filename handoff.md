# CNC 工厂管理系统 — 项目交接文档

> 版本：v3.0 | 更新日期：2026-08-07

---

## 一、项目概述

### 产品定位

CNC 加工中心车间管理系统，覆盖**员工打卡、排程调度、订单管理、生产统计、设备管理**全流程。以微信小程序为主要入口，同时支持 H5 端访问。

### 核心业务流程

```
员工扫码上机 → 系统自动打卡 → 填写生产信息(产量/装夹时间) → 下机下班
                ↓
         排程调度(经理) → 订单导入(文本格式) → 统计报表/日报周报 → 企业微信通知
```

---

## 二、技术架构

### 2.1 前端（Taro 小程序）

| 技术 | 版本 | 说明 |
|------|------|------|
| Taro | 4.1.9 | 跨端框架（微信/抖音小程序 + H5） |
| React | 18.x | UI 框架 |
| TypeScript | 5.4.x | 类型系统 |
| Tailwind CSS | 4.1.x | 原子化样式 |
| lucide-react-taro | 1.4.x | 图标库 |
| shadcn/ui (Taro) | 定制版 | 组件库 `@/components/ui/*` |

### 2.2 后端（NestJS）

| 技术 | 版本 | 说明 |
|------|------|------|
| NestJS | 10.4.x | 后端框架 |
| Supabase | 2.95.x | PostgreSQL 数据库 + 认证 |
| @nestjs/schedule | 6.1.x | Cron 定时任务 |
| xlsx | 0.18.x | Excel 导出 |

### 2.3 部署架构

```
[微信小程序/H5] → [Vite Proxy(:5000)] → [NestJS API(:3000)] → [Supabase PostgreSQL]
                                                ↓
                                         [企业微信 Webhook]
                                         [Cron 定时任务]
```

- 前端开发端口：5000（H5 热更新）
- 后端 API 端口：3000
- Vite 代理：`/api` → `http://localhost:3000/api`

---

## 三、前端页面结构

### 3.1 页面清单

| 页面路径 | TabBar | 功能 |
|----------|--------|------|
| `pages/index/index` | 打卡 | 首页：扫码上机、上下班打卡、上机列表 |
| `pages/schedule/index` | 排程 | 排程管理、生产信息填写 |
| `pages/orders/index` | 订单 | 订单列表、工序管理、生产记录、文本导入、导出 |
| `pages/profile/index` | 我的 | 个人信息、机台管理、统计报表入口 |
| `pages/login/index` | - | 登录页 |
| `pages/qrcode/index` | - | 二维码生成/下载 |
| `pages/machine-management/index` | - | 机台管理（40台 CNC） |
| `pages/process-management/index` | - | 工序管理（订单工序CRUD） |
| `pages/reports/index` | - | 报表入口页（支持班次筛选） |
| `pages/production-report/index` | - | 生产日报 |
| `pages/attendance-report/index` | - | 考勤报表 |
| `pages/material-report/index` | - | 物料报表（料号汇总） |
| `pages/equipment-report/index` | - | 设备报表 |

### 3.2 组件库

通用 UI 组件位于 `src/components/ui/`，包含 40+ 组件（Button、Input、Card、Dialog、Tabs、Toast 等）。**新增页面必须优先使用组件库**，禁止用 View/Text 手搓通用组件。

### 3.3 网络请求

- 封装：`src/network.ts`（`Network.request` / `Network.uploadFile` / `Network.downloadFile`）
- 自动拼接 `PROJECT_DOMAIN` 环境变量
- 禁止直接使用 `Taro.request`
- URL 必须使用 `/api/xxx` 相对路径，禁止硬编码域名

---

## 四、后端模块结构

### 4.1 API 路由清单

| 路由前缀 | Controller | 核心功能 |
|----------|------------|----------|
| `/api/auth` | auth | 登录认证 |
| `/api/attendance` | attendance | 上下班打卡、上机/下机、考勤报表 |
| `/api/schedules` | schedule | 排程 CRUD |
| `/api/orders` | order | 订单查询、**文本导入**、导出、概览 |
| `/api/machines` | machine | 机台管理、状态监控 |
| `/api/processes` | process | 工序管理 |
| `/api/production` | production | 生产记录 |
| `/api/reports` | reports | 生产/考勤/物料/设备报表 |
| `/api/statistics` | statistics | 统计汇总 |
| `/api/notification` | notification | 通知设置、企业微信推送 |
| `/api/qrcode` | qrcode | 二维码生成 |
| `/api/export` | export | Excel 导出 |

### 4.2 数据库表结构（Supabase PostgreSQL）

| 表名 | 说明 | 关键字段 |
|------|------|----------|
| `employees` | 员工信息 | id, name, employee_no, position, is_management |
| `cnc_machines` | CNC 机台 | id, name, machine_no, status |
| `attendance_records` | 考勤记录 | id, employee_id, date, clock_in, clock_out |
| `employee_machines` | 上机记录 | id, employee_id, machine_id, date, start_time, end_time, status |
| `schedules` | 排程 | id, order_id, machine_id, employee_id, date, process |
| `orders` | 订单 | id, order_no, customer, product, quantity, priority, deadline |
| `order_processes` | 订单工序 | id, order_id, process_name |
| `production_records` | 生产记录 | id, schedule_id, quantity, setup_time, created_at |
| `machine_production_info` | 机台生产信息 | id, machine_id, employee_id, date, quantity, setup_time |
| `notification_settings` | 通知配置 | id, webhook_url, daily_enabled, weekly_enabled |

### 4.3 Cron 定时任务

| 任务 | Cron 表达式 | 说明 |
|------|------------|------|
| 自动下班检测 | `* * * * *`（每分钟） | 检查白班/夜班结束时间，自动下班打卡 |
| 日报推送 | `0 8 * * *`（每天8:00） | 生成并推送生产日报到企业微信 |
| 周报推送 | `0 20 * * *`（每天20:00检查） | 每周五20:00推送周报 |
| 数据清理 | `0 3 * * *`（每天3:00） | 清理过期的临时数据 |
| 上机状态检测 | `* * * * *`（每分钟） | 检测异常上机状态并处理 |

### 4.4 通知公式（重要）

| 统计项 | 公式 | 单位 |
|--------|------|------|
| 总产量 | Σ(当班产量 × 模穴数) | 件 |
| 总装夹时间 | Σ(装夹时间(秒) × 当班产量) ÷ 3600 | 小时 |
| 时间范围 | 使用北京时间（UTC+8），查询条件带 `+08:00` | - |

---

## 五、环境配置

### 5.1 环境变量

**前端** `.env.local`：
```
PROJECT_DOMAIN=<线上域名>
```

**后端** `server/.env`：
```
SUPABASE_URL=<Supabase 项目 URL>
SUPABASE_KEY=<Supabase anon key>
```

### 5.2 小程序配置

- `project.config.json`：微信小程序配置（appid、packOptions 排除 assets）
- `project.tt.json`：抖音小程序配置

### 5.3 跨端兼容要点

| 问题 | 解决方案 |
|------|----------|
| Text 换行白屏(H5) | 垂直 Text 添加 `block` 类 |
| Input 样式失效(H5) | View 包裹，样式放 View |
| Fixed+Flex 失效(H5) | 使用 `style={{ position:'fixed', display:'flex' }}` |
| 底部 TabBar 遮挡 | 固定元素 `bottom: 50+` |
| 原生组件不可用(H5) | `Taro.getEnv()` 检测 + H5 降级提示 |

---

## 六、订单文本导入

### 6.1 格式规范

每条订单一行，字段用逗号分隔（支持中英文逗号混用）：

```
订单号,客户名称,产品名称,料号,数量,优先级,截止日期
```

### 6.2 默认模板

```
订单号,客户名称,产品名称,料号,数量,优先级,截止日期
ORD-001,ABC公司,零件A,PN-001,100,高,2026-08-01
ORD-002,XYZ公司,零件B,PN-002,200,中,2026-08-15
ORD-003,DEF公司,零件C,PN-003,50,低,2026-08-20
```

### 6.3 字段说明

| 字段 | 必填 | 说明 |
|------|------|------|
| 订单号 | 是 | 唯一标识 |
| 客户名称 | 否 | 客户公司名 |
| 产品名称 | 否 | 产品名称 |
| 料号 | 否 | 如 PN-001 |
| 数量 | 否 | 默认1 |
| 优先级 | 否 | 高/中/低 或 1/2/3，默认3 |
| 截止日期 | 否 | 格式 YYYY-MM-DD |

### 6.4 合并规则

导入的订单如果与已有订单的**订单号 + 客户名称 + 产品名称**完全相同，数量会自动相加。

---

## 七、开发与部署

### 7.1 本地开发

```bash
# 安装依赖
pnpm install

# 启动开发环境（前端5000 + 后端3000，支持热更新）
cd /workspace/projects && coze dev

# 类型检查 + ESLint
pnpm validate

# 编译构建
pnpm build          # 全量
pnpm build:web      # H5
pnpm build:weapp    # 微信小程序
pnpm build:tt       # 抖音小程序
pnpm build:server   # 后端
```

### 7.2 热更新

- 修改代码后等待自动编译完成，无需重启
- 仅修改 `nest-cli.json`、`tsconfig.json`、`.env` 时需手动重启：`cd /workspace/projects && coze dev`

### 7.3 Git 提交规范

```
feat: 新增功能
fix: 修复bug
style: 样式调整
refactor: 重构
chore: 构建/配置
```

### 7.4 部署清单

1. 确认 `PROJECT_DOMAIN` 环境变量正确
2. 微信公众平台配置合法域名（request/download/upload）
3. `project.config.json` appid 替换为正式 appid（当前为游客模式 touristappid）
4. 执行 `pnpm build:weapp` 生成小程序包
5. 上传到微信后台提审
6. 后端部署并确认 Cron 定时任务运行
7. 测试企业微信 Webhook 通知

---

## 八、关键业务规则

### 8.1 上机规则

- 一个员工可同时操作多台机器
- 一台机器同时只能有一个操作员
- 上机时自动触发上班打卡（如当天未打卡）
- 夜班时间：20:00 ~ 次日08:00

### 8.2 白班人数统计

- 白班员工数 = 当天上机的员工数 - 管理人员（`is_management = true` 的员工不计入）

### 8.3 企业微信通知

- 配置路径：通知设置 → Webhook URL
- 支持日报（每天8:00）、周报（每周五20:00）自动推送
- URL 前缀异常时自动清理

---

## 九、文件目录结构

```
/workspace/projects/
├── src/                          # 前端（Taro）
│   ├── pages/                    # 页面
│   │   ├── index/               # 打卡首页
│   │   ├── login/               # 登录
│   │   ├── schedule/            # 排程
│   │   ├── orders/              # 订单（含工序管理、生产记录）
│   │   ├── profile/             # 我的
│   │   ├── qrcode/              # 二维码
│   │   ├── machine-management/  # 机台管理
│   │   ├── process-management/  # 工序管理
│   │   ├── reports/             # 统计报表（支持班次筛选）
│   │   ├── production-report/   # 生产日报
│   │   ├── attendance-report/   # 考勤报表
│   │   ├── material-report/     # 物料报表
│   │   └── equipment-report/    # 设备报表
│   ├── components/
│   │   ├── ui/                  # 通用组件库（40+ 组件）
│   │   └── orders/              # 订单专用组件（卡片、抽屉、表单等）
│   ├── network.ts               # 网络请求封装
│   └── app.config.ts            # 应用配置
├── server/                       # 后端（NestJS）
│   └── src/
│       ├── attendance/          # 考勤/上机
│       ├── auth/                # 认证
│       ├── notification/        # 通知/日报/周报
│       ├── order/               # 订单/导入
│       ├── schedule/            # 排程
│       ├── reports/             # 报表
│       ├── machine/             # 机台
│       └── ...                  # 其他模块
├── project.config.json          # 微信小程序配置
├── project.tt.json              # 抖音小程序配置
└── .env.local                   # 前端环境变量
```

---

## 十、已知限制与注意事项

1. **小程序 AppID**：当前为游客模式（touristappid），正式上线需替换
2. **文件上传**：小程序端使用 `chooseMessageFile`，H5 端使用 input[type=file]
3. **图片资源**：除 TabBar 图标外，所有图片/视频必须上传 TOS 对象存储
4. **TabBar 图标**：必须使用本地 PNG（`src/assets/tabbar/`），小程序不支持 base64/SVG
5. **样式限制**：禁止使用 `w-[340px]` 等 Tailwind 任意值，禁止硬编码 px
6. **北京时间**：所有时间范围查询必须使用 `+08:00` 时区标识
7. **组件优先**：通用 UI 必须优先使用 `@/components/ui/*`

---

## 十一、联系人与资源

| 角色 | 说明 |
|------|------|
| 开发 | 详见 Git 提交记录 |
| Supabase 控制台 | 管理 PostgreSQL 数据库、认证 |
| 微信公众平台 | 管理小程序版本、合法域名 |
| 企业微信 | 管理 Webhook 机器人 |

---

*文档生成时间：2026-08-07*
