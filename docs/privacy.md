# 隐私政策 / Privacy Policy

更新时间:2026-12-17

## 中文

"知乎屏蔽器"(Zhihu Blocker)是一款开源的浏览器扩展,唯一用途是屏蔽知乎的广告与推广内容。

**我们收集什么:不收集。** 本扩展无账户系统、无遥测、无分析 SDK、无广告,不向开发者或任何第三方上传任何数据。

**哪些数据留存在你的浏览器:**
- 你的配置(屏蔽开关、置信阈值)、作者黑名单、误判白名单、初筛关键词、标注样本、AI 判定缓存、DeepSeek API key
- 配置、黑名单、白名单、关键词、样本存于 `chrome.storage.sync`,会随你本人的 Chrome 账号同步(由浏览器上传到 Google 的 Chrome 同步服务,不经过开发者服务器,开发者无法读取;未登录 Chrome 或未开启同步时仅存于本机)
- API key 与 AI 判定缓存仅存于 `chrome.storage.local`,不上传、不跨设备同步

**哪些数据会离开你的浏览器:** 仅在你主动开启"AI 软广识别"并填入自己的 DeepSeek API key 后,命中本地初筛的回答正文、问题标题、作者名与本地初筛信号会被发送到 `api.deepseek.com`(你本人的账户)用于软广判定。若你开启"全量送判",当前页面的回答/评论正文会全部发送到该接口。这一发送不经过开发者服务器,也无法被开发者看到。关闭该功能后不发生任何网络请求(除打开知乎页面本身)。

**数据删除:** 卸载扩展,或在 popup 中清空黑名单、清空判定缓存、删除样本(以及清空 API key)即可删除本机数据。已同步到 Chrome 账号的副本由 Google 账号同步机制管理,可在 Chrome 同步设置中关闭扩展同步或清除同步数据。

**联系方式:** kaiyang939325@gmail.com

## English

"Zhihu Blocker" is an open-source browser extension whose sole purpose is hiding ads and promotional content on Zhihu.

**What we collect: nothing.** No accounts, no telemetry, no analytics SDK, no ads. No data is uploaded to the developer or any third party.

**Data stored in your browser:** your settings (block toggles, confidence threshold), author blocklist, whitelist, pre-filter keywords, labeled samples, AI judgment cache, and your DeepSeek API key. Settings, blocklist, whitelist, keywords, and samples live in `chrome.storage.sync` and sync through your own Chrome account (uploaded by the browser to Google's Chrome Sync service; never through the developer's servers and invisible to the developer; local-only if Chrome sync is off). Your API key and AI judgment cache live only in `chrome.storage.local` and are never uploaded or synced across devices.

**Data leaving your browser:** only if you opt in to "AI soft-ad detection" and provide your own DeepSeek API key, answer text that passes the local pre-filter (plus question title, author name and local pre-filter signals) is sent to `api.deepseek.com` under *your* account for classification. If you enable "scan all", all answer/comment text on the current page is sent to the same endpoint. This traffic never passes through the developer's servers and is invisible to the developer. With the feature off, the extension makes no network requests at all.

**Deletion:** uninstalling the extension, or using the clear/delete controls in the popup (clear blocklist, clear judgment cache, delete samples, clear API key), removes locally stored data. Copies already synced to your Chrome account are managed by Chrome Sync; disable extension sync or clear synced data in Chrome's sync settings to remove them.

**Contact:** kaiyang939325@gmail.com