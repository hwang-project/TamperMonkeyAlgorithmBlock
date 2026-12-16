// ==UserScript==
// @name         百度贴吧首页 · 只留搜索（去推送）
// @namespace    local.tieba.home-focus
// @version      1.4.0
// @description  首页只保留搜索栏，隐藏中间推荐及右侧「最有料热点」上方的图片广告；所有贴吧页面隐藏搜索栏「快捷访问」浮层，以及左侧「我常逛的吧」「我玩过的游戏」。
// @author       local
// @match        https://tieba.baidu.com/*
// @match        https://www.tieba.baidu.com/*
// @run-at       document-start
// @grant        none
// @noframes
// ==/UserScript==
/*
 * 实现说明：
 * 1. 首页（/、/index.html、/index.htm）用 <html> 上的 tb-home-focus 类名做总开关：
 *    只在首页隐藏中间推荐信息流，只保留搜索栏。
 * 2. 左侧「我常逛的吧」「我玩过的游戏」和搜索栏「快捷访问」浮层属于全局屏蔽，
 *    在贴吧所有页面生效；右侧栏整体保留，仅隐藏首页「最有料热点」上方的图片广告轮播。
 * 3. 首屏先注入 CSS，对已知的帖子卡片类名做预隐藏，避免信息流闪一下；
 *    随后用 JS 做精确处理：
 *      - 找到搜索框与它的搜索栏容器，把中心栏里不在这条路径上的内容全部隐藏；
 *      - 用精确文本匹配找到「快捷访问」（兼容「快速访问」）；搜索框聚焦后弹出的浮层
 *        （可能被 Vue teleport 到 body 下）会在所有贴吧页面、整页范围内处理，不碰搜索框；
 *      - 用精确标题匹配隐藏左侧卡片模块；右侧栏保持原样，仅用 CSS 隐藏广告轮播。
 * 4. 页面为动态渲染，使用 MutationObserver 监听 DOM，并劫持 pushState / replaceState、
 *    监听 popstate / hashchange，站内跳转后也能及时更新；另有 1 秒路由兜底。
 * 5. 隐藏用 data 属性 + CSS !important 完成，不改页面自己的 style/class，避免和 Vue 冲突。
 */
(function () {
  'use strict';
  if (window.top !== window.self) return;
  if (window.__tbHomeFocusInstalled) return;
  window.__tbHomeFocusInstalled = true;
  const FLAG = 'tb-home-focus'; // 挂在 <html> 上的首页开关
  const HIDE_ATTR = 'data-tb-home-hide';
  const QUICK_HIDE_ATTR = 'data-tb-quick-hide';
  const GLOBAL_HIDE_ATTR = 'data-tb-sidebar-hide';
  const STYLE_ID = 'tb-home-focus-style';
  // 全局屏蔽的左侧模块（精确标题匹配，贴吧所有页面生效）
  const LEFT_MODULE_LABELS = ['我常逛的吧', '我玩过的游戏'];
  const LEFT_SCOPE_SELECTORS = [
    '.left-content',
    '.left-sidebar',
    '.frs-left-sidebar',
    '.left-nav-wrapper',
  ];
  const CARD_MODULE_SELECTOR = '.list-container-wrapper, .list-container-wrapper-nav';
  // 页面当前文案是「快捷访问」；同时兼容旧文案「快速访问」
  const QUICK_ACCESS_LABELS = ['快捷访问', '快速访问'];
  // 快捷访问浮层的常见类名特征；搜索浮层可能被 teleport 到 .center-content 之外
  const QUICK_HINT_SELECTOR = [
    '[class*="quick" i]',
    '[class*="shortcut" i]',
    '[class*="frequent" i]',
    '[class*="search-history" i]',
    '[class*="searchHistory"]',
    '[class*="search_history"]',
    '[class*="search-suggest" i]',
    '[class*="search-pop" i]',
  ].join(', ');
  // 这些是页面主结构，向上找快捷访问容器时不能把它们整个藏掉
  const QUICK_PROTECTED_SELECTOR = [
    'html',
    'body',
    '#app',
    '#pageRoot',
    'header',
    'nav',
    '[role="banner"]',
    '.header',
    '.topbar',
    '.top-bar',
    '.navbar',
    '.nav-bar',
    '.site-header',
    '.global-header',
    '.app-header',
    '[class*="topbar" i]',
    '[class*="navbar" i]',
    '.main-content',
    '.home-page-wrapper',
    '.center-content',
    '.left-content',
    '.right-nav-bar',
    '.frs-right-sidebar',
  ].join(', ');
  const CENTER_SELECTOR = '.center-content';
  // 常见的信息流帖子容器，用于首屏快速隐藏及避免把帖子算进搜索栏容器
  const FEED_SELECTOR = [
    '.thread-card-wrapper',
    '.thread-recommend-card',
    '.virtual-list-item',
    '.feed-item',
    '[class*="thread-card" i]',
    '[class*="feed-item" i]',
    '[class*="recommend-card" i]',
  ].join(', ');
  // 搜索框候选。先按类型/名字，再按通用特征，兼容新旧两版首页
  const SEARCH_INPUT_SELECTORS = [
    '#wd1',
    'input[type="search"]',
    'input[name="kw"]',
    'input[name="word"]',
    'input[placeholder*="搜"]',
    'input[aria-label*="搜"]',
    'input[class*="search" i]',
    '.search-input input',
    '[class*="search" i] input',
    '[id*="search" i] input',
  ];
  // 常见的频道/标签切换栏。搜索框外层容器若还包着这些元素，就不能当成"搜索栏"整体保留。
  const NAVIGATION_SELECTOR = [
    '[role="tab"]',
    '[role="tablist"]',
    '.tab',
    '.tabs',
    '.tab-item',
    '.tab-list',
    '.channel-tabs',
    '[class*="channel-tab" i]',
    '[class*="nav-tabs" i]',
  ].join(', ');
  const CSS = `
    /* 精确隐藏：由 JS 给目标容器打上 data 属性 */
    html.${FLAG} [${HIDE_ATTR}="1"] {
      display: none !important;
    }
    /* 全局屏蔽：搜索栏「快捷访问」浮层在所有贴吧页面都隐藏 */
    [${QUICK_HIDE_ATTR}="1"] {
      display: none !important;
    }
    /* 全局屏蔽：左侧常逛模块在贴吧所有页面都隐藏 */
    [${GLOBAL_HIDE_ATTR}="1"] {
      display: none !important;
    }
    /* 仅隐藏首页广告轮播（「最有料热点」上方的图片广告）；右侧栏其余内容保留 */
    html.${FLAG} .home-page-wrapper .ad-banner-wrapper,
    html.${FLAG} .right-nav-bar .ad-banner-wrapper {
      display: none !important;
    }
    /* 首屏预隐藏：即使 JS 扫描晚一帧，已知类名的帖子卡片也不会闪出 */
    html.${FLAG} ${CENTER_SELECTOR} .thread-card-wrapper,
    html.${FLAG} ${CENTER_SELECTOR} .thread-recommend-card,
    html.${FLAG} ${CENTER_SELECTOR} .virtual-list-item,
    html.${FLAG} ${CENTER_SELECTOR} .feed-item,
    html.${FLAG} ${CENTER_SELECTOR} [class*="thread-card" i],
    html.${FLAG} ${CENTER_SELECTOR} [class*="feed-item" i],
    html.${FLAG} ${CENTER_SELECTOR} [class*="recommend-card" i] {
      display: none !important;
    }
  `;
  /* ============================ 路由 ============================ */
  function isHomePage() {
    const path = location.pathname.replace(/\/+$/, '');
    return path === '' || path === '/index.html' || path === '/index.htm';
  }
  function setHomeFlag(home) {
    if (!document.documentElement) return;
    document.documentElement.classList.toggle(FLAG, home);
  }
  /* ============================ 工具 ============================ */
  function normalize(value) {
    return String(value || '').replace(/[\s\u200b-\u200d\u2060\ufeff]+/g, '');
  }
  function getSignature(el) {
    if (!el) return '';
    const className = typeof el.className === 'string' ? el.className : '';
    return `${el.id || ''} ${className}`.toLowerCase();
  }
  function isSearchElement(el) {
    return /search|搜索|sousuo/i.test(getSignature(el));
  }
  function containsFeed(el) {
    if (!el || typeof el.querySelector !== 'function') return false;
    try {
      return Boolean(el.querySelector(FEED_SELECTOR));
    } catch (error) {
      return false;
    }
  }
  function containsNavigation(el) {
    if (!el || typeof el.querySelector !== 'function') return false;
    try {
      return Boolean(el.querySelector(NAVIGATION_SELECTOR));
    } catch (error) {
      return false;
    }
  }
  function markHidden(el) {
    if (!el || el.nodeType !== 1) return;
    // 保护整页/三大栏的外层结构，任何兜底逻辑都不能把它们整个藏掉
    if (
      el.matches(
        'html, body, #app, .center-content, .left-content, .right-nav-bar, .frs-right-sidebar'
      )
    ) {
      return;
    }
    if (el.getAttribute(HIDE_ATTR) !== '1') {
      el.setAttribute(HIDE_ATTR, '1');
    }
  }
  function markQuickHidden(el) {
    if (!el || el.nodeType !== 1) return;
    // 搜索栏、页面主结构和三大栏都不能被「快捷访问」的兜底逻辑整个藏掉
    if (
      el.matches(
        'html, body, #app, #pageRoot, header, nav, .main-content, .home-page-wrapper, .center-content, .left-content, .right-nav-bar, .frs-right-sidebar'
      )
    ) {
      return;
    }
    if (el.getAttribute(QUICK_HIDE_ATTR) !== '1') {
      el.setAttribute(QUICK_HIDE_ATTR, '1');
    }
  }
  function markGlobalHidden(el) {
    if (!el || el.nodeType !== 1) return;
    // 保护整页和左右栏的外层结构，避免任何兜底匹配误伤整栏
    if (
      el.matches(
        'html, body, #app, #pageRoot, .main-content, .center-content, .left-content, .frs-left-sidebar, .frs-right-sidebar'
      )
    ) {
      return;
    }
    if (el.getAttribute(GLOBAL_HIDE_ATTR) !== '1') {
      el.setAttribute(GLOBAL_HIDE_ATTR, '1');
    }
  }
  function isIgnoredMarkerElement(el) {
    return Boolean(el && el.closest('script, style, noscript, template, title'));
  }
  function isTextInput(input) {
    if (!input || input.tagName !== 'INPUT' || input.disabled) return false;
    const type = String(input.getAttribute('type') || 'text').toLowerCase();
    return type === 'text' || type === 'search' || type === '';
  }
  function isVisibleInput(input) {
    try {
      const rect = input.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    } catch (error) {
      return false;
    }
  }
  /* ============================ 样式 ============================ */
  function injectStyle() {
    if (!document.documentElement) return;
    let style = document.getElementById(STYLE_ID);
    if (!style) {
      style = document.createElement('style');
      style.id = STYLE_ID;
      style.textContent = CSS;
      (document.head || document.documentElement).appendChild(style);
    }
  }
  /* ============================ 搜索栏 ============================ */
  function findSearchInput(scope) {
    if (!scope) return null;
    let fallback = null;
    const seen = new Set();
    for (const selector of SEARCH_INPUT_SELECTORS) {
      let inputs;
      try {
        inputs = scope.querySelectorAll(selector);
      } catch (error) {
        continue;
      }
      for (const input of inputs) {
        if (seen.has(input) || !isTextInput(input)) continue;
        seen.add(input);
        if (isVisibleInput(input)) return input;
        if (!fallback) fallback = input;
      }
    }
    return fallback;
  }
  function findSearchInputs(scope) {
    if (!scope) return [];
    const inputs = [];
    const seen = new Set();
    for (const selector of SEARCH_INPUT_SELECTORS) {
      let candidates;
      try {
        candidates = scope.querySelectorAll(selector);
      } catch (error) {
        continue;
      }
      for (const input of candidates) {
        if (seen.has(input) || !isTextInput(input)) continue;
        seen.add(input);
        inputs.push(input);
      }
    }
    return inputs;
  }
  function findSearchRoot(input, center) {
    if (!input) return null;
    const canUse = (el) =>
      Boolean(el) &&
      el !== center &&
      el !== document.body &&
      el !== document.documentElement &&
      document.documentElement.contains(el) &&
      (!center || center.contains(el)) &&
      !containsFeed(el);
    let best = null;
    const form = input.closest('form, [role="search"]');
    if (canUse(form)) best = form;
    // 从输入框向上找带 search 特征的祖先，取最靠上的那一个（不越过 .center-content）。
    // 含频道标签的外层 header 不算搜索栏，避免把"最新/热门"等推荐筛选栏一起保留。
    let node = input;
    while (node && node !== center && node !== document.body) {
      if (
        node !== input &&
        isSearchElement(node) &&
        !containsNavigation(node) &&
        canUse(node)
      ) {
        best = node;
      }
      node = node.parentElement;
    }
    if (best) return best;
    // 没有可识别的搜索类名时，至少保住输入框所在的小容器
    const parent = input.parentElement;
    if (canUse(parent)) return parent;
    return input;
  }
  function hideCenterExceptSearch(center, searchRoot) {
    if (
      !center ||
      !searchRoot ||
      searchRoot === center ||
      !center.contains(searchRoot)
    ) {
      return;
    }
    // 沿"搜索框 -> .center-content"的祖先链往上，把每一层的其他子节点全部隐藏。
    // 这样保留的只是搜索框所在的这条路径，中间栏就只剩搜索栏。
    let branch = searchRoot;
    while (branch && branch !== center) {
      const parent = branch.parentElement;
      if (!parent) break;
      for (const child of parent.children) {
        if (child !== branch) markHidden(child);
      }
      if (parent === center) break;
      branch = parent;
    }
  }
  /* ============================ 文本标记 ============================ */
  /**
   * 在 scope 内找到精确显示 labels 的元素，返回 Map<label, Element[]>。
   * 优先扫描直接文本节点（快且准）；若标题被拆成多个 span，再查一次常见标题元素。
   */
  function findTextMarkers(scope, labels) {
    const wanted = new Map();
    for (const label of labels) wanted.set(normalize(label), label);
    const result = new Map();
    for (const label of labels) result.set(label, []);
    const seen = new Set();
    const add = (el, label) => {
      if (!el || el.nodeType !== 1 || seen.has(el) || isIgnoredMarkerElement(el)) {
        return;
      }
      seen.add(el);
      result.get(label).push(el);
    };
    const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const text = normalize(walker.currentNode.nodeValue);
      if (!text) continue;
      const label = wanted.get(text);
      if (!label) continue;
      add(walker.currentNode.parentElement, label);
    }
    const missing = labels.filter((label) => result.get(label).length === 0);
    if (missing.length === 0) return result;
    const missingMap = new Map();
    for (const label of missing) missingMap.set(normalize(label), label);
    const candidates = scope.querySelectorAll(
      'h1,h2,h3,h4,h5,h6,strong,b,button,a,dt,summary,' +
        '[class*="title" i],[class*="name" i],[class*="label" i],[class*="tab" i]'
    );
    for (const el of candidates) {
      const text = normalize(el.textContent);
      const label = missingMap.get(text);
      if (!label) continue;
      // 多个嵌套元素文本相同时，只取最内层，避免从外层一路藏得过大
      let hasSameTextChild = false;
      for (const child of el.children) {
        if (normalize(child.textContent) === text) {
          hasSameTextChild = true;
          break;
        }
      }
      if (hasSameTextChild) continue;
      add(el, label);
    }
    return result;
  }
  function findSidebarBlock(marker, scope) {
    const known = marker.closest('.list-container-wrapper, .list-container-wrapper-nav');
    if (known && known !== scope && scope.contains(known)) return known;
    let node = marker;
    let best = null;
    // 找不到熟悉的模块类名时，最多向上包 4 层；不越过侧栏范围
    for (let depth = 0; node && node !== scope && depth < 4; depth += 1) {
      if (node === document.body || node === document.documentElement) break;
      best = node;
      node = node.parentElement;
    }
    return best;
  }
  function hideLabeledBlocks(scope, labels) {
    const markers = findTextMarkers(scope, labels);
    for (const elements of markers.values()) {
      for (const marker of elements) {
        const block = findSidebarBlock(marker, scope);
        if (block) markGlobalHidden(block);
      }
    }
  }
  function hideGlobalSidebarModules() {
    // 左侧「我常逛的吧」「我玩过的游戏」：在所有页面按卡片标题匹配。
    // 这是各页面共用的 .list-container-wrapper 组件，不限制在首页或 .left-content 内。
    let cards;
    try {
      cards = document.querySelectorAll(CARD_MODULE_SELECTOR);
    } catch (error) {
      cards = [];
    }
    for (const card of cards) {
      const title = card.querySelector('.list-title');
      if (!title) continue;
      const markers = findTextMarkers(title, LEFT_MODULE_LABELS);
      let matched = false;
      for (const elements of markers.values()) {
        if (elements.length > 0) {
          matched = true;
          break;
        }
      }
      if (matched) markGlobalHidden(card);
    }
    // 已知左侧栏里的文本兜底。只隐藏匹配标题所在的模块，不隐藏整栏。
    for (const selector of LEFT_SCOPE_SELECTORS) {
      for (const scope of document.querySelectorAll(selector)) {
        hideLabeledBlocks(scope, LEFT_MODULE_LABELS);
      }
    }
  }
  /* ============================ 快捷访问 ============================ */
  function containsQuickLabel(el) {
    const text = normalize(el && el.textContent);
    return QUICK_ACCESS_LABELS.some((label) => text.includes(normalize(label)));
  }
  function containsProtectedQuickRegion(el, center, searchRoot) {
    if (!el || el.nodeType !== 1) return true;
    if (center && el.contains(center)) return true;
    if (searchRoot && el.contains(searchRoot)) return true;
    try {
      return (
        el.matches(QUICK_PROTECTED_SELECTOR) ||
        Boolean(el.querySelector(QUICK_PROTECTED_SELECTOR))
      );
    } catch (error) {
      return true;
    }
  }
  function containsAnySearchInput(el, inputs) {
    for (const input of inputs) {
      if (el.contains(input)) return true;
    }
    return false;
  }
  function findQuickBlock(marker, boundary, inputs) {
    const QUICK_HINT = /quick|shortcut|fast.?access|frequent|search.?history|search.?suggest|search.?pop/i;
    let node = marker;
    let best = null;
    let highestHinted = null;
    // 中心栏内：向上找既不包含搜索框、又尽量大的小组块
    for (
      let depth = 0;
      node &&
      node !== boundary &&
      node !== document.body &&
      node !== document.documentElement &&
      depth < 8;
      depth += 1
    ) {
      if (containsAnySearchInput(node, inputs)) break;
      best = node;
      if (QUICK_HINT.test(getSignature(node))) highestHinted = node;
      node = node.parentElement;
    }
    if (highestHinted) return highestHinted;
    return best || marker;
  }
  function findDetachedQuickBlock(marker, inputs, center, searchRoot) {
    const QUICK_HINT = /quick|shortcut|fast.?access|frequent|search.?history|search.?suggest|search.?pop/i;
    let node = marker;
    let best = null;
    let highestHinted = null;
    let overlay = null;
    // 中心栏外 / teleport 浮层：依次向上，直到碰到搜索框或页面主结构
    for (
      let depth = 0;
      node &&
      node !== document.body &&
      node !== document.documentElement &&
      depth < 8;
      depth += 1
    ) {
      if (containsAnySearchInput(node, inputs)) break;
      if (containsProtectedQuickRegion(node, center, searchRoot)) break;
      best = node;
      if (QUICK_HINT.test(getSignature(node))) highestHinted = node;
      if (!overlay) {
        let position = '';
        try {
          position = window.getComputedStyle(node).position;
        } catch (error) {
          position = '';
        }
        if (position === 'absolute' || position === 'fixed') overlay = node;
      }
      node = node.parentElement;
    }
    if (highestHinted) return highestHinted;
    if (overlay) return overlay;
    return best || marker;
  }
  function hideQuickAccess(center, inputs, searchRoot) {
    const searchInputs = Array.from(
      new Set((Array.isArray(inputs) ? inputs : [inputs]).filter(Boolean))
    );
    if (!searchInputs.length) return;
    // 1) 整页范围识别快捷访问容器。Vue 可能把搜索浮层 teleport 到 body 下，
    //    不能只在 .center-content 里找；所有贴吧页面都执行。
    let hinted;
    try {
      hinted = document.querySelectorAll(QUICK_HINT_SELECTOR);
    } catch (error) {
      hinted = [];
    }
    for (const el of hinted) {
      if (containsAnySearchInput(el, searchInputs)) continue;
      if (containsProtectedQuickRegion(el, center, searchRoot)) continue;
      if (!containsQuickLabel(el)) continue;
      markQuickHidden(el);
    }
    // 2) 精确文本标记：中心栏内按原路径，中心栏外和浮层同样处理
    const markerScope = document.body || document.documentElement;
    const markers = findTextMarkers(markerScope, QUICK_ACCESS_LABELS);
    for (const label of QUICK_ACCESS_LABELS) {
      for (const marker of markers.get(label)) {
        if (marker.closest(`[${QUICK_HIDE_ATTR}="1"]`)) continue;
        let block;
        if (center && center.contains(marker)) {
          block = findQuickBlock(marker, center, searchInputs);
        } else {
          block = findDetachedQuickBlock(marker, searchInputs, center, searchRoot);
        }
        if (
          block &&
          block !== document.body &&
          block !== document.documentElement &&
          !containsAnySearchInput(block, searchInputs)
        ) {
          markQuickHidden(block);
        }
      }
    }
  }
  /* ============================ 主流程 ============================ */
  function getCenterContext() {
    const centers = Array.from(document.querySelectorAll(CENTER_SELECTOR));
    for (const center of centers) {
      const input = findSearchInput(center);
      if (input) {
        return {
          center,
          input,
          searchRoot: findSearchRoot(input, center),
        };
      }
    }
    return {
      center: centers[0] || null,
      input: findSearchInput(document),
      searchRoot: null,
    };
  }
  function hideQuickAccessEverywhere() {
    const inputs = findSearchInputs(document);
    if (!inputs.length) return;
    // 首页时保留中间栏的上下文，让搜索框附近的浮层继续走更精确的局部逻辑；
    // 其它贴吧页面没有 .center-content，直接走整页兜底。
    const context = isHomePage() ? getCenterContext() : { center: null, searchRoot: null };
    hideQuickAccess(context.center, inputs, context.searchRoot);
  }
  function applyHomeContent() {
    const context = getCenterContext();
    if (context.center && context.searchRoot) {
      hideCenterExceptSearch(context.center, context.searchRoot);
    }
  }
  function apply() {
    if (!document.documentElement) return;
    // 页面更新后若样式被移除，这里会补回来
    injectStyle();
    // 侧栏屏蔽在所有贴吧页面生效
    hideGlobalSidebarModules();
    // 「快捷访问」浮层在所有贴吧页面隐藏（包括具体某个吧的页面）
    hideQuickAccessEverywhere();
    // 只有首页才清空中间信息流
    if (isHomePage()) {
      applyHomeContent();
    }
  }
  /* ============================ 调度与监听 ============================ */
  let scanTimer = null;
  let lastScanAt = 0;
  let lastHref = '';
  const MIN_SCAN_INTERVAL = 120;
  function scheduleApply() {
    if (scanTimer !== null) return;
    const wait = lastScanAt ? Math.max(0, MIN_SCAN_INTERVAL - (Date.now() - lastScanAt)) : 0;
    scanTimer = window.setTimeout(() => {
      scanTimer = null;
      lastScanAt = Date.now();
      apply();
    }, wait);
  }
  function handleRouteChange() {
    const home = isHomePage();
    setHomeFlag(home);
    // 路由真正变化时才重新扫描；1 秒兜底定时器本身不会反复触发全量扫描
    if (location.href !== lastHref) {
      lastHref = location.href;
      scheduleApply();
    }
  }
  function startObserving() {
    if (!document.documentElement) return;
    const observer = new MutationObserver(() => {
      // 侧栏和「快捷访问」在全部页面生效，所以非首页也要继续监听
      scheduleApply();
    });
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  }
  function installRouteHooks() {
    for (const method of ['pushState', 'replaceState']) {
      const original = history[method];
      if (typeof original !== 'function') continue;
      history[method] = function () {
        const result = original.apply(this, arguments);
        // 等页面自己的 DOM/路由逻辑跑完再判断
        if (typeof queueMicrotask === 'function') {
          queueMicrotask(handleRouteChange);
        } else {
          window.setTimeout(handleRouteChange, 0);
        }
        return result;
      };
    }
    window.addEventListener('popstate', handleRouteChange, true);
    window.addEventListener('hashchange', handleRouteChange, true);
  }
  /* ============================ 启动 ============================ */
  function boot() {
    if (!document.documentElement) return;
    injectStyle();
    handleRouteChange();
    startObserving();
    installRouteHooks();
    // 兜底：万一站点绕过 history/popstate 改路由，1 秒内也能纠正
    window.setInterval(handleRouteChange, 1000);
    // 搜索框获得焦点后可能才显示「快捷访问」浮层，所有贴吧页面都要重新扫描
    document.addEventListener('focusin', () => scheduleApply(), true);
    window.addEventListener(
      'load',
      () => {
        scheduleApply();
      },
      { once: true }
    );
  }
  if (document.documentElement) {
    boot();
  } else {
    const bootObserver = new MutationObserver(() => {
      if (!document.documentElement) return;
      bootObserver.disconnect();
      boot();
    });
    bootObserver.observe(document, { childList: true, subtree: true });
  }
  // 解析完成后再完整扫一遍，保证首屏动态内容也被处理
  if (document.readyState === 'loading') {
    document.addEventListener(
      'DOMContentLoaded',
      () => {
        scheduleApply();
      },
      { once: true }
    );
  }
})();
