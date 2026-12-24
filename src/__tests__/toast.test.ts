// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { dismissToast, showUndoToast } from "../toast"

beforeEach(() => {
  vi.useFakeTimers()
  document.body.innerHTML = ""
})

afterEach(() => {
  dismissToast()
  vi.useRealTimers()
})

describe("showUndoToast", () => {
  it("显示文本与撤销按钮,文本不解析 HTML", () => {
    showUndoToast("<img src=x onerror=alert(1)>", () => {})
    const toast = document.querySelector(".zb-toast")
    expect(toast?.textContent).toContain("<img src=x onerror=alert(1)>")
    expect(toast?.querySelector("img")).toBeNull()
    expect(toast?.querySelector(".zb-toast-undo")?.textContent).toBe("撤销")
  })

  it("5 秒自动消失", () => {
    showUndoToast("已屏蔽", () => {})
    expect(document.querySelector(".zb-toast")).not.toBeNull()
    vi.advanceTimersByTime(5000)
    expect(document.querySelector(".zb-toast")).toBeNull()
  })

  it("点撤销后禁用按钮,成功后移除 toast", async () => {
    let resolveUndo: (() => void) | null = null
    const onUndo = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveUndo = resolve
        })
    )
    showUndoToast("已屏蔽", onUndo)
    const btn = document.querySelector<HTMLButtonElement>(".zb-toast-undo")
    btn?.click()
    expect(onUndo).toHaveBeenCalledTimes(1)
    expect(btn?.disabled).toBe(true)
    expect(btn?.textContent).toBe("撤销中…")
    resolveUndo?.()
    await vi.advanceTimersByTimeAsync(0)
    expect(document.querySelector(".zb-toast")).toBeNull()
  })

  it("撤销失败恢复按钮并提示", async () => {
    const onUndo = vi.fn(() => Promise.reject(new Error("fail")))
    showUndoToast("已屏蔽", onUndo)
    const btn = document.querySelector<HTMLButtonElement>(".zb-toast-undo")
    btn?.click()
    await vi.advanceTimersByTimeAsync(0)
    expect(btn?.disabled).toBe(false)
    expect(btn?.textContent).toBe("撤销失败")
    vi.advanceTimersByTime(2000)
    expect(document.querySelector(".zb-toast")).toBeNull()
  })

  it("新 toast 替换旧 toast,旧计时器不误删新 toast", () => {
    showUndoToast("旧", () => {})
    vi.advanceTimersByTime(3000)
    showUndoToast("新", () => {})
    expect(document.querySelectorAll(".zb-toast")).toHaveLength(1)
    expect(document.querySelector(".zb-toast")?.textContent).toContain("新")
    vi.advanceTimersByTime(2000)
    expect(document.querySelector(".zb-toast")).not.toBeNull()
    vi.advanceTimersByTime(3000)
    expect(document.querySelector(".zb-toast")).toBeNull()
  })
})
