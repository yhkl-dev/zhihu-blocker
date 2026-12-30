# 知乎屏蔽器 (zhihu-blocker)

Chrome MV3 扩展:**屏蔽知乎广告、营销模块和伪装成经验分享的软广**。
规则屏蔽 + 作者黑名单 + AI 软广识别(DeepSeek / 本地模型 / Chrome 内置 Nano)+ 个人关键词 + 社区共享词库,本地优先、无广告无遥测。

Chrome Web Store 安装(上架后填链接)。

## 功能

| 模块          | 说明                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 规则屏蔽      | 按 CSS 选择器 + 可选文本子串,分类开关:信息流广告 / 右侧推荐栏 / 左侧导航栏 / 广告位。`src/rules.ts` 单一真相,失效只改选择器
| 社区共享语料  | 一键启用众人维护的导流关键词库(仓库 `community/blocklist.json`,每日自动更新);命中词且 AI 未启用时,内容折叠为可展开提示条
| Chrome 内置模型 | `aiProvider: nano`:调用 Chrome 自带 Gemini Nano 免费推理,无 key 无网络;能力探测 + 下载触发 + session 池复用 + 并发上限 2                                                                                                                                                                                                                                                                                                               |
| 作者黑名单    | 回答卡"屏蔽"按钮:按 `author_member_hash_id` 抓同作者,按正文签名抓同内容不同作者;评论"屏蔽"按 `people:` slug 命名空间抓同评论作者;屏蔽后 5 秒内可撤销                                                                                                                                                                                                                                                                                      |
| AI 软广识别   | 高召回初筛(关键词/联系方式/导流/收益/夸张话术/惯犯作者信号打分)任一命中送 LLM,可选全量送判;默认 DeepSeek,服务地址可改成本地 OpenAI 兼容接口(如 Ollama `http://localhost:11434/v1`,key 可留空),模型名可自定义(默认 `deepseek-flash`,缓存按模型名过滤);带标题、初筛信号、长文头尾与相似 few-shot;判定缓存 + 白名单;橙框(低置信)回答卡与评论均可 [藏了]/[正常] 闭环标注;软广/非软广按钮直接落判定/白名单;评论区命中初筛同样送判,高置信自动藏 |
| few-shot 样本 | 回答卡"软广/非软广"按钮或 popup 手动添加,样本注入 LLM prompt 提准度                                                                                                                                                                                                                                                                                                                                                                       |
| 跨端同步      | 配置、黑名单、关键词、白名单、few-shot 样本经 `chrome.storage.sync` 跟随 Chrome 账号多设备同步;API key 与判定缓存只留本地                                                                                                                                                                                                                                                                                                                 |
| 白名单管理    | popup 展示误判白名单与正文预览(预览只存本机,不占 sync 配额),可逐条移除;旧设备/旧数据无预览时回退显示签名键                                                                                                                                                                                                                                                                                                                                |
| 配置备份      | popup 导出/导入 JSON(配置/黑名单/样本/关键词/白名单;不含 API key 与判定缓存)                                                                                                                                                                                                                                                                                                                                                              |
| 规则健康      | popup 按当前页类型(首页/问题页/搜索页/用户主页/文章页)显示每条启用规则命中数,区分命中/疑似失效/本页未出现/不适用                                                                                                                                                                                                                                                                                                                          |
| 布局修复      | 右侧栏藏掉后,grid/flex 容器自动展开主列居中占满(含 2026 新版知乎 flex 布局)                                                                                                                                                                                                                                                                                                                                                               |
| 深色适配      | 注入按钮走 `.zb-btn` class,自动适配知乎深色主题                                                                                                                                                                                                                                                                                                                                                                                           |

## 工作原理

```
页面突变 → 规则匹配(selectors)→ 藏
        → 黑名单(作者 hash / 内容签名)→ 藏
        → AI 初筛(关键词/联系方式/导流/收益/话术/惯犯)→ background service worker → DeepSeek / 本地模型
            → 置信 ≥ 阈值:藏
            → 置信 < 阈值:橙框标出 + [藏了]/[正常] 按钮
```

- 内容脚本只做 DOM 与判定应用,LLM 调用全在 background,key 不暴露页面上下文
- 三路隐藏各用独立 attr,取消某一路不误伤其他路
- 判定缓存按内容签名(正文去作者前缀、去空白前 256 字),30 天过期且按模型名失效;样本变更/清空缓存时全清

## 存储布局 (chrome.storage)

| Key                                     | 区域    | 内容                                                                           |
| --------------------------------------- | ------- | ------------------------------------------------------------------------------ |
| `config`                                | sync    | 分类开关 + AI 开关/服务地址/模型名/全量送判/阈值/会话上限                      |
| `zbBlockedIndex` / `zbBlocked:<n>`      | sync    | 作者黑名单分页(签名哈希键,名字截断,单项 ≤ 8KB,总量预算 35KB);上限 500          |
| `zbWhitelist`                           | sync    | 误判白名单(签名哈希键),上限 500                                                |
| `zbWhitelistMeta`                       | local   | 白名单正文预览与时间戳(`key -> {p, ts}`),只用于 popup 展示,不跨设备同步        |
| `zbPatterns`                            | sync    | 用户关键词(单项 ≤ 8KB,超限拒写并提示)                                          |
| `zbSamplesMeta` / `zbSamples:<gen>:<i>` | sync    | few-shot 样本压缩分块快照(正文截断 600 字,不可变代际 + 清单校验,编码预算 24KB) |
| `deepseekApiKey`                        | local   | API key,明文,不跨设备同步 — 本地模型可留空                                     |
| `aiJudgments`                           | local   | 判定缓存,LRU 上限 1000,30 天过期,模型名不匹配失效                              |
| `zbDeviceId`                            | local   | 本机 ID,写入样本清单区分本机/远端写入                                          |
| `zbSamplesOwnGens`                      | local   | 本机已写样本分块代记录,写新代前清旧代防配额叠加                                |
| `aiSamplesFp`                           | local   | 已见样本指纹,远端样本变更时清本地判定缓存                                      |
| `zbSyncMigrated`                        | local   | 旧 local 数据一次性迁移标记                                                    |
| `aiCallCount`                           | session | 会话 LLM 调用计数,跨 SW 休眠                                                   |
| `aiLastError`                           | local   | 最近一次 LLM 失败原因,popup 展示                                               |

签名(正文去空白前 256 字)不直接跨端存储,统一哈希成 `1`+53-bit base36 短键(方案版本前缀,签名规则变更可升版本)。旧版本的 local/sync 旧 key 在首次升级时由后台合并迁移并清理。

## 权限与理由

| 权限                                                 | 为什么需要                                                                                                                                                                                               |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `storage`                                            | 保存你的配置、黑名单、AI 判定缓存、few-shot 样本和 API key;其中配置与用户数据走 `chrome.storage.sync` 随 Chrome 账号跨设备同步,API key/判定缓存走 `local`。不申请则每次打开全部重置,黑名单无法跨页面生效 |
| `https://*.zhihu.com/*`、`https://zhihu.com/*`(host) | 唯一工作对象:在知乎页面隐藏所选模块、注入"屏蔽/标注"按钮、应用黑名单与判定结果。没有它无法碰知乎 DOM                                                                                                     |
| `https://api.deepseek.com/*`(host)                   | 仅在你开启 AI 识别并填了自己的 key 后,由后台把命中初筛的回答正文发给 DeepSeek 判定软广。不开 AI 时无任何网络请求                                                                                         |
| `http://localhost/*`、`http://127.0.0.1/*`(host)     | 仅当你在配置里把服务地址改成 `http://localhost:...`/`http://127.0.0.1:...` 的本地 OpenAI 兼容模型时,由后台调用该本地服务;默认不请求本机地址                                                              |
| `http://*/*`(optional host)                          | 仅当你填写的模型地址不是 localhost/127.0.0.1/DeepSeek 时,首次点"测试可用"按需申请该地址的访问权限(如局域网模型);清单不预置任何私网 IP,未授权时不请求该地址                                               |

不申请:通知、下载、历史、cookies、无限存储,也不需要。web 页面不可读任何扩展数据。

## 开发

```bash
pnpm install
pnpm dev          # 开发模式
pnpm test         # vitest(154 例,含 jsdom DOM 套件)
pnpm test:e2e     # 构建 + Playwright 冒烟(加载扩展跑首页/问题页 fixture)
pnpm test:e2e:live # 真实账号冒烟(需 ZHIHU_STORAGE_STATE_B64,见下)
pnpm typecheck    # tsc --noEmit
pnpm build        # 生产构建 build/chrome-mv3-prod
```

首次跑 E2E 先装浏览器:`pnpm exec playwright install chromium`(CI 自动装)。

装插件:`chrome://extensions` → 开发者模式 → 加载已解压 → `build/chrome-mv3-dev`。改代码后必须在插件卡片上手动重载(dev 模式的热重载对 content script 不全可靠)。

## 测试

- 单测:storage 沙盒 mock(`src/__tests__/setup.ts`),覆盖 storage 校验、分页/分块与配额预算、LRU/迁移、备份导入导出、规则健康判定、LLM 解析边界、布局修复、attr 语义
- E2E:`e2e/smoke.spec.ts` 无头加载构建产物,走本地 fixture 校验广告/侧栏隐藏、主列 1000px、按钮注入、`ruleHealth` 响应;CI 自动跑
- 真实账号 live E2E:`e2e/live.spec.ts` 用测试账号 cookie 注入真实浏览器,校验真实首页登录态、内容卡加载、按钮注入和侧栏隐藏。由 `.github/workflows/e2e-live.yml` 在同仓库分支 PR + 每日定时 + 手动触发,绑定 `zhihu-live` 环境 secret `ZHIHU_STORAGE_STATE_B64`;fork PR 没有 secret,自动跳过。
- 环境配置:`Settings → Environments → zhihu-live → Deployment branches` 需允许 PR 分支(如选 `No restriction`,或添加 `feat/*`);同仓库分支由 workflow `if` 限制,fork PR 不运行 live job。

生成测试账号 storageState(不要用个人主账号;先创建上面 `zhihu-live` 环境并配置 secret):

macOS 直接用已登录的 Chrome(不需要在 Playwright 里重新登录/过验证码):

```bash
# 先用本机 Chrome 登录专用测试账号,再执行;输出 base64 到剪贴板
node scripts/export-zhihu-state.mjs | pbcopy
```

脚本只读取本机 Chrome 的知乎 cookies,通过 Keychain 解密后在 stdout 输出 storageState base64;stderr 只列 cookie 名称,不打印值。把剪贴板内容粘贴为 `ZHIHU_STORAGE_STATE_B64` secret。非 macOS 可自行导出 Playwright storageState JSON 后 base64。

cookie 过期/被风控时 live workflow 会明确失败,重新在 Chrome 登录并覆盖 secret 即可。

- **手动验证:[docs/MANUAL-TEST.md](docs/MANUAL-TEST.md)** — selector 全靠知乎类名,类名混淆 + A/B 随时让规则静默失效。改 rules 或知乎大改版后必须过一遍,含作者 hash 稳定性检查

## 隐私

- 回答正文、问题标题、作者名和本地初筛信号仅在命中初筛时发送到你配置的 LLM 服务(默认 DeepSeek;可改成本地模型;开启"全量送判"时所有回答/评论都发送);仅用于软广判定,popup 明示
- 配置、黑名单、关键词、白名单、few-shot 样本存 `chrome.storage.sync`,经你本人的 Chrome 账号同步(由浏览器写入 Google Chrome 同步服务,不经过开发者服务器;未登录/未开启 Chrome 同步时等同本地存储)
- API key、AI 判定缓存仅存 `storage.local`,不跨设备同步
- 无遥测、无第三方服务;除知乎页面外,仅请求你配置的 LLM 服务地址(默认 `api.deepseek.com`,本地模型则只请求本机地址)
- 配置备份 JSON 仅本地下载/上传文件,不经过任何服务器;不包含 API key

## 已知限制

- 规则选择器依赖知乎 DOM,需要 MANUAL-TEST 维护;popup "规则健康"按页面类型区分疑似失效/本页未出现/不适用,但广告类规则本页可能只是未加载广告
- 备份导入会覆盖当前配置/黑名单/样本/关键词/白名单并清空判定缓存,不含 API key;导入前弹确认
- 跨端同步依赖登录 Chrome 且开启扩展数据同步;无 CAS,多设备同时改同一数据集为 last-write-wins。数据受 sync 配额约束:样本超 24KB 预算时裁最旧样本,黑名单超 35KB 预算时淘汰最旧条目,关键词超 8KB 拒写并提示
- 升级迁移后旧 local key 被清理,降级回旧版本读不到新数据
- 评论区作者屏蔽按 `people:` slug 存储,与回答卡 `author_member_hash_id` 不互通;评论区软广需 AI 开启且命中初筛才送判,低置信评论显示橙框/反馈按钮,高置信自动藏
- 搜索页/用户主页侧栏规则覆盖候选类名(`.SearchSideBar`/`.Search-sideColumn`/`.Profile-sideColumn`),需按 MANUAL-TEST 在真实账号复核并收窄选择器
- 判定缓存 30 天过期 + 模型名不匹配失效;增删 few-shot 样本或手动清空缓存时全清
