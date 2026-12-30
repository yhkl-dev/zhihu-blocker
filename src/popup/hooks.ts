import { useEffect, useState } from "react"

import type { AiModel } from "~src/ai-model"
import { loadBlocklist, type BlockedAuthor } from "~src/blocklist"
import {
  COMMUNITY_KW_KEY,
  COMMUNITY_LAST_ERROR_KEY,
  loadCommunityKw,
  type CommunityKw
} from "~src/community"
import type { RuleHealthResponse } from "~src/health"
import { clearJudgments, loadJudgments, type Judgment } from "~src/judgments"
import {
  probeNanoCapability,
  type NanoAvailability
} from "~src/nano"
import { loadSamples, type Sample } from "~src/samples"
import { sigKey } from "~src/sig-key"
import {
  defaultConfig,
  loadApiKey,
  loadConfig,
  loadPatterns,
  saveApiKey,
  saveConfig,
  type Config
} from "~src/storage"
import {
  remoteAddSample,
  remoteAddWhitelist,
  remoteClearBlocklist,
  remoteRemoveBlocked,
  remoteRemoveSample,
  remoteRemoveWhitelistKey,
  remoteSavePatterns
} from "~src/sync-client"
import { isDataChange, isSamplesChange } from "~src/sync-keys"
import {
  loadWhitelist,
  loadWhitelistEntries,
  WHITELIST_META_KEY,
  type WhitelistEntry
} from "~src/whitelist"

export function useConfig() {
  const [config, setConfig] = useState<Config>(defaultConfig)
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    let active = true
    const apply = (c: Config) => {
      if (!active) return
      setConfig(c)
      setLoaded(true)
    }
    void loadConfig().then(apply)
    // 备份导入/跨设备 sync 变更后同步 React 状态,避免旧 config 盖掉新值
    const listener = (changes: { config?: unknown }) => {
      if (changes.config) void loadConfig().then(apply)
    }
    chrome.storage.onChanged.addListener(listener)
    return () => {
      active = false
      chrome.storage.onChanged.removeListener(listener)
    }
  }, [])

  function setValue<K extends keyof Config>(id: K, value: Config[K]): void {
    const next = { ...config, [id]: value }
    setConfig(next)
    void saveConfig(next)
  }

  return { config, loaded, setValue }
}

export function useApiKey() {
  const [key, setKey] = useState("")
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    void loadApiKey().then(setKey)
  }, [])

  function save(value: string): void {
    setKey(value)
    void saveApiKey(value).then(() => {
      setSaved(true)
      setTimeout(() => setSaved(false), 1500)
    })
  }

  return { key, saved, save }
}

export function useBlocklist() {
  const [blocked, setBlocked] = useState<BlockedAuthor[]>([])
  const [error, setError] = useState("")

  useEffect(() => {
    let active = true
    void loadBlocklist().then((list) => {
      if (active) setBlocked(list)
    })
    const listener = (changes: Record<string, unknown>, area: string) => {
      if (!isDataChange(changes, area)) return
      void loadBlocklist().then((list) => {
        if (active) setBlocked(list)
      })
    }
    chrome.storage.onChanged.addListener(listener)
    return () => {
      active = false
      chrome.storage.onChanged.removeListener(listener)
    }
  }, [])

  function remove(id: string): void {
    void remoteRemoveBlocked(id)
      .then((list) => {
        setBlocked(list)
        setError("")
      })
      .catch(() => setError("保存失败,请重试"))
  }

  function clear(): void {
    void remoteClearBlocklist()
      .then(() => {
        setBlocked([])
        setError("")
      })
      .catch(() => setError("清空失败,请重试"))
  }

  return { blocked, remove, clear, error }
}

export function usePatterns() {
  const [list, setList] = useState<string[]>([])
  const [error, setError] = useState("")

  useEffect(() => {
    let active = true
    const apply = (next: string[]) => {
      if (active) setList(next)
    }
    void loadPatterns().then(apply)
    const listener = (changes: Record<string, unknown>, area: string) => {
      if (!isDataChange(changes, area)) return
      void loadPatterns().then(apply)
    }
    chrome.storage.onChanged.addListener(listener)
    return () => {
      active = false
      chrome.storage.onChanged.removeListener(listener)
    }
  }, [])

  function add(v: string): void {
    const t = v.trim()
    if (!t || list.includes(t)) return
    const next = [...list, t]
    setList(next)
    void remoteSavePatterns(next)
      .then((saved) => {
        setList(saved)
        setError("")
      })
      .catch((e: unknown) => {
        setError(e instanceof Error ? e.message : "保存失败")
        void loadPatterns().then(setList)
      })
  }

  function remove(v: string): void {
    const next = list.filter((x) => x !== v)
    setList(next)
    void remoteSavePatterns(next)
      .then((saved) => {
        setList(saved)
        setError("")
      })
      .catch((e: unknown) => {
        setError(e instanceof Error ? e.message : "保存失败")
        void loadPatterns().then(setList)
      })
  }

  return { list, add, remove, error }
}

export function useSamples() {
  const [list, setList] = useState<Sample[]>([])
  const [error, setError] = useState("")

  useEffect(() => {
    let active = true
    const apply = (next: Sample[]) => {
      if (active) setList(next)
    }
    void loadSamples().then(apply)
    const listener = (changes: Record<string, unknown>, area: string) => {
      if (!isSamplesChange(changes, area)) return
      void loadSamples().then(apply)
    }
    chrome.storage.onChanged.addListener(listener)
    return () => {
      active = false
      chrome.storage.onChanged.removeListener(listener)
    }
  }, [])

  function add(text: string, label: Sample["label"]): void {
    const t = text.trim()
    if (!t) return
    void remoteAddSample(t, label)
      .then((next) => {
        setList(next)
        setError("")
        return clearJudgments()
      })
      .catch((e: unknown) => {
        setError(e instanceof Error ? e.message : "保存失败")
      })
  }

  function remove(id: string): void {
    void remoteRemoveSample(id)
      .then((next) => {
        setList(next)
        setError("")
        return clearJudgments()
      })
      .catch((e: unknown) => {
        setError(e instanceof Error ? e.message : "删除失败")
      })
  }

  return { list, add, remove, error }
}

export interface Stats {
  callCount: number
  maxCalls: number
  hasKey: boolean
  aiEnable: boolean
  aiProvider: "api" | "nano"
  nanoStatus: NanoAvailability
  lastError: string | null
}

export function useStats(aiEnable: boolean) {
  const [stats, setStats] = useState<Stats>({
    callCount: 0,
    maxCalls: 200,
    hasKey: false,
    aiEnable: false,
    aiProvider: "api",
    nanoStatus: "missing",
    lastError: null
  })

  useEffect(() => {
    // SW 冷启动瞬时报错属正常:catch 吞掉,下轮 aiEnable/重开 popup 再取
    void chrome.runtime
      .sendMessage({ type: "stats" })
      .then((s) => {
        if (s) setStats(s as Stats)
      })
      .catch(() => {})
  }, [aiEnable])

  return stats
}

export function useAdJudgments(aiModel: AiModel) {
  const [list, setList] = useState<Judgment[]>([])

  const refresh = (): void => {
    void Promise.all([loadJudgments(aiModel), loadWhitelist()]).then(
      ([map, wl]) => {
        const wset = new Set(wl)
        setList(
          Object.values(map)
            .filter((j) => j.isAd && !wset.has(sigKey(j.sig)))
            .sort((a, b) => b.ts - a.ts)
            .slice(0, 20)
        )
      }
    )
  }

  useEffect(() => {
    refresh()
    const listener = (changes: Record<string, unknown>, area: string) => {
      if (
        changes.aiJudgments ||
        changes.config ||
        isDataChange(changes, area)
      ) {
        refresh()
      }
    }
    chrome.storage.onChanged.addListener(listener)
    return () => chrome.storage.onChanged.removeListener(listener)
  }, [aiModel])

  function markWhitelist(sig: string, preview?: string): void {
    void remoteAddWhitelist(sig, preview).then(refresh)
  }

  function clearCache(): void {
    void clearJudgments().then(refresh)
  }

  return { list, markWhitelist, clearCache }
}

export function useWhitelistEntries() {
  const [entries, setEntries] = useState<WhitelistEntry[]>([])
  const [error, setError] = useState("")

  useEffect(() => {
    let active = true
    const apply = (next: WhitelistEntry[]) => {
      if (active) setEntries(next)
    }
    void loadWhitelistEntries().then(apply)
    const listener = (changes: Record<string, unknown>, area: string) => {
      if (!isDataChange(changes, area) && !changes[WHITELIST_META_KEY]) return
      void loadWhitelistEntries().then(apply)
    }
    chrome.storage.onChanged.addListener(listener)
    return () => {
      active = false
      chrome.storage.onChanged.removeListener(listener)
    }
  }, [])

  function remove(key: string): void {
    void remoteRemoveWhitelistKey(key)
      .then(() => loadWhitelistEntries())
      .then((next) => {
        setEntries(next)
        setError("")
      })
      .catch(() => setError("移除失败,请重试"))
  }

  return { entries, remove, error }
}

export function useRuleHealth() {
  const [data, setData] = useState<RuleHealthResponse | null>(null)
  const [error, setError] = useState("")

  function refresh(): void {
    setError("")
    void (async () => {
      try {
        const tabs = await new Promise<chrome.tabs.Tab[]>((resolve, reject) => {
          chrome.tabs.query({ active: true, currentWindow: true }, (t) => {
            const err = chrome.runtime.lastError
            if (err) reject(new Error(err.message))
            else resolve(t)
          })
        })
        const tabId = tabs[0]?.id
        if (tabId === undefined) {
          setData(null)
          setError("没有活动标签页")
          return
        }
        const resp = await new Promise<RuleHealthResponse | undefined>(
          (resolve, reject) => {
            chrome.tabs.sendMessage(
              tabId,
              { type: "ruleHealth" },
              (response: RuleHealthResponse | undefined) => {
                const err = chrome.runtime.lastError
                if (err) reject(new Error(err.message))
                else resolve(response)
              }
            )
          }
        )
        if (!resp || !Array.isArray(resp.rules)) {
          setData(null)
          setError("当前页未运行知乎屏蔽器(仅知乎页面可用)")
          return
        }
        setData(resp)
      } catch {
        setData(null)
        setError("当前页未运行知乎屏蔽器(仅知乎页面可用)")
      }
    })()
  }

  useEffect(() => {
    refresh()
  }, [])

  return { data, error, refresh }
}


// 社区共享关键词:状态来自 storage.local 缓存,刷新走 background 单写者
export function useCommunityKw() {
  const [kw, setKw] = useState<CommunityKw | null>(null)
  const [lastError, setLastError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let active = true
    const apply = async (): Promise<void> => {
      const [data, errRaw] = await Promise.all([
        loadCommunityKw(),
        chrome.storage.local.get(COMMUNITY_LAST_ERROR_KEY)
      ])
      if (!active) return
      setKw(data)
      const e = errRaw[COMMUNITY_LAST_ERROR_KEY]
      setLastError(typeof e === "string" ? e : null)
    }
    void apply()
    const listener = (
      changes: Record<string, unknown>,
      area: string
    ): void => {
      if (area !== "local") return
      if (changes[COMMUNITY_KW_KEY] || changes[COMMUNITY_LAST_ERROR_KEY]) {
        void apply()
      }
    }
    chrome.storage.onChanged.addListener(listener)
    return () => {
      active = false
      chrome.storage.onChanged.removeListener(listener)
    }
  }, [])

  async function refresh(): Promise<void> {
    setBusy(true)
    try {
      const resp = (await chrome.runtime.sendMessage({
        type: "communityRefresh"
      })) as { ok?: unknown; result?: unknown; error?: unknown } | undefined
      if (resp && resp.ok === true && resp.result && typeof resp.result === "object") {
        setKw(resp.result as CommunityKw)
        setLastError(null)
      } else if (resp && resp.ok === false) {
        setLastError(typeof resp.error === "string" ? resp.error : "刷新失败")
      } else {
        setLastError("刷新失败:后台无响应")
      }
    } catch {
      setLastError("刷新失败:无法连接后台")
    } finally {
      setBusy(false)
    }
  }

  return { kw, lastError, busy, refresh }
}


// Chrome 内置模型能力:popup 直调探测(popup 是扩展页面,可直接访问 API)
export function useNanoCapability() {
  const [status, setStatus] = useState<NanoAvailability>("missing")
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let active = true
    void probeNanoCapability().then((n) => {
      if (active) setStatus(n)
    })
    return () => {
      active = false
    }
  }, [])

  function recheck(): void {
    void probeNanoCapability().then(setStatus)
  }

  return { status, busy, setBusy, recheck }
}
