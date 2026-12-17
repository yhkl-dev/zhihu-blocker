// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest"

import { getFullText, getSignature } from "../content-sig"

function makeCard(authorName: string, body: string): HTMLElement {
  const card = document.createElement("div")
  card.className = "ContentItem"
  card.setAttribute("data-zop", JSON.stringify({ authorName }))
  const span = document.createElement("span")
  span.setAttribute("itemprop", "text")
  span.textContent = body
  card.append(span)
  return card
}

beforeEach(() => {
  document.body.innerHTML = ""
})

describe("content-sig", () => {
  it("剥掉新版摘要把作者名拼进正文的前缀", () => {
    const card = makeCard("张三", "张三： 这是正文内容")
    expect(getFullText(card)).toBe("这是正文内容")
    expect(getSignature(card)).toBe("这是正文内容")
  })

  it("同内容不同作者签名一致", () => {
    const body = "这是一段被复制粘贴的推广文案，内容完全一样。"
    const a = makeCard("张三", `张三： ${body}`)
    const b = makeCard("李四比较长", `李四比较长： ${body}`)
    expect(getSignature(a)).toBe(getSignature(b))
  })

  it("正文不以作者名开头时不误剥", () => {
    const card = makeCard("张三", "张三丰是一个人物")
    expect(getFullText(card)).toBe("张三丰是一个人物")
  })

  it("无 data-zop 时回退卡片全文", () => {
    const card = document.createElement("div")
    card.textContent = "纯文本"
    expect(getSignature(card)).toBe("纯文本")
  })
})
