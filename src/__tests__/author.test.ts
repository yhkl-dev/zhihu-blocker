// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest"

import { findAuthorCards, findCommentCards } from "../author"

beforeEach(() => {
  document.body.innerHTML = ""
})

describe("findAuthorCards", () => {
  it("解析 data-zop 与 author_member_hash_id", () => {
    const card = document.createElement("div")
    card.className = "ContentItem"
    card.setAttribute("data-zop", JSON.stringify({ authorName: "张三" }))
    card.setAttribute(
      "data-za-extra-module",
      JSON.stringify({ card: { content: { author_member_hash_id: "hash1" } } })
    )
    document.body.append(card)
    expect(findAuthorCards(document)).toMatchObject([
      { authorId: "hash1", name: "张三" }
    ])
  })

  it("属性变化后缓存失效", () => {
    const card = document.createElement("div")
    card.className = "ContentItem"
    card.setAttribute("data-zop", JSON.stringify({ authorName: "张三" }))
    card.setAttribute(
      "data-za-extra-module",
      JSON.stringify({ card: { content: { author_member_hash_id: "h1" } } })
    )
    document.body.append(card)
    expect(findAuthorCards(document)[0].authorId).toBe("h1")
    card.setAttribute(
      "data-za-extra-module",
      JSON.stringify({ card: { content: { author_member_hash_id: "h2" } } })
    )
    expect(findAuthorCards(document)[0].authorId).toBe("h2")
  })
})

describe("findCommentCards", () => {
  it("从 .CommentContent 找评论项、作者 hash 与正文", () => {
    const item = document.createElement("div")
    item.setAttribute("data-id", "1")
    item.innerHTML = `
      <a href="https://www.zhihu.com/people/abc123">评论者</a>
      <div class="CommentContent">加我微信领资料</div>
    `
    document.body.append(item)
    expect(findCommentCards(document)).toMatchObject([
      { authorId: "abc123", name: "评论者", text: "加我微信领资料" }
    ])
  })

  it("头像链接在前时仍能取到用户名", () => {
    const item = document.createElement("div")
    item.setAttribute("data-id", "2")
    item.innerHTML = `
      <div><a href="https://www.zhihu.com/people/avatar123"><img alt="头像用户名"></a></div>
      <div><a href="https://www.zhihu.com/people/avatar123">文本用户名</a></div>
      <div class="CommentContent">评论正文</div>
    `
    document.body.append(item)
    expect(findCommentCards(document)).toMatchObject([
      { authorId: "avatar123", name: "文本用户名", text: "评论正文" }
    ])
  })

  it("同一评论项只返回一次", () => {
    const item = document.createElement("div")
    item.setAttribute("data-id", "1")
    item.innerHTML = `
      <a href="https://www.zhihu.com/people/abc123">评论者</a>
      <div class="CommentContent">第一段</div>
      <div class="CommentContent">第二段</div>
    `
    document.body.append(item)
    expect(findCommentCards(document)).toHaveLength(1)
  })

  it("无 data-id 时用父节点兜底,空正文跳过", () => {
    const wrapEmpty = document.createElement("div")
    const empty = document.createElement("div")
    empty.className = "CommentContent"
    wrapEmpty.append(empty)
    const wrap = document.createElement("div")
    const content = document.createElement("div")
    content.className = "CommentContent"
    content.textContent = "正文"
    wrap.append(content)
    document.body.append(wrapEmpty, wrap)
    const list = findCommentCards(document)
    expect(list).toHaveLength(1)
    expect(list[0].text).toBe("正文")
    expect(list[0].authorId).toBe("")
  })
})
