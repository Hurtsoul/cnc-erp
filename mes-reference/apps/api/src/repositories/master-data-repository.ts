import type { DbClient } from "../db";
import { pool, withTransaction } from "../db";
import { HttpError } from "../http";

type UserInput = {
  organizationId?: string;
  displayName: string;
  username?: string;
  passwordHash?: string;
  wechatOpenid?: string;
  email?: string;
  phone?: string;
  avatarUrl?: string;
  isActive?: boolean;
};

type CustomerInput = {
  customerNo?: string;
  name: string;
  contactName?: string;
  phone?: string;
  email?: string;
  address?: string;
  notes?: string;
};

type SupplierInput = {
  supplierNo?: string;
  name: string;
  supplierType?: string;
  contactName?: string;
  phone?: string;
  email?: string;
  address?: string;
  notes?: string;
};

async function ensureExists(client: DbClient, table: string, id: string, label: string) {
  const result = await client.query(`select id from ${table} where id = $1`, [id]);
  if (result.rowCount === 0) throw new HttpError(404, `${label} not found`);
}

function mapUser(row: Record<string, unknown>) {
  return {
    id: row.id,
    organizationId: row.organization_id,
    displayName: row.display_name,
    username: row.username,
    wechatOpenid: row.wechat_openid,
    email: row.email,
    phone: row.phone,
    avatarUrl: row.avatar_url,
    isActive: row.is_active,
    roles: row.roles ?? [],
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function mapCustomer(row: Record<string, unknown>) {
  return {
    id: row.id,
    customerNo: row.customer_no,
    name: row.name,
    contactName: row.contact_name,
    phone: row.phone,
    email: row.email,
    address: row.address,
    notes: row.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function mapSupplier(row: Record<string, unknown>) {
  return {
    id: row.id,
    supplierNo: row.supplier_no,
    name: row.name,
    supplierType: row.supplier_type,
    contactName: row.contact_name,
    phone: row.phone,
    email: row.email,
    address: row.address,
    notes: row.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

export async function listUsers(filters: { q?: string; isActive?: boolean }) {
  const values: unknown[] = [];
  const where: string[] = [];
  if (filters.q) {
    values.push(`%${filters.q}%`);
    where.push(`(u.display_name ilike $${values.length} or u.username ilike $${values.length} or u.email ilike $${values.length})`);
  }
  if (filters.isActive !== undefined) {
    values.push(filters.isActive);
    where.push(`u.is_active = $${values.length}`);
  }
  const result = await pool.query(
    `
      select u.*, coalesce(array_agg(r.code) filter (where r.code is not null), '{}') as roles
      from users u
      left join user_roles ur on ur.user_id = u.id
      left join roles r on r.id = ur.role_id
      ${where.length > 0 ? `where ${where.join(" and ")}` : ""}
      group by u.id
      order by u.created_at desc
      limit 300
    `,
    values
  );
  return result.rows.map(mapUser);
}

export async function getUserById(id: string) {
  const result = await pool.query(
    `
      select u.*, coalesce(array_agg(r.code) filter (where r.code is not null), '{}') as roles
      from users u
      left join user_roles ur on ur.user_id = u.id
      left join roles r on r.id = ur.role_id
      where u.id = $1
      group by u.id
    `,
    [id]
  );
  if (result.rowCount === 0) throw new HttpError(404, "User not found");
  return mapUser(result.rows[0]);
}

export async function createUser(input: UserInput) {
  const result = await pool.query(
    `
      insert into users (
        organization_id, display_name, username, password_hash, wechat_openid,
        email, phone, avatar_url, is_active
      )
      values ($1, $2, $3, $4, $5, $6, $7, $8, coalesce($9, true))
      returning id
    `,
    [
      input.organizationId ?? null,
      input.displayName,
      input.username ?? null,
      input.passwordHash ?? null,
      input.wechatOpenid ?? null,
      input.email ?? null,
      input.phone ?? null,
      input.avatarUrl ?? null,
      input.isActive ?? null
    ]
  );
  return getUserById(result.rows[0].id);
}

export async function updateUser(id: string, input: Partial<UserInput>) {
  await pool.query(
    `
      update users
      set
        organization_id = coalesce($2, organization_id),
        display_name = coalesce($3, display_name),
        username = coalesce($4, username),
        password_hash = coalesce($5, password_hash),
        wechat_openid = coalesce($6, wechat_openid),
        email = coalesce($7, email),
        phone = coalesce($8, phone),
        avatar_url = coalesce($9, avatar_url),
        is_active = coalesce($10, is_active),
        updated_at = now()
      where id = $1
    `,
    [
      id,
      input.organizationId ?? null,
      input.displayName ?? null,
      input.username ?? null,
      input.passwordHash ?? null,
      input.wechatOpenid ?? null,
      input.email ?? null,
      input.phone ?? null,
      input.avatarUrl ?? null,
      input.isActive ?? null
    ]
  );
  return getUserById(id);
}

export async function assignUserRoles(id: string, roleCodes: string[]) {
  await withTransaction(async (client) => {
    await ensureExists(client, "users", id, "User");
    await client.query("delete from user_roles where user_id = $1", [id]);
    for (const code of roleCodes) {
      const role = await client.query("select id from roles where code = $1", [code]);
      if (role.rowCount === 0) throw new HttpError(404, `Role ${code} not found`);
      await client.query("insert into user_roles (user_id, role_id) values ($1, $2)", [id, role.rows[0].id]);
    }
  });
  return getUserById(id);
}

export async function listCustomers(q?: string) {
  const result = await pool.query(
    `
      select * from customers
      ${q ? "where customer_no ilike $1 or name ilike $1 or contact_name ilike $1" : ""}
      order by created_at desc
      limit 300
    `,
    q ? [`%${q}%`] : []
  );
  return result.rows.map(mapCustomer);
}

export async function getCustomerById(id: string) {
  const result = await pool.query("select * from customers where id = $1", [id]);
  if (result.rowCount === 0) throw new HttpError(404, "Customer not found");
  return mapCustomer(result.rows[0]);
}

export async function createCustomer(input: CustomerInput) {
  const result = await pool.query(
    `
      insert into customers (customer_no, name, contact_name, phone, email, address, notes)
      values ($1, $2, $3, $4, $5, $6, $7)
      returning id
    `,
    [input.customerNo ?? null, input.name, input.contactName ?? null, input.phone ?? null, input.email ?? null, input.address ?? null, input.notes ?? null]
  );
  return getCustomerById(result.rows[0].id);
}

export async function updateCustomer(id: string, input: Partial<CustomerInput>) {
  await pool.query(
    `
      update customers
      set customer_no = coalesce($2, customer_no), name = coalesce($3, name),
        contact_name = coalesce($4, contact_name), phone = coalesce($5, phone),
        email = coalesce($6, email), address = coalesce($7, address),
        notes = coalesce($8, notes), updated_at = now()
      where id = $1
    `,
    [id, input.customerNo ?? null, input.name ?? null, input.contactName ?? null, input.phone ?? null, input.email ?? null, input.address ?? null, input.notes ?? null]
  );
  return getCustomerById(id);
}

export async function listCustomerUsers(customerId: string) {
  await ensureExists(pool, "customers", customerId, "Customer");
  const result = await pool.query(
    `
      select u.*, cu.can_confirm, coalesce(array_agg(r.code) filter (where r.code is not null), '{}') as roles
      from customer_users cu
      join users u on u.id = cu.user_id
      left join user_roles ur on ur.user_id = u.id
      left join roles r on r.id = ur.role_id
      where cu.customer_id = $1
      group by u.id, cu.can_confirm
      order by u.display_name
    `,
    [customerId]
  );
  return result.rows.map((row) => ({ ...mapUser(row), canConfirm: row.can_confirm }));
}

export async function bindCustomerUser(customerId: string, userId: string, canConfirm = true) {
  await withTransaction(async (client) => {
    await ensureExists(client, "customers", customerId, "Customer");
    await ensureExists(client, "users", userId, "User");
    await client.query(
      "insert into customer_users (customer_id, user_id, can_confirm) values ($1, $2, $3) on conflict (customer_id, user_id) do update set can_confirm = excluded.can_confirm",
      [customerId, userId, canConfirm]
    );
  });
  return listCustomerUsers(customerId);
}

export async function listSuppliers(filters: { q?: string; supplierType?: string }) {
  const values: unknown[] = [];
  const where: string[] = [];
  if (filters.q) {
    values.push(`%${filters.q}%`);
    where.push(`(supplier_no ilike $${values.length} or name ilike $${values.length} or contact_name ilike $${values.length})`);
  }
  if (filters.supplierType) {
    values.push(filters.supplierType);
    where.push(`supplier_type = $${values.length}`);
  }
  const result = await pool.query(
    `
      select * from suppliers
      ${where.length > 0 ? `where ${where.join(" and ")}` : ""}
      order by created_at desc
      limit 300
    `,
    values
  );
  return result.rows.map(mapSupplier);
}

export async function getSupplierById(id: string) {
  const result = await pool.query("select * from suppliers where id = $1", [id]);
  if (result.rowCount === 0) throw new HttpError(404, "Supplier not found");
  return mapSupplier(result.rows[0]);
}

export async function createSupplier(input: SupplierInput) {
  const result = await pool.query(
    `
      insert into suppliers (supplier_no, name, supplier_type, contact_name, phone, email, address, notes)
      values ($1, $2, coalesce($3, 'GENERAL'), $4, $5, $6, $7, $8)
      returning id
    `,
    [input.supplierNo ?? null, input.name, input.supplierType ?? null, input.contactName ?? null, input.phone ?? null, input.email ?? null, input.address ?? null, input.notes ?? null]
  );
  return getSupplierById(result.rows[0].id);
}

export async function updateSupplier(id: string, input: Partial<SupplierInput>) {
  await pool.query(
    `
      update suppliers
      set supplier_no = coalesce($2, supplier_no), name = coalesce($3, name),
        supplier_type = coalesce($4, supplier_type), contact_name = coalesce($5, contact_name),
        phone = coalesce($6, phone), email = coalesce($7, email),
        address = coalesce($8, address), notes = coalesce($9, notes), updated_at = now()
      where id = $1
    `,
    [id, input.supplierNo ?? null, input.name ?? null, input.supplierType ?? null, input.contactName ?? null, input.phone ?? null, input.email ?? null, input.address ?? null, input.notes ?? null]
  );
  return getSupplierById(id);
}

export async function listSupplierUsers(supplierId: string) {
  await ensureExists(pool, "suppliers", supplierId, "Supplier");
  const result = await pool.query(
    `
      select u.*, su.can_update_progress, coalesce(array_agg(r.code) filter (where r.code is not null), '{}') as roles
      from supplier_users su
      join users u on u.id = su.user_id
      left join user_roles ur on ur.user_id = u.id
      left join roles r on r.id = ur.role_id
      where su.supplier_id = $1
      group by u.id, su.can_update_progress
      order by u.display_name
    `,
    [supplierId]
  );
  return result.rows.map((row) => ({ ...mapUser(row), canUpdateProgress: row.can_update_progress }));
}

export async function bindSupplierUser(supplierId: string, userId: string, canUpdateProgress = true) {
  await withTransaction(async (client) => {
    await ensureExists(client, "suppliers", supplierId, "Supplier");
    await ensureExists(client, "users", userId, "User");
    await client.query(
      "insert into supplier_users (supplier_id, user_id, can_update_progress) values ($1, $2, $3) on conflict (supplier_id, user_id) do update set can_update_progress = excluded.can_update_progress",
      [supplierId, userId, canUpdateProgress]
    );
  });
  return listSupplierUsers(supplierId);
}
