import { describe, expect, it } from "vitest"

import { sigKey } from "../sig-key"
import { isSyncOpMessage, runSyncOp } from "../sync-ops"
import { loadWhitelistEntries } from "../whitelist"

describe("sync-ops whitelist 新消息", () => {
  it("whitelistAdd 接受可选 preview,拒绝超长/非字符串 preview", () => {
    expect(
      isSyncOpMessage({
        type: "syncOp",
        op: "whitelistAdd",
        sig: "raw",
        preview: "预览"
      })
    ).toBe(true)
    expect(
      isSyncOpMessage({ type: "syncOp", op: "whitelistAdd", sig: "raw" })
    ).toBe(true)
    expect(
      isSyncOpMessage({
        type: "syncOp",
        op: "whitelistAdd",
        sig: "raw",
        preview: 42
      })
    ).toBe(false)
    expect(
      isSyncOpMessage({
        type: "syncOp",
        op: "whitelistAdd",
        sig: "raw",
        preview: "x".repeat(501)
      })
    ).toBe(false)
  })

  it("whitelistRemoveKey 只接受合法 sigKey", () => {
    const key = sigKey("raw")
    expect(
      isSyncOpMessage({ type: "syncOp", op: "whitelistRemoveKey", key })
    ).toBe(true)
    expect(
      isSyncOpMessage({
        type: "syncOp",
        op: "whitelistRemoveKey",
        key: "raw-signature"
      })
    ).toBe(false)
  })

  it("runSyncOp 写入预览并按 key 移除", async () => {
    const sig = "一段正文"
    const key = sigKey(sig)
    await runSyncOp({
      type: "syncOp",
      op: "whitelistAdd",
      sig,
      preview: "一段正文"
    })
    expect(await loadWhitelistEntries()).toEqual([
      { key, preview: "一段正文", ts: expect.any(Number) }
    ])
    await runSyncOp({ type: "syncOp", op: "whitelistRemoveKey", key })
    expect(await loadWhitelistEntries()).toEqual([])
  })
})
