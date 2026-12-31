import { mkdtemp, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import {
  chromium,
  expect,
  test,
  type BrowserContext,
  type Page,
  type Worker
} from "@playwright/test"

import { HOME_HTML, PROFILE_HTML, QUESTION_HTML, SEARCH_HTML } from "./fixtures"

const extensionPath = path.resolve(process.cwd(), "build/chrome-mv3-prod")

interface FixtureContext {
  context: BrowserContext
  worker: Worker
  userDataDir: string
}

async function launchWithExtension(
  viewport: { width: number; height: number } = { width: 1400, height: 1000 }
): Promise<FixtureContext> {
  const userDataDir = await mkdtemp(
    path.join(os.tmpdir(), "zhihu-blocker-e2e-")
  )
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
  const launchOptions: Parameters<typeof chromium.launchPersistentContext>[1] =
    {
      headless: true,
      viewport,
      args: [
        `--disable-extensions-except=${extensionPath}`,
        `--load-extension=${extensionPath}`,
        "--no-first-run"
      ],
      ...(executablePath
        ? { executablePath }
        : { channel: "chromium" as const })
    }
  const context = await chromium.launchPersistentContext(
    userDataDir,
    launchOptions
  )
  await context.route("https://www.zhihu.com/**", async (route) => {
    const url = new URL(route.request().url())
    const body = url.pathname.startsWith("/question/")
      ? QUESTION_HTML
      : url.pathname.startsWith("/search")
        ? SEARCH_HTML
        : url.pathname.startsWith("/people/")
          ? PROFILE_HTML
          : HOME_HTML
    await route.fulfill({
      status: 200,
      contentType: "text/html; charset=utf-8",
      body
    })
  })
  const worker =
    context.serviceWorkers()[0] ??
    (await context.waitForEvent("serviceworker", { timeout: 10_000 }))
  return { context, worker, userDataDir }
}

async function closeFixture(fx: FixtureContext): Promise<void> {
  await fx.context.close()
  await rm(fx.userDataDir, { recursive: true, force: true })
}

async function ruleHealth(worker: Worker): Promise<{
  path: string
  pageKind: string
  rules: { id: string; status: string; hits: number; enabled: boolean }[]
}> {
  return worker.evaluate(async () => {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true })
    const tab = tabs[0]
    if (!tab?.id) throw new Error("no active tab")
    return (await chrome.tabs.sendMessage(tab.id, {
      type: "ruleHealth"
    })) as never
  })
}

async function waitForButtons(page: Page): Promise<void> {
  await expect(page.locator(".ContentItem-actions .zb-btn")).toHaveCount(3)
}

test("首页:广告/侧栏藏掉、主列占满、按钮注入、规则健康正常", async () => {
  const fx = await launchWithExtension()
  try {
    const page = await fx.context.newPage()
    await page.goto("https://www.zhihu.com/")
    await waitForButtons(page)

    await expect(page.locator(".TopstoryItem--advertCard")).toHaveAttribute(
      "data-zhihu-blocker-hidden",
      "1"
    )
    await expect(
      page.locator(".Pc-Business-Card-PcTopFeedBanner")
    ).toHaveAttribute("data-zhihu-blocker-hidden", "1")
    await expect(
      page.locator('[data-za-detail-view-path-module="RightSideBar"]')
    ).toHaveAttribute("data-zhihu-blocker-hidden", "1")
    await expect(page.locator(".HotSearchCard")).toHaveAttribute(
      "data-zhihu-blocker-hidden",
      "1"
    )
    await expect(
      page.locator(".AppHeader a[href*='/creator']")
    ).toHaveAttribute("data-zhihu-blocker-hidden", "1")
    // 1400 宽屏以下 fixture 不渲染 TShape 左侧导航
    await expect(page.locator("aside.css-left-nav")).toHaveCount(0)
    const mainWidth = await page
      .locator(".Topstory-mainColumn")
      .evaluate((el) => Math.round(el.getBoundingClientRect().width))
    expect(mainWidth).toBe(1000)
    await expect(page.locator(".Topstory-mainColumn")).toHaveAttribute(
      "data-zhihu-blocker-layout-main",
      "1"
    )

    const health = await ruleHealth(fx.worker)
    expect(health.pageKind).toBe("home")
    expect(health.path).toBe("/")
    const byId = Object.fromEntries(health.rules.map((r) => [r.id, r]))
    expect(byId["home-sidebar"]).toMatchObject({ status: "ok", enabled: true })
    expect(byId["feed-ad-card"]).toMatchObject({ status: "ok" })
    expect(byId["feed-ad-card"].hits).toBeGreaterThan(0)
    expect(byId["creator-center"].hits).toBe(2)
    expect(health.rules.some((r) => r.status === "missing")).toBe(false)

    // 软广样本按钮直接落判定并隐藏当前卡
    await page
      .locator(
        '.ContentItem-actions button[data-zhihu-blocker-sample-btn][data-label="ad"]'
      )
      .click()
    await expect(page.locator(".ContentItem")).toHaveAttribute(
      "data-zhihu-blocker-ai-hidden",
      "1"
    )
  } finally {
    await closeFixture(fx)
  }
})

test("首页 2K:左侧导航隐藏、右侧栏不被误伤、布局正常", async () => {
  const fx = await launchWithExtension({ width: 2560, height: 1440 })
  try {
    // 关闭右侧栏开关,确认左导航规则不会误伤带 data-tshape-right-sidebar 的右栏
    await fx.worker.evaluate(async () => {
      await chrome.storage.sync.set({
        config: { sidebar: false, "left-nav": true }
      })
    })
    const page = await fx.context.newPage()
    await page.goto("https://www.zhihu.com/")
    await waitForButtons(page)

    const leftNav = page.locator("aside.css-left-nav")
    const rightAside = page.locator("aside[data-tshape-right-sidebar]")
    await expect(leftNav).toHaveCount(1)
    await expect(leftNav).toHaveAttribute("data-zhihu-blocker-hidden", "1")
    await expect(leftNav).toBeHidden()
    await expect(rightAside).toHaveCount(1)
    await expect(rightAside).toBeVisible()
    await expect(rightAside).not.toHaveAttribute(
      "data-zhihu-blocker-hidden",
      "1"
    )
    // 左导航选择器只能匹配左栏,不能把右栏当成左导航
    await expect(
      page.locator("aside:not([data-tshape-right-sidebar])")
    ).toHaveCount(1)
    // 左导航不触发右侧栏布局修复,主列保持原宽
    expect(
      await page
        .locator(".Topstory-mainColumn")
        .evaluate((el) => Math.round(el.getBoundingClientRect().width))
    ).toBe(694)

    const health = await ruleHealth(fx.worker)
    const byId = Object.fromEntries(health.rules.map((r) => [r.id, r]))
    expect(byId["left-side-nav"]).toMatchObject({
      status: "ok",
      enabled: true,
      hits: 1
    })
    expect(byId["home-sidebar"]).toMatchObject({
      enabled: false,
      hits: 1
    })

    // TShape 右侧栏真实 DOM 只有 data-tshape-right-sidebar,不带旧 RightSideBar 属性也要藏
    await rightAside.evaluate((el) =>
      el.removeAttribute("data-za-detail-view-path-module")
    )
    await fx.worker.evaluate(async () => {
      await chrome.storage.sync.set({
        config: { sidebar: true, "left-nav": true }
      })
    })
    await expect(rightAside).toHaveAttribute("data-zhihu-blocker-hidden", "1")
    await expect(rightAside).toBeHidden()
  } finally {
    await closeFixture(fx)
  }
})

test("问题页:侧栏藏掉、主列占满、规则健康标问题页", async () => {
  const fx = await launchWithExtension()
  try {
    const page = await fx.context.newPage()
    await page.goto("https://www.zhihu.com/question/123456")
    await waitForButtons(page)

    await expect(page.locator(".Question-sideColumn")).toHaveAttribute(
      "data-zhihu-blocker-hidden",
      "1"
    )
    await expect(page.locator(".HotSearchCard")).toHaveAttribute(
      "data-zhihu-blocker-hidden",
      "1"
    )
    const mainWidth = await page
      .locator(".Question-mainColumn")
      .evaluate((el) => Math.round(el.getBoundingClientRect().width))
    expect(mainWidth).toBe(1000)

    const health = await ruleHealth(fx.worker)
    expect(health.pageKind).toBe("question")
    const byId = Object.fromEntries(health.rules.map((r) => [r.id, r]))
    expect(byId["question-sidebar"].status).toBe("ok")
    expect(byId["home-sidebar"].status).toBe("ok")
    expect(byId["feed-ad-card"].status).toBe("not-applicable")

    // 屏蔽按钮经后台写 sync 黑名单后立即隐藏卡片,并弹撤销 toast
    await page
      .locator(".ContentItem-actions .zb-btn", { hasText: "屏蔽" })
      .click()
    await expect(page.locator(".ContentItem")).toHaveAttribute(
      "data-zhihu-blocker-author-blocked",
      "1"
    )
    await expect(page.locator(".zb-toast")).toContainText("已屏蔽 问题页作者")
    expect(health.rules.some((r) => r.status === "missing")).toBe(false)

    // 撤销:卡片恢复、黑名单清空
    await page.locator(".zb-toast-undo").click()
    await expect(page.locator(".ContentItem")).not.toHaveAttribute(
      "data-zhihu-blocker-author-blocked",
      "1"
    )
    await expect(page.locator(".zb-toast")).toHaveCount(0)
    const indices = await fx.worker.evaluate(async () => {
      const r = await chrome.storage.sync.get("zbBlockedIndex")
      return r.zbBlockedIndex
    })
    expect(indices).toEqual([])
  } finally {
    await closeFixture(fx)
  }
})

test("评论:屏蔽作者、橙框反馈、白名单预览与撤销 toast", async () => {
  const fx = await launchWithExtension()
  try {
    const page = await fx.context.newPage()
    await page.goto("https://www.zhihu.com/question/123456")
    const commentItem = page.locator('.CommentItemV2[data-id="c1"]')
    const content = commentItem.locator(".CommentContent")
    await expect(commentItem.locator(".zb-btn")).toHaveCount(1)
    // 按钮挂正文外,正文签名不受注入影响
    await expect(content.locator("button")).toHaveCount(0)

    // 预置低置信判定:AI 橙框 + [藏了]/[正常]
    await fx.worker.evaluate(async () => {
      const sig = "加我微信领资料"
      const ts = Date.now()
      await chrome.storage.local.set({
        aiJudgments: {
          [sig]: {
            sig,
            preview: sig,
            authorId: "commenter1",
            isAd: true,
            confidence: 0.5,
            reason: "疑似导流",
            model: "deepseek-flash",
            ts
          }
        }
      })
      await chrome.storage.sync.set({
        config: { aiEnable: true, aiConfidence: 0.8 }
      })
    })
    await expect(commentItem).toHaveAttribute(
      "data-zhihu-blocker-ai-flagged",
      "1"
    )
    await expect(commentItem.locator(".zb-btn-ok")).toHaveCount(1)
    await expect(content.locator("button")).toHaveCount(0)

    // [正常] 落白名单 + 本地预览
    await commentItem.locator(".zb-btn-ok").click()
    await expect(commentItem).not.toHaveAttribute(
      "data-zhihu-blocker-ai-flagged",
      "1"
    )
    await expect
      .poll(async () => {
        const r = (await fx.worker.evaluate(async () => {
          const sync = await chrome.storage.sync.get("zbWhitelist")
          const local = await chrome.storage.local.get("zbWhitelistMeta")
          return { wl: sync.zbWhitelist, meta: local.zbWhitelistMeta }
        })) as { wl?: unknown[] }
        return r.wl?.length ?? 0
      })
      .toBe(1)
    const wl = (await fx.worker.evaluate(async () => {
      const sync = await chrome.storage.sync.get("zbWhitelist")
      const local = await chrome.storage.local.get("zbWhitelistMeta")
      return { key: sync.zbWhitelist[0], meta: local.zbWhitelistMeta }
    })) as {
      key: string
      meta: Record<string, { p: string }>
    }
    expect(wl.meta[wl.key].p).toBe("加我微信领资料")

    // 评论“屏蔽”:按 people: 命名空间写入黑名单,可撤销
    await commentItem.locator(".zb-btn", { hasText: "屏蔽" }).click()
    await expect(commentItem).toHaveAttribute(
      "data-zhihu-blocker-author-blocked",
      "1"
    )
    await expect(page.locator(".zb-toast")).toContainText("已屏蔽 评论者")
    const blocked = await fx.worker.evaluate(async () => {
      const idx = await chrome.storage.sync.get("zbBlockedIndex")
      const page0 = await chrome.storage.sync.get("zbBlocked:0")
      return { idx: idx.zbBlockedIndex, page0: page0["zbBlocked:0"] }
    })
    expect(blocked.idx).toEqual([0])
    expect(blocked.page0).toEqual([["people:commenter1", "评论者"]])

    await page.locator(".zb-toast-undo").click()
    await expect(commentItem).not.toHaveAttribute(
      "data-zhihu-blocker-author-blocked",
      "1"
    )
    await expect(page.locator(".zb-toast")).toHaveCount(0)
  } finally {
    await closeFixture(fx)
  }
})

test("社区词折叠:启用折叠评论、展开恢复、关闭全量复原", async () => {
  const fx = await launchWithExtension()
  try {
    const worker = fx.worker
    await worker.evaluate(async () => {
      await chrome.storage.local.set({
        zbCommunityKw: {
          version: 1,
          updatedAt: "2026-12-29T00:00:00.000Z",
          patterns: ["领资料"]
        }
      })
      await chrome.storage.sync.set({
        config: { communityShare: true, aiEnable: false }
      })
    })
    const page = await fx.context.newPage()
    await page.goto("https://www.zhihu.com/question/123456")
    const commentItem = page.locator('.CommentItemV2[data-id="c1"]')
    await expect(commentItem).toHaveAttribute(
      "data-zhihu-blocker-collapsed",
      "1"
    )
    await expect(commentItem.locator(".CommentContent")).toBeHidden()
    await expect(commentItem.locator(".zb-collapse-tip")).toBeVisible()

    // 展开:attr 摘除、正文恢复,展开后重扫不再折
    await commentItem.locator(".zb-collapse-expand").click()
    await expect(commentItem).not.toHaveAttribute(
      "data-zhihu-blocker-collapsed",
      { timeout: 2000 }
    )
    await expect(commentItem.locator(".CommentContent")).toBeVisible()

    // 无作者 hash 的卡(水合前状态)同样折叠
    await page.evaluate(() => {
      const card = document.createElement("div")
      card.className = "Card ContentItem"
      card.setAttribute("data-zop", JSON.stringify({ authorName: "无哈希作者" }))
      card.innerHTML =
        '<span class="RichText" itemprop="text">这条领资料也行</span>' +
        '<div class="ContentItem-actions"></div>'
      document.querySelector(".Question-mainColumn")?.append(card)
    })
    await expect(
      page.locator('.ContentItem[data-zop]:not([data-za-extra-module])')
    ).toHaveAttribute("data-zhihu-blocker-collapsed", "1")

    // 关闭社区开关:全量复原
    await worker.evaluate(async () => {
      await chrome.storage.sync.set({ config: { communityShare: false } })
    })
    await expect(
      page.locator("[data-zhihu-blocker-collapsed]")
    ).toHaveCount(0)
  } finally {
    await closeFixture(fx)
  }
})

test("搜索页/用户主页:侧栏隐藏、规则健康覆盖", async () => {
  const fx = await launchWithExtension()
  try {
    const page = await fx.context.newPage()
    await page.goto("https://www.zhihu.com/search?q=test")
    await expect(page.locator(".SearchSideBar")).toHaveAttribute(
      "data-zhihu-blocker-hidden",
      "1"
    )
    const searchHealth = await ruleHealth(fx.worker)
    expect(searchHealth.pageKind).toBe("search")
    const searchById = Object.fromEntries(
      searchHealth.rules.map((r) => [r.id, r])
    )
    expect(searchById["home-sidebar"]).toMatchObject({
      status: "ok",
      hits: 1
    })
    expect(searchById["trending-search"]).toMatchObject({ status: "ok" })
    expect(searchHealth.rules.some((r) => r.status === "missing")).toBe(false)

    await page.goto("https://www.zhihu.com/people/tester")
    await expect(page.locator(".Profile-sideColumn")).toHaveAttribute(
      "data-zhihu-blocker-hidden",
      "1"
    )
    const profileHealth = await ruleHealth(fx.worker)
    expect(profileHealth.pageKind).toBe("profile")
    const profileById = Object.fromEntries(
      profileHealth.rules.map((r) => [r.id, r])
    )
    expect(profileById["home-sidebar"]).toMatchObject({
      status: "ok",
      hits: 1
    })
    expect(profileHealth.rules.some((r) => r.status === "missing")).toBe(false)
  } finally {
    await closeFixture(fx)
  }
})
