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

async function launchWithExtension(): Promise<FixtureContext> {
  const userDataDir = await mkdtemp(
    path.join(os.tmpdir(), "zhihu-blocker-e2e-")
  )
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
  const launchOptions: Parameters<typeof chromium.launchPersistentContext>[1] =
    {
      headless: true,
      viewport: { width: 1400, height: 1000 },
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
    await expect(page.locator("aside.css-left-nav")).toHaveAttribute(
      "data-zhihu-blocker-hidden",
      "1"
    )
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
    expect(health.rules.some((r) => r.status === "missing")).toBe(false)
  } finally {
    await closeFixture(fx)
  }
})
