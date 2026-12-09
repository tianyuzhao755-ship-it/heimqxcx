(function () {
  const $ = (id) => document.getElementById(id);
  const STATUS_ACTS = ['contacted', 'matched', 'dismissed'];
  const STATUS_LABELS = {
    pending: '待处理',
    contacted: '已联系',
    matched: '已安排',
    dismissed: '已忽略',
  };

  let statusFilter = '';
  let searchQuery = '';
  let dateFrom = '';
  let dateTo = '';
  let rankFilter = '';
  let searchTimer = null;
  let currentPage = 1;
  let pageSize = 20;
  let totalCount = 0;
  let totalPages = 1;
  let pendingTotal = 0;
  let grandTotal = 0;
  let processedTotal = 0;
  let todayNew = 0;
  let busyId = null;
  let loadSeq = 0;
  let openMenuId = null;
  let entryPromptMode = '';

  function getInterestsSeenAt() {
    return window.AdminNav?.getInterestsSeenAt?.()
      || (() => { try { return localStorage.getItem('mq_dash_interests_seen_at') || ''; } catch { return ''; } })();
  }

  function markInterestsSeenLocal() {
    if (window.AdminNav?.markInterestsSeen) {
      AdminNav.markInterestsSeen();
    } else {
      try {
        localStorage.setItem('mq_dash_interests_seen_at', new Date().toISOString());
      } catch (_) {}
    }
  }

  function clearAssessmentEntryParams() {
    const u = new URL(location.href);
    if (!u.searchParams.has('from') && !u.searchParams.has('highlight')) return;
    u.searchParams.delete('from');
    history.replaceState(null, '', u.pathname + u.search);
  }

  function dismissEntryPrompt() {
    entryPromptMode = '';
    markInterestsSeenLocal();
    const insights = $('amiInsights');
    if (insights) {
      insights.hidden = true;
      insights.innerHTML = '';
    }
    clearAssessmentEntryParams();
  }

  function renderAssessmentEntryPrompt(highlightId) {
    const insights = $('amiInsights');
    if (!insights) return;
    entryPromptMode = 'assessment';
    insights.hidden = false;
    insights.innerHTML = `
      <div class="mq-dash-insight alert ami-entry-prompt" role="listitem">
        <span class="ico" aria-hidden="true">💫</span>
        会员刚登记了解意向 · 已定位到下方记录
        <button type="button" class="mq-prompt-dismiss ami-entry-dismiss">知道了</button>
      </div>`;
    insights.querySelector('.ami-entry-dismiss')?.addEventListener('click', dismissEntryPrompt);
    if (highlightId) highlightInterestFromUrl();
  }

  async function renderNewSinceVisitPrompt() {
    if (entryPromptMode === 'assessment') return;
    const since = getInterestsSeenAt();
    if (!since || !window.ManageAPI?.getNavBadges) return;
    try {
      const data = await ManageAPI.getNavBadges({ sinceInterests: since });
      const newCount = data.interestsNew ?? 0;
      if (newCount <= 0) return;
      const insights = $('amiInsights');
      if (!insights || !insights.hidden) return;
      entryPromptMode = 'new';
      insights.hidden = false;
      insights.innerHTML = `
        <button type="button" class="mq-dash-insight alert ami-entry-prompt" role="listitem">
          <span class="ico" aria-hidden="true">💫</span>
          新增 ${newCount} 条了解意向 · 点击查看
        </button>`;
      insights.querySelector('.ami-entry-prompt')?.addEventListener('click', () => {
        dismissEntryPrompt();
        filterToPending();
      });
    } catch (_) {}
  }

  function maybeRenderEntryPrompt() {
    const params = new URLSearchParams(location.search);
    const highlightId = params.get('highlight');
    if (params.get('from') === 'assessment' && highlightId) {
      renderAssessmentEntryPrompt(highlightId);
      return;
    }
    renderNewSinceVisitPrompt();
  }

  function esc(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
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

  function formatResultCount(total, page, pages, pageSize) {
    if (!total) return '共 0 条';
    const from = (page - 1) * pageSize + 1;
    const to = Math.min(page * pageSize, total);
    const range = pages > 1 ? ` · 显示 ${from}–${to} 条` : '';
    return pages > 1 ? `共 ${total} 条 · 第 ${page}/${pages} 页${range}` : `共 ${total} 条`;
  }

  function resetPageAndLoad() {
    currentPage = 1;
    loadList({ keepPage: true });
  }

  function memberInitial(name, memberId) {
    const src = String(name || memberId || '?').trim();
    return src ? src.charAt(0).toUpperCase() : '?';
  }

  function renderAvatar(name, memberId) {
    return `<span class="mq-match-row-avatar ami-table-avatar" aria-hidden="true">${esc(memberInitial(name, memberId))}</span>`;
  }

  function statusBadge(status, label) {
    const s = status || 'pending';
    return `<span class="ami-status ${esc(s)}">${esc(label || STATUS_LABELS[s] || s)}</span>`;
  }

  /** 仅当已关联会员档案时显示资料入口（与 heartpick-history 一致） */
  function hasMemberProfile(memberId) {
    return !!String(memberId || '').trim();
  }

  function normalizeMemberPhone(phone) {
    return String(phone || '').replace(/\s/g, '');
  }

  function hasMemberPhone(phone) {
    return /^1\d{10}$/.test(normalizeMemberPhone(phone));
  }

  function navigateToMemberManage(queryParams) {
    const params = queryParams instanceof URLSearchParams
      ? queryParams
      : new URLSearchParams(queryParams || '');
    const qs = params.toString();
    if (window.AdminEmbed?.isEmbed?.() && window.parent?.AdminShell?.navigate) {
      window.parent.AdminShell.navigate('member-manage', qs);
      return;
    }
    window.location.href = `admin-shell.html#member-manage${qs ? `?${qs}` : ''}`;
  }

  function navigateToMemberProfile(memberId, phone) {
    const normPhone = normalizeMemberPhone(phone);
    if (!hasMemberPhone(normPhone) && !hasMemberProfile(memberId)) return;
    const params = new URLSearchParams({ from: 'assessment-interests', tab: 'members' });
    if (hasMemberPhone(normPhone)) {
      params.set('phone', normPhone);
    } else {
      params.set('member', memberId);
    }
    navigateToMemberManage(params);
  }

  function profileLink(memberId, phone, label) {
    const normPhone = normalizeMemberPhone(phone);
    if (!hasMemberPhone(normPhone) && !hasMemberProfile(memberId)) return '—';
    const phoneAttr = hasMemberPhone(normPhone) ? ` data-member-phone="${esc(normPhone)}"` : '';
    const idAttr = hasMemberProfile(memberId) ? ` data-member-id="${esc(memberId)}"` : '';
    return `<button type="button" class="link-btn ami-profile-link"${idAttr}${phoneAttr}>${esc(label || '资料')}</button>`;
  }

  function openMemberProfile(memberId, phone) {
    navigateToMemberProfile(memberId, phone);
  }

  async function scheduleDate(dateA, dateB, interestId, currentStatus) {
    const a = String(dateA || '').trim();
    const b = String(dateB || '').trim();
    if (!a || !b) {
      alert('缺少会员信息，无法安排派对');
      return;
    }
    if (a === b) {
      alert('意向对象与想了解会员不能为同一人');
      return;
    }
    const id = parseInt(interestId, 10);
    const st = currentStatus || 'pending';
    if (id > 0 && (st === 'pending' || st === 'contacted')) {
      if (busyId != null) return;
      busyId = id;
      try {
        await ManageAPI.updateAssessmentMatchInterest(id, { status: 'matched' });
      } catch (e) {
        alert(e.message || '状态更新失败，仍将跳转安排派对');
      } finally {
        busyId = null;
      }
    }
    const params = new URLSearchParams({ tab: 'dates', dateA: a, dateB: b, from: 'interests' });
    if (id > 0) params.set('interestId', String(id));
    (window.AdminEmbed?.navigate || ((u) => { window.location.href = u; }))(`member-manage.html?${params}`);
  }

  function showMain() {
    $('pinGate').hidden = true;
    $('interestsMain').hidden = false;
    if (!getInterestsSeenAt()) {
      markInterestsSeenLocal();
    }
    loadList().then(() => maybeRenderEntryPrompt());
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
      showMain();
    } catch (e) {
      $('pinError').textContent = e.message;
    } finally {
      $('btnPinLogin').disabled = false;
    }
  }

  function filterToPending() {
    statusFilter = 'pending';
    document.querySelectorAll('#statusFilters .mq-chip-filter').forEach((c) => {
      c.classList.toggle('on', c.dataset.status === 'pending');
    });
    renderActiveChips();
    resetPageAndLoad();
  }

  function hasAnyFilter() {
    return !!(statusFilter || searchQuery.trim() || dateFrom || dateTo || rankFilter);
  }

  function syncAdvancedInputs() {
    if ($('amiDateFrom')) $('amiDateFrom').value = dateFrom;
    if ($('amiDateTo')) $('amiDateTo').value = dateTo;
    if ($('amiRankFilter')) $('amiRankFilter').value = rankFilter;
  }

  function readAdvancedInputs() {
    dateFrom = $('amiDateFrom')?.value || '';
    dateTo = $('amiDateTo')?.value || '';
    rankFilter = $('amiRankFilter')?.value || '';
  }

  function clearAllFilters() {
    statusFilter = '';
    searchQuery = '';
    dateFrom = '';
    dateTo = '';
    rankFilter = '';
    currentPage = 1;
    if ($('amiSearch')) $('amiSearch').value = '';
    syncAdvancedInputs();
    document.querySelectorAll('#statusFilters .mq-chip-filter').forEach((c, i) => {
      c.classList.toggle('on', i === 0);
    });
    renderActiveChips();
    loadList();
  }

  function renderActiveChips() {
    const el = $('amiActiveChips');
    if (!el) return;
    const chips = [];
    if (statusFilter) {
      chips.push({ key: 'status', label: `状态：${STATUS_LABELS[statusFilter] || statusFilter}` });
    }
    if (searchQuery.trim()) {
      chips.push({ key: 'q', label: `搜索：${searchQuery.trim()}` });
    }
    if (dateFrom || dateTo) {
      const range = dateFrom && dateTo
        ? `${dateFrom} ~ ${dateTo}`
        : (dateFrom ? `自 ${dateFrom}` : `至 ${dateTo}`);
      chips.push({ key: 'date', label: `日期：${range}` });
    }
    if (rankFilter) {
      chips.push({ key: 'rank', label: `排名：第 ${rankFilter} 名` });
    }
    if (!chips.length) {
      el.hidden = true;
      el.innerHTML = '';
      return;
    }
    el.hidden = false;
    el.innerHTML = `
      <span class="ami-active-label">已选</span>
      ${chips.map((c) => `<button type="button" class="ami-active-chip" data-clear="${esc(c.key)}">${esc(c.label)} <span aria-hidden="true">×</span></button>`).join('')}
      <button type="button" class="link-btn ami-clear-all" id="btnClearAllFilters">清除全部</button>`;
    el.querySelectorAll('.ami-active-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.clear;
        if (key === 'status') {
          statusFilter = '';
          document.querySelectorAll('#statusFilters .mq-chip-filter').forEach((c, i) => {
            c.classList.toggle('on', i === 0);
          });
        } else if (key === 'q') {
          searchQuery = '';
          if ($('amiSearch')) $('amiSearch').value = '';
        } else if (key === 'date') {
          dateFrom = '';
          dateTo = '';
          syncAdvancedInputs();
        } else if (key === 'rank') {
          rankFilter = '';
          syncAdvancedInputs();
        }
        renderActiveChips();
        resetPageAndLoad();
      });
    });
    $('btnClearAllFilters')?.addEventListener('click', clearAllFilters);
  }

  function setLoading(on) {
    const body = $('interestsBody');
    if (!body) return;
    if (on) {
      body.innerHTML = '<tr><td colspan="6" class="hint ami-empty-cell">加载中…</td></tr>';
    }
  }

  function renderEmpty() {
    const body = $('interestsBody');
    body.innerHTML = `<tr><td colspan="6" class="ami-empty-cell">
      <div class="ami-empty">
        <p>${hasAnyFilter() ? '暂无符合条件的「想了解」记录' : '还没有「想了解」记录'}</p>
        ${hasAnyFilter() ? '<button type="button" class="link-btn" id="btnClearAmiFilter">清除筛选</button>' : ''}
      </div>
    </td></tr>`;
    $('btnClearAmiFilter')?.addEventListener('click', clearAllFilters);
  }

  function closeAllMenus() {
    openMenuId = null;
    document.querySelectorAll('.ami-action-menu.open').forEach((menu) => {
      menu.classList.remove('open');
      menu.hidden = true;
    });
    document.querySelectorAll('.ami-action-toggle[aria-expanded="true"]').forEach((btn) => {
      btn.setAttribute('aria-expanded', 'false');
    });
  }

  function renderStatusMenuItems(st, disabled) {
    const acts = ['pending', ...STATUS_ACTS];
    return acts.map((act) => {
      const on = st === act ? ' ami-menu-item-on' : '';
      return `<button type="button" class="ami-menu-item${on}" data-act="${esc(act)}"${disabled} role="menuitem">${esc(STATUS_LABELS[act])}</button>`;
    }).join('');
  }

  function renderProcessControls(r) {
    const st = r.status || 'pending';
    const disabled = busyId === r.id ? ' disabled' : '';

    if (st === 'pending') {
      const quickBtns = STATUS_ACTS.map((act) =>
        `<button type="button" class="ami-status-quick" data-act="${esc(act)}"${disabled}>${esc(STATUS_LABELS[act])}</button>`
      ).join('');
      return `<div class="ami-process-group" data-id="${r.id}">${quickBtns}</div>`;
    }

    const statusItems = renderStatusMenuItems(st, disabled);
    return `<div class="ami-process" data-id="${r.id}">
      <div class="ami-action-wrap">
        <button type="button" class="ami-action-toggle is-${esc(st)}" aria-expanded="false" aria-haspopup="true"${disabled}>
          <span class="ami-action-toggle-label">${esc(STATUS_LABELS[st])}</span>
          <span class="ami-action-toggle-icon" aria-hidden="true">▾</span>
        </button>
        <div class="ami-action-menu" hidden role="menu">
          <span class="ami-menu-label">更改状态</span>
          ${statusItems}
        </div>
      </div>
    </div>`;
  }

  function renderScheduleDateBtn(r) {
    const dateA = r.targetMemberId;
    const dateB = r.memberId;
    if (!dateA || !dateB || dateA === dateB) return '';
    const st = r.status || 'pending';
    if (st === 'dismissed') return '';
    const disabled = busyId === r.id ? ' disabled' : '';
    const label = st === 'matched' ? '再次安排' : '安排派对';
    return `<button type="button" class="mq-row-btn ami-schedule-date" data-date-a="${esc(dateA)}" data-date-b="${esc(dateB)}" data-interest-id="${r.id}" data-status="${esc(st)}"${disabled}>${label}</button>`;
  }

  function renderActionsCell(r) {
    const disabled = busyId === r.id ? ' disabled' : '';
    const profileBtn = (hasMemberProfile(r.memberId) || hasMemberPhone(r.memberPhone))
      ? `<button type="button" class="mq-row-btn ami-view-profile" data-member-id="${esc(r.memberId || '')}" data-member-phone="${esc(normalizeMemberPhone(r.memberPhone))}"${disabled}>查看资料</button>`
      : '';
    return `<div class="ami-row-actions" data-id="${r.id}">
      ${profileBtn}
      ${renderScheduleDateBtn(r)}
      ${renderProcessControls(r)}
    </div>`;
  }

  function renderInterestTags(r) {
    const tags = [`<span class="ami-rank-badge">第 ${r.rank} 名</span>`];
    if (r.matchScore != null) tags.push(`<span class="ami-score">${r.matchScore}% 匹配</span>`);
    const ctx = r.context || {};
    if (ctx.rankLabel) tags.push(`<span class="ami-ctx-tag">${esc(ctx.rankLabel)}</span>`);
    if (r.eventId) {
      tags.push(`<span class="ami-ctx-tag">${esc(r.eventId)}${r.eventNumber ? ` #${r.eventNumber}` : ''}</span>`);
    }
    return `<div class="ami-tag-row">${tags.join('')}</div>`;
  }

  function renderMemberCell(r) {
    const nameLine = `${esc(r.memberName)}${r.memberGender ? ` <small class="ami-muted">${esc(r.memberGender)}</small>` : ''}`;
    const idLine = `<code class="ami-id">${esc(r.memberId || '—')}</code>`;
    return `<div class="ami-member-cell">
      ${renderAvatar(r.memberName, r.memberId)}
      <div>
        <strong>${nameLine}</strong>
        <div class="ami-sub">${idLine}</div>
      </div>
    </div>`;
  }

  function renderTargetCell(r) {
    const nameLine = `${esc(r.targetName)}${r.targetGender ? ` <small class="ami-muted">${esc(r.targetGender)}</small>` : ''}`;
    const idLine = `<code class="ami-id">${esc(r.targetMemberId || '—')}</code>`;
    return `<div class="ami-target-cell">
      <span class="ami-arrow" aria-hidden="true">→</span>
      <div>
        <strong>${nameLine}</strong>
        <div class="ami-sub">${idLine}</div>
        ${renderInterestTags(r)}
      </div>
    </div>`;
  }

  function renderContactCell(r) {
    const phone = r.memberPhone ? esc(r.memberPhone) : '—';
    const profile = profileLink(r.memberId, r.memberPhone, '档案');
    return `<div class="ami-contact-cell">
      <span class="ami-phone-hint">${phone}</span>
      ${hasMemberProfile(r.memberId) ? `<div class="ami-sub">${profile}</div>` : ''}
    </div>`;
  }

  function renderTimeCell(r) {
    const when = formatDateTime(r.clickedAt);
    const processed = r.processedAt
      ? `<div class="ami-processed">处理于 ${esc(formatDateTime(r.processedAt))}</div>`
      : '';
    return `<div>${esc(when)}</div>${processed}`;
  }

  function renderInterestRow(r) {
    return `<tr class="ami-data-row" data-id="${r.id}">
      <td>${renderMemberCell(r)}</td>
      <td>${renderTargetCell(r)}</td>
      <td class="ami-col-time">${renderTimeCell(r)}</td>
      <td>${renderContactCell(r)}</td>
      <td>${statusBadge(r.status, r.statusLabel)}</td>
      <td class="ami-col-actions">${renderActionsCell(r)}</td>
    </tr>`;
  }

  function renderTable(rows) {
    const body = $('interestsBody');
    if (!rows.length) {
      renderEmpty();
      return;
    }

    body.innerHTML = rows.map((r) => renderInterestRow(r)).join('');
    bindRowEvents(body, rows);
    highlightInterestFromUrl();
  }

  function highlightInterestFromUrl() {
    const id = new URLSearchParams(location.search).get('highlight');
    if (!id) return;
    const row = document.querySelector(`.ami-data-row[data-id="${CSS.escape(id)}"]`);
    if (!row) return;
    row.classList.add('ami-highlight');
    row.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function bindRowEvents(root, rows) {
    root.querySelectorAll('.ami-view-profile, .ami-profile-link').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (busyId != null) return;
        openMemberProfile(btn.dataset.memberId, btn.dataset.memberPhone);
      });
    });

    root.querySelectorAll('.ami-schedule-date').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (busyId != null) return;
        scheduleDate(btn.dataset.dateA, btn.dataset.dateB, btn.dataset.interestId, btn.dataset.status);
      });
    });

    root.querySelectorAll('.ami-process-group[data-id]').forEach((box) => {
      const id = parseInt(box.dataset.id, 10);
      box.querySelectorAll('.ami-status-quick').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const act = btn.dataset.act;
          if (act && (STATUS_ACTS.includes(act) || act === 'pending')) {
            setStatus(id, act);
          }
        });
      });
    });

    root.querySelectorAll('.ami-process').forEach((box) => {
      const id = parseInt(box.dataset.id, 10);
      const row = rows.find((x) => x.id === id);
      if (!row) return;

      const toggle = box.querySelector('.ami-action-toggle');
      const menu = box.querySelector('.ami-action-menu');

      toggle?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (busyId != null) return;
        const isOpen = openMenuId === id;
        closeAllMenus();
        if (!isOpen) {
          openMenuId = id;
          menu.hidden = false;
          menu.classList.add('open');
          toggle.setAttribute('aria-expanded', 'true');
        }
      });

      box.querySelectorAll('.ami-menu-item').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const act = btn.dataset.act;
          if (act && (STATUS_ACTS.includes(act) || act === 'pending')) {
            closeAllMenus();
            setStatus(id, act);
          }
        });
      });
    });
  }

  async function setStatus(id, status) {
    if (busyId != null) return;
    busyId = id;
    renderBusyState(id);
    try {
      await ManageAPI.updateAssessmentMatchInterest(id, { status });
    } catch (e) {
      alert(e.message || '更新失败');
    } finally {
      busyId = null;
      await loadList({ keepPage: true });
    }
  }

  function renderBusyState(id) {
    closeAllMenus();
    document.querySelectorAll(`[data-id="${id}"] .ami-action-toggle, [data-id="${id}"] .ami-menu-item, [data-id="${id}"] .ami-status-quick, [data-id="${id}"] .ami-schedule-date, [data-id="${id}"] .ami-view-profile`).forEach((el) => {
      el.disabled = true;
    });
  }

  function updateStats() {
    const pendingEl = $('kpiPending');
    const processedEl = $('kpiProcessed');
    const totalEl = $('kpiTotal');
    const todayEl = $('kpiToday');
    const heroSub = $('amiHeroSub');
    const insights = $('amiInsights');
    const pendingCard = $('kpiPendingCard');
    const badgePending = $('badgeKpiPending');

    if (pendingEl) pendingEl.textContent = String(pendingTotal);
    if (processedEl) processedEl.textContent = String(processedTotal);
    if (totalEl) totalEl.textContent = String(grandTotal);
    if (todayEl) todayEl.textContent = String(todayNew);

    if ($('kpiPendingSub')) {
      $('kpiPendingSub').textContent = pendingTotal
        ? `${pendingTotal} 条需跟进`
        : '暂无待处理';
    }
    if ($('kpiProcessedSub')) {
      $('kpiProcessedSub').textContent = processedTotal
        ? '已联系 / 安排 / 忽略'
        : '暂无已处理';
    }
    if ($('kpiTotalSub')) {
      $('kpiTotalSub').textContent = hasAnyFilter()
        ? `筛选命中 ${totalCount} 条`
        : '全部记录';
    }
    if ($('kpiTodaySub')) {
      $('kpiTodaySub').textContent = todayNew ? '今日提交' : '今日暂无';
    }
    if (heroSub) {
      heroSub.textContent = pendingTotal
        ? `${pendingTotal} 条待跟进 · 累计 ${grandTotal} 条测评意向`
        : (grandTotal
          ? `累计 ${grandTotal} 条测评意向 · 今日新增 ${todayNew} 条`
          : '会员测评后模糊匹配意向 · 暂无记录');
    }

    pendingCard?.classList.toggle('has-new', pendingTotal > 0);
    badgePending?.classList.toggle('hidden', pendingTotal <= 0);
    if (pendingCard) {
      pendingCard.style.cursor = pendingTotal > 0 ? 'pointer' : '';
      pendingCard.setAttribute('role', pendingTotal > 0 ? 'button' : 'presentation');
      pendingCard.setAttribute('tabindex', pendingTotal > 0 ? '0' : '-1');
      pendingCard.setAttribute('aria-label', pendingTotal > 0 ? `${pendingTotal} 条待处理，点击查看` : '');
    }

    if (insights) {
      if (entryPromptMode === 'assessment') {
        /* keep post-assessment entry banner */
      } else if (pendingTotal > 0) {
        insights.hidden = false;
        insights.innerHTML = `
          <button type="button" class="mq-dash-insight alert" data-status="pending" role="listitem">
            <span class="ico" aria-hidden="true">💫</span>
            ${pendingTotal} 条待处理 · 点击查看
          </button>`;
        insights.querySelector('[data-status="pending"]')?.addEventListener('click', filterToPending);
      } else if (todayNew > 0) {
        insights.hidden = false;
        insights.innerHTML = `
          <div class="mq-dash-insight" role="listitem">
            <span class="ico" aria-hidden="true">🆕</span>
            今日新增 ${todayNew} 条了解意向
          </div>`;
      } else if (entryPromptMode !== 'new') {
        insights.hidden = true;
        insights.innerHTML = '';
      }
    }

    $('amiResultCount').textContent = formatResultCount(totalCount, currentPage, totalPages, pageSize);
  }

  function renderPagination() {
    const el = $('amiPagination');
    if (!el) return;
    const pageInfo = $('amiPageInfo');
    const prev = $('amiPagePrev');
    const next = $('amiPageNext');
    const hasPages = totalCount > 0 && totalPages > 1;

    el.hidden = !hasPages;
    if (pageInfo) {
      if (!totalCount) {
        pageInfo.textContent = '第 1 / 1 页';
      } else {
        const from = (currentPage - 1) * pageSize + 1;
        const to = Math.min(currentPage * pageSize, totalCount);
        pageInfo.textContent = `第 ${currentPage} / ${totalPages} 页 · ${from}–${to} 条`;
      }
    }
    if (prev) prev.disabled = currentPage <= 1;
    if (next) next.disabled = currentPage >= totalPages;
  }

  async function loadList(opts = {}) {
    const body = $('interestsBody');
    if (!body || $('interestsMain')?.hidden) return;
    if (!opts.keepPage) currentPage = 1;
    const seq = ++loadSeq;
    closeAllMenus();
    setLoading(true);
    if ($('amiPagination')) $('amiPagination').hidden = true;
    renderActiveChips();
    try {
      const data = await ManageAPI.listAssessmentMatchInterests({
        page: currentPage,
        pageSize,
        status: statusFilter || undefined,
        q: searchQuery.trim() || undefined,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        rank: rankFilter || undefined,
      });
      if (seq !== loadSeq) return;

      const rows = data.interests || [];
      totalCount = data.total ?? rows.length;
      totalPages = data.totalPages ?? 1;
      pendingTotal = data.pendingTotal ?? 0;
      grandTotal = data.grandTotal ?? totalCount;
      processedTotal = data.processedTotal ?? 0;
      todayNew = data.todayNew ?? 0;
      currentPage = data.page ?? currentPage;
      if (currentPage > totalPages) {
        currentPage = totalPages;
        return loadList({ keepPage: true });
      }

      updateStats();
      renderTable(rows);
      renderPagination();
    } catch (e) {
      if (seq !== loadSeq) return;
      body.innerHTML = `<tr><td colspan="6" class="ami-empty-cell"><div class="ami-empty"><p class="error">${esc(e.message)}</p><button type="button" class="btn-secondary mq-btn-sm" id="btnRetryLoad">重试</button></div></td></tr>`;
      $('btnRetryLoad')?.addEventListener('click', () => loadList({ keepPage: true }));
    }
  }

  document.querySelectorAll('#statusFilters .mq-chip-filter').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('#statusFilters .mq-chip-filter').forEach((c) => {
        c.classList.toggle('on', c === chip);
      });
      statusFilter = chip.dataset.status || '';
      if (!$('interestsMain').hidden) resetPageAndLoad();
    });
  });

  $('btnPinLogin').addEventListener('click', login);
  $('pinInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') login(); });
  $('btnRefresh')?.addEventListener('click', () => loadList({ keepPage: true }));
  $('kpiPendingCard')?.addEventListener('click', () => {
    if (pendingTotal > 0) filterToPending();
  });
  $('kpiPendingCard')?.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && pendingTotal > 0) {
      e.preventDefault();
      filterToPending();
    }
  });
  $('amiPageSize')?.addEventListener('change', () => {
    pageSize = parseInt($('amiPageSize').value, 10) || 20;
    resetPageAndLoad();
  });
  $('amiSearch')?.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      searchQuery = $('amiSearch')?.value || '';
      resetPageAndLoad();
    }, 300);
  });

  $('btnToggleAdvanced')?.addEventListener('click', () => {
    const panel = $('amiAdvancedPanel');
    const actions = $('amiAdvancedActions');
    const btn = $('btnToggleAdvanced');
    const open = panel?.hidden;
    if (panel) panel.hidden = !open;
    if (actions) actions.hidden = !open;
    btn?.setAttribute('aria-expanded', open ? 'true' : 'false');
  });

  $('btnApplyAdvanced')?.addEventListener('click', () => {
    readAdvancedInputs();
    resetPageAndLoad();
  });

  $('btnClearAdvanced')?.addEventListener('click', () => {
    dateFrom = '';
    dateTo = '';
    rankFilter = '';
    syncAdvancedInputs();
    resetPageAndLoad();
  });

  $('amiPagePrev')?.addEventListener('click', () => {
    if (currentPage > 1) {
      currentPage--;
      loadList({ keepPage: true });
    }
  });
  $('amiPageNext')?.addEventListener('click', () => {
    if (currentPage < totalPages) {
      currentPage++;
      loadList({ keepPage: true });
    }
  });

  document.addEventListener('click', (e) => {
    if (!e.target.closest('.ami-action-wrap')) closeAllMenus();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeAllMenus();
  });

  AdminPinSession.tryRestoreSession((pin) => MemberAPI.listMembers(pin)).then((ok) => {
    if (ok) showMain();
  });
})();
