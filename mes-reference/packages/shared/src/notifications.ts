export const notificationChannels = [
  "IN_APP",
  "WECHAT_SUBSCRIBE",
  "EMAIL",
  "WECOM",
  "DINGTALK"
] as const;

export type NotificationChannel = (typeof notificationChannels)[number];

export const notificationEvents = [
  "ORDER_CREATED",
  "MATERIAL_REQUIREMENT_CREATED",
  "MATERIAL_INBOUND",
  "PROCESS_STARTED",
  "PROCESS_COMPLETED",
  "PROCESS_DELAYED",
  "OUTSOURCING_SENT",
  "OUTSOURCING_DUE_SOON",
  "OUTSOURCING_RETURNED",
  "QUALITY_FAILED",
  "REWORK_CREATED",
  "SCRAP_CREATED",
  "CONCESSION_ACCEPTED",
  "FINISHED_GOODS_INBOUND",
  "SHIPMENT_SENT",
  "CUSTOMER_COMPLAINT",
  "CUSTOMER_RETURN"
] as const;

export type NotificationEvent = (typeof notificationEvents)[number];

