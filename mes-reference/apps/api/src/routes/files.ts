import { createHash, randomUUID } from "crypto";
import type { Express, Request } from "express";
import { createReadStream } from "fs";
import { mkdir, writeFile } from "fs/promises";
import path from "path";
import { z } from "zod";
import { config } from "../config";
import { asyncHandler, HttpError } from "../http";
import { createFile, getFileById, linkFileToEntity, listFiles, updateFile } from "../repositories/file-repository";

const idSchema = z.string().uuid();
const maxUploadBytes = 50 * 1024 * 1024;
const storageFolderByPurpose: Record<string, string> = {
  DRAWING: "drawings",
  PROJECT_ATTACHMENT: "project-attachments",
  QUALITY: "quality",
  OUTSOURCING: "outsourcing",
  WAREHOUSE: "warehouse",
  IMPORT: "imports",
  EXPORT: "exports",
  LABEL: "labels",
  GENERAL: "temp"
};

const fileSchema = z.object({
  originalName: z.string().min(1),
  storagePath: z.string().min(1),
  mimeType: z.string().optional(),
  sizeBytes: z.coerce.number().int().nonnegative().optional(),
  checksum: z.string().optional(),
  uploadedBy: z.string().uuid().optional()
});

const linkSchema = z.object({
  entityType: z.string().min(1),
  entityId: z.string().uuid(),
  category: z.string().optional(),
  isPublicToCustomer: z.boolean().optional(),
  isPublicToSupplier: z.boolean().optional()
});

type MultipartFile = {
  fieldName: string;
  originalName: string;
  mimeType?: string;
  buffer: Buffer;
};

type MultipartPayload = {
  fields: Record<string, string>;
  files: MultipartFile[];
};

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

function parseContentDisposition(value: string | undefined) {
  const result: Record<string, string> = {};
  for (const part of value?.split(";") ?? []) {
    const [key, rawValue] = part.trim().split("=");
    if (key && rawValue) result[key] = rawValue.replace(/^"|"$/g, "");
  }
  return result;
}

function splitBuffer(buffer: Buffer, separator: Buffer) {
  const chunks: Buffer[] = [];
  let offset = 0;
  let index = buffer.indexOf(separator, offset);
  while (index !== -1) {
    chunks.push(buffer.subarray(offset, index));
    offset = index + separator.length;
    index = buffer.indexOf(separator, offset);
  }
  chunks.push(buffer.subarray(offset));
  return chunks;
}

function trimPartBody(buffer: Buffer) {
  if (buffer.subarray(0, 2).toString("latin1") === "\r\n") buffer = buffer.subarray(2);
  if (buffer.subarray(-2).toString("latin1") === "\r\n") buffer = buffer.subarray(0, -2);
  return buffer;
}

async function parseMultipart(request: Request): Promise<MultipartPayload> {
  const contentType = request.headers["content-type"] ?? "";
  const boundary = /boundary=([^;]+)/i.exec(contentType)?.[1]?.replace(/^"|"$/g, "");
  if (!boundary) throw new HttpError(400, "multipart boundary is required");

  const chunks: Buffer[] = [];
  let totalBytes = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buffer.length;
    if (totalBytes > maxUploadBytes) throw new HttpError(413, "Uploaded file is too large");
    chunks.push(buffer);
  }

  const body = Buffer.concat(chunks);
  const boundaryBuffer = Buffer.from(`--${boundary}`, "latin1");
  const fields: Record<string, string> = {};
  const files: MultipartFile[] = [];

  for (const rawPart of splitBuffer(body, boundaryBuffer)) {
    let part = trimPartBody(rawPart);
    if (part.length === 0 || part.toString("latin1") === "--") continue;
    if (part.subarray(-2).toString("latin1") === "--") part = part.subarray(0, -2);

    const headerEnd = part.indexOf(Buffer.from("\r\n\r\n", "latin1"));
    if (headerEnd < 0) continue;
    const headerText = part.subarray(0, headerEnd).toString("latin1");
    const content = trimPartBody(part.subarray(headerEnd + 4));
    const headers = Object.fromEntries(
      headerText.split("\r\n").map((line) => {
        const separator = line.indexOf(":");
        return [line.slice(0, separator).toLowerCase(), line.slice(separator + 1).trim()];
      })
    );
    const disposition = parseContentDisposition(headers["content-disposition"]);
    const fieldName = disposition.name;
    if (!fieldName) continue;
    if (disposition.filename) {
      files.push({
        fieldName,
        originalName: Buffer.from(disposition.filename, "latin1").toString("utf8"),
        mimeType: headers["content-type"],
        buffer: content
      });
    } else {
      fields[fieldName] = content.toString("utf8");
    }
  }

  return { fields, files };
}

function safeFileName(originalName: string) {
  const parsed = path.parse(originalName);
  const base = parsed.name.replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "upload";
  const ext = parsed.ext.replace(/[^\w.]+/g, "").slice(0, 16);
  return `${base}${ext}`;
}

function resolveStorageRoot() {
  return path.resolve(process.cwd(), config.fileStorageRoot);
}

function resolveStoragePath(relativePath: string) {
  const root = resolveStorageRoot();
  const resolved = path.resolve(root, relativePath);
  const relative = path.relative(root, resolved);
  if (relative.startsWith("..") || path.isAbsolute(relative)) throw new HttpError(400, "Invalid storage path");
  return resolved;
}

function storageSubdir(purpose: string | undefined, category: string | undefined) {
  const key = (purpose || category || "GENERAL").trim().toUpperCase();
  return storageFolderByPurpose[key] ?? storageFolderByPurpose.GENERAL;
}

function dateFolder(now = new Date()) {
  return [String(now.getFullYear()), String(now.getMonth() + 1).padStart(2, "0")].join("/");
}

export function registerFileRoutes(app: Express) {
  app.get(
    "/api/files",
    asyncHandler(async (request, response) => {
      const items = await listFiles({
        entityType: typeof request.query.entityType === "string" ? request.query.entityType : undefined,
        entityId: typeof request.query.entityId === "string" ? request.query.entityId : undefined,
        category: typeof request.query.category === "string" ? request.query.category : undefined
      });
      response.json({ ok: true, items, pagination: { page: 1, pageSize: 300, total: items.length } });
    })
  );

  app.post(
    "/api/files",
    asyncHandler(async (request, response) => {
      const input = parseBody(fileSchema, request.body);
      const item = await createFile(input);
      response.status(201).json({ ok: true, item });
    })
  );

  app.post(
    "/api/files/upload",
    asyncHandler(async (request, response) => {
      const { fields, files } = await parseMultipart(request);
      if (files.length === 0) throw new HttpError(400, "At least one file is required");

      const purpose = fields.purpose;
      const category = fields.category || purpose || "GENERAL";
      const entityType = fields.entityType;
      const entityId = fields.entityId;
      const uploadedBy = fields.uploadedBy || undefined;
      const isPublicToCustomer = fields.isPublicToCustomer === "true";
      const isPublicToSupplier = fields.isPublicToSupplier === "true";
      const folder = storageSubdir(purpose, category);
      const savedFiles = [];

      for (const file of files) {
        if (file.buffer.length === 0) continue;
        const checksum = createHash("sha256").update(file.buffer).digest("hex");
        const relativePath = path.posix.join(folder, dateFolder(), `${Date.now()}-${randomUUID()}-${safeFileName(file.originalName)}`);
        const absolutePath = resolveStoragePath(relativePath);
        await mkdir(path.dirname(absolutePath), { recursive: true });
        await writeFile(absolutePath, file.buffer);
        let item = await createFile({
          originalName: file.originalName,
          storagePath: relativePath,
          mimeType: file.mimeType,
          sizeBytes: file.buffer.length,
          checksum,
          uploadedBy
        });
        if (entityType && entityId) {
          item = await linkFileToEntity(String(item.id), {
            entityType,
            entityId,
            category,
            isPublicToCustomer,
            isPublicToSupplier
          });
        }
        savedFiles.push(item);
      }

      if (savedFiles.length === 0) throw new HttpError(400, "Uploaded file is empty");
      response.status(201).json({ ok: true, item: savedFiles[0], items: savedFiles });
    })
  );

  app.post(
    "/api/files/:id/link",
    asyncHandler(async (request, response) => {
      const input = parseBody(linkSchema, request.body);
      const item = await linkFileToEntity(parseId(request.params.id), input);
      response.status(201).json({ ok: true, item });
    })
  );

  app.get(
    "/api/files/:id/download",
    asyncHandler(async (request, response) => {
      const item = await getFileById(parseId(request.params.id));
      const storagePath = String(item.storagePath);
      const absolutePath = resolveStoragePath(storagePath);
      response.setHeader("Content-Type", String(item.mimeType || "application/octet-stream"));
      response.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(String(item.originalName))}"`);
      createReadStream(absolutePath).pipe(response);
    })
  );

  app.get(
    "/api/files/:id",
    asyncHandler(async (request, response) => {
      const item = await getFileById(parseId(request.params.id));
      response.json({ ok: true, item });
    })
  );

  app.patch(
    "/api/files/:id",
    asyncHandler(async (request, response) => {
      const input = parseBody(fileSchema.partial(), request.body);
      const item = await updateFile(parseId(request.params.id), input);
      response.json({ ok: true, item });
    })
  );
}
