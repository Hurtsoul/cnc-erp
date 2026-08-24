import type { Express } from "express";
import { z } from "zod";
import { asyncHandler, HttpError } from "../http";
import {
  approveApprovalRequest,
  getApprovalRequestById,
  listApprovalRequests,
  rejectApprovalRequest
} from "../repositories/approval-repository";

const idSchema = z.string().uuid();
const actionSchema = z.object({
  approverUserId: z.string().uuid().optional(),
  comment: z.string().optional()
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

export function registerApprovalRoutes(app: Express) {
  app.get(
    "/api/approval-requests",
    asyncHandler(async (request, response) => {
      const items = await listApprovalRequests({
        status: typeof request.query.status === "string" ? request.query.status : undefined,
        entityType: typeof request.query.entityType === "string" ? request.query.entityType : undefined,
        entityId: typeof request.query.entityId === "string" ? request.query.entityId : undefined
      });
      response.json({ ok: true, items, pagination: { page: 1, pageSize: 200, total: items.length } });
    })
  );

  app.get(
    "/api/approval-requests/:id",
    asyncHandler(async (request, response) => {
      const item = await getApprovalRequestById(parseId(request.params.id));
      response.json({ ok: true, item });
    })
  );

  app.post(
    "/api/approval-requests/:id/approve",
    asyncHandler(async (request, response) => {
      const input = parseBody(actionSchema, request.body);
      const item = await approveApprovalRequest(parseId(request.params.id), input);
      response.json({ ok: true, item });
    })
  );

  app.post(
    "/api/approval-requests/:id/reject",
    asyncHandler(async (request, response) => {
      const input = parseBody(actionSchema, request.body);
      const item = await rejectApprovalRequest(parseId(request.params.id), input);
      response.json({ ok: true, item });
    })
  );
}
