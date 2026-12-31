import { DEFAULT_AI_MODEL, type AiModel } from "~src/ai-model"
import {
  COMMENT_CONTENT_SELECTOR,
  CONTENT_SELECTOR,
  findAuthorCards,
  findCommentCards,
  findContentCards
} from "~src/author"
import {
  applyBlocklist,
  injectBlockButtons,
  injectCommentBlockButtons,
  injectCommentFlagButtons,
  injectFlagButtons,
  injectSampleButtons,
  removeFlagButtons,
  type SampleInput
} from "~src/author-block"
import {
  loadBlocklist,
  toIdSet,
  toSigKeySet,
  type BlockedAuthor
} from "~src/blocklist"
import { COMMUNITY_KW_KEY, loadCommunityKw } from "~src/community"
import {
  clearCommunityCollapse,
  collapseCard,
  communityHit
} from "~src/community-collapse"
import { getFullText, getSignature, getTextSignature } from "~src/content-sig"
import {
  collectRuleHealth,
  detectPageKind,
  type PageKind,
  type RuleHealth,
  type RuleHealthResponse
} from "~src/health"
import { scoreAdSignals } from "~src/heuristic"
import {
  clearAiMarks,
  ensureStyle,
  fixSidebarLayout,
  flagAi,
  hide,
  hideAi,
  restoreLayouts,
  unhideAi,
  unhideAll
} from "~src/hide"
import {
  loadJudgments,
  replaceJudgments,
  saveJudgment,
  type Judgment
} from "~src/judgments"
import { clipPreview } from "~src/preview"
import { RULES, type Category } from "~src/rules"
import { sigKey } from "~src/sig-key"
import { loadConfig, loadPatterns, type Config } from "~src/storage"
import {
  remoteAddBlocked,
  remoteAddSample,
  remoteAddWhitelist,
  remoteRemoveBlocked,
  remoteRemoveWhitelist
} from "~src/sync-client"
import { isDataChange } from "~src/sync-keys"
import { showUndoToast } from "~src/toast"
import { loadWhitelist } from "~src/whitelist"

type Action = "hide" | "flag" | "pass"

function isTextMatch(el: Element, text: string): boolean {
  return text === "" || el.textContent?.includes(text) === true
}

function applyTo(
  root: ParentNode,
  rules: ReadonlyArray<(typeof RULES)[number]>
): void {
  for (const rule of rules) {
    root.querySelectorAll(rule.selector).forEach((el) => {
      if (isTextMatch(el, rule.text ?? "")) {
        hide(el)
        // 侧栏藏掉后父级双列布局退单列,主列占满不贴左
        if (rule.category === "sidebar") fixSidebarLayout(el)
      }
    })
  }
}

function hideIfMatches(
  el: Element,
  rules: ReadonlyArray<(typeof RULES)[number]>
): void {
  for (const rule of rules) {
    if (el.matches(rule.selector) && isTextMatch(el, rule.text ?? "")) {
      hide(el)
      if (rule.category === "sidebar") fixSidebarLayout(el)
    }
  }
}

function activeRules(config: Config): typeof RULES {
  return RULES.filter((rule) => config[rule.category as Category] === true)
}

// AI 初筛用词:社区词启用时并进用户词(不可变重组,不 mutate 任一方)
function scoringPatterns(): string[] {
  return communityEnabled ? [...patterns, ...communityPatterns] : patterns
}

// 社区折叠通道:命中词且 AI 未开 = AI 链路的降级表现。
// 开 AI 或关社区时由调用方 clearCommunityCollapse 全量恢复。
function applyCommunityCollapse(root: ParentNode): void {
  if (!communityEnabled || aiEnable || communityPatterns.length === 0) return
  // 折叠不看作者 hash:无 hash 的水合前卡同样折叠,走原始内容卡遍历
  for (const card of findContentCards(root)) {
    if (collapsedDismissed.has(card)) continue
    const text = getFullText(card)
    const matches = communityHit(text, communityPatterns)
    if (matches.length > 0) collapseCard(card, matches)
  }
  for (const { item, text } of findCommentCards(root)) {
    if (collapsedDismissed.has(item)) continue
    const matches = communityHit(text, communityPatterns)
    if (matches.length > 0) collapseCard(item, matches)
  }
}

// 展开过的卡本会话不再折叠;事件由 community-collapse 注入的按钮 dispatch
function bindCollapseDismiss(): void {
  document.addEventListener("zb-collapse-expanded", (e) => {
    if (e.target instanceof Element) collapsedDismissed.add(e.target)
  })
}

function buildAuthorAdSet(map: Record<string, Judgment>): Set<string> {
  return new Set(
    Object.values(map)
      .filter((j) => j.isAd && j.authorId)
      .map((j) => j.authorId as string)
  )
}

let idSet: Set<string> = new Set()
let sigSet: Set<string> = new Set()
let judgmentMap: Record<string, Judgment> = {}
let whitelistSet: Set<string> = new Set()
let authorAdSet: Set<string> = new Set()
let aiEnable = false
let aiScanAll = false
let aiModel: AiModel = DEFAULT_AI_MODEL
let confidenceThreshold = 0.8
let patterns: string[] = []
// 社区词独立缓存态:与用户 patterns 分离存储,打分时合并
let communityEnabled = false
let communityPatterns: string[] = []
// 用户展开过的卡本会话不再折叠
const collapsedDismissed = new WeakSet<Element>()
// 配置变更时更新,onMutations 闭包读它,避免用启动时快照
let rules: ReadonlyArray<(typeof RULES)[number]> = []
const pendingSigs = new Set<string>()

function applyBlocklistState(list: BlockedAuthor[]): void {
  idSet = toIdSet(list)
  sigSet = toSigKeySet(list)
  applyBlocklist(document, idSet, sigSet)
}

function onBlock(
  author: { id: string; name: string; sig?: string },
  btn: HTMLButtonElement
): void {
  void remoteAddBlocked(author)
    .then((list) => {
      applyBlocklistState(list)
      const label = clipPreview(author.name || author.id, 32)
      showUndoToast(`已屏蔽 ${label}`, async () => {
        const next = await remoteRemoveBlocked(author.id)
        applyBlocklistState(next)
      })
    })
    .catch(() => flashBtnError(btn))
}

// 存储写失败(配额/异常)就地反馈,别让用户以为操作成功。
// 每按钮带序号 token:连点两次只有最后一次 timer 能复原,防旧 timer 用错的原文盖回
function flashBtnError(btn: HTMLButtonElement): void {
  btn.dataset.flashText = btn.dataset.flashText ?? btn.textContent ?? ""
  btn.textContent = "失败"
  btn.style.color = "#f53f3f"
  const seq = Number(btn.dataset.flashSeq ?? "0") + 1
  btn.dataset.flashSeq = String(seq)
  setTimeout(() => {
    if (Number(btn.dataset.flashSeq) !== seq) return
    btn.textContent = btn.dataset.flashText ?? ""
    btn.style.color = ""
    delete btn.dataset.flashSeq
    delete btn.dataset.flashText
  }, 2000)
}

// flag 卡 [藏了]:判定置信拉满落库,作者进惯犯集,当场藏
function onFlagHide(
  item: Element,
  sig: string,
  authorId: string,
  preview: string,
  btn: HTMLButtonElement
): void {
  void saveJudgment({
    sig,
    authorId,
    preview: clipPreview(preview),
    isAd: true,
    confidence: 1,
    reason: "用户确认",
    model: aiModel,
    ts: Date.now()
  })
    .then((map) => {
      judgmentMap = map
      authorAdSet = buildAuthorAdSet(map)
      hideAi(item)
      removeFlagButtons(item)
    })
    .catch(() => flashBtnError(btn))
}

// flag 卡 [正常]:进白名单解标。storage 监听会兜底同步其他卡
function onFlagNormal(
  item: Element,
  sig: string,
  preview: string,
  btn: HTMLButtonElement
): void {
  const key = sigKey(sig)
  const hadKey = key !== "" && whitelistSet.has(key)
  // 先乐观进白名单,挡住 removeFlagButtons 触发 mutation 回扫时旧缓存重新标橙框
  if (key !== "") whitelistSet.add(key)
  unhideAi(item)
  removeFlagButtons(item)
  void remoteAddWhitelist(sig, clipPreview(preview))
    .then((list) => {
      whitelistSet = new Set(list)
    })
    .catch(() => {
      if (key !== "" && !hadKey) whitelistSet.delete(key)
      applyAiCards(item)
      applyCommentAiCards(item)
      flashBtnError(btn)
    })
}

function onSample(s: SampleInput, btn: HTMLButtonElement): void {
  const sig = s.sig || getTextSignature(s.text)
  // 样本变更清旧缓存后,把当前标注直接落成判定/白名单,立刻生效
  void remoteAddSample(s.text, s.label)
    .then(() => {
      if (s.label === "ad") {
        return Promise.all([
          replaceJudgments({
            sig,
            authorId: s.authorId,
            preview: clipPreview(s.text),
            isAd: true,
            confidence: 1,
            reason: "用户标注软广",
            model: aiModel,
            ts: Date.now()
          }),
          remoteRemoveWhitelist(sig)
        ]).then(([map, list]) => {
          judgmentMap = map
          whitelistSet = new Set(list)
          authorAdSet = buildAuthorAdSet(map)
          applyAiAction(sig, "hide")
        })
      }
      return replaceJudgments()
        .then(() => remoteAddWhitelist(sig, clipPreview(s.text)))
        .then((list) => {
          whitelistSet = new Set(list)
          applyAiNormal(sig)
        })
    })
    .catch(() => flashBtnError(btn))
}

function applyAiNormal(sig: string): void {
  for (const { card } of findAuthorCards(document)) {
    if (getSignature(card) !== sig) continue
    unhideAi(card)
    removeFlagButtons(card)
  }
  for (const { item, text } of findCommentCards(document)) {
    if (getTextSignature(text) !== sig) continue
    unhideAi(item)
    removeFlagButtons(item)
  }
}

async function loadAiState(): Promise<void> {
  const [wl, cfg, pats] = await Promise.all([
    loadWhitelist(),
    loadConfig(),
    loadPatterns()
  ])
  const map = await loadJudgments(cfg.aiModel)
  judgmentMap = map
  aiModel = cfg.aiModel
  whitelistSet = new Set(wl)
  authorAdSet = buildAuthorAdSet(map)
  aiEnable = cfg.aiEnable
  aiScanAll = cfg.aiScanAll
  confidenceThreshold = cfg.aiConfidence
  patterns = pats
}

function pageTitle(): string {
  return document.title
    .replace(/^\([^)]*\)\s*/, "")
    .replace(/\s*-\s*知乎$/, "")
    .slice(0, 200)
}

function applyAiCards(root: ParentNode): void {
  if (!aiEnable) return
  for (const { card, authorId, name, title } of findAuthorCards(root)) {
    const sig = getSignature(card)
    if (sig === "") continue
    if (whitelistSet.has(sigKey(sig))) {
      unhideAi(card)
      removeFlagButtons(card)
      continue
    }
    const cached = judgmentMap[sig]
    if (cached) {
      if (cached.isAd) {
        if (cached.confidence >= confidenceThreshold) {
          hideAi(card)
          removeFlagButtons(card)
        } else {
          flagAi(card)
          injectFlagButtons(card, onFlagHide, onFlagNormal)
        }
      }
      continue
    }
    if (pendingSigs.has(sig)) continue
    const text = getFullText(card)
    if (!text) continue
    // 高召回初筛 + 可选全量送判;命中任一信号即送 LLM
    const scored = scoreAdSignals(text, scoringPatterns())
    const knownAuthor = authorId !== "" && authorAdSet.has(authorId)
    if (!aiScanAll && !scored.hit && !knownAuthor) continue
    const signals = [...scored.signals]
    if (knownAuthor) signals.push("惯犯作者")
    requestJudge(
      sig,
      authorId,
      text,
      name || authorId,
      title || pageTitle(),
      signals,
      (action) => applyAiAction(sig, action)
    )
  }
}

function applyAiAction(sig: string, action: Action): void {
  for (const { card } of findAuthorCards(document)) {
    if (getSignature(card) !== sig) continue
    // 白名单优先级高于在途 LLM 返回,防点击"非软广"后被旧请求重新藏掉
    if (whitelistSet.has(sigKey(sig))) {
      unhideAi(card)
      removeFlagButtons(card)
      continue
    }
    if (action === "hide") {
      hideAi(card)
      removeFlagButtons(card)
    } else if (action === "flag") {
      flagAi(card)
      injectFlagButtons(card, onFlagHide, onFlagNormal)
    }
  }
}

function requestJudge(
  sig: string,
  authorId: string,
  text: string,
  authorName: string,
  title: string,
  signals: string[],
  onAction: (action: Action) => void
): void {
  pendingSigs.add(sig)
  void chrome.runtime
    .sendMessage({
      type: "judge",
      sig,
      authorId,
      text,
      authorName,
      title,
      signals
    })
    .then((resp) => {
      pendingSigs.delete(sig)
      const r = resp as
        { action: Action; judgment: Judgment | null } | undefined
      if (!r || typeof r.action !== "string") return
      if (r.judgment) {
        judgmentMap[sig] = r.judgment
        if (r.judgment.isAd && r.judgment.authorId) {
          authorAdSet.add(r.judgment.authorId)
        }
      }
      onAction(r.action)
    })
    .catch(() => {
      // SW 被杀/消息端口关闭等:必删 pendingSigs,否则该卡本会话不再送判
      pendingSigs.delete(sig)
    })
}

function applyCommentAiCards(root: ParentNode): void {
  if (!aiEnable) return
  for (const { item, authorId, name, text } of findCommentCards(root)) {
    const sig = getTextSignature(text)
    if (sig === "") continue
    if (whitelistSet.has(sigKey(sig))) {
      unhideAi(item)
      removeFlagButtons(item)
      continue
    }
    const cached = judgmentMap[sig]
    if (cached) {
      if (cached.isAd) {
        if (cached.confidence >= confidenceThreshold) {
          hideAi(item)
          removeFlagButtons(item)
        } else {
          flagAi(item)
          injectCommentFlagButtons(item, onFlagHide, onFlagNormal)
        }
      }
      continue
    }
    if (pendingSigs.has(sig)) continue
    const scored = scoreAdSignals(text, scoringPatterns())
    const knownAuthor = authorId !== "" && authorAdSet.has(authorId)
    if (!aiScanAll && !scored.hit && !knownAuthor) continue
    const signals = [...scored.signals]
    if (knownAuthor) signals.push("惯犯作者")
    requestJudge(
      sig,
      authorId,
      text,
      name || authorId,
      pageTitle(),
      signals,
      (action) => applyCommentAiAction(sig, action)
    )
  }
}

function applyCommentAiAction(sig: string, action: Action): void {
  for (const { item, text } of findCommentCards(document)) {
    if (getTextSignature(text) !== sig) continue
    if (whitelistSet.has(sigKey(sig))) {
      unhideAi(item)
      removeFlagButtons(item)
      continue
    }
    if (action === "hide") {
      hideAi(item)
      removeFlagButtons(item)
    } else if (action === "flag") {
      flagAi(item)
      injectCommentFlagButtons(item, onFlagHide, onFlagNormal)
    }
  }
}

function injectCardButtons(root: Element): void {
  injectBlockButtons(root, onBlock)
  injectSampleButtons(root, onSample)
  injectFlagButtons(root, onFlagHide, onFlagNormal)
}

function injectCommentButtons(root: ParentNode): void {
  injectCommentBlockButtons(root, onBlock)
  injectCommentFlagButtons(root, onFlagHide, onFlagNormal)
}

function mutationTargetCard(m: MutationRecord): Element | null {
  const target =
    m.target.nodeType === Node.ELEMENT_NODE
      ? (m.target as Element)
      : m.target.parentElement
  return target?.closest(CONTENT_SELECTOR) ?? null
}

function commentItemFor(el: Element): Element | null {
  const content = el.closest(COMMENT_CONTENT_SELECTOR)
  if (content) {
    return content.closest("div[data-id]") ?? content.parentElement
  }
  const item = el.closest("div[data-id]")
  return item?.querySelector(COMMENT_CONTENT_SELECTOR) ? item : null
}

function mutationTargetComment(m: MutationRecord): Element | null {
  const target =
    m.target.nodeType === Node.ELEMENT_NODE
      ? (m.target as Element)
      : m.target.parentElement
  return target ? commentItemFor(target) : null
}

function onMutations(
  mutations: MutationRecord[],
  rules: ReadonlyArray<(typeof RULES)[number]>
): void {
  for (const m of mutations) {
    for (const node of m.addedNodes) {
      if (node.nodeType !== Node.ELEMENT_NODE) continue
      const el = node as Element
      hideIfMatches(el, rules)
      applyTo(el, rules)
      applyBlocklist(el, idSet, sigSet)
      applyCommunityCollapse(el)
      applyAiCards(el)
      applyCommentAiCards(el)
      injectCardButtons(el)
      injectCommentButtons(el)
      // actions 行可能在卡片插入后才由 React 补上,只扫新增子树找不到祖先卡
      const card = el.closest(CONTENT_SELECTOR)
      if (card && card !== el) injectCardButtons(card)
      const comment = el.closest(COMMENT_CONTENT_SELECTOR)
      if (comment && comment !== el) {
        applyCommunityCollapse(comment)
        applyCommentAiCards(comment)
        injectCommentButtons(comment)
      }
      const commentItem = commentItemFor(el)
      if (commentItem && commentItem !== el) {
        applyBlocklist(commentItem, idSet, sigSet)
        applyCommunityCollapse(commentItem)
        applyCommentAiCards(commentItem)
        injectCommentButtons(commentItem)
      }
    }
    if (m.type === "attributes") {
      const attrTarget =
        m.target.nodeType === Node.ELEMENT_NODE ? (m.target as Element) : null
      if (attrTarget) {
        hideIfMatches(attrTarget, rules)
        applyTo(attrTarget, rules)
      }
    }
    // React 重渲 actions 会删掉注入按钮;removedNodes 没有新增节点可扫,补回祖先卡
    const targetCard = mutationTargetCard(m)
    if (targetCard) {
      // 服务端首屏卡可能先无作者 hash,水合后才补 data 属性;此时要补跑屏蔽/AI
      if (m.type === "attributes") {
        applyBlocklist(targetCard, idSet, sigSet)
        applyCommunityCollapse(targetCard)
        applyAiCards(targetCard)
      }
      injectCardButtons(targetCard)
    }
    const targetComment = mutationTargetComment(m)
    if (targetComment) {
      applyBlocklist(targetComment, idSet, sigSet)
      applyCommunityCollapse(targetComment)
      applyCommentAiCards(targetComment)
      injectCommentButtons(targetComment)
    }
  }
}

export function getRuleHealth(
  pageKind: PageKind = detectPageKind(location)
): RuleHealth[] {
  return collectRuleHealth(document, new Set(rules.map((r) => r.id)), pageKind)
}

export function start(): void {
  ensureStyle()
  bindCollapseDismiss()
  chrome.runtime.onMessage.addListener(
    (msg: unknown, _sender, sendResponse) => {
      if (
        typeof msg === "object" &&
        msg !== null &&
        (msg as { type?: unknown }).type === "ruleHealth"
      ) {
        const pageKind = detectPageKind(location)
        const resp: RuleHealthResponse = {
          path: location.pathname,
          pageKind,
          rules: getRuleHealth(pageKind)
        }
        sendResponse(resp)
      }
    }
  )
  // 先挂监听再加载:避免初始化窗口内到达的跨设备同步更新被漏掉
  chrome.storage.onChanged.addListener((changes, area) => {
    if (isDataChange(changes, area)) {
      void Promise.all([loadBlocklist(), loadWhitelist(), loadPatterns()]).then(
        ([blocked, wl, pats]) => {
          idSet = toIdSet(blocked)
          sigSet = toSigKeySet(blocked)
          whitelistSet = new Set(wl)
          patterns = pats
          applyBlocklist(document, idSet, sigSet)
          applyAiCards(document)
          applyCommentAiCards(document)
        }
      )
    }
    if (changes.aiJudgments) {
      const next = changes.aiJudgments.newValue
      if (
        !next ||
        (typeof next === "object" && Object.keys(next).length === 0)
      ) {
        // 缓存被清空(换样本等):摘掉旧 AI 隐藏/橙框,按新状态重扫
        clearAiMarks(document)
        removeFlagButtons(document)
      }
    }
    if (changes[COMMUNITY_KW_KEY]) {
      // 社区词库被后台刷新:更新内存态并重扫折叠
      void loadCommunityKw().then((kw) => {
        communityPatterns = kw ? kw.patterns : []
        applyCommunityCollapse(document)
      })
    }
    if (changes.config) {
      // 分类开关变了:摘全部规则隐藏 attr,按新配置全量重扫。
      // 布局修复先复原;重扫后 sidebar 类仍开则重新标。
      void loadConfig().then((cfg) => {
        rules = activeRules(cfg)
        restoreLayouts(document)
        unhideAll(document)
        applyTo(document, rules)
        communityEnabled = cfg.communityShare
        if (!communityEnabled) clearCommunityCollapse(document)
      })
    }
    if (changes.config || changes.aiJudgments || isDataChange(changes, area)) {
      const wasAiEnabled = aiEnable
      void loadAiState().then(() => {
        if (wasAiEnabled && !aiEnable) {
          // 关 AI:摘橙框/已藏 + flag 按钮,不碰规则和黑名单的隐藏
          clearAiMarks(document)
          removeFlagButtons(document)
        }
        if (aiEnable) {
          // 折叠是 AI 未开时的降级表现:开 AI 即全量恢复,交给 AI 重判
          clearCommunityCollapse(document)
        } else {
          applyCommunityCollapse(document)
        }
        applyAiCards(document)
        applyCommentAiCards(document)
      })
    }
  })
  void Promise.all([
    loadConfig(),
    loadBlocklist(),
    loadWhitelist(),
    loadPatterns()
  ]).then(async ([config, blocked, wl, pats]) => {
    const map = await loadJudgments(config.aiModel)
    rules = activeRules(config)
    idSet = toIdSet(blocked)
    sigSet = toSigKeySet(blocked)
    judgmentMap = map
    aiModel = config.aiModel
    whitelistSet = new Set(wl)
    authorAdSet = buildAuthorAdSet(map)
    aiEnable = config.aiEnable
    aiScanAll = config.aiScanAll
    confidenceThreshold = config.aiConfidence
    patterns = pats
    communityEnabled = config.communityShare
    applyTo(document, rules)
    applyBlocklist(document, idSet, sigSet)
    applyAiCards(document)
    applyCommentAiCards(document)
    injectBlockButtons(document, onBlock)
    injectSampleButtons(document, onSample)
    injectFlagButtons(document, onFlagHide, onFlagNormal)
    injectCommentButtons(document)
    void loadCommunityKw().then((kw) => {
      communityPatterns = kw ? kw.patterns : []
      applyCommunityCollapse(document)
    })
    void chrome.runtime.sendMessage({ type: "ensureSync" }).catch(() => {})
    const observer = new MutationObserver((muts) => onMutations(muts, rules))
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: [
        "data-za-extra-module",
        "data-zop",
        "data-za-detail-view-path-module"
      ]
    })
  })
}
