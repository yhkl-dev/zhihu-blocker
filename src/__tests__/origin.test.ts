import { describe, expect, it } from "vitest"

import { isStaticAllowedBaseUrl, originPatternForUrl } from "../origin"

describe("origin helpers", () => {
  it("从服务地址提取 origin 权限模式", () => {
    expect(originPatternForUrl("http://10.0.0.5:8080/v1")).toBe(
      "http://10.0.0.5/*"
    )
    expect(originPatternForUrl("not a url")).toBeNull()
    expect(originPatternForUrl("ftp://127.0.0.1/x")).toBeNull()
  })

  it("localhost/127/DeepSeek 走静态 host 权限", () => {
    expect(isStaticAllowedBaseUrl("http://localhost:11434/v1")).toBe(true)
    expect(isStaticAllowedBaseUrl("http://127.0.0.1:8080/v1")).toBe(true)
    expect(isStaticAllowedBaseUrl("https://api.deepseek.com")).toBe(true)
    expect(isStaticAllowedBaseUrl("http://10.0.0.5:8080/v1")).toBe(false)
  })
})
