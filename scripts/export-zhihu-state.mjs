#!/usr/bin/env node
// 从本机已登录知乎的 Chrome 配置导出 Playwright storageState 的 base64。
// 只在本地运行,输出到 stdout;stderr 只打印 cookie 名称,不打印值。
// 用法:node scripts/export-zhihu-state.mjs | pbcopy
import { execFileSync } from "node:child_process"
import crypto from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

function fail(message) {
  console.error(`错误: ${message}`)
  process.exit(1)
}

if (process.platform !== "darwin") {
  fail("当前脚本只支持 macOS;其他平台请用已登录浏览器生成 storageState")
}

const chromeDataDir = path.join(
  os.homedir(),
  "Library",
  "Application Support",
  "Google",
  "Chrome"
)
if (!fs.existsSync(chromeDataDir)) {
  fail(`找不到 Chrome 数据目录: ${chromeDataDir}`)
}

function findCookieDb(profileDir) {
  for (const rel of ["Cookies", path.join("Network", "Cookies")]) {
    const file = path.join(profileDir, rel)
    if (fs.existsSync(file)) return file
  }
  return null
}

function readZhihuRows(dbPath) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "zb-cookie-"))
  try {
    const copy = path.join(tempDir, "Cookies")
    fs.copyFileSync(dbPath, copy)
    for (const suffix of ["-wal", "-journal"]) {
      const sidecar = dbPath + suffix
      if (fs.existsSync(sidecar)) {
        fs.copyFileSync(sidecar, copy + suffix)
      }
    }
    const sql = `select host_key,name,path,expires_utc,is_secure,is_httponly,samesite,has_expires,hex(encrypted_value) as ev,value
      from cookies
      where host_key = 'zhihu.com' or host_key like '%.zhihu.com'
      order by last_access_utc asc;`
    const json = execFileSync("sqlite3", ["-json", copy, sql], {
      encoding: "utf8"
    }).trim()
    return json ? JSON.parse(json) : []
  } catch {
    return []
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true })
  }
}

let chosenRows = []
let chosenProfile = ""
let chosenDb = ""
for (const entry of fs.readdirSync(chromeDataDir, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue
  if (entry.name !== "Default" && !entry.name.startsWith("Profile ")) {
    continue
  }
  const profileDir = path.join(chromeDataDir, entry.name)
  const db = findCookieDb(profileDir)
  if (!db) continue
  const rows = readZhihuRows(db)
  if (rows.length > chosenRows.length) {
    chosenRows = rows
    chosenProfile = entry.name
    chosenDb = db
  }
}
if (chosenRows.length === 0) {
  fail("未在 Chrome 配置中找到知乎 cookies,请先用 Chrome 登录知乎测试账号")
}
if (!chosenRows.some((r) => r.name === "z_c0")) {
  fail(`配置 ${chosenProfile} 找到知乎 cookies 但缺少 z_c0,登录态可能不完整`)
}

const keychainPassword = execFileSync(
  "security",
  ["find-generic-password", "-w", "-s", "Chrome Safe Storage"],
  { encoding: "utf8" }
).trim()
const key = crypto.pbkdf2Sync(keychainPassword, "saltysalt", 1003, 16, "sha1")

function decryptCookie(hostKey, row) {
  if (typeof row.value === "string" && row.value !== "") return row.value
  const encrypted = row.ev
  if (typeof encrypted !== "string" || encrypted === "") return ""
  const buf = Buffer.from(encrypted, "hex")
  if (buf.length < 3 || buf.subarray(0, 3).toString() !== "v10") {
    throw new Error(`cookie ${row.name} 加密格式不支持`)
  }
  const decipher = crypto.createDecipheriv(
    "aes-128-cbc",
    key,
    Buffer.from(" ".repeat(16))
  )
  const out = Buffer.concat([decipher.update(buf.subarray(3)), decipher.final()])
  const hostHash = crypto.createHash("sha256").update(hostKey).digest()
  if (out.length >= 32 && out.subarray(0, 32).equals(hostHash)) {
    return out.subarray(32).toString("utf8")
  }
  return out.toString("utf8")
}

const sameSiteMap = {
  "-1": undefined,
  "0": "None",
  "1": "Lax",
  "2": "Strict"
}

const cookiesByKey = new Map()
for (const row of chosenRows) {
  let value
  try {
    value = decryptCookie(row.host_key, row)
  } catch (error) {
    console.error(`跳过无法解密的 cookie ${row.name}: ${error.message}`)
    continue
  }
  if (!value) continue
  const expires =
    row.has_expires && row.expires_utc && row.expires_utc > 0
      ? Math.floor(row.expires_utc / 1_000_000 - 11644473600)
      : -1
  const cookie = {
    name: row.name,
    value,
    domain: row.host_key,
    path: row.path || "/",
    expires,
    httpOnly: row.is_httponly === 1,
    secure: row.is_secure === 1
  }
  const sameSite = sameSiteMap[String(row.samesite)]
  if (sameSite) cookie.sameSite = sameSite
  cookiesByKey.set(`${row.host_key}|${row.name}|${row.path}`, cookie)
}

const cookies = Array.from(cookiesByKey.values())
if (!cookies.some((c) => c.name === "z_c0")) {
  fail("z_c0 解密失败,无法生成登录态")
}
const state = JSON.stringify({ cookies, origins: [] })
console.error(
  `已从 Chrome 配置 "${chosenProfile}" 导出 ${cookies.length} 个知乎 cookie: ${cookies
    .map((c) => c.name)
    .join(", ")}`
)
process.stdout.write(Buffer.from(state, "utf8").toString("base64"))
