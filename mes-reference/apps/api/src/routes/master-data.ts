import type { Express } from "express";
import { z } from "zod";
import { asyncHandler, HttpError } from "../http";
import {
  assignUserRoles,
  bindCustomerUser,
  bindSupplierUser,
  createCustomer,
  createSupplier,
  createUser,
  getCustomerById,
  getSupplierById,
  getUserById,
  listCustomerUsers,
  listCustomers,
  listSupplierUsers,
  listSuppliers,
  listUsers,
  updateCustomer,
  updateSupplier,
  updateUser
} from "../repositories/master-data-repository";

const idSchema = z.string().uuid();

const userSchema = z.object({
  organizationId: z.string().uuid().optional(),
  displayName: z.string().min(1),
  username: z.string().optional(),
  passwordHash: z.string().optional(),
  wechatOpenid: z.string().optional(),
  email: z.string().email().optional(),
  phone: z.string().optional(),
  avatarUrl: z.string().optional(),
  isActive: z.boolean().optional()
});

const customerSchema = z.object({
  customerNo: z.string().optional(),
  name: z.string().min(1),
  contactName: z.string().optional(),
  phone: z.string().optional(),
  email: z.string().email().optional(),
  address: z.string().optional(),
  notes: z.string().optional()
});

const supplierSchema = z.object({
  supplierNo: z.string().optional(),
  name: z.string().min(1),
  supplierType: z.string().optional(),
  contactName: z.string().optional(),
  phone: z.string().optional(),
  email: z.string().email().optional(),
  address: z.string().optional(),
  notes: z.string().optional()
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

export function registerMasterDataRoutes(app: Express) {
  app.get(
    "/api/users",
    asyncHandler(async (request, response) => {
      const items = await listUsers({
        q: typeof request.query.q === "string" ? request.query.q : undefined,
        isActive: request.query.isActive === undefined ? undefined : request.query.isActive === "true"
      });
      response.json({ ok: true, items, pagination: { page: 1, pageSize: 300, total: items.length } });
    })
  );

  app.post(
    "/api/users",
    asyncHandler(async (request, response) => {
      const input = parseBody(userSchema, request.body);
      const item = await createUser(input);
      response.status(201).json({ ok: true, item });
    })
  );

  app.post(
    "/api/users/:id/roles",
    asyncHandler(async (request, response) => {
      const input = parseBody(z.object({ roleCodes: z.array(z.string().min(1)) }), request.body);
      const item = await assignUserRoles(parseId(request.params.id), input.roleCodes);
      response.json({ ok: true, item });
    })
  );

  app.get(
    "/api/users/:id",
    asyncHandler(async (request, response) => {
      const item = await getUserById(parseId(request.params.id));
      response.json({ ok: true, item });
    })
  );

  app.patch(
    "/api/users/:id",
    asyncHandler(async (request, response) => {
      const input = parseBody(userSchema.partial(), request.body);
      const item = await updateUser(parseId(request.params.id), input);
      response.json({ ok: true, item });
    })
  );

  app.get(
    "/api/customers",
    asyncHandler(async (request, response) => {
      const items = await listCustomers(typeof request.query.q === "string" ? request.query.q : undefined);
      response.json({ ok: true, items, pagination: { page: 1, pageSize: 300, total: items.length } });
    })
  );

  app.post(
    "/api/customers",
    asyncHandler(async (request, response) => {
      const input = parseBody(customerSchema, request.body);
      const item = await createCustomer(input);
      response.status(201).json({ ok: true, item });
    })
  );

  app.get(
    "/api/customers/:id/users",
    asyncHandler(async (request, response) => {
      const items = await listCustomerUsers(parseId(request.params.id));
      response.json({ ok: true, items });
    })
  );

  app.post(
    "/api/customers/:id/users",
    asyncHandler(async (request, response) => {
      const input = parseBody(z.object({ userId: z.string().uuid(), canConfirm: z.boolean().optional() }), request.body);
      const items = await bindCustomerUser(parseId(request.params.id), input.userId, input.canConfirm);
      response.status(201).json({ ok: true, items });
    })
  );

  app.get(
    "/api/customers/:id",
    asyncHandler(async (request, response) => {
      const item = await getCustomerById(parseId(request.params.id));
      response.json({ ok: true, item });
    })
  );

  app.patch(
    "/api/customers/:id",
    asyncHandler(async (request, response) => {
      const input = parseBody(customerSchema.partial(), request.body);
      const item = await updateCustomer(parseId(request.params.id), input);
      response.json({ ok: true, item });
    })
  );

  app.get(
    "/api/suppliers",
    asyncHandler(async (request, response) => {
      const items = await listSuppliers({
        q: typeof request.query.q === "string" ? request.query.q : undefined,
        supplierType: typeof request.query.supplierType === "string" ? request.query.supplierType : undefined
      });
      response.json({ ok: true, items, pagination: { page: 1, pageSize: 300, total: items.length } });
    })
  );

  app.post(
    "/api/suppliers",
    asyncHandler(async (request, response) => {
      const input = parseBody(supplierSchema, request.body);
      const item = await createSupplier(input);
      response.status(201).json({ ok: true, item });
    })
  );

  app.get(
    "/api/suppliers/:id/users",
    asyncHandler(async (request, response) => {
      const items = await listSupplierUsers(parseId(request.params.id));
      response.json({ ok: true, items });
    })
  );

  app.post(
    "/api/suppliers/:id/users",
    asyncHandler(async (request, response) => {
      const input = parseBody(z.object({ userId: z.string().uuid(), canUpdateProgress: z.boolean().optional() }), request.body);
      const items = await bindSupplierUser(parseId(request.params.id), input.userId, input.canUpdateProgress);
      response.status(201).json({ ok: true, items });
    })
  );

  app.get(
    "/api/suppliers/:id",
    asyncHandler(async (request, response) => {
      const item = await getSupplierById(parseId(request.params.id));
      response.json({ ok: true, item });
    })
  );

  app.patch(
    "/api/suppliers/:id",
    asyncHandler(async (request, response) => {
      const input = parseBody(supplierSchema.partial(), request.body);
      const item = await updateSupplier(parseId(request.params.id), input);
      response.json({ ok: true, item });
    })
  );
}
