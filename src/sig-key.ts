// 签名键:原始正文签名 → 固定短 key,跨设备存 sync 用。
// 前缀数字是方案版本:签名算法(去空白/长度/去作者前缀)变更时升版本,
// 旧 key 自然失效,不误匹配新内容。
const SCHEME = "1"

// cyrb53: 53-bit 同步哈希,跨 JS 环境结果一致。
export function hash53(str: string, seed = 0): number {
  let h1 = 0xdeadbeef ^ seed
  let h2 = 0x41c6ce57 ^ seed
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507)
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507)
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return 4294967296 * (2097151 & h2) + (h1 >>> 0)
}

// 空串返回空串:调用方不得把空 key 写进集合,否则会匹配所有无正文卡片。
export function sigKey(raw: string): string {
  if (raw === "") return ""
  return SCHEME + hash53(raw).toString(36)
}

export function isSigKey(v: unknown): v is string {
  return typeof v === "string" && /^1[0-9a-z]{1,11}$/.test(v)
}
