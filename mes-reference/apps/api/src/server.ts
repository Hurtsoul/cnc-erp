import cors from "cors";
import express from "express";
import { config } from "./config";
import { registerHealthRoutes } from "./routes/health";
import { registerCatalogRoutes } from "./routes/catalog";
import { registerOrderRoutes } from "./routes/orders";
import { registerMasterDataRoutes } from "./routes/master-data";
import { registerProjectRoutes } from "./routes/projects";
import { registerProductionRoutes } from "./routes/production";
import { registerProcurementRoutes } from "./routes/procurement";
import { registerWarehouseRoutes } from "./routes/warehouse";
import { registerQualityRoutes } from "./routes/quality";
import { registerOutsourcingRoutes } from "./routes/outsourcing";
import { registerShipmentRoutes } from "./routes/shipments";
import { registerCostRoutes } from "./routes/costs";
import { registerQrLabelRoutes } from "./routes/qr-labels";
import { registerNotificationRoutes } from "./routes/notifications";
import { registerImportRoutes } from "./routes/imports";
import { registerReportRoutes } from "./routes/reports";
import { registerApprovalRoutes } from "./routes/approvals";
import { registerFileRoutes } from "./routes/files";
import { registerExternalSyncRoutes } from "./routes/external-sync";
import { registerErrorHandler } from "./http";

const app = express();

app.use(cors());
app.use(express.json({ limit: "20mb" }));

app.get("/", (_request, response) => {
  response.json({
    ok: true,
    service: "Factory Flow API",
    message: "API service is running. Open the admin web preview at http://127.0.0.1:5174.",
    links: {
      health: "/api/health",
      projects: "/api/projects",
      externalSync: "/api/external-sync-runs",
      adminWeb: "http://127.0.0.1:5174"
    }
  });
});

registerHealthRoutes(app);
registerCatalogRoutes(app);
registerOrderRoutes(app);
registerMasterDataRoutes(app);
registerProjectRoutes(app);
registerProductionRoutes(app);
registerProcurementRoutes(app);
registerWarehouseRoutes(app);
registerQualityRoutes(app);
registerOutsourcingRoutes(app);
registerShipmentRoutes(app);
registerCostRoutes(app);
registerQrLabelRoutes(app);
registerNotificationRoutes(app);
registerImportRoutes(app);
registerReportRoutes(app);
registerApprovalRoutes(app);
registerFileRoutes(app);
registerExternalSyncRoutes(app);
registerErrorHandler(app);

app.listen(config.port, () => {
  console.log(`Factory Flow API listening on http://127.0.0.1:${config.port}`);
});
