window.AdminPinSession = (function () {
  const SESSION_KEY = 'mq_admin_pin_session';
  const LEGACY_KEY = 'mq_admin_pin';
  const TTL_MS = 24 * 60 * 60 * 1000;

  function readRaw() {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      const obj = JSON.parse(raw);
      if (!obj || !obj.pin || !obj.expiresAt) return null;
      if (Date.now() >= obj.expiresAt) {
        localStorage.removeItem(SESSION_KEY);
        return null;
      }
      return String(obj.pin);
    } catch (_) {
      return null;
    }
  }

  function migrateLegacy() {
    try {
      const legacy = sessionStorage.getItem(LEGACY_KEY);
      if (!legacy) return '';
      savePin(legacy);
      sessionStorage.removeItem(LEGACY_KEY);
      return legacy;
    } catch (_) {
      return '';
    }
  }

  function getPin() {
    return readRaw() || migrateLegacy() || '';
  }

  function savePin(pin) {
    if (!pin) {
      clearPin();
      return;
    }
    try {
      localStorage.setItem(SESSION_KEY, JSON.stringify({
        pin: String(pin),
        expiresAt: Date.now() + TTL_MS,
      }));
      sessionStorage.setItem(LEGACY_KEY, String(pin));
    } catch (_) {}
  }

  function clearPin() {
    try {
      localStorage.removeItem(SESSION_KEY);
      sessionStorage.removeItem(LEGACY_KEY);
    } catch (_) {}
  }

  function hasJwtSession() {
    try {
      if (window.AdminAuthSession?.isLoggedIn?.()) return true;
      if (window.parent !== window && window.parent.AdminAuthSession?.isLoggedIn?.()) return true;
    } catch (_) {}
    return false;
  }

  function isLoggedIn() {
    return hasJwtSession() || !!getPin();
  }

  function getAuthHeaders(extra = {}) {
    try {
      if (window.AdminAuthSession?.getAuthHeaders) {
        const headers = AdminAuthSession.getAuthHeaders(extra);
        const pin = getPin();
        if (pin) headers['X-Admin-Pin'] = pin;
        return headers;
      }
      if (window.parent !== window && window.parent.AdminAuthSession?.getAuthHeaders) {
        const headers = window.parent.AdminAuthSession.getAuthHeaders(extra);
        const pin = getPin();
        if (pin) headers['X-Admin-Pin'] = pin;
        return headers;
      }
    } catch (_) {}
    const pin = getPin();
    if (pin) return { ...extra, 'X-Admin-Pin': pin };
    return { ...extra };
  }

  /** Validate stored session (JWT or legacy PIN), refresh TTL on success. */
  async function tryRestoreSession(validateFn) {
    if (typeof validateFn !== 'function') return false;

    if (hasJwtSession()) {
      try {
        await validateFn(getPin() || '');
        return true;
      } catch (_) {
        try { window.AdminAuthSession?.clearSession?.(); } catch (e) { /* ignore */ }
        if (!getPin()) {
          clearPin();
          return false;
        }
      }
    }

    const pin = getPin();
    if (!pin) return false;
    try {
      await validateFn(pin);
      savePin(pin);
      return true;
    } catch (_) {
      clearPin();
      return false;
    }
  }

  return {
    getPin,
    savePin,
    clearPin,
    isLoggedIn,
    getAuthHeaders,
    tryRestoreSession,
    SESSION_KEY,
    TTL_MS,
  };
})();
