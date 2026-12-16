// ==UserScript==
// @name         B站 · 首页跳搜索 + 顶栏净化
// @namespace    https://local.bilibili.no-algorithm-push
// @version      1.6.0
// @description  在 B 站全站（所有 bilibili.com 子域名）生效；打开首页时直接跳转到搜索页；顶栏左侧只保留首页入口，右侧隐藏「大会员」「动态」「历史」；搜索栏下拉整体隐藏，默认热搜占位词移除，空关键词不再触发搜索。
// @author       local
// @license      MIT
// @match        *://*.bilibili.com/*
// @match        *://bilibili.com/*
// @run-at       document-start
// @grant        none
// @noframes
// ==/UserScript==
(function () {
  'use strict';
  /* ======================= 配置 ======================= */
  const SEARCH_URL = 'https://search.bilibili.com/';
  const HOME_HOSTS = new Set(['www.bilibili.com', 'bilibili.com']);
  const STYLE_ID = 'bili-no-algorithm-push-style';
  const HIDDEN_ATTR = 'data-bili-no-algo-hidden';
  // B 站搜索框：顶栏为 .nav-search-input，搜索页为 .search-input-el，直播间曾用 .nav-search-content
  const SEARCH_INPUT_SELECTOR = [
    'input.nav-search-input',
    'input.nav-search-content',
    'input.search-input-el',
    '#nav-searchform input[type="text"]',
    '.center-search__bar input[type="text"]',
    '.center-search-container input[type="text"]'
  ].join(', ');
  const SEARCH_BUTTON_SELECTOR = '.nav-search-btn, .search-button, #nav-searchform button';
  // 顶栏左侧保留的入口；除此之外全部隐藏
  const LEFT_KEEP_LABELS = ['首页'];
  // 顶栏右侧要去掉的入口
  const RIGHT_REMOVE_LABELS = ['大会员', '动态', '历史'];
  const RIGHT_REMOVE_CLASSES = ['vip-entry', 'dynamic-entry', 'history-entry'];
  /*
   * 2025/2026 新版顶栏：
   *   .left-entry > .left-entry-main > .left-entry__item > .left-entry__item-trigger > .trigger-text
   *   .right-entry > .right-entry__main > .right-entry__item > .right-entry__item-trigger > .trigger-text
   * 旧版顶栏的入口是 .left-entry / .right-entry 的直接子元素，所以下面两套结构都兼容。
   * 注意不要给 .left-entry / .right-entry 限定祖先：新版外层不一定还有 .bili-header。
   */
  const LEFT_CONTAINERS = '.left-entry';
  const RIGHT_CONTAINERS = '.right-entry';
  /* ======================= 样式 ======================= */
  /*
   * CSS 负责首屏前就隐藏，避免先闪出来再没；
   * JS 还会在下面按按钮文字再补一遍，防止 DOM 结构或链接地址变化。
   */
  const CSS = `
    /* JS 标记的入口：连图标、角标、悬浮层一起隐藏 */
    html body [${HIDDEN_ATTR}] {
      display: none !important;
    }
    /* ===== 搜索栏下拉：BILIBILI热搜、搜索历史、输入建议全部隐藏 ===== */
    .search-panel,
    .search-pannel {
      display: none !important;
    }
    /* ===== 搜索框默认热搜占位词：JS 移除 attribute 前先用 CSS 挡住 ===== */
    input.nav-search-input::placeholder,
    input.nav-search-content::placeholder,
    input.search-input-el::placeholder,
    #nav-searchform input::placeholder,
    .center-search__bar input::placeholder,
    .center-search-container input::placeholder {
      color: transparent !important;
      -webkit-text-fill-color: transparent !important;
      opacity: 0 !important;
    }
    /* ===== 新版顶栏左侧：只保留「首页」入口 ===== */
    .left-entry-main > .left-entry__item:not(:first-child):not(.home-page-panel-entry),
    .left-entry > .left-entry__item:not(:first-child):not(.home-page-panel-entry),
    .left-entry > :not(:first-child),
    .left-entry .left-loc-entry,
    .left-entry .game-download-notify-entry-wrap,
    .left-entry .download-entry {
      display: none !important;
    }
    /* ===== 首页入口只留 logo：去掉“首页”文字、下拉箭头和分区悬浮菜单 ===== */
    .home-page-panel-entry .trigger-text,
    .home-page-panel-entry .trigger-arrow,
    .home-page-panel-entry .v-popover,
    .v-popover:has(.bili-header-channel-panel),
    .bili-header-channel-panel {
      display: none !important;
    }
    /* ===== 新版顶栏右侧：大会员 / 动态 / 历史 ===== */
    .right-entry .vip-entry,
    .right-entry .dynamic-entry,
    .right-entry .history-entry {
      display: none !important;
    }
    /* 新版右侧按主入口链接兜底（结构再变也能按地址匹配） */
    .right-entry .right-entry__item:has(.right-entry__item-trigger[href*="account.bilibili.com/big"]),
    .right-entry .right-entry__item:has(.right-entry__item-trigger[href*="t.bilibili.com"]),
    .right-entry .right-entry__item:has(.right-entry__item-trigger[href*="bilibili.com/history"]),
    .right-entry .right-entry__item:has(.right-entry__item-trigger[href*="bilibili.com/account/history"]) {
      display: none !important;
    }
    /* ===== 旧版顶栏兜底 ===== */
    .right-entry > :is(li, div):has(> a[href*="account.bilibili.com/big"]),
    .right-entry > :is(li, div):has(> a[href*="t.bilibili.com"]),
    .right-entry > :is(li, div):has(> a[href*="bilibili.com/history"]),
    .right-entry > :is(li, div):has(> a[href*="bilibili.com/account/history"]) {
      display: none !important;
    }
  `;
  function injectStyle() {
    if (!document.documentElement || document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = CSS;
    (document.head || document.documentElement).appendChild(style);
  }
  /* ======================= 首页 → 搜索页 ======================= */
  function parseUrl(value) {
    try {
      return new URL(String(value), location.href);
    } catch (error) {
      return null;
    }
  }
  function isHomePathname(pathname) {
    // '' 对应根路径的 '/'；另外兼容直接打开 /index.html 的情况
    const path = String(pathname || '').replace(/\/+$/, '');
    return path === '' || path === '/index.html' || path === '/index.htm';
  }
  function isHomeUrl(url) {
    return !!url && HOME_HOSTS.has(url.hostname.toLowerCase()) && isHomePathname(url.pathname);
  }
  function isHomePage() {
    return isHomeUrl(parseUrl(location.href));
  }
  let redirecting = false;
  function redirectHome() {
    if (redirecting || !isHomePage()) return;
    redirecting = true;
    try {
      // 用 replace：不要留下一个“首页”记录，否则按返回键又会被弹回首页
      location.replace(SEARCH_URL);
    } catch (error) {
      redirecting = false;
    }
  }
  // 首次打开首页：document-start 阶段立刻跳走，首页内容基本来不及渲染
  redirectHome();
  /*
   * B 站是 SPA，从别的页面点「首页」/ Logo 时可能只改 history、不整页刷新。
   * 所以包一层 pushState / replaceState，并监听前进后退。
   */
  function handleRouteChange() {
    redirectHome();
    scheduleCleanup();
  }
  function afterHistoryChange() {
    if (typeof queueMicrotask === 'function') {
      queueMicrotask(handleRouteChange);
    } else {
      setTimeout(handleRouteChange, 0);
    }
  }
  ['pushState', 'replaceState'].forEach(function (method) {
    const original = history[method];
    if (typeof original !== 'function') return;
    try {
      history[method] = function patchedHistoryMethod() {
        const result = original.apply(this, arguments);
        afterHistoryChange();
        return result;
      };
    } catch (error) {
      // 极少数受限环境不允许改写 history，就只靠 popstate / 点击拦截兜底
    }
  });
  window.addEventListener('popstate', handleRouteChange, true);
  window.addEventListener('hashchange', handleRouteChange, true);
  // 点击站内指向首页的链接时直接拦下来，免得首页先渲染一帧
  document.addEventListener(
    'click',
    function (event) {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }
      const target = event.target;
      if (!target || typeof target.closest !== 'function') return;
      const anchor = target.closest('a[href]');
      if (!anchor || anchor.target === '_blank') return;
      const url = parseUrl(anchor.getAttribute('href'));
      if (!isHomeUrl(url)) return;
      event.preventDefault();
      event.stopPropagation();
      if (!redirecting) {
        redirecting = true;
        try {
          location.replace(SEARCH_URL);
        } catch (error) {
          redirecting = false;
        }
      }
    },
    true
  );
  /* ======================= 搜索框净化 ======================= */
  function getSearchInputs() {
    return Array.from(document.querySelectorAll(SEARCH_INPUT_SELECTOR));
  }
  function cleanSearchInputs() {
    getSearchInputs().forEach(function (input) {
      if (input.hasAttribute('placeholder')) input.removeAttribute('placeholder');
      if (input.hasAttribute('title')) input.removeAttribute('title');
    });
  }
  function isBlankSearch(input) {
    return !String((input && input.value) || '').trim();
  }
  function getSearchInputForButton(button) {
    if (!button) return null;
    if (button.matches('.search-button')) {
      const scope = button.closest('.search-input-box, .search-input-wrap, form');
      const scoped = scope && scope.querySelector(SEARCH_INPUT_SELECTOR);
      return scoped || document.querySelector('input.search-input-el') || null;
    }
    const form = button.closest('#nav-searchform, form');
    if (form) {
      const input = form.querySelector(SEARCH_INPUT_SELECTOR);
      if (input) return input;
    }
    const scope = button.closest('.center-search__bar, .center-search-container');
    if (scope) {
      const input = scope.querySelector(SEARCH_INPUT_SELECTOR);
      if (input) return input;
    }
    return document.querySelector('input.nav-search-input') || null;
  }
  function blockEmptySearchClick(event) {
    if (event.defaultPrevented || event.button !== 0) return;
    const target = event.target;
    if (!target || typeof target.closest !== 'function') return;
    const button = target.closest(SEARCH_BUTTON_SELECTOR);
    if (!button) return;
    const input = getSearchInputForButton(button);
    if (!input || !isBlankSearch(input)) return;
    event.preventDefault();
    event.stopPropagation();
  }
  function blockEmptySearchKey(event) {
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
    if (event.key !== 'Enter' && event.keyCode !== 13) return;
    const input = event.target;
    if (!input || typeof input.matches !== 'function') return;
    if (!input.matches(SEARCH_INPUT_SELECTOR) || !isBlankSearch(input)) return;
    event.preventDefault();
    event.stopPropagation();
  }
  function blockEmptySearchSubmit(event) {
    const form = event.target;
    if (!form || typeof form.querySelector !== 'function') return;
    const input = form.querySelector(SEARCH_INPUT_SELECTOR);
    if (!input || !isBlankSearch(input)) return;
    event.preventDefault();
    event.stopPropagation();
  }
  // 搜索框为空时，B 站会拿默认热搜词去搜；这里直接拦掉回车、搜索按钮和表单提交。
  document.addEventListener('keydown', blockEmptySearchKey, true);
  document.addEventListener('keyup', blockEmptySearchKey, true);
  document.addEventListener('click', blockEmptySearchClick, true);
  document.addEventListener('submit', blockEmptySearchSubmit, true);
  /* ======================= 顶栏净化 ======================= */
  function normalizeText(value) {
    return String(value || '').replace(/\s+/g, '');
  }
  // 入口自己的主链接。当前新版顶栏是 .left-entry__item-trigger / .right-entry__item-trigger；
  // 旧版则常是 .entry-title / .right-entry-text。不要拿悬浮菜单里的链接来判断。
  function getEntryAnchor(entry) {
    if (entry.matches('a[href]')) return entry;
    return (
      entry.querySelector(':scope > a[href]') ||
      entry.querySelector(':scope > .v-popover-wrap > a[href]') ||
      entry.querySelector(':scope > div > a[href]') ||
      entry.querySelector('.left-entry__item-trigger[href], .right-entry__item-trigger[href]') ||
      entry.querySelector('a.entry-title[href], a.right-entry-text[href]')
    );
  }
  function getEntryLabel(entry) {
    const anchor = getEntryAnchor(entry);
    if (anchor) {
      const textNode = anchor.querySelector(
        '.trigger-text, .entry-title, .right-entry-text, .right-entry__title'
      );
      const text = normalizeText(textNode ? textNode.textContent : anchor.textContent);
      if (text) return text;
    }
    // 兼容标签不放在主链接里的旧结构；这里只取明确是“入口标签”的节点，避免把悬浮菜单文字算进来
    const fallback = entry.querySelector(
      '.trigger-text, .entry-title, .right-entry-text, .right-entry__title'
    );
    return fallback ? normalizeText(fallback.textContent) : '';
  }
  function isHomeEntry(entry) {
    if (entry.classList.contains('home-page-panel-entry')) return true;
    const label = getEntryLabel(entry);
    if (LEFT_KEEP_LABELS.some(function (name) { return label.indexOf(name) === 0; })) return true;
    const anchor = getEntryAnchor(entry);
    return !!anchor && isHomeUrl(parseUrl(anchor.getAttribute('href')));
  }
  function isRemovedRightEntry(entry) {
    if (
      RIGHT_REMOVE_CLASSES.some(function (name) {
        return entry.classList.contains(name);
      })
    ) {
      return true;
    }
    const label = getEntryLabel(entry);
    if (RIGHT_REMOVE_LABELS.some(function (name) { return label.indexOf(name) === 0; })) {
      return true;
    }
    // 链接地址兜底：优先按文字/类名识别，文字对不上时再看主链接
    const anchor = getEntryAnchor(entry);
    if (!anchor) return false;
    const url = parseUrl(anchor.getAttribute('href'));
    if (!url) return false;
    const hostname = url.hostname.toLowerCase();
    const path = url.pathname;
    return (
      (hostname === 'account.bilibili.com' && path.indexOf('/big') === 0) ||
      hostname === 't.bilibili.com' ||
      (HOME_HOSTS.has(hostname) && /^\/(?:account\/)?history(?:\/|$)/.test(path))
    );
  }
  function setHidden(element, hidden) {
    if (hidden) {
      if (!element.hasAttribute(HIDDEN_ATTR)) element.setAttribute(HIDDEN_ATTR, '');
    } else if (element.hasAttribute(HIDDEN_ATTR)) {
      element.removeAttribute(HIDDEN_ATTR);
    }
  }
  function collectEntries(container, itemSelector) {
    const entries = new Set();
    // 当前版：所有入口都在 .left-entry-main / .right-entry__main 里面
    container.querySelectorAll(itemSelector).forEach(function (entry) {
      // 悬浮菜单内部即使出现同名 class，也不归这个入口管
      if (entry.closest('.v-popover')) return;
      entries.add(entry);
    });
    // 旧版：直接子元素就是入口
    Array.from(container.children).forEach(function (child) {
      if (child.matches && child.matches('li')) entries.add(child);
    });
    return Array.from(entries);
  }
  function cleanHeader() {
    document.querySelectorAll(LEFT_CONTAINERS).forEach(function (container) {
      collectEntries(container, '.left-entry__item').forEach(function (entry) {
        setHidden(entry, !isHomeEntry(entry));
      });
    });
    document.querySelectorAll(RIGHT_CONTAINERS).forEach(function (container) {
      collectEntries(container, '.right-entry__item').forEach(function (entry) {
        setHidden(entry, isRemovedRightEntry(entry));
      });
    });
  }
  function cleanPage() {
    cleanHeader();
    cleanSearchInputs();
  }
  /* ======================= 初始化与监听 ======================= */
  let scanTimer = 0;
  function scheduleCleanup() {
    if (scanTimer) return;
    scanTimer = setTimeout(function () {
      scanTimer = 0;
      cleanPage();
    }, 80);
  }
  function startHeaderObserver() {
    const root = document.documentElement;
    if (!root) {
      document.addEventListener('readystatechange', startHeaderObserver, { once: true });
      return;
    }
    // 顶栏和搜索框是异步渲染的；登录后也会整块重绘，所以任何 DOM 变化都重新清理一遍
    const observer = new MutationObserver(scheduleCleanup);
    observer.observe(root, {
      childList: true,
      subtree: true,
      attributes: true,
      // placeholder / title 被 B 站重新写回时，也能马上清掉
      attributeFilter: ['placeholder', 'title']
    });
    // 兜底：万一某些重绘没有触发可观察的变化
    setInterval(cleanPage, 2000);
  }
  injectStyle();
  cleanPage();
  startHeaderObserver();
  document.addEventListener(
    'DOMContentLoaded',
    function () {
      injectStyle();
      cleanPage();
    },
    { once: true }
  );
})();
