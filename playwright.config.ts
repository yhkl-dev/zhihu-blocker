import { defineConfig } from "@playwright/test"

export default defineConfig({
  testDir: "./e2e",
  testIgnore: ["**/live.spec.ts"],
  timeout: 30_000,
  fullyParallel: false,
  workers: 1,
  reporter: "list",
  use: {
    trace: "retain-on-failure"
  }
})
