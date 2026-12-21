// 作者黑名单应用 + 屏蔽按钮 + 样本标注按钮 + flag 卡确认按钮注入。
// 按钮塞进 ContentItem-actions 行;评论按钮塞进评论操作区或正文后的兄弟容器。
// 样式走 hide.ts 注入的 .zb-btn class。
import {
  commentAuthorKey,
  findAuthorCards,
  findCommentCards,
  type CommentCard
} from "~src/author"
import { type BlockedAuthorInput } from "~src/blocklist"
import { getFullText, getSignature, getTextSignature } from "~src/content-sig"
import { AI_FLAG_ATTR, hideAuthorCard, unhideAuthorCard } from "~src/hide"
import { sigKey } from "~src/sig-key"

const BLOCK_BTN_ATTR = "data-zhihu-blocker-btn"
const SAMPLE_BTN_ATTR = "data-zhihu-blocker-sample-btn"
const FLAG_BTN_ATTR = "data-zhihu-blocker-flag-btn"
const COMMENT_ACTIONS_HOST_ATTR = "data-zhihu-blocker-comment-actions"
const ACTIONS_SELECTOR = ".ContentItem-actions"
const COMMENT_ACTIONS_SELECTOR =
  ".CommentItemV2-footer, .CommentItem-footer, .CommentItemV2-actions, .CommentActions"

export type BlockHandler = (
  author: BlockedAuthorInput,
  btn: HTMLButtonElement
) => void
export type FlagHideHandler = (
  item: Element,
  sig: string,
  authorId: string,
  preview: string,
  btn: HTMLButtonElement
) => void
export type FlagNormalHandler = (
  item: Element,
  sig: string,
  preview: string,
  btn: HTMLButtonElement
) => void

export function applyBlocklist(
  root: ParentNode,
  idSet: ReadonlySet<string>,
  sigKeySet: ReadonlySet<string>
): void {
  for (const { card, authorId } of findAuthorCards(root)) {
    const key = sigKey(getSignature(card))
    if (idSet.has(authorId) || (key !== "" && sigKeySet.has(key))) {
      hideAuthorCard(card)
    } else {
      unhideAuthorCard(card)
    }
  }
  for (const { item, authorId } of findCommentCards(root)) {
    const key = commentAuthorKey(authorId)
    if (key !== "" && idSet.has(key)) {
      hideAuthorCard(item)
    } else {
      unhideAuthorCard(item)
    }
  }
}

// 评论按钮必须挂在 .CommentContent 外,否则会污染正文 textContent 与内容签名
function ensureCommentActionHost(card: CommentCard): Element {
  const existing = card.item.querySelector(`[${COMMENT_ACTIONS_HOST_ATTR}]`)
  if (existing) return existing
  const known = card.item.querySelector(COMMENT_ACTIONS_SELECTOR)
  if (known) return known
  const host = document.createElement("div")
  host.className = "zb-comment-actions"
  host.setAttribute(COMMENT_ACTIONS_HOST_ATTR, "1")
  card.content.after(host)
  return host
}

function makeButton(
  text: string,
  cls: string,
  attr: string,
  onClick: (btn: HTMLButtonElement) => void
): HTMLButtonElement {
  const btn = document.createElement("button")
  btn.type = "button"
  btn.textContent = text
  btn.setAttribute(attr, "1")
  btn.className = cls
  btn.addEventListener("click", (e) => {
    e.preventDefault()
    e.stopPropagation()
    onClick(btn)
  })
  return btn
}

export function injectBlockButtons(
  root: ParentNode,
  onBlock: BlockHandler
): void {
  for (const { card, authorId, name } of findAuthorCards(root)) {
    if (card.querySelector(`[${BLOCK_BTN_ATTR}]`)) continue
    const actions = card.querySelector(ACTIONS_SELECTOR)
    if (!actions) continue
    const sig = getSignature(card)
    const btn = makeButton("屏蔽", "zb-btn", BLOCK_BTN_ATTR, (clicked) =>
      onBlock({ id: authorId, name, sig }, clicked)
    )
    btn.title = `屏蔽 ${name || authorId} 及相似内容`
    actions.append(btn)
  }
}

export function injectCommentBlockButtons(
  root: ParentNode,
  onBlock: BlockHandler
): void {
  for (const card of findCommentCards(root)) {
    const key = commentAuthorKey(card.authorId)
    if (key === "") continue
    if (card.item.querySelector(`[${BLOCK_BTN_ATTR}]`)) continue
    const btn = makeButton("屏蔽", "zb-btn", BLOCK_BTN_ATTR, (clicked) =>
      onBlock({ id: key, name: card.name }, clicked)
    )
    btn.title = `屏蔽 ${card.name || card.authorId}`
    ensureCommentActionHost(card).append(btn)
  }
}

// 橙框卡补闭环:[藏了]=置信拉满直接藏,[正常]=进白名单解标。
// 只在带 AI_FLAG_ATTR 的卡上注入,解标/藏掉后按钮随 attr 一起摘。
export function injectFlagButtons(
  root: ParentNode,
  onHide: FlagHideHandler,
  onNormal: FlagNormalHandler
): void {
  for (const { card, authorId } of findAuthorCards(root)) {
    if (!card.hasAttribute(AI_FLAG_ATTR)) continue
    if (card.querySelector(`[${FLAG_BTN_ATTR}]`)) continue
    const actions = card.querySelector(ACTIONS_SELECTOR)
    if (!actions) continue
    const sig = getSignature(card)
    if (sig === "") continue
    const preview = getFullText(card)
    actions.append(
      makeButton("藏了", "zb-btn zb-btn-danger", FLAG_BTN_ATTR, (btn) =>
        onHide(card, sig, authorId, preview, btn)
      )
    )
    actions.append(
      makeButton("正常", "zb-btn zb-btn-ok", FLAG_BTN_ATTR, (btn) =>
        onNormal(card, sig, preview, btn)
      )
    )
  }
}

export function injectCommentFlagButtons(
  root: ParentNode,
  onHide: FlagHideHandler,
  onNormal: FlagNormalHandler
): void {
  for (const card of findCommentCards(root)) {
    if (!card.item.hasAttribute(AI_FLAG_ATTR)) continue
    if (card.item.querySelector(`[${FLAG_BTN_ATTR}]`)) continue
    const sig = getTextSignature(card.text)
    if (sig === "") continue
    const host = ensureCommentActionHost(card)
    host.append(
      makeButton("藏了", "zb-btn zb-btn-danger", FLAG_BTN_ATTR, (btn) =>
        onHide(card.item, sig, card.authorId, card.text, btn)
      )
    )
    host.append(
      makeButton("正常", "zb-btn zb-btn-ok", FLAG_BTN_ATTR, (btn) =>
        onNormal(card.item, sig, card.text, btn)
      )
    )
  }
}

// 移掉 root 内全部 flag 按钮:卡解标(或关 AI 清标)后按钮不能变成孤儿
export function removeFlagButtons(root: ParentNode): void {
  for (const btn of root.querySelectorAll(`[${FLAG_BTN_ATTR}]`)) {
    btn.remove()
  }
  for (const host of root.querySelectorAll(`[${COMMENT_ACTIONS_HOST_ATTR}]`)) {
    if (host.childElementCount === 0) host.remove()
  }
}

export interface SampleInput {
  text: string
  label: "ad" | "notad"
  sig: string
  authorId: string
}

// 注入"软广/非软广"标注按钮,点击抽全文回调。供 few-shot 样本库。
export function injectSampleButtons(
  root: ParentNode,
  onSample: (s: SampleInput, btn: HTMLButtonElement) => void
): void {
  for (const { card, authorId } of findAuthorCards(root)) {
    if (card.querySelector(`[${SAMPLE_BTN_ATTR}]`)) continue
    const actions = card.querySelector(ACTIONS_SELECTOR)
    if (!actions) continue
    for (const label of ["ad", "notad"] as const) {
      const btn = makeButton(
        label === "ad" ? "软广" : "非软广",
        "zb-btn",
        SAMPLE_BTN_ATTR,
        (clicked) => {
          const text = getFullText(card)
          if (!text) return
          onSample({ text, label, sig: getSignature(card), authorId }, clicked)
        }
      )
      btn.dataset.label = label
      btn.title = label === "ad" ? "标为软广样本" : "标为非软广样本"
      actions.append(btn)
    }
  }
}
