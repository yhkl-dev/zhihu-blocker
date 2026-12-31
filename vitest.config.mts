import path from "node:path"
import { defineConfig } from "vitest/config"

export default defineConfig({
  resolve: {
    alias: {
      "~src": path.resolve(import.meta.dirname, "src")
    }
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    setupFiles: ["./src/__tests__/setup.ts"],
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts", "src/**/*.tsx"],
      exclude: ["src/__tests__/**", "src/background/index.ts"],
      thresholds: {
        lines: 70,
        functions: 63,
        branches: 63,
        statements: 68
      }
    }
  }
})
