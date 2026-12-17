// 回答正文签名：抓同内容不同作者的软广。
// 取正文 textContent 去空白前 256 字。copy-paste 完全同 → 命中；
// 开头段相同 → 命中（spam 常同 intro）。
import { parseAuthorName } from "~src/author"

const BODY_SELECTOR = '[itemprop="text"], [itemprop="articleBody"]'
const SIG_LEN = 256

// 2026 新版 feed 摘要把"作者名："拼进正文节点,先去前缀,
// 否则同内容不同作者签名不一致,跨作者抓重失效
function stripAuthorPrefix(card: Element, text: string): string {
  const author = parseAuthorName(card)
  const t = text.trimStart()
  if (!author || !t.startsWith(author)) return t
  const rest = t.slice(author.length).trimStart()
  if (rest.startsWith("：") || rest.startsWith(":")) {
    return rest.slice(1).trimStart()
  }
  return t
}

function getBodyText(card: Element): string {
  const body = card.querySelector(BODY_SELECTOR)
  const raw = body?.textContent ?? card.textContent ?? ""
  return stripAuthorPrefix(card, raw)
}

export function getTextSignature(text: string): string {
  return text.replace(/\s+/g, "").slice(0, SIG_LEN)
}

export function getSignature(card: Element): string {
  return getTextSignature(getBodyText(card))
}

// LLM 判定用全文(签名只前 256 字)。抽不到回空串,调用方 null guard。
export function getFullText(card: Element): string {
  return getBodyText(card).trim()
}
