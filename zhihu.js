// ==UserScript==
// @name         知乎 · 首页去推送 + 全站去右侧栏
// @namespace    local.zhihu.clean-home
// @version      3.0.1
// @description  首页隐藏推送帖子和加载骨架；全站移除左侧导航、右侧栏、顶栏“关注/推荐/热榜”、搜索框轮播占位文字和“搜索发现”热搜。保留搜索功能，不改主内容列宽度。
// @author       local
// @license      MIT
// @match        *://*.zhihu.com/*
// @match        *://zhihu.com/*
// @run-at       document-start
// @grant        none
// @noframes
// ==/UserScript==
(function () {
  'use strict';
  /* ======================= 配置 ======================= */
  const CONFIG = {
    // 首页 pathname。'' 和 '/' 都代表根路径。
    // 如果希望「关注」页也清理推荐卡片，可加入 '/follow'。
    homePaths: [''],
  };
  const HOME_HOSTS = ['www.zhihu.com', 'zhihu.com'];
  const HOME_FLAG = 'zhihu-home-feed-clean';
  const STYLE_ID = 'zhihu-home-feed-clean-style';
  const TAB_HIDDEN_ATTR = 'data-zhihu-header-tab-hidden';
  const LEFT_NAV_HIDDEN_ATTR = 'data-zhihu-left-nav-hidden';
  const LEFT_NAV_ROOT_ATTR = 'data-zhihu-left-nav-removed';
  const SEARCH_DISCOVERY_HIDDEN_ATTR = 'data-zhihu-search-discovery-hidden';
  // 头部搜索框输入框。知乎旧版结构是 .SearchBar-input > input，单独写后代选择器兼容新版。
  const SEARCH_INPUT_SELECTOR = '.SearchBar-input > input, .SearchBar-input input.Input';
  /* ======================= 全站：左右侧栏 ======================= */
  const RIGHT_SIDEBAR_SELECTORS = [
    // 知乎自己的埋点：问题页右侧栏中实测为 RightSideBar，SearchRightSideBar 等变体也能匹配
    '[data-za-detail-view-path-module*="rightsidebar" i]',
    '[data-za-detail-view-path-module*="right_sidebar" i]',
    '[data-za-detail-view-path-module*="right-sidebar" i]',
    // 历史语义类名
    '.GlobalSideBar',
    '.RightSideBar',
    '.RightSidebar',
    '.right-sidebar',
    '.TopstorySideBar',
    '.Topstory-sideColumn',
    '.Question-sideColumn',
    '.Question-sideColumn--sticky',
    '.SearchMain-sidebar',
    '.SearchSideBar',
    '.Search-sideColumn',
    '.ContentLayout-sideColumn',
    '.Profile-sideColumn',
    '.CollectionsDetailPage-sideColumn',
    '.CollectionDetailPageSideBar',
    '.Post-Side',
    '.Post-SideColumn',
    '.Post-SideBar',
    '.Post-Sub',
    '.Post-Row-Content-right',
    '.Question-sideColumnAdContainer',
    '.Card.AnswerAuthor',
    '.Card.AuthorCard',
    '.HotSearchCard',
    '.ZVideo-sideColumn',
    '.ClubSideBar',
    '.TopicSideBar',
    '.Topic-sideColumn',
    // 2026-11 新版知乎实际使用的侧栏哈希类（参考当前仍在维护的「知乎美化」脚本）
    '.css-bkewaf',
    '.css-1m4ta6s',
    '.css-1ni4jcm',
    '.css-ill7fe',
    '.css-1qyytj7',
    // 右侧栏折叠把手
    'a[aria-label="边栏锚点"]',
  ];
  // 2026-11 新版 T 形布局：左侧导航实际是 aside > div > nav，组件类名全是哈希。
  const LEFT_NAV_STRUCTURE_SELECTOR = 'aside:has(nav):not([data-za-detail-view-path-module])';
  // 旧版固定类名保留作兼容。
  const LEFT_NAV_SELECTORS = [
    '.GlobalLeftSideBar',
    '[data-za-detail-view-path-module="LeftSideBar"]',
    'aside[class*="LeftSideBar"]',
    '[class*="GlobalLeftSideBar"]',
  ];
  /* ======================= 全站：顶栏标签 ======================= */
  // 先按稳定的旧版结构隐藏；如果知乎换了类名，再用下方按文字识别的兜底逻辑。
  const TOP_TAB_SELECTORS = [
    'ul.AppHeader-Tabs > .Tabs-item',
    '.AppHeader-Tabs > .Tabs-item',
    '.AppHeader-Tab',
    'a.Tabs-link.AppHeader-TabsLink',
  ];
  /* ======================= 全站：搜索框 ======================= */
  // 隐藏搜索框自带的轮播占位文字。
  const SEARCH_PLACEHOLDER_CSS = `
    .SearchBar-input > input::placeholder,
    .SearchBar-input input::placeholder {
      color: transparent !important;
      opacity: 0 !important;
    }
  `;
  // 参考《知乎增强》的“净化搜索热门”：隐藏“搜索发现”标题和热门搜索条目，保留搜索历史。
  const SEARCH_DISCOVERY_CSS = `
    .AutoComplete-group > .SearchBar-label:not(.SearchBar-label--history),
    .AutoComplete-group > [id^="AutoComplete2-topSearch-"],
    .AutoComplete-group > [id^="AutoComplete3-topSearch-"] {
      display: none !important;
    }
  `;
  /* ======================= 首页：信息流与加载骨架 ======================= */
  // 只隐藏帖子卡片本身，不隐藏 .Topstory-mainColumn / .Topstory-container / 顶栏 / 左侧导航
  const FEED_CARD_SELECTORS = [
    '.TopstoryItem',
    '.TopstoryItem--advertCard',
    '.TopstoryAd',
    '.FeedCard',
    '[data-za-detail-view-path-module="Ad"]',
    '[class*="Pc-feedAd"]',
  ];
  // 参考《知乎阅读增强助手》暗色主题中仍在使用的骨架类名。
  const LOADING_SELECTORS = [
    '.PlaceHolder',
    '.PlaceHolder-inner',
    '.PlaceHolder-bg',
    '.skeleton',
    '.skeleton__line',
    '[class*="PlaceHolder"]',
    '[class*="placeholder" i]',
    '[class*="skeleton" i]',
  ];
  function toAllSiteRule(selectors) {
    return selectors.join(',\n    ');
  }
  function toHomeRule(selectors, homeFlag) {
    return selectors.map(function (selector) {
      return `html.${homeFlag} ${selector}`;
    }).join(',\n    ');
  }
  const CSS = `
    /* 全站：右侧栏 */
    ${toAllSiteRule(RIGHT_SIDEBAR_SELECTORS)} {
      display: none !important;
    }
    /*
     * 折叠把手的外层盒子。单独成条并使用 :has，旧浏览器不支持时只会忽略这一条，
     * 不会连带让上面的侧栏规则失效。
     */
    div:has(> a[aria-label="边栏锚点"]) {
      display: none !important;
    }
    /* 全站：旧版左侧导航框 */
    ${toAllSiteRule(LEFT_NAV_SELECTORS)} {
      display: none !important;
    }
    /*
     * 全站：2026-11 新版左侧导航。单独成条，避免旧浏览器不支持 :has 时
     * 连带使旧版选择器失效；这类浏览器由下面的 JS 结构兜底。
     */
    ${LEFT_NAV_STRUCTURE_SELECTOR} {
      display: none !important;
    }
    /*
     * 去掉左侧导航后，取消为它预留的顶栏/布局宽度。
     * 支持 :has 时立即生效；不支持时由脚本给根节点打标后生效。
     */
    html:has(header.LeanAppHeaderBar) {
      --sidenav-width: 0px !important;
    }
    html[${LEFT_NAV_ROOT_ATTR}] {
      --sidenav-width: 0px !important;
    }
    /* 运行时按 DOM 结构兜底标记的左侧导航和“搜索发现”条目 */
    [${LEFT_NAV_HIDDEN_ATTR}],
    [${SEARCH_DISCOVERY_HIDDEN_ATTR}] {
      display: none !important;
    }
    /* 全站：顶栏的“关注 / 推荐 / 热榜” */
    ${toAllSiteRule(TOP_TAB_SELECTORS)},
    [${TAB_HIDDEN_ATTR}] {
      display: none !important;
    }
    /* 全站：搜索框轮播占位文字 */
    ${SEARCH_PLACEHOLDER_CSS}
    /* 全站：搜索发现 */
    ${SEARCH_DISCOVERY_CSS}
    /* 仅首页：信息流卡片 */
    ${toHomeRule(FEED_CARD_SELECTORS, HOME_FLAG)} {
      display: none !important;
    }
    /* 仅首页：加载卡片的骨架/占位动画 */
    ${toHomeRule(LOADING_SELECTORS, HOME_FLAG)} {
      display: none !important;
    }
  `;
  /* ======================= 顶栏标签：文字兜底 ======================= */
  const HEADER_TAB_LABELS = ['关注', '推荐', '热榜'];
  function cleanLabelText(text) {
    return String(text || '').replace(/\s+/g, '');
  }
  function setHiddenFlag(element, attribute, hidden) {
    if (hidden) {
      if (!element.hasAttribute(attribute)) {
        element.setAttribute(attribute, '');
      }
    } else if (element.hasAttribute(attribute)) {
      element.removeAttribute(attribute);
    }
  }
  function hideHeaderTabsByLabel() {
    const headers = document.querySelectorAll('header, .AppHeader');
    headers.forEach(function (header) {
      const candidates = header.querySelectorAll('a, button, [role="tab"]');
      candidates.forEach(function (element) {
        const label = cleanLabelText(element.textContent);
        if (HEADER_TAB_LABELS.indexOf(label) === -1) return;
        // 避免误伤搜索框下拉层里的同名文字
        if (element.closest('.SearchBar, .AutoComplete-group, [class*="Popover"]')) return;
        const item = element.closest('.Tabs-item, .AppHeader-Tab, li') || element;
        if (!item.hasAttribute(TAB_HIDDEN_ATTR)) {
          item.setAttribute(TAB_HIDDEN_ATTR, '');
        }
      });
    });
  }
  /* ======================= 左侧导航：结构兜底 ======================= */
  function hideLeftNavigationByStructure() {
    let hasLeftNav = false;
    document.querySelectorAll('aside').forEach(function (aside) {
      if (aside.hasAttribute('data-za-detail-view-path-module')) return;
      if (!aside.querySelector('nav')) return;
      hasLeftNav = true;
      setHiddenFlag(aside, LEFT_NAV_HIDDEN_ATTR, true);
    });
    if (document.documentElement) {
      setHiddenFlag(document.documentElement, LEFT_NAV_ROOT_ATTR, hasLeftNav);
    }
  }
  /* ======================= 搜索发现：按分区隐藏条目 ======================= */
  function hideSearchDiscoveryItems() {
    document.querySelectorAll('.AutoComplete-group').forEach(function (group) {
      let inDiscovery = false;
      Array.prototype.forEach.call(group.children, function (child) {
        if (child.classList && child.classList.contains('SearchBar-label')) {
          inDiscovery = cleanLabelText(child.textContent).indexOf('搜索发现') !== -1;
          setHiddenFlag(child, SEARCH_DISCOVERY_HIDDEN_ATTR, inDiscovery);
          return;
        }
        // “搜索发现”标题之后的兄弟节点都是热搜条目；遇到下一个分区标题
        // （例如搜索历史）就停止，避免误伤历史记录和正常联想结果。
        setHiddenFlag(child, SEARCH_DISCOVERY_HIDDEN_ATTR, inDiscovery);
      });
    });
  }
  /* ======================= 搜索框：清除占位文字 ======================= */
  const watchedSearchInputs = new WeakSet();
  function clearSearchPlaceholder(input) {
    if (input.placeholder !== '') {
      input.placeholder = '';
    }
  }
  function watchSearchInputs() {
    document.querySelectorAll(SEARCH_INPUT_SELECTOR).forEach(function (input) {
      clearSearchPlaceholder(input);
      if (watchedSearchInputs.has(input)) return;
      watchedSearchInputs.add(input);
      // 知乎会随时间和页面状态改写 placeholder；每次改写后重新清空。
      const observer = new MutationObserver(function () {
        clearSearchPlaceholder(input);
      });
      observer.observe(input, { attributes: true, attributeFilter: ['placeholder'] });
    });
  }
  /* ======================= 路由与生命周期 ======================= */
  function normalizePath(pathname) {
    const trimmed = String(pathname || '').trim().replace(/^\/+|\/+$/g, '');
    return `/${trimmed}`;
  }
  function isHomePage() {
    if (HOME_HOSTS.indexOf(window.location.hostname) === -1) return false;
    const path = normalizePath(window.location.pathname);
    return CONFIG.homePaths.some(function (homePath) {
      return normalizePath(homePath) === path;
    });
  }
  function injectStyle() {
    if (!document.documentElement || document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = CSS;
    (document.head || document.documentElement).appendChild(style);
  }
  function syncPage() {
    if (!document.documentElement) return;
    injectStyle();
    const home = isHomePage();
    if (document.documentElement.classList.contains(HOME_FLAG) !== home) {
      document.documentElement.classList.toggle(HOME_FLAG, home);
    }
    hideHeaderTabsByLabel();
    hideLeftNavigationByStructure();
    hideSearchDiscoveryItems();
    watchSearchInputs();
  }
  let historyPatched = false;
  function patchHistory() {
    if (historyPatched) return;
    const history = window.history;
    if (!history || typeof history.pushState !== 'function' || typeof history.replaceState !== 'function') {
      return;
    }
    const originalPushState = history.pushState;
    const originalReplaceState = history.replaceState;
    try {
      history.pushState = function () {
        const result = originalPushState.apply(this, arguments);
        syncPage();
        return result;
      };
    } catch (error) {
      // 某些页面可能不允许改写 History API；下面的定时同步仍会兜底
    }
    try {
      history.replaceState = function () {
        const result = originalReplaceState.apply(this, arguments);
        syncPage();
        return result;
      };
    } catch (error) {
      // 同上
    }
    historyPatched = true;
  }
  let domFixQueued = false;
  function queueDomFix() {
    if (domFixQueued) return;
    domFixQueued = true;
    const run = function () {
      domFixQueued = false;
      hideLeftNavigationByStructure();
      hideSearchDiscoveryItems();
    };
    if (typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(run);
    } else {
      window.setTimeout(run, 0);
    }
  }
  let booted = false;
  function boot() {
    if (booted || !document.documentElement) return;
    booted = true;
    patchHistory();
    syncPage();
    // 搜索框下拉层和左侧导航都是按需挂载/更新的，DOM 变化时在下一帧前补标记。
    const contentObserver = new MutationObserver(function () {
      queueDomFix();
    });
    contentObserver.observe(document.documentElement, { childList: true, subtree: true });
    document.addEventListener('focusin', queueDomFix);
    document.addEventListener('input', queueDomFix);
    window.addEventListener('popstate', syncPage);
    window.addEventListener('hashchange', syncPage);
    window.addEventListener('pageshow', syncPage);
    window.addEventListener('load', syncPage, { once: true });
    window.setInterval(syncPage, 1000);
  }
  if (document.documentElement) {
    boot();
  } else {
    // document-start 阶段 <html> 可能还没创建，等它一出现就启动
    const rootObserver = new MutationObserver(function () {
      if (!document.documentElement) return;
      rootObserver.disconnect();
      boot();
    });
    rootObserver.observe(document, { childList: true });
  }
})();
