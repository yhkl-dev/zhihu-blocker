import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  COMMUNITY_KW_KEY,
  COMMUNITY_URL,
  MAX_COMMUNITY_PATTERNS,
  decideCommunityUpdate,
  fetchCommunityKw,
  loadCommunityKw,
  refreshCommunityKw,
  sanitizeCommunityKw,
  sanitizeStoredCommunityKw
} from "../community"

const GOOD = {
  version: 3,
  updatedAt: "2026-12-29T00:00:00.000Z",
  patterns: ["加微信", "进群"]
}

beforeEach(() => {
  vi.restoreAllMocks()
})

describe("sanitizeCommunityKw", () => {
  it("合法数据原样通过", () => {
    expect(sanitizeCommunityKw(GOOD)).toEqual(GOOD)
  })

  it("结构坏返回 null:非对象/version 非法/updatedAt 不可解析/patterns 非数组", () => {
    expect(sanitizeCommunityKw(null)).toBeNull()
    expect(sanitizeCommunityKw("x")).toBeNull()
    expect(sanitizeCommunityKw({ ...GOOD, version: 1.5 })).toBeNull()
    expect(sanitizeCommunityKw({ ...GOOD, version: -1 })).toBeNull()
    expect(sanitizeCommunityKw({ ...GOOD, updatedAt: "昨天" })).toBeNull()
    expect(sanitizeCommunityKw({ ...GOOD, version: undefined })).toBeNull()
    expect(sanitizeCommunityKw({ ...GOOD, patterns: "加微信" })).toBeNull()
  })

  it("词条过滤:非 string 丢、trim、空丢、超长丢、去重、超量截断", () => {
    const many = Array.from({ length: MAX_COMMUNITY_PATTERNS + 10 }, (_, i) => `词${i}`)
    const out = sanitizeCommunityKw({
      version: 1,
      updatedAt: "2026-01-01T00:00:00.000Z",
      patterns: [
        " 加微信 ",
        "加微信",
        "",
        42,
        "x".repeat(101),
        ...many
      ]
    })
    expect(out).not.toBeNull()
    expect(out!.patterns).toHaveLength(MAX_COMMUNITY_PATTERNS)
    expect(out!.patterns[0]).toBe("加微信")
    expect(out!.patterns.filter((p) => p === "加微信")).toHaveLength(1)
  })

  it("消毒后空数组合法(允许社区合法清空)", () => {
    expect(
      sanitizeCommunityKw({ version: 2, updatedAt: GOOD.updatedAt, patterns: [42, ""] })
    ).toEqual({ version: 2, updatedAt: GOOD.updatedAt, patterns: [] })
  })
})

describe("decideCommunityUpdate", () => {
  it("远端版本倒退 → null,调用方保旧", () => {
    expect(
      decideCommunityUpdate({ ...GOOD, version: 5 }, { ...GOOD, version: 4 })
    ).toBeNull()
  })
  it("版本相等或更新 → 通过", () => {
    expect(
      decideCommunityUpdate({ ...GOOD, version: 3 }, { ...GOOD, version: 3 })
    ).toEqual(GOOD)
    expect(decideCommunityUpdate(null, GOOD)).toEqual(GOOD)
  })
})

describe("fetchCommunityKw", () => {
  it("200 合法 JSON 返回消毒值", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => GOOD
    }))
    expect(await fetchCommunityKw()).toEqual(GOOD)
    expect(fetch).toHaveBeenCalledWith(COMMUNITY_URL, { cache: "no-store" })
  })

  it("404/500 抛错", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 500 }))
    await expect(fetchCommunityKw()).rejects.toThrow("500")
  })

  it("非法 JSON / 非法结构抛错", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => {
        throw new Error("bad json")
      }
    }))
    await expect(fetchCommunityKw()).rejects.toThrow("JSON")
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ hello: 1 })
    }))
    await expect(fetchCommunityKw()).rejects.toThrow("结构无效")
  })
})

describe("refreshCommunityKw / loadCommunityKw", () => {
  it("合法远端写缓存", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => GOOD
    }))
    const next = await refreshCommunityKw()
    expect(next).toEqual(GOOD)
    expect((await chrome.storage.local.get(COMMUNITY_KW_KEY))[COMMUNITY_KW_KEY]).toEqual(GOOD)
  })

  it("fetch 失败时本地旧值不动", async () => {
    await chrome.storage.local.set({ [COMMUNITY_KW_KEY]: { ...GOOD, version: 7 } })
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("net down")))
    await expect(refreshCommunityKw()).rejects.toThrow("net down")
    const stored = (await chrome.storage.local.get(COMMUNITY_KW_KEY))[COMMUNITY_KW_KEY] as { version: number }
    expect(stored.version).toBe(7)
  })

  it("版本倒退不写缓存,保留旧值", async () => {
    await chrome.storage.local.set({ [COMMUNITY_KW_KEY]: { ...GOOD, version: 7 } })
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ ...GOOD, version: 3 })
    }))
    const next = await refreshCommunityKw()
    expect(next!.version).toBe(7)
    const stored = (await chrome.storage.local.get(COMMUNITY_KW_KEY))[COMMUNITY_KW_KEY] as { version: number }
    expect(stored.version).toBe(7)
  })

  it("load 无值/脏值返回 null", async () => {
    expect(await loadCommunityKw()).toBeNull()
    await chrome.storage.local.set({ [COMMUNITY_KW_KEY]: { version: "x" } })
    expect(await loadCommunityKw()).toBeNull()
    expect(sanitizeStoredCommunityKw(undefined)).toBeNull()
  })
})