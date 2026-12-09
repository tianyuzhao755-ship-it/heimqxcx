(function () {
  let adminPin = AdminPinSession.getPin();
  let scanner = null;
  let scanning = false;
  let scanCooldown = false;
  let fileScanner = null;
  const ADMIN_LIST_PAGE_SIZE = 5;

  let memberPage = 1;
  let memberTotalPages = 1;
  let memberTotal = 0;
  let pageMembers = [];
  let memberSearchTimer = null;
  let memberLoadSeq = 0;
  let verifiedPage = 1;
  let verifiedTotalPages = 1;
  let verifiedTotal = 0;
  let verifiedSearchTimer = null;
  let verifiedLoadSeq = 0;
  let todayVerifiedIds = new Set();
  let lastVerifiedBy = 'scan';
  const scanEnv = { wechat: false, ios: false };

  const els = {
    pinGate: document.getElementById('pinGate'),
    adminMain: document.getElementById('adminMain'),
    pinInput: document.getElementById('pinInput'),
    pinError: document.getElementById('pinError'),
    memberList: document.getElementById('memberList'),
    verifyResult: document.getElementById('verifyResult'),
    searchInput: document.getElementById('searchInput'),
    filterStatus: document.getElementById('filterStatus'),
    filterGender: document.getElementById('filterGender'),
    filterSort: document.getElementById('filterSort'),
    resultCount: document.getElementById('resultCount'),
    memberPagination: document.getElementById('memberPagination'),
    memberPageInfo: document.getElementById('memberPageInfo'),
    statTotal: document.getElementById('statTotal'),
    statMemberSub: document.getElementById('statMemberSub'),
    statVerifiedToday: document.getElementById('statVerifiedToday'),
    statVerifiedTodaySub: document.getElementById('statVerifiedTodaySub'),
    statValidToday: document.getElementById('statValidToday'),
    statExpiredToday: document.getElementById('statExpiredToday'),
    statExpiredCard: document.getElementById('statExpiredCard'),
    verifiedList: document.getElementById('verifiedList'),
    verifiedSearchInput: document.getElementById('verifiedSearchInput'),
    verifiedResultCount: document.getElementById('verifiedResultCount'),
    verifiedPagination: document.getElementById('verifiedPagination'),
    verifiedPageInfo: document.getElementById('verifiedPageInfo'),
    camPanel: document.getElementById('camPanel'),
    manualPanel: document.getElementById('manualPanel'),
    btnCamScan: document.getElementById('btnCamScan'),
    btnManualScan: document.getElementById('btnManualScan'),
    btnStartCam: document.getElementById('btnStartCam'),
    btnStopCam: document.getElementById('btnStopCam'),
    btnPhotoScan: document.getElementById('btnPhotoScan'),
    qrFileInput: document.getElementById('qrFileInput'),
    scanStatus: document.getElementById('scanStatus'),
    scanControls: document.getElementById('scanControls'),
    scanIdle: document.getElementById('scanIdle'),
  };

  function escapeHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function memberInitial(name, memberId) {
    const src = String(name || memberId || '?').trim();
    return src ? src.charAt(0).toUpperCase() : '?';
  }

  function observeLazyImages(root) {
    if (window.PhotoLazy?.observe) window.PhotoLazy.observe(root);
  }

  function renderAvatar(member, extraClass) {
    const p = member?.profile || {};
    const name = p.name || member?.name;
    const cls = `mq-match-row-avatar${extraClass ? ` ${extraClass}` : ''}`;
    const thumb = member?.avatar?.thumbUrl;
    if (thumb) {
      const imgAttrs = window.PhotoLazy?.avatarImgAttrs
        ? window.PhotoLazy.avatarImgAttrs(thumb)
        : `src="${escapeHtml(thumb)}" alt="" loading="lazy" decoding="async" width="52" height="52"`;
      return `<span class="${cls} mq-list-avatar-photo" aria-hidden="true"><img ${imgAttrs}></span>`;
    }
    return `<span class="${cls}" aria-hidden="true">${escapeHtml(memberInitial(name, member?.memberId))}</span>`;
  }

  function verifiedByLabel(by) {
    const map = {
      scan: '扫码',
      qr: '二维码',
      phone: '手机号',
      phone_suffix: '后四位',
    };
    return map[by] || by || '验码';
  }

  const LOOKUP_EMPTY_HINT = '输入姓名、手机号或会员号搜索，也可配合状态/性别筛选';

  function showAdmin() {
    els.pinGate.hidden = true;
    els.adminMain.hidden = false;
    loadMemberStats();
    showLookupEmpty();
    loadVerificationStats();
    loadVerifiedList();
    resetScanUi();
    applyScanEnvironmentUi();
  }

  async function login() {
    const pin = els.pinInput.value.trim();
    if (!pin) {
      els.pinError.textContent = '请输入 PIN';
      return;
    }
    try {
      await MemberAPI.listMembers(pin);
      adminPin = pin;
      AdminPinSession.savePin(pin);
      els.pinError.textContent = '';
      showAdmin();
    } catch (e) {
      els.pinError.textContent = e.message || 'PIN 不正确';
    }
  }

  async function loadMemberStats() {
    try {
      const s = await ManageAPI.getMemberSummary();
      if (els.statTotal) els.statTotal.textContent = s.total ?? 0;
      if (els.statMemberSub) els.statMemberSub.textContent = `有效 ${s.active ?? 0} · 过期 ${s.expired ?? 0}`;
    } catch (_) {}
  }

  function hasLookupQuery() {
    const q = els.searchInput.value.trim();
    const status = els.filterStatus.value;
    const gender = els.filterGender.value;
    return !!(q || status || gender);
  }

  function formatAdminResultCount(total, page, totalPages) {
    if (!total) return '共 0 条';
    return totalPages > 1
      ? `共 ${total} 条 · 第 ${page}/${totalPages} 页`
      : `共 ${total} 条`;
  }

  function updateAdminPagination({ bar, pageInfo, page, totalPages, total, prevId, nextId }) {
    if (!bar) return;
    bar.hidden = totalPages <= 1 || !total;
    if (pageInfo) pageInfo.textContent = `第 ${page} / ${totalPages} 页`;
    const prev = document.getElementById(prevId);
    const next = document.getElementById(nextId);
    if (prev) prev.disabled = page <= 1;
    if (next) next.disabled = page >= totalPages;
  }

  function buildMemberFilters() {
    const filters = {
      page: memberPage,
      pageSize: ADMIN_LIST_PAGE_SIZE,
      sort: els.filterSort.value || 'newest',
    };
    const q = els.searchInput.value.trim();
    if (q) filters.q = q;
    if (els.filterStatus.value) filters.status = els.filterStatus.value;
    if (els.filterGender.value) filters.gender = els.filterGender.value;
    return filters;
  }

  function showLookupEmpty(message) {
    pageMembers = [];
    memberTotal = 0;
    memberTotalPages = 1;
    els.resultCount.textContent = '共 0 条';
    if (els.memberPagination) els.memberPagination.hidden = true;
    els.memberList.innerHTML = `<p class="hint">${escapeHtml(message || LOOKUP_EMPTY_HINT)}</p>`;
  }

  function updateMemberPagination() {
    updateAdminPagination({
      bar: els.memberPagination,
      pageInfo: els.memberPageInfo,
      page: memberPage,
      totalPages: memberTotalPages,
      total: memberTotal,
      prevId: 'btnMemberPrev',
      nextId: 'btnMemberNext',
    });
  }

  async function loadVerificationStats() {
    try {
      const s = await MemberAPI.getVerificationStats(adminPin);
      if (els.statVerifiedToday) els.statVerifiedToday.textContent = s.today ?? 0;
      if (els.statVerifiedTodaySub) els.statVerifiedTodaySub.textContent = '仅显示今日';
      if (els.statValidToday) els.statValidToday.textContent = s.todayValid ?? 0;
      if (els.statExpiredToday) els.statExpiredToday.textContent = s.todayExpired ?? 0;
      if (els.statExpiredCard) {
        els.statExpiredCard.classList.toggle('has-alert', (s.todayExpired ?? 0) > 0);
      }
    } catch (_) {}
  }

  function renderPartnerPrefSummary(pp) {
    const prefs = pp && typeof pp === 'object' ? pp : {};
    const bits = [];
    if ((prefs.personalityPrefs || []).length) bits.push(`性格：${prefs.personalityPrefs.join('、')}`);
    if ((prefs.niceToHave || []).length) bits.push(`加分：${prefs.niceToHave.join('、')}`);
    if (prefs.housingPref) bits.push(`住房：${prefs.housingPref}`);
    if (prefs.carPref) bits.push(`车辆：${prefs.carPref}`);
    if (prefs.educationMin) bits.push(`学历≥${prefs.educationMin}`);
    if (prefs.incomeMin) bits.push(`收入≥${prefs.incomeMin}`);
    if (!bits.length) return '';
    return `<br><span class="hint">${escapeHtml(bits.join(' · '))}</span>`;
  }

  function renderDetail(m) {
    const p = m.profile || {};
    const v = m.values || {};
    const match = m.match || {};
    return `
      <div class="mq-detail-panel">
        <section><h4>联系</h4>
          手机 ${escapeHtml(p.phone)} · 微信 ${escapeHtml(p.wechat || '—')}</section>
        <section><h4>硬件</h4>
          ${escapeHtml(p.gender)} · ${escapeHtml([p.birthYear, p.birthMonth].filter(Boolean).join('-') || '—')} · ${escapeHtml(p.height || '—')}cm
          · ${escapeHtml(p.education || '—')} · ${escapeHtml(p.occupation || '—')}
          · ${escapeHtml(p.income || '—')}
          <br><span class="hint">${escapeHtml([p.city, p.hometown, p.address].filter(Boolean).join(' · ') || '城市/地址未填')}</span></section>
        <section><h4>三观</h4>
          标签：${escapeHtml((v.personalityTags || []).join('、') || '—')}
          <br><span class="hint">${escapeHtml([
            v.loveLanguage ? `情感表达：${v.loveLanguage}` : '',
            v.conflictStyle ? `冲突处理：${v.conflictStyle}` : '',
            v.familyBoundary ? `家庭边界：${v.familyBoundary}` : '',
            v.moneyStyle ? `金钱安排：${v.moneyStyle}` : '',
          ].filter(Boolean).join(' · ') || '长期相处偏好未填')}</span></section>
        <section><h4>生活</h4>
          ${escapeHtml(v.hobbies || v.personalityDesc || '—')}</section>
        <section><h4>期待</h4>
          ${escapeHtml(match.seekingType || '—')}
          ${renderPartnerPrefSummary(match.partnerPrefs)}</section>
        <section><h4>会员</h4>
          登记 ${MemberAPI.formatDate(m.registeredAt)} · 到期 ${MemberAPI.formatDate(m.expiresAt)}
          ${m.expired ? ' · <strong style="color:#dc2626">已过期</strong>' : ` · 剩余 ${m.daysLeft} 天`}
          · 验码 ${m.meta?.verifyCount ?? 0} 次${m.meta?.lastVerifiedAt ? ` · 最近 ${MemberAPI.formatDate(m.meta.lastVerifiedAt)}` : ''}
        </section>
        <section class="mq-expiry-edit">
          <h4>修改到期时间</h4>
          <input type="date" class="expiry-date-input" data-id="${escapeHtml(m.memberId)}" value="${MemberAPI.formatDate(m.expiresAt)}" />
          <div class="mq-expiry-presets">
            <button type="button" class="btn-secondary expiry-preset-btn" data-id="${escapeHtml(m.memberId)}" data-days="30">今天+30天</button>
            <button type="button" class="btn-secondary expiry-preset-btn" data-id="${escapeHtml(m.memberId)}" data-days="90">今天+90天</button>
            <button type="button" class="btn-secondary expiry-preset-btn" data-id="${escapeHtml(m.memberId)}" data-days="365">今天+365天</button>
          </div>
          <button type="button" class="btn-primary save-expiry-btn" data-id="${escapeHtml(m.memberId)}" style="width:100%;min-height:40px;margin-top:8px">保存到期时间</button>
        </section>
        <div class="mq-item-actions">
          <button type="button" class="act-extend extend-btn" data-id="${escapeHtml(m.memberId)}">续期 30 天</button>
          <button type="button" class="act-delete delete-btn" data-id="${escapeHtml(m.memberId)}" data-name="${escapeHtml(p.name)}">删除记录</button>
        </div>
      </div>`;
  }

  function renderList(list) {
    if (!list.length) {
      els.memberList.innerHTML = '<p class="hint">未找到匹配的会员</p>';
      if (els.memberPagination) els.memberPagination.hidden = true;
      return;
    }
    els.memberList.innerHTML = list.map(m => {
      const p = m.profile || {};
      const statusClass = m.expired ? 'expired' : 'active';
      const statusText = m.expired ? '已过期' : '有效';
      return `
        <div class="mq-member-list-item" data-id="${escapeHtml(m.memberId)}">
          <div class="head">
            <div class="mq-list-head-with-photo">
              ${renderAvatar(m)}
              <div>
                <div class="name">${escapeHtml(p.name)} <small style="font-weight:600;color:var(--gray)">${escapeHtml(p.gender)}</small></div>
                <div class="meta">${escapeHtml(m.memberId)} · ${escapeHtml(p.phone)} · ${escapeHtml(p.city || '—')}</div>
              </div>
            </div>
            <span class="mq-status-pill ${statusClass}">${statusText}</span>
          </div>
          ${renderDetail(m)}
        </div>`;
    }).join('');

    observeLazyImages(els.memberList);

    els.memberList.querySelectorAll('.mq-member-list-item').forEach(item => {
      item.addEventListener('click', (e) => {
        if (e.target.closest('.extend-btn') || e.target.closest('.delete-btn')) return;
        item.classList.toggle('open');
      });
    });

    els.memberList.querySelectorAll('.extend-btn').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const id = btn.dataset.id;
        btn.disabled = true;
        btn.textContent = '续期中…';
        try {
          await MemberAPI.extendMember(id, 30, adminPin);
          await loadMembers({ keepPage: true });
          await loadMemberStats();
        } catch (err) {
          alert(err.message);
          btn.disabled = false;
          btn.textContent = '续期 30 天';
        }
      });
    });

    els.memberList.querySelectorAll('.delete-btn').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const id = btn.dataset.id;
        const name = btn.dataset.name || id;
        if (!confirm(`确定删除「${name}」的登记记录？\n此操作不可恢复。`)) return;
        btn.disabled = true;
        btn.textContent = '删除中…';
        try {
          await MemberAPI.deleteMember(id, adminPin);
          await loadMembers({ keepPage: true });
          await loadMemberStats();
        } catch (err) {
          alert(err.message);
          btn.disabled = false;
          btn.textContent = '删除记录';
        }
      });
    });

    els.memberList.querySelectorAll('.expiry-preset-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = btn.dataset.id;
        const days = parseInt(btn.dataset.days, 10) || 30;
        const input = els.memberList.querySelector(`.expiry-date-input[data-id="${CSS.escape(id)}"]`);
        if (!input) return;
        const d = new Date();
        d.setDate(d.getDate() + days);
        input.value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      });
    });

    els.memberList.querySelectorAll('.save-expiry-btn').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const id = btn.dataset.id;
        const input = els.memberList.querySelector(`.expiry-date-input[data-id="${CSS.escape(id)}"]`);
        if (!input?.value) return alert('请选择到期日期');
        btn.disabled = true;
        btn.textContent = '保存中…';
        try {
          await MemberAPI.setMemberExpiry(id, input.value, adminPin);
          await loadMembers({ keepPage: true });
        } catch (err) {
          alert(err.message);
          btn.disabled = false;
          btn.textContent = '保存到期时间';
        }
      });
    });
  }

  function updateVerifiedPagination() {
    updateAdminPagination({
      bar: els.verifiedPagination,
      pageInfo: els.verifiedPageInfo,
      page: verifiedPage,
      totalPages: verifiedTotalPages,
      total: verifiedTotal,
      prevId: 'btnVerifiedPrev',
      nextId: 'btnVerifiedNext',
    });
  }

  function renderVerifiedList(items) {
    if (!items.length) {
      const q = els.verifiedSearchInput?.value?.trim() || '';
      const hint = q
        ? '未找到匹配的验码记录'
        : '今日暂无验码记录，扫码或手机号验证后将自动记录';
      els.verifiedList.innerHTML = `<p class="hint">${escapeHtml(hint)}</p>`;
      return;
    }

    els.verifiedList.innerHTML = items.map(v => {
      const statusClass = v.valid ? 'active' : (v.expired ? 'expired' : 'expired');
      const statusText = v.valid ? '有效' : (v.expired ? '已过期' : '无效');
      return `
        <div class="mq-admin-verify-item" data-id="${escapeHtml(v.verificationId)}" data-member-id="${escapeHtml(v.memberId)}">
          ${renderAvatar(v)}
          <div class="mq-admin-verify-main">
            <strong>${escapeHtml(v.name)} <small style="font-weight:600;color:var(--gray)">${escapeHtml(v.gender)}</small></strong>
            <div class="mq-admin-verify-meta">${escapeHtml(v.memberId)} · ${escapeHtml(v.phone)} · ${escapeHtml(v.city || '—')}</div>
            <div class="mq-admin-verify-meta">${escapeHtml(verifiedByLabel(v.verifiedBy))} · ${escapeHtml(v.message || statusText)} · 累计验码 ${v.verifyCount ?? 0} 次</div>
          </div>
          <div class="mq-admin-verify-side">
            <span class="mq-status-pill ${statusClass}">${statusText}</span>
            <span class="mq-admin-verify-time">${escapeHtml(MemberAPI.formatDate(v.verifiedAt))}</span>
            <button type="button" class="mq-row-btn mq-row-btn-danger verified-delete-btn" data-id="${escapeHtml(v.verificationId)}" data-name="${escapeHtml(v.name)}">删除</button>
          </div>
        </div>`;
    }).join('');

    observeLazyImages(els.verifiedList);

    els.verifiedList.querySelectorAll('.verified-delete-btn').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const id = btn.dataset.id;
        const name = btn.dataset.name || id;
        if (!confirm(`确定删除「${name}」的验证记录？\n会员资料不会被删除。`)) return;
        btn.disabled = true;
        btn.textContent = '删除中…';
        try {
          await MemberAPI.deleteVerification(adminPin, id);
          const item = btn.closest('.mq-admin-verify-item');
          const memberId = item?.dataset?.memberId;
          if (memberId) todayVerifiedIds.delete(memberId);
          await loadVerificationStats();
          await loadVerifiedList({ keepPage: true });
        } catch (err) {
          alert(err.message);
          btn.disabled = false;
          btn.textContent = '删除';
        }
      });
    });
  }

  async function isMemberVerifiedToday(memberId) {
    if (todayVerifiedIds.has(memberId)) return true;
    try {
      const data = await MemberAPI.listVerifications(adminPin, {
        memberId,
        page: 1,
        pageSize: 1,
      });
      if ((data.total || 0) > 0) {
        todayVerifiedIds.add(memberId);
        return true;
      }
    } catch (_) {}
    return false;
  }

  function showVerifyRecordNotice(message, kind = 'warn') {
    if (!els.verifyResult) return;
    const existing = els.verifyResult.querySelector('.mq-verify-record-notice');
    if (existing) existing.remove();
    const notice = document.createElement('div');
    notice.className = `mq-verify-record-notice mq-verify-result ${kind === 'warn' ? 'warn' : 'bad'}`;
    notice.style.marginTop = '10px';
    notice.textContent = message;
    els.verifyResult.appendChild(notice);
  }

  async function loadVerifiedList(opts = {}) {
    if (!opts.keepPage) verifiedPage = 1;
    const seq = ++verifiedLoadSeq;
    els.verifiedList.innerHTML = '<p class="hint">加载中…</p>';
    if (els.verifiedPagination) els.verifiedPagination.hidden = true;
    try {
      const q = els.verifiedSearchInput?.value?.trim() || '';
      const data = await MemberAPI.listVerifications(adminPin, {
        page: verifiedPage,
        pageSize: ADMIN_LIST_PAGE_SIZE,
        q,
      });
      if (seq !== verifiedLoadSeq) return;
      const items = data.verifications || [];
      verifiedTotal = data.total ?? 0;
      verifiedTotalPages = data.totalPages || 1;
      verifiedPage = data.page || verifiedPage;
      if (verifiedPage > verifiedTotalPages && verifiedTotalPages > 0) {
        verifiedPage = verifiedTotalPages;
        return loadVerifiedList({ keepPage: true });
      }
      items.forEach((v) => {
        if (v.memberId) todayVerifiedIds.add(v.memberId);
      });
      if (els.verifiedResultCount) {
        els.verifiedResultCount.textContent = formatAdminResultCount(
          verifiedTotal,
          verifiedPage,
          verifiedTotalPages
        );
      }
      renderVerifiedList(items);
      updateVerifiedPagination();
    } catch (e) {
      if (seq !== verifiedLoadSeq) return;
      els.verifiedList.innerHTML = `<p class="error">${escapeHtml(e.message)}</p>`;
      if (els.verifiedPagination) els.verifiedPagination.hidden = true;
    }
  }

  async function recordVerificationResult(result, verifiedBy) {
    const m = result?.member;
    if (!m?.memberId) return;

    if (await isMemberVerifiedToday(m.memberId)) {
      showVerifyRecordNotice('该会员今日已验证，请勿重复验码');
      return;
    }

    try {
      await MemberAPI.recordVerification(adminPin, {
        memberId: m.memberId,
        valid: !!result.valid,
        expired: !!result.expired,
        reason: result.reason || '',
        message: result.message || '',
        verifiedBy: verifiedBy || lastVerifiedBy || 'scan',
      });
      todayVerifiedIds.add(m.memberId);
      await loadVerificationStats();
      await loadVerifiedList();
    } catch (e) {
      showVerifyRecordNotice(e.message || '记录验证失败', 'bad');
    }
  }

  function applyFilters() {
    clearTimeout(memberSearchTimer);
    memberSearchTimer = setTimeout(() => loadMembers(), 300);
  }

  function clearFilters() {
    els.searchInput.value = '';
    els.filterStatus.value = '';
    els.filterGender.value = '';
    els.filterSort.value = 'newest';
    memberPage = 1;
    showLookupEmpty();
  }

  async function loadMembers(opts = {}) {
    if (!hasLookupQuery()) {
      if (!opts.keepPage) memberPage = 1;
      showLookupEmpty();
      return;
    }
    if (!opts.keepPage) memberPage = 1;
    const seq = ++memberLoadSeq;
    els.memberList.innerHTML = '<p class="hint">加载中…</p>';
    if (els.memberPagination) els.memberPagination.hidden = true;
    try {
      const data = await MemberAPI.listMembers(adminPin, buildMemberFilters());
      if (seq !== memberLoadSeq) return;
      pageMembers = data.members || [];
      memberTotal = data.total ?? 0;
      memberTotalPages = data.totalPages || 1;
      memberPage = data.page || memberPage;
      if (memberPage > memberTotalPages && memberTotalPages > 0) {
        memberPage = memberTotalPages;
        return loadMembers({ keepPage: true });
      }
      els.resultCount.textContent = formatAdminResultCount(
        memberTotal,
        memberPage,
        memberTotalPages
      );
      renderList(pageMembers);
      updateMemberPagination();
    } catch (e) {
      if (seq !== memberLoadSeq) return;
      els.memberList.innerHTML = `<p class="error">${escapeHtml(e.message)}</p>`;
      if (els.memberPagination) els.memberPagination.hidden = true;
    }
  }

  function renderVerifyResult(result) {
    const m = result.member;
    const p = m?.profile || {};
    let cls = 'bad';
    let icon = '❌';
    if (result.valid) { cls = 'ok'; icon = '✅'; }
    else if (result.reason === 'expired') { cls = 'warn'; icon = '⏰'; }

    els.verifyResult.innerHTML = `
      <div class="mq-verify-result ${cls}" data-member-id="${escapeHtml(m?.memberId || '')}">
        <div style="font-size:1.2rem;font-weight:800;margin-bottom:8px">${icon} ${escapeHtml(result.message)}</div>
        ${m ? `
          <strong>${escapeHtml(p.name)}</strong>（${escapeHtml(p.gender)}）<br>
          手机：${escapeHtml(p.phone || '—')} · 会员 ID：${escapeHtml(m.memberId)}<br>
          等级：${escapeHtml(m.tier)} · 到期：${MemberAPI.formatDate(m.expiresAt)}
          ${m.expired ? '' : ` · 剩余 <strong>${m.daysLeft}</strong> 天`}
          · 累计验码 <strong>${m.meta?.verifyCount ?? 0}</strong> 次
          <div class="mq-verify-photos" id="verifyPhotos"></div>
        ` : ''}
      </div>`;

    if (m?.memberId) loadVerifyPhotos(m.memberId);
  }

  function normalizePhoneInput(raw) {
    return String(raw || '').replace(/\s/g, '').replace(/\D/g, '');
  }

  function clearPhonePicker() {
    const el = document.getElementById('phonePickList');
    if (!el) return;
    el.hidden = true;
    el.classList.add('hidden');
    el.innerHTML = '';
  }

  function showPhonePicker(items, suffix) {
    const el = document.getElementById('phonePickList');
    if (!el) return;
    el.innerHTML = `
      <div class="mq-phone-pick-head">后四位「${escapeHtml(suffix)}」匹配 ${items.length} 人，请选择</div>
      ${items.map((m) => `
        <button type="button" class="mq-phone-pick-item" data-id="${escapeHtml(m.memberId)}">
          <strong>${escapeHtml(m.name)}（${escapeHtml(m.gender)}）</strong>
          <span>手机 ${escapeHtml(m.phoneMasked)} · ${escapeHtml(m.memberId)}${m.expired ? ' · 已过期' : ''}</span>
        </button>
      `).join('')}`;
    el.hidden = false;
    el.classList.remove('hidden');
    el.querySelectorAll('.mq-phone-pick-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        clearPhonePicker();
        verifyMemberById(btn.dataset.id, 'phone_suffix');
      });
    });
  }

  async function handleVerifySuccess(result, verifiedBy) {
    renderVerifyResult(result);
    if (result.member?.memberId) {
      await recordVerificationResult(result, verifiedBy);
      els.searchInput.value = result.member.memberId;
      applyFilters();
    }
  }

  async function verifyMemberById(memberId, verifiedBy = 'scan') {
    lastVerifiedBy = verifiedBy;
    try {
      const result = await MemberAPI.verify({ memberId });
      await handleVerifySuccess(result, verifiedBy);
    } catch (e) {
      els.verifyResult.innerHTML = `<div class="mq-verify-result bad">${escapeHtml(e.message)}</div>`;
    }
  }

  async function verifyByPhone(phone) {
    lastVerifiedBy = 'phone';
    clearPhonePicker();
    try {
      const result = await MemberAPI.verifyByPhone(phone, AdminPinSession.getPin() || adminPin);
      if (result.needPick && result.members?.length) {
        els.verifyResult.innerHTML = `<div class="mq-verify-result warn">找到 ${result.count} 位会员，请在下方选择</div>`;
        showPhonePicker(result.members, result.phoneSuffix || phone);
        const input = document.getElementById('manualPhone');
        if (input) input.value = phone;
        els.searchInput.value = phone;
        applyFilters();
        return;
      }
      await handleVerifySuccess(result, result.verifiedBy || 'phone');
      const input = document.getElementById('manualPhone');
      if (input) input.value = phone;
      els.searchInput.value = phone;
      applyFilters();
    } catch (e) {
      els.verifyResult.innerHTML = `<div class="mq-verify-result bad">${escapeHtml(e.message)}</div>`;
    }
  }

  async function runManualVerify() {
    const input = document.getElementById('manualPhone');
    const phone = normalizePhoneInput(input?.value);
    if (!phone) {
      els.verifyResult.innerHTML = '<div class="mq-verify-result bad">请输入全手机号或后四位</div>';
      return;
    }
    if (!/^1\d{10}$/.test(phone) && !/^\d{4}$/.test(phone)) {
      els.verifyResult.innerHTML = '<div class="mq-verify-result bad">请输入 11 位全手机号或 4 位后四位</div>';
      return;
    }
    await verifyByPhone(phone);
  }

  async function loadVerifyPhotos(memberId) {
    const el = document.getElementById('verifyPhotos');
    if (!el) return;
    try {
      const photos = await MemberAPI.listPhotos(memberId);
      if (!photos.length) {
        el.innerHTML = '';
        return;
      }
      el.innerHTML = photos.slice(0, 6).map((p) => {
        const thumb = p.thumbUrl || p.listThumbUrl || '';
        if (!thumb) return '';
        const imgAttrs = window.PhotoLazy?.avatarImgAttrs
          ? window.PhotoLazy.avatarImgAttrs(thumb, { width: 120, height: 120, className: 'mq-verify-photo-thumb' })
          : `src="${escapeHtml(thumb)}" alt="会员照片" loading="lazy" decoding="async"`;
        return `<button type="button" class="mq-verify-photo-btn" data-full="${escapeHtml(p.url || '')}" aria-label="查看大图"><img ${imgAttrs}></button>`;
      }).join('');
      el.querySelectorAll('.mq-verify-photo-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const full = btn.dataset.full;
          if (!full) return;
          window.open(full, '_blank', 'noopener');
        });
      });
      observeLazyImages(el);
    } catch (_) {
      el.innerHTML = '';
    }
  }

  function detectScanEnvironment() {
    scanEnv.wechat = /MicroMessenger/i.test(navigator.userAgent || '');
    scanEnv.ios = /iPhone|iPad|iPod/i.test(navigator.userAgent || '');
    return scanEnv;
  }

  function applyScanEnvironmentUi() {
    detectScanEnvironment();
    const idleMsg = scanEnv.wechat
      ? (scanEnv.ios
        ? '微信内请点击「微信扫一扫」；也可从相册选图识别二维码'
        : '微信内请点击「微信扫一扫」；摄像头或相册选图可作为备选')
      : '点击下方按钮开启摄像头，对准会员二维码连续扫描';
    if (els.btnStartCam) {
      els.btnStartCam.textContent = scanEnv.wechat
        ? '📷 点击微信扫一扫'
        : '📷 点击开启摄像头扫码';
    }
    if (els.scanIdle) {
      const p = els.scanIdle.querySelector('p');
      if (p) p.textContent = idleMsg;
    }
  }

  function parseScannedText(raw) {
    const text = String(raw || '').trim();
    if (!text) return '';
    if (text.startsWith('{')) return text;
    try {
      const u = new URL(text);
      const hash = u.hash?.slice(1);
      if (hash && hash.startsWith('{')) return decodeURIComponent(hash);
      const q = u.searchParams.get('qr') || u.searchParams.get('payload');
      if (q) return q;
    } catch (_) {}
    const jsonMatch = text.match(/\{[\s\S]*"type"\s*:\s*"meiqiu-member"[\s\S]*\}/);
    if (jsonMatch) return jsonMatch[0];
    const idMatch = text.match(/\bMQ\d{8}[A-F0-9]{6}\b/i);
    if (idMatch) {
      return JSON.stringify({ type: 'meiqiu-member', memberId: idMatch[0].toUpperCase() });
    }
    return text;
  }

  async function verifyPayload(raw) {
    const parsed = parseScannedText(raw);
    let payload;
    try {
      payload = typeof parsed === 'string' ? JSON.parse(parsed) : parsed;
    } catch {
      els.verifyResult.innerHTML = '<div class="mq-verify-result bad">无法识别的二维码</div>';
      return;
    }
    if (payload.type !== 'meiqiu-member' || !payload.memberId) {
      els.verifyResult.innerHTML = '<div class="mq-verify-result bad">不是嘿！煤球会员码</div>';
      return;
    }
    lastVerifiedBy = 'qr';
    try {
      const result = await MemberAPI.verify({
        memberId: payload.memberId,
        token: payload.token,
      });
      await handleVerifySuccess(result, 'qr');
    } catch (e) {
      els.verifyResult.innerHTML = `<div class="mq-verify-result bad">${escapeHtml(e.message)}</div>`;
    }
  }

  function isSecureCameraContext() {
    if (window.isSecureContext) return true;
    const h = location.hostname;
    return h === 'localhost' || h === '127.0.0.1' || h === '[::1]';
  }

  function setScanStatus(msg) {
    if (els.scanStatus) els.scanStatus.textContent = msg || '';
  }

  function resetScanUi() {
    setScanStatus('');
    if (els.btnStartCam) {
      els.btnStartCam.hidden = false;
      els.btnStartCam.disabled = false;
    }
    if (els.btnPhotoScan) els.btnPhotoScan.hidden = false;
    if (els.btnStopCam) els.btnStopCam.hidden = true;
    const reader = document.getElementById('qrReader');
    if (reader && !scanning) {
      reader.innerHTML = '<div class="mq-scan-idle" id="scanIdle"><p></p></div>';
      els.scanIdle = document.getElementById('scanIdle');
      applyScanEnvironmentUi();
    }
  }

  function showScanError(msg) {
    const reader = document.getElementById('qrReader');
    if (!reader) return;
    const extra = scanEnv.wechat
      ? '微信内可优先用「微信扫一扫」或「从相册选图识别」'
      : '可改用「手机号验证」或「从相册选图识别」';
    reader.innerHTML = `
      <div class="mq-scan-idle">
        <p style="color:#ffc400">${escapeHtml(msg)}</p>
        <p style="font-size:0.85rem;color:#888">${escapeHtml(extra)}</p>
      </div>`;
    resetScanUi();
  }

  function getScanBoxSize() {
    const w = Math.min(window.innerWidth - 48, 320);
    return Math.max(180, Math.floor(w * 0.75));
  }

  function getQrFormats() {
    const F = window.Html5QrcodeSupportedFormats;
    if (F && F.QR_CODE != null) return [F.QR_CODE];
    return null;
  }

  function createQrScanner(elementId) {
    const formats = getQrFormats();
    const opts = { verbose: false };
    if (formats) opts.formatsToSupport = formats;
    return new Html5Qrcode(elementId, opts);
  }

  function getScanConfig() {
    const size = getScanBoxSize();
    const cfg = {
      fps: 12,
      qrbox: (viewfinderWidth, viewfinderHeight) => {
        const edge = Math.min(viewfinderWidth, viewfinderHeight);
        const box = Math.max(180, Math.min(size, Math.floor(edge * 0.85)));
        return { width: box, height: box };
      },
      disableFlip: false,
      aspectRatio: 1,
    };
    const formats = getQrFormats();
    if (formats) cfg.formatsToSupport = formats;
    return cfg;
  }

  function formatScanDecodeError(err, source) {
    const raw = String(err?.message || err || '').trim();
    if (/multiformat|no multiformat|not able to detect/i.test(raw)) {
      return source === 'album'
        ? '未能从图片中识别会员二维码。请选二维码清晰、光线充足的照片（会员名片请尽量裁切二维码区域），或直接扫描屏幕上的码。也可改用「手机号验证」。'
        : '未识别到会员二维码，请将镜头对准码区并保持稳定，或改用「从相册选图识别」「手机号验证」。';
    }
    if (/not found|qr code parse error|checksum/i.test(raw)) {
      return source === 'album'
        ? '图片中未找到有效二维码，请换一张更清晰的照片，或使用手机号验证。'
        : '未检测到有效二维码，请调整距离与光线后重试。';
    }
    return raw || (source === 'album'
      ? '未能从图片中识别二维码，请重试或改用手机号验证。'
      : '扫码失败，请重试或改用相册选图 / 手机号验证。');
  }

  function isQrDecodeFailure(err) {
    const msg = String(err?.message || err || '');
    return /MultiFormat|NotFoundException|No MultiFormat|QR code parse error|not detect/i.test(msg);
  }

  async function loadImageFromFile(file) {
    if (typeof createImageBitmap === 'function') {
      try {
        const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
        const canvas = document.createElement('canvas');
        canvas.width = bmp.width;
        canvas.height = bmp.height;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (ctx) {
          ctx.drawImage(bmp, 0, 0);
          bmp.close?.();
          const img = new Image();
          img.src = canvas.toDataURL('image/png');
          await new Promise((res, rej) => {
            img.onload = () => res();
            img.onerror = () => rej(new Error('无法读取图片'));
          });
          return img;
        }
        bmp.close?.();
      } catch (_) { /* fall through to Image() */ }
    }
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('无法读取图片'));
      };
      img.src = url;
    });
  }

  async function decodeQrWithJsQR(file) {
    if (!window.jsQR) return '';
    const img = await loadImageFromFile(file);
    const iw = img.naturalWidth || img.width;
    const ih = img.naturalHeight || img.height;
    if (!iw || !ih) return '';

    const tryCanvas = (canvas) => {
      const w = canvas.width;
      const h = canvas.height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return '';
      const imageData = ctx.getImageData(0, 0, w, h);
      const code = window.jsQR(imageData.data, w, h, { inversionAttempts: 'attemptBoth' });
      return code?.data ? String(code.data).trim() : '';
    };

    const drawRegion = (sx, sy, sw, sh, outSize) => {
      const canvas = document.createElement('canvas');
      canvas.width = outSize;
      canvas.height = outSize;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, outSize, outSize);
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outSize, outSize);
      return canvas;
    };

    const regions = [];
    const minSide = Math.min(iw, ih);
    const fullMax = Math.min(1280, Math.max(iw, ih));
    regions.push({ sx: 0, sy: 0, sw: iw, sh: ih, size: fullMax });

    const centerSquare = Math.floor(minSide * 0.72);
    regions.push({
      sx: Math.floor((iw - centerSquare) / 2),
      sy: Math.floor((ih - centerSquare) / 2),
      sw: centerSquare,
      sh: centerSquare,
      size: 900,
    });

    const cardSquare = Math.floor(minSide * 0.55);
    regions.push({
      sx: Math.floor((iw - cardSquare) / 2),
      sy: Math.floor(ih * 0.18),
      sw: cardSquare,
      sh: cardSquare,
      size: 900,
    });

    for (const r of regions) {
      const text = tryCanvas(drawRegion(r.sx, r.sy, r.sw, r.sh, r.size));
      if (text) return text;
    }

    const scales = [1, 1.25, 0.75, 1.5, 0.5];
    for (const scale of scales) {
      const w = Math.max(1, Math.floor(iw * scale));
      const h = Math.max(1, Math.floor(ih * scale));
      const maxSide = 1600;
      const fit = Math.min(1, maxSide / Math.max(w, h));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(w * fit));
      canvas.height = Math.max(1, Math.floor(h * fit));
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) continue;
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const text = tryCanvas(canvas);
      if (text) return text;
    }
    return '';
  }

  async function scanQrFromImageFile(file) {
    if (!fileScanner) fileScanner = createQrScanner('qrFileReader');
    const fileCfg = { disableFlip: false };
    const formats = getQrFormats();
    if (formats) fileCfg.formatsToSupport = formats;
    try {
      let raw = '';
      if (typeof fileScanner.scanFileV2 === 'function') {
        const result = await fileScanner.scanFileV2(file, false, fileCfg);
        raw = result?.decodedText || '';
      } else {
        raw = await fileScanner.scanFile(file, false, fileCfg);
      }
      const text = parseScannedText(raw);
      if (text) return text;
    } catch (e) {
      if (!isQrDecodeFailure(e)) throw e;
      console.warn('html5-qrcode scanFile:', e);
    }
    if (!window.jsQR) {
      throw new Error('扫码组件不完整（缺少 jsQR），请刷新页面后重试');
    }
    const fallback = parseScannedText(await decodeQrWithJsQR(file));
    if (fallback) return fallback;
    throw new Error('未能从图片中识别会员二维码，请换一张更清晰的照片，或使用手机号验证');
  }

  function cameraBlockedMessage() {
    if (scanEnv.wechat) {
      return '微信内置浏览器通常无法使用网页摄像头，请使用「微信扫一扫」或「从相册选图识别」。';
    }
    const host = location.hostname;
    if (/^192\.168\.|^10\.|^172\.(1[6-9]|2\d|3[01])\./.test(host)) {
      return `通过局域网 IP（${host}）访问时，浏览器通常禁止摄像头。请改用 HTTPS、在电脑上使用 localhost:8080，或使用「相册选图 / 手机号验证」。`;
    }
    return '摄像头需在 HTTPS 或 localhost 下使用。请用 http://localhost:8080 打开，或改用手机号验证 / 相册选图。';
  }

  function loadWeChatJssdk() {
    return new Promise((resolve, reject) => {
      if (typeof wx !== 'undefined' && wx.scanQRCode) return resolve(wx);
      const existing = document.getElementById('wx-jssdk');
      if (existing) {
        existing.addEventListener('load', () => resolve(window.wx), { once: true });
        existing.addEventListener('error', () => reject(new Error('微信 JSSDK 加载失败')), { once: true });
        return;
      }
      const s = document.createElement('script');
      s.id = 'wx-jssdk';
      s.src = 'https://res.wx.qq.com/open/js/jweixin-1.6.0.js';
      s.async = true;
      s.onload = () => resolve(window.wx);
      s.onerror = () => reject(new Error('微信 JSSDK 加载失败'));
      document.head.appendChild(s);
    });
  }

  async function initWeChatJssdk() {
    const wxApi = await loadWeChatJssdk();
    if (!wxApi?.config) return { ok: false, wx: wxApi };
    const pageUrl = location.href.split('#')[0];
    const cfg = await MemberAPI.fetchWeChatJssdkConfig(pageUrl);
    if (!cfg?.configured) return { ok: false, wx: wxApi, reason: 'not_configured' };
    return new Promise((resolve) => {
      wxApi.config({
        debug: false,
        appId: cfg.appId,
        timestamp: cfg.timestamp,
        nonceStr: cfg.nonceStr,
        signature: cfg.signature,
        jsApiList: ['scanQRCode'],
      });
      wxApi.ready(() => resolve({ ok: true, wx: wxApi }));
      wxApi.error(() => resolve({ ok: false, wx: wxApi, reason: 'config_error' }));
    });
  }

  function weChatScanOnce(wxApi) {
    return new Promise((resolve) => {
      wxApi.scanQRCode({
        needResult: 1,
        scanType: ['qrCode', 'barCode'],
        success: async (res) => {
          const text = parseScannedText(res.resultStr || '');
          if (text) await verifyPayload(text);
          resolve('ok');
        },
        fail: (err) => {
          const msg = err?.errMsg || '';
          if (/cancel/i.test(msg)) resolve('cancelled');
          else resolve('fail');
        },
      });
    });
  }

  async function tryWeChatScan() {
    if (!scanEnv.wechat) return 'skip';
    setScanStatus('正在打开微信扫一扫…');
    try {
      const init = await initWeChatJssdk();
      if (!init.ok || !init.wx?.scanQRCode) {
        setScanStatus('');
        if (init.reason === 'not_configured') {
          setScanStatus('未配置微信公众号 JSSDK，将尝试摄像头或相册');
        }
        return 'unavailable';
      }
      const result = await weChatScanOnce(init.wx);
      setScanStatus('');
      return result;
    } catch (e) {
      setScanStatus('');
      console.warn('WeChat scan:', e);
      return 'fail';
    }
  }

  async function resolveCameraConfig() {
    const fallbacks = [
      { facingMode: 'environment' },
      { facingMode: 'user' },
      true,
    ];
    if (!window.Html5Qrcode?.getCameras) return fallbacks[0];
    try {
      const cams = await Html5Qrcode.getCameras();
      if (!cams?.length) return fallbacks[0];
      const back = cams.find((c) => /back|rear|environment|后置|后摄/i.test(c.label || ''));
      if (back) return back.id;
      const front = cams.find((c) => /front|user|前置/i.test(c.label || ''));
      return front?.id || cams[0].id;
    } catch {
      return fallbacks[0];
    }
  }

  async function startScanner() {
    if (scanning) return;
    const reader = document.getElementById('qrReader');
    if (!reader || els.camPanel.hidden) return;

    detectScanEnvironment();

    if (scanEnv.wechat) {
      const wxResult = await tryWeChatScan();
      if (wxResult === 'ok' || wxResult === 'cancelled') return;
    }

    await stopScanner();
    reader.innerHTML = '';

    if (!window.Html5Qrcode) {
      showScanError('扫码组件未加载，请刷新页面');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      showScanError(scanEnv.wechat
        ? '微信内无法使用网页摄像头，请用「微信扫一扫」或「从相册选图」'
        : '当前浏览器不支持摄像头，请改用相册选图或手机号验证');
      return;
    }
    if (!isSecureCameraContext()) {
      showScanError(cameraBlockedMessage());
      return;
    }

    if (scanEnv.wechat && scanEnv.ios) {
      setScanStatus('正在尝试摄像头（微信 iOS 可能受限，失败请用相册选图）…');
    }

    if (els.btnStartCam) els.btnStartCam.disabled = true;
    setScanStatus('正在请求摄像头权限…');

    const scanConfig = getScanConfig();
    const onDecode = (text) => {
      if (scanCooldown) return;
      scanCooldown = true;
      verifyPayload(text);
      if (navigator.vibrate) navigator.vibrate(80);
      setTimeout(() => { scanCooldown = false; }, 1500);
    };

    const camera = await resolveCameraConfig();
    const attempts = [camera, { facingMode: 'environment' }, { facingMode: 'user' }, true];

    for (let i = 0; i < attempts.length; i += 1) {
      scanner = createQrScanner('qrReader');
      try {
        scanning = true;
        await scanner.start(attempts[i], scanConfig, onDecode, () => {});
        if (els.btnStartCam) {
          els.btnStartCam.hidden = true;
          els.btnStartCam.disabled = false;
        }
        if (els.btnPhotoScan) els.btnPhotoScan.hidden = true;
        if (els.btnStopCam) els.btnStopCam.hidden = false;
        setScanStatus('连续扫码中，识别成功后会自动验证并继续扫描');
        return;
      } catch (e) {
        scanning = false;
        try { await scanner.stop(); } catch (_) {}
        try { await scanner.clear(); } catch (_) {}
        scanner = null;
        reader.innerHTML = '';
        if (i === attempts.length - 1) {
          if (els.btnStartCam) els.btnStartCam.disabled = false;
          setScanStatus('');
          const hint = /permission|denied|notallowed|not allowed/i.test(e.message || '')
            ? '请允许浏览器使用摄像头权限（可在浏览器设置中开启）'
            : (e.message || '无法启动摄像头');
          showScanError(`摄像头不可用：${hint}`);
        }
      }
    }
  }

  async function scanFromPhotoFile(file) {
    if (!file) return;
    if (!window.Html5Qrcode) {
      els.verifyResult.innerHTML = '<div class="mq-verify-result bad">扫码组件未加载，请刷新页面</div>';
      return;
    }
    setScanStatus('正在识别图片…');
    try {
      const text = await scanQrFromImageFile(file);
      setScanStatus('');
      await verifyPayload(text);
    } catch (e) {
      setScanStatus('');
      const msg = formatScanDecodeError(e, 'album');
      els.verifyResult.innerHTML = `<div class="mq-verify-result bad">${escapeHtml(msg)}</div>`;
    } finally {
      if (els.qrFileInput) els.qrFileInput.value = '';
      if (!scanning) resetScanUi();
    }
  }

  async function stopScanner() {
    if (!scanner) {
      resetScanUi();
      return;
    }
    try {
      if (scanning) await scanner.stop();
    } catch (_) {}
    try { await scanner.clear(); } catch (_) {}
    scanning = false;
    scanner = null;
    resetScanUi();
  }

  els.btnStartCam?.addEventListener('click', () => {
    startScanner();
  });

  els.btnStopCam?.addEventListener('click', () => {
    stopScanner();
  });

  els.btnPhotoScan?.addEventListener('click', async () => {
    if (scanning) await stopScanner();
    if (els.qrFileInput) {
      els.qrFileInput.removeAttribute('capture');
      els.qrFileInput.click();
    }
  });

  els.qrFileInput?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) scanFromPhotoFile(file);
  });

  els.btnCamScan.addEventListener('click', async () => {
    els.btnCamScan.classList.add('on');
    els.btnManualScan.classList.remove('on');
    els.camPanel.hidden = false;
    els.manualPanel.hidden = true;
    if (!scanning) resetScanUi();
  });

  els.btnManualScan.addEventListener('click', async () => {
    els.btnManualScan.classList.add('on');
    els.btnCamScan.classList.remove('on');
    els.camPanel.hidden = true;
    els.manualPanel.hidden = false;
    await stopScanner();
  });

  document.getElementById('btnManualVerify').addEventListener('click', runManualVerify);
  document.getElementById('manualPhone')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      runManualVerify();
    }
  });

  document.getElementById('btnPinLogin').addEventListener('click', login);
  els.pinInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') login(); });
  document.getElementById('btnRefresh').addEventListener('click', () => {
    if (!hasLookupQuery()) {
      showLookupEmpty();
      return;
    }
    loadMembers({ keepPage: true });
  });
  document.getElementById('btnRefreshVerified')?.addEventListener('click', () => {
    todayVerifiedIds.clear();
    loadVerificationStats();
    loadVerifiedList({ keepPage: true });
  });
  els.searchInput.addEventListener('input', applyFilters);
  els.filterStatus.addEventListener('change', applyFilters);
  els.filterGender.addEventListener('change', applyFilters);
  els.filterSort.addEventListener('change', applyFilters);
  document.getElementById('btnClearFilter').addEventListener('click', clearFilters);

  els.verifiedSearchInput?.addEventListener('input', () => {
    clearTimeout(verifiedSearchTimer);
    verifiedSearchTimer = setTimeout(() => loadVerifiedList(), 300);
  });

  document.getElementById('btnVerifiedPrev')?.addEventListener('click', () => {
    if (verifiedPage <= 1) return;
    verifiedPage -= 1;
    loadVerifiedList({ keepPage: true });
  });

  document.getElementById('btnVerifiedNext')?.addEventListener('click', () => {
    if (verifiedPage >= verifiedTotalPages) return;
    verifiedPage += 1;
    loadVerifiedList({ keepPage: true });
  });

  document.getElementById('btnMemberPrev')?.addEventListener('click', () => {
    if (memberPage <= 1) return;
    memberPage -= 1;
    loadMembers({ keepPage: true });
  });

  document.getElementById('btnMemberNext')?.addEventListener('click', () => {
    if (memberPage >= memberTotalPages) return;
    memberPage += 1;
    loadMembers({ keepPage: true });
  });

  document.getElementById('btnExportFiltered').addEventListener('click', async () => {
    if (!hasLookupQuery()) return alert('请先搜索或设置筛选条件');
    try {
      const { page, pageSize, ...filters } = buildMemberFilters();
      const all = await MemberAPI.listAllMembers(adminPin, filters);
      if (!all.length) return alert('当前没有可导出的记录');
      MemberAPI.exportCsv(all, '验证工具');
    } catch (e) {
      alert(e.message || '导出失败');
    }
  });

  AdminPinSession.tryRestoreSession((pin) => MemberAPI.listMembers(pin)).then((ok) => {
    if (ok) {
      adminPin = AdminPinSession.getPin();
      showAdmin();
      prefillLookup();
    } else {
      adminPin = '';
      prefillLookupPin();
    }
  });

  function prefillLookupPin() {
    const lookup = new URLSearchParams(location.search).get('lookup');
    if (lookup && els.pinInput) els.pinInput.placeholder = '登录后验证 ' + lookup.slice(0, 12) + '…';
  }

  async function prefillLookup() {
    const lookup = new URLSearchParams(location.search).get('lookup');
    if (!lookup) return;
    els.btnManualScan?.click();
    const phone = normalizePhoneInput(lookup);
    if (/^1\d{10}$/.test(phone) || /^\d{4}$/.test(phone)) {
      const input = document.getElementById('manualPhone');
      if (input) input.value = phone;
      els.searchInput.value = phone;
      await loadMembers();
      await verifyByPhone(phone);
      return;
    }
    if (/^MQ/i.test(lookup) && lookup.length > 5) {
      els.searchInput.value = lookup;
      await loadMembers();
      try {
        const result = await MemberAPI.verify({ memberId: lookup });
        await handleVerifySuccess(result, 'scan');
      } catch (_) {}
      return;
    }
    els.searchInput.value = lookup;
    await loadMembers();
  }
})();
