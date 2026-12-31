// @vitest-environment jsdom
import { describe, expect, it } from "vitest"

import {
  clearCommunityCollapse,
  collapseCard,
  COMMUNITY_COLLAPSED_ATTR,
  communityHit,
  expandCard
} from "../community-collapse"

function answerFixture(): Element {
  document.body.innerHTML = `
    <div class="ContentItem" data-zop='{"authorName":"测"}'>
      <span class="RichText" itemprop="text">我这里加微信卖课,包教包会。</span>
      <div class="ContentItem-actions"></div>
    </div>`
  return document.querySelector(".ContentItem")!
}

function commentFixture(): Element {
  document.body.innerHTML = `
    <div class="CommentItemV2" data-id="c1">
      <a href="https://www.zhihu.com/people/t">评论者</a>
      <div class="CommentItemV2-content">
        <div class="CommentContent">私聊我领资料</div>
      </div>
    </div>`
  return document.querySelector(".CommentItemV2")!
}

describe("communityHit", () => {
  it("命中返回词列表,不命中空数组", () => {
    expect(communityHit("加微信聊聊", ["加微信", "进群"])).toEqual(["加微信"])
    expect(communityHit("正常内容", ["加微信"])).toEqual([])
    expect(communityHit("", ["加微信"])).toEqual([])
  })
})

describe("collapseCard / expandCard", () => {
  it("回答卡:设 attr、提示条插正文前、展开按钮可见;二次调用幂等", () => {
    const card = answerFixture()
    collapseCard(card, ["加微信"])
    expect(card.getAttribute(COMMUNITY_COLLAPSED_ATTR)).toBe("1")
    expect(card.querySelector(".zb-collapse-tip")?.textContent).toContain(
      "加微信"
    )
    expect(card.querySelector(".zb-collapse-expand")?.textContent).toBe(
      "展开查看"
    )
    // 提示条在正文兄弟位置(body 之前)
    const tip = card.querySelector(".zb-collapse-tip")!
    const body = card.querySelector('[itemprop="text"]')!
    expect(
      tip.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy()
    const before = card.querySelectorAll(".zb-collapse-tip").length
    collapseCard(card, ["加微信"])
    expect(card.querySelectorAll(".zb-collapse-tip").length).toBe(before)
  })

  it("评论卡:attr 打在 item、提示条注入", () => {
    const item = commentFixture()
    collapseCard(item, ["私聊我"])
    expect(item.getAttribute(COMMUNITY_COLLAPSED_ATTR)).toBe("1")
    expect(item.querySelector(".zb-collapse-tip")).not.toBeNull()
  })

  it("expandCard 摘 attr 移提示条", () => {
    const card = answerFixture()
    collapseCard(card, ["加微信"])
    expandCard(card)
    expect(card.hasAttribute(COMMUNITY_COLLAPSED_ATTR)).toBe(false)
    expect(card.querySelector(".zb-collapse-tip")).toBeNull()
  })

  it("展开按钮点击触发 expand + 自定义事件", () => {
    const card = answerFixture()
    collapseCard(card, ["加微信"])
    let fired = false
    card.addEventListener("zb-collapse-expanded", () => {
      fired = true
    })
    ;(card.querySelector(".zb-collapse-expand") as HTMLButtonElement).click()
    expect(card.hasAttribute(COMMUNITY_COLLAPSED_ATTR)).toBe(false)
    expect(fired).toBe(true)
  })

  it("clearCommunityCollapse 全量清除", () => {
    document.body.innerHTML = `
      <div class="ContentItem" data-zop='{"authorName":"测"}'>
        <span class="RichText" itemprop="text">加微信卖课</span>
      </div>
      <div class="CommentItemV2" data-id="c1">
        <a href="https://www.zhihu.com/people/t">评论者</a>
        <div class="CommentItemV2-content"><div class="CommentContent">私聊我领资料</div></div>
      </div>`
    const a = document.querySelector(".ContentItem")!
    const c = document.querySelector(".CommentItemV2")!
    collapseCard(a, ["加微信"])
    collapseCard(c, ["私聊我"])
    clearCommunityCollapse(document)
    expect(a.hasAttribute(COMMUNITY_COLLAPSED_ATTR)).toBe(false)
    expect(c.hasAttribute(COMMUNITY_COLLAPSED_ATTR)).toBe(false)
    expect(document.querySelector(".zb-collapse-tip")).toBeNull()
  })
})
