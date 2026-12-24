import { describe, expect, it } from "vitest"

import { sigKey } from "../sig-key"
import {
  addWhitelist,
  loadWhitelist,
  loadWhitelistEntries,
  removeWhitelistByKey,
  saveWhitelistKeys,
  WHITELIST_META_KEY
} from "../whitelist"

describe("whitelist entries 与本地预览", () => {
  it("add 带预览:sync 只存 key,local 存截断预览", async () => {
    const long = `  第一行\n${"甲".repeat(80)}  `
    await addWhitelist("raw-1", long)
    expect(await loadWhitelist()).toEqual([sigKey("raw-1")])
    expect(await chrome.storage.sync.get("zbWhitelist")).toEqual({
      zbWhitelist: [sigKey("raw-1")]
    })
    const entries = await loadWhitelistEntries()
    expect(entries).toHaveLength(1)
    expect(entries[0].key).toBe(sigKey("raw-1"))
    expect(entries[0].preview).toBe(`第一行 ${"甲".repeat(56)}`)
    expect(entries[0].ts).toBeGreaterThan(0)
  })

  it("无预览条目:preview 为空,不写 meta", async () => {
    await addWhitelist("raw-2")
    const entries = await loadWhitelistEntries()
    expect(entries).toEqual([{ key: sigKey("raw-2"), preview: "", ts: 0 }])
    const local = await chrome.storage.local.get(WHITELIST_META_KEY)
    expect(local[WHITELIST_META_KEY]).toBeUndefined()
  })

  it("按 key 移除并清理预览 meta;非法 key 不动数据", async () => {
    await addWhitelist("raw-1", "预览一")
    await addWhitelist("raw-2", "预览二")
    const key = sigKey("raw-1")
    expect(await removeWhitelistByKey(key)).toEqual([sigKey("raw-2")])
    expect(await loadWhitelistEntries()).toEqual([
      { key: sigKey("raw-2"), preview: "预览二", ts: expect.any(Number) }
    ])
    expect(await removeWhitelistByKey("raw-not-key")).toEqual([sigKey("raw-2")])
  })

  it("saveWhitelistKeys 清理已不在白名单的孤儿预览", async () => {
    await addWhitelist("raw-1", "预览一")
    await addWhitelist("raw-2", "预览二")
    await saveWhitelistKeys([sigKey("raw-2")])
    const local = await chrome.storage.local.get(WHITELIST_META_KEY)
    expect(local[WHITELIST_META_KEY]).toEqual({
      [sigKey("raw-2")]: { p: "预览二", ts: expect.any(Number) }
    })
    expect(await loadWhitelistEntries()).toEqual([
      { key: sigKey("raw-2"), preview: "预览二", ts: expect.any(Number) }
    ])
  })

  it("脏 meta 读回时过滤", async () => {
    await chrome.storage.sync.set({ zbWhitelist: [sigKey("raw-1")] })
    await chrome.storage.local.set({
      [WHITELIST_META_KEY]: {
        [sigKey("raw-1")]: { p: "正常预览", ts: 1 },
        badKey: { p: "x", ts: 1 },
        [sigKey("raw-2")]: { p: 42, ts: 1 },
        [sigKey("raw-3")]: { p: "x", ts: "now" }
      }
    })
    expect(await loadWhitelistEntries()).toEqual([
      { key: sigKey("raw-1"), preview: "正常预览", ts: 1 }
    ])
  })

  it("重复 add 更新已有预览", async () => {
    await addWhitelist("raw-1", "旧预览")
    await addWhitelist("raw-1", "新预览")
    expect(await loadWhitelist()).toEqual([sigKey("raw-1")])
    const entries = await loadWhitelistEntries()
    expect(entries[0].preview).toBe("新预览")
  })
})
