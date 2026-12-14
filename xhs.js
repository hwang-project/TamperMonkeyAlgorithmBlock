// ==UserScript==
// @name         小红书主页去信息流
// @namespace    local.xhs.hide-feed
// @version      1.2.0
// @description  隐藏小红书首页（/explore）的推荐信息流（只藏卡片，保留搜索栏），屏蔽左侧栏的「RED」「直播」入口，并去掉搜索下拉里的「猜你想搜」；笔记详情页、搜索结果页不受影响。
// @author       local
// @match        https://www.xiaohongshu.com/*
// @run-at       document-start
// @grant        none
// @noframes
// ==/UserScript==
/*
 * 原理：
 * 1. 以 <html> 上的类名 xhs-hide-feed 作为总开关，CSS 只在该类名下隐藏信息流。
 *    搜索页和笔记页与首页共用 .feeds-container 结构，所以必须按路由区分，不能全局隐藏。
 * 2. 小红书是 SPA，站内跳转不刷新页面，因此劫持 history.pushState / replaceState 并监听
 *    popstate，每次路由变化都重新判断"当前是不是首页"。
 * 3. document-start 注入样式，首屏渲染之前就生效，避免信息流先闪一下。
 * 4. 只隐藏信息流卡片，不隐藏 .feeds-container / #mfContainer 容器本身：
 *    新版首页的搜索框（.search-area）就嵌在容器内部，整块容器 display:none 会把搜索栏一起干掉。
 * 5. 左侧栏的「RED」「直播」用链接地址（/red_video、/live）识别后隐藏；这是常驻规则，与路由无关。
 * 6. 搜索下拉里的「猜你想搜」是独立的 .suggestion-section 区块（标题 + 双列推荐词），
 *    与「搜索历史」.history-section、「输入联想」.sug-list 平级，只藏这一块，历史记录保留。
 */
(function () {
  'use strict';
  /* ======================= 配置 ======================= */
  const CONFIG = {
    // 信息流隐藏后，是否在页面中间显示一行浅色提示
    showHint: true,
    hintText: '推荐信息流已隐藏 · 用搜索框找你要的内容',
  };
  // 挂在 <html> 上的开关类名，所有隐藏规则都以它为前提
  const FLAG = 'xhs-hide-feed';
  // 侧栏净化开关：常驻，和是否首页无关
  const SIDEBAR_FLAG = 'xhs-clean-sidebar';
  // 搜索下拉净化开关：常驻，和是否首页无关
  const GUESS_FLAG = 'xhs-no-guess';
  /* ======================= 路由判断 ======================= */
  // 首页 = /、/explore、/explore/
  // 注意：/explore/xxxxxxxx 是笔记详情页，必须排除，不能用 startsWith
  function isHome() {
    const path = location.pathname.replace(/\/+$/, '');
    return path === '' || path === '/explore';
  }
  /* ======================= 样式 ======================= */
  const CSS = `
    /* ---- 首页：只藏信息流卡片，保留容器和搜索栏 ---- */
    /* 新版首页的搜索框 .search-area 嵌在 .feeds-container / #mfContainer 内部，
       所以绝不能对容器整体 display:none，否则搜索栏会一起消失。
       卡片用 opacity:0 而不是 display:none：保留布局高度，
       否则容器塌成 0 高度会让站内的"触底加载"反复触发、不停请求下一页。 */
    html.${FLAG} .feeds-page .note-item,
    html.${FLAG} #exploreFeeds > .note-item,
    html.${FLAG} #mfContainer .note-item {
      opacity: 0 !important;
      pointer-events: none !important;
    }
    /* 骨架屏、占位层、首页频道行（穿搭 / 美食……） */
    html.${FLAG} #ssr-skeleton,
    html.${FLAG} .ssr-skeleton,
    html.${FLAG} .feeds-page .channel-container,
    html.${FLAG} #channel-container {
      display: none !important;
    }
    /* ---- 左侧栏：屏蔽「RED」与「直播」 ---- */
    /* 侧栏有登录/未登录两套 DOM：未登录是裸 <li>，登录后外层还包一层 .popover-container，
       两处都藏；用链接地址识别，图标 id 作兜底。 */
    html.${SIDEBAR_FLAG} .side-bar :is(li, .bottom-channel):has(a[href^="/live"]),
    html.${SIDEBAR_FLAG} .side-bar :is(li, .bottom-channel):has(a[href^="/red_video"]),
    html.${SIDEBAR_FLAG} .side-bar .popover-container:has(a[href^="/live"]),
    html.${SIDEBAR_FLAG} .side-bar .popover-container:has(a[href^="/red_video"]),
    html.${SIDEBAR_FLAG} .side-bar :is(li, .bottom-channel):has(use[href$="#live"]),
    html.${SIDEBAR_FLAG} .side-bar :is(li, .bottom-channel):has(use[href$="#red"]) {
      display: none !important;
    }
    /* ---- 搜索下拉：去掉「猜你想搜」推荐块 ---- */
    /* 下拉里的「猜你想搜」是独立的 .suggestion-section：
       .suggestion-header > .suggestion-title（标题）+ .suggestion-list（双列推荐词）。
       它和「搜索历史」.history-section、「输入联想」.sug-list 是并列区块，只藏这一块，历史记录保留。
       搜索历史为空时下拉里往往只剩猜你想搜，藏掉后会留下一个空白浮层，所以此时把整个面板收起。 */
    html.${GUESS_FLAG} .suggestion-section {
      display: none !important;
    }
    html.${GUESS_FLAG} .ai-dropdown-panel:has(.suggestion-section):not(:has(.history-section, .history-item, .ai-sug-container, .sug-list, .sug-item, .xhs-ai-chat-recommend, .xhs-skill-capsule, .xhs-skill-capsule-row)) {
      display: none !important;
    }
    .xhs-hide-feed-hint {
      display: none;
      position: fixed;
      top: 60%;
      left: 50%;
      transform: translate(-50%, -50%);
      z-index: 10;
      pointer-events: none;
      user-select: none;
      white-space: nowrap;
      text-align: center;
      font: 14px/1.6 -apple-system, BlinkMacSystemFont, "PingFang SC",
        "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
      color: #b3b3b3;
      letter-spacing: 0.02em;
    }
    html.${FLAG} .xhs-hide-feed-hint {
      display: block;
    }
  `;
  let styleInjected = false;
  function injectStyle() {
    if (styleInjected || !document.documentElement) return;
    const style = document.createElement('style');
    style.id = 'xhs-hide-feed-style';
    style.textContent = CSS;
    (document.head || document.documentElement).appendChild(style);
    styleInjected = true;
  }
  /* ======================= 状态同步 ======================= */
  let blocked = null; // null = 还没算过，true/false = 当前是否处于屏蔽态
  let hintEl = null;
  function ensureHint() {
    if (!CONFIG.showHint || hintEl || !document.body) return;
    hintEl = document.createElement('div');
    hintEl.className = 'xhs-hide-feed-hint';
    hintEl.textContent = CONFIG.hintText;
    document.body.appendChild(hintEl);
  }
  function sync() {
    if (!document.documentElement) return;
    const next = isHome();
    if (next === blocked) {
      if (next) ensureHint();
      return;
    }
    blocked = next;
    document.documentElement.classList.toggle(FLAG, next);
    if (next) ensureHint();
  }
  /* ======================= SPA 路由监听 ======================= */
  ['pushState', 'replaceState'].forEach(function (method) {
    const original = history[method];
    if (typeof original !== 'function') return;
    history[method] = function () {
      const result = original.apply(this, arguments);
      sync(); // URL 已变，立刻校正，避免信息流闪现
      return result;
    };
  });
  window.addEventListener('popstate', sync, true);
  window.addEventListener('hashchange', sync, true);
  // 兜底：万一站内跳转没走 History API（例如整页跳转前先改 hash），1 秒内也能纠正
  setInterval(sync, 1000);
  /* ======================= 启动 ======================= */
  function boot() {
    // 侧栏净化、搜索下拉净化都是常驻规则，与路由无关
    if (document.documentElement) {
      document.documentElement.classList.add(SIDEBAR_FLAG, GUESS_FLAG);
    }
    injectStyle();
    sync();
  }
  if (document.documentElement) {
    boot();
  } else {
    // 极少数情况下 document-start 时 <html> 还没建好，等它出现
    const observer = new MutationObserver(function () {
      if (!document.documentElement) return;
      observer.disconnect();
      boot();
    });
    observer.observe(document, { childList: true, subtree: true });
  }
  // body 就绪后补挂提示文字（首页直接被打开时，前面 sync 时 body 还不存在）
  document.addEventListener('DOMContentLoaded', sync, { once: true });
  window.addEventListener('load', sync, { once: true });
})();
