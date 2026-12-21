// UI/content 侧调用后台 sync 操作。写入统一走后台,读取仍可直接读 storage。
import type { BackupData } from "~src/backup"
import type { BlockedAuthor, BlockedAuthorInput } from "~src/blocklist"
import type { Sample } from "~src/samples"
import type { SyncOp } from "~src/sync-ops"

interface OpOk {
  ok: true
  result: unknown
}

interface OpErr {
  ok: false
  error: string
}

async function callOp<T>(op: SyncOp): Promise<T> {
  const resp = (await chrome.runtime.sendMessage({
    type: "syncOp",
    ...op
  })) as OpOk | OpErr | undefined
  if (!resp) throw new Error("后台无响应,请重试")
  if ("error" in resp) throw new Error(resp.error || "同步操作失败")
  return resp.result as T
}

export function remoteAddBlocked(
  author: BlockedAuthorInput
): Promise<BlockedAuthor[]> {
  return callOp<BlockedAuthor[]>({ op: "blockAdd", author })
}

export function remoteRemoveBlocked(id: string): Promise<BlockedAuthor[]> {
  return callOp<BlockedAuthor[]>({ op: "blockRemove", id })
}

export function remoteClearBlocklist(): Promise<BlockedAuthor[]> {
  return callOp<BlockedAuthor[]>({ op: "blockClear" })
}

export function remoteAddWhitelist(
  sig: string,
  preview?: string
): Promise<string[]> {
  return callOp<string[]>({ op: "whitelistAdd", sig, preview })
}

export function remoteRemoveWhitelist(sig: string): Promise<string[]> {
  return callOp<string[]>({ op: "whitelistRemove", sig })
}

export function remoteRemoveWhitelistKey(key: string): Promise<string[]> {
  return callOp<string[]>({ op: "whitelistRemoveKey", key })
}

export function remoteAddSample(
  text: string,
  label: Sample["label"],
  note?: string
): Promise<Sample[]> {
  return callOp<Sample[]>({ op: "sampleAdd", text, label, note })
}

export function remoteRemoveSample(id: string): Promise<Sample[]> {
  return callOp<Sample[]>({ op: "sampleRemove", id })
}

export function remoteSavePatterns(list: string[]): Promise<string[]> {
  return callOp<string[]>({ op: "patternsSave", list })
}

export function remoteImportBackup(text: string): Promise<BackupData> {
  return callOp<BackupData>({ op: "backupImport", text })
}
