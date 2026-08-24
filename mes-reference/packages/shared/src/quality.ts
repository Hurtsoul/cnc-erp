export const inspectionTypes = [
  "MATERIAL_INBOUND",
  "FIRST_ARTICLE",
  "PROCESS",
  "OUTSOURCING_RETURN",
  "FINAL",
  "OUTBOUND",
  "CUSTOMER_COMPLAINT",
  "RETURN_REWORK"
] as const;

export type InspectionType = (typeof inspectionTypes)[number];

export const dispositionTypes = [
  "ACCEPT",
  "CONCESSION_ACCEPT",
  "REWORK",
  "SCRAP",
  "RETURN_TO_SUPPLIER"
] as const;

export type DispositionType = (typeof dispositionTypes)[number];

