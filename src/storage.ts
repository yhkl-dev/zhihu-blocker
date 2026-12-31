import {
  DEFAULT_AI_BASE_URL,
  DEFAULT_AI_MODEL,
  DEFAULT_AI_PROVIDER,
  isAiModel,
  normalizeAiBaseUrl,
  type AiModel,
  type AiProvider
} from "~src/ai-model"
import { CATEGORIES, type Category } from "~src/rules"
import { PATTERNS_KEY } from "~src/sync-keys"
import { storageItemBytes, WriteQueue } from "~src/sync-util"

const STORAGE_KEY = "config"
const API_KEY_STORAGE = "deepseekApiKey"
const LEGACY_PATTERNS_KEY = "aiPatterns"
const MAX_PATTERNS_ITEM_BYTES = 8000

export type Config = Record<Category, boolean> & {
  aiEnable: boolean
  /** 跳过本地初筛,所有回答/评论都送 LLM;更准但更费调用 */
  aiScanAll: boolean
  /** AI 判定藏的置信阈值 0..1 */
  aiConfidence: number
  /** 判定使用的模型(DeepSeek 预设或本地模型名) */
  aiModel: AiModel
  /** OpenAI 兼容服务地址;本地模型填 http://localhost:11434/v1 之类 */
  aiBaseUrl: string
  /** 单会话 LLM 调用上限,防成本爆炸 */
  aiMaxCallsPerSession: number
  /** 社区共享关键词:启用后拉公共词库,命中词且 AI 未开时折叠内容 */
  communityShare: boolean
  /** 判定 provider:api = OpenAI 兼容(DeepSeek/本地),nano = Chrome 内置模型 */
  aiProvider: AiProvider
}

// 只收已知字段且类型合法,脏数据回落默认值
export function sanitizeConfig(raw: unknown): Partial<Config> {
  if (typeof raw !== "object" || raw === null) return {}
  const o = raw as Record<string, unknown>
  const out: Partial<Config> = {}
  for (const cat of CATEGORIES) {
    if (typeof o[cat.id] === "boolean") {
      out[cat.id] = o[cat.id] as boolean
    }
  }
  if (typeof o.aiEnable === "boolean") out.aiEnable = o.aiEnable
  if (typeof o.aiScanAll === "boolean") out.aiScanAll = o.aiScanAll
  if (isAiModel(o.aiModel)) out.aiModel = o.aiModel.trim()
  if (typeof o.aiBaseUrl === "string") {
    const base = normalizeAiBaseUrl(o.aiBaseUrl)
    if (/^https?:\/\/[^\s]+$/i.test(base) && base.length <= 300) {
      out.aiBaseUrl = base
    }
  }
  if (typeof o.aiConfidence === "number" && Number.isFinite(o.aiConfidence)) {
    out.aiConfidence = Math.max(0, Math.min(1, o.aiConfidence))
  }
  if (
    typeof o.aiMaxCallsPerSession === "number" &&
    Number.isFinite(o.aiMaxCallsPerSession)
  ) {
    out.aiMaxCallsPerSession = Math.max(0, Math.floor(o.aiMaxCallsPerSession))
  }
  if (typeof o.communityShare === "boolean") {
    out.communityShare = o.communityShare
  }
  if (o.aiProvider === "api" || o.aiProvider === "nano") {
    out.aiProvider = o.aiProvider
  }
  return out
}

export async function loadConfig(): Promise<Config> {
  const result = await chrome.storage.sync.get(STORAGE_KEY)
  return { ...defaultConfig(), ...sanitizeConfig(result[STORAGE_KEY]) }
}

export async function saveConfig(config: Config): Promise<void> {
  await chrome.storage.sync.set({
    [STORAGE_KEY]: config
  })
}

export function defaultConfig(): Config {
  return {
    ...CATEGORIES.reduce(
      (acc, cat) => ({ ...acc, [cat.id]: true }),
      {} as Record<Category, boolean>
    ),
    aiEnable: false,
    aiScanAll: false,
    aiConfidence: 0.8,
    aiModel: DEFAULT_AI_MODEL,
    aiBaseUrl: DEFAULT_AI_BASE_URL,
    aiMaxCallsPerSession: 200,
    communityShare: false,
    aiProvider: DEFAULT_AI_PROVIDER
  }
}

// API key 单独存 local:不跨设备明文同步,降低泄露面。
export async function loadApiKey(): Promise<string> {
  const result = await chrome.storage.local.get(API_KEY_STORAGE)
  const raw: unknown = result[API_KEY_STORAGE]
  return typeof raw === "string" ? raw : ""
}

export async function saveApiKey(key: string): Promise<void> {
  await chrome.storage.local.set({ [API_KEY_STORAGE]: key })
}

export function sanitizePatterns(raw: unknown): string[] {
  return Array.isArray(raw)
    ? raw.filter((x): x is string => typeof x === "string")
    : []
}

export function dedupePatterns(list: string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const p of list) {
    if (p === "" || seen.has(p)) continue
    seen.add(p)
    out.push(p)
  }
  return out
}

// 只要 sync 单项 ≤ 8KB,放不下就拒写,不静默丢用户关键词
export function normalizePatternsForSave(list: string[]): string[] {
  const next = dedupePatterns(list)
  if (storageItemBytes(PATTERNS_KEY, next) > MAX_PATTERNS_ITEM_BYTES) {
    throw new Error("关键词过多,超出同步空间上限,请删减后重试")
  }
  return next
}

const patternsQueue = new WriteQueue()

export async function loadPatterns(): Promise<string[]> {
  const result = await chrome.storage.sync.get(PATTERNS_KEY)
  const raw: unknown = result[PATTERNS_KEY]
  if (raw !== undefined) return sanitizePatterns(raw)
  // 迁移前兜底:读旧 local 关键词,只读不写
  const legacy = await chrome.storage.local.get(LEGACY_PATTERNS_KEY)
  return dedupePatterns(sanitizePatterns(legacy[LEGACY_PATTERNS_KEY]))
}

export function savePatterns(list: string[]): Promise<void> {
  return patternsQueue.run(async () => {
    const next = normalizePatternsForSave(list)
    try {
      await chrome.storage.sync.set({ [PATTERNS_KEY]: next })
    } catch (e) {
      throw new Error(
        `同步写入失败:${e instanceof Error ? e.message : "未知错误"}`
      )
    }
  })
}

// 迁移用:旧数据超 8KB 时截断到能放下,不让迁移永远卡死
export function fitPatternsForSync(list: string[]): string[] {
  const next = dedupePatterns(list)
  while (
    next.length > 0 &&
    storageItemBytes(PATTERNS_KEY, next) > MAX_PATTERNS_ITEM_BYTES
  ) {
    next.pop()
  }
  return next
}
