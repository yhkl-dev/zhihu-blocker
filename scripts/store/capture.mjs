// Chrome Web Store 截图生成:1280x800(弹窗 640x400)PNG + 三张商店推广图。
// 用法:pnpm build && node scripts/store/capture.mjs
// 产物:assets/store/screenshots/*.png assets/store/promo/*.png
import { mkdir, stat } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { chromium } from "@playwright/test"
import sharp from "sharp"

import {
  COMMENT_HTML,
  HOME_HTML,
  QUESTION_HTML,
  SEARCH_HTML
} from "./showcase.mjs"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")
const EXT_PATH = path.join(ROOT, "build/chrome-mv3-prod")
const OUT_DIR = path.join(ROOT, "assets/store/screenshots")
const PROMO_DIR = path.join(ROOT, "assets/store/promo")

async function pageHtml(url) {
  const p = new URL(url).pathname
  if (p === "/question/2") return COMMENT_HTML
  if (p.startsWith("/question/")) return QUESTION_HTML
  if (p.startsWith("/search")) return SEARCH_HTML
  return HOME_HTML
}

async function main() {
  await stat(path.join(EXT_PATH, "manifest.json")).catch(() => {
    console.error("build/chrome-mv3-prod 不存在,先跑 pnpm build")
    process.exit(1)
  })
  await mkdir(OUT_DIR, { recursive: true })
  await mkdir(PROMO_DIR, { recursive: true })

  const context = await chromium.launchPersistentContext("", {
    headless: true,
    args: [
      `--disable-extensions-except=${EXT_PATH}`,
      `--load-extension=${EXT_PATH}`,
      "--no-first-run"
    ],
    channel: "chromium"
  })
  try {
    // 评论页预设低置信判定:展示 AI 橙框 + [藏了]/[正常] 反馈按钮
    const worker =
      context.serviceWorkers()[0] ??
      (await context.waitForEvent("serviceworker", { timeout: 10_000 }))
    const commentText =
      "可以看看我主页,我这用了三个月的机器出,比市面便宜一半,评论区扣 1 我带你看成色。"
    // 判定缓存 key 是去空白签名(getTextSignature),不是原文
    const commentSig = commentText.replace(/\s+/g, "")
    await worker.evaluate(async ({ commentSig }) => {
      await chrome.storage.local.set({
        aiJudgments: {
          [commentSig]: {
            sig: commentSig,
            authorId: "showcase-commenter",
            isAd: true,
            confidence: 0.5,
            reason: "疑似导流",
            model: "deepseek-flash",
            ts: Date.now()
          }
        }
      })
      await chrome.storage.sync.set({ config: { aiEnable: true, aiConfidence: 0.8 } })
    }, { commentSig })

    await context.route("https://www.zhihu.com/**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "text/html; charset=utf-8",
        body: await pageHtml(route.request().url())
      })
    })

    const extId = worker.url().split("/")[2]

    const shots = [
      { name: "home-feed", url: "https://www.zhihu.com/", wait: ".ContentItem-actions .zb-btn" },
      { name: "question-page", url: "https://www.zhihu.com/question/1", wait: ".ContentItem-actions .zb-btn" },
      { name: "comment-ai-flag", url: "https://www.zhihu.com/question/2", wait: ".zb-btn-ok" },
      { name: "search-page", url: "https://www.zhihu.com/search?q=降噪耳机", wait: ".SearchSideBar[data-zhihu-blocker-hidden]", state: "attached" }
    ]
    for (const s of shots) {
      const page = await context.newPage()
      await page.setViewportSize({ width: 1280, height: 800 })
      await page.goto(s.url)
      await page.waitForSelector(s.wait, { timeout: 10_000, state: s.state ?? "visible" })
      // 等字体与回流稳定,避免截图半渲染
      await page.waitForLoadState("networkidle")
      await page.waitForTimeout(300)
      await page.screenshot({ path: path.join(OUT_DIR, `${s.name}.png`) })
      await page.close()
      console.log(`shot: ${s.name}.png (1280x800)`)
    }

    // 弹窗:640x400(CWS 最小规格),居中展示
    const popup = await context.newPage()
    await popup.setViewportSize({ width: 640, height: 400 })
    await popup.goto(`chrome-extension://${extId}/popup.html`)
    await popup.addStyleTag({
      content: `
        html, body { display: flex; justify-content: center; align-items: center;
          min-width: 0 !important; width: 100% !important; height: 100% !important;
          background: #f6f7f9; }
      `
    })
    await popup.waitForTimeout(600)
    await popup.screenshot({ path: path.join(OUT_DIR, "popup.png") })
    await popup.close()
    console.log("shot: popup.png (640x400)")

    // 商店推广图:均从首页截图裁切
    const home = path.join(OUT_DIR, "home-feed.png")
    await sharp(home)
      .resize(920, 680, { fit: "cover", position: "attention" })
      .png()
      .toFile(path.join(PROMO_DIR, "large-920x680.png"))
    await sharp(home)
      .resize(440, 280, { fit: "cover", position: "attention" })
      .png()
      .toFile(path.join(PROMO_DIR, "small-440x280.png"))
    await sharp(home)
      .resize(1400, 560, { fit: "cover", position: "attention" })
      .png()
      .toFile(path.join(PROMO_DIR, "marquee-1400x560.png"))
    console.log("promo: large/small/marquee done")
  } finally {
    await context.close()
  }
}

await main()