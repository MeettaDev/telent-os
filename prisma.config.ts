import { existsSync } from "node:fs";
import { defineConfig } from "prisma/config";

// Prisma 7 loads no env file; postinstall runs without one, and generate needs no URL.
if (existsSync(".env.local")) process.loadEnvFile(".env.local");

export default defineConfig({
  schema: "prisma/schema.prisma",
  datasource: { url: process.env.DATABASE_URL ?? "" },
});
