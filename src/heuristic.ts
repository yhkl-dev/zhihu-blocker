// 本地初筛:关键词 + 软广话术 + 联系方式/导流信号打分。
// 目标是高召回:宁可多送几条给 LLM 判,也别让明显软广绕过初筛。
// 只送判不直接藏,LLM 兜底误伤。

export interface HeuristicResult {
  hit: boolean
  matches: string[]
}

export interface SignalScore extends HeuristicResult {
  score: number
  signals: string[]
}

export function isSuspicious(
  text: string,
  patterns: string[]
): HeuristicResult {
  if (!text || patterns.length === 0) return { hit: false, matches: [] }
  const matches: string[] = []
  for (const p of patterns) {
    if (p && text.includes(p)) matches.push(p)
  }
  return { hit: matches.length > 0, matches }
}

// 内置软广话术:夸张收益 / 种草 / 引流暗示。
export const COPY_PATTERNS: RegExp[] = [
  /亲测(有效|好用|亲测)/,
  /限时(免费|优惠|抢购|秒杀)/,
  /月入[过达超]\s*[\d万千百]/,
  /收益(惊人|翻倍|暴涨|过万)/,
  /效果(绝了|逆天|立竿见影|神奇)/,
  /加我(微信|v[x信])/,
  /私聊(领|送|了解|咨询)/,
  /免费领(取)?/,
  /戳[这这里](链接|打开)/,
  /复制[这此段]段?[文话]/,
  /点击(链接|了解|详情)/
]

// 分类信号:contact/cta 权重高,单条即可过线;收益/夸张需要叠加。
const SIGNAL_PATTERNS: ReadonlyArray<{
  name: string
  weight: number
  patterns: RegExp[]
}> = [
  {
    name: "联系方式",
    weight: 2,
    patterns: [
      /(加|添加|搜|关注|私信|联系)\s*(我|他|她)?\s*[：:]?\s*(微信|v[xX信]|薇信|wechat|公众号|qq|扣扣|企鹅|群)/i,
      /(微信|v[xX信]|wechat|qq|公众号)\s*[号：:]?\s*[a-zA-Z0-9_-]{4,}/i,
      /1[3-9]\d{9}/
    ]
  },
  {
    name: "导流动作",
    weight: 2,
    patterns: [
      /(评论区|置顶|简介|主页|个人资料).{0,8}(链接|看|有|领|找|戳)/,
      /链接(在|放|见|戳|看)/,
      /(免费|限时).{0,4}(领|送|取|体验|领取)/,
      /(私聊|私信)\s*(我|领|送|了解|咨询)/,
      /(戳|点击|点)\s*(链接|这里|详情|主页|下方)/,
      /(领|送|拿).{0,4}(资料|课程|福利|红包|教程|体验课|试听)/,
      /(加群|进群|加.{0,4}(群|好友))/
    ]
  },
  {
    name: "收益优惠",
    weight: 1,
    patterns: [
      /(月入|日入|日赚|躺赚|副业|兼职|暴利|变现|佣金|返现|返利|省钱|优惠|折扣|福利价|内部价|限时|秒杀|抢购|低价|白菜价)/
    ]
  },
  {
    name: "夸张种草",
    weight: 1,
    patterns: [
      /(亲测|绝了|逆天|吊打|起飞|神器|闭眼入|必买|强烈推荐|按头安利|安利|真香|yyds)/i
    ]
  }
]

export function scoreAdSignals(
  text: string,
  patterns: string[] = []
): SignalScore {
  if (!text) return { hit: false, score: 0, matches: [], signals: [] }
  const signals: string[] = []
  let score = 0
  const userMatches = isSuspicious(text, patterns).matches
  if (userMatches.length > 0) {
    score += 2
    signals.push(`关键词:${userMatches.join("/")}`)
  }
  for (const group of SIGNAL_PATTERNS) {
    if (group.patterns.some((re) => re.test(text))) {
      score += group.weight
      signals.push(group.name)
    }
  }
  const copyMatches = COPY_PATTERNS.some((re) => re.test(text))
  if (copyMatches) {
    score += 2
    signals.push("软广话术")
  }
  return {
    hit: copyMatches || score >= 2,
    score,
    matches: userMatches,
    signals
  }
}

export function matchesAdCopy(text: string): boolean {
  if (!text) return false
  return COPY_PATTERNS.some((re) => re.test(text))
}
