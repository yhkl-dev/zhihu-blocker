# 知乎屏蔽器 (zhihu-blocker)

Plasmo (Chrome MV3) 扩展。藏掉知乎的广告、误用栏目,并可选接入 DeepSeek 自动识别软广。

## 功能

| 模块 | 说明 |
|------|------|
| 规则屏蔽 | 按 CSS 选择器 + 可选文本子串,分类开关:信息流广告 / 右侧推荐栏 / 左侧导航栏 / 广告位。`src/rules.ts` 单一真相,失效只改选择器 |
| 作者黑名单 | 回答卡"屏蔽"按钮:按 `author_member_hash_id` 抓同作者,按正文签名抓同内容不同作者 |
| AI 软广识别 | 高召回初筛(关键词/联系方式/导流/收益/夸张话术/惯犯作者信号打分)任一命中送 DeepSeek,可选全量送判;带标题、初筛信号、长文头尾与相似 few-shot;判定缓存 + 白名单;橙框(低置信)卡可 [藏了]/[正常] 闭环标注;软广/非软广按钮直接落判定/白名单;评论区命中初筛同样送判,高置信自动藏 |
| few-shot 样本 | 回答卡"软广/非软广"按钮或 popup 手动添加,样本注入 LLM prompt 提准度 |
| 配置备份 | popup 导出/导入 JSON(配置/黑名单/样本/关键词/白名单;不含 API key 与判定缓存) |
| 规则健康 | popup 按当前页类型显示每条启用规则命中数,区分命中/疑似失效/本页未出现/不适用 |
| 布局修复 | 右侧栏藏掉后,grid/flex 容器自动展开主列居中占满(含 2026 新版知乎 flex 布局) |
| 深色适配 | 注入按钮走 `.zb-btn` class,自动适配知乎深色主题 |

## 工作原理

```
页面突变 → 规则匹配(selectors)→ 藏
        → 黑名单(作者 hash / 内容签名)→ 藏
        → AI 初筛(关键词/联系方式/导流/收益/话术/惯犯)→ background service worker → DeepSeek
            → 置信 ≥ 阈值:藏
            → 置信 < 阈值:橙框标出 + [藏了]/[正常] 按钮
```

- 内容脚本只做 DOM 与判定应用,LLM 调用全在 background,key 不暴露页面上下文
- 三路隐藏各用独立 attr,取消某一路不误伤其他路
- 判定缓存按内容签名(正文去作者前缀、去空白前 256 字),30 天过期且按模型名失效;样本变更/清空缓存时全清

## 存储布局 (chrome.storage)

| Key | 区域 | 内容 |
|-----|------|------|
| `config` | sync | 分类开关 + AI 开关/全量送判/阈值/会话上限 |
| `blockedAuthors` | local | 作者黑名单,上限 500(旧版 sync 数据自动迁移) |
| `aiJudgments` | local | 判定缓存,LRU 上限 1000,30 天过期,模型名不匹配失效 |
| `aiWhitelist` | local | 误判白名单(签名),上限 500 |
| `aiSamples` | local | few-shot 样本,LRU 上限 50 |
| `aiPatterns` | local | 用户关键词 |
| `deepseekApiKey` | local | API key,明文,不跨设备同步 — UI 已明示 |
| `aiCallCount` | session | 会话 LLM 调用计数,跨 SW 休眠 |
| `aiLastError` | local | 最近一次 LLM 失败原因,popup 展示 |

## 权限与理由

| 权限 | 为什么需要 |
|------|-----------|
| `storage` | 保存你的配置、黑名单、AI 判定缓存、few-shot 样本和 API key。不申请则每次打开全部重置,黑名单无法跨页面生效 |
| `https://*.zhihu.com/*`、`https://zhihu.com/*`(host) | 唯一工作对象:在知乎页面隐藏所选模块、注入"屏蔽/标注"按钮、应用黑名单与判定结果。没有它无法碰知乎 DOM |
| `https://api.deepseek.com/*`(host) | 仅在你开启 AI 识别并填了自己的 key 后,由后台把命中初筛的回答正文发给 DeepSeek 判定软广。不开 AI 时无任何网络请求 |

不申请:通知、下载、历史、cookies、无限存储,也不需要。web 页面不可读任何扩展数据。

## 开发

```bash
pnpm install
pnpm dev          # 开发模式
pnpm test         # vitest(99 例,含 jsdom DOM 套件)
pnpm test:e2e     # 构建 + Playwright 冒烟(加载扩展跑首页/问题页 fixture)
pnpm test:e2e:live # 真实账号冒烟(需 ZHIHU_STORAGE_STATE_B64,见下)
pnpm typecheck    # tsc --noEmit
pnpm build        # 生产构建 build/chrome-mv3-prod
```

首次跑 E2E 先装浏览器:`pnpm exec playwright install chromium`(CI 自动装)。

装插件:`chrome://extensions` → 开发者模式 → 加载已解压 → `build/chrome-mv3-dev`。改代码后必须在插件卡片上手动重载(dev 模式的热重载对 content script 不全可靠)。

## 测试

- 单测:storage 沙盒 mock(`src/__tests__/setup.ts`),覆盖 storage 校验、LRU/迁移、备份导入导出、规则健康判定、LLM 解析边界、布局修复、attr 语义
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

- 回答正文、问题标题、作者名和本地初筛信号仅在命中初筛时发送到你自己的 DeepSeek key(开启"全量送判"时所有回答/评论都发送);仅用于软广判定,popup 明示
- API key、判定缓存、样本均存 `storage.local`,不跨设备明文同步
- 无遥测、无第三方服务、无网络请求超出 `api.deepseek.com`
- 配置备份 JSON 仅本地下载/上传文件,不经过任何服务器;不包含 API key

## 已知限制

- 规则选择器依赖知乎 DOM,需要 MANUAL-TEST 维护;popup "规则健康"按页面类型区分疑似失效/本页未出现/不适用,但广告类规则本页可能只是未加载广告
- 备份导入会覆盖当前配置/黑名单/样本/关键词/白名单并清空判定缓存,不含 API key;导入前弹确认
- 评论区软广仅 AI 开启且命中初筛时送判,高置信自动藏;评论区无橙框/反馈按钮
- 判定缓存 30 天过期 + 模型名不匹配失效;增删 few-shot 样本或手动清空缓存时全清