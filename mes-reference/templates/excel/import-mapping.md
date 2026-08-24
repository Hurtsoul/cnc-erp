# Excel 导入模板规划

第一版支持两种导入方式：

- 标准模板导入
- 字段映射导入

## 模板清单

- 客户资料
- 供应商资料
- 产品 / 零件资料
- 订单 / 项目资料
- 原材料库存
- 成品库存
- 历史品质记录

## 保存位置

完整数据路径说明见 `../../docs/data-storage.md`。

- Excel 原始导入文件建议保存到 `storage/imports`。
- Excel 导出文件建议保存到 `storage/exports`。
- 导入文件元数据保存到 PostgreSQL `files` 表。
- 导入文件与导入任务的关联保存到 `import_jobs.file_id`。
- 每一行预览、校验、导入结果保存到 `import_job_rows`。

## 字段映射原则

- 导入前先预览。
- 必填字段缺失时阻止导入。
- 重复编号默认提示人工确认。
- 导入过程生成审计日志。
- projshopsell 导出的 Excel 先通过字段映射进入系统。
