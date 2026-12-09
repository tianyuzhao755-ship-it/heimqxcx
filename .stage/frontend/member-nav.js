/**
 * 会员端统一导航 — 登记 / 测评
 * Mount: <div id="memberNavMount"></div>
 * Active: <body data-member-page="register">
 *
 * 资料登记页的 query（editToken / ref / event 等）会写入 sessionStorage，
 * 从「三观测评」切回「资料登记」时自动带上，避免丢参无法编辑/报名。
 */
window.MemberNav = (function () {
  const REGISTER_QUERY_KEY = 'mq_member_register_query';
  const ITEMS = [
    { id: 'register', href: 'member-register.html', label: '资料登记' },
    { id: 'assessment', href: 'member-assessment.html', label: '三观测评' },
  ];

  function activePage() {
    return document.body.dataset.memberPage
      || ITEMS.find((it) => location.pathname.endsWith(it.href))?.id
      || '';
  }

  function normalizeQuery(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';
    return s.startsWith('?') ? s : `?${s}`;
  }

  function saveRegisterQuery(search) {
    let q = normalizeQuery(search);
    if (!q || q === '?') return;
    try {
      const params = new URLSearchParams(q.slice(1));
      const phone = window.MemberAPI?.resolvePhoneFromSearchParams?.(params);
      if (phone && window.MemberAPI?.encodePhoneParam) {
        const cipher = window.MemberAPI.encodePhoneParam(phone);
        if (cipher) {
          params.delete('phone');
          params.set('p', cipher);
          q = `?${params.toString()}`;
        }
      }
      sessionStorage.setItem(REGISTER_QUERY_KEY, q);
    } catch (_) {}
  }

  function readSavedRegisterQuery() {
    try {
      return normalizeQuery(sessionStorage.getItem(REGISTER_QUERY_KEY) || '');
    } catch (_) {
      return '';
    }
  }

  function captureRegisterQueryFromPage() {
    if (activePage() !== 'register') return;
    if (location.search) saveRegisterQuery(location.search);
  }

  function buildRegisterHref() {
    if (activePage() === 'register' && location.search) {
      saveRegisterQuery(location.search);
      return `member-register.html${location.search}`;
    }
    const saved = readSavedRegisterQuery();
    return saved ? `member-register.html${saved}` : 'member-register.html';
  }

  function pickPhoneForAssessment() {
    const fromUrl = window.MemberAPI?.resolvePhoneFromSearchParams?.(location.search)
      || String(new URLSearchParams(location.search).get('phone') || '').replace(/\D/g, '');
    if (/^1\d{10}$/.test(fromUrl)) return fromUrl;
    try {
      const savedQ = readSavedRegisterQuery();
      if (savedQ) {
        const p = window.MemberAPI?.resolvePhoneFromSearchParams?.(savedQ)
          || String(new URLSearchParams(savedQ.slice(1)).get('phone') || '').replace(/\D/g, '');
        if (/^1\d{10}$/.test(p)) return p;
      }
    } catch (_) {}
    const inputPhone = String(document.getElementById('phone')?.value || '').replace(/\D/g, '');
    if (/^1\d{10}$/.test(inputPhone)) return inputPhone;
    try {
      const local = String(window.MemberAPI?.getLocalMemberPhone?.() || '').replace(/\D/g, '');
      if (/^1\d{10}$/.test(local)) return local;
    } catch (_) {}
    return '';
  }

  function buildAssessmentHref() {
    const q = new URLSearchParams();
    const phone = pickPhoneForAssessment();
    if (phone) {
      const cipher = window.MemberAPI?.encodePhoneParam?.(phone);
      if (cipher) q.set('p', cipher);
      else q.set('phone', phone);
    }
    const event = new URLSearchParams(location.search).get('event')
      || (() => {
        try {
          const saved = readSavedRegisterQuery();
          return saved ? new URLSearchParams(saved.slice(1)).get('event') : null;
        } catch (_) {
          return null;
        }
      })();
    const number = new URLSearchParams(location.search).get('number')
      || (() => {
        try {
          const saved = readSavedRegisterQuery();
          return saved ? new URLSearchParams(saved.slice(1)).get('number') : null;
        } catch (_) {
          return null;
        }
      })();
    if (event) q.set('event', event);
    if (number) q.set('number', number);
    const qs = q.toString();
    return qs ? `member-assessment.html?${qs}` : 'member-assessment.html';
  }

  function hrefFor(item) {
    if (item.id === 'register') return buildRegisterHref();
    if (item.id === 'assessment') return buildAssessmentHref();
    return item.href;
  }

  function render() {
    captureRegisterQueryFromPage();
    const current = activePage();
    const links = ITEMS.map((item) => {
      const on = item.id === current;
      const href = hrefFor(item);
      return `<a href="${href}" class="${on ? 'is-active' : ''}"${on ? ' aria-current="page"' : ''}>${item.label}</a>`;
    }).join('');
    return `<nav class="mq-member-nav" aria-label="会员导航">${links}</nav>`;
  }

  function init() {
    const mount = document.getElementById('memberNavMount');
    if (!mount || mount.dataset.memberNavReady) return;
    mount.dataset.memberNavReady = '1';
    captureRegisterQueryFromPage();
    mount.innerHTML = render();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  return {
    init,
    ITEMS,
    activePage,
    saveRegisterQuery,
    readSavedRegisterQuery,
  };
})();
