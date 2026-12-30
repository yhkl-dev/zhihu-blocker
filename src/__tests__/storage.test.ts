import { beforeEach, describe, expect, it } from "vitest"

import {
  defaultConfig,
  loadConfig,
  loadPatterns,
  saveConfig,
  savePatterns
} from "../storage"

beforeEach(async () => {
  await chrome.storage.sync.set({ config: {} })
  await chrome.storage.local.set({ aiPatterns: [] })
})

describe("config", () => {
  it("无存储回落全默认", async () => {
    const cfg = await loadConfig()
    expect(cfg["feed-ads"]).toBe(true)
    expect(cfg.communityShare).toBe(false)
    expect(cfg.sidebar).toBe(true)
    expect(cfg.ads).toBe(true)
    expect(cfg.aiEnable).toBe(false)
    expect(cfg.aiScanAll).toBe(false)
    expect(cfg.aiConfidence).toBe(0.8)
    expect(cfg.aiModel).toBe("deepseek-flash")
    expect(cfg.aiBaseUrl).toBe("https://api.deepseek.com")
    expect(cfg.aiMaxCallsPerSession).toBe(200)
    expect(cfg.communityShare).toBe(false)
  })

  it("部分覆盖与默认合并", async () => {
    await saveConfig({
      ...defaultConfig(),
      "feed-ads": false,
      aiEnable: true
    })
    const cfg = await loadConfig()
    expect(cfg["feed-ads"]).toBe(false)
    expect(cfg.aiEnable).toBe(true)
    expect(cfg.sidebar).toBe(true)
  })

  it("脏数据回落默认,类型错不越界", async () => {
    await chrome.storage.sync.set({
      config: {
        communityShare: "yes",
        aiEnable: "yes",
        aiConfidence: 5,
        aiModel: 42,
        aiBaseUrl: "not a url",
        aiMaxCallsPerSession: "many",
        "feed-ads": "true",
        unknownField: 1
      }
    })
    const cfg = await loadConfig()
    expect(cfg.aiEnable).toBe(false)
    expect(cfg.aiConfidence).toBe(1) // 数字则 clamp
    expect(cfg.aiModel).toBe("deepseek-flash")
    expect(cfg.aiBaseUrl).toBe("https://api.deepseek.com")
    expect(cfg.aiMaxCallsPerSession).toBe(200)
    expect(cfg["feed-ads"]).toBe(true)
  })

  it("aiConfidence 负数 clamp 到 0", async () => {
    await chrome.storage.sync.set({ config: { aiConfidence: -1 } })
    expect((await loadConfig()).aiConfidence).toBe(0)
  })

  it("aiModel 可选,合法值保留", async () => {
    await chrome.storage.sync.set({ config: { aiModel: "deepseek-chat" } })
    expect((await loadConfig()).aiModel).toBe("deepseek-chat")
  })

  it("aiModel 支持本地自定义模型名", async () => {
    await chrome.storage.sync.set({ config: { aiModel: "qwen2.5:7b" } })
    expect((await loadConfig()).aiModel).toBe("qwen2.5:7b")
  })

  it("aiBaseUrl 可配本地地址并去尾斜杠", async () => {
    await chrome.storage.sync.set({
      config: { aiBaseUrl: " http://localhost:11434/v1/ " }
    })
    expect((await loadConfig()).aiBaseUrl).toBe("http://localhost:11434/v1")
  })
})

describe("patterns", () => {
  it("非字符串条目过滤", async () => {
    await chrome.storage.local.set({
      aiPatterns: ["加微信", 42, null, "公众号"]
    })
    expect(await loadPatterns()).toEqual(["加微信", "公众号"])
  })

  it("非数组回空", async () => {
    await chrome.storage.local.set({ aiPatterns: "junk" })
    expect(await loadPatterns()).toEqual([])
  })

  it("savePatterns 写 sync,优先于旧 local 数据", async () => {
    await chrome.storage.local.set({ aiPatterns: ["旧词"] })
    await savePatterns(["加微信", "加微信", "公众号"])
    expect((await chrome.storage.sync.get("zbPatterns")).zbPatterns).toEqual([
      "加微信",
      "公众号"
    ])
    expect(await loadPatterns()).toEqual(["加微信", "公众号"])
  })

  it("关键词超出 sync 单项 8KB 时拒写", async () => {
    const huge = Array.from(
      { length: 100 },
      (_, i) => `词${i}` + "甲".repeat(40)
    )
    await expect(savePatterns(huge)).rejects.toThrow("同步空间上限")
  })
})

describe("aiProvider 配置", () => {
  it("默认 api,合法值写入,非法值回落", async () => {
    expect((await loadConfig()).aiProvider).toBe("api")
    await chrome.storage.sync.set({ config: { aiProvider: "nano" } })
    expect((await loadConfig()).aiProvider).toBe("nano")
    await chrome.storage.sync.set({ config: { aiProvider: "gpt" } })
    expect((await loadConfig()).aiProvider).toBe("api")
  })
})

describe("communityShare 配置", () => {
  it("合法值写入,非法值忽略", async () => {
    await chrome.storage.sync.set({ config: { communityShare: true } })
    expect((await loadConfig()).communityShare).toBe(true)
    await chrome.storage.sync.set({ config: { communityShare: 1 } })
    expect((await loadConfig()).communityShare).toBe(false)
  })
})
