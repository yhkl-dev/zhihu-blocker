export const HOME_HTML = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<style>
  body { margin: 0; }
  .Topstory-container {
    display: flex;
    width: 1032px;
    margin: 0 auto;
    padding: 0 16px;
    box-sizing: border-box;
  }
  .Topstory-mainColumn { flex: 0 0 auto; width: 694px; margin-right: 10px; }
  .RightSideBar { flex: 0 1 auto; width: 296px; max-width: 296px; }
</style>
</head>
<body>
  <header class="AppHeader">
    <a href="https://www.zhihu.com/creator">创作中心</a>
  </header>
  <div class="Topstory-container">
    <div class="Topstory-mainColumn">
      <div class="Pc-Business-Card-PcTopFeedBanner">顶部广告横幅</div>
      <div class="Card TopstoryItem TopstoryItem--advertCard">
        <div class="Pc-feedAd-container">信息流广告卡片</div>
      </div>
      <div class="Card TopstoryItem">
        <div class="Feed">
          <div class="ContentItem AnswerItem"
               data-zop='{"authorName":"测试作者"}'
               data-za-extra-module='{"card":{"content":{"author_member_hash_id":"hash-test-author"}}}'>
            <h2 class="ContentItem-title">测试问题</h2>
            <span class="RichText" itemprop="text">测试作者： 这是一段正常回答正文</span>
            <div class="ContentItem-actions"></div>
          </div>
        </div>
      </div>
    </div>
    <aside class="RightSideBar" data-tshape-right-sidebar data-za-detail-view-path-module="RightSideBar">
      <div class="Card CreatorEntrance">创作中心 Lv4</div>
      <div class="Card">盐言作者平台</div>
      <div class="Card">付费咨询/知乎知学堂</div>
      <div class="Card">推荐关注</div>
      <div class="HotSearchCard">大家都在搜</div>
    </aside>
  </div>
  <script>
    // 模拟知乎 TShape 响应式布局:仅 2K+ 宽屏才渲染左侧导航 aside
    const wideMedia = window.matchMedia("(min-width: 2000px)");
    function syncWideNav() {
      let nav = document.querySelector("aside.css-left-nav");
      if (wideMedia.matches && !nav) {
        nav = document.createElement("aside");
        nav.className = "css-left-nav";
        nav.innerHTML = '<a href="/">首页</a>';
        document.body.prepend(nav);
      } else if (!wideMedia.matches && nav) {
        nav.remove();
      }
    }
    wideMedia.addEventListener("change", syncWideNav);
    syncWideNav();
  </script>
</body>
</html>`

export const QUESTION_HTML = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<style>
  body { margin: 0; }
  .Question-layout {
    display: flex;
    width: 1032px;
    margin: 0 auto;
    padding: 0 16px;
    box-sizing: border-box;
  }
  .Question-mainColumn { width: 694px; }
  .Question-sideColumn { flex: 0 1 auto; width: 296px; max-width: 296px; }
</style>
</head>
<body>
  <header class="AppHeader">
    <a href="https://www.zhihu.com/creator">创作中心</a>
  </header>
  <div class="Question-layout">
    <div class="Question-main-wrapper">
      <div class="Question-mainColumn">
        <div class="ContentItem AnswerItem"
             data-zop='{"authorName":"问题页作者"}'
             data-za-extra-module='{"card":{"content":{"author_member_hash_id":"hash-question-author"}}}'>
          <span class="RichText" itemprop="text">问题页作者： 问题页正文</span>
          <div class="ContentItem-actions"></div>
        </div>
      </div>
    </div>
    <div class="Question-sideColumn" data-za-detail-view-path-module="RightSideBar">
      <div class="Card">相关问题</div>
      <div class="HotSearchCard">大家都在搜</div>
    </div>
  </div>
  <div class="CommentList">
    <div class="CommentItemV2" data-id="c1">
      <a href="https://www.zhihu.com/people/commenter1">评论者</a>
      <div class="CommentItemV2-content">
        <div class="CommentContent">加我微信领资料</div>
      </div>
    </div>
  </div>
</body>
</html>`

export const SEARCH_HTML = `<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8"></head>
<body>
  <div class="SearchPage">
    <div class="Search-main">
      <div class="Card TopstoryItem">搜索结果</div>
    </div>
    <aside class="SearchSideBar">
      <div class="HotSearchCard">大家都在搜</div>
    </aside>
  </div>
</body>
</html>`

export const PROFILE_HTML = `<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8"></head>
<body>
  <div class="Profile">
    <div class="Profile-main">
      <div class="Card">用户回答</div>
    </div>
    <div class="Profile-sideColumn">
      <div class="Card">推荐关注</div>
      <div class="HotSearchCard">大家都在搜</div>
    </div>
  </div>
</body>
</html>`
