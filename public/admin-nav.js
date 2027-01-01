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
        { id: 'activity-ideas', href: 'activity-ideas.html', label: '活动提案审核' },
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
  ];

  let badgeTimer = null;
  let mountedPage = '';

  function isShellHost() {
    return !!window.AdminShell?.isShell?.();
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

  function renderGroup(group, current) {
    const links = group.items.map((item) => {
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
    return `
      <div class="mq-admin-nav-group">
        <span class="mq-admin-nav-label">${group.label}</span>
        <div class="mq-admin-nav-links">${links}</div>
      </div>`;
  }

  function render() {
    const current = activePage();
    return `<nav class="mq-admin-global-nav" id="adminGlobalNav" aria-label="后台导航">${
      GROUPS.map((g) => renderGroup(g, current)).join('')
    }</nav>`;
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

    const pin = window.AdminPinSession?.getPin?.();
    const eventId = resolveHeartpickEventId();
    const seen = window.HeartPickAPI?.getHeartpickNavSeen?.();
    const seenCount = seen?.eventId === eventId ? (seen.count || 0) : 0;

    if (pin && window.ManageAPI?.getNavBadges) {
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

  function init() {
    const mount = document.getElementById('adminNavMount');
    if (!mount || mount.dataset.adminNavReady) return;
    if (window.AdminEmbed?.isEmbed?.() && !isShellHost()) return;
    mount.dataset.adminNavReady = '1';
    mountedPage = document.body.dataset.adminPage || '';
    mount.innerHTML = render();
    startBadgePolling();
    window.AdminShell?.queueShellChromeResize?.();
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
    activePage,
    setActivePage,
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
