// 误判白名单:存签名键,跨端同步(chrome.storage.sync 单 key)。
// 旧版本把原始签名存 local,load 时只读兜底,写操作由后台迁移清理。
// 展示用预览只存 local,不进 sync 预算;sync 数据始终只是 key 数组。
import { clipPreview } from "~src/preview"
import { isSigKey, sigKey } from "~src/sig-key"
import { WHITELIST_KEY } from "~src/sync-keys"
import { storageItemBytes, WriteQueue } from "~src/sync-util"

const LEGACY_LOCAL_KEY = "aiWhitelist"
export const WHITELIST_META_KEY = "zbWhitelistMeta"
const MAX_WHITELIST = 500
const MAX_ITEM_BYTES = 8000

export interface WhitelistMetaEntry {
  p: string
  ts: number
}

export interface WhitelistEntry {
  key: string
  preview: string
  ts: number
}

export function sanitizeWhitelist(raw: unknown): string[] {
  return Array.isArray(raw)
    ? raw.filter((x): x is string => typeof x === "string")
    : []
}

export function sanitizeWhitelistKeys(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const out: string[] = []
  const seen = new Set<string>()
  for (const x of raw) {
    if (!isSigKey(x) || seen.has(x)) continue
    seen.add(x)
    out.push(x)
  }
  return out.slice(-MAX_WHITELIST)
}

function rawSigsToKeys(raw: unknown): string[] {
  const keys: string[] = []
  const seen = new Set<string>()
  for (const s of sanitizeWhitelist(raw)) {
    const k = sigKey(s)
    if (k === "" || seen.has(k)) continue
    seen.add(k)
    keys.push(k)
  }
  return keys.slice(-MAX_WHITELIST)
}

function sanitizeMeta(raw: unknown): Record<string, WhitelistMetaEntry> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {}
  const out: Record<string, WhitelistMetaEntry> = {}
  for (const [key, value] of Object.entries(raw)) {
    if (!isSigKey(key)) continue
    if (typeof value !== "object" || value === null) continue
    const o = value as Record<string, unknown>
    if (typeof o.p !== "string") continue
    if (typeof o.ts !== "number" || !Number.isFinite(o.ts)) continue
    out[key] = { p: clipPreview(o.p), ts: o.ts }
  }
  return out
}

async function loadMeta(): Promise<Record<string, WhitelistMetaEntry>> {
  const r = await chrome.storage.local.get(WHITELIST_META_KEY)
  return sanitizeMeta(r[WHITELIST_META_KEY])
}

async function saveMeta(
  meta: Record<string, WhitelistMetaEntry>
): Promise<void> {
  await chrome.storage.local.set({ [WHITELIST_META_KEY]: meta })
}

function sameMeta(
  a: Record<string, WhitelistMetaEntry>,
  b: Record<string, WhitelistMetaEntry>
): boolean {
  const ak = Object.keys(a)
  const bk = Object.keys(b)
  if (ak.length !== bk.length) return false
  for (const k of ak) {
    const x = a[k]
    const y = b[k]
    if (!y || x.p !== y.p || x.ts !== y.ts) return false
  }
  return true
}

// 清理不在白名单里的孤儿预览。纯展示数据,写失败不影响白名单本身
async function pruneMeta(keys: string[]): Promise<void> {
  const current = await loadMeta()
  const next: Record<string, WhitelistMetaEntry> = {}
  for (const key of keys) {
    if (current[key]) next[key] = current[key]
  }
  if (sameMeta(current, next)) return
  try {
    await saveMeta(next)
  } catch {
    // 预览丢失只会退化成显示 key,不影响误判白名单功能
  }
}

const queue = new WriteQueue()

export async function loadWhitelist(): Promise<string[]> {
  const sync = await chrome.storage.sync.get(WHITELIST_KEY)
  const value: unknown = sync[WHITELIST_KEY]
  if (value !== undefined) return sanitizeWhitelistKeys(value)
  // 迁移前兜底:读旧 local 原始签名,只读不写
  const local = await chrome.storage.local.get(LEGACY_LOCAL_KEY)
  return rawSigsToKeys(local[LEGACY_LOCAL_KEY])
}

export async function loadWhitelistEntries(): Promise<WhitelistEntry[]> {
  const [keys, meta] = await Promise.all([loadWhitelist(), loadMeta()])
  return keys.map((key) => {
    const m = meta[key]
    return { key, preview: m?.p ?? "", ts: m?.ts ?? 0 }
  })
}

async function doSaveKeys(list: string[]): Promise<string[]> {
  const next = sanitizeWhitelistKeys(list)
  if (storageItemBytes(WHITELIST_KEY, next) > MAX_ITEM_BYTES) {
    throw new Error("白名单超出同步容量上限")
  }
  await chrome.storage.sync.set({ [WHITELIST_KEY]: next })
  await pruneMeta(next)
  return next
}

export function saveWhitelistKeys(list: string[]): Promise<string[]> {
  return queue.run(() => doSaveKeys(list))
}

export function saveWhitelistRaw(list: string[]): Promise<string[]> {
  return queue.run(() => doSaveKeys(rawSigsToKeys(list)))
}

async function dropKey(key: string): Promise<string[]> {
  const list = await loadWhitelist()
  if (key === "" || !list.includes(key)) return list
  return doSaveKeys(list.filter((x) => x !== key))
}

export function addWhitelist(
  rawSig: string,
  preview?: string
): Promise<string[]> {
  const key = sigKey(rawSig)
  return queue.run(async () => {
    const list = await loadWhitelist()
    if (key === "") return list
    const next = await doSaveKeys(list.includes(key) ? list : [...list, key])
    const p = clipPreview(preview ?? "")
    if (p !== "" && next.includes(key)) {
      try {
        const meta = await loadMeta()
        meta[key] = { p, ts: Date.now() }
        await saveMeta(meta)
      } catch {
        // 同上:预览写失败不阻断白名单
      }
    }
    return next
  })
}

export function removeWhitelist(rawSig: string): Promise<string[]> {
  const key = sigKey(rawSig)
  return queue.run(() => dropKey(key))
}

export function removeWhitelistByKey(key: string): Promise<string[]> {
  return queue.run(() => dropKey(isSigKey(key) ? key : ""))
}
