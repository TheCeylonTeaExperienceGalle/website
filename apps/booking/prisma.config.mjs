import { createRequire } from "node:module";
import { defineConfig, env } from "prisma/config";

// Optional locally; Docker/runtime usually injects env vars directly.
try {
  const require = createRequire(import.meta.url);
  const { config } = require("dotenv");
  config({ path: ".env" });
  config({ path: ".env.local" });
} catch {
  // dotenv not installed in some production images
}

// Migrations and seed use the direct connection. Runtime keeps DATABASE_URL.
const datasourceUrl = process.env.DIRECT_URL
  ? process.env.DIRECT_URL
  : env("DATABASE_URL");

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "node prisma/seed.js",
  },
  datasource: {
    url: datasourceUrl,
  },
});
