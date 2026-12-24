// 自定义本地/局域网模型地址的 host 权限:PR 不写死私网 IP,首次测试时按需申请
export function originPatternForUrl(raw: string): string | null {
  try {
    const url = new URL(raw)
    if (url.protocol !== "http:" && url.protocol !== "https:") return null
    // Chrome match pattern 不带端口,hostname 匹配该主机所有端口
    return `${url.protocol}//${url.hostname}/*`
  } catch {
    return null
  }
}

export function isStaticAllowedBaseUrl(raw: string): boolean {
  try {
    const host = new URL(raw).hostname.toLowerCase()
    return (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host === "[::1]" ||
      host === "api.deepseek.com"
    )
  } catch {
    return false
  }
}

export function ensureOriginPermission(raw: string): Promise<boolean> {
  const pattern = originPatternForUrl(raw)
  if (!pattern || isStaticAllowedBaseUrl(raw)) return Promise.resolve(true)
  return new Promise((resolve) => {
    chrome.permissions.request({ origins: [pattern] }, (ok) => {
      resolve(!chrome.runtime.lastError && Boolean(ok))
    })
  })
}
