import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  NANO_MODEL,
  judgeAdNano,
  probeNanoCapability,
  resetNanoCacheForTests,
  triggerNanoDownload
} from "../nano"

function installNano(overrides: {
  available?: string
  create?: unknown
  promptResult?: string
  promptError?: Error
  namespace?: "new" | "legacy"
} = {}): {
  create: ReturnType<typeof vi.fn>
  prompt: ReturnType<typeof vi.fn>
} {
  const prompt = vi.fn().mockResolvedValue(overrides.promptResult ?? "{}")
  if (overrides.promptError) {
    prompt.mockRejectedValue(overrides.promptError)
  }
  const create =
    overrides.create === undefined
      ? vi.fn().mockResolvedValue({
          prompt,
          destroy: vi.fn()
        })
      : vi.fn().mockImplementation(() => {
          if (overrides.create instanceof Error) throw overrides.create
          return Promise.resolve(overrides.create)
        })
  const api = { capabilities: vi.fn().mockResolvedValue({ available: overrides.available ?? "no" }), create } as never
  const g = globalThis as unknown as { chrome: Record<string, unknown> }
  g.chrome ??= {}
  const ns = overrides.namespace ?? "new"
  if (ns === "new") {
    ;(g.chrome as Record<string, unknown>).ai = { languageModel: api }
  } else {
    ;(g.chrome as Record<string, unknown>).aiOriginTrial = { languageModel: api }
  }
  return { create, prompt }
}

beforeEach(() => {
  const g = globalThis as unknown as {
    chrome?: Record<string, unknown>
    LanguageModel?: unknown
  }
  delete g.chrome
  delete g.LanguageModel
  resetNanoCacheForTests()
})

describe("探测层", () => {
  it("新命名空间可用", async () => {
    installNano({ available: "readily" })
    expect(await probeNanoCapability()).toBe("readily")
  })

  it("旧命名空间可用", async () => {
    installNano({ available: "after-download", namespace: "legacy" })
    expect(await probeNanoCapability()).toBe("after-download")
  })

  it("API 不存在 → missing 不抛", async () => {
    expect(await probeNanoCapability()).toBe("missing")
  })

  it("capabilities 抛错 → no", async () => {
    const g = globalThis as unknown as { chrome: Record<string, unknown> }
    g.chrome = {
      ai: {
        languageModel: {
          capabilities: () => Promise.reject(new Error("boom"))
        }
      }
    }
    expect(await probeNanoCapability()).toBe("no")
  })

  it("available 未知值 → no", async () => {
    installNano({ available: "weird" })
    expect(await probeNanoCapability()).toBe("no")
  })
})

describe("judgeAdNano", () => {
  const samples = [] as const

  it("prompt 返回纯净 JSON → 判定落缓存形状", async () => {
    installNano({
      available: "readily",
      promptResult: JSON.stringify({
        isAd: true,
        confidence: 0.9,
        reason: "导流明显"
      })
    })
    const j = await judgeAdNano("sig1", "au1", "加微信聊", "作者", [...samples])
    expect(j.isAd).toBe(true)
    expect(j.confidence).toBeCloseTo(0.9)
    expect(j.model).toBe(NANO_MODEL)
    expect(j.sig).toBe("sig1")
  })

  it("prompt 返回 markdown 围栏 JSON → 解析出判定", async () => {
    installNano({
      available: "readily",
      promptResult: '```json\n{"isAd":false,"confidence":0.7,"reason":"正常分享"}\n```'
    })
    const j = await judgeAdNano("sig2", "au2", "正文", "作者", [...samples])
    expect(j.isAd).toBe(false)
    expect(j.confidence).toBeCloseTo(0.7)
  })

  it("prompt 抛错 → confidence 0 判定,不落缓存语义", async () => {
    installNano({ available: "readily", promptError: new Error("session gone") })
    const j = await judgeAdNano("sig3", "au3", "正文", "作者", [...samples])
    expect(j.isAd).toBe(false)
    expect(j.confidence).toBe(0)
  })

  it("create 无 options 报错后重试成功", async () => {
    let calls = 0
    const prompt = vi.fn().mockResolvedValue("{}")
    const create = vi.fn().mockImplementation(() => {
      calls++
      if (calls === 1) throw new Error("options not supported")
      return Promise.resolve({ prompt, destroy: vi.fn() })
    })
    const g = globalThis as unknown as { chrome: Record<string, unknown> }
    g.chrome = {
      ai: {
        languageModel: {
          capabilities: () => Promise.resolve({ available: "readily" }),
          create
        }
      }
    }
    resetNanoCacheForTests()
    const j = await judgeAdNano("sig4", "au4", "正文", "作者", [...samples])
    expect(create).toHaveBeenCalledTimes(2)
    expect(j.model).toBe(NANO_MODEL)
  })

  it("API 缺失 → unavailable 判定不炸", async () => {
    const j = await judgeAdNano("sig5", "au5", "正文", "作者", [...samples])
    expect(j.isAd).toBe(false)
    expect(j.confidence).toBe(0)
    expect(j.model).toBe(NANO_MODEL)
  })

  it("destroy 缺失旧版本不炸", async () => {
    const prompt = vi.fn().mockResolvedValue("{}")
    installNano({ available: "readily", create: Promise.resolve({ prompt }) })
    const j = await judgeAdNano("sig6", "au6", "正文", "作者", [...samples])
    expect(j.model).toBe(NANO_MODEL)
  })

  it("坏响应(非 JSON 且无对象)→ confidence 0", async () => {
    installNano({ available: "readily", promptResult: "今天天气不错,无可奉告" })
    const j = await judgeAdNano("sig7", "au7", "正文", "作者", [...samples])
    expect(j.isAd).toBe(false)
    expect(j.confidence).toBe(0)
    expect(j.reason?.toLowerCase()).toContain("bad response")
  })
})

describe("triggerNanoDownload", () => {
  it("create 成功 → ok", async () => {
    installNano({ available: "after-download" })
    expect(await triggerNanoDownload()).toEqual({ ok: true, status: "downloaded" })
  })
  it("API 缺失/抛错 → ok:false 不炸", async () => {
    expect((await triggerNanoDownload()).ok).toBe(false)
    installNano({ available: "no", create: new Error("disk full") })
    expect((await triggerNanoDownload()).ok).toBe(false)
  })
})

// ---------- 新面:self.LanguageModel ----------

function installGlobalLm(overrides: {
  availability?: string
  create?: unknown
  promptResult?: string
  promptStreaming?: string[]
  promptError?: Error
} = {}): void {
  const g = globalThis as unknown as { LanguageModel?: unknown }
  const session: Record<string, unknown> = {
    destroy: vi.fn()
  }
  if (overrides.promptResult !== undefined) {
    session.prompt = vi.fn().mockResolvedValue(overrides.promptResult)
    if (overrides.promptError) {
      ;(session.prompt as ReturnType<typeof vi.fn>).mockRejectedValue(overrides.promptError)
    }
  } else {
    const chunks = overrides.promptStreaming ?? ["{}"]
    session.promptStreaming = vi.fn().mockReturnValue(
      (async function* () {
        for (const c of chunks) yield c
      })()
    )
  }
  const create =
    overrides.create === undefined
      ? vi.fn().mockResolvedValue(session)
      : (overrides.create as ReturnType<typeof vi.fn>)
  g.LanguageModel = {
    availability: vi
      .fn()
      .mockResolvedValue(overrides.availability ?? "available"),
    create
  }
}

describe("新面 self.LanguageModel", () => {
  it("availability 映射:available/downloadable/unavailable", async () => {
    installGlobalLm({ availability: "available" })
    expect(await probeNanoCapability()).toBe("readily")
    resetNanoCacheForTests()
    installGlobalLm({ availability: "downloadable" })
    expect(await probeNanoCapability()).toBe("after-download")
    resetNanoCacheForTests()
    installGlobalLm({ availability: "unavailable" })
    expect(await probeNanoCapability()).toBe("no")
  })

  it("judge: prompt 返回纯 JSON 判定", async () => {
    installGlobalLm({
      availability: "available",
      promptResult: JSON.stringify({ isAd: true, confidence: 0.85, reason: "导流" })
    })
    const j = await judgeAdNano("ns1", "na1", "加微信聊", "作者", [])
    expect(j.isAd).toBe(true)
    expect(j.confidence).toBeCloseTo(0.85)
    expect(j.model).toBe(NANO_MODEL)
  })

  it("judge: promptStreaming 拼接后解析(样例形态)", async () => {
    installGlobalLm({
      availability: "available",
      promptStreaming: ['{"isAd":false,"confidence":0.6,', '"reason":"正常"}']
    })
    const j = await judgeAdNano("ns2", "na2", "正文", "作者", [])
    expect(j.isAd).toBe(false)
    expect(j.confidence).toBeCloseTo(0.6)
  })

  it("create 带参失败后裸 create 重试", async () => {
    let calls = 0
    const create = vi.fn().mockImplementation(() => {
      calls++
      if (calls === 1) throw new Error("opts not supported")
      return Promise.resolve({ prompt: vi.fn().mockResolvedValue("{}") })
    })
    installGlobalLm({ availability: "available", create })
    const j = await judgeAdNano("ns3", "na3", "正文", "作者", [])
    expect(create).toHaveBeenCalledTimes(2)
    expect(j.model).toBe(NANO_MODEL)
  })

  it("LanguageModel 不存在且无旧面 → missing", async () => {
    expect(await probeNanoCapability()).toBe("missing")
  })
})


describe("LanguageModel 以类(function)形态暴露", () => {
  it("静态 availability/create 可探测并判定", async () => {
    // 真实形态:self.LanguageModel 是 class,带静态方法
    const g = globalThis as unknown as { LanguageModel?: unknown }
    const LM = function () {}
    ;(LM as unknown as Record<string, unknown>).availability = vi
      .fn()
      .mockResolvedValue("available")
    ;(LM as unknown as Record<string, unknown>).create = vi.fn().mockResolvedValue({
      prompt: vi.fn().mockResolvedValue(
        JSON.stringify({ isAd: false, confidence: 0.9, reason: "正常分享" })
      ),
      destroy: vi.fn()
    })
    g.LanguageModel = LM
    resetNanoCacheForTests()
    expect(await probeNanoCapability()).toBe("readily")
    const j = await judgeAdNano("cls1", "ca1", "正文", "作者", [])
    expect(j.isAd).toBe(false)
    expect(j.confidence).toBeCloseTo(0.9)
    expect(j.model).toBe(NANO_MODEL)
    delete g.LanguageModel
    resetNanoCacheForTests()
  })
})


afterEach(() => {
  vi.useRealTimers()
})

describe("nano 判定超时", () => {
  it("prompt 永悬 → 30s 超时回落,不挂死", async () => {
    vi.useFakeTimers()
    installGlobalLm({
      availability: "available",
      promptResult: "{}"
    })
    // 覆盖 install 的 prompt mock:永不 resolve
    const g = globalThis as unknown as { LanguageModel?: { create?: unknown } }
    const hangingSession = {
      prompt: vi.fn().mockReturnValue(new Promise(() => {})),
      destroy: vi.fn()
    }
    ;(g.LanguageModel as Record<string, unknown>).create = vi
      .fn()
      .mockResolvedValue(hangingSession)
    resetNanoCacheForTests()
    const promise = judgeAdNano("to1", "ta1", "正文", "作者", [])
    await vi.advanceTimersByTimeAsync(30_200)
    const j = await promise
    expect(j.isAd).toBe(false)
    expect(j.confidence).toBe(0)
    expect(j.reason).toContain("timeout")
    expect(hangingSession.destroy).toHaveBeenCalled()
  })
})


describe("nano session 池与并发", () => {
  it("连续两判 create 只调一次(复用)", async () => {
    const prompt = vi.fn().mockResolvedValue(
      JSON.stringify({ isAd: false, confidence: 0.8, reason: "正常" })
    )
    const create = vi.fn().mockResolvedValue({ prompt, destroy: vi.fn() })
    installGlobalLm({ availability: "available", create })
    resetNanoCacheForTests()
    await judgeAdNano("p1", "a1", "正文", "作者", [])
    await judgeAdNano("p2", "a2", "正文", "作者", [])
    expect(create).toHaveBeenCalledTimes(1)
    expect(prompt).toHaveBeenCalledTimes(2)
  })

  it("坏 session 不还池,下判重建 create", async () => {
    const good = JSON.stringify({ isAd: false, confidence: 0.8, reason: "正常" })
    const prompt = vi
      .fn()
      .mockResolvedValueOnce(good)
      .mockRejectedValueOnce(new Error("session dead"))
      .mockResolvedValue(good)
    const create = vi.fn().mockResolvedValue({ prompt, destroy: vi.fn() })
    installGlobalLm({ availability: "available", create })
    resetNanoCacheForTests()
    await judgeAdNano("q1", "a1", "正文", "作者", []) // 成功,入池
    await judgeAdNano("q2", "a2", "正文", "作者", []) // 复用池中坏 session 报错
    await judgeAdNano("q3", "a3", "正文", "作者", []) // 重建
    expect(create).toHaveBeenCalledTimes(2)
  })

  it("并发上限 2:4 判同时发,峰值在途 2", async () => {
    let active = 0
    let peak = 0
    const prompt = vi.fn().mockImplementation(async () => {
      active++
      peak = Math.max(peak, active)
      await new Promise((r) => setTimeout(r, 30))
      active--
      return JSON.stringify({ isAd: false, confidence: 0.8, reason: "正常" })
    })
    const create = vi.fn().mockResolvedValue({ prompt, destroy: vi.fn() })
    installGlobalLm({ availability: "available", create })
    resetNanoCacheForTests()
    await Promise.all([
      judgeAdNano("c1", "a1", "正文", "作者", []),
      judgeAdNano("c2", "a2", "正文", "作者", []),
      judgeAdNano("c3", "a3", "正文", "作者", []),
      judgeAdNano("c4", "a4", "正文", "作者", [])
    ])
    expect(peak).toBeLessThanOrEqual(2)
    expect(prompt).toHaveBeenCalledTimes(4)
  })
})
