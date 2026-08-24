import type { Express } from "express";
import { z } from "zod";
import { asyncHandler, HttpError } from "../http";
import {
  createPart,
  createProcessTask,
  createProject,
  getPartById,
  getProcessTaskById,
  getProjectById,
  getProjectTimeline,
  getProjectTraceability,
  listParts,
  listProcessTasks,
  listProjects,
  transitionProcessTask,
  updatePart,
  updateProcessTask
} from "../repositories/project-repository";

const idSchema = z.string().uuid();

const processTaskCreateSchema = z.object({
  partId: z.string().uuid().optional(),
  processTemplateId: z.string().uuid().optional(),
  name: z.string().min(1),
  sequenceNo: z.coerce.number().int().positive(),
  status: z.string().optional(),
  plannedStartAt: z.string().optional(),
  plannedFinishAt: z.string().optional(),
  assignedUserId: z.string().uuid().optional(),
  machineId: z.string().uuid().optional(),
  requiresInspection: z.boolean().optional(),
  notes: z.string().optional()
});

const partCreateSchema = z.object({
  projectId: z.string().uuid().optional(),
  partNo: z.string().optional(),
  name: z.string().min(1),
  drawingNo: z.string().optional(),
  specification: z.string().optional(),
  quantity: z.coerce.number().nonnegative().optional(),
  unit: z.string().optional(),
  materialRequirement: z.string().optional(),
  processNotes: z.string().optional(),
  toleranceNotes: z.string().optional(),
  surfaceTreatment: z.string().optional(),
  processTasks: z.array(processTaskCreateSchema.omit({ partId: true })).optional()
});

const projectPartCreateSchema = partCreateSchema.extend({
  name: z.string().min(1, "零件名称必填"),
  quantity: z.coerce.number().positive("数量必须大于 0"),
  materialRequirement: z.string().min(1, "材料必填"),
  processNotes: z.string().min(1, "加工要求必填"),
  processTasks: z.array(processTaskCreateSchema.omit({ partId: true })).min(1, "每个零件至少需要一道工序")
});

const projectCreateSchema = z.object({
  projectNo: z.string().min(1, "项目号必填"),
  orderNo: z.string().optional(),
  customerId: z.string().uuid("客户必填"),
  name: z.string().min(1),
  status: z.string().optional(),
  priority: z.string().optional(),
  dueDate: z.string().min(1, "交期必填"),
  ownerUserId: z.string().uuid("负责人必填"),
  remark: z.string().optional(),
  createdBy: z.string().uuid().optional(),
  parts: z.array(projectPartCreateSchema.omit({ projectId: true })).min(1, "至少需要一个零件")
});

const partUpdateSchema = partCreateSchema
  .omit({ projectId: true, processTasks: true })
  .extend({ status: z.string().optional() })
  .partial();

const processTaskUpdateSchema = processTaskCreateSchema
  .omit({ partId: true })
  .extend({
    actualStartAt: z.string().optional(),
    actualFinishAt: z.string().optional(),
    completedQuantity: z.coerce.number().nonnegative().optional(),
    defectiveQuantity: z.coerce.number().nonnegative().optional(),
    laborHours: z.coerce.number().nonnegative().optional(),
    triggerNextNotification: z.boolean().optional()
  })
  .partial();

const transitionSchema = z.object({
  reporterUserId: z.string().uuid().optional(),
  completedQuantity: z.coerce.number().nonnegative().optional(),
  defectiveQuantity: z.coerce.number().nonnegative().optional(),
  laborHours: z.coerce.number().nonnegative().optional(),
  notes: z.string().optional()
});

function parseId(value: string) {
  const result = idSchema.safeParse(value);
  if (!result.success) {
    throw new HttpError(400, "Invalid id", result.error.flatten());
  }
  return result.data;
}

function parseBody<T>(schema: z.ZodType<T>, body: unknown) {
  const result = schema.safeParse(body);
  if (!result.success) {
    throw new HttpError(400, "Invalid request body", result.error.flatten());
  }
  return result.data;
}

export function registerProjectRoutes(app: Express) {
  app.get(
    "/api/projects",
    asyncHandler(async (request, response) => {
      const projects = await listProjects({
        status: typeof request.query.status === "string" ? request.query.status : undefined,
        customerId: typeof request.query.customerId === "string" ? request.query.customerId : undefined,
        ownerUserId: typeof request.query.ownerUserId === "string" ? request.query.ownerUserId : undefined,
        q: typeof request.query.q === "string" ? request.query.q : undefined
      });

      response.json({
        ok: true,
        items: projects,
        pagination: {
          page: 1,
          pageSize: 100,
          total: projects.length
        }
      });
    })
  );

  app.post(
    "/api/projects",
    asyncHandler(async (request, response) => {
      const input = parseBody(projectCreateSchema, request.body);
      const project = await createProject(input);
      response.status(201).json({ ok: true, item: project });
    })
  );

  app.get(
    "/api/projects/:id/timeline",
    asyncHandler(async (request, response) => {
      const timeline = await getProjectTimeline(parseId(request.params.id));
      response.json({ ok: true, items: timeline });
    })
  );

  app.get(
    "/api/projects/:id/traceability",
    asyncHandler(async (request, response) => {
      const traceability = await getProjectTraceability(parseId(request.params.id));
      response.json({ ok: true, item: traceability });
    })
  );

  app.get(
    "/api/projects/:id",
    asyncHandler(async (request, response) => {
      const project = await getProjectById(parseId(request.params.id));
      response.json({ ok: true, item: project });
    })
  );

  app.get(
    "/api/parts",
    asyncHandler(async (request, response) => {
      const parts = await listParts({
        projectId: typeof request.query.projectId === "string" ? request.query.projectId : undefined
      });
      response.json({
        ok: true,
        items: parts,
        pagination: {
          page: 1,
          pageSize: 200,
          total: parts.length
        }
      });
    })
  );

  app.post(
    "/api/parts",
    asyncHandler(async (request, response) => {
      const input = parseBody(partCreateSchema, request.body);
      if (!input.projectId) {
        throw new HttpError(400, "projectId is required");
      }
      const part = await createPart(input);
      response.status(201).json({ ok: true, item: part });
    })
  );

  app.get(
    "/api/parts/:id/process-tasks",
    asyncHandler(async (request, response) => {
      const processTasks = await listProcessTasks({ partId: parseId(request.params.id) });
      response.json({ ok: true, items: processTasks });
    })
  );

  app.post(
    "/api/parts/:id/process-tasks",
    asyncHandler(async (request, response) => {
      const input = parseBody(processTaskCreateSchema.omit({ partId: true }), request.body);
      const processTask = await createProcessTask({
        ...input,
        partId: parseId(request.params.id)
      });
      response.status(201).json({ ok: true, item: processTask });
    })
  );

  app.get(
    "/api/parts/:id",
    asyncHandler(async (request, response) => {
      const part = await getPartById(parseId(request.params.id));
      response.json({ ok: true, item: part });
    })
  );

  app.patch(
    "/api/parts/:id",
    asyncHandler(async (request, response) => {
      const input = parseBody(partUpdateSchema, request.body);
      const part = await updatePart(parseId(request.params.id), input);
      response.json({ ok: true, item: part });
    })
  );

  app.get(
    "/api/process-tasks",
    asyncHandler(async (request, response) => {
      const processTasks = await listProcessTasks({
        partId: typeof request.query.partId === "string" ? request.query.partId : undefined,
        projectId: typeof request.query.projectId === "string" ? request.query.projectId : undefined,
        status: typeof request.query.status === "string" ? request.query.status : undefined
      });
      response.json({
        ok: true,
        items: processTasks,
        pagination: {
          page: 1,
          pageSize: 300,
          total: processTasks.length
        }
      });
    })
  );

  app.post(
    "/api/process-tasks",
    asyncHandler(async (request, response) => {
      const input = parseBody(processTaskCreateSchema, request.body);
      if (!input.partId) {
        throw new HttpError(400, "partId is required");
      }
      const processTask = await createProcessTask(input);
      response.status(201).json({ ok: true, item: processTask });
    })
  );

  app.post(
    "/api/process-tasks/:id/start",
    asyncHandler(async (request, response) => {
      const payload = parseBody(transitionSchema, request.body);
      const processTask = await transitionProcessTask(parseId(request.params.id), "IN_PROGRESS", payload);
      response.json({ ok: true, item: processTask });
    })
  );

  app.post(
    "/api/process-tasks/:id/pause",
    asyncHandler(async (request, response) => {
      const payload = parseBody(transitionSchema, request.body);
      const processTask = await transitionProcessTask(parseId(request.params.id), "PAUSED", payload);
      response.json({ ok: true, item: processTask });
    })
  );

  app.post(
    "/api/process-tasks/:id/complete",
    asyncHandler(async (request, response) => {
      const payload = parseBody(transitionSchema, request.body);
      const processTask = await transitionProcessTask(parseId(request.params.id), "COMPLETED", payload);
      response.json({ ok: true, item: processTask });
    })
  );

  app.post(
    "/api/process-tasks/:id/exception",
    asyncHandler(async (request, response) => {
      const payload = parseBody(transitionSchema, request.body);
      const processTask = await transitionProcessTask(parseId(request.params.id), "EXCEPTION", payload);
      response.json({ ok: true, item: processTask });
    })
  );

  app.get(
    "/api/process-tasks/:id",
    asyncHandler(async (request, response) => {
      const processTask = await getProcessTaskById(parseId(request.params.id));
      response.json({ ok: true, item: processTask });
    })
  );

  app.patch(
    "/api/process-tasks/:id",
    asyncHandler(async (request, response) => {
      const input = parseBody(processTaskUpdateSchema, request.body);
      const processTask = await updateProcessTask(parseId(request.params.id), input);
      response.json({ ok: true, item: processTask });
    })
  );
}
