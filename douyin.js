// ==UserScript==
// @name         抖音网页版 · 去算法推送
// @namespace    https://local.douyin.no-algorithm-push
// @version      1.3.1
// @description  将 douyin.com/jingxuan 重定向到 /follow；隐藏左侧栏「精选」「推荐」「AI抖音」「直播」「放映厅」「短剧」「小游戏」；移除搜索栏「猜你想搜」「抖音热点」和视频上方的搜索悬浮栏；视频默认不启动，点击后才播放
// @author       you
// @match        https://www.douyin.com/*
// @match        https://douyin.com/*
// @match        https://live.douyin.com/*
// @run-at       document-start
// @grant        none
// @noframes
// ==/UserScript==
(function () {
  'use strict';
  const FOLLOW_URL = 'https://www.douyin.com/follow';
  const STYLE_ID = 'dy-no-algorithm-push-style';
  const CSS = `
    /* ===== 左侧导航：隐藏「精选」「推荐」「AI抖音」「直播」「放映厅」「短剧」「小游戏」 ===== */
    /* 精确结构：支持 :has() 时把整个 tab 项（图标 + 文字）一起隐藏。
       www.douyin.com 和 live.douyin.com 的导航结构相同；只按 [data-e2e="douyin-navigation"] 这层写，
       它的第 4 层 div 才是单个 tab；#douyin-navigation 比它多 3 层，同样写 4 层会隐藏整个 tab 列表。 */
    [data-e2e="douyin-navigation"] > div > div > div > div:has(.tab-discover),
    [data-e2e="douyin-navigation"] > div > div > div > div:has(.tab-recommend),
    [data-e2e="douyin-navigation"] > div > div > div > div:has([class^="tab-aisearch"]),
    [data-e2e="douyin-navigation"] > div > div > div > div:has(.tab-live),
    [data-e2e="douyin-navigation"] > div > div > div > div:has(.tab-vs),
    [data-e2e="douyin-navigation"] > div > div > div > div:has(.tab-series),
    [data-e2e="douyin-navigation"] > div > div > div > div:has(.tab-microgame) {
      display: none !important;
    }
    /* 兜底：浏览器不支持 :has() 时，至少隐藏带标记的元素 */
    [data-e2e="douyin-navigation"] .tab-discover,
    [data-e2e="douyin-navigation"] .tab-recommend,
    [data-e2e="douyin-navigation"] [class^="tab-aisearch"],
    [data-e2e="douyin-navigation"] .tab-live,
    [data-e2e="douyin-navigation"] .tab-vs,
    [data-e2e="douyin-navigation"] .tab-series,
    [data-e2e="douyin-navigation"] .tab-microgame,
    #douyin-navigation .tab-discover,
    #douyin-navigation .tab-recommend,
    #douyin-navigation [class^="tab-aisearch"],
    #douyin-navigation .tab-live,
    #douyin-navigation .tab-vs,
    #douyin-navigation .tab-series,
    #douyin-navigation .tab-microgame {
      display: none !important;
    }
    /* ===== 搜索栏：移除「猜你想搜」「抖音热点」 ===== */
    /* 标题（紧挨着内容容器的前一个节点） */
    button[data-e2e="searchbar-button"] + div div:has(+ div[data-e2e="search-guess-container"]),
    button[data-e2e="searchbar-button"] + div div:has(+ div[data-e2e="search-hot-container"]) {
      display: none !important;
    }
    /* 内容容器 */
    button[data-e2e="searchbar-button"] + div div[data-e2e="search-guess-container"],
    button[data-e2e="searchbar-button"] + div div[data-e2e="search-hot-container"],
    div[data-e2e="search-guess-container"],
    div[data-e2e="search-hot-container"] {
      display: none !important;
    }
    /* 其他搜索建议浮层：有些版本不再使用 search-guess/search-hot 标记 */
    button[data-e2e="searchbar-button"] + div:has([data-text]) {
      display: none !important;
    }
    /* 顶部搜索框里会跟着视频变化的提示词 / 占位词 */
    #douyin-header div:has(+ input[data-e2e="searchbar-input"]):not(:has(svg)) {
      display: none !important;
    }
    #douyin-header input[data-e2e="searchbar-input"]::placeholder {
      color: transparent !important;
    }
    /* ===== 视频上方的搜索悬浮栏：显示当前视频关键词，诱导搜索 ===== */
    /* 常见于视频左上角；也覆盖视频详情页、笔记页和弹窗播放器。 */
    #slideMode + div,
    .playerContainer .slider-video > div > div:has([data-e2e="searchbar-button"]):not([class*="douyin-player"]),
    .douyin-player > div:has([data-e2e="searchbar-input"]),
    [data-e2e="video-detail"] .video-detail-container > div > div > div:nth-child(2):has(div > input[data-e2e="searchbar-input"]),
    .note-detail-container > div > div:has(> div > div input[data-e2e="searchbar-input"]),
    #douyin-right-container div:has([data-e2e="modal-video-container"]) div:has(> div > input[data-e2e="searchbar-input"]),
    a[href*="related_search"] {
      display: none !important;
    }
  `;
  function injectStyle() {
    const existing = document.getElementById(STYLE_ID);
    if (existing) {
      // 脚本更新后不刷新页面也要换成新规则，避免旧规则继续误伤
      existing.textContent = CSS;
      return;
    }
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = CSS;
    const parent = document.head || document.documentElement;
    if (parent) parent.appendChild(style);
  }
  // document-start 时尽量立刻注入，避免页面绘制后才隐藏导致闪烁
  if (document.documentElement) {
    injectStyle();
  }
  document.addEventListener('DOMContentLoaded', injectStyle, { once: true });
  // ---------------------------------------------------------------------------
  // 1) /jingxuan -> /follow
  // ---------------------------------------------------------------------------
  let redirecting = false;
  function isJingxuanPage() {
    return /^\/jingxuan(?:\/|$)/.test(window.location.pathname);
  }
  function guardRoute() {
    if (redirecting || !isJingxuanPage()) return;
    redirecting = true;
    try {
      window.location.replace(FOLLOW_URL);
    } catch (error) {
      // 极少数嵌入/受限环境会拒绝跳转；重置标记，等下一次路由事件再试
      redirecting = false;
    }
  }
  /**
   * 抖音是 SPA，路由切换通常走 history.pushState/replaceState。
   * 在 document-start 阶段包一层，切到 /jingxuan 时立即改回 /follow。
   */
  function wrapHistoryMethod(methodName) {
    const original = history[methodName];
    if (typeof original !== 'function') return;
    history[methodName] = function patchedHistoryMethod() {
      const result = original.apply(this, arguments);
      // 等当前调用栈结束再判断，避免打断页面自己的路由逻辑
      if (typeof queueMicrotask === 'function') {
        queueMicrotask(guardRoute);
      } else {
        setTimeout(guardRoute, 0);
      }
      return result;
    };
  }
  wrapHistoryMethod('pushState');
  wrapHistoryMethod('replaceState');
  window.addEventListener('popstate', guardRoute, true);
  window.addEventListener('hashchange', guardRoute, true);
  // 点击「精选」链接时直接拦截，避免 SPA 先渲染再跳转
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
      const link = target.closest('a[href]');
      if (!link || link.target === '_blank') return;
      let url;
      try {
        url = new URL(link.href, window.location.href);
      } catch (error) {
        return;
      }
      if (url.origin !== window.location.origin) return;
      if (!/^\/jingxuan(?:\/|$)/.test(url.pathname)) return;
      event.preventDefault();
      event.stopPropagation();
      window.location.replace(FOLLOW_URL);
    },
    true
  );
  // 首次进入 /jingxuan 也立即处理
  guardRoute();
  // ---------------------------------------------------------------------------
  // 2) 隐藏左侧导航项
  // ---------------------------------------------------------------------------
  const NAV_SELECTOR = '#douyin-navigation, [data-e2e="douyin-navigation"]';
  const NAV_LABELS = [
    '精选',
    '推荐',
    'AI抖音',
    '直播',
    '放映厅',
    '短剧',
    '小游戏',
  ];
  function normalizeText(value) {
    return String(value || '')
      .replace(/\s+/g, '')
      .trim();
  }
  function getAriaText(element) {
    return Array.from(element.querySelectorAll('[aria-label]'))
      .map(function (node) {
        return node.getAttribute('aria-label') || '';
      })
      .join(' ');
  }
  /**
   * 判断某个祖先是否已经越过了「单个 tab」，到了包含多个 tab 的列表容器。
   * 不能只看 textContent 长度：有些 tab 的文字在 aria-label 里，textContent 可能是空的。
   */
  function parentLooksLikeTabList(parent, label) {
    const parentText = normalizeText(parent.textContent);
    if (parentText.length > label.length + 2) return true;
    // 一个 tab 内通常只有一个链接；出现多个链接说明到了 tab 列表
    if (parent.querySelectorAll('a[href]').length > 1) return true;
    const guardText = parentText + ' ' + getAriaText(parent);
    // 父节点里出现别的 tab 文字，说明已经越过单个 tab；当前 tab 自己的文字除外。
    return NAV_LABELS.concat(['关注', '朋友', '我的']).some(function (guardLabel) {
      return !label.includes(guardLabel) && guardText.includes(guardLabel);
    });
  }
  /**
   * 旧版本可能因为结构判断错误，把整个 tab 列表标记成隐藏。
   * 这里恢复包含「关注/朋友/我的」或包含多个链接的外层容器。
   */
  function restoreOverHidden() {
    const marked = document.querySelectorAll('[data-dy-no-push-hidden="1"]');
    for (const element of marked) {
      const guardText =
        normalizeText(element.textContent) + ' ' + getAriaText(element);
      const hasGuardedTab = ['关注', '朋友', '我的'].some(function (label) {
        return guardText.includes(label);
      });
      const linkCount = element.querySelectorAll('a[href]').length;
      if (hasGuardedTab || linkCount > 1) {
        element.style.removeProperty('display');
        element.removeAttribute('data-dy-no-push-hidden');
      }
    }
  }
  function hideNavItems() {
    const nav = document.querySelector(NAV_SELECTOR);
    if (!nav) return;
    // 只查导航内部，避免误伤视频标题、评论等区域的同名文字
    const nodes = nav.querySelectorAll(
      'a, button, [role="button"], [class^="tab-"], [class*=" tab-"]'
    );
    for (const node of nodes) {
      if (!node || node.nodeType !== 1) continue;
      if (node.getAttribute('data-dy-no-push-hidden') === '1') continue;
      if (node.closest('[data-dy-no-push-hidden="1"]')) continue;
      const label =
        normalizeText(node.getAttribute('aria-label')) ||
        normalizeText(node.textContent);
      const matched = NAV_LABELS.some(function (target) {
        // 精确匹配；也兼容「精选」后面带一个“新”字角标的情况
        return (
          label === target ||
          (label.startsWith(target) && label.length <= target.length + 2)
        );
      });
      if (!matched) continue;
      // 优先隐藏整个 tab 项；找不到时退回可点击元素
      let item =
        node.closest('[class^="tab-"], [class*=" tab-"]') ||
        node.closest('a, button, [role="button"]') ||
        node;
      // 向上爬 1~4 层，把「图标 + 文字」的外层 tab 项一起隐藏；
      // 一旦父节点像 tab 列表（包含多个链接/其他 tab）就停止，绝不能把整个列表隐藏。
      for (let depth = 0; depth < 4; depth += 1) {
        const parent = item.parentElement;
        if (!parent || parent === nav) break;
        if (parentLooksLikeTabList(parent, label)) break;
        item = parent;
      }
      if (!item || item === nav || !nav.contains(item)) continue;
      item.style.setProperty('display', 'none', 'important');
      item.setAttribute('data-dy-no-push-hidden', '1');
    }
  }
  // ---------------------------------------------------------------------------
  // 3) 搜索栏：移除「猜你想搜」「抖音热点」
  //    CSS 已处理；这里再补一层 JS，用于标题节点不是容器前一个兄弟节点、
  //    或 :has() 不可用的浏览器。
  // ---------------------------------------------------------------------------
  const SEARCH_SECTIONS = [
    { selector: 'div[data-e2e="search-guess-container"]', label: '猜你想搜' },
    { selector: 'div[data-e2e="search-hot-container"]', label: '抖音热点' },
  ];
  function hideSearchSections() {
    for (const section of SEARCH_SECTIONS) {
      const container = document.querySelector(section.selector);
      if (!container) continue;
      container.style.setProperty('display', 'none', 'important');
      // 标题一般紧挨着容器；只在文字确实匹配时隐藏，避免误伤搜索框
      const previous = container.previousElementSibling;
      if (previous && !containsFormControl(previous)) {
        const previousText = normalizeText(previous.textContent);
        if (
          previousText === section.label ||
          (previousText.includes(section.label) &&
            previousText.length <= section.label.length + 6)
        ) {
          previous.style.setProperty('display', 'none', 'important');
        }
      }
      // 有些版本会把「标题 + 内容」包在单独的外层 div 里；整个外层一起隐藏。
      // 但外层如果还包含另一个板块、搜索历史或输入框，就只隐藏当前板块，避免误伤。
      const parent = container.parentElement;
      if (parent && parent !== document.body && !containsFormControl(parent)) {
        const parentText = normalizeText(parent.textContent);
        const otherLabels = ['猜你想搜', '抖音热点', '搜索历史'];
        const hasOtherSection = otherLabels.some(function (other) {
          return other !== section.label && parentText.includes(other);
        });
        if (
          !hasOtherSection &&
          parentText.startsWith(section.label) &&
          parentText.length <= section.label.length + 10
        ) {
          parent.style.setProperty('display', 'none', 'important');
        }
      }
    }
  }
  // 视频上方的搜索悬浮栏（关键词提示）主要由 CSS 隐藏；这里同步处理不依赖 :has()
  // 的简单选择器，保证 related_search 链接和 slideMode 浮层也能被移除。
  const SEARCH_FLOATING_SELECTORS = [
    '#slideMode + div',
    'a[href*="related_search"]',
  ];
  function hideSearchFloatingBars() {
    for (const selector of SEARCH_FLOATING_SELECTORS) {
      for (const element of document.querySelectorAll(selector)) {
        element.style.setProperty('display', 'none', 'important');
      }
    }
  }
  function containsFormControl(element) {
    return !!element.querySelector(
      'input, textarea, [contenteditable="true"], button[data-e2e="searchbar-button"]'
    );
  }
  // ---------------------------------------------------------------------------
  // 4) 视频默认暂停：必须点击视频 / 播放按钮才播放
  //    只在 www.douyin.com、douyin.com 生效；live.douyin.com 是直播，不接管。
  // ---------------------------------------------------------------------------
  const VIDEO_GATE_ENABLED =
    location.hostname === 'www.douyin.com' || location.hostname === 'douyin.com';
  const USER_PLAY_WINDOW = 5000;
  const userPlayUntil = new WeakMap();
  function timestamp() {
    return typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : Date.now();
  }
  function allowVideoPlay(video) {
    if (video) userPlayUntil.set(video, timestamp() + USER_PLAY_WINDOW);
  }
  function isVideoAllowed(video) {
    return timestamp() <= (userPlayUntil.get(video) || 0);
  }
  // 只在“还没真正开始播放”时拦截，避免先播几毫秒再 pause。
  // 站点调用 video.play() 时直接拒绝；用户点过视频后才放行原生 play()。
  const nativeMediaPlay = HTMLMediaElement.prototype.play;
  function createBlockedPlaybackError() {
    if (typeof DOMException === 'function') {
      return new DOMException(
        'Playback is blocked until the video is clicked.',
        'NotAllowedError'
      );
    }
    const error = new Error('Playback is blocked until the video is clicked.');
    error.name = 'NotAllowedError';
    return error;
  }
  function guardMediaPlay() {
    if (!VIDEO_GATE_ENABLED || !(this instanceof HTMLVideoElement) || isVideoAllowed(this)) {
      return nativeMediaPlay.apply(this, arguments);
    }
    prepareVideo(this);
    const blocked = Promise.reject(createBlockedPlaybackError());
    // 站点不处理 play() 的 rejection 时，不要把控制台刷满；调用方仍会拿到 rejected promise
    blocked.catch(function () {});
    return blocked;
  }
  if (VIDEO_GATE_ENABLED && typeof nativeMediaPlay === 'function') {
    HTMLMediaElement.prototype.play = guardMediaPlay;
  }
  // 连 autoplay 属性和属性设置一起拦掉；浏览器在元素插入后可能直接原生自动播放，
  // 仅靠 play 事件再 pause 仍会先出几帧。
  const autoplayDescriptor = Object.getOwnPropertyDescriptor(
    HTMLMediaElement.prototype,
    'autoplay'
  );
  if (VIDEO_GATE_ENABLED && autoplayDescriptor && typeof autoplayDescriptor.get === 'function') {
    try {
      Object.defineProperty(HTMLMediaElement.prototype, 'autoplay', {
        configurable: true,
        enumerable: autoplayDescriptor.enumerable,
        get: function () {
          return this instanceof HTMLVideoElement ? false : autoplayDescriptor.get.call(this);
        },
        set: function (value) {
          if (this instanceof HTMLVideoElement) return;
          if (typeof autoplayDescriptor.set === 'function') {
            autoplayDescriptor.set.call(this, value);
          }
        },
      });
    } catch (error) {
      // 个别浏览器不允许重定义这个属性；保留原生 autoplay，play() 和 MutationObserver 仍会拦截
    }
  }
  const nativeSetAttribute = Element.prototype.setAttribute;
  if (VIDEO_GATE_ENABLED && typeof nativeSetAttribute === 'function') {
    Element.prototype.setAttribute = function (name, value) {
      if (this instanceof HTMLVideoElement && String(name).toLowerCase() === 'autoplay') {
        return;
      }
      return nativeSetAttribute.apply(this, arguments);
    };
  }
  function findVideoFromTarget(target) {
    if (!target || target.nodeType !== 1 || typeof target.closest !== 'function') return null;
    // 点在视频画面上：最常见的情况
    const direct = target.closest('video');
    if (direct) return direct;
    // 点在播放器区域（包括暂停时盖在视频上的播放图标/海报）时，找到该播放器的视频
    const player = target.closest(
      '.xgplayer, .douyin-player, .basicPlayer, [data-e2e="feed-active-video"]'
    );
    if (!player) return null;
    // 评论、分享、点赞等按钮不放行，只放行播放器自己的播放控件
    const control = target.closest(
      'button, a, input, textarea, select, [role="button"], [contenteditable="true"]'
    );
    if (control) {
      const playControl = control.closest(
        '.xgplayer-play, .douyin-player-play, [data-e2e="play"], [data-e2e="video-play"], [aria-label*="播放"]'
      );
      if (!playControl) return null;
    }
    return player.querySelector('video');
  }
  function prepareVideo(video) {
    if (!(video instanceof HTMLVideoElement)) return;
    if (video.dataset.dyClickPlay === '1') return;
    video.dataset.dyClickPlay = '1';
    video.autoplay = false;
    video.removeAttribute('autoplay');
    // 页面可能在扫描前就自动播放了；用户刚点过的视频不要重新暂停。
    // 只在这个视频第一次被接管时暂停，后续扫描不能打断用户主动播放的视频。
    if (!video.paused && !isVideoAllowed(video)) {
      try {
        video.pause();
      } catch (error) {
        // 播放器切换/销毁视频时 pause 可能抛错，忽略即可
      }
    }
  }
  function scanVideos(root) {
    if (!VIDEO_GATE_ENABLED || !root) return;
    if (root.nodeType === 1 && root.tagName === 'VIDEO') {
      prepareVideo(root);
    }
    if (typeof root.querySelectorAll !== 'function') return;
    for (const video of root.querySelectorAll('video')) {
      prepareVideo(video);
    }
  }
  function blockAutoplay(event) {
    if (!VIDEO_GATE_ENABLED) return;
    const video = event.target;
    if (!(video instanceof HTMLVideoElement)) return;
    if (isVideoAllowed(video)) return;
    try {
      video.pause();
    } catch (error) {
      // 忽略播放器切换过程中的异常
    }
  }
  function handleVideoClick(event) {
    if (!VIDEO_GATE_ENABLED) return;
    if (typeof event.button === 'number' && event.button !== 0) return;
    const video = findVideoFromTarget(event.target);
    if (video) allowVideoPlay(video);
  }
  let videoObserver = null;
  function attachVideoObserver() {
    if (!VIDEO_GATE_ENABLED || videoObserver || typeof MutationObserver !== 'function') return;
    const root = document.documentElement;
    if (!root) return;
    videoObserver = new MutationObserver(function (mutations) {
      for (const mutation of mutations) {
        for (const node of mutation.addedNodes) {
          if (node.nodeType !== 1) continue;
          if (
            node.tagName === 'VIDEO' ||
            (typeof node.querySelector === 'function' && node.querySelector('video'))
          ) {
            // 先同步接管，不要等 requestAnimationFrame；否则原生 autoplay 可能先出帧
            scanVideos(node);
            scheduleHide();
            return;
          }
        }
      }
    });
    videoObserver.observe(root, { childList: true, subtree: true });
  }
  // document-start 就挂上，保证页面第一次自动播放也会被拦下。
  // pointerdown 比 click 早，页面如果在 pointerdown 里调 play() 也能先拿到放行标记。
  if (VIDEO_GATE_ENABLED) {
    document.addEventListener('play', blockAutoplay, true);
    document.addEventListener('pointerdown', handleVideoClick, true);
    document.addEventListener('click', handleVideoClick, true);
    // document-start 就接管已存在的视频，并监听之后插入的视频
    attachVideoObserver();
    scanVideos(document);
  }
  // ---------------------------------------------------------------------------
  // 5) 启动 + 轻量兜底
  // ---------------------------------------------------------------------------
  let hideScheduled = false;
  function scheduleHide() {
    if (hideScheduled) return;
    hideScheduled = true;
    const run = function () {
      hideScheduled = false;
      hideNavItems();
      hideSearchSections();
      hideSearchFloatingBars();
      scanVideos(document);
    };
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(run);
    } else {
      setTimeout(run, 16);
    }
  }
  let observedNav = null;
  function attachNavObserver() {
    if (typeof MutationObserver !== 'function') return;
    const nav = document.querySelector(NAV_SELECTOR);
    if (!nav || nav === observedNav) return;
    observedNav = nav;
    const observer = new MutationObserver(scheduleHide);
    observer.observe(nav, { childList: true, subtree: true });
  }
  function applyAll() {
    injectStyle();
    restoreOverHidden();
    hideNavItems();
    hideSearchSections();
    hideSearchFloatingBars();
    scanVideos(document);
    attachNavObserver();
    attachVideoObserver();
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', applyAll, { once: true });
  } else {
    applyAll();
  }
  window.addEventListener('load', applyAll, { once: true });
  // 搜索下拉框是聚焦后才渲染的，聚焦后补一次（CSS 正常时这一步只是兜底）
  document.addEventListener(
    'focusin',
    function () {
      setTimeout(hideSearchSections, 120);
    },
    true
  );
  // SPA 首次渲染 / 登录后才出现导航栏的情况：短时间内重试，稳定后停止
  let attempts = 0;
  const retryTimer = setInterval(function () {
    if (!document.hidden) {
      hideNavItems();
      hideSearchSections();
      hideSearchFloatingBars();
      scanVideos(document);
      attachNavObserver();
    }
    attempts += 1;
    if (attempts >= 20) clearInterval(retryTimer);
  }, 1000);
})();
