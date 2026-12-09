window.MemberAPI = (function () {
  function getBase() {
    const params = new URLSearchParams(location.search);
    const fromUrl = params.get('api');
    if (fromUrl) return fromUrl.replace(/\/$/, '');
    if (window.MEMBER_API_BASE) return String(window.MEMBER_API_BASE).replace(/\/$/, '');
    if (location.protocol === 'http:' || location.protocol === 'https:') {
      return location.origin;
    }
    return null;
  }

  function adminRequestHeaders(pin, extra) {
    const opts = extra || {};
    if (window.AdminPinSession?.getAuthHeaders) {
      const h = AdminPinSession.getAuthHeaders(opts);
      const p = pin || AdminPinSession.getPin?.() || '';
      if (p && !h['X-Admin-Pin']) h['X-Admin-Pin'] = p;
      return h;
    }
    if (window.AdminAuthSession?.getAuthHeaders) {
      const h = AdminAuthSession.getAuthHeaders(opts);
      if (pin) h['X-Admin-Pin'] = pin;
      return h;
    }
    if (pin) return { ...opts, 'X-Admin-Pin': pin };
    return { ...opts };
  }

  function adminAuthError(json, fallback) {
    if (json?.code === 'DEFAULT_PIN_DISABLED') {
      return json.error || '默认 PIN 已禁用，请使用账号密码登录管理后台';
    }
    if (json?.code === 'ADMIN_AUTH_REQUIRED') {
      return json.error || '请先登录管理后台';
    }
    return json?.error || fallback;
  }

  function hasAdminAuth(pin) {
    if (pin) return true;
    if (window.AdminAuthSession?.getToken?.()) return true;
    if (window.AdminPinSession?.getPin?.()) return true;
    return false;
  }

  function requireAdminAuth(pin) {
    if (!hasAdminAuth(pin)) throw new Error('需要管理员权限');
  }

  function isOnlineMode() {
    return !!getBase();
  }

  function offlineMessage() {
    if (location.protocol === 'file:') {
      return '当前为离线打开，资料无法保存。请先运行「启动服务.bat」，再用浏览器访问 http://电脑IP:8080/member-register.html';
    }
    return '无法连接服务器，资料无法保存。请确认已启动服务，并通过 http://电脑IP:8080 访问本页';
  }

  function wrapNetworkError(err) {
    if (err && err.member) throw err;
    const msg = err && err.message ? err.message : '';
    if (err instanceof TypeError || /fetch|network|failed/i.test(msg)) {
      throw new Error(offlineMessage());
    }
    throw err;
  }

  function localKey() {
    return 'meiqiu_member_id';
  }

  function tokenKey() {
    return 'meiqiu_member_token';
  }

  function profileEditSessionKey() {
    return 'meiqiu_profile_edit';
  }

  function saveProfileEditSession(session) {
    if (!session?.memberId || !session?.editToken) return;
    try {
      sessionStorage.setItem(profileEditSessionKey(), JSON.stringify({
        memberId: session.memberId,
        editToken: session.editToken,
        expiresAt: session.expiresAt || '',
      }));
    } catch (_) {}
  }

  function getProfileEditSession() {
    try {
      const raw = sessionStorage.getItem(profileEditSessionKey());
      if (!raw) return null;
      const data = JSON.parse(raw);
      if (!data?.memberId || !data?.editToken) return null;
      if (data.expiresAt && new Date(data.expiresAt) < new Date()) return null;
      return data;
    } catch {
      return null;
    }
  }

  function clearProfileEditSession() {
    try { sessionStorage.removeItem(profileEditSessionKey()); } catch (_) {}
  }

  /** 手机号 URL 密文：避免地址栏明文 phone=186… */
  function normalizePhoneDigits(raw) {
    return String(raw || '').replace(/\s/g, '').replace(/\D/g, '');
  }

  function encodePhoneParam(phone) {
    const digits = normalizePhoneDigits(phone);
    if (!/^1\d{10}$/.test(digits)) return '';
    try {
      const b64 = btoa(digits).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
      return b64;
    } catch {
      return '';
    }
  }

  function decodePhoneParam(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';
    const asDigits = normalizePhoneDigits(s);
    if (/^1\d{10}$/.test(asDigits)) return asDigits;
    try {
      let b64 = s.replace(/-/g, '+').replace(/_/g, '/');
      const pad = (4 - (b64.length % 4)) % 4;
      if (pad) b64 += '='.repeat(pad);
      const decoded = atob(b64);
      const digits = normalizePhoneDigits(decoded);
      return /^1\d{10}$/.test(digits) ? digits : '';
    } catch {
      return '';
    }
  }

  function resolvePhoneFromSearchParams(searchParams) {
    const params = searchParams instanceof URLSearchParams
      ? searchParams
      : new URLSearchParams(String(searchParams || location.search || '').replace(/^\?/, ''));
    return decodePhoneParam(params.get('p')) || decodePhoneParam(params.get('phone'));
  }

  /** 把地址栏明文 phone 换成密文 p，避免分享/截图泄露 */
  function rewriteUrlPhoneToCipher(phone) {
    const digits = normalizePhoneDigits(phone);
    if (!/^1\d{10}$/.test(digits)) return false;
    const cipher = encodePhoneParam(digits);
    if (!cipher) return false;
    try {
      const u = new URL(location.href);
      const hadPlain = u.searchParams.has('phone');
      const curP = u.searchParams.get('p');
      if (!hadPlain && curP === cipher) return false;
      u.searchParams.delete('phone');
      u.searchParams.set('p', cipher);
      history.replaceState(null, '', `${u.pathname}${u.search}${u.hash}`);
      return true;
    } catch {
      return false;
    }
  }

  function phoneKey() {
    return 'meiqiu_member_phone';
  }

  function saveLocalMemberPhone(phone) {
    const digits = String(phone || '').replace(/\s/g, '').replace(/\D/g, '');
    if (!/^1\d{10}$/.test(digits)) return;
    try { localStorage.setItem(phoneKey(), digits); } catch (_) {}
  }

  function getLocalMemberPhone() {
    try { return localStorage.getItem(phoneKey()); } catch { return null; }
  }

  function saveLocalMemberId(id) {
    try { localStorage.setItem(localKey(), id); } catch (_) {}
  }

  function getLocalMemberId() {
    try { return localStorage.getItem(localKey()); } catch { return null; }
  }

  function saveLocalMemberToken(token) {
    if (!token) return;
    try { localStorage.setItem(tokenKey(), token); } catch (_) {}
  }

  function getLocalMemberToken() {
    try { return localStorage.getItem(tokenKey()); } catch { return null; }
  }

  function persistMemberSession(member) {
    if (!member?.memberId) return;
    saveLocalMemberId(member.memberId);
    if (member.profile?.phone) saveLocalMemberPhone(member.profile.phone);
    const token = member.qrPayload?.token;
    if (token) saveLocalMemberToken(token);
  }

  function clearMemberSession() {
    try {
      localStorage.removeItem(localKey());
      localStorage.removeItem(tokenKey());
    } catch (_) {}
  }

  let cachedPublicConfig = null;

  function buildRegisterPageUrl(publicBaseUrl) {
    const clientOrigin = (location.protocol === 'http:' || location.protocol === 'https:')
      ? location.origin.replace(/\/$/, '')
      : '';
    const base = String(publicBaseUrl || clientOrigin || '').replace(/\/$/, '');
    if (!base) return '';
    return `${base}/member-register.html`;
  }

  function isUsableRegisterUrl(url) {
    const s = String(url || '').trim();
    return s.startsWith('http://') || s.startsWith('https://');
  }

  /** 管理后台生成的登记/编辑链接统一以当前页面 origin 为前缀 */
  function rewriteToCurrentOrigin(url) {
    const s = String(url || '').trim();
    if (!s || !isOnlineMode()) return s;
    try {
      const parsed = new URL(s, location.origin);
      return `${location.origin}${parsed.pathname}${parsed.search}${parsed.hash}`;
    } catch (_) {
      return s;
    }
  }

  function resolveRegisterUrl(status) {
    const pub = status?.publicBaseUrl ? String(status.publicBaseUrl).replace(/\/$/, '') : '';
    const rawUrl = status?.registerUrl;
    if (rawUrl != null && typeof rawUrl === 'object') {
      // 后端曾误返回 Promise/{}，忽略并从 publicBaseUrl 重建
    } else if (isUsableRegisterUrl(rawUrl)) {
      const url = String(rawUrl).trim();
      const urlIsLocal = /localhost|127\.0\.0\.1|\[::1\]/i.test(url);
      const pubIsLocal = !pub || /localhost|127\.0\.0\.1|\[::1\]/i.test(pub);
      if (pub && urlIsLocal && !pubIsLocal) {
        try {
          const parsed = new URL(url);
          const rebuilt = new URL(buildRegisterPageUrl(pub));
          parsed.searchParams.forEach((val, key) => rebuilt.searchParams.set(key, val));
          return rewriteToCurrentOrigin(rebuilt.toString());
        } catch (_) {
          return rewriteToCurrentOrigin(buildRegisterPageUrl(pub));
        }
      }
      return rewriteToCurrentOrigin(url);
    }
    let out = buildRegisterPageUrl(pub);
    if (status?.ref) out = appendRegisterAdminRef(out, status.ref);
    return rewriteToCurrentOrigin(out);
  }

  function appendRegisterAdminRef(registerUrl, adminId) {
    const id = String(adminId || '').trim();
    const url = String(registerUrl || '').trim();
    if (!id || !url) return url;
    try {
      const u = new URL(url);
      u.searchParams.set('ref', id);
      return u.toString();
    } catch (_) {
      const sep = url.includes('?') ? '&' : '?';
      return `${url}${sep}ref=${encodeURIComponent(id)}`;
    }
  }

  function formatMemberSourceLabel(meta) {
    const src = String(meta?.source || '').trim() || '—';
    const by = String(meta?.registeredByAdminName || '').trim();
    return by ? `${src} · ${by}` : src;
  }

  function getRegisterQrImageUrl(size, registerUrl) {
    const base = getBase();
    if (!base) return '';
    const q = new URLSearchParams({
      size: String(size || 220),
      _: String(Date.now()),
    });
    const url = registerUrl != null ? String(registerUrl).trim() : '';
    if (url) q.set('url', url);
    return `${base}/api/members/register/qrcode?${q}`;
  }

  async function fetchPublicConfig() {
    if (cachedPublicConfig) return cachedPublicConfig;
    const base = getBase();
    if (!base) throw new Error('请通过服务器访问');
    const res = await fetch(`${base}/api/config`);
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || '获取服务配置失败');
    cachedPublicConfig = json;
    return json;
  }

  async function fetchWeChatJssdkConfig(pageUrl) {
    const base = getBase();
    if (!base) return { configured: false };
    const q = new URLSearchParams({ url: String(pageUrl || '').split('#')[0] });
    const res = await fetch(`${base}/api/wechat/jssdk-config?${q}`);
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { configured: false, error: json.error || '获取微信签名失败' };
    }
    return json;
  }

  async function fetchConfig() {
    const base = getBase();
    if (!base) throw new Error('请通过服务器访问');
    const res = await fetch(`${base}/api/members/config`);
    if (!res.ok) throw new Error('获取配置失败');
    return res.json();
  }

  async function getRegisterStatus(refOrOpts) {
    const base = getBase();
    if (!base) throw new Error('请通过服务器访问');
    const opts = typeof refOrOpts === 'object' && refOrOpts != null
      ? refOrOpts
      : { ref: refOrOpts };
    const params = new URLSearchParams();
    if (opts.ref) params.set('ref', String(opts.ref).trim());
    if (opts.channel) params.set('channel', String(opts.channel).trim());
    const q = params.toString() ? `?${params.toString()}` : '';
    const res = await fetch(`${base}/api/members/register/status${q}`);
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || '获取登记状态失败');
    const enabled = typeof json.enabled === 'boolean'
      ? json.enabled
      : (typeof json.registrationEnabled === 'boolean' ? json.registrationEnabled : json.enabled !== false);
    const merged = { ...json, enabled, registrationEnabled: enabled };
    merged.registerUrl = resolveRegisterUrl(merged);
    return merged;
  }

  async function register(data) {
    const base = getBase();
    if (!base) throw new Error(offlineMessage());
    const payload = { ...(data || {}) };
    const editSession = getProfileEditSession();
    // 编辑链接会话：无论 payload 是否已有 memberId，都必须带上 editToken
    if (editSession?.memberId) {
      if (!payload.memberId) payload.memberId = editSession.memberId;
      if (editSession.editToken) payload.editToken = editSession.editToken;
    }
    const legacyToken = getLocalMemberToken();
    if (legacyToken && !payload.token) payload.token = legacyToken;
    let res;
    try {
      const headers = {
        'Content-Type': 'application/json',
        ...memberAuthHeaders(),
      };
      res = await fetch(`${base}/api/members/register`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });
    } catch (e) {
      wrapNetworkError(e);
    }
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const fallback = res.status === 403
        ? '客户登记已暂停，已有会员可修改资料后保存'
        : '登记失败，请检查网络后重试';
      throw new Error(json.error || fallback);
    }
    if (!json.member || !json.member.memberId) {
      throw new Error('服务器未返回会员信息，保存可能失败，请联系主理人');
    }
    persistMemberSession(json.member);
    json.member._updated = !!json.updated;
    json.member._linkedSubmission = json.linkedSubmission || null;
    json.member._linkWarning = json.linkWarning || '';
    return json.member;
  }

  function memberAuthHeaders(extra = {}) {
    const headers = { ...extra };
    const id = getLocalMemberId();
    const token = getLocalMemberToken();
    if (id && token) {
      headers['X-Member-Id'] = id;
      headers['X-Member-Token'] = token;
    }
    const editSession = getProfileEditSession();
    if (editSession?.editToken) {
      headers['X-Profile-Edit-Token'] = editSession.editToken;
      if (editSession.memberId) headers['X-Member-Id'] = editSession.memberId;
    }
    if (window.AdminAuthSession?.getAuthHeaders) {
      Object.assign(headers, AdminAuthSession.getAuthHeaders());
    }
    return headers;
  }

  async function getMember(memberId) {
    const base = getBase();
    if (!base) throw new Error('请通过服务器访问');
    const res = await fetch(`${base}/api/members/${encodeURIComponent(memberId)}`, {
      headers: memberAuthHeaders(),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || '会员不存在');
    return json.member;
  }

  async function createProfileEditLink(memberId, pin) {
    const base = getBase();
    if (!base) throw new Error('请通过服务器访问');
    requireAdminAuth(pin);
    const res = await fetch(
      `${base}/api/manage/members/${encodeURIComponent(memberId)}/profile-edit-link`,
      { method: 'POST', headers: adminRequestHeaders(pin) }
    );
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || '生成编辑链接失败');
    if (json.url) json.url = rewriteToCurrentOrigin(json.url);
    return json;
  }

  async function verifyProfileEdit(editToken, memberId) {
    const base = getBase();
    if (!base) throw new Error('请通过服务器访问');
    // 优先 POST JSON，避免超长/特殊字符 query 被中间层截断或改写
    const token = String(editToken || '').trim().replace(/ /g, '+');
    const payload = { editToken: token };
    if (memberId) payload.memberId = String(memberId);
    let res;
    try {
      res = await fetch(`${base}/api/members/profile-edit/verify`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Profile-Edit-Token': token,
        },
        body: JSON.stringify(payload),
      });
    } catch (err) {
      wrapNetworkError(err);
    }
    // 兼容旧后端仅有 GET
    if (res && (res.status === 404 || res.status === 405)) {
      const q = `editToken=${encodeURIComponent(token)}${
        memberId ? `&memberId=${encodeURIComponent(String(memberId))}` : ''
      }`;
      res = await fetch(`${base}/api/members/profile-edit/verify?${q}`, {
        headers: { 'X-Profile-Edit-Token': token },
      });
    }
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const detail = json.error || json.code || `HTTP ${res.status}`;
      throw new Error(detail);
    }
    if (!json?.ok || !json?.member?.memberId) {
      throw new Error(json.error || '编辑链接校验失败');
    }
    return json;
  }

  async function verify(payload) {
    const base = getBase();
    if (!base) throw new Error('请通过服务器访问');
    const res = await fetch(`${base}/api/members/verify`, {
      method: 'POST',
      headers: adminRequestHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload),
    });
    return res.json();
  }

  async function listMembers(pin, filters = {}) {
    const base = getBase();
    if (!base) throw new Error('请通过服务器访问');
    const params = new URLSearchParams();
    const map = {
      page: 'page',
      pageSize: 'pageSize',
      q: 'q',
      search: 'q',
      status: 'status',
      gender: 'gender',
      follow: 'follow',
      city: 'city',
      education: 'education',
      income: 'income',
      marital: 'marital',
      children: 'children',
      hometown: 'hometown',
      occupation: 'occupation',
      housing: 'housing',
      appearanceType: 'appearanceType',
      appearanceScoreMin: 'appearanceScoreMin',
      appearanceScoreMax: 'appearanceScoreMax',
      source: 'source',
      sourceKeyword: 'sourceKeyword',
      registeredByAdminId: 'registeredByAdminId',
      seeking: 'seeking',
      loveExperience: 'loveExperience',
      sincerityStyle: 'sincerityStyle',
      workPace: 'workPace',
      careerLovePriority: 'careerLovePriority',
      nearTermFocus: 'nearTermFocus',
      ageMin: 'ageMin',
      ageMax: 'ageMax',
      heightMin: 'heightMin',
      heightMax: 'heightMax',
      registeredFrom: 'registeredFrom',
      registeredTo: 'registeredTo',
      expiresFrom: 'expiresFrom',
      expiresTo: 'expiresTo',
      complete: 'complete',
      tier: 'tier',
      planType: 'planType',
      chip: 'chip',
      chips: 'chips',
      assessed: 'assessed',
      profileReview: 'profileReview',
      materials: 'materials',
      archived: 'archived',
      sort: 'sort',
      lite: 'lite',
      full: 'full',
    };
    if (filters.lite == null && filters.full == null) params.set('lite', '1');
    Object.entries(map).forEach(([key, param]) => {
      const v = filters[key];
      if (v != null && String(v).trim() !== '') params.set(param, String(v).trim());
    });
    const qs = params.toString();
    const res = await fetch(`${base}/api/members${qs ? `?${qs}` : ''}`, {
      headers: adminRequestHeaders(pin),
    });
    const json = await res.json().catch(() => ({}));
    if (res.status === 401) throw new Error('登录已失效，请重新登录');
    if (res.status === 403 && json.code === 'DEFAULT_PIN_DISABLED') {
      throw new Error(json.error || '默认 PIN 已禁用，请使用环境变量 ADMIN_PIN 配置的 PIN');
    }
    if (res.status === 502) throw new Error(json.error || '后端未就绪，请运行「启动后端.bat」后刷新页面');
    if (!res.ok) throw new Error(json.error || '加载失败');
    return json;
  }

  /** Fetch all pages (for dropdowns); filters apply server-side. */
  async function listAllMembers(pin, filters = {}) {
    const all = [];
    let page = 1;
    let totalPages = 1;
    const pageSize = Math.min(100, Math.max(1, parseInt(filters.pageSize, 10) || 100));
    do {
      const data = await listMembers(pin, { ...filters, page, pageSize });
      all.push(...(data.members || []));
      totalPages = data.totalPages || 1;
      page += 1;
    } while (page <= totalPages);
    return all;
  }

  async function extendMember(memberId, days, pin) {
    const base = getBase();
    const res = await fetch(`${base}/api/members/${encodeURIComponent(memberId)}/extend`, {
      method: 'POST',
      headers: adminRequestHeaders(pin, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ days }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || '续期失败');
    return json.member;
  }

  async function setMemberExpiry(memberId, expiresAt, pin) {
    const base = getBase();
    const res = await fetch(`${base}/api/members/${encodeURIComponent(memberId)}/set-expiry`, {
      method: 'POST',
      headers: adminRequestHeaders(pin, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ expiresAt }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || '修改到期时间失败');
    return json.member;
  }

  async function deleteMember(memberId, pin) {
    const base = getBase();
    const res = await fetch(`${base}/api/members/${encodeURIComponent(memberId)}`, {
      method: 'DELETE',
      headers: adminRequestHeaders(pin),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || '删除失败');
    return json;
  }

  function downloadBlob(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  function csvEscape(val) {
    const s = String(val == null ? '' : val).replace(/"/g, '""');
    return `"${s}"`;
  }

  function membersToCsv(list) {
    const headers = [
      '会员ID', '姓名', '性别', '出生年', '手机', '微信', '城市', '籍贯',
      '身高cm', '体重kg', '学历', '院校', '职业', '单位性质', '收入', '婚姻', '住房', '车辆',
      '人格标签', '自我描述', '兴趣',
      '寻找类型', '接受异地', '年龄范围', '婚姻计划', '关于孩子',
      '作息', '饮食', '运动', '宠物', '社交', '颜值类型',
      '性格偏好', '加分项', '颜值偏好', '作息偏好', '饮食偏好', '运动偏好',
      '住房偏好', '车辆偏好',
      '会员等级', '派对配额', '已用派对', '登记日期', '到期日期', '状态', '剩余天数',
    ];
    const rows = list.map(m => {
      const p = m.profile || {};
      const v = m.values || {};
      const match = m.match || {};
      const pp = match.partnerPrefs || {};
      const ageRange = pp.ageMin != null || pp.ageMax != null
        ? `${pp.ageMin ?? ''}~${pp.ageMax ?? ''}`
        : (match.ageRange || '');
      return [
        m.memberId, p.name, p.gender, p.birthYear, p.phone, p.wechat, p.city, p.hometown,
        p.height, p.weight, p.education, p.school, p.occupation, p.industry, p.income,
        p.marital, p.housing, p.car,
        (v.personalityTags || []).join('、'), v.personalityDesc, v.hobbies,
        match.seekingType, match.acceptLongDistance, ageRange,
        match.marriagePlan, match.wantChildren,
        p.sleepSchedule || '', p.dietHabit || '', p.fitnessHabit || '', p.petAttitude || '', p.socialHabit || '', p.appearanceType || '',
        (pp.personalityPrefs || []).join('、'),
        (pp.niceToHave || []).join('、'),
        (pp.appearanceTypePrefs || []).join('、'),
        pp.sleepSchedulePref || '', pp.dietHabitPref || '', pp.fitnessHabitPref || '',
        pp.housingPref || '', pp.carPref || '',
        m.tier,
        m.dateQuotaTotal ?? m.meta?.dateQuotaTotal ?? '',
        m.dateQuotaUsed ?? m.meta?.dateQuotaUsed ?? '',
        formatDate(m.registeredAt), formatDate(m.expiresAt),
        m.expired ? '已过期' : '有效', m.daysLeft,
      ].map(csvEscape).join(',');
    });
    return '\uFEFF' + headers.map(csvEscape).join(',') + '\n' + rows.join('\n');
  }

  function exportCsv(list, label) {
    const date = formatDate(new Date().toISOString()).replace(/-/g, '');
    const suffix = label ? `_${label}` : '';
    downloadBlob(`嘿煤球会员${suffix}_${date}.csv`, membersToCsv(list), 'text/csv;charset=utf-8');
  }

  function exportJson(list, label) {
    const date = formatDate(new Date().toISOString()).replace(/-/g, '');
    const suffix = label ? `_${label}` : '';
    downloadBlob(
      `嘿煤球会员${suffix}_${date}.json`,
      JSON.stringify({ exportedAt: new Date().toISOString(), count: list.length, members: list }, null, 2),
      'application/json;charset=utf-8'
    );
  }

  function formatDate(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  async function getAssessmentQuestions() {
    const base = getBase();
    if (!base) throw new Error('请通过服务器访问');
    const res = await fetch(`${base}/api/assessment/questions`);
    if (!res.ok) throw new Error('获取题目失败');
    return res.json();
  }

  async function submitAssessment(memberId, answers, opts = {}) {
    const base = getBase();
    if (!base) throw new Error(offlineMessage());
    const headers = memberAuthHeaders({ 'Content-Type': 'application/json' });
    let res;
    try {
      res = await fetch(`${base}/api/members/${encodeURIComponent(memberId)}/assessment`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ answers }),
      });
    } catch (e) {
      wrapNetworkError(e);
    }
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || '提交失败，请检查网络后重试');
    return json;
  }

  async function getAssessment(memberId) {
    const base = getBase();
    if (!base) throw new Error('请通过服务器访问');
    const res = await fetch(`${base}/api/members/${encodeURIComponent(memberId)}/assessment`, {
      headers: memberAuthHeaders(),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || '获取失败');
    return json.assessment;
  }

  async function getAssessmentMatches(memberId, context) {
    const base = getBase();
    if (!base) throw new Error('请通过服务器访问');
    const q = new URLSearchParams();
    if (context?.eventId) q.set('event', context.eventId);
    if (context?.eventNumber) q.set('number', String(context.eventNumber));
    const res = await fetch(`${base}/api/members/${encodeURIComponent(memberId)}/assessment-matches?${q}`);
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || '加载匹配推荐失败');
    return json;
  }

  async function recordAssessmentMatchInterest(memberId, payload) {
    const base = getBase();
    if (!base) throw new Error('请通过服务器访问');
    const res = await fetch(`${base}/api/members/${encodeURIComponent(memberId)}/assessment-match-interest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload || {}),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || '登记失败');
    return json;
  }

  async function lookupByPhone(phone) {
    const base = getBase();
    if (!base) throw new Error(offlineMessage());
    const digits = String(phone || '').replace(/\s/g, '').replace(/\D/g, '');
    const res = await fetch(`${base}/api/members/lookup-by-phone`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: digits }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || '未找到该手机号');
    if (json.phone) saveLocalMemberPhone(json.phone);
    if (json.memberId) saveLocalMemberId(json.memberId);
    return json;
  }

  async function verifyByPhone(phone, pin) {
    const base = getBase();
    if (!base) throw new Error('请通过服务器访问');
    const res = await fetch(`${base}/api/manage/members/verify-by-phone`, {
      method: 'POST',
      headers: adminRequestHeaders(pin, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ phone }),
    });
    const json = await res.json().catch(() => ({}));
    if (res.status === 401) throw new Error(adminAuthError(json, '登录已失效，请重新登录管理后台'));
    if (res.status === 403 && json.code === 'DEFAULT_PIN_DISABLED') {
      throw new Error(adminAuthError(json, '默认 PIN 已禁用'));
    }
    if (!res.ok) throw new Error(json.error || json.message || '验证失败');
    return json;
  }

  async function recordVerification(pin, payload) {
    const base = getBase();
    if (!base) throw new Error('请通过服务器访问');
    const res = await fetch(`${base}/api/manage/verifications`, {
      method: 'POST',
      headers: adminRequestHeaders(pin, { 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload || {}),
    });
    const json = await res.json().catch(() => ({}));
    if (res.status === 401) throw new Error(adminAuthError(json, '登录已失效，请重新登录管理后台'));
    if (res.status === 403 && json.code === 'DEFAULT_PIN_DISABLED') {
      throw new Error(adminAuthError(json, '默认 PIN 已禁用'));
    }
    if (!res.ok) throw new Error(json.error || '记录验证失败');
    return json;
  }

  async function listVerifications(pin, filters = {}) {
    const base = getBase();
    if (!base) throw new Error('请通过服务器访问');
    const params = new URLSearchParams();
    if (filters.page) params.set('page', String(filters.page));
    if (filters.pageSize) params.set('pageSize', String(filters.pageSize));
    const q = filters.q || filters.search;
    if (q) params.set('q', String(q).trim());
    if (filters.memberId) params.set('memberId', String(filters.memberId).trim());
    const qs = params.toString();
    const res = await fetch(`${base}/api/manage/verifications${qs ? `?${qs}` : ''}`, {
      headers: adminRequestHeaders(pin),
    });
    const json = await res.json().catch(() => ({}));
    if (res.status === 401) throw new Error(adminAuthError(json, '登录已失效，请重新登录管理后台'));
    if (!res.ok) throw new Error(json.error || '加载验证记录失败');
    return json;
  }

  async function getVerificationStats(pin) {
    const base = getBase();
    if (!base) throw new Error('请通过服务器访问');
    const res = await fetch(`${base}/api/manage/verifications/stats`, {
      headers: adminRequestHeaders(pin),
    });
    const json = await res.json().catch(() => ({}));
    if (res.status === 401) throw new Error(adminAuthError(json, '登录已失效，请重新登录管理后台'));
    if (!res.ok) throw new Error(json.error || '加载统计失败');
    return json;
  }

  async function deleteVerification(pin, verificationId) {
    const base = getBase();
    if (!base) throw new Error('请通过服务器访问');
    const res = await fetch(`${base}/api/manage/verifications/${encodeURIComponent(verificationId)}`, {
      method: 'DELETE',
      headers: adminRequestHeaders(pin),
    });
    const json = await res.json().catch(() => ({}));
    if (res.status === 401) throw new Error(adminAuthError(json, '登录已失效，请重新登录管理后台'));
    if (!res.ok) throw new Error(json.error || '删除失败');
    return json;
  }

  async function listPhotos(memberId) {
    const base = getBase();
    if (!base) throw new Error('请通过服务器访问');
    const res = await fetch(`${base}/api/members/${encodeURIComponent(memberId)}/photos`, {
      headers: memberAuthHeaders(),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || '加载照片失败');
    return json.photos || [];
  }

  async function uploadPhotos(memberId, files, pin, opts = {}) {
    const base = getBase();
    if (!base) throw new Error('请通过服务器访问');
    if (!files?.length) throw new Error('请选择至少一张图片');
    let prepared = Array.from(files);
    if (typeof window !== 'undefined' && window.PhotoCompress?.normalizePhotoFiles) {
      prepared = await window.PhotoCompress.normalizePhotoFiles(prepared);
    }
    const form = new FormData();
    for (const file of prepared) form.append('photos', file);
    const token = pin ? null : getLocalMemberToken();
    const phoneDigits = !pin && opts.phone
      ? String(opts.phone).replace(/\s/g, '').replace(/\D/g, '')
      : '';
    if (token) form.append('token', token);
    if (phoneDigits) form.append('phone', phoneDigits);
    const editSession = !pin ? getProfileEditSession() : null;
    if (editSession?.memberId === memberId && editSession?.editToken) {
      form.append('editToken', editSession.editToken);
    }
    const hdrs = pin
      ? adminRequestHeaders(pin)
      : memberAuthHeaders();
    if (!pin && memberId) {
      const legacyToken = getLocalMemberToken();
      if (legacyToken) {
        hdrs['X-Member-Id'] = memberId;
        hdrs['X-Member-Token'] = legacyToken;
      }
    }
    const res = await fetch(`${base}/api/members/${encodeURIComponent(memberId)}/photos`, {
      method: 'POST',
      headers: hdrs,
      body: form,
    });
    const json = await res.json().catch(() => ({}));
    if (res.status === 401) throw new Error('无权上传照片');
    if (!res.ok) throw new Error(json.error || '上传失败');
    return json.photos || [];
  }

  async function verifyPortraitPhoto(file) {
    if (!file) throw new Error('请选择照片');
    return {
      ok: true,
      score: 0,
      reason: '',
      provider: 'disabled',
    };
  }

  async function updatePhotoMeta(memberId, photoId, patch, pin) {
    const base = getBase();
    if (!base) throw new Error('请通过服务器访问');
    requireAdminAuth(pin);
    const res = await fetch(
      `${base}/api/members/${encodeURIComponent(memberId)}/photos/${encodeURIComponent(photoId)}`,
      {
        method: 'PATCH',
        headers: adminRequestHeaders(pin, { 'Content-Type': 'application/json' }),
        body: JSON.stringify(patch || {}),
      }
    );
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || '更新照片信息失败');
    return json;
  }

  async function scorePhoto(memberId, photoId, pin) {
    const base = getBase();
    if (!base) throw new Error('请通过服务器访问');
    requireAdminAuth(pin);
    const res = await fetch(
      `${base}/api/members/${encodeURIComponent(memberId)}/photos/${encodeURIComponent(photoId)}/score`,
      { method: 'POST', headers: adminRequestHeaders(pin) }
    );
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || '打分失败');
    return json;
  }

  async function autoScorePhotos(memberId, pin) {
    const base = getBase();
    if (!base) throw new Error('请通过服务器访问');
    requireAdminAuth(pin);
    const res = await fetch(
      `${base}/api/members/${encodeURIComponent(memberId)}/photos/auto-score`,
      { method: 'POST', headers: adminRequestHeaders(pin) }
    );
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || '自动打分失败');
    return json;
  }

  async function deletePhoto(memberId, photoId, pin) {
    const base = getBase();
    if (!base) throw new Error('请通过服务器访问');
    const token = pin ? null : getLocalMemberToken();
    const editSession = !pin ? getProfileEditSession() : null;
    const qParts = [];
    if (token) qParts.push(`token=${encodeURIComponent(token)}`);
    if (editSession?.memberId === memberId && editSession?.editToken) {
      qParts.push(`editToken=${encodeURIComponent(editSession.editToken)}`);
    }
    const q = qParts.length ? `?${qParts.join('&')}` : '';
    const hdrs = pin ? adminRequestHeaders(pin) : memberAuthHeaders();
    if (!pin && memberId) {
      const legacyToken = getLocalMemberToken();
      if (legacyToken) {
        hdrs['X-Member-Id'] = memberId;
        hdrs['X-Member-Token'] = legacyToken;
      }
    }
    const res = await fetch(
      `${base}/api/members/${encodeURIComponent(memberId)}/photos/${encodeURIComponent(photoId)}${q}`,
      {
        method: 'DELETE',
        headers: hdrs,
      }
    );
    const json = await res.json().catch(() => ({}));
    if (res.status === 401) throw new Error(pin ? adminAuthError(json, '登录已失效，请重新登录管理后台') : '无权删除照片');
    if (!res.ok) throw new Error(json.error || '删除失败');
    return json;
  }

  async function listMaterials(memberId, pin) {
    const base = getBase();
    if (!base) throw new Error('请通过服务器访问');
    requireAdminAuth(pin);
    const res = await fetch(`${base}/api/members/${encodeURIComponent(memberId)}/materials`, {
      headers: adminRequestHeaders(pin),
    });
    const json = await res.json().catch(() => ({}));
    if (res.status === 401) throw new Error(adminAuthError(json, '登录已失效，请重新登录管理后台'));
    if (!res.ok) throw new Error(json.error || '加载材料失败');
    return json;
  }

  async function uploadMaterial(memberId, kind, file, pin) {
    const base = getBase();
    if (!base) throw new Error('请通过服务器访问');
    requireAdminAuth(pin);
    if (!file) throw new Error('请选择文件');
    let prepared = file;
    const isImage = /^image\//i.test(file.type || '')
      || /\.(jpe?g|png|webp|heic|heif)$/i.test(file.name || '');
    if (isImage && typeof window !== 'undefined' && window.PhotoCompress?.normalizePhotoFile) {
      prepared = await window.PhotoCompress.normalizePhotoFile(file);
    }
    const form = new FormData();
    form.append('file', prepared, prepared.name || file.name || 'material');
    const res = await fetch(
      `${base}/api/members/${encodeURIComponent(memberId)}/materials/${encodeURIComponent(kind)}`,
      {
        method: 'POST',
        headers: adminRequestHeaders(pin),
        body: form,
      }
    );
    const json = await res.json().catch(() => ({}));
    if (res.status === 401) throw new Error(adminAuthError(json, '登录已失效，请重新登录管理后台'));
    if (!res.ok) throw new Error(json.error || '上传失败');
    return json;
  }

  async function deleteMaterial(memberId, kind, pin) {
    const base = getBase();
    if (!base) throw new Error('请通过服务器访问');
    requireAdminAuth(pin);
    const res = await fetch(
      `${base}/api/members/${encodeURIComponent(memberId)}/materials/${encodeURIComponent(kind)}`,
      {
        method: 'DELETE',
        headers: adminRequestHeaders(pin),
      }
    );
    const json = await res.json().catch(() => ({}));
    if (res.status === 401) throw new Error(adminAuthError(json, '登录已失效，请重新登录管理后台'));
    if (!res.ok) throw new Error(json.error || '删除失败');
    return json;
  }

  async function renderQr(canvas, payload) {
    const text = JSON.stringify(payload);
    const size = 200;
    if (typeof QRCode !== 'undefined' && QRCode.toCanvas) {
      await QRCode.toCanvas(canvas, text, {
        width: size,
        margin: 1,
        errorCorrectionLevel: 'M',
        color: { dark: '#111111', light: '#ffffff' },
      });
      canvas.width = size;
      canvas.height = size;
      canvas.style.width = `${size}px`;
      canvas.style.height = `${size}px`;
      return;
    }
    const base = getBase();
    if (!base) throw new Error('无法生成二维码');
    const q = new URLSearchParams({ _: String(Date.now()) });
    if (payload.token) q.set('token', payload.token);
    const res = await fetch(
      `${base}/api/members/${encodeURIComponent(payload.memberId)}/qrcode?${q}`
    );
    if (!res.ok) throw new Error('二维码加载失败');
    const blob = await res.blob();
    const bitmap = await createImageBitmap(blob);
    canvas.width = size;
    canvas.height = size;
    canvas.style.width = `${size}px`;
    canvas.style.height = `${size}px`;
    canvas.getContext('2d').drawImage(bitmap, 0, 0, size, size);
  }

  return {
    getBase,
    isOnlineMode,
    offlineMessage,
    saveLocalMemberId,
    getLocalMemberId,
    saveLocalMemberPhone,
    getLocalMemberPhone,
    encodePhoneParam,
    decodePhoneParam,
    resolvePhoneFromSearchParams,
    rewriteUrlPhoneToCipher,
    saveLocalMemberToken,
    getLocalMemberToken,
    persistMemberSession,
    clearMemberSession,
    fetchConfig,
    fetchPublicConfig,
    fetchWeChatJssdkConfig,
    buildRegisterPageUrl,
    resolveRegisterUrl,
    rewriteToCurrentOrigin,
    appendRegisterAdminRef,
    formatMemberSourceLabel,
    getRegisterQrImageUrl,
    getRegisterStatus,
    register,
    getMember,
    createProfileEditLink,
    verifyProfileEdit,
    saveProfileEditSession,
    getProfileEditSession,
    clearProfileEditSession,
    verify,
    lookupByPhone,
    verifyByPhone,
    recordVerification,
    listVerifications,
    getVerificationStats,
    deleteVerification,
    listPhotos,
    uploadPhotos,
    verifyPortraitPhoto,
    updatePhotoMeta,
    scorePhoto,
    autoScorePhotos,
    deletePhoto,
    listMaterials,
    uploadMaterial,
    deleteMaterial,
    listMembers,
    listAllMembers,
    extendMember,
    setMemberExpiry,
    deleteMember,
    formatDate,
    getAssessmentQuestions,
    submitAssessment,
    getAssessment,
    getAssessmentMatches,
    recordAssessmentMatchInterest,
    renderQr,
    exportCsv,
    exportJson,
  };
})();
