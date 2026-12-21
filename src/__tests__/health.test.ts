// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest"

import { collectRuleHealth, detectPageKind } from "../health"

beforeEach(() => {
  document.body.innerHTML = ""
})

describe("collectRuleHealth", () => {
  it("按选择器 + 文本统计命中并带上开关状态", () => {
    const ad = document.createElement("div")
    ad.className = "TopstoryItem--advertCard"
    const side = document.createElement("div")
    side.setAttribute("data-za-detail-view-path-module", "RightSideBar")
    const creator = document.createElement("div")
    creator.className = "Card CreatorEntrance"
    creator.textContent = "创作中心"
    document.body.append(ad, side, creator)

    const list = collectRuleHealth(document, new Set(["feed-ad-card"]))
    const byId = Object.fromEntries(list.map((r) => [r.id, r]))
    expect(byId["feed-ad-card"]).toMatchObject({
      enabled: true,
      hits: 1
    })
    expect(byId["feed-ad-card"].label).toBeTruthy()
    expect(byId["home-sidebar"]).toMatchObject({
      enabled: false,
      hits: 1
    })
    expect(byId["creator-center"].hits).toBe(1)
  })

  it("文本不匹配不计入", () => {
    const card = document.createElement("div")
    card.className = "TopstoryItem--advertCard"
    card.textContent = "普通内容"
    document.body.append(card)
    const list = collectRuleHealth(document, new Set())
    expect(list.find((r) => r.id === "feed-ad-card")?.hits).toBe(1)
    // 非侧栏容器里的裸 Card 不该被 text 规则命中
    const bare = document.createElement("div")
    bare.className = "Card"
    bare.textContent = "创作中心"
    document.body.append(bare)
    const list2 = collectRuleHealth(document, new Set())
    expect(list2.find((r) => r.id === "creator-center")?.hits).toBe(0)
  })

  it("按页面类型区分疑似失效/未出现/不适用", () => {
    const active = new Set([
      "home-sidebar",
      "feed-ad-card",
      "question-sidebar",
      "creator-center"
    ])
    const list = collectRuleHealth(document, active, "home")
    const byId = Object.fromEntries(list.map((r) => [r.id, r]))
    expect(byId["home-sidebar"].status).toBe("missing")
    expect(byId["feed-ad-card"].status).toBe("empty")
    expect(byId["question-sidebar"].status).toBe("not-applicable")
    expect(byId["feed-ad-card"].enabled).toBe(true)
    const disabled = collectRuleHealth(document, new Set(), "home")
    expect(disabled.find((r) => r.id === "home-sidebar")?.status).toBe(
      "disabled"
    )
  })

  it("搜索页/用户主页:侧栏规则可判 ok/missing,其余不适用", () => {
    const searchSide = document.createElement("div")
    searchSide.className = "SearchSideBar"
    document.body.append(searchSide)
    const searchOk = collectRuleHealth(
      document,
      new Set(["home-sidebar", "trending-search", "feed-ad-card"]),
      "search"
    )
    const searchById = Object.fromEntries(searchOk.map((r) => [r.id, r]))
    expect(searchById["home-sidebar"]).toMatchObject({
      status: "ok",
      hits: 1
    })
    expect(searchById["trending-search"].status).toBe("empty")
    expect(searchById["feed-ad-card"].status).toBe("not-applicable")

    document.body.innerHTML = ""
    const searchMissing = collectRuleHealth(
      document,
      new Set(["home-sidebar"]),
      "search"
    )
    expect(searchMissing.find((r) => r.id === "home-sidebar")?.status).toBe(
      "missing"
    )

    const profileSide = document.createElement("div")
    profileSide.className = "Profile-sideColumn"
    document.body.append(profileSide)
    const profile = collectRuleHealth(
      document,
      new Set(["home-sidebar"]),
      "profile"
    )
    expect(profile.find((r) => r.id === "home-sidebar")).toMatchObject({
      status: "ok",
      hits: 1
    })
  })

  it("命中即 ok,不再按预期标 missing", () => {
    const side = document.createElement("div")
    side.setAttribute("data-za-detail-view-path-module", "RightSideBar")
    document.body.append(side)
    const list = collectRuleHealth(document, new Set(["home-sidebar"]), "home")
    expect(list.find((r) => r.id === "home-sidebar")?.status).toBe("ok")
  })
})

describe("detectPageKind", () => {
  it("识别知乎常见页面", () => {
    expect(detectPageKind({ hostname: "www.zhihu.com", pathname: "/" })).toBe(
      "home"
    )
    expect(
      detectPageKind({
        hostname: "www.zhihu.com",
        pathname: "/question/123"
      })
    ).toBe("question")
    expect(
      detectPageKind({ hostname: "www.zhihu.com", pathname: "/search" })
    ).toBe("search")
    expect(
      detectPageKind({ hostname: "www.zhihu.com", pathname: "/people/abc" })
    ).toBe("profile")
    expect(
      detectPageKind({ hostname: "zhuanlan.zhihu.com", pathname: "/p/123" })
    ).toBe("article")
    expect(
      detectPageKind({ hostname: "www.zhihu.com", pathname: "/pin/123" })
    ).toBe("other")
  })
})
