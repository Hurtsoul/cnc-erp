import type { Express } from "express";
import { z } from "zod";
import { asyncHandler, HttpError } from "../http";
import {
  closeNonconformance,
  createNonconformance,
  createQualityInspection,
  failQualityInspection,
  getNonconformanceById,
  getQualityInspectionById,
  listNonconformances,
  listQualityInspections,
  replaceQualityInspectionItems,
  setInspectionDisposition,
  updateNonconformance,
  updateQualityInspection
} from "../repositories/quality-repository";

const idSchema = z.string().uuid();
const optionalString = z.preprocess((value) => (value === null ? undefined : value), z.string().optional()) as z.ZodType<string | undefined, z.ZodTypeDef, unknown>;

const inspectionItemSchema = z.object({
  itemName: z.string().min(1),
  standard: optionalString,
  tolerance: optionalString,
  measuredValue: optionalString,
  sampleQuantity: z.coerce.number().nonnegative().optional(),
  defectiveQuantity: z.coerce.number().nonnegative().optional(),
  result: z.enum(["PENDING", "PASS", "FAIL", "NA"]).optional(),
  defectReason: optionalString,
  notes: optionalString,
  sortOrder: z.coerce.number().int().nonnegative().optional()
});

const inspectionCreateSchema = z.object({
  inspectionNo: z.string().min(1),
  inspectionType: z.enum([
    "MATERIAL_INBOUND",
    "FIRST_ARTICLE",
    "PROCESS",
    "OUTSOURCING_RETURN",
    "FINAL",
    "OUTBOUND",
    "CUSTOMER_COMPLAINT",
    "RETURN_REWORK"
  ]),
  projectId: z.string().uuid().optional(),
  partId: z.string().uuid().optional(),
  processTaskId: z.string().uuid().optional(),
  materialBatchId: z.string().uuid().optional(),
  supplierId: z.string().uuid().optional(),
  result: z.enum(["PENDING", "PASS", "FAIL", "PARTIAL_PASS"]).optional(),
  sampleQuantity: z.coerce.number().nonnegative().optional(),
  defectiveQuantity: z.coerce.number().nonnegative().optional(),
  disposition: z.enum(["ACCEPT", "CONCESSION_ACCEPT", "REWORK", "SCRAP", "RETURN_TO_SUPPLIER"]).optional(),
  inspectorUserId: z.string().uuid().optional(),
  inspectedAt: z.string().optional(),
  inspectionAttachmentUrls: z.array(z.string().min(1)).optional(),
  notes: z.string().optional(),
  items: z.array(inspectionItemSchema).optional()
});

const inspectionUpdateSchema = inspectionCreateSchema.omit({ inspectionNo: true, items: true }).partial();

const failInspectionSchema = z.object({
  ncrNo: z.string().min(1),
  severity: z.enum(["MINOR", "NORMAL", "MAJOR", "CRITICAL"]).optional(),
  defectReason: z.string().min(1),
  disposition: z.enum(["CONCESSION_ACCEPT", "REWORK", "SCRAP", "RETURN_TO_SUPPLIER"]),
  ownerUserId: z.string().uuid().optional(),
  defectiveQuantity: z.coerce.number().nonnegative().optional(),
  notes: z.string().optional()
});

const dispositionSchema = z.object({
  disposition: z.enum(["ACCEPT", "CONCESSION_ACCEPT", "REWORK", "SCRAP", "RETURN_TO_SUPPLIER"]),
  result: z.enum(["PENDING", "PASS", "FAIL", "PARTIAL_PASS"]).optional(),
  notes: z.string().optional()
});

const ncrCreateSchema = z.object({
  ncrNo: z.string().min(1),
  inspectionId: z.string().uuid().optional(),
  projectId: z.string().uuid().optional(),
  partId: z.string().uuid().optional(),
  processTaskId: z.string().uuid().optional(),
  severity: z.enum(["MINOR", "NORMAL", "MAJOR", "CRITICAL"]).optional(),
  defectReason: z.string().min(1),
  disposition: z.enum(["CONCESSION_ACCEPT", "REWORK", "SCRAP", "RETURN_TO_SUPPLIER"]),
  ownerUserId: z.string().uuid().optional(),
  confirmedByUserId: z.string().uuid().optional(),
  confirmedAt: z.string().optional(),
  rootCauseAnalysis: z.string().optional(),
  correctiveActions: z.string().optional(),
  completedAt: z.string().optional(),
  closedByUserId: z.string().uuid().optional(),
  closeConfirmation: z.string().optional(),
  status: z.enum(["OPEN", "IN_PROGRESS", "CLOSED", "CANCELLED"]).optional()
});

const ncrUpdateSchema = ncrCreateSchema.omit({ ncrNo: true }).partial();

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

function cleanOptionalString(value: unknown) {
  return typeof value === "string" ? value : undefined;
}

function cleanOptionalNumber(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function cleanItemResult(value: unknown) {
  return value === "PENDING" || value === "PASS" || value === "FAIL" || value === "NA" ? value : undefined;
}

function normalizeInspectionItems(items: Array<Record<string, unknown>> | undefined): Array<{
  itemName: string;
  standard?: string;
  tolerance?: string;
  measuredValue?: string;
  sampleQuantity?: number;
  defectiveQuantity?: number;
  result?: "PENDING" | "PASS" | "FAIL" | "NA";
  defectReason?: string;
  notes?: string;
  sortOrder?: number;
}> | undefined {
  return items?.map((item) => ({
    itemName: String(item.itemName ?? ""),
    standard: cleanOptionalString(item.standard),
    tolerance: cleanOptionalString(item.tolerance),
    measuredValue: cleanOptionalString(item.measuredValue),
    sampleQuantity: cleanOptionalNumber(item.sampleQuantity),
    defectiveQuantity: cleanOptionalNumber(item.defectiveQuantity),
    result: cleanItemResult(item.result),
    defectReason: cleanOptionalString(item.defectReason),
    notes: cleanOptionalString(item.notes),
    sortOrder: cleanOptionalNumber(item.sortOrder)
  }));
}

export function registerQualityRoutes(app: Express) {
  app.get(
    "/api/quality-inspections",
    asyncHandler(async (request, response) => {
      const items = await listQualityInspections({
        projectId: typeof request.query.projectId === "string" ? request.query.projectId : undefined,
        partId: typeof request.query.partId === "string" ? request.query.partId : undefined,
        processTaskId: typeof request.query.processTaskId === "string" ? request.query.processTaskId : undefined,
        materialBatchId: typeof request.query.materialBatchId === "string" ? request.query.materialBatchId : undefined,
        result: typeof request.query.result === "string" ? request.query.result : undefined,
        inspectionType: typeof request.query.inspectionType === "string" ? request.query.inspectionType : undefined
      });
      response.json({ ok: true, items, pagination: { page: 1, pageSize: 200, total: items.length } });
    })
  );

  app.post(
    "/api/quality-inspections",
    asyncHandler(async (request, response) => {
      const input = parseBody(inspectionCreateSchema, request.body);
      const item = await createQualityInspection({ ...input, items: normalizeInspectionItems(input.items) });
      response.status(201).json({ ok: true, item });
    })
  );

  app.post(
    "/api/quality-inspections/:id/items",
    asyncHandler(async (request, response) => {
      const input = parseBody(z.object({ items: z.array(inspectionItemSchema) }), request.body);
      const item = await replaceQualityInspectionItems(parseId(request.params.id), normalizeInspectionItems(input.items) ?? []);
      response.json({ ok: true, item });
    })
  );

  app.post(
    "/api/quality-inspections/:id/fail",
    asyncHandler(async (request, response) => {
      const input = parseBody(failInspectionSchema, request.body);
      const item = await failQualityInspection(parseId(request.params.id), input);
      response.status(201).json({ ok: true, item });
    })
  );

  app.post(
    "/api/quality-inspections/:id/disposition",
    asyncHandler(async (request, response) => {
      const input = parseBody(dispositionSchema, request.body);
      const item = await setInspectionDisposition(parseId(request.params.id), input);
      response.json({ ok: true, item });
    })
  );

  app.get(
    "/api/quality-inspections/:id",
    asyncHandler(async (request, response) => {
      const item = await getQualityInspectionById(parseId(request.params.id));
      response.json({ ok: true, item });
    })
  );

  app.patch(
    "/api/quality-inspections/:id",
    asyncHandler(async (request, response) => {
      const input = parseBody(inspectionUpdateSchema, request.body);
      const item = await updateQualityInspection(parseId(request.params.id), input);
      response.json({ ok: true, item });
    })
  );

  app.get(
    "/api/nonconformances",
    asyncHandler(async (request, response) => {
      const items = await listNonconformances({
        projectId: typeof request.query.projectId === "string" ? request.query.projectId : undefined,
        partId: typeof request.query.partId === "string" ? request.query.partId : undefined,
        processTaskId: typeof request.query.processTaskId === "string" ? request.query.processTaskId : undefined,
        status: typeof request.query.status === "string" ? request.query.status : undefined,
        severity: typeof request.query.severity === "string" ? request.query.severity : undefined
      });
      response.json({ ok: true, items, pagination: { page: 1, pageSize: 200, total: items.length } });
    })
  );

  app.post(
    "/api/nonconformances",
    asyncHandler(async (request, response) => {
      const input = parseBody(ncrCreateSchema, request.body);
      const item = await createNonconformance(input);
      response.status(201).json({ ok: true, item });
    })
  );

  app.post(
    "/api/nonconformances/:id/close",
    asyncHandler(async (request, response) => {
      const item = await closeNonconformance(parseId(request.params.id));
      response.json({ ok: true, item });
    })
  );

  app.get(
    "/api/nonconformances/:id",
    asyncHandler(async (request, response) => {
      const item = await getNonconformanceById(parseId(request.params.id));
      response.json({ ok: true, item });
    })
  );

  app.patch(
    "/api/nonconformances/:id",
    asyncHandler(async (request, response) => {
      const input = parseBody(ncrUpdateSchema, request.body);
      const item = await updateNonconformance(parseId(request.params.id), input);
      response.json({ ok: true, item });
    })
  );
}
