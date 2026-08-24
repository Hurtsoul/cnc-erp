import type { Express } from "express";
import { z } from "zod";
import { asyncHandler, HttpError } from "../http";
import {
  createShipment,
  getShipmentById,
  listShipments,
  replaceShipmentItems,
  shipShipment,
  updateShipment
} from "../repositories/shipment-repository";

const idSchema = z.string().uuid();

const shipmentItemSchema = z.object({
  partId: z.string().uuid().optional(),
  inventoryItemId: z.string().uuid().optional(),
  quantity: z.coerce.number().positive(),
  unit: z.string().min(1).optional()
});

const shipmentCreateSchema = z.object({
  shipmentNo: z.string().min(1),
  projectId: z.string().uuid().optional(),
  customerId: z.string().uuid().optional(),
  status: z.enum(["DRAFT", "READY", "SHIPPED", "DELIVERED", "CANCELLED"]).optional(),
  plannedShipDate: z.string().optional(),
  shippedAt: z.string().optional(),
  logisticsCompany: z.string().optional(),
  trackingNo: z.string().optional(),
  createdBy: z.string().uuid().optional(),
  items: z.array(shipmentItemSchema).optional()
});

const shipmentUpdateSchema = shipmentCreateSchema.omit({ shipmentNo: true, items: true }).partial();

const shipSchema = z.object({
  shippedAt: z.string().optional(),
  logisticsCompany: z.string().optional(),
  trackingNo: z.string().optional()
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

export function registerShipmentRoutes(app: Express) {
  app.get(
    "/api/shipments",
    asyncHandler(async (request, response) => {
      const items = await listShipments({
        projectId: typeof request.query.projectId === "string" ? request.query.projectId : undefined,
        customerId: typeof request.query.customerId === "string" ? request.query.customerId : undefined,
        status: typeof request.query.status === "string" ? request.query.status : undefined
      });
      response.json({ ok: true, items, pagination: { page: 1, pageSize: 200, total: items.length } });
    })
  );

  app.post(
    "/api/shipments",
    asyncHandler(async (request, response) => {
      const input = parseBody(shipmentCreateSchema, request.body);
      const item = await createShipment(input);
      response.status(201).json({ ok: true, item });
    })
  );

  app.post(
    "/api/shipments/:id/items",
    asyncHandler(async (request, response) => {
      const input = parseBody(z.object({ items: z.array(shipmentItemSchema) }), request.body);
      const item = await replaceShipmentItems(parseId(request.params.id), input.items);
      response.json({ ok: true, item });
    })
  );

  app.post(
    "/api/shipments/:id/ship",
    asyncHandler(async (request, response) => {
      const input = parseBody(shipSchema, request.body);
      const item = await shipShipment(parseId(request.params.id), input);
      response.json({ ok: true, item });
    })
  );

  app.get(
    "/api/shipments/:id",
    asyncHandler(async (request, response) => {
      const item = await getShipmentById(parseId(request.params.id));
      response.json({ ok: true, item });
    })
  );

  app.patch(
    "/api/shipments/:id",
    asyncHandler(async (request, response) => {
      const input = parseBody(shipmentUpdateSchema, request.body);
      const item = await updateShipment(parseId(request.params.id), input);
      response.json({ ok: true, item });
    })
  );
}
