import type { Express } from "express";
import { z } from "zod";
import { asyncHandler, HttpError } from "../http";
import {
  addExternalSyncRunItem,
  completeExternalSyncRun,
  createExternalSyncRun,
  createExternalSystem,
  listExternalIdMappings,
  listExternalSyncRunItems,
  listExternalSyncRuns,
  listExternalSystems,
  upsertExternalIdMapping
} from "../repositories/external-sync-repository";

const idSchema = z.string().uuid();

const externalSystemSchema = z.object({
  systemCode: z.string().trim().min(1),
  name: z.string().trim().min(1),
  systemType: z.enum(["MINI_PROGRAM", "ERP", "WMS", "EXCEL", "OTHER"]).default("MINI_PROGRAM"),
  syncMode: z.enum(["READ_ONLY"]).default("READ_ONLY"),
  baseUrl: z.string().trim().optional(),
  databaseType: z.string().trim().optional(),
  notes: z.string().trim().optional(),
  isActive: z.boolean().optional()
});

const externalIdMappingSchema = z.object({
  externalSystemId: z.string().uuid(),
  entityType: z.string().trim().min(1),
  internalEntityId: z.string().uuid().optional(),
  externalEntityId: z.string().trim().min(1),
  externalEntityNo: z.string().trim().optional(),
  syncDirection: z.enum(["INBOUND", "OUTBOUND", "BOTH"]).default("INBOUND"),
  rawSnapshot: z.unknown().optional()
});

const syncRunSchema = z.object({
  externalSystemId: z.string().uuid(),
  scope: z.string().trim().default("ALL"),
  createdBy: z.string().uuid().optional()
});

const syncRunItemSchema = z.object({
  entityType: z.string().trim().min(1),
  externalEntityId: z.string().trim().min(1),
  internalEntityId: z.string().uuid().optional(),
  action: z.enum(["MATCH", "CREATE_CANDIDATE", "UPDATE_CANDIDATE", "SKIP", "ERROR"]),
  status: z.enum(["PENDING", "VALID", "APPLIED", "FAILED", "SKIPPED"]).default("PENDING"),
  rawData: z.unknown().optional(),
  normalizedData: z.unknown().optional(),
  errorMessage: z.string().trim().optional()
});

const completeRunSchema = z.object({
  status: z.enum(["PREVIEWED", "COMPLETED", "FAILED", "CANCELLED"]),
  pulledRows: z.coerce.number().int().nonnegative().optional(),
  matchedRows: z.coerce.number().int().nonnegative().optional(),
  createdRows: z.coerce.number().int().nonnegative().optional(),
  updatedRows: z.coerce.number().int().nonnegative().optional(),
  skippedRows: z.coerce.number().int().nonnegative().optional(),
  errorRows: z.coerce.number().int().nonnegative().optional(),
  errorSummary: z.string().trim().optional()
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

export function registerExternalSyncRoutes(app: Express) {
  app.get(
    "/api/external-systems",
    asyncHandler(async (request, response) => {
      const isActive =
        request.query.isActive === "true" ? true : request.query.isActive === "false" ? false : undefined;
      const items = await listExternalSystems({ isActive });
      response.json({ ok: true, items, pagination: { page: 1, pageSize: 200, total: items.length } });
    })
  );

  app.post(
    "/api/external-systems",
    asyncHandler(async (request, response) => {
      const input = parseBody(externalSystemSchema, request.body);
      const item = await createExternalSystem(input);
      response.status(201).json({ ok: true, item });
    })
  );

  app.get(
    "/api/external-id-mappings",
    asyncHandler(async (request, response) => {
      const items = await listExternalIdMappings({
        externalSystemId: typeof request.query.externalSystemId === "string" ? request.query.externalSystemId : undefined,
        entityType: typeof request.query.entityType === "string" ? request.query.entityType : undefined,
        externalEntityId: typeof request.query.externalEntityId === "string" ? request.query.externalEntityId : undefined
      });
      response.json({ ok: true, items, pagination: { page: 1, pageSize: 500, total: items.length } });
    })
  );

  app.post(
    "/api/external-id-mappings",
    asyncHandler(async (request, response) => {
      const input = parseBody(externalIdMappingSchema, request.body);
      const item = await upsertExternalIdMapping(input);
      response.status(201).json({ ok: true, item });
    })
  );

  app.get(
    "/api/external-sync-runs",
    asyncHandler(async (request, response) => {
      const items = await listExternalSyncRuns({
        externalSystemId: typeof request.query.externalSystemId === "string" ? request.query.externalSystemId : undefined,
        status: typeof request.query.status === "string" ? request.query.status : undefined
      });
      response.json({ ok: true, items, pagination: { page: 1, pageSize: 200, total: items.length } });
    })
  );

  app.post(
    "/api/external-sync-runs",
    asyncHandler(async (request, response) => {
      const input = parseBody(syncRunSchema, request.body);
      const item = await createExternalSyncRun(input);
      response.status(201).json({ ok: true, item });
    })
  );

  app.get(
    "/api/external-sync-runs/:id/items",
    asyncHandler(async (request, response) => {
      const items = await listExternalSyncRunItems(parseId(request.params.id));
      response.json({ ok: true, items, pagination: { page: 1, pageSize: 1000, total: items.length } });
    })
  );

  app.post(
    "/api/external-sync-runs/:id/items",
    asyncHandler(async (request, response) => {
      const input = parseBody(syncRunItemSchema, request.body);
      const item = await addExternalSyncRunItem(parseId(request.params.id), input);
      response.status(201).json({ ok: true, item });
    })
  );

  app.post(
    "/api/external-sync-runs/:id/complete",
    asyncHandler(async (request, response) => {
      const input = parseBody(completeRunSchema, request.body);
      const item = await completeExternalSyncRun(parseId(request.params.id), input);
      response.json({ ok: true, item });
    })
  );
}
