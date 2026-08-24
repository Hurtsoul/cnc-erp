import type { Express } from "express";
import { z } from "zod";
import { asyncHandler, HttpError } from "../http";
import {
  createInventoryMovement,
  getInventoryItemById,
  getInventoryMovementById,
  getMaterialBatchById,
  getMaterialUsageById,
  listInventoryItems,
  listInventoryMovements,
  listMaterialBatches,
  listMaterialUsages,
  useMaterialBatch
} from "../repositories/material-repository";

const idSchema = z.string().uuid();

const inventoryMovementCreateSchema = z.object({
  inventoryItemId: z.string().uuid().optional(),
  materialBatchId: z.string().uuid().optional(),
  movementNo: z.string().min(1),
  movementType: z.string().min(1),
  quantity: z.coerce.number().positive(),
  unit: z.string().min(1),
  projectId: z.string().uuid().optional(),
  partId: z.string().uuid().optional(),
  processTaskId: z.string().uuid().optional(),
  fromLocation: z.string().optional(),
  toLocation: z.string().optional(),
  operatorUserId: z.string().uuid().optional(),
  notes: z.string().optional()
});

const materialUsageCreateSchema = z.object({
  materialBatchId: z.string().uuid(),
  projectId: z.string().uuid(),
  partId: z.string().uuid(),
  processTaskId: z.string().uuid().optional(),
  movementNo: z.string().min(1),
  quantity: z.coerce.number().positive(),
  unit: z.string().min(1),
  operatorUserId: z.string().uuid().optional(),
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

export function registerWarehouseRoutes(app: Express) {
  app.get(
    "/api/material-batches",
    asyncHandler(async (request, response) => {
      const items = await listMaterialBatches({
        status: typeof request.query.status === "string" ? request.query.status : undefined,
        supplierId: typeof request.query.supplierId === "string" ? request.query.supplierId : undefined
      });
      response.json({ ok: true, items, pagination: { page: 1, pageSize: 200, total: items.length } });
    })
  );

  app.post(
    "/api/material-batches/:id/use",
    asyncHandler(async (request, response) => {
      const input = parseBody(materialUsageCreateSchema.omit({ materialBatchId: true }), request.body);
      const item = await useMaterialBatch({
        ...input,
        materialBatchId: parseId(request.params.id)
      });
      response.status(201).json({ ok: true, item });
    })
  );

  app.get(
    "/api/material-batches/:id",
    asyncHandler(async (request, response) => {
      const item = await getMaterialBatchById(parseId(request.params.id));
      response.json({ ok: true, item });
    })
  );

  app.get(
    "/api/inventory-items",
    asyncHandler(async (request, response) => {
      const items = await listInventoryItems({
        inventoryType: typeof request.query.inventoryType === "string" ? request.query.inventoryType : undefined,
        status: typeof request.query.status === "string" ? request.query.status : undefined,
        projectId: typeof request.query.projectId === "string" ? request.query.projectId : undefined
      });
      response.json({ ok: true, items, pagination: { page: 1, pageSize: 300, total: items.length } });
    })
  );

  app.post(
    "/api/inventory-items/:id/movements",
    asyncHandler(async (request, response) => {
      const input = parseBody(inventoryMovementCreateSchema.omit({ inventoryItemId: true }), request.body);
      const item = await createInventoryMovement({
        ...input,
        inventoryItemId: parseId(request.params.id)
      });
      response.status(201).json({ ok: true, item });
    })
  );

  app.get(
    "/api/inventory-items/:id",
    asyncHandler(async (request, response) => {
      const item = await getInventoryItemById(parseId(request.params.id));
      response.json({ ok: true, item });
    })
  );

  app.get(
    "/api/inventory-movements",
    asyncHandler(async (request, response) => {
      const items = await listInventoryMovements({
        inventoryItemId: typeof request.query.inventoryItemId === "string" ? request.query.inventoryItemId : undefined,
        materialBatchId: typeof request.query.materialBatchId === "string" ? request.query.materialBatchId : undefined,
        projectId: typeof request.query.projectId === "string" ? request.query.projectId : undefined,
        partId: typeof request.query.partId === "string" ? request.query.partId : undefined
      });
      response.json({ ok: true, items, pagination: { page: 1, pageSize: 300, total: items.length } });
    })
  );

  app.post(
    "/api/inventory-movements",
    asyncHandler(async (request, response) => {
      const input = parseBody(inventoryMovementCreateSchema, request.body);
      const item = await createInventoryMovement(input);
      response.status(201).json({ ok: true, item });
    })
  );

  app.get(
    "/api/inventory-movements/:id",
    asyncHandler(async (request, response) => {
      const item = await getInventoryMovementById(parseId(request.params.id));
      response.json({ ok: true, item });
    })
  );

  app.get(
    "/api/material-usages",
    asyncHandler(async (request, response) => {
      const items = await listMaterialUsages({
        projectId: typeof request.query.projectId === "string" ? request.query.projectId : undefined,
        partId: typeof request.query.partId === "string" ? request.query.partId : undefined,
        materialBatchId: typeof request.query.materialBatchId === "string" ? request.query.materialBatchId : undefined
      });
      response.json({ ok: true, items, pagination: { page: 1, pageSize: 300, total: items.length } });
    })
  );

  app.post(
    "/api/material-usages",
    asyncHandler(async (request, response) => {
      const input = parseBody(materialUsageCreateSchema, request.body);
      const item = await useMaterialBatch(input);
      response.status(201).json({ ok: true, item });
    })
  );

  app.get(
    "/api/material-usages/:id",
    asyncHandler(async (request, response) => {
      const item = await getMaterialUsageById(parseId(request.params.id));
      response.json({ ok: true, item });
    })
  );
}

