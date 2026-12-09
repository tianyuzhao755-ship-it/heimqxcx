/** 各管理子页统一恢复 JWT 会话 */
window.AdminSessionRestore = (function () {
  async function validateAdminSession(token) {
    const base = window.MemberAPI?.getBase?.() || '';
    if (!base) throw new Error('no base');
    const res = await fetch(`${base}/api/auth/admin/session`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(json.error || 'session');
      err.status = res.status;
      throw err;
    }
    return json;
  }

  async function tryRestore() {
    if (!window.AdminAuthSession) return false;
    return AdminAuthSession.tryRestoreSession(validateAdminSession);
  }

  function redirectToShellLogin() {
    const page = document.body?.dataset?.adminPage || 'member-manage';
    const qs = new URLSearchParams(location.search);
    qs.delete('embed');
    qs.delete('_b');
    qs.delete('_v');
    const tab = qs.get('tab');
    const extra = [...qs.entries()].filter(([k]) => k !== 'tab').map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
    let hash = page;
    const parts = [];
    if (tab) parts.push(`tab=${encodeURIComponent(tab)}`);
    if (extra) parts.push(extra);
    if (parts.length) hash += `?${parts.join('&')}`;
    if (!tab && page === 'member-manage') hash = 'member-manage?tab=dashboard';
    location.replace(`admin-shell.html#${hash}`);
  }

  return { tryRestore, validateAdminSession, redirectToShellLogin };
})();
