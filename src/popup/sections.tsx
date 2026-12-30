import { useState } from "react"

import {
  AI_MODELS,
  DEFAULT_AI_BASE_URL,
  isLocalAiBaseUrl,
  type AiModel
} from "~src/ai-model"
import { exportBackupText } from "~src/backup"
import { PAGE_LABELS } from "~src/health"
import { judgmentPreview } from "~src/judgments"
import { triggerNanoDownload } from "~src/nano"
import { ensureOriginPermission } from "~src/origin"
import {
  useAdJudgments,
  useApiKey,
  useBlocklist,
  useCommunityKw,
  useNanoCapability,
  usePatterns,
  useRuleHealth,
  useSamples,
  useStats,
  useWhitelistEntries
} from "~src/popup/hooks"
import { CATEGORIES } from "~src/rules"
import type { Sample } from "~src/samples"
import type { Config } from "~src/storage"
import { remoteImportBackup } from "~src/sync-client"

// 卡片共用的 inline 样式常量:杀对象字面量复读机
const S = {
  flexRow: { display: "flex", alignItems: "center" } as React.CSSProperties,
  hint: { fontSize: 11, color: "#8590a6" } as React.CSSProperties,
  btn: {
    padding: "4px 10px",
    fontSize: 12,
    border: "1px solid #ebebeb",
    borderRadius: 4,
    background: "transparent",
    cursor: "pointer"
  } as React.CSSProperties,
  miniBtn: {
    padding: "2px 8px",
    fontSize: 11,
    border: "1px solid #ebebeb",
    borderRadius: 4,
    background: "transparent",
    cursor: "pointer"
  } as React.CSSProperties
}

export function CategorySection({
  config,
  setValue
}: {
  config: Config
  setValue: <K extends keyof Config>(id: K, value: Config[K]) => void
}) {
  return (
    <div style={{ marginBottom: 16 }}>
      {CATEGORIES.map((cat) => (
        <label
          key={cat.id}
          style={{
            ...S.flexRow,
            gap: 8,
            padding: "6px 0"
          }}>
          <input
            type="checkbox"
            checked={config[cat.id]}
            onChange={() => setValue(cat.id, !config[cat.id])}
          />
          {cat.label}
        </label>
      ))}
    </div>
  )
}

export function AiToggleSection({
  config,
  setValue
}: {
  config: Config
  setValue: <K extends keyof Config>(id: K, value: Config[K]) => void
}) {
  const [baseDraft, setBaseDraft] = useState<string | null>(null)
  const [modelDraft, setModelDraft] = useState<string | null>(null)
  const nano = useNanoCapability()

  function commitBase(): void {
    if (baseDraft !== null && baseDraft !== config.aiBaseUrl) {
      setValue("aiBaseUrl", baseDraft)
    }
    setBaseDraft(null)
  }

  function commitModel(): void {
    if (modelDraft !== null && modelDraft !== config.aiModel) {
      setValue("aiModel", modelDraft)
    }
    setModelDraft(null)
  }

  return (
    <div style={{ marginBottom: 8 }}>
      <label
        style={{
          ...S.flexRow,
          gap: 8,
          padding: "4px 0"
        }}>
        <input
          type="checkbox"
          checked={config.aiEnable}
          onChange={() => setValue("aiEnable", !config.aiEnable)}
        />
        启用 AI 自动识别
      </label>
      <div style={{ ...S.hint, marginTop: 4 }}>
        关键词/话术/惯犯任一命中才送 LLM。默认 DeepSeek;可填本地 OpenAI
        兼容服务地址(如 Ollama http://localhost:11434/v1)。
      </div>
      {config.aiProvider === "nano" && (
        <div style={{ fontSize: 11, margin: "4px 0", color: "#646464" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span>
              {nano.status === "readily" && "内置模型可用 · 免费,不出设备"}
              {nano.status === "after-download" &&
                "内置模型未下载(约 2GB,一次性)"}
              {nano.status === "no" && "当前浏览器不支持内置模型"}
              {nano.status === "missing" && "此版本 Chrome 无内置模型 API"}
            </span>
            {nano.status === "after-download" && (
              <button
                type="button"
                onClick={() => {
                  nano.setBusy(true)
                  void triggerNanoDownload()
                    .then(() => nano.recheck())
                    .then(() => {
                      // 下载完成后让 SW 重探测,把状态翻到 readily
                      void chrome.runtime.sendMessage({
                        type: "nanoDownloaded"
                      })
                    })
                    .finally(() => nano.setBusy(false))
                }}
                disabled={nano.busy}
                style={{ ...S.miniBtn }}>
                {nano.busy ? "下载中…" : "立即下载"}
              </button>
            )}
            {(nano.status === "no" || nano.status === "missing") && (
              <button
                type="button"
                onClick={nano.recheck}
                style={{ ...S.miniBtn }}>
                重新检测
              </button>
            )}
          </div>
        </div>
      )}
      <label
        style={{
          ...S.flexRow,
          gap: 8,
          padding: "2px 0 4px",
          fontSize: 12
        }}>
        <input
          type="checkbox"
          checked={config.aiProvider === "nano"}
          onChange={() =>
            setValue("aiProvider", config.aiProvider === "nano" ? "api" : "nano")
          }
        />
        使用 Chrome 内置模型(免费,无需 API key)
      </label>
      {config.aiProvider === "api" && (
        <>
          <label
            htmlFor="ai-base-url"
        style={{
          ...S.flexRow,
          gap: 8,
          padding: "4px 0",
          fontSize: 12
        }}>
        服务地址
        <input
          id="ai-base-url"
          type="text"
          value={baseDraft ?? config.aiBaseUrl}
          onChange={(e) => setBaseDraft(e.target.value)}
          onBlur={commitBase}
          onKeyDown={(e) => {
            if (e.key === "Enter") commitBase()
          }}
          placeholder={DEFAULT_AI_BASE_URL}
          style={{
            flex: 1,
            minWidth: 0,
            padding: "2px 6px",
            fontSize: 12,
            border: "1px solid #ebebeb",
            borderRadius: 4
          }}
        />
      </label>
      <label
        htmlFor="ai-model"
        style={{
          ...S.flexRow,
          gap: 8,
          padding: "4px 0",
          fontSize: 12
        }}>
        判定模型
        <input
          id="ai-model"
          type="text"
          list="ai-model-presets"
          value={modelDraft ?? config.aiModel}
          onChange={(e) => setModelDraft(e.target.value)}
          onBlur={commitModel}
          onKeyDown={(e) => {
            if (e.key === "Enter") commitModel()
          }}
          placeholder="deepseek-flash / 本地模型名"
          style={{
            flex: 1,
            minWidth: 0,
            padding: "2px 6px",
            fontSize: 12,
            border: "1px solid #ebebeb",
            borderRadius: 4
          }}
        />
        <datalist id="ai-model-presets">
          {AI_MODELS.map((m) => (
            <option key={m} value={m} />
          ))}
        </datalist>
          </label>
        </>
      )}
      <label
        style={{
          ...S.flexRow,
          gap: 8,
          padding: "2px 0 4px",
          fontSize: 12
        }}>
        <input
          type="checkbox"
          checked={config.aiScanAll}
          onChange={() => setValue("aiScanAll", !config.aiScanAll)}
        />
        全量送判(跳过初筛，更准但更快用完会话上限)
      </label>
    </div>
  )
}

export function PatternsSection() {
  const patterns = usePatterns()
  const [newPattern, setNewPattern] = useState("")

  return (
    <div style={{ marginBottom: 12 }}>
      <label
        htmlFor="new-pattern"
        style={{ fontSize: 13, marginBottom: 4, display: "block" }}>
        初筛关键词
      </label>
      <div style={{ display: "flex", gap: 6, marginBottom: 6 }}>
        <input
          id="new-pattern"
          type="text"
          value={newPattern}
          onChange={(e) => setNewPattern(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && newPattern.trim()) {
              patterns.add(newPattern)
              setNewPattern("")
            }
          }}
          placeholder="如 加微信 / 公众号 / 私聊"
          style={{
            flex: 1,
            padding: "4px 6px",
            fontSize: 12,
            border: "1px solid #ebebeb",
            borderRadius: 4
          }}
        />
        <button
          type="button"
          onClick={() => {
            if (newPattern.trim()) {
              patterns.add(newPattern)
              setNewPattern("")
            }
          }}
          style={{ ...S.btn }}>
          添加
        </button>
      </div>
      {patterns.error && (
        <div style={{ color: "#f53f3f", fontSize: 11, marginBottom: 4 }}>
          {patterns.error}
        </div>
      )}
      {patterns.list.length === 0 ? (
        <div style={{ color: "#8590a6", fontSize: 11 }}>
          空。命中任一关键词才送 LLM。
        </div>
      ) : (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
          {patterns.list.map((p) => (
            <span
              key={p}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
                padding: "2px 6px",
                fontSize: 12,
                background: "#f7f8fa",
                border: "1px solid #ebebeb",
                borderRadius: 10
              }}>
              {p}
              <button
                type="button"
                aria-label={`删除关键词 ${p}`}
                onClick={() => patterns.remove(p)}
                style={{
                  border: "none",
                  background: "transparent",
                  color: "#8590a6",
                  cursor: "pointer",
                  padding: 0,
                  lineHeight: 1
                }}>
                ×
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

export function ApiKeySection({
  baseUrl = DEFAULT_AI_BASE_URL
}: {
  baseUrl?: string
}) {
  const { key, saved, save } = useApiKey()
  // 本地草稿,失焦或回车才落库:避免每键一次 storage.local.set
  const [draft, setDraft] = useState<string | null>(null)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<{
    ok: boolean
    message: string
  } | null>(null)

  function commit(): void {
    if (draft !== null && draft !== key) save(draft)
    setDraft(null)
  }

  async function testKey(): Promise<void> {
    const value = (draft ?? key).trim()
    if (!value && !isLocalAiBaseUrl(baseUrl)) {
      setTestResult({ ok: false, message: "请先填写 API key" })
      return
    }
    setTesting(true)
    setTestResult(null)
    try {
      if (!(await ensureOriginPermission(baseUrl))) {
        setTestResult({ ok: false, message: "未授权访问该服务地址" })
        return
      }
      const resp = (await chrome.runtime.sendMessage({
        type: "testApiKey",
        apiKey: value,
        baseUrl
      })) as { ok?: unknown; message?: unknown } | undefined
      if (
        resp &&
        typeof resp.ok === "boolean" &&
        typeof resp.message === "string"
      ) {
        setTestResult({ ok: resp.ok, message: resp.message })
      } else {
        setTestResult({ ok: false, message: "测试失败:后台无响应" })
      }
    } catch {
      setTestResult({ ok: false, message: "测试失败:无法连接后台" })
    } finally {
      setTesting(false)
    }
  }

  return (
    <div style={{ marginBottom: 8 }}>
      <div
        style={{
          ...S.flexRow,
          gap: 8,
          fontSize: 13
        }}>
        <label htmlFor="api-key">API Key</label>
        <input
          id="api-key"
          type="password"
          value={draft ?? key}
          onChange={(e) => {
            setDraft(e.target.value)
            setTestResult(null)
          }}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit()
          }}
          placeholder="sk-...(本地模型可留空)"
          style={{
            flex: 1,
            minWidth: 0,
            padding: "4px 6px",
            fontSize: 12,
            border: "1px solid #ebebeb",
            borderRadius: 4
          }}
        />
        <button
          type="button"
          onClick={() => void testKey()}
          disabled={testing}
          style={{
            padding: "4px 8px",
            fontSize: 11,
            border: "1px solid #ebebeb",
            borderRadius: 4,
            background: "transparent",
            cursor: testing ? "default" : "pointer",
            opacity: testing ? 0.5 : 1,
            whiteSpace: "nowrap"
          }}>
          {testing ? "测试中…" : "测试可用"}
        </button>
      </div>
      <div style={{ fontSize: 11, color: saved ? "#00b42a" : "#8590a6" }}>
        {saved ? "已保存(仅本地存储)" : "明文存本地,不跨设备同步"}
      </div>
      {testResult && (
        <div
          style={{
            fontSize: 11,
            color: testResult.ok ? "#00b42a" : "#f53f3f",
            marginTop: 2
          }}>
          {testResult.message}
        </div>
      )}
    </div>
  )
}

export function ThresholdSection({
  config,
  setValue
}: {
  config: Config
  setValue: <K extends keyof Config>(id: K, value: Config[K]) => void
}) {
  return (
    <div style={{ marginBottom: 12 }}>
      <label
        htmlFor="confidence-threshold"
        style={{
          ...S.flexRow,
          gap: 8,
          fontSize: 13
        }}>
        藏的置信阈值
        <input
          id="confidence-threshold"
          type="range"
          min={0.5}
          max={1}
          step={0.05}
          value={config.aiConfidence}
          onChange={(e) => setValue("aiConfidence", Number(e.target.value))}
          style={{ flex: 1 }}
        />
        <span style={{ fontSize: 12 }}>{config.aiConfidence.toFixed(2)}</span>
      </label>
      <div style={{ fontSize: 11, color: "#8590a6" }}>
        ≥阈值藏,低于阈值只标(橙框)不藏
      </div>
    </div>
  )
}

export function StatsLine({ aiEnable }: { aiEnable: boolean }) {
  const stats = useStats(aiEnable)
  return (
    <div
      style={{
        fontSize: 12,
        color: "#8590a6",
        marginBottom: 12,
        padding: "4px 0",
        borderTop: "1px solid #f0f0f0"
      }}>
      本会话调用:{stats.callCount}/{stats.maxCalls}
      {!stats.hasKey && stats.aiProvider !== "nano" && " · 未填 key"}
      {stats.aiProvider === "nano" &&
        stats.nanoStatus !== "readily" &&
        " · 内置模型未就绪"}
      {stats.aiEnable &&
        stats.hasKey &&
        stats.aiProvider !== "nano" &&
        stats.callCount >= stats.maxCalls &&
        " · 已达上限"}
      {stats.lastError && (
        <div style={{ color: "#f53f3f", marginTop: 4, wordBreak: "break-all" }}>
          最近错误:{stats.lastError}
        </div>
      )}
    </div>
  )
}

function healthStatusView(item: { status: string; hits: number }): {
  text: string
  color: string
} {
  switch (item.status) {
    case "ok":
      return { text: `命中 ${item.hits}`, color: "#00b42a" }
    case "missing":
      return { text: "未命中·疑似失效", color: "#f53f3f" }
    case "empty":
      return { text: "本页未出现", color: "#ff9a2e" }
    case "not-applicable":
      return { text: "本页不适用", color: "#8590a6" }
    default:
      return { text: "已关闭", color: "#8590a6" }
  }
}

export function RuleHealthSection() {
  const { data, error, refresh } = useRuleHealth()
  const enabled = data?.rules.filter((r) => r.enabled) ?? []
  const hitCount = enabled.filter((r) => r.hits > 0).length
  const missingCount = enabled.filter((r) => r.status === "missing").length
  return (
    <>
      <h3 style={{ margin: "0 0 8px", fontSize: 14, color: "#646464" }}>
        规则健康
        {data
          ? `(${hitCount}/${enabled.length} 命中${missingCount ? ` · 疑似失效 ${missingCount}` : ""})`
          : ""}
      </h3>
      <div style={{ ...S.hint, marginBottom: 12 }}>
        {error ? (
          error
        ) : data ? (
          <>
            <div style={{ marginBottom: 4 }}>
              当前页:{PAGE_LABELS[data.pageKind]} {data.path}
            </div>
            <div style={{ maxHeight: 160, overflowY: "auto", marginBottom: 6 }}>
              {enabled.map((r) => {
                const view = healthStatusView(r)
                return (
                  <div
                    key={r.id}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      padding: "1px 0",
                      color: view.color
                    }}>
                    <span>{r.label}</span>
                    <span>{view.text}</span>
                  </div>
                )
              })}
            </div>
            <button
              type="button"
              onClick={refresh}
              style={{ ...S.miniBtn }}>
              重新检查
            </button>
          </>
        ) : (
          "检查中…"
        )}
      </div>
    </>
  )
}

export function AiJudgmentsSection({ aiModel }: { aiModel: AiModel }) {
  const { list, markWhitelist, clearCache } = useAdJudgments(aiModel)

  return (
    <>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          margin: "0 0 8px"
        }}>
        <h3 style={{ margin: 0, fontSize: 14, color: "#646464" }}>
          AI 判定软广({list.length})
        </h3>
        <button
          type="button"
          onClick={clearCache}
          style={{
            color: "#8590a6",
            background: "transparent",
            border: "1px solid #ebebeb",
            borderRadius: 4,
            cursor: "pointer",
            fontSize: 11,
            padding: "1px 6px"
          }}>
          清空缓存
        </button>
      </div>
      {list.length === 0 ? (
        <div style={{ color: "#8590a6", fontSize: 12, marginBottom: 12 }}>
          空。初筛命中 + LLM 确认后出现。
        </div>
      ) : (
        <div style={{ maxHeight: 200, overflowY: "auto", marginBottom: 12 }}>
          {list.map((j) => (
            <div
              key={j.sig}
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "flex-start",
                gap: 8,
                padding: "4px 0",
                fontSize: 12,
                borderBottom: "1px solid #f5f5f5"
              }}>
              <span style={{ flex: 1, color: "#333" }}>
                <span style={{ color: "#ff9a2e" }}>
                  {(j.confidence * 100).toFixed(0)}%
                </span>{" "}
                {j.reason}
              </span>
              <button
                type="button"
                onClick={() => markWhitelist(j.sig, judgmentPreview(j))}
                style={{
                  color: "#f53f3f",
                  background: "transparent",
                  border: "none",
                  cursor: "pointer",
                  fontSize: 12,
                  whiteSpace: "nowrap"
                }}>
                误判
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  )
}

export function WhitelistSection() {
  const { entries, remove, error } = useWhitelistEntries()

  return (
    <>
      <h3 style={{ margin: "0 0 8px", fontSize: 14, color: "#646464" }}>
        误判白名单（{entries.length}）
      </h3>
      {error && (
        <div style={{ color: "#f53f3f", fontSize: 12, marginBottom: 8 }}>
          {error}
        </div>
      )}
      {entries.length === 0 ? (
        <div style={{ color: "#8590a6", fontSize: 12, marginBottom: 12 }}>
          空。橙框卡点“正常”或 AI 判定列表点“误判”后出现在这里。
        </div>
      ) : (
        <div style={{ maxHeight: 180, overflowY: "auto", marginBottom: 12 }}>
          {entries.map((e) => (
            <div
              key={e.key}
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "flex-start",
                gap: 8,
                padding: "4px 0",
                fontSize: 12,
                borderBottom: "1px solid #f5f5f5"
              }}>
              <span
                style={{
                  flex: 1,
                  color: e.preview ? "#333" : "#8590a6",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap"
                }}>
                {e.preview || e.key}
              </span>
              <button
                type="button"
                onClick={() => remove(e.key)}
                style={{
                  color: "#f53f3f",
                  background: "transparent",
                  border: "none",
                  cursor: "pointer",
                  fontSize: 12,
                  whiteSpace: "nowrap"
                }}>
                移除
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  )
}

export function SamplesSection() {
  const samples = useSamples()
  const [sampleText, setSampleText] = useState("")
  const [sampleLabel, setSampleLabel] = useState<Sample["label"]>("ad")

  return (
    <>
      <h3 style={{ margin: "0 0 8px", fontSize: 14, color: "#646464" }}>
        few-shot 样本({samples.list.length})
      </h3>
      <div style={{ marginBottom: 8 }}>
        <label
          htmlFor="sample-text"
          style={{ ...S.hint, display: "block" }}>
          粘贴回答正文作为标注样本
        </label>
        <textarea
          id="sample-text"
          value={sampleText}
          onChange={(e) => setSampleText(e.target.value)}
          rows={3}
          style={{
            width: "100%",
            padding: "4px 6px",
            fontSize: 12,
            border: "1px solid #ebebeb",
            borderRadius: 4,
            boxSizing: "border-box",
            resize: "vertical",
            marginTop: 2
          }}
        />
        <div style={{ display: "flex", gap: 6, marginTop: 4 }}>
          <label
            htmlFor="sample-label"
            style={{ fontSize: 12, display: "flex", alignItems: "center" }}>
            标签
          </label>
          <select
            id="sample-label"
            value={sampleLabel}
            onChange={(e) => setSampleLabel(e.target.value as Sample["label"])}
            style={{
              padding: "4px 6px",
              fontSize: 12,
              border: "1px solid #ebebeb",
              borderRadius: 4
            }}>
            <option value="ad">软广</option>
            <option value="notad">非软广</option>
          </select>
          <button
            type="button"
            onClick={() => {
              if (sampleText.trim()) {
                samples.add(sampleText, sampleLabel)
                setSampleText("")
              }
            }}
            style={{ ...S.btn }}>
            添加样本
          </button>
        </div>
        <div style={{ ...S.hint, marginTop: 4 }}>
          回答卡可点"软广/非软广"按钮直接标注。样本注入 LLM prompt
          提准度;增删样本会清空旧判定缓存。
        </div>
        {samples.error && (
          <div style={{ color: "#f53f3f", fontSize: 11, marginTop: 2 }}>
            {samples.error}
          </div>
        )}
      </div>
      {samples.list.length > 0 && (
        <div style={{ maxHeight: 160, overflowY: "auto", marginBottom: 12 }}>
          {samples.list.map((s) => (
            <div
              key={s.id}
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "flex-start",
                gap: 8,
                padding: "4px 0",
                fontSize: 12,
                borderBottom: "1px solid #f5f5f5"
              }}>
              <span style={{ flex: 1, color: "#333", overflow: "hidden" }}>
                <span
                  style={{
                    color: s.label === "ad" ? "#f53f3f" : "#00b42a",
                    fontWeight: 600
                  }}>
                  {s.label === "ad" ? "软广" : "非软广"}
                </span>{" "}
                {s.text.slice(0, 40)}
                {s.text.length > 40 ? "…" : ""}
              </span>
              <button
                type="button"
                aria-label="删除样本"
                onClick={() => samples.remove(s.id)}
                style={{
                  color: "#8590a6",
                  background: "transparent",
                  border: "none",
                  cursor: "pointer",
                  fontSize: 12,
                  whiteSpace: "nowrap"
                }}>
                删
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  )
}

export function BackupSection() {
  const [message, setMessage] = useState("")
  const [busy, setBusy] = useState(false)

  async function onExport(): Promise<void> {
    try {
      const text = await exportBackupText()
      const blob = new Blob([text], { type: "application/json" })
      const url = URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      a.download = `zhihu-blocker-backup-${new Date().toISOString().slice(0, 10)}.json`
      a.click()
      URL.revokeObjectURL(url)
      setMessage("已导出(不含 API key 与判定缓存)")
    } catch {
      setMessage("导出失败")
    }
  }

  async function onImportFile(file: File): Promise<void> {
    if (
      !window.confirm(
        "导入会覆盖当前黑名单/样本/关键词/白名单/开关,并清空判定缓存。继续?"
      )
    ) {
      return
    }
    setBusy(true)
    try {
      const data = await remoteImportBackup(await file.text())
      setMessage(
        `导入成功:黑名单 ${data.blockedAuthors.length},样本 ${data.samples.length},关键词 ${data.patterns.length}`
      )
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "导入失败")
    } finally {
      setBusy(false)
    }
  }

  const btnStyle = {
    padding: "4px 10px",
    fontSize: 12,
    border: "1px solid #ebebeb",
    borderRadius: 4,
    background: "transparent",
    cursor: "pointer"
  } as const

  return (
    <>
      <h3 style={{ margin: "0 0 8px", fontSize: 14, color: "#646464" }}>
        配置备份
      </h3>
      <div style={{ display: "flex", gap: 6, marginBottom: 4 }}>
        <button type="button" onClick={() => void onExport()} style={btnStyle}>
          导出 JSON
        </button>
        <label style={{ ...btnStyle, opacity: busy ? 0.5 : 1 }}>
          {busy ? "导入中…" : "导入 JSON"}
          <input
            type="file"
            accept=".json,application/json"
            disabled={busy}
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) void onImportFile(file)
              e.target.value = ""
            }}
            style={{ display: "none" }}
          />
        </label>
      </div>
      <div style={{ ...S.hint, marginBottom: 12 }}>
        {message || "不含 API key 与判定缓存;导入覆盖当前配置。"}
      </div>
    </>
  )
}

export function BlocklistSection() {
  const { blocked, remove, clear, error } = useBlocklist()

  return (
    <>
      <h3 style={{ margin: "0 0 8px", fontSize: 14, color: "#646464" }}>
        作者黑名单（{blocked.length}）
      </h3>
      {error && (
        <div style={{ color: "#f53f3f", fontSize: 12, marginBottom: 8 }}>
          {error}
        </div>
      )}
      {blocked.length === 0 ? (
        <div style={{ color: "#8590a6", fontSize: 12 }}>
          空。回答卡片点"屏蔽"加入。
        </div>
      ) : (
        <div style={{ maxHeight: 200, overflowY: "auto" }}>
          {blocked.map((a) => (
            <div
              key={a.id}
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                padding: "4px 0",
                fontSize: 13
              }}>
              <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
                {a.name || a.id}
              </span>
              <button
                type="button"
                onClick={() => remove(a.id)}
                style={{
                  marginLeft: 8,
                  color: "#f53f3f",
                  background: "transparent",
                  border: "none",
                  cursor: "pointer"
                }}>
                移除
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={clear}
            style={{
              marginTop: 8,
              width: "100%",
              padding: "6px",
              fontSize: 12,
              color: "#f53f3f",
              background: "transparent",
              border: "1px solid #ebebeb",
              borderRadius: 4,
              cursor: "pointer"
            }}>
            清空
          </button>
        </div>
      )}
    </>
  )
}


const COMMUNITY_ISSUE_URL = "https://github.com/yhkl-dev/zhihu-blocker/issues/new"

export function CommunitySection({
  config,
  setValue
}: {
  config: Config
  setValue: <K extends keyof Config>(id: K, value: Config[K]) => void
}) {
  const { kw, lastError, busy, refresh } = useCommunityKw()

  function suggestWord(): void {
    const title = encodeURIComponent("建议社区关键词:")
    const body = encodeURIComponent(
      "关键词:\n理由/示例文案:\n\n(合并 PR 后随版本推送;请勿提交辱骂/泛化词)"
    )
    void chrome.tabs.create({ url: `${COMMUNITY_ISSUE_URL}?title=${title}&body=${body}` })
  }

  return (
    <>
      <h3 style={{ margin: "0 0 8px", fontSize: 14, color: "#646464" }}>
        社区共享语料
      </h3>
      <label
        style={{
          ...S.flexRow,
          gap: 8,
          padding: "4px 0"
        }}>
        <input
          type="checkbox"
          checked={config.communityShare}
          onChange={() => setValue("communityShare", !config.communityShare)}
        />
        启用社区共享关键词
      </label>
      <div style={{ ...S.hint, marginBottom: 8 }}>
        众人维护的导流词库,拉取自本仓库;命中词且未启用 AI 时折叠内容,可点开。
        关闭即失效,不影响个人关键词。
      </div>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          marginBottom: 4
        }}>
        <span style={{ ...S.hint, flex: 1 }}>
          {kw
            ? `${kw.patterns.length} 词 · v${kw.version} · 更新于 ${new Date(kw.updatedAt).toLocaleString()}`
            : "尚未拉取词库"}
        </span>
        <button
          type="button"
          onClick={() => void refresh()}
          disabled={busy}
          style={{
            padding: "2px 8px",
            fontSize: 11,
            border: "1px solid #ebebeb",
            borderRadius: 4,
            background: "transparent",
            cursor: busy ? "default" : "pointer",
            opacity: busy ? 0.5 : 1,
            whiteSpace: "nowrap"
          }}>
          {busy ? "刷新中…" : "立即刷新"}
        </button>
        <button
          type="button"
          onClick={suggestWord}
          style={{
            padding: "2px 8px",
            fontSize: 11,
            border: "1px solid #ebebeb",
            borderRadius: 4,
            background: "transparent",
            cursor: "pointer",
            whiteSpace: "nowrap"
          }}>
          提交新词
        </button>
      </div>
      {lastError && (
        <div
          style={{ fontSize: 11, color: "#f53f3f", marginBottom: 12, wordBreak: "break-all" }}>
          最近错误:{lastError}
        </div>
      )}
      <div style={{ height: 4 }} />
    </>
  )
}
