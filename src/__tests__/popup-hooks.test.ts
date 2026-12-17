// @vitest-environment jsdom
import { createElement } from "react"
import { createRoot } from "react-dom/client"
import { act } from "react-dom/test-utils"
import { describe, expect, it } from "vitest"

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
