(function () {
  let adminAuthed = false;
  let scanner = null;
  let scanning = false;
  let liveTimer = null;
  let liveSince = null;
  let regGateEnabled = true;
  let regGateBusy = false;
  let regGateLoadSeq = 0;
  let currentRegisterUrl = '';
  let currentDateId = null;
  /** @type {{ a: string, b: string } | null} */
  let pendingDatePair = null;
  let dateReminderTimer = null;
  let importFileRef = null;
  let datePage = 1;
  let dateTotalPages = 1;
  let dateTotalCount = 0;
  let datePageSize = 20;
  let dateLoadSeq = 0;
  let dateSearchTimer = null;
  let dateViewMode = 'table';
  let dateListCache = [];
  const REMINDER_WINDOW_MINUTES = 30;
  const DASH_DATE_WINDOW_MINUTES = 7 * 24 * 60;
  const LIVE_FEED_LIMIT = 30;
  const LIVE_POLL_MS = 15000;
  const INTERESTS_SEEN_KEY = 'mq_dash_interests_seen_at';
  const SUGGESTIONS_SEEN_KEY = 'mq_dash_suggestions_seen_at';
  const MATCH_RECENT_KEY = 'mq_match_recent';
  const MATCH_LAST_KEY = 'mq_match_last_member';
  let matchPolicyConfig = null;
  const MATCH_RESULTS_CACHE_KEY = 'mq_match_results_cache_v4';
  const MATCH_RECENT_MAX = 8;
  const MATCH_SEARCH_PAGE_SIZE = 50;
  const MATCH_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
  const MATCH_RESULTS_DEFAULT_VISIBLE = 10;
  const MATCH_RESULTS_PAGE_SIZE = 15;
  const MATCH_PANEL_COLLAPSED_KEY = 'mq_match_results_panel_collapsed';
  const MATCH_VIEW_LAYOUT_KEY = 'mq_match_view_layout';
  let matchSearchTimer = null;
  let matchSelectedMember = null;
  let matchSuggestionsCache = null;
  let matchTargetCache = null;
  /** @type {Record<string, { data: object, fetchedAt: number }>} */
  let matchResultsStore = {};
  /** @type {Record<string, Promise<object>>} */
  let matchFetchPromises = {};
  let matchInFlightMemberId = null;
  let matchBackgroundRefreshing = false;
  let matchMinScore = 0;
  let matchSortOrder = 'learning-bias';
  let matchListExpanded = false;
  let matchListPage = 1;
  let matchListOpenRank = 0;
  let matchResultsPanelCollapsed = false;
  let matchViewLayout = 'compact';
  let matchResultsTab = 'recommendations';
  let matchPoolOpenCandidateId = '';
  let matchResultsLoading = false;
  let matchLoadingSkeletonCount = 4;
  const MATCH_COMPARE_MAX = 3;
  let matchCompareRanks = [];
  /** @type {{ prefs: Set<number>, assessment: Set<number>, values: Set<number> }} */
  let matchDimensionLeaders = { prefs: new Set(), assessment: new Set(), values: new Set() };
  /** @type {Array<object>} filtered/sorted suggestions from last render */
  let matchRenderedSuggestions = [];

  function loadMatchPanelCollapsed() {
    try { return sessionStorage.getItem(MATCH_PANEL_COLLAPSED_KEY) === '1'; } catch (_) { return false; }
  }

  function saveMatchPanelCollapsed(collapsed) {
    try { sessionStorage.setItem(MATCH_PANEL_COLLAPSED_KEY, collapsed ? '1' : '0'); } catch (_) {}
  }

  function loadMatchViewLayout() {
    try {
      const v = sessionStorage.getItem(MATCH_VIEW_LAYOUT_KEY);
      return v === 'card' ? 'card' : 'compact';
    } catch (_) {
      return 'compact';
    }
  }

  function saveMatchViewLayout(layout) {
    try { sessionStorage.setItem(MATCH_VIEW_LAYOUT_KEY, layout === 'card' ? 'card' : 'compact'); } catch (_) {}
  }

  function updateMatchResultsPaneClass(state) {
    const el = $('matchResults');
    if (!el) return;
    el.classList.remove('mq-match-split-right--idle', 'mq-match-split-right--empty', 'mq-match-split-right--has-results', 'mq-match-split-right--loading');
    if (state) el.classList.add(state);
  }

  matchResultsPanelCollapsed = loadMatchPanelCollapsed();
  matchViewLayout = loadMatchViewLayout();
  let matchCityOptions = [];
  let matchMode = 'suggest';
  let suppressHashRoute = false;
  let pairSearchTimerA = null;
  let pairSearchTimerB = null;
  let pairMemberA = null;
  let pairMemberB = null;

  const $ = (id) => document.getElementById(id);

  function toDatetimeLocalValue(iso) {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function resetImportFileInput() {
    const input = $('importFileInput');
    if (input) input.value = '';
    if ($('importFileName')) $('importFileName').textContent = '未选择文件';
  }

  function setImportFile(file) {
    importFileRef = file || null;
    if ($('importFileName')) {
      $('importFileName').textContent = file ? file.name : '未选择文件';
    }
  }

  function pickRegisterUrl(status) {
    let url = '';
    if (MemberAPI.resolveRegisterUrl) {
      url = MemberAPI.resolveRegisterUrl(status);
    } else if (status?.registerUrl && typeof status.registerUrl === 'string') {
      url = String(status.registerUrl).trim();
    } else if (status?.publicBaseUrl) {
      url = MemberAPI.buildRegisterPageUrl?.(status.publicBaseUrl) || '';
    }
    const ref = status?.ref || AdminAuthSession?.getUser?.()?.adminId;
    if (url && ref && ref !== 'legacy-pin' && !/[?&]ref=/.test(url) && MemberAPI.appendRegisterAdminRef) {
      return MemberAPI.appendRegisterAdminRef(url, ref);
    }
    return url;
  }

  function pickRegistrationEnabled(status) {
    if (!status || typeof status !== 'object') return true;
    if (typeof status.enabled === 'boolean') return status.enabled;
    if (typeof status.registrationEnabled === 'boolean') return status.registrationEnabled;
    return status.enabled !== false && status.registrationEnabled !== false;
  }

  async function copyText(text) {
    if (!text) return false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (_) {}
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch (_) {
      return false;
    }
  }

  function esc(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  async function shareProfileEditLink(memberId, btn) {
    try {
      const prevText = btn?.textContent;
      if (btn) {
        btn.disabled = true;
        btn.textContent = '生成中…';
      }
      const data = await MemberAPI.createProfileEditLink(memberId, '');
      const url = data.url;
      const expText = data.expiresAt ? MemberAPI.formatDate(data.expiresAt) : '24小时内';
      const copied = await copyText(url);
      if (copied) {
        alert(`编辑链接已复制（${expText} 前有效）`);
      } else {
        prompt(`编辑链接（${expText} 前有效）：`, url);
      }
      window.open(url, '_blank', 'noopener');
      return data;
    } catch (e) {
      alert(e.message || '生成编辑链接失败');
      return null;
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = '编辑资料';
      }
    }
  }

  function bindProfileEditLinks(root) {
    (root || document).querySelectorAll('.mq-profile-edit-link').forEach((btn) => {
      if (btn.dataset.boundEdit === '1') return;
      btn.dataset.boundEdit = '1';
      btn.addEventListener('click', () => shareProfileEditLink(btn.dataset.memberId, btn));
    });
  }

  function updateQuickEntryAdminHint() {
    const el = $('quickEntryAdminHint');
    if (!el) return;
    const admin = AdminAuthSession?.getUser?.();
    if (admin?.adminId) {
      el.hidden = false;
      el.textContent = `快速录入将绑定当前账号：${admin.displayName || admin.username || admin.adminId}`;
    } else {
      el.hidden = true;
      el.textContent = '';
    }
  }

  async function showMain() {
    $('manageMain').hidden = false;
    applyHashRoute();
    applyPageRoute();
    window.AdminPermissions?.applyMemberManageTabs?.();
    const routeTab = new URLSearchParams(location.search).get('tab');
    const tabKeys = Object.keys(window.AdminPermissions?.MEMBER_MANAGE_TABS || {});
    const firstAllowed = tabKeys.find((t) => window.AdminPermissions?.canMemberManageTab?.(t));
    if (routeTab && window.AdminPermissions?.canMemberManageTab?.(routeTab)) {
      switchTab(routeTab);
    } else if (firstAllowed) {
      switchTab(firstAllowed);
    }
    startLivePoll();
    updateQuickEntryAdminHint();
    // switchTab loads tab-specific data; gate/config only when live/benefits tab opens
    MemberPool.applyDeepLink?.();
    await applyPendingDatePair();
    renderInterestsReturnBanner();
    window.AdminPermissions?.applyMemberManagePage?.();
  }

  async function ensureAdminAuthed() {
    return AdminAuthSession.isLoggedIn();
  }

  function goToUnassessedMembers() {
    switchTab('members');
    MemberPool?.setChipFilter?.('noAssessment');
  }

  function goToPendingProfileReviews() {
    switchTab('members');
    MemberPool?.setReviewFilter?.('pending');
  }

  function clearMatchHashFromUrl() {
    if (!location.hash.startsWith('#match-')) return;
    suppressHashRoute = true;
    history.replaceState(null, '', location.pathname + location.search);
    suppressHashRoute = false;
  }

  /** 页签是否已完成首次数据加载（HTML 默认 on 的概览会触发 wasOn，需与懒加载区分） */
  const tabHydrated = new Set();

  function switchTab(name, opts = {}) {
    if (window.AdminPermissions?.canMemberManageTab && !AdminPermissions.canMemberManageTab(name)) {
      const fallback = Object.keys(AdminPermissions.MEMBER_MANAGE_TABS || {}).find(
        (t) => AdminPermissions.canMemberManageTab(t),
      );
      if (fallback && fallback !== name) {
        switchTab(fallback, opts);
      }
      return;
    }
    if (name !== 'match') clearMatchHashFromUrl();
    const wasOn = document.querySelector('.mq-tab.on')?.dataset.tab === name;
    document.querySelectorAll('.mq-tab').forEach(t => t.classList.toggle('on', t.dataset.tab === name));
    document.querySelectorAll('.mq-tab-panel').forEach(p => p.classList.toggle('on', p.id === `panel-${name}`));
    // 首次进入：概览在 HTML 里已是 on，wasOn=true 会跳过 loadDashboard；未 hydrate 时仍要加载
    if (wasOn && tabHydrated.has(name) && !opts.forceReload) return;
    tabHydrated.add(name);
    if (name === 'dashboard') loadDashboard();
    if (name === 'members') MemberPool?.loadList?.({ keepPage: true });
    if (name === 'benefits') {
      window.MemberBenefits?.init?.();
      loadMembershipConfig();
    }
    if (name === 'live') {
      updateQuickEntryAdminHint();
      refreshLiveFeed();
      loadRegisterGate();
      loadMembershipConfig();
    }
    if (name === 'dates') {
      loadDateStats();
      loadDates();
      fillMemberSelects().catch(() => {});
      startDateListPoll();
      renderInterestsReturnBanner();
    }
    if (name === 'match') {
      renderMatchRecent();
      renderMatchRecentFull();
      loadMatchPolicy().catch(() => {});
      if (matchMode === 'suggest' && matchSelectedMember) {
        restoreMatchResultsForMember(matchSelectedMember.memberId);
      } else if (!matchSelectedMember && matchMode === 'suggest' && !opts.skipMatchRestore) {
        restoreLastMatchMember();
      } else if (!matchSelectedMember && matchMode !== 'manual') {
        showMatchEmptyState();
      }
    }
  }

  window.__mqSwitchMemberTab = switchTab;

  function hasExplicitMemberRoute() {
    const hash = (location.hash || '').replace(/^#/, '');
    if (hash.startsWith('match-') || hash === 'members' || hash === 'pool'
      || hash.startsWith('members?') || hash.startsWith('pool?')) {
      return true;
    }
    const p = new URLSearchParams(location.search);
    const tab = p.get('tab');
    if (tab && tab !== 'dashboard') return true;
    if (p.get('filter') || p.get('chip') || p.get('assessed')) return true;
    return false;
  }

  function applyHashRoute() {
    if (suppressHashRoute) return;
    const hash = (location.hash || '').replace(/^#/, '');
    if (!hash || $('manageMain')?.hidden) return;
    if (hash.startsWith('match-')) {
      const memberId = decodeURIComponent(hash.slice(6));
      if (!memberId) return;
      switchMatchMode('suggest');
      switchTab('match', { skipMatchRestore: true });
      selectMatchMemberById(memberId, true);
      return;
    }
    if (hash === 'members' || hash === 'pool' || hash.startsWith('members?') || hash.startsWith('pool?')) {
      switchTab('members');
      const qIdx = hash.indexOf('?');
      if (qIdx >= 0) {
        MemberPool?.applyQueryFilter?.(new URLSearchParams(hash.slice(qIdx + 1)));
      }
    }
  }

  function openDateCreatePanel() {
    document.querySelector('.mq-dates-create-card')?.setAttribute('open', '');
  }

  function formatDateMemberOption(m) {
    const p = m.profile || {};
    const rem = m.dateQuotaRemaining ?? Math.max(0, (m.dateQuotaTotal ?? 1) - (m.dateQuotaUsed ?? 0));
    const quotaTag = rem <= 0 ? ' · 无派对次数' : ` · 剩${rem}次派对`;
    const expiredTag = m.expired ? ' · 已过期' : '';
    return `${p.name || m.memberId}（${p.gender || '—'}·${p.city || '—'}${quotaTag}${expiredTag}）`;
  }

  async function ensureDateMemberOption(selectEl, memberId) {
    if (!selectEl || !memberId) return false;
    if ([...selectEl.options].some((o) => o.value === memberId)) return true;
    try {
      const m = await MemberAPI.getMember(memberId);
      if (!m?.memberId) return false;
      const opt = document.createElement('option');
      opt.value = m.memberId;
      opt.textContent = formatDateMemberOption(m);
      selectEl.appendChild(opt);
      return true;
    } catch (_) {
      return false;
    }
  }

  async function applyPendingDatePair() {
    if (!pendingDatePair) return false;
    const selA = $('dateMemberA');
    const selB = $('dateMemberB');
    if (!selA || !selB) return false;

    const pair = { ...pendingDatePair };
    let okA = [...selA.options].some((o) => o.value === pair.a);
    let okB = [...selB.options].some((o) => o.value === pair.b);
    if (!okA) okA = await ensureDateMemberOption(selA, pair.a);
    if (!okB) okB = await ensureDateMemberOption(selB, pair.b);

    const msg = $('dateCreateMsg');
    openDateCreatePanel();

    if (!okA || !okB) {
      if (msg) {
        msg.style.color = '#dc2626';
        const missing = [];
        if (!okA) missing.push(`会员 A（${pair.a}）`);
        if (!okB) missing.push(`会员 B（${pair.b}）`);
        msg.textContent = `${missing.join('、')} 不存在或无法加载，请手动选择`;
      }
      pendingDatePair = null;
      return false;
    }

    selA.value = pair.a;
    selB.value = pair.b;
    updateDateCreateQuotaHint();
    if (msg) {
      msg.style.color = '#141414';
      msg.textContent = '已从「想了解意向」预填会员，请确认时间后创建派对';
    }
    pendingDatePair = null;
    return true;
  }

  function renderInterestsReturnBanner() {
    const p = new URLSearchParams(location.search);
    if (p.get('from') !== 'interests') return;
    const panel = document.getElementById('panel-dates');
    if (!panel || panel.querySelector('.mq-dates-from-interests')) return;
    const interestId = p.get('interestId') || '';
    const back = interestId
      ? `assessment-interests.html?highlight=${encodeURIComponent(interestId)}`
      : 'assessment-interests.html';
    const banner = document.createElement('div');
    banner.className = 'mq-dates-from-interests';
    banner.innerHTML = `<span>来自测评「想了解」意向</span><a href="${esc(back)}" class="link-btn">← 返回意向列表</a>`;
    panel.insertBefore(banner, panel.firstChild);
  }

  function navigateToDateSetup(memberAId, memberBId) {
    if (!memberAId || !memberBId) {
      alert('缺少会员信息，无法安排派对');
      return;
    }
    pendingDatePair = { a: memberAId, b: memberBId };
    switchTab('dates');
    applyPendingDatePair();
  }

  function applyPageRoute() {
    const p = new URLSearchParams(location.search);
    const tab = p.get('tab');
    if (tab === 'live') {
      switchTab('live');
      return;
    }
    if (tab === 'dates') {
      const dateA = p.get('dateA') || p.get('memberA');
      const dateB = p.get('dateB') || p.get('memberB');
      if (dateA && dateB) pendingDatePair = { a: dateA, b: dateB };
      switchTab('dates');
      applyPendingDatePair();
      return;
    }
    if (tab === 'benefits') {
      switchTab('benefits');
      return;
    }
    const wantsMembersTab = tab === 'members' || tab === 'pool';
    const wantsNoAssessment = p.get('filter') === 'noAssessment'
      || p.get('chip') === 'noAssessment'
      || p.get('assessed') === 'false'
      || p.get('assessed') === '0';
    if (wantsMembersTab || wantsNoAssessment) {
      switchTab('members');
      if (wantsNoAssessment || p.get('filter') || p.get('chip')) {
        MemberPool?.applyQueryFilter?.(p);
      }
    }
  }

  function isDateSoon(scheduledAt) {
    const diff = new Date(scheduledAt).getTime() - Date.now();
    return diff > 0 && diff <= REMINDER_WINDOW_MINUTES * 60000;
  }

  function formatCountdown(scheduledAt) {
    const diff = new Date(scheduledAt).getTime() - Date.now();
    if (diff <= 0) return '已开始';
    const mins = Math.floor(diff / 60000);
    if (mins < 60) return `${mins} 分钟后`;
    const hrs = Math.floor(mins / 60);
    const rm = mins % 60;
    return rm ? `${hrs} 小时 ${rm} 分后` : `${hrs} 小时后`;
  }

  function datesEmptyHtml(message) {
    const msg = message || '暂无符合条件的派对记录';
    return `
      <span class="mq-match-empty-ico" aria-hidden="true">📅</span>
      <p class="mq-match-empty-title">${esc(msg)}</p>
      <p class="hint">调整筛选条件，或点击上方「新建派对」创建记录</p>`;
  }

  function datesLoadingHtml() {
    const skeleton = () => `
      <div class="mq-match-skeleton-card" aria-hidden="true">
        <div class="mq-match-skeleton-score"></div>
        <div class="mq-match-skeleton-body">
          <div class="mq-match-skeleton-bar w80"></div>
          <div class="mq-match-skeleton-bar w60"></div>
        </div>
      </div>`;
    return `
      <div class="mq-match-loading-state" role="status" aria-live="polite">
        <div class="mq-match-loading-head">
          <span class="mq-match-refresh-spinner" aria-hidden="true"></span>
          <span class="mq-match-loading-text">加载派对列表…</span>
        </div>
      </div>
      ${skeleton()}${skeleton()}`;
  }

  function syncDateStatusChips(status) {
    document.querySelectorAll('#dateStatusChips .mq-chip-filter').forEach((chip) => {
      chip.classList.toggle('on', (chip.dataset.dateStatus || '') === (status || ''));
    });
  }

  function isDateActive(d) {
    return d.status !== 'cancelled' && d.status !== 'completed';
  }

  function getDateScheduleGroup(scheduledAt) {
    const when = new Date(scheduledAt);
    const now = new Date();
    const sod = (dt) => { const x = new Date(dt); x.setHours(0, 0, 0, 0); return x; };
    const today = sod(now);
    const whenDay = sod(when);
    if (whenDay < today) return '已过';
    const diffDays = Math.round((whenDay - today) / 86400000);
    if (diffDays === 0) return '今天';
    if (diffDays === 1) return '明天';
    const monday = sod(now);
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
    const sunday = new Date(monday);
    sunday.setDate(sunday.getDate() + 6);
    sunday.setHours(23, 59, 59, 999);
    if (when <= sunday) return '本周';
    return '以后';
  }

  const DATE_GROUP_ORDER = ['今天', '明天', '本周', '以后', '已过'];

  function dateCityLabel(d) {
    const a = d.memberA?.city || '';
    const b = d.memberB?.city || '';
    if (a && b && a !== b) return `${a} · ${b}`;
    return a || b || '—';
  }

  function dateCountdownHtml(d) {
    if (!isDateActive(d)) return '<span class="hint">—</span>';
    const diff = new Date(d.scheduledAt).getTime() - Date.now();
    if (diff <= 0) return '<span class="hint">已开始</span>';
    const within7d = diff <= 7 * 24 * 60 * 60000;
    if (!within7d) return '<span class="hint">—</span>';
    const urgent = isDateSoon(d.scheduledAt);
    return `<span class="mq-dates-countdown${urgent ? ' urgent' : ''}">⏳ ${esc(formatCountdown(d.scheduledAt))}</span>`;
  }

  function dateRowClass(d) {
    return isDateSoon(d.scheduledAt) && isDateActive(d) ? ' mq-dates-row-urgent' : '';
  }

  function getDatePageSize() {
    const sel = $('datePageSize');
    const n = parseInt(sel?.value, 10) || datePageSize;
    datePageSize = Math.min(100, Math.max(1, n));
    return datePageSize;
  }

  function scrollDatesListToTop() {
    const anchor = $('datePagination') || document.querySelector('.mq-dates-results-scroll');
    anchor?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  async function loadDateUrgentStrip() {
    try {
      const data = await ManageAPI.listUpcomingDates(REMINDER_WINDOW_MINUTES);
      renderDateUrgentStrip(data.dates || []);
    } catch (_) {
      renderDateUrgentStrip([]);
    }
  }

  function renderDateUrgentStrip(dates) {
    const strip = $('dateUrgentStrip');
    if (!strip) return;
    const urgent = (dates || []).filter((d) =>
      isDateSoon(d.scheduledAt) && isDateActive(d)
    );
    checkDateReminders(urgent);
    if (!urgent.length) {
      strip.classList.add('hidden');
      strip.innerHTML = '';
      return;
    }
    strip.classList.remove('hidden');
    strip.innerHTML = urgent.map((d) => `
      <span><strong>⏰ ${esc(formatCountdown(d.scheduledAt))}</strong>
        ${esc(d.memberA?.name)} ↔ ${esc(d.memberB?.name)}
        · ${new Date(d.scheduledAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}
      </span>
      <button type="button" class="mq-row-btn open-date-drawer" data-id="${esc(d.dateId)}">查看</button>`
    ).join('');
    strip.querySelectorAll('.open-date-drawer').forEach((btn) => {
      btn.addEventListener('click', () => openDateDrawer(btn.dataset.id));
    });
  }

  function checkDateReminders(dates) {
    const banner = $('dateReminderBanner');
    const urgent = (dates || []).filter(d =>
      isDateSoon(d.scheduledAt) && d.status !== 'cancelled' && d.status !== 'completed'
    );
    if (!urgent.length) {
      banner?.classList.add('hidden');
      if (banner) banner.innerHTML = '';
      return;
    }
    if (banner) {
      banner.classList.remove('hidden');
      banner.innerHTML = urgent.map(d => `
        <div class="mq-reminder-item">
          <strong>⏰ 即将开始</strong> ${esc(d.memberA?.name)} ↔ ${esc(d.memberB?.name)}
          · ${new Date(d.scheduledAt).toLocaleString('zh-CN')} · ${formatCountdown(d.scheduledAt)}
          <button type="button" class="mq-row-btn open-date-drawer" data-id="${esc(d.dateId)}">查看</button>
        </div>`).join('');
      banner.querySelectorAll('.open-date-drawer').forEach(btn => {
        btn.addEventListener('click', () => openDateDrawer(btn.dataset.id));
      });
    }
  }

  function startDateListPoll() {
    if (dateReminderTimer) clearInterval(dateReminderTimer);
    dateReminderTimer = setInterval(() => {
      if ($('manageMain').hidden) return;
      if (document.querySelector('.mq-tab.on')?.dataset.tab !== 'dates') return;
      if (dateListCache.length) renderDateList(dateListCache);
      loadDateUrgentStrip();
    }, 30000);
  }

  async function refreshAll() {
    const tasks = [];
    if (window.AdminPermissions?.canMemberManageTab?.('members')) tasks.push(loadMembers());
    if (window.AdminPermissions?.canMemberManageTab?.('dashboard')) tasks.push(loadDashboard());
    if (window.AdminPermissions?.canMemberManageTab?.('dates')) fillMemberSelects().catch(() => {});
    await Promise.all(tasks);
    MemberPool.applyDeepLink?.();
    if (document.querySelector('.mq-tab.on')?.dataset.tab === 'live') {
      refreshOnlineRegCount();
    }
  }

  function updateRegGateUI(enabled, registerUrl) {
    regGateEnabled = !!enabled;
    const badge = $('regGateBadge');
    const toggle = $('regGateToggle');
    const label = $('regGateLabel');
    const preview = $('regPreviewLink');
    if (badge) {
      badge.textContent = enabled ? '登记已开启' : '登记已关闭';
      badge.className = 'mq-reg-status-pill ' + (enabled ? 'on' : 'off');
    }
    if (toggle) toggle.checked = enabled;
    if (label) label.textContent = enabled ? '启用登记' : '停用登记';
    if (preview) {
      if (registerUrl) preview.href = registerUrl;
      preview.dataset.gateEnabled = enabled ? '1' : '0';
      preview.title = enabled ? '预览登记页（已开启）' : '登记已关闭：客户打开后将看到关闭页';
    }
  }

  async function renderRegQr(registerUrl) {
    const canvas = $('regQrCanvas');
    const urlEl = $('regQrUrl');
    const msg = $('regGateMsg');
    if (!canvas) return;
    if (!registerUrl) {
      if (urlEl) urlEl.textContent = '—';
      return;
    }
    currentRegisterUrl = registerUrl;
    if (urlEl) urlEl.textContent = registerUrl;
    if (msg) msg.textContent = '';
    const size = 220;
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, size, size);

    async function drawFromServer() {
      const src = MemberAPI.getRegisterQrImageUrl(size, registerUrl);
      if (!src) throw new Error('无法生成二维码');
      const img = new Image();
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = () => reject(new Error('二维码加载失败'));
        img.src = src;
      });
      ctx.drawImage(img, 0, 0, size, size);
    }

    async function drawFromClient() {
      if (typeof QRCode === 'undefined' || !QRCode.toCanvas) {
        throw new Error('本地二维码库不可用');
      }
      await QRCode.toCanvas(canvas, registerUrl, {
        width: size,
        margin: 2,
        color: { dark: '#111111', light: '#ffffff' },
      });
    }

    try {
      await drawFromServer();
    } catch (_) {
      try {
        await drawFromClient();
      } catch (e) {
        if (msg) msg.textContent = e.message || '二维码生成失败';
      }
    }
  }

  function isLegacyPinAdmin() {
    const admin = AdminAuthSession?.getUser?.();
    return admin?.adminId === 'legacy-pin';
  }

  async function loadRegisterGate() {
    const seq = ++regGateLoadSeq;
    const msg = $('regGateMsg');
    const toggle = $('regGateToggle');
    const adminHint = $('regQrAdminHint');
    if (toggle) toggle.disabled = true;
    if (isLegacyPinAdmin()) {
      if (adminHint) {
        adminHint.hidden = false;
        adminHint.textContent = '请使用账号密码登录，才能生成专属登记链接';
      }
      updateRegGateUI(false, '');
      if (msg) {
        msg.style.color = '#dc2626';
        msg.textContent = 'PIN 登录无法管理登记链接，请退出后使用账号密码登录';
      }
      if (seq === regGateLoadSeq && toggle) toggle.disabled = true;
      return;
    }
    try {
      const status = await ManageAPI.getRegisterGate();
      if (seq !== regGateLoadSeq) return;
      const enabled = pickRegistrationEnabled(status);
      const url = pickRegisterUrl(status);
      const adminName = status.adminName
        || AdminAuthSession?.getUser?.()?.displayName
        || AdminAuthSession?.getUser?.()?.username
        || status.ref
        || '';
      if (adminHint) {
        adminHint.hidden = true;
        adminHint.textContent = '';
      }
      updateRegGateUI(enabled, url);
      if (url) {
        await renderRegQr(url);
      } else if ($('regQrCanvas')) {
        const ctx = $('regQrCanvas').getContext('2d');
        ctx?.clearRect(0, 0, 220, 220);
      }
      if (!url && msg) {
        msg.style.color = '#dc2626';
        msg.textContent = '未获取登记链接，请检查 backend 的 PUBLIC_BASE_URL 配置';
      } else if (msg && !regGateBusy) {
        msg.style.color = '#141414';
        msg.textContent = enabled
          ? '客户仅可通过您的专属链接登记'
          : '您的登记链接已关闭，客户扫码将无法提交';
      }
      await refreshOnlineRegCount();
    } catch (e) {
      if (seq !== regGateLoadSeq) return;
      if (msg) {
        msg.style.color = '#dc2626';
        msg.textContent = e.message || '加载登记链接失败';
      }
      updateRegGateUI(regGateEnabled, currentRegisterUrl || '');
    } finally {
      if (seq === regGateLoadSeq && toggle) toggle.disabled = isLegacyPinAdmin();
    }
  }

  async function refreshOnlineRegCount() {
    const el = $('regOnlineCount');
    if (!el) return;
    try {
      const s = await ManageAPI.getMemberSummary();
      const n = s.myNewToday != null ? s.myNewToday : s.newToday;
      el.innerHTML = `今日新登记：<strong>${esc(n)}</strong> 人（您的链接与现场录入）`;
    } catch (_) {
      el.innerHTML = '今日新登记：—';
    }
  }

  async function loadMembershipConfig() {
    const tierEl = $('cfgTier');
    const hintEl = $('cfgTierPresetHint');
    if (!tierEl) return;
    try {
      const [cfg, sys] = await Promise.all([
        ManageAPI.getRegisterConfig().catch(() => MemberAPI.fetchConfig()),
        ManageAPI.getMemberSystem().catch(() => null),
      ]);
      const tiers = sys?.tiers || ['体验会员', '正式会员', '年度会员', 'VIP会员'];
      const defs = sys?.tierDefinitions || [];
      tierEl.innerHTML = tiers.map((t) =>
        `<option value="${t}">${t}</option>`).join('');
      tierEl.value = cfg.defaultTier || tiers[0] || '体验会员';
      const updateHint = () => {
        const def = defs.find((d) => d.name === tierEl.value);
        if (hintEl) {
          hintEl.textContent = def
            ? `${def.membershipDays} 天 · ${def.dateQuota} 次派对`
            : '请在「会员权益」页维护等级预设';
        }
      };
      tierEl.removeEventListener('change', tierEl._mqTierHint);
      tierEl._mqTierHint = updateHint;
      tierEl.addEventListener('change', updateHint);
      updateHint();
    } catch (_) {}
  }

  async function saveMembershipConfig() {
    const msg = $('cfgMsg');
    const tierEl = $('cfgTier');
    if (!tierEl) return;
    if (msg) msg.textContent = '保存中…';
    try {
      const admin = AdminAuthSession?.getUser?.();
      if (admin?.adminId && admin.adminId !== 'legacy-pin') {
        const json = await ManageAPI.saveRegisterConfig({
          defaultTier: tierEl.value.trim(),
        });
        if (msg) msg.textContent = '✓ 您的默认登记等级已保存';
        return json;
      }
      const base = MemberAPI.getBase();
      const res = await fetch(`${base}/api/members/config`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...AdminAuthSession.getAuthHeaders(),
        },
        body: JSON.stringify({
          defaultTier: tierEl.value.trim(),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || '保存失败');
      if (msg) msg.textContent = '✓ 默认登记等级已保存';
    } catch (e) {
      if (msg) msg.textContent = e.message;
    }
  }

  $('btnSaveCfg')?.addEventListener('click', saveMembershipConfig);

  window.refreshMembershipConfig = loadMembershipConfig;

  $('regGateToggle')?.addEventListener('change', async (ev) => {
    const toggle = ev.target;
    if (isLegacyPinAdmin()) {
      toggle.checked = false;
      return;
    }
    if (regGateBusy) {
      toggle.checked = regGateEnabled;
      return;
    }
    const want = toggle.checked;
    regGateBusy = true;
    toggle.disabled = true;
    const msg = $('regGateMsg');
    if (msg) msg.textContent = '保存中…';
    try {
      const out = await ManageAPI.setRegisterGate(want);
      const enabled = pickRegistrationEnabled(out);
      const url = pickRegisterUrl(out) || currentRegisterUrl;
      updateRegGateUI(enabled, url);
      if (url) await renderRegQr(url);
      if (msg) {
        msg.style.color = '#141414';
        msg.textContent = enabled
          ? '✓ 您的专属登记链接已开启'
          : '✓ 您的专属登记链接已关闭';
      }
    } catch (e) {
      updateRegGateUI(regGateEnabled, currentRegisterUrl);
      if (msg) {
        msg.style.color = '#dc2626';
        msg.textContent = e.message;
      }
    } finally {
      toggle.disabled = isLegacyPinAdmin();
      regGateBusy = false;
    }
  });

  $('btnDownloadRegQr')?.addEventListener('click', () => {
    const canvas = $('regQrCanvas');
    if (!canvas) return;
    const a = document.createElement('a');
    a.download = '煤球-客户登记二维码.png';
    a.href = canvas.toDataURL('image/png');
    a.click();
  });

  $('btnCopyRegUrl')?.addEventListener('click', async () => {
    const url = currentRegisterUrl || $('regQrUrl')?.textContent?.trim();
    const msg = $('regGateMsg');
    if (!url || url === '—') {
      if (msg) {
        msg.style.color = '#dc2626';
        msg.textContent = '登记链接尚未加载，请稍候或刷新页面';
      }
      return;
    }
    const ok = await copyText(url);
    if (msg) {
      msg.style.color = ok ? '#141414' : '#dc2626';
      msg.textContent = ok ? '✓ 链接已复制' : '复制失败，请手动复制下方链接';
    }
    if (!ok) prompt('复制登记链接：', url);
  });

  function getInterestsSeenAt() {
    return localStorage.getItem(INTERESTS_SEEN_KEY) || '';
  }

  function markInterestsSeen() {
    localStorage.setItem(INTERESTS_SEEN_KEY, new Date().toISOString());
    updateInterestBadges(0, null);
  }

  function getSuggestionsSeenAt() {
    return localStorage.getItem(SUGGESTIONS_SEEN_KEY) || '';
  }

  function markSuggestionsSeen() {
    localStorage.setItem(SUGGESTIONS_SEEN_KEY, new Date().toISOString());
    updateSuggestionBadges(0, null);
  }

  function updateInterestBadges(newCount, pendingTotal) {
    const showNew = newCount > 0;
    const showPending = pendingTotal > 0;
    ['badgeNavInterests', 'badgeQuickInterests'].forEach((id) => {
      const el = $(id);
      if (!el) return;
      if (showNew) {
        el.textContent = newCount > 99 ? '99+' : String(newCount);
        el.classList.remove('hidden', 'mq-badge-dot');
        el.classList.add('mq-badge-pulse');
      } else if (showPending) {
        el.textContent = '';
        el.classList.remove('hidden', 'mq-badge-pulse');
        el.classList.add('mq-badge-dot');
      } else {
        el.classList.add('hidden');
        el.classList.remove('mq-badge-dot', 'mq-badge-pulse');
      }
    });
    const kpiBadge = $('badgeKpiInterests');
    if (kpiBadge) {
      if (showNew) {
        kpiBadge.textContent = newCount > 99 ? '99+' : String(newCount);
        kpiBadge.classList.remove('hidden');
        kpiBadge.classList.add('mq-badge-pulse');
      } else {
        kpiBadge.classList.add('hidden');
        kpiBadge.classList.remove('mq-badge-pulse');
      }
    }
    const card = $('kpiInterestsCard');
    if (card) card.classList.toggle('has-new', showNew);
  }

  function updateSuggestionBadges(newCount, pendingTotal) {
    const showNew = newCount > 0;
    const chipBadge = $('badgeDashSuggestionsChip');
    if (chipBadge) {
      if (showNew) {
        chipBadge.textContent = newCount > 99 ? '99+' : String(newCount);
        chipBadge.classList.remove('hidden');
        chipBadge.classList.add('mq-badge-pulse');
      } else if ((pendingTotal ?? 0) > 0) {
        chipBadge.textContent = String(pendingTotal);
        chipBadge.classList.remove('hidden', 'mq-badge-pulse');
      } else {
        chipBadge.classList.add('hidden');
        chipBadge.classList.remove('mq-badge-pulse');
      }
    }
  }

  async function openPendingSuggestionFromDash(markSeen) {
    if (markSeen) markSuggestionsSeen();
    try {
      const data = await ManageAPI.listAppSuggestions({ status: 'new', limit: 1 });
      const first = data.items?.[0];
      switchTab('members');
      if (first?.memberId) {
        MemberPool?.openMember?.(first.memberId, 'feedback');
      }
    } catch (_) {
      switchTab('members');
    }
  }

  function renderDashBar(label, value, max, extraClass, dashAction) {
    const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
    const clickable = dashAction ? ' mq-dash-bar-clickable' : '';
    const actionAttr = dashAction ? ` data-dash-action="${dashAction}" role="button" tabindex="0"` : '';
    return `<div class="mq-dash-bar-row${clickable}"${actionAttr}>
      <div class="mq-dash-bar-label"><span>${esc(label)}</span><strong>${value}</strong></div>
      <div class="mq-dash-bar-track"><div class="mq-dash-bar-fill ${extraClass || ''}" style="width:${pct}%"></div></div>
    </div>`;
  }

  function bindDashBarActions(container, handler) {
    if (!container) return;
    container.querySelectorAll('[data-dash-action]').forEach((row) => {
      const run = () => handler(row.dataset.dashAction);
      row.addEventListener('click', run);
      row.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          run();
        }
      });
    });
  }

  function renderDashAssessRing(pct) {
    const ring = $('dashAssessRing');
    if (!ring) return;
    const p = Math.min(100, Math.max(0, Number(pct) || 0));
    ring.innerHTML = `<div class="mq-dash-ring" style="--pct:${p}" role="img" aria-label="测评完成率 ${p}%"><div class="mq-dash-ring-inner"><span class="mq-dash-ring-val">${p}%</span><small>测评率</small></div></div>`;
  }

  function renderDashCharts(s) {
    const memberEl = $('dashMemberBars');
    const assessEl = $('dashAssessBar');
    const growthEl = $('dashGrowthBars');
    const dateStatusEl = $('dashDateStatusBars');
    const foot = $('dashFootStats');
    renderDashAssessRing(s.assessmentRate ?? 0);
    if (memberEl) {
      const maxMem = Math.max(s.total, 1);
      let tierBars = '';
      const byTier = s.byTier || {};
      const tierOrder = ['体验会员', '正式会员', '年度会员', 'VIP会员'];
      for (const t of tierOrder) {
        const n = byTier[t] ?? 0;
        if (n > 0) {
          tierBars += renderDashBar(t, n, maxMem, 'fill-tier', `tier-${t}`);
        }
      }
      memberEl.innerHTML =
        renderDashBar('有效会员', s.active, maxMem, 'fill-active') +
        renderDashBar('已过期', s.expired, maxMem, 'fill-expired') +
        renderDashBar('今日新增', s.newToday, Math.max(s.newWeek, s.newToday, 1), 'fill-today') +
        tierBars;
      bindDashBarActions(memberEl, (action) => {
        if (action && action.startsWith('tier-')) {
          switchTab('members');
          const tier = action.slice(5);
          MemberPool?.setChipFilter?.('all');
          const tierSel = $('fTier');
          if (tierSel) {
            tierSel.value = tier;
            tierSel.dispatchEvent(new Event('change'));
          }
        }
      });
    }
    if (growthEl) {
      const maxGrow = Math.max(s.newWeek, s.newToday, 1);
      growthEl.innerHTML =
        renderDashBar('本周新增', s.newWeek ?? 0, maxGrow, 'fill-week') +
        renderDashBar('今日新增', s.newToday ?? 0, maxGrow, 'fill-today') +
        renderDashBar('7 日内将过期', s.expiringSoon ?? 0, Math.max(s.active, 1), 'fill-pink');
    }
    if (dateStatusEl) {
      const maxDates = Math.max(s.datesTotal ?? 0, 1);
      dateStatusEl.innerHTML =
        renderDashBar('待确认', s.datesPlanned ?? 0, maxDates, 'fill-planned') +
        renderDashBar('已确认', s.datesConfirmed ?? 0, maxDates, 'fill-confirmed') +
        renderDashBar('已完成', s.datesCompleted ?? 0, maxDates, 'fill-done');
    }
    if (assessEl) {
      const assessed = s.assessedCount ?? 0;
      const pending = Math.max(0, (s.total ?? 0) - assessed);
      assessEl.innerHTML =
        renderDashBar('已完成测评', assessed, Math.max(s.total, 1), 'fill-assess') +
        renderDashBar('未测评', pending, Math.max(s.total, 1), 'fill-muted', pending > 0 ? 'unassessed' : '');
      bindDashBarActions(assessEl, (action) => {
        if (action === 'unassessed') goToUnassessedMembers();
      });
    }
    const assessRing = $('dashAssessRing');
    if (assessRing && (s.total ?? 0) - (s.assessedCount ?? 0) > 0) {
      assessRing.style.cursor = 'pointer';
      assessRing.title = '查看未测评会员';
      assessRing.onclick = () => goToUnassessedMembers();
    } else if (assessRing) {
      assessRing.style.cursor = '';
      assessRing.title = '';
      assessRing.onclick = null;
    }
    if (foot) {
      const urgent = s.datesUrgent ?? 0;
      foot.textContent = `累计派对 ${s.datesTotal ?? 0} 场 · 7 日内 ${s.datesUpcoming ?? 0} 场待进行` +
        (urgent > 0 ? ` · ${urgent} 场 30 分钟内开始` : '');
    }
  }

  function renderDashHero(s, newInterestCount, newSuggestionCount) {
    const el = $('dashHeroSub');
    if (!el) return;
    const parts = [];
    if ((s.newToday ?? 0) > 0) parts.push(`今日新登记 ${s.newToday} 人`);
    if (newInterestCount > 0) parts.push(`测评想了解新增 ${newInterestCount} 条`);
    if (newSuggestionCount > 0) parts.push(`用户反馈新增 ${newSuggestionCount} 条`);
    else if ((s.pendingSuggestions ?? 0) > 0) parts.push(`待阅反馈 ${s.pendingSuggestions} 条`);
    if ((s.datesUrgent ?? 0) > 0) parts.push(`${s.datesUrgent} 场派对即将开始`);
    else if ((s.datesUpcoming ?? 0) > 0) parts.push(`7 日内 ${s.datesUpcoming} 场派对待安排跟进`);
    if ((s.expiringSoon ?? 0) > 0) parts.push(`${s.expiringSoon} 位会员即将过期`);
    el.textContent = parts.length
      ? parts.join(' · ')
      : '一切平稳，煤球替你守望着会员与派对动态 ✦';
  }

  function renderDashInsights(s, newInterestCount, newSuggestionCount) {
    const el = $('dashInsights');
    if (!el) return;
    const chips = [];
    if (newInterestCount > 0) {
      chips.push({ cls: 'alert', ico: '💫', text: `新增想了解 ${newInterestCount}`, action: () => { markInterestsSeen(); (window.AdminEmbed?.navigate || ((u) => { location.href = u; }))('assessment-interests.html'); } });
    } else if ((s.pendingInterests ?? 0) > 0) {
      chips.push({ cls: 'warn', ico: '💫', text: `待处理想了解 ${s.pendingInterests}`, action: () => { (window.AdminEmbed?.navigate || ((u) => { location.href = u; }))('assessment-interests.html'); } });
    }
    if (newSuggestionCount > 0) {
      chips.push({ cls: 'alert', ico: '💌', text: `新增用户反馈 ${newSuggestionCount}`, badge: newSuggestionCount, action: () => openPendingSuggestionFromDash(true) });
    } else if ((s.pendingSuggestions ?? 0) > 0) {
      chips.push({ cls: 'warn', ico: '💌', text: `待阅反馈 ${s.pendingSuggestions}`, badge: s.pendingSuggestions, action: () => openPendingSuggestionFromDash(false) });
    }
    if ((s.datesUrgent ?? 0) > 0) {
      chips.push({ cls: 'alert', ico: '⏰', text: `${s.datesUrgent} 场派对 30 分钟内`, action: () => switchTab('dates') });
    } else if ((s.datesUpcoming ?? 0) > 0) {
      chips.push({ cls: 'warn', ico: '📅', text: `7 日内 ${s.datesUpcoming} 场派对`, action: () => switchTab('dates') });
    }
    if ((s.expiringSoon ?? 0) > 0) {
      chips.push({ cls: 'warn', ico: '⚠️', text: `${s.expiringSoon} 人即将过期`, action: () => { switchTab('members'); MemberPool?.setChipFilter?.('expiring'); } });
    }
    if ((s.newToday ?? 0) > 0) {
      chips.push({ cls: '', ico: '✨', text: `今日 +${s.newToday} 新会员`, action: () => { switchTab('members'); MemberPool?.setChipFilter?.('today'); } });
    }
    const unassessedInsight = Math.max(0, (s.total ?? 0) - (s.assessedCount ?? 0));
    if (unassessedInsight > 0) {
      chips.push({ cls: 'warn', ico: '📋', text: `${unassessedInsight} 人未完成测评`, action: () => goToUnassessedMembers() });
    }
    if (!chips.length) {
      el.innerHTML = '<span class="mq-dash-insight warn"><span class="ico">✦</span> 暂无紧急待办，继续保持</span>';
      return;
    }
    el.innerHTML = chips.map((c, i) => {
      const badgeHtml = c.badge != null
        ? `<span class="mq-badge mq-badge-pink mq-dash-insight-badge${c.cls === 'alert' ? ' mq-badge-pulse' : ''}" id="badgeDashSuggestionsChip">${c.badge > 99 ? '99+' : c.badge}</span>`
        : '';
      return `<button type="button" class="mq-dash-insight ${c.cls}" data-insight="${i}"><span class="ico">${c.ico}</span>${esc(c.text)}${badgeHtml}</button>`;
    }).join('');
    el.querySelectorAll('[data-insight]').forEach((btn) => {
      const idx = parseInt(btn.dataset.insight, 10);
      btn.addEventListener('click', () => chips[idx]?.action?.());
    });
  }

  function renderDashSticky(s, newInterestCount, newSuggestionCount) {
    const bar = $('dashSticky');
    const text = $('dashStickyText');
    if (!bar || !text) return;
    const alerts = (newInterestCount > 0 ? 1 : 0) + (newSuggestionCount > 0 ? 1 : 0) + (s.datesUrgent ?? 0) + ((s.expiringSoon ?? 0) > 0 ? 1 : 0);
    if (alerts === 0 && (s.pendingInterests ?? 0) === 0 && (s.pendingSuggestions ?? 0) === 0 && (s.datesUpcoming ?? 0) === 0) {
      bar.hidden = true;
      return;
    }
    bar.hidden = false;
    const bits = [];
    if (newInterestCount > 0) bits.push(`想了解 +${newInterestCount}`);
    if (newSuggestionCount > 0) bits.push(`反馈 +${newSuggestionCount}`);
    else if ((s.pendingSuggestions ?? 0) > 0) bits.push(`反馈 ${s.pendingSuggestions}`);
    if ((s.datesUrgent ?? 0) > 0) bits.push(`派对急 ${s.datesUrgent}`);
    else if ((s.datesUpcoming ?? 0) > 0) bits.push(`派对 ${s.datesUpcoming}`);
    if ((s.expiringSoon ?? 0) > 0) bits.push(`将过期 ${s.expiringSoon}`);
    text.textContent = bits.join(' · ') || '有待跟进事项';
  }

  function renderDashTodo(s, newInterestCount, newSuggestionCount) {
    const el = $('dashTodoList');
    if (!el) return;
    const items = [];
    if (newInterestCount > 0 || (s.pendingInterests ?? 0) > 0) {
      items.push({
        high: newInterestCount > 0,
        pri: newInterestCount > 0 ? '急' : '待',
        text: newInterestCount > 0
          ? `处理 ${newInterestCount} 条新增测评想了解`
          : `跟进 ${s.pendingInterests} 条待处理想了解`,
        action: () => { if (newInterestCount > 0) markInterestsSeen(); (window.AdminEmbed?.navigate || ((u) => { location.href = u; }))('assessment-interests.html'); },
      });
    }
    if (newSuggestionCount > 0 || (s.pendingSuggestions ?? 0) > 0) {
      items.push({
        high: newSuggestionCount > 0,
        pri: newSuggestionCount > 0 ? '急' : '馈',
        text: newSuggestionCount > 0
          ? `查看 ${newSuggestionCount} 条新增用户反馈`
          : `跟进 ${s.pendingSuggestions} 条待阅反馈`,
        action: () => openPendingSuggestionFromDash(newSuggestionCount > 0),
      });
    }
    if ((s.datesUrgent ?? 0) > 0) {
      items.push({ high: true, pri: '急', text: `确认 ${s.datesUrgent} 场即将开始的派对`, action: () => switchTab('dates') });
    } else if ((s.datesUpcoming ?? 0) > 0) {
      items.push({ high: false, pri: '约', text: `查看 7 日内 ${s.datesUpcoming} 场派对安排`, action: () => switchTab('dates') });
    }
    if ((s.expiringSoon ?? 0) > 0) {
      items.push({ high: false, pri: '期', text: `联系 ${s.expiringSoon} 位即将过期会员续期`, action: () => { switchTab('members'); MemberPool?.setChipFilter?.('expiring'); } });
    }
    const unassessed = Math.max(0, (s.total ?? 0) - (s.assessedCount ?? 0));
    if (unassessed > 0 && (s.assessmentRate ?? 100) < 80) {
      items.push({ high: false, pri: '测', text: `${unassessed} 人尚未完成煤球测评`, action: () => goToUnassessedMembers() });
    }
    if (!items.length) {
      el.innerHTML = '<li class="hint" style="list-style:none">暂无待办，运营状态良好</li>';
      return;
    }
    el.innerHTML = items.slice(0, 5).map((it, i) =>
      `<li><button type="button" class="mq-dash-todo-item ${it.high ? 'high' : ''}" data-todo="${i}"><span class="mq-dash-todo-pri">${esc(it.pri)}</span><span class="mq-dash-todo-text">${esc(it.text)}</span><span class="mq-dash-todo-go" aria-hidden="true">→</span></button></li>`
    ).join('');
    el.querySelectorAll('[data-todo]').forEach((btn) => {
      const idx = parseInt(btn.dataset.todo, 10);
      btn.addEventListener('click', () => items[idx]?.action?.());
    });
  }

  function updateDatesQuickBadge(s) {
    const badge = $('badgeQuickDates');
    const tabBadge = $('badgeTabDates');
    const card = $('kpiDatesCard');
    const sub = $('kpiDatesSub');
    const urgent = (s.datesUrgent ?? 0) > 0;
    const upcoming = (s.datesUpcoming ?? 0) > 0;
    const applyTabBadge = (el) => {
      if (!el) return;
      if (urgent) {
        el.textContent = String(s.datesUrgent);
        el.classList.remove('hidden', 'mq-badge-dot');
        el.classList.add('mq-badge-pulse');
      } else if (upcoming) {
        el.textContent = '';
        el.classList.remove('hidden', 'mq-badge-pulse');
        el.classList.add('mq-badge-dot');
      } else {
        el.classList.add('hidden');
        el.classList.remove('mq-badge-dot', 'mq-badge-pulse');
      }
    };
    applyTabBadge(badge);
    applyTabBadge(tabBadge);
    if (card) {
      card.classList.toggle('has-alert', upcoming);
      card.classList.toggle('has-urgent', urgent);
    }
    if (sub) {
      if (urgent) sub.textContent = `${s.datesUrgent} 场 30 分钟内`;
      else if (upcoming) sub.textContent = `未来 7 天内 ${s.datesUpcoming} 场`;
      else sub.textContent = '未来 7 天内';
    }
  }

  function startOfLocalDay(dt) {
    const x = new Date(dt);
    x.setHours(0, 0, 0, 0);
    return x;
  }

  /** Calendar days from today (local), not ceil(ms/86400000). */
  function calendarDaysUntil(iso) {
    const whenDay = startOfLocalDay(new Date(iso));
    const today = startOfLocalDay(new Date());
    return Math.round((whenDay - today) / 86400000);
  }

  function dashDayLabel(scheduledAt) {
    const calDays = calendarDaysUntil(scheduledAt);
    if (calDays <= 0) return '今天';
    if (calDays === 1) return '明天';
    return `${calDays} 天后`;
  }

  function renderDashDateReminder(d) {
    const soon = isDateSoon(d.scheduledAt);
    const calDays = calendarDaysUntil(d.scheduledAt);
    const diff = new Date(d.scheduledAt).getTime() - Date.now();
    const dayLabel = dashDayLabel(d.scheduledAt);
    const statusKey = d.status === 'confirmed' ? 'confirmed' : d.status === 'planned' ? 'planned' : 'other';
    const statusLabel = d.status === 'confirmed' ? '已确认' : d.status === 'planned' ? '待确认' : esc(d.status || '');
    const urgency = soon ? 'urgent' : calDays <= 0 ? 'today' : calDays === 1 ? 'soon' : '';
    const showCountdown = diff > 0 && (soon || calDays === 0);
    const countdown = showCountdown
      ? `<span class="mq-dash-countdown-pill">⏳ ${esc(formatCountdown(d.scheduledAt))}</span>`
      : '';
    return `<article class="mq-dash-reminder ${urgency}">
      <span class="mq-dash-reminder-accent" aria-hidden="true"></span>
      <div class="mq-dash-reminder-body">
        <div class="mq-dash-reminder-main">
          <strong class="mq-dash-reminder-names">${esc(d.memberA?.name)} ↔ ${esc(d.memberB?.name)}</strong>
          <span class="mq-dash-reminder-tags">
            <span class="mq-dash-reminder-tag mq-dash-reminder-tag--day">${esc(dayLabel)}</span>
            <span class="mq-dash-reminder-tag mq-dash-reminder-tag--${statusKey}">${statusLabel}</span>
            ${countdown}
          </span>
        </div>
        <p class="mq-dash-reminder-meta">${new Date(d.scheduledAt).toLocaleString('zh-CN')} · ${esc(d.location || '地点待定')}</p>
        <button type="button" class="mq-dash-reminder-btn open-date-drawer" data-id="${esc(d.dateId)}">详情</button>
      </div>
    </article>`;
  }

  function renderDashDateRemindersEl(el, dates) {
    if (!el) return;
    const filtered = (dates || []).filter((d) =>
      d.status !== 'cancelled' && d.status !== 'completed'
    ).sort((a, b) => new Date(a.scheduledAt) - new Date(b.scheduledAt));
    if (!filtered.length) {
      el.innerHTML = '<p class="hint">未来 7 天暂无待进行派对</p>';
      return;
    }
    el.innerHTML = filtered.slice(0, 8).map(renderDashDateReminder).join('');
    el.querySelectorAll('.open-date-drawer').forEach((btn) => {
      btn.addEventListener('click', () => openDateDrawer(btn.dataset.id));
    });
  }

  async function loadDashDateReminders(preloaded) {
    const el = $('dashDateReminders');
    if (!el) return;
    try {
      const data = preloaded || await ManageAPI.listUpcomingDates(DASH_DATE_WINDOW_MINUTES, { lite: 1, limit: 8 });
      renderDashDateRemindersEl(el, data.dates);
    } catch (e) {
      el.innerHTML = `<p class="error">${esc(e.message)}</p>`;
    }
  }

  async function loadInterestBadges(pendingTotal) {
    const since = getInterestsSeenAt();
    let newCount = 0;
    try {
      const data = await ManageAPI.listAssessmentMatchInterests({
        status: 'pending',
        since: since || undefined,
        pageSize: 1,
      });
      if (since) {
        newCount = data.total ?? 0;
      } else {
        newCount = data.pendingTotal ?? pendingTotal ?? 0;
      }
    } catch (_) {
      newCount = 0;
    }
    updateInterestBadges(newCount, pendingTotal ?? 0);
    const sub = $('kpiNewInterestsSub');
    if (sub) {
      if (newCount > 0) sub.textContent = `新增 ${newCount} 条待处理`;
      else if ((pendingTotal ?? 0) > 0) sub.textContent = '有待跟进记录';
      else sub.textContent = '暂无待处理';
    }
    return newCount;
  }

  async function loadSuggestionBadges(pendingTotal) {
    const since = getSuggestionsSeenAt();
    let newCount = 0;
    try {
      const data = await ManageAPI.listAppSuggestions({
        status: 'new',
        since: since || undefined,
        limit: 1,
      });
      if (since) {
        newCount = data.total ?? 0;
      } else {
        newCount = data.pendingTotal ?? pendingTotal ?? 0;
      }
    } catch (_) {
      newCount = 0;
    }
    return newCount;
  }

  let dashReminderRefreshTimer = null;

  function startDashReminderRefresh() {
    if (dashReminderRefreshTimer) clearInterval(dashReminderRefreshTimer);
    dashReminderRefreshTimer = setInterval(() => {
      if (!$('manageMain')?.hidden && document.querySelector('.mq-tab.on')?.dataset.tab === 'dashboard') {
        loadDashDateReminders();
      }
    }, 60000);
  }

  async function loadDashboard() {
    try {
      const sinceInterests = getInterestsSeenAt();
      const sinceSuggestions = getSuggestionsSeenAt();
      const [s, dateData, recent, interestData, suggestionData] = await Promise.all([
        ManageAPI.getStats(),
        ManageAPI.listUpcomingDates(DASH_DATE_WINDOW_MINUTES, { lite: 1, limit: 8 }),
        ManageAPI.getRecent(null, 5).catch(() => ({ members: [] })),
        ManageAPI.listAssessmentMatchInterests({
          status: 'pending',
          since: sinceInterests || undefined,
          pageSize: 1,
        }).catch(() => ({})),
        ManageAPI.listAppSuggestions({
          status: 'new',
          since: sinceSuggestions || undefined,
          limit: 1,
        }).catch(() => ({})),
      ]);
      if ($('kpiTotal')) $('kpiTotal').textContent = s.total;
      if ($('kpiActiveSub')) $('kpiActiveSub').textContent = `有效 ${s.active} · 过期 ${s.expired}`;
      if ($('kpiPendingInterests')) $('kpiPendingInterests').textContent = s.pendingInterests ?? 0;
      if ($('kpiPendingProfileReviews')) $('kpiPendingProfileReviews').textContent = s.pendingProfileReviews ?? 0;
      const profileReviewCard = $('kpiProfileReviewCard');
      if (profileReviewCard) {
        const n = s.pendingProfileReviews ?? 0;
        profileReviewCard.classList.toggle('has-pending', n > 0);
        profileReviewCard.disabled = n === 0;
      }
      if ($('kpiUpcoming')) $('kpiUpcoming').textContent = s.datesUpcoming ?? 0;
      if ($('kpiWeekNew')) $('kpiWeekNew').textContent = s.newWeek ?? 0;
      if ($('kpiTodaySub')) $('kpiTodaySub').textContent = `今日 +${s.newToday ?? 0}`;
      if ($('kpiAssessmentPct')) $('kpiAssessmentPct').textContent = s.assessmentRate ?? 0;
      if ($('kpiAssessedSub')) {
        const unassessed = Math.max(0, (s.total ?? 0) - (s.assessedCount ?? 0));
        $('kpiAssessedSub').textContent = unassessed > 0
          ? `${s.assessedCount ?? 0} 人已测评 · ${unassessed} 人未测评`
          : `${s.assessedCount ?? 0} 人已测评`;
      }
      const assessCard = $('kpiAssessmentCard');
      if (assessCard) {
        const pending = Math.max(0, (s.total ?? 0) - (s.assessedCount ?? 0));
        assessCard.classList.toggle('has-pending', pending > 0);
        assessCard.disabled = pending === 0;
      }
      updateDatesQuickBadge(s);
      renderDashCharts(s);

      let newCount = 0;
      if (sinceInterests) newCount = interestData.total ?? 0;
      else newCount = interestData.pendingTotal ?? s.pendingInterests ?? 0;
      updateInterestBadges(newCount, s.pendingInterests ?? 0);
      const sub = $('kpiNewInterestsSub');
      if (sub) {
        if (newCount > 0) sub.textContent = `新增 ${newCount} 条待处理`;
        else if ((s.pendingInterests ?? 0) > 0) sub.textContent = '有待跟进记录';
        else sub.textContent = '暂无待处理';
      }

      let newSuggestionCount = 0;
      if (sinceSuggestions) newSuggestionCount = suggestionData.total ?? 0;
      else newSuggestionCount = suggestionData.pendingTotal ?? s.pendingSuggestions ?? 0;

      renderDashDateRemindersEl($('dashDateReminders'), dateData.dates);
      renderDashHero(s, newCount, newSuggestionCount);
      renderDashInsights(s, newCount, newSuggestionCount);
      updateSuggestionBadges(newSuggestionCount, s.pendingSuggestions);
      renderDashSticky(s, newCount, newSuggestionCount);
      renderDashTodo(s, newCount, newSuggestionCount);
      startDashReminderRefresh();

      const el = $('dashRecent');
      if (!recent.members?.length) {
        if (el) el.innerHTML = '<p class="hint">暂无登记</p>';
        return;
      }
      if (el) el.innerHTML = recent.members.slice(0, 5).map(renderFeedItem).join('');
    } catch (e) {
      if ($('dashRecent')) $('dashRecent').innerHTML = `<p class="error">${esc(e.message)}</p>`;
    }
  }

  function renderFeedGender(gender) {
    const g = String(gender || '').trim();
    if (g === '男') return '<span class="mq-feed-gender mq-feed-gender--m">男</span>';
    if (g === '女') return '<span class="mq-feed-gender mq-feed-gender--f">女</span>';
    return '<span class="mq-feed-gender mq-feed-gender--u">—</span>';
  }

  function renderFeedItem(m, opts = {}) {
    const p = m.profile || {};
    const src = MemberAPI.formatMemberSourceLabel
      ? MemberAPI.formatMemberSourceLabel(m.meta)
      : (m.meta?.source || '登记');
    const seq = opts.seq != null ? opts.seq : '';
    const seqHtml = seq !== '' ? `<span class="mq-feed-seq" title="登记序号">#${esc(seq)}</span>` : '';
    return `<div class="mq-feed-item">
      ${seqHtml}
      <div class="mq-feed-head">
        <strong>${esc(p.name)}</strong>
        <span class="mq-feed-head-tags">
          ${renderFeedGender(p.gender)}
          <span class="mq-status-pill ${m.expired ? 'expired' : 'active'}">${m.expired ? '过期' : '有效'}</span>
        </span>
      </div>
      <div class="mq-feed-meta">${esc(p.city || '—')} · ${esc(p.phone)} · ${esc(src)}</div>
      <div class="mq-feed-meta">${esc(m.memberId)} · ${MemberAPI.formatDate(m.registeredAt)}</div>
    </div>`;
  }

  function renderLiveFeedStats(stats) {
    const el = $('liveFeedStats');
    if (!el || !stats) return;
    el.hidden = false;
    $('liveStatTotal').textContent = stats.total ?? 0;
    $('liveStatMale').textContent = stats.male ?? 0;
    $('liveStatFemale').textContent = stats.female ?? 0;
    $('liveStatScan').textContent = stats.onlineScan ?? 0;
    $('liveStatOnsite').textContent = stats.onsite ?? 0;
  }

  function renderLiveFeedInsight(insight, aiTip) {
    const insightEl = $('liveFeedInsight');
    const aiEl = $('liveFeedAi');
    if (insightEl) {
      if (insight?.text) {
        insightEl.hidden = false;
        insightEl.innerHTML = `<strong>${esc(insight.title || '现场概况')}</strong>${esc(insight.text)}`;
      } else {
        insightEl.hidden = true;
        insightEl.innerHTML = '';
      }
    }
    if (aiEl) {
      if (aiTip) {
        aiEl.hidden = false;
        aiEl.innerHTML = `<strong>✨ AI 建议</strong>${esc(aiTip)}`;
      } else {
        aiEl.hidden = true;
        aiEl.innerHTML = '';
      }
    }
  }

  async function refreshLiveFeed() {
    try {
      const data = await ManageAPI.getRecent(liveSince, LIVE_FEED_LIMIT);
      renderLiveFeedStats(data.stats);
      renderLiveFeedInsight(data.insight, data.aiTip);
      const el = $('liveFeed');
      const total = data.stats?.total ?? data.members?.length ?? 0;
      if (!data.members?.length) {
        el.innerHTML = '<p class="hint">等待您的链接或现场登记…</p>';
        return;
      }
      el.innerHTML = data.members.map((m, i) => renderFeedItem(m, {
        seq: total - i,
      })).join('');
    } catch (e) {
      $('liveFeed').innerHTML = `<p class="error">${esc(e.message)}</p>`;
    }
  }

  async function loadMembers() {
    try {
      await MemberPool.reload();
    } catch (e) {
      const tbody = $('poolTableBody');
      if (tbody) tbody.innerHTML = `<tr><td colspan="10" class="mq-empty">${esc(e.message)}</td></tr>`;
    }
  }

  async function fillMemberSelects() {
    try {
      const active = await MemberAPI.listAllMembers('', { status: 'active', sort: 'name', lite: 1, pageSize: 100 });
      const opts = active.map(m =>
        `<option value="${esc(m.memberId)}">${esc(formatDateMemberOption(m))}</option>`
      ).join('');
      const empty = '<option value="">请选择</option>';
      ['dateMemberA', 'dateMemberB'].forEach(id => {
        const el = $(id);
        if (el) {
          const cur = el.value;
          el.innerHTML = empty + opts;
          if (cur) el.value = cur;
        }
      });
      await applyPendingDatePair();
    } catch (_) {}
  }

  function startLivePoll() {
    if (liveTimer) clearInterval(liveTimer);
    liveSince = new Date(Date.now() - 86400000).toISOString();
    liveTimer = setInterval(() => {
      if (!$('manageMain').hidden && document.querySelector('.mq-tab.on')?.dataset.tab === 'live') {
        refreshLiveFeed();
      }
    }, LIVE_POLL_MS);
  }

  $('quickForm')?.addEventListener('submit', async e => {
    e.preventDefault();
    const msg = $('quickMsg');
    const btn = e.target.querySelector('button[type="submit"]');
    const name = $('qName').value.trim();
    const gender = $('qGender').value.trim();
    const phone = $('qPhone').value.trim().replace(/\s/g, '');
    if (!name) {
      msg.style.color = '#dc2626';
      msg.textContent = '请填写姓名';
      return;
    }
    if (!gender) {
      msg.style.color = '#dc2626';
      msg.textContent = '请选择性别';
      return;
    }
    if (!/^1\d{10}$/.test(phone)) {
      msg.style.color = '#dc2626';
      msg.textContent = '请填写正确的 11 位手机号';
      return;
    }
    msg.style.color = '#141414';
    msg.textContent = '提交中…';
    if (btn) btn.disabled = true;
    try {
      const result = await ManageAPI.quickRegister({
        name,
        gender,
        phone,
        wechat: $('qWechat').value.trim(),
        city: $('qCity').value.trim(),
        birthYear: $('qBirth').value.trim(),
        adminNotes: $('qNote').value.trim(),
        followStatus: '新登记',
      });
      msg.style.color = '#141414';
      msg.textContent = `✓ ${result.member.profile.name} 已入会 · ${result.member.memberId}`;
      $('quickForm').reset();
      refreshLiveFeed();
      if (window.AdminPermissions?.canMemberManageTab?.('members') || window.AdminPermissions?.canMemberManageTab?.('dashboard')) {
        await refreshAll();
      }
    } catch (err) {
      msg.style.color = '#dc2626';
      msg.textContent = err.message || '录入失败';
      if (err.member) refreshLiveFeed();
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  async function loadDateStats() {
    try {
      const s = await ManageAPI.getDateStats();
      $('dateStatToday').textContent = s.today ?? 0;
      $('dateStatWeek').textContent = s.week ?? 0;
      $('dateStatPending').textContent = s.pending ?? 0;
      $('dateStatCompleted').textContent = s.completed ?? 0;
    } catch (_) {
      ['dateStatToday', 'dateStatWeek', 'dateStatPending', 'dateStatCompleted'].forEach((id) => {
        if ($(id)) $(id).textContent = '—';
      });
    }
  }

  function setDateListLoading(loading) {
    const loadingEl = $('dateLoading');
    loadingEl?.classList.toggle('hidden', !loading);
    if (loading && loadingEl) {
      loadingEl.innerHTML = datesLoadingHtml();
      $('dateTableWrap')?.classList.add('hidden');
      $('dateCardWrap')?.classList.add('hidden');
      $('dateEmpty')?.classList.add('hidden');
    }
  }

  async function loadDates(resetPage) {
    if (resetPage) datePage = 1;
    const seq = ++dateLoadSeq;
    setDateListLoading(true);
    const pageSize = getDatePageSize();
    const filters = {
      status: $('dateFilterStatus')?.value || '',
      q: ($('dateFilterQ')?.value || '').trim(),
      city: ($('dateFilterCity')?.value || '').trim(),
      dateFrom: $('dateFilterFrom')?.value || '',
      dateTo: $('dateFilterTo')?.value || '',
      page: datePage,
      pageSize,
      sort: 'upcoming',
    };
    Object.keys(filters).forEach(k => { if (!filters[k]) delete filters[k]; });
    try {
      const data = await ManageAPI.listDates(filters);
      if (seq !== dateLoadSeq) return;
      dateTotalPages = data.totalPages || 1;
      dateTotalCount = data.total || 0;
      datePage = data.page || datePage;
      if (datePage > dateTotalPages) {
        datePage = dateTotalPages;
        if (datePage !== filters.page) {
          return loadDates(false);
        }
      }
      dateListCache = data.dates || [];
      renderDateList(dateListCache);
      renderDatePagination();
      loadDateUrgentStrip();
      if ($('dateListCount')) {
        $('dateListCount').textContent = dateTotalCount ? `共 ${dateTotalCount} 条` : '暂无记录';
      }
    } catch (e) {
      if (seq !== dateLoadSeq) return;
      $('dateTableBody').innerHTML = '';
      $('dateCardWrap').innerHTML = '';
      $('dateEmpty')?.classList.remove('hidden');
      $('dateEmpty').innerHTML = `
        <span class="mq-match-empty-ico" aria-hidden="true">⚠</span>
        <p class="mq-match-empty-title error">${esc(e.message)}</p>
        <button type="button" class="btn-secondary mq-btn-sm" id="dateListRetry">重试</button>`;
      $('dateListRetry')?.addEventListener('click', () => loadDates());
      if ($('datePagination')) $('datePagination').innerHTML = '';
    } finally {
      if (seq === dateLoadSeq) setDateListLoading(false);
    }
  }

  function renderDatePagination() {
    const el = $('datePagination');
    if (!el) return;
    const pageSize = getDatePageSize();
    const pageStart = dateTotalCount ? (datePage - 1) * pageSize + 1 : 0;
    const pageEnd = dateTotalCount ? Math.min(datePage * pageSize, dateTotalCount) : 0;
    const rangeInfo = dateTotalCount
      ? `<span class="mq-match-page-info">第 ${datePage} / ${dateTotalPages} 页 · 本页 ${pageEnd - pageStart + 1} 条 · 共 ${dateTotalCount} 条</span>`
      : '';

    if (dateTotalPages <= 1) {
      el.innerHTML = rangeInfo || '';
      return;
    }

    const pages = [];
    for (let i = 1; i <= dateTotalPages; i++) {
      if (i === 1 || i === dateTotalPages || Math.abs(i - datePage) <= 2) pages.push(i);
      else if (pages[pages.length - 1] !== '…') pages.push('…');
    }
    el.innerHTML = `
      <button type="button" class="btn-secondary mq-match-page-btn mq-page-btn" id="datePagePrev"${datePage <= 1 ? ' disabled' : ''}>上一页</button>
      ${pages.map(p => p === '…'
        ? '<span class="mq-page-ellipsis">…</span>'
        : `<button type="button" class="mq-page-btn mq-page-num mq-btn-sm${p === datePage ? ' on' : ''}" data-page="${p}">${p}</button>`
      ).join('')}
      ${rangeInfo}
      <button type="button" class="btn-secondary mq-match-page-btn mq-page-btn" id="datePageNext"${datePage >= dateTotalPages ? ' disabled' : ''}>下一页</button>`;
    $('datePagePrev')?.addEventListener('click', () => {
      if (datePage > 1) {
        datePage--;
        loadDates();
        scrollDatesListToTop();
      }
    });
    $('datePageNext')?.addEventListener('click', () => {
      if (datePage < dateTotalPages) {
        datePage++;
        loadDates();
        scrollDatesListToTop();
      }
    });
    el.querySelectorAll('.mq-page-num').forEach(btn => {
      btn.addEventListener('click', () => {
        const next = parseInt(btn.dataset.page, 10) || 1;
        if (next === datePage) return;
        datePage = next;
        loadDates();
        scrollDatesListToTop();
      });
    });
  }

  const statusLabels = { planned: '待确认', confirmed: '已确认', completed: '已完成', cancelled: '已取消' };

  function dateStatusBadge(status) {
    const label = statusLabels[status] || status;
    return `<span class="mq-date-status ${esc(status)}">${esc(label)}</span>`;
  }

  function formatDateTime(scheduledAt) {
    const d = new Date(scheduledAt);
    const date = d.toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric', weekday: 'short' });
    const time = d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
    return `<span class="mq-date-time">${esc(date)}</span><span class="mq-date-clock">${esc(time)}</span>`;
  }

  function renderDateActions(d) {
    const parts = [`<button type="button" class="mq-row-btn open-date-drawer" data-id="${esc(d.dateId)}">详情</button>`];
    if (d.status === 'confirmed') {
      parts.push(`<button type="button" class="mq-row-btn date-status-btn" data-id="${esc(d.dateId)}" data-status="completed">完成</button>`);
    }
    if (d.status !== 'cancelled' && d.status !== 'completed') {
      parts.push(`<button type="button" class="mq-row-btn mq-row-btn-danger date-status-btn" data-id="${esc(d.dateId)}" data-status="cancelled">取消</button>`);
    }
    return parts.join('');
  }

  function bindDateListEvents(root) {
    root.querySelectorAll('.date-status-btn').forEach(btn => {
      btn.addEventListener('click', async () => {
        try {
          await ManageAPI.updateDate(btn.dataset.id, { status: btn.dataset.status });
          await loadDates();
          await loadDateStats();
          await loadDashboard();
        } catch (err) { alert(err.message); }
      });
    });
    root.querySelectorAll('.open-date-drawer').forEach(btn => {
      btn.addEventListener('click', () => openDateDrawer(btn.dataset.id));
    });
  }

  function buildDateListRows(dates, mode) {
    const byGroup = {};
    for (const d of dates) {
      const g = getDateScheduleGroup(d.scheduledAt);
      if (!byGroup[g]) byGroup[g] = [];
      byGroup[g].push(d);
    }
    const parts = [];
    for (const group of DATE_GROUP_ORDER) {
      const items = byGroup[group];
      if (!items?.length) continue;
      if (mode === 'table') {
        parts.push(`<tr class="mq-dates-group-row"><td colspan="7"><span class="mq-dates-group-label">${esc(group)}</span> <span class="hint">${items.length} 场</span></td></tr>`);
        for (const d of items) {
          parts.push(`
        <tr data-id="${esc(d.dateId)}" class="${dateRowClass(d).trim()}">
          <td class="mq-col-time">${formatDateTime(d.scheduledAt)}</td>
          <td class="mq-dates-pair-cell"><strong>${esc(d.memberA?.name)} ↔ ${esc(d.memberB?.name)}</strong></td>
          <td>${esc(dateCityLabel(d))}</td>
          <td>${esc(d.location || '待定')}</td>
          <td>${dateStatusBadge(d.status)}</td>
          <td>${dateCountdownHtml(d)}</td>
          <td class="mq-col-actions">${renderDateActions(d)}</td>
        </tr>`);
        }
      } else {
        parts.push(`<div class="mq-date-card-group" role="presentation">${esc(group)} · ${items.length} 场</div>`);
        for (const d of items) {
          const when = new Date(d.scheduledAt);
          const dateStr = when.toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric', weekday: 'short' });
          const timeStr = when.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
          const cd = dateCountdownHtml(d);
          const cdPart = cd === '<span class="hint">—</span>' ? '' : ` · ${cd}`;
          parts.push(`
        <div class="mq-date-card${dateRowClass(d)}" data-id="${esc(d.dateId)}">
          <div class="mq-date-card-head">
            <span class="mq-date-card-pair">${esc(d.memberA?.name)} ↔ ${esc(d.memberB?.name)}</span>
            ${dateStatusBadge(d.status)}
          </div>
          <div class="mq-date-card-meta">
            <strong>${esc(dateStr)} ${esc(timeStr)}</strong>${cdPart}<br>
            🏙 ${esc(dateCityLabel(d))} · 📍 ${esc(d.location || '待定')}
          </div>
          <div class="mq-item-actions">${renderDateActions(d)}</div>
        </div>`);
        }
      }
    }
    return parts.join('');
  }

  function renderDateList(dates) {
    const tbody = $('dateTableBody');
    const cards = $('dateCardWrap');
    const empty = $('dateEmpty');
    const tableWrap = $('dateTableWrap');
    if (!dates.length) {
      if (tbody) tbody.innerHTML = '';
      if (cards) cards.innerHTML = '';
      tableWrap?.classList.add('hidden');
      cards?.classList.add('hidden');
      empty?.classList.remove('hidden');
      empty.innerHTML = datesEmptyHtml();
      return;
    }
    empty?.classList.add('hidden');
    if (dateViewMode === 'table') {
      tableWrap?.classList.remove('hidden');
      cards?.classList.add('hidden');
    } else {
      tableWrap?.classList.add('hidden');
      cards?.classList.remove('hidden');
    }

    if (tbody) {
      tbody.innerHTML = buildDateListRows(dates, 'table');
      bindDateListEvents(tbody.closest('table'));
    }

    if (cards) {
      cards.innerHTML = buildDateListRows(dates, 'card');
      bindDateListEvents(cards);
    }
  }

  function interviewBlock(date, member, sideLabel) {
    const existing = (date.interviews || []).find(i => i.memberId === member.memberId) || {};
    const notesId = `iv-notes-${member.memberId}`;
    return `
      <div class="mq-interview-block">
        <div class="mq-interview-head">
          <h4>${esc(sideLabel)} · ${esc(member.name)}</h4>
          <button type="button" class="mq-copy-text btn-secondary" data-copy-target="${notesId}">复制采访</button>
        </div>
        <div class="mq-field"><label>满意度 (1-5)</label>
          <select class="iv-satisfaction" data-member="${esc(member.memberId)}">
            <option value="">—</option>
            ${[1,2,3,4,5].map(n => `<option value="${n}"${existing.satisfaction == n ? ' selected' : ''}>${n}</option>`).join('')}
          </select>
        </div>
        <div class="mq-field"><label>采访记录</label>
          <textarea class="iv-notes" id="${notesId}" data-member="${esc(member.memberId)}" rows="4" placeholder="派对感受、对方表现、是否继续…">${esc(existing.interviewNotes || '')}</textarea>
        </div>
        <div class="mq-field"><label>后续跟进</label>
          <textarea class="iv-follow" data-member="${esc(member.memberId)}" rows="2" placeholder="下一步安排…">${esc(existing.followUp || '')}</textarea>
        </div>
        <div class="mq-field-row">
          <div class="mq-field"><label>采访时间</label>
            <input type="datetime-local" class="iv-time" data-member="${esc(member.memberId)}" value="${existing.interviewedAt ? toDatetimeLocalValue(existing.interviewedAt) : ''}">
          </div>
          <div class="mq-field"><label>采访人</label>
            <input type="text" class="iv-interviewer" data-member="${esc(member.memberId)}" value="${esc(existing.interviewer || '')}" placeholder="红娘姓名">
          </div>
        </div>
      </div>`;
  }

  async function openDateDrawer(dateId) {
    currentDateId = dateId;
    try {
      const data = await ManageAPI.getDateInterviews(dateId);
      const d = data.date;
      $('dateDrawerTitle').textContent = `${d.memberA?.name} ↔ ${d.memberB?.name}`;
      $('dateDrawerSub').textContent = `${new Date(d.scheduledAt).toLocaleString('zh-CN')} · ${statusLabels[d.status] || d.status}`;
      $('dateDrawerBody').innerHTML = `
        <div class="mq-field-row">
          <div class="mq-field"><label>时间</label><input type="datetime-local" id="drawerDateTime" value="${toDatetimeLocalValue(d.scheduledAt)}"></div>
          <div class="mq-field"><label>状态</label>
            <select id="drawerDateStatus">
              ${['planned','confirmed','completed','cancelled'].map(s => `<option value="${s}"${d.status===s?' selected':''}>${statusLabels[s]}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="mq-field"><label>地点</label><input type="text" id="drawerDateLocation" value="${esc(d.location || '')}"></div>
        <div class="mq-field"><label>备注</label><input type="text" id="drawerDateNotes" value="${esc(d.notes || '')}"></div>
        <h3 class="mq-sub-title">双人采访记录</h3>
        ${interviewBlock(d, d.memberA, '会员 A')}
        ${interviewBlock(d, d.memberB, '会员 B')}
      `;
      $('dateDrawerBody').querySelectorAll('.mq-copy-text').forEach(btn => {
        btn.addEventListener('click', () => {
          const target = document.getElementById(btn.dataset.copyTarget);
          const text = target?.value || target?.textContent || '';
          navigator.clipboard?.writeText(text);
          btn.textContent = '已复制';
        });
      });
      $('dateDrawer').classList.remove('hidden');
      $('dateDrawerBackdrop').classList.remove('hidden');
      window.MqOverlayLock?.acquire();
    } catch (e) {
      alert(e.message);
    }
  }

  function closeDateDrawer() {
    currentDateId = null;
    $('dateDrawer')?.classList.add('hidden');
    $('dateDrawerBackdrop')?.classList.add('hidden');
    window.MqOverlayLock?.release();
  }

  async function saveDateDrawer() {
    if (!currentDateId) return;
    const scheduledAt = $('drawerDateTime')?.value;
    try {
      await ManageAPI.updateDate(currentDateId, {
        scheduledAt,
        location: $('drawerDateLocation')?.value.trim(),
        notes: $('drawerDateNotes')?.value.trim(),
        status: $('drawerDateStatus')?.value,
      });
      const interviews = [];
      const body = $('dateDrawerBody');
      body.querySelectorAll('.iv-notes').forEach(el => {
        const memberId = el.dataset.member;
        interviews.push({
          memberId,
          interviewNotes: el.value.trim(),
          satisfaction: body.querySelector(`.iv-satisfaction[data-member="${memberId}"]`)?.value || null,
          followUp: body.querySelector(`.iv-follow[data-member="${memberId}"]`)?.value.trim() || '',
          interviewedAt: body.querySelector(`.iv-time[data-member="${memberId}"]`)?.value || null,
          interviewer: body.querySelector(`.iv-interviewer[data-member="${memberId}"]`)?.value.trim() || '',
        });
      });
      await ManageAPI.saveDateInterviews(currentDateId, { interviews });
      closeDateDrawer();
      await loadDates();
      await loadDateStats();
      await loadDashboard();
    } catch (e) {
      alert(e.message);
    }
  }

  function openImportModal() {
    $('importModal')?.classList.remove('hidden');
    $('importModalBackdrop')?.classList.remove('hidden');
    $('importResult').innerHTML = '';
    importFileRef = null;
    resetImportFileInput();
  }

  function closeImportModal() {
    $('importModal')?.classList.add('hidden');
    $('importModalBackdrop')?.classList.add('hidden');
  }

  async function runImport(dryRun) {
    const file = importFileRef || $('importFileInput')?.files?.[0];
    const resultEl = $('importResult');
    if (!file) { resultEl.innerHTML = '<p class="error">请选择 CSV 或 JSON 文件</p>'; return; }
    resultEl.innerHTML = '<p class="hint">处理中…</p>';
    try {
      const result = await ManageAPI.importMembers({ file, dryRun: !!dryRun });
      const preview = result.preview || [];
      const previewTable = preview.length ? `
        <table class="mq-import-preview">
          <thead><tr><th>行</th><th>姓名</th><th>手机</th><th>性别</th><th>城市</th><th>状态</th><th>说明</th></tr></thead>
          <tbody>${preview.map(r => `
            <tr class="${r.status === 'error' ? 'mq-import-row-err' : ''}">
              <td>${r.row}</td><td>${esc(r.name)}</td><td>${esc(r.phone)}</td><td>${esc(r.gender)}</td><td>${esc(r.city)}</td>
              <td>${r.status === 'ok' ? '✓' : '✗'}</td><td>${esc(r.reason || '—')}</td>
            </tr>`).join('')}
          </tbody>
        </table>` : '';
      const failHtml = (result.failed || []).slice(0, 20).map(f =>
        `<li>第 ${f.row} 行：${esc(f.reason)}</li>`
      ).join('');
      resultEl.innerHTML = `
        <p class="${dryRun ? 'hint' : ''}"><strong>${dryRun ? '预览' : '导入完成'}</strong>：成功 ${result.success} / 共 ${result.total} 行
        ${!dryRun ? `（新建 ${result.created}，更新 ${result.updated}）` : ''}</p>
        ${previewTable}
        ${failHtml ? `<ul class="mq-watch-list">${failHtml}</ul>` : ''}`;
      if (!dryRun && result.success) {
        await refreshAll();
      }
    } catch (e) {
      resultEl.innerHTML = `<p class="error">${esc(e.message)}</p>`;
    }
  }

  function updateDateCreateQuotaHint() {
    const hint = $('dateQuotaHint');
    if (!hint || !MemberPool.getMemberById) return;
    const a = MemberPool.getMemberById($('dateMemberA')?.value);
    const b = MemberPool.getMemberById($('dateMemberB')?.value);
    const parts = [];
    const fmt = (m) => {
      if (!m) return '';
      const rem = m.dateQuotaRemaining ?? 0;
      const total = m.dateQuotaTotal ?? 1;
      return `${m.profile?.name || m.memberId}：${rem}/${total} 次剩余`;
    };
    if (a) parts.push(fmt(a));
    if (b) parts.push(fmt(b));
    if (!parts.length) { hint.textContent = ''; return; }
    const low = [a, b].some(m => m && (m.dateQuotaRemaining ?? 0) <= 0);
    hint.className = low ? 'error' : 'hint';
    hint.textContent = parts.join(' · ');
  }

  ['dateMemberA', 'dateMemberB'].forEach(id => {
    $(id)?.addEventListener('change', updateDateCreateQuotaHint);
  });

  $('btnCreateDate')?.addEventListener('click', async () => {
    const msg = $('dateCreateMsg');
    msg.textContent = '';
    const a = $('dateMemberA').value;
    const b = $('dateMemberB').value;
    const scheduledAt = $('dateTime').value;
    if (!a || !b || !scheduledAt) { msg.textContent = '请填写完整信息'; return; }
    updateDateCreateQuotaHint();
    try {
      await ManageAPI.createDate({
        memberAId: a, memberBId: b, scheduledAt,
        location: $('dateLocation').value.trim(),
        notes: $('dateNotes').value.trim(),
      });
      msg.style.color = '#141414';
      msg.textContent = '✓ 派对已创建';
      $('dateTime').value = '';
      $('dateLocation').value = '';
      $('dateNotes').value = '';
      await loadDates();
      await loadDateStats();
      await loadDashboard();
    } catch (e) {
      msg.style.color = '#dc2626';
      msg.textContent = e.message;
    }
  });

  function drawRadar(canvas, dimensions) {
    if (window.AssessmentView?.drawRadar) {
      AssessmentView.drawRadar(canvas, dimensions);
      return;
    }
  }

  function dimFitClass(fit) {
    if (fit === '相近') return 'fit-good';
    if (fit === '可磨合' || fit === '尚可') return 'fit-mid';
    return 'fit-warn';
  }

  function renderScoreBreakdownBars(bd, sb, rank, leaders) {
    if (bd.total == null) return '';
    const labels = sb.weightLabels || {};
    const items = [
      { key: 'hard', label: '硬性条件', weight: labels.hard || '18%', raw: bd.hardScore, weighted: sb.weighted?.hard },
      { key: 'partnerSatisfaction', label: '双向择偶', weight: labels.partnerSatisfaction || '18%', raw: bd.partnerSatisfactionScore || bd.prefsScore, weighted: sb.weighted?.partnerSatisfaction },
      { key: 'assessment', label: '测评兼容', weight: labels.assessment || '18%', raw: bd.assessmentScore, weighted: sb.weighted?.assessment },
      { key: 'values', label: '资料三观', weight: labels.values || '16%', raw: bd.valuesScore, weighted: sb.weighted?.values },
      { key: 'relationshipGoal', label: '关系目标', weight: labels.relationshipGoal || '10%', raw: bd.relationshipGoalScore, weighted: sb.weighted?.relationshipGoal },
      { key: 'personality', label: '性格相处', weight: labels.personality || '8%', raw: bd.personalityScore, weighted: sb.weighted?.personality },
      { key: 'lifestyle', label: '生活习惯', weight: labels.lifestyle || '6%', raw: bd.lifestyleScore, weighted: sb.weighted?.lifestyle },
      { key: 'softTags', label: '软标签/颜值', weight: labels.softTags || '4%', raw: bd.softTagScore, weighted: sb.weighted?.softTags },
      { key: 'interests', label: '兴趣话题', weight: labels.interests || '2%', raw: bd.interestScore, weighted: sb.weighted?.interests },
    ];
    return `<div class="mq-score-breakdown">${items.map((it) => {
      const pct = it.raw != null ? Math.max(0, Math.min(100, it.raw)) : 0;
      const show = it.raw != null ? `${it.raw}${it.weighted != null ? `→${it.weighted}` : ''}` : '—';
      const best = rank && leaders?.[it.key]?.has(rank) ? ' mq-bd-best' : '';
      return `<div class="mq-bd-row${best}" title="权重 ${it.weight}">
        <span class="mq-bd-label">${it.label} ${it.weight}</span>
        <div class="mq-bd-track"><div class="mq-bd-fill mq-bd-${it.key}" style="width:${pct}%"></div></div>
        <span class="mq-bd-val">${show}</span>
      </div>`;
    }).join('')}</div>`;
  }

  function renderPrefFieldBreakdown(sb) {
    const fields = sb?.prefFieldBreakdown;
    if (!fields || !Object.keys(fields).length) return '';
    const rows = Object.entries(fields).slice(0, 8).map(([key, f]) => {
      const label = f.label || key;
      const a = f.seekerToCandidate ?? f.ratio;
      const b = f.candidateToSeeker;
      const bid = f.bidirectional ?? a;
      const val = b != null && a != null
        ? `${a}% / ${b}%`
        : (bid != null ? `${bid}%` : '—');
      const warn = f.status === 'fail' || f.hardFail ? ' mq-pref-field-warn' : '';
      return `<div class="mq-pref-field-row${warn}"><span>${esc(label)}</span><span>${val}</span></div>`;
    }).join('');
    return `<div class="mq-pref-field-breakdown"><strong class="hint">择偶字段</strong>${rows}</div>`;
  }

  function renderMatchBreakdownCollapsible(bd, sb, rank, leaders) {
    if (bd.total == null) return '';
    const bidir = sb.bidirectionalPrefs;
    const bidirHtml = bidir
      ? `<p class="hint mq-bidir">双向择偶：${bidir.seekerToCandidate}% → / ${bidir.candidateToSeeker}% ←${bidir.minDirection != null ? ` · 短板 ${bidir.minDirection}%` : ''}</p>`
      : '';
    const precision = sb.precision || {};
    const precisionHtml = precision.precisionScore != null
      ? `<p class="hint mq-precision">精准度：${precision.precisionScore} · ${esc(precision.evidenceLevel || '')}${precision.signals?.length ? ` · ${precision.signals.slice(0, 3).map(esc).join(' / ')}` : ''}</p>`
      : '';
    const penaltyHtml = bd.totalPenalty > 0
      ? `<p class="hint warn-text">关键冲突扣分 −${bd.totalPenalty}${bd.rawTotal != null ? `（原始 ${bd.rawTotal} → ${bd.total}）` : ''}</p>`
      : '';
    const assessBlend = sb.assessmentBlend;
    const assessHtml = assessBlend
      ? `<p class="hint mq-assess-blend">测评算法：相近 ${assessBlend.toleranceScore ?? '—'} · 余弦 ${assessBlend.cosineScore ?? '—'} · 互补 ${assessBlend.complementScore ?? '—'}</p>`
      : '';
    return `<details class="mq-match-breakdown-detail">
      <summary>系统测算摘要</summary>
      ${renderScoreBreakdownBars(bd, sb, rank, leaders)}
      ${bidirHtml}
      ${precisionHtml}
      ${renderPrefFieldBreakdown(sb)}
      ${assessHtml}
      ${penaltyHtml}
    </details>`;
  }

  function resetMatchCompare() {
    matchCompareRanks = [];
  }

  function formatMatchAgeRange(match) {
    const pp = match?.partnerPrefs || {};
    if (pp.ageMin != null || pp.ageMax != null) {
      return `${pp.ageMin ?? '—'} ~ ${pp.ageMax ?? '—'} 岁`;
    }
    return match?.ageRange || '';
  }

  function formatMatchCityPref(pp) {
    const parts = [];
    if (pp?.cityPreference) parts.push(pp.cityPreference);
    if (pp?.preferredCities) parts.push(pp.preferredCities);
    return parts.join(' · ') || '';
  }

  function coerceTagArray(x) {
    if (Array.isArray(x)) return x.map((t) => String(t).trim()).filter(Boolean);
    if (typeof x === 'string' && x.trim()) return x.split(/[,，、]/).map((t) => t.trim()).filter(Boolean);
    return [];
  }

  function formatPct01(n) {
    const x = Number(n);
    if (!Number.isFinite(x)) return '—';
    return `${Math.round(x * 100)}%`;
  }

  function renderMatchLearningBadges(s) {
    const parts = [];
    if (s.growthBoost > 0) {
      parts.push(`<span class="mq-match-tag mq-match-tag-growth" title="成长信号加成">成长+${Math.round(s.growthBoost * 100)}%</span>`);
    }
    const delta = s.rankDelta;
    if (delta != null && delta !== 0) {
      const up = delta > 0;
      const cls = up ? 'mq-match-tag-bias-up' : 'mq-match-tag-bias-down';
      const label = up ? `偏置↑${delta}` : `偏置↓${Math.abs(delta)}`;
      parts.push(`<span class="mq-match-tag ${cls}" title="学习偏好展示顺位调整（规则分不变）">${label}</span>`);
    } else if (s.learningBias > 0) {
      parts.push(`<span class="mq-match-tag mq-match-tag-bias" title="与稳定偏好向量契合">偏好契合</span>`);
    }
    if (!parts.length) return '';
    return `<span class="mq-match-learning-badges">${parts.join('')}</span>`;
  }

  function renderMatchPreferenceVectorStrip(matchData) {
    const pv = matchData?.preferenceVector?.user_preference_vector
      || matchData?.adminInsights?.preferenceVector;
    const completeness = matchData?.profileCompleteness
      || matchData?.adminInsights?.learningProfileCompleteness;
    const meta = matchData?.rankingMeta;
    if (!pv && !completeness) return '';

    const dims = pv ? [
      ['沟通', pv.communication],
      ['情绪', pv.emotional_sync],
      ['主动', pv.initiative],
      ['稳定', pv.stability],
      ['吸引', pv.attraction_pattern],
    ].filter(([, v]) => v != null) : [];

    const barsHtml = dims.length
      ? `<div class="mq-match-pv-bars">${dims.map(([label, v]) => {
        const pct = Math.round(Number(v) * 100);
        return `<span class="mq-match-pv-item" title="${esc(label)} ${pct}%"><span class="mq-match-pv-label">${esc(label)}</span><span class="mq-match-pv-bar"><i style="width:${pct}%"></i></span></span>`;
      }).join('')}</div>`
      : '';

    const metaBits = [];
    if (pv?.confidence != null) metaBits.push(`置信 ${formatPct01(pv.confidence)}`);
    if (pv?.volatility != null) metaBits.push(`波动 ${formatPct01(pv.volatility)}`);
    if (completeness?.score != null) metaBits.push(`学习画像 ${formatPct01(completeness.score)}`);
    if (meta?.reorderedCount > 0) metaBits.push(`已微调 ${meta.reorderedCount} 人顺位`);

    return `<div class="mq-match-pv-strip" role="status" aria-label="学习偏好向量">
      <span class="mq-match-pv-title">学习偏好</span>
      ${barsHtml}
      ${metaBits.length ? `<span class="mq-match-pv-meta hint">${metaBits.map((b) => esc(b)).join(' · ')}</span>` : ''}
    </div>`;
  }

  function renderMatchAnchorSticky(matchData) {
    const target = matchData?.target || matchData;
    if (!target?.memberId) return '';
    const p = target.profile || {};
    const match = target.match || {};
    const pp = match.partnerPrefs || {};
    const assessDone = !!(target.assessment?.dimensions || target.assessment?.report);
    const prefBits = [
      match.seekingType,
      formatMatchAgeRange(match),
      formatMatchCityPref(pp) || p.city,
      pp.educationMin ? `学历≥${pp.educationMin}` : '',
      pp.incomeMin ? `收入≥${pp.incomeMin}` : '',
      pp.housingPref && pp.housingPref !== '不限' ? `住房：${pp.housingPref}` : '',
      pp.carPref && pp.carPref !== '不限' ? `车辆：${pp.carPref}` : '',
    ].filter(Boolean);
    const traitTags = [
      ...coerceTagArray(pp.personalityPrefs),
      ...coerceTagArray(pp.niceToHave),
    ].slice(0, 5);
    const adminValueDomains = target.assessment?.adminView?.valueDomains || target.assessment?.valueProfile?.domains || [];
    const adminValueHtml = adminValueDomains.length
      ? `<div class="mq-match-anchor-values">${adminValueDomains.slice(0, 6).map((d) => `
          <span class="mq-match-tag" title="${esc((d.evidence || []).join('；'))}">
            ${esc(d.label)} ${d.score != null ? `${esc(d.score)}分` : esc(d.level || '')}
          </span>`).join('')}</div>`
      : '';
    const adminSummary = target.assessment?.adminView?.summaryForMatchmaker
      || target.assessment?.report?.summaryForMatchmaker
      || target.assessment?.analysis?.loveStyle
      || '';
    const tagsHtml = traitTags.length
      ? `<span class="mq-match-anchor-tags">${traitTags.map((t) => `<span class="mq-match-tag">${esc(t)}</span>`).join('')}</span>`
      : '';
    const assessBadge = assessDone
      ? '<span class="mq-match-tag">已测评</span>'
      : '<span class="mq-match-tag warn">未测评</span>';

    return `<div class="mq-match-anchor-bar" role="status" aria-label="为 TA 找推荐的对象">
      <div class="mq-match-anchor-avatar" aria-hidden="true">${esc(memberInitial(p.name))}</div>
      <div class="mq-match-anchor-body">
        <div class="mq-match-anchor-title">
          <span class="mq-match-anchor-label">为 TA 找</span>
          <strong>${esc(p.name || target.memberId)}</strong>
          <span class="hint mq-match-anchor-meta">${esc(p.gender || '—')} · ${esc(p.city || '—')}${p.age ? ` · ${p.age}岁` : ''}${p.occupation ? ` · ${esc(p.occupation)}` : ''}</span>
        </div>
        <div class="mq-match-anchor-prefs">
          ${prefBits.length ? `<span class="mq-match-anchor-pref-line">${prefBits.map((b) => esc(b)).join(' · ')}</span>` : ''}
          ${tagsHtml}
          ${assessBadge}
        </div>
      </div>
      <details class="mq-match-anchor-more">
        <summary>画像</summary>
        <div class="mq-match-anchor-more-body">
          ${target.assessment?.dimensions
            ? `<div class="mq-match-radar-wrap mq-match-radar-wrap--compact"><canvas id="targetRadar" width="200" height="200"></canvas></div>`
            : ''}
          ${adminValueHtml}
          ${target.assessment?.adminView && window.AssessmentView?.renderAdminAssessmentHtml
            ? AssessmentView.renderAdminAssessmentHtml(target.assessment, { esc })
            : ''}
          ${adminSummary
            ? `<p class="hint mq-match-anchor-report">${esc(adminSummary)}</p>`
            : !assessDone
              ? `<p class="hint warn-text">尚未完成煤球测评 · <a href="member-assessment.html?memberId=${encodeURIComponent(target.memberId)}" target="_blank">去测评</a></p>`
              : ''}
        </div>
      </details>
    </div>`;
  }

  function computeDimensionLeadersByRank(suggestions) {
    const result = {
      hard: new Set(),
      partnerSatisfaction: new Set(),
      assessment: new Set(),
      values: new Set(),
      relationshipGoal: new Set(),
      personality: new Set(),
      lifestyle: new Set(),
      softTags: new Set(),
      interests: new Set(),
    };
    const dims = [
      { key: 'hard', field: 'hardScore' },
      { key: 'partnerSatisfaction', field: 'partnerSatisfactionScore' },
      { key: 'assessment', field: 'assessmentScore' },
      { key: 'values', field: 'valuesScore' },
      { key: 'relationshipGoal', field: 'relationshipGoalScore' },
      { key: 'personality', field: 'personalityScore' },
      { key: 'lifestyle', field: 'lifestyleScore' },
      { key: 'softTags', field: 'softTagScore' },
      { key: 'interests', field: 'interestScore' },
    ];
    dims.forEach(({ key, field }) => {
      let max = -1;
      suggestions.forEach((s) => {
        const v = s.breakdown?.[field];
        if (v != null && v > max) max = v;
      });
      if (max < 0) return;
      suggestions.forEach((s, i) => {
        const v = s.breakdown?.[field];
        if (v != null && v === max) result[key].add(i + 1);
      });
    });
    return result;
  }

  function renderMatchMiniDims(bd, rank, leaders) {
    if (bd.total == null) return '';
    const items = [
      { key: 'prefs', label: '择', raw: bd.prefsScore },
      { key: 'assessment', label: '测', raw: bd.assessmentScore },
      { key: 'values', label: '观', raw: bd.valuesScore },
    ];
    return `<span class="mq-match-row-dims">${items.map((it) => {
      const best = leaders?.[it.key]?.has(rank) ? ' mq-match-dim-best' : '';
      const val = it.raw != null ? it.raw : '—';
      const dimWeight = it.key === 'prefs' ? '35' : it.key === 'assessment' ? '40' : '25';
      return `<span class="mq-match-dim${best}" title="${it.label} ${dimWeight}%">${it.label}${val}</span>`;
    }).join('')}</span>`;
  }

  function renderMatchCompareToggle(rank) {
    const checked = matchCompareRanks.includes(rank) ? ' checked' : '';
    const disabled = !checked && matchCompareRanks.length >= MATCH_COMPARE_MAX ? ' disabled' : '';
    return `<label class="mq-match-compare-toggle" title="加入对比（最多 ${MATCH_COMPARE_MAX} 人）">
      <input type="checkbox" class="mq-match-compare-cb" data-compare-rank="${rank}"${checked}${disabled}>
      <span>对比</span>
    </label>`;
  }

  function getMatchSuggestionByRank(rank) {
    return matchRenderedSuggestions[rank - 1] || null;
  }

  function renderMatchCompareSlot(s, rank, data) {
    if (!s) return `<div class="mq-match-compare-slot mq-match-compare-slot--empty"><span class="hint">空位</span></div>`;
    const p = s.member.profile || {};
    const ms = s.matchSuggestion || {};
    const reason = matchOneLineReason(s, ms);
    const scoreBand = matchScoreBandClass(s.score);
    return `<div class="mq-match-compare-slot" data-slot-rank="${rank}">
      <button type="button" class="mq-match-compare-remove" data-remove-rank="${rank}" aria-label="移出对比">×</button>
      <div class="mq-match-compare-slot-head">
        <strong>${esc(p.name || s.member.memberId)}</strong>
        <span class="mq-match-compare-score ${scoreBand}">${s.score}分</span>
      </div>
      <p class="mq-match-compare-reason">${esc(reason)}</p>
      <button type="button" class="btn-secondary mq-match-compare-date setup-date-btn" data-a="${esc(data.target.memberId)}" data-b="${esc(s.member.memberId)}">安排派对</button>
    </div>`;
  }

  function renderMatchCompareBar(data) {
    const count = matchCompareRanks.length;
    if (!count) {
      return `<div class="mq-match-compare-bar mq-match-compare-bar--idle hidden" id="matchCompareBar" aria-hidden="true">
        <span class="hint">勾选候选人「对比」后可并排查看（最多 ${MATCH_COMPARE_MAX} 人）</span>
      </div>`;
    }
    const slots = matchCompareRanks.map((rank) =>
      renderMatchCompareSlot(getMatchSuggestionByRank(rank), rank, data)
    ).join('');
    const canDetail = count >= 2;
    return `<div class="mq-match-compare-bar" id="matchCompareBar" role="region" aria-label="候选人对比">
      <div class="mq-match-compare-bar-head">
        <strong>对比中 (${count}/${MATCH_COMPARE_MAX})</strong>
        <div class="mq-match-compare-bar-actions">
          ${canDetail ? '<button type="button" class="btn-primary mq-match-compare-detail-btn" id="btnMatchCompareDetail">详细对比</button>' : ''}
          <button type="button" class="btn-secondary" id="btnMatchCompareClear">清空</button>
        </div>
      </div>
      <div class="mq-match-compare-slots mq-match-compare-slots--${Math.min(count, MATCH_COMPARE_MAX)}">${slots}</div>
    </div>`;
  }

  function renderMatchCompareModalBody(ranks, data) {
    const cols = ranks.map((rank) => {
      const s = getMatchSuggestionByRank(rank);
      if (!s) return '';
      const p = s.member.profile || {};
      const ms = s.matchSuggestion || {};
      const reportHtml = renderStandardMatchReport(ms, { compact: true });
      return `<div class="mq-match-compare-modal-col">
        <div class="mq-match-compare-modal-col-head">
          <span class="mq-match-compare-modal-rank">#${rank}</span>
          <strong>${esc(p.name || s.member.memberId)}</strong>
          <span class="mq-match-compare-score ${matchScoreBandClass(s.score)}">${s.score} 分</span>
        </div>
        <p class="hint">${esc([p.gender, p.city, p.age ? `${p.age}岁` : '', p.occupation].filter(Boolean).join(' · '))}</p>
        ${reportHtml || ''}
      </div>`;
    }).join('');
    const targetName = data.target?.profile?.name || 'TA';
    return `<p class="hint mq-match-compare-modal-intro">为 <strong>${esc(targetName)}</strong> 对比 ${ranks.length} 位候选人</p>
      <div class="mq-match-compare-modal-grid mq-match-compare-modal-grid--${ranks.length}">${cols}</div>`;
  }

  function openMatchCompareModal(data) {
    if (matchCompareRanks.length < 2) return;
    const backdrop = $('matchCompareBackdrop');
    const modal = $('matchCompareModal');
    const body = $('matchCompareBody');
    if (!backdrop || !modal || !body) return;
    body.innerHTML = renderMatchCompareModalBody(matchCompareRanks, data);
    backdrop.classList.remove('hidden');
    modal.classList.remove('hidden');
    window.MqOverlayLock?.acquire();
    body.querySelectorAll('.setup-date-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        closeMatchCompareModal();
        navigateToDateSetup(btn.dataset.a, btn.dataset.b);
      });
    });
  }

  function closeMatchCompareModal() {
    $('matchCompareBackdrop')?.classList.add('hidden');
    $('matchCompareModal')?.classList.add('hidden');
    window.MqOverlayLock?.release();
  }

  function toggleMatchCompare(rank) {
    const idx = matchCompareRanks.indexOf(rank);
    if (idx >= 0) {
      matchCompareRanks.splice(idx, 1);
    } else if (matchCompareRanks.length < MATCH_COMPARE_MAX) {
      matchCompareRanks.push(rank);
      matchCompareRanks.sort((a, b) => a - b);
    }
    renderMatchResults();
  }

  function bindMatchCompareActions(el, data) {
    el.querySelectorAll('.mq-match-compare-cb').forEach((cb) => {
      cb.addEventListener('change', (e) => {
        e.stopPropagation();
        const rank = parseInt(cb.dataset.compareRank, 10);
        if (!rank) return;
        if (cb.checked) {
          if (matchCompareRanks.includes(rank)) return;
          if (matchCompareRanks.length >= MATCH_COMPARE_MAX) {
            cb.checked = false;
            return;
          }
          matchCompareRanks.push(rank);
          matchCompareRanks.sort((a, b) => a - b);
        } else {
          matchCompareRanks = matchCompareRanks.filter((r) => r !== rank);
        }
        renderMatchResults();
      });
    });
    el.querySelectorAll('.mq-match-compare-toggle').forEach((label) => {
      label.addEventListener('click', (e) => e.stopPropagation());
    });
    $('btnMatchCompareClear')?.addEventListener('click', () => {
      resetMatchCompare();
      renderMatchResults();
    });
    $('btnMatchCompareDetail')?.addEventListener('click', () => openMatchCompareModal(data));
    el.querySelectorAll('.mq-match-compare-remove').forEach((btn) => {
      btn.addEventListener('click', () => {
        const rank = parseInt(btn.dataset.removeRank, 10);
        if (rank) toggleMatchCompare(rank);
      });
    });
    el.querySelectorAll('#matchCompareBar .setup-date-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        navigateToDateSetup(btn.dataset.a, btn.dataset.b);
      });
    });
  }

  function loadMatchCacheFromSession() {
    try {
      const raw = localStorage.getItem(MATCH_RESULTS_CACHE_KEY)
        || sessionStorage.getItem('mq_match_results_cache');
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') matchResultsStore = parsed;
    } catch (_) {}
  }

  function persistMatchCacheToSession() {
    try {
      localStorage.setItem(MATCH_RESULTS_CACHE_KEY, JSON.stringify(matchResultsStore));
    } catch (_) {
      try {
        sessionStorage.setItem(MATCH_RESULTS_CACHE_KEY, JSON.stringify(matchResultsStore));
      } catch (_2) {}
    }
  }

  // Hydrate match cache synchronously on script load (survives iframe hide/show; TTL 24h in localStorage).
  loadMatchCacheFromSession();

  function getMatchCacheEntry(memberId, opts = {}) {
    const entry = matchResultsStore[memberId];
    if (!entry?.data) return null;
    const age = Date.now() - entry.fetchedAt;
    if (age > MATCH_CACHE_TTL_MS && !opts.allowStale) return null;
    return { ...entry, stale: age > MATCH_CACHE_TTL_MS };
  }

  /** Sync-read localStorage and render cached match results when available (stale-while-revalidate). */
  function applyCachedMatchResultsIfAvailable(memberId, opts = {}) {
    if (!memberId) return false;
    loadMatchCacheFromSession();
    const entry = getMatchCacheEntry(memberId, { allowStale: true });
    if (!entry?.data) return false;
    if (opts.prefillMember !== false && entry.data.target?.memberId === memberId) {
      const t = entry.data.target;
      matchSelectedMember = t;
      if ($('matchMemberSelect')) $('matchMemberSelect').value = memberId;
      if ($('matchMemberSearch')) $('matchMemberSearch').value = t.profile?.name || memberId;
      renderMatchSelectedCard(t);
    }
    applyMatchData(entry.data, { fromCache: true });
    return true;
  }

  function isMatchFetchInFlight(memberId) {
    if (!memberId) return false;
    return !!(matchFetchPromises[`${memberId}:n:a`] || matchFetchPromises[`${memberId}:f:a`]);
  }

  function setMatchCacheEntry(memberId, data) {
    matchResultsStore[memberId] = { data, fetchedAt: Date.now() };
    persistMatchCacheToSession();
  }

  function clearMatchCache(memberId) {
    if (memberId) delete matchResultsStore[memberId];
    else matchResultsStore = {};
    persistMatchCacheToSession();
  }

  function top3AiReportsReady(suggestions) {
    const top3 = (suggestions || []).slice(0, 3);
    if (!top3.length) return false;
    return top3.every((s) => {
      const dr = s.decisionReport || {};
      if (!dr || dr.status === 'disabled') return true;
      if (dr.status === 'pending') return false;
      if (dr.status === 'ready') return true;
      return !!(dr.matchAdvice?.llmGenerated
        || dr.consultant_report
        || dr.decisionAiReport?.consultant_report
        || dr.executiveSummary?.body);
    });
  }

  function fetchMatchResults(memberId, limit = 12, opts = {}) {
    const cacheKey = `${memberId}:${opts.force ? 'f' : 'n'}:${opts.skipAi ? 's' : 'a'}`;
    if (matchFetchPromises[cacheKey]) return matchFetchPromises[cacheKey];
    matchInFlightMemberId = memberId;
    matchFetchPromises[cacheKey] = ManageAPI.suggestMatches(memberId, limit, opts)
      .finally(() => {
        delete matchFetchPromises[cacheKey];
        if (matchInFlightMemberId === memberId) matchInFlightMemberId = null;
      });
    return matchFetchPromises[cacheKey];
  }

  async function loadMatchPolicy() {
    try {
      matchPolicyConfig = await ManageAPI.getMatchPolicy();
      applyMatchPolicyForm(matchPolicyConfig);
    } catch (_) {
      matchPolicyConfig = { seekerMin: 55, candidateMin: 45, requireAssessment: false, adminOverride: true };
      applyMatchPolicyForm(matchPolicyConfig);
    }
  }

  function applyMatchPolicyForm(policy) {
    policy = policy || matchPolicyConfig || {};
    const seeker = $('matchSeekerMin');
    const candidate = $('matchCandidateMin');
    if (seeker) seeker.value = policy.seekerMin ?? 55;
    if (candidate) candidate.value = policy.candidateMin ?? 45;
    if ($('matchRequireAssessment')) $('matchRequireAssessment').checked = !!policy.requireAssessment;
    if ($('matchAdminOverride')) $('matchAdminOverride').checked = policy.adminOverride !== false;
    const card = $('matchPolicyCard');
    if (card) {
      card.title = `主会员 ≥ ${policy.seekerMin ?? 55}%，候选人 ≥ ${policy.candidateMin ?? 45}%；须填齐性别、年龄、城市、交往目标、择偶年龄`;
    }
  }

  async function saveMatchPolicyFromForm() {
    const msg = $('matchPolicyMsg');
    const payload = {
      seekerMin: parseInt($('matchSeekerMin')?.value, 10),
      candidateMin: parseInt($('matchCandidateMin')?.value, 10),
      requireAssessment: !!$('matchRequireAssessment')?.checked,
      adminOverride: $('matchAdminOverride')?.checked !== false,
    };
    try {
      const out = await ManageAPI.saveMatchPolicy(payload);
      matchPolicyConfig = out.policy || out;
      applyMatchPolicyForm(matchPolicyConfig);
      if (msg) {
        msg.classList.remove('is-err');
        msg.classList.add('is-ok');
        msg.textContent = '已保存';
      }
    } catch (e) {
      if (msg) {
        msg.classList.remove('is-ok');
        msg.classList.add('is-err');
        msg.textContent = e.message || '保存失败';
      }
    }
  }

  function memberCompletenessPct(member) {
    const n = member?.completeness ?? member?.profileCompleteness;
    if (n != null && Number.isFinite(Number(n))) return Math.round(Number(n));
    return pairProfileCompleteness(member);
  }

  function showMatchErrorState(message, retryFn, opts = {}) {
    const el = $('matchResults');
    if (!el) return;
    matchResultsLoading = false;
    updateMatchResultsPaneClass('mq-match-split-right--empty');
    const canForce = opts.code === 'MATCH_PROFILE_INCOMPLETE'
      && (opts.matchPolicy?.adminOverride !== false || matchPolicyConfig?.adminOverride !== false);
    const ui = window.MatchEligibilityUI;
    const hasGaps = opts.eligibility?.gaps?.length;
    if (ui && (opts.code === 'MATCH_PROFILE_INCOMPLETE' || hasGaps)) {
      el.innerHTML = ui.renderMatchIneligibleBlock({
        message,
        code: opts.code,
        eligibility: opts.eligibility,
        matchPolicy: opts.matchPolicy || matchPolicyConfig,
        showForce: canForce,
        retryLabel: retryFn ? '重试' : '',
        esc,
      });
      el.querySelector('.mq-match-elig-retry')?.addEventListener('click', retryFn);
      el.querySelector('.mq-match-elig-force')?.addEventListener('click', opts.forceFn);
      return;
    }
    const gaps = hasGaps
      ? `<ul class="mq-match-gap-list">${opts.eligibility.gaps.map((g) => `<li>${esc(g)}</li>`).join('')}</ul>`
      : '';
    el.innerHTML = `<div class="mq-match-empty mq-match-error">
      <span class="mq-match-empty-ico" aria-hidden="true">${canForce ? '📋' : '⚠️'}</span>
      <p class="mq-match-empty-title">${canForce ? '资料未达匹配门槛' : '加载失败'}</p>
      <p class="hint">${esc(message || '请稍后重试')}</p>
      ${gaps}
      <div class="mq-match-error-actions">
        ${retryFn ? '<button type="button" class="btn-secondary" id="btnMatchRetry">重试</button>' : ''}
        ${canForce ? '<button type="button" class="btn-primary" id="btnMatchForce">仍要匹配（红娘确认）</button>' : ''}
      </div>
    </div>`;
    $('btnMatchRetry')?.addEventListener('click', retryFn);
    $('btnMatchForce')?.addEventListener('click', opts.forceFn);
  }

  function showMatchRefreshingBanner(show) {
    matchBackgroundRefreshing = show;
    const banner = $('matchRefreshBanner');
    if (banner) banner.classList.toggle('hidden', !show);
  }

  function applyMatchData(data, opts = {}) {
    const el = $('matchResults');
    if (!el) return;
    matchResultsLoading = false;
    if (data.error) {
      showMatchErrorState(data.error, () => runMatch({ forceRefresh: true }), {
        code: data.code,
        eligibility: data.eligibility,
        matchPolicy: data.matchPolicy,
        forceFn: () => runMatch({ force: true, forceRefresh: true }),
      });
      matchSuggestionsCache = null;
      matchTargetCache = null;
      return;
    }
    const prevTargetId = matchTargetCache?.target?.memberId;
    matchTargetCache = data;
    matchSuggestionsCache = data.suggestions || [];
    if (data.target?.memberId && data.target.memberId !== prevTargetId) {
      resetMatchListViewState();
      resetMatchCompare();
    }
    try {
      renderMatchResults(opts);
    } catch (err) {
      console.error('renderMatchResults failed', err);
      showMatchErrorState(err.message || '渲染推荐结果失败', () => runMatch({ forceRefresh: true }));
      return;
    }
    renderMatchRecentFull();
  }

  function restoreMatchResultsForMember(memberId) {
    if (!memberId) { showMatchEmptyState(); return; }
    if (matchSuggestionsCache && matchTargetCache?.target?.memberId === memberId) {
      renderMatchResults({ fromCache: true });
      return;
    }
    if (applyCachedMatchResultsIfAvailable(memberId, { prefillMember: false })) return;
    runMatch();
  }

  async function refreshMatchInBackground(memberId) {
    if (!memberId || matchFetchPromises[`${memberId}:n:a`]) return;
    const entry = getMatchCacheEntry(memberId);
    if (entry && top3AiReportsReady(entry.data?.suggestions)) return;
    showMatchRefreshingBanner(true);
    try {
      const data = await fetchMatchResults(memberId, 12);
      if (matchSelectedMember?.memberId !== memberId) return;
      if (data.error) return;
      setMatchCacheEntry(memberId, data);
      applyMatchData(data, { fromCache: true });
    } catch (_) {
      /* keep showing cached results */
    } finally {
      showMatchRefreshingBanner(false);
    }
  }

  function renderPairBreakdown(compat, targetName, candName) {
    if (!compat?.dimensionBreakdown?.length) return '';
    const introTopics = (compat.introTopics || []).map(t => `<li>${esc(t)}</li>`).join('');
    const conflicts = (compat.conflictAreas || []).map(c => `<li class="warn-text">${esc(c)}</li>`).join('');
    const complementary = (compat.complementaryAreas || []).slice(0, 3).map(c => `<li>${esc(c)}</li>`).join('');

    return `
      <details class="mq-pair-detail">
        <summary>介绍建议</summary>
        <div class="mq-pair-compare-labels">
          <span>${esc(targetName)}</span>
          <span>${esc(candName)}</span>
        </div>
        ${compat.matchmakerNotes ? `<div class="mq-report-card compact"><p class="mq-report-text">${esc(compat.matchmakerNotes)}</p>
          <button type="button" class="mq-copy-inline btn-secondary" data-copy="${esc(compat.matchmakerNotes)}">复制红娘备注</button></div>` : ''}
        ${introTopics ? `<h5 class="mq-sub-title">建议破冰话题</h5><ul class="mq-hint-list">${introTopics}</ul>` : ''}
        ${conflicts ? `<h5 class="mq-sub-title warn-text">潜在冲突点</h5><ul class="mq-watch-list">${conflicts}</ul>` : ''}
        ${complementary ? `<h5 class="mq-sub-title">可互补区域</h5><ul class="mq-hint-list">${complementary}</ul>` : ''}
      </details>`;
  }

  function persistLastMatchMember(memberId) {
    if (!memberId) return;
    try { localStorage.setItem(MATCH_LAST_KEY, memberId); } catch (_) {}
  }

  function getLastMatchMemberId() {
    try { return localStorage.getItem(MATCH_LAST_KEY) || ''; } catch (_) { return ''; }
  }

  async function restoreLastMatchMember() {
    const id = getLastMatchMemberId();
    if (!id) { showMatchEmptyState(); return; }
    const hadCache = applyCachedMatchResultsIfAvailable(id);
    await selectMatchMemberById(id, false);
    if (!hadCache && matchSuggestionsCache == null) restoreMatchResultsForMember(id);
  }

  function switchMatchMode(mode) {
    matchMode = mode || 'suggest';
    document.querySelectorAll('#matchModeNav .mq-match-mode').forEach((btn) => {
      btn.classList.toggle('on', btn.dataset.matchMode === matchMode);
    });
    document.querySelectorAll('.mq-match-mode-panel').forEach((panel) => {
      panel.classList.toggle('hidden', panel.dataset.modePanel !== matchMode);
    });
    const results = $('matchResults');
    if (matchMode === 'manual') {
      if (!pairMemberA && !pairMemberB) {
        updateMatchResultsPaneClass('mq-match-split-right--idle');
        results.innerHTML = `<div class="mq-match-empty">
          <span class="mq-match-empty-ico" aria-hidden="true">🤝</span>
          <p class="mq-match-empty-title">选择两位会员</p>
          <p class="hint">左侧分别搜索会员 A 与 B，点击「计算契合度」查看双向评分</p>
        </div>`;
      }
    } else if (matchMode === 'recent') {
      renderMatchRecentFull();
      if (!matchSelectedMember) showMatchEmptyState('recent');
      else restoreMatchResultsForMember(matchSelectedMember.memberId);
    } else if (matchMode === 'copilot') {
      const adminPanel = $('copilotAdminPanel');
      if (window.CopilotAdmin?.loadPanel) CopilotAdmin.loadPanel(adminPanel);
      if (results) {
        updateMatchResultsPaneClass('mq-match-split-right--idle');
        results.innerHTML = `<div class="mq-match-empty mq-match-empty-compact">
          <span class="mq-match-empty-ico" aria-hidden="true">📊</span>
          <p class="mq-match-empty-title">Copilot 运营看板</p>
          <p class="hint">左侧查看采纳率、案例库与校准分桶；日常匹配请切回「为 TA 找推荐」</p>
        </div>`;
      }
    } else if (matchSelectedMember) {
      restoreMatchResultsForMember(matchSelectedMember.memberId);
    } else {
      showMatchEmptyState();
    }
  }

  function renderMatchSkeletonCard() {
    return `<div class="mq-match-skeleton-card">
      <div class="mq-match-skeleton-score"></div>
      <div class="mq-match-skeleton-body">
        <div class="mq-match-skeleton-bar w80"></div>
        <div class="mq-match-skeleton-bar w60"></div>
        <div class="mq-match-skeleton-bar w40"></div>
      </div>
    </div>`;
  }

  function ensureMatchResultsScaffoldForLoading() {
    if (matchSuggestionsCache == null) matchSuggestionsCache = [];
    const memberId = $('matchMemberSelect')?.value || matchSelectedMember?.memberId || '';
    if (!matchTargetCache?.target?.memberId && matchSelectedMember?.memberId) {
      matchTargetCache = { target: matchSelectedMember, suggestions: matchSuggestionsCache };
    }
    const entry = memberId ? getMatchCacheEntry(memberId, { allowStale: true }) : null;
    if (entry?.data?.target?.memberId === memberId) {
      if (!matchSuggestionsCache.length && Array.isArray(entry.data.suggestions) && entry.data.suggestions.length) {
        matchSuggestionsCache = entry.data.suggestions;
      }
      if (!matchTargetCache?.target?.memberId) matchTargetCache = entry.data;
    }
  }

  function renderMatchLoadingBody(count = 4) {
    return `<div class="mq-match-loading-state" aria-busy="true" aria-label="加载匹配建议">
      <div class="mq-match-loading-head">
        <span class="mq-match-refresh-spinner" aria-hidden="true"></span>
        <span class="mq-match-loading-text">正在生成匹配建议…</span>
      </div>
      <p class="hint mq-match-loading-hint">综合测评、三观、年龄与同城等维度评分中</p>
      ${Array.from({ length: count }, () => renderMatchSkeletonCard()).join('')}
    </div>`;
  }

  function showMatchLoadingSkeleton(count = 4) {
    const el = $('matchResults');
    if (!el) return;
    if (matchMode !== 'suggest') {
      matchResultsLoading = false;
      updateMatchResultsPaneClass('mq-match-split-right--loading');
      el.innerHTML = renderMatchLoadingBody(count);
      return;
    }
    const memberId = $('matchMemberSelect')?.value || matchSelectedMember?.memberId || '';
    if (memberId && applyCachedMatchResultsIfAvailable(memberId, { prefillMember: false })) {
      matchResultsLoading = false;
      if (isMatchFetchInFlight(memberId)) showMatchRefreshingBanner(true);
      return;
    }
    matchResultsLoading = true;
    matchLoadingSkeletonCount = count;
    ensureMatchResultsScaffoldForLoading();
    renderMatchResults({ loading: true });
  }

  function getMatchRecent() {
    try {
      const raw = localStorage.getItem(MATCH_RECENT_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr.slice(0, MATCH_RECENT_MAX) : [];
    } catch (_) {
      return [];
    }
  }

  function pushMatchRecent(member) {
    if (!member?.memberId) return;
    const p = member.profile || {};
    const entry = {
      memberId: member.memberId,
      name: p.name || member.memberId,
      gender: p.gender || '',
      city: p.city || '',
    };
    const list = getMatchRecent().filter((r) => r.memberId !== entry.memberId);
    list.unshift(entry);
    localStorage.setItem(MATCH_RECENT_KEY, JSON.stringify(list.slice(0, MATCH_RECENT_MAX)));
  }

  function renderMatchRecentFull() {
    const empty = $('matchRecentEmpty');
    const listEl = $('matchRecentFullList');
    if (!empty || !listEl) return;
    const recent = getMatchRecent();
    if (!recent.length) {
      empty.classList.remove('hidden');
      listEl.classList.add('hidden');
      listEl.innerHTML = '';
      return;
    }
    empty.classList.add('hidden');
    listEl.classList.remove('hidden');
    listEl.innerHTML = recent.map((r) =>
      `<button type="button" class="mq-match-recent-item${matchSelectedMember?.memberId === r.memberId ? ' on' : ''}" data-recent-full-id="${esc(r.memberId)}">
        <span class="mq-match-recent-item-avatar">${esc(memberInitial(r.name))}</span>
        <span class="mq-match-recent-item-body">
          <span class="mq-match-recent-item-name">${esc(r.name)}</span>
          <span class="mq-match-recent-item-meta">${esc(r.gender || '—')} · ${esc(r.city || '—')} · ${esc(r.memberId)}</span>
        </span>
      </button>`
    ).join('');
    listEl.querySelectorAll('[data-recent-full-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        switchMatchMode('suggest');
        selectMatchMemberById(btn.dataset.recentFullId, true);
      });
    });
  }

  function renderMatchRecent() {
    const wrap = $('matchRecentWrap');
    const listEl = $('matchRecentList');
    if (!wrap || !listEl) return;
    const recent = getMatchRecent();
    if (!recent.length) {
      wrap.hidden = true;
      return;
    }
    wrap.hidden = false;
    listEl.innerHTML = recent.map((r) =>
      `<button type="button" class="mq-match-recent-chip" data-recent-id="${esc(r.memberId)}">${esc(r.name)} · ${esc(r.gender || '—')}</button>`
    ).join('');
    listEl.querySelectorAll('[data-recent-id]').forEach((btn) => {
      btn.addEventListener('click', () => selectMatchMemberById(btn.dataset.recentId, true));
    });
    renderMatchRecentFull();
  }

  function getMatchGenderFilter() {
    return document.querySelector('#matchGenderChips .mq-chip-filter.on')?.dataset.matchGender || '';
  }

  function getMatchCityFilter() {
    const chip = document.querySelector('#matchCityChips .mq-chip-filter.on:not([data-match-city=""])');
    if (chip?.dataset.matchCity) return chip.dataset.matchCity;
    return ($('matchCityInput')?.value || '').trim();
  }

  function buildMatchSearchFilters(q) {
    const filters = { status: 'active', page: 1, pageSize: MATCH_SEARCH_PAGE_SIZE, sort: 'name' };
    if (q) filters.q = q;
    const gender = getMatchGenderFilter();
    if (gender) filters.gender = gender;
    const city = getMatchCityFilter();
    if (city) filters.city = city;
    return filters;
  }

  function memberInitial(name) {
    const s = String(name || '?').trim();
    return s ? s.charAt(0) : '?';
  }

  let matchEligibilityFetchToken = 0;

  async function refreshMatchSelectedEligibility(member) {
    if (!member?.memberId) return;
    const token = ++matchEligibilityFetchToken;
    try {
      const data = await ManageAPI.getMatchEligibility(member.memberId);
      if (token !== matchEligibilityFetchToken) return;
      if (matchSelectedMember?.memberId !== member.memberId) return;
      const card = $('matchSelectedCard');
      if (!card || card.hidden) return;
      card.querySelector('.mq-match-elig-banner')?.remove();
      if (data.ok) return;
      const ui = window.MatchEligibilityUI;
      if (!ui) return;
      const wrap = document.createElement('div');
      wrap.innerHTML = ui.renderMatchIneligibleBlock({
        message: '补全以下项后可生成匹配建议',
        eligibility: data.eligibility,
        matchPolicy: data.matchPolicy,
        code: 'MATCH_PROFILE_INCOMPLETE',
        compact: true,
        esc,
      });
      const node = wrap.firstElementChild;
      if (node) card.appendChild(node);
    } catch (_) { /* ignore */ }
  }

  function renderMatchSelectedCard(member) {
    const card = $('matchSelectedCard');
    if (!card) return;
    if (!member) {
      card.hidden = true;
      card.innerHTML = '';
      return;
    }
    const p = member.profile || {};
    const rem = member.dateQuotaRemaining ?? Math.max(0, (member.dateQuotaTotal ?? 1) - (member.dateQuotaUsed ?? 0));
    const assessDone = !!(member.assessment?.dimensions || member.assessment?.report);
    const completeness = memberCompletenessPct(member);
    const seekerMin = matchPolicyConfig?.seekerMin ?? 55;
    card.hidden = false;
    card.innerHTML = `<div class="mq-match-selected-head">
      <div class="mq-match-selected-avatar" aria-hidden="true">${esc(memberInitial(p.name))}</div>
      <div class="mq-match-selected-info">
        <strong>${esc(p.name || member.memberId)}</strong>
        <span class="hint">${esc(p.gender || '—')} · ${esc(p.city || '—')} · ${esc(p.occupation || '—')}</span>
        <div class="mq-match-selected-tags">
          <span class="mq-match-tag">ID ${esc(member.memberId)}</span>
          ${p.phone ? `<span class="mq-match-tag">${esc(p.phone)}</span>` : ''}
          <span class="mq-match-tag${completeness < seekerMin ? ' warn' : ''}">资料 ${completeness}%</span>
          <span class="mq-match-tag${rem <= 0 ? ' warn' : ''}">${rem <= 0 ? '无派对次数' : `剩 ${rem} 次派对`}</span>
          <span class="mq-match-tag${assessDone ? '' : ' warn'}">${assessDone ? '已测评' : '未测评'}</span>
        </div>
      </div>
      <button type="button" class="mq-match-clear-btn" id="btnMatchClear" aria-label="清除选择">清除</button>
    </div>`;
    $('btnMatchClear')?.addEventListener('click', clearMatchMember);
  }

  function showMatchEmptyState(variant) {
    const el = $('matchResults');
    if (!el) return;
    updateMatchResultsPaneClass('mq-match-split-right--idle');
    const isRecent = variant === 'recent';
    el.innerHTML = `<div class="mq-match-empty mq-match-empty-idle" id="matchEmptyState">
      <span class="mq-match-empty-ico" aria-hidden="true">${isRecent ? '🕐' : '✨'}</span>
      <p class="mq-match-empty-title">${isRecent ? '从最近列表选择会员' : '请先选择一位会员'}</p>
      <p class="hint">${isRecent ? '点选左侧会员后将在此展示匹配建议' : '左侧搜索或点选会员后，匹配建议将显示在此'}</p>
      <div class="mq-match-empty-steps" aria-label="操作步骤">
        <span class="mq-match-empty-step"><em>1</em> 搜索并选择会员</span>
        <span class="mq-match-empty-step"><em>2</em> 点击「生成匹配建议」</span>
      </div>
    </div>`;
  }

  function hideMatchDropdown(dropdownId) {
    const dd = $(dropdownId || 'matchMemberDropdown');
    if (dd) dd.classList.add('hidden');
  }

  function renderMatchDropdown(members, opts = {}, dropdownId = 'matchMemberDropdown', onPick) {
    const dd = $(dropdownId);
    if (!dd) return;
    dd.classList.remove('hidden');
    if (opts.loading) {
      dd.innerHTML = '<p class="mq-match-dropdown-hint">搜索中…</p>';
      return;
    }
    if (opts.hint) {
      dd.innerHTML = `<p class="mq-match-dropdown-hint">${esc(opts.hint)}</p>`;
      return;
    }
    if (!members?.length) {
      dd.innerHTML = '<p class="mq-match-dropdown-hint">未找到匹配的会员</p>';
      return;
    }
    dd.innerHTML = members.map((m) => {
      const p = m.profile || {};
      const assess = m.assessment?.dimensions ? ' · 已测评' : '';
      const richMeta = [
        p.gender || '—',
        m.age ? `${m.age}岁` : '',
        p.city || '',
        p.height ? `${p.height}cm` : '',
        p.education || '',
        p.income || '',
        p.appearanceType ? `颜值:${p.appearanceType}` : '',
      ].filter(Boolean).join(' · ');
      return `<button type="button" class="mq-match-option" data-pick-id="${esc(m.memberId)}" role="option">
        <span class="mq-match-option-avatar">${esc(memberInitial(p.name))}</span>
        <span class="mq-match-option-body">
          <span class="mq-match-option-name">${esc(p.name || m.memberId)}</span>
          <span class="mq-match-option-meta">${esc(richMeta || '资料待补')}${assess} · ${esc(m.memberId)}</span>
        </span>
      </button>`;
    }).join('');
    dd.querySelectorAll('[data-pick-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const m = members.find((x) => x.memberId === btn.dataset.pickId);
        if (m) onPick(m);
        hideMatchDropdown(dropdownId);
      });
    });
  }

  async function searchMatchMembers(q) {
    if (!AdminAuthSession.isLoggedIn()) return;
    renderMatchDropdown([], { loading: true }, 'matchMemberDropdown', selectMatchMember);
    try {
      const data = await MemberAPI.listMembers('', buildMatchSearchFilters(q));
      renderMatchDropdown(data.members || [], {}, 'matchMemberDropdown', selectMatchMember);
    } catch (e) {
      renderMatchDropdown([], { hint: e.message }, 'matchMemberDropdown', selectMatchMember);
    }
  }

  async function searchPairMembers(q, side) {
    if (!AdminAuthSession.isLoggedIn()) return;
    const dropdownId = side === 'A' ? 'pairMemberDropdownA' : 'pairMemberDropdownB';
    const onPick = side === 'A' ? selectPairMemberA : selectPairMemberB;
    renderMatchDropdown([], { loading: true }, dropdownId, onPick);
    try {
      const filters = { status: 'active', page: 1, pageSize: MATCH_SEARCH_PAGE_SIZE, sort: 'name', ...getPairAdvancedFilters(side) };
      if (q) filters.q = q;
      const data = await MemberAPI.listMembers('', filters);
      renderMatchDropdown(data.members || [], {}, dropdownId, onPick);
    } catch (e) {
      renderMatchDropdown([], { hint: e.message }, dropdownId, onPick);
    }
  }

  function cleanInfo(value, fallback = '未填') {
    if (value == null) return fallback;
    if (Array.isArray(value)) return value.filter(Boolean).join('、') || fallback;
    const text = String(value).trim();
    return text || fallback;
  }

  function pairMemberAge(member) {
    return member?.profile?.age || member?.age || '';
  }

  function pairProfileCompleteness(member) {
    const p = member?.profile || {};
    const v = member?.values || {};
    const m = member?.match || {};
    const pp = m.partnerPrefs || {};
    const checks = [
      p.name, p.gender, pairMemberAge(member), p.city, p.height, p.education, p.occupation, p.income,
      p.marital, p.children, p.housing, p.car, m.seekingType, m.wantChildren, m.acceptLongDistance,
      v.personalityDesc, v.feelsLovedDesc, v.loveExperience, v.sincerityStyle, v.idealRelationship,
      v.hobbies, v.loveLanguage, v.conflictStyle, v.communicationPace, v.familyBoundary, v.moneyStyle,
      pp.ageMin || pp.ageMax,
      pp.educationMin, pp.acceptMarital, pp.acceptPartnerChildren,
    ];
    const filled = checks.filter((x) => cleanInfo(x, '')).length;
    return Math.round((filled / checks.length) * 100);
  }

  function pairMissingHints(member) {
    const p = member?.profile || {};
    const v = member?.values || {};
    const m = member?.match || {};
    const pp = m.partnerPrefs || {};
    const rows = [
      ['年龄', pairMemberAge(member)],
      ['城市', p.city],
      ['收入', p.income],
      ['婚史/子女', p.marital && p.children],
      ['自我描述', v.personalityDesc],
      ['恋爱经历', v.loveExperience],
      ['真诚期待', v.sincerityStyle],
      ['理想相处', v.idealRelationship],
      ['情感表达', v.loveLanguage],
      ['冲突处理', v.conflictStyle],
      ['沟通节奏', v.communicationPace],
      ['家庭边界', v.familyBoundary],
      ['婚恋目标', m.seekingType],
      ['生育意愿', m.wantChildren],
      ['择偶年龄', pp.ageMin || pp.ageMax || m.ageRange],
      ['择偶婚史', pp.acceptMarital],
    ];
    return rows.filter(([, value]) => !cleanInfo(value, '')).map(([label]) => label).slice(0, 5);
  }

  function pairPrefSummary(member) {
    const m = member?.match || {};
    const pp = m.partnerPrefs || {};
    return [
      ['年龄', pp.ageMin != null || pp.ageMax != null ? `${pp.ageMin ?? '—'}-${pp.ageMax ?? '—'}岁` : m.ageRange],
      ['身高', pp.heightMin != null || pp.heightMax != null ? `${pp.heightMin ?? '—'}-${pp.heightMax ?? '—'}cm` : ''],
      ['学历', pp.educationMin],
      ['收入', pp.incomeMin],
      ['城市', pp.cityPreference || cleanInfo(pp.preferredCities, '')],
      ['婚史', pp.acceptMarital],
      ['子女', pp.acceptPartnerChildren],
      ['颜值', cleanInfo(pp.appearanceTypePrefs, '')],
    ].filter(([, value]) => cleanInfo(value, ''));
  }

  function renderPairFacts(member) {
    const p = member.profile || {};
    const m = member.match || {};
    const rows = [
      ['基础', [p.gender, pairMemberAge(member) ? `${pairMemberAge(member)}岁` : '', p.city, p.height ? `${p.height}cm` : ''].filter(Boolean).join(' · ')],
      ['现实', [p.education, p.occupation, p.income].filter(Boolean).join(' · ')],
      ['婚育', [p.marital, p.children, m.wantChildren ? `生育：${m.wantChildren}` : ''].filter(Boolean).join(' · ')],
      ['目标', [m.seekingType, m.marriagePlan, m.acceptLongDistance ? `异地：${m.acceptLongDistance}` : ''].filter(Boolean).join(' · ')],
    ];
    return rows.map(([label, value]) => `<div class="mq-pair-fact"><span>${label}</span><strong>${esc(value || '未填')}</strong></div>`).join('');
  }

  function renderPairSelectedCard(member, side) {
    const card = side === 'A' ? $('pairSelectedA') : $('pairSelectedB');
    if (!card) return;
    if (!member) {
      card.hidden = true;
      card.innerHTML = '';
      return;
    }
    const p = member.profile || {};
    const rem = member.dateQuotaRemaining ?? Math.max(0, (member.dateQuotaTotal ?? 1) - (member.dateQuotaUsed ?? 0));
    const assessDone = !!(member.assessment?.dimensions || member.assessment?.report);
    const completeness = pairProfileCompleteness(member);
    const missing = pairMissingHints(member);
    const prefs = pairPrefSummary(member);
    const assessUrl = `member-assessment.html?memberId=${encodeURIComponent(member.memberId)}`;
    card.hidden = false;
    card.innerHTML = `<div class="mq-pair-profile-card">
      <div class="mq-pair-profile-head">
        <div class="mq-match-selected-avatar" aria-hidden="true">${esc(memberInitial(p.name))}</div>
        <div class="mq-match-selected-info">
          <strong>${esc(p.name || member.memberId)}</strong>
          <span class="hint">${esc(member.memberId)}${p.phone ? ` · ${esc(p.phone)}` : ''}</span>
        </div>
        <button type="button" class="mq-match-clear-btn pair-clear-btn" data-pair-side="${side}" aria-label="清除">清除</button>
      </div>
      <div class="mq-pair-status-row">
        <span class="mq-match-tag${completeness < 70 ? ' warn' : ''}">资料 ${completeness}%</span>
        <span class="mq-match-tag${assessDone ? '' : ' warn'}">${assessDone ? '已测评' : '未测评'}</span>
        <span class="mq-match-tag${rem <= 0 ? ' warn' : ''}">${rem <= 0 ? '无派对次数' : `剩 ${rem} 次派对`}</span>
        ${p.appearanceType ? `<span class="mq-match-tag">颜值：${esc(p.appearanceType)}</span>` : ''}
      </div>
      <div class="mq-pair-facts">${renderPairFacts(member)}</div>
      <div class="mq-pair-pref-box">
        <strong>择偶重点</strong>
        <div class="mq-pair-pref-tags">
          ${prefs.length ? prefs.slice(0, 8).map(([k, v]) => `<span>${esc(k)}：${esc(v)}</span>`).join('') : '<span class="muted">暂无明确择偶要求</span>'}
        </div>
      </div>
      ${missing.length ? `<div class="mq-pair-missing">待补：${missing.map(esc).join('、')}</div>` : ''}
      <div class="mq-pair-card-actions">
        <button type="button" class="btn-secondary mq-btn-sm mq-profile-edit-link" data-member-id="${esc(member.memberId)}">编辑资料</button>
        <a class="btn-secondary mq-btn-sm" href="${assessUrl}" target="_blank" rel="noopener">${assessDone ? '查看测评' : '去测评'}</a>
      </div>
    </div>`;
    card.querySelector('.pair-clear-btn')?.addEventListener('click', () => {
      if (side === 'A') clearPairMemberA();
      else clearPairMemberB();
    });
    bindProfileEditLinks(card);
  }

  function selectPairMemberA(member) {
    pairMemberA = member;
    $('pairMemberSelectA').value = member.memberId;
    $('pairMemberSearchA').value = member.profile?.name || member.memberId;
    renderPairSelectedCard(member, 'A');
  }

  function selectPairMemberB(member) {
    pairMemberB = member;
    $('pairMemberSelectB').value = member.memberId;
    $('pairMemberSearchB').value = member.profile?.name || member.memberId;
    renderPairSelectedCard(member, 'B');
  }

  function clearPairMemberA() {
    pairMemberA = null;
    if ($('pairMemberSelectA')) $('pairMemberSelectA').value = '';
    if ($('pairMemberSearchA')) $('pairMemberSearchA').value = '';
    renderPairSelectedCard(null, 'A');
    hideMatchDropdown('pairMemberDropdownA');
  }

  function clearPairMemberB() {
    pairMemberB = null;
    if ($('pairMemberSelectB')) $('pairMemberSelectB').value = '';
    if ($('pairMemberSearchB')) $('pairMemberSearchB').value = '';
    renderPairSelectedCard(null, 'B');
    hideMatchDropdown('pairMemberDropdownB');
  }

  function clearPairMembers() {
    clearPairMemberA();
    clearPairMemberB();
    if (matchMode === 'manual') {
      updateMatchResultsPaneClass('mq-match-split-right--idle');
      const results = $('matchResults');
      if (results) {
        results.innerHTML = `<div class="mq-match-empty">
          <span class="mq-match-empty-ico" aria-hidden="true">🤝</span>
          <p class="mq-match-empty-title">选择两位会员</p>
          <p class="hint">左侧先核对客户资料，确认后点击「计算契合度」</p>
        </div>`;
      }
    }
  }

  function getPairAdvancedFilters(side) {
    const root = document.querySelector(`[data-pair-filter-side="${side}"]`);
    if (!root) return {};
    const filters = {};
    root.querySelectorAll('[data-pair-filter]').forEach((el) => {
      const key = el.dataset.pairFilter;
      const value = String(el.value || '').trim();
      if (key && value) filters[key] = value;
    });
    return filters;
  }

  function clearPairAdvancedFilters(side) {
    const root = document.querySelector(`[data-pair-filter-side="${side}"]`);
    if (!root) return;
    root.querySelectorAll('[data-pair-filter]').forEach((el) => { el.value = ''; });
  }

  function triggerPairSearch(side) {
    const input = side === 'A' ? $('pairMemberSearchA') : $('pairMemberSearchB');
    searchPairMembers(input?.value.trim() || '', side);
  }

  function swapPairMembers() {
    const a = pairMemberA;
    const b = pairMemberB;
    if (!a && !b) return;
    if (b) selectPairMemberA(b);
    else clearPairMemberA();
    if (a) selectPairMemberB(a);
    else clearPairMemberB();
  }

  async function loadMatchCityChips() {
    if (!AdminAuthSession.isLoggedIn() || matchCityOptions.length) return;
    try {
      const data = await MemberAPI.listMembers('', { status: 'active', pageSize: 100, page: 1 });
      const cities = new Set();
      (data.members || []).forEach((m) => {
        const c = (m.profile?.city || '').trim();
        if (c) cities.add(c);
      });
      matchCityOptions = [...cities].sort((a, b) => a.localeCompare(b, 'zh-CN')).slice(0, 8);
      const chips = $('matchCityChips');
      if (!chips || !matchCityOptions.length) return;
      matchCityOptions.forEach((city) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'mq-chip-filter';
        btn.dataset.matchCity = city;
        btn.textContent = city;
        chips.appendChild(btn);
      });
      chips.querySelectorAll('.mq-chip-filter').forEach((chip) => {
        chip.addEventListener('click', () => {
          chips.querySelectorAll('.mq-chip-filter').forEach((c) => c.classList.toggle('on', c === chip));
          const cityInput = $('matchCityInput');
          if (cityInput) cityInput.value = chip.dataset.matchCity || '';
          const q = $('matchMemberSearch')?.value.trim();
          if (q || chip.dataset.matchCity) searchMatchMembers(q);
        });
      });
    } catch (_) {}
  }

  function selectMatchMember(member, opts = {}) {
    if (!member?.memberId) return;
    const shouldRun = opts.autoRun || (opts.autoRun !== false && matchMode === 'suggest' && !opts.skipRun);
    const forceRefresh = opts.forceRefresh === true;
    const sameMember = matchSelectedMember?.memberId === member.memberId;
    matchSelectedMember = member;
    $('matchMemberSelect').value = member.memberId;
    const p = member.profile || {};
    if ($('matchMemberSearch')) $('matchMemberSearch').value = p.name || member.memberId;
    renderMatchSelectedCard(member);
    void refreshMatchSelectedEligibility(member);
    pushMatchRecent(member);
    renderMatchRecent();
    persistLastMatchMember(member.memberId);
    location.hash = `match-${encodeURIComponent(member.memberId)}`;
    if (!opts.skipEmpty && !shouldRun) {
      const entry = getMatchCacheEntry(member.memberId, { allowStale: true });
      if (entry) applyMatchData(entry.data);
      else {
        matchSuggestionsCache = null;
        matchTargetCache = null;
        showMatchEmptyState();
      }
      return;
    }
    if (shouldRun) {
      if (sameMember && !forceRefresh) restoreMatchResultsForMember(member.memberId);
      else runMatch({ forceRefresh });
    }
  }

  async function selectMatchMemberById(memberId, autoRun = false) {
    if (!memberId) { clearMatchMember(); return; }
    if (matchSelectedMember?.memberId === memberId) {
      if (autoRun) restoreMatchResultsForMember(memberId);
      return;
    }
    applyCachedMatchResultsIfAvailable(memberId);
    try {
      const data = await MemberAPI.listMembers('', { q: memberId, pageSize: 10, page: 1, status: 'active' });
      const m = (data.members || []).find((x) => x.memberId === memberId);
      if (m) selectMatchMember(m, { autoRun });
      else selectMatchMember({ memberId, profile: { name: memberId } }, { autoRun });
    } catch (_) {
      selectMatchMember({ memberId, profile: { name: memberId } }, { autoRun });
    }
  }

  function clearMatchMember() {
    matchSelectedMember = null;
    matchSuggestionsCache = null;
    matchTargetCache = null;
    resetMatchListViewState();
    resetMatchCompare();
    if ($('matchMemberSelect')) $('matchMemberSelect').value = '';
    if ($('matchMemberSearch')) $('matchMemberSearch').value = '';
    renderMatchSelectedCard(null);
    hideMatchDropdown('matchMemberDropdown');
    clearMatchHashFromUrl();
    showMatchEmptyState();
    renderMatchRecentFull();
  }

  function bindMatchPickerEvents() {
    const search = $('matchMemberSearch');
    search?.addEventListener('input', () => {
      clearTimeout(matchSearchTimer);
      const q = search.value.trim();
      if (!q) {
        hideMatchDropdown('matchMemberDropdown');
        return;
      }
      matchSearchTimer = setTimeout(() => searchMatchMembers(q), 300);
    });
    search?.addEventListener('focus', () => {
      const q = search.value.trim();
      if (q) searchMatchMembers(q);
      else renderMatchDropdown([], { hint: '输入姓名、手机或会员 ID 开始搜索' });
    });
    search?.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') hideMatchDropdown();
    });

    document.querySelectorAll('#matchGenderChips .mq-chip-filter').forEach((chip) => {
      chip.addEventListener('click', () => {
        document.querySelectorAll('#matchGenderChips .mq-chip-filter').forEach((c) => c.classList.toggle('on', c === chip));
        const q = search?.value.trim();
        if (q) searchMatchMembers(q);
      });
    });

    $('matchCityInput')?.addEventListener('input', () => {
      document.querySelectorAll('#matchCityChips .mq-chip-filter').forEach((c) => {
        c.classList.toggle('on', c.dataset.matchCity === '' && !$('matchCityInput').value.trim());
      });
      clearTimeout(matchSearchTimer);
      const q = search?.value.trim();
      if (q) matchSearchTimer = setTimeout(() => searchMatchMembers(q), 350);
    });

    document.addEventListener('click', (e) => {
      if (!e.target.closest('.mq-match-search-wrap')) {
        hideMatchDropdown('matchMemberDropdown');
        hideMatchDropdown('pairMemberDropdownA');
        hideMatchDropdown('pairMemberDropdownB');
      }
    });

    renderMatchRecent();
    loadMatchCityChips();
    bindPairPickerEvents();
  }

  function bindPairPickerEvents() {
    const searchA = $('pairMemberSearchA');
    const searchB = $('pairMemberSearchB');
    searchA?.addEventListener('input', () => {
      clearTimeout(pairSearchTimerA);
      const q = searchA.value.trim();
      if (!q) { hideMatchDropdown('pairMemberDropdownA'); return; }
      pairSearchTimerA = setTimeout(() => searchPairMembers(q, 'A'), 300);
    });
    searchA?.addEventListener('focus', () => {
      const q = searchA.value.trim();
      if (q) searchPairMembers(q, 'A');
      else renderMatchDropdown([], { hint: '输入姓名、手机或会员 ID' }, 'pairMemberDropdownA', selectPairMemberA);
    });
    searchB?.addEventListener('input', () => {
      clearTimeout(pairSearchTimerB);
      const q = searchB.value.trim();
      if (!q) { hideMatchDropdown('pairMemberDropdownB'); return; }
      pairSearchTimerB = setTimeout(() => searchPairMembers(q, 'B'), 300);
    });
    searchB?.addEventListener('focus', () => {
      const q = searchB.value.trim();
      if (q) searchPairMembers(q, 'B');
      else renderMatchDropdown([], { hint: '输入姓名、手机或会员 ID' }, 'pairMemberDropdownB', selectPairMemberB);
    });

    document.querySelectorAll('[data-pair-filter-search]').forEach((btn) => {
      btn.addEventListener('click', () => triggerPairSearch(btn.dataset.pairFilterSearch));
    });
    document.querySelectorAll('[data-pair-filter-clear]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const side = btn.dataset.pairFilterClear;
        clearPairAdvancedFilters(side);
        triggerPairSearch(side);
      });
    });
    document.querySelectorAll('[data-pair-filter-side] [data-pair-filter]').forEach((el) => {
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          const side = el.closest('[data-pair-filter-side]')?.dataset.pairFilterSide;
          if (side) triggerPairSearch(side);
        }
      });
      if (el.tagName === 'SELECT') {
        el.addEventListener('change', () => {
          const side = el.closest('[data-pair-filter-side]')?.dataset.pairFilterSide;
          if (side) triggerPairSearch(side);
        });
      }
    });
  }

  function bindMatchModeNav() {
    document.querySelectorAll('#matchModeNav .mq-match-mode').forEach((btn) => {
      btn.addEventListener('click', () => switchMatchMode(btn.dataset.matchMode));
    });
  }

  const MATCH_FEEDBACK_DONE_LABELS = {
    arrange_date: '已记录 · 安排见面',
    phone_first: '已加入候选池',
    hold: '已标记 · 继续观察',
    reject: '已忽略推荐',
    cancel_pool: '已取消候选',
    helpful: '已标记有帮助',
    not_helpful: '已标记无帮助',
  };

  function appendMatchFeedbackHistory(bar, decision) {
    if (window.MatchCopilot?.appendPairFeedbackToHistory) {
      MatchCopilot.appendPairFeedbackToHistory(bar, decision);
      return;
    }
    const card = bar.closest('.mq-md3, .mq-copilot-card');
    if (!card) return;
    const panel = card.querySelector('.mq-md3-panel--history .mq-md3-panel-body');
    if (!panel) return;
    const label = MATCH_FEEDBACK_DONE_LABELS[decision] || '已记录';
    const empty = panel.querySelector('.mq-md3-empty');
    if (empty) {
      panel.innerHTML = `<ol class="mq-md3-timeline"><li><time>刚刚</time><p>${esc(label)}</p></li></ol>`;
      return;
    }
    const list = panel.querySelector('.mq-md3-timeline');
    if (!list) return;
    const li = document.createElement('li');
    li.innerHTML = `<time>刚刚</time><p>${esc(label)}</p>`;
    list.prepend(li);
  }

  function isRejectedMatchSuggestion(s) {
    const hist = s?.decisionReport?.pairFeedbackHistory;
    return Array.isArray(hist) && hist.length > 0 && hist[0]?.decision === 'reject';
  }

  function removeRejectedMatchSuggestion(seekerId, candidateId) {
    if (!matchSuggestionsCache || !candidateId) return false;
    const before = matchSuggestionsCache.length;
    matchSuggestionsCache = matchSuggestionsCache.filter((s) => s.member?.memberId !== candidateId);
    if (matchSuggestionsCache.length === before) return false;
    const memberId = seekerId || matchTargetCache?.target?.memberId || matchSelectedMember?.memberId;
    if (memberId) {
      const entry = getMatchCacheEntry(memberId, { allowStale: true });
      if (entry?.data) {
        entry.data.suggestions = matchSuggestionsCache;
        setMatchCacheEntry(memberId, entry.data);
      }
    }
    matchListOpenRank = 0;
    renderMatchResults();
    return true;
  }

  function getLatestPairFeedbackFromSuggestion(s) {
    if (window.MatchCopilot?.getLatestPairFeedback) {
      return MatchCopilot.getLatestPairFeedback(s?.decisionReport);
    }
    const hist = s?.decisionReport?.pairFeedbackHistory;
    if (!Array.isArray(hist) || !hist.length) return null;
    return hist[0];
  }

  function isCandidatePoolEntry(s) {
    if (window.MatchCopilot?.pairFeedbackIsActive) {
      return MatchCopilot.pairFeedbackIsActive(s?.decisionReport, 'phone_first');
    }
    const hist = s?.decisionReport?.pairFeedbackHistory;
    if (!Array.isArray(hist) || !hist.length) return false;
    for (const fb of hist) {
      const d = fb?.decision;
      if (d === 'cancel_pool') return false;
      if (d === 'phone_first') return true;
    }
    return false;
  }

  function collectCandidatePoolSuggestions(suggestions) {
    if (!Array.isArray(suggestions)) return [];
    return suggestions
      .filter((s) => isCandidatePoolEntry(s))
      .sort((a, b) => (b.score - a.score) || String(a.member?.profile?.name || '').localeCompare(String(b.member?.profile?.name || ''), 'zh-CN'));
  }

  function patchSuggestionPairFeedback(seekerId, candidateId, decision) {
    if (!matchSuggestionsCache || !candidateId || !decision) return;
    const suggestion = matchSuggestionsCache.find((s) => s.member?.memberId === candidateId);
    if (!suggestion) return;
    if (!suggestion.decisionReport) suggestion.decisionReport = {};
    const hist = Array.isArray(suggestion.decisionReport.pairFeedbackHistory)
      ? suggestion.decisionReport.pairFeedbackHistory
      : [];
    suggestion.decisionReport.pairFeedbackHistory = [
      {
        createdAt: new Date().toISOString(),
        decision,
        label: MATCH_FEEDBACK_DONE_LABELS[decision] || decision,
      },
      ...hist,
    ];
    const memberId = seekerId || matchTargetCache?.target?.memberId || matchSelectedMember?.memberId;
    if (memberId) {
      const entry = getMatchCacheEntry(memberId, { allowStale: true });
      if (entry?.data?.suggestions) {
        entry.data.suggestions = matchSuggestionsCache;
        setMatchCacheEntry(memberId, entry.data);
      }
    }
  }

  function renderMatchResultsTabs(recCount, poolCount, opts = {}) {
    const recOn = matchResultsTab === 'recommendations';
    const poolOn = matchResultsTab === 'candidates';
    const recDisplay = opts.loadingRec && recCount === 0 ? '…' : recCount;
    return `<div class="mq-match-results-tabs" role="tablist" aria-label="匹配结果视图">
      <button type="button" class="mq-match-results-tab${recOn ? ' on' : ''}" role="tab" data-match-tab="recommendations" aria-selected="${recOn ? 'true' : 'false'}" id="matchTabRecommendations">
        推荐结果 <span class="mq-match-results-tab-count">(${recDisplay})</span>
      </button>
      <button type="button" class="mq-match-results-tab${poolOn ? ' on' : ''}" role="tab" data-match-tab="candidates" aria-selected="${poolOn ? 'true' : 'false'}" id="matchTabCandidates">
        候选列表 <span class="mq-match-results-tab-count">(${poolCount})</span>
      </button>
    </div>`;
  }

  function renderCandidatePoolPanel(data, poolSuggestions) {
    if (!poolSuggestions.length) {
      return `<div class="mq-match-pool-empty" role="status">
        <span class="mq-match-empty-ico" aria-hidden="true">📌</span>
        <p class="mq-match-empty-title">候选池还是空的</p>
        <p class="hint">在「推荐结果」中点击「加入候选池」，适合先电话沟通的嘉宾会集中在这里，方便后续安排派对或回看报告。</p>
      </div>`;
    }
    const rows = poolSuggestions.map((s, i) => {
      const candidateId = s.member?.memberId || '';
      const rank = s.displayRank != null ? s.displayRank : i + 1;
      const isOpen = matchPoolOpenCandidateId
        ? matchPoolOpenCandidateId === candidateId
        : i === 0;
      if (window.MatchCopilot?.renderDecisionCardMatchmaker) {
        return MatchCopilot.renderDecisionCardMatchmaker(s, data, rank, esc, { isOpen, dockMode: 'pool' });
      }
      const p = s.member?.profile || {};
      const name = p.name || candidateId || '—';
      return `<article class="mq-match-pool-row" data-candidate-id="${esc(candidateId)}"><strong>${esc(name)}</strong> · ${s.score}分</article>`;
    }).join('');
    return `<div class="mq-copilot-list mq-match-pool-list" role="tabpanel" aria-labelledby="matchTabCandidates">${rows}</div>`;
  }

  function applyMatchFeedbackButtonState(bar, decision) {
    if (!bar || !decision) return;
    const prevState = (bar.dataset.feedbackState || '').split(',').filter(Boolean);
    if (!prevState.includes(decision)) prevState.push(decision);
    bar.dataset.feedbackState = prevState.join(',');
    bar.querySelectorAll('.mq-copilot-act').forEach((peer) => {
      const peerDecision = peer.dataset.decision || '';
      if (['helpful', 'not_helpful'].includes(peerDecision)) return;
      if (peerDecision !== decision) return;
      if (peerDecision === 'phone_first' || peerDecision === 'hold') {
        peer.remove();
      } else {
        peer.textContent = MATCH_FEEDBACK_DONE_LABELS[decision] || '已记录';
        peer.disabled = true;
      }
    });
    const card = bar.closest('.mq-copilot-card');
    if (card && ['phone_first', 'hold', 'arrange_date'].includes(decision)) {
      const title = card.querySelector('.mq-copilot-card-title');
      if (title && decision === 'phone_first' && !title.querySelector('.mq-md3-feedback-badge--phone_first')) {
        const span = document.createElement('span');
        span.className = 'mq-md3-feedback-badge mq-md3-feedback-badge--phone_first';
        span.textContent = '已入候选池';
        title.appendChild(span);
      } else if (title && decision === 'hold' && !title.querySelector('.mq-md3-feedback-badge--hold')) {
        const span = document.createElement('span');
        span.className = 'mq-md3-feedback-badge mq-md3-feedback-badge--hold';
        span.textContent = '继续观察';
        title.appendChild(span);
      } else if (title && decision === 'arrange_date' && !title.querySelector('.mq-md3-feedback-badge--arrange_date')) {
        const span = document.createElement('span');
        span.className = 'mq-md3-feedback-badge mq-md3-feedback-badge--arrange_date';
        span.textContent = '已安排见面';
        title.appendChild(span);
      }
    }
  }

  /** 匹配反馈按钮 — 事件委托，避免 innerHTML 重绘后丢失绑定 */
  function bindMatchFeedbackDelegation() {
    const root = $('matchResults');
    if (!root || root.dataset.copilotFeedbackBound === '1') return;
    root.dataset.copilotFeedbackBound = '1';
    root.addEventListener('click', async (e) => {
      const btn = e.target.closest('.mq-copilot-act');
      if (!btn || !root.contains(btn)) return;
      e.preventDefault();
      e.stopPropagation();

      const bar = btn.closest('.mq-copilot-feedback');
      if (!bar) return;

      const decision = btn.dataset.decision;
      const seekerId = (bar.dataset.seeker || '').trim();
      const candidateId = (bar.dataset.candidate || '').trim();
      const rawReportId = (bar.dataset.reportId || '').trim();
      const reportId = rawReportId || null;

      if (decision === 'arrange_date') {
        navigateToDateSetup(seekerId, candidateId);
        return;
      }

      if (!window.ManageAPI?.postDecisionFeedback) {
        alert('接口未加载，请刷新页面后重试');
        return;
      }
      if (!seekerId || !candidateId) {
        alert('缺少会员 ID，请重新选择会员后再试');
        return;
      }
      if (btn.disabled) return;

      const prevText = btn.textContent;
      btn.disabled = true;
      try {
        await ManageAPI.postDecisionFeedback({
          seekerId,
          candidateId,
          reportId,
          decision,
        });
        if (decision === 'reject') {
          appendMatchFeedbackHistory(bar, decision);
          if (!removeRejectedMatchSuggestion(seekerId, candidateId)) {
            const card = bar.closest('.mq-copilot-card, .mq-md3');
            card?.classList.add('mq-copilot-card--dismissed');
            card?.style.setProperty('display', 'none');
          }
          return;
        }
        if (decision === 'cancel_pool') {
          appendMatchFeedbackHistory(bar, decision);
          patchSuggestionPairFeedback(seekerId, candidateId, decision);
          if (matchPoolOpenCandidateId === candidateId) matchPoolOpenCandidateId = '';
          renderMatchResults({ fromCache: true });
          return;
        }
        applyMatchFeedbackButtonState(bar, decision);
        appendMatchFeedbackHistory(bar, decision);
        patchSuggestionPairFeedback(seekerId, candidateId, decision);
        if (decision === 'phone_first') {
          renderMatchResults({ fromCache: true });
        }
      } catch (err) {
        btn.disabled = false;
        btn.textContent = prevText;
        alert(err.message || '反馈失败');
      }
    });
  }

  function matchKeyTags(p, member, compat) {
    const tags = [];
    if (p.gender) tags.push({ text: p.gender });
    if (p.city) tags.push({ text: p.city });
    if (p.age) tags.push({ text: `${p.age}岁` });
    if (p.occupation) tags.push({ text: p.occupation });
    const seeking = member.match?.seekingType;
    if (seeking) tags.push({ text: seeking });
    if (compat?.score != null) {
      tags.push({ text: `测评 ${compat.score}%`, warn: compat.passesThreshold === false });
    }
    return tags;
  }

  function resetMatchListViewState() {
    matchListExpanded = false;
    matchListPage = 1;
    matchListOpenRank = 0;
    matchPoolOpenCandidateId = '';
    matchResultsTab = 'recommendations';
  }

  function matchScoreBandClass(score) {
    const n = Number(score) || 0;
    if (n >= 80) return 'mq-match-score-band-high';
    if (n >= 60) return 'mq-match-score-band-mid';
    return 'mq-match-score-band-low';
  }

  function computeMatchScoreStats(suggestions) {
    if (!suggestions?.length) return { count: 0, avg: 0, max: 0 };
    const scores = suggestions.map((s) => s.score);
    const sum = scores.reduce((a, b) => a + b, 0);
    return {
      count: suggestions.length,
      avg: Math.round(sum / suggestions.length),
      max: Math.max(...scores),
    };
  }

  function renderMatchSummaryStrip(stats) {
    if (!stats?.count) return '';
    return `<div class="mq-match-summary-strip" role="status">
      <span>共 <strong>${stats.count}</strong> 人</span>
      <span class="mq-match-summary-sep" aria-hidden="true">·</span>
      <span>均分 <strong class="${matchScoreBandClass(stats.avg)}">${stats.avg}</strong></span>
      <span class="mq-match-summary-sep" aria-hidden="true">·</span>
      <span>最高 <strong class="${matchScoreBandClass(stats.max)}">${stats.max}</strong></span>
    </div>`;
  }

  function getMatchPanelCollapsedPreview(suggestions) {
    if (!suggestions?.length) return '';
    const top = suggestions[0];
    const name = top.member?.profile?.name || top.member?.memberId || '—';
    return `<span class="mq-match-results-panel-preview">· ${esc(name)} ${top.score}分</span>`;
  }

  function renderMatchViewToggle() {
    return `<div class="mq-match-view-toggle" role="group" aria-label="列表样式">
      <button type="button" class="mq-match-view-btn${matchViewLayout === 'compact' ? ' on' : ''}" data-match-view="compact">紧凑列表</button>
      <button type="button" class="mq-match-view-btn${matchViewLayout === 'card' ? ' on' : ''}" data-match-view="card">详细卡片</button>
    </div>`;
  }

  function matchOneLineReason(s, ms) {
    const dr = s.decisionReport || {};
    const c = dr.decisionAiReport?.consultant_report || dr.consultant_report || {};
    const aiLine = dr.matchAdvice?.narrative || c.admin_summary || c.recommend_reason
      || (c.core_reason || [])[0]?.reason;
    if (aiLine && String(aiLine).trim()) {
      const t = humanizeMatchAiPreview(aiLine);
      return t.length > 72 ? `${t.slice(0, 72)}…` : t;
    }
    const reasons = window.AssessmentView?.pickEffectiveReasons
      ? AssessmentView.pickEffectiveReasons(s)
      : [];
    const line = reasons[0] || (window.AssessmentView?.pickSuggestionHighlight
      ? AssessmentView.pickSuggestionHighlight(s)
      : ((ms.whyRecommended || []).find((r) => !/^(从现有资料看，)?综合匹配 \d+ 分/.test(String(r)))
        || (ms.whyRecommended || [])[0]
        || (s.reasons || [])[0]
        || ''));
    const t = String(line).trim();
    if (!t) return '—';
    return t.length > 72 ? `${t.slice(0, 72)}…` : t;
  }

  function humanizeMatchAiPreview(text) {
    return String(text || '')
      .replace(/\bseeker\b/gi, '会员A')
      .replace(/\bcandidate\b/gi, '会员B')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  function matchAvatarInitial(name, memberId) {
    const src = (name || memberId || '?').trim();
    return src ? src.charAt(0).toUpperCase() : '?';
  }

  function renderMatchResultDetails(s, data, rank, opts = {}) {
    const p = s.member.profile || {};
    const ms = s.matchSuggestion || {};
    const essential = window.AssessmentView?.renderMatchPageReasonBlocks
      ? AssessmentView.renderMatchPageReasonBlocks(s, esc)
      : renderMatchWhyRedBlocks(s, ms, { essential: true });
    const { whyHtml, redHtml } = essential;
    const detailsHidden = opts.isOpen ? '' : ' hidden';
    return `<div class="mq-match-row-details" id="matchRowDetails-${rank}" role="region" aria-label="${esc(p.name || '')} 匹配详情"${detailsHidden}>
      <div class="mq-match-row-details-grid">
        <div class="mq-match-row-details-col mq-match-row-details-primary">
          ${whyHtml}
          ${redHtml}
          ${renderAstrologyBlock(s, data)}
        </div>
      </div>
      <div class="mq-item-actions">
        <button type="button" class="act-extend setup-date-btn" data-a="${esc(data.target.memberId)}" data-b="${esc(s.member.memberId)}">安排派对</button>
      </div>
    </div>`;
  }

  const ASTRO_SIGN_GLYPHS = ['♈', '♉', '♊', '♋', '♌', '♍', '♎', '♏', '♐', '♑', '♒', '♓'];

  function astroWheelSvg(chart) {
    const cx = 70;
    const cy = 70;
    const point = (lon, radius) => {
      const angle = (Number(lon) - 90) * Math.PI / 180;
      return [cx + radius * Math.cos(angle), cy + radius * Math.sin(angle)];
    };
    let body = `<circle cx="${cx}" cy="${cy}" r="62" class="mq-astro-wheel-ring"></circle>
      <circle cx="${cx}" cy="${cy}" r="45" class="mq-astro-wheel-inner"></circle>`;
    for (let i = 0; i < 12; i += 1) {
      const [x1, y1] = point(i * 30, 62);
      const [x2, y2] = point(i * 30, 55);
      const [gx, gy] = point(i * 30 + 15, 53);
      body += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" class="mq-astro-wheel-tick"></line>
        <text x="${gx.toFixed(1)}" y="${gy.toFixed(1)}" class="mq-astro-wheel-sign" text-anchor="middle" dominant-baseline="central">${ASTRO_SIGN_GLYPHS[i]}</text>`;
    }
    const placements = (chart?.placements || []).filter((p) => ['sun', 'moon', 'mercury', 'venus', 'mars'].includes(p.key));
    placements.forEach((p, idx) => {
      const [x, y] = point(p.longitude, 34 + (idx % 2) * 5);
      body += `<g class="mq-astro-planet${p.retrograde ? ' is-retro' : ''}">
        <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="6.5"></circle>
        <text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="middle" dominant-baseline="central">${esc(p.glyph || '')}</text>
      </g>`;
    });
    return `<svg class="mq-astro-wheel" viewBox="0 0 140 140" role="img" aria-label="星盘简图">
      ${body}
      <circle cx="${cx}" cy="${cy}" r="2" class="mq-astro-wheel-center"></circle>
    </svg>`;
  }

  function renderAstroForm(memberId, chart, missing = false) {
    return `<details class="mq-astro-edit">
      <summary>${missing ? '填写出生信息' : '修改出生信息'}</summary>
      <form data-astro-form="${esc(memberId)}">
        <label>出生日期<input type="date" name="birthDate" value="${esc(chart?.birthDate || '')}" required></label>
        <label>出生时间（可留空）<input type="time" name="birthTime" value="${esc(chart?.birthTime || '')}"></label>
        <label>出生地<input type="text" name="birthPlace" maxlength="64" value="${esc(chart?.birthPlace || '')}" placeholder="如：太原"></label>
        <button type="submit" class="btn-secondary">保存并重算</button>
        <p class="mq-astro-form-msg hint" role="status"></p>
      </form>
    </details>`;
  }

  function renderAstroChartCard(chart, name, memberId) {
    if (!chart?.available) {
      return `<article class="mq-astro-chart mq-astro-chart--missing">
        <div class="mq-astro-chart-head"><strong>${esc(name)}</strong><span>资料不足</span></div>
        <p class="hint">${esc(chart?.reason || '缺少完整出生日期（需要年-月-日）')}</p>
        ${renderAstroForm(memberId, chart, true)}
      </article>`;
    }
    const rows = ['sun', 'moon', 'mercury', 'venus', 'mars']
      .map((key) => {
        const p = chart.planets?.[key];
        if (!p) return '';
        return `<li><span>${esc(p.glyph)} ${esc(p.label)}</span><strong>${esc(p.signGlyph)} ${esc(p.sign)} ${esc(String(p.degree))}°</strong>${p.retrograde ? '<em>逆</em>' : ''}${p.cusp ? '<i title="接近星座交界">交界</i>' : ''}</li>`;
      })
      .join('');
    const el = chart.elements || {};
    return `<article class="mq-astro-chart">
      <div class="mq-astro-chart-head">
        <strong>${esc(name)}</strong>
        <span>${esc(chart.birthDate || '')} ${esc(chart.birthTime || '时辰未知')}${chart.birthPlace ? ` · ${esc(chart.birthPlace)}` : ''}</span>
      </div>
      <div class="mq-astro-chart-body">
        ${astroWheelSvg(chart)}
        <ul class="mq-astro-placements">${rows}</ul>
      </div>
      <div class="mq-astro-elements">
        <span>火 ${el['火'] || 0}</span><span>土 ${el['土'] || 0}</span><span>风 ${el['风'] || 0}</span><span>水 ${el['水'] || 0}</span>
      </div>
      ${renderAstroForm(memberId, chart, false)}
    </article>`;
  }

  function renderAstrologyBlock(s, data) {
    const astro = s?.astrology;
    if (!astro) return '';
    const target = data?.target || {};
    const candidate = s?.member || {};
    const nameA = target.profile?.name || target.memberId || '甲方';
    const nameB = candidate.profile?.name || candidate.memberId || '乙方';
    const charts = `<div class="mq-astro-charts">
      ${renderAstroChartCard(astro.chartA, nameA, target.memberId)}
      ${renderAstroChartCard(astro.chartB, nameB, candidate.memberId)}
    </div>`;
    if (!astro.available) {
      return `<section class="mq-astro mq-astro--missing">
        <div class="mq-astro-head"><strong>星盘参考</strong><span class="mq-astro-badge">资料不足</span></div>
        <p class="mq-astro-summary">${esc(astro.reason || '缺少完整出生日期')}</p>
        ${charts}
        <p class="mq-astro-disclaimer">${esc(astro.disclaimer || '')}</p>
      </section>`;
    }
    const strengths = (astro.strengths || []).slice(0, 3);
    const challenges = (astro.challenges || []).slice(0, 3);
    const aspects = (astro.aspects || []).slice(0, 8);
    return `<section class="mq-astro">
      <div class="mq-astro-head">
        <strong>星盘参考</strong>
        <span class="mq-astro-score is-${esc(astro.levelTone || 'mid')}">${esc(String(astro.score))} · ${esc(astro.level || '')}</span>
        <span class="mq-astro-badge">参考</span>
      </div>
      <p class="mq-astro-summary">${esc(astro.summary || '')}</p>
      ${charts}
      <div class="mq-astro-analysis">
        <div><strong>星盘助力</strong><ul>${strengths.length ? strengths.map((x) => `<li>${esc(x)}</li>`).join('') : '<li>暂无突出和谐相位</li>'}</ul></div>
        <div><strong>需要磨合</strong><ul>${challenges.length ? challenges.map((x) => `<li>${esc(x)}</li>`).join('') : '<li>暂无突出冲突相位</li>'}</ul></div>
      </div>
      <details class="mq-astro-aspects">
        <summary>查看相位明细（${aspects.length}）</summary>
        <ul>${aspects.map((x) => `<li class="is-${esc(x.tone || 'mid')}">${esc(x.text)}</li>`).join('')}</ul>
      </details>
      <p class="mq-astro-disclaimer">${esc(astro.disclaimer || '')}<br>${esc(astro.chartA?.precisionNote || '')}<br>${esc(astro.chartB?.precisionNote || '')}</p>
    </section>`;
  }

  function bindAstrologyEvents() {
    document.addEventListener('submit', async (e) => {
      const form = e.target.closest('form[data-astro-form]');
      if (!form) return;
      e.preventDefault();
      const memberId = form.dataset.astroForm;
      const msg = form.querySelector('.mq-astro-form-msg');
      const fd = new FormData(form);
      const payload = {
        birthDate: String(fd.get('birthDate') || '').trim(),
        birthTime: String(fd.get('birthTime') || '').trim(),
        birthPlace: String(fd.get('birthPlace') || '').trim(),
      };
      if (!payload.birthDate) {
        if (msg) msg.textContent = '请选择出生日期';
        return;
      }
      const btn = form.querySelector('button[type="submit"]');
      if (btn) btn.disabled = true;
      if (msg) msg.textContent = '保存中…';
      try {
        await ManageAPI.saveAstrologyProfile(memberId, payload);
        if (msg) msg.textContent = '已保存，正在重算…';
        if (matchMode === 'manual' && $('pairMemberSelectA')?.value && $('pairMemberSelectB')?.value) {
          await runPairMatch();
          return;
        }
        const id = $('matchMemberSelect')?.value || matchSelectedMember?.memberId;
        if (id) {
          clearMatchCache(id);
          await runMatch({ forceRefresh: true });
        }
      } catch (err) {
        if (msg) {
          msg.textContent = err.message || '保存失败';
          msg.classList.add('warn-text');
        }
        if (btn) btn.disabled = false;
      }
    });
  }

  function renderMarkdownReportTable(lines) {
    if (lines.length < 2) return '';
    const cells = (line) => line
      .replace(/^\|/, '')
      .replace(/\|$/, '')
      .split('|')
      .map((x) => x.trim());
    const headers = cells(lines[0]);
    const body = lines.slice(2).map(cells);
    return `<div class="mq-table-scroll"><table class="mq-dim-table mq-match-report-table">
      <thead><tr>${headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead>
      <tbody>${body.map((row) => `<tr>${row.map((c) => `<td>${esc(c || '—')}</td>`).join('')}</tr>`).join('')}</tbody>
    </table></div>`;
  }

  function renderMarkdownReport(md) {
    const lines = String(md || '').replace(/\r\n/g, '\n').split('\n');
    const html = [];
    let list = null;
    let table = [];
    const flushList = () => {
      if (!list) return;
      html.push(`<${list.type}>${list.items.map((x) => `<li>${esc(x)}</li>`).join('')}</${list.type}>`);
      list = null;
    };
    const flushTable = () => {
      if (!table.length) return;
      html.push(renderMarkdownReportTable(table));
      table = [];
    };
    const pushParagraph = (line) => {
      if (!line.trim()) return;
      html.push(`<p>${esc(line.trim())}</p>`);
    };

    for (const raw of lines) {
      const line = raw.trim();
      if (line.startsWith('|')) {
        flushList();
        table.push(line);
        continue;
      }
      flushTable();
      if (!line) {
        flushList();
        continue;
      }
      const heading = line.match(/^(#{1,4})\s+(.+)$/);
      if (heading) {
        flushList();
        const level = Math.min(5, heading[1].length + 2);
        html.push(`<h${level}>${esc(heading[2])}</h${level}>`);
        continue;
      }
      const bullet = line.match(/^[-*]\s+(.+)$/);
      if (bullet) {
        if (!list || list.type !== 'ul') {
          flushList();
          list = { type: 'ul', items: [] };
        }
        list.items.push(bullet[1]);
        continue;
      }
      const ordered = line.match(/^\d+\.\s+(.+)$/);
      if (ordered) {
        if (!list || list.type !== 'ol') {
          flushList();
          list = { type: 'ol', items: [] };
        }
        list.items.push(ordered[1]);
        continue;
      }
      flushList();
      pushParagraph(line);
    }
    flushTable();
    flushList();
    return html.join('');
  }

  function dedupeKey(text) {
    return String(text || '')
      .replace(/^低风险[·｜|:：]?/, '')
      .replace(/^中风险[·｜|:：]?/, '')
      .replace(/^高风险[·｜|:：]?/, '')
      .replace(/^不合适点[·｜|:：]?/, '')
      .replace(/^需确认点[·｜|:：]?/, '')
      .replace(/^硬性条件\/择偶要求[·｜|:：]?/, '')
      .replace(/^软性偏好[·｜|:：]?/, '')
      .replace(/影响：.*$/, '')
      .replace(/建议：.*$/, '')
      .replace(/\s+/g, '')
      .trim();
  }

  function cleanReportList(items, limit = 6) {
    const seen = new Set();
    return (items || [])
      .map((x) => String(x || '').trim())
      .filter(Boolean)
      .filter((x) => !/^综合匹配\s*\d+\s*分/.test(x))
      .filter((x) => !/择偶匹配\s*\d+%/.test(x))
      .filter((x) => {
        const key = dedupeKey(x);
        if (!key || seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, limit);
  }

  function renderValuesFitInsights(vc, compact = false) {
    const fit = vc.fitInsights || {};
    const same = cleanReportList(fit.same, compact ? 2 : 4);
    const watch = cleanReportList(fit.watch, compact ? 2 : 3);
    const questions = cleanReportList(fit.questions, compact ? 2 : 4);
    if (!fit.summary && !same.length && !watch.length && !questions.length) return '';
    const block = (title, items, tone, empty) => `<article class="mq-values-insight-card ${tone || ''}">
      <strong>${esc(title)}</strong>
      ${items.length ? `<ul>${items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : `<p>${esc(empty || '暂无明确结论')}</p>`}
    </article>`;
    return `<div class="mq-values-insight">
      ${fit.summary ? `<p class="mq-values-insight-summary">${esc(fit.summary)}</p>` : ''}
      <div class="mq-values-insight-grid">
        ${block('可用来介绍的同频点', same, 'good', '暂未形成强同频证据')}
        ${block('需要提前说清的差异', watch, watch.length ? 'warn' : 'good', '暂无明显三观冲突')}
        ${block('红娘建议这样问', questions, 'question', '先从关系目标、家庭边界和金钱安排聊起')}
      </div>
    </div>`;
  }

  function renderCompactList(items, fallback, cls = 'mq-hint-list') {
    const rows = cleanReportList(items, 8).map((x) => `<li>${esc(x)}</li>`).join('');
    return `<ul class="${cls}">${rows || `<li>${esc(fallback)}</li>`}</ul>`;
  }

  function reportStatusClass(text) {
    const s = String(text || '');
    if (/^(不限|看情况|无也可)$/.test(s.trim()) || /不限|看情况|无也可/.test(s)) return 'is-good';
    if (/不满足|明显|冲突|严重|不通过|否决|不推荐/.test(s)) return 'is-bad';
    if (/不确定|待确认|部分|谨慎|补测|磨合/.test(s)) return 'is-mid';
    if (/满足|符合|通过|一致|达标|无明显|全部/.test(s)) return 'is-good';
    return 'is-neutral';
  }

  function summarizeMarkdownOnlyReport(markdownText) {
    const lines = String(markdownText || '')
      .replace(/\r\n/g, '\n')
      .split('\n')
      .map((x) => x.trim())
      .filter(Boolean)
      .filter((x) => !x.startsWith('|') && !/^[-*]\s*-+/.test(x))
      .filter((x) => !/^(#{1,5}\s*)?(补齐|评分|MBTI|综合匹配得分|匹配编号)/.test(x))
      .map((x) => x.replace(/^#{1,5}\s*/, '').replace(/^[-*]\s*/, ''));
    return cleanReportList(lines, 8);
  }

  function buildProfessionalAnalysisParagraphs(report, ms) {
    const vc = report.valuesComparison || {};
    const strengths = vc.relationshipStrengths || {};
    const groups = vc.groups || [];
    const relationshipItems = vc.relationshipItems || [];
    const highlights = report.analysisHighlights || {};
    const hardSummary = report.hardwareComparison?.summary || report.hardGateLabel || report.hardStatus || '双方硬性条件以已填写资料为准，未填写项按不限制处理。';
    const groupSummary = groups
      .map((g) => `${g.title || '关系议题'}：${g.conclusion || g.advice || '资料待补充'}`)
      .slice(0, 3)
      .join('；');
    const relationSummary = relationshipItems
      .map((r) => `${r.label}为「${r.result || '待确认'}」`)
      .slice(0, 4)
      .join('，');
    const shared = cleanReportList(strengths.shared, 4).join('；');
    const reasons = cleanReportList([
      ...(ms.whyRecommended || []),
      ...(report.advantages || []),
      ...(highlights.strong || []),
    ], 5).join('；');
    const risks = cleanReportList([
      ...(report.risks || []),
      ...(highlights.watch || []),
    ], 4).join('；');
    const follow = cleanReportList([
      ...(report.followUp || []),
      ...(vc.matchmakerAdvice || []),
    ], 4).join('；');

    return [
      `匹配判断：本次推荐以双向硬性门槛为前置约束，重点评估关系目标一致性、价值排序、亲密需求、边界感与冲突修复模式。${hardSummary}`,
      groupSummary || relationSummary
        ? `软性适配：${[groupSummary, relationSummary].filter(Boolean).join('；')}。这些信息反映双方在长期承诺、情绪调节和日常协商上的可磨合空间。`
        : '软性适配：当前三观与情感资料仍需补充，建议红娘在见面前优先确认关系目标、沟通频率、家庭边界和金钱安排。',
      `推荐理由：${reasons || shared || '双方未暴露明显原则性矛盾，具备继续了解的基础'}。从长期关系视角看，该组合的核心价值在于降低初期理解成本，并保留足够的情感承接与现实协商空间。`,
      risks
        ? `推进提示：${risks}。建议把这些内容转化为具体生活场景进行确认，避免用抽象标签直接下结论。`
        : `推进提示：暂未识别明显原则性矛盾。${follow || '可安排一次低压力初见，并在见面后 24 小时内回收双方反馈。'}`,
    ];
  }

  function renderStandardMatchReport(ms, opts = {}) {
    const report = ms.standardReport;
    const markdownText = ms.detailedReportMarkdown || ms.reportMarkdown || report?.markdown || '';
    const compact = !!opts.compact;

    if (!report && markdownText) {
      const points = summarizeMarkdownOnlyReport(markdownText);
      return `<div class="mq-match-report mq-report-pro-v2 mq-match-report--markdown${compact ? ' mq-match-report--compact' : ''}">
        <div class="mq-report-hero-v2 neutral">
          <div>
            <p class="mq-match-report-kicker">AI 推荐分析</p>
            <h3 class="mq-match-report-title">匹配推荐报告</h3>
            <p class="hint mq-match-report-meta">已隐藏评分拆解，仅保留可执行的推荐依据</p>
          </div>
          <button type="button" class="btn-secondary mq-copy-inline" data-copy="${esc(points.join('\n'))}">复制分析</button>
        </div>
        <section class="mq-report-section-v2 mq-report-ai-text">
          ${points.map((p) => `<p>${esc(p)}</p>`).join('') || '<p>暂无可提炼的推荐分析。</p>'}
        </section>
      </div>`;
    }
    if (!report) return '';

    const readiness = report.readiness || {};
    const vc = report.valuesComparison || {};
    const strengths = vc.relationshipStrengths || {};
    const score = Number(report.score) || 0;
    const scoreTone = score >= 80 ? 'good' : score >= 60 ? 'mid' : 'low';
    const hardRows = report.hardwareComparison?.rows || report.hardRequirementDetails || report.hardChecks || [];
    const hardRowsHtml = hardRows.map((r) => `
      <tr>
        <td>${esc(r.directionLabel || r.dimension || '双方')}</td>
        <td>${esc(r.item || r.memberA || '-')}</td>
        <td>${esc(r.requirement || r.memberB || '未设置')}</td>
        <td>${esc(r.actual || '-')}</td>
        <td><span class="mq-report-status ${reportStatusClass(r.result || r.satisfied || r.matched)}">${esc(r.result || r.satisfied || r.matched || '待确认')}</span></td>
      </tr>`).join('');
    const valuesInsightHtml = renderValuesFitInsights(vc, compact);
    const valueGroupsHtml = (vc.groups || []).map((g) => `
      <article class="mq-report-soft-card">
        <strong>${esc(g.title || '关系议题')}</strong>
        <p>${esc(g.conclusion || '资料不足，建议补充后判断')}</p>
        ${g.advice ? `<small>${esc(g.advice)}</small>` : ''}
      </article>`).join('');
    const relationRows = (vc.relationshipItems || []).map((r) => `
      <tr>
        <td>${esc(r.label)}</td>
        <td>${esc(r.memberA || '未填写')}</td>
        <td>${esc(r.memberB || '未填写')}</td>
        <td>${esc(r.result || '待确认')}</td>
        <td>${esc(r.advice || '建议红娘线下确认')}</td>
      </tr>`).join('');
    const prefHitsHtml = cleanReportList(vc.preferenceHits, 10)
      .map((x) => `<span class="mq-report-pill">${esc(x)}</span>`)
      .join('');
    const scoreComponents = (report.scoreComponents || []).filter((x) => x.key !== 'total');
    const scoreComponentsHtml = scoreComponents.map((item) => {
      const s = Math.max(0, Math.min(100, Math.round(Number(item.score) || 0)));
      const tone = s >= 80 ? 'good' : s >= 60 ? 'mid' : 'low';
      return `<article class="mq-report-score-card ${tone}">
        <div class="mq-report-score-card-head">
          <strong>${esc(item.label)}</strong>
          <span>${s} 分</span>
        </div>
        <div class="mq-report-score-bar"><i style="width:${s}%"></i></div>
        <p>权重 ${esc(item.weight || '—')}${item.contribution != null ? ` · 贡献 ${esc(item.contribution)} 分` : ''}</p>
      </article>`;
    }).join('');
    const aiParagraphs = buildProfessionalAnalysisParagraphs(report, ms);
    const copyText = [
      `${report.title || '婚恋 AI 匹配报告'}：${report.memberA?.name || '会员 A'} × ${report.memberB?.name || '会员 B'}`,
      `推荐结论：${report.matchGrade || report.scoreLevel || '待复核'}`,
      `硬性条件：${report.hardwareComparison?.summary || report.hardStatus || '待核对'}`,
      ...aiParagraphs,
    ].join('\n');

    const dataQualityHtml = !compact && ((readiness.missing || []).length || (readiness.caps || []).length)
      ? `<section class="mq-report-note-v2">
          <strong>资料提示</strong>
          ${renderCompactList([...(readiness.missing || []), ...(readiness.caps || [])], '暂无高影响缺失项')}
        </section>`
      : '';

    const hardSection = `<section class="mq-report-section-v2">
      <div class="mq-report-section-head-v2">
        <strong>硬性条件匹配详情</strong>
        <span>${esc(report.hardwareComparison?.status || report.hardStatus || '待核对')}</span>
      </div>
      <p class="mq-report-muted">${esc(report.hardwareComparison?.summary || '按双方已填写择偶要求双向核对，未填写项按不限制处理。')}</p>
      <div class="mq-table-scroll mq-report-table-wrap">
        <table class="mq-dim-table mq-match-report-table mq-report-clean-table">
          <thead><tr><th>方向</th><th>条件</th><th>要求</th><th>对方实际</th><th>判断</th></tr></thead>
          <tbody>${hardRowsHtml || '<tr><td colspan="5">暂无硬性条件记录</td></tr>'}</tbody>
        </table>
      </div>
    </section>`;

    const scoreSection = !compact && scoreComponentsHtml ? `<section class="mq-report-section-v2">
      <div class="mq-report-section-head-v2">
        <strong>评分构成</strong>
        <span>核心层60% · 刚性层25% · 软标签15%</span>
      </div>
      <div class="mq-report-score-grid">${scoreComponentsHtml}</div>
    </section>` : '';

    const softSection = `<section class="mq-report-section-v2">
      <div class="mq-report-section-head-v2">
        <strong>三观契合解读</strong>
        <span>测试题结论优先 · 自选标签参考</span>
      </div>
      <p class="mq-report-muted">${esc(vc.summary || '测评资料不足，建议补测后再精细判断。')} 以下结论优先来自测试题生成的三观画像，客户自选标签只作为辅助参考。</p>
      ${valuesInsightHtml}
      ${!compact ? `<div class="mq-report-soft-grid">${valueGroupsHtml || '<p class="mq-report-muted">暂无三观/情绪/相处资料</p>'}</div>` : ''}
      ${relationRows && !compact ? `<div class="mq-table-scroll mq-report-table-wrap">
        <table class="mq-dim-table mq-match-report-table mq-report-clean-table">
          <thead><tr><th>议题</th><th>甲方</th><th>乙方</th><th>判断</th><th>红娘提示</th></tr></thead>
          <tbody>${relationRows}</tbody>
        </table>
      </div>` : ''}
      <div class="mq-report-strength-grid-v2">
        <article>
          <h5>甲方情感特质</h5>
          ${renderCompactList(strengths.memberA, '资料或测评不足，建议补充自我描述和测评')}
        </article>
        <article>
          <h5>乙方情感特质</h5>
          ${renderCompactList(strengths.memberB, '资料或测评不足，建议补充自我描述和测评')}
        </article>
        <article>
          <h5>共同契合点</h5>
          ${renderCompactList(strengths.shared, '暂无足够证据形成共同契合点')}
        </article>
      </div>
      ${prefHitsHtml ? `<div class="mq-report-pill-row">${prefHitsHtml}</div>` : ''}
    </section>`;

    const aiSection = `<section class="mq-report-section-v2 mq-report-ai-text">
      <div class="mq-report-section-head-v2">
        <strong>AI 推荐详细理由</strong>
        <span>专业分析</span>
      </div>
      ${aiParagraphs.map((p) => `<p>${esc(p)}</p>`).join('')}
    </section>`;

    return `<div class="mq-match-report mq-report-pro-v2${compact ? ' mq-match-report--compact' : ''}">
      <div class="mq-report-hero-v2 ${scoreTone}">
        <div>
          <p class="mq-match-report-kicker">专业推荐报告</p>
          <h3 class="mq-match-report-title">${esc(report.title || '婚恋 AI 匹配报告')}</h3>
          <p class="hint mq-match-report-meta">
            ${esc(report.memberA?.name || '会员 A')} × ${esc(report.memberB?.name || '会员 B')}
            ${report.matchNo ? ` · ${esc(report.matchNo)}` : ''}
          </p>
          <div class="mq-report-hero-tags">
            <span>${esc(report.scoreLevel || '待判断')}</span>
            <span>${esc(report.matchGrade || '待红娘复核')}</span>
            <span>${esc(readiness.assessmentLabel || '测评待确认')}</span>
          </div>
        </div>
        <div class="mq-report-score-badge-v2">
          <strong>${report.score ?? '—'}</strong>
          <span>推荐指数</span>
        </div>
        <button type="button" class="btn-secondary mq-copy-inline" data-copy="${esc(copyText)}">复制报告</button>
      </div>
      ${dataQualityHtml}
      ${scoreSection}
      ${hardSection}
      ${softSection}
      ${aiSection}
    </div>`;
  }

  function riskToneClass(text = '') {
    if (/高风险|关键|硬性|明显不通过|不推荐|冲突|一票|未达|严重/.test(text)) return 'high';
    if (/中风险|需确认|偏弱|差异|不足|待补|评分上限|谨慎/.test(text)) return 'mid';
    return 'low';
  }

  function normalizeConflictText(text) {
    return String(text || '')
      .replace(/^低风险·/, '')
      .replace(/^中风险·/, '')
      .replace(/^高风险·/, '')
      .replace(/^不合适点[：:｜|]?/, '')
      .replace(/^需确认点[：:｜|]?/, '')
      .trim();
  }

  function buildConflictDiagnostics(s, ms) {
    const items = [];
    const add = (type, title, detail, level = 'mid') => {
      const text = normalizeConflictText(detail);
      if (!text) return;
      if (/性格偏好.+未在资料中找到同义表述/.test(text) && type !== 'prefs') return;
      const key = dedupeKey(text);
      if (items.some((x) => x.key === key)) return;
      items.push({ key, type, title, detail: text, level });
    };

    const risks = ms.risks || s.marriageAnalysis?.risks || [];
    for (const r of risks) {
      if (r.level === '低') continue;
      if (['金钱观', '事业观', '家庭观', '生活观', '冲突观', '亲密观'].includes(r.dimension)
        && /资料不足|未识别|缺少|补充确认|未形成明确判断/.test(`${r.manifestation || ''}${r.impact || ''}${r.advice || ''}`)) {
        continue;
      }
      if (r.dimension === '软性偏好') continue;
      add('risk', `${r.level || '中'}风险 · ${r.dimension || '软性冲突'}`, r.manifestation || r.impact || r.advice, r.level === '高' ? 'high' : 'mid');
    }

    const dims = ms.valuesDimensions || s.marriageAnalysis?.valuesDimensions || [];
    for (const d of dims) {
      const softTextDim = ['金钱观', '事业观', '家庭观', '生活观', '冲突观', '亲密观'].includes(d.label || '');
      const weakReferenceOnly = d.optional && (!d.hasEvidence || d.confidence === '低');
      const missingTextOnly = softTextDim && /资料不足|未识别|用户填写，仅作参考|未形成明确判断/.test(`${d.evidence || ''}${d.risk || ''}${d.conclusion || ''}`);
      if (weakReferenceOnly || missingTextOnly) continue;
      if (d.score < 70 || d.confidence === '低') {
        const level = d.score < 60 ? 'high' : 'mid';
        const sourceLabel = d.source === 'assessment' ? '测评得出' : '资料参考';
        add('values', `${sourceLabel} · ${d.label || '三观'} ${d.score ?? '-'}分`, d.risk || d.conclusion || '该维度需要红娘重点确认', level);
      }
    }

    const compat = s.dimensionCompat;
    if (compat && compat.passesThreshold === false) {
      add('assessment', `测评契合 ${compat.score}%`, `低于推荐阈值，不能只看综合分，需要复核三观和相处模式`, 'high');
    }
    for (const area of compat?.conflictAreas || []) {
      add('assessment', '测评差异', area, riskToneClass(area));
    }
    for (const w of compat?.warnings || []) {
      add('assessment', '测评提醒', w, riskToneClass(w));
    }

    for (const f of ms.redFlags || []) {
      if (/无原则性矛盾|暂无明显/.test(f)) continue;
      if (/性格偏好.+未在资料中找到同义表述/.test(f)) continue;
      add('flag', riskToneClass(f) === 'high' ? '不合适点' : '需确认点', f, riskToneClass(f));
    }

    const bidir = ms.scoreBreakdown?.bidirectionalPrefs;
    if (bidir?.minDirection != null && bidir.minDirection < 60) {
      add('prefs', '双向择偶短板', `一方满意度只有 ${bidir.minDirection}%，容易出现单方面觉得不合适`, bidir.minDirection < 50 ? 'high' : 'mid');
    }

    for (const q of ms.priorityQuestions || []) {
      add('question', '见面前必须确认', q, 'mid');
    }

    const high = items.filter((x) => x.level === 'high');
    const mid = items.filter((x) => x.level !== 'high');
    return [...high, ...mid].slice(0, 8);
  }

  function renderConflictDiagnostics(s, ms, opts = {}) {
    const items = buildConflictDiagnostics(s, ms);
    const compact = !!opts.compact;
    if (!items.length) {
      return compact ? '' : `<div class="mq-conflict-panel mq-conflict-panel--ok">
        <div class="mq-conflict-head">
          <strong>冲突诊断</strong>
          <span>暂无明显原则性不合</span>
        </div>
        <p>现有资料未识别出高/中风险三观冲突，仍建议见面前确认关系目标、婚育计划和家庭边界。</p>
      </div>`;
    }
    const copy = items.map((x) => `${x.title}：${x.detail}`).join('\n');
    const highCount = items.filter((x) => x.level === 'high').length;
    return `<div class="mq-conflict-panel${highCount ? ' mq-conflict-panel--high' : ''}">
      <div class="mq-conflict-head">
        <strong>${highCount ? '不合适点 / 三观冲突' : '需确认的软性冲突'}</strong>
        <span>${highCount ? `${highCount} 个高风险` : `${items.length} 个需确认点`}</span>
        ${copy ? `<button type="button" class="mq-copy-inline btn-secondary" data-copy="${esc(copy)}">复制</button>` : ''}
      </div>
      <div class="mq-conflict-list">
        ${items.map((x) => `<article class="mq-conflict-item ${x.level}">
          <span>${esc(x.title)}</span>
          <p>${esc(x.detail)}</p>
        </article>`).join('')}
      </div>
    </div>`;
  }

  function renderConflictPills(s, ms) {
    const items = buildConflictDiagnostics(s, ms).slice(0, 3);
    if (!items.length) return '';
    return `<span class="mq-conflict-pills">${items.map((x) =>
      `<span class="${x.level}">${esc(x.title.replace(/^高风险 · /, '').replace(/^中风险 · /, ''))}</span>`
    ).join('')}</span>`;
  }

  function renderMatchWhyRedBlocks(s, ms, opts = {}) {
    if (opts.essential && window.AssessmentView?.renderMatchPageReasonBlocks) {
      return AssessmentView.renderMatchPageReasonBlocks(s, esc);
    }
    const conflictHtml = opts.essential ? '' : renderConflictDiagnostics(s, ms, opts);
    const reportHtml = opts.essential ? '' : renderStandardMatchReport(ms, opts);
    if (reportHtml) {
      return { whyHtml: `${conflictHtml}${reportHtml}`, redHtml: '' };
    }

    const whyText = (ms.whyRecommended || []).join('\n');
    const redText = (ms.redFlags || []).join('\n');
    const whyLines = (ms.whyRecommended || []).length
      ? (ms.whyRecommended || []).map((w) => `<li>${esc(w)}</li>`).join('')
      : (s.reasons || []).slice(0, 3).map((r) => `<li>${esc(r)}</li>`).join('');
    const whyHtml = whyLines
      ? `<div class="mq-match-why">
        <div class="mq-match-section-head">
          <strong>推荐理由</strong>
          ${whyText ? `<button type="button" class="mq-copy-inline btn-secondary" data-copy="${esc(whyText)}">复制</button>` : ''}
        </div>
        <ul class="mq-hint-list">${whyLines}</ul>
      </div>`
      : '';
    const redHtml = (ms.redFlags || []).length
      ? `<div class="mq-match-red"><div class="mq-match-section-head"><strong class="warn-text">风险提示</strong>
        <button type="button" class="mq-copy-inline btn-secondary" data-copy="${esc(redText)}">复制</button></div>
        <ul class="mq-watch-list">${ms.redFlags.map(r => `<li class="warn-text">${esc(r)}</li>`).join('')}</ul></div>`
      : '';
    return { whyHtml: `${conflictHtml}${whyHtml}`, redHtml };
  }

  function renderMatchResultCard(s, data, rank) {
    const p = s.member.profile || {};
    const ms = s.matchSuggestion || {};
    const isTop3 = rank <= 3;
    const topClass = isTop3 ? ` mq-match-card-top mq-match-card-top-${rank}` : '';
    const scoreBand = matchScoreBandClass(s.score);
    const { whyHtml, redHtml } = window.AssessmentView?.renderMatchPageReasonBlocks
      ? AssessmentView.renderMatchPageReasonBlocks(s, esc)
      : renderMatchWhyRedBlocks(s, ms, { essential: true });
    const metaBits = [p.gender, p.city, p.age ? `${p.age}岁` : '', p.occupation].filter(Boolean);
    const badge = isTop3 ? `<span class="mq-match-top-badge">Top ${rank}</span>` : `<span class="mq-match-card-rank">#${rank}</span>`;
    const compareToggle = renderMatchCompareToggle(rank);
    const inCompare = matchCompareRanks.includes(rank) ? ' mq-match-row-in-compare' : '';
    const reasonLine = matchOneLineReason(s, ms);
    const reasonPreview = reasonLine && reasonLine !== '—'
      ? `<p class="mq-match-card-reason">${esc(reasonLine)}</p>`
      : '';

    return `<article class="mq-match-card mq-match-card--essential${topClass}${inCompare}" data-rank="${rank}">
      <div class="mq-match-card-head">
        ${badge}
        <span class="mq-match-card-avatar" aria-hidden="true">${esc(matchAvatarInitial(p.name, s.member.memberId))}</span>
        <div class="mq-match-card-main">
          <strong class="mq-match-name">${esc(p.name || s.member.memberId)}</strong>
          ${metaBits.length ? `<span class="hint mq-match-card-meta">${metaBits.map((m) => esc(m)).join(' · ')}</span>` : ''}
          ${reasonPreview}
        </div>
        <div class="mq-match-score ${scoreBand}${isTop3 ? ' mq-match-score-top' : ''}">${s.score}<small>分</small></div>
        ${compareToggle}
      </div>
      <div class="mq-match-card-body">
        ${whyHtml}
        ${redHtml}
      </div>
      <div class="mq-item-actions">
        <button type="button" class="act-extend setup-date-btn" data-a="${esc(data.target.memberId)}" data-b="${esc(s.member.memberId)}">安排派对</button>
      </div>
    </article>`;
  }

  function renderMatchResultRow(s, data, rank, opts = {}) {
    const p = s.member.profile || {};
    const ms = s.matchSuggestion || {};
    const isTop3 = rank <= 3;
    const topClass = isTop3 ? ` mq-match-row-top mq-match-row-top-${rank}` : '';
    const isOpen = opts.isOpen === true;
    const rankLabel = isTop3 ? `Top ${rank}` : `#${rank}`;
    const reasonLine = matchOneLineReason(s, ms);
    const metaBits = [p.gender, p.city, p.age ? `${p.age}岁` : ''].filter(Boolean);
    const metaExtra = metaBits.length
      ? `<span class="mq-match-row-meta mq-match-row-head-extra">${metaBits.map((m) => esc(m)).join(' · ')}</span>`
      : '';
    const reasonExtra = `<span class="mq-match-row-reason mq-match-row-head-extra" title="${esc(reasonLine)}">${esc(reasonLine)}</span>`;
    const astro = s.astrology;
    const astroChip = astro
      ? `<span class="mq-match-row-astro${astro.available ? '' : ' is-missing'}">${astro.available ? `星盘 ${esc(String(astro.score))} · ${esc(astro.level || '')}` : '星盘待补'}</span>`
      : '';
    const scoreBand = matchScoreBandClass(s.score);
    const compareToggle = renderMatchCompareToggle(rank);
    const inCompare = matchCompareRanks.includes(rank) ? ' mq-match-row-in-compare' : '';

    return `<article class="mq-match-row${topClass}${isOpen ? ' mq-match-row-open' : ''}${inCompare} mq-match-row--essential" data-rank="${rank}">
      <div class="mq-match-row-head-wrap">
        ${compareToggle}
        <button type="button" class="mq-match-row-head" aria-expanded="${isOpen ? 'true' : 'false'}" aria-controls="matchRowDetails-${rank}" title="点击展开详情">
          <span class="mq-match-row-rank" aria-hidden="true">${rankLabel}</span>
          <span class="mq-match-row-avatar mq-match-row-head-extra" aria-hidden="true">${esc(matchAvatarInitial(p.name, s.member.memberId))}</span>
          <span class="mq-match-row-main">
            <span class="mq-match-row-name">${esc(p.name || s.member.memberId)}</span>
            ${metaExtra}
            ${reasonExtra}
            ${astroChip}
          </span>
          <span class="mq-match-row-score ${scoreBand}${isTop3 ? ' mq-match-score-top' : ''}">${s.score}<small>分</small></span>
          <span class="mq-match-row-chevron" aria-hidden="true"></span>
        </button>
      </div>
      ${renderMatchResultDetails(s, data, rank, opts)}
    </article>`;
  }

  function renderMatchListPagination(total, page, pageSize) {
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    if (totalPages <= 1) return '';
    const prevDisabled = page <= 1 ? ' disabled' : '';
    const nextDisabled = page >= totalPages ? ' disabled' : '';
    return `<nav class="mq-match-results-pagination" aria-label="匹配结果分页">
      <button type="button" class="btn-secondary mq-match-page-btn" id="btnMatchPagePrev"${prevDisabled}>上一页</button>
      <span class="mq-match-page-info">第 ${page} / ${totalPages} 页 · 本页 ${Math.min(pageSize, total - (page - 1) * pageSize)} 条</span>
      <button type="button" class="btn-secondary mq-match-page-btn" id="btnMatchPageNext"${nextDisabled}>下一页</button>
    </nav>`;
  }

  function getMatchListVisibleSlice(suggestions) {
    const total = suggestions.length;
    if (!matchListExpanded) {
      return {
        items: suggestions.slice(0, MATCH_RESULTS_DEFAULT_VISIBLE),
        hiddenCount: Math.max(0, total - MATCH_RESULTS_DEFAULT_VISIBLE),
        page: 1,
        totalPages: 1,
        paginated: false,
      };
    }
    if (total <= MATCH_RESULTS_PAGE_SIZE) {
      return { items: suggestions, hiddenCount: 0, page: 1, totalPages: 1, paginated: false };
    }
    const totalPages = Math.ceil(total / MATCH_RESULTS_PAGE_SIZE);
    const page = Math.min(Math.max(1, matchListPage), totalPages);
    const start = (page - 1) * MATCH_RESULTS_PAGE_SIZE;
    return {
      items: suggestions.slice(start, start + MATCH_RESULTS_PAGE_SIZE),
      hiddenCount: 0,
      page,
      totalPages,
      paginated: true,
    };
  }

  function setMatchRowOpen(row, open, rows) {
    if (!row) return;
    const rank = parseInt(row.dataset.rank, 10) || 0;
    const head = row.querySelector('.mq-match-row-head');
    const details = row.querySelector('.mq-match-row-details');
    row.classList.toggle('mq-match-row-open', open);
    if (head) head.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (details) details.hidden = !open;
    if (open && rank) {
      matchListOpenRank = rank;
      rows?.forEach((r) => {
        if (r !== row) setMatchRowOpen(r, false);
      });
      requestAnimationFrame(() => {
        row.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });
    } else if (!open && rank === matchListOpenRank) {
      matchListOpenRank = 0;
    }
  }

  function bindMatchRowAccordion(el) {
    if (matchViewLayout === 'card') return;
    const rows = el.querySelectorAll('.mq-match-row');
    rows.forEach((row) => {
      const rank = parseInt(row.dataset.rank, 10) || 0;
      setMatchRowOpen(row, rank > 0 && rank === matchListOpenRank, rows);
      row.querySelector('.mq-match-row-head')?.addEventListener('click', () => {
        const isOpen = row.classList.contains('mq-match-row-open');
        rows.forEach((r) => setMatchRowOpen(r, false));
        setMatchRowOpen(row, !isOpen, rows);
      });
    });
  }

  function bindMatchResultsPanel(el) {
    const toggle = el?.querySelector('#btnMatchResultsPanelToggle');
    const body = el?.querySelector('#matchResultsPanelBody');
    if (!toggle || !body) return;
    const applyPanel = (collapsed) => {
      matchResultsPanelCollapsed = collapsed;
      body.hidden = collapsed;
      toggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
      toggle.classList.toggle('mq-match-results-panel-head--collapsed', collapsed);
      saveMatchPanelCollapsed(collapsed);
    };
    applyPanel(matchResultsPanelCollapsed);
    const onToggle = (e) => {
      if (e.target.closest('[data-match-tab], .mq-match-pool-act, .mq-copilot-act, a, button')) return;
      e.preventDefault();
      e.stopPropagation();
      applyPanel(!matchResultsPanelCollapsed);
    };
    toggle.addEventListener('click', onToggle);
    toggle.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        onToggle(e);
      }
    });
  }

  function bindMatchResultsTabActions(el) {
    el.querySelectorAll('[data-match-tab]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const tab = btn.dataset.matchTab;
        if (!tab || tab === matchResultsTab) return;
        matchResultsTab = tab;
        if (tab === 'candidates') {
          matchListOpenRank = 0;
        } else {
          matchPoolOpenCandidateId = '';
        }
        renderMatchResults({ fromCache: true, loading: matchResultsLoading });
      });
    });
  }

  function bindMatchResultsActions(el) {
    el.querySelectorAll('.mq-copy-inline').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const text = btn.dataset.copy || '';
        const ok = await copyText(text);
        btn.textContent = ok ? '已复制' : '复制失败';
        setTimeout(() => { btn.textContent = '复制'; }, 2000);
      });
    });
    el.querySelectorAll('.setup-date-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        navigateToDateSetup(btn.dataset.a, btn.dataset.b);
      });
    });
    bindProfileEditLinks(el);
    bindMatchRowAccordion(el);
    $('btnMatchExpandMore')?.addEventListener('click', () => {
      matchListExpanded = true;
      matchListPage = 1;
      renderMatchResults();
    });
    $('btnMatchPagePrev')?.addEventListener('click', () => {
      if (matchListPage > 1) {
        matchListPage -= 1;
        matchListOpenRank = 0;
        renderMatchResults();
      }
    });
    $('btnMatchPageNext')?.addEventListener('click', () => {
      matchListPage += 1;
      matchListOpenRank = 0;
      renderMatchResults();
    });
    el.querySelectorAll('[data-match-view]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.matchView === 'card' ? 'card' : 'compact';
        if (next === matchViewLayout) return;
        matchViewLayout = next;
        saveMatchViewLayout(next);
        matchListOpenRank = 0;
        renderMatchResults();
      });
    });
  }

  function renderMatchResults(opts = {}) {
    const el = $('matchResults');
    if (!el || matchSuggestionsCache == null) return;
    const data = matchTargetCache || { target: matchSelectedMember, suggestions: matchSuggestionsCache };
    const isLoading = !!(opts.loading || matchResultsLoading);
    let suggestions = [...matchSuggestionsCache];
    suggestions = suggestions.filter((s) => s.score >= matchMinScore && !isRejectedMatchSuggestion(s));
    if (matchSortOrder === 'learning-bias') {
      suggestions.sort((a, b) => {
        const da = a.displayRank ?? 999;
        const db = b.displayRank ?? 999;
        if (da !== db) return da - db;
        return (b.score - a.score) || ((b.growthBoost || 0) - (a.growthBoost || 0));
      });
    } else if (matchSortOrder === 'score-desc') suggestions.sort((a, b) => b.score - a.score);
    else if (matchSortOrder === 'score-asc') suggestions.sort((a, b) => a.score - b.score);
    else if (matchSortOrder === 'name') {
      suggestions.sort((a, b) => (a.member.profile?.name || '').localeCompare(b.member.profile?.name || '', 'zh-CN'));
    }

    const memberId = data.target?.memberId || matchSelectedMember?.memberId || '';
    const cacheEntry = getMatchCacheEntry(memberId, { allowStale: true });
    const cacheAgeMin = cacheEntry ? Math.floor((Date.now() - cacheEntry.fetchedAt) / 60000) : null;
    const cacheHint = cacheEntry && !opts.fromCache
      ? `<span class="mq-match-cache-hint">${cacheEntry.stale ? '缓存已过期' : `${cacheAgeMin != null && cacheAgeMin < 1 ? '刚刚更新' : `${cacheAgeMin} 分钟前更新`}`}</span>`
      : cacheEntry && opts.fromCache
        ? `<span class="mq-match-cache-hint">${cacheEntry.stale ? '来自缓存（已过期）' : '来自本地缓存'}</span>`
        : '';

    matchRenderedSuggestions = suggestions;
    matchDimensionLeaders = computeDimensionLeadersByRank(suggestions);
    matchCompareRanks = matchCompareRanks.filter((r) => r >= 1 && r <= suggestions.length);

    const anchorHtml = renderMatchAnchorSticky(data);
    const compareBarHtml = renderMatchCompareBar(data);
    const assess = data.target?.assessment;

    const refreshBanner = `<div class="mq-match-refresh-banner${matchBackgroundRefreshing ? '' : ' hidden'}" id="matchRefreshBanner" role="status">
      <span class="mq-match-refresh-spinner" aria-hidden="true"></span> 正在后台刷新…
    </div>`;

    const useCopilot = !!window.MatchCopilot?.renderDecisionCardMatchmaker;
    const toolbarHtml = `<div class="mq-match-results-toolbar">
      <label for="matchMinScore">最低分</label>
      <select id="matchMinScore">
        <option value="0"${matchMinScore === 0 ? ' selected' : ''}>不限</option>
        <option value="50"${matchMinScore === 50 ? ' selected' : ''}>50+</option>
        <option value="60"${matchMinScore === 60 ? ' selected' : ''}>60+</option>
        <option value="70"${matchMinScore === 70 ? ' selected' : ''}>70+</option>
        <option value="80"${matchMinScore === 80 ? ' selected' : ''}>80+</option>
      </select>
      <label for="matchSortOrder">排序</label>
      <select id="matchSortOrder">
        <option value="learning-bias"${matchSortOrder === 'learning-bias' ? ' selected' : ''}>智能推荐（学习偏置）</option>
        <option value="score-desc"${matchSortOrder === 'score-desc' ? ' selected' : ''}>分数从高到低</option>
        <option value="score-asc"${matchSortOrder === 'score-asc' ? ' selected' : ''}>分数从低到高</option>
        <option value="name"${matchSortOrder === 'name' ? ' selected' : ''}>姓名 A-Z</option>
      </select>
      ${useCopilot ? '' : renderMatchViewToggle()}
      <span class="mq-match-results-count">共 ${suggestions.length} 条 · 总计 ${matchSuggestionsCache.length} 条 ${cacheHint}</span>
    </div>`;

    const stats = computeMatchScoreStats(suggestions);
    const summaryStrip = renderMatchSummaryStrip(stats);
    const panelPreview = getMatchPanelCollapsedPreview(suggestions);
    const poolSuggestions = collectCandidatePoolSuggestions(matchSuggestionsCache || []);
    const showRecommendations = matchResultsTab !== 'candidates';
    const panelHeadHtml = () => `<div class="mq-match-results-panel-head${matchResultsPanelCollapsed ? ' mq-match-results-panel-head--collapsed' : ''}" id="btnMatchResultsPanelToggle" role="button" tabindex="0" aria-expanded="${matchResultsPanelCollapsed ? 'false' : 'true'}" aria-controls="matchResultsPanelBody">
          ${renderMatchResultsTabs(suggestions.length, poolSuggestions.length, { loadingRec: isLoading })}
          ${showRecommendations && panelPreview ? `<span class="mq-match-results-panel-preview">${panelPreview.replace(/^·\s*/, '')}</span>` : ''}
          <span class="mq-match-results-panel-chevron" aria-hidden="true"></span>
        </div>`;

    if (isLoading && showRecommendations) {
      updateMatchResultsPaneClass('mq-match-split-right--loading');
      el.innerHTML = `<div class="mq-match-results-shell mq-match-results-ui-v2 mq-match-results-shell--compact mq-match-results-shell--loading">${refreshBanner}
        ${panelHeadHtml()}
        <div class="mq-match-results-panel-body" id="matchResultsPanelBody"${matchResultsPanelCollapsed ? ' hidden' : ''}>
          <div class="mq-match-results-sticky">${anchorHtml}</div>
          ${renderMatchLoadingBody(matchLoadingSkeletonCount)}
        </div>
      </div>`;
      bindMatchResultsTabActions(el);
      bindMatchResultsPanel(el);
      return;
    }

    if (!suggestions.length && !poolSuggestions.length) {
      updateMatchResultsPaneClass('mq-match-split-right--empty');
      const targetId = data.target?.memberId || matchSelectedMember?.memberId || '';
      const targetName = data.target?.profile?.name || targetId;
      const noSuggestionsAtAll = !matchSuggestionsCache.length;
      const emptyTitle = noSuggestionsAtAll ? '暂无合适匹配' : '无符合筛选的结果';
      const blockers = noSuggestionsAtAll ? (data.diagnostics?.topBlockers || []) : [];
      const blockerHint = blockers.length
        ? `<div class="hint mq-match-blocker-hint"><p>主要卡点（按被挡人数排序）：</p><ul>${blockers.slice(0, 4).map((b) => `<li>${esc(b.reason)}（${b.count} 人）</li>`).join('')}</ul><p>可与会员确认是否放宽其中一项，再重新生成。</p></div>`
        : '';
      const emptyHint = noSuggestionsAtAll
        ? `<p class="hint">为 <strong>${esc(targetName)}</strong> 暂未找到推荐对象，可放宽条件或补充资料</p>
           ${blockerHint}
           <p class="hint"><a href="member-assessment.html?memberId=${encodeURIComponent(targetId)}" target="_blank">会员测评入口 →</a></p>
           <button type="button" class="btn-secondary" id="btnMatchEmptyRefresh">刷新</button>`
        : '<p class="hint">可调低最低分或放宽会员资料后重新生成匹配建议</p>';
      el.innerHTML = `<div class="mq-match-results-shell mq-match-results-ui-v2 mq-match-results-shell--compact">${refreshBanner}
        ${panelHeadHtml()}
        <div class="mq-match-results-panel-body" id="matchResultsPanelBody"${matchResultsPanelCollapsed ? ' hidden' : ''}>
          <div class="mq-match-results-sticky">${anchorHtml}${noSuggestionsAtAll ? '' : toolbarHtml}</div>
          <div class="mq-match-empty mq-match-empty-compact">
            <span class="mq-match-empty-ico" aria-hidden="true">${noSuggestionsAtAll ? '🔍' : '📋'}</span>
            <p class="mq-match-empty-title">${emptyTitle}</p>
            ${emptyHint}
          </div>
        </div>
      </div>`;
    } else if (!showRecommendations) {
      updateMatchResultsPaneClass(poolSuggestions.length ? 'mq-match-split-right--has-results' : 'mq-match-split-right--empty');
      const poolHtml = renderCandidatePoolPanel(data, poolSuggestions);
      el.innerHTML = `<div class="mq-match-results-shell mq-match-results-ui-v2 mq-match-results-shell--copilot mq-match-results-shell--pool">${refreshBanner}
        ${panelHeadHtml()}
        <div class="mq-match-results-panel-body" id="matchResultsPanelBody"${matchResultsPanelCollapsed ? ' hidden' : ''}>
          <div class="mq-match-results-sticky">${anchorHtml}</div>
          <div class="mq-match-results-scroll">${poolHtml}</div>
        </div>
      </div>`;
    } else if (!suggestions.length) {
      updateMatchResultsPaneClass(poolSuggestions.length ? 'mq-match-split-right--has-results' : 'mq-match-split-right--empty');
      const poolHint = poolSuggestions.length
        ? `<p class="hint mq-match-pool-switch-hint">已有 <strong>${poolSuggestions.length}</strong> 位在候选列表 · <button type="button" class="link-btn" data-match-tab="candidates">查看候选列表</button></p>`
        : '';
      el.innerHTML = `<div class="mq-match-results-shell mq-match-results-ui-v2 mq-match-results-shell--compact">${refreshBanner}
        ${panelHeadHtml()}
        <div class="mq-match-results-panel-body" id="matchResultsPanelBody"${matchResultsPanelCollapsed ? ' hidden' : ''}>
          <div class="mq-match-results-sticky">${anchorHtml}${toolbarHtml}</div>
          ${poolHint}
          <div class="mq-match-empty mq-match-empty-compact">
            <span class="mq-match-empty-ico" aria-hidden="true">📋</span>
            <p class="mq-match-empty-title">无符合筛选的推荐</p>
            <p class="hint">可调低最低分，或切换到「候选列表」查看已收藏的嘉宾</p>
          </div>
        </div>
      </div>`;
    } else {
      updateMatchResultsPaneClass('mq-match-split-right--has-results');
      const slice = getMatchListVisibleSlice(suggestions);
      matchListPage = slice.page;
      if (matchListOpenRank > suggestions.length) matchListOpenRank = 0;
      const globalRankOffset = slice.paginated ? (slice.page - 1) * MATCH_RESULTS_PAGE_SIZE : 0;
      const listClass = useCopilot
        ? 'mq-copilot-list'
        : (matchViewLayout === 'card' ? 'mq-match-results-cards' : 'mq-match-results-list mq-match-results-compact');
      const rowsHtml = slice.items.map((s, i) => {
        const rank = globalRankOffset + i + 1;
        if (useCopilot) {
          const isOpen = rank === matchListOpenRank || (matchListOpenRank === 0 && rank === 1);
          return MatchCopilot.renderDecisionCardMatchmaker(s, data, rank, esc, { isOpen });
        }
        return matchViewLayout === 'card'
          ? renderMatchResultCard(s, data, rank)
          : renderMatchResultRow(s, data, rank, { isOpen: rank === matchListOpenRank });
      }).join('');
      const expandHtml = !matchListExpanded && slice.hiddenCount > 0
        ? `<div class="mq-match-expand-wrap">
            <button type="button" class="btn-secondary mq-match-expand-btn" id="btnMatchExpandMore">展开更多 (${slice.hiddenCount})</button>
            <span class="hint mq-match-expand-hint">默认展示前 ${MATCH_RESULTS_DEFAULT_VISIBLE} 名 · 点击候选人展开决策要点</span>
          </div>`
        : '';
      const paginationHtml = slice.paginated
        ? renderMatchListPagination(suggestions.length, slice.page, MATCH_RESULTS_PAGE_SIZE)
        : '';
      const listHint = matchListExpanded && suggestions.length > MATCH_RESULTS_DEFAULT_VISIBLE && !slice.paginated
        ? `<p class="hint mq-match-list-hint">已展开全部 ${suggestions.length} 条 · 点击行查看详情</p>`
        : '';

      el.innerHTML = `<div class="mq-match-results-shell mq-match-results-ui-v2${useCopilot ? ' mq-match-results-shell--copilot' : matchViewLayout === 'card' ? ' mq-match-results-shell--cards' : ''}${matchCompareRanks.length ? ' mq-match-results-shell--comparing' : ''}">${refreshBanner}
        ${panelHeadHtml()}
        <div class="mq-match-results-panel-body" id="matchResultsPanelBody"${matchResultsPanelCollapsed ? ' hidden' : ''}>
          <div class="mq-match-results-sticky">${anchorHtml}${toolbarHtml}${summaryStrip}</div>
          <div class="mq-match-results-scroll">
            <div class="${listClass}">${rowsHtml}</div>
            ${listHint}${expandHtml}${paginationHtml}
          </div>
          ${compareBarHtml}
        </div>
      </div>`;
    }

    const radar = document.getElementById('targetRadar');
    if (radar && assess?.dimensions) drawRadar(radar, assess.dimensions);

    $('matchMinScore')?.addEventListener('change', (e) => {
      matchMinScore = parseInt(e.target.value, 10) || 0;
      matchListPage = 1;
      matchListOpenRank = 0;
      resetMatchCompare();
      renderMatchResults();
    });
    $('matchSortOrder')?.addEventListener('change', (e) => {
      matchSortOrder = e.target.value || 'learning-bias';
      matchListPage = 1;
      matchListOpenRank = 0;
      resetMatchCompare();
      renderMatchResults();
    });
    bindMatchResultsActions(el);
    bindMatchResultsTabActions(el);
    $('btnMatchEmptyRefresh')?.addEventListener('click', () => runMatch({ forceRefresh: true }));
    if (window.MatchCopilot?.bindCardExtras) {
      MatchCopilot.bindCardExtras(el, navigateToDateSetup);
    } else if (window.MatchCopilot?.bindFeedbackActions) {
      MatchCopilot.bindFeedbackActions(el, navigateToDateSetup);
    }
    if (window.MatchCopilot?.bindCopilotCardFold) {
      MatchCopilot.bindCopilotCardFold(el, (rank) => {
        if (matchResultsTab === 'candidates') {
          if (!rank) {
            matchPoolOpenCandidateId = '';
          } else {
            const card = el.querySelector(`.mq-copilot-card--matchmaker[data-rank="${rank}"]`);
            matchPoolOpenCandidateId = card?.dataset.candidateId || '';
          }
        } else {
          matchListOpenRank = rank || 0;
        }
      });
    }
    if (window.MatchCopilot?.bindPendingReports) {
      MatchCopilot.bindPendingReports(el, data, esc, navigateToDateSetup, {
        getOpenRank: () => matchListOpenRank,
        onOpenChange: (rank) => { matchListOpenRank = rank || 0; },
      });
    }
    if (window.MatchCopilot?.startQueuePolling) {
      MatchCopilot.startQueuePolling(el, data, esc, navigateToDateSetup, {
        getOpenRank: () => matchListOpenRank,
        onOpenChange: (rank) => { matchListOpenRank = rank || 0; },
      });
    }
    bindMatchResultsPanel(el);
    bindMatchCompareActions(el, data);
  }

  async function runMatch(opts = {}) {
    const forceRefresh = opts.forceRefresh === true;
    const force = opts.force === true;
    const id = $('matchMemberSelect')?.value || matchSelectedMember?.memberId;
    if (!id) { showMatchEmptyState(); return; }

    loadMatchCacheFromSession();

    if (forceRefresh || force) clearMatchCache(id);

    const cachedEntry = !forceRefresh && !force
      ? getMatchCacheEntry(id, { allowStale: true })
      : null;
    if (cachedEntry && top3AiReportsReady(cachedEntry.data?.suggestions)) {
      applyMatchData(cachedEntry.data, { fromCache: true });
      return;
    }
    if (!forceRefresh && !force && cachedEntry) {
      applyMatchData(cachedEntry.data, { fromCache: true });
      refreshMatchInBackground(id);
      return;
    }

    const fetchKey = `${id}:${force ? 'f' : 'n'}:a`;
    const inFlight = matchFetchPromises[fetchKey];
    if (inFlight && !forceRefresh && !force) {
      const hadCache = applyCachedMatchResultsIfAvailable(id, { prefillMember: false });
      if (!hadCache) showMatchLoadingSkeleton(4);
      else showMatchRefreshingBanner(true);
      try {
        const data = await inFlight;
        if (matchSelectedMember?.memberId === id || $('matchMemberSelect')?.value === id) {
          setMatchCacheEntry(id, data);
          applyMatchData(data);
        }
      } catch (e) {
        if (!hadCache) {
          showMatchErrorState(e.message, () => runMatch({ forceRefresh: true }), {
            code: e.code,
            eligibility: e.eligibility,
            matchPolicy: e.matchPolicy,
            forceFn: () => runMatch({ force: true, forceRefresh: true }),
          });
        }
      } finally {
        showMatchRefreshingBanner(false);
      }
      return;
    }

    showMatchLoadingSkeleton(4);
    try {
      const data = await fetchMatchResults(id, 12, { force });
      if (matchSelectedMember?.memberId !== id && $('matchMemberSelect')?.value !== id) return;
      setMatchCacheEntry(id, data);
      applyMatchData(data);
    } catch (e) {
      showMatchErrorState(e.message, () => runMatch({ forceRefresh: true }), {
        code: e.code,
        eligibility: e.eligibility,
        matchPolicy: e.matchPolicy,
        forceFn: () => runMatch({ force: true, forceRefresh: true }),
      });
    }
  }

  function renderPairResult(data) {
    const el = $('matchResults');
    if (!el) return;
    updateMatchResultsPaneClass('mq-match-split-right--has-results');
    const pa = data.memberA?.profile || {};
    const pb = data.memberB?.profile || {};
    const ms = data.matchSuggestion || {};
    const sb = ms.scoreBreakdown || {};
    const precision = sb.precision || {};
    const pairDiagSource = {
      dimensionCompat: data.dimensionCompat,
      marriageAnalysis: data.marriageAnalysis,
      breakdown: data.breakdown,
    };
    const reportHtml = renderStandardMatchReport(ms);
    const conflictHtml = renderConflictDiagnostics(pairDiagSource, ms);
    const bidirHtml = sb.bidirectionalPrefs
      ? `<p class="hint mq-bidir">双向择偶：A→B ${sb.bidirectionalPrefs.seekerToCandidate}% · B→A ${sb.bidirectionalPrefs.candidateToSeeker}%</p>`
      : '';
    const precisionHtml = precision.precisionScore != null
      ? `<p class="hint mq-bidir">精准度：${precision.precisionScore} · ${esc(precision.evidenceLevel || '')}</p>`
      : '';
    const hardWarn = data.hardPass === false
      ? '<p class="hint warn-text">⚠ 择偶硬性条件未完全满足，请红娘人工复核</p>'
      : '';
    const pairBrief = (member, profile, label) => {
      const facts = [
        profile.gender,
        pairMemberAge(member) ? `${pairMemberAge(member)}岁` : '',
        profile.city,
        profile.height ? `${profile.height}cm` : '',
        profile.education,
        profile.occupation,
      ].filter(Boolean).join(' · ');
      const completeness = pairProfileCompleteness(member);
      const assessDone = !!(member.assessment?.dimensions || member.assessment?.report);
      return `<div class="mq-pair-result-person-card">
        <span class="mq-pair-result-label">${label}</span>
        <strong>${esc(profile.name || member.memberId)}</strong>
        <p>${esc(facts || '资料待补')}</p>
        <div class="mq-pair-status-row">
          <span class="mq-match-tag${completeness < 70 ? ' warn' : ''}">资料 ${completeness}%</span>
          <span class="mq-match-tag${assessDone ? '' : ' warn'}">${assessDone ? '已测评' : '未测评'}</span>
          ${profile.marital ? `<span class="mq-match-tag">${esc(profile.marital)}</span>` : ''}
        </div>
      </div>`;
    };

    el.innerHTML = `<div class="mq-card mq-match-panel mq-pair-result-panel">
      <div class="mq-pair-result-head">
        ${pairBrief(data.memberA, pa, '会员 A')}
        <div class="mq-pair-score-big">${data.score}<small>分</small><span>${esc(ms.recommendationLevel || data.breakdown?.recommendationLevel || '待复核')}</span></div>
        ${pairBrief(data.memberB, pb, '会员 B')}
      </div>
      ${bidirHtml}
      ${precisionHtml}
      ${hardWarn}
      ${precision.signals?.length ? `<div class="mq-pair-signal-strip">${precision.signals.slice(0, 5).map((x) => `<span>${esc(x)}</span>`).join('')}</div>` : ''}
      ${conflictHtml}
      ${reportHtml}
      ${reportHtml ? '' : `<ul class="mq-match-reasons">${(data.reasons || []).map((r) => `<li>${esc(r)}</li>`).join('')}</ul>`}
      ${renderAstrologyBlock(
        { member: data.memberB, astrology: data.astrology },
        { target: data.memberA },
      )}
      <div class="mq-item-actions">
        <button type="button" class="act-extend setup-date-btn" data-a="${esc(data.memberA.memberId)}" data-b="${esc(data.memberB.memberId)}">安排派对</button>
        <button type="button" class="btn-secondary mq-profile-edit-link" data-member-id="${esc(data.memberA.memberId)}">编辑 A</button>
        <button type="button" class="btn-secondary mq-profile-edit-link" data-member-id="${esc(data.memberB.memberId)}">编辑 B</button>
      </div>
    </div>`;
    bindMatchResultsActions(el);
  }

  async function runPairMatch() {
    const idA = $('pairMemberSelectA')?.value || pairMemberA?.memberId;
    const idB = $('pairMemberSelectB')?.value || pairMemberB?.memberId;
    const el = $('matchResults');
    if (!idA || !idB) {
      updateMatchResultsPaneClass('mq-match-split-right--empty');
      el.innerHTML = `<div class="mq-match-empty mq-match-empty-compact"><p class="mq-match-empty-title">请选择两位会员</p></div>`;
      return;
    }
    if (idA === idB) {
      updateMatchResultsPaneClass('mq-match-split-right--empty');
      el.innerHTML = `<div class="mq-card"><p class="error">请选择两位不同会员</p></div>`;
      return;
    }
    showMatchLoadingSkeleton(2);
    try {
      const data = await ManageAPI.matchPair(idA, idB);
      if (data.error) {
        if (data.code === 'MATCH_PROFILE_INCOMPLETE' || data.eligibility?.gaps?.length) {
          const canForce = data.matchPolicy?.adminOverride !== false || matchPolicyConfig?.adminOverride !== false;
          showMatchErrorState(data.error, () => runPairMatch(), {
            code: data.code,
            eligibility: data.eligibility,
            matchPolicy: data.matchPolicy,
            forceFn: canForce ? async () => {
              try {
                const forced = await ManageAPI.matchPair(idA, idB, { force: true });
                if (forced.error) throw new Error(forced.error);
                renderPairResult(forced);
              } catch (err) {
                showMatchErrorState(err.message, () => runPairMatch(), {
                  code: err.code,
                  eligibility: err.eligibility,
                  matchPolicy: err.matchPolicy,
                });
              }
            } : undefined,
          });
        } else {
          el.innerHTML = `<div class="mq-card"><p class="error">${esc(data.error)}</p></div>`;
        }
        return;
      }
      renderPairResult(data);
    } catch (e) {
      const isIncomplete = e.code === 'MATCH_PROFILE_INCOMPLETE';
      const canForce = isIncomplete
        && (e.matchPolicy?.adminOverride !== false || matchPolicyConfig?.adminOverride !== false);
      if (isIncomplete) {
        showMatchErrorState(e.message, () => runPairMatch(), {
          code: e.code,
          eligibility: e.eligibility,
          matchPolicy: e.matchPolicy,
          forceFn: canForce ? async () => {
            try {
              const data = await ManageAPI.matchPair(idA, idB, { force: true });
              renderPairResult(data);
            } catch (err) {
              showMatchErrorState(err.message, () => runPairMatch(), {
                code: err.code,
                eligibility: err.eligibility,
                matchPolicy: err.matchPolicy,
              });
            }
          } : undefined,
        });
      } else {
        el.innerHTML = `<div class="mq-card"><p class="error">${esc(e.message)}</p></div>`;
      }
    }
  }

  document.querySelectorAll('.mq-tab').forEach(tab => {
    tab.addEventListener('click', () => switchTab(tab.dataset.tab));
  });
  document.querySelectorAll('[data-goto]').forEach(btn => {
    btn.addEventListener('click', () => switchTab(btn.dataset.goto));
  });
  $('kpiAssessmentCard')?.addEventListener('click', () => goToUnassessedMembers());
  $('kpiProfileReviewCard')?.addEventListener('click', () => goToPendingProfileReviews());

  ['navAssessmentInterests', 'quickAssessmentInterests'].forEach((id) => {
    $(id)?.addEventListener('click', () => markInterestsSeen());
  });

  $('btnDateFilterApply')?.addEventListener('click', () => loadDates(true));
  $('btnDateFilterClear')?.addEventListener('click', () => {
    ['dateFilterStatus', 'dateFilterFrom', 'dateFilterTo', 'dateFilterQ', 'dateFilterCity'].forEach((id) => {
      const el = $(id);
      if (el) el.value = '';
    });
    syncDateStatusChips('');
    loadDates(true);
  });
  document.querySelectorAll('#dateStatusChips .mq-chip-filter').forEach((chip) => {
    chip.addEventListener('click', () => {
      const status = chip.dataset.dateStatus || '';
      document.querySelectorAll('#dateStatusChips .mq-chip-filter').forEach((c) => {
        c.classList.toggle('on', c === chip);
      });
      const sel = $('dateFilterStatus');
      if (sel) sel.value = status;
      loadDates(true);
    });
  });
  $('dateFilterStatus')?.addEventListener('change', () => {
    syncDateStatusChips($('dateFilterStatus')?.value || '');
    loadDates(true);
  });
  $('dateFilterFrom')?.addEventListener('change', () => loadDates(true));
  $('dateFilterTo')?.addEventListener('change', () => loadDates(true));
  $('dateFilterQ')?.addEventListener('input', () => {
    clearTimeout(dateSearchTimer);
    dateSearchTimer = setTimeout(() => loadDates(true), 350);
  });
  $('dateFilterCity')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') loadDates(true);
  });
  $('datePageSize')?.addEventListener('change', () => {
    getDatePageSize();
    loadDates(true);
  });
  $('dateDrawerClose')?.addEventListener('click', closeDateDrawer);
  $('dateDrawerBackdrop')?.addEventListener('click', closeDateDrawer);
  $('dateDrawerSave')?.addEventListener('click', saveDateDrawer);
  $('dateDrawerComplete')?.addEventListener('click', async () => {
    if (!currentDateId) return;
    $('drawerDateStatus').value = 'completed';
    await saveDateDrawer();
  });
  $('btnImportMembers')?.addEventListener('click', openImportModal);
  $('importModalClose')?.addEventListener('click', closeImportModal);
  $('importModalBackdrop')?.addEventListener('click', closeImportModal);
  $('btnImportPick')?.addEventListener('click', () => $('importFileInput')?.click());
  $('importFileInput')?.addEventListener('change', (e) => {
    setImportFile(e.target.files?.[0] || null);
  });
  $('dateViewToggle')?.querySelectorAll('[data-date-view]').forEach((btn) => {
    btn.addEventListener('click', () => {
      dateViewMode = btn.dataset.dateView || 'table';
      $('dateViewToggle')?.querySelectorAll('[data-date-view]').forEach((b) => {
        b.classList.toggle('on', b === btn);
      });
      if (dateListCache.length) renderDateList(dateListCache);
    });
  });
  $('btnImportTemplate')?.addEventListener('click', async () => {
    try { await ManageAPI.downloadImportTemplate(); }
    catch (e) { alert(e.message); }
  });
  $('btnImportPreview')?.addEventListener('click', () => runImport(true));
  $('btnImportConfirm')?.addEventListener('click', () => runImport(false));
  $('btnRunMatch')?.addEventListener('click', () => runMatch({ forceRefresh: true }));
  $('btnSaveMatchPolicy')?.addEventListener('click', () => saveMatchPolicyFromForm());
  $('btnRunPairMatch')?.addEventListener('click', runPairMatch);
  $('btnSwapPairMembers')?.addEventListener('click', swapPairMembers);
  $('btnClearPairMembers')?.addEventListener('click', clearPairMembers);
  bindMatchPickerEvents();
  bindMatchModeNav();
  bindMatchFeedbackDelegation();
  bindAstrologyEvents();
  $('matchCompareClose')?.addEventListener('click', closeMatchCompareModal);
  $('matchCompareBackdrop')?.addEventListener('click', closeMatchCompareModal);

  MemberPool.init({
    getPin: () => '',
    onRefresh: () => { loadDashboard(); fillMemberSelects(); },
    onMembersLoaded: () => {
      if (document.querySelector('.mq-tab.on')?.dataset.tab === 'dates') {
        fillMemberSelects().catch(() => {});
      }
    },
    openMatch: (memberId) => {
      if (!memberId) return;
      switchMatchMode('suggest');
      switchTab('match', { skipMatchRestore: true });
      selectMatchMemberById(memberId, true);
    },
    openDate: (dateId) => {
      switchTab('dates');
      openDateDrawer(dateId);
    },
  });

  AdminSessionRestore.tryRestore().then(async (ok) => {
    const hasToken = ok || !!AdminAuthSession.getToken();
    if (!hasToken) {
      adminAuthed = false;
      if (window.AdminEmbed?.isEmbed?.()) return;
      AdminSessionRestore.redirectToShellLogin();
      return;
    }
    adminAuthed = true;
    loadMatchCacheFromSession();
    await showMain();
  });

  window.addEventListener('hashchange', applyHashRoute);
})();
