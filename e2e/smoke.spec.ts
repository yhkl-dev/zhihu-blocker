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

import { HOME_HTML, QUESTION_HTML } from "./fixtures"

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

    // 屏蔽按钮经后台写 sync 黑名单后立即隐藏卡片
    await page
      .locator(".ContentItem-actions .zb-btn", { hasText: "屏蔽" })
      .click()
    await expect(page.locator(".ContentItem")).toHaveAttribute(
      "data-zhihu-blocker-author-blocked",
      "1"
    )
    expect(health.rules.some((r) => r.status === "missing")).toBe(false)
  } finally {
    await closeFixture(fx)
  }
})
