/**
 * Admin app shell — persistent nav + iframe content, hash routing with history support.
 */
window.AdminShell = (function () {
  const PAGE_FILES = window.AdminEmbed?.PAGE_FILES || {
    'social-activity-admin': 'social-activity-admin.html',
    'heartpick-live': 'index.html',
    'heartpick-history': 'heartpick-history.html',
    'member-manage': 'member-manage.html',
    'member-benefits': 'member-benefits.html',
    'member-verify': 'member-admin.html',
    'assessment-interests': 'assessment-interests.html',
    'tuesday-match-admin': 'tuesday-match-admin.html',
    'admin-users': 'admin-users.html',
    'admin-roles': 'admin-roles.html',
  };
  const DEFAULT_PAGE = 'member-manage';
  const DEFAULT_MEMBER_TAB = 'dashboard';

  function defaultMemberManageHash() {
    const tab = window.AdminPermissions?.firstMemberManageTab?.()
      || (window.AdminPermissions?.canMemberManageTab?.('members') ? 'members' : DEFAULT_MEMBER_TAB);
    return `${DEFAULT_PAGE}?tab=${tab}`;
  }
  /** Bump when iframe page assets change — forces pool reload on next visit */
  const PAGE_ASSET_VERSION = {
    'member-manage': '20261106-auth2',
    'admin-users': '20260709-rbac-v4',
    'admin-roles': '20260709-pool-multifilter',
    'social-activity-admin': '20260729-preview-cover',
    'tuesday-match-admin': '20260719-score-config-sync',
    'heartpick-live': '20261106-auth2',
    'heartpick-history': '20260716-event-status',
  };

  let frame = null;
  let loadingEl = null;
  let wrapEl = null;
  let loadingTimer = null;
  let currentPage = '';
  let overlayActive = false;
  let memberPanelActive = false;
  let savedFrameHeight = null;
  let shellBuildStamp = '';
  /** @type {Map<string, HTMLIFrameElement>} */
  const framePool = new Map();
  let shellHeroEl = null;
  let shellToolbarEl = null;
  let shellChromeBound = false;
  let shellChromeResizeRaf = 0;
  let shellChromeScrollRaf = 0;
  let shellHeroHeight = 0;
  let shellNavHeight = 0;
  let chromeCollapsed = false;
  let lastFrameScrollY = 0;
  let chromeLockUntil = 0;
  const CHROME_COLLAPSE_Y = 48;
  const CHROME_EXPAND_Y = 12;
  const CHROME_LOCK_MS = 260;
  /** 长列表页：禁用 hero/nav 折叠，避免 iframe 高度变化引发菜单抖动 */
  const CHROME_STATIC_PAGES = new Set([
    'assessment-interests',
    'tuesday-match-admin',
    'member-verify',
    'social-activity-admin',
  ]);

  function $(id) {
    return document.getElementById(id);
  }

  function roundShellPx(n) {
    return Math.round(Number(n) || 0);
  }

  function captureShellHeroHeight() {
    if (!shellHeroEl) return 0;
    document.body.classList.remove('is-chrome-collapsed');
    shellHeroEl.style.height = 'auto';
    const h = roundShellPx(shellHeroEl.offsetHeight);
    shellHeroEl.style.height = '';
    if (h > 0) {
      shellHeroHeight = h;
      document.documentElement.style.setProperty('--mq-shell-hero-height', `${h}px`);
    }
    return shellHeroHeight;
  }

  function measureShellNavHeight() {
    if (!shellToolbarEl) return shellNavHeight || 52;
    const h = roundShellPx(shellToolbarEl.offsetHeight) || 52;
    if (h === shellNavHeight) return shellNavHeight;
    shellNavHeight = h;
    document.documentElement.style.setProperty('--mq-shell-nav-height', `${h}px`);
    return shellNavHeight;
  }

  function bindShellNavResizeObserver() {
    if (!shellToolbarEl || typeof ResizeObserver === 'undefined') return;
    if (shellToolbarEl.__mqNavResizeObs) return;
    shellToolbarEl.__mqNavResizeObs = true;
    const obs = new ResizeObserver(() => {
      measureShellNavHeight();
    });
    obs.observe(shellToolbarEl);
  }

  function isChromeStaticPage(pageId) {
    return CHROME_STATIC_PAGES.has(pageId || currentPage);
  }

  function syncChromeStaticMode(pageId) {
    document.body.classList.toggle('is-chrome-static', isChromeStaticPage(pageId));
  }

  function applyChromeCollapsed(collapsed) {
    if (isChromeStaticPage()) {
      collapsed = false;
    }
    if (chromeCollapsed === collapsed) return;
    if (Date.now() < chromeLockUntil) return;
    chromeCollapsed = collapsed;
    chromeLockUntil = Date.now() + CHROME_LOCK_MS;
    document.body.classList.toggle('is-chrome-collapsed', collapsed);
  }

  function remeasureShellChrome() {
    shellHeroHeight = 0;
    captureShellHeroHeight();
    measureShellNavHeight();
    syncShellChromeFromScrollNow();
  }

  function resetShellChromeScroll() {
    chromeCollapsed = false;
    lastFrameScrollY = 0;
    chromeLockUntil = 0;
    document.body.classList.remove('is-chrome-collapsed');
    measureShellNavHeight();
    if (!shellHeroHeight) captureShellHeroHeight();
  }

  function queueShellChromeResize() {
    if (overlayActive) return;
    if (shellChromeResizeRaf) return;
    shellChromeResizeRaf = requestAnimationFrame(() => {
      shellChromeResizeRaf = 0;
      remeasureShellChrome();
    });
  }

  function getFrameScrollY() {
    if (!frame?.contentWindow) return 0;
    try {
      return roundShellPx(frame.contentWindow.scrollY || 0);
    } catch (_) {
      return 0;
    }
  }

  function syncShellChromeFromScrollNow() {
    if (isChromeStaticPage()) {
      if (chromeCollapsed) applyChromeCollapsed(false);
      return;
    }
    if (Date.now() < chromeLockUntil) return;

    const y = getFrameScrollY();
    lastFrameScrollY = y;

    if (y <= CHROME_EXPAND_Y) {
      applyChromeCollapsed(false);
    } else if (y >= CHROME_COLLAPSE_Y) {
      applyChromeCollapsed(true);
    }
  }

  function syncShellChromeFromScroll() {
    if (shellChromeScrollRaf) return;
    shellChromeScrollRaf = requestAnimationFrame(() => {
      shellChromeScrollRaf = 0;
      syncShellChromeFromScrollNow();
    });
  }

  function bindFrameScrollChrome(iframe) {
    if (!iframe) return;
    try {
      const win = iframe.contentWindow;
      if (!win || win.__mqShellChromeScroll) return;
      win.__mqShellChromeScroll = true;
      win.addEventListener('scroll', syncShellChromeFromScroll, { passive: true });
    } catch (_) {}
  }

  function bindShellChromeScroll() {
    if (shellChromeBound) return;
    shellChromeBound = true;
    shellToolbarEl = document.querySelector('.asb-topbar');
    bindShellNavResizeObserver();
    window.addEventListener('scroll', () => {
      if (window.scrollY !== 0) window.scrollTo(0, 0);
    }, { passive: true });
    framePool.forEach(bindFrameScrollChrome);
  }

  function parseHash() {
    const raw = (location.hash || '').replace(/^#/, '');
    if (!raw) return { page: DEFAULT_PAGE, query: '' };
    const qIdx = raw.indexOf('?');
    const page = qIdx >= 0 ? raw.slice(0, qIdx) : raw;
    const query = qIdx >= 0 ? raw.slice(qIdx + 1) : '';
    return { page: PAGE_FILES[page] ? page : DEFAULT_PAGE, query };
  }

  function buildHash(pageId, queryString) {
    const qs = (queryString || '').replace(/^\?/, '');
    return `#${pageId}${qs ? `?${qs}` : ''}`;
  }

  function buildIframeSrc(pageId, queryString) {
    const file = PAGE_FILES[pageId];
    if (!file) return 'about:blank';
    const params = new URLSearchParams(queryString || '');
    params.set('embed', '1');
    if (shellBuildStamp) params.set('_b', shellBuildStamp);
    const assetVer = PAGE_ASSET_VERSION[pageId];
    if (assetVer) params.set('_v', assetVer);
    return `${file}?${params.toString()}`;
  }

  function clearFramePool() {
    framePool.forEach((iframe) => iframe.remove());
    framePool.clear();
    frame = null;
  }

  async function resolveShellBuildStamp() {
    try {
      const res = await fetch('/BUILD_INFO.json', { cache: 'no-store' });
      if (!res.ok) return '';
      const info = await res.json().catch(() => ({}));
      return String(info.buildStamp || info.buildDateDisplay || '').trim();
    } catch {
      return '';
    }
  }

  function setActivePage(pageId) {
    currentPage = pageId;
    document.body.dataset.adminPage = pageId;
    syncChromeStaticMode(pageId);
    if (isChromeStaticPage(pageId)) {
      resetShellChromeScroll();
    }
    window.AdminNav?.setActivePage?.(pageId);
  }

  function showLoading() {
    if (!loadingEl) return;
    clearTimeout(loadingTimer);
    loadingTimer = setTimeout(() => {
      loadingEl.classList.add('is-visible');
      wrapEl?.classList.add('is-loading');
    }, 80);
  }

  function hideLoading() {
    clearTimeout(loadingTimer);
    loadingEl?.classList.remove('is-visible');
    wrapEl?.classList.remove('is-loading');
  }

  function getFrameViewportHeight() {
    if (!wrapEl) return 600;
    const top = wrapEl.getBoundingClientRect().top;
    return Math.max(320, window.innerHeight - top - 16);
  }

  function scrollActiveFrameToTop() {
    if (!frame?.contentWindow) return;
    try {
      frame.contentWindow.scrollTo(0, 0);
    } catch (_) {}
  }

  function scrollShellToTop() {
    window.scrollTo(0, 0);
    scrollActiveFrameToTop();
    resetShellChromeScroll();
  }

  function applyFrameViewportHeight() {
    if (!frame || overlayActive) return;
    frame.style.height = '100%';
  }

  function onChildFrameLoad(iframe) {
    bindFrameScrollChrome(iframe);
    if (iframe !== frame) return;
    hideLoading();
    window.AdminNav?.refreshBadges?.();
    scrollActiveFrameToTop();
    resetShellChromeScroll();
    if (!overlayActive) applyFrameViewportHeight();
  }

  function getOrCreateFrame(pageId) {
    const existing = framePool.get(pageId);
    if (existing) return existing;
    const iframe = document.createElement('iframe');
    iframe.className = 'mq-admin-frame';
    iframe.title = '管理内容';
    iframe.dataset.pageId = pageId;
    iframe.addEventListener('load', () => onChildFrameLoad(iframe));
    wrapEl?.appendChild(iframe);
    framePool.set(pageId, iframe);
    return iframe;
  }

  function activateFrame(pageId) {
    framePool.forEach((iframe, id) => {
      const active = id === pageId;
      iframe.hidden = !active;
      iframe.classList.toggle('is-active', active);
    });
    frame = framePool.get(pageId) || null;
  }

  function requestCloseMemberPanel() {
    const memberFrame = framePool.get('member-manage');
    if (!memberFrame?.contentWindow) return;
    try {
      memberFrame.contentWindow.postMessage({ type: 'mq-close-member-panel' }, '*');
    } catch (_) {}
    memberPanelActive = false;
    clearDrawerMetrics();
  }

  function requestApplyMemberDeepLink(queryString) {
    const memberFrame = framePool.get('member-manage');
    if (!memberFrame?.contentWindow) return;
    try {
      memberFrame.contentWindow.postMessage({
        type: 'mq-apply-member-deeplink',
        query: queryString || '',
      }, '*');
    } catch (_) {}
  }

  function normalizePageRoute(pageId, queryString) {
    if (pageId === 'member-benefits') {
      const params = new URLSearchParams(queryString || '');
      params.set('tab', 'benefits');
      return { pageId: 'member-manage', queryString: params.toString() };
    }
    if (pageId === 'member-manage') {
      const params = new URLSearchParams(queryString || '');
      const defaultTab = window.AdminPermissions?.firstMemberManageTab?.() || 'members';
      if (!params.get('tab') && !params.get('member') && !params.get('memberId') && !params.get('phone')) {
        params.set('tab', defaultTab);
      } else if (params.get('tab') && !window.AdminPermissions?.canMemberManageTab?.(params.get('tab'))) {
        params.set('tab', defaultTab);
      }
      return { pageId, queryString: params.toString() };
    }
    return { pageId, queryString: queryString || '' };
  }

  function memberDeepLinkQuery(queryString) {
    const params = new URLSearchParams(queryString || '');
    return !!(params.get('member') || params.get('memberId') || params.get('phone') || params.get('tab'));
  }

  function loadFrame(pageId, queryString, { pushHash = false } = {}) {
    if (!wrapEl) return;
    const allowed = guardPageAccess(pageId);
    if (!allowed) return;
    pageId = allowed;
    ({ pageId, queryString } = normalizePageRoute(pageId, queryString));
    if (currentPage === 'member-manage' && pageId !== 'member-manage') {
      requestCloseMemberPanel();
      if (overlayActive) setOverlay(false);
    }
    const src = buildIframeSrc(pageId, queryString);
    if (pushHash) {
      const nextHash = buildHash(pageId, queryString);
      if (location.hash !== nextHash) {
        location.hash = nextHash;
        return;
      }
    }
    setActivePage(pageId);
    const iframe = getOrCreateFrame(pageId);
    activateFrame(pageId);
    scrollShellToTop();
    const currentSrc = iframe.getAttribute('src') || '';
    const needsReload = !currentSrc || currentSrc === 'about:blank' || currentSrc !== src;
    if (needsReload) {
      showLoading();
      iframe.src = src;
    } else {
      hideLoading();
      if (pageId === 'member-manage' && memberDeepLinkQuery(queryString)) {
        requestApplyMemberDeepLink(queryString);
      }
      if (!overlayActive) applyFrameViewportHeight();
    }
  }

  function firstAllowedPage() {
    const groups = window.AdminNav?.GROUPS || [];
    for (const group of groups) {
      for (const item of group.items) {
        if (window.AdminPermissions?.canNav?.(item.id)) return item.id;
      }
    }
    return null;
  }

  function guardPageAccess(pageId) {
    if (window.AdminPermissions?.canNav?.(pageId)) return pageId;
    return firstAllowedPage();
  }

  function navigate(pageId, queryString) {
    if (!PAGE_FILES[pageId]) return;
    const allowed = guardPageAccess(pageId);
    if (!allowed) return;
    if (allowed !== pageId) {
      const nextHash = buildHash(allowed, '');
      if (location.hash !== nextHash) {
        location.hash = nextHash;
      } else {
        loadFrame(allowed, '');
      }
      return;
    }
    const nextHash = buildHash(pageId, queryString);
    if (location.hash !== nextHash) {
      location.hash = nextHash;
    } else {
      loadFrame(pageId, queryString);
    }
  }

  function navigateUrl(href) {
    try {
      const u = new URL(href, location.href);
      const file = u.pathname.split('/').pop() || '';
      const pageId = Object.entries(PAGE_FILES).find(([, f]) => f === file)?.[0];
      if (!pageId) {
        if (frame) frame.src = href;
        return;
      }
      u.searchParams.delete('embed');
      u.searchParams.delete('standalone');
      navigate(pageId, u.searchParams.toString());
    } catch {
      if (frame) frame.src = href;
    }
  }

  /** Keep iframe at viewport height; inner page scrolls inside iframe (no shell page stretch). */
  function resizeFrame(_height) {
    applyFrameViewportHeight();
  }

  function syncIframeOverlayClass(active) {
    framePool.forEach((iframe) => {
      try {
        const doc = iframe.contentWindow?.document;
        doc?.documentElement?.classList.toggle('mq-shell-child-overlay', active);
        doc?.body?.classList.toggle('mq-shell-child-overlay', active);
      } catch (_) {}
    });
  }

  function getFrameVisibleMetrics() {
    if (!frame) return null;
    const rect = frame.getBoundingClientRect();
    const vh = window.innerHeight;
    const offsetTop = Math.max(0, -rect.top);
    const visibleHeight = Math.max(
      280,
      Math.min(rect.height, Math.min(rect.bottom, vh) - Math.max(rect.top, 0)),
    );
    return { offsetTop, visibleHeight };
  }

  function syncDrawerMetrics() {
    if (!frame || !overlayActive) return;
    const metrics = getFrameVisibleMetrics();
    if (!metrics) return;
    try {
      frame.contentWindow?.postMessage({ type: 'mq-embed-drawer-metrics', ...metrics }, '*');
    } catch (_) {}
  }

  function clearDrawerMetrics() {
    if (!frame) return;
    try {
      frame.contentWindow?.postMessage({ type: 'mq-embed-drawer-metrics', offsetTop: 0, visibleHeight: 0 }, '*');
    } catch (_) {}
  }

  function postMemberPanelMetrics() {
    if (!frame) return;
    const metrics = getFrameVisibleMetrics();
    if (!metrics) return;
    try {
      frame.contentWindow?.postMessage({ type: 'mq-embed-drawer-metrics', ...metrics }, '*');
    } catch (_) {}
  }

  function bindMemberPanelMessages() {
    window.addEventListener('message', (e) => {
      if (e.source !== frame?.contentWindow) return;
      if (e.data?.type === 'mq-member-panel-open') {
        memberPanelActive = true;
        postMemberPanelMetrics();
        return;
      }
      if (e.data?.type === 'mq-member-panel-close') {
        memberPanelActive = false;
        clearDrawerMetrics();
      }
    });
    window.addEventListener('scroll', () => {
      if (memberPanelActive) postMemberPanelMetrics();
    }, { passive: true });
    window.addEventListener('resize', () => {
      if (memberPanelActive) postMemberPanelMetrics();
    });
  }

  /** Drawer open: lock shell scroll; clamp iframe to visible height so fixed overlays align. */
  function setOverlay(active) {
    if (!frame) return;
    if (active === overlayActive) return;
    overlayActive = active;

    document.documentElement.classList.toggle('mq-shell-overlay-open', active);
    document.body.classList.toggle('mq-shell-overlay-open', active);
    syncIframeOverlayClass(active);

    if (active) {
      const metrics = getFrameVisibleMetrics();
      if (metrics?.visibleHeight) {
        savedFrameHeight = frame.style.height || '';
        frame.style.height = `${metrics.visibleHeight}px`;
      }
      syncDrawerMetrics();
    } else {
      if (savedFrameHeight != null) {
        frame.style.height = savedFrameHeight;
        savedFrameHeight = null;
      }
      clearDrawerMetrics();
      requestAnimationFrame(() => {
        if (!overlayActive && frame) applyFrameViewportHeight();
      });
    }
  }

  function isShellAuthed() {
    return document.body.classList.contains('is-shell-authed');
  }

  const ROLE_LABEL = {
    super_admin: '超级管理员',
    admin: '管理员',
    staff: '员工',
    readonly: '只读',
    legacy_pin: 'PIN',
  };

  function syncUserBar(authed) {
    const bar = $('shellUserBar');
    if (!bar) return;
    if (!authed) {
      bar.hidden = true;
      return;
    }
    const user = AdminAuthSession.getUser();
    const nameEl = $('shellUserName');
    const roleEl = $('shellUserRole');
    if (nameEl) {
      nameEl.textContent = user?.displayName || user?.username || '已登录';
    }
    if (roleEl) {
      const role = ROLE_LABEL[user?.role] || user?.role || '';
      roleEl.textContent = role;
      roleEl.hidden = !role;
    }
    bar.hidden = false;
  }

  function shellLogout() {
    if (!confirm('确定要退出登录吗？')) return;
    AdminAuthSession.logout();
    if (window.AdminPinSession?.clearPin) AdminPinSession.clearPin();
    clearFramePool();
    currentPage = '';
    window.AdminNav?.refreshNav?.();
    document.body.classList.remove('is-chrome-collapsed');
    chromeCollapsed = false;
    if (typeof resetShellChromeScroll === 'function') resetShellChromeScroll();
    window.scrollTo(0, 0);
    setShellAuthed(false);
    const pass = $('shellPassInput');
    const user = $('shellUserInput');
    const errEl = $('shellLoginError');
    if (pass) pass.value = '';
    if (errEl) errEl.textContent = '';
    if (user) {
      user.focus();
    }
  }

  function setShellAuthed(authed) {
    document.body.classList.toggle('is-shell-authed', authed);
    const gate = $('shellLoginGate');
    const app = $('shellApp');
    if (gate) {
      if (authed) gate.setAttribute('hidden', '');
      else gate.removeAttribute('hidden');
    }
    if (app) {
      if (authed) app.removeAttribute('hidden');
      else app.setAttribute('hidden', '');
    }
    syncUserBar(authed);
  }

  async function tryRestoreShellSession() {
    const ok = await AdminAuthSession.tryRestoreSession(async (token) => {
      const base = MemberAPI.getBase();
      const res = await fetch(`${base}/api/auth/admin/session`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'session');
      return json;
    });
    if (ok) {
      setShellAuthed(true);
      window.AdminNav?.refreshNav?.();
      return true;
    }
    AdminAuthSession.clearSession();

    if (window.AdminPinSession?.tryRestoreSession) {
      const pinOk = await AdminPinSession.tryRestoreSession(async (pin) => {
        const base = MemberAPI.getBase();
        const res = await fetch(`${base}/api/auth/admin/session`, {
          headers: { 'X-Admin-Pin': pin },
        });
        if (!res.ok) {
          const json = await res.json().catch(() => ({}));
          throw new Error(json.error || 'pin');
        }
        const json = await res.json().catch(() => ({}));
        if (json.user) {
          AdminAuthSession.saveSession({
            token: '',
            user: json.user,
            expiresIn: json.expiresIn || 28800,
          });
        }
      });
      if (pinOk) {
        setShellAuthed(true);
        window.AdminNav?.refreshNav?.();
        return true;
      }
    }

    setShellAuthed(false);
    return false;
  }

  async function shellPinLogin(pin) {
    const base = MemberAPI.getBase();
    const res = await fetch(`${base}/api/auth/admin/session`, {
      headers: { 'X-Admin-Pin': pin },
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(json.error || 'PIN 无效');
    }
    if (window.AdminPinSession?.savePin) AdminPinSession.savePin(pin);
    AdminAuthSession.saveSession({
      token: '',
      user: json.user || { displayName: 'PIN 登录', role: 'legacy_pin', username: 'pin' },
      expiresIn: json.expiresIn || 28800,
    });
  }

  async function shellAccountLogin() {
    const userInput = $('shellUserInput');
    const passInput = $('shellPassInput');
    const errEl = $('shellLoginError');
    const username = userInput?.value?.trim() || '';
    const password = passInput?.value || '';
    if (!password) {
      if (errEl) errEl.textContent = username ? '请输入密码' : '请输入账号和密码';
      return;
    }
    if (errEl) errEl.textContent = '';
    try {
      if (username) {
        await AdminAuthSession.login(username, password);
      } else {
        await shellPinLogin(password);
      }
      startShellApp();
      window.AdminNav?.refreshNav?.();
      window.AdminNav?.refreshBadges?.();
    } catch (e) {
      // 账号登录失败时，若密码像 PIN，再尝试 PIN（兼容习惯）
      if (username && password && !/\s/.test(password) && password.length <= 12) {
        try {
          await shellPinLogin(password);
          startShellApp();
          window.AdminNav?.refreshNav?.();
          window.AdminNav?.refreshBadges?.();
          return;
        } catch (_) { /* fall through */ }
      }
      if (errEl) errEl.textContent = e.message || '登录失败';
    }
  }

  function bindShellLoginGate() {
    $('shellLoginBtn')?.addEventListener('click', shellAccountLogin);
    $('shellPassInput')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') shellAccountLogin();
    });
    $('shellLogoutBtn')?.addEventListener('click', shellLogout);
  }

  function startShellApp() {
    setShellAuthed(true);
    window.AdminNav?.refreshNav?.();
    if (!location.hash || location.hash === '#') {
      history.replaceState(null, '', `${location.pathname}${location.search}#${defaultMemberManageHash()}`);
    }
    onHashChange();
  }

  function onHashChange() {
    if (!isShellAuthed()) return;
    let { page, query } = parseHash();
    if (page === 'heartpick-live') {
      const params = new URLSearchParams(query || '');
      if (!params.get('event')) {
        const ev = window.HeartPickAPI?.resolveDefaultHeartpickEventId?.();
        if (ev) {
          params.set('event', ev);
          query = params.toString();
          const nextHash = buildHash(page, query);
          if (location.hash !== nextHash) {
            history.replaceState(null, '', `${location.pathname}${location.search}${nextHash}`);
            loadFrame(page, query);
            return;
          }
        }
      }
    }
    loadFrame(page, query);
  }

  function resolveHeartpickEventQuery() {
    try {
      if (frame?.src) {
        const ev = new URL(frame.src, location.href).searchParams.get('event');
        if (ev) return `event=${encodeURIComponent(ev)}`;
      }
    } catch (_) {}
    const hash = parseHash();
    if (hash.page === 'heartpick-live' && hash.query) {
      const ev = new URLSearchParams(hash.query).get('event');
      if (ev) return `event=${encodeURIComponent(ev)}`;
    }
    const event = window.HeartPickAPI?.resolveDefaultHeartpickEventId?.()
      || window.HeartPickAPI?.getAdminLastEvent?.();
    return event ? `event=${encodeURIComponent(event)}` : '';
  }

  function bindNav() {
    document.getElementById('adminNavMount')?.addEventListener('click', (e) => {
      const link = e.target.closest('a[data-nav]');
      if (!link || link.classList.contains('is-external')) return;
      e.preventDefault();
      const pageId = link.dataset.nav;
      if (!pageId || pageId === currentPage) return;
      const query = pageId === 'heartpick-live' ? resolveHeartpickEventQuery() : '';
      navigate(pageId, query);
    });
  }

  function ensureDefaultHash() {
    if (!location.hash || location.hash === '#') {
      history.replaceState(null, '', `${location.pathname}${location.search}#${defaultMemberManageHash()}`);
    }
  }

  function init() {
    ensureDefaultHash();

    const legacy = $('adminFrame');
    if (legacy) legacy.remove();

    loadingEl = $('adminFrameLoading');
    wrapEl = $('adminFrameWrap');
    if (!wrapEl) return;

    window.addEventListener('hashchange', onHashChange);
    window.addEventListener('resize', () => {
      if (overlayActive) {
        const metrics = getFrameVisibleMetrics();
        if (metrics?.visibleHeight && frame) {
          frame.style.height = `${metrics.visibleHeight}px`;
        }
        syncDrawerMetrics();
        return;
      }
      queueShellChromeResize();
      applyFrameViewportHeight();
    });

    bindShellChromeScroll();
    bindNav();
    bindMemberPanelMessages();
    bindShellLoginGate();
    resolveShellBuildStamp().then(async (stamp) => {
      shellBuildStamp = stamp;
      const prev = sessionStorage.getItem('mq_shell_build');
      if (stamp && prev && prev !== stamp) {
        clearFramePool();
      }
      if (stamp) sessionStorage.setItem('mq_shell_build', stamp);
      const authed = await tryRestoreShellSession();
      if (authed) {
        startShellApp();
      } else {
        setShellAuthed(false);
        $('shellUserInput')?.focus();
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  return {
    isShell: () => true,
    navigate,
    navigateUrl,
    resizeFrame,
    setOverlay,
    syncDrawerMetrics,
    parseHash,
    queueShellChromeResize,
    PAGE_FILES,
  };
})();
