# 手动验证清单

代码评审发现 selectors 全凭猜测、未对 live 站验证。类名混淆 + A/B 下规则随时死,且死得无声。每次改 `src/rules.ts` 或知乎大改版后,重跑一遍。

## 一次动作拿到全部验证能力

1. `pnpm dev`
2. Chrome `chrome://extensions` → 开发者模式 → 加载已解压 → 选 `build/chrome-mv3-dev`(dev 模式产出目录)
3. 打开知乎,**每次改动插件代码后**按插件卡片上的刷新图标重载

## 逐条规则验证

按规则 id 在对应页面查:`src/rules.ts` 的 `RULES` 数组。

| 页面      | 待验证                                                                                                                                                                                                                                                         |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 首页 feed | `feed-ad-tuiguang`:滚 5 屏,凡带"推广"标签卡必藏;正常回答带"推广"二字的**不能**藏(误伤检查)                                                                                                                                                                     |
| 首页 feed | `feed-ad-guanggao`:"广告"标签卡藏                                                                                                                                                                                                                              |
| 首页 feed | `feed-ad-card` / `feed-top-banner`:`.TopstoryItem--advertCard`、`.Pc-feedAd-container`、`.Pc-Business-Card-PcTopFeedBanner` 全藏(新版无"广告/推广"文本)                                                                                                        |
| 问题页    | `question-sidebar`:右侧栏(`.Question-sideColumn`)消失                                                                                                                                                                                                          |
| 首页      | `home-sidebar`:右侧栏(`[data-za-detail-view-path-module="RightSideBar"]` 或 `[data-tshape-right-sidebar]`)消失,**且文章列表主列占满、不再贴左大空**(flex 布局修复生效:容器 `data-zhihu-blocker-layout-fixed="flex"`,主列 `data-zhihu-blocker-layout-main="1"`) |
| 问题页    | `question-sidebar`:右侧栏消失,主列占满居中                                                                                                                                                                                                                     |
| 宽屏/2K+  | `left-side-nav`:TShape 布局左侧导航(`aside:not([data-tshape-right-sidebar])`)消失,主列/右侧栏布局正常不塌                                                                                                                                                      |
| 首页/头部 | `creator-center`:"创作中心"入口(`.Card.CreatorEntrance` 及头部 `a[href*="/creator"]`)藏                                                                                                                                                                        |
| 首页      | `trending-search`:"大家都在搜"藏                                                                                                                                                                                                                               |
| 首页侧栏  | `salt-author` / `paid-consult` / `recommend-follow`:"盐言作者平台"/"付费咨询"/"推荐关注"卡藏                                                                                                                                                                   |
| 搜索页    | `home-sidebar` / `trending-search`:右侧栏(`.SearchSideBar`/`.Search-sideColumn`/通用 `RightSideBar`/TShape 属性)与"大家都在搜"藏;popup 规则健康显示搜索页且 `home-sidebar` 不为"疑似失效"                                                                      |
| 用户主页  | `home-sidebar` / `trending-search`:右侧栏(`.Profile-sideColumn`/通用属性)藏;popup 规则健康显示用户主页且 `home-sidebar` 不为"疑似失效"                                                                                                                         |

任一规则不命中:该 selector 已死,改 `rules.ts`,回填本清单。

## 作者 hash 稳定性(黑名单命根子)

`src/author.ts:13` 拿的 `author_member_hash_id` 如果 per-content 而非 per-author,黑名单整个报废。验证:

1. DevTools Console(F12)执行:
   ```js
   ;[...document.querySelectorAll(".ContentItem[data-zop]")]
     .slice(0, 10)
     .map(
       (c) =>
         JSON.parse(c.getAttribute("data-za-extra-module") || "{}").card
           ?.content?.author_member_hash_id
     )
   ```
2. 同一作者的两条回答,hash **必须相同**;不同作者必须不同。
3. 不同则:黑名单按 sig(内容签名)也能兜一部分,但"惯犯作者"功能失效,需另找锚点。

## 交互流验证

- 屏蔽按钮:点"屏蔽" → 卡藏 + 该作者其他卡藏 + 底部"已屏蔽 xx [撤销]"toast;5 秒内点撤销卡恢复且黑名单移除;popup 黑名单可见;删除/清空后卡恢复
- 屏蔽失败反馈:DevTools 里 `chrome.storage.local.set` 人为断点?不必 — 正常流下按钮变"失败"两秒即样式通路正常
- 样本按钮:点"软广"/"非软广" → popup few-shot 列表 +1;"软广"直接落判定并藏当前卡,"非软广"写白名单并恢复当前卡;增删样本会清空旧判定缓存
- API key 测试:popup 输入错误 key 点"测试可用" → 显示认证失败;输入正确 key → 显示 Key 可用
- 模型选择:popup 判定模型默认 `deepseek-flash`,可切 `deepseek-chat`;切换后只命中/展示当前模型缓存,重新判定请求体 `model` 为新模型
- 本地模型:服务地址填 `http://localhost:11434/v1`(Ollama 示例;只填主机会自动补 `/v1`)等 OpenAI 兼容地址、模型名填本地模型(如 `qwen2.5:7b`);无鉴权可留空 key,有鉴权填服务端 key;点"测试可用"应提示可用,命中初筛后请求发往本地 `/chat/completions`;填局域网地址时首次点"测试可用"会弹权限确认,允许后才能请求该地址
- 全量送判:开启 AI 后勾选"全量送判",普通无信号回答也会进入判定队列直到会话上限
- flag 闭环:AI 开 + 阈值 1(让判定落入"只标不藏")→ 橙框卡/评论出现[藏了][正常]两钮。[藏了]→藏 + popup 判定列表出现"用户确认";[正常]→解框,popup 误判白名单出现正文预览;popup 白名单点移除后该项消失、内容按原判定/重新扫描恢复
- 评论屏蔽:评论项"屏蔽"只按 `people:<slug>` 作者生效,回答卡与评论卡黑名单互不误伤;底部 toast 可撤销
- 关闭 AI 开关:所有橙框、AI 隐藏卡、flag 按钮全部消失,规则/黑名单隐藏不受影响
- 分类开关:popup 关"信息流广告" → 页内已藏推广卡恢复;再开 → 重新藏
- 分类开关对布局:关"右侧推荐栏" → 侧栏回来 + 主列回双列布局(布局修复反转);再开 → 侧栏藏 + 主列占满
- 布局修复失效时诊断(侧栏藏了但主列仍贴左):DevTools Console 执行,把输出贴回:
  ```js
  ;(() => {
    const sel =
      '[data-za-detail-view-path-module="RightSideBar"], .Question-sideColumn'
    const sb = document.querySelector(sel)
    if (!sb) return console.log("侧栏选择器没中,sidebar 规则已死")
    let n = sb
    for (let i = 0; n && i < 6; i++) {
      n = n.parentElement
      if (!n) break
      const cs = getComputedStyle(n)
      if (
        cs.display.includes("grid") ||
        cs.display.includes("flex") ||
        cs.marginRight !== "0px"
      ) {
        console.log(
          i + 1,
          n.tagName,
          n.className.slice(0, 80),
          "display:" + cs.display,
          "gridTemplateColumns:" + cs.gridTemplateColumns,
          "marginRight:" + cs.marginRight,
          "fixed:" + n.hasAttribute("data-zhihu-blocker-layout-fixed")
        )
      }
    }
  })()
  ```
  `fixed:true` 但主列仍窄/贴左 = 容器布局方式又变了(grid/flex 之外),拿输出来改 `fixSidebarLayout`。
- 深色模式:切知乎深色主题,注入按钮可读
- popup 规则健康:在知乎页打开 popup,显示页面类型(首页/问题页/搜索页/用户主页等)+ 当前路径 + 各启用规则命中数;命中绿、疑似失效红、本页未出现橙、不适用灰;首页应有 home-sidebar/creator-center 等命中,问题页应有 question-sidebar/home-sidebar 命中,搜索页/主页应有 home-sidebar 命中;按钮可重新检查
- 配置备份:popup 导出 JSON 下载;清空黑名单或删样本后导入同一文件,数据恢复且 API key 保留、判定缓存清空;导入恶意/坏 JSON 提示错误且不改本地数据
- 评论 AI:开启 AI 后展开评论,疑似软广评论命中初筛送判,高置信评论项隐藏、低置信评论橙框 + [藏了]/[正常];按钮挂 `.CommentContent` 外,正文签名不被污染;关 AI 后评论恢复
- 判定缓存:popup 清空缓存后 AI 可见卡解隐并重判;增删 few-shot 样本触发缓存清空;超过 30 天旧缓存读回忽略
- 迁移:旧版本产生的 local 黑名单/白名单/关键词/样本与 sync 旧 `blockedAuthors`,升级后仍生效并合并进新 `zb*` key,旧 local key 与旧 sync key 被清理,`local.zbSyncMigrated=1`
- 跨端同步(双 Chrome profile / 双设备同账号):A 端加黑名单/关键词/样本/白名单 → B 端 1–5 秒内生效(B 端知乎页刷新隐藏结果、popup 列表更新);A 端清空黑名单后 B 端不复活;popup 导出的备份在另一浏览器导入还原且 API key 不被覆盖

## 验证一个 API 错误可见性

1. popup 填错的 API key,开 AI,刷 feed 触发判定
2. 重开 popup → stats 行"最近错误"显示 `http 401`
3. 换对 key,判定成功后错误提示消失

## 疑问留档

- [ ] 移动端 UA / 深色主题下侧栏 `RightSideBar` 属性是否更名
- [ ] feed 卡在"关注"tab 与"推荐"tab 的 DOM 差异
- [ ] 创作者主页/专栏页 DOM 未逐个验证(zhuanlan.zhihu.com 已加入 content script matches)
- [ ] 搜索页/用户主页侧栏实测类名与 `.SearchSideBar`/`.Search-sideColumn`/`.Profile-sideColumn` 是否一致;不一致只保留实测命中项
