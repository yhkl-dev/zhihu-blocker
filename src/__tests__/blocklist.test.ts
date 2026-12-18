import { describe, expect, it } from "vitest"

import {
  addBlocked,
  clearBlocklist,
  loadBlocklist,
  removeBlocked,
  toIdSet,
  toSigKeySet
} from "../blocklist"
import { sigKey } from "../sig-key"

describe("blocklist", () => {
  it("add 后 load 可见", async () => {
    const list = await addBlocked({ id: "a1", name: "作者A", sig: "sig1" })
    expect(list).toHaveLength(1)
    const loaded = await loadBlocklist()
    expect(loaded[0].name).toBe("作者A")
    expect(loaded[0].sigKey).toBe(sigKey("sig1"))
  })

  it("同 id 去重", async () => {
    await addBlocked({ id: "a1", name: "作者A", sig: "sig1" })
    const list = await addBlocked({ id: "a1", name: "作者A", sig: "sig2" })
    expect(list).toHaveLength(1)
  })

  it("同 sig 去重(同内容不同作者)", async () => {
    await addBlocked({ id: "a1", name: "作者A", sig: "sig1" })
    const list = await addBlocked({ id: "a2", name: "作者B", sig: "sig1" })
    expect(list).toHaveLength(1)
  })

  it("空 sig 不写入 sigKey", async () => {
    await addBlocked({ id: "a1", name: "作者A", sig: "" })
    const list = await loadBlocklist()
    expect(list[0].sigKey).toBeUndefined()
  })

  it("remove 删除指定", async () => {
    await addBlocked({ id: "a1", name: "作者A", sig: "sig1" })
    await addBlocked({ id: "a2", name: "作者B", sig: "sig2" })
    const list = await removeBlocked("a1")
    expect(list.map((a) => a.id)).toEqual(["a2"])
  })

  it("clear 清空且留下权威空索引", async () => {
    await addBlocked({ id: "a1", name: "作者A", sig: "sig1" })
    await clearBlocklist()
    expect(await loadBlocklist()).toEqual([])
    const idx = await chrome.storage.sync.get("zbBlockedIndex")
    expect(idx.zbBlockedIndex).toEqual([])
  })

  it("toIdSet/toSigKeySet 过滤空 sig", async () => {
    await addBlocked({ id: "a1", name: "作者A", sig: "sig1" })
    await addBlocked({ id: "a2", name: "作者B", sig: "" })
    const list = await loadBlocklist()
    expect(toIdSet(list)).toEqual(new Set(["a1", "a2"]))
    expect(toSigKeySet(list)).toEqual(new Set([sigKey("sig1")]))
  })

  it("脏数据读回时过滤", async () => {
    await chrome.storage.local.set({
      blockedAuthors: [
        { id: "a1", name: "ok" },
        { id: "", name: "" },
        null,
        "junk",
        { name: "no-id" },
        { id: "a2", name: 42 }
      ]
    })
    const list = await loadBlocklist()
    expect(list.map((a) => a.id)).toEqual(["a1"])
  })

  it("旧版 local/sync 数据只读兜底,读路径不写不删", async () => {
    await chrome.storage.local.set({
      blockedAuthors: [{ id: "local1", name: "n", sig: "raw-sig" }]
    })
    await chrome.storage.sync.set({
      blockedAuthors: [{ id: "sync1", name: "n" }]
    })
    const list = await loadBlocklist()
    expect(list.map((a) => a.id)).toEqual(["local1", "sync1"])
    expect(list[0].sigKey).toBe(sigKey("raw-sig"))
    expect(
      (await chrome.storage.sync.get("blockedAuthors")).blockedAuthors
    ).toBeDefined()
    expect(
      (await chrome.storage.sync.get("zbBlockedIndex")).zbBlockedIndex
    ).toBeUndefined()
  })

  it("上限 500,新进旧出", async () => {
    for (let i = 0; i < 505; i++) {
      await addBlocked({ id: `a${i}`, name: `n${i}` })
    }
    const list = await loadBlocklist()
    expect(list).toHaveLength(500)
    expect(list[0].id).toBe("a5")
    expect(list[499].id).toBe("a504")
  })

  it("分页单项不超 sync 8KB 上限", async () => {
    for (let i = 0; i < 120; i++) {
      await addBlocked({
        id: `author-${i}-${"x".repeat(24)}`,
        name: "甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳",
        sig: `sig-${i}`
      })
    }
    const all = await chrome.storage.sync.get(null)
    const keys = Object.keys(all).filter((k) => k.startsWith("zbBlocked"))
    expect(keys.length).toBeGreaterThan(1)
    for (const k of keys) {
      const bytes = new TextEncoder().encode(k + JSON.stringify(all[k])).length
      expect(bytes).toBeLessThanOrEqual(8192)
    }
    const list = await loadBlocklist()
    expect(list.some((a) => a.id.includes("author-119"))).toBe(true)
  })
})
