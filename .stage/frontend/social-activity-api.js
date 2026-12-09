window.SocialActivityAPI = (function () {
  function base() {
    return MemberAPI.getBase();
  }

  async function request(path, opts = {}) {
    const res = await fetch(`${base()}${path}`, {
      ...opts,
      headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || '请求失败');
    return json;
  }

  function normalizePhone(raw) {
    return String(raw || '').replace(/\s/g, '').replace(/\D/g, '');
  }

  function loadSavedPhone() {
    return MemberAPI.getLocalMemberPhone?.() || '';
  }

  function savePhone(phone) {
    MemberAPI.saveLocalMemberPhone?.(phone);
  }

  async function listCategories() {
    return request('/api/social-activities/categories');
  }

  async function listActivities(opts = {}) {
    const params = new URLSearchParams();
    if (opts.phone) params.set('phone', normalizePhone(opts.phone));
    if (opts.q) params.set('q', opts.q);
    if (opts.category) params.set('category', opts.category);
    if (opts.page) params.set('page', String(opts.page));
    if (opts.pageSize) params.set('pageSize', String(opts.pageSize));
    const q = params.toString();
    return request(`/api/social-activities${q ? `?${q}` : ''}`);
  }

  async function getActivity(activityId, phone) {
    const params = new URLSearchParams();
    if (phone) params.set('phone', normalizePhone(phone));
    const q = params.toString();
    return request(`/api/social-activities/${encodeURIComponent(activityId)}${q ? `?${q}` : ''}`);
  }

  async function getMine(phone) {
    return request(`/api/social-activities/mine?phone=${encodeURIComponent(normalizePhone(phone))}`);
  }

  async function getHostCapability(opts = {}) {
    const params = new URLSearchParams();
    if (opts.phone) params.set('phone', normalizePhone(opts.phone));
    if (opts.memberId) params.set('memberId', String(opts.memberId));
    const q = params.toString();
    return request(`/api/social-activities/host-capability${q ? `?${q}` : ''}`);
  }

  async function createActivity(phone, data) {
    return request('/api/social-activities', {
      method: 'POST',
      body: JSON.stringify({ phone: normalizePhone(phone), ...data }),
    });
  }

  async function uploadCover(activityId, phone, file) {
    const fd = new FormData();
    fd.append('phone', normalizePhone(phone));
    fd.append('cover', file);
    const res = await fetch(`${base()}/api/social-activities/${encodeURIComponent(activityId)}/cover`, {
      method: 'POST',
      body: fd,
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || '封面上传失败');
    return json;
  }

  async function register(activityId, phone, note) {
    return request(`/api/social-activities/${encodeURIComponent(activityId)}/register`, {
      method: 'POST',
      body: JSON.stringify({ phone: normalizePhone(phone), note: note || '' }),
    });
  }

  async function cancelRegistration(activityId, phone) {
    return request(`/api/social-activities/${encodeURIComponent(activityId)}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ phone: normalizePhone(phone) }),
    });
  }

  const STATUS_LABELS = {
    draft: '草稿',
    cancelled: '已取消',
    pending_review: '待审核',
    upcoming: '即将开始',
    ongoing: '进行中',
    ended: '精彩回顾',
  };

  const DEFAULT_CATEGORY = '饭搭子';

  const CATEGORY_FALLBACK = [
    '饭搭子',
    '微醺酒局',
    '咖啡下午茶',
    '户外露营',
    '运动健身',
    '剧本杀桌游',
    '看展打卡',
    '音乐Live',
    '电影观影',
    'KTV嗨唱',
    'City Walk',
    '宠物社交',
    '读书会',
    '交友脱单',
    '其他',
  ];

  return {
    normalizePhone,
    loadSavedPhone,
    savePhone,
    listCategories,
    listActivities,
    getActivity,
    getMine,
    getHostCapability,
    createActivity,
    uploadCover,
    register,
    cancelRegistration,
    STATUS_LABELS,
    DEFAULT_CATEGORY,
    CATEGORY_FALLBACK,
  };
})();
