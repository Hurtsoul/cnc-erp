# 测试计划：员工001上机台01-40号机器

## 概述

验证现有"扫码上机"功能的正确性：让员工001（刘激涛，ID=17）依次上机台01-40号（CNC-01 ~ CNC-40），确认每次上机操作返回正确响应，机台状态更新正常。

## 技术方案

| 维度 | 选择 | 理由 |
|------|------|------|
| 测试方式 | curl 批量调用后端 API | 直接验证接口逻辑，无需前端参与 |
| 目标接口 | POST /api/attendance/add-machine | 现有上机接口 |
| 测试数据 | employee_id=17, machine_id=1~40 | 员工001对应数据库ID=17 |

## 实施步骤

1. **前置清理** — 检查员工001是否有未结束的上机记录，如有则先清理，确保测试环境干净
   - 涉及接口：GET /api/attendance/machines, POST /api/attendance/remove-machine

2. **批量上机测试** — 依次调用 add-machine 接口，让员工001上机台01~40号，记录每次响应
   - 涉及接口：POST /api/attendance/add-machine（循环40次，machine_id 从1到40）

3. **结果验证** — 查询员工001当前操作的机器列表，确认40台全部在上机中；查询机台状态确认已更新
   - 涉及接口：GET /api/attendance/machines, GET /api/machines/status/operators

4. **清理恢复**（可选） — 测试完成后批量下机，恢复机台 idle 状态
   - 涉及接口：POST /api/attendance/remove-machine
