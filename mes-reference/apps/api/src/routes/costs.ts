import type { Express } from "express";
import { z } from "zod";
import { asyncHandler, HttpError } from "../http";
import { costSummaryByProject, createCostEntry, getCostEntryById, listCostEntries, updateCostEntry } from "../repositories/cost-repository";
import { requireRoles, writeAuditLog } from "../security";

const idSchema = z.string().uuid();

const costSchema = z.object({
  projectId: z.string().uuid().optional(),
  partId: z.string().uuid().optional(),
  processTaskId: z.string().uuid().optional(),
  sourceEntityType: z.string().optional(),
  sourceEntityId: z.string().uuid().optional(),
  costType: z.enum(["MATERIAL", "PURCHASE", "OUTSOURCING", "LABOR", "MACHINE", "REWORK", "SCRAP", "OTHER"]),
  amount: z.coerce.number().nonnegative(),
  currency: z.string().optional(),
  visibleToProjectManager: z.boolean().optional(),
  recordedBy: z.string().uuid().optional(),
  notes: z.string().optional()
});

function parseId(value: string) {
  const result = idSchema.safeParse(value);
  if (!result.success) throw new HttpError(400, "Invalid id", result.error.flatten());
  return result.data;
}

function parseBody<T>(schema: z.ZodType<T>, body: unknown) {
  const result = schema.safeParse(body);
  if (!result.success) throw new HttpError(400, "Invalid request body", result.error.flatten());
  return result.data;
}

export function registerCostRoutes(app: Express) {
  const protect = requireRoles("ADMIN", "MANAGEMENT");

  app.get(
    "/api/cost-entries",
    protect,
    asyncHandler(async (request, response) => {
      const items = await listCostEntries({
        projectId: typeof request.query.projectId === "string" ? request.query.projectId : undefined,
        partId: typeof request.query.partId === "string" ? request.query.partId : undefined,
        costType: typeof request.query.costType === "string" ? request.query.costType : undefined
      });
      response.json({ ok: true, items, pagination: { page: 1, pageSize: 300, total: items.length } });
    })
  );

  app.post(
    "/api/cost-entries",
    protect,
    asyncHandler(async (request, response) => {
      const input = parseBody(costSchema, request.body);
      const item = await createCostEntry(input);
      await writeAuditLog(request, { action: "CREATE", entityType: "COST_ENTRY", entityId: String(item.id), afterData: item });
      response.status(201).json({ ok: true, item });
    })
  );

  app.get(
    "/api/cost-entries/summary/by-project",
    protect,
    asyncHandler(async (_request, response) => {
      response.json({ ok: true, items: await costSummaryByProject() });
    })
  );

  app.get(
    "/api/cost-entries/:id",
    protect,
    asyncHandler(async (request, response) => {
      const item = await getCostEntryById(parseId(request.params.id));
      response.json({ ok: true, item });
    })
  );

  app.patch(
    "/api/cost-entries/:id",
    protect,
    asyncHandler(async (request, response) => {
      const id = parseId(request.params.id);
      const before = await getCostEntryById(id);
      const input = parseBody(costSchema.partial(), request.body);
      const item = await updateCostEntry(id, input);
      await writeAuditLog(request, { action: "UPDATE", entityType: "COST_ENTRY", entityId: id, beforeData: before, afterData: item });
      response.json({ ok: true, item });
    })
  );
}
