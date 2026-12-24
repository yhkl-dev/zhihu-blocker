// 所有会写 sync 用户数据的操作统一经后台 service worker 串行执行,
// 消除多标签页/popup 各自 read-modify-write 丢更新的竞态。
// 消息边界逐字段校验,不裸转。
import { importBackupText, type BackupData } from "~src/backup"
import {
  addBlocked,
  clearBlocklist,
  removeBlocked,
  type BlockedAuthor,
  type BlockedAuthorInput
} from "~src/blocklist"
import { addSample, removeSample, type Sample } from "~src/samples"
import { isSigKey } from "~src/sig-key"
import { loadPatterns, savePatterns } from "~src/storage"
import {
  addWhitelist,
  removeWhitelist,
  removeWhitelistByKey
} from "~src/whitelist"

export type SyncOp =
  | { op: "blockAdd"; author: BlockedAuthorInput }
  | { op: "blockRemove"; id: string }
  | { op: "blockClear" }
  | { op: "whitelistAdd"; sig: string; preview?: string }
  | { op: "whitelistRemove"; sig: string }
  | { op: "whitelistRemoveKey"; key: string }
  | { op: "sampleAdd"; text: string; label: Sample["label"]; note?: string }
  | { op: "sampleRemove"; id: string }
  | { op: "patternsSave"; list: string[] }
  | { op: "backupImport"; text: string }

export type SyncOpMessage = SyncOp & { type: "syncOp" }

const MAX_BACKUP_TEXT = 500_000

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v)
}

export function isSyncOpMessage(m: unknown): m is SyncOpMessage {
  if (!isObject(m) || m.type !== "syncOp") return false
  switch (m.op) {
    case "blockAdd": {
      const a = m.author
      if (!isObject(a)) return false
      return (
        typeof a.id === "string" &&
        typeof a.name === "string" &&
        (a.sig === undefined || typeof a.sig === "string")
      )
    }
    case "blockRemove":
    case "sampleRemove":
      return typeof m.id === "string"
    case "blockClear":
      return true
    case "whitelistAdd":
      return (
        typeof m.sig === "string" &&
        (m.preview === undefined ||
          (typeof m.preview === "string" && m.preview.length <= 500))
      )
    case "whitelistRemove":
      return typeof m.sig === "string"
    case "whitelistRemoveKey":
      return isSigKey(m.key)
    case "sampleAdd":
      return (
        typeof m.text === "string" &&
        (m.label === "ad" || m.label === "notad") &&
        (m.note === undefined || typeof m.note === "string")
      )
    case "patternsSave":
      return Array.isArray(m.list) && m.list.every((x) => typeof x === "string")
    case "backupImport":
      return typeof m.text === "string" && m.text.length <= MAX_BACKUP_TEXT
    default:
      return false
  }
}

export async function runSyncOp(msg: SyncOpMessage): Promise<unknown> {
  switch (msg.op) {
    case "blockAdd":
      return addBlocked(msg.author) satisfies Promise<BlockedAuthor[]>
    case "blockRemove":
      return removeBlocked(msg.id)
    case "blockClear":
      return clearBlocklist()
    case "whitelistAdd":
      return addWhitelist(msg.sig, msg.preview)
    case "whitelistRemove":
      return removeWhitelist(msg.sig)
    case "whitelistRemoveKey":
      return removeWhitelistByKey(msg.key)
    case "sampleAdd":
      return addSample(msg.text, msg.label, msg.note)
    case "sampleRemove":
      return removeSample(msg.id)
    case "patternsSave":
      await savePatterns(msg.list)
      return loadPatterns()
    case "backupImport":
      return importBackupText(msg.text) satisfies Promise<BackupData>
  }
}
