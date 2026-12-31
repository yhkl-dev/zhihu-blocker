// 社区关键词折叠:命中词且未启用 AI 时的降级表现。
// 独立 attr,与 HIDDEN/AI 系列正交;开 AI 或关社区时由调用方全量清除。
import { isSuspicious } from "~src/heuristic"

export const COMMUNITY_COLLAPSED_ATTR = "data-zhihu-blocker-collapsed"
const TIP_CLASS = "zb-collapse-tip"
const EXPAND_CLASS = "zb-collapse-expand"

export function communityHit(
  text: string,
  communityPatterns: string[]
): string[] {
  return isSuspicious(text, communityPatterns).matches
}

function tipText(matches: string[]): string {
  return `已折叠:命中社区关键词「${matches.slice(0, 3).join("、")}」`
}

// 幂等:已有 attr 直接返回,防 mutation 回扫死循环;提示条只注入一次
export function collapseCard(el: Element, matches: string[]): void {
  if (el.hasAttribute(COMMUNITY_COLLAPSED_ATTR)) return
  el.setAttribute(COMMUNITY_COLLAPSED_ATTR, "1")
  if (el.querySelector(`.${TIP_CLASS}`)) return
  const tip = document.createElement("div")
  tip.className = TIP_CLASS
  const label = document.createElement("span")
  label.textContent = tipText(matches)
  const btn = document.createElement("button")
  btn.type = "button"
  btn.className = `zb-btn ${EXPAND_CLASS}`
  btn.textContent = "展开查看"
  btn.addEventListener("click", () => {
    expandCard(el)
    el.dispatchEvent(new CustomEvent("zb-collapse-expanded", { bubbles: true }))
  })
  tip.append(label, btn)
  const body = contentRoot(el)
  if (body && body.parentElement) {
    body.parentElement.insertBefore(tip, body)
  } else {
    el.prepend(tip)
  }
}

export function expandCard(el: Element): void {
  el.removeAttribute(COMMUNITY_COLLAPSED_ATTR)
  for (const tip of el.querySelectorAll(`.${TIP_CLASS}`)) tip.remove()
}

export function clearCommunityCollapse(root: ParentNode): void {
  for (const el of root.querySelectorAll(`[${COMMUNITY_COLLAPSED_ATTR}]`)) {
    el.removeAttribute(COMMUNITY_COLLAPSED_ATTR)
  }
  for (const tip of root.querySelectorAll(`.${TIP_CLASS}`)) tip.remove()
}

// 提示条插在正文前:回答卡取 itemprop 正文,评论取 CommentContent;取不到就 prepend
function contentRoot(el: Element): Element | null {
  return (
    el.querySelector('[itemprop="text"]') ??
    el.querySelector('[itemprop="articleBody"]') ??
    el.querySelector(".RichText") ??
    el.querySelector(".CommentContent")
  )
}