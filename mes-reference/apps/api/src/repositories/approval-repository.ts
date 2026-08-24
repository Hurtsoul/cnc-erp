import type { DbClient } from "../db";
import { pool, withTransaction } from "../db";
import { HttpError } from "../http";

type ApprovalCreateInput = {
  approvalNo: string;
  approvalType: string;
  entityType: string;
  entityId: string;
  requesterUserId?: string;
  notes?: string;
  approverRoleCode?: string;
};

type ApprovalActionInput = {
  approverUserId?: string;
  comment?: string;
};

function mapApproval(row: Record<string, unknown>) {
  return {
    id: row.id,
    approvalNo: row.approval_no,
    approvalType: row.approval_type,
    entityType: row.entity_type,
    entityId: row.entity_id,
    entityNo: row.entity_no,
    status: row.status,
    requesterUserId: row.requester_user_id,
    requesterName: row.requester_name,
    requestedAt: row.requested_at,
    completedAt: row.completed_at,
    notes: row.notes,
    createdAt: row.created_at
  };
}

function mapApprovalStep(row: Record<string, unknown>) {
  return {
    id: row.id,
    approvalRequestId: row.approval_request_id,
    stepNo: row.step_no,
    approverUserId: row.approver_user_id,
    approverName: row.approver_name,
    approverRoleCode: row.approver_role_code,
    status: row.status,
    comment: row.comment,
    actedAt: row.acted_at
  };
}

async function ensureUser(client: DbClient, userId: string | undefined) {
  if (!userId) return;
  const result = await client.query("select id from users where id = $1", [userId]);
  if (result.rowCount === 0) throw new HttpError(404, "User not found");
}

async function getActiveUserIdsByRoleCodes(client: DbClient, roleCodes: string[]) {
  const result = await client.query(
    `
      select distinct u.id
      from users u
      join user_roles ur on ur.user_id = u.id
      join roles r on r.id = ur.role_id
      where u.is_active = true and r.code = any($1)
    `,
    [roleCodes]
  );
  return result.rows.map((row) => row.id as string);
}

async function insertApprovalNotification(client: DbClient, approvalId: string, title: string, content: string) {
  const recipients = await getActiveUserIdsByRoleCodes(client, ["MANAGEMENT", "SUPER_ADMIN"]);
  for (const recipientUserId of recipients) {
    await client.query(
      `
        insert into notifications (
          event_code, title, content, recipient_user_id, channel_code, entity_type, entity_id
        )
        values ('MANAGEMENT_APPROVAL_REQUIRED', $1, $2, $3, 'IN_APP', 'APPROVAL_REQUEST', $4)
      `,
      [title, content, recipientUserId, approvalId]
    );
  }
}

export async function createApprovalRequestWithClient(client: DbClient, input: ApprovalCreateInput) {
  await ensureUser(client, input.requesterUserId);
  const existing = await client.query(
    `
      select id from approval_requests
      where approval_type = $1 and entity_type = $2 and entity_id = $3 and status in ('DRAFT', 'PENDING')
      limit 1
    `,
    [input.approvalType, input.entityType, input.entityId]
  );
  if (existing.rows[0]?.id) return existing.rows[0].id as string;

  const approval = await client.query(
    `
      insert into approval_requests (
        approval_no, approval_type, entity_type, entity_id, status,
        requester_user_id, requested_at, notes
      )
      values ($1, $2, $3, $4, 'PENDING', $5, now(), $6)
      returning id
    `,
    [
      input.approvalNo,
      input.approvalType,
      input.entityType,
      input.entityId,
      input.requesterUserId ?? null,
      input.notes ?? null
    ]
  );
  const approvalId = approval.rows[0].id as string;
  await client.query(
    `
      insert into approval_steps (approval_request_id, step_no, approver_role_code, status)
      values ($1, 1, $2, 'PENDING')
    `,
    [approvalId, input.approverRoleCode ?? "MANAGEMENT"]
  );
  await insertApprovalNotification(
    client,
    approvalId,
    `管理层审批 ${input.approvalNo}`,
    input.notes ?? "二次 NCR 需要管理层审批后继续处理。"
  );
  return approvalId;
}

export async function createManagementApprovalForSecondaryNcr(client: DbClient, ncrId: string) {
  const result = await client.query(
    `
      select ncr.id, ncr.ncr_no, ncr.owner_user_id, parent.ncr_no as parent_ncr_no
      from nonconformance_records ncr
      left join nonconformance_records parent on parent.id = ncr.parent_ncr_id
      where ncr.id = $1
    `,
    [ncrId]
  );
  if (result.rowCount === 0) throw new HttpError(404, "Nonconformance not found");
  const row = result.rows[0];
  return createApprovalRequestWithClient(client, {
    approvalNo: `APR-${row.ncr_no}`,
    approvalType: "SECONDARY_NCR_MANAGEMENT",
    entityType: "NONCONFORMANCE",
    entityId: ncrId,
    requesterUserId: row.owner_user_id ?? undefined,
    approverRoleCode: "MANAGEMENT",
    notes: `二次 NCR ${row.ncr_no} 已由 ${row.parent_ncr_no ?? "原 NCR"} 触发，需要管理层审批后继续处理。`
  });
}

export async function isNcrManagementApprovalApproved(client: DbClient, ncrId: string) {
  const result = await client.query(
    `
      select id from approval_requests
      where approval_type = 'SECONDARY_NCR_MANAGEMENT'
        and entity_type = 'NONCONFORMANCE'
        and entity_id = $1
        and status = 'APPROVED'
      limit 1
    `,
    [ncrId]
  );
  return (result.rowCount ?? 0) > 0;
}

export async function listApprovalRequests(filters: { status?: string; entityType?: string; entityId?: string }) {
  const values: unknown[] = [];
  const where: string[] = [];
  for (const [column, value] of [
    ["ar.status", filters.status],
    ["ar.entity_type", filters.entityType],
    ["ar.entity_id", filters.entityId]
  ] as const) {
    if (value) {
      values.push(value);
      where.push(`${column} = $${values.length}`);
    }
  }

  const result = await pool.query(
    `
      select ar.*, u.display_name as requester_name,
        case when ar.entity_type = 'NONCONFORMANCE' then ncr.ncr_no else null end as entity_no
      from approval_requests ar
      left join users u on u.id = ar.requester_user_id
      left join nonconformance_records ncr on ncr.id = ar.entity_id and ar.entity_type = 'NONCONFORMANCE'
      ${where.length > 0 ? `where ${where.join(" and ")}` : ""}
      order by ar.created_at desc
      limit 200
    `,
    values
  );
  return result.rows.map(mapApproval);
}

export async function getApprovalRequestById(id: string) {
  const result = await pool.query(
    `
      select ar.*, u.display_name as requester_name,
        case when ar.entity_type = 'NONCONFORMANCE' then ncr.ncr_no else null end as entity_no
      from approval_requests ar
      left join users u on u.id = ar.requester_user_id
      left join nonconformance_records ncr on ncr.id = ar.entity_id and ar.entity_type = 'NONCONFORMANCE'
      where ar.id = $1
    `,
    [id]
  );
  if (result.rowCount === 0) throw new HttpError(404, "Approval request not found");
  const steps = await pool.query(
    `
      select astep.*, u.display_name as approver_name
      from approval_steps astep
      left join users u on u.id = astep.approver_user_id
      where astep.approval_request_id = $1
      order by astep.step_no asc
    `,
    [id]
  );
  return {
    ...mapApproval(result.rows[0]),
    steps: steps.rows.map(mapApprovalStep)
  };
}

export async function approveApprovalRequest(id: string, input: ApprovalActionInput) {
  await withTransaction(async (client) => {
    await ensureUser(client, input.approverUserId);
    const approval = await client.query("select id, status from approval_requests where id = $1", [id]);
    if (approval.rowCount === 0) throw new HttpError(404, "Approval request not found");
    if (approval.rows[0].status !== "PENDING") throw new HttpError(400, "Approval request is not pending");
    await client.query(
      `
        update approval_steps
        set status = 'APPROVED', approver_user_id = coalesce($2, approver_user_id), comment = coalesce($3, comment), acted_at = now()
        where id = (
          select id from approval_steps
          where approval_request_id = $1 and status = 'PENDING'
          order by step_no asc
          limit 1
        )
      `,
      [id, input.approverUserId ?? null, input.comment ?? null]
    );
    const pending = await client.query("select id from approval_steps where approval_request_id = $1 and status = 'PENDING' limit 1", [id]);
    if (pending.rowCount === 0) {
      await client.query("update approval_requests set status = 'APPROVED', completed_at = now() where id = $1", [id]);
    }
  });
  return getApprovalRequestById(id);
}

export async function rejectApprovalRequest(id: string, input: ApprovalActionInput) {
  await withTransaction(async (client) => {
    await ensureUser(client, input.approverUserId);
    const approval = await client.query("select id, status from approval_requests where id = $1", [id]);
    if (approval.rowCount === 0) throw new HttpError(404, "Approval request not found");
    if (approval.rows[0].status !== "PENDING") throw new HttpError(400, "Approval request is not pending");
    await client.query(
      `
        update approval_steps
        set status = 'REJECTED', approver_user_id = coalesce($2, approver_user_id), comment = coalesce($3, comment), acted_at = now()
        where id = (
          select id from approval_steps
          where approval_request_id = $1 and status = 'PENDING'
          order by step_no asc
          limit 1
        )
      `,
      [id, input.approverUserId ?? null, input.comment ?? null]
    );
    await client.query("update approval_requests set status = 'REJECTED', completed_at = now() where id = $1", [id]);
  });
  return getApprovalRequestById(id);
}
