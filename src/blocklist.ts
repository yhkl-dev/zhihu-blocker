// 作者黑名单。跨端同步:chrome.storage.sync 分页存储(单页 key+值 ≤ 8KB)。
// 签名存哈希键(sigKey),名字截断;超总预算/上限从最旧淘汰。
// 旧版本存 local 的原始数据只读兜底,由后台迁移合并清理。
import { isSigKey, sigKey } from "~src/sig-key"
import { BLOCKED_PREFIX } from "~src/sync-keys"
import { storageItemBytes, WriteQueue } from "~src/sync-util"

export interface BlockedAuthor {
  id: string
  name: string
  /** 正文签名哈希键(见 sig-key.ts) */
  sigKey?: string
}

export interface BlockedAuthorInput {
  id: string
  name: string
  /** 原始正文签名,写入时转 sigKey */
  sig?: string
}

export const MAX_BLOCKED = 500
const MAX_NAME_LEN = 32
const INDEX_KEY = "zbBlockedIndex"
const PAGE_KEY_PREFIX = `${BLOCKED_PREFIX}:`
const PAGE_LIMIT = 7900
const TOTAL_BUDGET = 35_000
const LEGACY_LOCAL_KEY = "blockedAuthors"
// 更早版本曾把黑名单放 sync 的 blockedAuthors,只读兜底并在迁移时清理
const LEGACY_SYNC_KEY = "blockedAuthors"

type BlockedTuple = [string, string] | [string, string, string]

interface Pages {
  indexPresent: boolean
  indices: number[]
  map: Map<number, BlockedAuthor[]>
}

function pageKey(index: number): string {
  return `${PAGE_KEY_PREFIX}${index}`
}

function clipName(name: string): string {
  return name.length <= MAX_NAME_LEN
    ? name
    : Array.from(name).slice(0, MAX_NAME_LEN).join("")
}

function sanitizeEntry(v: unknown): BlockedAuthor | null {
  if (Array.isArray(v)) {
    if (typeof v[0] !== "string" || v[0] === "") return null
    const name = typeof v[1] === "string" ? clipName(v[1]) : ""
    const key = isSigKey(v[2]) ? v[2] : undefined
    return key ? { id: v[0], name, sigKey: key } : { id: v[0], name }
  }
  if (typeof v !== "object" || v === null) return null
  const o = v as Record<string, unknown>
  if (typeof o.id !== "string" || o.id === "") return null
  if (typeof o.name !== "string") return null
  const name = clipName(o.name)
  let key: string | undefined
  if (isSigKey(o.sigKey)) key = o.sigKey
  else if (typeof o.sig === "string" && o.sig !== "") {
    const computed = sigKey(o.sig)
    if (computed !== "") key = computed
  }
  return key ? { id: o.id, name, sigKey: key } : { id: o.id, name }
}

export function sanitizeBlocklist(raw: unknown): BlockedAuthor[] {
  if (!Array.isArray(raw)) return []
  const out: BlockedAuthor[] = []
  for (const item of raw) {
    const entry = sanitizeEntry(item)
    if (entry) out.push(entry)
  }
  return out.slice(-MAX_BLOCKED)
}

function normalizeInput(input: BlockedAuthorInput): BlockedAuthor {
  const id = input.id.trim()
  if (id === "") throw new Error("作者 ID 为空")
  const name = clipName(input.name ?? "")
  const key = input.sig ? sigKey(input.sig) : ""
  return key ? { id, name, sigKey: key } : { id, name }
}

function toTuple(a: BlockedAuthor): BlockedTuple {
  return a.sigKey ? [a.id, a.name, a.sigKey] : [a.id, a.name]
}

function pageValue(page: BlockedAuthor[]): BlockedTuple[] {
  return page.map(toTuple)
}

function pageBytes(index: number, page: BlockedAuthor[]): number {
  return storageItemBytes(pageKey(index), pageValue(page))
}

function totalBytes(
  indices: number[],
  map: Map<number, BlockedAuthor[]>
): number {
  let total = 0
  for (const i of indices) total += pageBytes(i, map.get(i) ?? [])
  return total
}

function flatten(
  indices: number[],
  map: Map<number, BlockedAuthor[]>
): BlockedAuthor[] {
  const out: BlockedAuthor[] = []
  for (const i of indices) out.push(...(map.get(i) ?? []))
  return out
}

function parsePage(raw: unknown): BlockedAuthor[] {
  if (!Array.isArray(raw)) return []
  const out: BlockedAuthor[] = []
  for (const item of raw) {
    const entry = sanitizeEntry(item)
    if (entry) out.push(entry)
  }
  return out
}

function sanitizeIndices(raw: unknown): number[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<number>()
  const out: number[] = []
  for (const x of raw) {
    if (typeof x !== "number" || !Number.isInteger(x) || x < 0) continue
    if (seen.has(x)) continue
    seen.add(x)
    out.push(x)
  }
  return out.sort((a, b) => a - b)
}

async function readIndex(): Promise<{ present: boolean; indices: number[] }> {
  const r = await chrome.storage.sync.get(INDEX_KEY)
  const raw: unknown = r[INDEX_KEY]
  if (raw === undefined) return { present: false, indices: [] }
  return { present: true, indices: sanitizeIndices(raw) }
}

async function readPages(strict = false): Promise<Pages> {
  const { present, indices } = await readIndex()
  const map = new Map<number, BlockedAuthor[]>()
  if (!present || indices.length === 0) {
    return { indexPresent: present, indices, map }
  }
  const keys = indices.map(pageKey)
  const res = await chrome.storage.sync.get(keys)
  for (const i of indices) {
    const raw: unknown = res[pageKey(i)]
    if (raw === undefined) {
      // 跨设备同步可能先到索引后到页;写操作必须等全,不能把缺页当空页覆盖
      if (strict) throw new Error("同步数据未就绪,请稍后重试")
      map.set(i, [])
    } else {
      map.set(i, parsePage(raw))
    }
  }
  return { indexPresent: present, indices, map }
}

async function legacyFallback(): Promise<BlockedAuthor[]> {
  const [local, sync] = await Promise.all([
    chrome.storage.local.get(LEGACY_LOCAL_KEY),
    chrome.storage.sync.get(LEGACY_SYNC_KEY)
  ])
  const localList = sanitizeBlocklist(local[LEGACY_LOCAL_KEY])
  const syncList = sanitizeBlocklist(sync[LEGACY_SYNC_KEY])
  return mergeBlocked(localList, syncList)
}

export function mergeBlocked(
  first: BlockedAuthor[],
  second: BlockedAuthor[]
): BlockedAuthor[] {
  const out: BlockedAuthor[] = []
  const ids = new Set<string>()
  const keys = new Set<string>()
  for (const a of [...first, ...second]) {
    if (ids.has(a.id)) continue
    if (a.sigKey && keys.has(a.sigKey)) continue
    ids.add(a.id)
    if (a.sigKey) keys.add(a.sigKey)
    out.push(a)
  }
  return out.slice(-MAX_BLOCKED)
}

function buildPages(list: BlockedAuthor[]): Pages {
  const map = new Map<number, BlockedAuthor[]>()
  const indices: number[] = []
  let index = 0
  let page: BlockedAuthor[] = []
  for (const entry of list) {
    const candidate = [...page, entry]
    if (page.length > 0 && pageBytes(index, candidate) > PAGE_LIMIT) {
      map.set(index, page)
      indices.push(index)
      index++
      page = [entry]
    } else {
      page = candidate
    }
  }
  if (page.length > 0) {
    map.set(index, page)
    indices.push(index)
  }
  return { indexPresent: true, indices, map }
}

function evictOldest(
  indices: number[],
  map: Map<number, BlockedAuthor[]>
): boolean {
  for (let pos = 0; pos < indices.length; pos++) {
    const idx = indices[pos]
    const page = map.get(idx)
    if (!page || page.length === 0) continue
    const rest = page.slice(1)
    if (rest.length === 0) {
      map.delete(idx)
      indices.splice(pos, 1)
    } else {
      map.set(idx, rest)
    }
    return true
  }
  return false
}

function trimToLimits(
  indices: number[],
  map: Map<number, BlockedAuthor[]>
): void {
  for (;;) {
    const count = flatten(indices, map).length
    const overBudget = totalBytes(indices, map) > TOTAL_BUDGET
    if (count <= MAX_BLOCKED && !overBudget) return
    if (!evictOldest(indices, map)) return
  }
}

const queue = new WriteQueue()

export async function loadBlocklist(): Promise<BlockedAuthor[]> {
  const pages = await readPages()
  if (pages.indexPresent) return flatten(pages.indices, pages.map)
  return legacyFallback()
}

// 迁移/写操作用:索引列出但分页未到齐时拒绝基于残缺数据合并
export async function loadBlocklistStrict(): Promise<BlockedAuthor[]> {
  const pages = await readPages(true)
  if (pages.indexPresent) return flatten(pages.indices, pages.map)
  return legacyFallback()
}

async function doReplaceAll(list: BlockedAuthor[]): Promise<BlockedAuthor[]> {
  const sanitized = sanitizeBlocklist(list).slice(-MAX_BLOCKED)
  const built = buildPages(sanitized)
  trimToLimits(built.indices, built.map)
  const next = flatten(built.indices, built.map)
  const old = await readIndex()
  const items: Record<string, unknown> = { [INDEX_KEY]: built.indices }
  for (const i of built.indices) {
    items[pageKey(i)] = pageValue(built.map.get(i) ?? [])
  }
  try {
    await chrome.storage.sync.set(items)
  } catch (e) {
    throw new Error(
      `同步写入失败:${e instanceof Error ? e.message : "未知错误"}`
    )
  }
  const stale = old.indices
    .filter((i) => !built.indices.includes(i))
    .map(pageKey)
  if (stale.length > 0) await chrome.storage.sync.remove(stale)
  return next
}

export function addBlocked(
  input: BlockedAuthorInput
): Promise<BlockedAuthor[]> {
  return queue.run(async () => {
    const entry = normalizeInput(input)
    const pages = await readPages(true)
    const base = pages.indexPresent
      ? flatten(pages.indices, pages.map)
      : await legacyFallback()
    const dup =
      base.some((a) => a.id === entry.id) ||
      (entry.sigKey !== undefined &&
        base.some((a) => a.sigKey === entry.sigKey))
    if (dup) return base
    const merged = [...base, entry]
    let indices: number[]
    const map = new Map<number, BlockedAuthor[]>()
    if (!pages.indexPresent && base.length > 0) {
      // 旧 local 数据首次写入:整体打包成新分页
      const built = buildPages(merged)
      indices = built.indices
      for (const [k, v] of built.map) map.set(k, v)
    } else if (pages.indexPresent) {
      indices = [...pages.indices]
      for (const [k, v] of pages.map) map.set(k, v)
      const lastIdx = indices.length > 0 ? indices[indices.length - 1] : null
      const last = lastIdx !== null ? (map.get(lastIdx) ?? []) : []
      if (
        lastIdx !== null &&
        pageBytes(lastIdx, [...last, entry]) <= PAGE_LIMIT
      ) {
        map.set(lastIdx, [...last, entry])
      } else {
        const nextIdx = lastIdx === null ? 0 : lastIdx + 1
        indices.push(nextIdx)
        map.set(nextIdx, [entry])
      }
    } else {
      indices = [0]
      map.set(0, [entry])
    }
    trimToLimits(indices, map)
    const next = flatten(indices, map)
    const items: Record<string, unknown> = {}
    if (
      !pages.indexPresent ||
      JSON.stringify(indices) !== JSON.stringify(pages.indices)
    ) {
      items[INDEX_KEY] = indices
    }
    for (const i of indices) {
      const val = pageValue(map.get(i) ?? [])
      const oldVal = pages.indexPresent
        ? pages.map.has(i)
          ? pageValue(pages.map.get(i) ?? [])
          : undefined
        : undefined
      if (
        oldVal === undefined ||
        JSON.stringify(oldVal) !== JSON.stringify(val)
      ) {
        items[pageKey(i)] = val
      }
    }
    try {
      if (Object.keys(items).length > 0) {
        await chrome.storage.sync.set(items)
      }
    } catch (e) {
      throw new Error(
        `同步写入失败:${e instanceof Error ? e.message : "未知错误"}`
      )
    }
    const stale = pages.indices.filter((i) => !indices.includes(i)).map(pageKey)
    if (stale.length > 0) await chrome.storage.sync.remove(stale)
    return next
  })
}

export function removeBlocked(id: string): Promise<BlockedAuthor[]> {
  return queue.run(async () => {
    const pages = await readPages(true)
    const list = pages.indexPresent
      ? flatten(pages.indices, pages.map)
      : await legacyFallback()
    const next = list.filter((a) => a.id !== id)
    if (next.length === list.length) return list
    return doReplaceAll(next)
  })
}

export function clearBlocklist(): Promise<BlockedAuthor[]> {
  return queue.run(() => doReplaceAll([]))
}

export function saveBlocklist(list: BlockedAuthor[]): Promise<BlockedAuthor[]> {
  return queue.run(() => doReplaceAll(list))
}

export function toIdSet(list: BlockedAuthor[]): Set<string> {
  return new Set(list.map((a) => a.id))
}

export function toSigKeySet(list: BlockedAuthor[]): Set<string> {
  return new Set(list.map((a) => a.sigKey).filter((s): s is string => !!s))
}
