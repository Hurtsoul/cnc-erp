import type { Express } from "express";
import { z } from "zod";
import { asyncHandler, HttpError } from "../http";
import {
  addOutsourcingProgress,
  createOutsourcingOrder,
  getOutsourcingOrderById,
  inspectOutsourcingReturn,
  listOutsourcingOrders,
  returnOutsourcingOrder,
  sendOutsourcingOrder,
  updateOutsourcingOrder
} from "../repositories/outsourcing-repository";

const idSchema = z.string().uuid();

const outsourcingCreateSchema = z.object({
  outsourcingNo: z.string().min(1, "外发单号必填"),
  projectId: z.string().uuid("项目必填"),
  partId: z.string().uuid("零件必填"),
  processTaskId: z.string().uuid("对应工序必填"),
  supplierId: z.string().uuid("供应商必填"),
  quantity: z.coerce.number().positive(),
  unit: z.string().min(1).optional(),
  sentAt: z.string().optional(),
  expectedReturnAt: z.string().min(1, "预计回厂日期必填"),
  actualReturnAt: z.string().optional(),
  status: z.enum(["DRAFT", "SENT", "IN_PROGRESS", "RETURNED", "INSPECTED", "CLOSED", "CANCELLED"]).optional(),
  unitPrice: z.coerce.number().nonnegative().optional(),
  notes: z.string().optional()
});

const outsourcingUpdateSchema = outsourcingCreateSchema.omit({ outsourcingNo: true }).partial();

const sendSchema = z.object({
  sentAt: z.string().min(1, "外发日期必填"),
  contactName: z.string().min(1, "联系人必填"),
  contactPhone: z.string().min(1, "联系电话必填"),
  logisticsNo: z.string().min(1, "送货/物流单号必填"),
  attachmentUrls: z.array(z.string().min(1)).optional(),
  notes: z.string().optional()
}).refine((input) => (input.attachmentUrls?.length ?? 0) > 0 || Boolean(input.notes?.trim()), {
  message: "附件图片或备注至少填写一项",
  path: ["notes"]
});

const progressSchema = z.object({
  status: z.string().min(1),
  progressPercent: z.coerce.number().min(0).max(100).optional(),
  reportedBy: z.string().uuid().optional(),
  notes: z.string().optional()
});

const returnSchema = z.object({
  actualReturnAt: z.string().min(1, "实际回厂日期必填"),
  returnedQuantity: z.coerce.number().nonnegative("回厂数量不能小于 0"),
  goodQuantity: z.coerce.number().nonnegative("良品数量不能小于 0"),
  defectiveQuantity: z.coerce.number().nonnegative("不良数量不能小于 0"),
  receivedByName: z.string().min(1, "签收人必填"),
  returnAttachmentUrls: z.array(z.string().min(1)).optional(),
  notes: z.string().optional()
}).refine((input) => Math.abs(input.returnedQuantity - input.goodQuantity - input.defectiveQuantity) < 0.0001, {
  message: "回厂数量必须等于良品数量 + 不良数量",
  path: ["returnedQuantity"]
}).refine((input) => (input.returnAttachmentUrls?.length ?? 0) > 0 || Boolean(input.notes?.trim()), {
  message: "回厂照片或备注至少填写一项",
  path: ["notes"]
});

const inspectionSchema = z.object({
  inspectionNo: z.string().min(1),
  result: z.enum(["PENDING", "PASS", "FAIL", "PARTIAL_PASS"]).optional(),
  sampleQuantity: z.coerce.number().nonnegative().optional(),
  defectiveQuantity: z.coerce.number().nonnegative().optional(),
  disposition: z.enum(["ACCEPT", "CONCESSION_ACCEPT", "REWORK", "SCRAP", "RETURN_TO_SUPPLIER"]).optional(),
  inspectorUserId: z.string().uuid().optional(),
  inspectedAt: z.string().optional(),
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

export function registerOutsourcingRoutes(app: Express) {
  app.get(
    "/api/outsourcing-orders",
    asyncHandler(async (request, response) => {
      const items = await listOutsourcingOrders({
        supplierId: typeof request.query.supplierId === "string" ? request.query.supplierId : undefined,
        status: typeof request.query.status === "string" ? request.query.status : undefined,
        projectId: typeof request.query.projectId === "string" ? request.query.projectId : undefined,
        partId: typeof request.query.partId === "string" ? request.query.partId : undefined
      });
      response.json({ ok: true, items, pagination: { page: 1, pageSize: 200, total: items.length } });
    })
  );

  app.post(
    "/api/outsourcing-orders",
    asyncHandler(async (request, response) => {
      const input = parseBody(outsourcingCreateSchema, request.body);
      const item = await createOutsourcingOrder({ ...input, status: "DRAFT" });
      response.status(201).json({ ok: true, item });
    })
  );

  app.post(
    "/api/outsourcing-orders/:id/send",
    asyncHandler(async (request, response) => {
      const input = parseBody(sendSchema, request.body);
      const item = await sendOutsourcingOrder(parseId(request.params.id), input);
      response.json({ ok: true, item });
    })
  );

  app.post(
    "/api/outsourcing-orders/:id/progress",
    asyncHandler(async (request, response) => {
      const input = parseBody(progressSchema, request.body);
      const item = await addOutsourcingProgress(parseId(request.params.id), input);
      response.status(201).json({ ok: true, item });
    })
  );

  app.post(
    "/api/outsourcing-orders/:id/return",
    asyncHandler(async (request, response) => {
      const input = parseBody(returnSchema, request.body);
      const item = await returnOutsourcingOrder(parseId(request.params.id), input);
      response.json({ ok: true, item });
    })
  );

  app.post(
    "/api/outsourcing-orders/:id/inspect",
    asyncHandler(async (request, response) => {
      const input = parseBody(inspectionSchema, request.body);
      const item = await inspectOutsourcingReturn(parseId(request.params.id), input);
      response.status(201).json({ ok: true, item });
    })
  );

  app.get(
    "/api/outsourcing-orders/:id",
    asyncHandler(async (request, response) => {
      const item = await getOutsourcingOrderById(parseId(request.params.id));
      response.json({ ok: true, item });
    })
  );

  app.patch(
    "/api/outsourcing-orders/:id",
    asyncHandler(async (request, response) => {
      const input = parseBody(outsourcingUpdateSchema, request.body);
      const item = await updateOutsourcingOrder(parseId(request.params.id), input);
      response.json({ ok: true, item });
    })
  );
}
