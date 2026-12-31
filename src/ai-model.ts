// 判定模型与 OpenAI 兼容服务地址。本地模型填 Ollama/LM Studio 等 /v1 地址。
export const AI_MODELS = ["deepseek-flash", "deepseek-chat"] as const
export type AiModel = string

// 判定 provider:"api" = OpenAI 兼容(DeepSeek/本地 Ollama),"nano" = Chrome 内置模型
export type AiProvider = "api" | "nano"
export const DEFAULT_AI_PROVIDER: AiProvider = "api"

export const DEFAULT_AI_MODEL: AiModel = AI_MODELS[0]
export const DEFAULT_AI_BASE_URL = "https://api.deepseek.com"

export function normalizeAiBaseUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, "")
}

export function isLocalAiBaseUrl(raw: string): boolean {
  try {
    const host = new URL(raw).hostname.toLowerCase()
    return (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host === "[::1]"
    )
  } catch {
    return false
  }
}

export function isAiModel(v: unknown): v is AiModel {
  return typeof v === "string" && v.trim() !== "" && v.trim().length <= 100
}
