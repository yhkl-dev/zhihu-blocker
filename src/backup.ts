// 本地配置导入导出:黑名单/样本/关键词/白名单/开关。
// API key 与判定缓存不导出;导入覆盖这些字段并清判定缓存。
// v2:黑名单/白名单导出签名键(非原始正文签名);导入兼容 v1 原始签名。
import {
  loadBlocklist,
  sanitizeBlocklist,
  saveBlocklist,
  type BlockedAuthor
} from "~src/blocklist"
import { clearJudgments } from "~src/judgments"
import {
  loadSamples,
  sanitizeSamples,
  saveSamples,
  type Sample
} from "~src/samples"
import { isSigKey, sigKey } from "~src/sig-key"
import {
  defaultConfig,
  loadConfig,
  loadPatterns,
  normalizePatternsForSave,
  sanitizeConfig,
  sanitizePatterns,
  saveConfig,
  savePatterns,
  type Config
} from "~src/storage"
import { loadWhitelist, saveWhitelistKeys } from "~src/whitelist"

export const BACKUP_VERSION = 2

export interface BackupData {
  version: typeof BACKUP_VERSION
  exportedAt: string
  config: Config
  blockedAuthors: BlockedAuthor[]
  samples: Sample[]
  patterns: string[]
  whitelist: string[]
}

export async function exportBackup(): Promise<BackupData> {
  const [config, blockedAuthors, samples, patterns, whitelist] =
    await Promise.all([
      loadConfig(),
      loadBlocklist(),
      loadSamples(),
      loadPatterns(),
      loadWhitelist()
    ])
  return {
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    config,
    blockedAuthors,
    samples,
    patterns,
    whitelist
  }
}

export async function exportBackupText(): Promise<string> {
  return JSON.stringify(await exportBackup(), null, 2)
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v)
}

function requireArray(raw: Record<string, unknown>, key: string): unknown[] {
  const value = raw[key]
  if (!Array.isArray(value)) {
    throw new Error(`备份字段 ${key} 应为数组`)
  }
  return value
}

const MAX_WHITELIST = 500

function normalizeWhitelist(raw: unknown[], version: 1 | 2): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    if (typeof item !== "string") continue
    const key = version === 1 ? sigKey(item) : isSigKey(item) ? item : ""
    if (key === "" || seen.has(key)) continue
    seen.add(key)
    out.push(key)
  }
  return out.slice(-MAX_WHITELIST)
}

export function parseBackup(text: string): BackupData {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new Error("备份文件不是合法 JSON")
  }
  if (!isObject(raw)) throw new Error("备份格式不对:顶层应为对象")
  if (raw.version !== 1 && raw.version !== BACKUP_VERSION) {
    throw new Error(`不支持的备份版本:${String(raw.version)}`)
  }
  const version = raw.version
  if (!isObject(raw.config)) throw new Error("备份缺少 config 对象")
  // 先校验所有会被写入的数据形状/容量,避免 import 时部分数据集已覆盖才失败
  const patterns = normalizePatternsForSave(
    sanitizePatterns(requireArray(raw, "patterns"))
  )
  return {
    version: BACKUP_VERSION,
    exportedAt:
      typeof raw.exportedAt === "string"
        ? raw.exportedAt
        : new Date().toISOString(),
    config: { ...defaultConfig(), ...sanitizeConfig(raw.config) },
    blockedAuthors: sanitizeBlocklist(requireArray(raw, "blockedAuthors")),
    samples: sanitizeSamples(requireArray(raw, "samples")),
    patterns,
    whitelist: normalizeWhitelist(requireArray(raw, "whitelist"), version)
  }
}

export async function importBackupText(text: string): Promise<BackupData> {
  const data = parseBackup(text)
  await Promise.all([
    saveConfig(data.config),
    saveBlocklist(data.blockedAuthors),
    saveSamples(data.samples),
    savePatterns(data.patterns),
    saveWhitelistKeys(data.whitelist),
    clearJudgments()
  ])
  return data
}
