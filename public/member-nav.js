/**
 * 会员端统一导航 — 登记 / 测评 / 周五专场
 * Mount: <div id="memberNavMount"></div>
 * Active: <body data-member-page="tuesday-match">
 */
window.MemberNav = (function () {
  const ITEMS = [
    { id: 'register', href: 'member-register.html', label: '资料登记' },
    { id: 'coal-profile', href: 'coal-profile.html', label: '煤球资料' },
    { id: 'social-activities', href: 'social-activities.html', label: '社交活动' },
    { id: 'assessment', href: 'member-assessment.html', label: '三观测评' },
    { id: 'tuesday-match', href: 'tuesday-match.html', label: '周五专场' },
  ];

  function activePage() {
    return document.body.dataset.memberPage
      || ITEMS.find((it) => location.pathname.endsWith(it.href))?.id
      || '';
  }

  function render() {
    const current = activePage();
    const links = ITEMS.map((item) => {
      const on = item.id === current;
      return `<a href="${item.href}" class="${on ? 'is-active' : ''}"${on ? ' aria-current="page"' : ''}>${item.label}</a>`;
    }).join('');
    return `<nav class="mq-member-nav" aria-label="会员导航">${links}</nav>`;
  }

  function init() {
    const mount = document.getElementById('memberNavMount');
    if (!mount || mount.dataset.memberNavReady) return;
    mount.dataset.memberNavReady = '1';
    mount.innerHTML = render();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  return { init, ITEMS, activePage };
})();
