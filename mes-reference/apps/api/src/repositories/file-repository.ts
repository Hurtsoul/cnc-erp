import type { DbClient } from "../db";
import { pool, withTransaction } from "../db";
import { HttpError } from "../http";

type FileInput = {
  originalName: string;
  storagePath: string;
  mimeType?: string;
  sizeBytes?: number;
  checksum?: string;
  uploadedBy?: string;
};

type FileLinkInput = {
  entityType: string;
  entityId: string;
  category?: string;
  isPublicToCustomer?: boolean;
  isPublicToSupplier?: boolean;
};

async function ensureExists(client: DbClient, table: string, id: string, label: string) {
  const result = await client.query(`select id from ${table} where id = $1`, [id]);
  if (result.rowCount === 0) throw new HttpError(404, `${label} not found`);
}

function mapFile(row: Record<string, unknown>) {
  return {
    id: row.id,
    originalName: row.original_name,
    storagePath: row.storage_path,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes === null || row.size_bytes === undefined ? row.size_bytes : Number(row.size_bytes),
    checksum: row.checksum,
    uploadedBy: row.uploaded_by,
    uploaderName: row.uploader_name,
    createdAt: row.created_at
  };
}

function mapFileLink(row: Record<string, unknown>) {
  return {
    id: row.id,
    fileId: row.file_id,
    entityType: row.entity_type,
    entityId: row.entity_id,
    category: row.category,
    isPublicToCustomer: row.is_public_to_customer,
    isPublicToSupplier: row.is_public_to_supplier,
    createdAt: row.created_at
  };
}

export async function listFiles(filters: { entityType?: string; entityId?: string; category?: string }) {
  const values: unknown[] = [];
  const where: string[] = [];
  if (filters.entityType) {
    values.push(filters.entityType);
    where.push(`fl.entity_type = $${values.length}`);
  }
  if (filters.entityId) {
    values.push(filters.entityId);
    where.push(`fl.entity_id = $${values.length}`);
  }
  if (filters.category) {
    values.push(filters.category);
    where.push(`fl.category = $${values.length}`);
  }
  const result = await pool.query(
    `
      select distinct f.*, u.display_name as uploader_name
      from files f
      left join users u on u.id = f.uploaded_by
      left join file_links fl on fl.file_id = f.id
      ${where.length > 0 ? `where ${where.join(" and ")}` : ""}
      order by f.created_at desc
      limit 300
    `,
    values
  );
  return result.rows.map(mapFile);
}

export async function getFileById(id: string) {
  const result = await pool.query(
    `
      select f.*, u.display_name as uploader_name
      from files f
      left join users u on u.id = f.uploaded_by
      where f.id = $1
    `,
    [id]
  );
  if (result.rowCount === 0) throw new HttpError(404, "File not found");
  const links = await pool.query("select * from file_links where file_id = $1 order by created_at desc", [id]);
  return { ...mapFile(result.rows[0]), links: links.rows.map(mapFileLink) };
}

export async function createFile(input: FileInput) {
  const fileId = await withTransaction(async (client) => {
    if (input.uploadedBy) await ensureExists(client, "users", input.uploadedBy, "Uploader");
    const result = await client.query(
      `
        insert into files (original_name, storage_path, mime_type, size_bytes, checksum, uploaded_by)
        values ($1, $2, $3, $4, $5, $6)
        returning id
      `,
      [
        input.originalName,
        input.storagePath,
        input.mimeType ?? null,
        input.sizeBytes ?? null,
        input.checksum ?? null,
        input.uploadedBy ?? null
      ]
    );
    return result.rows[0].id as string;
  });
  return getFileById(fileId);
}

export async function updateFile(id: string, input: Partial<FileInput>) {
  await pool.query(
    `
      update files
      set original_name = coalesce($2, original_name),
        storage_path = coalesce($3, storage_path),
        mime_type = coalesce($4, mime_type),
        size_bytes = coalesce($5, size_bytes),
        checksum = coalesce($6, checksum),
        uploaded_by = coalesce($7, uploaded_by)
      where id = $1
    `,
    [
      id,
      input.originalName ?? null,
      input.storagePath ?? null,
      input.mimeType ?? null,
      input.sizeBytes ?? null,
      input.checksum ?? null,
      input.uploadedBy ?? null
    ]
  );
  return getFileById(id);
}

export async function linkFileToEntity(fileId: string, input: FileLinkInput) {
  await withTransaction(async (client) => {
    await ensureExists(client, "files", fileId, "File");
    await client.query(
      `
        insert into file_links (
          file_id, entity_type, entity_id, category, is_public_to_customer, is_public_to_supplier
        )
        values ($1, $2, $3, coalesce($4, 'GENERAL'), coalesce($5, false), coalesce($6, false))
      `,
      [
        fileId,
        input.entityType,
        input.entityId,
        input.category ?? null,
        input.isPublicToCustomer ?? null,
        input.isPublicToSupplier ?? null
      ]
    );
  });
  return getFileById(fileId);
}
