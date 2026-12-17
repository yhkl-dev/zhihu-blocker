import { useEffect, useState } from "react"

import {
  clearBlocklist,
  loadBlocklist,
  removeBlocked,
  type BlockedAuthor
} from "~src/blocklist"
import type { RuleHealthResponse } from "~src/health"
import {
  addWhitelist,
  clearJudgments,
  loadJudgments,
  loadWhitelist,
  type Judgment
} from "~src/judgments"
import { addSample, loadSamples, removeSample, type Sample } from "~src/samples"
import {
  defaultConfig,
  loadApiKey,
  loadConfig,
  loadPatterns,
  saveApiKey,
  saveConfig,
  savePatterns,
  type Config
} from "~src/storage"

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
    void loadBlocklist().then(setBlocked)
    const listener = (changes: {
      blockedAuthors?: { newValue?: BlockedAuthor[] }
    }) => {
      if (changes.blockedAuthors) {
        setBlocked(changes.blockedAuthors.newValue ?? [])
      }
    }
    chrome.storage.onChanged.addListener(listener)
    return () => chrome.storage.onChanged.removeListener(listener)
  }, [])

  function remove(id: string): void {
    void removeBlocked(id)
      .then((list) => {
        setBlocked(list)
        setError("")
      })
      .catch(() => setError("保存失败,请重试"))
  }

  function clear(): void {
    void clearBlocklist()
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

  useEffect(() => {
    void loadPatterns().then(setList)
    const listener = (changes: { aiPatterns?: { newValue?: string[] } }) => {
      if (changes.aiPatterns) setList(changes.aiPatterns.newValue ?? [])
    }
    chrome.storage.onChanged.addListener(listener)
    return () => chrome.storage.onChanged.removeListener(listener)
  }, [])

  function add(v: string): void {
    const t = v.trim()
    if (!t || list.includes(t)) return
    const next = [...list, t]
    setList(next)
    void savePatterns(next)
  }

  function remove(v: string): void {
    const next = list.filter((x) => x !== v)
    setList(next)
    void savePatterns(next)
  }

  return { list, add, remove }
}

export function useSamples() {
  const [list, setList] = useState<Sample[]>([])

  useEffect(() => {
    void loadSamples().then(setList)
    const listener = (changes: { aiSamples?: { newValue?: Sample[] } }) => {
      if (changes.aiSamples) setList(changes.aiSamples.newValue ?? [])
    }
    chrome.storage.onChanged.addListener(listener)
    return () => chrome.storage.onChanged.removeListener(listener)
  }, [])

  function add(text: string, label: Sample["label"]): void {
    const t = text.trim()
    if (!t) return
    void addSample(t, label).then((list) => {
      setList(list)
      return clearJudgments()
    })
  }

  function remove(id: string): void {
    void removeSample(id).then((list) => {
      setList(list)
      return clearJudgments()
    })
  }

  return { list, add, remove }
}

export interface Stats {
  callCount: number
  maxCalls: number
  hasKey: boolean
  aiEnable: boolean
  lastError: string | null
}

export function useStats(aiEnable: boolean) {
  const [stats, setStats] = useState<Stats>({
    callCount: 0,
    maxCalls: 200,
    hasKey: false,
    aiEnable: false,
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

export function useAdJudgments() {
  const [list, setList] = useState<Judgment[]>([])

  const refresh = (): void => {
    void Promise.all([loadJudgments(), loadWhitelist()]).then(([map, wl]) => {
      const wset = new Set(wl)
      setList(
        Object.values(map)
          .filter((j) => j.isAd && !wset.has(j.sig))
          .sort((a, b) => b.ts - a.ts)
          .slice(0, 20)
      )
    })
  }

  useEffect(() => {
    refresh()
    const listener = (changes: {
      aiJudgments?: unknown
      aiWhitelist?: unknown
    }) => {
      if (changes.aiJudgments || changes.aiWhitelist) refresh()
    }
    chrome.storage.onChanged.addListener(listener)
    return () => chrome.storage.onChanged.removeListener(listener)
  }, [])

  function markWhitelist(sig: string): void {
    void addWhitelist(sig).then(refresh)
  }

  function clearCache(): void {
    void clearJudgments().then(refresh)
  }

  return { list, markWhitelist, clearCache }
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
