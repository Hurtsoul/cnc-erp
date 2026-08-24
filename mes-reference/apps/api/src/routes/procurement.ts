import type { Express } from "express";
import { z } from "zod";
import { asyncHandler, HttpError } from "../http";
import {
  createMaterialRequirement,
  createPurchaseOrder,
  getMaterialRequirementById,
  getPurchaseOrderById,
  listMaterialRequirements,
  listPurchaseOrders,
  receivePurchaseOrder
} from "../repositories/material-repository";
import { registerModuleRoutes } from "./route-utils";

const idSchema = z.string().uuid();

const materialRequirementCreateSchema = z.object({
  projectId: z.string().uuid(),
  partId: z.string().uuid().optional(),
  requirementNo: z.string().min(1),
  materialName: z.string().min(1),
  specification: z.string().optional(),
  requiredQuantity: z.coerce.number().positive(),
  unit: z.string().min(1),
  neededBy: z.string().optional(),
  createdBy: z.string().uuid().optional()
});

const purchaseOrderItemSchema = z.object({
  materialRequirementId: z.string().uuid().optional(),
  materialName: z.string().min(1),
  specification: z.string().optional(),
  quantity: z.coerce.number().positive(),
  unit: z.string().min(1),
  unitPrice: z.coerce.number().nonnegative().optional(),
  taxRate: z.coerce.number().nonnegative().optional()
});

const purchaseOrderCreateSchema = z.object({
  purchaseNo: z.string().min(1),
  supplierId: z.string().uuid().optional(),
  status: z.string().optional(),
  expectedArrivalDate: z.string().optional(),
  createdBy: z.string().uuid().optional(),
  items: z.array(purchaseOrderItemSchema).optional()
});

const receivePurchaseOrderSchema = z.object({
  actualArrivalDate: z.string().optional(),
  batches: z.array(
    z.object({
      purchaseOrderItemId: z.string().uuid(),
      batchNo: z.string().min(1),
      materialName: z.string().optional(),
      specification: z.string().optional(),
      heatNo: z.string().optional(),
      quantity: z.coerce.number().positive(),
      unit: z.string().optional(),
      unitCost: z.coerce.number().nonnegative().optional(),
      location: z.string().optional(),
      status: z.string().optional()
    })
  ).min(1)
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

export function registerProcurementRoutes(app: Express) {
  app.get(
    "/api/material-requirements",
    asyncHandler(async (request, response) => {
      const items = await listMaterialRequirements({
        projectId: typeof request.query.projectId === "string" ? request.query.projectId : undefined,
        partId: typeof request.query.partId === "string" ? request.query.partId : undefined,
        status: typeof request.query.status === "string" ? request.query.status : undefined
      });
      response.json({ ok: true, items, pagination: { page: 1, pageSize: 200, total: items.length } });
    })
  );

  app.post(
    "/api/material-requirements",
    asyncHandler(async (request, response) => {
      const input = parseBody(materialRequirementCreateSchema, request.body);
      const item = await createMaterialRequirement(input);
      response.status(201).json({ ok: true, item });
    })
  );

  app.get(
    "/api/material-requirements/:id",
    asyncHandler(async (request, response) => {
      const item = await getMaterialRequirementById(parseId(request.params.id));
      response.json({ ok: true, item });
    })
  );

  registerModuleRoutes(app, {
    basePath: "/api/purchase-requests",
    resourceName: "purchaseRequests",
    description: "采购申请和询价入口，审批流第一版预留",
    sampleItem: {
      id: "demo-pr-001",
      requestNo: "PR-2026-0001",
      status: "SUBMITTED"
    },
    actions: [
      {
        method: "post",
        path: "/:id/quotes",
        action: "createSupplierQuote",
        description: "记录供应商询价 / 报价"
      }
    ]
  });

  app.get(
    "/api/purchase-orders",
    asyncHandler(async (request, response) => {
      const items = await listPurchaseOrders({
        supplierId: typeof request.query.supplierId === "string" ? request.query.supplierId : undefined,
        status: typeof request.query.status === "string" ? request.query.status : undefined
      });
      response.json({ ok: true, items, pagination: { page: 1, pageSize: 200, total: items.length } });
    })
  );

  app.post(
    "/api/purchase-orders",
    asyncHandler(async (request, response) => {
      const input = parseBody(purchaseOrderCreateSchema, request.body);
      const item = await createPurchaseOrder(input);
      response.status(201).json({ ok: true, item });
    })
  );

  app.post(
    "/api/purchase-orders/:id/receive",
    asyncHandler(async (request, response) => {
      const input = parseBody(receivePurchaseOrderSchema, request.body);
      const item = await receivePurchaseOrder(parseId(request.params.id), input);
      response.json({ ok: true, item });
    })
  );

  app.get(
    "/api/purchase-orders/:id",
    asyncHandler(async (request, response) => {
      const item = await getPurchaseOrderById(parseId(request.params.id));
      response.json({ ok: true, item });
    })
  );
}

