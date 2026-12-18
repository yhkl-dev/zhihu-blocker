import { describe, expect, it, vi } from "vitest"

import { addBlocked, loadBlocklist } from "../blocklist"
import { loadSamples, resetSamplesCacheForTests, saveSamples } from "../samples"
import { isSigKey, sigKey } from "../sig-key"
import { loadPatterns, savePatterns } from "../storage"
import { migrateLegacyData } from "../sync-migration"
import { loadWhitelist } from "../whitelist"

describe("sig-key", () => {
  it("稳定、非空、版本前缀,空串返回空", () => {
    expect(sigKey("同一段正文")).toBe(sigKey("同一段正文"))
    expect(sigKey("一段正文")).not.toBe(sigKey("另一段正文"))
    expect(sigKey("")).toBe("")
    expect(isSigKey(sigKey("正文"))).toBe(true)
    expect(isSigKey("")).toBe(false)
    expect(isSigKey("raw signature with spaces")).toBe(false)
  })
})

describe("samples 同步分块", () => {
  const list = [
    { id: "a", text: "软广样本正文", label: "ad" as const, ts: 2 },
    { id: "b", text: "正常样本正文", label: "notad" as const, ts: 1 }
  ]

  it("先到清单后到分块时,先回退缓存,分块到齐后读到新数据", async () => {
    await saveSamples(list)
    expect(await loadSamples()).toEqual(list)

    const metaRes = await chrome.storage.sync.get("zbSamplesMeta")
    const meta = metaRes.zbSamplesMeta as {
      gen: string
      chunks: number
      len: number
      sum: string
      enc: "d" | "r"
      device: string
      v: number
    }
    const chunkKeys = Array.from(
      { length: meta.chunks },
      (_, i) => `zbSamples:${meta.gen}:${i}`
    )
    const chunkRes = await chrome.storage.sync.get(chunkKeys)
    const gen2 = `${Date.now().toString(36)}-remote`
    const newKeys = chunkKeys.map((_, i) => `zbSamples:${gen2}:${i}`)
    const items: Record<string, unknown> = {}
    chunkKeys.forEach((k, i) => {
      items[newKeys[i]] = chunkRes[k]
    })
    // 只写新清单,分块尚未同步到本机
    await chrome.storage.sync.set({
      zbSamplesMeta: { ...meta, gen: gen2 }
    })
    resetSamplesCacheForTests()
    const cached = await loadSamples()
    expect(cached).toEqual([])

    // 先放缓存再模拟:重新读旧数据建立缓存
    await chrome.storage.sync.set({ zbSamplesMeta: meta })
    resetSamplesCacheForTests()
    expect(await loadSamples()).toEqual(list)
    await chrome.storage.sync.set({
      zbSamplesMeta: { ...meta, gen: gen2 }
    })
    expect(await loadSamples()).toEqual(list)

    // 分块到齐
    await chrome.storage.sync.set(items)
    resetSamplesCacheForTests()
    expect(await loadSamples()).toEqual(list)
  })

  it("分块被篡改校验失败时不崩,回退旧缓存", async () => {
    await saveSamples(list)
    const metaRes = await chrome.storage.sync.get("zbSamplesMeta")
    const meta = metaRes.zbSamplesMeta as { gen: string }
    resetSamplesCacheForTests()
    expect(await loadSamples()).toEqual(list)
    await chrome.storage.sync.set({
      [`zbSamples:${meta.gen}:0`]: "AAAA"
    })
    expect(await loadSamples()).toEqual(list)
  })
})

describe("旧数据迁移", () => {
  it("合并旧 local/sync 数据到新 key 并清理旧 key", async () => {
    await chrome.storage.local.set({
      blockedAuthors: [{ id: "local1", name: "本地作者", sig: "本地签名" }],
      aiWhitelist: ["本地白名单原文"],
      aiPatterns: ["本地词"],
      aiSamples: [{ id: "sLocal", text: "甲".repeat(900), label: "ad", ts: 10 }]
    })
    await chrome.storage.sync.set({
      blockedAuthors: [{ id: "oldSync", name: "旧同步作者" }],
      zbPatterns: ["远端词"],
      zbWhitelist: [sigKey("远端白名单")]
    })

    await migrateLegacyData()

    const blocked = await loadBlocklist()
    expect(blocked.map((a) => a.id)).toEqual(["local1", "oldSync"])
    expect(blocked[0].sigKey).toBe(sigKey("本地签名"))
    expect((await loadWhitelist()).sort()).toEqual(
      [sigKey("本地白名单原文"), sigKey("远端白名单")].sort()
    )
    expect(await loadPatterns()).toEqual(["远端词", "本地词"])
    const samples = await loadSamples()
    expect(samples).toHaveLength(1)
    expect(samples[0].text).toHaveLength(600)

    const local = await chrome.storage.local.get([
      "blockedAuthors",
      "aiWhitelist",
      "aiPatterns",
      "aiSamples",
      "zbSyncMigrated"
    ])
    expect(local.blockedAuthors).toBeUndefined()
    expect(local.aiWhitelist).toBeUndefined()
    expect(local.aiPatterns).toBeUndefined()
    expect(local.aiSamples).toBeUndefined()
    expect(local.zbSyncMigrated).toBe("1")
    const sync = await chrome.storage.sync.get("blockedAuthors")
    expect(sync.blockedAuthors).toBeUndefined()
  })

  it("无旧数据时只打迁移标记,不写 sync", async () => {
    await migrateLegacyData()
    const all = await chrome.storage.sync.get(null)
    expect(Object.keys(all)).toEqual([])
    const local = await chrome.storage.local.get("zbSyncMigrated")
    expect(local.zbSyncMigrated).toBe("1")
  })

  it("写失败时保留旧 local 数据且不打标记,下次可重试", async () => {
    await chrome.storage.local.set({
      blockedAuthors: [{ id: "a1", name: "作者", sig: "sig" }]
    })
    const spy = vi
      .spyOn(chrome.storage.sync, "set")
      .mockRejectedValueOnce(new Error("QUOTA_BYTES"))
    await expect(migrateLegacyData()).rejects.toThrow("QUOTA_BYTES")
    spy.mockRestore()
    const local = await chrome.storage.local.get([
      "blockedAuthors",
      "zbSyncMigrated"
    ])
    expect(local.blockedAuthors).toBeDefined()
    expect(local.zbSyncMigrated).toBeUndefined()

    await migrateLegacyData()
    expect((await loadBlocklist()).map((a) => a.id)).toEqual(["a1"])
    expect(
      (await chrome.storage.local.get("blockedAuthors")).blockedAuthors
    ).toBeUndefined()
  })
})

describe("单项配额", () => {
  it("关键词与黑名单写入的 sync 项都不超 8KB", async () => {
    await savePatterns(["加微信"])
    await addBlocked({ id: "a1", name: "作者", sig: "sig" })
    const all = await chrome.storage.sync.get(null)
    for (const [k, v] of Object.entries(all)) {
      const bytes = new TextEncoder().encode(k + JSON.stringify(v)).length
      expect(bytes).toBeLessThanOrEqual(8192)
    }
  })
})
