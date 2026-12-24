// 规则健康检查:统计当前页每条规则命中数,结合页面类型判断疑似失效。
// 知乎类名混淆/改版时选择器静默失效,靠这里发现。
import { RULES, type Rule } from "~src/rules"

export type PageKind =
  "home" | "question" | "search" | "profile" | "article" | "other"

export const PAGE_LABELS: Record<PageKind, string> = {
  home: "首页",
  question: "问题页",
  search: "搜索页",
  profile: "用户主页",
  article: "专栏/文章页",
  other: "其他页面"
}

export type RuleHealthStatus =
  "ok" | "missing" | "empty" | "not-applicable" | "disabled"

export interface RuleHealth {
  id: string
  label: string
  enabled: boolean
  hits: number
  status: RuleHealthStatus
}

export interface RuleHealthResponse {
  path: string
  pageKind: PageKind
  rules: RuleHealth[]
}

interface LocationLike {
  hostname: string
  pathname: string
}

// 页面类型只用于给"本页应有"的规则下结论;未知页面一律 not-applicable 免误报
export function detectPageKind(loc: LocationLike): PageKind {
  if (loc.hostname.startsWith("zhuanlan.")) return "article"
  if (loc.pathname === "/" || loc.pathname === "") return "home"
  if (loc.pathname.startsWith("/question/")) return "question"
  if (loc.pathname.startsWith("/search")) return "search"
  if (loc.pathname.startsWith("/people/")) return "profile"
  if (/^\/p\/\d+/.test(loc.pathname)) return "article"
  return "other"
}

type Expectation = "required" | "optional"

// required:模块正常必存在,0 命中 = 疑似选择器失效
// optional:广告类可能本页未加载,0 命中只提示未出现
const PAGE_EXPECTATIONS: Partial<
  Record<PageKind, Record<string, Expectation>>
> = {
  home: {
    "home-sidebar": "required",
    "creator-center": "required",
    "trending-search": "required",
    "salt-author": "required",
    "paid-consult": "required",
    "recommend-follow": "required",
    "feed-ad-card": "optional",
    "feed-top-banner": "optional"
  },
  question: {
    "question-sidebar": "required",
    "home-sidebar": "required",
    "creator-center": "required",
    "trending-search": "optional"
  },
  search: {
    "home-sidebar": "required",
    "trending-search": "optional"
  },
  profile: {
    "home-sidebar": "required",
    "trending-search": "optional"
  }
}

function countHits(doc: ParentNode, rule: Rule): number {
  let hits = 0
  for (const el of doc.querySelectorAll(rule.selector)) {
    if (!rule.text || el.textContent?.includes(rule.text) === true) hits++
  }
  return hits
}

function statusFor(
  rule: Rule,
  enabled: boolean,
  hits: number,
  pageKind: PageKind
): RuleHealthStatus {
  if (!enabled) return "disabled"
  if (hits > 0) return "ok"
  const expectation = PAGE_EXPECTATIONS[pageKind]?.[rule.id]
  if (expectation === "required") return "missing"
  if (expectation === "optional") return "empty"
  return "not-applicable"
}

export function collectRuleHealth(
  doc: ParentNode,
  activeIds: ReadonlySet<string>,
  pageKind: PageKind = "other"
): RuleHealth[] {
  return RULES.map((rule) => {
    const enabled = activeIds.has(rule.id)
    const hits = countHits(doc, rule)
    return {
      id: rule.id,
      label: rule.label,
      enabled,
      hits,
      status: statusFor(rule, enabled, hits, pageKind)
    }
  })
}
