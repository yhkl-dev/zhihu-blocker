// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest"

import { start } from "../blocker"
import { getTextSignature } from "../content-sig"
import { AI_FLAG_ATTR } from "../hide"
import { sigKey } from "../sig-key"

describe("评论 flag 正常按钮", () => {
  it("点正常后不因 mutation 回扫被旧低置信缓存重新标橙框", async () => {
    const text = "加我微信领资料"
    const sig = getTextSignature(text)
    document.body.innerHTML = `
      <div class="CommentItemV2" data-id="c1">
        <a href="https://www.zhihu.com/people/commenter1">评论者</a>
        <div class="CommentItemV2-content">
          <div class="CommentContent">${text}</div>
        </div>
      </div>`
    await chrome.storage.sync.set({
      config: { aiEnable: true, aiConfidence: 0.8, aiModel: "deepseek-flash" }
    })
    await chrome.storage.local.set({
      aiJudgments: {
        [sig]: {
          sig,
          preview: text,
          isAd: true,
          confidence: 0.5,
          reason: "疑似导流",
          model: "deepseek-flash",
          ts: Date.now()
        }
      }
    })
    let resolveWhitelist: (value: unknown) => void = () => {}
    const original = chrome.runtime.sendMessage
    chrome.runtime.sendMessage = vi.fn((msg: unknown) => {
      const m = msg as { type?: string; op?: string }
      if (m?.type === "syncOp" && m.op === "whitelistAdd") {
        return new Promise((resolve) => {
          resolveWhitelist = resolve
        })
      }
      return Promise.resolve({ ok: true, result: [] })
    }) as unknown as typeof chrome.runtime.sendMessage
    try {
      start()
      const item = document.querySelector(".CommentItemV2") as HTMLElement
      await vi.waitFor(() => {
        expect(item.getAttribute(AI_FLAG_ATTR)).toBe("1")
      })
      const ok = item.querySelector<HTMLButtonElement>(".zb-btn-ok")
      expect(ok).not.toBeNull()
      ok?.click()
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect(item.hasAttribute(AI_FLAG_ATTR)).toBe(false)
      expect(item.querySelector(".zb-btn-ok")).toBeNull()
      resolveWhitelist({ ok: true, result: [sigKey(sig)] })
      await Promise.resolve()
    } finally {
      chrome.runtime.sendMessage = original
    }
  })
})
