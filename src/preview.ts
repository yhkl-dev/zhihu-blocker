// 内容预览:UI 列表识别用。只存短文本,不存全文。
const MAX_PREVIEW_LEN = 60

export function clipPreview(text: string, max = MAX_PREVIEW_LEN): string {
  const clean = text.replace(/\s+/g, " ").trim()
  const chars = Array.from(clean)
  return chars.length <= max ? clean : chars.slice(0, max).join("")
}
