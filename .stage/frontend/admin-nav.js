/**
 * Unified admin navigation — single source of truth for all backend pages.
 * Mount: <div id="adminNavMount"></div>
 * Active page: <body data-admin-page="member-manage">
 */
window.AdminNav = (function () {
  const INTERESTS_SEEN_KEY = 'mq_dash_interests_seen_at';
  const HEARTPICK_HISTORY_SEEN_KEY = 'heartpick_history_seen_at';
  const BADGE_POLL_MS = 60000;

  const BADGE_IDS = {
    heartpick: 'badgeNavHeartpick',
    heartpickHistory: 'badgeNavHeartpickHistory',
    dates: 'badgeNavDates',
    interests: 'badgeNavInterests',
  };

  const GROUPS = [
    {
      label: '社交',
      items: [
        { id: 'social-activity-admin', href: 'social-activity-admin.html', label: '活动管理' },
      ],
    },
    {
      label: '心动互选',
      items: [
        { id: 'heartpick-live', href: 'index.html', label: '现场后台', preserveEvent: true, badge: 'heartpick' },
        { id: 'heartpick-history', href: 'heartpick-history.html', label: '历史记录', badge: 'heartpickHistory' },
      ],
    },
    {
      label: '会员',
      items: [
        { id: 'member-manage', href: 'member-manage.html', label: '管理平台', badge: 'dates' },
        { id: 'member-verify', href: 'member-admin.html', label: '现场验码' },
        {
          id: 'assessment-interests',
          href: 'assessment-interests.html',
          label: '测评意向',
          badge: 'interests',
        },
        { id: 'tuesday-match-admin', href: 'tuesday-match-admin.html', label: '周五专场' },
      ],
    },
    {
      label: '系统管理',
      items: [
        { id: 'admin-users', href: 'admin-users.html', label: '账号管理' },
        { id: 'admin-roles', href: 'admin-roles.html', label: '角色管理' },
      ],
    },
  ];

  let badgeTimer = null;
  let mountedPage = '';

  function isShellHost() {
    return !!(window.AdminShell?.isShell?.() || document.getElementById('shellApp'));
  }

  function isEmbedChild() {
    return !!window.AdminEmbed?.isEmbed?.() && !isShellHost() && window.parent !== window;
  }

  /** Nav badges live in the shell document when this page is an embed iframe. */
  function navDocument() {
    if (isEmbedChild()) {
      try {
        if (window.parent.document.getElementById('adminGlobalNav')) {
          return window.parent.document;
        }
      } catch (_) {}
    }
    return document;
  }

  function activePage() {
    return mountedPage || document.body.dataset.adminPage || '';
  }

  function hrefFor(item) {
    if (isShellHost()) {
      let query = '';
      if (item.preserveEvent) {
        const hash = window.AdminShell?.parseHash?.();
        const fromHash = hash?.query ? new URLSearchParams(hash.query).get('event') : null;
        const event = fromHash
          || window.HeartPickAPI?.parseEventId?.()
          || window.HeartPickAPI?.getAdminDailyEvent?.()
          || window.HeartPickAPI?.suggestNewEventId?.()
          || window.HeartPickAPI?.getAdminLastEvent?.();
        if (event) query = `?event=${encodeURIComponent(event)}`;
      }
      return `#${item.id}${query}`;
    }
    let href = item.href;
    if (item.preserveEvent) {
      const event = new URLSearchParams(location.search).get('event')
        || window.HeartPickAPI?.getAdminDailyEvent?.()
        || window.HeartPickAPI?.suggestNewEventId?.()
        || window.HeartPickAPI?.getAdminLastEvent?.();
      if (event) {
        href += `?event=${encodeURIComponent(event)}`;
      }
    }
    return href;
  }

  function badgeHtml(kind) {
    const id = BADGE_IDS[kind];
    if (!id) return '';
    return `<span class="mq-badge mq-badge-pink hidden" id="${id}" aria-hidden="true">0</span>`;
  }

  const GROUP_ICON_KEYS = ['grid', 'heart', 'users', 'settings'];
  const SIDEBAR_COLLAPSED_KEY = 'asb_sidebar_collapsed';

  const ICON_PATHS = {
    grid: 'M3 3h7v7H3zM14 3h7v7h-7zM14 14h7v7h-7zM3 14h7v7H3z',
    heart: 'M12 21s-6.5-4.35-9-7.88C1.5 10.5 2.5 6.5 6 6.5c2 0 3.5 1.5 4 2.5.5-1 2-2.5 4-2.5 3.5 0 4.5 4 3 6.62C18.5 16.65 12 21 12 21z',
    users: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75',
    settings: 'M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.604.852.997 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z',
    leaf: 'M12 12m-1.25 0a1.25 1.25 0 1 0 2.5 0a1.25 1.25 0 1 0-2.5 0',
    chevron: 'M15 18l-6-6 6-6',
  };

  function navIcon(key) {
    const d = ICON_PATHS[key] || ICON_PATHS.leaf;
    return `<svg class="asb-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
  }

  function visibleItems(group) {
    const user = window.AdminAuthSession?.getUser?.();
    if (!user) return [];
    return group.items.filter((item) => {
      if (window.AdminPermissions?.canNav) {
        return window.AdminPermissions.canNav(item.id);
      }
      const perm = window.AdminPermissions?.NAV_BY_PAGE?.[item.id];
      if (!perm) return false;
      return !!window.AdminPermissions?.has?.(user, perm);
    });
  }

  function renderTreeLink(item, current, level) {
    const isActive = item.id === current;
    const lvlClass = level >= 3 ? 'asb-nav-l3' : 'asb-nav-l2';
    const cls = [
      'asb-nav-item',
      lvlClass,
      isActive ? 'is-active' : '',
      item.external ? 'is-external' : '',
      item.badge ? 'mq-nav-badge-link' : '',
    ].filter(Boolean).join(' ');
    const target = item.external ? ' target="_blank" rel="noopener"' : '';
    const navId = item.badge ? ` id="nav${item.id.split('-').map((p) => p[0].toUpperCase() + p.slice(1)).join('')}"` : '';
    const tip = item.label.replace(/"/g, '&quot;');
    return `<a href="${hrefFor(item)}" data-nav="${item.id}"${navId} class="${cls}" data-tooltip="${tip}"${target}${isActive ? ' aria-current="page"' : ''}>${navIcon('leaf')}<span class="asb-nav-item-text">${item.label}</span>${badgeHtml(item.badge)}</a>`;
  }

  function renderShellTree(current) {
    const sections = GROUPS.map((group, gi) => {
      const items = visibleItems(group);
      if (!items.length) return '';
      const tip = group.label.replace(/"/g, '&quot;');
      const iconKey = GROUP_ICON_KEYS[gi] || 'grid';
      const links = items.map((item) => renderTreeLink(item, current, 2)).join('');
      return `
        <section class="asb-nav-group">
          <div class="asb-nav-l1" data-tooltip="${tip}">
            ${navIcon(iconKey)}
            <span class="asb-nav-label">${group.label}</span>
          </div>
          <div class="asb-nav-children">${links}</div>
        </section>`;
    }).join('');
    return `<nav class="asb-nav-tree" id="adminGlobalNav" aria-label="后台导航">${sections}</nav>`;
  }

  function renderGroup(group, current) {
    const links = visibleItems(group).map((item) => {
      const isActive = item.id === current;
      const cls = [
        isActive ? 'is-active' : '',
        item.external ? 'is-external' : '',
        item.badge ? 'mq-nav-badge-link' : '',
      ].filter(Boolean).join(' ');
      const target = item.external ? ' target="_blank" rel="noopener"' : '';
      const navId = item.badge ? ` id="nav${item.id.split('-').map((p) => p[0].toUpperCase() + p.slice(1)).join('')}"` : '';
      return `<a href="${hrefFor(item)}" data-nav="${item.id}"${navId} class="${cls}"${target}${isActive ? ' aria-current="page"' : ''}>${item.label}${badgeHtml(item.badge)}</a>`;
    }).join('');
    if (!links) return '';
    return `
      <div class="mq-admin-nav-group">
        <span class="mq-admin-nav-label">${group.label}</span>
        <div class="mq-admin-nav-links">${links}</div>
      </div>`;
  }

  function render() {
    const current = activePage();
    if (isShellHost()) return renderShellTree(current);
    return `<nav class="mq-admin-global-nav" id="adminGlobalNav" aria-label="后台导航">${
      GROUPS.map((g) => renderGroup(g, current)).filter(Boolean).join('')
    }</nav>`;
  }

  function closeSidebarDrawer() {
    document.body.classList.remove('is-sidebar-drawer-open');
    const backdrop = document.getElementById('sidebarBackdrop');
    if (backdrop) backdrop.hidden = true;
  }

  function openSidebarDrawer() {
    document.body.classList.add('is-sidebar-drawer-open');
    const backdrop = document.getElementById('sidebarBackdrop');
    if (backdrop) backdrop.hidden = false;
  }

  function toggleSidebarCollapsed() {
    if (document.body.classList.contains('is-sidebar-mobile')) {
      const open = document.body.classList.toggle('is-sidebar-drawer-open');
      const backdrop = document.getElementById('sidebarBackdrop');
      if (backdrop) backdrop.hidden = !open;
      return;
    }
    const next = !document.body.classList.contains('is-sidebar-collapsed');
    document.body.classList.toggle('is-sidebar-collapsed', next);
    try {
      sessionStorage.setItem(SIDEBAR_COLLAPSED_KEY, next ? '1' : '0');
    } catch (_) {}
  }

  function syncSidebarBreakpoint() {
    const mobile = window.innerWidth < 768;
    const tablet = window.innerWidth < 1024;
    document.body.classList.toggle('is-sidebar-mobile', mobile);
    if (mobile) {
      closeSidebarDrawer();
      document.body.classList.remove('is-sidebar-collapsed');
      return;
    }
    closeSidebarDrawer();
    if (tablet) {
      document.body.classList.add('is-sidebar-collapsed');
      return;
    }
    try {
      const stored = sessionStorage.getItem(SIDEBAR_COLLAPSED_KEY);
      document.body.classList.toggle('is-sidebar-collapsed', stored !== '0');
    } catch (_) {
      document.body.classList.add('is-sidebar-collapsed');
    }
  }

  function bindShellSidebar() {
    if (!isShellHost()) return;
    if (document.body.dataset.asbSidebarBound) return;
    document.body.dataset.asbSidebarBound = '1';

    syncSidebarBreakpoint();
    window.addEventListener('resize', syncSidebarBreakpoint);

    document.getElementById('sidebarToggle')?.addEventListener('click', toggleSidebarCollapsed);
    document.getElementById('sidebarCollapseBtn')?.addEventListener('click', toggleSidebarCollapsed);
    document.getElementById('sidebarBackdrop')?.addEventListener('click', closeSidebarDrawer);

    document.getElementById('adminNavMount')?.addEventListener('click', (e) => {
      const link = e.target.closest('a[data-nav]');
      if (!link || link.classList.contains('is-external')) return;
      if (document.body.classList.contains('is-sidebar-mobile')) {
        closeSidebarDrawer();
      }
    });
  }

  function applyBadge(el, { count, dot, pulse }) {
    if (!el) return;
    if (count > 0) {
      el.textContent = count > 99 ? '99+' : String(count);
      el.classList.remove('hidden', 'mq-badge-dot');
      el.classList.toggle('mq-badge-pulse', !!pulse);
    } else if (dot) {
      el.textContent = '';
      el.classList.remove('hidden', 'mq-badge-pulse');
      el.classList.add('mq-badge-dot');
    } else {
      el.classList.add('hidden');
      el.classList.remove('mq-badge-dot', 'mq-badge-pulse');
    }
    el.setAttribute('aria-hidden', count > 0 || dot ? 'false' : 'true');
  }

  function applyInterestBadges(newCount, pendingTotal) {
    const showNew = newCount > 0;
    const showPending = pendingTotal > 0;
    applyBadge(navDocument().getElementById(BADGE_IDS.interests), {
      count: showNew ? newCount : 0,
      dot: !showNew && showPending,
      pulse: showNew,
    });
    const quick = document.getElementById('badgeQuickInterests');
    if (quick) {
      applyBadge(quick, { count: showNew ? newCount : 0, dot: !showNew && showPending, pulse: showNew });
    }
    const kpi = document.getElementById('badgeKpiInterests');
    if (kpi) {
      if (showNew) {
        kpi.textContent = newCount > 99 ? '99+' : String(newCount);
        kpi.classList.remove('hidden');
        kpi.classList.add('mq-badge-pulse');
      } else {
        kpi.classList.add('hidden');
        kpi.classList.remove('mq-badge-pulse');
      }
    }
    const card = document.getElementById('kpiInterestsCard');
    if (card) card.classList.toggle('has-new', showNew);
  }

  function applyDatesBadge(urgent, upcoming) {
    applyBadge(navDocument().getElementById(BADGE_IDS.dates), {
      count: urgent > 0 ? urgent : 0,
      dot: urgent <= 0 && upcoming > 0,
      pulse: urgent > 0,
    });
  }

  function applyHeartpickBadge(newCount) {
    applyBadge(navDocument().getElementById(BADGE_IDS.heartpick), {
      count: newCount > 0 ? newCount : 0,
      dot: false,
      pulse: newCount > 0,
    });
  }

  function applyHeartpickHistoryBadge(newCount) {
    applyBadge(navDocument().getElementById(BADGE_IDS.heartpickHistory), {
      count: newCount > 0 ? newCount : 0,
      dot: false,
      pulse: newCount > 0,
    });
  }

  function getInterestsSeenAt() {
    try {
      return localStorage.getItem(INTERESTS_SEEN_KEY) || '';
    } catch {
      return '';
    }
  }

  function markInterestsSeen() {
    try {
      localStorage.setItem(INTERESTS_SEEN_KEY, new Date().toISOString());
    } catch (_) {}
    refreshBadges();
  }

  function getHeartpickHistorySeenAt() {
    try {
      return localStorage.getItem(HEARTPICK_HISTORY_SEEN_KEY) || '';
    } catch {
      return '';
    }
  }

  function markHeartpickHistorySeen() {
    try {
      localStorage.setItem(HEARTPICK_HISTORY_SEEN_KEY, new Date().toISOString());
    } catch (_) {}
    refreshBadges();
  }

  function resolveHeartpickEventId() {
    const fromUrl = window.HeartPickAPI?.parseEventId?.();
    if (fromUrl) return fromUrl;
    if (isShellHost()) {
      const hash = window.AdminShell?.parseHash?.();
      const fromHash = hash?.query ? new URLSearchParams(hash.query).get('event') : null;
      if (fromHash) return fromHash;
    }
    return window.HeartPickAPI?.resolveDefaultHeartpickEventId?.()
      || window.HeartPickAPI?.getAdminLastEvent?.()
      || null;
  }

  async function refreshHeartpickBadgeOnly() {
    const api = window.HeartPickAPI;
    if (!api?.getBase?.()) return;
    const eventId = resolveHeartpickEventId();
    if (!eventId) {
      applyHeartpickBadge(0);
      return;
    }
    const seen = api.getHeartpickNavSeen?.();
    const seenCount = seen?.eventId === eventId ? (seen.count || 0) : 0;
    try {
      const meta = await api.fetchAllWithMeta(eventId);
      const count = meta.count ?? (meta.submissions?.length || 0);
      applyHeartpickBadge(Math.max(0, count - seenCount));
    } catch {
      applyHeartpickBadge(0);
    }
  }

  async function refreshBadges() {
    if (isEmbedChild()) {
      try {
        const parentNav = window.parent.AdminNav;
        if (parentNav?.refreshBadges && window.parent.document.getElementById('adminGlobalNav')) {
          return parentNav.refreshBadges();
        }
      } catch (_) {}
    }

    const eventId = resolveHeartpickEventId();
    const seen = window.HeartPickAPI?.getHeartpickNavSeen?.();
    const seenCount = seen?.eventId === eventId ? (seen.count || 0) : 0;

    if (AdminAuthSession.isLoggedIn() && window.ManageAPI?.getNavBadges) {
      try {
        const data = await ManageAPI.getNavBadges({
          sinceInterests: getInterestsSeenAt() || undefined,
          heartpickEvent: eventId || undefined,
          heartpickSeenCount: seenCount,
          sinceHeartpickHistory: getHeartpickHistorySeenAt() || undefined,
        });
        applyInterestBadges(data.interestsNew ?? 0, data.interestsPending ?? 0);
        applyDatesBadge(data.datesUrgent ?? 0, data.datesUpcoming ?? 0);
        applyHeartpickBadge(data.heartpickNew ?? 0);
        applyHeartpickHistoryBadge(data.heartpickHistoryNew ?? 0);
        return;
      } catch (_) {
        /* fall through to partial refresh */
      }
    }
    await refreshHeartpickBadgeOnly();
  }

  function markHeartpickSeen(eventId, submissionCount) {
    window.HeartPickAPI?.markHeartpickNavSeen?.(eventId, submissionCount);
    refreshBadges();
  }

  function startBadgePolling() {
    if (badgeTimer) clearInterval(badgeTimer);
    refreshBadges();
    badgeTimer = setInterval(refreshBadges, BADGE_POLL_MS);
  }

  function setActivePage(pageId) {
    mountedPage = pageId || '';
    document.querySelectorAll('#adminGlobalNav a[data-nav]').forEach((a) => {
      const on = a.dataset.nav === mountedPage;
      a.classList.toggle('is-active', on);
      if (on) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
  }

  function refreshNav() {
    const mount = document.getElementById('adminNavMount');
    if (!mount) return;
    mount.innerHTML = render();
    bindShellSidebar();
    startBadgePolling();
    window.AdminShell?.queueShellChromeResize?.();
  }

  function mount(pageId) {
    if (pageId) mountedPage = pageId;
    refreshNav();
  }

  function init() {
    const mount = document.getElementById('adminNavMount');
    if (!mount || mount.dataset.adminNavReady) return;
    if (window.AdminEmbed?.isEmbed?.() && !isShellHost()) return;
    mount.dataset.adminNavReady = '1';
    mountedPage = document.body.dataset.adminPage || '';
    refreshNav();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  window.addEventListener('pageshow', (event) => {
    if (event.persisted) refreshBadges();
  });

  return {
    init,
    mount,
    refreshNav,
    activePage,
    setActivePage,
    bindShellSidebar,
    syncSidebarBreakpoint,
    GROUPS,
    refreshBadges,
    applyInterestBadges,
    applyDatesBadge,
    applyHeartpickBadge,
    applyHeartpickHistoryBadge,
    markInterestsSeen,
    markHeartpickSeen,
    markHeartpickHistorySeen,
    getInterestsSeenAt,
    getHeartpickHistorySeenAt,
    INTERESTS_SEEN_KEY,
    HEARTPICK_HISTORY_SEEN_KEY,
  };
})();
