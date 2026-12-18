import { describe, expect, it } from "vitest"

import { addSample, loadSamples, removeSample, saveSamples } from "../samples"

describe("samples", () => {
  it("add 后 load 可见", async () => {
    const list = await addSample("内容A", "ad")
    expect(list).toHaveLength(1)
    expect(list[0].label).toBe("ad")
    expect(list[0].text).toBe("内容A")
    expect((await loadSamples())[0].id).toBe(list[0].id)
  })

  it("LRU 上限 50,删最旧", async () => {
    for (let i = 0; i < 55; i++) {
      await addSample(`t${i}`, "ad")
    }
    const loaded = await loadSamples()
    expect(loaded).toHaveLength(50)
    expect(loaded.some((s) => s.text === "t0")).toBe(false)
    expect(loaded.some((s) => s.text === "t54")).toBe(true)
  })

  it("remove 删除指定", async () => {
    const list = await addSample("x", "notad")
    await removeSample(list[0].id)
    expect(await loadSamples()).toHaveLength(0)
  })

  it("label 区分 ad/notad", async () => {
    await addSample("软广", "ad")
    await addSample("正常", "notad")
    const loaded = await loadSamples()
    expect(loaded.find((s) => s.text === "软广")?.label).toBe("ad")
    expect(loaded.find((s) => s.text === "正常")?.label).toBe("notad")
  })

  it("正文超 600 字截断存储", async () => {
    const long = "甲".repeat(1000)
    const list = await addSample(long, "ad")
    expect(list[0].text).toHaveLength(600)
    expect((await loadSamples())[0].text).toHaveLength(600)
  })

  it("超预算时从最旧样本开始裁,分块单项不超 8KB", async () => {
    const base = 0x4e00
    const randCjk = (n: number, seed: number): string => {
      let out = ""
      let x = seed >>> 0
      for (let i = 0; i < n; i++) {
        x = (Math.imul(x, 1664525) + 1013904223) >>> 0
        out += String.fromCharCode(base + (x % 2000))
      }
      return out
    }
    const list = Array.from({ length: 50 }, (_, i) => ({
      id: `s${i}`,
      text: randCjk(600, i + 1),
      label: (i % 2 === 0 ? "ad" : "notad") as "ad" | "notad",
      ts: 1000 + i
    }))
    await saveSamples(list)
    const loaded = await loadSamples()
    expect(loaded.length).toBeGreaterThan(0)
    expect(loaded.length).toBeLessThan(50)
    const all = await chrome.storage.sync.get(null)
    const keys = Object.keys(all).filter((k) => k.startsWith("zbSamples"))
    for (const k of keys) {
      const bytes = new TextEncoder().encode(k + JSON.stringify(all[k])).length
      expect(bytes).toBeLessThanOrEqual(8192)
    }
  })

  it("连续多次写样本时旧代分块被清理,总占用不随次数增长", async () => {
    const base = 0x4e00
    const randCjk = (n: number, seed: number): string => {
      let out = ""
      let x = seed >>> 0
      for (let i = 0; i < n; i++) {
        x = (Math.imul(x, 1664525) + 1013904223) >>> 0
        out += String.fromCharCode(base + (x % 2000))
      }
      return out
    }
    const list = Array.from({ length: 30 }, (_, i) => ({
      id: `s${i}`,
      text: randCjk(600, i + 1),
      label: (i % 2 === 0 ? "ad" : "notad") as "ad" | "notad",
      ts: 1000 + i
    }))
    await saveSamples(list)
    await saveSamples(list)
    await saveSamples(list)
    const all = await chrome.storage.sync.get(null)
    let totalBytes = 0
    for (const [k, v] of Object.entries(all)) {
      if (!k.startsWith("zbSamples")) continue
      totalBytes += new TextEncoder().encode(k + JSON.stringify(v)).length
    }
    expect((await loadSamples()).length).toBeGreaterThan(0)
    expect(totalBytes).toBeLessThanOrEqual(60_000)
  })

  it("脏条目读回时过滤", async () => {
    const good = { id: "x", text: "t", label: "ad", ts: 1 }
    await chrome.storage.local.set({
      aiSamples: [good, null, "junk", { ...good, id: 42 }, { ...good, ts: NaN }]
    })
    expect(await loadSamples()).toEqual([good])
  })
})
