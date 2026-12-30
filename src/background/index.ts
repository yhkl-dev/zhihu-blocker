// Plasmo background service worker(MV3)。
// content script 经 chrome.runtime.sendMessage 调本 worker 调 DeepSeek,
// 避免 content 跨域 + key 暴露页面上下文。
// 同时作为 sync 用户数据的唯一写入口,串行化所有 read-modify-write。
import {
  DEFAULT_AI_BASE_URL,
  DEFAULT_AI_MODEL,
  isLocalAiBaseUrl,
  type AiModel,
  type AiProvider
} from "~src/ai-model"
import {
  COMMUNITY_LAST_ERROR_KEY,
  refreshCommunityKw,
  type CommunityKw
} from "~src/community"
import {
  clearJudgments,
  loadJudgments,
  saveJudgment,
  type Judgment
} from "~src/judgments"
import { judgeAd, testApiKey } from "~src/llm"
import { judgeAdNano, probeNanoCapability, type NanoAvailability } from "~src/nano"
import {
  loadSamples,
  readSamplesMetaDevice,
  samplesFingerprint
} from "~src/samples"
import { sigKey } from "~src/sig-key"
import { loadApiKey, loadConfig } from "~src/storage"
import { isDataChange, isSamplesChange } from "~src/sync-keys"
import { migrateLegacyData } from "~src/sync-migration"
import { isSyncOpMessage, runSyncOp } from "~src/sync-ops"
import { getDeviceId, serialQueue } from "~src/sync-util"
import { loadWhitelist } from "~src/whitelist"

type Action = "hide" | "flag" | "pass"

interface JudgeMessage {
  type: "judge"
  sig: string
  authorId: string
  text: string
  authorName: string
  title?: string
  signals?: string[]
}

interface JudgeResponse {
  judgment: Judgment | null
  action: Action
  reason: string
}

interface StatsResponse {
  callCount: number
  maxCalls: number
  hasKey: boolean
  aiEnable: boolean
  aiProvider: AiProvider
  nanoStatus: NanoAvailability
  /** 最近一次 LLM 调用失败原因,成功即清 */
  lastError: string | null
}

// 内存态:SW 休眠会丢。callCount 用内存原子计数 + session 快照恢复跨休眠。
let judgmentMap: Record<string, Judgment> = {}
let whitelistSet: Set<string> = new Set()
let aiEnable = false
let aiModel: AiModel = DEFAULT_AI_MODEL
let aiBaseUrl = DEFAULT_AI_BASE_URL
let aiProvider: AiProvider = "api"
let nanoStatus: NanoAvailability = "missing"
let hasKey = false
let confidenceThreshold = 0.8
let maxCalls = 200
let callCount = 0
const inFlight = new Map<string, Promise<JudgeResponse>>()
const SESSION_KEY = "aiCallCount"
const LAST_ERROR_KEY = "aiLastError"
const SAMPLES_FP_KEY = "aiSamplesFp"
// 远端样本变更清空判定缓存时递增;在途判定回来发现 epoch 变了就丢弃
let samplesEpoch = 0

let lastError: string | null = null

async function restoreLastError(): Promise<void> {
  const r = await chrome.storage.local.get(LAST_ERROR_KEY)
  const raw: unknown = r[LAST_ERROR_KEY]
  lastError = typeof raw === "string" ? raw : null
}

// key 错/欠费/网络挂静默失败,用户无从察觉。记下来给 popup 展示
function recordAiError(reason: string): void {
  lastError = reason
  void chrome.storage.local.set({ [LAST_ERROR_KEY]: reason })
}

function clearAiError(): void {
  if (lastError === null) return
  lastError = null
  void chrome.storage.local.remove(LAST_ERROR_KEY)
}

async function restoreCallCount(): Promise<void> {
  const r = await chrome.storage.session.get(SESSION_KEY)
  callCount = (r[SESSION_KEY] as number | undefined) ?? 0
}

function incCallCount(): void {
  // 内存++ 同步原子,消除 read-modify-write 竞态;session 异步快照持久跨休眠。
  callCount++
  void chrome.storage.session.set({ [SESSION_KEY]: callCount })
}

interface TestKeyMessage {
  type: "testApiKey"
  apiKey: string
  baseUrl?: string
}

interface CommunityRefreshMessage {
  type: "communityRefresh"
}

const COMMUNITY_ALARM = "zbCommunityRefresh"

// 社区词库刷新队列:串行 + 失败归零,防重入并发
const scheduleCommunityRefresh = serialQueue()

function requestCommunityRefresh(): void {
  void scheduleCommunityRefresh(doCommunityRefresh)
}

async function doCommunityRefresh(): Promise<void> {
  try {
    const next: CommunityKw | null = await refreshCommunityKw()
    if (next) {
      await chrome.storage.local.remove(COMMUNITY_LAST_ERROR_KEY)
    }
  } catch (e) {
    const reason = e instanceof Error ? e.message : "社区词库刷新失败"
    await chrome.storage.local.set({ [COMMUNITY_LAST_ERROR_KEY]: reason })
  }
}

// SW 重启/更新后 alarm 会丢,每次启动重建;事件唤醒也走 ensureMigrated 同款兜底
try {
  chrome.alarms.create(COMMUNITY_ALARM, { periodInMinutes: 24 * 60 })
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === COMMUNITY_ALARM) requestCommunityRefresh()
  })
} catch {
  // alarms 不可用(测试/异常环境)时只靠手动刷新
}

// 外部消息走边界:逐字段校验,不裸转
function isJudgeMessage(m: unknown): m is JudgeMessage {
  if (typeof m !== "object" || m === null) return false
  const o = m as Record<string, unknown>
  return (
    o.type === "judge" &&
    typeof o.sig === "string" &&
    typeof o.authorId === "string" &&
    typeof o.text === "string" &&
    typeof o.authorName === "string" &&
    (o.title === undefined || typeof o.title === "string") &&
    (o.signals === undefined ||
      (Array.isArray(o.signals) &&
        o.signals.every((s) => typeof s === "string")))
  )
}

function isTestKeyMessage(m: unknown): m is TestKeyMessage {
  if (typeof m !== "object" || m === null) return false
  const o = m as Record<string, unknown>
  return (
    o.type === "testApiKey" &&
    typeof o.apiKey === "string" &&
    (o.baseUrl === undefined || typeof o.baseUrl === "string")
  )
}

function isCommunityRefreshMessage(m: unknown): m is CommunityRefreshMessage {
  return (
    typeof m === "object" &&
    m !== null &&
    (m as { type?: unknown }).type === "communityRefresh"
  )
}

async function loadState(): Promise<void> {
  const [wl, cfg, key] = await Promise.all([
    loadWhitelist(),
    loadConfig(),
    loadApiKey()
  ])
  const map = await loadJudgments(cfg.aiModel)
  judgmentMap = map
  whitelistSet = new Set(wl)
  aiEnable = cfg.aiEnable
  aiModel = cfg.aiModel
  aiBaseUrl = cfg.aiBaseUrl
  aiProvider = cfg.aiProvider
  if (cfg.aiProvider === "nano") {
    nanoStatus = await probeNanoCapability()
  }
  confidenceThreshold = cfg.aiConfidence
  maxCalls = cfg.aiMaxCallsPerSession
  // provider 可用口径:nano 需要模型就绪,api 需要 key 或本地服务
  hasKey =
    cfg.aiProvider === "nano"
      ? nanoStatus === "readily"
      : key !== "" || isLocalAiBaseUrl(cfg.aiBaseUrl)
}

// SW 冷启动先等初始状态就绪,否则首条 judge 消息读到默认 aiEnable=false/hasKey=false 直接放行
const stateReady = Promise.all([
  loadState(),
  restoreCallCount(),
  restoreLastError()
])

// 迁移与 sync 写入统一串行:第一件事是完成旧数据迁移
let migrationDone = false
let migrationPromise: Promise<void> | null = null

function ensureMigrated(): Promise<void> {
  if (migrationDone) return Promise.resolve()
  if (!migrationPromise) {
    migrationPromise = migrateLegacyData()
      .then(() => {
        migrationDone = true
      })
      .catch((e) => {
        migrationPromise = null
        throw e
      })
  }
  return migrationPromise
}

// sync 迁移与跨设备数据写入统一串行
const enqueueOp = serialQueue<unknown>()

// SW 被任何事件唤醒时先尝试迁移;失败保留旧 local 数据,下次事件重试
void ensureMigrated().catch(() => {})

// 远端样本变化:清本地判定缓存(本机写入由写入方负责清,避免清掉刚写入的反馈判定)
const scheduleSamplesSyncCheck = serialQueue()

function requestSamplesSyncCheck(): void {
  void scheduleSamplesSyncCheck(checkRemoteSamplesChange)
}

async function checkRemoteSamplesChange(): Promise<void> {
  const [samples, metaDevice, ownDevice, stored] = await Promise.all([
    loadSamples(),
    readSamplesMetaDevice(),
    getDeviceId(),
    chrome.storage.local.get(SAMPLES_FP_KEY)
  ])
  const fp = samplesFingerprint(samples)
  const prev =
    typeof stored[SAMPLES_FP_KEY] === "string" ? stored[SAMPLES_FP_KEY] : null
  if (prev === fp) return
  const isOwn = metaDevice !== null && metaDevice === ownDevice
  if (prev !== null && !isOwn) {
    samplesEpoch++
    await clearJudgments()
    judgmentMap = {}
  }
  await chrome.storage.local.set({ [SAMPLES_FP_KEY]: fp })
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local" && area !== "sync") return
  // 样本变更的缓存清理由写入方(popup/内容反馈)负责,或由远端检查处理,
  // 反馈按钮可先清缓存再写新判定,避免后台异步清掉刚写入的反馈
  // callCount/lastError 自己管,别让无关 storage 变更覆盖内存态
  if (
    isDataChange(changes, area) ||
    changes.config ||
    changes.deepseekApiKey ||
    changes.aiJudgments
  ) {
    void loadState()
  }
  if (changes.config) {
    // 开社区开关即拉一次词库;日 alarm 保证后续时效
    void loadConfig().then((cfg) => {
      if (cfg.communityShare) requestCommunityRefresh()
      else {
        // 关闭时清错误缓存,别让 popup 显示过期报错
        void chrome.storage.local.remove(COMMUNITY_LAST_ERROR_KEY)
      }
    })
  }
  if (isSamplesChange(changes, area)) {
    requestSamplesSyncCheck()
  }
})

function actionFor(j: Judgment): Action {
  if (!j.isAd) return "pass"
  return j.confidence >= confidenceThreshold ? "hide" : "flag"
}

async function handleJudge(m: JudgeMessage): Promise<JudgeResponse> {
  await stateReady
  if (m.sig !== "" && whitelistSet.has(sigKey(m.sig))) {
    return { judgment: null, action: "pass", reason: "whitelisted" }
  }
  const cached = judgmentMap[m.sig]
  if (cached) {
    return { judgment: cached, action: actionFor(cached), reason: "cached" }
  }
  if (!aiEnable || !hasKey) {
    return { judgment: null, action: "pass", reason: "ai disabled or no key" }
  }
  // 并发去重:同 sig 不重复发
  const existing = inFlight.get(m.sig)
  if (existing) return existing
  // 会话上限只防猫 DeepSeek 成本爆;nano 免费本地,不套这个绳
  if (callCount >= maxCalls && aiProvider !== "nano") {
    return { judgment: null, action: "pass", reason: "session limit" }
  }
  // 预占:发起即计数,并发在途调用不绕上限
  incCallCount()
  const epoch = samplesEpoch
  const p = (async (): Promise<JudgeResponse> => {
    const [key, samples] = await Promise.all([loadApiKey(), loadSamples()])
    // Nano 路径无网络无 key;api 路径走 OpenAI 兼容 fetch
    const j =
      aiProvider === "nano"
        ? await judgeAdNano(m.sig, m.authorId, m.text, m.authorName, samples, {
            title: m.title,
            signals: m.signals
          })
        : await judgeAd(
            m.sig,
            m.authorId,
            m.text,
            m.authorName,
            key,
            samples,
            { title: m.title, signals: m.signals },
            aiModel,
            aiBaseUrl
          )
    // 判定期间样本被远端更新:旧 prompt 的结果丢弃,不落缓存
    if (epoch !== samplesEpoch) {
      return { judgment: null, action: "pass", reason: "samples changed" }
    }
    // 置信 0 且非软广 = 调用失败(HTTP 错/解析错/网络),失败不落缓存,下轮可重试
    if (!j.isAd && j.confidence === 0) {
      if (j.reason !== "no api key") recordAiError(j.reason)
      return { judgment: null, action: "pass", reason: "error" }
    }
    clearAiError()
    judgmentMap = await saveJudgment(j)
    return { judgment: j, action: actionFor(j), reason: "fresh" }
  })().finally(() => {
    inFlight.delete(m.sig)
  })
  inFlight.set(m.sig, p)
  return p
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (isJudgeMessage(msg)) {
    void handleJudge(msg).then(sendResponse)
    return true // 保持 channel 等异步响应
  }
  if (isTestKeyMessage(msg)) {
    void testApiKey(msg.apiKey, msg.baseUrl).then(sendResponse)
    return true
  }
  if (isCommunityRefreshMessage(msg)) {
    void (async (): Promise<void> => {
      try {
        const next = await refreshCommunityKw()
        sendResponse({ ok: true, result: next })
      } catch (e) {
        await chrome.storage.local.set({
          [COMMUNITY_LAST_ERROR_KEY]:
            e instanceof Error ? e.message : "社区词库刷新失败"
        })
        sendResponse({
          ok: false,
          error: e instanceof Error ? e.message : "社区词库刷新失败"
        })
      }
    })()
    return true
  }
  if (isSyncOpMessage(msg)) {
    const opMsg = msg
    void enqueueOp(async () => {
      await ensureMigrated()
      const result = await runSyncOp(opMsg)
      // 本机样本变了,在途旧样本判定回来要丢弃
      if (opMsg.op === "sampleAdd" || opMsg.op === "sampleRemove") {
        samplesEpoch++
      }
      return result
    }).then(
      (result) => sendResponse({ ok: true, result }),
      (e: unknown) =>
        sendResponse({
          ok: false,
          error: e instanceof Error ? e.message : "同步操作失败"
        })
    )
    return true
  }
  if (
    typeof msg === "object" &&
    msg !== null &&
    (msg as { type?: unknown }).type === "ensureSync"
  ) {
    void enqueueOp(() => ensureMigrated()).then(
      () => sendResponse({ ok: true }),
      (e: unknown) =>
        sendResponse({
          ok: false,
          error: e instanceof Error ? e.message : "数据迁移失败"
        })
    )
    return true
  }
  if (msg?.type === "nanoDownloaded") {
    // popup 触发下载完成:重载状态,把 nanoStatus 从 after-download 翻到 readily
    void loadState().then(() => sendResponse({ ok: true }))
    return true
  }
  if (msg?.type === "stats") {
    void (async (): Promise<void> => {
      await stateReady
      const resp: StatsResponse = {
        callCount,
        maxCalls,
        hasKey,
        aiEnable,
        aiProvider,
        nanoStatus,
        lastError
      }
      sendResponse(resp)
    })()
    return true
  }
  return
})
