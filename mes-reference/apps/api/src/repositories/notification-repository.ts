import type { DbClient } from "../db";
import { pool, withTransaction } from "../db";
import { HttpError } from "../http";

type NotificationRuleInput = {
  eventCode: string;
  roleCode: string;
  channelCode: string;
  isEnabled?: boolean;
};

type NotificationInput = {
  eventCode: string;
  title: string;
  content: string;
  recipientUserId?: string;
  channelCode: string;
  status?: string;
  entityType?: string;
  entityId?: string;
  errorMessage?: string;
};

type NotificationUpdateInput = Partial<NotificationInput>;

async function ensureExists(client: DbClient, table: string, id: string, label: string) {
  const result = await client.query(`select id from ${table} where id = $1`, [id]);
  if (result.rowCount === 0) throw new HttpError(404, `${label} not found`);
}

function mapRule(row: Record<string, unknown>) {
  return {
    id: row.id,
    eventCode: row.event_code,
    roleCode: row.role_code,
    channelCode: row.channel_code,
    isEnabled: row.is_enabled
  };
}

function mapNotification(row: Record<string, unknown>) {
  return {
    id: row.id,
    eventCode: row.event_code,
    title: row.title,
    content: row.content,
    recipientUserId: row.recipient_user_id,
    recipientName: row.recipient_name,
    channelCode: row.channel_code,
    status: row.status,
    entityType: row.entity_type,
    entityId: row.entity_id,
    errorMessage: row.error_message,
    createdAt: row.created_at,
    sentAt: row.sent_at
  };
}

export async function listNotificationRules(filters: { eventCode?: string; roleCode?: string; channelCode?: string; isEnabled?: boolean }) {
  const values: unknown[] = [];
  const where: string[] = [];
  for (const [column, value] of [
    ["event_code", filters.eventCode],
    ["role_code", filters.roleCode],
    ["channel_code", filters.channelCode]
  ] as const) {
    if (value) {
      values.push(value);
      where.push(`${column} = $${values.length}`);
    }
  }
  if (filters.isEnabled !== undefined) {
    values.push(filters.isEnabled);
    where.push(`is_enabled = $${values.length}`);
  }
  const result = await pool.query(
    `
      select * from notification_rules
      ${where.length > 0 ? `where ${where.join(" and ")}` : ""}
      order by event_code, role_code, channel_code
      limit 300
    `,
    values
  );
  return result.rows.map(mapRule);
}

export async function createNotificationRule(input: NotificationRuleInput) {
  const result = await pool.query(
    `
      insert into notification_rules (event_code, role_code, channel_code, is_enabled)
      values ($1, $2, $3, coalesce($4, true))
      on conflict (event_code, role_code, channel_code)
      do update set is_enabled = excluded.is_enabled
      returning *
    `,
    [input.eventCode, input.roleCode, input.channelCode, input.isEnabled ?? null]
  );
  return mapRule(result.rows[0]);
}

export async function getNotificationRuleById(id: string) {
  const result = await pool.query("select * from notification_rules where id = $1", [id]);
  if (result.rowCount === 0) throw new HttpError(404, "Notification rule not found");
  return mapRule(result.rows[0]);
}

export async function updateNotificationRule(id: string, input: Partial<NotificationRuleInput>) {
  await pool.query(
    `
      update notification_rules
      set
        event_code = coalesce($2, event_code),
        role_code = coalesce($3, role_code),
        channel_code = coalesce($4, channel_code),
        is_enabled = coalesce($5, is_enabled)
      where id = $1
    `,
    [id, input.eventCode ?? null, input.roleCode ?? null, input.channelCode ?? null, input.isEnabled ?? null]
  );
  return getNotificationRuleById(id);
}

export async function listNotifications(filters: {
  recipientUserId?: string;
  status?: string;
  eventCode?: string;
  channelCode?: string;
  entityType?: string;
  entityId?: string;
}) {
  const values: unknown[] = [];
  const where: string[] = [];
  for (const [column, value] of [
    ["n.recipient_user_id", filters.recipientUserId],
    ["n.status", filters.status],
    ["n.event_code", filters.eventCode],
    ["n.channel_code", filters.channelCode],
    ["n.entity_type", filters.entityType],
    ["n.entity_id", filters.entityId]
  ] as const) {
    if (value) {
      values.push(value);
      where.push(`${column} = $${values.length}`);
    }
  }
  const result = await pool.query(
    `
      select n.*, u.display_name as recipient_name
      from notifications n
      left join users u on u.id = n.recipient_user_id
      ${where.length > 0 ? `where ${where.join(" and ")}` : ""}
      order by n.created_at desc
      limit 300
    `,
    values
  );
  return result.rows.map(mapNotification);
}

export async function createNotification(input: NotificationInput) {
  const notificationId = await withTransaction(async (client) => {
    if (input.recipientUserId) await ensureExists(client, "users", input.recipientUserId, "Recipient");
    const result = await client.query(
      `
        insert into notifications (
          event_code, title, content, recipient_user_id, channel_code,
          status, entity_type, entity_id, error_message
        )
        values ($1, $2, $3, $4, $5, coalesce($6, 'PENDING'), $7, $8, $9)
        returning id
      `,
      [
        input.eventCode,
        input.title,
        input.content,
        input.recipientUserId ?? null,
        input.channelCode,
        input.status ?? null,
        input.entityType ?? null,
        input.entityId ?? null,
        input.errorMessage ?? null
      ]
    );
    return result.rows[0].id as string;
  });
  return getNotificationById(notificationId);
}

export async function getNotificationById(id: string) {
  const result = await pool.query(
    `
      select n.*, u.display_name as recipient_name
      from notifications n
      left join users u on u.id = n.recipient_user_id
      where n.id = $1
    `,
    [id]
  );
  if (result.rowCount === 0) throw new HttpError(404, "Notification not found");
  return mapNotification(result.rows[0]);
}

export async function updateNotification(id: string, input: NotificationUpdateInput) {
  await withTransaction(async (client) => {
    await ensureExists(client, "notifications", id, "Notification");
    if (input.recipientUserId) await ensureExists(client, "users", input.recipientUserId, "Recipient");
    await client.query(
      `
        update notifications
        set
          event_code = coalesce($2, event_code),
          title = coalesce($3, title),
          content = coalesce($4, content),
          recipient_user_id = coalesce($5, recipient_user_id),
          channel_code = coalesce($6, channel_code),
          status = coalesce($7, status),
          entity_type = coalesce($8, entity_type),
          entity_id = coalesce($9, entity_id),
          error_message = coalesce($10, error_message),
          sent_at = case when $7 = 'SENT' then coalesce(sent_at, now()) else sent_at end
        where id = $1
      `,
      [
        id,
        input.eventCode ?? null,
        input.title ?? null,
        input.content ?? null,
        input.recipientUserId ?? null,
        input.channelCode ?? null,
        input.status ?? null,
        input.entityType ?? null,
        input.entityId ?? null,
        input.errorMessage ?? null
      ]
    );
  });
  return getNotificationById(id);
}

export async function dispatchPendingNotifications(limit = 50) {
  const result = await pool.query(
    `
      update notifications
      set status = 'SENT', sent_at = now(), error_message = null
      where id in (
        select id from notifications
        where status = 'PENDING'
        order by created_at
        limit $1
      )
      returning id
    `,
    [limit]
  );
  return {
    dispatched: result.rowCount,
    items: await Promise.all(result.rows.map((row) => getNotificationById(row.id)))
  };
}

export async function retryNotification(id: string) {
  await pool.query("update notifications set status = 'PENDING', error_message = null, sent_at = null where id = $1", [id]);
  return getNotificationById(id);
}
