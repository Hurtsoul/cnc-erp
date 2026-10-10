# CNC 工厂管理系统 — 工程治理计划（补测试 / 拆大文件 / 清理日志）

## 概述

针对已上线 CNC 工厂管理系统的工程质量治理，不改业务功能与 UI 视觉。聚焦三件事：
1. 引入自动化测试，重点覆盖后端高风险计算逻辑（北京时间跨日、产量/装夹/班次统计公式）与前端纯工具函数；
2. 拆分超大页面文件（schedule/profile/orders），按现有 `components/orders` 模式抽成业务组件；
3. 清理前端残留调试日志，仅保留 network 请求日志与后端请求中间件。

平台：mobile（小程序 + H5 同构），后端为 NestJS 服务。不涉及新页面，无原型设计。

## 技术方案

| 维度 | 选择 | 理由 |
|------|------|------|
| 测试框架 | 后端 Vitest（或 NestJS 默认 Jest），前端 Vitest | 与 Vite 同生态、零 ESM 配置成本；纯逻辑单测为主，不引入昂贵 e2e |
| 被测对象 | 后端 `utils/time`、`utils/work-hours`、`reports`、`statistics`、`notification` 公式；前端 `utils/date`、`utils/time`、`utils/analytics` | 这些是北京时间跨日、统计公式等高风险的纯函数，回归收益最大 |
| 大文件拆分 | schedule/profile/orders 抽业务子组件至 `src/components/*` | 沿用 `components/orders` 既有成功模式，避免单文件 1500+ 行 |
| 日志治理 | 前端移除业务调试 `console.log`，保留 `network.ts` 请求日志；后端保留 request-logger | 日志用于开发定位，生产不需要噪音 |

## 功能模块

### A. 测试体系
- 新增测试脚本：`test`（vitest run）、`test:watch`。
- 后端单测：针对 `server/src/utils/time.ts`（北京时间工具）、`work-hours.util.ts`（装夹/工时换算）、统计与报表类公式抽取为纯函数并逐一断言（跨白班夜班、隔夜、产量×模穴数等场景）。
- 前端单测：`src/utils/date.ts`、`time.ts`、`analytics.ts`。
- 断言对象以纯函数为准；不 mock 数据库，避免脆弱的集成测试。

### B. 大文件拆分
- `schedule/index.tsx`（1551）：拆出排程卡片、生产信息编辑面板、订单选择弹层、机台状态区等子组件。
- `profile/index.tsx`（1609）：拆出个人头部、机台管理入口、报表入口、通知设置等区块组件。
- `orders/index.tsx`（993）：已有 `components/orders`，进一步把列表/筛选/概览抽整齐。
- 拆分原则：**只搬 JSX + 对应状态与逻辑，不改视觉与交互**，拆完跑 `pnpm validate` + 构建双保险。

### C. 日志治理
- 移除前端各页面 `console.log('[xxx]', ...)` 业务日志；保留 `network.ts` 的 `[HTTP]` 日志与 `dev-debug`。
- 后端 `notification.service.ts` 与 `main.ts` 视需要保留启动日志。

## 是否有原型设计

否。本项目为纯工程治理（补测试 / 拆大文件 / 清理日志），不涉及任何 UI 页面新增或视觉改版，已有原型的页面视觉保持不变。

## 实施步骤

1. **后端测试基建** — 在 `server` 安装 Vitest，配置测试脚本与 tsconfig 兼容；将 `reports/statistics` 中的核心统计公式抽取为可独立测的纯函数模块。涉及：`server/src/utils/*`、`server/package.json`、`server/vitest.config.ts`。
2. **后端核心公式单测** — 为北京时间跨日、产量×模穴数、装夹/工时换算、班次（白班/夜班/隔夜）区间等函数补齐单测。涉及：`server/src/utils/time.ts`、`server/src/utils/work-hours.util.ts`、新增 `*.spec.ts`。
3. **前端测试基建与 utils 单测** — 根目录安装 Vitest，配置脚本；为 `src/utils/date.ts`、`time.ts`、`analytics.ts` 补单测。涉及：`package.json`、`vitest.config.ts`、`src/utils/*.spec.ts`。
4. **拆分 schedule 大文件** — 将 1551 行排程页拆为若干业务子组件（卡片/编辑面板/选单弹层/机台区），不改视觉。涉及：`src/pages/schedule/index.tsx`、`src/components/schedule/*`。
5. **拆分 profile 大文件** — 将 1609 行"我的"页拆为头部/机台入口/报表入口/通知设置等区块组件，不改视觉。涉及：`src/pages/profile/index.tsx`、`src/components/profile/*`。
6. **拆分 orders 与日志清理** — 归纳 orders 列表/筛选/概览组件；移除前端多页面残留业务 `console.log`，保留 network 请求日志。涉及：`src/pages/orders/index.tsx`、`src/components/orders/*`、`src/pages/web-*/index.tsx`。
7. **全量验证** — 执行 `pnpm validate`（lint+tsc）与 `pnpm build`，修复拆分/测试引入的所有 error，确认无回归；运行新测试套件确认全部通过。