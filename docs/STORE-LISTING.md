# Chrome Web Store 上架清单

上架入口:`https://chrome.google.com/webstore/devconsole` → 新项目 → zip 上传 `pnpm package` 产物。

## 基本信息

| 字段 | 值 |
|------|-----|
| 标题(中文) | 知乎屏蔽器 - 屏蔽知乎广告、软广和推广内容 |
| 标题(英文) | Zhihu Blocker - hide Zhihu ads, promos & AI-detected soft ads |
| 短描述(≤132 字符) | 屏蔽知乎广告、营销模块与伪装成经验分享的软广;AI 判定(DeepSeek/本地模型/Chrome 内置模型);个人关键词+社区共享词库;本地优先 |
| 短描述(英文) | Hide Zhihu ads, promo modules and AI-detected soft ads. Works with DeepSeek, local models or Chrome's built-in model; community-shared keyword list included. |
| 版本 | 0.4.0 |
| 图标 | `assets/icon-128.png` |
| 类别 | 生产工具(Productivity) |
| 语言 | 中文(简体) + 英语 |

## 详细描述

### 中文

屏蔽知乎广告和与阅读无关的模块,把时间还给内容。

**功能**

- 规则屏蔽:信息流推广卡片、"大家都在搜"、右侧推荐栏等,分三类独立开关,随时可逆
- 作者黑名单:回答卡片一键"屏蔽",同作者或同内容的其他回答一并藏掉
- AI 软广识别(可选,默认关):关键词 / 常见软广话术 / 惯犯作者三路初筛命中后才送判。可选 DeepSeek、本地 OpenAI 兼容模型、或 Chrome 内置模型(Gemini Nano,免费,推理不出设备)。高置信自动隐藏,低置信只标橙框,由你点 [藏了] / [正常] 决定,标注反馈进缓存让判定越来越准
- 社区共享语料:一键启用众人维护的导流关键词库,从本仓库拉取、每日自动更新;命中词且未启用 AI 时,内容折叠为可展开提示条,误伤可控
- 个人初筛关键词:在 popup 内管理,与社区词库互不覆盖
- 白名单:误判一键解除
- 布局修复:右侧栏藏掉后文章列表自动居中占满,不留空
- 深色模式适配:注入按钮随知乎深色主题切换

**使用说明**

打开 popup 勾选要屏蔽的分类。要用 AI 识别:填入 [[DeepSeek](https://platform.deepseek.com/)]] 的 API key 并打开"启用 AI 自动识别"。设定、黑名单、样本、关键词与白名单存在 `chrome.storage.sync`,随你本人的 Chrome 账号跨设备同步;API key 与 AI 判定缓存仅存本机。

**隐私**

- 无账户、无遥测、无广告、完全开源
- 回答正文仅在命中初筛时发送到你自己的 DeepSeek key,只用于判定软广
- 数据不出浏览器与 DeepSeek 之外,不收集、不转卖、不做分析

**反馈**

问题与建议请发 [[GitHub Issues](https://github.com/yhkl-dev/zhihu-blocker/issues)]]。

### English

Hide ads and irrelevant modules on Zhihu, and get your feed back.

**Features**

- Rule-based blocking: promoted cards, trending searches, the right sidebar, and more, each with an independent toggle that takes effect immediately
- Author blocklist: one-click "block" on any answer card hides every answer from that author and identical content from others
- AI soft-ad detection (optional, off by default): three-way local pre-filter, then judgment via your own DeepSeek key, a local OpenAI-compatible model, or Chrome's built-in model (Gemini Nano — free, on-device). High-confidence matches are hidden, low-confidence ones get an orange outline with [Hide] / [Not an ad] buttons so you stay in control
- Community-shared keyword list: crowd-maintained diversion keywords pulled from the repo and refreshed daily; matched content folds into an expandable stub when AI is off
- Personal screening keywords: managed in the popup, never overwritten by the community list
- Whitelist: one click to undo any false positive
- Layout fix: with the sidebar hidden, the main feed re-centers with no empty gap
- Dark mode: injected buttons adapt to Zhihu's dark theme

**Setup**

Tick the categories you want hidden in the popup. For AI detection, paste a [DeepSeek](https://platform.deepseek.com/) API key and enable "AI 自动识别". Settings, blocklist, samples, keywords, and whitelist are stored in `chrome.storage.sync` and follow your own Chrome account across devices; your API key and AI judgment cache stay on the device only.

**Privacy**

No accounts, no telemetry, no ads, fully open source. Answer text is sent only to your own DeepSeek key, solely for soft-ad classification. No data collection, no selling, no analytics.

**Feedback**

Please file an issue on [GitHub](https://github.com/yhkl-dev/zhihu-blocker/issues).

## 权限用途说明(商店逐条字段)

| 权限 | 用途 |
|------|------|
| `storage` | 保存你的配置、黑名单、AI 判定缓存、few-shot 样本和 API key。配置与用户数据走 `chrome.storage.sync` 随 Chrome 账号跨设备同步;API key 与判定缓存仅存 `local`,不跨设备同步 |
| `https://*.zhihu.com/*` 与 `https://zhihu.com/*`(host) | 这是插件的唯一工作对象:在知乎页面隐藏用户选定的内容模块、注入"屏蔽/标注"按钮、应用黑名单与 AI 判定结果 |
| `https://api.deepseek.com/*`(host) | 仅在用户开启 AI 识别且本地初筛命中时,由后台把回答正文发送到用户自己填写的 DeepSeek API key 做软广判定 |
| `https://raw.githubusercontent.com/*`(host) | 仅在用户开启「社区共享语料」后,每日拉取本仓库的公共屏蔽词表 JSON;纯只读词表,不发送任何用户数据 |
| `alarms` | 每日定时拉取社区共享词库并本地缓存;不联网时不产生任何调用 |
| `aiLanguageModel` | 用户选用 Chrome 内置模型(Gemini Nano)做软广判定时启用;模型完全本地推理,不产生网络请求;不选该模式时此权限不生效 |

商店"权限使用范围"字段直接填:storage — 保存用户配置与本地数据;host 权限 — 在知乎页面隐藏用户选定内容,并按用户操作调用 DeepSeek API。

## 数据使用声明(Data usage disclosure)

- **单一用途**:屏蔽知乎广告与推广内容,本地数据全部服务于该功能
- "远程代码执行":无
- "已获认证"?无需
- 填写商家隐私政策链接(GitHub Pages 或 gist 均可),内容直接贴 `docs/privacy.md`

## 截图(需自拍,商店 1280x800 或 640x400)

现成产物见 `assets/store/`:

- `screenshots/`(演示页版,1280x800 五张 + popup 640x400)与 `promo/`(商店推广图 440x280 / 920x680 / 1400x560),`pnpm build && node scripts/store/capture.mjs` 重现
- `live/`(真实知乎登录态截图,`scripts/store/capture-live.mjs` 连本机 Chrome 截取)

拍摄注意:截图不得含真实用户昵称/头像(隐私合规),建议用未登录状态或打码。

## CI 自动发布

三个 workflow(`.github/workflows/`):

| 文件 | 触发 | 行为 |
|------|------|------|
| `ci.yml` | PR + push main | test / typecheck / build |
| `version.yml` | push main(合并后) | tag 已存在且含 feat/fix 提交 → 升版本(feat=minor,fix=patch,feat!/BREAKING=major)并打 tag;tag 不存在 → 按当前版本打基线 tag;纯 chore/ci/docs 不升版本不空转 |
| `release.yml` | Version 完成后(workflow_run)+ 手动 push `v*` tag 兜底 | 幂等(同版本已发则跳过)→ 校验 tag 与 package.json 版本一致(不一致直接 fail,防商店拒绝)→ test/typecheck → 打 zip → GitHub Release;配了 `SUBMIT_KEYS` 则自动提交 Chrome Web Store |

启用商店自动提交:仓库 Settings → Secrets → Actions 加一个 `SUBMIT_KEYS`,值为 JSON(PlasmoHQ/bpp 格式):

```json
{
  "chrome": {
    "clientId": "<Google Cloud OAuth client id>",
    "clientSecret": "<client secret>",
    "refreshToken": "<refresh token>",
    "extId": "<商店扩展 ID>"
  }
}
```

凭证获取见 [Google 文档](https://developer.chrome.com/docs/webstore/using-api)(Chrome Web Store API OAuth)。未配置时 submit job 自动跳过。

注意:Chrome 商店要求每次提交版本号严格递增,且必须大于商店当前版本。`release.yml` 的校验步骤保证 tag 与 manifest 版本一致;如果手动在后台改过版本造成 tag 落后,提交流程会报错,需要手动打更高的版本。

## 上架前自检

- [ ] `pnpm test` + `pnpm typecheck` + `pnpm build` 全绿
- [ ] `pnpm package` 产物 zip 大小 < 20MB(商店上限)
- [ ] ~~push + 换链接~~ 完成:https://github.com/yhkl-dev/zhihu-blocker,隐私政策链接 https://github.com/yhkl-dev/zhihu-blocker/blob/main/docs/privacy.md
- [ ] 真机过一遍 `docs/MANUAL-TEST.md`
- [ ] 截图不含个人隐私信息
- [ ] 发布后 Chrome 审核约 1-3 天,提审前版本号定稿 1.0.0(0.0.1 会被视为 pre-release 惯例,不强制)