import type { Express } from "express";
import { z } from "zod";
import { asyncHandler, HttpError } from "../http";
import {
  createLabelTemplate,
  createQrCode,
  getLabelTemplateById,
  getQrCodeById,
  listLabelTemplates,
  listQrCodes,
  previewLabelTemplate,
  resolveQrCode,
  updateLabelTemplate,
  updateQrCode
} from "../repositories/qr-label-repository";

const idSchema = z.string().uuid();

const qrSchema = z.object({
  code: z.string().min(1),
  entityType: z.string().min(1),
  entityId: z.string().uuid(),
  labelPayload: z.record(z.unknown()).optional()
});

const labelTemplateSchema = z.object({
  templateCode: z.string().min(1),
  name: z.string().min(1),
  entityType: z.string().min(1),
  templateJson: z.record(z.unknown()).optional(),
  isActive: z.boolean().optional()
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

export function registerQrLabelRoutes(app: Express) {
  app.get(
    "/api/qr-codes",
    asyncHandler(async (request, response) => {
      const items = await listQrCodes({
        entityType: typeof request.query.entityType === "string" ? request.query.entityType : undefined,
        entityId: typeof request.query.entityId === "string" ? request.query.entityId : undefined
      });
      response.json({ ok: true, items, pagination: { page: 1, pageSize: 300, total: items.length } });
    })
  );

  app.post(
    "/api/qr-codes",
    asyncHandler(async (request, response) => {
      const input = parseBody(qrSchema, request.body);
      const item = await createQrCode(input);
      response.status(201).json({ ok: true, item });
    })
  );

  app.post(
    "/api/qr-codes/resolve",
    asyncHandler(async (request, response) => {
      const input = parseBody(z.object({ code: z.string().min(1) }), request.body);
      const item = await resolveQrCode(input.code);
      response.json({ ok: true, item });
    })
  );

  app.get(
    "/api/qr-codes/:id",
    asyncHandler(async (request, response) => {
      const item = await getQrCodeById(parseId(request.params.id));
      response.json({ ok: true, item });
    })
  );

  app.patch(
    "/api/qr-codes/:id",
    asyncHandler(async (request, response) => {
      const input = parseBody(qrSchema.partial(), request.body);
      const item = await updateQrCode(parseId(request.params.id), input);
      response.json({ ok: true, item });
    })
  );

  app.get(
    "/api/label-templates",
    asyncHandler(async (request, response) => {
      const items = await listLabelTemplates({
        entityType: typeof request.query.entityType === "string" ? request.query.entityType : undefined,
        isActive: request.query.isActive === undefined ? undefined : request.query.isActive === "true"
      });
      response.json({ ok: true, items, pagination: { page: 1, pageSize: 300, total: items.length } });
    })
  );

  app.post(
    "/api/label-templates",
    asyncHandler(async (request, response) => {
      const input = parseBody(labelTemplateSchema, request.body);
      const item = await createLabelTemplate(input);
      response.status(201).json({ ok: true, item });
    })
  );

  app.post(
    "/api/label-templates/:id/preview",
    asyncHandler(async (request, response) => {
      const input = parseBody(z.object({ payload: z.record(z.unknown()).optional() }), request.body);
      const item = await previewLabelTemplate(parseId(request.params.id), input.payload ?? {});
      response.json({ ok: true, item });
    })
  );

  app.post(
    "/api/label-templates/:id/export-pdf",
    asyncHandler(async (request, response) => {
      const item = await previewLabelTemplate(parseId(request.params.id), request.body?.payload ?? {});
      response.status(202).json({ ok: true, mode: "pdf-export-placeholder", item });
    })
  );

  app.get(
    "/api/label-templates/:id",
    asyncHandler(async (request, response) => {
      const item = await getLabelTemplateById(parseId(request.params.id));
      response.json({ ok: true, item });
    })
  );

  app.patch(
    "/api/label-templates/:id",
    asyncHandler(async (request, response) => {
      const input = parseBody(labelTemplateSchema.partial(), request.body);
      const item = await updateLabelTemplate(parseId(request.params.id), input);
      response.json({ ok: true, item });
    })
  );
}
