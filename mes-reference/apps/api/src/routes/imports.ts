import type { Express } from "express";
import { registerModuleRoutes } from "./route-utils";

export function registerImportRoutes(app: Express) {
  registerModuleRoutes(app, {
    basePath: "/api/import-jobs",
    resourceName: "importJobs",
    description: "Excel 标准模板导入和 projshopsell 字段映射导入",
    sampleItem: {
      id: "demo-import-001",
      importType: "PROJECTS",
      sourceName: "projshopsell-export.xlsx",
      status: "PREVIEWED"
    },
    actions: [
      {
        method: "post",
        path: "/preview",
        action: "previewImport",
        description: "上传 Excel 后预览和校验"
      },
      {
        method: "post",
        path: "/:id/commit",
        action: "commitImport",
        description: "确认导入"
      }
    ]
  });
}

