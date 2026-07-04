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

  function isLoggedIn() {
    return !!getPin();
  }

  /** Validate stored PIN (e.g. listMembers), refresh TTL on success, clear on failure. */
  async function tryRestoreSession(validateFn) {
    const pin = getPin();
    if (!pin || typeof validateFn !== 'function') return false;
    try {
      await validateFn(pin);
      savePin(pin);
      return true;
    } catch (_) {
      clearPin();
      return false;
    }
  }

  return { getPin, savePin, clearPin, isLoggedIn, tryRestoreSession, SESSION_KEY, TTL_MS };
})();
