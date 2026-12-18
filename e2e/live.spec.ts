import { mkdtemp, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { chromium, expect, test, type BrowserContext } from "@playwright/test"

const extensionPath = path.resolve(process.cwd(), "build/chrome-mv3-prod")

test.use({ trace: "off", video: "off", screenshot: "off" })
test.setTimeout(90_000)

type StorageCookie = Parameters<BrowserContext["addCookies"]>[0][number]

function loadZhihuCookies(): StorageCookie[] {
  const encoded = process.env.ZHIHU_STORAGE_STATE_B64
  if (!encoded) {
    throw new Error(
      "缺少 ZHIHU_STORAGE_STATE_B64(测试账号 storageState JSON 的 base64)"
    )
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(Buffer.from(encoded, "base64").toString("utf8"))
  } catch {
    throw new Error("ZHIHU_STORAGE_STATE_B64 不是合法 base64 JSON")
  }
  if (
    typeof parsed !== "object" ||
    parsed === null ||
    !Array.isArray((parsed as { cookies?: unknown }).cookies)
  ) {
    throw new Error("storageState 缺少 cookies 数组")
  }
  const rawCookies = (parsed as { cookies: unknown[] }).cookies
  const cookies = rawCookies.filter(
    (c): c is Record<string, unknown> =>
      typeof c === "object" &&
      c !== null &&
      typeof (c as { name?: unknown }).name === "string" &&
      typeof (c as { value?: unknown }).value === "string" &&
      typeof (c as { domain?: unknown }).domain === "string" &&
      (c as { domain: string }).domain.includes("zhihu.com")
  )
  if (cookies.length === 0) {
    throw new Error("storageState 中没有 zhihu.com cookie")
  }
  return cookies as unknown as StorageCookie[]
}

test("真实知乎首页:登录态、回答卡按钮注入、侧栏隐藏", async () => {
  const cookies = loadZhihuCookies()
  const userDataDir = await mkdtemp(
    path.join(os.tmpdir(), "zhihu-blocker-live-")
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
  try {
    await context.addCookies(cookies)
    const page = await context.newPage()
    await page.goto("https://www.zhihu.com/", {
      waitUntil: "domcontentloaded",
      timeout: 30_000
    })
    if (/\/signin/.test(page.url())) {
      throw new Error(
        "真实账号登录态失效:被重定向到登录页(cookie 过期或 runner IP 被风控)"
      )
    }
    await expect(
      page.locator(".ContentItem[data-zop]").first(),
      "真实首页未加载出回答/文章内容卡"
    ).toBeVisible({ timeout: 20_000 })

    await expect
      .poll(() => page.locator(".ContentItem-actions .zb-btn").count(), {
        timeout: 15_000
      })
      .toBeGreaterThanOrEqual(3)

    const sidebar = page
      .locator('[data-za-detail-view-path-module="RightSideBar"]')
      .first()
    await expect(
      sidebar,
      "真实首页未找到 RightSideBar 侧栏(选择器可能已失效)"
    ).toBeAttached({ timeout: 15_000 })
    await expect(sidebar).toHaveAttribute("data-zhihu-blocker-hidden", "1")

    // 2K 宽屏:TShape 布局若渲染左侧导航 <aside>(唯一不带 data-tshape-right-sidebar 的 aside),应被隐藏
    await page.setViewportSize({ width: 2560, height: 1440 })
    await page.waitForTimeout(1200)
    const leftNav = page.locator("aside:not([data-tshape-right-sidebar])")
    if ((await leftNav.count()) > 0) {
      await expect(leftNav.first()).toHaveAttribute(
        "data-zhihu-blocker-hidden",
        "1",
        { timeout: 15_000 }
      )
    } else {
      test.info().annotations.push({
        type: "note",
        description:
          "2560x1440 viewport 下真实页未渲染 TShape 左侧导航,跳过隐藏断言"
      })
    }
  } finally {
    await context.close()
    await rm(userDataDir, { recursive: true, force: true })
  }
})
