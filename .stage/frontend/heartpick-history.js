(function () {
  const $ = (id) => document.getElementById(id);

  let sessionPage = 1;
  let sessionPageSize = 15;
  let sessionTotalPages = 1;
  let sessionStatus = '';
  let sessionSearch = '';
  let sessionDateFrom = '';
  let sessionDateTo = '';
  let sessionSearchTimer = null;

  let memberPage = 1;
  let memberPageSize = 15;
  let memberTotalPages = 1;
  let memberSearch = '';
  let memberCity = '';
  let memberSearchTimer = null;

  let currentDetail = null;
  let allSessionOptions = [];
  let historyPollTimer = null;
  let lastKnownNewCount = 0;
  let affectedEventIds = new Set();

  const HISTORY_POLL_MS = 60000;
  const HEARTPICK_HISTORY_SEEN_KEY = 'heartpick_history_seen_at';

  function getHistorySeenAt() {
    return window.AdminNav?.getHeartpickHistorySeenAt?.()
      || (() => { try { return localStorage.getItem(HEARTPICK_HISTORY_SEEN_KEY) || ''; } catch { return ''; } })();
  }

  function markHistorySeen() {
    if (window.AdminNav?.markHeartpickHistorySeen) {
      AdminNav.markHeartpickHistorySeen();
    } else {
      try {
        localStorage.setItem(HEARTPICK_HISTORY_SEEN_KEY, new Date().toISOString());
      } catch (_) {}
      window.AdminNav?.refreshBadges?.();
    }
    lastKnownNewCount = 0;
    affectedEventIds = new Set();
    hideNewAlert();
  }

  function ensureHistoryBaseline() {
    if (getHistorySeenAt()) return;
    try {
      localStorage.setItem(HEARTPICK_HISTORY_SEEN_KEY, new Date().toISOString());
    } catch (_) {}
  }

  function hideNewAlert() {
    const el = $('hpNewAlert');
    if (el) el.classList.add('hidden');
  }

  function renderNewAlert(data) {
    const el = $('hpNewAlert');
    const count = data?.newSubmissions || 0;
    if (!el || count <= 0) {
      hideNewAlert();
      return;
    }
    const events = data.affectedEvents || [];
    affectedEventIds = new Set(events.map((e) => e.eventId));
    lastKnownNewCount = count;
    $('hpNewAlertTitle').textContent = `新增 ${count} 条互选提交`;
    const bits = events.slice(0, 3).map((e) => {
      const label = e.title || e.eventId;
      const status = e.status === 'open' ? '进行中' : '已结束';
      return `${label}（${status} · +${e.newCount}）`;
    });
    $('hpNewAlertSub').textContent = bits.length
      ? bits.join(' · ')
      : '请刷新场次列表查看最新互选数据';
    el.classList.remove('hidden');
  }

  async function checkHistoryActivity(showAlert = true) {
    const since = getHistorySeenAt();
    if (!since) return { newSubmissions: 0, affectedEvents: [] };
    try {
      const data = await ManageAPI.getHeartpickHistoryActivity(since);
      if (showAlert) renderNewAlert(data);
      return data;
    } catch (_) {
      return { newSubmissions: 0, affectedEvents: [] };
    }
  }

  function startHistoryPolling() {
    if (historyPollTimer) clearInterval(historyPollTimer);
    historyPollTimer = setInterval(async () => {
      const data = await checkHistoryActivity(false);
      const count = data.newSubmissions || 0;
      if (count > lastKnownNewCount) {
        renderNewAlert(data);
        showHistoryToast(`新增 ${count - lastKnownNewCount} 条互选提交`);
      }
      lastKnownNewCount = count;
      window.AdminNav?.refreshBadges?.();
    }, HISTORY_POLL_MS);
  }

  function showHistoryToast(msg) {
    let el = document.getElementById('hpHistoryToast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'hpHistoryToast';
      el.className = 'hp-history-toast';
      el.setAttribute('role', 'status');
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(showHistoryToast._timer);
    showHistoryToast._timer = setTimeout(() => el.classList.remove('show'), 2800);
  }

  function esc(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function maskPhone(phone) {
    const p = String(phone || '').replace(/\s/g, '');
    if (p.length >= 11) return `${p.slice(0, 3)}****${p.slice(-4)}`;
    return p || '—';
  }

  function maskName(name) {
    const n = String(name || '').trim();
    if (!n) return '—';
    if (n.length === 1) return n;
    return `${n[0]}${'*'.repeat(Math.min(n.length - 1, 2))}`;
  }

  function formatDate(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' });
  }

  function formatDateTime(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleString('zh-CN', {
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit',
    });
  }

  function contactLabel(sub) {
    const link = sub?.memberLink;
    if (!link) return '—';
    if (link.name) return maskName(link.name);
    if (link.phone) return maskPhone(link.phone);
    if (link.wechat) return '微信已绑';
    return '—';
  }

  /** 仅当已关联后台会员档案（memberId）时显示资料跳转 */
  function hasLinkedProfile(sub) {
    return !!(sub?.memberId);
  }

  function profileLink(sub) {
    if (!hasLinkedProfile(sub)) return '—';
    const params = new URLSearchParams();
    params.set('member', sub.memberId);
    params.set('from', 'heartpick-history');
    return `<a class="link-btn" href="member-manage.html?${params}" target="_blank" rel="noopener">资料</a>`;
  }

  function memberNameCell(m) {
    const label = esc(maskName(m.name) || m.memberId || '—');
    if (!m.memberId) return label;
    return `<a class="link-btn" href="member-manage.html?member=${encodeURIComponent(m.memberId)}&from=heartpick-history" target="_blank" rel="noopener">${label}</a>`;
  }

  function statusBadge(sessionOrStatus) {
    const status = typeof sessionOrStatus === 'string'
      ? sessionOrStatus
      : sessionOrStatus?.status;
    if (status === 'open') return '<span class="ami-status contacted">进行中</span>';
    // 库状态仍为 open、但挑选窗口已过 → 与现场后台「挑选已截止」对齐，历史列表归为已结束
    if (typeof sessionOrStatus === 'object' && sessionOrStatus?.rawStatus === 'open') {
      return '<span class="ami-status dismissed">已截止</span>';
    }
    return '<span class="ami-status dismissed">已结束</span>';
  }

  function mutualBadge(mutual) {
    return mutual
      ? '<span class="ami-status matched">互选成功</span>'
      : '<span class="ami-status pending">未互选</span>';
  }

  function liveAdminHref(eventId) {
    const id = String(eventId || '').trim();
    if (!id) return 'admin-shell.html#heartpick-live';
    return `admin-shell.html#heartpick-live?event=${encodeURIComponent(id)}`;
  }

  function openLiveAdmin(eventId, e) {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    const id = String(eventId || '').trim();
    if (!id) return;
    const query = `event=${encodeURIComponent(id)}`;
    try {
      if (window.parent !== window && window.parent.AdminShell?.navigate) {
        window.parent.AdminShell.navigate('heartpick-live', query);
        return;
      }
    } catch (_) {}
    const href = liveAdminHref(id);
    if (window.top && window.top !== window) {
      try {
        window.top.location.href = href;
        return;
      } catch (_) {}
    }
    location.href = href;
  }

  function switchTab(tab) {
    document.querySelectorAll('#tabNav .mq-tab').forEach((btn) => {
      btn.classList.toggle('on', btn.dataset.tab === tab);
    });
    document.querySelectorAll('.mq-tab-panel').forEach((panel) => {
      panel.classList.toggle('on', panel.id === `panel-${tab}`);
    });
    if (tab === 'detail' && !currentDetail && allSessionOptions.length) {
      const sel = $('detailEventSelect');
      if (sel && !sel.value && allSessionOptions[0]) {
        sel.value = allSessionOptions[0].eventId;
      }
    }
  }

  async function showMain() {
    $('pinGate').hidden = true;
    $('historyMain').hidden = false;
    ensureHistoryBaseline();
    await checkHistoryActivity(true);
    await window.AdminNav?.refreshBadges?.();
    loadSummary();
    loadSessions();
    loadMemberStats();
    syncDetailEventOptions();
    startHistoryPolling();
    const urlEvent = new URLSearchParams(location.search).get('event');
    if (urlEvent) {
      switchTab('detail');
      $('detailEventSelect').value = urlEvent;
      loadDetail(urlEvent);
    }
  }

  async function login() {
    const pin = $('pinInput').value.trim();
    if (!pin) {
      $('pinError').textContent = '请输入 PIN';
      return;
    }
    $('btnPinLogin').disabled = true;
    try {
      await MemberAPI.listMembers(pin);
      AdminPinSession.savePin(pin);
      $('pinError').textContent = '';
      await showMain();
    } catch (e) {
      $('pinError').textContent = e.message;
    } finally {
      $('btnPinLogin').disabled = false;
    }
  }

  async function loadSummary() {
    try {
      const s = await ManageAPI.getHeartpickSummary();
      $('kpiEvents').textContent = s.totalEvents || 0;
      $('kpiEventsSub').textContent = `进行中 ${s.openEvents || 0} 场`;
      $('kpiSubmissions').textContent = s.totalSubmissions || 0;
      $('kpiPicks').textContent = s.totalPicks || 0;
      $('kpiMatches').textContent = s.totalMatches || 0;
      $('hpHeroSub').textContent = `共 ${s.totalEvents || 0} 场心动互选 · 累计 ${s.totalMatches || 0} 对双向匹配`;
    } catch (e) {
      $('hpHeroSub').textContent = e.message || '汇总加载失败';
    }
  }

  function syncDetailEventOptions() {
    const sel = $('detailEventSelect');
    if (!sel) return;
    const prev = sel.value;
    sel.innerHTML = '<option value="">— 请选择活动 —</option>'
      + allSessionOptions.map((s) =>
        `<option value="${esc(s.eventId)}">${esc(s.eventId)} · ${esc(s.title || s.eventId)}</option>`
      ).join('');
    if (prev) sel.value = prev;
  }

  async function loadSessions() {
    $('sessionsBody').innerHTML = '<tr><td colspan="9" class="hint hp-empty">加载中…</td></tr>';
    try {
      const data = await ManageAPI.listHeartpickSessions({
        page: sessionPage,
        pageSize: sessionPageSize,
        q: sessionSearch,
        status: sessionStatus,
        dateFrom: sessionDateFrom,
        dateTo: sessionDateTo,
      });
      sessionTotalPages = data.totalPages || 1;
      allSessionOptions = data.sessions || [];
      syncDetailEventOptions();
      $('sessionResultCount').textContent = `共 ${data.total || 0} 场`;
      $('sessionsPageInfo').textContent = `第 ${data.page || 1} / ${sessionTotalPages} 页`;
      $('sessionsPagination').hidden = sessionTotalPages <= 1;

      if (!data.sessions?.length) {
        $('sessionsBody').innerHTML = '<tr><td colspan="9" class="hint hp-empty">暂无历史场次</td></tr>';
        return;
      }

      $('sessionsBody').innerHTML = data.sessions.map((s) => `
        <tr class="hp-row-click${affectedEventIds.has(s.eventId) ? ' hp-row-new' : ''}" data-event="${esc(s.eventId)}">
          <td><code>${esc(s.eventId)}</code>${affectedEventIds.has(s.eventId) ? ' <span class="hp-new-tag">新</span>' : ''}</td>
          <td>${esc(s.title || '—')}</td>
          <td>${esc(formatDate(s.createdAt || s.openedAt))}</td>
          <td>${statusBadge(s)}</td>
          <td><strong>${s.participantCount || 0}</strong></td>
          <td>${s.pickCount || 0}</td>
          <td><strong>${s.matchCount || 0}</strong></td>
          <td>${s.linkedCount || 0}</td>
          <td class="hp-ops-cell">
            <button type="button" class="link-btn hp-view-btn" data-event="${esc(s.eventId)}">详情</button>
            <button type="button" class="link-btn hp-live-btn" data-event="${esc(s.eventId)}">打开现场后台</button>
          </td>
        </tr>
      `).join('');
    } catch (e) {
      $('sessionsBody').innerHTML = `<tr><td colspan="9" class="hint hp-empty">${esc(e.message)}</td></tr>`;
    }
  }

  function renderDetail(d) {
    currentDetail = d;
    $('detailContent').hidden = false;
    $('detailEmpty').hidden = true;
    $('dKpiParticipants').textContent = d.stats?.participantCount || 0;
    $('dKpiPicks').textContent = d.stats?.pickCount || 0;
    $('dKpiMatches').textContent = d.stats?.matchCount || 0;
    $('dKpiLinked').textContent = d.stats?.linkedCount || 0;

    const liveBtn = $('btnOpenLiveAdmin');
    if (liveBtn) {
      liveBtn.dataset.event = d.eventId;
      liveBtn.hidden = false;
    }

    $('detailMatchesBody').innerHTML = (d.matches || []).length
      ? d.matches.map((m, i) => `
        <tr>
          <td>${i + 1}</td>
          <td>#${m.a}</td>
          <td>${contactLabel(m.aSubmission)}</td>
          <td><span class="hp-mutual-arrow">↔</span></td>
          <td>#${m.b}</td>
          <td>${contactLabel(m.bSubmission)}</td>
          <td>${profileLink(m.aSubmission)} ${profileLink(m.bSubmission)}</td>
        </tr>
      `).join('')
      : '<tr><td colspan="7" class="hint hp-empty">暂无双向匹配</td></tr>';

    $('detailOneWayBody').innerHTML = (d.oneWay || []).length
      ? d.oneWay.map((o) => `
        <tr>
          <td>#${o.from} ${contactLabel(o.fromSubmission)}</td>
          <td>→</td>
          <td>#${o.to} ${contactLabel(o.toSubmission)}</td>
          <td>${o.mutual ? '<span class="ami-status matched">↔ 双向</span>' : '<span class="ami-status pending">→ 单向</span>'}</td>
        </tr>
      `).join('')
      : '<tr><td colspan="4" class="hint hp-empty">暂无选择记录</td></tr>';

    $('detailParticipantsBody').innerHTML = (d.participants || []).length
      ? d.participants.map((p) => `
        <tr>
          <td>#${p.num}</td>
          <td>${esc(p.submission?.gender || '—')}</td>
          <td>${contactLabel(p.submission)}</td>
          <td>${(p.picks || []).map((n) => `#${n}`).join('、') || '—'}</td>
          <td>${(p.pickedBy || []).map((n) => `#${n}`).join('、') || '—'}</td>
          <td>${mutualBadge(p.mutual)}</td>
          <td>${profileLink(p.submission)}</td>
        </tr>
      `).join('')
      : '<tr><td colspan="7" class="hint hp-empty">暂无参与者</td></tr>';
  }

  async function loadDetail(eventId) {
    const id = String(eventId || $('detailEventSelect')?.value || '').trim();
    if (!id) {
      alert('请选择活动');
      return;
    }
    $('detailContent').hidden = true;
    $('detailEmpty').hidden = false;
    $('detailEmpty').textContent = '加载详情中…';
    const liveBtn = $('btnOpenLiveAdmin');
    if (liveBtn) liveBtn.hidden = true;
    try {
      const d = await ManageAPI.getHeartpickSession(id);
      $('detailEventSelect').value = id;
      renderDetail(d);
      const u = new URL(location.href);
      u.searchParams.set('event', id);
      history.replaceState(null, '', u.pathname + u.search);
    } catch (e) {
      currentDetail = null;
      if (liveBtn) liveBtn.hidden = true;
      $('detailEmpty').hidden = false;
      $('detailEmpty').textContent = e.message || '加载失败';
    }
  }

  function exportDetailCsv() {
    if (!currentDetail) {
      alert('请先加载场次详情');
      return;
    }
    const d = currentDetail;
    let csv = '\uFEFF';
    csv += `活动ID,${d.eventId}\n`;
    csv += `标题,${(d.config?.title || '').replace(/,/g, ' ')}\n`;
    csv += `参与人数,${d.stats?.participantCount || 0}\n`;
    csv += `双向匹配,${d.stats?.matchCount || 0}\n\n`;
    csv += '双向匹配\n编号A,联系人A,编号B,联系人B\n';
    (d.matches || []).forEach((m) => {
      csv += `${m.a},${(m.aSubmission?.memberLink?.name || '').replace(/,/g, ' ')},${m.b},${(m.bSubmission?.memberLink?.name || '').replace(/,/g, ' ')}\n`;
    });
    csv += '\n全部选择\n选择方,被选择方,双向\n';
    (d.oneWay || []).forEach((o) => {
      csv += `${o.from},${o.to},${o.mutual ? '是' : '否'}\n`;
    });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `heartpick-${d.eventId}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  async function loadMemberStats() {
    $('membersBody').innerHTML = '<tr><td colspan="8" class="hint hp-empty">加载中…</td></tr>';
    try {
      const data = await ManageAPI.listHeartpickMemberStats({
        page: memberPage,
        pageSize: memberPageSize,
        q: memberSearch,
        city: memberCity,
      });
      memberTotalPages = data.totalPages || 1;
      $('memberResultCount').textContent = `共 ${data.total || 0} 人`;
      $('membersPageInfo').textContent = `第 ${data.page || 1} / ${memberTotalPages} 页`;
      $('membersPagination').hidden = memberTotalPages <= 1;

      if (!data.members?.length) {
        $('membersBody').innerHTML = '<tr><td colspan="8" class="hint hp-empty">暂无匹配会员</td></tr>';
        return;
      }

      $('membersBody').innerHTML = data.members.map((m, idx) => `
        <tr>
          <td>${memberNameCell(m)}</td>
          <td>${esc(maskPhone(m.phone))}</td>
          <td>${esc(m.city || '—')}</td>
          <td><strong>${m.participationCount || 0}</strong></td>
          <td>${m.selectingCount || 0}</td>
          <td><strong>${m.selectedCount || 0}</strong></td>
          <td><strong>${m.mutualCount || 0}</strong></td>
          <td><button type="button" class="link-btn hp-sessions-btn" data-idx="${idx}">场次</button></td>
        </tr>
      `).join('');

      $('membersBody').querySelectorAll('.hp-sessions-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const m = data.members[parseInt(btn.dataset.idx, 10)];
          if (m) showMemberSessions(m);
        });
      });
    } catch (e) {
      $('membersBody').innerHTML = `<tr><td colspan="8" class="hint hp-empty">${esc(e.message)}</td></tr>`;
    }
  }

  function showMemberSessions(member) {
    $('memberSessionsTitle').textContent = `${member.name || member.memberId || '会员'} · 参与 ${member.participationCount || 0} 场`;
    $('memberSessionsBody').innerHTML = (member.sessions || []).map((s) => `
      <tr>
        <td><code>${esc(s.eventId)}</code><br><span class="hint">${esc(s.title || '')}</span></td>
        <td>${esc(formatDate(s.eventDate))}</td>
        <td>#${s.fromNum} ${esc(s.gender || '')}</td>
        <td>${(s.picks || []).map((n) => `#${n}`).join('、') || '—'}</td>
        <td>${(s.pickedBy || []).map((n) => `#${n}`).join('、') || '—'}</td>
        <td>${mutualBadge(s.mutual)}</td>
        <td><button type="button" class="link-btn hp-goto-detail" data-event="${esc(s.eventId)}">查看场次</button></td>
      </tr>
    `).join('');
    $('memberSessionsCard').hidden = false;
    $('memberSessionsCard').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function bindEvents() {
    $('btnPinLogin')?.addEventListener('click', login);
    $('pinInput')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') login();
    });

    document.querySelectorAll('#tabNav .mq-tab').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    document.querySelectorAll('#statusFilters .mq-chip-filter').forEach((chip) => {
      chip.addEventListener('click', () => {
        sessionStatus = chip.dataset.status || '';
        document.querySelectorAll('#statusFilters .mq-chip-filter').forEach((c) => {
          c.classList.toggle('on', c === chip);
        });
        sessionPage = 1;
        loadSessions();
      });
    });

    $('sessionSearch')?.addEventListener('input', () => {
      clearTimeout(sessionSearchTimer);
      sessionSearchTimer = setTimeout(() => {
        sessionSearch = $('sessionSearch').value.trim();
        sessionPage = 1;
        loadSessions();
      }, 350);
    });

    $('btnToggleSessionAdvanced')?.addEventListener('click', () => {
      const panel = $('sessionAdvancedPanel');
      const actions = $('sessionAdvancedActions');
      const open = panel.hidden;
      panel.hidden = !open;
      actions.hidden = !open;
      $('btnToggleSessionAdvanced').setAttribute('aria-expanded', open ? 'true' : 'false');
    });

    $('btnApplySessionFilter')?.addEventListener('click', () => {
      sessionDateFrom = $('sessionDateFrom')?.value || '';
      sessionDateTo = $('sessionDateTo')?.value || '';
      sessionPage = 1;
      loadSessions();
    });

    $('btnClearSessionFilter')?.addEventListener('click', () => {
      sessionDateFrom = '';
      sessionDateTo = '';
      if ($('sessionDateFrom')) $('sessionDateFrom').value = '';
      if ($('sessionDateTo')) $('sessionDateTo').value = '';
      sessionPage = 1;
      loadSessions();
    });

    $('btnRefreshSessions')?.addEventListener('click', () => {
      loadSummary();
      loadSessions();
    });

    $('btnHpDismissAlert')?.addEventListener('click', () => {
      markHistorySeen();
    });

    $('btnHpRefreshAlert')?.addEventListener('click', () => {
      loadSummary();
      loadSessions();
      markHistorySeen();
    });

    $('sessionsPagePrev')?.addEventListener('click', () => {
      if (sessionPage > 1) {
        sessionPage -= 1;
        loadSessions();
      }
    });
    $('sessionsPageNext')?.addEventListener('click', () => {
      if (sessionPage < sessionTotalPages) {
        sessionPage += 1;
        loadSessions();
      }
    });

    $('sessionsBody')?.addEventListener('click', (e) => {
      const liveBtn = e.target.closest('.hp-live-btn');
      if (liveBtn) {
        openLiveAdmin(liveBtn.dataset.event, e);
        return;
      }
      const detailBtn = e.target.closest('.hp-view-btn');
      const row = e.target.closest('tr[data-event]');
      const eventId = (detailBtn || row)?.dataset?.event;
      if (!eventId) return;
      switchTab('detail');
      $('detailEventSelect').value = eventId;
      loadDetail(eventId);
    });

    $('btnOpenLiveAdmin')?.addEventListener('click', (e) => {
      const id = e.currentTarget.dataset.event
        || currentDetail?.eventId
        || $('detailEventSelect')?.value;
      openLiveAdmin(id, e);
    });

    $('btnLoadDetail')?.addEventListener('click', () => loadDetail());
    $('btnExportDetail')?.addEventListener('click', exportDetailCsv);

    $('memberSearch')?.addEventListener('input', () => {
      clearTimeout(memberSearchTimer);
      memberSearchTimer = setTimeout(() => {
        memberSearch = $('memberSearch').value.trim();
        memberPage = 1;
        loadMemberStats();
      }, 350);
    });

    $('memberCityFilter')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        memberCity = $('memberCityFilter').value.trim();
        memberPage = 1;
        loadMemberStats();
      }
    });

    $('memberPageSize')?.addEventListener('change', () => {
      memberPageSize = parseInt($('memberPageSize').value, 10) || 15;
      memberPage = 1;
      loadMemberStats();
    });

    $('btnRefreshMembers')?.addEventListener('click', loadMemberStats);

    $('membersPagePrev')?.addEventListener('click', () => {
      if (memberPage > 1) {
        memberPage -= 1;
        loadMemberStats();
      }
    });
    $('membersPageNext')?.addEventListener('click', () => {
      if (memberPage < memberTotalPages) {
        memberPage += 1;
        loadMemberStats();
      }
    });

    $('btnCloseMemberSessions')?.addEventListener('click', () => {
      $('memberSessionsCard').hidden = true;
    });

    $('memberSessionsBody')?.addEventListener('click', (e) => {
      const btn = e.target.closest('.hp-goto-detail');
      if (!btn) return;
      switchTab('detail');
      $('detailEventSelect').value = btn.dataset.event;
      loadDetail(btn.dataset.event);
    });
  }

  async function init() {
    bindEvents();
    const restored = await AdminPinSession.tryRestoreSession((pin) => MemberAPI.listMembers(pin));
    if (restored) {
      await showMain();
    }
  }

  init();
})();
