// 页面底部撤销 toast。挂 body,不在被隐藏的卡片里。
const TOAST_ATTR = "data-zhihu-blocker-toast"
const DEFAULT_DURATION_MS = 5000

let current: HTMLElement | null = null
let timer: ReturnType<typeof setTimeout> | null = null

function clearTimer(): void {
  if (timer !== null) {
    clearTimeout(timer)
    timer = null
  }
}

export function dismissToast(): void {
  clearTimer()
  current?.remove()
  current = null
}

export interface UndoToastOptions {
  durationMs?: number
}

export function showUndoToast(
  message: string,
  onUndo: () => Promise<void> | void,
  options: UndoToastOptions = {}
): void {
  dismissToast()
  const el = document.createElement("div")
  el.className = "zb-toast"
  el.setAttribute(TOAST_ATTR, "1")
  el.setAttribute("role", "status")

  const text = document.createElement("span")
  text.textContent = message

  const undo = document.createElement("button")
  undo.type = "button"
  undo.className = "zb-toast-undo"
  undo.textContent = "撤销"

  const dismiss = (): void => {
    if (current !== el) return
    dismissToast()
  }

  undo.addEventListener("click", (e) => {
    e.preventDefault()
    e.stopPropagation()
    if (undo.disabled) return
    undo.disabled = true
    undo.textContent = "撤销中…"
    clearTimer()
    const fail = (): void => {
      if (current !== el) return
      undo.disabled = false
      undo.textContent = "撤销失败"
      timer = setTimeout(dismiss, 2000)
    }
    let result: Promise<void> | void
    try {
      result = onUndo()
    } catch {
      fail()
      return
    }
    void Promise.resolve(result).then(dismiss).catch(fail)
  })

  el.append(text, undo)
  document.body.append(el)
  current = el
  timer = setTimeout(dismiss, options.durationMs ?? DEFAULT_DURATION_MS)
}
