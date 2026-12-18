// chrome.storage.sync 里各数据集的 key 及变更判定。
// config 单独由 storage.ts 管理;这里只管跨端同步的用户数据。
export const WHITELIST_KEY = "zbWhitelist"
export const PATTERNS_KEY = "zbPatterns"
export const BLOCKED_PREFIX = "zbBlocked"
export const SAMPLES_PREFIX = "zbSamples:"
export const SAMPLES_META_KEY = "zbSamplesMeta"

function isSyncArea(area: string): boolean {
  return area === "sync"
}

export function isDataChange(
  changes: Record<string, unknown>,
  area: string
): boolean {
  if (!isSyncArea(area)) return false
  return Object.keys(changes).some(
    (k) =>
      k === WHITELIST_KEY || k === PATTERNS_KEY || k.startsWith(BLOCKED_PREFIX)
  )
}

export function isSamplesChange(
  changes: Record<string, unknown>,
  area: string
): boolean {
  if (!isSyncArea(area)) return false
  return Object.keys(changes).some(
    (k) => k === SAMPLES_META_KEY || k.startsWith(SAMPLES_PREFIX)
  )
}
