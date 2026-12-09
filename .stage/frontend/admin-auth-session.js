/**
 * 管理后台账号会话（JWT）
 */
window.AdminAuthSession = (function () {
  const SESSION_KEY = 'mq_admin_auth_session';
  const TTL_MS = 8 * 60 * 60 * 1000;

  function readRaw() {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      const obj = JSON.parse(raw);
      if (!obj?.token || !obj?.expiresAt) return null;
      if (Date.now() >= obj.expiresAt) {
        localStorage.removeItem(SESSION_KEY);
        return null;
      }
      return obj;
    } catch (_) {
      return null;
    }
  }

  function getTokenFromParent() {
    try {
      if (window.parent !== window && window.parent.AdminAuthSession?.getToken) {
        return window.parent.AdminAuthSession.getToken() || '';
      }
    } catch (_) {}
    return '';
  }

  function getToken() {
    return readRaw()?.token || getTokenFromParent() || '';
  }

  function getUser() {
    const local = readRaw()?.user;
    if (local) return local;
    try {
      if (window.parent !== window && window.parent.AdminAuthSession?.getUser) {
        return window.parent.AdminAuthSession.getUser() || null;
      }
    } catch (_) {}
    return null;
  }

  function saveSession(payload) {
    if (!payload?.token && !payload?.user) {
      clearSession();
      return;
    }
    const ttl = Math.max(1800, parseInt(payload.expiresIn, 10) || 28800) * 1000;
    try {
      localStorage.setItem(SESSION_KEY, JSON.stringify({
        token: payload.token ? String(payload.token) : '',
        user: payload.user || null,
        expiresAt: Date.now() + Math.min(ttl, TTL_MS),
      }));
    } catch (_) {}
  }

  function clearSession() {
    try {
      localStorage.removeItem(SESSION_KEY);
    } catch (_) {}
  }

  function isLoggedIn() {
    if (getToken()) return true;
    if (readRaw()?.user) return true;
    try {
      if (window.AdminPinSession?.getPin?.()) return true;
    } catch (_) {}
    return false;
  }

  function getAuthHeaders(extra = {}) {
    const token = getToken();
    if (token) {
      return { Authorization: `Bearer ${token}`, ...extra };
    }
    return { ...extra };
  }

  async function tryRestoreSession(validateFn) {
    const token = getToken();
    if (!token || typeof validateFn !== 'function') return false;
    try {
      // validateFn 已经请求过 /api/auth/admin/session，这里不再重复请求，
      // 否则壳页 + iframe 每次加载会消耗 2 次认证限流额度。
      const validated = await validateFn(token);
      const raw = readRaw();
      saveSession({
        token,
        user: validated?.user || raw?.user || null,
        expiresIn: 28800,
      });
      return true;
    } catch (_) {
      if (readRaw()?.token) clearSession();
      return false;
    }
  }

  async function login(username, password) {
    const base = window.MemberAPI?.getBase?.() || '';
    const res = await fetch(`${base}/api/auth/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || '登录失败');
    saveSession(json);
    return json;
  }

  function logout() {
    clearSession();
  }

  return {
    getToken,
    getUser,
    saveSession,
    clearSession,
    isLoggedIn,
    getAuthHeaders,
    tryRestoreSession,
    login,
    logout,
    SESSION_KEY,
  };
})();
