// 同步底层工具:字节计量、base64、deflate 压缩、设备 ID。

const DEVICE_ID_KEY = "zbDeviceId"

export function utf8Bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text)
}

export function utf8ByteLength(text: string): number {
  return utf8Bytes(text).length
}

// 同步存储里单项(key + JSON 值的 UTF-8 字节)硬上限是 8192
export function storageItemBytes(key: string, value: unknown): number {
  return utf8ByteLength(key) + utf8ByteLength(JSON.stringify(value))
}

export function encodeBase64(bytes: Uint8Array): string {
  let binary = ""
  const step = 0x8000
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step))
  }
  return btoa(binary)
}

export function decodeBase64(text: string): Uint8Array {
  const binary = atob(text)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i)
  return out
}

function asBufferSource(bytes: Uint8Array): BufferSource {
  return bytes as unknown as BufferSource
}

async function readStream(
  stream: ReadableStream<Uint8Array>,
  maxBytes?: number
): Promise<Uint8Array> {
  const reader = stream.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (value) {
      chunks.push(value)
      total += value.length
      if (maxBytes !== undefined && total > maxBytes) {
        await reader.cancel()
        throw new Error("同步数据体积异常")
      }
    }
  }
  const out = new Uint8Array(total)
  let offset = 0
  for (const c of chunks) {
    out.set(c, offset)
    offset += c.length
  }
  return out
}

export interface EncodedBlob {
  b64: string
  enc: "d" | "r"
}

export async function compressToBase64(raw: string): Promise<EncodedBlob> {
  const bytes = utf8Bytes(raw)
  if (typeof CompressionStream === "undefined") {
    return { b64: encodeBase64(bytes), enc: "r" }
  }
  const cs = new CompressionStream("deflate")
  // 先起读取再写:Chrome 的流有背压,先 await write/close 会卡死
  const readPromise = readStream(cs.readable)
  const writer = cs.writable.getWriter()
  await writer.write(asBufferSource(bytes))
  await writer.close()
  const packed = await readPromise
  return { b64: encodeBase64(packed), enc: "d" }
}

const MAX_DECOMPRESSED_BYTES = 200_000

export async function decompressFromBase64(
  b64: string,
  enc: "d" | "r"
): Promise<string> {
  let bytes = decodeBase64(b64)
  if (enc === "d") {
    if (typeof DecompressionStream === "undefined") {
      throw new Error("当前浏览器不支持解压同步数据")
    }
    const ds = new DecompressionStream("deflate")
    const readPromise = readStream(ds.readable, MAX_DECOMPRESSED_BYTES)
    const writer = ds.writable.getWriter()
    await writer.write(asBufferSource(bytes))
    await writer.close()
    bytes = await readPromise
  }
  return new TextDecoder().decode(bytes)
}

let deviceIdPromise: Promise<string> | null = null

// 每台设备(浏览器 profile)本地固定一个 id,写入 meta 用来区分本机/远端写入
export function getDeviceId(): Promise<string> {
  if (deviceIdPromise) return deviceIdPromise
  deviceIdPromise = (async () => {
    const r = await chrome.storage.local.get(DEVICE_ID_KEY)
    const existing = r[DEVICE_ID_KEY]
    if (typeof existing === "string" && existing !== "") return existing
    const created = crypto.randomUUID()
    await chrome.storage.local.set({ [DEVICE_ID_KEY]: created })
    return created
  })().catch((e) => {
    deviceIdPromise = null
    throw e
  })
  return deviceIdPromise
}

// 测试隔离用
export function resetDeviceIdCacheForTests(): void {
  deviceIdPromise = null
}

// 串行队列:同 context 内把 read-modify-write 排成队
export class WriteQueue {
  private tail: Promise<unknown> = Promise.resolve()

  run<T>(fn: () => Promise<T>): Promise<T> {
    const p = this.tail.then(fn)
    this.tail = p.catch(() => {})
    return p
  }
}


// 串行队列工厂:then + catch 归零,重入安全。background 多条异步链共用。
export function serialQueue<T = void>(): (fn: () => Promise<T>) => Promise<T> {
  let queue: Promise<unknown> = Promise.resolve()
  return (fn) => {
    const p = queue.then(fn)
    queue = p.catch(() => {})
    return p
  }
}
