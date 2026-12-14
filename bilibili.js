// ==UserScript==
// @name         B站搜索时间过滤（去算法推送）
// @namespace    https://github.com/local/bilibili-search-time-filter
// @version      1.0.9
// @description  搜索自动带上「2009-06-26 ~ 今天 23:59:59」发布时间范围；筛选条新增 B 站原版分类样式的「分区」按钮行（一级 + 二级），请求层注入 tids，绕过前端已下线的分区筛选。
// @match        https://search.bilibili.com/*
// @match        https://www.bilibili.com/*
// @run-at       document-start
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        unsafeWindow
// @noframes
// ==/UserScript==

(() => {
  'use strict';

  // Tampermonkey 用了 @grant 之后脚本跑在沙箱里：window 是沙箱代理，
  // 改 window.fetch / window.XMLHttpRequest 页面根本看不到，必须用 unsafeWindow。
  const PAGE = (typeof unsafeWindow !== 'undefined' && unsafeWindow) ? unsafeWindow : window;

  /*
   * 一、时间过滤
   * B 站搜索支持发布时间参数 pubtime_begin_s / pubtime_end_s（Unix 秒）。
   * 带上之后服务端只返回时间窗内的视频、按关键词相关性排序，
   * 综合页里那些「没搜过也硬推给你」的算法内容自然就没有了。
   *
   * 结束时间取「今天 23:59:59」：每天自动前移，等价于“到现在为止的全部视频”，
   * 只会排除时间戳在未来（预约/首播）的条目，对结果总量几乎没有影响。
   *
   * 注意：B 站接口按 32 位有符号整数处理这两个参数，超过 2147483647（2038-01-19）
   * 会溢出并返回 0 条结果（实测从 2147483648 起就是 0），所以这里做了上限钳制。
   *
   * 搜索页本身是 vue-router 单页应用：页内搜索框走 pushState，路由状态按它自己解析的
   * 地址初始化，只看路由不看 window.location，所以脚本补进 URL 的参数它读不到，
   * 会出现「URL 有参数但筛选不生效」。这时强制整页加载一次让路由从地址栏重新初始化
   * （见 reloadAfterSpaSearch），URL 已经带参数时只触发一次，不会循环刷新。
   *
   * 二、分区过滤
   * B 站前端的“分区筛选”已经下线：筛选条只显示「分区筛选维护升级中，敬请期待」，
   * 而且路由参数校验器里写死了 `case "tids": return !1`，地址栏里的 tids 会被路由
   * 初始化解掉，所以纯 URL 方案无效。但搜索接口本身仍认 tids（单个数字，顶级或子级均可）：
   *   /x/web-interface/search/all/v2?keyword=x&tids=30  →  全部是 VOCALOID·UTAU
   * 因此这里在请求层给搜索接口补 tids：URL 保持干净，页面翻页/排序/切页签都会带上。
   *
   * 界面上把「分区」还原成 B 站原版的两行按钮：一级分区一行（全部分区 + 19 个分区），
   * 选中某个一级分区后再出现二级子分区一行。按钮直接复用页面自己的 vui_button--tab 样式，
   * 插在「更多筛选」展开区里原来那行占位提示的位置，和日期/时长两行的样式保持一致。
   */

  const CONFIG = {
    begin: 1245945600, // 2009-06-26 00:00:00 +08:00，B 站上线日
    paths: new Set(['/all', '/video', '/media', '/bangumi', '/article', '/live']),
    storageKey: 'bili-search-time-filter-enabled',
    tidsKey: 'bili-search-tids',
    searchHost: 'search.bilibili.com',
  };

  // 一级 / 二级分区表（B 站前端内置的那张，tids 单值传顶级或子级都行）
  const REGIONS = [
    { tids: 1, name: '动画', children: [[24, 'MAD·AMV'], [25, 'MMD·3D'], [47, '短片·手书'], [257, '配音'], [210, '模玩·周边'], [86, '特摄'], [253, '动漫杂谈'], [27, '综合']] },
    { tids: 13, name: '番剧', children: [[32, '完结动画'], [33, '连载动画'], [51, '资讯'], [152, '官方延伸']] },
    { tids: 167, name: '国创', children: [[153, '国产动画'], [168, '国产原创相关'], [169, '布袋戏'], [195, '动态漫·广播剧'], [170, '资讯']] },
    { tids: 3, name: '音乐', children: [[28, '原创音乐'], [31, '翻唱'], [59, '演奏'], [30, 'VOCALOID·UTAU'], [29, '音乐现场'], [193, 'MV'], [243, '乐评盘点'], [244, '音乐教学'], [130, '音乐综合']] },
    { tids: 129, name: '舞蹈', children: [[20, '宅舞'], [198, '街舞'], [199, '明星舞蹈'], [200, '国风舞蹈'], [255, '手势·网红舞'], [154, '舞蹈综合'], [156, '舞蹈教程']] },
    { tids: 4, name: '游戏', children: [[17, '单机游戏'], [171, '电子竞技'], [172, '手机游戏'], [65, '网络游戏'], [173, '桌游棋牌'], [121, 'GMV'], [136, '音游'], [19, 'Mugen']] },
    { tids: 36, name: '知识', children: [[201, '科学科普'], [124, '社科·法律·心理'], [228, '人文历史'], [207, '财经商业'], [208, '校园学习'], [209, '职业职场'], [229, '设计·创意'], [122, '野生技能协会']] },
    { tids: 188, name: '科技', children: [[95, '数码'], [230, '软件应用'], [231, '计算机技术'], [232, '科工机械'], [233, '极客DIY']] },
    { tids: 234, name: '运动', children: [[235, '篮球'], [249, '足球'], [164, '健身'], [236, '竞技体育'], [237, '运动文化'], [238, '运动综合']] },
    { tids: 223, name: '汽车', children: [[258, '汽车知识科普'], [227, '购车攻略'], [247, '新能源车'], [245, '赛车'], [246, '改装玩车'], [240, '摩托车'], [248, '房车'], [176, '汽车生活']] },
    { tids: 160, name: '生活', children: [[138, '搞笑'], [254, '亲子'], [250, '出行'], [251, '三农'], [239, '家居房产'], [161, '手工'], [162, '绘画'], [21, '日常']] },
    { tids: 211, name: '美食', children: [[76, '美食制作'], [212, '美食侦探'], [213, '美食测评'], [214, '田园美食'], [215, '美食记录']] },
    { tids: 217, name: '动物圈', children: [[218, '喵星人'], [219, '汪星人'], [222, '小宠异宠'], [221, '野生动物'], [220, '动物二创'], [75, '动物综合']] },
    { tids: 119, name: '鬼畜', children: [[22, '鬼畜调教'], [26, '音MAD'], [126, '人力VOCALOID'], [216, '鬼畜剧场'], [127, '教程演示']] },
    { tids: 155, name: '时尚', children: [[157, '美妆护肤'], [252, '仿妆cos'], [158, '穿搭'], [159, '时尚潮流']] },
    { tids: 202, name: '资讯', children: [[203, '热点'], [204, '环球'], [205, '社会'], [206, '综合']] },
    { tids: 5, name: '娱乐', children: [[241, '娱乐杂谈'], [262, 'CP安利'], [263, '颜值安利'], [242, '粉丝创作'], [264, '娱乐资讯'], [137, '明星综合'], [71, '综艺']] },
    { tids: 181, name: '影视', children: [[182, '影视杂谈'], [183, '影视剪辑'], [260, '影视整活'], [259, 'AI影像'], [85, '小剧场'], [256, '短片'], [184, '预告·资讯'], [261, '影视综合']] },
    { tids: 177, name: '纪录片', children: [[37, '人文·历史'], [178, '科学·探索·自然'], [179, '军事'], [180, '社会·美食·旅行']] },
  ];

  const LOADED_AT = Date.now(); // 用于区分“首屏初始化”和“用户主动搜索”

  // 给注入到页面里的脚本读的分区桥（跨沙箱只靠 sessionStorage 不靠闭包）
  const BRIDGE_KEY = 'bili-stf-tids';

  // 沙箱里改 window.fetch 页面看不到，所以再往页面上下文注入一小段脚本，
  // 直接改页面自己的 fetch / XMLHttpRequest；tids 从 sessionStorage 读。
  function injectPageHook() {
    try {
      sessionStorage.setItem(BRIDGE_KEY, String(currentTids()));
      // 页面每次整页加载都重新计时：nudge 用它判断“这个页面到底自己发过搜索请求没有”
      sessionStorage.removeItem('bili-stf-hit');
    } catch (e) {
      // ignore
    }
    const code = '(' + function () {
      try {
        var KEY = 'bili-stf-tids';
        var HIT = 'bili-stf-hit';
        function getTids() {
          try { return Number(sessionStorage.getItem(KEY)) || 0; } catch (e) { return 0; }
        }
        var RE = /^\/x\/web-interface\/(?:wbi\/)?search\/(?:all|type)(?:\/|$)/;
        function patch(raw) {
          var tids = getTids();
          if (!tids) return raw;
          var url;
          try { url = new URL(String(raw), location.href); } catch (e) { return raw; }
          if (!/(^|\.)bilibili\.com$/.test(url.hostname) || !RE.test(url.pathname)) return raw;
          var existing = url.searchParams.get('tids');
          if (existing && existing !== '0') return raw;
          url.searchParams.set('tids', String(tids));
          // 给沙箱侧留个记号：页面自己已经带着 tids 发过请求了，别再手动催
          try { sessionStorage.setItem(HIT, String(Date.now())); } catch (e) {}
          return url.toString();
        }
        var originalFetch = window.fetch;
        if (typeof originalFetch === 'function') {
          window.fetch = function (input, init) {
            var target = input;
            try {
              if (typeof input === 'string') {
                target = patch(input);
              } else if (input && typeof input.url === 'string') {
                var patched = patch(input.url);
                if (patched !== input.url) target = new Request(patched, input);
              }
            } catch (e) { target = input; }
            return originalFetch.call(window, target, init);
          };
        }
        var xhr = window.XMLHttpRequest && window.XMLHttpRequest.prototype;
        if (xhr && typeof xhr.open === 'function') {
          var originalOpen = xhr.open;
          xhr.open = function (method, url) {
            var target = url;
            try { target = patch(url); } catch (e) {}
            var args = [method, target];
            for (var i = 2; i < arguments.length; i += 1) args.push(arguments[i]);
            return originalOpen.apply(this, args);
          };
        }
      } catch (e) { /* ignore */ }
    }.toString() + ')();';

    const root = document.head || document.documentElement;
    if (!root) return;
    const script = document.createElement('script');
    script.textContent = code;
    root.appendChild(script);
    script.remove();
  }

  // 结束时间 = 今天 23:59:59（本地时区），再钳到 32 位上限，2038 年前一直有效
  function endOfToday() {
    const d = new Date();
    d.setHours(23, 59, 59, 0);
    return Math.min(Math.floor(d.getTime() / 1000), 2147483647);
  }

  const isOn = () => {
    try {
      return GM_getValue(CONFIG.storageKey, true) !== false;
    } catch (e) {
      return true;
    }
  };

  // 给一个搜索 URL 补上时间范围；两个参数都已存在（比如你手动选过范围）就原样返回
  function normalize(raw, base) {
    if (!raw || !isOn()) return raw;
    let url;
    try {
      url = new URL(String(raw), base || location.href);
    } catch (e) {
      return raw;
    }
    if (url.hostname !== CONFIG.searchHost) return raw;
    if (!CONFIG.paths.has(url.pathname.replace(/\/+$/, ''))) return raw;
    if (!url.searchParams.get('keyword')) return raw;
    let changed = false;
    if (!url.searchParams.has('pubtime_begin_s')) {
      url.searchParams.set('pubtime_begin_s', String(CONFIG.begin));
      changed = true;
    }
    if (!url.searchParams.has('pubtime_end_s')) {
      url.searchParams.set('pubtime_end_s', String(endOfToday()));
      changed = true;
    }
    return changed ? url.toString() : raw;
  }

  // 兜底：直接落在搜索页时，第一时间把地址补全并重载（sessionStorage 防死循环）
  function normalizeCurrentPage() {
    if (location.hostname !== CONFIG.searchHost) return;
    const target = normalize(location.href);
    if (target === location.href) return;
    try {
      const key = 'bili-stf:' + target;
      if (sessionStorage.getItem(key)) return; // 已经跳过一次，别再跳
      sessionStorage.setItem(key, '1');
    } catch (e) {
      // 隐私模式等场景忽略
    }
    try {
      location.replace(target);
    } catch (e) {
      // ignore
    }
  }

  // 1) 从首页/视频页顶栏搜索：B 站可能用 window.open 打开搜索页
  function hookWindowOpen() {
    const original = window.open;
    if (typeof original !== 'function') return;
    window.open = function (url, ...rest) {
      let target = url;
      try {
        if (url != null) target = normalize(url);
      } catch (e) {
        // ignore
      }
      return original.call(window, target, ...rest);
    };
  }

  // 2) 顶栏搜索表单提交前塞两个隐藏字段
  function ensureHidden(form, name, value) {
    try {
      if (form.elements && form.elements[name]) return;
    } catch (e) {
      // ignore
    }
    const input = document.createElement('input');
    input.type = 'hidden';
    input.name = name;
    input.value = String(value);
    form.appendChild(input);
  }

  function onFormSubmit(event) {
    const form = event.target;
    if (!form || form.tagName !== 'FORM' || !isOn()) return;
    let action = '';
    try {
      action = form.action || '';
    } catch (e) {
      return;
    }
    if (!action.includes(CONFIG.searchHost)) return;
    if (String(form.method || 'get').toLowerCase() !== 'get') return;
    ensureHidden(form, 'pubtime_begin_s', CONFIG.begin);
    ensureHidden(form, 'pubtime_end_s', endOfToday());
  }

  // 3) 点击分页、热词、相关搜索等链接
  function onClick(event) {
    if (!isOn()) return;
    const start = event.target;
    const anchor = start && start.closest ? start.closest('a[href]') : null;
    if (!anchor) return;
    const fixed = normalize(anchor.href);
    if (fixed !== anchor.href) {
      try {
        anchor.href = fixed;
      } catch (e) {
        // ignore
      }
    }
  }

  // SPA 页内搜索时，路由状态不会读脚本补进 URL 的参数（URL 有、页面不认），
  // 强制整页加载一次让路由从地址栏重新初始化；同一 URL 只重载一次，20 秒内最多 3 次，防循环。
  function reloadAfterSpaSearch(target, raw) {
    if (!target || target === raw) return;
    if (!isOn()) return;
    let url;
    try {
      url = new URL(String(target), location.href);
    } catch (e) {
      return;
    }
    if (url.hostname !== CONFIG.searchHost) return;
    if (!url.searchParams.get('keyword')) return;
    if (Date.now() - LOADED_AT < 1500) return; // 首屏初始化阶段的跳转不算用户搜索
    const id = url.pathname + '?' + url.searchParams.get('keyword');
    try {
      const now = Date.now();
      const guard = JSON.parse(sessionStorage.getItem('bili-stf-reload') || 'null') || {
        at: 0,
        count: 0,
        ids: [],
      };
      if (now - guard.at > 20000) {
        guard.at = now;
        guard.count = 0;
        guard.ids = [];
      }
      if (guard.ids.includes(id) || guard.count >= 3) return;
      guard.ids.push(id);
      guard.count += 1;
      guard.at = now;
      sessionStorage.setItem('bili-stf-reload', JSON.stringify(guard));
    } catch (e) {
      return; // 存储不可用时不刷新，避免死循环
    }
    setTimeout(() => {
      try {
        location.reload();
      } catch (e) {
        // ignore
      }
    }, 0);
  }

  // 4) 搜索页内部若有前端路由跳转，也顺手补参数
  function hookHistory() {
    for (const method of ['pushState', 'replaceState']) {
      const original = history[method];
      if (typeof original !== 'function') continue;
      history[method] = function (state, title, url) {
        let target = url;
        try {
          if (url != null) target = normalize(url);
        } catch (e) {
          // ignore
        }
        const result = original.call(history, state, title, target);
        try {
          reloadAfterSpaSearch(target, url);
        } catch (e) {
          // ignore
        }
        return result;
      };
    }
  }

  // ---------------- 分区过滤：请求层补 tids ----------------

  function currentTids() {
    try {
      const value = Number(GM_getValue(CONFIG.tidsKey, 0));
      return Number.isFinite(value) && value > 0 ? value : 0;
    } catch (e) {
      return 0;
    }
  }

  function regionName(tids) {
    if (!tids) return '全部分区';
    for (const region of REGIONS) {
      if (region.tids === tids) return region.name;
      for (const child of region.children) {
        if (child[0] === tids) return region.name + ' / ' + child[1];
      }
    }
    return '分区 ' + tids;
  }

  // 只处理搜索结果接口（页面客户端请求走 /wbi/ 路径，两种都要覆盖）；hot search / default 等接口不碰
  const SEARCH_API_RE = /^\/x\/web-interface\/(?:wbi\/)?search\/(?:all|type)(?:\/|$)/;

  // 页面自己有没有发过搜索接口请求：用来判断首屏结果是不是服务端直接渲染的
  let clientSearchSeen = false;

  function withTids(raw) {
    const tids = currentTids();
    if (!tids) return raw;
    let url;
    try {
      url = new URL(String(raw), location.href);
    } catch (e) {
      return raw;
    }
    // 有的版本页面把搜索接口发到 api.bilibili.com，有的发到搜索站自己的同源路径，都要覆盖
    if (!/(^|\.)bilibili\.com$/.test(url.hostname) || !SEARCH_API_RE.test(url.pathname)) return raw;
    clientSearchSeen = true;
    const existing = url.searchParams.get('tids');
    if (existing && existing !== '0') return raw; // 页面自己带了有效分区就不动
    url.searchParams.set('tids', String(tids));
    try {
      // 页面（或本脚本的 window 包装）真正补过 tids 就记一笔，避免再点排序催请求
      sessionStorage.setItem('bili-stf-hit', String(Date.now()));
    } catch (e) {
      // ignore
    }
    return url.toString();
  }

  // 页面搜索请求走 fetch 还是 XHR 取决于 B 站版本，两个都拦；必须拦在页面自己的 window 上
  function hookFetch() {
    const original = PAGE.fetch;
    if (typeof original !== 'function') return;
    const RequestCtor = PAGE.Request || Request;
    PAGE.fetch = function (input, init) {
      let target = input;
      try {
        if (typeof input === 'string' || input instanceof URL) {
          target = withTids(input);
        } else if (input && typeof input.url === 'string') {
          const patched = withTids(input.url);
          if (patched !== input.url) target = new RequestCtor(patched, input);
        }
      } catch (e) {
        target = input;
      }
      return original.call(PAGE, target, init);
    };
  }

  function hookXhr() {
    const proto = PAGE.XMLHttpRequest && PAGE.XMLHttpRequest.prototype;
    if (!proto || typeof proto.open !== 'function') return;
    const original = proto.open;
    proto.open = function (method, url, ...rest) {
      let target = url;
      try {
        target = withTids(url);
      } catch (e) {
        // ignore
      }
      return original.call(this, method, target, ...rest);
    };
  }

  // ---------------- 分区选择器（B 站原版分类样式：一级一行 + 二级一行） ----------------

  const REGION_ROWS_ID = 'bili-stf-region-rows';

  function currentRegion() {
    const tids = currentTids();
    if (!tids) return { region: null, child: null };
    for (const region of REGIONS) {
      if (region.tids === tids) return { region, child: null };
      const child = region.children.find((item) => item[0] === tids);
      if (child) return { region, child };
    }
    return { region: null, child: null };
  }

  function makeRegionTab(label, active, onClick) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'vui_button vui_button--tab mt_sm mr_sm' + (active ? ' vui_button--active' : '');
    button.textContent = label;
    button.addEventListener('click', onClick);
    return button;
  }

  function setRegion(tids) {
    const value = Number(tids) || 0;
    try {
      GM_setValue(CONFIG.tidsKey, value);
    } catch (e) {
      // ignore
    }
    try {
      sessionStorage.setItem(BRIDGE_KEY, String(value));
    } catch (e) {
      // ignore
    }
    // 高亮先切过去
    renderedTids = null;
    ensureRegionUi();
    // 不整页重载：整页进去后首屏只渲染服务端结果、页面不一定会重新请求，分区就“不变”。
    // 直接点页面自己的「搜索」按钮，让它发一次客户端搜索，请求会被注入的 hook 补上 tids。
    const button = document.querySelector('.search-header .search-button');
    if (button && typeof button.click === 'function') {
      button.click();
      return;
    }
    const input = document.querySelector('.search-input-el');
    if (input && typeof input.dispatchEvent === 'function') {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, bubbles: true }));
      return;
    }
    try {
      location.reload();
    } catch (e) {
      // ignore
    }
  }

  function buildRegionRows() {
    const { region: selected, child: selectedChild } = currentRegion();

    // 一级分区行：全部分区 + 19 个一级分区
    const topRow = document.createElement('div');
    topRow.className = 'search-condition-row';
    topRow.appendChild(makeRegionTab('全部分区', !selected, () => setRegion(0)));
    for (const region of REGIONS) {
      const active = !!selected && selected.tids === region.tids;
      topRow.appendChild(makeRegionTab(region.name, active, () => setRegion(region.tids)));
    }

    // 二级子分区行：只有选中一级分区后才出现
    const subRow = document.createElement('div');
    subRow.className = 'search-condition-row';
    if (!selected) {
      subRow.style.display = 'none';
    } else {
      subRow.appendChild(
        makeRegionTab('全部' + selected.name, !selectedChild, () => setRegion(selected.tids))
      );
      for (const child of selected.children) {
        const active = !!selectedChild && selectedChild[0] === child[0];
        subRow.appendChild(makeRegionTab(child[1], active, () => setRegion(child[0])));
      }
    }
    return [topRow, subRow];
  }

  let renderedTids = null;

  // 幂等：Vue 重渲染把节点冲掉后，observer 会再补回来；tids 没变就不重建，避免按钮闪烁
  function ensureRegionUi() {
    if (location.hostname !== CONFIG.searchHost) return;
    if (!CONFIG.paths.has(location.pathname.replace(/\/+$/, ''))) return;
    if (!document.body) return;
    const more = document.querySelector('.search-conditions .more-conditions');
    if (!more) return;

    // 官方占位提示「分区筛选维护升级中」已经没有意义，整行收起来
    for (const hint of more.querySelectorAll('.search-channel-item')) {
      if (!hint.textContent || !hint.textContent.includes('分区筛选维护升级中')) continue;
      hint.style.display = 'none';
      const row = hint.closest ? hint.closest('.search-condition-row') : null;
      if (row) row.style.display = 'none';
    }

    const tids = currentTids();
    const existing = document.getElementById(REGION_ROWS_ID);
    if (existing && existing.parentNode === more) {
      if (renderedTids === tids) return;
      const [topRow, subRow] = buildRegionRows();
      existing.textContent = '';
      existing.appendChild(topRow);
      existing.appendChild(subRow);
      renderedTids = tids;
      return;
    }

    const container = document.createElement('div');
    container.id = REGION_ROWS_ID;
    const [topRow, subRow] = buildRegionRows();
    container.appendChild(topRow);
    container.appendChild(subRow);

    // 插在官方占位行原来的位置，保持「排序 / 日期 / 时长 / 分区」的顺序
    const placeholder = more.querySelector('.search-channel-item');
    const placeholderRow =
      placeholder && placeholder.closest ? placeholder.closest('.search-condition-row') : null;
    if (placeholderRow && placeholderRow.parentNode === more) more.insertBefore(container, placeholderRow);
    else more.appendChild(container);
    renderedTids = tids;
  }

  // 首屏若是服务端直接渲染的结果，页面不会自己再请求，注入的 tids 就用不上。
  // 轻点一下排序再切回综合排序，逼页面走一次客户端搜索（请求会被补上 tids）。
  function nudgeClientSearch() {
    if (!currentTids() || clientSearchSeen) return;
    if (location.hostname !== CONFIG.searchHost) return;
    if (!CONFIG.paths.has(location.pathname.replace(/\/+$/, ''))) return;
    // 时间过滤开着时首屏必为空（服务端不渲染结果），页面一定会自己发客户端请求，不用催
    if (isOn()) return;
    // 页面自己已经带着 tids 请求过了，就别再点排序制造额外刷新
    let lastHit = 0;
    try {
      lastHit = Number(sessionStorage.getItem('bili-stf-hit')) || 0;
    } catch (e) {
      // ignore
    }
    if (lastHit && Date.now() - lastHit < 5000) return;
    if (!document.querySelector('.bili-video-card__info--tit')) return; // 没结果就别动
    const findTab = (label) => {
      for (const node of document.querySelectorAll('.search-condition-row .vui_button--tab')) {
        if (node.textContent && node.textContent.includes(label)) return node;
      }
      return null;
    };
    const away = findTab('最多播放');
    const back = findTab('综合排序');
    if (!away || !back) return;
    clientSearchSeen = true; // 一次页面生命周期只逼一次，避免来回触发
    away.click();
    setTimeout(() => {
      back.click();
    }, 800);
  }

  function startRegionUi() {
    const kick = () => {
      ensureRegionUi();
      setTimeout(nudgeClientSearch, 2000);
      if (!document.body) return;
      let pending = false;
      const observer = new MutationObserver(() => {
        if (pending) return;
        pending = true;
        setTimeout(() => {
          pending = false;
          ensureRegionUi();
        }, 200);
      });
      observer.observe(document.body, { childList: true, subtree: true });
      setInterval(ensureRegionUi, 2500);
    };
    // 等 Vue 把服务端渲染的筛选条 hydrate 完再插，避免水合阶段节点被整体重绘
    const begin = () => setTimeout(kick, 600);
    if (document.body) begin();
    else document.addEventListener('DOMContentLoaded', begin, { once: true });
  }

  // ---------------- 启动 ----------------

  // 请求层补 tids 必须赶在页面发第一个搜索请求之前：先注入页面脚本（主），再用 unsafeWindow 兜底
  injectPageHook();
  hookFetch();
  hookXhr();

  normalizeCurrentPage();
  hookHistory();
  hookWindowOpen();
  document.addEventListener('click', onClick, true);
  document.addEventListener('submit', onFormSubmit, true);
  startRegionUi();

  if (typeof GM_registerMenuCommand === 'function') {
    GM_registerMenuCommand(
      '时间过滤：' + (isOn() ? '开' : '关') + '（点击切换）',
      () => {
        try {
          GM_setValue(CONFIG.storageKey, !isOn());
        } catch (e) {
          // ignore
        }
        location.reload();
      }
    );

    const tids = currentTids();
    GM_registerMenuCommand(
      tids ? '分区筛选：' + regionName(tids) + '（点击清除）' : '分区筛选：全部分区',
      () => {
        try {
          GM_setValue(CONFIG.tidsKey, 0);
        } catch (e) {
          // ignore
        }
        try {
          sessionStorage.setItem(BRIDGE_KEY, '0');
        } catch (e) {
          // ignore
        }
        location.reload();
      }
    );
  }
})();
