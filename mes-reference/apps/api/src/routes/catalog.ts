import type { Express } from "express";
import {
  defaultProcessNames,
  inventoryTypes,
  notificationChannels,
  notificationEvents,
  roles
} from "@factory-flow/shared";

export function registerCatalogRoutes(app: Express) {
  app.get("/api/catalog/bootstrap", (_request, response) => {
    response.json({
      roles,
      defaultProcessNames,
      inventoryTypes,
      notificationChannels,
      notificationEvents
    });
  });
}

