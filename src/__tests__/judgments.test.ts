import { describe, expect, it } from "vitest"

import { DEFAULT_AI_MODEL } from "../ai-model"
import {
  CACHE_TTL_MS,
  clearJudgments,
  loadJudgments,
  saveJudgment,
  type Judgment
} from "../judgments"
import { sigKey } from "../sig-key"
import { addWhitelist, loadWhitelist, removeWhitelist } from "../whitelist"

const j = (sig: string, isAd: boolean, ts?: number): Judgment => ({
  sig,
  authorId: `author-${sig}`,
  isAd,
  confidence: 0.9,
  reason: "r",
  model: DEFAULT_AI_MODEL,
  ts: ts ?? Date.now()
})

describe("judgments cache", () => {
  it("save 后 load 可见", async () => {
    await saveJudgment(j("100", true))
    const map = await loadJudgments()
    expect(map["100"].isAd).toBe(true)
    expect(map["100"].authorId).toBe("author-100")
  })

  it("同 sig 覆盖", async () => {
    await saveJudgment(j("1", false))
    await saveJudgment(j("1", true))
    expect((await loadJudgments())["1"].isAd).toBe(true)
  })

  it("LRU 上限 1000 删最旧 ts", async () => {
    const base = Date.now()
    for (let i = 0; i < 1005; i++) {
      await saveJudgment(j(String(i), true, base + i))
    }
    const map = await loadJudgments()
    expect(Object.keys(map)).toHaveLength(1000)
    expect(map["0"]).toBeUndefined()
    expect(map["1004"]).toBeDefined()
  })

  it("超过 TTL 的缓存读回时过滤", async () => {
    await chrome.storage.local.set({
      aiJudgments: {
        fresh: j("fresh", true, Date.now() - 1000),
        stale: j("stale", true, Date.now() - CACHE_TTL_MS - 1)
      }
    })
    expect(Object.keys(await loadJudgments())).toEqual(["fresh"])
  })

  it("模型不匹配的缓存过滤,按当前模型隔离", async () => {
    await chrome.storage.local.set({
      aiJudgments: {
        current: j("current", true),
        chat: { ...j("chat", true), model: "deepseek-chat" },
        oldModel: { ...j("oldModel", true), model: "old-model" }
      }
    })
    expect(Object.keys(await loadJudgments())).toEqual(["current"])
    expect(Object.keys(await loadJudgments("deepseek-chat"))).toEqual(["chat"])
  })

  it("clearJudgments 清空缓存", async () => {
    await saveJudgment(j("x", true))
    await clearJudgments()
    expect(await loadJudgments()).toEqual({})
  })

  it("whitelist add/load 存哈希键", async () => {
    await addWhitelist("s1")
    await addWhitelist("s2")
    expect(await loadWhitelist()).toEqual([sigKey("s1"), sigKey("s2")])
  })

  it("whitelist 去重", async () => {
    await addWhitelist("s1")
    await addWhitelist("s1")
    expect(await loadWhitelist()).toEqual([sigKey("s1")])
  })

  it("空签名不写入白名单", async () => {
    await addWhitelist("")
    expect(await loadWhitelist()).toEqual([])
  })

  it("removeWhitelist 删除指定项", async () => {
    await addWhitelist("s1")
    await addWhitelist("s2")
    expect(await removeWhitelist("s1")).toEqual([sigKey("s2")])
    expect(await removeWhitelist("missing")).toEqual([sigKey("s2")])
  })

  it("whitelist 上限 500,新进旧出", async () => {
    for (let i = 0; i < 505; i++) {
      await addWhitelist(`w${i}`)
    }
    const list = await loadWhitelist()
    expect(list).toHaveLength(500)
    expect(list[0]).toBe(sigKey("w5"))
    expect(list[499]).toBe(sigKey("w504"))
  })

  it("旧版 local 原始签名白名单只读兜底", async () => {
    await chrome.storage.local.set({ aiWhitelist: ["raw1", "raw1", "", 42] })
    expect(await loadWhitelist()).toEqual([sigKey("raw1")])
  })

  it("白名单单项不超 sync 8KB 上限", async () => {
    for (let i = 0; i < 505; i++) await addWhitelist(`w${i}`)
    const all = await chrome.storage.sync.get("zbWhitelist")
    const bytes = new TextEncoder().encode(
      "zbWhitelist" + JSON.stringify(all.zbWhitelist)
    ).length
    expect(bytes).toBeLessThanOrEqual(8192)
  })

  it("脏条目读回时过滤", async () => {
    await chrome.storage.local.set({
      aiJudgments: {
        good: j("good", true),
        badTs: { ...j("badTs", true), ts: "now" },
        badConf: { ...j("badConf", true), confidence: "high" },
        badIsAd: { ...j("badIsAd", true), isAd: "yes" },
        junk: 42,
        nullEntry: null
      }
    })
    const map = await loadJudgments()
    expect(Object.keys(map)).toEqual(["good"])
  })

  it("自定义模型名按模型隔离缓存", async () => {
    await saveJudgment({ ...j("q1", true), model: "qwen2.5:7b" })
    expect((await loadJudgments("qwen2.5:7b")).q1).toBeDefined()
    expect((await loadJudgments("deepseek-flash")).q1).toBeUndefined()
  })

  it("并发 save 串行落库,不丢条目", async () => {
    const now = Date.now()
    const p1 = saveJudgment(j("a", true, now))
    const p2 = saveJudgment(j("b", true, now + 1))
    const p3 = saveJudgment(j("c", true, now + 2))
    await Promise.all([p1, p2, p3])
    const map = await loadJudgments()
    expect(map.a).toBeDefined()
    expect(map.b).toBeDefined()
    expect(map.c).toBeDefined()
  })
})
