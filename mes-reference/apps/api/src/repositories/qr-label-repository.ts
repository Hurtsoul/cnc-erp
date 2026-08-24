import { pool } from "../db";
import { HttpError } from "../http";

type QrCodeInput = {
  code: string;
  entityType: string;
  entityId: string;
  labelPayload?: Record<string, unknown>;
};

type LabelTemplateInput = {
  templateCode: string;
  name: string;
  entityType: string;
  templateJson?: Record<string, unknown>;
  isActive?: boolean;
};

function mapQrCode(row: Record<string, unknown>) {
  return {
    id: row.id,
    code: row.code,
    entityType: row.entity_type,
    entityId: row.entity_id,
    labelPayload: row.label_payload,
    createdAt: row.created_at
  };
}

function mapLabelTemplate(row: Record<string, unknown>) {
  return {
    id: row.id,
    templateCode: row.template_code,
    name: row.name,
    entityType: row.entity_type,
    templateJson: row.template_json,
    isActive: row.is_active,
    createdAt: row.created_at
  };
}

export async function listQrCodes(filters: { entityType?: string; entityId?: string }) {
  const values: unknown[] = [];
  const where: string[] = [];
  if (filters.entityType) {
    values.push(filters.entityType);
    where.push(`entity_type = $${values.length}`);
  }
  if (filters.entityId) {
    values.push(filters.entityId);
    where.push(`entity_id = $${values.length}`);
  }
  const result = await pool.query(
    `
      select * from qr_codes
      ${where.length > 0 ? `where ${where.join(" and ")}` : ""}
      order by created_at desc
      limit 300
    `,
    values
  );
  return result.rows.map(mapQrCode);
}

export async function createQrCode(input: QrCodeInput) {
  const result = await pool.query(
    `
      insert into qr_codes (code, entity_type, entity_id, label_payload)
      values ($1, $2, $3, coalesce($4, '{}'::jsonb))
      returning *
    `,
    [input.code, input.entityType, input.entityId, input.labelPayload ?? null]
  );
  return mapQrCode(result.rows[0]);
}

export async function getQrCodeById(id: string) {
  const result = await pool.query("select * from qr_codes where id = $1", [id]);
  if (result.rowCount === 0) throw new HttpError(404, "QR code not found");
  return mapQrCode(result.rows[0]);
}

export async function updateQrCode(id: string, input: Partial<QrCodeInput>) {
  await pool.query(
    `
      update qr_codes
      set code = coalesce($2, code),
        entity_type = coalesce($3, entity_type),
        entity_id = coalesce($4, entity_id),
        label_payload = coalesce($5, label_payload)
      where id = $1
    `,
    [id, input.code ?? null, input.entityType ?? null, input.entityId ?? null, input.labelPayload ?? null]
  );
  return getQrCodeById(id);
}

export async function resolveQrCode(code: string) {
  const result = await pool.query("select * from qr_codes where code = $1", [code]);
  if (result.rowCount === 0) throw new HttpError(404, "QR code not found");
  const item = mapQrCode(result.rows[0]);
  return {
    ...item,
    target: {
      entityType: item.entityType,
      entityId: item.entityId,
      path: `/entity/${item.entityType}/${item.entityId}`
    }
  };
}

export async function listLabelTemplates(filters: { entityType?: string; isActive?: boolean }) {
  const values: unknown[] = [];
  const where: string[] = [];
  if (filters.entityType) {
    values.push(filters.entityType);
    where.push(`entity_type = $${values.length}`);
  }
  if (filters.isActive !== undefined) {
    values.push(filters.isActive);
    where.push(`is_active = $${values.length}`);
  }
  const result = await pool.query(
    `
      select * from label_templates
      ${where.length > 0 ? `where ${where.join(" and ")}` : ""}
      order by template_code
      limit 300
    `,
    values
  );
  return result.rows.map(mapLabelTemplate);
}

export async function createLabelTemplate(input: LabelTemplateInput) {
  const result = await pool.query(
    `
      insert into label_templates (template_code, name, entity_type, template_json, is_active)
      values ($1, $2, $3, coalesce($4, '{}'::jsonb), coalesce($5, true))
      returning *
    `,
    [input.templateCode, input.name, input.entityType, input.templateJson ?? null, input.isActive ?? null]
  );
  return mapLabelTemplate(result.rows[0]);
}

export async function getLabelTemplateById(id: string) {
  const result = await pool.query("select * from label_templates where id = $1", [id]);
  if (result.rowCount === 0) throw new HttpError(404, "Label template not found");
  return mapLabelTemplate(result.rows[0]);
}

export async function updateLabelTemplate(id: string, input: Partial<LabelTemplateInput>) {
  await pool.query(
    `
      update label_templates
      set template_code = coalesce($2, template_code),
        name = coalesce($3, name),
        entity_type = coalesce($4, entity_type),
        template_json = coalesce($5, template_json),
        is_active = coalesce($6, is_active)
      where id = $1
    `,
    [id, input.templateCode ?? null, input.name ?? null, input.entityType ?? null, input.templateJson ?? null, input.isActive ?? null]
  );
  return getLabelTemplateById(id);
}

export async function previewLabelTemplate(id: string, payload: Record<string, unknown>) {
  const template = await getLabelTemplateById(id);
  return {
    template,
    payload,
    preview: {
      title: template.name,
      entityType: template.entityType,
      fields: template.templateJson
    }
  };
}
