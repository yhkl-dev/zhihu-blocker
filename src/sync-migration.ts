// 旧版本数据一次性迁移到 sync 新布局。
// 只在后台执行,本地 marker 防重复;只读兜底由各 loader 自己处理。
// 写成功后清旧 local key 与旧 sync blockedAuthors;写失败保留旧数据下次重试。
import {
  loadBlocklistStrict,
  mergeBlocked,
  sanitizeBlocklist,
  saveBlocklist
} from "~src/blocklist"
import {
  loadSamplesStrict,
  MAX_SAMPLES,
  sanitizeSamples,
  saveSamples
} from "~src/samples"
import { sigKey } from "~src/sig-key"
import {
  fitPatternsForSync,
  loadPatterns,
  sanitizePatterns,
  savePatterns
} from "~src/storage"
import { loadWhitelist, saveWhitelistKeys } from "~src/whitelist"

const MARKER_KEY = "zbSyncMigrated"
const LEGACY_LOCAL_KEYS = [
  "blockedAuthors",
  "aiSamples",
  "aiPatterns",
  "aiWhitelist"
]
const LEGACY_SYNC_BLOCKED = "blockedAuthors"

export async function migrateLegacyData(): Promise<void> {
  const marker = await chrome.storage.local.get(MARKER_KEY)
  if (marker[MARKER_KEY] === "1") return

  const [local, syncLegacy] = await Promise.all([
    chrome.storage.local.get(LEGACY_LOCAL_KEYS),
    chrome.storage.sync.get(LEGACY_SYNC_BLOCKED)
  ])

  const blockedLegacy = mergeBlocked(
    sanitizeBlocklist(local.blockedAuthors),
    sanitizeBlocklist(syncLegacy[LEGACY_SYNC_BLOCKED])
  )
  const whitelistLegacy = Array.isArray(local.aiWhitelist)
    ? (local.aiWhitelist as unknown[])
        .filter((x): x is string => typeof x === "string")
        .map(sigKey)
        .filter((k) => k !== "")
    : []
  const patternsLegacy =
    local.aiPatterns !== undefined ? sanitizePatterns(local.aiPatterns) : []
  const samplesLegacy =
    local.aiSamples !== undefined ? sanitizeSamples(local.aiSamples) : []

  const hasAnyLegacy =
    local.blockedAuthors !== undefined ||
    syncLegacy[LEGACY_SYNC_BLOCKED] !== undefined ||
    local.aiWhitelist !== undefined ||
    local.aiPatterns !== undefined ||
    local.aiSamples !== undefined
  if (!hasAnyLegacy) {
    await chrome.storage.local.set({ [MARKER_KEY]: "1" })
    return
  }

  if (blockedLegacy.length > 0) {
    const current = await loadBlocklistStrict()
    await saveBlocklist(mergeBlocked(current, blockedLegacy))
  }
  if (whitelistLegacy.length > 0) {
    const current = await loadWhitelist()
    await saveWhitelistKeys([...current, ...whitelistLegacy])
  }
  if (patternsLegacy.length > 0) {
    const current = await loadPatterns()
    await savePatterns(fitPatternsForSync([...current, ...patternsLegacy]))
  }
  if (samplesLegacy.length > 0) {
    const current = await loadSamplesStrict()
    const byId = new Map<string, (typeof samplesLegacy)[number]>()
    for (const s of [...current, ...samplesLegacy]) {
      if (!byId.has(s.id)) byId.set(s.id, s)
    }
    const merged = [...byId.values()]
      .sort((a, b) => b.ts - a.ts)
      .slice(0, MAX_SAMPLES)
    await saveSamples(merged)
  }

  await chrome.storage.local.remove(LEGACY_LOCAL_KEYS)
  if (syncLegacy[LEGACY_SYNC_BLOCKED] !== undefined) {
    await chrome.storage.sync.remove(LEGACY_SYNC_BLOCKED)
  }
  await chrome.storage.local.set({ [MARKER_KEY]: "1" })
}
