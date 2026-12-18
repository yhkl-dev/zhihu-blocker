import { afterEach, describe, expect, it, vi } from "vitest"

import { judgeAd, testApiKey } from "../llm"

function stubFetch(init: {
  ok?: boolean
  status?: number
  content?: string
}): ReturnType<typeof vi.fn> {
  const fn = vi.fn(async () => ({
    ok: init.ok ?? true,
    status: init.status ?? 200,
    json: async () => ({ choices: [{ message: { content: init.content } }] })
  }))
  vi.stubGlobal("fetch", fn)
  return fn
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("judgeAd", () => {
  it("无 key 不调 fetch,置信 0", async () => {
    const fn = stubFetch({})
    const j = await judgeAd("s1", "a1", "正文", "作者", "", [])
    expect(j.isAd).toBe(false)
    expect(j.confidence).toBe(0)
    expect(j.reason).toBe("no api key")
    expect(fn).not.toHaveBeenCalled()
  })

  it("正常解析:isAd/confidence/authorId 传递", async () => {
    const fn = stubFetch({
      content: '{"isAd":true,"confidence":0.95,"reason":"植入产品"}'
    })
    const j = await judgeAd("s1", "a1", "正文", "作者", "sk-test", [])
    expect(fn).toHaveBeenCalledTimes(1)
    const [url, init] = fn.mock.calls[0]
    expect(url).toContain("chat/completions")
    expect((init.headers as Record<string, string>).Authorization).toBe(
      "Bearer sk-test"
    )
    expect(j.isAd).toBe(true)
    expect(j.confidence).toBe(0.95)
    expect(j.reason).toBe("植入产品")
    expect(j.sig).toBe("s1")
    expect(j.authorId).toBe("a1")
    const body = JSON.parse((init as { body: string }).body)
    expect(body.model).toBe("deepseek-flash")
    expect(j.model).toBe("deepseek-flash")
  })

  it("支持显式切换模型", async () => {
    const fn = stubFetch({
      content: '{"isAd":false,"confidence":0.5,"reason":"正常"}'
    })
    const j = await judgeAd("s", "a", "t", "n", "k", [], {}, "deepseek-chat")
    const body = JSON.parse((fn.mock.calls[0][1] as { body: string }).body)
    expect(body.model).toBe("deepseek-chat")
    expect(j.model).toBe("deepseek-chat")
  })

  it("confidence 越界 clamp 到 0..1", async () => {
    stubFetch({ content: '{"isAd":true,"confidence":1.7,"reason":"x"}' })
    expect((await judgeAd("s", "a", "t", "n", "k", [])).confidence).toBe(1)
  })

  it("confidence 非数字回 0", async () => {
    stubFetch({ content: '{"isAd":true,"confidence":"high","reason":"x"}' })
    expect((await judgeAd("s", "a", "t", "n", "k", [])).confidence).toBe(0)
  })

  it("isAd 非 true 一律 false", async () => {
    stubFetch({ content: '{"isAd":"yes","confidence":0.9,"reason":"x"}' })
    expect((await judgeAd("s", "a", "t", "n", "k", [])).isAd).toBe(false)
  })

  it("坏 JSON 不抛,置信 0", async () => {
    stubFetch({ content: "oops" })
    const j = await judgeAd("s", "a", "t", "n", "k", [])
    expect(j.isAd).toBe(false)
    expect(j.confidence).toBe(0)
    expect(j.reason).toBeTruthy()
  })

  it("HTTP 非 200 记状态码", async () => {
    stubFetch({ ok: false, status: 429 })
    const j = await judgeAd("s", "a", "t", "n", "k", [])
    expect(j.isAd).toBe(false)
    expect(j.reason).toBe("http 429")
  })

  it("网络异常不抛", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("network down")
      })
    )
    const j = await judgeAd("s", "a", "t", "n", "k", [])
    expect(j.isAd).toBe(false)
    expect(j.confidence).toBe(0)
    expect(j.reason).toBe("network down")
  })

  it("prompt 带标题/初筛信号/长文头尾", async () => {
    const fn = stubFetch({
      content: '{"isAd":false,"confidence":0.9,"reason":"正常"}'
    })
    const longText = `开头内容${"中间填充".repeat(1500)}结尾软广加微信`
    await judgeAd("s", "a", longText, "作者", "k", [], {
      title: "测试问题",
      signals: ["联系方式", "导流动作"]
    })
    const [, init] = fn.mock.calls[0]
    const body = JSON.parse((init as { body: string }).body)
    const userPrompt = body.messages[1].content as string
    expect(userPrompt).toContain("问题:测试问题")
    expect(userPrompt).toContain("本地初筛信号:联系方式、导流动作")
    expect(userPrompt).toContain("开头内容")
    expect(userPrompt).toContain("结尾软广加微信")
    expect(userPrompt).toContain("...[中略]...")
  })

  it("few-shot 按相似度挑选,新样本不挤掉相关旧样本", async () => {
    const fn = stubFetch({
      content: '{"isAd":false,"confidence":0.9,"reason":"正常"}'
    })
    const samples = Array.from({ length: 10 }, (_, i) => ({
      id: `s${i}`,
      text: `无关样本${i}今天天气不错`,
      label: "ad" as const,
      ts: 100 + i
    }))
    samples.push({
      id: "relevant",
      text: "量子护肤精华真实体验，亲测有效",
      label: "ad",
      ts: 1
    })
    await judgeAd("s", "a", "量子护肤精华怎么选", "作者", "k", samples)
    const [, init] = fn.mock.calls[0]
    const body = JSON.parse((init as { body: string }).body)
    expect(body.messages[0].content).toContain("量子护肤精华真实体验")
  })
})

describe("testApiKey", () => {
  it("空 key 不请求", async () => {
    const fn = vi.fn()
    vi.stubGlobal("fetch", fn)
    expect(await testApiKey("  ")).toMatchObject({ ok: false })
    expect(fn).not.toHaveBeenCalled()
  })

  it("200 返回可用并携带 Bearer", async () => {
    const fn = stubFetch({})
    const result = await testApiKey(" sk-test ")
    expect(result.ok).toBe(true)
    const [url, init] = fn.mock.calls[0]
    expect(url).toContain("/models")
    expect((init?.headers as Record<string, string>).Authorization).toBe(
      "Bearer sk-test"
    )
  })

  it("401 返回认证失败", async () => {
    stubFetch({ ok: false, status: 401 })
    expect(await testApiKey("bad")).toMatchObject({
      ok: false,
      message: "认证失败(http 401)"
    })
  })

  it("其他状态码返回请求失败", async () => {
    stubFetch({ ok: false, status: 500 })
    expect(await testApiKey("k")).toMatchObject({
      ok: false,
      message: "请求失败(http 500)"
    })
  })

  it("网络异常返回错误消息", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("network down")
      })
    )
    expect(await testApiKey("k")).toMatchObject({
      ok: false,
      message: "网络错误:network down"
    })
  })

  it("abort 返回超时", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        const err = new Error("aborted")
        err.name = "AbortError"
        throw err
      })
    )
    expect(await testApiKey("k")).toMatchObject({
      ok: false,
      message: "请求超时"
    })
  })
})
