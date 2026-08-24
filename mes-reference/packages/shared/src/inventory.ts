export const inventoryTypes = [
  "RAW_MATERIAL",
  "WIP",
  "FINISHED_GOODS",
  "OUTSOURCING_IN_TRANSIT",
  "CONSUMABLE",
  "DEFECTIVE_PENDING"
] as const;

export type InventoryType = (typeof inventoryTypes)[number];

export const inventoryMovementTypes = [
  "INBOUND",
  "OUTBOUND",
  "ISSUE_TO_PRODUCTION",
  "RETURN",
  "TRANSFER",
  "ADJUSTMENT"
] as const;

export type InventoryMovementType = (typeof inventoryMovementTypes)[number];

