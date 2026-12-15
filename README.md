# CNC 工厂管理系统

这是一个基于 [Taro 4](https://docs.taro.zone/docs/) + [Nest.js](https://nestjs.com/) 的前后端分离项目，专为 CNC 加工车间设计，覆盖**打卡考勤、扫码上机、排程管理、订单管理、生产统计、设备管理**全流程。

## 核心功能

| 模块 | 功能 | 说明 |
|------|------|------|
| 打卡 | 扫码上机、上下班打卡 | 记录员工工作时间，自动触发上班打卡 |
| 排程 | 排程管理、生产信息填写 | 安排生产任务，填写产量/装夹时间 |
| 订单 | 订单管理、工序管理、生产记录 | 管理生产订单，支持文本批量导入 |
| 统计 | 生产/考勤/物料/设备报表 | 多维度统计，支持班次筛选（白班/夜班） |
| 设备 | 机台管理、二维码生成 | 40台 CNC 设备管理，扫码上机 |
| 通知 | 企业微信日报/周报 | 自动推送生产数据到企业微信 |
| 帮助与反馈 | 操作指南、意见反馈 | 离线帮助手册；员工提交反馈、查看处理进度，管理员可回复 |

## 技术栈

- **整体框架**: Taro 4.1.9（跨端：微信小程序 + 抖音小程序 + H5）
- **语言**: TypeScript 5.4.5
- **渲染**: React 18.0.0
- **样式**: TailwindCSS 4.1.18 + weapp-tailwindcss 4.9.2
- **状态管理**: Zustand 5.0.9
- **图标库**: lucide-react-taro
- **工程化**: Vite 4.2.0
- **包管理**: pnpm
- **运行时**: Node.js >= 18
- **服务端**: NestJS 10.4.15
- **数据库**: Supabase (PostgreSQL)
- **定时任务**: @nestjs/schedule 6.1.x
- **Excel 导出**: xlsx 0.18.x

## 项目结构

```
├── .cozeproj/                # Coze 平台配置
│   └── scripts/              # 构建和运行脚本
├── config/                   # Taro 构建配置
│   ├── index.ts              # 主配置文件
│   ├── dev.ts                # 开发环境配置
│   └── prod.ts               # 生产环境配置
├── server/                   # NestJS 后端服务
│   └── src/
│       ├── main.ts           # 服务入口
│       ├── app.module.ts     # 根模块
│       ├── attendance/       # 考勤/上机模块
│       ├── auth/             # 认证模块
│       ├── notification/     # 通知/日报/周报模块
│       ├── order/            # 订单/导入模块
│       ├── schedule/         # 排程模块
│       ├── reports/          # 报表模块
│       ├── machine/          # 机台模块
│       ├── feedback/         # 意见反馈模块（提交/查询/管理员回复）
│       └── ...               # 其他模块
├── src/                      # 前端源码
│   ├── pages/                # 页面组件
│   │   ├── index/            # 打卡首页
│   │   ├── schedule/         # 排程
│   │   ├── orders/           # 订单（含工序管理、生产记录）
│   │   ├── profile/          # 我的
│   │   ├── reports/          # 统计报表
│   │   ├── production-report/  # 生产日报
│   │   ├── attendance-report/  # 考勤报表
│   │   ├── material-report/    # 物料报表
│   │   ├── equipment-report/   # 设备报表
│   │   └── help-feedback/      # 帮助与反馈（操作指南 + 意见反馈）
│   ├── components/
│   │   ├── ui/               # 通用组件库（40+ 组件）
│   │   └── orders/           # 订单专用组件
│   ├── presets/              # 框架预置逻辑
│   ├── utils/                # 工具函数
│   ├── network.ts            # 网络请求封装
│   ├── app.tsx               # 应用入口
│   ├── app.config.ts         # 应用配置
│   └── app.css               # 全局样式
├── docs/                     # 技术文档
├── 操作手册.md               # 管理员操作手册
├── 使用手册.md               # 用户使用手册
├── handoff.md                # 项目交接文档
├── project.config.json       # 微信小程序项目配置
├── project.tt.json           # 抖音小程序配置
└── .env.local                # 环境变量
```

## 快速开始

### 安装依赖

```bash
pnpm install
```

### 本地开发

同时启动 H5 前端和 NestJS 后端：

```bash
coze dev
```

- 前端地址：http://localhost:5000
- 后端地址：http://localhost:3000

单独启动：

```bash
pnpm dev:web      # 仅 H5 前端
pnpm dev:weapp    # 仅微信小程序
pnpm dev:server   # 仅后端服务
```

### 构建

```bash
pnpm build        # 构建所有（H5 + 小程序 + 后端）
pnpm build:web    # 仅构建 H5，输出到 dist-web
pnpm build:weapp  # 仅构建微信小程序，输出到 dist
pnpm build:server # 仅构建后端
```

### 类型检查与验证

```bash
pnpm validate     # TypeScript + ESLint 检查
```

### 自动化测试

```bash
pnpm test          # 运行全部测试：前端 Vitest + 后端 Jest
pnpm test:front    # 仅前端单元测试（Vitest，tests/ 目录）
# 后端：cd server && pnpm test（Jest，server/test/ 目录）
```

测试覆盖：日期/工时等纯函数、考勤过滤纯逻辑、订单日期解析等。抽离到共享模块的纯函数保证前后端口径一致。

### 帮助与反馈

- 前端页面：`src/pages/help-feedback/`，入口为「我的 → 帮助与反馈」，全员可见。
  - 使用帮助：静态内置的分组操作指南（`help-content.ts`），离线可读。
  - 意见反馈：类型选择（功能建议/问题故障/数据问题/其他）+ 描述（必填，≤500字）+ 联系方式（选填），并展示本人历史反馈与回复。
- 后端接口（`server/src/feedback/`，前缀 `/api/feedback`）：
  - `POST /api/feedback`：登录员工提交（`employee_id` 以 JWT 为准，防止伪造）。
  - `GET /api/feedback`：查询本人反馈；`GET /api/feedback?all=1` 仅管理员查全部。
  - `POST /api/feedback/reply`：仅管理员回复。
- 数据表：`user_feedback`（status: pending/processing/resolved/closed）。

### 订单交期预警

对订单截单/交期进行自动预警，通过企业微信机器人推送（webhook 复用 `notification_settings.webhook_url`）。

- 规则1：**物料预警** —— 订单仍为 `pending_arrival`，且下单超过 **5 天** 物料未到位。
- 规则2：**未完成预警** —— 订单状态非 `completed/cancelled`，且下单超过 **3 天** 仍未完成。
- 推送：企业微信机器人 markdown 消息（含订单号、客户、料号、订单优先级、已超时天数）。
- 去重：发送成功后写入 `order_alert_records(order_id, alert_type)`，同一订单同一类型仅通知一次；`material_status` 变更到位或订单完成后不再预警。
- 定时：`@Cron('0 9 * * *')`（北京时间每天 9:00）自动检测。
- 接口（`server/src/notification/`，前缀 `/api/notification`）：
  - `GET /api/notification/delivery-alert`：查询当前预警列表（物料 + 未完成），不发送。
  - `POST /api/notification/delivery-alert/run`：手动触发检测并推送。
- 前端：订单页顶部「交期预警」横幅，展示物料/未完成预警数量与明细，下拉可展开。
- 数据表：`order_alert_records`。

### 预览小程序

```bash
pnpm preview:weapp # 构建并生成预览小程序二维码
```

## 核心开发规范

### 新建页面流程

1. 在 `src/pages/` 下创建页面目录
2. 创建 `index.tsx`（页面组件）
3. 创建 `index.config.ts`（页面配置）
4. 在 `src/app.config.ts` 的 `pages` 数组中注册页面路径

### 组件使用

- 通用 UI 组件位于 `src/components/ui/`，包含 40+ 组件
- **新增页面必须优先使用组件库**，禁止用 View/Text 手搓通用组件
- 可用组件：Button、Input、Card、Dialog、Tabs、Toast、Badge、Avatar 等

### 网络请求

- 封装：`src/network.ts`（`Network.request` / `Network.uploadFile` / `Network.downloadFile`）
- 自动拼接 `PROJECT_DOMAIN` 环境变量
- 禁止直接使用 `Taro.request`
- URL 必须使用 `/api/xxx` 相对路径，禁止硬编码域名

### 样式规范

- 默认使用 Tailwind CSS
- 禁止使用 `w-[340px]` 等 Tailwind 任意值
- 禁止硬编码 px 值
- 支持跨端：微信小程序 + 抖音小程序 + H5

### 跨端兼容

| 问题 | 解决方案 |
|------|----------|
| Text 换行白屏(H5) | 垂直 Text 添加 `block` 类 |
| Input 样式失效(H5) | View 包裹，样式放 View |
| Fixed+Flex 失效(H5) | 使用 `style={{ position:'fixed', display:'flex' }}` |
| 底部 TabBar 遮挡 | 固定元素 `bottom: 50+` |
| 原生组件不可用(H5) | `Taro.getEnv()` 检测 + H5 降级提示 |
| iPhone 适配 | 使用 `env(safe-area-inset-bottom)` 适配底部安全区域 |

## 文档

- [操作手册](./操作手册.md) - 管理员操作指南
- [使用手册](./使用手册.md) - 用户使用指南
- [项目交接文档](./handoff.md) - 技术架构与开发说明
- [网页端运行逻辑](./docs/网页端运行逻辑.md) - **网页端排查手册**：入口/布局/鉴权/网络层/各页数据来源/状态词表/表格规范/问题速查表
- [打卡逻辑说明](./docs/打卡逻辑说明.md) - 考勤上机技术文档

## 部署清单

1. 确认 `PROJECT_DOMAIN` 环境变量正确
2. 微信公众平台配置合法域名（request/download/upload）
3. `project.config.json` appid 替换为正式 appid
4. 执行 `pnpm build:weapp` 生成小程序包
5. 上传到微信后台提审
6. 后端部署并确认 Cron 定时任务运行
7. 测试企业微信 Webhook 通知

### 微信开发者工具导入（常见报错：在项目根目录未找到 app.json）

`dist/` 是构建产物且被 `.gitignore` 忽略，**新拉取/下载的代码里没有 `dist`**，此时导入项目必然报
「app.json: 在项目根目录未找到 app.json」。按顺序处理：

```bash
pnpm install          # 首次
pnpm build:weapp      # 生成 dist/app.json + dist/project.config.json
ls dist/app.json      # 必须存在
```

导入规则（二选一，不要混用）：

| 方式 | 导入目录 | 依赖 |
| --- | --- | --- |
| 推荐 | **项目根目录**（含 `project.config.json`，其 `miniprogramRoot: "./dist"`） | 必须先构建出 `dist` |
| 备选 | `dist` 目录本身（内含 Taro 生成的 `project.config.json`，`miniprogramRoot: "./"`） | 构建产物即可，无需根配置 |

其它注意点：

- `dist/project.config.json` 由构建自动生成，**不要手改**，改需求请改根目录的 `project.config.json`；
- 快捷方式（Windows）或工作区缓存可能指向旧路径，报错时先「关闭项目 → 重新导入」；
- 包内 `packOptions.ignore` 已移除：早期配置会忽略 `./assets`，导致上传后 **tabBar 图标丢失**（`dist/assets/tabbar/*.png` 被排除），现已修正；
- **`dist/` 已纳入版本管理**（`.gitignore` 不再忽略）：这样拉取/同步下来的代码直接带小程序产物，无需本地构建即可导入开发者工具。改了 `src/` 之后请执行 `pnpm build:weapp` 让 `dist/` 保持最新（或开着 `pnpm dev:weapp` 自动增量构建）；`server/dist/`、`dist-web/`、`dist-tt/` 仍不提交；
- **小程序没有 `Intl`**：引擎（iOS JSCore / 部分 Android）不提供 `Intl`，直接用 `new Intl.DateTimeFormat(...)` 或 `toLocaleString('zh-CN', {...})` 会抛 `ReferenceError: Intl is not defined` 白屏。`src/utils/intl-shim.ts` 会在 `Intl` 缺失时注入最小实现并补齐 Date/Number 的 locale 方法（在 `src/app.tsx` 首行引入），`src/utils/date.ts` 的北京时间换算改为固定 +8 偏移，不依赖 `Intl`。新增代码仍建议优先用 `dayjs`/手写格式化，避免依赖 `Intl`；
- H5/PC 端与小程序端目录不同：`pnpm build:web` → `dist-web`，`pnpm build:weapp` → `dist`，`pnpm build:tt` → `dist-tt`。

> **后端构建注意事项**：`server/tsconfig.json` 中 `incremental` 必须为 `false`，且不保留
> 根目录 `tsconfig.tsbuildinfo` 缓存。否则 `nest build` 的 `deleteOutDir` 清空 `dist` 后，
> tsc 会因增量缓存判定源码未变而跳过编译，导致 `server/dist/main.js` 缺失、部署启动报
> `Cannot find module .../server/dist/main.js`。已验证连续构建均稳定产出平铺产物（dist 根部 main.js）。

---

*CNC 工厂管理系统 v3.2 | 最后更新：2026-10-16*
