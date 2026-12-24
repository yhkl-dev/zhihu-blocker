// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  applyBlocklist,
  injectBlockButtons,
  injectCommentBlockButtons,
  injectCommentFlagButtons,
  injectFlagButtons,
  removeFlagButtons
} from "../author-block"
import { getTextSignature } from "../content-sig"
import { AI_FLAG_ATTR, AUTHOR_BLOCKED_ATTR } from "../hide"

function buildCard(): HTMLElement {
  document.body.innerHTML = `
    <div class="ContentItem" data-zop='{"authorName":"作者A"}'
         data-za-extra-module='{"card":{"content":{"author_member_hash_id":"hash-a"}}}'>
      <span itemprop="text">作者A：一段回答正文</span>
      <div class="ContentItem-actions"></div>
    </div>`
  return document.querySelector(".ContentItem") as HTMLElement
}

function buildComment(text = "加我微信领资料"): HTMLElement {
  document.body.innerHTML = `
    <div class="CommentItemV2" data-id="c1">
      <a href="https://www.zhihu.com/people/abc123">评论者</a>
      <div class="CommentItemV2-content">
        <div class="CommentContent">${text}</div>
      </div>
    </div>`
  return document.querySelector(".CommentItemV2") as HTMLElement
}

beforeEach(() => {
  document.body.innerHTML = ""
})

describe("评论黑名单应用", () => {
  it("只匹配 people: 命名空间,原始 slug 不误伤", () => {
    const item = buildComment()
    applyBlocklist(document, new Set(["abc123"]), new Set())
    expect(item.hasAttribute(AUTHOR_BLOCKED_ATTR)).toBe(false)
    applyBlocklist(document, new Set(["people:abc123"]), new Set())
    expect(item.hasAttribute(AUTHOR_BLOCKED_ATTR)).toBe(true)
    applyBlocklist(document, new Set(), new Set())
    expect(item.hasAttribute(AUTHOR_BLOCKED_ATTR)).toBe(false)
  })
})

describe("评论按钮注入", () => {
  it("屏蔽按钮挂正文外,不污染正文签名,回调带 people: id", () => {
    const item = buildComment()
    const content = item.querySelector(".CommentContent") as HTMLElement
    const before = getTextSignature(content.textContent ?? "")
    const onBlock = vi.fn()
    injectCommentBlockButtons(document, onBlock)
    injectCommentBlockButtons(document, onBlock)
    const btns = document.querySelectorAll(".zb-comment-actions .zb-btn")
    expect(btns).toHaveLength(1)
    expect(content.querySelector("button")).toBeNull()
    expect(getTextSignature(content.textContent ?? "")).toBe(before)
    ;(btns[0] as HTMLButtonElement).click()
    expect(onBlock).toHaveBeenCalledWith(
      { id: "people:abc123", name: "评论者" },
      btns[0]
    )
  })

  it("无作者 id 的评论不注入屏蔽按钮", () => {
    document.body.innerHTML = `
      <div data-id="c1"><div class="CommentContent">正文</div></div>`
    injectCommentBlockButtons(document, vi.fn())
    expect(document.querySelector(".zb-btn")).toBeNull()
  })

  it("flag 按钮只在 AI_FLAG_ATTR 上注入,正常按钮带预览且正文不变", () => {
    const item = buildComment("疑似导流评论")
    const content = item.querySelector(".CommentContent") as HTMLElement
    const before = getTextSignature(content.textContent ?? "")
    const onHide = vi.fn()
    const onNormal = vi.fn()
    injectCommentFlagButtons(document, onHide, onNormal)
    expect(document.querySelectorAll(".zb-btn")).toHaveLength(0)

    item.setAttribute(AI_FLAG_ATTR, "1")
    injectCommentFlagButtons(document, onHide, onNormal)
    const btns = Array.from(
      document.querySelectorAll<HTMLButtonElement>(".zb-btn")
    )
    expect(btns.map((b) => b.textContent)).toEqual(["藏了", "正常"])
    expect(content.querySelector("button")).toBeNull()
    expect(getTextSignature(content.textContent ?? "")).toBe(before)

    btns[1].click()
    expect(onNormal).toHaveBeenCalledWith(
      item,
      getTextSignature("疑似导流评论"),
      "疑似导流评论",
      btns[1]
    )
    btns[0].click()
    expect(onHide).toHaveBeenCalledWith(
      item,
      getTextSignature("疑似导流评论"),
      "abc123",
      "疑似导流评论",
      btns[0]
    )
  })

  it("removeFlagButtons 清掉评论按钮并移除空容器", () => {
    const item = buildComment()
    item.setAttribute(AI_FLAG_ATTR, "1")
    injectCommentFlagButtons(document, vi.fn(), vi.fn())
    expect(document.querySelector(".zb-comment-actions")).not.toBeNull()
    removeFlagButtons(document)
    expect(document.querySelectorAll(".zb-btn")).toHaveLength(0)
    expect(document.querySelector(".zb-comment-actions")).toBeNull()
  })
})

describe("回答卡按钮兼容", () => {
  it("flag 按钮携带卡片正文预览", () => {
    const card = buildCard()
    card.setAttribute(AI_FLAG_ATTR, "1")
    const onNormal = vi.fn()
    injectFlagButtons(document, vi.fn(), onNormal)
    const normalBtn = document.querySelector<HTMLButtonElement>(
      ".ContentItem-actions .zb-btn-ok"
    )
    normalBtn?.click()
    expect(onNormal).toHaveBeenCalledWith(
      card,
      getTextSignature("一段回答正文"),
      "一段回答正文",
      normalBtn
    )
  })

  it("屏蔽按钮仍走原回调", () => {
    const card = buildCard()
    const onBlock = vi.fn()
    injectBlockButtons(document, onBlock)
    const btn = document.querySelector<HTMLButtonElement>(
      ".ContentItem-actions .zb-btn"
    )
    btn?.click()
    expect(onBlock).toHaveBeenCalledWith(
      {
        id: "hash-a",
        name: "作者A",
        sig: getTextSignature("一段回答正文")
      },
      btn
    )
  })
})
