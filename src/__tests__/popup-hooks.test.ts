// @vitest-environment jsdom
import { act, createElement } from "react"
import { createRoot } from "react-dom/client"
import { describe, expect, it, vi } from "vitest"

import { useCommunityKw, useNanoCapability } from "../popup/hooks"
import { resetNanoCacheForTests } from "../nano"
import { useConfig } from "../popup/hooks"
import { defaultConfig, loadConfig, saveConfig } from "../storage"

describe("useConfig storage 同步", () => {
  it("storage config 变更后 hook 更新,下一次 setValue 不覆盖新值", async () => {
    ;(
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true
    let hook: ReturnType<typeof useConfig> | null = null
    function Probe() {
      hook = useConfig()
      return null
    }
    const container = document.createElement("div")
    document.body.append(container)
    const root = createRoot(container)
    await act(async () => {
      root.render(createElement(Probe))
    })
    await act(async () => {})
    expect(hook?.loaded).toBe(true)

    await act(async () => {
      await saveConfig({ ...defaultConfig(), sidebar: false })
    })
    await act(async () => {})
    expect(hook?.config.sidebar).toBe(false)

    act(() => {
      hook?.setValue("feed-ads", false)
    })
    await act(async () => {})
    const saved = await loadConfig()
    expect(saved.sidebar).toBe(false)
    expect(saved["feed-ads"]).toBe(false)

    await act(async () => {
      root.unmount()
    })
  })
})


describe("useCommunityKw", () => {
  const STORE_KEY = "zbCommunityKw"
  const ERR_KEY = "zbCommunityLastError"

  it("初始加载缓存 + storage 变更重载", async () => {
    ;(
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true
    await chrome.storage.local.set({
      [STORE_KEY]: { version: 2, updatedAt: "2026-12-29T00:00:00.000Z", patterns: ["词"] }
    })
    let hook: ReturnType<typeof useCommunityKw> | null = null
    function Probe() {
      hook = useCommunityKw()
      return null
    }
    const container = document.createElement("div")
    document.body.append(container)
    const root = createRoot(container)
    await act(async () => {
      root.render(createElement(Probe))
    })
    await act(async () => {})
    expect(hook?.kw?.version).toBe(2)

    await act(async () => {
      await chrome.storage.local.set({
        [STORE_KEY]: { version: 3, updatedAt: "2026-12-29T00:00:00.000Z", patterns: ["词", "新词"] },
        [ERR_KEY]: "拉取失败"
      })
    })
    await act(async () => {})
    expect(hook?.kw?.version).toBe(3)
    expect(hook?.lastError).toBe("拉取失败")

    await act(async () => {
      root.unmount()
    })
  })

  it("refresh 消息往返:成功写入状态,失败展示错误", async () => {
    ;(
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true
    const sendMock = vi.fn()
    ;(globalThis.chrome.runtime as { sendMessage: unknown }).sendMessage = sendMock

    let hook: ReturnType<typeof useCommunityKw> | null = null
    function Probe() {
      hook = useCommunityKw()
      return null
    }
    const container = document.createElement("div")
    document.body.append(container)
    const root = createRoot(container)
    await act(async () => {
      root.render(createElement(Probe))
    })
    await act(async () => {})

    // 成功
    sendMock.mockResolvedValueOnce({
      ok: true,
      result: { version: 5, updatedAt: "2026-12-29T00:00:00.000Z", patterns: ["a"] }
    })
    await act(async () => {
      await hook?.refresh()
    })
    expect(hook?.kw?.version).toBe(5)
    expect(hook?.lastError).toBeNull()

    // 失败
    sendMock.mockResolvedValueOnce({ ok: false, error: "网络错误" })
    await act(async () => {
      await hook?.refresh()
    })
    expect(hook?.lastError).toBe("网络错误")

    await act(async () => {
      root.unmount()
    })
  })
})

describe("useNanoCapability", () => {
  it("初载探测三态与 recheck", async () => {
    resetNanoCacheForTests()
    ;(
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true
    ;(globalThis as unknown as { chrome?: { ai?: unknown } }).chrome = {
      ai: {
        languageModel: {
          capabilities: () => Promise.resolve({ available: "after-download" })
        }
      }
    }
    let hook: ReturnType<typeof useNanoCapability> | null = null
    function Probe() {
      hook = useNanoCapability()
      return null
    }
    const container = document.createElement("div")
    document.body.append(container)
    const root = createRoot(container)
    await act(async () => {
      root.render(createElement(Probe))
    })
    await act(async () => {})
    expect(hook?.status).toBe("after-download")

    // recheck 走最新能力
    resetNanoCacheForTests()
    ;(globalThis as unknown as { chrome?: { ai?: unknown } }).chrome = {
      ai: {
        languageModel: {
          capabilities: () => Promise.resolve({ available: "readily" })
        }
      }
    }
    await act(async () => {
      hook?.recheck()
    })
    await act(async () => {})
    expect(hook?.status).toBe("readily")

    await act(async () => {
      root.unmount()
    })
  })
})
