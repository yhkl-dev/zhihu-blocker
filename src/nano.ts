// Chrome 内置模型适配层。两代 API 都探测,优先新全局 LanguageModel:
// 1) self.LanguageModel: availability() + create({ monitor }) + promptStreaming/prompt
//    (最新面,popup 样例即此:扩展可直接 create 触发下载并监听 downloadprogress)
// 2) chrome.ai / chrome.aiOriginTrial.languageModel(旧面,Windows/ChromeOS 先行的形态)
// 全部 try/catch 兜底,老 Chrome(min 102)绝不抛给调用方。
import type { AiModel } from "~src/ai-model"
import type { Judgment } from "~src/judgments"
import {
  buildJudgePrompt,
  buildJudgment,
  parseContentJson,
  type JudgeContext,
  type LlmResponse
} from "~src/llm"
import { clipPreview } from "~src/preview"
import type { Sample } from "~src/samples"

export const NANO_MODEL = "chrome-nano"
// 本地推理也可能卡(模型忙/大请求):与 API 路径一个待遇,超时兜底防活锁
export const NANO_PROMPT_TIMEOUT_MS = 30_000
// 本地推理吃 CPU:并发上限 2,多判排队,压热尖峰
export const NANO_MAX_CONCURRENT = 2

let nanoInFlight = 0
async function acquireNanoSlot(): Promise<void> {
  while (nanoInFlight >= NANO_MAX_CONCURRENT) {
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  nanoInFlight++
}
function releaseNanoSlot(): void {
  nanoInFlight--
}

// 复用池:system 恒定(BASE_SYSTEM),下次判定直接 prompt 不重新 create。
// 挂掉/超时的 session 不还池,下判重建
const nanoSessionPool: NanoSession[] = []
const NANO_POOL_MAX = NANO_MAX_CONCURRENT

async function acquireNanoSession(
  api: LanguageModelStatic | LegacyNanoApi,
  system: string
): Promise<NanoSession> {
  const pooled = nanoSessionPool.pop()
  if (pooled) return pooled
  try {
    return await api.create!({ systemPrompt: system, temperature: 0 })
  } catch {
    // 参数面漂移:裸 create;不设 systemPrompt 的旧实现由 user 段兜底携带规则
    return api.create!()
  }
}

function retireNanoSession(session: NanoSession): void {
  try {
    session.destroy?.()
  } catch {
    // 无 destroy 的旧实现
  }
  const at = nanoSessionPool.indexOf(session)
  if (at !== -1) nanoSessionPool.splice(at, 1)
}

function releaseNanoSession(session: NanoSession): void {
  if (nanoSessionPool.length < NANO_POOL_MAX) {
    nanoSessionPool.push(session)
  } else {
    retireNanoSession(session)
  }
}

/** 测试用:清空复用池与并发计数 */
export function resetNanoPoolForTests(): void {
  nanoSessionPool.length = 0
  nanoInFlight = 0
}

export type NanoAvailability = "readily" | "after-download" | "no" | "missing"

interface NanoSession {
  prompt?: (input: string) => Promise<string>
  promptStreaming?: (input: string) => AsyncIterable<string>
  destroy?: () => void
}

interface LanguageModelStatic {
  availability?: () => Promise<string>
  create?: (opts?: unknown) => Promise<NanoSession>
}

interface LegacyNanoApi {
  capabilities?: () => Promise<{ available?: string }>
  create?: (opts?: unknown) => Promise<NanoSession>
}

// ---------- 新面:self.LanguageModel ----------

let cachedGlobal: LanguageModelStatic | null | undefined
function getGlobalLanguageModel(): LanguageModelStatic | null {
  if (cachedGlobal !== undefined) return cachedGlobal
  try {
    const lm = (globalThis as unknown as { LanguageModel?: unknown })
      .LanguageModel
    // LanguageModel 是类(typeof "function"),静态 availability/create,
    // 不是实例对象——两型都认,别把函数型静态面拒掉
    cachedGlobal =
      lm &&
      (typeof lm === "object" || typeof lm === "function") &&
      (typeof (lm as LanguageModelStatic).create === "function" ||
        typeof (lm as LanguageModelStatic).availability === "function")
        ? (lm as LanguageModelStatic)
        : null
  } catch {
    cachedGlobal = null
  }
  return cachedGlobal
}

// ---------- 旧面:chrome.ai / chrome.aiOriginTrial ----------

let cachedLegacy: LegacyNanoApi | null | undefined
function getLegacyLanguageModel(): LegacyNanoApi | null {
  if (cachedLegacy !== undefined) return cachedLegacy
  try {
    const c = (globalThis as unknown as { chrome?: unknown }).chrome as
      | { ai?: { languageModel?: unknown }; aiOriginTrial?: { languageModel?: unknown } }
      | undefined
    const api = (c?.ai?.languageModel ?? c?.aiOriginTrial?.languageModel) as
      | LegacyNanoApi
      | undefined
    cachedLegacy =
      api &&
      typeof api === "object" &&
      (typeof api.create === "function" ||
        typeof api.capabilities === "function")
        ? api
        : null
  } catch {
    cachedLegacy = null
  }
  return cachedLegacy
}

/** 测试用:重置两代探测缓存(单测跨 case 隔离) */
export function resetNanoCacheForTests(): void {
  cachedGlobal = undefined
  cachedLegacy = undefined
  resetNanoPoolForTests()
}

// availability() 返回串按样例语义映射;异常/docs 外值一律 "no"
function mapAvailability(raw: string): NanoAvailability {
  if (raw === "available" || raw === "readily") return "readily"
  if (raw === "downloadable" || raw === "after-download") {
    return "after-download"
  }
  return "no"
}

export async function probeNanoCapability(): Promise<NanoAvailability> {
  const lm = getGlobalLanguageModel()
  if (lm) {
    try {
      const avail = await lm.availability?.()
      return avail ? mapAvailability(avail) : "no"
    } catch {
      return "no"
    }
  }
  const legacy = getLegacyLanguageModel()
  if (!legacy) return "missing"
  try {
    const caps = await legacy.capabilities?.()
    const avail = caps?.available
    if (avail === "readily" || avail === "after-download" || avail === "no") {
      return avail
    }
    return "no"
  } catch {
    return "no"
  }
}

// popup 用户手势调用:扩展中 create 直接触发下载,monitor 可监听进度
export async function triggerNanoDownload(): Promise<{
  ok: boolean
  status: string
}> {
  const lm = getGlobalLanguageModel()
  if (lm && typeof lm.create === "function") {
    try {
      // 下载只需 create 一次;downloadable 状态下这步完成模型落盘
      await lm.create()
      return { ok: true, status: "downloaded" }
    } catch (e) {
      return {
        ok: false,
        status: e instanceof Error ? e.message.slice(0, 120) : "download failed"
      }
    }
  }
  const legacy = getLegacyLanguageModel()
  if (!legacy || typeof legacy.create !== "function") {
    return { ok: false, status: "missing" }
  }
  try {
    await legacy.create()
    return { ok: true, status: "downloaded" }
  } catch (e) {
    return {
      ok: false,
      status: e instanceof Error ? e.message.slice(0, 120) : "download failed"
    }
  }
}

async function runPrompt(session: NanoSession, user: string): Promise<string> {
  if (typeof session.prompt === "function") return session.prompt(user)
  if (typeof session.promptStreaming === "function") {
    const stream = session.promptStreaming(user)
    let out = ""
    if (typeof (stream as AsyncIterable<string>)[Symbol.asyncIterator] !== "function") {
      throw new Error("bad streaming api")
    }
    for await (const chunk of stream) {
      out += chunk
    }
    return out
  }
  throw new Error("no prompt api on session")
}

// Nano 判定:无网络、无 key。nano 模式 prompt 缩减(少量 few-shot + 短输入)
export async function judgeAdNano(
  sig: string,
  authorId: string,
  text: string,
  authorName: string,
  samples: Sample[],
  context: JudgeContext = {}
): Promise<Judgment> {
  const ts = Date.now()
  const preview = clipPreview(text)
  const fallback = (
    reason: string,
    isAd = false,
    confidence = 0
  ): Judgment => ({
    sig,
    authorId,
    preview,
    isAd,
    confidence,
    reason,
    model: NANO_MODEL as AiModel,
    ts
  })

  const { system, user } = buildJudgePrompt(
    text,
    authorName,
    samples,
    context,
    true
  )

  const api: LanguageModelStatic | LegacyNanoApi | null =
    getGlobalLanguageModel() ?? getLegacyLanguageModel()
  if (!api || typeof api.create !== "function") {
    return fallback("chrome ai unavailable")
  }

  await acquireNanoSlot()
  try {
    const session = await acquireNanoSession(api, system)
    // system 恒定,session 复用时无需重设;池中 session 若已坏,
    // prompt 会抛错,这里 retire 后下判重建
    try {
      let timer: ReturnType<typeof setTimeout> | undefined
      const raw = await Promise.race([
        runPrompt(session, user),
        new Promise<string>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error("nano prompt timeout")),
            NANO_PROMPT_TIMEOUT_MS
          )
        })
      ]).finally(() => {
        if (timer) clearTimeout(timer)
      })
      let parsed: unknown
      try {
        parsed = parseContentJson(raw)
      } catch {
        // 原始输出入错误原因:popup 最近错误直接暴露模型说了什么
        return fallback(`bad response: ${raw.slice(0, 120)}`)
      }
      if (typeof parsed !== "object" || parsed === null) {
        return fallback(`bad response: ${raw.slice(0, 120)}`)
      }
      releaseNanoSession(session)
      return buildJudgment(
        sig,
        authorId,
        preview,
        parsed as Partial<LlmResponse>,
        NANO_MODEL as AiModel,
        ts
      )
    } catch (e) {
      // 提示报错 = session 已坏或超时挂起:不还池,下判重建
      retireNanoSession(session)
      return fallback(e instanceof Error ? e.message : "nano prompt failed")
    }
  } catch (e) {
    // create 都失败
    return fallback(
      e instanceof Error ? e.message.slice(0, 200) : "nano create failed"
    )
  } finally {
    releaseNanoSlot()
  }
}