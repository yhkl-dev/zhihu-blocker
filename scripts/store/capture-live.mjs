// 真实 Chrome 截图(裸 CDP 版):连本机 Chrome 调试口,不拦截网络,
// 直接 Page.navigate + Page.captureScreenshot,视口 1280x800 dpr=1。
// 前置:Chrome 带 --remote-debugging-port=9222 重启(非默认 profile)。
// 用法:node scripts/store/capture-live.mjs [url...]
// 产物:assets/store/live/<slug>.png;检测到扩展则另截 popup 640x400。
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")
const OUT_DIR = path.join(ROOT, "assets/store/live")
const CDP = "http://localhost:9222"
const PROFILE_DIR =
  process.env.CHROME_PROFILE ?? "/tmp/chrome-cdp-profile/Default"

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function listTargets() {
  const res = await fetch(`${CDP}/json`)
  return res.json()
}

// 极简 CDP 客户端:page target 的 ws 上发命令
function cdp(wsUrl) {
  const ws = new WebSocket(wsUrl)
  let seq = 0
  const pending = new Map()
  const ready = new Promise((ok, bad) => {
    ws.onopen = ok
    ws.onerror = () => bad(new Error("ws connect failed"))
  })
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data)
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id)
      pending.delete(msg.id)
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result)
    }
  }
  const send = (method, params = {}) =>
    ready.then(
      () =>
        new Promise((resolve, reject) => {
          const id = ++seq
          pending.set(id, { resolve, reject })
          ws.send(JSON.stringify({ id, method, params }))
        })
    )
  return { send, close: () => ws.close() }
}

// 从 profile 的 Extensions 目录按 manifest 名找扩展 id(默认 current profile 快照)
async function findExtId() {
  const exts = path.join(PROFILE_DIR, "Extensions")
  let dirs = []
  try {
    dirs = await readdir(exts)
  } catch {
    return null
  }
  for (const id of dirs) {
    if (!/^[a-p]{32}$/.test(id)) continue
    try {
      const man = JSON.parse(
        await readFile(path.join(exts, id, "0.4.1", "manifest.json"), "utf8")
      )
      if ((man.name ?? "").includes("zhihu") || (man.name ?? "").includes("知乎")) {
        return { id, version: man.version, name: man.name }
      }
    } catch {
      // 版本目录名许不同,列一下重试
      try {
        const vers = await readdir(path.join(exts, id))
        for (const v of vers) {
          const man = JSON.parse(
            await readFile(path.join(exts, id, v, "manifest.json"), "utf8")
          )
          if ((man.name ?? "").includes("zhihu") || (man.name ?? "").includes("知乎")) {
            return { id, version: man.version, name: man.name }
          }
        }
      } catch {}
    }
  }
  return null
}

function slugFor(url) {
  const u = new URL(url)
  return (
    (u.host + u.pathname + u.search)
      .replace(/[^a-z0-9]+/gi, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "page"
  )
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true })
  const targets = await listTargets()
  const pageTarget =
    targets.find(
      (t) => t.type === "page" && t.webSocketDebuggerUrl && t.url.includes("zhihu")
    ) ??
    targets.find((t) => t.type === "page" && t.webSocketDebuggerUrl)
  if (!pageTarget) {
    console.error("CDP 里没有页面 target。Chrome 开着吗?9222 开着吗?")
    process.exit(1)
  }

  const client = cdp(pageTarget.webSocketDebuggerUrl)
  const shots = process.argv
    .slice(2)
    .map((u) => ({ url: u, slug: slugFor(u) }))
  if (shots.length === 0) {
    console.error("给至少一个 url 参数,例: node scripts/store/capture-live.mjs https://www.zhihu.com/explore")
    process.exit(1)
  }

  try {
    for (const s of shots) {
      const { send } = client
      await send("Emulation.setDeviceMetricsOverride", {
        width: 1280,
        height: 800,
        deviceScaleFactor: 1,
        mobile: false
      })
      await send("Page.navigate", { url: s.url })
      for (let i = 0; i < 20; i++) {
        await sleep(500)
        const st = await send("Runtime.evaluate", {
          expression: "document.readyState",
          returnByValue: true
        })
        if (st.result.value === "complete") break
      }
      // 首屏渲染 + 内容脚本跑完,真站慢慢等
      await sleep(3000)
      const shot = await send("Page.captureScreenshot", {
        format: "png",
        fromSurface: true,
        captureBeyondViewport: false
      })
      const out = path.join(OUT_DIR, `${s.slug}.png`)
      await writeFile(out, Buffer.from(shot.data, "base64"))
      console.log(`shot: ${s.slug}.png  url=${s.url}`)
    }

    const ext = await findExtId()
    if (ext) {
      await client.send("Emulation.setDeviceMetricsOverride", {
        width: 640,
        height: 400,
        deviceScaleFactor: 1,
        mobile: false
      })
      await client.send("Page.navigate", {
        url: `chrome-extension://${ext.id}/popup.html`
      })
      await sleep(2500)
      const shot = await client.send("Page.captureScreenshot", {
        format: "png",
        fromSurface: true,
        captureBeyondViewport: false
      })
      const out = path.join(OUT_DIR, "popup-live.png")
      await writeFile(out, Buffer.from(shot.data, "base64"))
      console.log(`shot: popup-live.png  ext=${ext.name} v${ext.version}`)
    }
  } finally {
    client.close()
  }
}

await main()