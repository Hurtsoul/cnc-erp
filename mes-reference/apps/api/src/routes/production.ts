import type { Express } from "express";
import { z } from "zod";
import { asyncHandler, HttpError } from "../http";
import {
  createMachine,
  createMaintenanceRecord,
  createProcessTemplate,
  getMachineById,
  listMachines,
  listProcessTemplates,
  updateMachine
} from "../repositories/production-repository";

const idSchema = z.string().uuid();

const processTemplateSchema = z.object({
  name: z.string().min(1),
  processType: z.string().optional(),
  isOutsourcing: z.boolean().optional(),
  requiresInspectionByDefault: z.boolean().optional(),
  sortOrder: z.coerce.number().int().optional(),
  isActive: z.boolean().optional()
});

const machineSchema = z.object({
  machineNo: z.string().min(1),
  name: z.string().min(1),
  machineType: z.string().min(1),
  status: z.enum(["IDLE", "RUNNING", "MAINTENANCE", "DISABLED"]).optional(),
  location: z.string().optional(),
  notes: z.string().optional()
});

const maintenanceSchema = z.object({
  maintenanceType: z.string().min(1),
  status: z.string().optional(),
  plannedAt: z.string().optional(),
  completedAt: z.string().optional(),
  handledBy: z.string().uuid().optional(),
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

export function registerProductionRoutes(app: Express) {
  app.get(
    "/api/process-templates",
    asyncHandler(async (request, response) => {
      const items = await listProcessTemplates({
        isActive: request.query.isActive === undefined ? undefined : request.query.isActive === "true"
      });
      response.json({ ok: true, items });
    })
  );

  app.post(
    "/api/process-templates",
    asyncHandler(async (request, response) => {
      const input = parseBody(processTemplateSchema, request.body);
      const item = await createProcessTemplate(input);
      response.status(201).json({ ok: true, item });
    })
  );

  app.get(
    "/api/machines",
    asyncHandler(async (request, response) => {
      const items = await listMachines({
        status: typeof request.query.status === "string" ? request.query.status : undefined,
        machineType: typeof request.query.machineType === "string" ? request.query.machineType : undefined
      });
      response.json({ ok: true, items, pagination: { page: 1, pageSize: 300, total: items.length } });
    })
  );

  app.post(
    "/api/machines",
    asyncHandler(async (request, response) => {
      const input = parseBody(machineSchema, request.body);
      const item = await createMachine(input);
      response.status(201).json({ ok: true, item });
    })
  );

  app.post(
    "/api/machines/:id/maintenance-records",
    asyncHandler(async (request, response) => {
      const input = parseBody(maintenanceSchema, request.body);
      const item = await createMaintenanceRecord(parseId(request.params.id), input);
      response.status(201).json({ ok: true, item });
    })
  );

  app.get(
    "/api/machines/:id",
    asyncHandler(async (request, response) => {
      const item = await getMachineById(parseId(request.params.id));
      response.json({ ok: true, item });
    })
  );

  app.patch(
    "/api/machines/:id",
    asyncHandler(async (request, response) => {
      const input = parseBody(machineSchema.partial(), request.body);
      const item = await updateMachine(parseId(request.params.id), input);
      response.json({ ok: true, item });
    })
  );
}
