import { describe, expect, it } from "vitest"

import { isSuspicious, matchesAdCopy, scoreAdSignals } from "../heuristic"

describe("isSuspicious", () => {
  it("命中关键词返 hit true", () => {
    expect(isSuspicious("加微信领资料", ["加微信"]).hit).toBe(true)
  })

  it("无关键词放行", () => {
    expect(isSuspicious("正常经验分享", ["加微信"]).hit).toBe(false)
  })

  it("空 patterns 放行", () => {
    expect(isSuspicious("任意内容", []).hit).toBe(false)
  })

  it("空文本放行", () => {
    expect(isSuspicious("", ["加微信"]).hit).toBe(false)
  })

  it("matches 记命中词", () => {
    const r = isSuspicious("加微信和公众号", ["加微信", "公众号"])
    expect(r.matches).toEqual(["加微信", "公众号"])
  })
})

describe("matchesAdCopy", () => {
  it("月入话术命中", () => {
    expect(matchesAdCopy("月入过万不是梦")).toBe(true)
  })

  it("限时话术命中", () => {
    expect(matchesAdCopy("限时免费领取")).toBe(true)
  })

  it("正常内容不命中", () => {
    expect(matchesAdCopy("今天天气不错")).toBe(false)
  })

  it("空文本不命中", () => {
    expect(matchesAdCopy("")).toBe(false)
  })
})

describe("scoreAdSignals", () => {
  it("联系方式 + 导流动作高分命中", () => {
    const r = scoreAdSignals("加我微信 abc12345，评论区置顶链接领取资料")
    expect(r.hit).toBe(true)
    expect(r.signals).toContain("联系方式")
    expect(r.signals).toContain("导流动作")
  })

  it("普通提到公众号不命中", () => {
    const r = scoreAdSignals("我平时看公众号文章，也关注知乎上的行业讨论")
    expect(r.hit).toBe(false)
    expect(r.score).toBe(0)
  })

  it("夸张种草 + 收益叠加命中", () => {
    const r = scoreAdSignals("亲测有效，副业月入两万，闭眼入")
    expect(r.hit).toBe(true)
    expect(r.signals.length).toBeGreaterThan(1)
  })

  it("用户关键词命中直接触发", () => {
    const r = scoreAdSignals("这个词普通内容里出现", ["普通内容"])
    expect(r.hit).toBe(true)
    expect(r.signals.join()).toContain("关键词")
  })

  it("空文本不命中", () => {
    expect(scoreAdSignals("").hit).toBe(false)
  })
})
