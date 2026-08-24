export const defaultProcessNames = [
  "开料",
  "CNC",
  "车床",
  "铣床",
  "磨床",
  "钳工",
  "焊接",
  "热处理",
  "表面处理",
  "组装",
  "包装",
  "外发",
  "检验"
] as const;

export const processStatuses = [
  "PENDING",
  "IN_PROGRESS",
  "PAUSED",
  "COMPLETED",
  "EXCEPTION"
] as const;

export type ProcessStatus = (typeof processStatuses)[number];

export const orderStatuses = [
  "DRAFT",
  "ACTIVE",
  "ON_HOLD",
  "COMPLETED",
  "CLOSED",
  "CANCELLED"
] as const;

export type OrderStatus = (typeof orderStatuses)[number];

