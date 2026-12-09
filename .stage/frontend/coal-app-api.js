window.CoalAppAPI = (function () {
  const PHONE_KEY = 'coal_app_phone';
  const USER_ID_KEY = 'coal_app_user_id';

  const COLOR_PRESETS = [
    { color: '#D9FF00', label: '荧光极客' },
    { color: '#FF7E67', label: '蜜桃汽水' },
    { color: '#00F5D4', label: '极光星海' },
    { color: '#C77DFF', label: '薰衣草迷雾' },
  ];

  const AGE_GROUPS = ['95后', '00后', '90后', '85后'];

  function getBase() {
    if (window.MemberAPI?.getBase) return MemberAPI.getBase();
    const params = new URLSearchParams(location.search);
    const fromUrl = params.get('api');
    if (fromUrl) return fromUrl.replace(/\/$/, '');
    if (location.protocol === 'http:' || location.protocol === 'https:') return location.origin;
    return null;
  }

  function isOnline() {
    return !!getBase();
  }

  function offlineMessage() {
    if (location.protocol === 'file:') {
      return '当前为离线打开。请先启动服务，再访问 http://电脑IP:8080/member-register.html';
    }
    return '无法连接服务器，请确认服务已启动';
  }

  function savePhone(phone) {
    const digits = String(phone || '').replace(/\D/g, '');
    if (!/^1\d{10}$/.test(digits)) return false;
    try { localStorage.setItem(PHONE_KEY, digits); } catch (_) {}
    return true;
  }

  function getPhone() {
    try { return localStorage.getItem(PHONE_KEY) || ''; } catch { return ''; }
  }

  function saveUserId(id) {
    if (!id) return;
    try { localStorage.setItem(USER_ID_KEY, String(id)); } catch (_) {}
  }

  function getUserId() {
    try { return localStorage.getItem(USER_ID_KEY) || ''; } catch { return ''; }
  }

  function normalizeColor(color) {
    if (!color) return '#D9FF00';
    return String(color).trim().toUpperCase();
  }

  function computeProfileComplete(user) {
    const fields = [user?.name, user?.city, user?.mbti, user?.bio, user?.ageGroup, user?.customColor];
    const filled = fields.filter((v) => v && String(v).trim()).length;
    return Math.round((filled / fields.length) * 100);
  }

  async function request(path, options = {}) {
    const base = getBase();
    if (!base) throw new Error(offlineMessage());
    const phone = getPhone();
    const headers = {
      'Content-Type': 'application/json',
      ...(phone ? { 'X-Coal-Phone': phone } : {}),
      ...(options.headers || {}),
    };
    const res = await fetch(`${base}${path}`, { ...options, headers });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || '请求失败');
    return json;
  }

  async function lookupByPhone(phone) {
    const user = await request('/api/coal-app/lookup-by-phone', {
      method: 'POST',
      body: JSON.stringify({ phone }),
    });
    savePhone(phone);
    saveUserId(user.id);
    return user;
  }

  async function getProfile() {
    const phone = getPhone();
    const id = getUserId();
    const q = phone ? `?phone=${encodeURIComponent(phone)}` : id ? `?id=${encodeURIComponent(id)}` : '';
    const user = await request(`/api/coal-app/profile${q}`);
    saveUserId(user.id);
    if (user.phone) savePhone(user.phone);
    return user;
  }

  async function saveProfile(data) {
    const payload = {
      ...data,
      phone: data.phone || getPhone() || undefined,
      id: data.id || getUserId() || undefined,
    };
    const user = await request('/api/coal-app/profile', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    saveUserId(user.id);
    if (user.phone) savePhone(user.phone);
    return user;
  }

  return {
    COLOR_PRESETS,
    AGE_GROUPS,
    getBase,
    isOnline,
    offlineMessage,
    savePhone,
    getPhone,
    saveUserId,
    getUserId,
    normalizeColor,
    computeProfileComplete,
    lookupByPhone,
    getProfile,
    saveProfile,
  };
})();
