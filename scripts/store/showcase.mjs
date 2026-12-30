// 商店截图用高保真知乎风格展示页。
// 与 e2e/fixtures.ts 同类:被捕获脚本 route 拦截后喂给浏览器,
// 扩展真实跑在页面上。内容全部虚构,不含真实用户信息。

const BASE_CSS = `
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, "PingFang SC",
      "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
    background: #f6f6f6;
    color: #1a1a1a;
    font-size: 15px;
    line-height: 1.6;
    -webkit-font-smoothing: antialiased;
  }
  .zhui-avatar {
    display: inline-block; width: 28px; height: 28px; border-radius: 4px;
    background: linear-gradient(135deg, #7cb8ff, #4a90e2);
    color: #fff; font-size: 13px; font-weight: 600;
    text-align: center; line-height: 28px; flex: 0 0 auto;
  }
  .zhui-name { font-size: 13px; font-weight: 600; color: #175199; }
  .zhui-meta { font-size: 13px; color: #8590a6; }
  .zhui-card {
    background: #fff; border-radius: 4px; padding: 16px 20px;
    margin-bottom: 10px; box-shadow: 0 1px 3px rgba(18,18,18,0.06);
  }
  .zhui-row { display: flex; align-items: flex-start; gap: 10px; }
  .zhui-sidebar-card {
    background: #fff; border-radius: 4px; padding: 16px;
    margin-bottom: 10px; box-shadow: 0 1px 3px rgba(18,18,18,0.06);
  }
  .zhui-sidebar-card h3 { font-size: 15px; margin-bottom: 10px; }
  .zhui-sidebar-card p { font-size: 13px; color: #8590a6; margin-bottom: 8px; }
`

function header() {
  return `
  <header style="background:#fff;border-bottom:1px solid #ebebeb;padding:10px 24px;
    display:flex;align-items:center;gap:24px;">
    <span style="font-size:18px;font-weight:700;color:#1772f6;">知乎</span>
    <div style="flex:1;max-width:420px;background:#f6f6f6;border:1px solid #ebebeb;
      border-radius:20px;padding:6px 16px;color:#8590a6;font-size:13px;">
      搜索你想了解的
    </div>
    <span class="zhui-meta">首页</span><span class="zhui-meta">发现</span>
    <span class="zhui-meta" style="margin-left:auto;">写回答</span>
    <div class="zhui-avatar" style="width:32px;height:32px;line-height:32px;">我</div>
  </header>`
}

function sidebar() {
  return `
  <aside class="RightSideBar" style="flex:0 1 296px;max-width:296px;"
    data-tshape-right-sidebar data-za-detail-view-path-module="RightSideBar">
    <div class="zhui-sidebar-card Card" style="border:1px solid #d5e6ff;
      background:linear-gradient(180deg,#eef5ff,#fff);">
      <p style="color:#175199;font-weight:600;">创作中心</p>
      <p>已为你准备好创作灵感,点击开始创作</p>
    </div>
    <div class="zhui-sidebar-card Card CreatorEntrance">盐言作者平台 · 精选文章</div>
    <div class="zhui-sidebar-card Card">付费咨询 · 知乎知学堂</div>
    <div class="zhui-sidebar-card Card"><h3>推荐关注</h3>
      <div class="zhui-row"><span class="zhui-avatar">号</span>
        <div><div class="zhui-name">好奇号探测</div>
        <div class="zhui-meta">关注 · 科普</div></div></div>
    </div>
    <div class="zhui-sidebar-card HotSearchCard"><h3>今日热议</h3>
      <p>1. 如何看待近期发布的新一代处理器</p>
      <p>2. 有哪些适合新手的外语学习方法</p>
      <p>3. 咖啡机入门选购要点</p>
    </div>
  </aside>`
}

const normalAnswer = (n, author, title, text) => `
  <div class="zhui-card Card TopstoryItem">
    <div class="ContentItem AnswerItem"
      data-zop='{"authorName":"${author}"}'
      data-za-extra-module='{"card":{"content":{"author_member_hash_id":"showcase-${n}"}}}'>
      <h2 class="ContentItem-title" style="font-size:17px;font-weight:700;
        margin-bottom:8px;">${title}</h2>
      <div class="zhui-row">
        <span class="zhui-avatar">${author[0]}</span>
        <div>
          <div class="zhui-name">${author}</div>
          <div class="zhui-meta">${((n * 37) % 9) + 1}.2k 赞同 · ${((n * 13) % 40) + 8} 条评论</div>
        </div>
      </div>
      <div class="RichText" itemprop="text" style="margin:12px 0;color:#1a1a1a;">
        ${text}
      </div>
      <div class="ContentItem-actions" style="display:flex;gap:24px;
        color:#8590a6;font-size:13px;">
        <span>赞同 ${((n * 37) % 9) + 1}.2k</span><span>喜欢</span><span>收藏</span>
      </div>
    </div>
  </div>`

const adCard = `
  <div class="zhui-card Card TopstoryItem TopstoryItem--advertCard"
    style="border:1px solid #ffe1b3;">
    <div class="Pc-feedAd-container">
      <div style="display:flex;gap:16px;align-items:center;">
        <div style="width:96px;height:96px;border-radius:8px;flex:0 0 auto;
          background:linear-gradient(135deg,#ffd59e,#ff8f5e);"></div>
        <div>
          <div style="font-size:16px;font-weight:700;">立即领取新人专享优惠券</div>
          <div class="zhui-meta">满 199 减 50 · 限时活动</div>
        </div>
        <span style="margin-left:auto;font-size:12px;color:#8590a6;border:1px solid
          #ebebeb;padding:2px 8px;border-radius:4px;">广告</span>
      </div>
    </div>
  </div>`

const topBanner = `
  <div class="Pc-Business-Card-PcTopFeedBanner" style="background:#fff;
    border:1px solid #ffe1b3;border-radius:4px;padding:12px 20px;margin-bottom:10px;">
    <span class="zhui-meta">👑 会员限时 5 折,开通立享特权</span>
  </div>`

export const HOME_HTML = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><style>${BASE_CSS}</style></head>
<body>
${header()}
<div class="Topstory-container" style="display:flex;width:1032px;margin:0 auto;
  padding:16px;gap:10px;">
  <div class="Topstory-mainColumn" style="flex:0 0 auto;width:694px;">
    ${topBanner}
    ${adCard}
    ${normalAnswer(
      1,
      "林间小径",
      "有哪些让人相见恨晚的笔记方法?",
      "之前尝试过不少笔记软件,最后发现卡片盒笔记法最适合我。每一条笔记只写一个观点," +
        "再通过双向链接把它们串起来。坚持半年后,写文章时基本不用再回头翻资料。"
    )}
    ${normalAnswer(
      2,
      "北城的猫",
      "一个人旅行需要注意什么?",
      "安全第一,行程别排太满。我习惯提前把酒店、车站的路线截图存好,手机没信号也不慌。" +
        "另外留半天机动时间,走到哪算哪,反而常有意外的惊喜。"
    )}
    ${normalAnswer(
      3,
      "阿哲说数码",
      "入门机械键盘怎么选?",
      "先定预算和配列,再挑轴体,最后看键帽材质。300 元以内建议选热插拔的," +
        "轴体不满意随时换,不用整把再买一把。"
    )}
  </div>
  ${sidebar()}
</div>
</body></html>`

export const QUESTION_HTML = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><style>${BASE_CSS}</style></head>
<body>
${header()}
<div class="Question-layout" style="display:flex;width:1032px;margin:0 auto;
  padding:16px;gap:10px;">
  <div class="Question-mainColumn" style="flex:0 0 auto;width:694px;">
    <div class="zhui-card">
      <h1 style="font-size:21px;font-weight:700;">如何评价新一代降噪耳机的实际体验?</h1>
      <div class="zhui-meta" style="margin-top:8px;">1,204 关注 · 86 条回答</div>
    </div>
    ${normalAnswer(
      5,
      "耳机测评员小李",
      "如何评价新一代降噪耳机的实际体验?",
      "拿到手用了两周,说说真实感受。地铁通勤场景下,低频噪音基本消失,人声还能听到一点。" +
        "佩戴舒适度比上一代有明显进步,但耳压感依然存在,建议线下试戴后再决定。"
    )}
  </div>
  ${sidebar()}
</div>
</body></html>`

export const COMMENT_HTML = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><style>${BASE_CSS}</style></head>
<body>
${header()}
<div class="Question-layout" style="display:flex;width:1032px;margin:0 auto;
  padding:16px;gap:10px;">
  <div class="Question-mainColumn" style="flex:0 0 auto;width:694px;">
    <div class="zhui-card">
      <h1 style="font-size:21px;font-weight:700;">大家都在互相安利哪些宝藏翻新机店铺?</h1>
      <div class="zhui-meta" style="margin-top:8px;">882 关注 · 137 条回答</div>
    </div>
    <div class="zhui-card">
      <div class="CommentList">
        <div class="CommentItemV2" data-id="showcase-comment"
          style="border-bottom:1px solid #f6f6f6;padding-bottom:12px;">
          <a href="https://www.zhihu.com/people/laochen" style="display:flex;
            gap:10px;align-items:center;text-decoration:none;">
            <span class="zhui-avatar">老</span>
            <span><span class="zhui-name">老陈数码</span></span>
          </a>
          <div class="CommentItemV2-content" style="margin-top:6px;">
            <div class="CommentContent">可以看看我主页,我这用了三个月的机器出,比市面便宜一半,评论区扣 1 我带你看成色。</div>
          </div>
        </div>
      </div>
    </div>
  </div>
  ${sidebar()}
</div>
</body></html>`

export const SEARCH_HTML = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><style>${BASE_CSS}</style></head>
<body>
${header()}
<div class="SearchPage" style="display:flex;width:1032px;margin:0 auto;padding:16px;
  gap:10px;">
  <div class="Search-main" style="flex:0 0 auto;width:694px;">
    <div class="zhui-card"><div class="zhui-name" style="font-size:16px;">
      搜索结果 · 共 1,204 条</div></div>
    ${normalAnswer(
      7,
      "河里的小鱼",
      "怎么看待今年秋季新品发布会?",
      "整体节奏比往年更快,亮点集中在续航与影像,细节体验仍需实测验证。"
    )}
    ${normalAnswer(
      8,
      "数据与人生",
      "新品首发值得抢吗?",
      "按过往经验,首发到手价通常高于两个月后的活动价,不急着用可以再等等。"
    )}
  </div>
  <aside class="SearchSideBar" style="flex:0 1 296px;max-width:296px;">
    ${sidebar()}
  </aside>
</div>
</body></html>`
