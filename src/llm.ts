// LLM 调用纯函数。OpenAI 兼容(DeepSeek / 本地 Ollama 等)。
// 仅 background service worker 调用:避免 content script 跨域 + key 暴露页面上下文。
import {
  DEFAULT_AI_BASE_URL,
  DEFAULT_AI_MODEL,
  isLocalAiBaseUrl,
  normalizeAiBaseUrl,
  type AiModel
} from "~src/ai-model"
import type { Judgment } from "~src/judgments"
import { clipPreview } from "~src/preview"
import { MAX_SAMPLE_TEXT, type Sample } from "~src/samples"

const MAX_INPUT = 4000
const SAMPLE_PER_LABEL = 8
const TIMEOUT_MS = 10000

export const BASE_SYSTEM = `你是知乎软广识别器。软广=伪装成经验分享/科普/测评，实际目的是推广产品、服务、课程、账号或导流。
判断标准:
- 软广特征: 植入产品/品牌/店铺/课程; 留微信/公众号/QQ/手机号/二维码/外链; 诱导私聊/进群/点击/领资料/购买; 夸张收益或效果; 编造亲身经历做转化。
- 非软广: 正常经验分享、真实测评、行业讨论、吐槽提问、新闻科普; 提到品牌/产品不等于软广,必须存在推广意图或导流/转化信号。
- 边界模糊时降低 confidence,不要硬判。
输出严格 JSON(不要额外文字):
{"isAd":boolean,"confidence":0-1浮点,"category":"soft_ad|normal|uncertain","signals":{"product":boolean,"contact":boolean,"cta":boolean,"exaggeration":boolean,"disguised_story":boolean},"evidence":"引用原文关键句","reason":"一句话中文理由"}
confidence=判定把握程度,非广告嫌疑程度。正常经验分享→isAd=false,confidence高。`

function charGrams(text: string): Set<string> {
  const clean = text.replace(/\s+/g, "")
  const grams = new Set<string>()
  for (let i = 0; i < clean.length - 1 && grams.size < 2000; i++) {
    grams.add(clean.slice(i, i + 2))
  }
  return grams
}

function overlap(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0
  let hit = 0
  for (const g of a) if (b.has(g)) hit++
  return hit / (a.size + b.size - hit)
}

function pickSamples(
  samples: Sample[],
  label: Sample["label"],
  targetGrams: Set<string>,
  limit: number = SAMPLE_PER_LABEL
): Sample[] {
  return samples
    .filter((s) => s.label === label)
    .map((s) => ({
      sample: s,
      score: overlap(charGrams(s.text.slice(0, MAX_SAMPLE_TEXT)), targetGrams)
    }))
    .sort((a, b) =>
      a.score !== b.score ? b.score - a.score : b.sample.ts - a.sample.ts
    )
    .map(({ sample }) => sample)
    .slice(0, limit)
}

export function fewShotBlock(
  samples: Sample[],
  targetText: string,
  perLabel: number = SAMPLE_PER_LABEL
): string {
  if (samples.length === 0) return ""
  const targetGrams = charGrams(targetText.slice(0, MAX_SAMPLE_TEXT))
  const ads = pickSamples(samples, "ad", targetGrams, perLabel)
    .map((s) => s.text.slice(0, MAX_SAMPLE_TEXT))
    .join("\n---\n")
  const notads = pickSamples(samples, "notad", targetGrams, perLabel)
    .map((s) => s.text.slice(0, MAX_SAMPLE_TEXT))
    .join("\n---\n")
  return `\n\n参考示例(照此标准判定):
软广示例:
${ads || "无"}

非软广示例:
${notads || "无"}`
}

// nano 上下文小,输入上限按需收紧;默认 OpenAI 路径 4000
export function clipText(text: string, max: number = MAX_INPUT): string {
  if (text.length <= max) return text
  const headLen = Math.floor(max * 0.65)
  return `${text.slice(0, headLen)}\n...[中略]...\n${text.slice(-(max - headLen))}`
}

export interface JudgeContext {
  title?: string
  /** 本地初筛命中的信号名,提示 LLM 重点核对 */
  signals?: string[]
}

export interface LlmResponse {
  isAd: boolean
  confidence: number
  reason: string
}

function apiUrl(baseUrl: string, path: string): string {
  let base = normalizeAiBaseUrl(baseUrl) || DEFAULT_AI_BASE_URL
  try {
    const url = new URL(base)
    if (url.pathname === "" || url.pathname === "/") base = `${base}/v1`
  } catch {
    // 非法地址留给 fetch 报错
  }
  return `${base}${path}`
}

// 本地小模型常带 markdown 围栏或前后说明,尽量提取 JSON 对象
export function parseContentJson(raw: string): unknown {
  const trimmed = raw.trim()
  try {
    return JSON.parse(trimmed)
  } catch {
    const start = trimmed.indexOf("{")
    const end = trimmed.lastIndexOf("}")
    if (start >= 0 && end > start) {
      return JSON.parse(trimmed.slice(start, end + 1))
    }
    throw new Error("bad response")
  }
}

export interface JudgePromptParts {
  system: string
  user: string
}

// OpenAI 与 Nano 共用的 prompt 组装。nano 模式上下文小:
// few-shot 每标签 2 条、输入 2000 字封顶(本地小模型窗口有限)。
export function buildJudgePrompt(
  text: string,
  authorName: string,
  samples: Sample[],
  context: JudgeContext = {},
  nano = false
): JudgePromptParts {
  const perLabel = nano ? 2 : SAMPLE_PER_LABEL
  const inputMax = nano ? 2000 : MAX_INPUT
  // nano 模式 system 只留判定规则:样本进 user,系统提示恒定 session 才能复用
  const samplesBlock = fewShotBlock(samples, text, perLabel)
  const system = nano ? BASE_SYSTEM : BASE_SYSTEM + samplesBlock
  const lines = [
    nano && samplesBlock ? `参考示例:\n${samplesBlock}` : "",
    context.title ? `问题:${context.title.slice(0, 200)}` : "",
    `作者:${authorName || "未知"}`,
    context.signals && context.signals.length > 0
      ? `本地初筛信号:${context.signals.slice(0, 12).join("、")}`
      : "",
    "回答:",
    clipText(text, inputMax)
  ].filter((line) => line !== "")
  return { system, user: lines.join("\n") }
}

// 判定体构造共享:api 与 nano 成功/失败路径同形状
export function buildJudgment(
  sig: string,
  authorId: string,
  preview: string,
  parsed: Partial<LlmResponse>,
  model: AiModel,
  ts: number
): Judgment {
  return {
    sig,
    authorId,
    preview,
    isAd: parsed.isAd === true,
    confidence: clamp(parsed.confidence),
    reason: typeof parsed.reason === "string" ? parsed.reason : "",
    model,
    ts
  }
}

export async function judgeAd(
  sig: string,
  authorId: string,
  text: string,
  authorName: string,
  apiKey: string,
  samples: Sample[],
  context: JudgeContext = {},
  model: AiModel = DEFAULT_AI_MODEL,
  baseUrl: string = DEFAULT_AI_BASE_URL
): Promise<Judgment> {
  const ts = Date.now()
  const preview = clipPreview(text)
  const apiBase = normalizeAiBaseUrl(baseUrl) || DEFAULT_AI_BASE_URL
  const local = isLocalAiBaseUrl(apiBase)
  if (!apiKey && !local) {
    return {
      sig,
      authorId,
      preview,
      isAd: false,
      confidence: 0,
      reason: "no api key",
      model,
      ts
    }
  }
  const { system, user } = buildJudgePrompt(text, authorName, samples, context)
  const controller = new AbortController()
  const timeoutMs = local ? 60_000 : TIMEOUT_MS
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const headers: Record<string, string> = {
      "Content-Type": "application/json"
    }
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`
    const res = await fetch(apiUrl(apiBase, "/chat/completions"), {
      method: "POST",
      headers,
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user }
        ],
        response_format: { type: "json_object" },
        temperature: 0,
        max_tokens: local ? 400 : 200
      }),
      signal: controller.signal
    })
    if (!res.ok) {
      return {
        sig,
        authorId,
        preview,
        isAd: false,
        confidence: 0,
        reason: `http ${res.status}`,
        model,
        ts
      }
    }
    const data = (await res.json()) as {
      choices?: { message?: { content?: string } }[]
    }
    const raw = data.choices?.[0]?.message?.content ?? "{}"
    const parsedRaw: unknown = parseContentJson(raw)
    if (typeof parsedRaw !== "object" || parsedRaw === null) {
      throw new Error("bad response")
    }
    const parsed = parsedRaw as Partial<LlmResponse>
    return buildJudgment(sig, authorId, preview, parsed, model, ts)
  } catch (e) {
    return {
      sig,
      authorId,
      preview,
      isAd: false,
      confidence: 0,
      reason: e instanceof Error ? e.message : "fetch error",
      model,
      ts
    }
  } finally {
    clearTimeout(timer)
  }
}

export interface KeyTestResult {
  ok: boolean
  message: string
}

// 用 /models 验证 key 有效性,不产生生成 token 费用
export async function testApiKey(
  apiKey: string,
  baseUrl: string = DEFAULT_AI_BASE_URL
): Promise<KeyTestResult> {
  const key = apiKey.trim()
  const apiBase = normalizeAiBaseUrl(baseUrl) || DEFAULT_AI_BASE_URL
  const local = isLocalAiBaseUrl(apiBase)
  if (!key && !local) return { ok: false, message: "请先填写 API key" }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const headers: Record<string, string> = {}
    if (key) headers.Authorization = `Bearer ${key}`
    const res = await fetch(apiUrl(apiBase, "/models"), {
      method: "GET",
      headers,
      signal: controller.signal
    })
    if (res.ok) {
      return { ok: true, message: local && !key ? "本地服务可用" : "Key 可用" }
    }
    if (res.status === 401 || res.status === 403) {
      return { ok: false, message: `认证失败(http ${res.status})` }
    }
    return { ok: false, message: `请求失败(http ${res.status})` }
  } catch (e) {
    if (e instanceof Error && e.name === "AbortError") {
      return { ok: false, message: "请求超时" }
    }
    return {
      ok: false,
      message: `网络错误:${e instanceof Error ? e.message : "未知"}`
    }
  } finally {
    clearTimeout(timer)
  }
}

function clamp(n: unknown): number {
  const v = typeof n === "number" ? n : Number(n)
  if (!Number.isFinite(v)) return 0
  return Math.max(0, Math.min(1, v))
}
