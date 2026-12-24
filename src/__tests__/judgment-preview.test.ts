import { describe, expect, it } from "vitest"

import { judgmentPreview } from "../judgments"

describe("judgmentPreview", () => {
  it("旧判定无 preview 时返回 undefined,不用 reason 冒充正文预览", () => {
    expect(
      judgmentPreview({
        sig: "s",
        isAd: true,
        confidence: 0.5,
        reason: "旧理由",
        model: "deepseek-flash",
        ts: 1
      })
    ).toBeUndefined()
  })
})
