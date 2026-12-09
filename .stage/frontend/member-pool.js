window.MemberPool = (function () {
  let pageMembers = [];
  let memberCache = new Map();
  let page = 1;
  let pageSize = 20;
  let totalCount = 0;
  let totalPages = 1;
  let loadSeq = 0;
  let searchTimer = null;
  let viewMode = 'table';
  /** @type {Set<string>} keys like review:pending, member:active */
  let activeQuickFilters = new Set();
  let openReviewPicker = null;
  let openPoolActionMenu = null;
  let sortField = '';
  let sortDir = '';
  const SORT_API_MAP = {
    member: { asc: 'name', desc: 'name_desc' },
    age: { asc: 'age_asc', desc: 'age' },
    city: { asc: 'city', desc: 'city_desc' },
    hometown: { asc: 'hometown', desc: 'hometown_desc' },
    address: { asc: 'address', desc: 'address_desc' },
    height: { asc: 'height_asc', desc: 'height' },
    education: { asc: 'education', desc: 'education_desc' },
    seeking: { asc: 'seeking', desc: 'seeking_desc' },
    follow: { asc: 'follow_asc', desc: 'follow' },
    complete: { asc: 'complete_asc', desc: 'complete' },
    servicePriority: { asc: 'servicePriority_asc', desc: 'servicePriority' },
    registered: { asc: 'oldest', desc: 'newest' },
    expire: { asc: 'expire', desc: 'expire_desc' },
    tier: { asc: 'tier', desc: 'tier_desc' },
    status: { asc: 'status', desc: 'status_desc' },
    appearance: { asc: 'appearance_asc', desc: 'appearance' },
    phone: { asc: 'phone', desc: 'phone_desc' },
    wechat: { asc: 'wechat', desc: 'wechat_desc' },
    occupation: { asc: 'occupation', desc: 'occupation_desc' },
    income: { asc: 'income', desc: 'income_desc' },
    source: { asc: 'source', desc: 'source_desc' },
    profileReview: { asc: 'profileReview', desc: 'profileReview_desc' },
    assessment: { asc: 'assessment_asc', desc: 'assessment' },
    mbti: { asc: 'mbti', desc: 'mbti_desc' },
    marital: { asc: 'marital', desc: 'marital_desc' },
    loveExperience: { asc: 'loveExperience', desc: 'loveExperience_desc' },
    sincerityStyle: { asc: 'sincerityStyle', desc: 'sincerityStyle_desc' },
    workPace: { asc: 'workPace', desc: 'workPace_desc' },
    careerLovePriority: { asc: 'careerLovePriority', desc: 'careerLovePriority_desc' },
    nearTermFocus: { asc: 'nearTermFocus', desc: 'nearTermFocus_desc' },
  };
  const POOL_COLUMNS_KEY = 'mq_pool_visible_columns';
  const POOL_COLUMN_DEFS = [
    { id: 'select', always: true, sortable: false },
    { id: 'member', label: '会员', default: true, sortable: true, sortKey: 'member' },
    { id: 'age', label: '年龄', default: true, sortable: true, sortKey: 'age' },
    { id: 'city', label: '城市', default: true, sortable: true, sortKey: 'city' },
    { id: 'hometown', label: '籍贯', default: false, sortable: true, sortKey: 'hometown' },
    { id: 'address', label: '详细地址', default: false, sortable: true, sortKey: 'address' },
    { id: 'height', label: '身高', default: false, sortable: true, sortKey: 'height' },
    { id: 'hardware', label: '硬件', default: true, sortable: true, sortKey: 'education' },
    { id: 'seeking', label: '寻找', default: false, sortable: true, sortKey: 'seeking' },
    { id: 'loveExperience', label: '恋爱经历', default: true, sortable: true, sortKey: 'loveExperience' },
    { id: 'sincerityStyle', label: '真诚期待', default: true, sortable: true, sortKey: 'sincerityStyle' },
    { id: 'workPace', label: '工作节奏', default: false, sortable: true, sortKey: 'workPace' },
    { id: 'careerLovePriority', label: '事业感情', default: false, sortable: true, sortKey: 'careerLovePriority' },
    { id: 'nearTermFocus', label: '近几年轻重心', default: false, sortable: true, sortKey: 'nearTermFocus' },
    { id: 'benefits', label: '会员权益', default: true, sortable: true, sortKey: 'expire' },
    { id: 'tier', label: '会员等级', default: false, sortable: true, sortKey: 'tier' },
    { id: 'status', label: '状态', default: false, sortable: true, sortKey: 'status' },
    { id: 'appearance', label: '颜值分数', default: true, sortable: true, sortKey: 'appearance' },
    { id: 'materials', label: '材料', default: true, sortable: false },
    { id: 'registered', label: '登记日期', default: false, sortable: true, sortKey: 'registered' },
    { id: 'expire', label: '到期日期', default: false, sortable: true, sortKey: 'expire' },
    { id: 'phone', label: '手机号', default: false, sortable: true, sortKey: 'phone' },
    { id: 'wechat', label: '微信', default: false, sortable: true, sortKey: 'wechat' },
    { id: 'education', label: '学历', default: false, sortable: true, sortKey: 'education' },
    { id: 'occupation', label: '职业', default: false, sortable: true, sortKey: 'occupation' },
    { id: 'income', label: '收入', default: false, sortable: true, sortKey: 'income' },
    { id: 'mbti', label: 'MBTI', default: false, sortable: true, sortKey: 'mbti' },
    { id: 'marital', label: '婚姻', default: false, sortable: true, sortKey: 'marital' },
    { id: 'source', label: '来源', default: false, sortable: true, sortKey: 'source' },
    { id: 'follow', label: '跟进', default: true, sortable: true, sortKey: 'follow' },
    { id: 'profileReview', label: '资料审核', default: true, sortable: true, sortKey: 'profileReview' },
    { id: 'servicePriority', label: '服务优先级', default: true, sortable: true, sortKey: 'servicePriority' },
    { id: 'complete', label: '资料', default: true, sortable: true, sortKey: 'complete' },
    { id: 'assessment', label: '测评', default: false, sortable: true, sortKey: 'assessment' },
    { id: 'actions', label: '操作', always: true, sortable: false },
  ];
  let currentId = null;
  let currentDtab = 'profile';
  const drawerTabLoaded = new Map();
  /** @type {Map<string, string>} memberId:tab -> drawerBody innerHTML */
  const drawerTabHtmlCache = new Map();
  const drawerTabLoading = new Set();
  let selectedIds = new Set();
  let poolArchiveMode = false;
  let callbacks = {};

  function isAdminAuthed() {
    if (window.AdminAuthSession?.isLoggedIn?.()) return true;
    const pin = callbacks.getPin?.();
    return !!(pin && String(pin).trim());
  }

  function adminPin() {
    return callbacks.getPin?.() || '';
  }

  function adminAuthHeaders(extra) {
    if (window.AdminAuthSession?.getAuthHeaders) {
      return AdminAuthSession.getAuthHeaders(extra || {});
    }
    const pin = adminPin();
    return pin ? { 'X-Admin-Pin': pin, ...(extra || {}) } : { ...(extra || {}) };
  }

  let memberSystemOpts = null;
  let pendingPhoneDetail = null;

  const FALLBACK_MEMBER_SYSTEM = {
    tiers: ['体验会员', '正式会员', '年度会员', 'VIP会员'],
    tierDateQuota: { 体验会员: 3, 正式会员: 3, 年度会员: 6, VIP会员: 12 },
    tierDefinitions: [
      { name: '体验会员', membershipDays: 90, dateQuota: 3, sort: 1, enabled: true },
      { name: '正式会员', membershipDays: 90, dateQuota: 3, sort: 2, enabled: true },
      { name: '年度会员', membershipDays: 365, dateQuota: 6, sort: 3, enabled: true },
      { name: 'VIP会员', membershipDays: 365, dateQuota: 12, sort: 4, enabled: true },
    ],
  };

  const $ = (id) => document.getElementById(id);

  function drawerTabKey(memberId, tab) {
    return `${memberId}:${tab}`;
  }

  function clearDrawerTabCache(memberId, tab) {
    if (!memberId) return;
    if (tab) {
      const key = drawerTabKey(memberId, tab);
      drawerTabLoaded.delete(key);
      drawerTabHtmlCache.delete(key);
      drawerTabLoading.delete(key);
      return;
    }
    for (const key of [...drawerTabLoaded.keys()]) {
      if (key.startsWith(`${memberId}:`)) drawerTabLoaded.delete(key);
    }
    for (const key of [...drawerTabHtmlCache.keys()]) {
      if (key.startsWith(`${memberId}:`)) drawerTabHtmlCache.delete(key);
    }
    for (const key of [...drawerTabLoading.keys()]) {
      if (key.startsWith(`${memberId}:`)) drawerTabLoading.delete(key);
    }
  }

  function saveDrawerTabHtml(memberId, tab) {
    const body = $('drawerBody');
    if (memberId && tab && body) {
      drawerTabHtmlCache.set(drawerTabKey(memberId, tab), body.innerHTML);
    }
  }

  function isDrawerTabActive(memberId, tab) {
    return currentId === memberId && currentDtab === tab;
  }

  function saveDrawerTabHtmlIfActive(memberId, tab) {
    if (isDrawerTabActive(memberId, tab)) saveDrawerTabHtml(memberId, tab);
  }

  function getDrawerTabHtml(memberId, tab) {
    return drawerTabHtmlCache.get(drawerTabKey(memberId, tab)) || null;
  }

  function beginDrawerTabLoad(memberId, tab) {
    const key = drawerTabKey(memberId, tab);
    if (drawerTabLoading.has(key)) return false;
    drawerTabLoading.add(key);
    return true;
  }

  function endDrawerTabLoad(memberId, tab) {
    drawerTabLoading.delete(drawerTabKey(memberId, tab));
  }

  function markDrawerTabLoaded(memberId, tab) {
    if (memberId && tab) drawerTabLoaded.set(drawerTabKey(memberId, tab), true);
  }

  function isDrawerTabLoaded(memberId, tab) {
    return drawerTabLoaded.get(drawerTabKey(memberId, tab)) === true;
  }

  function scrollActiveDrawerTabIntoView(tab) {
    const btn = document.querySelector(`.mq-drawer-tabs button[data-dtab="${tab}"]`);
    btn?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  }

  function renderDrawerLoadingPanel() {
    return `<div class="mq-drawer-panel mq-drawer-loading" aria-busy="true">
      <div class="mq-match-skeleton">
        <div class="mq-match-skeleton-bar w80"></div>
        <div class="mq-match-skeleton-bar w60"></div>
        <div class="mq-match-skeleton-card"></div>
      </div>
      <p class="hint">正在加载会员资料…</p>
    </div>`;
  }

  function showDrawerShell(tab) {
    lockMemberPanel();
    const backdrop = $('drawerBackdrop');
    backdrop?.classList.remove('hidden');
    backdrop?.setAttribute('aria-hidden', 'false');
    $('memberDrawer')?.classList.remove('hidden');
    $('memberDrawer')?.setAttribute('aria-hidden', 'false');
    document.querySelectorAll('.mq-drawer-tabs button').forEach((b) => {
      b.classList.toggle('on', b.dataset.dtab === tab);
    });
  }

  function populateDrawerHeader(m, loading) {
    if (loading) {
      $('drawerName').textContent = '加载中…';
      $('drawerSub').textContent = '请稍候';
      $('drawerBadges').innerHTML = '';
      return;
    }
    const p = m.profile || {};
    $('drawerName').textContent = p.name || '—';
    const contactParts = [p.phone, p.wechat].filter(Boolean);
    $('drawerSub').textContent = `${p.gender || '—'} · ${memberDisplayAge(m) ?? '—'}岁 · ${p.city || '—'}${contactParts.length ? ` · ${contactParts.join(' / ')}` : ''}`;
    $('drawerBadges').innerHTML = `
      <span class="mq-status-pill ${m.expired ? 'expired' : 'active'}">${m.expired ? '已过期' : '有效'}</span>
      <span class="mq-follow-tag ${followClass(m.meta?.followStatus || '新登记')}">${esc(m.meta?.followStatus || '新登记')}</span>
      <span class="mq-complete ${completeClass(memberCompleteness(m))}">资料 ${memberCompleteness(m)}%</span>`;
  }

  let memberPanelLockDepth = 0;
  let memberPanelScrollBlock = null;

  function isMemberPanelEmbed() {
    return !!window.AdminEmbed?.isEmbed?.() && window.parent !== window;
  }

  function postMemberPanelMessage(type) {
    if (!isMemberPanelEmbed()) return;
    try {
      window.parent.postMessage({ type }, '*');
    } catch (_) {}
  }

  function allowMemberPanelScroll(target) {
    return !!target?.closest?.(
      '.mq-member-modal .mq-drawer-body, .mq-member-modal, .mq-photo-lightbox, .mq-photo-lightbox-backdrop'
    );
  }

  function lockMemberPanel() {
    if (memberPanelLockDepth++ > 0) return;
    document.documentElement.classList.add('mq-member-detail-open');
    document.body.classList.add('mq-member-detail-open');
    if (!isMemberPanelEmbed()) {
      document.body.dataset.mqMemberScrollY = String(window.scrollY || document.documentElement.scrollTop || 0);
      document.body.style.overflow = 'hidden';
    }
    if (!memberPanelScrollBlock) {
      memberPanelScrollBlock = (e) => {
        if (allowMemberPanelScroll(e.target)) return;
        e.preventDefault();
      };
      document.addEventListener('wheel', memberPanelScrollBlock, { passive: false, capture: true });
      document.addEventListener('touchmove', memberPanelScrollBlock, { passive: false, capture: true });
    }
    postMemberPanelMessage('mq-member-panel-open');
  }

  function unlockMemberPanel() {
    if (memberPanelLockDepth <= 0) return;
    if (--memberPanelLockDepth > 0) return;
    document.documentElement.classList.remove('mq-member-detail-open');
    document.body.classList.remove('mq-member-detail-open');
    if (!isMemberPanelEmbed()) {
      document.body.style.overflow = '';
      const y = parseInt(document.body.dataset.mqMemberScrollY || '0', 10);
      delete document.body.dataset.mqMemberScrollY;
      window.scrollTo(0, y);
    }
    if (memberPanelScrollBlock) {
      document.removeEventListener('wheel', memberPanelScrollBlock, { capture: true });
      document.removeEventListener('touchmove', memberPanelScrollBlock, { capture: true });
      memberPanelScrollBlock = null;
    }
    postMemberPanelMessage('mq-member-panel-close');
    window.MqOverlayLock?.applyDrawerMetrics?.();
  }

  function isMemberPanelOpen() {
    const drawer = $('memberDrawer');
    const backdrop = $('drawerBackdrop');
    if (drawer && !drawer.classList.contains('hidden')) return true;
    if (backdrop && !backdrop.classList.contains('hidden')) return true;
    return memberPanelLockDepth > 0;
  }

  function resetMemberPanelLock() {
    memberPanelLockDepth = 0;
    document.documentElement.classList.remove('mq-member-detail-open');
    document.body.classList.remove('mq-member-detail-open');
    if (!isMemberPanelEmbed()) {
      document.body.style.overflow = '';
      delete document.body.dataset.mqMemberScrollY;
    }
    if (memberPanelScrollBlock) {
      document.removeEventListener('wheel', memberPanelScrollBlock, { capture: true });
      document.removeEventListener('touchmove', memberPanelScrollBlock, { capture: true });
      memberPanelScrollBlock = null;
    }
  }

  function forceCloseMemberPanel() {
    if (isPhotoLightboxOpen()) closePhotoLightbox();
    currentId = null;
    $('memberDrawer')?.classList.add('hidden');
    $('memberDrawer')?.setAttribute('aria-hidden', 'true');
    const backdrop = $('drawerBackdrop');
    backdrop?.classList.add('hidden');
    backdrop?.setAttribute('aria-hidden', 'true');
    const wasOpen = isMemberPanelOpen() || memberPanelLockDepth > 0;
    resetMemberPanelLock();
    if (wasOpen) postMemberPanelMessage('mq-member-panel-close');
    window.MqOverlayLock?.applyDrawerMetrics?.();
  }

  function getMemberSystemOpts() {
    return memberSystemOpts || FALLBACK_MEMBER_SYSTEM;
  }

  async function ensureMemberSystemOpts() {
    if (memberSystemOpts) return memberSystemOpts;
    try {
      memberSystemOpts = await ManageAPI.getMemberSystem();
      const tierDef = POOL_FILTER_DEFS.find((d) => d.key === 'tier');
      if (tierDef && memberSystemOpts?.tiers?.length) {
        tierDef.options = memberSystemOpts.tiers.slice();
      }
    } catch (_) {
      memberSystemOpts = FALLBACK_MEMBER_SYSTEM;
    }
    return memberSystemOpts;
  }

  async function reloadMemberSystemOpts() {
    memberSystemOpts = null;
    const sys = await ensureMemberSystemOpts();
    const tierDef = POOL_FILTER_DEFS.find((d) => d.key === 'tier');
    if (tierDef && sys?.tiers?.length) {
      tierDef.options = sys.tiers.slice();
    }
    return sys;
  }

  function esc(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /** 供 URL 写入 HTML 属性：转义引号，保留 & 查询分隔符 */
  function escAttrUrl(s) {
    return String(s ?? '').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  }

  function memberInitial(name, memberId) {
    const src = String(name || memberId || '?').trim();
    return src ? src.charAt(0).toUpperCase() : '?';
  }

  /** Use same-origin path so avatars work when API returns another host (e.g. LAN IP). */
  function normalizePhotoUrl(url) {
    if (!url) return '';
    const s = String(url).trim();
    if (s.startsWith('/')) return s;
    try {
      const u = new URL(s, location.origin);
      return u.pathname + u.search;
    } catch (_) {
      return s;
    }
  }

  function avatarThumbSrc(m) {
    // 列表头像显示 52px，优先用 128px 档（thumbUrl 是 320px 抽屉档，单张约 3.8 倍体积）
    if (m?.avatar?.listThumbUrl) return normalizePhotoUrl(m.avatar.listThumbUrl);
    if (m?.avatar?.thumbUrl) return normalizePhotoUrl(m.avatar.thumbUrl);
    return '';
  }

  function avatarSrc(m) {
    return avatarThumbSrc(m) || normalizePhotoUrl(m?.avatar?.url) || '';
  }

  function observeLazyImages(root) {
    if (window.PhotoLazy?.observe) window.PhotoLazy.observe(root);
  }

  function renderPoolAvatar(m, extraClass) {
    const p = m.profile || {};
    const cls = `mq-match-row-avatar mq-pool-avatar${extraClass ? ` ${extraClass}` : ''}`;
    const thumb = avatarThumbSrc(m);
    if (thumb) {
      const imgAttrs = window.PhotoLazy?.avatarImgAttrs
        ? window.PhotoLazy.avatarImgAttrs(thumb)
        : `src="${esc(thumb)}" alt="" loading="lazy" decoding="async" width="52" height="52" fetchpriority="low"`;
      return `<button type="button" class="${cls} mq-list-avatar-photo pool-open-photos" data-id="${esc(m.memberId)}" title="查看照片" aria-label="查看 ${esc(p.name || '会员')} 的照片"><img ${imgAttrs}></button>`;
    }
    return `<button type="button" class="${cls} pool-open-photos" data-id="${esc(m.memberId)}" title="查看照片" aria-label="查看 ${esc(p.name || '会员')} 的照片">${esc(memberInitial(p.name, m.memberId))}</button>`;
  }

  function bindPoolPhotoButtons(root) {
    (root || document).querySelectorAll('.pool-open-photos').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        openDrawer(btn.dataset.id, 'photos');
      });
    });
  }

  function followClass(status) {
    const map = {
      '新登记': 'follow-new', '已联系': 'follow-contact', '匹配中': 'follow-match',
      '派对中': 'follow-date', '已成功': 'follow-ok', '暂停': 'follow-pause', '黑名单': 'follow-ban',
    };
    return map[status] || 'follow-new';
  }

  function closePoolActionMenus(except) {
    document.querySelectorAll('.mq-pool-action-menu.open').forEach((menu) => {
      if (except && menu === except) return;
      menu.classList.remove('open', 'is-fixed');
      menu.hidden = true;
      menu.style.top = '';
      menu.style.left = '';
      menu.style.minWidth = '';
    });
    document.querySelectorAll('.mq-pool-action-toggle[aria-expanded="true"]').forEach((btn) => {
      if (except && btn.closest('.mq-pool-action-wrap')?.contains(except)) return;
      btn.setAttribute('aria-expanded', 'false');
    });
    if (!except) openPoolActionMenu = null;
  }

  function positionPoolActionMenu(wrap) {
    const menu = wrap?.querySelector('.mq-pool-action-menu');
    const toggle = wrap?.querySelector('.mq-pool-action-toggle');
    if (!menu || !toggle) return;
    const rect = toggle.getBoundingClientRect();
    menu.classList.add('is-fixed');
    const menuWidth = Math.max(132, Math.round(rect.width));
    const left = Math.max(8, Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 8));
    menu.style.top = `${Math.round(rect.bottom + 4)}px`;
    menu.style.left = `${Math.round(left)}px`;
    menu.style.minWidth = `${menuWidth}px`;
  }

  function renderPoolActionMenuItems(m) {
    const id = esc(m.memberId);
    const items = [
      `<button type="button" class="mq-pool-menu-item" data-act="match" data-id="${id}" role="menuitem">查看匹配建议</button>`,
      `<button type="button" class="mq-pool-menu-item" data-act="edit" data-id="${id}" role="menuitem">编辑资料</button>`,
    ];
    if (window.AdminPermissions?.can?.('members.purge')) {
      items.push(`<button type="button" class="mq-pool-menu-item mq-pool-menu-danger" data-act="purge" data-id="${id}" role="menuitem">永久删除</button>`);
    }
    if (poolArchiveMode) {
      items.push(`<button type="button" class="mq-pool-menu-item" data-act="restore" data-id="${id}" role="menuitem">恢复至会员库</button>`);
    } else {
      items.push(`<button type="button" class="mq-pool-menu-item" data-act="archive" data-id="${id}" role="menuitem">归档</button>`);
    }
    return items.join('');
  }

  function renderPoolActionsCell(m) {
    return `<td><div class="mq-row-actions">
      <button type="button" class="mq-row-btn open-drawer" data-id="${esc(m.memberId)}">详情</button>
      <div class="mq-pool-action-wrap">
        <button type="button" class="mq-row-btn mq-pool-action-toggle" data-id="${esc(m.memberId)}" aria-expanded="false" aria-haspopup="true">操作 <span class="mq-pool-action-icon" aria-hidden="true">▾</span></button>
        <div class="mq-pool-action-menu" hidden role="menu">${renderPoolActionMenuItems(m)}</div>
      </div>
    </div></td>`;
  }

  function renderPoolCardActions(m) {
    return `<div class="mq-row-actions" style="margin-top:8px">
      <button type="button" class="mq-row-btn open-drawer" data-id="${esc(m.memberId)}" style="flex:1">查看档案</button>
      <div class="mq-pool-action-wrap" style="flex:1">
        <button type="button" class="mq-row-btn mq-pool-action-toggle" data-id="${esc(m.memberId)}" aria-expanded="false" aria-haspopup="true" style="width:100%">操作 <span class="mq-pool-action-icon" aria-hidden="true">▾</span></button>
        <div class="mq-pool-action-menu" hidden role="menu">${renderPoolActionMenuItems(m)}</div>
      </div>
    </div>`;
  }

  async function purgeMember(memberId, displayName) {
    const confirmText = prompt(
      `永久删除「${displayName}」（ID: ${memberId}）及其全部资料（照片、测评、匹配、派对、登录账号等），不可恢复。\n\n请输入会员姓名或会员ID以确认：`
    );
    if (confirmText == null || !confirmText.trim()) return false;
    await ManageAPI.purgeMemberPermanently(memberId, confirmText.trim());
    if (currentId === memberId) closeDrawer();
    await reload();
    callbacks.onRefresh?.();
    showToast('会员已永久删除');
    return true;
  }

  function bindPoolActionMenus(root) {
    if (!root) return;
    root.querySelectorAll('.mq-pool-action-wrap').forEach((wrap) => {
      const toggle = wrap.querySelector('.mq-pool-action-toggle');
      const menu = wrap.querySelector('.mq-pool-action-menu');
      const memberId = toggle?.dataset.id;
      if (!toggle || !menu || !memberId) return;

      toggle.addEventListener('click', (e) => {
        e.stopPropagation();
        const isOpen = openPoolActionMenu === menu;
        closePoolActionMenus();
        closeReviewPickerMenu();
        if (!isOpen) {
          openPoolActionMenu = menu;
          menu.hidden = false;
          menu.classList.add('open');
          positionPoolActionMenu(wrap);
          toggle.setAttribute('aria-expanded', 'true');
        }
      });

      menu.querySelectorAll('.mq-pool-menu-item').forEach((btn) => {
        btn.addEventListener('click', async (e) => {
          e.stopPropagation();
          closePoolActionMenus();
          const act = btn.dataset.act;
          const id = btn.dataset.id || memberId;
          if (act === 'match') {
            callbacks.openMatch?.(id);
            return;
          }
          if (act === 'edit') {
            await shareProfileEditLink(id, btn);
            return;
          }
          if (act === 'purge') {
            const m = getCachedMember(id) || { memberId: id, profile: {} };
            const name = m.profile?.name || id;
            btn.disabled = true;
            try {
              await purgeMember(id, name);
            } catch (err) {
              alert(err.message || '永久删除失败');
            } finally {
              btn.disabled = false;
            }
            return;
          }
          if (act === 'archive' || act === 'restore') {
            btn.disabled = true;
            try {
              await setMemberArchived(id, act === 'archive');
            } catch (err) {
              alert(err.message || '操作失败');
            } finally {
              btn.disabled = false;
            }
          }
        });
      });
    });
  }

  function completeClass(n) {
    if (n >= 80) return 'complete-high';
    if (n >= 60) return 'complete-mid';
    return 'complete-low';
  }

  function servicePriorityData(m) {
    return m?.meta?.servicePriority || null;
  }

  function renderServicePriorityInline(m, { compact = false } = {}) {
    const sp = servicePriorityData(m);
    if (!sp || sp.status !== 'success') {
      return compact ? '<span class="hint">—</span>' : '<p class="hint">暂无服务优先级</p>';
    }
    const stars = esc(sp.starsLabel || '');
    const score = Number.isFinite(sp.totalScore) ? sp.totalScore : '—';
    const title = esc(sp.reason || '');
    if (compact) {
      return `<span class="mq-service-priority-inline" title="${title}">${stars}<span class="mq-sp-score">${score}分</span></span>`;
    }
    return `<div class="mq-service-priority">
      <div class="mq-service-priority-stars">${stars} <strong class="mq-sp-score-lg">${score}分</strong></div>
      <p class="mq-service-priority-reason">${esc(sp.reason || '')}</p>
      <p class="hint mq-service-priority-note">规则引擎 · 仅供红娘参考 · 不参与匹配</p>
    </div>`;
  }

  function renderServicePriorityBreakdown(sp) {
    if (!sp?.breakdown) return '';
    const keys = ['marriageIntent', 'clientValue', 'serviceSuccess', 'credibility'];
    const rows = keys.map((key) => {
      const b = sp.breakdown[key];
      if (!b) return '';
      const sub = Array.isArray(b.details) && b.details.length
        ? `<div class="mq-sp-breakdown-sub">${b.details.map((d) =>
          `<div class="mq-sp-breakdown-subrow"><span>${esc(d.label)}</span><span>${d.score}/${d.max}</span></div>`
        ).join('')}</div>`
        : '';
      return `<div class="mq-sp-breakdown-block">
        <div class="mq-sp-breakdown-row">
          <span class="mq-sp-breakdown-label">${esc(b.label)}</span>
          <span class="mq-sp-breakdown-score">${b.score}/${b.max}</span>
        </div>${sub}
      </div>`;
    }).join('');
    return `<div class="mq-sp-breakdown">${rows}</div>`;
  }

  function renderServicePriorityCard(m) {
    const sp = servicePriorityData(m);
    const body = renderServicePriorityInline(m);
    const breakdown = sp?.status === 'success' ? renderServicePriorityBreakdown(sp) : '';
    const toggle = sp?.status === 'success'
      ? `<button type="button" class="link-btn mq-sp-toggle" aria-expanded="false">展开得分明细</button>
         <div class="mq-sp-breakdown-wrap hidden">${breakdown}</div>`
      : '';
    const actions = `<button type="button" class="btn-secondary mq-btn-sm mq-regen-service-priority" data-member-id="${esc(m.memberId)}">重新计算</button>`;
    return profileCard('服务优先级', `${body}${toggle}`, actions);
  }

  async function regenerateServicePriority(memberId, btn) {
    if (!memberId) return;
    const prev = btn?.textContent;
    if (btn) {
      btn.disabled = true;
      btn.textContent = '计算中…';
    }
    try {
      const json = await ManageAPI.generateMemberServicePriority(memberId);
      if (!json.ok && json.error) throw new Error(json.error);
      const fresh = await fetchAdminMember(memberId);
      if (fresh) {
        memberCache.set(memberId, fresh);
        const idx = pageMembers.findIndex((x) => x.memberId === memberId);
        if (idx >= 0) pageMembers[idx] = fresh;
        if (currentId === memberId && currentDtab === 'profile') {
          clearDrawerTabCache(memberId, 'profile');
          $('drawerBody').innerHTML = renderProfileTab(fresh);
          bindDrawerEvents(fresh);
        }
        render();
      }
    } catch (e) {
      alert(e.message || '服务优先级计算失败');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = prev || '重新计算';
      }
    }
  }

  function memberAppearanceScore(m) {
    const beauty = Number(m?.beautyAnalysis?.beautyScore ?? m?.photoReview?.beautyScore);
    if (Number.isFinite(beauty) && beauty > 0) return Math.round(beauty);
    const n = parseInt(m?.photoReview?.appearanceScore, 10);
    return Number.isFinite(n) ? n : 0;
  }

  function memberBeautyScoreDisplay(m) {
    const n = Number(m?.beautyAnalysis?.beautyScore ?? m?.photoReview?.beautyScore);
    if (!Number.isFinite(n) || n <= 0) return '';
    return Number.isInteger(n) ? `${n}.0` : String(n);
  }

  const BEAUTY_DIM_LABELS = {
    photoQuality: '照片质量',
    facialHarmony: '五官协调',
    facialSymmetry: '面部对称',
    faceProportion: '面部比例',
    skinQuality: '皮肤状态',
    expression: '表情自然',
    friendliness: '亲和力',
    hairstyle: '发型形象',
    style: '穿搭气质',
    temperament: '整体气质',
    outfitImpression: '穿搭印象',
    photoPremium: '照片高级感',
  };

  function renderBeautyDimensions(details, compact) {
    if (!details || typeof details !== 'object') return '';
    const items = Object.keys(BEAUTY_DIM_LABELS).map((key) => {
      const score = parseInt(details[key], 10);
      if (!Number.isFinite(score)) return '';
      const cls = appearanceScoreClass(score);
      return `<div class="mq-beauty-dim mq-beauty-dim--${cls}${compact ? ' mq-beauty-dim--compact' : ''}">
        <span class="mq-beauty-dim-label">${esc(BEAUTY_DIM_LABELS[key])}</span>
        <span class="mq-beauty-dim-score">${score}</span>
      </div>`;
    }).filter(Boolean).join('');
    if (!items) return '';
    return `<div class="mq-beauty-dims${compact ? ' mq-beauty-dims--compact' : ''}">${items}</div>`;
  }

  function renderBeautySummary(m, opts = {}) {
    const ba = m?.beautyAnalysis || {};
    const score = ba.finalBeautyScore || ba.beautyScore;
    const scoreText = score > 0
      ? (Number.isInteger(score) ? `${score}.0` : String(score))
      : memberBeautyScoreDisplay(m);
    const conf = ba.beautyConfidence;
    const details = ba.details || m?.photoReview?.beautyDetails;
    if (!scoreText && !details && !conf) return '';
    const compact = !!opts.compact;
    const version = ba.analysisVersion ? `<span class="mq-tag-mini">v${esc(ba.analysisVersion)}</span>` : '';
    const confHtml = conf > 0
      ? `<span class="mq-beauty-conf">可信度 ${esc(String(conf))}%</span>`
      : '';
    const multiHtml = ba.photoCount > 1 && ba.aggregateMethod
      ? `<div class="hint">多图${ba.aggregateMethod === 'trimmed_mean' ? '去极值平均' : '平均'} · ${ba.photoCount} 张</div>`
      : '';
  const perPhotoHtml = Array.isArray(ba.perPhotoScores) && ba.perPhotoScores.length > 1 && !compact
      ? `<div class="mq-beauty-per-photo">${ba.perPhotoScores.map((p) =>
        `<span class="mq-tag-mini">${esc(p.photoId?.slice(0, 8) || '图')}: ${esc(p.beautyScore)}</span>`
      ).join(' ')}</div>`
      : '';
    return `<div class="mq-beauty-summary${compact ? ' mq-beauty-summary--compact' : ''}">
      <div class="mq-beauty-summary-head">
        <span class="mq-beauty-summary-label">AI 视觉分析 ${version}</span>
        ${scoreText ? `<strong class="mq-beauty-summary-score">${esc(scoreText)}</strong>` : ''}
      </div>
      ${confHtml}
      ${multiHtml}
      ${renderBeautyDimensions(details, compact)}
      ${perPhotoHtml}
    </div>`;
  }

  function appearanceScoreClass(score) {
    if (score >= 65) return 'high';
    if (score >= 52) return 'mid';
    if (score > 0) return 'low';
    return 'none';
  }

  function renderPhotoReviewBadges(m) {
    const review = m?.photoReview || {};
    const score = memberAppearanceScore(m);
    const scoreCls = appearanceScoreClass(score);
    const source = review.uploadSource === 'admin' ? '管理员上传' : (review.hasPhoto ? '客户上传' : '');
    const scoreText = score > 0 ? `${score} 分` : (review.hasPhoto ? '待打分' : '无照片');
    return `<span class="mq-appearance-score mq-appearance-score--${scoreCls}">${esc(scoreText)}</span>${source ? `<span class="mq-tag-mini mq-photo-source-tag">${esc(source)}</span>` : ''}`;
  }

  function renderAppearanceCell(m) {
    return `<div class="mq-pool-photo-tags">${renderPhotoReviewBadges(m)}</div>`;
  }

  function renderMaterialsBadges(m) {
    const s = m.materials || {};
    const parts = [];
    if (s.idCard) parts.push('<span class="mq-material-tag ok">✅ 实名认证</span>');
    if (s.education) parts.push('<span class="mq-material-tag ok">✅ 学历认证</span>');
    if (s.socialSecurity) parts.push('<span class="mq-material-tag ok">✅ 社保认证</span>');
    if (!parts.length) return '<span class="muted">—</span>';
    return `<div class="mq-pool-materials">${parts.join('')}</div>`;
  }

  function memberCompleteness(m) {
    const n = Number(m?.completeness);
    return Number.isFinite(n) ? Math.round(n) : 0;
  }

  function memberDisplayAge(m) {
    const n = Number(m?.age);
    if (Number.isFinite(n) && n > 0) return Math.floor(n);
    const p = m?.profile || {};
    const y = parseInt(p.birthYear, 10);
    if (!y || y < 1950) return null;
    const now = new Date();
    let age = now.getFullYear() - y;
    const monthNum = parseInt(String(p.birthMonth || '').replace(/月$/, ''), 10);
    if (monthNum >= 1 && monthNum <= 12 && monthNum > now.getMonth() + 1) age -= 1;
    return age >= 0 && age <= 120 ? age : null;
  }

  function needsAdminEnrich(m) {
    return !!m && !Number.isFinite(Number(m.completeness));
  }

  function mergeMemberAssets(prev, next) {
    if (!next) return prev;
    if (!prev) return next;
    if (!next.avatar && prev.avatar) next.avatar = prev.avatar;
    if (!next.photoReview && prev.photoReview) next.photoReview = prev.photoReview;
    if (!next.materials && prev.materials) next.materials = prev.materials;
    if (next.listLite && !prev.listLite) {
      if (prev.meta?.followLogs?.length) {
        next.meta = {
          ...(next.meta || {}),
          followLogs: prev.meta.followLogs,
          followAiSuggestions: prev.meta.followAiSuggestions || [],
        };
      }
      if (prev.assessment?.report || prev.assessment?.analysis) {
        next.assessment = prev.assessment;
      }
      if (prev.beautyAnalysis) next.beautyAnalysis = prev.beautyAnalysis;
      next.listLite = false;
    }
    return next;
  }

  function isListLiteMember(m) {
    return !!m?.listLite;
  }

  async function fetchAdminMember(id) {
    if (!isAdminAuthed()) return null;
    try {
      return await MemberAPI.getMember(id);
    } catch (_) {
      return null;
    }
  }

  function isToday(iso) {
    const d = new Date(iso);
    const n = new Date();
    return d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
  }

  function getPoolPageSize() {
    const sel = $('poolPageSize');
    if (sel?.value === 'custom') {
      const custom = parseInt($('poolPageSizeCustom')?.value, 10);
      return Math.min(100, Math.max(1, custom || pageSize || 20));
    }
    const preset = parseInt(sel?.value, 10);
    return Math.min(100, Math.max(1, preset || pageSize || 20));
  }

  function getSortParam() {
    if (!sortField || !sortDir) return 'newest';
    return SORT_API_MAP[sortField]?.[sortDir] || 'newest';
  }

  function loadVisibleColumnIds() {
    try {
      const raw = localStorage.getItem(POOL_COLUMNS_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }

  function saveVisibleColumnIds(ids) {
    try {
      localStorage.setItem(POOL_COLUMNS_KEY, JSON.stringify(ids));
    } catch (_) {}
  }

  function getDefaultVisibleColumnIds() {
    return POOL_COLUMN_DEFS.filter((c) => c.always || c.default).map((c) => c.id);
  }

  function getVisibleColumnIds() {
    const saved = loadVisibleColumnIds();
    const allowed = new Set(POOL_COLUMN_DEFS.map((c) => c.id));
    const always = POOL_COLUMN_DEFS.filter((c) => c.always).map((c) => c.id);
    const pickedSet = new Set();
    if (!saved?.length) {
      getDefaultVisibleColumnIds().forEach((id) => pickedSet.add(id));
    } else {
      saved.filter((id) => allowed.has(id) && !always.includes(id)).forEach((id) => pickedSet.add(id));
    }
    const ordered = ['select'];
    POOL_COLUMN_DEFS.forEach((col) => {
      if (col.always || col.id === 'select' || col.id === 'actions') return;
      if (pickedSet.has(col.id)) ordered.push(col.id);
    });
    if (!ordered.includes('actions')) ordered.push('actions');
    return ordered;
  }

  function getActiveColumns() {
    const ids = getVisibleColumnIds();
    const map = new Map(POOL_COLUMN_DEFS.map((c) => [c.id, c]));
    return ids.map((id) => map.get(id)).filter(Boolean);
  }

  function getVisibleColumnCount() {
    return getActiveColumns().length;
  }

  function renderPoolTableHead() {
    const row = $('poolTableHeadRow');
    if (!row) return;
    row.innerHTML = getActiveColumns().map((col) => {
      if (col.id === 'select') {
        return '<th class="mq-col-check"><input type="checkbox" id="poolSelectAll" title="全选本页"></th>';
      }
      if (!col.sortable) {
        return `<th scope="col">${esc(col.label)}</th>`;
      }
      const on = (col.sortKey || col.id) === sortField;
      const icon = on ? (sortDir === 'asc' ? '↑' : '↓') : '↕';
      const aria = on ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none';
      return `<th class="mq-sort-th${on ? ' is-sort-active' : ''}" data-sort="${esc(col.sortKey || col.id)}" scope="col" aria-sort="${aria}" tabindex="0">${esc(col.label)} <span class="mq-sort-icon" aria-hidden="true">${icon}</span></th>`;
    }).join('');
    $('poolSelectAll')?.addEventListener('change', () => {
      const all = $('poolSelectAll');
      const ids = pageMembers.map((m) => m.memberId);
      if (all?.checked) ids.forEach((id) => selectedIds.add(id));
      else ids.forEach((id) => selectedIds.delete(id));
      render();
    });
  }

  function refreshPoolTableView() {
    renderPoolTableHead();
    syncSortHeaders();
    render();
  }

  function renderPoolCell(m, colId) {
    const p = m.profile || {};
    const follow = m.meta?.followStatus || '新登记';
    const comp = memberCompleteness(m);
    switch (colId) {
      case 'select':
        return `<td class="mq-col-check"><input type="checkbox" class="pool-row-check" data-id="${esc(m.memberId)}"${selectedIds.has(m.memberId) ? ' checked' : ''} aria-label="选中 ${esc(p.name)}"></td>`;
      case 'member':
        return `<td class="mq-pool-member-cell">${renderPoolAvatar(m)}<div class="mq-pool-member-text"><strong>${esc(p.name)}</strong><br><small>${esc(p.gender)} · ${esc(p.phone)}</small></div></td>`;
      case 'age':
        return `<td>${memberDisplayAge(m) ?? '—'}</td>`;
      case 'city':
        return `<td>${esc(p.city || '—')}</td>`;
      case 'hometown':
        return `<td><small>${esc(p.hometown || '—')}</small></td>`;
      case 'address':
        return `<td><small>${esc(p.address || '—')}</small></td>`;
      case 'height':
        return `<td>${p.height ? `${esc(p.height)}cm` : '—'}</td>`;
      case 'hardware':
        return `<td><small>${esc(p.education || '—')}<br>${esc(p.occupation || '—')}</small></td>`;
      case 'seeking':
        return `<td><small>${esc(m.match?.seekingType || '—')}</small></td>`;
      case 'loveExperience':
        return `<td><small>${esc(m.values?.loveExperience || '—')}</small></td>`;
      case 'sincerityStyle':
        return `<td><small>${esc(m.values?.sincerityStyle || '—')}</small></td>`;
      case 'workPace':
        return `<td><small>${esc(p.workPace || '—')}</small></td>`;
      case 'careerLovePriority':
        return `<td><small>${esc(p.careerLovePriority || '—')}</small></td>`;
      case 'nearTermFocus':
        return `<td><small>${esc(p.nearTermFocus || '—')}</small></td>`;
      case 'benefits':
        return `<td>${renderMemberBenefitsBadge(m)}</td>`;
      case 'tier':
        return `<td><small>${esc(m.tier || '—')}</small></td>`;
      case 'status':
        return `<td><span class="mq-status-pill ${m.expired ? 'expired' : 'active'}">${m.expired ? '过期' : '有效'}</span></td>`;
      case 'appearance':
        return `<td>${renderAppearanceCell(m)}</td>`;
      case 'materials':
        return `<td>${renderMaterialsBadges(m)}</td>`;
      case 'registered':
        return `<td><small>${esc(MemberAPI.formatDate(m.registeredAt) || '—')}</small></td>`;
      case 'expire':
        return `<td><small>${esc(MemberAPI.formatDate(m.expiresAt) || '—')}</small></td>`;
      case 'phone':
        return `<td><small>${esc(p.phone || '—')}</small></td>`;
      case 'wechat':
        return `<td><small>${esc(p.wechat || '—')}</small></td>`;
      case 'education':
        return `<td><small>${esc(p.education || '—')}</small></td>`;
      case 'occupation':
        return `<td><small>${esc(p.occupation || '—')}</small></td>`;
      case 'income':
        return `<td><small>${esc(p.income || '—')}</small></td>`;
      case 'mbti':
        return `<td><small>${esc(p.mbti || '—')}</small></td>`;
      case 'marital':
        return `<td><small>${esc(p.marital || '—')}</small></td>`;
      case 'source':
        return `<td><small>${esc(MemberAPI.formatMemberSourceLabel ? MemberAPI.formatMemberSourceLabel(m.meta) : (m.meta?.source || '—'))}</small></td>`;
      case 'follow':
        return `<td><span class="mq-follow-tag ${followClass(follow)}">${esc(follow)}</span></td>`;
      case 'profileReview':
        return renderReviewStatusCell(m);
      case 'servicePriority':
        return `<td>${renderServicePriorityInline(m, { compact: true })}</td>`;
      case 'complete':
        return `<td><span class="mq-complete ${completeClass(comp)}">${comp}%</span></td>`;
      case 'assessment':
        return `<td><small>${isMemberAssessed(m) ? '已完成' : '未完成'}</small></td>`;
      case 'actions':
        return renderPoolActionsCell(m);
      default:
        return '<td>—</td>';
    }
  }

  function initColumnPicker() {
    const btn = $('btnPoolColumns');
    const panel = $('poolColumnPicker');
    const list = $('poolColumnPickerList');
    if (!btn || !panel || !list) return;

    function renderPicker() {
      const visible = new Set(getVisibleColumnIds());
      list.innerHTML = POOL_COLUMN_DEFS.filter((c) => !c.always).map((col) => {
        const checked = visible.has(col.id) ? ' checked' : '';
        return `<label class="mq-col-picker-row">
          <input type="checkbox" class="mq-col-picker-input" value="${esc(col.id)}"${checked}>
          <span class="mq-col-picker-label">${esc(col.label)}</span>
        </label>`;
      }).join('');
    }

    function resetPickerPosition() {
      panel.classList.remove('is-fixed');
      panel.style.top = '';
      panel.style.left = '';
      panel.style.width = '';
      panel.style.maxWidth = '';
    }

    function positionPickerPanel() {
      const rect = btn.getBoundingClientRect();
      const panelWidth = Math.max(Math.round(rect.width), 228);
      const margin = 8;
      let left = Math.round(rect.left);
      if (left + panelWidth > window.innerWidth - margin) {
        left = Math.max(margin, window.innerWidth - panelWidth - margin);
      }
      panel.classList.add('is-fixed');
      panel.style.top = `${Math.round(rect.bottom + 6)}px`;
      panel.style.left = `${left}px`;
      panel.style.width = `${panelWidth}px`;
      panel.style.maxWidth = `calc(100vw - ${margin * 2}px)`;
    }

    function applyColumnSelection() {
      const checked = new Set();
      list.querySelectorAll('input[type="checkbox"]:checked').forEach((cb) => checked.add(cb.value));
      const ids = ['select'];
      POOL_COLUMN_DEFS.forEach((col) => {
        if (col.always || col.id === 'select' || col.id === 'actions') return;
        if (checked.has(col.id)) ids.push(col.id);
      });
      ids.push('actions');
      saveVisibleColumnIds(ids);
      refreshPoolTableView();
    }

    function closePicker() {
      panel.classList.add('hidden');
      btn.setAttribute('aria-expanded', 'false');
      resetPickerPosition();
    }

    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = panel.classList.contains('hidden');
      if (willOpen) {
        panel.classList.remove('hidden');
        btn.setAttribute('aria-expanded', 'true');
        renderPicker();
        positionPickerPanel();
      } else {
        closePicker();
      }
    });

    $('btnPoolColumnsReset')?.addEventListener('click', (e) => {
      e.stopPropagation();
      saveVisibleColumnIds(getDefaultVisibleColumnIds());
      renderPicker();
      applyColumnSelection();
      if (!panel.classList.contains('hidden')) positionPickerPanel();
    });

    list.addEventListener('change', (e) => {
      if (e.target.matches('input[type="checkbox"]')) applyColumnSelection();
    });

    document.addEventListener('click', (e) => {
      if (!panel.classList.contains('hidden') && !e.target.closest('.mq-col-picker-wrap')) {
        closePicker();
      }
    });

    window.addEventListener('resize', () => {
      if (!panel.classList.contains('hidden')) positionPickerPanel();
    });
    window.addEventListener('scroll', () => {
      if (!panel.classList.contains('hidden')) positionPickerPanel();
    }, true);
  }

  function syncSortHeaders() {
    document.querySelectorAll('#poolTable th[data-sort]').forEach((th) => {
      const on = th.dataset.sort === sortField;
      th.classList.toggle('is-sort-active', on);
      th.setAttribute('aria-sort', on ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none');
      const icon = th.querySelector('.mq-sort-icon');
      if (icon) icon.textContent = on ? (sortDir === 'asc' ? '↑' : '↓') : '↕';
    });
  }

  function setSortField(field) {
    if (!SORT_API_MAP[field]) return;
    if (sortField === field) {
      if (sortDir === 'asc') {
        sortDir = 'desc';
      } else if (sortDir === 'desc') {
        sortField = '';
        sortDir = '';
      } else {
        sortDir = 'asc';
      }
    } else {
      sortField = field;
      sortDir = 'asc';
    }
    syncSortHeaders();
    applyFilters();
  }

  function syncCustomPageSizeVisibility() {
    const isCustom = $('poolPageSize')?.value === 'custom';
    const input = $('poolPageSizeCustom');
    if (!input) return;
    input.hidden = !isCustom;
    input.classList.toggle('is-visible', isCustom);
    if (isCustom && !input.value) {
      input.value = String(pageSize || 20);
    }
  }

  const POOL_FILTER_DEFS = [
    { key: 'gender', afterColumn: 'member', orderOffset: 1, label: '性别', type: 'multi', apiKey: 'gender', options: ['男', '女'] },
    { key: 'age', columnId: 'age', label: '年龄', type: 'range', minKey: 'ageMin', maxKey: 'ageMax', min: 18, max: 70, unit: '岁' },
    { key: 'city', columnId: 'city', label: '城市', type: 'text', apiKey: 'city', placeholder: '如：太原' },
    { key: 'hometown', columnId: 'hometown', label: '籍贯', type: 'text', apiKey: 'hometown', placeholder: '如：山西太原' },
    { key: 'address', columnId: 'address', label: '详细地址', type: 'text', apiKey: 'address', placeholder: '关键词' },
    { key: 'height', columnId: 'height', label: '身高', type: 'range', minKey: 'heightMin', maxKey: 'heightMax', min: 140, max: 220, unit: 'cm' },
    { key: 'housing', afterColumn: 'hardware', orderOffset: 1, label: '住房', type: 'multi', apiKey: 'housing', options: ['自有', '与父母同住', '租房', '计划购房'] },
    { key: 'seeking', columnId: 'seeking', label: '寻找', type: 'multi', apiKey: 'seeking', options: ['积极社交', '煤球随缘，不设限'], shortLabels: { '煤球随缘，不设限': '不设限' } },
    { key: 'loveExperience', columnId: 'loveExperience', label: '恋爱经历', type: 'multi', apiKey: 'loveExperience', options: ['尚未认真恋爱过', '有过短暂恋爱', '有过稳定恋爱', '有过较长恋爱经历'], shortLabels: { '尚未认真恋爱过': '尚未认真恋', '有过较长恋爱经历': '较长恋爱' } },
    { key: 'sincerityStyle', columnId: 'sincerityStyle', label: '真诚期待', type: 'multi', apiKey: 'sincerityStyle', options: ['坦诚直接，说到做到', '慢慢了解，用行动证明', '重视承诺与边界', '先做朋友，再谈认真'], shortLabels: { '坦诚直接，说到做到': '坦诚直接', '慢慢了解，用行动证明': '用行动证明', '重视承诺与边界': '承诺与边界', '先做朋友，再谈认真': '先做朋友' } },
    { key: 'workPace', columnId: 'workPace', label: '工作节奏', type: 'multi', apiKey: 'workPace', options: ['规律稳定，较少加班', '偶有加班或出差', '经常加班或出差', '创业或高波动节奏'], shortLabels: { '规律稳定，较少加班': '规律稳定', '偶有加班或出差': '偶有加班', '经常加班或出差': '经常加班', '创业或高波动节奏': '创业波动' } },
    { key: 'careerLovePriority', columnId: 'careerLovePriority', label: '事业感情', type: 'multi', apiKey: 'careerLovePriority', options: ['事业阶段优先', '感情与生活优先', '两者尽量平衡', '看阶段灵活调整'], shortLabels: { '事业阶段优先': '事业优先', '感情与生活优先': '感情优先', '两者尽量平衡': '两者平衡', '看阶段灵活调整': '灵活调整' } },
    { key: 'nearTermFocus', columnId: 'nearTermFocus', label: '近几年轻重心', type: 'multi', apiKey: 'nearTermFocus', options: ['深耕本地，稳定发展', '可能工作调动或城市变化', '希望尽快稳定成家', '创业或事业冲刺期', '先提升自己，再谈长期'], shortLabels: { '深耕本地，稳定发展': '深耕本地', '可能工作调动或城市变化': '可能调动', '希望尽快稳定成家': '稳定成家', '创业或事业冲刺期': '事业冲刺', '先提升自己，再谈长期': '先提升自己' } },
    { key: 'tier', columnId: 'tier', label: '会员等级', type: 'multi', apiKey: 'tier', options: ['体验会员', '正式会员', '年度会员', 'VIP会员'] },
    { key: 'status', columnId: 'status', label: '状态', type: 'select', apiKey: 'status', options: [{ value: 'active', label: '有效' }, { value: 'expired', label: '已过期' }] },
    { key: 'appearance', columnId: 'appearance', label: '颜值分数', type: 'range', minKey: 'appearanceScoreMin', maxKey: 'appearanceScoreMax', min: 0, max: 100, unit: '分' },
    { key: 'materials', columnId: 'materials', label: '材料', type: 'multi', apiKey: 'materials', options: ['id_card', 'education', 'social_security', 'any', 'none'], optionLabels: { id_card: '已实名', education: '已学历', social_security: '已社保', any: '任一已上传', none: '均未上传' }, exclusive: ['any', 'none'] },
    { key: 'registered', columnId: 'registered', label: '登记时间', type: 'dateRange', minKey: 'registeredFrom', maxKey: 'registeredTo' },
    { key: 'expire', columnId: 'expire', label: '到期时间', type: 'dateRange', minKey: 'expiresFrom', maxKey: 'expiresTo' },
    { key: 'phone', columnId: 'phone', label: '手机号', type: 'text', apiKey: 'phone', placeholder: '号码片段' },
    { key: 'wechat', columnId: 'wechat', label: '微信', type: 'text', apiKey: 'wechat', placeholder: '微信号片段' },
    { key: 'education', columnId: 'education', label: '学历', type: 'multi', apiKey: 'education', options: ['大专', '本科', '硕士', '博士'] },
    { key: 'occupation', columnId: 'occupation', label: '职业', type: 'text', apiKey: 'occupation', placeholder: '关键词' },
    { key: 'income', columnId: 'income', label: '收入', type: 'multi', apiKey: 'income', options: ['10 万以下', '10～20 万', '20～30 万', '30～50 万', '50～80 万', '80 万以上'] },
    { key: 'mbti', columnId: 'mbti', label: 'MBTI', type: 'text', apiKey: 'mbti', placeholder: '如：INTJ' },
    { key: 'marital', columnId: 'marital', label: '婚姻', type: 'multi', apiKey: 'marital', options: ['未婚', '离异', '丧偶'] },
    { key: 'children', afterColumn: 'marital', orderOffset: 1, label: '子女情况', type: 'multi', apiKey: 'children', options: ['无', '有，不一起住', '有，一起住'] },
    { key: 'source', columnId: 'source', label: '来源', type: 'multi', apiKey: 'source', options: ['线上登记', '现场录入', '互选联动', '小程序快速登记', '小程序登录', '账号注册', '批量导入'] },
    { key: 'follow', columnId: 'follow', label: '跟进', type: 'multi', apiKey: 'follow', options: ['新登记', '已联系', '匹配中', '派对中', '已成功', '暂停', '黑名单'] },
    { key: 'profileReview', columnId: 'profileReview', label: '资料审核', type: 'multi', apiKey: 'profileReview', options: [{ value: 'pending', label: '待审核' }, { value: 'approved', label: '已通过' }, { value: 'rejected', label: '未通过' }] },
    { key: 'complete', columnId: 'complete', label: '资料', type: 'select', apiKey: 'complete', options: [{ value: '80', label: '≥80%' }, { value: '60', label: '≥60%' }, { value: 'low', label: '<60% 待补' }] },
    { key: 'assessed', columnId: 'assessment', label: '测评', type: 'select', apiKey: 'assessed', options: [{ value: 'true', label: '已完成' }, { value: 'false', label: '未完成' }] },
    { key: 'registeredByAdmin', afterColumn: 'assessment', orderOffset: 1, label: '录入管理员', type: 'adminSelect', apiKey: 'registeredByAdminId' },
  ];

  function poolColumnLabelMap() {
    return Object.fromEntries(POOL_COLUMN_DEFS.filter((c) => c.label).map((c) => [c.id, c.label]));
  }

  function poolColumnOrderMap() {
    const m = {};
    POOL_COLUMN_DEFS.forEach((c, i) => { m[c.id] = i; });
    return m;
  }

  function sortKeyForFilterDef(def, orderMap) {
    if (def.columnId != null && orderMap[def.columnId] != null) {
      return orderMap[def.columnId] * 10 + (def.orderOffset || 0);
    }
    if (def.afterColumn && orderMap[def.afterColumn] != null) {
      return orderMap[def.afterColumn] * 10 + 5 + (def.orderOffset || 0);
    }
    return 9000 + (def.orderOffset || 0);
  }

  function syncPoolFilterDefsFromColumns() {
    const labels = poolColumnLabelMap();
    const orderMap = poolColumnOrderMap();
    POOL_FILTER_DEFS.forEach((def) => {
      if (def.columnId && labels[def.columnId]) def.label = labels[def.columnId];
    });
    POOL_FILTER_DEFS.sort((a, b) => {
      const diff = sortKeyForFilterDef(a, orderMap) - sortKeyForFilterDef(b, orderMap);
      return diff !== 0 ? diff : String(a.label).localeCompare(String(b.label), 'zh');
    });
  }

  syncPoolFilterDefsFromColumns();

  let poolFilterTags = [];
  /** @type {null | Array<{value:string,label:string}>} */
  let adminFilterOptions = null;

  async function loadAdminFilterOptions(opts = {}) {
    const force = !!opts.force;
    if (!force && adminFilterOptions !== null) return adminFilterOptions;
    try {
      let rows = [];
      try {
        const data = await ManageAPI.listAdminUserPicker();
        rows = Array.isArray(data?.users) ? data.users : [];
      } catch (pickerErr) {
        if (window.AdminPermissions?.can?.('system.users')) {
          const data = await ManageAPI.listAdminUsers();
          rows = (Array.isArray(data?.users) ? data.users : [])
            .filter((u) => u.status === 'active');
        } else {
          throw pickerErr;
        }
      }
      adminFilterOptions = rows
        .map((u) => ({
          value: String(u.adminId || u.admin_id || '').trim(),
          label: String(u.displayName || u.display_name || u.username || '').trim() || u.username,
        }))
        .filter((o) => o.value);
    } catch (err) {
      console.warn('[member-pool] loadAdminFilterOptions', err);
      if (force) adminFilterOptions = [];
      else adminFilterOptions = null;
    }
    return adminFilterOptions || [];
  }

  function getFilterDef(key) {
    return POOL_FILTER_DEFS.find((d) => d.key === key) || null;
  }

  function optionLabel(def, value) {
    if (def.optionLabels?.[value]) return def.optionLabels[value];
    if (def.shortLabels?.[value]) return def.shortLabels[value];
    const sel = def.options?.find?.((o) => (typeof o === 'object' ? o.value : o) === value);
    if (sel && typeof sel === 'object') return sel.label;
    return value;
  }

  function formatFilterTagDisplay(def, params) {
    if (def.type === 'text') {
      return `${def.label}：${params[def.apiKey]}`;
    }
    if (def.type === 'select') {
      const val = params[def.apiKey];
      const opt = def.options.find((o) => o.value === val);
      return `${def.label}：${opt?.label || val}`;
    }
    if (def.type === 'adminSelect') {
      const val = params[def.apiKey];
      const opt = (def.options || adminFilterOptions || []).find((o) => o.value === val);
      return `${def.label}：${opt?.label || val}`;
    }
    if (def.type === 'multi') {
      const vals = String(params[def.apiKey] || '').split(',').filter(Boolean);
      const labels = vals.map((v) => optionLabel(def, v));
      return `${def.label}：${labels.join('、')}`;
    }
    if (def.type === 'range') {
      const min = params[def.minKey];
      const max = params[def.maxKey];
      const unit = def.unit || '';
      if (min && max) return `${def.label}：${min}～${max}${unit}`;
      if (min) return `${def.label}：≥${min}${unit}`;
      if (max) return `${def.label}：≤${max}${unit}`;
      return def.label;
    }
    if (def.type === 'dateRange') {
      const from = params[def.minKey];
      const to = params[def.maxKey];
      if (from && to) return `${def.label}：${from}～${to}`;
      if (from) return `${def.label}：≥${from}`;
      if (to) return `${def.label}：≤${to}`;
      return def.label;
    }
    return def.label;
  }

  function readFilterBuilderValue(def) {
    const wrap = $('advFilterValueWrap');
    if (!def || !wrap) return null;
    if (def.type === 'text') {
      const v = wrap.querySelector('input')?.value?.trim();
      if (!v) return null;
      return { [def.apiKey]: v };
    }
    if (def.type === 'select') {
      const v = wrap.querySelector('select')?.value;
      if (!v) return null;
      return { [def.apiKey]: v };
    }
    if (def.type === 'adminSelect') {
      const v = wrap.querySelector('select')?.value;
      if (!v) return null;
      return { [def.apiKey]: v };
    }
    if (def.type === 'multi') {
      const checked = [...wrap.querySelectorAll('input[type="checkbox"]:checked')].map((cb) => cb.value);
      if (!checked.length) return null;
      if (def.exclusive?.length) {
        const solo = checked.find((v) => def.exclusive.includes(v));
        if (solo) return { [def.apiKey]: solo };
      }
      return { [def.apiKey]: checked.join(',') };
    }
    if (def.type === 'range') {
      const minEl = wrap.querySelector('[data-range="min"]');
      const maxEl = wrap.querySelector('[data-range="max"]');
      const min = minEl?.value?.trim();
      const max = maxEl?.value?.trim();
      if (!min && !max) return null;
      const out = {};
      if (min) out[def.minKey] = min;
      if (max) out[def.maxKey] = max;
      return out;
    }
    if (def.type === 'dateRange') {
      const fromEl = wrap.querySelector('[data-range="min"]');
      const toEl = wrap.querySelector('[data-range="max"]');
      const from = fromEl?.value?.trim();
      const to = toEl?.value?.trim();
      if (!from && !to) return null;
      if (from && to && from > to) {
        showToast('开始日期不能晚于结束日期');
        return null;
      }
      const out = {};
      if (from) out[def.minKey] = from;
      if (to) out[def.maxKey] = to;
      return out;
    }
    return null;
  }

  function renderFilterValueInput(def) {
    const wrap = $('advFilterValueWrap');
    if (!wrap || !def) return;
    if (def.type === 'text') {
      wrap.innerHTML = `<input type="text" class="mq-input mq-filter-value-input" placeholder="${esc(def.placeholder || '')}" autocomplete="off">`;
      return;
    }
    if (def.type === 'select') {
      wrap.innerHTML = `<select class="mq-select mq-filter-value-input">${def.options.map((o) => `<option value="${esc(o.value)}">${esc(o.label)}</option>`).join('')}</select>`;
      return;
    }
    if (def.type === 'adminSelect') {
      const opts = def.options || adminFilterOptions || [];
      const emptyHint = opts.length
        ? ''
        : '<option value="" disabled>暂无可选管理员（请刷新或联系管理员）</option>';
      wrap.innerHTML = `<select class="mq-select mq-filter-value-input"><option value="">选择管理员…</option>${emptyHint}${opts.map((o) => `<option value="${esc(o.value)}">${esc(o.label)}</option>`).join('')}</select>`;
      return;
    }
    if (def.type === 'multi') {
      wrap.innerHTML = `<div class="mq-filter-multi mq-filter-multi--inline">${def.options.map((opt) => {
        const val = typeof opt === 'object' ? opt.value : opt;
        const lab = optionLabel(def, val);
        return `<label class="mq-filter-opt"><input type="checkbox" value="${esc(val)}"><span>${esc(lab)}</span></label>`;
      }).join('')}</div>`;
      if (def.exclusive?.length) {
        wrap.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
          cb.addEventListener('change', () => {
            if (!cb.checked) return;
            if (def.exclusive.includes(cb.value)) {
              wrap.querySelectorAll('input[type="checkbox"]').forEach((x) => {
                if (x !== cb) x.checked = false;
              });
            } else {
              wrap.querySelectorAll(`input[type="checkbox"][value="any"], input[type="checkbox"][value="none"]`).forEach((x) => {
                x.checked = false;
              });
            }
          });
        });
      }
      return;
    }
    if (def.type === 'range') {
      wrap.innerHTML = `<div class="mq-range mq-filter-range-inline">
        <input type="number" class="mq-input" data-range="min" placeholder="最小" min="${def.min}" max="${def.max}">
        <span>—</span>
        <input type="number" class="mq-input" data-range="max" placeholder="最大" min="${def.min}" max="${def.max}">
      </div>`;
      return;
    }
    if (def.type === 'dateRange') {
      wrap.innerHTML = `<div class="mq-range mq-filter-range-inline mq-filter-date-range">
        <input type="date" class="mq-input" data-range="min" aria-label="开始日期">
        <span>—</span>
        <input type="date" class="mq-input" data-range="max" aria-label="结束日期">
      </div>`;
    }
  }

  function renderFilterTags() {
    const box = $('advFilterTags');
    if (!box) return;
    if (!poolFilterTags.length) {
      box.innerHTML = '';
      box.classList.add('is-empty');
      return;
    }
    box.classList.remove('is-empty');
    box.innerHTML = poolFilterTags.map((tag) => `
      <span class="mq-filter-tag" data-id="${esc(tag.id)}">
        <span class="mq-filter-tag-text">${esc(tag.display)}</span>
        <button type="button" class="mq-filter-tag-remove" data-id="${esc(tag.id)}" aria-label="移除 ${esc(tag.display)}">×</button>
      </span>`).join('');
    box.querySelectorAll('.mq-filter-tag-remove').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        removeFilterTag(btn.dataset.id);
      });
    });
  }

  function addFilterTag() {
    const defKey = $('advFilterField')?.value;
    const def = getFilterDef(defKey);
    if (!def) {
      showToast('请选择筛选字段');
      return;
    }
    const params = readFilterBuilderValue(def);
    if (!params) {
      showToast('请填写筛选条件');
      return;
    }
    poolFilterTags = poolFilterTags.filter((t) => t.defKey !== defKey);
    poolFilterTags.push({
      id: `${defKey}-${Date.now()}`,
      defKey,
      params,
      display: formatFilterTagDisplay(def, params),
    });
    renderFilterTags();
    $('advFilterField').value = '';
    renderFilterValueInput(null);
    $('advFilterValueWrap').innerHTML = '<span class="hint mq-filter-value-hint">请先选择字段</span>';
    applyFilters();
  }

  function removeFilterTag(id) {
    poolFilterTags = poolFilterTags.filter((t) => t.id !== id);
    renderFilterTags();
    applyFilters();
  }

  function clearFilterTags() {
    poolFilterTags = [];
    renderFilterTags();
  }

  function syncArchiveModeUi() {
    const panel = $('panel-members');
    const btn = $('btnPoolArchiveView');
    const batchArchive = $('btnBatchArchive');
    const batchRestore = $('btnBatchRestore');
    if (panel) panel.classList.toggle('mq-pool-archive-mode', poolArchiveMode);
    if (btn) {
      btn.classList.toggle('on', poolArchiveMode);
      btn.textContent = poolArchiveMode ? '返回会员库' : '归档库';
      btn.setAttribute('aria-pressed', poolArchiveMode ? 'true' : 'false');
    }
    if (batchArchive) batchArchive.hidden = poolArchiveMode;
    if (batchRestore) batchRestore.hidden = !poolArchiveMode;
  }

  function toggleArchiveView() {
    poolArchiveMode = !poolArchiveMode;
    selectedIds.clear();
    page = 1;
    syncArchiveModeUi();
    applyFilters();
  }

  async function batchSetArchive(archived) {
    const ids = [...selectedIds];
    if (!ids.length) {
      alert(archived ? '请先勾选要归档的会员' : '请先勾选要恢复的会员');
      return;
    }
    const label = archived ? '归档' : '恢复';
    if (!confirm(`确定将选中的 ${ids.length} 名会员${archived ? '移入归档库' : '恢复至会员库'}？`)) return;
    const btn = archived ? $('btnBatchArchive') : $('btnBatchRestore');
    if (btn) btn.disabled = true;
    try {
      const result = await ManageAPI.batchArchiveMembers(ids, archived);
      const n = result.updated || 0;
      const failN = result.failed?.length || 0;
      selectedIds.clear();
      await reload();
      callbacks.onRefresh?.();
      if (failN) {
        showToast(`${label}完成：成功 ${n}，失败 ${failN}`);
      } else {
        showToast(`已${label} ${n} 名会员`);
      }
    } catch (e) {
      alert(e.message || `${label}失败`);
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async function setMemberArchived(memberId, archived) {
    const m = getCachedMember(memberId);
    const name = m?.profile?.name || memberId;
    const label = archived ? '归档' : '恢复';
    if (!confirm(`确定将「${name}」${archived ? '移入归档库' : '恢复至会员库'}？`)) return;
    await ManageAPI.updateMember(memberId, { archived: !!archived });
    if (currentId === memberId && archived) closeDrawer();
    selectedIds.delete(memberId);
    await reload();
    callbacks.onRefresh?.();
    showToast(`已${label}「${name}」`);
  }

  function syncQuickFilterUi() {
    const allBtn = document.querySelector('#poolFilterChips [data-filter="all"]');
    const hasAny = activeQuickFilters.size > 0;
    if (allBtn) allBtn.classList.toggle('on', !hasAny);
    document.querySelectorAll('#poolFilterChips [data-filter]').forEach((chip) => {
      const key = chip.dataset.filter || '';
      if (key === 'all') return;
      chip.classList.toggle('on', activeQuickFilters.has(key));
    });
  }

  function parseQuickFilterKey(key) {
    const [kind, value] = String(key || '').split(':');
    return { kind, value };
  }

  function buildFilters() {
    const filters = {
      page,
      pageSize: getPoolPageSize(),
      sort: getSortParam(),
    };
    const q = ($('mSearch')?.value || '').trim();
    if (q) filters.q = q;
    poolFilterTags.forEach((tag) => {
      Object.assign(filters, tag.params);
    });
    const reviews = [];
    const chips = [];
    activeQuickFilters.forEach((key) => {
      const { kind, value } = parseQuickFilterKey(key);
      if (kind === 'review' && value) reviews.push(value);
      else if (kind === 'member' && value) chips.push(value);
    });
    if (reviews.length) filters.profileReview = reviews.join(',');
    if (chips.length) {
      filters.chips = chips.join(',');
      if (chips.includes('noAssessment')) filters.assessed = 'false';
    }
    if (poolArchiveMode) filters.archived = 'true';
    return filters;
  }

  function countActiveAdvFilters() {
    let n = poolFilterTags.length;
    if (($('mSearch')?.value || '').trim()) n += 1;
    return n;
  }

  function updateAdvFilterCount() {
    /* tags row replaces badge */
  }

  function initAdvFilter() {
    const fieldSel = $('advFilterField');
    if (fieldSel) {
      syncPoolFilterDefsFromColumns();
      fieldSel.innerHTML = '<option value="">选择字段…</option>'
        + POOL_FILTER_DEFS.map((d) => `<option value="${esc(d.key)}">${esc(d.label)}</option>`).join('');
      fieldSel.addEventListener('change', async () => {
        const def = getFilterDef(fieldSel.value);
        if (!def) {
          $('advFilterValueWrap').innerHTML = '<span class="hint mq-filter-value-hint">请先选择字段</span>';
          return;
        }
        if (def.type === 'adminSelect') {
          $('advFilterValueWrap').innerHTML = '<span class="hint mq-filter-value-hint">加载管理员列表…</span>';
          def.options = await loadAdminFilterOptions({ force: adminFilterOptions === null });
        }
        renderFilterValueInput(def);
        const first = $('advFilterValueWrap')?.querySelector('input, select');
        first?.focus?.();
      });
    }
    loadAdminFilterOptions().catch(() => {});
    $('advFilterApply')?.addEventListener('click', addFilterTag);
    $('advFilterValueWrap')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addFilterTag();
      }
    });
    let debounceTimer = null;
    $('mSearch')?.addEventListener('input', () => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => applyFilters(), 300);
    });
    renderFilterTags();
  }

  function isMemberAssessed(m) {
    const a = m?.assessment;
    return !!(a?.completedAt || a?.dimensions);
  }

  function buildAssessmentUrl(memberId) {
    const u = new URL('member-assessment.html', location.href);
    u.searchParams.set('memberId', memberId);
    return u.href;
  }

  function showToast(msg) {
    let el = document.getElementById('mq-pool-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'mq-pool-toast';
      el.className = 'mq-pool-toast';
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => el.classList.remove('show'), 2200);
  }

  async function copyAssessmentLink(memberId, btn) {
    const url = buildAssessmentUrl(memberId);
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        const ta = document.createElement('textarea');
        ta.value = url;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        if (!document.execCommand('copy')) throw new Error('copy failed');
        document.body.removeChild(ta);
      }
      showToast('测评链接已复制');
      if (btn) {
        const prev = btn.textContent;
        btn.textContent = '已复制';
        setTimeout(() => { btn.textContent = prev; }, 1500);
      }
    } catch (_) {
      showToast('复制失败，请手动复制');
      prompt('复制测评链接：', url);
    }
  }

  function cacheMembers(list) {
    (list || []).forEach((m) => {
      if (m?.memberId) {
        memberCache.set(m.memberId, m);
        const idx = pageMembers.findIndex((x) => x.memberId === m.memberId);
        if (idx >= 0) pageMembers[idx] = m;
      }
    });
  }

  function getCachedMember(id) {
    if (!id) return null;
    return pageMembers.find((x) => x.memberId === id) || memberCache.get(id) || null;
  }

  function applyFilters(opts = {}) {
    if (!opts.keepPage) page = 1;
    loadList({ keepPage: !!opts.keepPage });
  }

  async function loadList(opts = {}) {
    if (!opts.keepPage) page = 1;
    const tbody = $('poolTableBody');
    if (!isAdminAuthed()) {
    if (tbody) {
      tbody.innerHTML = `<tr><td colspan="${getVisibleColumnCount()}" class="mq-empty">请先登录管理平台</td></tr>`;
    }
      return;
    }
    const seq = ++loadSeq;
    pageSize = getPoolPageSize();
    if (tbody && seq === loadSeq) {
      tbody.innerHTML = `<tr><td colspan="${getVisibleColumnCount()}" class="mq-empty">加载中…</td></tr>`;
    }
    try {
      const data = await MemberAPI.listMembers(adminPin(), buildFilters());
      if (seq !== loadSeq) return;
      pageMembers = data.members || [];
      cacheMembers(pageMembers);
      totalCount = data.total ?? pageMembers.length;
      totalPages = data.totalPages ?? 1;
      page = data.page ?? page;
      if (page > totalPages && totalPages > 0) {
        page = totalPages;
        return loadList({ keepPage: true });
      }
      render();
      tryOpenPendingPhoneDetail();
      callbacks.onMembersLoaded?.(pageMembers);
    } catch (e) {
      if (seq !== loadSeq) return;
      pageMembers = [];
      totalCount = 0;
      totalPages = 1;
      if (tbody) {
        tbody.innerHTML = `<tr><td colspan="${getVisibleColumnCount()}" class="mq-empty">${esc(e.message)}</td></tr>`;
      }
      const countEl = $('poolResultCount');
      if (countEl) countEl.textContent = '加载失败';
      const pagEl = $('poolPageNav');
      if (pagEl) pagEl.innerHTML = '';
    }
  }

  function render() {
    if (viewMode === 'table') renderTable(pageMembers);
    else renderCards(pageMembers);
    renderPagination();
    syncSortHeaders();

    if (currentId) {
      const m = getCachedMember(currentId);
      if (m) refreshDrawer(m, { lite: true });
    }
  }

  function renderTable(list) {
    const tableWrap = $('poolTableWrap');
    const cardWrap = $('poolCardWrap');
    const tbody = $('poolTableBody');
    if (!tableWrap || !cardWrap || !tbody) return;
    tableWrap.classList.remove('hidden');
    cardWrap.classList.add('hidden');
    const colCount = getVisibleColumnCount();
    if (!list.length) {
      tbody.innerHTML = `<tr><td colspan="${colCount}" class="mq-empty">没有符合条件的会员</td></tr>`;
      syncSelectAllCheckbox(list);
      return;
    }
    const cols = getActiveColumns().map((c) => c.id);
    tbody.innerHTML = list.map((m) => {
      const cells = cols.map((id) => renderPoolCell(m, id)).join('');
      return `<tr data-id="${esc(m.memberId)}">${cells}</tr>`;
    }).join('');
    tbody.querySelectorAll('.pool-row-check').forEach(cb => {
      cb.addEventListener('click', e => e.stopPropagation());
      cb.addEventListener('change', () => {
        const id = cb.dataset.id;
        if (cb.checked) selectedIds.add(id);
        else selectedIds.delete(id);
        syncSelectAllCheckbox(list);
      });
    });
    tbody.querySelectorAll('.open-drawer').forEach(btn => {
      btn.addEventListener('click', e => { e.stopPropagation(); openDrawer(btn.dataset.id); });
    });
    bindPoolActionMenus(tbody);
    bindReviewTagPickers(tbody);
    bindPoolPhotoButtons(tbody);
    observeLazyImages(tbody);
    tbody.querySelectorAll('tr').forEach(tr => {
      tr.addEventListener('click', e => {
        if (e.target.closest('button, input, label, select, option, .mq-review-tag-picker')) return;
        openDrawer(tr.dataset.id);
      });
    });
    syncSelectAllCheckbox(list);
  }

  function syncSelectAllCheckbox(list) {
    const all = $('poolSelectAll');
    if (!all) return;
    const ids = list.map(m => m.memberId);
    const selectedOnPage = ids.filter(id => selectedIds.has(id)).length;
    all.checked = ids.length > 0 && selectedOnPage === ids.length;
    all.indeterminate = selectedOnPage > 0 && selectedOnPage < ids.length;
  }

  function renderCards(list) {
    const tableWrap = $('poolTableWrap');
    const cardWrap = $('poolCardWrap');
    if (!tableWrap || !cardWrap) return;
    tableWrap.classList.add('hidden');
    cardWrap.classList.remove('hidden');
    const el = cardWrap;
    if (!list.length) {
      el.innerHTML = '<p class="hint">没有符合条件的会员</p>';
      return;
    }
    el.innerHTML = list.map(m => {
      const p = m.profile || {};
      const v = m.values || {};
      const follow = m.meta?.followStatus || '新登记';
      const comp = memberCompleteness(m);
      return `<div class="mq-pool-card" data-id="${esc(m.memberId)}">
        <div class="mq-pool-card-head">
          ${renderPoolAvatar(m, 'mq-pool-card-avatar')}
          <div>
            <strong>${esc(p.name)}</strong> <small>${esc(p.gender)} · ${memberDisplayAge(m) ?? '—'}岁</small>
            <div class="mq-feed-meta">${esc(p.city || '—')} · ${esc(p.occupation || '—')}</div>
          </div>
          <span class="mq-status-pill ${m.expired ? 'expired' : 'active'}">${m.expired ? '过期' : '有效'}</span>
        </div>
        <div class="mq-pool-card-tags">
          <span class="mq-follow-tag ${followClass(follow)}">${esc(follow)}</span>
          <span class="mq-complete ${completeClass(memberCompleteness(m))}">资料 ${memberCompleteness(m)}%</span>
          ${renderServicePriorityInline(m, { compact: true })}
          ${renderProfileReviewBadge(m)}
          ${renderPhotoReviewBadges(m)}
          ${renderMaterialsBadges(m)}
          ${(v.loveExperience || v.sincerityStyle) ? `<span class="mq-tag-mini">${esc([v.loveExperience, v.sincerityStyle].filter(Boolean).join(' · '))}</span>` : ''}
          ${(p.workPace || p.careerLovePriority || p.nearTermFocus) ? `<span class="mq-tag-mini">${esc([p.workPace, p.careerLovePriority, p.nearTermFocus].filter(Boolean).join(' · '))}</span>` : ''}
          ${(v.personalityTags || []).slice(0, 3).map(t => `<span class="mq-tag-mini">${esc(t)}</span>`).join('')}
        </div>
        <div class="mq-feed-meta">${esc(memberBenefitsPreviewText(m.tier, m.expiresAt, resolveDateQuota(m)))}</div>
        ${renderPoolCardActions(m)}
      </div>`;
    }).join('');
    el.querySelectorAll('.open-drawer').forEach(btn => {
      btn.addEventListener('click', e => { e.stopPropagation(); openDrawer(btn.dataset.id); });
    });
    bindPoolActionMenus(el);
    bindPoolPhotoButtons(el);
    observeLazyImages(el);
    el.querySelectorAll('.mq-pool-card').forEach(card => {
      card.addEventListener('click', e => {
        if (e.target.closest('button')) return;
        openDrawer(card.dataset.id);
      });
    });
  }

  function renderPagination() {
    const summary = $('poolResultCount');
    const nav = $('poolPageNav');
    if (!nav) return;

    if (summary) {
      const archiveHint = poolArchiveMode ? ' · 归档库' : '';
      if (!totalCount) {
        summary.textContent = `共 0 条${archiveHint}`;
      } else if (totalPages > 1) {
        const from = (page - 1) * pageSize + 1;
        const to = Math.min(page * pageSize, totalCount);
        summary.textContent = `共 ${totalCount} 条${archiveHint} · 第 ${page}/${totalPages} 页 · 本页 ${from}–${to}`;
      } else {
        summary.textContent = `共 ${totalCount} 条${archiveHint}`;
      }
    }

    if (totalPages <= 1) {
      nav.innerHTML = '';
      return;
    }

    const pages = [];
    for (let i = 1; i <= totalPages; i++) {
      if (i === 1 || i === totalPages || Math.abs(i - page) <= 2) pages.push(i);
      else if (pages[pages.length - 1] !== '…') pages.push('…');
    }
    nav.innerHTML = `
      <button type="button" class="mq-page-btn mq-page-edge" id="pagePrev" ${page <= 1 ? 'disabled' : ''} aria-label="上一页">‹</button>
      ${pages.map((p) => (p === '…'
        ? '<span class="mq-page-ellipsis">…</span>'
        : `<button type="button" class="mq-page-btn mq-page-num${p === page ? ' on' : ''}" data-page="${p}" aria-label="第 ${p} 页"${p === page ? ' aria-current="page"' : ''}>${p}</button>`
      )).join('')}
      <button type="button" class="mq-page-btn mq-page-edge" id="pageNext" ${page >= totalPages ? 'disabled' : ''} aria-label="下一页">›</button>`;

    nav.querySelector('#pagePrev')?.addEventListener('click', () => {
      if (page > 1) { page -= 1; loadList({ keepPage: true }); }
    });
    nav.querySelector('#pageNext')?.addEventListener('click', () => {
      if (page < totalPages) { page += 1; loadList({ keepPage: true }); }
    });
    nav.querySelectorAll('.mq-page-num').forEach((btn) => {
      btn.addEventListener('click', () => {
        page = parseInt(btn.dataset.page, 10) || 1;
        loadList({ keepPage: true });
      });
    });
  }

  function dl(label, val) {
    return `<dt>${esc(label)}</dt><dd>${esc(val || '—')}</dd>`;
  }

  function dlHtml(label, html) {
    return `<dt>${esc(label)}</dt><dd>${html || '—'}</dd>`;
  }

  function profileField(label, val, full) {
    const cls = full ? 'mq-profile-field mq-profile-field--full' : 'mq-profile-field';
    const text = val != null && val !== '' ? String(val) : '—';
    return `<div class="${cls}"><span class="mq-profile-label">${esc(label)}</span><span class="mq-profile-value">${esc(text)}</span></div>`;
  }

  function profileFieldHtml(label, html, full) {
    const cls = full ? 'mq-profile-field mq-profile-field--full' : 'mq-profile-field';
    return `<div class="${cls}"><span class="mq-profile-label">${esc(label)}</span><div class="mq-profile-value">${html || '—'}</div></div>`;
  }

  function profileContactField(label, val) {
    const text = val != null && val !== '' ? String(val) : '';
    if (!text) return profileField(label, '');
    return `<div class="mq-profile-field">
      <span class="mq-profile-label">${esc(label)}</span>
      <div class="mq-profile-contact-row">
        <span class="mq-profile-value mq-profile-contact">${esc(text)}</span>
        <button type="button" class="btn-secondary copy-btn mq-profile-copy" data-copy="${esc(text)}">复制</button>
      </div>
    </div>`;
  }

  async function shareProfileEditLink(memberId, btn) {
    try {
      if (btn) {
        btn.disabled = true;
        btn.textContent = '生成中…';
      }
      const data = await MemberAPI.createProfileEditLink(memberId, callbacks.getPin());
      const url = data.url;
      const expText = data.expiresAt ? MemberAPI.formatDate(data.expiresAt) : '24小时内';
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(url);
        } else {
          const ta = document.createElement('textarea');
          ta.value = url;
          ta.setAttribute('readonly', '');
          ta.style.position = 'fixed';
          ta.style.left = '-9999px';
          document.body.appendChild(ta);
          ta.select();
          if (!document.execCommand('copy')) throw new Error('copy failed');
          document.body.removeChild(ta);
        }
        showToast(`编辑链接已复制（${expText} 前有效）`);
      } catch (_) {
        showToast('请手动复制编辑链接');
        prompt(`编辑链接（${expText} 前有效）：`, url);
      }
      window.open(url, '_blank', 'noopener');
      return data;
    } catch (e) {
      showToast(e.message || '生成编辑链接失败');
      return null;
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = '编辑资料';
      }
    }
  }

  function profileCard(title, fieldsHtml, extraHtml) {
    return `<section class="mq-profile-card">
      <h4 class="mq-profile-card-title">${esc(title)}</h4>
      <div class="mq-profile-grid">${fieldsHtml}</div>
      ${extraHtml || ''}
    </section>`;
  }

  function renderTagList(items) {
    const list = Array.isArray(items)
      ? items.map((t) => String(t).trim()).filter(Boolean)
      : (typeof items === 'string' && items.trim()
        ? items.split(/[,，、]/).map((t) => t.trim()).filter(Boolean)
        : []);
    if (!list.length) return '—';
    return `<span class="mq-drawer-tags">${list.map((t) => `<span class="mq-tag-mini">${esc(t)}</span>`).join('')}</span>`;
  }

  function formatAgeRange(pp, match) {
    if (pp.ageMin != null || pp.ageMax != null) {
      if (pp.ageMin != null && pp.ageMax != null) {
        return pp.ageMin === pp.ageMax ? `${pp.ageMin} 岁` : `${pp.ageMin}～${pp.ageMax} 岁`;
      }
      if (pp.ageMin != null) return `${pp.ageMin} 岁以上`;
      return `${pp.ageMax} 岁以下`;
    }
    return match.ageRange || '—';
  }

  function formatHeightRange(pp) {
    if (pp.heightMin == null && pp.heightMax == null) return '—';
    if (pp.heightMin != null && pp.heightMax != null) {
      return pp.heightMin === pp.heightMax ? `${pp.heightMin} cm` : `${pp.heightMin}～${pp.heightMax} cm`;
    }
    if (pp.heightMin != null) return `${pp.heightMin} cm 以上`;
    return `${pp.heightMax} cm 以下`;
  }

  function formatCityPref(pp) {
    const parts = [];
    if (pp.cityPreference) parts.push(pp.cityPreference);
    if (pp.preferredCities) parts.push(pp.preferredCities);
    return parts.join(' · ') || '—';
  }

  function resolveDateQuota(m) {
    const sys = getMemberSystemOpts();
    const tier = m.tier || '体验会员';
    const tierDefault = (sys.tierDateQuota || FALLBACK_MEMBER_SYSTEM.tierDateQuota)[tier] ?? 1;
    const hasOverride = m.meta?.dateQuotaTotal != null && m.meta.dateQuotaTotal !== '';
    const total = hasOverride ? (m.dateQuotaTotal ?? tierDefault) : tierDefault;
    const used = m.dateQuotaUsed ?? 0;
    const remaining = m.dateQuotaRemaining ?? Math.max(0, total - used);
    return { total, used, remaining, tierDefault, hasOverride };
  }

  const REVIEW_STATUS_OPTIONS = [
    { value: 'pending', label: '待审核' },
    { value: 'approved', label: '已通过' },
    { value: 'rejected', label: '未通过' },
  ];

  function renderReviewStatusCell(m) {
    const p = m.profile || {};
    const status = m.meta?.profileReviewStatus || 'pending';
    const info = profileReviewInfo(m);
    const reasonTitle = status === 'rejected' && info.reason
      ? ` title="${esc(info.reason)}"`
      : '';
    const options = REVIEW_STATUS_OPTIONS.map((opt) => (
      `<button type="button" class="mq-review-tag-option mq-review-tag--${opt.value}${opt.value === status ? ' is-active' : ''}" data-value="${opt.value}" role="option" aria-selected="${opt.value === status}">${esc(opt.label)}</button>`
    )).join('');
    return `<td class="mq-pool-review-cell">
      <div class="mq-review-tag-picker" data-id="${esc(m.memberId)}" data-status="${esc(status)}">
        <button type="button" class="mq-review-tag mq-review-tag--${esc(status)} mq-review-tag-trigger" aria-haspopup="listbox" aria-expanded="false" aria-label="审核状态 ${esc(p.name || m.memberId)}：${esc(info.short)}"${reasonTitle}>
          <span class="mq-review-tag-dot" aria-hidden="true"></span>
          <span class="mq-review-tag-text">${esc(info.short)}</span>
          <span class="mq-review-tag-caret" aria-hidden="true">▾</span>
        </button>
        <div class="mq-review-tag-menu hidden" role="listbox" aria-label="选择审核状态">
          ${options}
        </div>
      </div>
    </td>`;
  }

  function resetReviewPickerMenuPosition(menu) {
    if (!menu) return;
    menu.classList.remove('is-fixed');
    menu.style.top = '';
    menu.style.left = '';
    menu.style.minWidth = '';
  }

  function closeReviewPickerMenu(except) {
    document.querySelectorAll('.mq-review-tag-picker.is-open').forEach((picker) => {
      if (except && picker === except) return;
      picker.classList.remove('is-open');
      const menu = picker.querySelector('.mq-review-tag-menu');
      menu?.classList.add('hidden');
      resetReviewPickerMenuPosition(menu);
      picker.querySelector('.mq-review-tag-trigger')?.setAttribute('aria-expanded', 'false');
    });
    if (!except) openReviewPicker = null;
  }

  function positionReviewPickerMenu(picker) {
    const menu = picker?.querySelector('.mq-review-tag-menu');
    const trigger = picker?.querySelector('.mq-review-tag-trigger');
    if (!menu || !trigger) return;
    menu.classList.remove('hidden');
    const rect = trigger.getBoundingClientRect();
    menu.classList.add('is-fixed');
    menu.style.top = `${Math.round(rect.bottom + 6)}px`;
    menu.style.left = `${Math.round(rect.left)}px`;
    menu.style.minWidth = `${Math.max(120, Math.round(rect.width))}px`;
  }

  function syncReviewPickerUi(picker, status) {
    if (!picker) return;
    const info = profileReviewInfo({ meta: { profileReviewStatus: status } });
    picker.dataset.status = status;
    const trigger = picker.querySelector('.mq-review-tag-trigger');
    if (trigger) {
      trigger.className = `mq-review-tag mq-review-tag--${status} mq-review-tag-trigger`;
      const text = trigger.querySelector('.mq-review-tag-text');
      if (text) text.textContent = info.short;
      trigger.setAttribute('aria-label', trigger.getAttribute('aria-label')?.replace(/：.+$/, '') + `：${info.short}`);
    }
    picker.querySelectorAll('.mq-review-tag-option').forEach((btn) => {
      const on = btn.dataset.value === status;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
    });
  }

  function bindReviewTagPickers(root) {
    (root || document).querySelectorAll('.mq-review-tag-picker').forEach((picker) => {
      const trigger = picker.querySelector('.mq-review-tag-trigger');
      const menu = picker.querySelector('.mq-review-tag-menu');
      if (!trigger || !menu || picker.dataset.bound === '1') return;
      picker.dataset.bound = '1';
      trigger.addEventListener('click', (e) => {
        e.stopPropagation();
        const willOpen = menu.classList.contains('hidden');
        closeReviewPickerMenu();
        closePoolActionMenus();
        if (willOpen) {
          picker.classList.add('is-open');
          menu.classList.remove('hidden');
          positionReviewPickerMenu(picker);
          trigger.setAttribute('aria-expanded', 'true');
          openReviewPicker = picker;
        }
      });
      menu.querySelectorAll('.mq-review-tag-option').forEach((btn) => {
        btn.addEventListener('click', async (e) => {
          e.stopPropagation();
          const next = btn.dataset.value;
          const memberId = picker.dataset.id;
          const prev = picker.dataset.status || 'approved';
          if (!next || next === prev) {
            closeReviewPickerMenu();
            return;
          }
          closeReviewPickerMenu();
          let reason = '';
          if (next === 'rejected') {
            reason = await askProfileRejectReason();
            if (!reason) return;
          }
          saveProfileReviewStatus(memberId, next, picker, reason);
        });
      });
    });
  }

  function memberBenefitsPreviewText(tier, expiresAt, quota) {
    const rem = Math.max(0, (quota.total ?? 0) - (quota.used ?? 0));
    const exp = expiresAt ? MemberAPI.formatDate(expiresAt) : '—';
    return `${tier || '—'} · 派对余 ${rem} 次 · 有效期至 ${exp}`;
  }

  function renderMemberBenefitsBadge(m) {
    const { remaining } = resolveDateQuota(m);
    const tier = m.tier || '—';
    const expCls = m.expired ? 'mq-benefits-expired' : (m.daysLeft <= 7 ? 'mq-benefits-warn' : '');
    const expText = m.expired ? '已过期' : `剩${m.daysLeft}天`;
    return `<div class="mq-benefits-badge ${expCls}">
      <strong>${esc(tier)}</strong>
      <small>派对余${remaining} · ${esc(expText)}</small>
    </div>`;
  }

  function profileReviewInfo(m) {
    const status = m?.meta?.profileReviewStatus || 'pending';
    const reason = String(m?.meta?.profileReviewReason || m?.meta?.profileReviewNote || '').trim();
    if (status === 'pending') {
      return { label: '资料待审核', short: '待审核', cls: 'pending', status, reason: '' };
    }
    if (status === 'rejected') {
      return {
        label: reason ? `资料未通过：${reason}` : '资料未通过',
        short: '未通过',
        cls: 'rejected',
        status,
        reason,
      };
    }
    return { label: '资料已通过', short: '已通过', cls: 'approved', status, reason: '' };
  }

  function renderProfileReviewBadge(m) {
    const info = profileReviewInfo(m);
    const title = info.reason ? ` title="${esc(info.reason)}"` : '';
    return `<span class="mq-review-tag mq-review-tag--${info.status} mq-pool-profile-review"${title}>${esc(info.short)}</span>`;
  }

  function ensureProfileRejectModal() {
    let backdrop = document.getElementById('reviewRejectBackdrop');
    let modal = document.getElementById('reviewRejectModal');
    if (!backdrop) {
      backdrop = document.createElement('div');
      backdrop.id = 'reviewRejectBackdrop';
      backdrop.className = 'mq-modal-backdrop mq-review-reject-backdrop hidden';
      document.body.appendChild(backdrop);
    }
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'reviewRejectModal';
      modal.className = 'mq-modal mq-review-reject-modal hidden';
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      modal.setAttribute('aria-labelledby', 'reviewRejectTitle');
      modal.innerHTML = `
        <div class="mq-modal-head">
          <h2 id="reviewRejectTitle">资料审核未通过</h2>
          <button type="button" class="mq-drawer-close" id="reviewRejectClose" aria-label="关闭">✕</button>
        </div>
        <p class="hint">请填写未通过原因，将记录到跟进时间轴。</p>
        <div class="mq-field">
          <label for="reviewRejectReason">未通过原因 <small>必填</small></label>
          <textarea id="reviewRejectReason" rows="3" maxlength="200" placeholder="例如：照片不清晰、资料填写不完整…"></textarea>
        </div>
        <div class="mq-import-actions" style="margin-top:12px;margin-bottom:0">
          <button type="button" class="btn-secondary" id="reviewRejectCancel">取消</button>
          <button type="button" class="btn-primary" id="reviewRejectConfirm">确认未通过</button>
        </div>`;
      document.body.appendChild(modal);
    }
    return {
      backdrop,
      modal,
      input: document.getElementById('reviewRejectReason'),
      btnConfirm: document.getElementById('reviewRejectConfirm'),
      btnCancel: document.getElementById('reviewRejectCancel'),
      btnClose: document.getElementById('reviewRejectClose'),
    };
  }

  function askProfileRejectReason() {
    const { backdrop, modal, input, btnConfirm, btnCancel, btnClose } = ensureProfileRejectModal();
    if (!modal || !input || !btnConfirm) {
      showToast('无法打开填写框，请刷新页面后重试');
      return Promise.resolve('');
    }
    return new Promise((resolve) => {
      let settled = false;
      const finish = (value) => {
        if (settled) return;
        settled = true;
        backdrop.classList.add('hidden');
        modal.classList.add('hidden');
        document.removeEventListener('keydown', onKey);
        btnConfirm.removeEventListener('click', onConfirm);
        btnCancel?.removeEventListener('click', onCancel);
        btnClose?.removeEventListener('click', onCancel);
        backdrop.removeEventListener('click', onCancel);
        resolve(value);
      };
      const onCancel = () => finish('');
      const onConfirm = () => {
        const reason = String(input.value || '').trim();
        if (!reason) {
          showToast('请填写未通过原因');
          input.focus();
          return;
        }
        finish(reason.slice(0, 200));
      };
      const onKey = (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          onCancel();
        }
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          onConfirm();
        }
      };
      input.value = '';
      backdrop.classList.remove('hidden');
      modal.classList.remove('hidden');
      btnConfirm.addEventListener('click', onConfirm);
      btnCancel?.addEventListener('click', onCancel);
      btnClose?.addEventListener('click', onCancel);
      backdrop.addEventListener('click', onCancel);
      document.addEventListener('keydown', onKey);
      requestAnimationFrame(() => {
        try { input.focus(); } catch (_) {}
      });
    });
  }

  async function saveProfileReviewStatus(memberId, status, pickerEl, reason = '') {
    if (!memberId || !pickerEl) return;
    const prev = pickerEl.dataset.status || pickerEl.dataset.prev || 'pending';
    if (status === prev) {
      closeReviewPickerMenu();
      return;
    }
    if (status === 'rejected' && !String(reason || '').trim()) {
      showToast('请填写未通过原因');
      return;
    }
    const trigger = pickerEl.querySelector('.mq-review-tag-trigger');
    if (trigger) trigger.disabled = true;
    try {
      const payload = { profileReviewStatus: status };
      if (status === 'rejected') payload.profileReviewReason = String(reason).trim().slice(0, 200);
      const json = await ManageAPI.updateMember(memberId, payload);
      const updated = mergeMemberAssets(memberCache.get(memberId), json.member);
      if (updated) {
        memberCache.set(memberId, updated);
        const idx = pageMembers.findIndex((x) => x.memberId === memberId);
        if (idx >= 0) pageMembers[idx] = updated;
      }
      syncReviewPickerUi(pickerEl, status);
      if (status === 'rejected' && reason) {
        const t = pickerEl.querySelector('.mq-review-tag-trigger');
        if (t) t.title = String(reason).trim();
      } else {
        const t = pickerEl.querySelector('.mq-review-tag-trigger');
        if (t) t.removeAttribute('title');
      }
      closeReviewPickerMenu();
      if (updated && currentId === memberId) {
        refreshDrawer(updated, { lite: false });
      }
      showToast(status === 'rejected' ? '已标记未通过并记录原因' : '审核状态已保存');
    } catch (e) {
      syncReviewPickerUi(pickerEl, prev);
      alert(e.message || '保存失败');
    } finally {
      if (trigger) trigger.disabled = false;
    }
  }

  function renderProfileTab(m) {
    const p = m.profile || {};
    const v = m.values || {};

    const reviewInfo = profileReviewInfo(m);
    const baseFields = [
      profileField('姓名', p.name),
      profileField('性别', p.gender),
      profileField('出生年', p.birthYear),
      profileField('出生月', p.birthMonth),
      profileField('年龄', memberDisplayAge(m) != null ? `${memberDisplayAge(m)} 岁` : ''),
      profileContactField('手机', p.phone),
      profileContactField('微信', p.wechat),
      profileField('常住城市', p.city),
      profileField('详细地址', p.address, true),
      profileField('籍贯', p.hometown),
      profileField('来源', MemberAPI.formatMemberSourceLabel ? MemberAPI.formatMemberSourceLabel(m.meta) : m.meta?.source),
      profileField('登记', MemberAPI.formatDate(m.registeredAt)),
      profileField('资料审核', reviewInfo.label),
      ...(reviewInfo.status === 'rejected' && reviewInfo.reason
        ? [profileField('未通过原因', reviewInfo.reason, true)]
        : []),
      profileField('验码次数', m.meta?.verifyCount != null ? `${m.meta.verifyCount} 次` : '0 次'),
      profileField('最近验码', m.meta?.lastVerifiedAt ? MemberAPI.formatDate(m.meta.lastVerifiedAt) : ''),
    ].join('');

    const detailFields = [
      profileField('身高', p.height ? `${p.height} cm` : ''),
      profileField('体重', p.weight ? `${p.weight} kg` : ''),
      profileField('学历', p.education),
      profileField('院校', p.school),
      profileField('职业', p.occupation),
      profileField('单位性质', p.industry),
      profileField('收入', p.income),
      profileField('工作节奏', p.workPace),
      profileField('事业感情优先级', p.careerLovePriority),
      profileField('近几年轻重心', p.nearTermFocus),
      profileField('婚姻', p.marital),
      profileField('子女', p.children),
      profileField('吸烟', p.smoking),
      profileField('饮酒', p.drinking),
      profileField('作息', p.sleepSchedule),
      profileField('饮食', p.dietHabit),
      profileField('运动', p.fitnessHabit),
      profileField('宠物', p.petAttitude),
      profileField('社交', p.socialHabit),
      profileField('MBTI', p.mbti),
      profileField('颜值类型', p.appearanceType),
      profileField('照片备注', p.photoNote, true),
      profileField('颜值分数', memberBeautyScoreDisplay(m) || (memberAppearanceScore(m) > 0 ? `${memberAppearanceScore(m)} 分` : '—')),
      profileFieldHtml('AI 视觉分析', renderBeautySummary(m) || '—', true),
      profileField('住房', p.housing),
      profileField('车辆', p.car),
    ].join('');

    const valuesFields = [
      profileFieldHtml('人格标签', renderTagList(v.personalityTags), true),
      profileField('自我描述', v.personalityDesc, true),
      profileField('感受到被爱', v.feelsLovedDesc, true),
      profileField('失望与不安', v.feelsInsecureDesc, true),
      profileField('恋爱经历', v.loveExperience),
      profileField('真诚期待', v.sincerityStyle),
      profileField('过往沉淀', v.relationshipInsight, true),
      profileField('理想相处', v.idealRelationship, true),
      profileField('兴趣', v.hobbies, true),
      profileField('社交偏好', v.socialPrefStyle),
      profileField('见面形式', v.socialMeetupPref),
      profileField('喜欢的线下活动', v.favoriteOfflineActivities, true),
      profileField('线上社交方式', v.onlineSocialStyle),
      profileField('相处沟通模式', v.duoCommModes, true),
      profileField('派对消费观念', v.datingSpendStyle),
      profileField('避雷社交方式', v.socialAvoidPrefs, true),
      profileField('情感表达', v.loveLanguage),
      profileField('冲突处理', v.conflictStyle),
      profileField('沟通节奏', v.communicationPace),
      profileField('家庭边界', v.familyBoundary),
      profileField('金钱安排', v.moneyStyle),
    ].join('');

    const meta = m.meta || {};
    const coalTags = Array.isArray(meta.coalChatTags) ? meta.coalChatTags : [];
    const coalPartner = Array.isArray(meta.coalPartnerHints) ? meta.coalPartnerHints : [];
    const coalSocial = Array.isArray(meta.coalSocialPrefs) ? meta.coalSocialPrefs : [];
    const allCoalTags = [...coalTags, ...coalPartner, ...coalSocial];
    const coalTeaser = allCoalTags.length
      ? profileCard(
          '煤球匹配标签',
          [
            coalTags.length ? profileFieldHtml('性格·生活', renderTagList(coalTags.slice(0, 8)), true) : '',
            coalPartner.length ? profileFieldHtml('择偶偏好', renderTagList(coalPartner.slice(0, 6)), true) : '',
            coalSocial.length ? profileFieldHtml('社交节奏', renderTagList(coalSocial.slice(0, 4)), true) : '',
            profileField('最近提取', meta.coalChatInsightsAt ? MemberAPI.formatDate(meta.coalChatInsightsAt) : ''),
          ].filter(Boolean).join(''),
          '<p class="hint mq-profile-coal-teaser-foot">完整记录在 <button type="button" class="mq-drawer-goto-dtab" data-goto-dtab="coal">煤球</button> 页签</p>'
        )
      : '';

    return `<div class="mq-drawer-panel mq-drawer-profile">
      ${renderServicePriorityCard(m)}
      ${profileCard('基础信息', baseFields, renderMemberBenefitsEdit(m))}
      ${profileCard('个人详情', detailFields)}
      ${profileCard('三观与生活', valuesFields)}
      ${renderProfileTipsCard(m)}
      ${coalTeaser}
    </div>`;
  }

  function renderProfileTipsCard(m) {
    const tips = Array.isArray(m.profileTips) ? m.profileTips : [];
    if (!tips.length) return '';
    const body = `<ul class="mq-admin-insight-list">${tips.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`;
    return profileCard('资料完善建议', body, '<p class="hint mq-profile-coal-teaser-foot">根据该会员当前资料生成 · 编辑后保存会更新</p>');
  }

  function renderMatchTab(m) {
    const match = m.match || {};
    const pp = match.partnerPrefs || {};

    const overviewFields = [
      profileField('寻找', match.seekingType),
      profileField('异地', match.acceptLongDistance),
      profileField('婚姻计划', match.marriagePlan),
      profileField('关于孩子', match.wantChildren),
    ].join('');

    const criteriaFields = [
      profileField('期望年龄', formatAgeRange(pp, match)),
      profileField('期望身高', formatHeightRange(pp)),
      profileField('学历下限', pp.educationMin),
      profileField('收入下限', pp.incomeMin),
      profileField('地域偏好', formatCityPref(pp)),
      profileField('婚史接受', pp.acceptMarital),
      profileField('对方子女', pp.acceptPartnerChildren),
      profileField('吸烟容忍', pp.smokingTolerance),
      profileField('饮酒容忍', pp.drinkingTolerance),
      profileField('作息偏好', pp.sleepSchedulePref),
      profileField('饮食偏好', pp.dietHabitPref),
      profileField('运动偏好', pp.fitnessHabitPref),
      profileField('宠物偏好', pp.petAttitudePref),
      profileField('社交偏好', pp.socialHabitPref),
      profileField('住房偏好', pp.housingPref),
      profileField('车辆偏好', pp.carPref),
    ].join('');

    const tagFields = [
      profileFieldHtml(
        '单位性质偏好',
        renderTagList(
          (pp.occupationPrefOpen || (Array.isArray(pp.occupationPrefs) && pp.occupationPrefs.some((x) => String(x).trim() === '不限')))
            ? ['不限']
            : (pp.occupationPrefs ?? pp.occupationPref)
        ),
        true
      ),
      profileFieldHtml('性格偏好', renderTagList(pp.personalityPrefs), true),
      profileFieldHtml('加分项', renderTagList(pp.niceToHave), true),
      profileFieldHtml('颜值类型偏好', renderTagList(pp.appearanceTypePrefs), true),
    ].join('');

    return `<div class="mq-drawer-panel mq-drawer-match">
      ${profileCard('期望概括', overviewFields)}
      ${profileCard('条件要求', criteriaFields)}
      ${profileCard('偏好标签', tagFields)}
    </div>`;
  }

  function expiryInputValue(iso) {
    return MemberAPI.formatDate(iso);
  }

  function addDaysFromToday(days) {
    const d = new Date();
    d.setDate(d.getDate() + days);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function renderMemberBenefitsEdit(m) {
    const sys = getMemberSystemOpts();
    const tiers = sys.tiers || FALLBACK_MEMBER_SYSTEM.tiers;
    const quotaMap = sys.tierDateQuota || FALLBACK_MEMBER_SYSTEM.tierDateQuota;
    const tierDefs = sys.tierDefinitions || FALLBACK_MEMBER_SYSTEM.tierDefinitions;
    const currentTier = m.tier || '体验会员';
    const quota = resolveDateQuota(m);
    const tierOpts = tiers.map((t) =>
      `<option value="${esc(t)}"${t === currentTier ? ' selected' : ''}>${esc(t)}</option>`).join('');
    const preview = memberBenefitsPreviewText(currentTier, m.expiresAt, quota);
    const def = tierDefs.find((d) => d.name === currentTier);
    const tierHint = def
      ? `该等级预设：${def.membershipDays} 天 · ${def.dateQuota} 次派对`
      : '等级预设见「会员权益」页';
    return `
      <div class="mq-membership-edit mq-member-benefits">
        <h4 class="mq-timeline-title">会员权益</h4>
        <label class="mq-membership-field">
          <span>会员等级</span>
          <select id="drawerMemberTier">${tierOpts}</select>
        </label>
        <p class="hint" id="drawerTierPresetHint">${esc(tierHint)}</p>
        <label class="mq-membership-field">
          <span>到期时间</span>
          <input type="date" id="drawerExpiryDate" value="${esc(expiryInputValue(m.expiresAt))}" />
        </label>
        <div class="mq-date-quota-fields">
          <label class="mq-date-quota-field">
            <span>派对配额</span>
            <input type="number" id="drawerQuotaTotal" min="0" step="1" value="${quota.total}" inputmode="numeric" />
          </label>
          <label class="mq-date-quota-field">
            <span>已安排</span>
            <input type="number" id="drawerQuotaUsed" min="0" step="1" value="${quota.used}" inputmode="numeric" />
          </label>
          <label class="mq-date-quota-field mq-date-quota-field--readonly">
            <span>剩余</span>
            <input type="number" id="drawerQuotaRemaining" min="0" step="1" value="${quota.remaining}" readonly tabindex="-1" />
          </label>
        </div>
        <p class="hint" id="drawerQuotaRemainingHint">已用 ${quota.used} / 配额 ${quota.total} · 剩余 ${quota.remaining} 次</p>
        <p class="hint mq-benefits-preview" id="drawerBenefitsPreview">${esc(preview)}</p>
        <button type="button" class="btn-primary" id="drawerSaveMemberBenefits" style="width:100%;min-height:44px;margin-top:8px">保存会员权益</button>
      </div>`;
  }

  function readDrawerBenefitsForm() {
    const tier = $('drawerMemberTier')?.value || '';
    const expiresAt = $('drawerExpiryDate')?.value || '';
    const total = Math.max(0, parseInt($('drawerQuotaTotal')?.value, 10) || 0);
    const used = Math.max(0, parseInt($('drawerQuotaUsed')?.value, 10) || 0);
    const remaining = Math.max(0, total - used);
    return { tier, expiresAt, total, used, remaining };
  }

  function applyDrawerTierPreset() {
    const tier = $('drawerMemberTier')?.value;
    if (!tier) return;
    const sys = getMemberSystemOpts();
    const def = (sys.tierDefinitions || FALLBACK_MEMBER_SYSTEM.tierDefinitions)
      .find((d) => d.name === tier);
    if (def?.membershipDays != null) {
      const input = $('drawerExpiryDate');
      if (input) input.value = addDaysFromToday(def.membershipDays);
    }
    const q = def?.dateQuota
      ?? (sys.tierDateQuota || FALLBACK_MEMBER_SYSTEM.tierDateQuota)[tier]
      ?? 3;
    const totalEl = $('drawerQuotaTotal');
    if (totalEl) totalEl.value = String(q);
    const hint = $('drawerTierPresetHint');
    if (hint && def) {
      hint.textContent = `该等级预设：${def.membershipDays} 天 · ${def.dateQuota} 次派对`;
    }
    updateDrawerBenefitsPreview();
    updateDrawerQuotaHint();
  }

  function updateDrawerBenefitsPreview() {
    const preview = $('drawerBenefitsPreview');
    if (!preview) return;
    const form = readDrawerBenefitsForm();
    preview.textContent = memberBenefitsPreviewText(
      form.tier,
      form.expiresAt,
      { total: form.total, used: form.used }
    );
  }

  function renderFollowAiDiagnosisCard(s) {
    if (s.content) {
      return `<article class="mq-follow-ai-card mq-follow-ai-card--diagnosis">
        <h5 class="mq-follow-ai-section-title">${esc(s.dimension || s.title || '')}</h5>
        <p class="mq-follow-ai-prose">${esc(s.content)}</p>
      </article>`;
    }
    if (s.description) {
      return `<article class="mq-follow-ai-card mq-follow-ai-card--diagnosis">
        <h5 class="mq-follow-ai-section-title">${esc(s.dimension || s.title || '')}</h5>
        <div class="mq-follow-ai-prose-block">
          <h6>最适合的人</h6>
          <p>${esc(s.description)}</p>
        </div>
        <div class="mq-follow-ai-prose-block">
          <h6>为什么适合</h6>
          <p>${esc(s.whySuitable || '')}</p>
        </div>
        <div class="mq-follow-ai-prose-block mq-follow-ai-prose-block--warn">
          <h6>不建议选择的类型</h6>
          <p class="mq-follow-ai-prose mq-follow-ai-prose--pre">${esc(s.notRecommended || '')}</p>
        </div>
      </article>`;
    }
    if (s.coreProblem || s.whatToChange) {
      return `<article class="mq-follow-ai-card mq-follow-ai-card--diagnosis mq-follow-ai-card--highlight">
        <h5 class="mq-follow-ai-section-title">${esc(s.dimension || s.title || '')}</h5>
        <dl class="mq-follow-ai-fields mq-follow-ai-fields--diagnosis">
          <div><dt>最关键的问题</dt><dd>${esc(s.coreProblem || '')}</dd></div>
          <div><dt>如果只改一件事</dt><dd>${esc(s.whatToChange || '')}</dd></div>
          <div><dt>为什么</dt><dd>${esc(s.why || '')}</dd></div>
          <div><dt>怎么做</dt><dd>${esc(s.howToDo || '')}</dd></div>
        </dl>
      </article>`;
    }
    return '';
  }

  function isDiagnosisSuggestionItem(s) {
    return !!(s?.content || s?.description || s?.coreProblem || s?.whatToChange);
  }

  function renderFollowAiPanel(suggestion, opts = {}) {
    const loading = !!opts.loading;
    const error = opts.error || '';
    if (loading) {
      return `<section class="mq-follow-ai-panel" aria-busy="true">
        <h4 class="mq-follow-ai-title">AI 红娘 · 诊断报告</h4>
        <div class="mq-follow-ai-loading">
          <div class="mq-match-skeleton-bar w80"></div>
          <div class="mq-match-skeleton-bar w60"></div>
          <p class="hint">正在综合全量资料生成红娘诊断…</p>
        </div>
      </section>`;
    }
    if (error) {
      return `<section class="mq-follow-ai-panel mq-follow-ai-panel--error">
        <h4 class="mq-follow-ai-title">AI 红娘 · 诊断报告</h4>
        <p class="hint warn-text">${esc(error)}</p>
      </section>`;
    }
    const items = suggestion?.suggestions || [];
    if (!items.length) return '';
    const isDiagnosis = suggestion?.format === 'diagnosis_v2' || isDiagnosisSuggestionItem(items[0]);
    const timeLabel = suggestion.time
      ? new Date(suggestion.time).toLocaleString('zh-CN')
      : '';
    const modelLabel = suggestion.model
      ? `<small class="mq-follow-ai-model">模型 ${esc(suggestion.model)}${suggestion.route ? ` · ${esc(suggestion.route)}` : ''}</small>`
      : '';
    const cardsHtml = isDiagnosis
      ? items.map((s) => renderFollowAiDiagnosisCard(s)).join('')
      : items.map((s) => `
          <article class="mq-follow-ai-card mq-follow-ai-card--${esc((s.dimension || '').replace(/\s/g, ''))}">
            <div class="mq-follow-ai-card-head">
              <span class="mq-follow-ai-dim">${esc(s.dimension || '建议')}</span>
              <strong class="mq-follow-ai-card-title">${esc(s.title || '')}</strong>
            </div>
            <dl class="mq-follow-ai-fields">
              <div><dt>观察</dt><dd>${esc(s.observation || '')}</dd></div>
              <div><dt>原因</dt><dd>${esc(s.reason || '')}</dd></div>
              <div><dt>优化</dt><dd>${esc(s.suggestion || '')}</dd></div>
              <div><dt>行动</dt><dd>${esc(s.action || '')}</dd></div>
            </dl>
          </article>`).join('');
    return `<section class="mq-follow-ai-panel" id="drawerFollowAiPanel">
      <div class="mq-follow-ai-head">
        <h4 class="mq-follow-ai-title">AI 红娘 · 诊断报告</h4>
        <div class="mq-follow-ai-meta">
          ${timeLabel ? `<small class="mq-follow-ai-time">${esc(timeLabel)}</small>` : ''}
          ${modelLabel}
        </div>
      </div>
      <div class="mq-follow-ai-cards${isDiagnosis ? ' mq-follow-ai-cards--diagnosis' : ''}">
        ${cardsHtml}
      </div>
    </section>`;
  }

  function groupFollowLogs(logs) {
    const byType = new Map();
    for (const log of logs || []) {
      const type = log.type || '备注';
      if (!byType.has(type)) byType.set(type, new Map());
      const dayKey = (() => {
        try {
          return new Date(log.time).toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' });
        } catch (_) {
          return '未知日期';
        }
      })();
      const dayMap = byType.get(type);
      if (!dayMap.has(dayKey)) dayMap.set(dayKey, []);
      dayMap.get(dayKey).push(log);
    }
    return byType;
  }

  function buildFollowAiIndex(aiSuggestions) {
    const map = new Map();
    for (const row of aiSuggestions || []) {
      if (row?.followLogId && !map.has(row.followLogId)) {
        map.set(row.followLogId, row);
      }
    }
    return map;
  }

  function renderFollowLogAiInline(suggestion, logId, opts = {}) {
    const loading = !!opts.loading;
    const error = opts.error || '';
    const panelId = `follow-ai-${logId}`;
    if (loading) {
      return `<div class="mq-follow-log-ai" id="${panelId}" aria-busy="true">
        ${renderFollowAiPanel(null, { loading: true })}
      </div>`;
    }
    if (error) {
      return `<div class="mq-follow-log-ai mq-follow-log-ai--error" id="${panelId}">
        ${renderFollowAiPanel(null, { error })}
      </div>`;
    }
    if (!suggestion?.suggestions?.length) return '';
    return `<div class="mq-follow-log-ai" id="${panelId}">
      ${renderFollowAiPanel(suggestion)}
    </div>`;
  }

  function renderFollowLogItem(l, memberId, aiIndex, opts = {}) {
    const logId = l.id || '';
    const hasAi = aiIndex.has(logId);
    const expanded = !!opts.expandedLogIds?.has(logId);
    const isGenerating = !!opts.generatingLogIds?.has(logId);
    const aiRow = hasAi && expanded ? aiIndex.get(logId) : null;
    const actionBtn = hasAi
      ? `<button type="button" class="mq-row-btn mq-follow-view-ai" data-log-id="${esc(logId)}" data-member-id="${esc(memberId)}">${expanded ? '收起AI建议' : '查看AI建议'}</button>`
      : (isGenerating
        ? `<button type="button" class="mq-row-btn mq-follow-gen-ai" data-log-id="${esc(logId)}" data-member-id="${esc(memberId)}" disabled aria-busy="true">生成中…</button>`
        : `<button type="button" class="mq-row-btn mq-follow-gen-ai" data-log-id="${esc(logId)}" data-member-id="${esc(memberId)}">生成AI建议</button>`);
    return `
      <div class="mq-timeline-item" data-log-id="${esc(logId)}">
        <div class="mq-timeline-dot"></div>
        <div class="mq-timeline-body">
          <div class="mq-timeline-head">
            <span><strong>${esc(l.type)}</strong> · ${new Date(l.time).toLocaleString('zh-CN')}</span>
            ${hasAi ? '<span class="mq-follow-ai-badge">已生成</span>' : ''}
            ${isGenerating ? '<span class="mq-follow-ai-badge mq-follow-ai-badge--busy">生成中</span>' : ''}
          </div>
          <p>${esc(l.content)}</p>
          <div class="mq-timeline-actions">
            ${actionBtn}
          </div>
          ${expanded ? renderFollowLogAiInline(aiRow, logId, opts) : `<div class="mq-follow-log-ai hidden" id="follow-ai-${esc(logId)}"></div>`}
        </div>
      </div>`;
  }

  function renderFollowTimeline(logs, memberId, aiSuggestions, opts = {}) {
    if (!logs?.length) return '<p class="hint">暂无跟进记录，添加第一条吧</p>';
    const aiIndex = buildFollowAiIndex(aiSuggestions);
    const grouped = groupFollowLogs(logs);
    const typeOrder = ['电话', '微信', '面谈', '活动', '匹配', '备注', '系统'];
    const types = [...grouped.keys()].sort((a, b) => {
      const ai = typeOrder.indexOf(a);
      const bi = typeOrder.indexOf(b);
      if (ai === -1 && bi === -1) return a.localeCompare(b, 'zh-CN');
      if (ai === -1) return 1;
      if (bi === -1) return -1;
      return ai - bi;
    });
    return types.map((type) => {
      const dayMap = grouped.get(type);
      const typeCount = [...dayMap.values()].reduce((sum, arr) => sum + arr.length, 0);
      const dayBlocks = [...dayMap.entries()].map(([day, dayLogs]) => {
        const dayKey = `${type}::${day}`;
        const dayOpen = opts.openDayKeys?.has(dayKey) ? ' open' : '';
        return `
        <details class="mq-follow-day-group" data-follow-day-key="${esc(dayKey)}"${dayOpen}>
          <summary><span class="mq-follow-fold-label">${esc(day)}</span><span class="mq-follow-fold-count">${dayLogs.length} 条</span></summary>
          <div class="mq-follow-day-body">
            ${dayLogs.map((l) => renderFollowLogItem(l, memberId, aiIndex, opts)).join('')}
          </div>
        </details>`;
      }).join('');
      const typeOpen = opts.openTypeKeys?.has(type) ? ' open' : '';
      return `<details class="mq-follow-type-group" data-follow-type="${esc(type)}"${typeOpen}>
        <summary><span class="mq-follow-fold-label">${esc(type)}</span><span class="mq-follow-fold-count">${typeCount} 条</span></summary>
        <div class="mq-follow-type-body">${dayBlocks}</div>
      </details>`;
    }).join('');
  }

  function renderDrawerContent(m, tab) {
    const logs = m.meta?.followLogs || [];

    if (tab === 'profile') {
      return renderProfileTab(m);
    }
    if (tab === 'match') {
      return renderMatchTab(m);
    }
    if (tab === 'assessment') {
      const a = m.assessment;
      const assessed = isMemberAssessed(m);
      if (!assessed) {
        const href = `member-assessment.html?memberId=${encodeURIComponent(m.memberId)}`;
        return `<div class="mq-drawer-panel mq-drawer-panel--empty">
          <p><span class="mq-status-pill">未测评</span></p>
          <p class="hint">尚未完成煤球三观测评，可复制链接发给会员填写。</p>
          <div class="mq-drawer-copy">
            <button type="button" class="btn-primary copy-assess-link-btn" data-member-id="${esc(m.memberId)}">复制测评链接</button>
            <a class="btn-secondary" href="${href}" target="_blank" rel="noopener">打开测评页</a>
          </div>
        </div>`;
      }
      const retakeHref = `member-assessment.html?memberId=${encodeURIComponent(m.memberId)}&retake=1`;
      const customerHtml = window.AssessmentView
        ? AssessmentView.renderCustomerAssessmentHtml(a, {
          esc,
          showCompletedMeta: true,
          retakeHref,
        })
        : '<p class="hint">测评展示模块未加载</p>';
      return `
        <div class="mq-drawer-panel mq-drawer-panel--assess">
          <p class="mq-drawer-panel-label">与会员端一致 · 煤球社交报告</p>
          <div class="mq-drawer-assess-customer">${customerHtml}</div>
          <section class="mq-admin-insights-wrap" aria-label="主理人参考">
            <h4 class="mq-admin-insights-title">主理人参考 · 匹配洞察</h4>
            <div id="drawerAdminInsights" class="mq-admin-insights-body" data-member-id="${esc(m.memberId)}">
              <div class="mq-match-skeleton" aria-busy="true">
                <div class="mq-match-skeleton-bar w80"></div>
                <div class="mq-match-skeleton-bar w60"></div>
              </div>
            </div>
          </section>
        </div>`;
    }
    if (tab === 'coal') {
      return `<div class="mq-drawer-panel mq-drawer-coal" id="drawerCoalProfile" data-member-id="${esc(m.memberId)}">
        <div class="mq-match-skeleton" aria-busy="true">
          <div class="mq-match-skeleton-bar w80"></div>
          <div class="mq-match-skeleton-bar w60"></div>
          <div class="mq-match-skeleton-card"></div>
        </div>
      </div>`;
    }
    if (tab === 'feedback') {
      return `<div class="mq-drawer-panel mq-drawer-feedback" id="drawerMemberFeedback" data-member-id="${esc(m.memberId)}">
        <p class="mq-drawer-panel-label">小程序「提个建议」提交的反馈，已与该会员绑定</p>
        <div class="mq-match-skeleton" aria-busy="true">
          <div class="mq-match-skeleton-bar w80"></div>
          <div class="mq-match-skeleton-bar w60"></div>
        </div>
      </div>`;
    }
    if (tab === 'suggestions') {
      return `<div class="mq-drawer-suggest-preview" id="drawerSuggestPreview">
        <div class="mq-match-skeleton" aria-busy="true">
          <div class="mq-match-skeleton-bar w80"></div>
          <div class="mq-match-skeleton-bar w60"></div>
          <div class="mq-match-skeleton-card"></div>
        </div>
      </div>`;
    }
    if (tab === 'photos') {
      return `
        <p class="hint">最多 6 张 · JPG / PNG / WebP · 超过 5MB 自动压缩 · 颜值分可手调（仅保存，不触发 AI）</p>
        <div class="mq-drawer-photo-toolbar">
          <div class="mq-drawer-photo-upload">
            <label class="btn-secondary">
              📷 拍照
              <input type="file" id="drawerPhotoCamera" accept="image/*" capture="environment" hidden multiple>
            </label>
            <label class="btn-secondary">
              🖼 相册
              <input type="file" id="drawerPhotoAlbum" accept="image/jpeg,image/png,image/webp,image/*" hidden multiple>
            </label>
          </div>
          <button type="button" class="btn-secondary" id="drawerPhotoAutoScore">全部 AI 分析</button>
        </div>
        <div id="drawerPhotoGrid"><p class="hint">加载中…</p></div>
        <p class="hint" id="drawerPhotoMsg"></p>`;
    }
    if (tab === 'materials') {
      return `
        <p class="hint">上传认证材料供主理人审核 · JPG / PNG / WebP / PDF · 单文件 ≤ 8MB</p>
        <div class="mq-materials-panel">
          <section class="mq-material-section" data-kind="id_card">
            <h4 class="mq-material-title">1. 身份证</h4>
            <p class="hint">上传身份证正反面照片或扫描件，用于实名认证</p>
            <div class="mq-material-body" id="materialBody_id_card"><p class="hint">加载中…</p></div>
          </section>
          <section class="mq-material-section" data-kind="education">
            <h4 class="mq-material-title">2. 学历证件</h4>
            <p class="hint">上传学历证书、学位证书或学信网截图</p>
            <div class="mq-material-body" id="materialBody_education"><p class="hint">加载中…</p></div>
          </section>
          <section class="mq-material-section" data-kind="social_security">
            <h4 class="mq-material-title">3. 社保截图</h4>
            <p class="hint">上传社保缴纳记录截图作为工作证明</p>
            <div class="mq-material-body" id="materialBody_social_security"><p class="hint">加载中…</p></div>
          </section>
        </div>
        <p class="hint" id="drawerMaterialsMsg"></p>`;
    }
    if (tab === 'dates') {
      return `<div id="drawerDatesList"><p class="hint">加载派对记录…</p></div>`;
    }
    if (tab === 'follow') {
      return `
      <div class="mq-follow-layout">
        <div class="mq-follow-compose">
          <div class="mq-follow-form">
            <div class="mq-follow-select-row">
              <div class="mq-follow-field">
                <label for="drawerFollowStatus">跟进状态</label>
                <select id="drawerFollowStatus">
                  ${['新登记','已联系','匹配中','派对中','已成功','暂停','黑名单'].map(s =>
                    `<option value="${s}"${(m.meta?.followStatus || '新登记') === s ? ' selected' : ''}>${s}</option>`).join('')}
                </select>
              </div>
              <div class="mq-follow-field">
                <label for="drawerLogType">沟通方式</label>
                <select id="drawerLogType"><option>电话</option><option>微信</option><option>面谈</option><option>活动</option><option>匹配</option><option>备注</option></select>
              </div>
            </div>
            <div class="mq-follow-field">
              <label for="drawerLogContent">本次沟通内容</label>
              <textarea id="drawerLogContent" rows="4" placeholder="记录本次沟通内容…"></textarea>
            </div>
            <details class="mq-follow-notes-fold">
              <summary>长期备注</summary>
              <textarea id="drawerAdminNotes" rows="2" placeholder="主理人长期备注">${esc(m.meta?.adminNotes || '')}</textarea>
            </details>
            <button type="button" class="btn-primary" id="drawerSaveFollow" style="width:100%;min-height:44px">保存跟进</button>
          </div>
        </div>
        <div class="mq-follow-history">
          <h4 class="mq-timeline-title">跟进时间轴</h4>
          <div class="mq-timeline mq-timeline--grouped">${renderFollowTimeline(logs, m.memberId, m.meta?.followAiSuggestions, {
            expandedLogIds: followAiExpandedLogs,
            generatingLogIds: followAiGeneratingLogs,
            openTypeKeys: followTimelineOpenTypes,
            openDayKeys: followTimelineOpenDays,
          })}</div>
        </div>
      </div>`;
    }
    return `<p class="hint">未知标签页</p>`;
  }

  const dateStatusLabels = {
    planned: '待进行',
    completed: '已完成',
    cancelled: '已取消',
    noshow: '未到场',
  };

  let drawerPhotoUrls = [];
  let lightboxIndex = 0;
  let lightboxZoom = 1;
  let lightboxOpen = false;
  let lightboxTouchStartX = 0;
  let lightboxTouchStartY = 0;
  let lightboxPinchStartDist = 0;
  let lightboxPinchStartZoom = 1;
  let lightboxInitialized = false;
  const LIGHTBOX_ZOOM_MIN = 0.5;
  const LIGHTBOX_ZOOM_MAX = 4;
  const LIGHTBOX_ZOOM_STEP = 0.25;

  function isPhotoLightboxOpen() {
    return lightboxOpen && !$('photoLightbox')?.classList.contains('hidden');
  }

  function clampLightboxZoom(z) {
    return Math.min(LIGHTBOX_ZOOM_MAX, Math.max(LIGHTBOX_ZOOM_MIN, z));
  }

  function applyLightboxZoom() {
    const img = $('photoLightboxImg');
    if (img) img.style.transform = `scale(${lightboxZoom})`;
  }

  function updatePhotoLightboxView() {
    const urls = drawerPhotoUrls;
    const img = $('photoLightboxImg');
    const counter = $('photoLightboxCounter');
    const prev = $('photoLightboxPrev');
    const next = $('photoLightboxNext');
    if (!urls.length || !img) return;
    lightboxIndex = Math.max(0, Math.min(lightboxIndex, urls.length - 1));
    lightboxZoom = 1;
    img.src = urls[lightboxIndex];
    applyLightboxZoom();
    if (counter) counter.textContent = `${lightboxIndex + 1} / ${urls.length}`;
    const single = urls.length <= 1;
    if (prev) {
      prev.disabled = single || lightboxIndex <= 0;
      prev.classList.toggle('hidden', single);
    }
    if (next) {
      next.disabled = single || lightboxIndex >= urls.length - 1;
      next.classList.toggle('hidden', single);
    }
  }

  function syncEmbedOverlayMetrics() {
    if (!window.AdminEmbed?.isEmbed?.()) return;
    requestAnimationFrame(() => {
      try {
        window.parent.AdminShell?.syncDrawerMetrics?.();
      } catch (_) {}
    });
  }

  function openPhotoLightbox(urls, startIndex) {
    drawerPhotoUrls = (urls || []).filter(Boolean);
    if (!drawerPhotoUrls.length) return;
    lightboxIndex = Math.max(0, Math.min(startIndex || 0, drawerPhotoUrls.length - 1));
    lightboxOpen = true;
    $('photoLightboxBackdrop')?.classList.remove('hidden');
    $('photoLightbox')?.classList.remove('hidden');
    if (!isMemberPanelOpen()) {
      window.MqOverlayLock?.acquire();
    }
    syncEmbedOverlayMetrics();
    updatePhotoLightboxView();
  }

  function closePhotoLightbox() {
    lightboxOpen = false;
    $('photoLightboxBackdrop')?.classList.add('hidden');
    $('photoLightbox')?.classList.add('hidden');
    const img = $('photoLightboxImg');
    if (img) {
      img.removeAttribute('src');
      img.style.transform = '';
    }
    if (!isMemberPanelOpen()) {
      window.MqOverlayLock?.release();
    }
  }

  function stepPhotoLightbox(delta) {
    if (drawerPhotoUrls.length <= 1) return;
    lightboxIndex = Math.max(0, Math.min(lightboxIndex + delta, drawerPhotoUrls.length - 1));
    updatePhotoLightboxView();
  }

  function adjustPhotoLightboxZoom(delta) {
    lightboxZoom = clampLightboxZoom(lightboxZoom + delta);
    applyLightboxZoom();
  }

  function touchDistance(touches) {
    if (touches.length < 2) return 0;
    const dx = touches[0].clientX - touches[1].clientX;
    const dy = touches[0].clientY - touches[1].clientY;
    return Math.hypot(dx, dy);
  }

  function onPhotoLightboxKeydown(e) {
    if (!isPhotoLightboxOpen()) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closePhotoLightbox();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      stepPhotoLightbox(-1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      stepPhotoLightbox(1);
    } else if (e.key === '+' || e.key === '=') {
      e.preventDefault();
      adjustPhotoLightboxZoom(LIGHTBOX_ZOOM_STEP);
    } else if (e.key === '-' || e.key === '_') {
      e.preventDefault();
      adjustPhotoLightboxZoom(-LIGHTBOX_ZOOM_STEP);
    }
  }

  function bindDrawerPhotoPreview(root) {
    (root || document).querySelectorAll('.drawer-photo-preview').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        const idx = parseInt(btn.dataset.photoIndex, 10) || 0;
        openPhotoLightbox(drawerPhotoUrls, idx);
      });
    });
  }

  function initPhotoLightbox() {
    if (lightboxInitialized) return;
    lightboxInitialized = true;
    $('photoLightboxClose')?.addEventListener('click', closePhotoLightbox);
    $('photoLightboxBackdrop')?.addEventListener('click', closePhotoLightbox);
    $('photoLightboxPrev')?.addEventListener('click', (e) => {
      e.stopPropagation();
      stepPhotoLightbox(-1);
    });
    $('photoLightboxNext')?.addEventListener('click', (e) => {
      e.stopPropagation();
      stepPhotoLightbox(1);
    });
    $('photoLightboxZoomIn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      adjustPhotoLightboxZoom(LIGHTBOX_ZOOM_STEP);
    });
    $('photoLightboxZoomOut')?.addEventListener('click', (e) => {
      e.stopPropagation();
      adjustPhotoLightboxZoom(-LIGHTBOX_ZOOM_STEP);
    });

    const stage = $('photoLightboxStage');
    stage?.addEventListener('click', (e) => {
      if (e.target === stage) closePhotoLightbox();
    });
    stage?.addEventListener('wheel', (e) => {
      if (!isPhotoLightboxOpen()) return;
      e.preventDefault();
      adjustPhotoLightboxZoom(e.deltaY < 0 ? LIGHTBOX_ZOOM_STEP : -LIGHTBOX_ZOOM_STEP);
    }, { passive: false });

    stage?.addEventListener('touchstart', (e) => {
      if (!isPhotoLightboxOpen()) return;
      if (e.touches.length === 2) {
        lightboxPinchStartDist = touchDistance(e.touches);
        lightboxPinchStartZoom = lightboxZoom;
      } else if (e.touches.length === 1) {
        lightboxTouchStartX = e.touches[0].clientX;
        lightboxTouchStartY = e.touches[0].clientY;
      }
    }, { passive: true });

    stage?.addEventListener('touchmove', (e) => {
      if (!isPhotoLightboxOpen() || e.touches.length !== 2 || !lightboxPinchStartDist) return;
      const dist = touchDistance(e.touches);
      if (!dist) return;
      lightboxZoom = clampLightboxZoom(lightboxPinchStartZoom * (dist / lightboxPinchStartDist));
      applyLightboxZoom();
    }, { passive: true });

    stage?.addEventListener('touchend', (e) => {
      if (!isPhotoLightboxOpen()) return;
      if (e.touches.length >= 2) return;
      if (lightboxPinchStartDist && e.changedTouches.length) {
        lightboxPinchStartDist = 0;
        return;
      }
      if (e.changedTouches.length !== 1) return;
      const dx = e.changedTouches[0].clientX - lightboxTouchStartX;
      const dy = e.changedTouches[0].clientY - lightboxTouchStartY;
      if (Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        stepPhotoLightbox(dx > 0 ? -1 : 1);
      }
    }, { passive: true });

    document.addEventListener('keydown', onPhotoLightboxKeydown, true);
  }

  function renderPhotoGrid(photos) {
    if (!photos.length) return '<p class="hint">暂无照片，可上传生活照供红娘参考</p>';
    drawerPhotoUrls = photos.map((p) => normalizePhotoUrl(p.url)).filter(Boolean);
    return `<div class="mq-drawer-photo-grid mq-drawer-photo-grid--compact">${photos.map((p, idx) => {
      const score = parseInt(p.appearanceScore, 10) || 0;
      const isManual = String(p.appearanceScoreSource || '').toLowerCase() === 'manual';
      const beautyScore = Number(p.beautyScore);
      const beautyText = Number.isFinite(beautyScore) && beautyScore > 0
        ? (Number.isInteger(beautyScore) ? `${beautyScore}.0` : String(beautyScore))
        : '';
      const conf = Number(p.beautyConfidence);
      const confText = conf > 0 ? `可信度 ${conf}%` : '';
      const warnText = p.confidenceWarning || p.beautyWarning || '';
      const dimHtml = renderBeautyDimensions(p.beautyDetails, true);
      const dimBlock = dimHtml
        ? `<details class="mq-photo-beauty-details">
            <summary class="mq-photo-beauty-toggle">颜值维度</summary>
            ${dimHtml}
          </details>`
        : '';
      return `
      <article class="mq-drawer-photo-card">
        <button type="button" class="mq-drawer-photo-link drawer-photo-preview" data-photo-index="${idx}" aria-label="预览照片 ${idx + 1}">
          <img data-src="${escAttrUrl(normalizePhotoUrl(p.thumbUrl || p.listThumbUrl || p.url || ''))}" src="" alt="" class="mq-img-lazy" loading="lazy" decoding="async" fetchpriority="low">
        </button>
        <div class="mq-drawer-photo-meta">
          ${beautyText ? `<div class="mq-photo-beauty-head"><span>单图颜值</span><strong>${esc(beautyText)}</strong>${confText ? `<small>${esc(confText)}</small>` : ''}</div>` : ''}
          ${warnText ? `<p class="hint mq-photo-beauty-warn">${esc(warnText)}</p>` : ''}
          ${dimBlock}
          <div class="mq-photo-action-row mq-photo-action-row--simple">
            <input type="number" class="mq-input mq-photo-score-input" min="0" max="100" step="1" value="${score > 0 ? score : ''}" placeholder="手调分" data-photo-id="${esc(p.photoId)}" data-last-saved="${score > 0 ? score : ''}" aria-label="颜值分数（手动）">
            <button type="button" class="mq-row-btn drawer-photo-save-score" data-photo-id="${esc(p.photoId)}">保存</button>
            <button type="button" class="mq-row-btn drawer-photo-score" data-photo-id="${esc(p.photoId)}">AI分析</button>
            <button type="button" class="mq-row-btn mq-row-btn-danger mq-photo-delete-btn drawer-photo-del" data-photo-id="${esc(p.photoId)}">删除</button>
          </div>
          ${isManual && score > 0 ? '<span class="mq-tag-mini mq-photo-manual-tag">手调分</span>' : ''}
        </div>
      </article>`;
    }).join('')}</div>`;
  }

  async function refreshMemberListRow(memberId) {
    const updated = await fetchAdminMember(memberId) || await ensureMember(memberId);
    if (!updated) return;
    memberCache.set(memberId, updated);
    const idx = pageMembers.findIndex((x) => x.memberId === memberId);
    if (idx >= 0) pageMembers[idx] = updated;
    render();
    if (currentId === memberId) {
      $('drawerBody').innerHTML = renderDrawerContent(updated, currentDtab || 'photos');
      bindDrawerEvents(updated);
    }
  }

  async function refreshDrawerPhotos(memberId) {
    const grid = $('drawerPhotoGrid');
    const msg = $('drawerPhotoMsg');
    if (!grid) return;
    try {
      const photos = await MemberAPI.listPhotos(memberId);
      grid.innerHTML = renderPhotoGrid(photos);
      bindDrawerPhotoPreview(grid);
      bindPhotoGridHandlers(memberId, grid, msg);
      observeLazyImages(grid);
      if (currentId === memberId && currentDtab === 'photos') {
        markDrawerTabLoaded(memberId, 'photos');
        saveDrawerTabHtml(memberId, 'photos');
      }
    } catch (e) {
      grid.innerHTML = `<p class="error">${esc(e.message)}</p>`;
    }
  }

  function bindPhotoGridHandlers(memberId, grid, msg) {
    if (!grid) return;
    const saveScore = async (input, btn) => {
      const photoId = input.dataset.photoId;
      const raw = parseInt(input.value, 10);
      if (!Number.isFinite(raw) || raw < 0 || raw > 100) {
        if (msg) msg.textContent = '颜值分数请填写 0～100';
        return;
      }
      const lastSaved = parseInt(input.dataset.lastSaved, 10);
      if (Number.isFinite(lastSaved) && lastSaved === raw) return;
      if (input.dataset.saving === '1') return;
      input.dataset.saving = '1';
      if (btn) btn.disabled = true;
      if (msg) msg.textContent = '保存手调分数…';
      try {
        await MemberAPI.updatePhotoMeta(memberId, photoId, { appearanceScore: raw }, callbacks.getPin());
        input.dataset.lastSaved = String(raw);
        clearDrawerTabCache(memberId, 'photos');
        await refreshDrawerPhotos(memberId);
        await refreshMemberListRow(memberId);
        if (msg) msg.textContent = `已保存手调分：${raw}（未触发 AI）`;
      } catch (e) {
        if (msg) msg.textContent = e.message;
      } finally {
        input.dataset.saving = '0';
        if (btn) btn.disabled = false;
      }
    };
    grid.querySelectorAll('.mq-photo-score-input').forEach((input) => {
      const saveBtn = input.parentElement?.querySelector('.drawer-photo-save-score');
      if (saveBtn) {
        saveBtn.addEventListener('click', () => saveScore(input, saveBtn));
      }
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          saveScore(input, saveBtn);
        }
      });
    });
    grid.querySelectorAll('.drawer-photo-del').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!confirm('删除这张照片？')) return;
        btn.disabled = true;
        if (msg) msg.textContent = '删除中…';
        try {
          await MemberAPI.deletePhoto(memberId, btn.dataset.photoId, callbacks.getPin());
          clearDrawerTabCache(memberId, 'photos');
          await refreshDrawerPhotos(memberId);
          await refreshMemberListRow(memberId);
          if (msg) msg.textContent = '已删除';
        } catch (e) {
          if (msg) msg.textContent = e.message;
        } finally {
          btn.disabled = false;
        }
      });
    });
    grid.querySelectorAll('.drawer-photo-score').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const photoId = btn.dataset.photoId;
        if (!photoId || btn.disabled) return;
        btn.disabled = true;
        if (msg) msg.textContent = 'AI 分析中…';
        try {
          const result = await MemberAPI.scorePhoto(memberId, photoId, callbacks.getPin());
          clearDrawerTabCache(memberId, 'photos');
          await refreshDrawerPhotos(memberId);
          await refreshMemberListRow(memberId);
          const bs = result?.beautyScore ?? result?.score;
          if (msg) msg.textContent = bs ? `AI 综合颜值：${bs} 分` : 'AI 分析完成';
        } catch (e) {
          if (msg) msg.textContent = e.message;
        } finally {
          btn.disabled = false;
        }
      });
    });
  }

  async function autoScoreDrawerPhotos(memberId) {
    const msg = $('drawerPhotoMsg');
    if (msg) msg.textContent = '正在批量 AI 分析…';
    try {
      const result = await MemberAPI.autoScorePhotos(memberId, callbacks.getPin());
      clearDrawerTabCache(memberId, 'photos');
      await refreshDrawerPhotos(memberId);
      await refreshMemberListRow(memberId);
      const count = result?.count ?? result?.results?.length ?? 0;
      if (msg) msg.textContent = count > 0 ? `已完成 ${count} 张照片 AI 分析` : '暂无待分析照片';
    } catch (e) {
      if (msg) msg.textContent = e.message;
    }
  }

  async function uploadDrawerPhotos(memberId, fileList) {
    const msg = $('drawerPhotoMsg');
    const files = Array.from(fileList || []).filter((f) => f && f.size > 0);
    if (!files.length) return;
    if (msg) msg.textContent = '正在处理并上传照片…';
    try {
      await MemberAPI.uploadPhotos(memberId, files, callbacks.getPin());
      await refreshDrawerPhotos(memberId);
      await refreshMemberListRow(memberId);
      if (msg) msg.textContent = '上传成功 ✓';
    } catch (e) {
      if (msg) msg.textContent = e.message;
    }
  }

  async function bindDatesTab(memberId) {
    if (!beginDrawerTabLoad(memberId, 'dates')) return;
    try {
      const data = await ManageAPI.listMemberDates(memberId, 20);
      if (!isDrawerTabActive(memberId, 'dates')) return;
      const el = $('drawerDatesList');
      if (!el) return;
      const dates = data.dates || [];
      if (!dates.length) {
        el.innerHTML = '<p class="hint">暂无派对记录</p>';
      } else {
        el.innerHTML = dates.map((d) => {
          const partner = d.memberA?.memberId === memberId ? d.memberB : d.memberA;
          const partnerName = partner?.name || '—';
          return `<div class="mq-timeline-item" style="margin-bottom:10px">
          <div class="mq-timeline-body">
            <strong>${esc(partnerName)}</strong> · ${dateStatusLabels[d.status] || esc(d.status)}<br>
            <span class="hint">${new Date(d.scheduledAt).toLocaleString('zh-CN')} · ${esc(d.location || '待定')}</span>
            <div style="margin-top:6px">
              <button type="button" class="mq-row-btn open-member-date" data-date-id="${esc(d.dateId)}">详情</button>
            </div>
          </div>
        </div>`;
        }).join('');
        el.querySelectorAll('.open-member-date').forEach((btn) => {
          btn.addEventListener('click', () => {
            closeDrawer();
            callbacks.openDate?.(btn.dataset.dateId);
          });
        });
      }
      markDrawerTabLoaded(memberId, 'dates');
      saveDrawerTabHtmlIfActive(memberId, 'dates');
    } catch (e) {
      if (isDrawerTabActive(memberId, 'dates')) {
        const el = $('drawerDatesList');
        if (el) el.innerHTML = `<p class="error">${esc(e.message)}</p>`;
        markDrawerTabLoaded(memberId, 'dates');
        saveDrawerTabHtmlIfActive(memberId, 'dates');
      }
    } finally {
      endDrawerTabLoad(memberId, 'dates');
    }
  }

  function bindPhotoUploadInputs(memberId) {
    const onPick = (e) => {
      const input = e.target;
      clearDrawerTabCache(memberId, 'photos');
      uploadDrawerPhotos(memberId, input.files);
      input.value = '';
    };
    const cam = $('drawerPhotoCamera');
    const album = $('drawerPhotoAlbum');
    if (cam) cam.onchange = onPick;
    if (album) album.onchange = onPick;
  }

  function bindPhotoTab(memberId, skipFetch = false) {
    bindPhotoUploadInputs(memberId);
    const autoBtn = $('drawerPhotoAutoScore');
    if (autoBtn && !autoBtn.dataset.bound) {
      autoBtn.dataset.bound = '1';
      autoBtn.addEventListener('click', () => autoScoreDrawerPhotos(memberId));
    }
    if (skipFetch) {
      const grid = $('drawerPhotoGrid');
      if (grid) bindPhotoGridHandlers(memberId, grid, $('drawerPhotoMsg'));
      return;
    }
    refreshDrawerPhotos(memberId);
  }

  const MATERIAL_LABELS = {
    id_card: '实名认证',
    education: '学历认证',
    social_security: '社保认证',
  };

  function renderMaterialSectionBody(kind, item) {
    const label = MATERIAL_LABELS[kind] || kind;
    const inputId = `materialUpload_${kind}`;
    if (!item) {
      return `
        <div class="mq-material-empty">
          <label class="btn-secondary mq-material-upload-btn">
            上传文件
            <input type="file" id="${inputId}" data-kind="${esc(kind)}" accept="image/jpeg,image/png,image/webp,application/pdf,image/*" hidden>
          </label>
          <span class="hint">尚未上传 · ${esc(label)}</span>
        </div>`;
    }
    const isPdf = (item.mimeType || '').includes('pdf');
    const preview = isPdf
      ? `<a class="btn-secondary mq-material-preview-link" href="#" data-kind="${esc(kind)}" data-mime="pdf">查看 PDF</a>`
      : `<button type="button" class="mq-material-preview-btn" data-kind="${esc(kind)}" data-mime="image"><img class="mq-material-thumb" alt="${esc(label)}" hidden></button>`;
    const uploadedAt = item.uploadedAt
      ? new Date(item.uploadedAt).toLocaleString('zh-CN')
      : '';
    return `
      <div class="mq-material-uploaded">
        <div class="mq-material-preview-wrap">${preview}</div>
        <div class="mq-material-meta">
          <span class="mq-material-tag ok">✅ ${esc(label)}</span>
          ${uploadedAt ? `<small class="hint">上传于 ${esc(uploadedAt)}</small>` : ''}
          <div class="mq-material-actions">
            <label class="btn-secondary mq-btn-sm mq-material-upload-btn">
              重新上传
              <input type="file" id="${inputId}" data-kind="${esc(kind)}" accept="image/jpeg,image/png,image/webp,application/pdf,image/*" hidden>
            </label>
            <button type="button" class="mq-row-btn mq-row-btn-danger mq-material-del-btn" data-kind="${esc(kind)}">删除</button>
          </div>
        </div>
      </div>`;
  }

  async function loadMaterialPreviewUrl(memberId, kind) {
    if (!isAdminAuthed()) throw new Error('请先登录');
    const base = MemberAPI.getBase?.() || '';
    const res = await fetch(`${base}/api/members/${encodeURIComponent(memberId)}/materials/${encodeURIComponent(kind)}/file`, {
      headers: adminAuthHeaders(),
    });
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      throw new Error(json.error || '加载文件失败');
    }
    return URL.createObjectURL(await res.blob());
  }

  function bindMaterialSectionHandlers(memberId, root, msg) {
    if (!root) return;
    root.querySelectorAll('input[type="file"][data-kind]').forEach((input) => {
      input.addEventListener('change', async () => {
        const kind = input.dataset.kind;
        const file = input.files?.[0];
        input.value = '';
        if (!file) return;
        if (msg) msg.textContent = '上传中…';
        try {
          await MemberAPI.uploadMaterial(memberId, kind, file, callbacks.getPin());
          if (msg) msg.textContent = '上传成功';
          clearDrawerTabCache(memberId, 'materials');
          await refreshDrawerMaterials(memberId);
          await render();
        } catch (e) {
          if (msg) msg.textContent = e.message || '上传失败';
        }
      });
    });
    root.querySelectorAll('.mq-material-del-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const kind = btn.dataset.kind;
        if (!confirm(`确定删除${MATERIAL_LABELS[kind] || '该材料'}？`)) return;
        btn.disabled = true;
        if (msg) msg.textContent = '删除中…';
        try {
          await MemberAPI.deleteMaterial(memberId, kind, callbacks.getPin());
          if (msg) msg.textContent = '已删除';
          clearDrawerTabCache(memberId, 'materials');
          await refreshDrawerMaterials(memberId);
          await render();
        } catch (e) {
          if (msg) msg.textContent = e.message || '删除失败';
          btn.disabled = false;
        }
      });
    });
    root.querySelectorAll('.mq-material-preview-btn, .mq-material-preview-link').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.preventDefault();
        const kind = btn.dataset.kind;
        const isPdf = btn.dataset.mime === 'pdf';
        if (msg) msg.textContent = '加载预览…';
        try {
          const url = await loadMaterialPreviewUrl(memberId, kind);
          if (isPdf) {
            window.open(url, '_blank', 'noopener');
          } else {
            const img = btn.querySelector('img') || btn;
            if (img.tagName === 'IMG') {
              img.src = url;
              img.hidden = false;
            } else {
              window.open(url, '_blank', 'noopener');
            }
          }
          if (msg) msg.textContent = '';
        } catch (err) {
          if (msg) msg.textContent = err.message || '预览失败';
        }
      });
    });
    root.querySelectorAll('.mq-material-preview-btn img[src^="blob:"]').forEach((img) => {
      const btn = img.closest('.mq-material-preview-btn');
      if (!btn || btn.dataset.previewBound) return;
      btn.dataset.previewBound = '1';
      loadMaterialPreviewUrl(memberId, btn.dataset.kind).then((url) => {
        img.src = url;
        img.hidden = false;
      }).catch(() => {});
    });
  }

  async function refreshDrawerMaterials(memberId) {
    const msg = $('drawerMaterialsMsg');
    const pin = callbacks.getPin?.();
    try {
      const data = await MemberAPI.listMaterials(memberId, pin);
      const items = new Map((data.items || []).map((it) => [it.kind, it]));
      ['id_card', 'education', 'social_security'].forEach((kind) => {
        const body = $(`materialBody_${kind}`);
        if (!body) return;
        body.innerHTML = renderMaterialSectionBody(kind, items.get(kind));
        bindMaterialSectionHandlers(memberId, body, msg);
        body.querySelectorAll('.mq-material-preview-btn[data-mime="image"]').forEach(async (btn) => {
          const img = btn.querySelector('img');
          if (!img || img.src) return;
          try {
            img.src = await loadMaterialPreviewUrl(memberId, btn.dataset.kind);
            img.hidden = false;
          } catch (_) {}
        });
      });
      if (currentId === memberId && currentDtab === 'materials') {
        markDrawerTabLoaded(memberId, 'materials');
        saveDrawerTabHtml(memberId, 'materials');
      }
    } catch (e) {
      ['id_card', 'education', 'social_security'].forEach((kind) => {
        const body = $(`materialBody_${kind}`);
        if (body) body.innerHTML = `<p class="error">${esc(e.message)}</p>`;
      });
    }
  }

  function bindMaterialsTab(memberId, skipFetch = false) {
    if (skipFetch) {
      const panel = document.querySelector('.mq-materials-panel');
      if (panel) bindMaterialSectionHandlers(memberId, panel, $('drawerMaterialsMsg'));
      return;
    }
    refreshDrawerMaterials(memberId);
  }

  async function loadDrawerMemberFeedback(memberId) {
    if (!beginDrawerTabLoad(memberId, 'feedback')) return;
    try {
      const data = await ManageAPI.listAppSuggestions({ memberId, limit: 20 });
      if (!isDrawerTabActive(memberId, 'feedback')) return;
      const el = $('drawerMemberFeedback');
      if (!el) return;
      const items = data.items || [];
      const bodyHtml = !items.length
        ? '<p class="hint">暂无「提个建议」反馈</p>'
        : (() => {
          const groups = new Map();
          items.forEach((s) => {
            const d = MemberAPI.formatDate(s.createdAt).slice(0, 10);
            if (!groups.has(d)) groups.set(d, []);
            groups.get(d).push(s);
          });
          return Array.from(groups.entries()).map(([date, rows]) => `<section class="mq-coal-day-group">
            <details class="mq-coal-day" open>
              <summary class="mq-coal-day-title">${esc(date)} <span class="hint">（${rows.length} 条）</span></summary>
              <div class="mq-coal-day-items">${rows.map((s) => `<details class="mq-coal-timeline-entry mq-coal-timeline-entry--feedback">
                <summary><span class="mq-coal-timeline-time">${esc(MemberAPI.formatDate(s.createdAt).slice(11, 16))}</span> ${esc(s.status === 'new' ? '待阅' : '已阅')}</summary>
                <p class="mq-coal-timeline-body">${esc(s.content)}</p>
              </details>`).join('')}</div>
            </details>
          </section>`).join('');
        })();
      el.innerHTML = `<p class="mq-drawer-panel-label">小程序「提个建议」提交的反馈，已与该会员绑定</p>${bodyHtml}`;
      markDrawerTabLoaded(memberId, 'feedback');
      saveDrawerTabHtmlIfActive(memberId, 'feedback');
    } catch (e) {
      if (isDrawerTabActive(memberId, 'feedback')) {
        const el = $('drawerMemberFeedback');
        if (el) el.innerHTML = `<p class="error">${esc(e.message)}</p>`;
        markDrawerTabLoaded(memberId, 'feedback');
        saveDrawerTabHtmlIfActive(memberId, 'feedback');
      }
    } finally {
      endDrawerTabLoad(memberId, 'feedback');
    }
  }

  function renderCoalTagSection(label, tags, emptyHint) {
    if (!tags || !tags.length) {
      return `<div class="mq-coal-tag-group"><p class="mq-coal-tag-group-label">${esc(label)}</p><p class="hint">${esc(emptyHint || '暂无')}</p></div>`;
    }
    return `<div class="mq-coal-tag-group">
      <p class="mq-coal-tag-group-label">${esc(label)}</p>
      <div class="mq-coal-tags">${tags.map((t) => `<span class="mq-tag">${esc(t)}</span>`).join('')}</div>
    </div>`;
  }

  function renderExtractProgressBar(progress) {
    if (!progress) return '';
    const pct = Math.max(0, Math.min(100, Number(progress.percent) || 0));
    const gaps = (progress.gaps || []).slice(0, 2).join('；');
    return `<div class="mq-coal-extract-progress" role="status">
      <div class="mq-coal-extract-progress-head">
        <span class="mq-coal-extract-progress-label">标签提取就绪度</span>
        <span class="mq-coal-extract-progress-pct">${pct}%</span>
      </div>
      <div class="mq-coal-extract-progress-track"><div class="mq-coal-extract-progress-fill" style="width:${pct}%"></div></div>
      ${gaps ? `<p class="hint mq-coal-extract-progress-hint">${esc(gaps)}</p>` : ''}
      <p class="hint mq-coal-extract-rules">提取条件：用户≥8轮 · 总字数≥520 · 有效回复≥5 · 主题覆盖≥4/5 · 距上次提取≥24h</p>
    </div>`;
  }

  function renderInsightTagsOnly(item) {
    const blocks = [];
    if ((item.tags || []).length) {
      blocks.push(renderCoalTagSection('性格·生活', item.tags));
    }
    if ((item.partnerHints || []).length) {
      blocks.push(renderCoalTagSection('择偶偏好', item.partnerHints));
    }
    if ((item.socialPrefs || []).length) {
      blocks.push(renderCoalTagSection('社交节奏', item.socialPrefs));
    }
    if ((item.moodThemes || []).length) {
      blocks.push(renderCoalTagSection('近期主题', item.moodThemes));
    }
    if (!blocks.length) {
      blocks.push('<p class="hint">本次未提取到有效标签</p>');
    }
    return blocks.join('');
  }

  /** 相邻消息间隔超过此时长则插入居中时间标记（毫秒） */
  const COAL_CHAT_TIME_GAP_MS = 5 * 60 * 1000;

  function renderCoalChatTimeMark(timeLabel) {
    if (!timeLabel) return '';
    return `<div class="mq-coal-chat-time-mark" role="presentation"><span>${esc(timeLabel)}</span></div>`;
  }

  function shouldShowCoalChatTimeMark(item, prevItem) {
    if (!item?.timeLabel) return false;
    if (!prevItem?.createdAt || !item.createdAt) return true;
    const gap = Math.abs(new Date(item.createdAt) - new Date(prevItem.createdAt));
    return Number.isNaN(gap) || gap >= COAL_CHAT_TIME_GAP_MS;
  }

  function renderCoalTimelineEntry(item) {
    if (item.type === 'chat') {
      const side = item.role === 'user' ? 'user' : 'assistant';
      const who = side === 'user' ? '用户' : '煤球';
      return `<div class="mq-coal-msg mq-coal-msg--${side}" data-role="${side}">
        <div class="mq-coal-msg-meta"><span class="mq-coal-msg-who">${esc(who)}</span></div>
        <div class="mq-coal-msg-row">
          <div class="mq-coal-msg-bubble">${esc(item.content || '')}</div>
        </div>
      </div>`;
    }
    if (item.type === 'fortune') {
      return `<div class="mq-coal-msg mq-coal-msg--event mq-coal-msg--fortune">
        <div class="mq-coal-event-card">
          <p class="mq-coal-event-title">🔮 运势 · ${esc(item.title || '')}（${esc(String(item.luckRate || ''))}%）</p>
          <p class="hint">心情：${esc(item.mood || '—')}</p>
          <p class="mq-coal-event-body">${esc(item.description || '')}</p>
          ${item.suggestion ? `<p class="hint">💡 ${esc(item.suggestion)}</p>` : ''}
        </div>
      </div>`;
    }
    if (item.type === 'feedback') {
      return `<div class="mq-coal-msg mq-coal-msg--event mq-coal-msg--feedback">
        <div class="mq-coal-event-card">
          <p class="mq-coal-event-title">📝 提个建议 · ${esc(item.status === 'new' ? '待阅' : '已阅')}</p>
          <p class="mq-coal-event-body">${esc(item.content || '')}</p>
        </div>
      </div>`;
    }
    if (item.type === 'insight') {
      const tagCount = (item.tags || []).length + (item.partnerHints || []).length + (item.socialPrefs || []).length;
      return `<div class="mq-coal-msg mq-coal-msg--event mq-coal-msg--insight">
        <div class="mq-coal-event-card">
          <p class="mq-coal-event-title">🏷 匹配标签 · ${tagCount} 个</p>
          <div class="mq-coal-insight-tags">${renderInsightTagsOnly(item)}</div>
          ${item.rawExcerpt ? `<details class="mq-coal-excerpt-fold"><summary class="hint">查看对话摘录</summary><p class="hint mq-coal-excerpt">${esc(item.rawExcerpt)}</p></details>` : ''}
        </div>
      </div>`;
    }
    return '';
  }

  function renderCoalDayThread(items) {
    const chronological = [...(items || [])].sort(
      (a, b) => new Date(a.createdAt) - new Date(b.createdAt)
    );
    let html = '';
    chronological.forEach((item, i) => {
      const prev = chronological[i - 1];
      if (shouldShowCoalChatTimeMark(item, prev)) {
        html += renderCoalChatTimeMark(item.timeLabel);
      }
      html += renderCoalTimelineEntry(item);
    });
    return html;
  }

  function renderCoalTimelineGroups(groups) {
    if (!groups || !groups.length) {
      return '<p class="hint">暂无煤球互动记录</p>';
    }
    return groups.map((g) => `<section class="mq-coal-day-group">
      <details class="mq-coal-day" open>
        <summary class="mq-coal-day-title">${esc(g.date)} <span class="hint">（${g.items.length} 条）</span></summary>
        <div class="mq-coal-day-items mq-coal-chat-thread">${renderCoalDayThread(g.items)}</div>
      </details>
    </section>`).join('');
  }

  async function loadDrawerCoalProfile(memberId) {
    if (!beginDrawerTabLoad(memberId, 'coal')) return;
    try {
      const data = await ManageAPI.getMemberCoalProfile(memberId);
      if (!isDrawerTabActive(memberId, 'coal')) return;
      const el = $('drawerCoalProfile');
      if (!el) return;
      if (data.error) {
        el.innerHTML = `<p class="error">${esc(data.error)}</p>`;
      } else {

      const stats = data.stats || {};
      const statsLine = `聊天 ${stats.chatMessages || 0} · 运势 ${stats.fortunes || 0} · 反馈 ${stats.feedback || 0} · 标签提取 ${stats.insights || 0}`;

      el.innerHTML = `
        <section class="mq-coal-section">
          <h4 class="mq-admin-insights-title">匹配标签库</h4>
          <p class="hint">由充分对话后 AI 提取，供周五专场使用（非摘要文案）</p>
          ${renderExtractProgressBar(data.extractProgress)}
          ${renderCoalTagSection('性格·生活', data.coalChatTags, '需与煤球深入聊天后自动提取')}
          ${renderCoalTagSection('择偶偏好', data.coalPartnerHints, '聊理想型、底线、在意特质')}
          ${renderCoalTagSection('社交节奏', data.coalSocialPrefs, '聊独处/聚会、慢热/快热')}
          ${renderCoalTagSection('近期主题', data.coalMoodThemes, '聊近期生活状态')}
          ${data.coalChatInsightsAt ? `<p class="hint">最近提取：${esc(MemberAPI.formatDate(data.coalChatInsightsAt))}${data.coalChatExtractDepthScore != null ? ` · 深度 ${esc(String(data.coalChatExtractDepthScore))}` : ''}</p>` : ''}
        </section>
        <section class="mq-coal-section">
          <h4 class="mq-admin-insights-title">互动时间轴</h4>
          <p class="hint mq-coal-timeline-stats">${esc(statsLine)}</p>
          <div class="mq-coal-timeline">${renderCoalTimelineGroups(data.groups)}</div>
        </section>`;
      }
      markDrawerTabLoaded(memberId, 'coal');
      saveDrawerTabHtmlIfActive(memberId, 'coal');
    } catch (e) {
      if (isDrawerTabActive(memberId, 'coal')) {
        const el = $('drawerCoalProfile');
        if (el) el.innerHTML = `<p class="error">${esc(e.message)}</p>`;
        markDrawerTabLoaded(memberId, 'coal');
        saveDrawerTabHtmlIfActive(memberId, 'coal');
      }
    } finally {
      endDrawerTabLoad(memberId, 'coal');
    }
  }

  async function loadDrawerAdminInsights(memberId) {
    if (!beginDrawerTabLoad(memberId, 'assessment')) return;
    try {
      const data = await ManageAPI.getMemberInsights(memberId);
      if (!isDrawerTabActive(memberId, 'assessment')) return;
      const el = $('drawerAdminInsights');
      if (!el) return;
      if (data.error) {
        el.innerHTML = `<p class="error">${esc(data.error)}</p>`;
      } else {
      el.innerHTML = window.AssessmentView
        ? AssessmentView.renderAdminInsightsHtml(data.insights, esc)
        : `<pre class="hint">${esc(JSON.stringify(data.insights, null, 2))}</pre>`;
      }
      markDrawerTabLoaded(memberId, 'assessment');
      saveDrawerTabHtmlIfActive(memberId, 'assessment');
    } catch (e) {
      if (isDrawerTabActive(memberId, 'assessment')) {
        const el = $('drawerAdminInsights');
        if (el) el.innerHTML = `<p class="error">${esc(e.message)}</p>`;
        markDrawerTabLoaded(memberId, 'assessment');
        saveDrawerTabHtmlIfActive(memberId, 'assessment');
      }
    } finally {
      endDrawerTabLoad(memberId, 'assessment');
    }
  }

  function bindDrawerSuggestActions(el, memberId) {
    el.querySelectorAll('.drawer-open-full-match').forEach((btn) => {
      btn.addEventListener('click', () => {
        closeDrawer();
        callbacks.openMatch?.(memberId);
      });
    });
    el.querySelector('.mq-match-elig-edit')?.addEventListener('click', () => switchDrawerTab('profile'));
    el.querySelector('.mq-match-elig-retry')?.addEventListener('click', () => loadDrawerSuggestions(memberId));
    el.querySelector('.mq-match-elig-force')?.addEventListener('click', () => loadDrawerSuggestions(memberId, { force: true }));
  }

  function renderDrawerSuggestionsSuccess(el, memberId, data) {
    const suggestions = data.suggestions || [];
    if (!suggestions.length) {
      el.innerHTML = `<p class="hint">暂无合适匹配对象，可补充资料或放宽条件</p>
        <button type="button" class="btn-secondary drawer-open-full-match" style="margin-top:8px;width:100%">前往匹配页</button>`;
      bindDrawerSuggestActions(el, memberId);
      return;
    }
    const tName = data.target?.profile?.name || memberId;
    el.innerHTML = `<div class="mq-drawer-suggest-head">
        <p class="hint">为 <strong>${esc(tName)}</strong> 本地排名 Top ${suggestions.length}（规则引擎，不含 AI 决策报告）</p>
        <button type="button" class="link-btn drawer-open-full-match">查看全部 →</button>
      </div>
      ${suggestions.map((s, i) => {
        const p = s.member?.profile || {};
        const why = (s.matchSuggestion?.whyRecommended || [])[0] || (s.reasons || [])[0] || '';
        return `<div class="mq-drawer-suggest-item">
          <div class="mq-drawer-suggest-score">${s.score}<small>分</small></div>
          <div class="mq-drawer-suggest-body">
            <strong>#${i + 1} ${esc(p.name || s.member.memberId)}</strong>
            <span class="hint"> · ${esc(p.gender || '—')} · ${esc(p.city || '—')}</span>
            ${why ? `<p class="mq-drawer-suggest-why">${esc(why)}</p>` : ''}
          </div>
        </div>`;
      }).join('')}
      <button type="button" class="btn-primary drawer-open-full-match" style="width:100%;min-height:44px;margin-top:8px">查看完整匹配建议</button>`;
    bindDrawerSuggestActions(el, memberId);
  }

  function renderDrawerSuggestionsIneligible(el, memberId, payload, message) {
    const ui = window.MatchEligibilityUI;
    const canForce = payload.matchPolicy?.adminOverride !== false;
    if (ui) {
      el.innerHTML = ui.renderMatchIneligibleBlock({
        message: message || '补全以下资料项后可查看匹配建议',
        eligibility: payload.eligibility,
        matchPolicy: payload.matchPolicy,
        code: 'MATCH_PROFILE_INCOMPLETE',
        memberId,
        editProfileBtn: true,
        retryLabel: '刷新',
        showForce: canForce,
        esc,
      });
      bindDrawerSuggestActions(el, memberId);
      return;
    }
    const gaps = payload.eligibility?.gaps?.length
      ? `<ul class="mq-match-gap-list">${payload.eligibility.gaps.map((g) => `<li>${esc(g)}</li>`).join('')}</ul>`
      : '';
    el.innerHTML = `<p class="error">${esc(message || '资料未达匹配门槛')}</p>${gaps}
      <button type="button" class="btn-secondary mq-match-elig-edit" style="margin-top:8px;width:100%">编辑资料</button>`;
    bindDrawerSuggestActions(el, memberId);
  }

  async function loadDrawerSuggestions(memberId, opts = {}) {
    if (!beginDrawerTabLoad(memberId, 'suggestions')) return;
    try {
      const el = $('drawerSuggestPreview');
      if (!opts.force) {
        const elig = await ManageAPI.getMatchEligibility(memberId);
        if (!isDrawerTabActive(memberId, 'suggestions')) return;
        if (!el) return;
        if (!elig.ok) {
          renderDrawerSuggestionsIneligible(el, memberId, elig);
          markDrawerTabLoaded(memberId, 'suggestions');
          saveDrawerTabHtmlIfActive(memberId, 'suggestions');
          return;
        }
      }

      const data = await ManageAPI.suggestMatches(memberId, 5, { force: opts.force, skipAi: true });
      if (!isDrawerTabActive(memberId, 'suggestions')) return;
      if (!el) return;
      if (data.error) {
        renderDrawerSuggestionsIneligible(el, memberId, data, data.error);
      } else {
        renderDrawerSuggestionsSuccess(el, memberId, data);
      }
      markDrawerTabLoaded(memberId, 'suggestions');
      saveDrawerTabHtmlIfActive(memberId, 'suggestions');
    } catch (e) {
      if (isDrawerTabActive(memberId, 'suggestions')) {
        const el = $('drawerSuggestPreview');
        if (el) {
          const payload = window.MatchEligibilityUI?.fromError(e) || { message: e.message, eligibility: e.eligibility, matchPolicy: e.matchPolicy, code: e.code };
          if (e.code === 'MATCH_PROFILE_INCOMPLETE' || payload.eligibility?.gaps?.length) {
            renderDrawerSuggestionsIneligible(el, memberId, payload, e.message);
          } else {
            el.innerHTML = `<p class="error">${esc(e.message)}</p>
              <button type="button" class="btn-secondary mq-match-elig-retry" style="margin-top:8px;width:100%">重试</button>`;
            el.querySelector('.mq-match-elig-retry')?.addEventListener('click', () => loadDrawerSuggestions(memberId));
          }
        }
        markDrawerTabLoaded(memberId, 'suggestions');
        saveDrawerTabHtmlIfActive(memberId, 'suggestions');
      }
    } finally {
      endDrawerTabLoad(memberId, 'suggestions');
    }
  }

  function refreshDrawer(m, opts = {}) {
    if (!currentId || !m) return;
    populateDrawerHeader(m);
    if (opts.lite !== false && currentId === m.memberId) {
      return;
    }
    clearDrawerTabCache(m.memberId);
    $('drawerBody').innerHTML = renderDrawerContent(m, currentDtab);
    bindDrawerEvents(m);
  }

  async function ensureMember(id) {
    let m = getCachedMember(id);
    if (m && !needsAdminEnrich(m) && !isListLiteMember(m)) return m;
    const full = await fetchAdminMember(id);
    if (full) {
      cacheMembers([full]);
      return full;
    }
    if (m) return m;
    try {
      m = await MemberAPI.getMember(id);
      if (m) {
        cacheMembers([m]);
        return m;
      }
    } catch (_) {}
    return null;
  }

  function openDrawer(id, initialTab) {
    const tab = initialTab || 'profile';
    const prevId = currentId;
    const m = getCachedMember(id);
    if (!m) {
      currentId = id;
      currentDtab = tab;
      if (prevId !== id) {
      clearDrawerTabCache(id);
      followAiExpandedLogs.clear();
      followAiGeneratingLogs.clear();
    }
      populateDrawerHeader(null, true);
      $('drawerBody').innerHTML = renderDrawerLoadingPanel();
      showDrawerShell(tab);
      $('drawerClose')?.focus?.();
      ensureMember(id).then((found) => {
        if (currentId !== id) return;
        if (!found) {
          $('drawerBody').innerHTML = '<p class="error">无法加载会员资料</p>';
          return;
        }
        openDrawer(id, tab);
      });
      return;
    }
    if (isListLiteMember(m)) {
      currentId = id;
      currentDtab = tab;
      populateDrawerHeader(m, true);
      $('drawerBody').innerHTML = renderDrawerLoadingPanel();
      showDrawerShell(tab);
      ensureMember(id).then((found) => {
        if (currentId !== id) return;
        if (!found) {
          $('drawerBody').innerHTML = '<p class="error">无法加载会员资料</p>';
          return;
        }
        openDrawer(id, tab);
      });
      return;
    }
    if (prevId !== id) {
      clearDrawerTabCache(id);
      followAiExpandedLogs.clear();
      followAiGeneratingLogs.clear();
    }
    currentId = id;
    currentDtab = tab;
    populateDrawerHeader(m);
    $('drawerBody').innerHTML = renderDrawerContent(m, tab);
    bindDrawerEvents(m);
    showDrawerShell(tab);
    const drawerBody = $('drawerBody');
    if (drawerBody) drawerBody.scrollTop = 0;
    scrollActiveDrawerTabIntoView(tab);
    $('drawerClose')?.focus?.();
  }

  function closeDrawer() {
    followAiExpandedLogs.clear();
    followAiGeneratingLogs.clear();
    followTimelineOpenTypes.clear();
    followTimelineOpenDays.clear();
    forceCloseMemberPanel();
  }

  if (isMemberPanelEmbed()) {
    window.addEventListener('message', (e) => {
      if (e.data?.type === 'mq-close-member-panel') {
        forceCloseMemberPanel();
        return;
      }
      if (e.data?.type === 'mq-apply-member-deeplink') {
        forceCloseMemberPanel();
        applyDeepLink(new URLSearchParams(e.data.query || ''));
      }
    });
  }

  function updateDrawerQuotaHint() {
    const totalEl = $('drawerQuotaTotal');
    const usedEl = $('drawerQuotaUsed');
    const remEl = $('drawerQuotaRemaining');
    const hint = $('drawerQuotaRemainingHint');
    if (!totalEl || !usedEl || !hint) return;
    const total = Math.max(0, parseInt(totalEl.value, 10) || 0);
    const used = Math.max(0, parseInt(usedEl.value, 10) || 0);
    const remaining = Math.max(0, total - used);
    if (remEl) remEl.value = String(remaining);
    const warn = used > total ? ' · 已用超过配额' : '';
    hint.textContent = `已用 ${used} / 配额 ${total} · 剩余 ${remaining} 次${warn}`;
    hint.classList.toggle('mq-quota-warn', used > total);
    updateDrawerBenefitsPreview();
  }

  async function saveDrawerMemberBenefits(memberId) {
    const btn = $('drawerSaveMemberBenefits');
    if (!btn) return;
    const form = readDrawerBenefitsForm();
    if (!form.expiresAt) return alert('请选择到期日期');
    if (!form.tier) return alert('请选择会员类型');
    if (Number.isNaN(form.total) || form.total < 0) return alert('请填写有效的派对配额（≥0）');
    if (Number.isNaN(form.used) || form.used < 0) return alert('请填写有效的已安排次数（≥0）');
    if (form.used > form.total) return alert('已安排次数不能超过派对配额');
    btn.disabled = true;
    btn.textContent = '保存中…';
    try {
      await ManageAPI.updateMember(memberId, {
        tier: form.tier,
        expiresAt: form.expiresAt,
        dateQuotaTotal: form.total,
        dateQuotaUsed: form.used,
      });
      await reload();
      callbacks.onRefresh?.();
      const updated = getCachedMember(memberId);
      if (updated && currentId === memberId) {
        currentDtab = 'profile';
        refreshDrawer(updated);
      }
      showToast('会员权益已保存');
    } catch (e) {
      alert(e.message);
    } finally {
      btn.disabled = false;
      btn.textContent = '保存会员权益';
    }
  }

  const ASYNC_DRAWER_TABS = new Set(['feedback', 'coal', 'assessment', 'suggestions', 'photos', 'materials', 'dates']);

  function switchDrawerTab(dtab) {
    if (!currentId || !dtab || dtab === currentDtab) return;
    const fresh = getCachedMember(currentId);
    if (!fresh) return;

    if (!ASYNC_DRAWER_TABS.has(currentDtab) || isDrawerTabLoaded(currentId, currentDtab)) {
      saveDrawerTabHtml(currentId, currentDtab);
    }

    currentDtab = dtab;
    document.querySelectorAll('.mq-drawer-tabs button').forEach((b) => {
      b.classList.toggle('on', b.dataset.dtab === dtab);
    });

    const cachedHtml = getDrawerTabHtml(currentId, dtab);
    const canUseCache = cachedHtml && (!ASYNC_DRAWER_TABS.has(dtab) || isDrawerTabLoaded(currentId, dtab));
    if (canUseCache) {
      $('drawerBody').innerHTML = cachedHtml;
      bindDrawerEvents(fresh, { skipFetch: true });
    } else {
      $('drawerBody').innerHTML = renderDrawerContent(fresh, currentDtab);
      bindDrawerEvents(fresh);
      if (!ASYNC_DRAWER_TABS.has(dtab)) {
        saveDrawerTabHtml(currentId, dtab);
      }
    }
    const drawerBody = $('drawerBody');
    if (drawerBody) drawerBody.scrollTop = 0;
    scrollActiveDrawerTabIntoView(dtab);
  }

  function bindDrawerEvents(m, opts = {}) {
    const skipFetch = !!opts.skipFetch;
    document.querySelectorAll('.mq-drawer-tabs button').forEach((btn) => {
      btn.onclick = () => switchDrawerTab(btn.dataset.dtab);
    });
    $('drawerBody').querySelectorAll('.mq-drawer-goto-dtab').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        switchDrawerTab(btn.dataset.gotoDtab);
      });
    });
    $('drawerBody').querySelectorAll('.copy-btn').forEach(b => {
      b.addEventListener('click', () => {
        navigator.clipboard?.writeText(b.dataset.copy || '');
        b.textContent = '已复制';
      });
    });
    $('drawerBody').querySelectorAll('.copy-assess-link-btn').forEach((b) => {
      b.addEventListener('click', () => copyAssessmentLink(b.dataset.memberId, b));
    });
    if (currentDtab === 'follow') {
      bindFollowSave(m.memberId);
      bindFollowAiButtons(m.memberId);
      bindFollowTimelineFolds($('drawerBody'));
    }
    if (currentDtab === 'photos') bindPhotoTab(m.memberId, skipFetch);
    if (currentDtab === 'materials') bindMaterialsTab(m.memberId, skipFetch);
    if (currentDtab === 'dates' && !skipFetch) bindDatesTab(m.memberId);
    if (currentDtab === 'feedback' && !skipFetch) loadDrawerMemberFeedback(m.memberId);
    if (currentDtab === 'assessment') {
      if (!skipFetch) loadDrawerAdminInsights(m.memberId);
      AssessmentView?.paintAssessmentRadar?.($('drawerBody'), m.assessment?.dimensions);
    }
    if (currentDtab === 'coal' && !skipFetch) loadDrawerCoalProfile(m.memberId);
    if (currentDtab === 'suggestions' && !skipFetch) loadDrawerSuggestions(m.memberId);

    $('drawerBody').querySelectorAll('.mq-regen-service-priority').forEach((btn) => {
      btn.addEventListener('click', () => regenerateServicePriority(btn.dataset.memberId, btn));
    });
    $('drawerBody').querySelectorAll('.mq-sp-toggle').forEach((btn) => {
      btn.addEventListener('click', () => {
        const wrap = btn.nextElementSibling;
        const open = wrap && !wrap.classList.contains('hidden');
        if (wrap) wrap.classList.toggle('hidden', open);
        btn.setAttribute('aria-expanded', open ? 'false' : 'true');
        btn.textContent = open ? '展开得分明细' : '收起得分明细';
      });
    });

    if (skipFetch) {
      $('drawerBody').querySelectorAll('.drawer-open-full-match').forEach((btn) => {
        btn.addEventListener('click', () => {
          closeDrawer();
          callbacks.openMatch?.(m.memberId);
        });
      });
      $('drawerBody').querySelectorAll('.open-member-date').forEach((btn) => {
        btn.addEventListener('click', () => {
          closeDrawer();
          callbacks.openDate?.(btn.dataset.dateId);
        });
      });
    }

    $('drawerSaveMemberBenefits') && ($('drawerSaveMemberBenefits').onclick = () => saveDrawerMemberBenefits(m.memberId));
    $('drawerMemberTier')?.addEventListener('change', applyDrawerTierPreset);
    $('drawerExpiryDate')?.addEventListener('change', updateDrawerBenefitsPreview);

    const quotaTotal = $('drawerQuotaTotal');
    const quotaUsed = $('drawerQuotaUsed');
    if (quotaTotal) quotaTotal.oninput = updateDrawerQuotaHint;
    if (quotaUsed) quotaUsed.oninput = updateDrawerQuotaHint;
  }

  let followAiExpandedLogs = new Set();
  let followAiGeneratingLogs = new Set();
  let followTimelineOpenTypes = new Set();
  let followTimelineOpenDays = new Set();

  function syncFollowTimelineFoldStateFromDom() {
    const root = $('drawerBody');
    if (!root) return;
    followTimelineOpenTypes.clear();
    followTimelineOpenDays.clear();
    root.querySelectorAll('.mq-follow-type-group[open]').forEach((el) => {
      const key = el.dataset.followType;
      if (key) followTimelineOpenTypes.add(key);
    });
    root.querySelectorAll('.mq-follow-day-group[open]').forEach((el) => {
      const key = el.dataset.followDayKey;
      if (key) followTimelineOpenDays.add(key);
    });
  }

  function bindFollowTimelineFolds(root) {
    if (!root) return;
    root.querySelectorAll('.mq-follow-type-group, .mq-follow-day-group').forEach((el) => {
      el.addEventListener('toggle', () => syncFollowTimelineFoldStateFromDom());
    });
  }

  function toggleFollowAiView(memberId, logId) {
    const m = getCachedMember(memberId);
    if (!m) return;
    const aiIndex = buildFollowAiIndex(m.meta?.followAiSuggestions || []);
    const aiRow = aiIndex.get(logId);
    const panel = document.getElementById(`follow-ai-${logId}`);
    const btn = document.querySelector(`.mq-follow-view-ai[data-log-id="${logId}"]`);
    if (!panel || !btn) return;

    if (followAiExpandedLogs.has(logId)) {
      followAiExpandedLogs.delete(logId);
      panel.classList.add('hidden');
      panel.innerHTML = '';
      btn.textContent = '查看AI建议';
    } else {
      followAiExpandedLogs.add(logId);
      panel.classList.remove('hidden');
      panel.innerHTML = renderFollowAiPanel(aiRow);
      btn.textContent = '收起AI建议';
    }
  }

  function setFollowAiGeneratingUi(logId, generating) {
    const btn = document.querySelector(`.mq-follow-gen-ai[data-log-id="${logId}"]`);
    if (btn) {
      btn.disabled = !!generating;
      btn.textContent = generating ? '生成中…' : '生成AI建议';
      btn.setAttribute('aria-busy', generating ? 'true' : 'false');
    }
    const panel = document.getElementById(`follow-ai-${logId}`);
    if (panel && generating) {
      panel.classList.remove('hidden');
      panel.innerHTML = renderFollowAiPanel(null, { loading: true });
      followAiExpandedLogs.add(logId);
    }
  }

  function refreshFollowTab(memberId) {
    const m = getCachedMember(memberId);
    if (!m) return;
    $('drawerBody').innerHTML = renderDrawerContent(m, 'follow');
    bindFollowSave(memberId);
    bindFollowAiButtons(memberId);
    bindFollowTimelineFolds($('drawerBody'));
  }

  async function generateFollowAiForLog(memberId, logId) {
    if (followAiGeneratingLogs.has(logId)) return null;

    const m = getCachedMember(memberId);
    const hasAi = (m?.meta?.followAiSuggestions || []).some((r) => r.followLogId === logId && r.suggestions?.length);
    if (hasAi) {
      toggleFollowAiView(memberId, logId);
      return null;
    }

    followAiGeneratingLogs.add(logId);
    setFollowAiGeneratingUi(logId, true);
    try {
      const result = await ManageAPI.generateFollowLogAiSuggestions(memberId, logId);
      if (result.member) cacheMembers([result.member]);
      followAiExpandedLogs.add(logId);
      syncFollowTimelineFoldStateFromDom();
      refreshFollowTab(memberId);
      showToast(result.alreadyGenerated ? 'AI 红娘诊断已保存' : 'AI 红娘诊断报告已生成');
      return result;
    } catch (e) {
      const panel = document.getElementById(`follow-ai-${logId}`);
      if (panel) {
        panel.innerHTML = renderFollowAiPanel(null, { error: e.message || 'AI 红娘建议生成失败' });
      }
      alert(e.message || 'AI 红娘建议生成失败');
      return null;
    } finally {
      followAiGeneratingLogs.delete(logId);
      const stillOnFollow = $('drawerBody')?.querySelector(`.mq-follow-gen-ai[data-log-id="${logId}"]`);
      if (stillOnFollow) setFollowAiGeneratingUi(logId, false);
    }
  }

  function bindFollowAiButtons(memberId) {
    const root = $('drawerBody');
    if (!root) return;
    root.querySelectorAll('.mq-timeline-actions').forEach((el) => {
      el.addEventListener('click', (e) => e.stopPropagation());
    });
    root.querySelectorAll('.mq-follow-gen-ai').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (btn.disabled || followAiGeneratingLogs.has(btn.dataset.logId)) return;
        await generateFollowAiForLog(memberId, btn.dataset.logId);
      });
    });
    root.querySelectorAll('.mq-follow-view-ai').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        toggleFollowAiView(memberId, btn.dataset.logId);
      });
    });
  }

  function bindFollowSave(memberId) {
    const btn = $('drawerSaveFollow');
    if (!btn) return;
    btn.onclick = async () => {
      const content = $('drawerLogContent')?.value.trim();
      const notes = $('drawerAdminNotes')?.value.trim();
      const followStatus = $('drawerFollowStatus')?.value;
      const logType = $('drawerLogType')?.value;
      const prevLabel = btn.textContent;
      try {
        btn.disabled = true;
        btn.textContent = '保存中…';

        if (content) {
          const result = await ManageAPI.addFollowLog(memberId, { type: logType, content, followStatus });
          if (result.member) cacheMembers([result.member]);
          if (notes) await ManageAPI.updateMember(memberId, { adminNotes: notes });
          await reload();
          if (result.member) cacheMembers([result.member]);
        } else {
          await ManageAPI.updateMember(memberId, {
            adminNotes: notes,
            followStatus,
            logContent: notes ? '更新备注' : '',
            logType: '备注',
          });
          await reload();
        }

        const m = getCachedMember(memberId);
        if (m) {
          currentDtab = 'follow';
          $('drawerBody').innerHTML = renderDrawerContent(m, 'follow');
          bindFollowSave(memberId);
          bindFollowAiButtons(memberId);
          bindFollowTimelineFolds($('drawerBody'));
          showToast('跟进已保存');
        }
      } catch (e) {
        alert(e.message);
      } finally {
        btn.disabled = false;
        btn.textContent = prevLabel;
      }
    };
  }

  async function reload() {
    if ($('poolTableBody')) {
      await loadList({ keepPage: true });
      return;
    }
    if (!currentId) return;
    try {
      let m = null;
      try {
        m = await MemberAPI.getMember(currentId);
      } catch (_) {
        const pin = callbacks.getPin?.();
        if (isAdminAuthed()) {
          const data = await MemberAPI.listMembers(adminPin(), { q: currentId, pageSize: 5, page: 1 });
          m = (data.members || []).find((x) => x.memberId === currentId) || null;
        }
      }
      if (m) {
        cacheMembers([m]);
        refreshDrawer(m);
      }
    } catch (_) {}
  }

  function setQuickFilters({ review = [], member = [] } = {}) {
    activeQuickFilters.clear();
    review.forEach((v) => { if (v) activeQuickFilters.add(`review:${v}`); });
    member.forEach((v) => { if (v && v !== 'all') activeQuickFilters.add(`member:${v}`); });
    syncQuickFilterUi();
    applyFilters();
  }

  function setReviewFilter(reviewStatus) {
    setQuickFilters({ review: reviewStatus ? [reviewStatus] : [] });
  }

  function setChipFilter(chipName) {
    setQuickFilters({ member: chipName && chipName !== 'all' ? [chipName] : [] });
  }

  function toggleQuickFilter(key) {
    if (key === 'all') {
      activeQuickFilters.clear();
    } else if (activeQuickFilters.has(key)) {
      activeQuickFilters.delete(key);
    } else {
      activeQuickFilters.add(key);
    }
    syncQuickFilterUi();
    applyFilters();
  }

  function clearFilters() {
    activeQuickFilters.clear();
    syncQuickFilterUi();
    if ($('mSearch')) $('mSearch').value = '';
    clearFilterTags();
    if ($('advFilterField')) $('advFilterField').value = '';
    if ($('advFilterValueWrap')) {
      $('advFilterValueWrap').innerHTML = '<span class="hint mq-filter-value-hint">请先选择字段</span>';
    }
    if ($('poolPageSize')) $('poolPageSize').value = '20';
    syncCustomPageSizeVisibility();
    sortField = '';
    sortDir = '';
    syncSortHeaders();
    updateAdvFilterCount();
    applyFilters();
  }

  function exportMembersList(list, label) {
    if (!list.length) {
      alert('没有可导出的数据');
      return;
    }
    MemberAPI.exportCsv(list, label);
  }

  async function exportAllMembers() {
    try {
      await ManageAPI.exportMembers({
        format: 'csv',
        download: true,
        filters: buildFilters(),
      });
    } catch (e) {
      alert(e.message || '导出失败');
    }
  }

  function init(cbs) {
    callbacks = cbs;

    document.querySelectorAll('#poolFilterChips [data-filter]').forEach((chip) => {
      chip.addEventListener('click', () => {
        toggleQuickFilter(chip.dataset.filter || 'all');
      });
    });
    syncQuickFilterUi();

    document.addEventListener('click', (e) => {
      if (!e.target.closest('.mq-pool-action-wrap')) closePoolActionMenus();
      if (!e.target.closest('.mq-review-tag-picker')) closeReviewPickerMenu();
    });
    window.addEventListener('scroll', () => {
      if (openReviewPicker) positionReviewPickerMenu(openReviewPicker);
      if (openPoolActionMenu) {
        positionPoolActionMenu(openPoolActionMenu.closest('.mq-pool-action-wrap'));
      }
    }, true);
    window.addEventListener('resize', () => {
      if (openReviewPicker) positionReviewPickerMenu(openReviewPicker);
      if (openPoolActionMenu) {
        positionPoolActionMenu(openPoolActionMenu.closest('.mq-pool-action-wrap'));
      }
    });

    renderPoolTableHead();
    initColumnPicker();
    initAdvFilter();

    ensureMemberSystemOpts();

    $('poolTable')?.querySelector('thead')?.addEventListener('click', (e) => {
      const th = e.target.closest('th[data-sort]');
      if (!th || e.target.closest('input, button, label')) return;
      setSortField(th.dataset.sort);
    });
    $('poolTable')?.querySelector('thead')?.addEventListener('keydown', (e) => {
      const th = e.target.closest('th[data-sort]');
      if (!th || (e.key !== 'Enter' && e.key !== ' ')) return;
      e.preventDefault();
      setSortField(th.dataset.sort);
    });
    syncSortHeaders();

    $('btnClearPoolFilter')?.addEventListener('click', clearFilters);
    $('btnRefreshMembers')?.addEventListener('click', reload);
    $('btnPoolArchiveView')?.addEventListener('click', toggleArchiveView);
    $('btnBatchArchive')?.addEventListener('click', () => batchSetArchive(true));
    $('btnBatchRestore')?.addEventListener('click', () => batchSetArchive(false));
    syncArchiveModeUi();
    $('btnExportSelected')?.addEventListener('click', () => {
      const list = [...selectedIds].map((id) => memberCache.get(id)).filter(Boolean);
      exportMembersList(list, '选中');
    });
    $('btnExportPage')?.addEventListener('click', () => {
      exportMembersList(pageMembers, '当前页');
    });
    $('btnExportAll')?.addEventListener('click', exportAllMembers);

    $('poolPageSize')?.addEventListener('change', () => {
      syncCustomPageSizeVisibility();
      if ($('poolPageSize')?.value !== 'custom') applyFilters();
    });
    $('poolPageSizeCustom')?.addEventListener('change', () => applyFilters());
    $('poolPageSizeCustom')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') applyFilters();
    });
    syncCustomPageSizeVisibility();

    document.querySelectorAll('.mq-view-toggle button').forEach(btn => {
      btn.addEventListener('click', () => {
        viewMode = btn.dataset.view;
        document.querySelectorAll('.mq-view-toggle button').forEach(b => b.classList.toggle('on', b === btn));
        render();
      });
    });

    $('drawerClose')?.addEventListener('click', closeDrawer);
    $('drawerBackdrop')?.addEventListener('click', (e) => {
      if (e.target === $('drawerBackdrop')) closeDrawer();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (isPhotoLightboxOpen()) return;
      if (openPoolActionMenu) {
        closePoolActionMenus();
        return;
      }
      if (!isMemberPanelOpen()) return;
      closeDrawer();
    });
    initPhotoLightbox();
  }

  function openMember(id, tab) {
    if (!id) return false;
    const cached = getCachedMember(id);
    if (cached && !needsAdminEnrich(cached)) {
      openDrawer(id, tab);
      return true;
    }
    ensureMember(id).then((m) => {
      if (m) openDrawer(id, tab);
    });
    return !!cached;
  }

  function openMemberPhotos(id) {
    if (!id) return;
    switchToMembersTab();
    openDrawer(id, 'photos');
  }

  function resolveMemberIdByPhone(norm) {
    const hit = pageMembers.find((x) => String(x.profile?.phone || '').replace(/\s/g, '') === norm);
    if (hit) return hit.memberId;
    if (pageMembers.length === 1) return pageMembers[0].memberId;
    return null;
  }

  function clickPoolDetailButton(memberId) {
    if (!memberId) return false;
    const btn = document.querySelector(`.open-drawer[data-id="${CSS.escape(memberId)}"]`);
    if (btn) {
      btn.click();
      return true;
    }
    openDrawer(memberId);
    return true;
  }

  function tryOpenPendingPhoneDetail() {
    if (!pendingPhoneDetail) return;
    const memberId = resolveMemberIdByPhone(pendingPhoneDetail);
    if (!memberId) return;
    pendingPhoneDetail = null;
    clickPoolDetailButton(memberId);
  }

  function openMemberByPhone(phone, { viaDetailButton = false } = {}) {
    const norm = String(phone || '').replace(/\s/g, '');
    if (!/^1\d{10}$/.test(norm)) return false;
    const searchEl = $('mSearch');
    if (searchEl) searchEl.value = norm;
    if (viaDetailButton) {
      pendingPhoneDetail = norm;
      applyFilters();
      return true;
    }
    pendingPhoneDetail = null;
    const hit = pageMembers.find((x) => String(x.profile?.phone || '').replace(/\s/g, '') === norm)
      || [...memberCache.values()].find((x) => String(x.profile?.phone || '').replace(/\s/g, '') === norm);
    if (hit) {
      openDrawer(hit.memberId);
      return true;
    }
    applyFilters();
    return false;
  }

  function switchToMembersTab() {
    document.querySelectorAll('.mq-tab').forEach((t) => {
      t.classList.toggle('on', t.dataset.tab === 'members');
    });
    document.querySelectorAll('.mq-tab-panel').forEach((el) => {
      el.classList.toggle('on', el.id === 'panel-members');
    });
  }

  function showHeartPickContext(p) {
    if (p.get('from') !== 'heartpick') return;
    const eventId = p.get('event');
    const number = p.get('number');
    const phone = p.get('phone');
    if (!eventId && !phone) return;
    let el = document.getElementById('heartpickContextBanner');
    if (!el) {
      el = document.createElement('div');
      el.id = 'heartpickContextBanner';
      el.className = 'mq-banner';
      el.style.cssText = 'margin:0 0 12px;padding:10px 14px;background:#fff9e6;border:1px solid #f0d878;border-radius:12px;font-size:0.85rem;';
      const main = document.getElementById('manageMain');
      if (main) main.insertBefore(el, main.firstChild);
    }
    const parts = ['来自心动互选后台'];
    if (eventId) parts.push(`活动 ${eventId}`);
    if (number) parts.push(`编号 ${number}`);
    if (phone) parts.push(`手机 ${phone.replace(/\s/g, '')}`);
    el.textContent = parts.join(' · ');
  }

  function applyQueryFilter(params) {
    const p = params || new URLSearchParams(location.search);
    const filter = p.get('filter') || p.get('chip');
    const assessed = p.get('assessed');
    if (filter === 'noAssessment' || assessed === 'false' || assessed === '0') {
      setChipFilter('noAssessment');
      return true;
    }
    if (filter && filter !== 'all') {
      setChipFilter(filter);
      return true;
    }
    return false;
  }

  function applyDeepLink(params) {
    const p = params || new URLSearchParams(location.search);
    if (p.get('tab') === 'benefits') {
      document.querySelectorAll('.mq-tab').forEach((t) => {
        t.classList.toggle('on', t.dataset.tab === 'benefits');
      });
      document.querySelectorAll('.mq-tab-panel').forEach((el) => {
        el.classList.toggle('on', el.id === 'panel-benefits');
      });
      window.MemberBenefits?.init?.();
      window.refreshMembershipConfig?.();
      return true;
    }
    if (p.get('tab') === 'members' || p.get('tab') === 'pool') {
      switchToMembersTab();
      applyQueryFilter(p);
    }
    const phone = p.get('phone');
    if (phone) {
      switchToMembersTab();
      openMemberByPhone(phone, { viaDetailButton: p.get('from') === 'assessment-interests' });
      showHeartPickContext(p);
      return true;
    }
    const id = p.get('member') || p.get('memberId');
    if (id && openMember(id)) {
      switchToMembersTab();
      showHeartPickContext(p);
      return true;
    }
    return false;
  }

  return {
    init,
    reload,
    openMember,
    openMemberPhotos,
    openMemberByPhone,
    applyDeepLink,
    setChipFilter,
    setReviewFilter,
    applyQueryFilter,
    setMembers(list) {
      pageMembers = list || [];
      cacheMembers(pageMembers);
      render();
    },
    getMembers: () => pageMembers,
    getFiltered: () => pageMembers,
    getMemberById: (id) => getCachedMember(id),
    loadList,
    reloadMemberSystemOpts,
  };
})();
