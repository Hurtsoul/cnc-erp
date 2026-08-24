import type { Express } from "express";
import { asyncHandler } from "../http";
import {
  deliveryAnalysisReport,
  listReports,
  productionEfficiencyReport,
  projectProgressReport,
  qualityAnalysisReport,
  warehouseAnalysisReport,
  workloadReport
} from "../repositories/report-repository";

export function registerReportRoutes(app: Express) {
  app.get("/api/reports", (_request, response) => {
    response.json({ ok: true, reports: listReports() });
  });

  app.get(
    "/api/reports/project-progress",
    asyncHandler(async (_request, response) => {
      response.json({ ok: true, report: "project-progress", data: await projectProgressReport() });
    })
  );

  app.get(
    "/api/reports/production-efficiency",
    asyncHandler(async (_request, response) => {
      response.json({ ok: true, report: "production-efficiency", data: await productionEfficiencyReport() });
    })
  );

  app.get(
    "/api/reports/quality-analysis",
    asyncHandler(async (_request, response) => {
      response.json({ ok: true, report: "quality-analysis", data: await qualityAnalysisReport() });
    })
  );

  app.get(
    "/api/reports/warehouse-analysis",
    asyncHandler(async (_request, response) => {
      response.json({ ok: true, report: "warehouse-analysis", data: await warehouseAnalysisReport() });
    })
  );

  app.get(
    "/api/reports/delivery-analysis",
    asyncHandler(async (_request, response) => {
      response.json({ ok: true, report: "delivery-analysis", data: await deliveryAnalysisReport() });
    })
  );

  app.get(
    "/api/reports/workload",
    asyncHandler(async (_request, response) => {
      response.json({ ok: true, report: "workload", data: await workloadReport() });
    })
  );
}
