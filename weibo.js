// ==UserScript==
// @name         微博 · 最新微博 + 清爽双栏
// @namespace    https://weibo.com/
// @version      1.0.0
// @description  打开微博首页时自动进入“最新微博”，并隐藏左侧栏、右侧栏。
// @author       DeepSeek
// @license      MIT
// @match        https://www.weibo.com/*
// @match        https://weibo.com/*
// @run-at       document-start
// @grant        none
// @noframes
// ==/UserScript==
(function () {
  'use strict';
  const STORAGE_KEY = 'wb_clean_latest_gid_v1';
  const GUARD_KEY = 'wb_clean_redirect_guard_v1';
  const STYLE_ID = 'wb-clean-style';
  const MAX_REDIRECTS = 3;
  const GUARD_WINDOW = 15 * 1000;
  /*
   * 微博 2026 版首页（CSS Modules）：
   *   左栏  [class*="_side_1ubn9_"]   原生宽 240px
   *   右栏  [class*="_side_1l406_"]
   *   主列  [class*="_full_1l406_"]   原生宽 960px
   *
   * 左栏不用 display:none，而是压到 0.5px 再透明化。
   * 这是社区验证过的做法：直接把左栏 display:none，
   * 微博往下滚动后会出现图片不加载的问题。
   */
  const CSS = `
    /* ===== 左侧栏：收成 0.5px，不可见、不可点 ===== */
    html body [class*="_side_1ubn9_"] {
      width: 0.5px !important;
      min-width: 0.5px !important;
      max-width: 0.5px !important;
      flex: 0 0 0.5px !important;
      margin: 0 !important;
      padding: 0 !important;
      border: 0 !important;
      overflow: hidden !important;
      opacity: 0 !important;
      visibility: hidden !important;
      pointer-events: none !important;
    }
    /* ===== 右侧栏及推荐模块 ===== */
    html body [class*="_side_1l406_"],
    html body [class*="Main_side"],
    html body [class*="Frame_side_"],
    html body [class*="Links_box"],
    html body [class*="rightSide"],
    html body [class*="index_box"],
    html body [class*="Hot_box"],
    html body [class*="aside_"],
    html body .Main_side_i7Vti,
    html body .wbpro-side,
    html body .wbpro-side-copy,
    html body #pl_right_side,
    html body #v6_pl_rightmod_rank,
    html body #pl_rightmod_rank {
      display: none !important;
    }
    /* ===== 两侧让位后，让主时间线居中，不要贴左 ===== */
    html body [class*="_content_1ubn9_"] {
      justify-content: center !important;
      padding-left: 0 !important;
      padding-right: 0 !important;
    }
    html body [class*="_wrap_1l406_"] {
      margin-left: auto !important;
      margin-right: auto !important;
    }
    /* 旧版微博的兜底 */
    html body .Frame_content,
    html body .Main_wrap {
      margin-left: auto !important;
      margin-right: auto !important;
    }
  `;
  let latestGid = '';
  let observer = null;
  let scanTimer = 0;
  let clickedAt = 0;
  let lastHref = location.href;
  let manualTabChoice = false;
  const TIMELINE_TAB_TITLES = Object.freeze([
    '全部关注',
    '最新微博',
    '特别关注',
    '好友圈',
    '悄悄关注'
  ]);
  /* ------------------------------------------------------------------ */
  /* 存储                                                                */
  /* ------------------------------------------------------------------ */
  function readGid() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return '';
      let gid = '';
      try {
        const data = JSON.parse(raw);
        gid = data && typeof data === 'object' ? data.gid : data;
      } catch {
        gid = raw;
      }
      gid = String(gid || '');
      return /^\d{10,20}$/.test(gid) ? gid : '';
    } catch {
      return '';
    }
  }
  function saveGid(gid) {
    gid = String(gid || '');
    if (!/^\d{10,20}$/.test(gid)) return;
    latestGid = gid;
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ gid: latestGid, savedAt: Date.now() })
      );
    } catch {
      /* 隐私模式等场景下 localStorage 可能不可用，忽略即可 */
    }
  }
  /* ------------------------------------------------------------------ */
  /* 路由判断                                                            */
  /* ------------------------------------------------------------------ */
  function currentPath() {
    const path = (location.pathname || '/').replace(/\/+$/, '');
    return path || '/';
  }
  function currentGid() {
    try {
      const gid = new URLSearchParams(location.search).get('gid') || '';
      return /^\d+$/.test(gid) ? gid : '';
    } catch {
      return '';
    }
  }
  /**
   * 只有真正落在“首页/全部关注”时才自动跳。
   * /mygroups?gid=xxx 是用户明确选中的分组，不抢。
   */
  function isRootHome() {
    const path = currentPath();
    if (path === '/' || path === '/home') return true;
    return path === '/mygroups' && !currentGid();
  }
  function latestUrl(gid) {
    return '/mygroups?gid=' + encodeURIComponent(gid);
  }
  /* ------------------------------------------------------------------ */
  /* 防循环                                                              */
  /* ------------------------------------------------------------------ */
  function canRedirect() {
    const now = Date.now();
    let state = { n: 0, t: now };
    try {
      const raw = sessionStorage.getItem(GUARD_KEY);
      if (raw) state = JSON.parse(raw) || state;
    } catch {
      /* ignore */
    }
    if (!state.t || now - state.t > GUARD_WINDOW) {
      state = { n: 0, t: now };
    }
    if (state.n >= MAX_REDIRECTS) return false;
    state.n += 1;
    state.t = now;
    try {
      sessionStorage.setItem(GUARD_KEY, JSON.stringify(state));
    } catch {
      /* ignore */
    }
    return true;
  }
  function resetGuard() {
    try {
      sessionStorage.removeItem(GUARD_KEY);
    } catch {
      /* ignore */
    }
  }
  /* ------------------------------------------------------------------ */
  /* 样式                                                                */
  /* ------------------------------------------------------------------ */
  function injectCSS() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = CSS;
    const parent = document.head || document.documentElement;
    if (parent) {
      parent.appendChild(style);
    } else {
      // document-start 时 <html> 还没解析出来，等一小会儿
      setTimeout(injectCSS, 5);
    }
  }
  function ensureCSS() {
    if (!document.getElementById(STYLE_ID)) injectCSS();
  }
  /* ------------------------------------------------------------------ */
  /* 找到“最新微博”标签                                                  */
  /* ------------------------------------------------------------------ */
  function hrefOf(el) {
    if (!el) return '';
    if (el.closest) {
      const link = el.closest('a[href]');
      if (link && link.href) return link.href;
    }
    if (el.tagName === 'A' && el.href) return el.href;
    if (el.getAttribute) return el.getAttribute('href') || '';
    return '';
  }
  function gidOf(href) {
    if (!href) return '';
    const m = String(href).match(/[?&]gid=(\d+)/);
    return m ? m[1] : '';
  }
  /**
   * 按 title 找。当前版和旧版微博的“最新微博”标签都带 title，
   * 这里不再全文档扫文字，避免首页无限滚动时反复遍历几千个链接。
   * 返回 { el, href, gid }，找不到返回 null。
   */
  function findLatestTab() {
    const candidates = Array.from(
      document.querySelectorAll('[title="最新微博"], [title*="最新微博"]')
    );
    let fallback = null;
    for (const el of candidates) {
      const href = hrefOf(el);
      const gid = gidOf(href);
      if (gid) return { el, href, gid };
      if (!fallback) fallback = { el, href, gid: '' };
    }
    return fallback;
  }
  function isSelected(el) {
    if (!el) return false;
    const nodes = [el];
    if (el.closest) {
      const link = el.closest('[role="link"], a');
      if (link && link !== el) nodes.push(link);
    }
    for (const node of nodes) {
      if (node.getAttribute('aria-selected') === 'true') return true;
      if (node.getAttribute('aria-current') === 'page') return true;
      const cls = node.getAttribute('class') || '';
      // 例如 _cur_118ye_33、active、tab-selected
      if (/(?:^|[\s_-])(?:cur|active|selected)(?:[\s_-]|$)/i.test(cls)) return true;
    }
    return false;
  }
  /* ------------------------------------------------------------------ */
  /* 跳转                                                                */
  /* ------------------------------------------------------------------ */
  function goToLatest(gid) {
    gid = String(gid || latestGid || '');
    if (!gid || !isRootHome()) return false;
    if (!canRedirect()) {
      console.warn('[weibo-clean] 短时间内跳转次数过多，已停止，避免循环刷新');
      return false;
    }
    saveGid(gid);
    const url = latestUrl(gid);
    /*
     * document-start 且 body 还没出现时，直接改 history。
     * 这样微博 App 启动时读到的就是最新微博路由，不会白刷一次。
     * 如果脚本注入得较晚，则退化为 location.replace，确保一定跳过去。
     */
    if (document.readyState === 'loading' && !document.body) {
      try {
        history.replaceState(null, '', url);
        return true;
      } catch {
        /* 某些页面状态下 replaceState 可能失败，走下面的 replace */
      }
    }
    location.replace(url);
    return true;
  }
  function syncFromPage() {
    const info = findLatestTab();
    if (info && info.gid) {
      saveGid(info.gid);
      // 已经落在最新微博页，说明这次跳转成功，清掉防循环计数
      if (currentGid() === info.gid && isSelected(info.el)) resetGuard();
      return;
    }
    // 旧版/无 href 的标签：只有它确实处于选中态时，才相信地址栏里的 gid
    const gid = currentGid();
    if (gid && info && isSelected(info.el)) {
      saveGid(gid);
      resetGuard();
    }
  }
  /**
   * 没有缓存 gid 时的首次兜底：
   * 点到“最新微博”标签，或直接打开它的 href。
   */
  function activateTab(info) {
    if (!info || !isRootHome()) return;
    const now = Date.now();
    if (now - clickedAt < 3000) return;
    if (!canRedirect()) {
      console.warn('[weibo-clean] 短时间内跳转次数过多，已停止，避免循环刷新');
      return;
    }
    clickedAt = now;
    const href = info.href;
    const target = info.el.closest('a[href], [role="link"]') || info.el;
    try {
      target.click();
    } catch {
      /* ignore */
    }
    // 有些自定义元素不响应合成 click，等一拍后用 href 兜底
    setTimeout(() => {
      if (!isRootHome()) return;
      if (!href || /^javascript:/i.test(href)) return;
      location.replace(href);
    }, 900);
  }
  /**
   * 用户亲手点了「全部关注」等其它分栏后，本次页面内不要立刻弹回最新微博。
   * 只认 role="link" 的时间线标签，避免普通链接误触发。
   */
  function watchManualTabChoice() {
    document.addEventListener(
      'click',
      (event) => {
        if (!event.isTrusted) return;
        const target = event.target;
        if (!target || typeof target.closest !== 'function') return;
        const tab = target.closest('[role="link"][title]');
        if (!tab) return;
        const title = tab.getAttribute('title');
        if (!TIMELINE_TAB_TITLES.includes(title)) return;
        manualTabChoice = title !== '最新微博';
        if (manualTabChoice) {
          console.debug('[weibo-clean] 手动切换分栏，本次不再自动跳转');
        }
      },
      true
    );
  }
  function scan() {
    ensureCSS();
    const info = findLatestTab();
    if (!info) return;
    if (info.gid) saveGid(info.gid);
    if (isRootHome()) {
      // 「全部关注」就是根路由；用户刚亲手点过它，就先让用户看
      if (manualTabChoice) return;
      if (info.gid) {
        goToLatest(info.gid);
      } else {
        activateTab(info);
      }
      return;
    }
    syncFromPage();
  }
  /* ------------------------------------------------------------------ */
  /* 监听                                                                */
  /* ------------------------------------------------------------------ */
  function scheduleScan() {
    if (scanTimer) return;
    scanTimer = setTimeout(() => {
      scanTimer = 0;
      scan();
    }, 120);
  }
  function watchDom() {
    let started = false;
    const start = () => {
      if (started) {
        scan();
        return;
      }
      if (!document.documentElement) {
        setTimeout(start, 20);
        return;
      }
      started = true;
      ensureCSS();
      scan();
      observer = new MutationObserver(scheduleScan);
      observer.observe(document.documentElement, {
        childList: true,
        subtree: true
      });
      // 首页标签一般在首屏就会渲染；20 秒后停止全文档监听，避免长滚时耗性能
      setTimeout(() => {
        if (observer) {
          observer.disconnect();
          observer = null;
        }
      }, 20000);
    };
    start();
    document.addEventListener('DOMContentLoaded', scan, { once: true });
  }
  function watchRoute() {
    setInterval(() => {
      if (location.href === lastHref) return;
      lastHref = location.href;
      ensureCSS();
      syncFromPage();
      // 离开根路由后，手动选择标记失效；下次再进首页继续自动跳最新
      if (!isRootHome()) manualTabChoice = false;
      if (isRootHome()) scan();
    }, 700);
  }
  /* ------------------------------------------------------------------ */
  /* 启动                                                                */
  /* ------------------------------------------------------------------ */
  function init() {
    latestGid = readGid();
    watchManualTabChoice();
    injectCSS();
    watchDom();
    watchRoute();
    if (isRootHome()) {
      if (latestGid) {
        // 有缓存时在 document-start 就换路由，最快
        goToLatest(latestGid);
      } else {
        scan();
      }
    } else {
      syncFromPage();
    }
  }
  init();
})();
