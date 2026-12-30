// 从 feed 内容卡抽作者。feed 回答/文章卡无作者链接，
// 作者信息在 data-zop（名字）+ data-za-extra-module（author_member_hash_id）。

export const CONTENT_SELECTOR = ".ContentItem[data-zop]"

export interface AuthorCard {
  card: Element
  /** author_member_hash_id，稳定 hash，作黑名单 key */
  authorId: string
  name: string
  title: string
}

interface CachedParse<T> {
  raw: string | null
  value: T
}

interface ZopData {
  authorName: string
  title: string
}

// 同一卡会被多次扫描(黑名单/AI/按钮),JSON 解析按原始属性串缓存
const hashCache = new WeakMap<Element, CachedParse<string | null>>()
const zopCache = new WeakMap<Element, CachedParse<ZopData>>()

function parseAuthorHash(card: Element): string | null {
  const raw = card.getAttribute("data-za-extra-module")
  const cached = hashCache.get(card)
  if (cached && cached.raw === raw) return cached.value
  let value: string | null = null
  if (raw) {
    try {
      const data = JSON.parse(raw) as {
        card?: { content?: { author_member_hash_id?: string } }
      }
      value = data.card?.content?.author_member_hash_id ?? null
    } catch {
      value = null
    }
  }
  hashCache.set(card, { raw, value })
  return value
}

function parseZop(card: Element): ZopData {
  const raw = card.getAttribute("data-zop")
  const cached = zopCache.get(card)
  if (cached && cached.raw === raw) return cached.value
  let value: ZopData = { authorName: "", title: "" }
  if (raw) {
    try {
      const data = JSON.parse(raw) as {
        authorName?: unknown
        title?: unknown
      }
      value = {
        authorName: typeof data.authorName === "string" ? data.authorName : "",
        title: typeof data.title === "string" ? data.title : ""
      }
    } catch {
      value = { authorName: "", title: "" }
    }
  }
  zopCache.set(card, { raw, value })
  return value
}

export function parseAuthorName(card: Element): string {
  return parseZop(card).authorName
}

export function parseTitle(card: Element): string {
  return parseZop(card).title
}

export function findContentCards(root: ParentNode): Element[] {
  return findCards(root)
}

function findCards(root: ParentNode): Element[] {
  const cards: Element[] = []
  if (root instanceof Element && root.matches(CONTENT_SELECTOR)) {
    cards.push(root)
  }
  cards.push(...root.querySelectorAll(CONTENT_SELECTOR))
  return cards
}

export function findAuthorCards(root: ParentNode): AuthorCard[] {
  return findCards(root)
    .map((card) => ({
      card,
      authorId: parseAuthorHash(card) ?? "",
      name: parseAuthorName(card),
      title: parseTitle(card)
    }))
    .filter((c) => c.authorId !== "")
}

export const COMMENT_CONTENT_SELECTOR = ".CommentContent"
const COMMENT_AUTHOR_PREFIX = "people:"

// 评论作者 id 用 /people/ slug,与回答卡的 author_member_hash_id 不同命名空间
export function commentAuthorKey(slug: string): string {
  return slug === "" ? "" : `${COMMENT_AUTHOR_PREFIX}${slug}`
}

export interface CommentCard {
  item: Element
  content: Element
  authorId: string
  name: string
  text: string
}

function parseCommentAuthor(item: Element): { id: string; name: string } {
  const links = Array.from(item.querySelectorAll('a[href*="/people/"]'))
  // 首链接常是只有 <img> 的头像链接,优先取有文本的用户名链接
  const link =
    links.find((a) => (a.textContent ?? "").trim() !== "") ?? links[0]
  const href = link?.getAttribute("href") ?? ""
  const match = href.match(/\/people\/([^/?#]+)/)
  const name =
    link?.textContent?.trim() ||
    link?.querySelector("img")?.getAttribute("alt")?.trim() ||
    ""
  return { id: match?.[1] ?? "", name }
}

function findCommentElements(root: ParentNode): Element[] {
  const contents: Element[] = []
  if (root instanceof Element && root.matches(COMMENT_CONTENT_SELECTOR)) {
    contents.push(root)
  }
  contents.push(...root.querySelectorAll(COMMENT_CONTENT_SELECTOR))
  return contents
}

export function findCommentCards(root: ParentNode): CommentCard[] {
  const out: CommentCard[] = []
  const seen = new Set<Element>()
  for (const content of findCommentElements(root)) {
    const item = content.closest("div[data-id]") ?? content.parentElement
    if (!item || seen.has(item)) continue
    seen.add(item)
    const text = (content.textContent ?? "").trim()
    if (!text) continue
    const { id, name } = parseCommentAuthor(item)
    out.push({ item, content, authorId: id, name, text })
  }
  return out
}
