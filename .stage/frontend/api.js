/**
 * 心动互选 API
 */
window.HeartPickAPI = (function () {
  const EVENT_MIN = 2;
  const EVENT_MAX = 64;
  /** 禁止路径/控制类字符，其余任意（含中文、空格等）均可 */
  const EVENT_ID_FORBIDDEN_RE = /[\\/:*?"<>|\x00-\x1F\x7F]/;

  function normalizeEventIdChars(raw) {
    return String(raw ?? '')
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      .replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
      .trim();
  }

  function readEventIdFromLocation() {
    try {
      const fromSearch = new URLSearchParams(location.search).get('event');
      if (fromSearch) return fromSearch;
    } catch (_) {}
    try {
      const hash = (location.hash || '').replace(/^#/, '');
      const qIdx = hash.indexOf('?');
      if (qIdx >= 0) {
        const fromHash = new URLSearchParams(hash.slice(qIdx + 1)).get('event');
        if (fromHash) return fromHash;
      }
    } catch (_) {}
    try {
      if (window.parent !== window && window.parent.AdminShell?.parseHash) {
        const hash = window.parent.AdminShell.parseHash();
        if (hash?.query) {
          const fromParent = new URLSearchParams(hash.query).get('event');
          if (fromParent) return fromParent;
        }
      }
    } catch (_) {}
    return null;
  }

  function parseEventId(raw) {
    if (raw === undefined) {
      raw = readEventIdFromLocation();
    }
    if (raw == null || raw === '') return null;
    const id = normalizeEventIdChars(raw);
    if (id.length < EVENT_MIN || id.length > EVENT_MAX) return null;
    if (EVENT_ID_FORBIDDEN_RE.test(id)) return null;
    return id;
  }

  function showEventGate(role, reason) {
    const isAdmin = role === 'admin';
    document.title = reason === 'not_active' ? '活动未开启' : '无法访问';
    let title = '无法打开页面';
    let desc = isAdmin
      ? '主理人后台需使用带 <strong>活动 ID</strong> 的链接访问。'
      : '请扫描活动现场二维码进入。';

    if (reason === 'not_active') {
      title = '活动尚未开启';
      desc = isAdmin
        ? '请先在后台填写并<strong>保存活动配置</strong>，保存后客户才能扫码进入。'
        : '该活动尚未开放，请联系主理人获取最新二维码。';
    } else if (reason === 'closed') {
      title = '互选已结束';
      desc = isAdmin
        ? '本场互选已关闭。可在后台点击「重新开启互选」恢复客户填写。'
        : '主理人已结束本场互选，无法继续填写或修改。';
    } else if (reason === 'offline') {
      title = '无法连接服务器';
      desc = '请扫描现场二维码，或确认活动服务器已启动。';
    }

    document.body.innerHTML = `
      <style>
        * { box-sizing: border-box; margin: 0; padding: 0; }
        body {
          font-family: -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif;
          min-height: 100dvh;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 24px;
          background: #ffc400;
          color: #111;
        }
        .gate {
          max-width: 400px;
          text-align: center;
          background: #fff;
          padding: 36px 24px;
          border-radius: 16px;
          box-shadow: 0 8px 32px rgba(0,0,0,0.12);
        }
        .gate .icon { font-size: 2.5rem; margin-bottom: 12px; }
        .gate h1 { font-size: 1.2rem; font-weight: 800; margin-bottom: 10px; }
        .gate p { font-size: 0.9rem; color: #666; line-height: 1.6; }
      </style>
      <div class="gate">
        <div class="icon">${reason === 'not_active' ? '⏳' : reason === 'closed' ? '🔒' : '🔒'}</div>
        <h1>${title}</h1>
        <p>${desc}</p>
      </div>`;
  }

  function requireEventOrBlock(role) {
    const id = parseEventId();
    if (!id) showEventGate(role, 'no_param');
    return id;
  }

  const ADMIN_LAST_EVENT_KEY = 'heartpick_admin_last_event';
  const ADMIN_DAILY_EVENT_KEY = 'heartpick_admin_daily_event_v1';
  const HEARTPICK_NAV_SEEN_KEY = 'heartpick_nav_seen_v1';

  function todayDayKey() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}${m}${day}`;
  }

  function getAdminDailyEvent() {
    try {
      const raw = localStorage.getItem(ADMIN_DAILY_EVENT_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed?.dayKey === todayDayKey()) {
        return parseEventId(parsed.eventId);
      }
    } catch (_) {}
    return null;
  }

  function saveAdminDailyEvent(eventId) {
    try {
      const id = parseEventId(eventId);
      if (!id) return;
      localStorage.setItem(ADMIN_DAILY_EVENT_KEY, JSON.stringify({
        dayKey: todayDayKey(),
        eventId: id,
      }));
    } catch (_) {}
  }

  function getAdminLastEvent() {
    try {
      return parseEventId(localStorage.getItem(ADMIN_LAST_EVENT_KEY));
    } catch {
      return null;
    }
  }

  function saveAdminLastEvent(eventId) {
    try {
      const id = parseEventId(eventId);
      if (id) localStorage.setItem(ADMIN_LAST_EVENT_KEY, id);
    } catch (_) {}
  }

  function getHeartpickNavSeen() {
    try {
      const raw = localStorage.getItem(HEARTPICK_NAV_SEEN_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function markHeartpickNavSeen(eventId, submissionCount) {
    try {
      const id = parseEventId(eventId);
      if (!id) return;
      localStorage.setItem(HEARTPICK_NAV_SEEN_KEY, JSON.stringify({
        eventId: id,
        count: Math.max(0, parseInt(submissionCount, 10) || 0),
        seenAt: new Date().toISOString(),
      }));
    } catch (_) {}
  }

  async function verifyEventHasConfig(eventId) {
    const base = getBase();
    const id = parseEventId(eventId);
    if (!base || !id) return false;
    try {
      const res = await fetch(`${base}/api/events/verify?event=${encodeURIComponent(id)}`);
      if (!res.ok) return false;
      const json = await res.json().catch(() => ({}));
      return json.hasConfig === true;
    } catch {
      return false;
    }
  }

  async function fetchRecentEvents(limit = 10) {
    const base = getBase();
    if (!base) return [];
    try {
      const res = await fetch(`${base}/api/events/recent?limit=${encodeURIComponent(limit)}`);
      if (!res.ok) return [];
      const json = await res.json().catch(() => ({}));
      return json.events || [];
    } catch {
      return [];
    }
  }

  function adoptAdminEventInUrl(eventId) {
    const id = parseEventId(eventId);
    if (!id) return null;
    saveAdminLastEvent(id);
    saveAdminDailyEvent(id);
    const target = buildUrl('index.html', id);
    if (location.pathname.endsWith('index.html') || location.pathname.endsWith('/')) {
      history.replaceState(null, '', target);
    } else {
      location.replace(target);
    }
    return id;
  }

  /** Admin index.html: resolve event from URL, last visit, or latest session. */
  async function resolveAdminEventAsync() {
    const fromUrl = parseEventId();
    if (fromUrl) {
      saveAdminLastEvent(fromUrl);
      return fromUrl;
    }
    if (!isOnlineMode()) return null;

    const last = getAdminLastEvent();
    if (last && await verifyEventHasConfig(last)) {
      return adoptAdminEventInUrl(last);
    }

    const events = await fetchRecentEvents(10);
    if (events.length) {
      const pick = events.find((e) => e.status === 'open') || events[0];
      const id = parseEventId(pick?.eventId);
      if (id) return adoptAdminEventInUrl(id);
    }
    return null;
  }

  function suggestNewEventId() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `E${y}${m}${day}-01`;
  }

  /** Shell nav / hash default: URL → today's persisted ID → suggested ID for today. */
  function resolveDefaultHeartpickEventId() {
    const fromUrl = parseEventId();
    if (fromUrl) return fromUrl;
    const daily = getAdminDailyEvent();
    if (daily) return daily;
    return suggestNewEventId();
  }

  function statusLabel(status) {
    if (status === 'open') return '进行中';
    if (status === 'closed') return '已结束';
    if (status === 'draft') return '草稿';
    return status || '—';
  }

  /** Modal picker when no ?event= and auto-resolve found nothing. */
  async function showAdminEventPickerModal() {
    const events = await fetchRecentEvents(20);
    const suggested = suggestNewEventId();
    const offline = !isOnlineMode();

    return new Promise((resolve) => {
      const overlay = document.createElement('div');
      overlay.className = 'mq-admin-event-picker-overlay';
      overlay.setAttribute('role', 'dialog');
      overlay.setAttribute('aria-modal', 'true');
      overlay.setAttribute('aria-label', '选择活动');

      const listHtml = events.length
        ? events.map((e) => {
          const title = e.title ? ` · ${e.title}` : '';
          const st = e.status === 'open' ? 'open' : 'closed';
          return `<button type="button" class="mq-event-pick-row" data-event-id="${String(e.eventId).replace(/"/g, '&quot;')}">
            <span class="mq-event-pick-id">${e.eventId}${title}</span>
            <span class="mq-event-pick-status ${st}">${statusLabel(e.status)}</span>
          </button>`;
        }).join('')
        : '<p class="mq-event-pick-empty">暂无已保存的活动，可在下方输入新活动 ID 进入后台创建。</p>';

      overlay.innerHTML = `
        <style>
          .mq-admin-event-picker-overlay {
            position: fixed; inset: 0; z-index: 10000;
            display: flex; align-items: center; justify-content: center;
            padding: 20px; background: rgba(0,0,0,0.45);
            font-family: -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif;
          }
          .mq-admin-event-picker {
            width: min(440px, 100%); max-height: min(85vh, 560px); overflow: auto;
            background: #fff; border-radius: 16px; padding: 24px 20px;
            box-shadow: 0 12px 40px rgba(0,0,0,0.18);
          }
          .mq-admin-event-picker h2 { font-size: 1.15rem; font-weight: 800; margin: 0 0 8px; color: #111; }
          .mq-admin-event-picker .hint { font-size: 0.85rem; color: #666; margin: 0 0 16px; line-height: 1.5; }
          .mq-event-pick-list { display: flex; flex-direction: column; gap: 8px; margin-bottom: 16px; }
          .mq-event-pick-row {
            display: flex; align-items: center; justify-content: space-between; gap: 10px;
            width: 100%; padding: 12px 14px; border: 2px solid #eee; border-radius: 10px;
            background: #fff; cursor: pointer; font-family: inherit; text-align: left;
          }
          .mq-event-pick-row:hover { border-color: #111; background: #fffdf5; }
          .mq-event-pick-id { font-size: 0.88rem; font-weight: 700; color: #111; word-break: break-all; }
          .mq-event-pick-status { font-size: 0.72rem; font-weight: 700; padding: 3px 8px; border-radius: 999px; white-space: nowrap; }
          .mq-event-pick-status.open { background: #141414; color: #ffc400; }
          .mq-event-pick-status.closed { background: #eee; color: #666; }
          .mq-event-pick-empty { font-size: 0.85rem; color: #888; margin: 0 0 12px; line-height: 1.5; }
          .mq-event-pick-manual label { display: block; font-size: 0.82rem; font-weight: 700; margin-bottom: 6px; }
          .mq-event-pick-manual input {
            width: 100%; min-height: 44px; padding: 10px 12px; border: 2px solid #ddd;
            border-radius: 8px; font-family: ui-monospace, monospace; font-size: 0.9rem;
          }
          .mq-event-pick-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 14px; }
          .mq-event-pick-actions button {
            flex: 1 1 120px; min-height: 44px; padding: 10px 16px; border-radius: 8px;
            font-weight: 700; font-family: inherit; cursor: pointer; font-size: 0.88rem;
          }
          .mq-event-pick-go { background: #111; color: #ffc400; border: 2px solid #111; }
          .mq-event-pick-suggest { background: #fff; color: #111; border: 2px solid #ddd; }
        </style>
        <div class="mq-admin-event-picker">
          <h2>选择本场活动</h2>
          <p class="hint">${offline
            ? '当前未连接服务器，请手动输入活动 ID，或通过 http://电脑IP:8080 访问。'
            : '未指定活动 ID。可选最近场次，或输入新活动 ID 进入后台。'}</p>
          <div class="mq-event-pick-list">${listHtml}</div>
          <div class="mq-event-pick-manual">
            <label for="mqEventPickInput">活动 ID</label>
            <input type="text" id="mqEventPickInput" placeholder="${suggested}" value="${events.length === 1 ? events[0].eventId : ''}">
          </div>
          <div class="mq-event-pick-actions">
            <button type="button" class="mq-event-pick-go" id="mqEventPickGo">进入后台</button>
            <button type="button" class="mq-event-pick-suggest" id="mqEventPickSuggest">使用建议 ID</button>
          </div>
        </div>`;

      function cleanup() {
        overlay.remove();
      }

      function pick(id) {
        const parsed = parseEventId(id);
        if (!parsed) {
          alert('活动 ID 无效：须为 2～64 位，勿含 \\ / : * ? " < > | 等特殊符号');
          return;
        }
        cleanup();
        resolve(parsed);
      }

      overlay.querySelectorAll('.mq-event-pick-row').forEach((btn) => {
        btn.addEventListener('click', () => pick(btn.dataset.eventId));
      });
      overlay.querySelector('#mqEventPickGo').addEventListener('click', () => {
        const input = overlay.querySelector('#mqEventPickInput');
        pick(input?.value?.trim() || suggested);
      });
      overlay.querySelector('#mqEventPickSuggest').addEventListener('click', () => {
        const input = overlay.querySelector('#mqEventPickInput');
        if (input) input.value = suggested;
      });

      document.body.appendChild(overlay);
      const input = overlay.querySelector('#mqEventPickInput');
      if (input) {
        input.focus();
        input.select();
      }
    });
  }

  /** Admin index.html entry: URL param → today's persisted ID → suggested new ID for today. */
  async function ensureAdminEvent() {
    const fromUrl = parseEventId();
    if (fromUrl) {
      saveAdminLastEvent(fromUrl);
      saveAdminDailyEvent(fromUrl);
      return fromUrl;
    }

    const daily = getAdminDailyEvent();
    if (daily) return adoptAdminEventInUrl(daily);

    return adoptAdminEventInUrl(suggestNewEventId());
  }

  async function verifyEventActive(eventId) {
    const base = getBase();
    if (!base) return false;
    const id = eventId || parseEventId();
    if (!id) return false;
    const res = await fetch(`${base}/api/events/verify?event=${encodeURIComponent(id)}`);
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return false;
    return json.active === true;
  }

  /** 客户页：必须 event 参数 + 后台已保存配置 */
  async function requireActiveEventOrBlock() {
    const id = parseEventId();
    if (!id) {
      showEventGate('participant', 'no_param');
      return null;
    }
    if (!getBase()) {
      showEventGate('participant', 'offline');
      return null;
    }
    try {
      const base = getBase();
      const res = await fetch(`${base}/api/events/verify?event=${encodeURIComponent(id)}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        showEventGate('participant', 'offline');
        return null;
      }
      if (!json.hasConfig) {
        showEventGate('participant', 'not_active');
        return null;
      }
      if (!json.active) {
        showEventGate('participant', 'closed');
        return null;
      }
      window.HEARTPICK_EVENT_META = {
        canSelect: !!json.canSelect,
        selectOpen: !!json.selectOpen,
        selectClosesAt: json.selectClosesAt,
        selectDeadline: json.selectDeadline || null,
        selectDurationHours: json.selectDurationHours || 4,
        selectMsLeft: json.selectMsLeft ?? 0,
        closedReason: json.closedReason || null,
      };
    } catch {
      showEventGate('participant', 'offline');
      return null;
    }
    return id;
  }

  function getEventMeta() {
    return window.HEARTPICK_EVENT_META || {
      canSelect: true,
      selectOpen: true,
      selectDurationHours: 4,
      selectMsLeft: 0,
      selectDeadline: null,
      closedReason: null,
    };
  }

  function buildUrl(filename, eventId, extraParams) {
    const u = new URL(filename, location.href);
    u.searchParams.set('event', eventId);
    if (extraParams) {
      Object.entries(extraParams).forEach(([k, v]) => {
        if (v != null) u.searchParams.set(k, v);
      });
    }
    return u.pathname + u.search;
  }

  /** 客户公开页链接：始终相对站点根路径（勿带 /mq-staff） */
  function buildPublicUrl(filename, eventId, extraParams) {
    const name = String(filename || '').replace(/^\.\//, '').replace(/^\//, '');
    const u = new URL(`/${name}`, 'http://local.invalid');
    if (eventId) u.searchParams.set('event', eventId);
    if (extraParams) {
      Object.entries(extraParams).forEach(([k, v]) => {
        if (v != null && String(v).trim() !== '') u.searchParams.set(k, String(v));
      });
    }
    return u.pathname + u.search;
  }

  function getBase() {
    const params = new URLSearchParams(location.search);
    const fromUrl = params.get('api');
    if (fromUrl) return fromUrl.replace(/\/$/, '');
    if (window.HEARTPICK_API_BASE) return String(window.HEARTPICK_API_BASE).replace(/\/$/, '');
    if (location.protocol === 'http:' || location.protocol === 'https:') {
      return location.origin;
    }
    return null;
  }

  /** 管理端请求头：JWT（壳层登录）或 PIN 会话 */
  function adminRequestHeaders(extra = {}) {
    const base = { ...(extra || {}) };
    if (window.AdminAuthSession?.getAuthHeaders) {
      return AdminAuthSession.getAuthHeaders(base);
    }
    if (window.AdminPinSession?.getAuthHeaders) {
      return AdminPinSession.getAuthHeaders(base);
    }
    try {
      if (window.parent !== window && window.parent.AdminAuthSession?.getAuthHeaders) {
        return window.parent.AdminAuthSession.getAuthHeaders(base);
      }
    } catch (_) {}
    return base;
  }

  function isOnlineMode() {
    return !!getBase();
  }

  function localDoneKey(eventId) {
    return `heartpick_done_${eventId}`;
  }

  function localBindKey(eventId) {
    return `heartpick_bind_${eventId}`;
  }

  function saveLocalBind(eventId, from, phone) {
    try {
      localStorage.setItem(localBindKey(eventId), JSON.stringify({
        from,
        phone: String(phone || '').replace(/\s/g, ''),
      }));
    } catch (_) {}
  }

  function getLocalBind(eventId) {
    try {
      const raw = localStorage.getItem(localBindKey(eventId));
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function clearLocalBind(eventId) {
    try {
      localStorage.removeItem(localBindKey(eventId));
    } catch (_) {}
  }

  function saveLocalDone(eventId, submission) {
    try {
      localStorage.setItem(localDoneKey(eventId), JSON.stringify({
        from: submission.from,
        picks: submission.picks || [],
        gender: submission.gender,
        vibeTags: submission.vibeTags || [],
        timestamp: submission.timestamp || new Date().toISOString(),
      }));
    } catch (_) {}
  }

  function getLocalDone(eventId) {
    try {
      const raw = localStorage.getItem(localDoneKey(eventId));
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function clearLocalDone(eventId) {
    try {
      localStorage.removeItem(localDoneKey(eventId));
    } catch (_) {}
  }

  async function checkStatus(from, phone) {
    const base = getBase();
    if (!base) throw new Error('OFFLINE');
    const eventId = parseEventId();
    if (!eventId) throw new Error('缺少活动 ID');
    const normalized = String(phone || getLocalBind(eventId)?.phone || '').replace(/\s/g, '');
    if (!/^1\d{10}$/.test(normalized)) throw new Error('请先绑定手机号');
    const res = await fetch(
      `${base}/api/submissions/status?event=${encodeURIComponent(eventId)}&from=${encodeURIComponent(from)}&phone=${encodeURIComponent(normalized)}`
    );
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || '查询失败');
    return json;
  }

  async function claimNumber(from, phone, gender, eventId) {
    const base = getBase();
    if (!base) throw new Error('OFFLINE');
    const id = eventId || parseEventId();
    if (!id) throw new Error('缺少活动 ID');
    const res = await fetch(`${base}/api/submissions/claim-number`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        eventId: id,
        from,
        phone: String(phone || '').trim(),
        gender,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(json.error || '绑定失败');
      if (json.code) err.code = json.code;
      throw err;
    }
    return json;
  }

  async function bindMemberByPhone(from, phone, eventId) {
    const base = getBase();
    if (!base) throw new Error('OFFLINE');
    const id = eventId || parseEventId();
    if (!id) throw new Error('缺少活动 ID');
    const res = await fetch(`${base}/api/submissions/bind-by-phone`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventId: id, from, phone: String(phone || '').trim() }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(json.error || '绑定失败');
      if (json.code) err.code = json.code;
      throw err;
    }
    return json;
  }

  async function submit(data) {
    const base = getBase();
    if (!base) throw new Error('OFFLINE');
    const eventId = parseEventId();
    if (!eventId) throw new Error('缺少活动 ID');
    const res = await fetch(`${base}/api/submissions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...data, eventId }),
    });
    const json = await res.json().catch(() => ({}));
    if (res.status === 409) {
      const err = new Error(json.error || '该编号已提交过');
      err.code = 'ALREADY_SUBMITTED';
      err.submission = json.submission || { from: data.from, picks: data.picks, gender: data.gender };
      throw err;
    }
    if (!res.ok) {
      const err = new Error(json.error || '提交失败，请检查网络');
      if (json.code) err.code = json.code;
      throw err;
    }
    return json;
  }

  async function fetchAll(eventId) {
    const meta = await fetchAllWithMeta(eventId);
    return meta.submissions || [];
  }

  async function fetchAllWithMeta(eventId) {
    const base = getBase();
    if (!base) throw new Error('OFFLINE');
    const id = eventId || parseEventId();
    if (!id) throw new Error('缺少活动 ID');
    const res = await fetch(`${base}/api/submissions?event=${encodeURIComponent(id)}`, {
      headers: adminRequestHeaders(),
    });
    const json = await res.json().catch(() => ({}));
    if (res.status === 401) {
      // 心动互选页以前只支持 PIN，没有账号 JWT；未登录时直接回后台登录，
      // 避免页面反复请求并刷出 401 控制台错误。
      try {
        if (window.top && window.top !== window) {
          window.top.location.href = 'admin-shell.html#member-manage';
        } else {
          location.href = 'admin-shell.html#member-manage';
        }
      } catch (_) {}
      throw new Error('登录已失效，请重新登录');
    }
    if (!res.ok) throw new Error(json.error || '拉取失败');
    return {
      submissions: json.submissions || [],
      pickCount: json.pickCount,
      linkedCount: json.linkedCount,
      count: json.count,
    };
  }

  async function getServerInfo() {
    const base = getBase();
    if (!base) return null;
    const eventId = parseEventId();
    const q = eventId ? `?event=${encodeURIComponent(eventId)}` : '';
    const res = await fetch(`${base}/api/server-info${q}`);
    if (!res.ok) return null;
    return res.json();
  }

  async function fetchConfig(eventId) {
    const base = getBase();
    if (!base) throw new Error('OFFLINE');
    const id = eventId || parseEventId();
    const res = await fetch(`${base}/api/events/config?event=${encodeURIComponent(id)}`);
    const json = await res.json().catch(() => ({}));
    if (res.status === 404) {
      const err = new Error(json.error || '活动未开启');
      err.code = 'NOT_ACTIVE';
      throw err;
    }
    if (!res.ok) throw new Error(json.error || '获取活动配置失败');
    const cfg = json.config || {};
    return {
      ...cfg,
      canSelect: json.canSelect !== false,
      selectOpen: json.selectOpen !== false,
      selectClosesAt: json.selectClosesAt,
      selectDeadline: cfg.selectDeadline || json.selectDeadline || null,
      selectDurationHours: json.selectDurationHours || 4,
      selectMsLeft: json.selectMsLeft ?? 0,
      closedReason: cfg.closedReason || json.closedReason || null,
    };
  }

  async function saveVibeProfile(from, payload, eventId) {
    const base = getBase();
    if (!base) throw new Error('OFFLINE');
    const id = eventId || parseEventId();
    const res = await fetch(`${base}/api/submissions/vibe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventId: id, from, ...payload }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || '保存失败');
    return json;
  }

  async function fetchRecommendations(from, eventId, options) {
    const base = getBase();
    if (!base) throw new Error('OFFLINE');
    const id = eventId || parseEventId();
    const q = new URLSearchParams({
      event: id,
      from: String(from),
      limit: String(options?.limit || 3),
      stage: options?.stage || 'phone',
      random: options?.random === false ? '0' : '1',
    });
    const phone = options?.phone || getLocalBind(id)?.phone;
    if (phone) q.set('phone', String(phone).replace(/\s/g, ''));
    const res = await fetch(`${base}/api/submissions/recommendations?${q}`);
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || '加载推荐失败');
    return json;
  }

  async function fetchRecommendationsBatch(eventId, options) {
    const base = getBase();
    if (!base) throw new Error('OFFLINE');
    const id = eventId || parseEventId();
    const q = new URLSearchParams({
      event: id,
      limit: String(options?.limit || 3),
    });
    const res = await fetch(`${base}/api/submissions/recommendations-batch?${q}`, {
      headers: adminRequestHeaders(),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || '加载推荐失败');
    return json;
  }

  async function fetchNumberPresets(eventId) {
    const base = getBase();
    if (!base) throw new Error('OFFLINE');
    const id = eventId || parseEventId();
    if (!id) throw new Error('缺少活动 ID');
    const res = await fetch(`${base}/api/events/number-presets?event=${encodeURIComponent(id)}`, {
      headers: adminRequestHeaders(),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || '加载预设失败');
    return json;
  }

  async function saveNumberPresets(eventId, presets) {
    const base = getBase();
    if (!base) throw new Error('OFFLINE');
    const id = eventId || parseEventId();
    if (!id) throw new Error('缺少活动 ID');
    const res = await fetch(`${base}/api/events/number-presets`, {
      method: 'PUT',
      headers: adminRequestHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ eventId: id, presets }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || '保存预设失败');
    return json;
  }

  async function lookupNumberPreset(from, eventId) {
    const base = getBase();
    if (!base) return null;
    const id = eventId || parseEventId();
    if (!id) return null;
    const num = parseInt(from, 10);
    if (isNaN(num) || num < 1) return null;
    const res = await fetch(
      `${base}/api/events/number-presets/lookup?event=${encodeURIComponent(id)}&from=${encodeURIComponent(num)}`
    );
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return null;
    return json.preset || null;
  }

  async function saveConfig(config) {
    const base = getBase();
    if (!base) throw new Error('OFFLINE');
    const res = await fetch(`${base}/api/events/config`, {
      method: 'PUT',
      headers: adminRequestHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(config),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || '保存失败');
    return { config: json.config, selectUrl: json.selectUrl, retiredPreviousId: json.retiredPreviousId || json.previousEventId, previousEventId: json.previousEventId || json.retiredPreviousId };
  }

  async function setEventStatus(eventId, status) {
    const base = getBase();
    if (!base) throw new Error('OFFLINE');
    const id = eventId || parseEventId();
    const body = JSON.stringify({ eventId: id, status });
    const headers = adminRequestHeaders({ 'Content-Type': 'application/json' });
    let res = await fetch(`${base}/api/events/status`, { method: 'PUT', headers, body });
    if (res.status === 404 || res.status === 405) {
      res = await fetch(`${base}/api/events/status`, { method: 'POST', headers, body });
    }
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || '操作失败，请重启 启动服务.bat 后重试');
    if (!json.config) throw new Error('服务器未返回活动状态');
    return {
      config: json.config,
      selectUrl: json.selectUrl,
      active: json.active,
    };
  }

  function getQrImageUrl(eventId, size) {
    const base = getBase();
    if (!base) return null;
    const id = eventId || parseEventId();
    if (!id) return null;
    const q = new URLSearchParams({ event: id, _: String(Date.now()) });
    if (size) q.set('size', String(size));
    return `${base}/api/events/qrcode?${q}`;
  }

  async function deleteSubmission(from, eventId) {
    const base = getBase();
    if (!base) throw new Error('OFFLINE');
    const id = eventId || parseEventId();
    if (!id) throw new Error('缺少活动 ID');
    const num = parseInt(from, 10);
    if (isNaN(num) || num < 1) throw new Error('无效编号');
    const res = await fetch(
      `${base}/api/submissions?event=${encodeURIComponent(id)}&from=${encodeURIComponent(num)}`,
      { method: 'DELETE', headers: adminRequestHeaders() }
    );
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || '删除失败');
    return json;
  }

  function genderOfNumber(num, config) {
    return num <= config.maleCount ? '男' : '女';
  }

  function canPick(myNum, targetNum, config) {
    if (myNum === targetNum) return false;
    return genderOfNumber(myNum, config) !== genderOfNumber(targetNum, config);
  }

  function submissionsToRecords(submissions) {
    const records = [];
    for (const s of submissions) {
      for (const to of s.picks || []) {
        records.push({ from: s.from, to });
      }
    }
    return records;
  }

  return {
    parseEventId,
    requireEventOrBlock,
    ensureAdminEvent,
    resolveAdminEventAsync,
    showAdminEventPickerModal,
    suggestNewEventId,
    resolveDefaultHeartpickEventId,
    getAdminLastEvent,
    saveAdminLastEvent,
    getAdminDailyEvent,
    saveAdminDailyEvent,
    getHeartpickNavSeen,
    markHeartpickNavSeen,
    fetchRecentEvents,
    verifyEventHasConfig,
    requireActiveEventOrBlock,
    verifyEventActive,
    showEventGate,
    buildUrl,
    buildPublicUrl,
    getBase,
    isOnlineMode,
    saveLocalDone,
    getLocalDone,
    clearLocalDone,
    saveLocalBind,
    getLocalBind,
    clearLocalBind,
    checkStatus,
    claimNumber,
    bindMemberByPhone,
    saveVibeProfile,
    fetchRecommendations,
    fetchRecommendationsBatch,
    fetchNumberPresets,
    saveNumberPresets,
    lookupNumberPreset,
    getEventMeta,
    submit,
    fetchAll,
    fetchAllWithMeta,
    deleteSubmission,
    getServerInfo,
    fetchConfig,
    saveConfig,
    setEventStatus,
    getQrImageUrl,
    genderOfNumber,
    canPick,
    submissionsToRecords,
  };
})();
