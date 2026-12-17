// 本地配置导入导出:黑名单/样本/关键词/白名单/开关。
// API key 与判定缓存不导出;导入覆盖这些字段并清判定缓存。
import {
  loadBlocklist,
  sanitizeBlocklist,
  saveBlocklist,
  type BlockedAuthor
} from "~src/blocklist"
import {
  clearJudgments,
  loadWhitelist,
  sanitizeWhitelist,
  saveWhitelist
} from "~src/judgments"
import {
  loadSamples,
  sanitizeSamples,
  saveSamples,
  type Sample
} from "~src/samples"
import {
  defaultConfig,
  loadConfig,
  loadPatterns,
  sanitizeConfig,
  sanitizePatterns,
  saveConfig,
  savePatterns,
  type Config
} from "~src/storage"

export const BACKUP_VERSION = 1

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

export function parseBackup(text: string): BackupData {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new Error("备份文件不是合法 JSON")
  }
  if (!isObject(raw)) throw new Error("备份格式不对:顶层应为对象")
  if (raw.version !== BACKUP_VERSION) {
    throw new Error(`不支持的备份版本:${String(raw.version)}`)
  }
  if (!isObject(raw.config)) throw new Error("备份缺少 config 对象")
  return {
    version: BACKUP_VERSION,
    exportedAt:
      typeof raw.exportedAt === "string"
        ? raw.exportedAt
        : new Date().toISOString(),
    config: { ...defaultConfig(), ...sanitizeConfig(raw.config) },
    blockedAuthors: sanitizeBlocklist(requireArray(raw, "blockedAuthors")),
    samples: sanitizeSamples(requireArray(raw, "samples")),
    patterns: sanitizePatterns(requireArray(raw, "patterns")),
    whitelist: sanitizeWhitelist(requireArray(raw, "whitelist"))
  }
}

export async function importBackupText(text: string): Promise<BackupData> {
  const data = parseBackup(text)
  await Promise.all([
    saveConfig(data.config),
    saveBlocklist(data.blockedAuthors),
    saveSamples(data.samples),
    savePatterns(data.patterns),
    saveWhitelist(data.whitelist),
    clearJudgments()
  ])
  return data
}
