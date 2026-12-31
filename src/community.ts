// 社区共享关键词:从仓库公共词库拉取,恰化后缓存 storage.local。
// 与用户私词(chrome.storage.sync 的 zbPatterns)完全分离存储,
// 合并只发生在 blocker 的内存打分参数上。唯一写者 = background SW。
// 拉取失败/坏结构/版本倒退一律保旧值:社区词库是可弃资源,不毒用户本地。
import { dedupePatterns } from "~src/storage"

export const COMMUNITY_KW_KEY = "zbCommunityKw"
export const COMMUNITY_LAST_ERROR_KEY = "zbCommunityLastError"
export const COMMUNITY_URL =
  "https://raw.githubusercontent.com/yhkl-dev/zhihu-blocker/main/community/blocklist.json"

export const MAX_COMMUNITY_PATTERNS = 500
export const MAX_COMMUNITY_PATTERN_LEN = 100

export interface CommunityKw {
  version: number
  updatedAt: string
  patterns: string[]
}

// 结构坏 → null(保旧值);内容坏(非法词条)只丢条目,消毒后空数组合法。
export function sanitizeCommunityKw(raw: unknown): CommunityKw | null {
  if (typeof raw !== "object" || raw === null) return null
  const o = raw as Record<string, unknown>
  if (
    !Number.isSafeInteger(o.version) ||
    (o.version as number) < 0 ||
    typeof o.updatedAt !== "string" ||
    Number.isNaN(Date.parse(o.updatedAt)) ||
    !Array.isArray(o.patterns)
  ) {
    return null
  }
  const patterns = dedupePatterns(
    o.patterns
      .filter((p): p is string => typeof p === "string")
      .map((p) => p.trim())
      .filter((p) => p !== "" && p.length <= MAX_COMMUNITY_PATTERN_LEN)
  ).slice(0, MAX_COMMUNITY_PATTERNS)
  return {
    version: o.version as number,
    updatedAt: (o.updatedAt as string).slice(0, 64),
    patterns
  }
}

// 远端版本比本地旧(仓库回滚)视为无效,调用方统一走保旧路径。
export function decideCommunityUpdate(
  cached: CommunityKw | null,
  remote: CommunityKw
): CommunityKw | null {
  if (cached && remote.version < cached.version) return null
  return remote
}

export function sanitizeStoredCommunityKw(raw: unknown): CommunityKw | null {
  return sanitizeCommunityKw(raw)
}

export async function loadCommunityKw(): Promise<CommunityKw | null> {
  const result = await chrome.storage.local.get(COMMUNITY_KW_KEY)
  const raw: unknown = result[COMMUNITY_KW_KEY]
  return raw === undefined ? null : sanitizeStoredCommunityKw(raw)
}

export async function fetchCommunityKw(): Promise<CommunityKw> {
  const res = await fetch(COMMUNITY_URL, { cache: "no-store" })
  if (!res.ok) throw new Error(`社区词库请求失败(http ${res.status})`)
  const raw: unknown = await res.json().catch(() => {
    throw new Error("社区词库不是合法 JSON")
  })
  const sanitized = sanitizeCommunityKw(raw)
  if (!sanitized) throw new Error("社区词库结构无效,保留本地旧词")
  return sanitized
}

// 唯一写入口:拉取 → 消毒 → 版本判定 → 有效才落 storage.local。
export async function refreshCommunityKw(): Promise<CommunityKw | null> {
  const [cached, remote] = await Promise.all([
    loadCommunityKw(),
    fetchCommunityKw()
  ])
  const next = decideCommunityUpdate(cached, remote)
  if (!next) return cached
  await chrome.storage.local.set({ [COMMUNITY_KW_KEY]: next })
  return next
}