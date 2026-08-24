import type { Express } from "express";
import { checkDatabase } from "../db";

export function registerHealthRoutes(app: Express) {
  app.get("/api/health", async (_request, response) => {
    try {
      const database = await checkDatabase();
      response.json({ ok: true, database });
    } catch (error) {
      response.status(503).json({
        ok: false,
        message: error instanceof Error ? error.message : "Database unavailable"
      });
    }
  });
}

