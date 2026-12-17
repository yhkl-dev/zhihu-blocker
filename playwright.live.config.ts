import { defineConfig } from "@playwright/test"

export default defineConfig({
  testDir: "./e2e",
  testMatch: ["live.spec.ts"],
  timeout: 90_000,
  fullyParallel: false,
  workers: 1,
  reporter: "list",
  use: {
    trace: "off",
    video: "off",
    screenshot: "off"
  }
})
