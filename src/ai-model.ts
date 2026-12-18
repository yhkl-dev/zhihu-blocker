// DeepSeek 判定模型可选列表与默认值。
export const AI_MODELS = ["deepseek-flash", "deepseek-chat"] as const

export type AiModel = (typeof AI_MODELS)[number]

export const DEFAULT_AI_MODEL: AiModel = "deepseek-flash"

export function isAiModel(v: unknown): v is AiModel {
  return typeof v === "string" && (AI_MODELS as readonly string[]).includes(v)
}
