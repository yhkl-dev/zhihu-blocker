import { describe, expect, it } from "vitest"

import {
  BACKUP_VERSION,
  exportBackup,
  exportBackupText,
  importBackupText,
  parseBackup
} from "../backup"
import { addBlocked, loadBlocklist, saveBlocklist } from "../blocklist"
import { loadJudgments, saveJudgment } from "../judgments"
import { addSample, loadSamples } from "../samples"
import { sigKey } from "../sig-key"
import {
  defaultConfig,
  loadApiKey,
  loadConfig,
  loadPatterns,
  saveApiKey,
  saveConfig,
  savePatterns
} from "../storage"

describe("backup 导出导入", () => {
  it("导出包含配置/黑名单/样本/关键词,不包含 API key 与判定缓存", async () => {
    await saveApiKey("sk-secret")
    await saveConfig({ ...defaultConfig(), aiEnable: true, "feed-ads": false })
    await addBlocked({ id: "a1", name: "作者A", sig: "sig-a1" })
    await addSample("样本正文", "ad")
    await savePatterns(["加微信"])
    const data = await exportBackup()
    expect(data.version).toBe(BACKUP_VERSION)
    expect(data.config.aiEnable).toBe(true)
    expect(data.config["feed-ads"]).toBe(false)
    expect(data.blockedAuthors).toHaveLength(1)
    expect(data.samples).toHaveLength(1)
    expect(data.patterns).toEqual(["加微信"])
    const text = await exportBackupText()
    expect(text).not.toContain("sk-secret")
    expect(text).not.toContain("deepseekApiKey")
  })

  it("导出文本重新导入还原,且不改 API key,清空判定缓存", async () => {
    await saveApiKey("sk-keep")
    await saveConfig({ ...defaultConfig(), sidebar: false })
    await addBlocked({ id: "a1", name: "作者A" })
    await addSample("样本A", "notad")
    await savePatterns(["公众号"])
    await saveJudgment({
      sig: "old",
      authorId: "x",
      isAd: true,
      confidence: 0.9,
      reason: "r",
      ts: Date.now()
    })
    const text = await exportBackupText()

    await saveBlocklist([])
    await saveConfig(defaultConfig())
    await savePatterns([])
    await addBlocked({ id: "other", name: "别的" })
    await addSample("别的样本", "ad")

    const result = await importBackupText(text)
    expect(result.blockedAuthors).toHaveLength(1)
    expect((await loadConfig()).sidebar).toBe(false)
    expect((await loadBlocklist()).map((a) => a.id)).toEqual(["a1"])
    expect((await loadSamples()).map((s) => s.text)).toEqual(["样本A"])
    expect(await loadPatterns()).toEqual(["公众号"])
    expect(await loadApiKey()).toBe("sk-keep")
    expect(await loadJudgments()).toEqual({})
  })

  it("拒绝非法 JSON/版本/缺字段", () => {
    expect(() => parseBackup("not json")).toThrow("不是合法 JSON")
    expect(() => parseBackup("[]")).toThrow("顶层应为对象")
    expect(() => parseBackup(JSON.stringify({ version: 99 }))).toThrow(
      "不支持的备份版本"
    )
    const base = {
      version: BACKUP_VERSION,
      config: {},
      blockedAuthors: [],
      samples: [],
      patterns: [],
      whitelist: []
    }
    expect(() =>
      parseBackup(JSON.stringify({ ...base, samples: "junk" }))
    ).toThrow("samples 应为数组")
    expect(() => parseBackup(JSON.stringify({ ...base, config: [] }))).toThrow(
      "config 对象"
    )
  })

  it("过滤脏条目并补全配置默认值", () => {
    const data = parseBackup(
      JSON.stringify({
        version: BACKUP_VERSION,
        exportedAt: "2026-01-01T00:00:00.000Z",
        config: { aiEnable: true, unknownField: 1 },
        blockedAuthors: [
          { id: "a1", name: "A" },
          null,
          { id: "", name: "bad" }
        ],
        samples: [
          { id: "s1", text: "t", label: "ad", ts: 1 },
          { id: "bad", text: "t", label: "other", ts: 1 }
        ],
        patterns: ["p", 42],
        whitelist: ["1abc", null, "not-a-key"]
      })
    )
    expect(data.exportedAt).toBe("2026-01-01T00:00:00.000Z")
    expect(data.config.aiEnable).toBe(true)
    expect(data.config["feed-ads"]).toBe(true)
    expect(data.blockedAuthors).toHaveLength(1)
    expect(data.samples).toHaveLength(1)
    expect(data.patterns).toEqual(["p"])
    expect(data.whitelist).toEqual(["1abc"])
  })

  it("patterns 超 8KB 时导入前拒绝且不覆盖现有数据", async () => {
    await saveConfig({ ...defaultConfig(), sidebar: false })
    await addBlocked({ id: "keep", name: "保留作者" })
    const huge = Array.from(
      { length: 100 },
      (_, i) => `词${i}` + "甲".repeat(40)
    )
    const text = JSON.stringify({
      version: 1,
      exportedAt: "2026-01-01T00:00:00.000Z",
      config: { ...defaultConfig(), sidebar: true },
      blockedAuthors: [],
      samples: [],
      patterns: huge,
      whitelist: []
    })
    await expect(importBackupText(text)).rejects.toThrow("同步空间上限")
    expect((await loadConfig()).sidebar).toBe(false)
    expect((await loadBlocklist()).map((a) => a.id)).toEqual(["keep"])
  })

  it("v1 备份的原始签名导入时转哈希键", () => {
    const data = parseBackup(
      JSON.stringify({
        version: 1,
        exportedAt: "2026-01-01T00:00:00.000Z",
        config: {},
        blockedAuthors: [{ id: "a1", name: "A", sig: "原始签名" }],
        samples: [],
        patterns: [],
        whitelist: ["误判原文签名"]
      })
    )
    expect(data.version).toBe(BACKUP_VERSION)
    expect(data.blockedAuthors[0].sigKey).toBe(sigKey("原始签名"))
    expect(data.whitelist).toEqual([sigKey("误判原文签名")])
  })
})
