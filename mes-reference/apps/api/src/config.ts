import "dotenv/config";

export const config = {
  port: Number(process.env.PORT ?? 3000),
  databaseUrl: process.env.DATABASE_URL ?? "postgres://factory_flow:factory_flow@127.0.0.1:5432/factory_flow",
  fileStorageRoot: process.env.FILE_STORAGE_ROOT ?? "./storage",
  jwtSecret: process.env.JWT_SECRET ?? "local-dev-only"
};

