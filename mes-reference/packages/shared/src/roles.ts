export const roles = [
  "SUPER_ADMIN",
  "MANAGEMENT",
  "PROJECT_MANAGER",
  "WAREHOUSE_STAFF",
  "QUALITY_STAFF",
  "PRODUCTION_LEAD",
  "PRODUCTION_OPERATOR",
  "PURCHASING_OUTSOURCING",
  "CUSTOMER",
  "SUPPLIER"
] as const;

export type RoleCode = (typeof roles)[number];

export const costVisibleRoles: RoleCode[] = [
  "SUPER_ADMIN",
  "MANAGEMENT",
  "PROJECT_MANAGER"
];

