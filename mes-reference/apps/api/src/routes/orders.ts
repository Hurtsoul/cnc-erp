import type { Express } from "express";

const demoOrders = [
  {
    id: "demo-order-001",
    orderNo: "ORD-2026-0001",
    customerName: "示例客户",
    status: "ACTIVE",
    dueDate: "2026-08-20",
    ownerName: "项目经理",
    partsCount: 2,
    currentStep: "CNC"
  }
];

export function registerOrderRoutes(app: Express) {
  app.get("/api/orders", (_request, response) => {
    response.json({ items: demoOrders });
  });

  app.get("/api/orders/:id", (request, response) => {
    const order = demoOrders.find((item) => item.id === request.params.id);
    if (!order) {
      response.status(404).json({ message: "Order not found" });
      return;
    }
    response.json(order);
  });
}

