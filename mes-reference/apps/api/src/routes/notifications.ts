import type { Express } from "express";
import { z } from "zod";
import { asyncHandler, HttpError } from "../http";
import {
  createNotification,
  createNotificationRule,
  dispatchPendingNotifications,
  getNotificationById,
  getNotificationRuleById,
  listNotificationRules,
  listNotifications,
  retryNotification,
  updateNotification,
  updateNotificationRule
} from "../repositories/notification-repository";

const idSchema = z.string().uuid();

const ruleSchema = z.object({
  eventCode: z.string().min(1),
  roleCode: z.string().min(1),
  channelCode: z.string().min(1),
  isEnabled: z.boolean().optional()
});

const notificationSchema = z.object({
  eventCode: z.string().min(1),
  title: z.string().min(1),
  content: z.string().min(1),
  recipientUserId: z.string().uuid().optional(),
  channelCode: z.string().min(1),
  status: z.enum(["PENDING", "SENT", "FAILED", "CANCELLED"]).optional(),
  entityType: z.string().optional(),
  entityId: z.string().uuid().optional(),
  errorMessage: z.string().optional()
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

export function registerNotificationRoutes(app: Express) {
  app.get(
    "/api/notification-rules",
    asyncHandler(async (request, response) => {
      const items = await listNotificationRules({
        eventCode: typeof request.query.eventCode === "string" ? request.query.eventCode : undefined,
        roleCode: typeof request.query.roleCode === "string" ? request.query.roleCode : undefined,
        channelCode: typeof request.query.channelCode === "string" ? request.query.channelCode : undefined,
        isEnabled: request.query.isEnabled === undefined ? undefined : request.query.isEnabled === "true"
      });
      response.json({ ok: true, items, pagination: { page: 1, pageSize: 300, total: items.length } });
    })
  );

  app.post(
    "/api/notification-rules",
    asyncHandler(async (request, response) => {
      const input = parseBody(ruleSchema, request.body);
      const item = await createNotificationRule(input);
      response.status(201).json({ ok: true, item });
    })
  );

  app.get(
    "/api/notification-rules/:id",
    asyncHandler(async (request, response) => {
      const item = await getNotificationRuleById(parseId(request.params.id));
      response.json({ ok: true, item });
    })
  );

  app.patch(
    "/api/notification-rules/:id",
    asyncHandler(async (request, response) => {
      const input = parseBody(ruleSchema.partial(), request.body);
      const item = await updateNotificationRule(parseId(request.params.id), input);
      response.json({ ok: true, item });
    })
  );

  app.get(
    "/api/notifications",
    asyncHandler(async (request, response) => {
      const items = await listNotifications({
        recipientUserId: typeof request.query.recipientUserId === "string" ? request.query.recipientUserId : undefined,
        status: typeof request.query.status === "string" ? request.query.status : undefined,
        eventCode: typeof request.query.eventCode === "string" ? request.query.eventCode : undefined,
        channelCode: typeof request.query.channelCode === "string" ? request.query.channelCode : undefined,
        entityType: typeof request.query.entityType === "string" ? request.query.entityType : undefined,
        entityId: typeof request.query.entityId === "string" ? request.query.entityId : undefined
      });
      response.json({ ok: true, items, pagination: { page: 1, pageSize: 300, total: items.length } });
    })
  );

  app.post(
    "/api/notifications",
    asyncHandler(async (request, response) => {
      const input = parseBody(notificationSchema, request.body);
      const item = await createNotification(input);
      response.status(201).json({ ok: true, item });
    })
  );

  app.post(
    "/api/notifications/dispatch",
    asyncHandler(async (request, response) => {
      const input = parseBody(z.object({ limit: z.coerce.number().int().positive().max(200).optional() }), request.body);
      const result = await dispatchPendingNotifications(input.limit);
      response.json({ ok: true, ...result });
    })
  );

  app.post(
    "/api/notifications/:id/retry",
    asyncHandler(async (request, response) => {
      const item = await retryNotification(parseId(request.params.id));
      response.json({ ok: true, item });
    })
  );

  app.get(
    "/api/notifications/:id",
    asyncHandler(async (request, response) => {
      const item = await getNotificationById(parseId(request.params.id));
      response.json({ ok: true, item });
    })
  );

  app.patch(
    "/api/notifications/:id",
    asyncHandler(async (request, response) => {
      const input = parseBody(notificationSchema.partial(), request.body);
      const item = await updateNotification(parseId(request.params.id), input);
      response.json({ ok: true, item });
    })
  );
}
