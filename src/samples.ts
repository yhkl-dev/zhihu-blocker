// few-shot 样本库。用户标注软广/非软广,注入 LLM prompt 提准度。
// 跨端同步:chrome.storage.sync 压缩分块快照(单数据集,带清单校验)。
// 样本正文截断到 MAX_SAMPLE_TEXT 字:LLM 只用前 600 字,存全文白占配额。
import { hash53 } from "~src/sig-key"
import { SAMPLES_META_KEY, SAMPLES_PREFIX } from "~src/sync-keys"
import {
  compressToBase64,
  decompressFromBase64,
  getDeviceId,
  WriteQueue
} from "~src/sync-util"

export interface Sample {
  id: string
  text: string
  label: "ad" | "notad"
  note?: string
  ts: number
}

export const MAX_SAMPLE_TEXT = 600
export const MAX_SAMPLES = 50
const MAX_NOTE_TEXT = 200
const LEGACY_LOCAL_KEY = "aiSamples"
const OWN_GENS_KEY = "zbSamplesOwnGens"

const META_VERSION = 1
const CHUNK_SIZE = 6000
// 编码后 base64 总长上限;sync 总配额 100KB。写新代时最多同时存在
// 当前 meta 代 + 新代两份,24KB×2 + 其它数据集预算(35+8+7.5KB)仍留余量
const PAYLOAD_BUDGET = 24_000
const MAX_CHUNKS = 20
const MAX_B64_LEN = 100_000
const RETRY_DELAYS = [400, 1200, 3000]
const STRICT_RETRY_DELAY_MS = 200

interface SamplesMeta {
  v: typeof META_VERSION
  gen: string
  chunks: number
  len: number
  sum: string
  enc: "d" | "r"
  device: string
}

interface OwnGen {
  gen: string
  chunks: number
}

function clipText(text: string): string {
  if (text.length <= MAX_SAMPLE_TEXT) return text
  return Array.from(text).slice(0, MAX_SAMPLE_TEXT).join("")
}

function isSample(v: unknown): v is Sample {
  if (typeof v !== "object" || v === null) return false
  const o = v as Record<string, unknown>
  return (
    typeof o.id === "string" &&
    typeof o.text === "string" &&
    (o.label === "ad" || o.label === "notad") &&
    (o.note === undefined || typeof o.note === "string") &&
    typeof o.ts === "number" &&
    Number.isFinite(o.ts)
  )
}

function normalizeSample(s: Sample): Sample {
  return {
    ...s,
    text: clipText(s.text),
    ...(s.note !== undefined ? { note: s.note.slice(0, MAX_NOTE_TEXT) } : {})
  }
}

export function sanitizeSamples(raw: unknown): Sample[] {
  return Array.isArray(raw)
    ? raw.filter(isSample).map(normalizeSample).slice(0, MAX_SAMPLES)
    : []
}

function chunkKey(gen: string, index: number): string {
  return `${SAMPLES_PREFIX}${gen}:${index}`
}

function isMeta(v: unknown): v is SamplesMeta {
  if (typeof v !== "object" || v === null) return false
  const o = v as Record<string, unknown>
  return (
    o.v === META_VERSION &&
    typeof o.gen === "string" &&
    /^[0-9a-z]{1,20}-[0-9a-z]{1,12}$/.test(o.gen) &&
    typeof o.chunks === "number" &&
    Number.isInteger(o.chunks) &&
    o.chunks >= 1 &&
    o.chunks <= MAX_CHUNKS &&
    typeof o.len === "number" &&
    Number.isInteger(o.len) &&
    o.len > 0 &&
    o.len <= MAX_B64_LEN &&
    typeof o.sum === "string" &&
    o.sum.length <= 16 &&
    (o.enc === "d" || o.enc === "r") &&
    typeof o.device === "string" &&
    o.device.length <= 64
  )
}

function metaCacheKey(meta: SamplesMeta): string {
  return `${meta.gen}:${meta.len}:${meta.sum}`
}

let cache: { key: string; samples: Sample[] } | null = null
let retryTimer: ReturnType<typeof setTimeout> | null = null
let retryAttempt = 0

function stopRetry(): void {
  if (retryTimer !== null) {
    clearTimeout(retryTimer)
    retryTimer = null
  }
  retryAttempt = 0
}

function scheduleRetry(): void {
  if (retryTimer !== null || retryAttempt >= RETRY_DELAYS.length) return
  const delay = RETRY_DELAYS[retryAttempt++]
  retryTimer = setTimeout(() => {
    retryTimer = null
    void loadSamples()
  }, delay)
  ;(retryTimer as { unref?: () => void }).unref?.()
}

async function readMeta(): Promise<SamplesMeta | null> {
  const r = await chrome.storage.sync.get(SAMPLES_META_KEY)
  const raw: unknown = r[SAMPLES_META_KEY]
  return isMeta(raw) ? raw : null
}

async function decodeMeta(meta: SamplesMeta): Promise<Sample[]> {
  const keys = Array.from({ length: meta.chunks }, (_, i) =>
    chunkKey(meta.gen, i)
  )
  const r = await chrome.storage.sync.get(keys)
  let b64 = ""
  for (const k of keys) {
    const part = r[k]
    if (typeof part !== "string") throw new Error("样本分块缺失")
    b64 += part
  }
  if (b64.length !== meta.len) throw new Error("样本数据长度不符")
  if (hash53(b64).toString(36) !== meta.sum) throw new Error("样本数据校验失败")
  const json = await decompressFromBase64(b64, meta.enc)
  const parsed: unknown = JSON.parse(json)
  if (!Array.isArray(parsed)) throw new Error("样本数据格式错误")
  return sanitizeSamples(parsed)
}

function isOwnGen(v: unknown): v is OwnGen {
  if (typeof v !== "object" || v === null) return false
  const o = v as Record<string, unknown>
  return (
    typeof o.gen === "string" &&
    /^[0-9a-z]{1,20}-[0-9a-z]{1,12}$/.test(o.gen) &&
    typeof o.chunks === "number" &&
    Number.isInteger(o.chunks) &&
    o.chunks >= 1 &&
    o.chunks <= MAX_CHUNKS
  )
}

async function readOwnGens(): Promise<OwnGen[]> {
  const r = await chrome.storage.local.get(OWN_GENS_KEY)
  const raw: unknown = r[OWN_GENS_KEY]
  return Array.isArray(raw) ? raw.filter(isOwnGen) : []
}

function genChunkKeys(gens: OwnGen[]): string[] {
  const keys: string[] = []
  for (const g of gens) {
    for (let i = 0; i < g.chunks; i++) keys.push(chunkKey(g.gen, i))
  }
  return keys
}

async function legacyLocalSamples(): Promise<Sample[]> {
  const r = await chrome.storage.local.get(LEGACY_LOCAL_KEY)
  return sanitizeSamples(r[LEGACY_LOCAL_KEY])
}

export async function loadSamples(): Promise<Sample[]> {
  const meta = await readMeta()
  if (!meta) return legacyLocalSamples()
  const key = metaCacheKey(meta)
  if (cache && cache.key === key) return cache.samples
  try {
    const samples = await decodeMeta(meta)
    cache = { key, samples }
    stopRetry()
    return samples
  } catch {
    // 跨设备同步可能先到清单后到分块,保留上次有效快照并稍后重试
    scheduleRetry()
    if (cache) return cache.samples
    return legacyLocalSamples()
  }
}

// 写操作/迁移专用:必须拿到校验通过的最新快照,否则拒绝写入避免用旧/空数据覆盖远端
export async function loadSamplesStrict(): Promise<Sample[]> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const meta = await readMeta()
    if (!meta) return legacyLocalSamples()
    try {
      const samples = await decodeMeta(meta)
      cache = { key: metaCacheKey(meta), samples }
      stopRetry()
      return samples
    } catch (e) {
      if (attempt === 0) {
        await new Promise((resolve) =>
          setTimeout(resolve, STRICT_RETRY_DELAY_MS)
        )
      } else {
        throw new Error(
          `同步数据未就绪,请稍后重试(${e instanceof Error ? e.message : "校验失败"})`
        )
      }
    }
  }
  throw new Error("同步数据未就绪,请稍后重试")
}

async function cleanupChunks(
  newGen: string,
  prevGen: string | null
): Promise<void> {
  try {
    const all = await chrome.storage.sync.get(null)
    const now = Date.now()
    const stale: string[] = []
    for (const k of Object.keys(all)) {
      if (!k.startsWith(SAMPLES_PREFIX)) continue
      const rest = k.slice(SAMPLES_PREFIX.length)
      const sep = rest.lastIndexOf(":")
      if (sep <= 0) continue
      const gen = rest.slice(0, sep)
      if (gen === newGen || gen === prevGen) continue
      const ts = parseInt(gen.split("-")[0], 36)
      // 只清超过 10 分钟的旧代分块,避免误删另一台设备正在写的新代
      if (!Number.isFinite(ts) || now - ts > 10 * 60 * 1000) stale.push(k)
    }
    if (stale.length > 0) await chrome.storage.sync.remove(stale)
  } catch {
    // 清理失败不影响主流程
  }
}

async function writeSamplesCore(list: Sample[]): Promise<Sample[]> {
  let next = sanitizeSamples(list)
  let encoded = await compressToBase64(JSON.stringify(next))
  // 超预算从最旧(数组尾部)裁样本,直到能放进 sync 配额
  while (next.length > 0 && encoded.b64.length > PAYLOAD_BUDGET) {
    next = next.slice(0, -1)
    encoded = await compressToBase64(JSON.stringify(next))
  }
  if (encoded.b64.length > PAYLOAD_BUDGET) {
    throw new Error("同步样本超出容量上限")
  }
  const device = await getDeviceId()
  const gen = `${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 8)}`
  const chunks: string[] = []
  for (let i = 0; i < encoded.b64.length; i += CHUNK_SIZE) {
    chunks.push(encoded.b64.slice(i, i + CHUNK_SIZE))
  }
  const meta: SamplesMeta = {
    v: META_VERSION,
    gen,
    chunks: chunks.length,
    len: encoded.b64.length,
    sum: hash53(encoded.b64).toString(36),
    enc: encoded.enc,
    device
  }
  const oldMeta = await readMeta().catch(() => null)
  // 本机旧代分块在写新代前先删:否则新旧两代叠加会撑爆 sync 配额。
  // 只删本机记录的旧代,别台设备刚写的新代留给 cleanupChunks 按时间清理。
  const ownGens = await readOwnGens().catch(() => [])
  const keepGen = oldMeta?.gen ?? null
  const staleOwn = ownGens.filter((g) => g.gen !== keepGen)
  if (staleOwn.length > 0) {
    try {
      const keys = genChunkKeys(staleOwn)
      if (keys.length > 0) await chrome.storage.sync.remove(keys)
    } catch {
      // 删除失败不阻断写入;后面 set 若超配额会抛错提示
    }
  }
  const items: Record<string, string | SamplesMeta> = {
    [SAMPLES_META_KEY]: meta
  }
  chunks.forEach((chunk, i) => {
    items[chunkKey(gen, i)] = chunk
  })
  try {
    await chrome.storage.sync.set(items)
  } catch (e) {
    throw new Error(
      `同步写入失败:${e instanceof Error ? e.message : "未知错误"}`
    )
  }
  cache = { key: metaCacheKey(meta), samples: next }
  const nextOwn: OwnGen[] = [{ gen, chunks: chunks.length }]
  if (oldMeta && ownGens.some((g) => g.gen === oldMeta.gen)) {
    nextOwn.push({ gen: oldMeta.gen, chunks: oldMeta.chunks })
  }
  try {
    await chrome.storage.local.set({ [OWN_GENS_KEY]: nextOwn })
  } catch {
    // 本机记录丢失只会让旧代晚点被时间清理,不影响本次写入
  }
  void cleanupChunks(gen, oldMeta?.gen ?? null)
  return next
}

const queue = new WriteQueue()

export function saveSamples(list: Sample[]): Promise<Sample[]> {
  return queue.run(() => writeSamplesCore(list))
}

export function addSample(
  text: string,
  label: Sample["label"],
  note?: string
): Promise<Sample[]> {
  return queue.run(async () => {
    const list = await loadSamplesStrict()
    const sample: Sample = {
      id: crypto.randomUUID(),
      text: clipText(text),
      label,
      ...(note !== undefined ? { note: note.slice(0, MAX_NOTE_TEXT) } : {}),
      ts: Date.now()
    }
    return writeSamplesCore([sample, ...list].slice(0, MAX_SAMPLES))
  })
}

export function removeSample(id: string): Promise<Sample[]> {
  return queue.run(async () => {
    const list = await loadSamplesStrict()
    return writeSamplesCore(list.filter((s) => s.id !== id))
  })
}

// 后台判断远端样本变更用:只覆盖影响 LLM prompt 的内容
export function samplesFingerprint(samples: Sample[]): string {
  const relevant = samples.map((s) => [s.id, s.label, s.text, s.ts])
  return hash53(JSON.stringify(relevant)).toString(36)
}

export async function readSamplesMetaDevice(): Promise<string | null> {
  const meta = await readMeta()
  return meta?.device ?? null
}

export function resetSamplesCacheForTests(): void {
  cache = null
  stopRetry()
}
