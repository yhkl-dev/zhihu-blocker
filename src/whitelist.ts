// 误判白名单:存签名键,跨端同步(chrome.storage.sync 单 key)。
// 旧版本把原始签名存 local,load 时只读兜底,写操作由后台迁移清理。
import { isSigKey, sigKey } from "~src/sig-key"
import { WHITELIST_KEY } from "~src/sync-keys"
import { storageItemBytes, WriteQueue } from "~src/sync-util"

const LEGACY_LOCAL_KEY = "aiWhitelist"
const MAX_WHITELIST = 500
const MAX_ITEM_BYTES = 8000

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

const queue = new WriteQueue()

export async function loadWhitelist(): Promise<string[]> {
  const sync = await chrome.storage.sync.get(WHITELIST_KEY)
  const value: unknown = sync[WHITELIST_KEY]
  if (value !== undefined) return sanitizeWhitelistKeys(value)
  // 迁移前兜底:读旧 local 原始签名,只读不写
  const local = await chrome.storage.local.get(LEGACY_LOCAL_KEY)
  return rawSigsToKeys(local[LEGACY_LOCAL_KEY])
}

async function doSaveKeys(list: string[]): Promise<string[]> {
  const next = sanitizeWhitelistKeys(list)
  if (storageItemBytes(WHITELIST_KEY, next) > MAX_ITEM_BYTES) {
    throw new Error("白名单超出同步容量上限")
  }
  await chrome.storage.sync.set({ [WHITELIST_KEY]: next })
  return next
}

export function saveWhitelistKeys(list: string[]): Promise<string[]> {
  return queue.run(() => doSaveKeys(list))
}

export function saveWhitelistRaw(list: string[]): Promise<string[]> {
  return queue.run(() => doSaveKeys(rawSigsToKeys(list)))
}

export function addWhitelist(rawSig: string): Promise<string[]> {
  const key = sigKey(rawSig)
  return queue.run(async () => {
    const list = await loadWhitelist()
    if (key === "" || list.includes(key)) return list
    return doSaveKeys([...list, key])
  })
}

export function removeWhitelist(rawSig: string): Promise<string[]> {
  const key = sigKey(rawSig)
  return queue.run(async () => {
    const list = await loadWhitelist()
    if (key === "" || !list.includes(key)) return list
    return doSaveKeys(list.filter((x) => x !== key))
  })
}
