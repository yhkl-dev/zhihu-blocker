import { beforeEach } from "vitest"

import { resetSamplesCacheForTests } from "../samples"
import { resetDeviceIdCacheForTests } from "../sync-util"

// 内存 mock chrome.storage,跨 test 隔离(beforeEach 清空)。
const localStore: Record<string, unknown> = {}
const sessionStore: Record<string, unknown> = {}
const syncStore: Record<string, unknown> = {}

type StorageListener = (
  changes: Record<string, { oldValue?: unknown; newValue?: unknown }>,
  areaName: string
) => void
const storageListeners = new Set<StorageListener>()

function notify(
  changes: Record<string, { oldValue?: unknown; newValue?: unknown }>,
  areaName: string
) {
  for (const fn of storageListeners) fn(changes, areaName)
}

function makeArea(
  store: Record<string, unknown>,
  areaName: "local" | "session" | "sync"
) {
  return {
    get(keys: string | string[] | null) {
      const arr =
        keys == null ? Object.keys(store) : Array.isArray(keys) ? keys : [keys]
      const out: Record<string, unknown> = {}
      for (const k of arr) if (k in store) out[k] = store[k]
      return Promise.resolve(out)
    },
    set(items: Record<string, unknown>) {
      const changes: Record<
        string,
        { oldValue?: unknown; newValue?: unknown }
      > = {}
      for (const [k, v] of Object.entries(items)) {
        changes[k] = { oldValue: store[k], newValue: v }
        store[k] = v
      }
      notify(changes, areaName)
      return Promise.resolve()
    },
    remove(keys: string | string[]) {
      const arr = Array.isArray(keys) ? keys : [keys]
      const changes: Record<
        string,
        { oldValue?: unknown; newValue?: unknown }
      > = {}
      for (const k of arr) {
        if (k in store) changes[k] = { oldValue: store[k] }
        delete store[k]
      }
      notify(changes, areaName)
      return Promise.resolve()
    }
  }
}

globalThis.chrome = {
  storage: {
    local: makeArea(localStore, "local"),
    session: makeArea(sessionStore, "session"),
    sync: makeArea(syncStore, "sync"),
    onChanged: {
      addListener: (fn: StorageListener) => {
        storageListeners.add(fn)
      },
      removeListener: (fn: StorageListener) => {
        storageListeners.delete(fn)
      }
    }
  },
  runtime: {
    sendMessage: () => Promise.resolve(),
    onMessage: { addListener: () => {} }
  }
} as unknown as typeof chrome

beforeEach(() => {
  for (const k of Object.keys(localStore)) delete localStore[k]
  for (const k of Object.keys(sessionStore)) delete sessionStore[k]
  for (const k of Object.keys(syncStore)) delete syncStore[k]
  storageListeners.clear()
  resetSamplesCacheForTests()
  resetDeviceIdCacheForTests()
})
