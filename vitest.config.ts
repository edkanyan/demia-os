import { defineConfig } from "vitest/config";
import path from "node:path";
process.env.TEST_DATABASE_URL ??= "postgresql://demia:demia@localhost:5432/demia_os_test";
export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  test: { environment: "node", fileParallelism: false, testTimeout: 60000, hookTimeout: 120000, setupFiles: ["tests/setup.ts"], globalSetup: ["tests/global-setup.ts"] },
});
