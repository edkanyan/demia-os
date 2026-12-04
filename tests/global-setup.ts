import { execSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";

// Integration tests rebuild an isolated *_test database from empty and apply every migration
// (release criterion "migration from empty database", PRD p.38). Refuses any non-test database.
export default async function setup() {
  const url = process.env.TEST_DATABASE_URL ?? "postgresql://demia:demia@localhost:5432/demia_os_test";
  const dbName = new URL(url).pathname.slice(1);
  if (!dbName.endsWith("_test")) throw new Error(`Refusing to wipe non-test database "${dbName}"`);
  const db = new PrismaClient({ datasources: { db: { url } } });
  await db.$executeRawUnsafe("DROP SCHEMA IF EXISTS public CASCADE");
  await db.$executeRawUnsafe("CREATE SCHEMA public");
  await db.$disconnect();
  execSync("npx prisma migrate deploy", { env: { ...process.env, DATABASE_URL: url }, stdio: "pipe" });
}
