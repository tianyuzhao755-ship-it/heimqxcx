/**
 * Admin embed mode — hide chrome in shell iframe; redirect standalone nav pages into shell.
 * Include early in <head> on all admin pages with data-admin-page.
 */
(function () {
  const PAGE_FILES = {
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
  const FILE_TO_PAGE = Object.fromEntries(
    Object.entries(PAGE_FILES).map(([id, file]) => [file, id]),
  );

  const params = new URLSearchParams(location.search);
  const inIframe = window.self !== window.top;
  const embed = params.get('embed') === '1' || inIframe;
  const standalone = params.get('standalone') === '1';

  function shellHash(pageId, queryString) {
    const qs = (queryString || '').replace(/^\?/, '');
    return `#${pageId}${qs ? `?${qs}` : ''}`;
  }

  function redirectToShell(pageId) {
    const qs = new URLSearchParams(location.search);
    qs.delete('embed');
    qs.delete('standalone');
    if (pageId === 'member-manage' && !qs.get('tab') && !qs.get('member') && !qs.get('memberId') && !qs.get('phone')) {
      qs.set('tab', 'dashboard');
    }
    const q = qs.toString();
    location.replace(`admin-shell.html${shellHash(pageId, q)}`);
  }

  if (!embed && !standalone && !inIframe) {
    const pageId = document.currentScript?.dataset?.adminPage
      || document.body?.dataset?.adminPage;
    if (pageId && PAGE_FILES[pageId]) {
      if (pageId === 'heartpick-live') {
        const qs = new URLSearchParams(location.search);
        qs.delete('embed');
        qs.delete('standalone');
        const q = qs.toString();
        location.replace(`admin-shell.html${shellHash('heartpick-live', q)}`);
        return;
      }
      redirectToShell(pageId);
      return;
    }
  }

  if (embed) {
    document.documentElement.classList.add('mq-admin-embed-pending');
  }

  function applyEmbedClass() {
    if (!embed) return;
    document.documentElement.classList.remove('mq-admin-embed-pending');
    document.documentElement.classList.add('mq-admin-embed');
    if (document.body) document.body.classList.add('mq-admin-embed');
  }

  function parseAdminHref(href) {
    try {
      const u = new URL(href, location.href);
      const file = u.pathname.split('/').pop() || '';
      const pageId = FILE_TO_PAGE[file];
      if (!pageId) return null;
      u.searchParams.delete('embed');
      u.searchParams.delete('standalone');
      return { pageId, query: u.searchParams.toString() };
    } catch {
      return null;
    }
  }

  function navigate(href) {
    const parsed = parseAdminHref(href);
    if (parsed && window.parent !== window && window.parent.AdminShell) {
      window.parent.AdminShell.navigate(parsed.pageId, parsed.query);
      return;
    }
    location.href = href;
  }

  function reportHeightNow() {
    if (!embed || window.parent === window || !window.parent.AdminShell?.resizeFrame) return;
    if (window.MqOverlayLock?.isLocked?.()) return;
    const h = Math.max(
      document.documentElement.scrollHeight,
      document.body?.scrollHeight || 0,
    );
    window.parent.AdminShell.resizeFrame(h);
  }

  let reportHeightTimer = null;
  function reportHeight() {
    if (!embed || window.parent === window || !window.parent.AdminShell?.resizeFrame) return;
    if (window.MqOverlayLock?.isLocked?.()) return;
    clearTimeout(reportHeightTimer);
    reportHeightTimer = setTimeout(reportHeightNow, 150);
  }

  window.MqOverlayLock = (function () {
    let depth = 0;
    let scrollY = 0;
    let shellOverlayOn = false;
    let blockScrollHandler = null;

    function applyDrawerMetrics({ offsetTop = 0, visibleHeight = 0 } = {}) {
      const root = document.documentElement;
      if (!visibleHeight) {
        root.style.removeProperty('--mq-embed-drawer-top');
        root.style.removeProperty('--mq-embed-drawer-height');
        return;
      }
      root.style.setProperty('--mq-embed-drawer-top', `${offsetTop}px`);
      root.style.setProperty('--mq-embed-drawer-height', `${visibleHeight}px`);
    }

    function isLocked() {
      return depth > 0;
    }

    function setShellOverlay(on) {
      if (!embed || window.parent === window || !window.parent.AdminShell?.setOverlay) return;
      const next = !!on;
      if (next === shellOverlayOn) return;
      shellOverlayOn = next;
      window.parent.AdminShell.setOverlay(next);
      if (next) {
        requestAnimationFrame(() => {
          window.parent.AdminShell?.syncDrawerMetrics?.();
        });
      }
    }

    function shouldAllowScroll(target) {
      return !!target?.closest?.(
        '.mq-member-modal .mq-drawer-body, .mq-drawer-body, .mq-compare-modal-body, .mq-photo-lightbox-stage, .mq-match-results-scroll, .mq-match-results-panel-body'
      );
    }

    function addScrollBlockers() {
      if (blockScrollHandler) return;
      blockScrollHandler = (e) => {
        if (shouldAllowScroll(e.target)) return;
        e.preventDefault();
      };
      document.addEventListener('wheel', blockScrollHandler, { passive: false, capture: true });
      document.addEventListener('touchmove', blockScrollHandler, { passive: false, capture: true });
    }

    function removeScrollBlockers() {
      if (!blockScrollHandler) return;
      document.removeEventListener('wheel', blockScrollHandler, { capture: true });
      document.removeEventListener('touchmove', blockScrollHandler, { capture: true });
      blockScrollHandler = null;
    }

    function acquire() {
      if (depth === 0) {
        document.documentElement.classList.add('mq-overlay-lock');
        document.body.classList.add('mq-overlay-lock');
        if (!embed) {
          scrollY = window.scrollY || document.documentElement.scrollTop || 0;
          document.body.style.overflow = 'hidden';
        }
        addScrollBlockers();
        setShellOverlay(true);
      }
      depth += 1;
    }

    function release() {
      if (depth <= 0) return;
      depth -= 1;
      if (depth === 0) {
        document.documentElement.classList.remove('mq-overlay-lock');
        document.body.classList.remove('mq-overlay-lock');
        document.body.style.overflow = '';
        removeScrollBlockers();
        setShellOverlay(false);
        applyDrawerMetrics();
        if (!embed) {
          window.scrollTo(0, scrollY);
        }
      }
    }

    return { acquire, release, isLocked, applyDrawerMetrics };
  })();

  if (embed) {
    window.addEventListener('message', (e) => {
      if (e.data?.type !== 'mq-embed-drawer-metrics') return;
      window.MqOverlayLock?.applyDrawerMetrics?.(e.data);
    });
  }

  function bindEmbedUi() {
    applyEmbedClass();
    reportHeight();

    if (typeof ResizeObserver !== 'undefined' && document.body) {
      new ResizeObserver(reportHeight).observe(document.body);
    }
    window.addEventListener('load', reportHeight);
    window.addEventListener('pageshow', reportHeight);

    document.addEventListener('click', (e) => {
      const a = e.target.closest('a[href]');
      if (!a || a.target === '_blank' || a.hasAttribute('download')) return;
      if (a.classList.contains('is-external')) return;
      const href = a.getAttribute('href');
      if (!href || href.startsWith('#') || /^https?:/i.test(href)) return;
      const parsed = parseAdminHref(href);
      if (!parsed) return;
      e.preventDefault();
      navigate(href);
    });
  }

  window.AdminEmbed = {
    isEmbed: () => embed,
    isStandalone: () => standalone,
    navigate,
    parseAdminHref,
    PAGE_FILES,
    FILE_TO_PAGE,
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bindEmbedUi);
  } else {
    bindEmbedUi();
  }
})();
