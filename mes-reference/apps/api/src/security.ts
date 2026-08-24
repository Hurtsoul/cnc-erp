import type { NextFunction, Request, Response } from "express";
import { pool } from "./db";
import { HttpError } from "./http";

export type ActorContext = {
  userId?: string;
  roleCodes: string[];
};

export function getActor(request: Request): ActorContext {
  const userId = typeof request.headers["x-user-id"] === "string" ? request.headers["x-user-id"] : undefined;
  const roleHeader = request.headers["x-role-codes"];
  const rawRoles = Array.isArray(roleHeader) ? roleHeader.join(",") : roleHeader;
  const roleCodes = typeof rawRoles === "string" ? rawRoles.split(",").map((item) => item.trim()).filter(Boolean) : [];
  return { userId, roleCodes };
}

export function requireRoles(...allowedRoles: string[]) {
  return (request: Request, _response: Response, next: NextFunction) => {
    const actor = getActor(request);
    if (actor.roleCodes.includes("ADMIN")) {
      next();
      return;
    }
    if (!actor.roleCodes.some((role) => allowedRoles.includes(role))) {
      next(new HttpError(403, "Permission denied", { allowedRoles }));
      return;
    }
    next();
  };
}

export async function writeAuditLog(request: Request, input: {
  action: string;
  entityType: string;
  entityId?: string;
  beforeData?: unknown;
  afterData?: unknown;
}) {
  const actor = getActor(request);
  await pool.query(
    `
      insert into audit_logs (
        actor_user_id, action, entity_type, entity_id, before_data, after_data, ip_address, user_agent
      )
      values ($1, $2, $3, $4, $5, $6, nullif($7, '')::inet, $8)
    `,
    [
      actor.userId ?? null,
      input.action,
      input.entityType,
      input.entityId ?? null,
      input.beforeData ?? null,
      input.afterData ?? null,
      request.ip ?? null,
      request.headers["user-agent"] ?? null
    ]
  );
}
