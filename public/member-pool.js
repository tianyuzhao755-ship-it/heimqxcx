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
  let activeChip = 'all';
  let currentId = null;
  let currentDtab = 'profile';
  let selectedIds = new Set();
  let callbacks = {};
  let memberSystemOpts = null;
  let pendingPhoneDetail = null;

  const FALLBACK_MEMBER_SYSTEM = {
    tiers: ['体验会员', '正式会员', '年度会员', 'VIP会员'],
    planTypes: ['单次体验', '季度套餐', '年度套餐', '定制套餐'],
    tierDateQuota: { 体验会员: 1, 正式会员: 3, 年度会员: 6, VIP会员: 12 },
    planPresets: {
      单次体验: { days: 90, tier: '体验会员' },
      季度套餐: { days: 90, tier: '正式会员' },
      年度套餐: { days: 365, tier: '年度会员' },
      定制套餐: null,
    },
  };

  const $ = (id) => document.getElementById(id);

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
    } catch (_) {
      memberSystemOpts = FALLBACK_MEMBER_SYSTEM;
    }
    return memberSystemOpts;
  }

  function esc(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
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

  function avatarSrc(m) {
    if (m?.avatar?.url) return normalizePhotoUrl(m.avatar.url);
    if (m?.avatar?.photoId && m?.memberId) {
      return `/api/members/${encodeURIComponent(m.memberId)}/photos/${encodeURIComponent(m.avatar.photoId)}/file`;
    }
    return '';
  }

  function renderPoolAvatar(m, extraClass) {
    const p = m.profile || {};
    const cls = `mq-match-row-avatar mq-pool-avatar${extraClass ? ` ${extraClass}` : ''}`;
    const src = avatarSrc(m);
    if (src) {
      return `<button type="button" class="${cls} mq-list-avatar-photo pool-open-photos" data-id="${esc(m.memberId)}" title="查看照片" aria-label="查看 ${esc(p.name || '会员')} 的照片"><img src="${esc(src)}" alt=""></button>`;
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
      '约会中': 'follow-date', '已成功': 'follow-ok', '暂停': 'follow-pause', '黑名单': 'follow-ban',
    };
    return map[status] || 'follow-new';
  }

  function completeClass(n) {
    if (n >= 80) return 'complete-high';
    if (n >= 60) return 'complete-mid';
    return 'complete-low';
  }

  function memberAppearanceType(m) {
    return String(m?.photoReview?.appearanceType || m?.profile?.appearanceType || '').trim();
  }

  function renderPhotoReviewBadges(m) {
    const review = m?.photoReview || {};
    const type = memberAppearanceType(m);
    const verifyText = review.hasPhoto
      ? (review.faceVerified ? `真人${review.verifyScore ? ` ${review.verifyScore}` : ''}` : '待核验')
      : '无照片';
    const verifyCls = review.hasPhoto && review.faceVerified ? 'ok' : 'warn';
    return `<span class="mq-photo-verify ${verifyCls} mq-pool-photo-verify">${esc(verifyText)}</span>${type ? `<span class="mq-tag-mini mq-appearance-tag">${esc(type)}</span>` : '<span class="mq-tag-mini mq-appearance-tag muted">未标注颜值</span>'}`;
  }

  function memberCompleteness(m) {
    const n = Number(m?.completeness);
    return Number.isFinite(n) ? Math.round(n) : 0;
  }

  function needsAdminEnrich(m) {
    return !!m && !Number.isFinite(Number(m.completeness));
  }

  async function fetchAdminMember(id) {
    const pin = callbacks.getPin?.();
    if (!pin) return null;
    try {
      const data = await MemberAPI.listMembers(pin, { q: id, pageSize: 20, page: 1 });
      return (data.members || []).find((x) => x.memberId === id) || null;
    } catch (_) {
      return null;
    }
  }

  function isToday(iso) {
    const d = new Date(iso);
    const n = new Date();
    return d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
  }

  function buildFilters() {
    const filters = {
      page,
      pageSize,
      sort: $('poolSort')?.value || 'newest',
    };
    const q = ($('mSearch')?.value || '').trim();
    if (q) filters.q = q;
    const status = $('mStatus')?.value;
    if (status) filters.status = status;
    const gender = $('mGender')?.value;
    if (gender) filters.gender = gender;
    const follow = $('mFollow')?.value;
    if (follow) filters.follow = follow;
    const city = ($('fCity')?.value || '').trim();
    if (city) filters.city = city;
    const edu = $('fEducation')?.value;
    if (edu) filters.education = edu;
    const income = $('fIncome')?.value;
    if (income) filters.income = income;
    const source = $('fSource')?.value;
    if (source) filters.source = source;
    const seeking = $('fSeeking')?.value;
    if (seeking) filters.seeking = seeking;
    const ageMin = $('fAgeMin')?.value;
    const ageMax = $('fAgeMax')?.value;
    if (ageMin !== '' && ageMin != null) filters.ageMin = ageMin;
    if (ageMax !== '' && ageMax != null) filters.ageMax = ageMax;
    const complete = $('fComplete')?.value;
    if (complete) filters.complete = complete;
    const tier = $('fTier')?.value;
    if (tier) filters.tier = tier;
    if (activeChip && activeChip !== 'all') filters.chip = activeChip;
    if (activeChip === 'noAssessment') filters.assessed = 'false';
    return filters;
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
      if (m?.memberId) memberCache.set(m.memberId, m);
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
    const pin = callbacks.getPin?.();
    if (!pin) {
      if (tbody) {
        tbody.innerHTML = '<tr><td colspan="10" class="mq-empty">请先登录管理平台</td></tr>';
      }
      return;
    }
    const seq = ++loadSeq;
    pageSize = parseInt($('poolPageSize')?.value, 10) || 20;
    if (tbody && seq === loadSeq) {
      tbody.innerHTML = '<tr><td colspan="10" class="mq-empty">加载中…</td></tr>';
    }
    try {
      const data = await MemberAPI.listMembers(pin, buildFilters());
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
        tbody.innerHTML = `<tr><td colspan="10" class="mq-empty">${esc(e.message)}</td></tr>`;
      }
      const countEl = $('poolResultCount');
      if (countEl) countEl.textContent = '加载失败';
      const pagEl = $('poolPagination');
      if (pagEl) pagEl.innerHTML = '';
    }
  }

  function render() {
    const countEl = $('poolResultCount');
    if (countEl) {
      countEl.textContent = totalCount
        ? (totalPages > 1 ? `共 ${totalCount} 条 · 第 ${page}/${totalPages} 页` : `共 ${totalCount} 条`)
        : '共 0 条';
    }

    if (viewMode === 'table') renderTable(pageMembers);
    else renderCards(pageMembers);
    renderPagination();

    if (currentId) {
      const m = getCachedMember(currentId);
      if (m) refreshDrawer(m);
    }
  }

  function renderTable(list) {
    const tableWrap = $('poolTableWrap');
    const cardWrap = $('poolCardWrap');
    const tbody = $('poolTableBody');
    if (!tableWrap || !cardWrap || !tbody) return;
    tableWrap.classList.remove('hidden');
    cardWrap.classList.add('hidden');
    if (!list.length) {
      tbody.innerHTML = '<tr><td colspan="10" class="mq-empty">没有符合条件的会员</td></tr>';
      syncSelectAllCheckbox(list);
      return;
    }
    tbody.innerHTML = list.map(m => {
      const p = m.profile || {};
      const follow = m.meta?.followStatus || '新登记';
      const comp = memberCompleteness(m);
      const checked = selectedIds.has(m.memberId) ? ' checked' : '';
      return `<tr data-id="${esc(m.memberId)}">
        <td class="mq-col-check"><input type="checkbox" class="pool-row-check" data-id="${esc(m.memberId)}"${checked} aria-label="选中 ${esc(p.name)}"></td>
        <td class="mq-pool-member-cell">${renderPoolAvatar(m)}<div class="mq-pool-member-text"><strong>${esc(p.name)}</strong><br><small>${esc(p.gender)} · ${esc(p.phone)}</small></div></td>
        <td>${m.age ?? '—'}</td>
        <td>${esc(p.city || '—')}</td>
        <td><small>${esc(p.education || '—')}<br>${esc(p.occupation || '—')}</small></td>
        <td><small>${esc(m.match?.seekingType || '—')}</small></td>
        <td>${renderMemberBenefitsBadge(m)}<div class="mq-pool-photo-tags">${renderPhotoReviewBadges(m)}${renderProfileReviewBadge(m)}</div></td>
        <td><span class="mq-follow-tag ${followClass(follow)}">${esc(follow)}</span></td>
        <td><span class="mq-complete ${completeClass(comp)}">${comp}%</span></td>
        <td><div class="mq-row-actions">
          <button type="button" class="mq-row-btn open-drawer" data-id="${esc(m.memberId)}">详情</button>
          <button type="button" class="mq-row-btn open-match" data-id="${esc(m.memberId)}">匹配</button>
        </div></td>
      </tr>`;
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
    tbody.querySelectorAll('.open-match').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        callbacks.openMatch?.(btn.dataset.id);
      });
    });
    bindPoolPhotoButtons(tbody);
    tbody.querySelectorAll('tr').forEach(tr => {
      tr.addEventListener('click', e => {
        if (e.target.closest('button, input, label')) return;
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
            <strong>${esc(p.name)}</strong> <small>${esc(p.gender)} · ${m.age ?? '—'}岁</small>
            <div class="mq-feed-meta">${esc(p.city || '—')} · ${esc(p.occupation || '—')}</div>
          </div>
          <span class="mq-status-pill ${m.expired ? 'expired' : 'active'}">${m.expired ? '过期' : '有效'}</span>
        </div>
        <div class="mq-pool-card-tags">
          <span class="mq-follow-tag ${followClass(follow)}">${esc(follow)}</span>
          <span class="mq-complete ${completeClass(memberCompleteness(m))}">资料 ${memberCompleteness(m)}%</span>
          ${renderProfileReviewBadge(m)}
          ${renderPhotoReviewBadges(m)}
          ${(v.personalityTags || []).slice(0, 3).map(t => `<span class="mq-tag-mini">${esc(t)}</span>`).join('')}
        </div>
        <div class="mq-feed-meta">${esc(memberBenefitsPreviewText(m.tier, m.planType || m.meta?.planType, m.expiresAt, resolveDateQuota(m)))}</div>
        <div class="mq-row-actions" style="margin-top:8px">
          <button type="button" class="mq-row-btn open-drawer" data-id="${esc(m.memberId)}" style="flex:1">查看档案</button>
          <button type="button" class="mq-row-btn open-match" data-id="${esc(m.memberId)}" style="flex:1">匹配</button>
        </div>
      </div>`;
    }).join('');
    el.querySelectorAll('.open-drawer').forEach(btn => {
      btn.addEventListener('click', e => { e.stopPropagation(); openDrawer(btn.dataset.id); });
    });
    el.querySelectorAll('.open-match').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        callbacks.openMatch?.(btn.dataset.id);
      });
    });
    bindPoolPhotoButtons(el);
    el.querySelectorAll('.mq-pool-card').forEach(card => {
      card.addEventListener('click', e => {
        if (e.target.closest('button')) return;
        openDrawer(card.dataset.id);
      });
    });
  }

  function renderPagination() {
    const el = $('poolPagination');
    if (!el) return;
    if (totalPages <= 1) {
      el.innerHTML = totalCount ? `<span class="mq-page-info">共 ${totalCount} 条</span>` : '';
      return;
    }
    const pages = [];
    for (let i = 1; i <= totalPages; i++) {
      if (i === 1 || i === totalPages || Math.abs(i - page) <= 2) pages.push(i);
      else if (pages[pages.length - 1] !== '…') pages.push('…');
    }
    el.innerHTML = `
      <button type="button" class="mq-page-btn" id="pagePrev" ${page <= 1 ? 'disabled' : ''}>上一页</button>
      ${pages.map((p) => (p === '…'
        ? '<span class="mq-page-ellipsis">…</span>'
        : `<button type="button" class="mq-page-btn mq-page-num${p === page ? ' on' : ''}" data-page="${p}">${p}</button>`
      )).join('')}
      <span class="mq-page-info">${page} / ${totalPages} 页 · 共 ${totalCount} 条</span>
      <button type="button" class="mq-page-btn" id="pageNext" ${page >= totalPages ? 'disabled' : ''}>下一页</button>`;
    $('pagePrev')?.addEventListener('click', () => {
      if (page > 1) { page--; loadList({ keepPage: true }); }
    });
    $('pageNext')?.addEventListener('click', () => {
      if (page < totalPages) { page++; loadList({ keepPage: true }); }
    });
    el.querySelectorAll('.mq-page-num').forEach((btn) => {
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

  function memberEditHref(memberId) {
    return `member-register.html?memberId=${encodeURIComponent(memberId)}&edit=1`;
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

  function memberBenefitsPreviewText(tier, planType, expiresAt, quota) {
    const rem = Math.max(0, (quota.total ?? 0) - (quota.used ?? 0));
    const exp = expiresAt ? MemberAPI.formatDate(expiresAt) : '—';
    const plan = planType || '未设套餐';
    return `保存后：剩余 ${rem} 次约会 · 有效期至 ${exp} · ${tier || '—'}/${plan}`;
  }

  function renderMemberBenefitsBadge(m) {
    const { remaining } = resolveDateQuota(m);
    const plan = m.planType || m.meta?.planType || '';
    const tier = m.tier || '—';
    const expCls = m.expired ? 'mq-benefits-expired' : (m.daysLeft <= 7 ? 'mq-benefits-warn' : '');
    const expText = m.expired ? '已过期' : `剩${m.daysLeft}天`;
    return `<div class="mq-benefits-badge ${expCls}">
      <strong>${esc(tier)}</strong>${plan ? `<span class="mq-benefits-plan">${esc(plan)}</span>` : ''}
      <small>约会余${remaining} · ${esc(expText)}</small>
    </div>`;
  }

  function profileReviewInfo(m) {
    const status = m?.meta?.profileReviewStatus || 'approved';
    if (status === 'pending') return { label: '资料待审核', cls: 'warn' };
    if (status === 'rejected') return { label: '资料未通过', cls: 'warn' };
    return { label: '资料已通过', cls: 'ok' };
  }

  function renderProfileReviewBadge(m) {
    const info = profileReviewInfo(m);
    return `<span class="mq-photo-verify ${info.cls} mq-pool-profile-review">${esc(info.label)}</span>`;
  }

  function renderProfileReviewBox(m) {
    const info = profileReviewInfo(m);
    const note = m?.meta?.profileReviewNote || m?.meta?.profileReviewReason || '';
    const time = m?.meta?.profileReviewUpdatedAt ? MemberAPI.formatDate(m.meta.profileReviewUpdatedAt) : '';
    const approved = (m?.meta?.profileReviewStatus || 'approved') === 'approved';
    return `<section class="mq-profile-card mq-profile-review-card">
      <h4 class="mq-profile-card-title">资料审核</h4>
      <div class="mq-photo-status-row">
        <span class="mq-photo-verify ${info.cls}">${esc(info.label)}</span>
        ${time ? `<small>${esc(time)}</small>` : ''}
      </div>
      <p class="hint">${esc(note || (approved ? '客户资料已审核通过，可参加周二匹配。' : '客户资料待审核，点击通过后才可参加周二匹配。'))}</p>
      <div class="mq-photo-action-row">
        <button type="button" class="mq-row-btn mq-profile-review-action" data-status="approved"${approved ? ' disabled' : ''}>${approved ? '已审核通过' : '审核通过'}</button>
      </div>
    </section>`;
  }

  function renderProfileTab(m) {
    const p = m.profile || {};
    const v = m.values || {};

    const baseFields = [
      profileField('姓名', p.name),
      profileField('性别', p.gender),
      profileField('出生年', p.birthYear),
      profileField('出生月', p.birthMonth),
      profileField('年龄', m.age != null ? `${m.age} 岁` : ''),
      profileContactField('手机', p.phone),
      profileContactField('微信', p.wechat),
      profileField('常住城市', p.city),
      profileField('详细地址', p.address, true),
      profileField('籍贯', p.hometown),
      profileField('来源', m.meta?.source),
      profileField('登记', MemberAPI.formatDate(m.registeredAt)),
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
      profileField('婚姻', p.marital),
      profileField('子女', p.children),
      profileField('吸烟', p.smoking),
      profileField('饮酒', p.drinking),
      profileField('作息', p.sleepSchedule),
      profileField('饮食', p.dietHabit),
      profileField('运动', p.fitnessHabit),
      profileField('宠物', p.petAttitude),
      profileField('社交', p.socialHabit),
      profileField('颜值类型', p.appearanceType),
      profileField('住房', p.housing),
      profileField('车辆', p.car),
    ].join('');

    const valuesFields = [
      profileFieldHtml('人格标签', renderTagList(v.personalityTags), true),
      profileField('自我描述', v.personalityDesc, true),
      profileField('兴趣', v.hobbies, true),
      profileField('情感表达', v.loveLanguage),
      profileField('冲突处理', v.conflictStyle),
      profileField('家庭边界', v.familyBoundary),
      profileField('金钱安排', v.moneyStyle),
    ].join('');

    return `<div class="mq-drawer-panel mq-drawer-profile">
      ${renderProfileReviewBox(m)}
      ${profileCard('基础信息', baseFields, renderMemberBenefitsEdit(m))}
      ${profileCard('个人详情', detailFields)}
      ${profileCard('三观与生活', valuesFields)}
    </div>`;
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
      profileFieldHtml('单位性质偏好', renderTagList(pp.occupationPrefs ?? pp.occupationPref), true),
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
    const plans = sys.planTypes || FALLBACK_MEMBER_SYSTEM.planTypes;
    const quotaMap = sys.tierDateQuota || FALLBACK_MEMBER_SYSTEM.tierDateQuota;
    const currentTier = m.tier || '体验会员';
    const currentPlan = m.planType || m.meta?.planType || '';
    const quota = resolveDateQuota(m);
    const tierOpts = tiers.map((t) =>
      `<option value="${esc(t)}"${t === currentTier ? ' selected' : ''}>${esc(t)}</option>`).join('');
    const planOpts = ['<option value="">— 未设置 —</option>']
      .concat(plans.map((p) =>
        `<option value="${esc(p)}"${p === currentPlan ? ' selected' : ''}>${esc(p)}</option>`)).join('');
    const preview = memberBenefitsPreviewText(currentTier, currentPlan, m.expiresAt, quota);
    return `
      <div class="mq-membership-edit mq-member-benefits">
        <h4 class="mq-timeline-title">会员权益</h4>
        <label class="mq-membership-field">
          <span>会员类型</span>
          <select id="drawerMemberTier">${tierOpts}</select>
        </label>
        <label class="mq-membership-field">
          <span>套餐类型</span>
          <select id="drawerPlanType">${planOpts}</select>
        </label>
        <label class="mq-membership-field">
          <span>到期时间</span>
          <input type="date" id="drawerExpiryDate" value="${esc(expiryInputValue(m.expiresAt))}" />
        </label>
        <div class="mq-date-quota-fields">
          <label class="mq-date-quota-field">
            <span>约会配额</span>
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
        <label class="mq-plan-preset-toggle" for="drawerApplyPlanPreset">
          <span class="mq-plan-preset-text">
            <strong>按套餐预设同步</strong>
            <small>改套餐时自动填到期、配额与等级；定制套餐不自动改</small>
          </span>
          <span class="mq-reg-switch">
            <input type="checkbox" class="mq-reg-switch-input" id="drawerApplyPlanPreset" checked />
            <span class="mq-reg-switch-track" aria-hidden="true"></span>
          </span>
        </label>
        <p class="hint mq-benefits-preview" id="drawerBenefitsPreview">${esc(preview)}</p>
        <button type="button" class="btn-primary" id="drawerSaveMemberBenefits" style="width:100%;min-height:44px;margin-top:8px">保存会员权益</button>
      </div>`;
  }

  function readDrawerBenefitsForm() {
    const tier = $('drawerMemberTier')?.value || '';
    const planType = $('drawerPlanType')?.value || '';
    const expiresAt = $('drawerExpiryDate')?.value || '';
    const total = Math.max(0, parseInt($('drawerQuotaTotal')?.value, 10) || 0);
    const used = Math.max(0, parseInt($('drawerQuotaUsed')?.value, 10) || 0);
    const remaining = Math.max(0, total - used);
    return { tier, planType, expiresAt, total, used, remaining };
  }

  function applyDrawerPlanPresetPreview() {
    const plan = $('drawerPlanType')?.value;
    if (!$('drawerApplyPlanPreset')?.checked || !plan) return;
    const preset = getMemberSystemOpts().planPresets?.[plan];
    if (!preset) return;
    if (preset.days != null) {
      const input = $('drawerExpiryDate');
      if (input) input.value = addDaysFromToday(preset.days);
    }
    if (preset.tier) {
      const tierSel = $('drawerMemberTier');
      if (tierSel) tierSel.value = preset.tier;
      const q = (getMemberSystemOpts().tierDateQuota || FALLBACK_MEMBER_SYSTEM.tierDateQuota)[preset.tier] ?? 1;
      const totalEl = $('drawerQuotaTotal');
      if (totalEl) totalEl.value = String(q);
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
      form.planType,
      form.expiresAt,
      { total: form.total, used: form.used }
    );
  }

  function syncDrawerTierDefaultQuota() {
    if ($('drawerApplyPlanPreset')?.checked) return;
    const tier = $('drawerMemberTier')?.value;
    if (!tier) return;
    const q = (getMemberSystemOpts().tierDateQuota || FALLBACK_MEMBER_SYSTEM.tierDateQuota)[tier] ?? 1;
    const totalEl = $('drawerQuotaTotal');
    if (totalEl) totalEl.value = String(q);
    updateDrawerQuotaHint();
    updateDrawerBenefitsPreview();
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
        <p class="hint">最多 6 张 · JPG / PNG / WebP（微信内请用「拍照」或「相册」按钮）</p>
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
        <div id="drawerPhotoGrid"><p class="hint">加载中…</p></div>
        <p class="hint" id="drawerPhotoMsg"></p>`;
    }
    if (tab === 'dates') {
      return `<div id="drawerDatesList"><p class="hint">加载约会记录…</p></div>`;
    }
    if (tab === 'follow') {
      return `
      <div class="mq-follow-form">
        <select id="drawerFollowStatus">
          ${['新登记','已联系','匹配中','约会中','已成功','暂停','黑名单'].map(s =>
            `<option value="${s}"${(m.meta?.followStatus || '新登记') === s ? ' selected' : ''}>${s}</option>`).join('')}
        </select>
        <select id="drawerLogType"><option>电话</option><option>微信</option><option>面谈</option><option>活动</option><option>匹配</option><option>备注</option></select>
        <textarea id="drawerLogContent" rows="2" placeholder="记录本次沟通内容…"></textarea>
        <textarea id="drawerAdminNotes" rows="2" placeholder="主理人长期备注">${esc(m.meta?.adminNotes || '')}</textarea>
        <button type="button" class="btn-primary" id="drawerSaveFollow" style="width:100%;min-height:44px">保存跟进</button>
      </div>
      <h4 class="mq-timeline-title">跟进时间轴</h4>
      <div class="mq-timeline">${logs.length ? logs.map(l => `
        <div class="mq-timeline-item">
          <div class="mq-timeline-dot"></div>
          <div class="mq-timeline-body">
            <strong>${esc(l.type)}</strong> · ${new Date(l.time).toLocaleString('zh-CN')}
            <p>${esc(l.content)}</p>
          </div>
        </div>`).join('') : '<p class="hint">暂无跟进记录，添加第一条吧</p>'}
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

  const FEMALE_APPEARANCE_TYPES = ['甜美可爱型', '知性干练型', '清纯气质型', '温婉淑女型', '时尚精致型', '运动活力型'];
  const MALE_APPEARANCE_TYPES = ['阳光清爽型', '成熟稳重型', '儒雅斯文型', '运动健硕型', '硬朗有型型', '文艺清新型'];

  function appearanceTypeOptionsForGender(gender) {
    if (gender === '男') return MALE_APPEARANCE_TYPES;
    if (gender === '女') return FEMALE_APPEARANCE_TYPES;
    return [...MALE_APPEARANCE_TYPES, ...FEMALE_APPEARANCE_TYPES];
  }

  function renderPhotoGrid(photos, gender) {
    if (!photos.length) return '<p class="hint">暂无照片，可上传生活照供红娘参考</p>';
    drawerPhotoUrls = photos.map((p) => normalizePhotoUrl(p.url)).filter(Boolean);
    const typeOpts = appearanceTypeOptionsForGender(gender);
    return `<div class="mq-drawer-photo-grid">${photos.map((p, idx) => `
      <div class="mq-drawer-photo-cell">
        <button type="button" class="mq-drawer-photo-link drawer-photo-preview" data-photo-index="${idx}" aria-label="预览照片 ${idx + 1}">
          <img src="${esc(normalizePhotoUrl(p.url))}" alt="" loading="lazy">
        </button>
        <div class="mq-drawer-photo-meta">
          <div class="mq-photo-status-row">
            <span class="mq-photo-verify ${p.faceVerified ? 'ok' : 'warn'}">${p.faceVerified ? `真人✓ ${p.verifyScore || ''}` : '待核验'}</span>
            <span class="mq-photo-index">照片 ${idx + 1}</span>
          </div>
          <label class="mq-photo-control mq-photo-verify-edit">
            <span>真人验证</span>
            <select class="mq-select mq-photo-face-select" data-photo-id="${esc(p.photoId)}" aria-label="真人验证结果">
              <option value="true"${p.faceVerified ? ' selected' : ''}>通过</option>
              <option value="false"${!p.faceVerified ? ' selected' : ''}>未通过/待核验</option>
            </select>
          </label>
          <label class="mq-photo-control">
            <span>颜值类型</span>
            <select class="mq-select mq-photo-type-select" data-photo-id="${esc(p.photoId)}" aria-label="颜值类型">
              <option value="">未标注</option>
              ${typeOpts.map((t) => `<option value="${esc(t)}"${p.appearanceType === t ? ' selected' : ''}>${esc(t)}</option>`).join('')}
            </select>
          </label>
          <input class="mq-input mq-photo-note-input" data-photo-id="${esc(p.photoId)}" maxlength="200" value="${esc(p.verifyNote || '')}" placeholder="验证备注，可选">
          <div class="mq-photo-action-row">
            <button type="button" class="mq-row-btn mq-photo-save-btn drawer-photo-tag-save" data-photo-id="${esc(p.photoId)}">保存</button>
            <button type="button" class="mq-row-btn mq-row-btn-danger mq-photo-delete-btn drawer-photo-del" data-photo-id="${esc(p.photoId)}">删除</button>
          </div>
        </div>
      </div>`).join('')}</div>`;
  }

  async function refreshDrawerPhotos(memberId) {
    const grid = $('drawerPhotoGrid');
    const msg = $('drawerPhotoMsg');
    if (!grid) return;
    try {
      const photos = await MemberAPI.listPhotos(memberId);
      const m = getCachedMember(memberId);
      grid.innerHTML = renderPhotoGrid(photos, m?.profile?.gender);
      bindDrawerPhotoPreview(grid);
      grid.querySelectorAll('.drawer-photo-tag-save').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const photoId = btn.dataset.photoId;
          const sel = grid.querySelector(`.mq-photo-type-select[data-photo-id="${photoId}"]`);
          const faceSel = grid.querySelector(`.mq-photo-face-select[data-photo-id="${photoId}"]`);
          const noteInput = grid.querySelector(`.mq-photo-note-input[data-photo-id="${photoId}"]`);
          const appearanceType = sel?.value || '';
          const faceVerified = faceSel?.value === 'true';
          const verifyNote = noteInput?.value || '';
          btn.disabled = true;
          if (msg) msg.textContent = '保存照片信息中…';
          try {
            await MemberAPI.updatePhotoMeta(memberId, photoId, { appearanceType, faceVerified, verifyNote }, callbacks.getPin());
            if (msg) msg.textContent = appearanceType ? `已保存：${appearanceType}` : '已保存照片信息';
            await refreshDrawerPhotos(memberId);
            const updated = await fetchAdminMember(memberId) || await ensureMember(memberId);
            if (updated && currentId === memberId) {
              memberCache.set(memberId, updated);
              const idx = pageMembers.findIndex((x) => x.memberId === memberId);
              if (idx >= 0) pageMembers[idx] = updated;
              render();
              $('drawerBody').innerHTML = renderDrawerContent(updated, currentDtab || 'photos');
              bindDrawerEvents(updated);
            }
          } catch (e) {
            if (msg) msg.textContent = e.message;
          } finally {
            btn.disabled = false;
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
            await refreshDrawerPhotos(memberId);
            if (msg) msg.textContent = '已删除';
          } catch (e) {
            if (msg) msg.textContent = e.message;
          }
        });
      });
    } catch (e) {
      grid.innerHTML = `<p class="error">${esc(e.message)}</p>`;
    }
  }

  async function uploadDrawerPhotos(memberId, fileList) {
    const msg = $('drawerPhotoMsg');
    const files = Array.from(fileList || []).filter((f) => f && f.size > 0);
    if (!files.length) return;
    if (msg) msg.textContent = '上传中…';
    try {
      await MemberAPI.uploadPhotos(memberId, files, callbacks.getPin());
      if (msg) msg.textContent = '上传成功 ✓';
      await refreshDrawerPhotos(memberId);
    } catch (e) {
      if (msg) msg.textContent = e.message;
    }
  }

  function bindPhotoTab(memberId) {
    refreshDrawerPhotos(memberId);
    const onPick = (e) => {
      const input = e.target;
      uploadDrawerPhotos(memberId, input.files);
      input.value = '';
    };
    $('drawerPhotoCamera')?.addEventListener('change', onPick);
    $('drawerPhotoAlbum')?.addEventListener('change', onPick);
  }

  async function bindDatesTab(memberId) {
    const el = $('drawerDatesList');
    if (!el) return;
    try {
      const data = await ManageAPI.listMemberDates(memberId, 20);
      const dates = data.dates || [];
      if (!dates.length) {
        el.innerHTML = '<p class="hint">暂无约会记录</p>';
        return;
      }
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
    } catch (e) {
      el.innerHTML = `<p class="error">${esc(e.message)}</p>`;
    }
  }

  async function loadDrawerAdminInsights(memberId) {
    const el = $('drawerAdminInsights');
    if (!el || el.dataset.loaded === '1') return;
    try {
      const data = await ManageAPI.getMemberInsights(memberId);
      if (data.error) {
        el.innerHTML = `<p class="error">${esc(data.error)}</p>`;
        return;
      }
      el.innerHTML = window.AssessmentView
        ? AssessmentView.renderAdminInsightsHtml(data.insights, esc)
        : `<pre class="hint">${esc(JSON.stringify(data.insights, null, 2))}</pre>`;
      el.dataset.loaded = '1';
    } catch (e) {
      el.innerHTML = `<p class="error">${esc(e.message)}</p>`;
    }
  }

  async function loadDrawerSuggestions(memberId) {
    const el = $('drawerSuggestPreview');
    if (!el) return;
    try {
      const data = await ManageAPI.suggestMatches(memberId, 5);
      if (data.error) {
        el.innerHTML = `<p class="error">${esc(data.error)}</p>`;
        return;
      }
      const suggestions = data.suggestions || [];
      if (!suggestions.length) {
        el.innerHTML = `<p class="hint">暂无合适匹配对象，可补充资料或放宽条件</p>
          <button type="button" class="btn-secondary drawer-open-full-match" style="margin-top:8px;width:100%">前往匹配页</button>`;
        el.querySelector('.drawer-open-full-match')?.addEventListener('click', () => {
          closeDrawer();
          callbacks.openMatch?.(memberId);
        });
        return;
      }
      const tName = data.target?.profile?.name || memberId;
      el.innerHTML = `<div class="mq-drawer-suggest-head">
          <p class="hint">为 <strong>${esc(tName)}</strong> 推荐 Top ${suggestions.length}</p>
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
      el.querySelectorAll('.drawer-open-full-match').forEach((btn) => {
        btn.addEventListener('click', () => {
          closeDrawer();
          callbacks.openMatch?.(memberId);
        });
      });
    } catch (e) {
      el.innerHTML = `<p class="error">${esc(e.message)}</p>`;
    }
  }

  function refreshDrawer(m) {
    if (!currentId || !m) return;
    const p = m.profile || {};
    $('drawerName').textContent = p.name || '—';
    const contactParts = [p.phone, p.wechat].filter(Boolean);
    $('drawerSub').textContent = `${p.gender || '—'} · ${m.age ?? '—'}岁 · ${p.city || '—'}${contactParts.length ? ` · ${contactParts.join(' / ')}` : ''}`;
    $('drawerBadges').innerHTML = `
      <span class="mq-status-pill ${m.expired ? 'expired' : 'active'}">${m.expired ? '已过期' : '有效'}</span>
      <span class="mq-follow-tag ${followClass(m.meta?.followStatus || '新登记')}">${esc(m.meta?.followStatus || '新登记')}</span>
      <span class="mq-complete ${completeClass(memberCompleteness(m))}">资料 ${memberCompleteness(m)}%</span>`;
    $('drawerBody').innerHTML = renderDrawerContent(m, currentDtab);
    const editLink = $('drawerEdit');
    if (editLink) editLink.href = memberEditHref(m.memberId);
    bindDrawerEvents(m);
  }

  async function ensureMember(id) {
    let m = getCachedMember(id);
    if (m && !needsAdminEnrich(m)) return m;
    const admin = await fetchAdminMember(id);
    if (admin) {
      cacheMembers([admin]);
      return admin;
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
    const m = getCachedMember(id);
    if (!m) {
      ensureMember(id).then((found) => { if (found) openDrawer(id, tab); });
      return;
    }
    currentId = id;
    currentDtab = tab;
    const insightsEl = document.getElementById('drawerAdminInsights');
    if (insightsEl) {
      insightsEl.removeAttribute('data-loaded');
    }
    const p = m.profile || {};
    $('drawerName').textContent = p.name || '—';
    const contactParts = [p.phone, p.wechat].filter(Boolean);
    $('drawerSub').textContent = `${p.gender || '—'} · ${m.age ?? '—'}岁 · ${p.city || '—'}${contactParts.length ? ` · ${contactParts.join(' / ')}` : ''}`;
    $('drawerBadges').innerHTML = `
      <span class="mq-status-pill ${m.expired ? 'expired' : 'active'}">${m.expired ? '已过期' : '有效'}</span>
      <span class="mq-follow-tag ${followClass(m.meta?.followStatus || '新登记')}">${esc(m.meta?.followStatus || '新登记')}</span>
      <span class="mq-complete ${completeClass(memberCompleteness(m))}">资料 ${memberCompleteness(m)}%</span>`;
    document.querySelectorAll('.mq-drawer-tabs button').forEach(b => b.classList.toggle('on', b.dataset.dtab === tab));
    $('drawerBody').innerHTML = renderDrawerContent(m, tab);
    const editLink = $('drawerEdit');
    if (editLink) editLink.href = memberEditHref(id);
    bindDrawerEvents(m);
    lockMemberPanel();
    const backdrop = $('drawerBackdrop');
    backdrop.classList.remove('hidden');
    backdrop.setAttribute('aria-hidden', 'false');
    $('memberDrawer')?.classList.remove('hidden');
    $('memberDrawer')?.setAttribute('aria-hidden', 'false');
    const drawerBody = $('drawerBody');
    if (drawerBody) drawerBody.scrollTop = 0;
  }

  function closeDrawer() {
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
    if (Number.isNaN(form.total) || form.total < 0) return alert('请填写有效的约会配额（≥0）');
    if (Number.isNaN(form.used) || form.used < 0) return alert('请填写有效的已安排次数（≥0）');
    if (form.used > form.total) return alert('已安排次数不能超过约会配额');
    btn.disabled = true;
    btn.textContent = '保存中…';
    try {
      await ManageAPI.updateMember(memberId, {
        tier: form.tier,
        planType: form.planType,
        expiresAt: form.expiresAt,
        dateQuotaTotal: form.total,
        dateQuotaUsed: form.used,
        applyPlanPreset: !!($('drawerApplyPlanPreset')?.checked && form.planType),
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

  async function saveDrawerProfileReview(memberId, status) {
    const buttons = document.querySelectorAll('.mq-profile-review-action');
    buttons.forEach((b) => { b.disabled = true; });
    try {
      const result = await ManageAPI.reviewMemberProfile(memberId, { status: 'approved' });
      if (result.member) {
        memberCache.set(memberId, result.member);
        currentDtab = 'profile';
        $('drawerBody').innerHTML = renderDrawerContent(result.member, 'profile');
        bindDrawerEvents(result.member);
      }
    } catch (e) {
      alert(e.message || '资料审核保存失败');
    } finally {
      buttons.forEach((b) => { b.disabled = false; });
    }
  }

  function bindDrawerEvents(m) {
    document.querySelectorAll('.mq-drawer-tabs button').forEach(btn => {
      btn.onclick = () => {
        currentDtab = btn.dataset.dtab;
        document.querySelectorAll('.mq-drawer-tabs button').forEach(b => b.classList.toggle('on', b === btn));
        const fresh = getCachedMember(m.memberId) || m;
        $('drawerBody').innerHTML = renderDrawerContent(fresh, currentDtab);
        const drawerBody = $('drawerBody');
        if (drawerBody) drawerBody.scrollTop = 0;
        bindDrawerEvents(fresh);
      };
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
    $('drawerBody').querySelectorAll('.mq-profile-review-action').forEach((btn) => {
      btn.addEventListener('click', () => saveDrawerProfileReview(m.memberId, btn.dataset.status));
    });
    if (currentDtab === 'follow') bindFollowSave(m.memberId);
    if (currentDtab === 'photos') bindPhotoTab(m.memberId);
    if (currentDtab === 'dates') bindDatesTab(m.memberId);
    if (currentDtab === 'assessment') {
      loadDrawerAdminInsights(m.memberId);
      AssessmentView?.paintAssessmentRadar?.($('drawerBody'), m.assessment?.dimensions);
    }
    if (currentDtab === 'suggestions') loadDrawerSuggestions(m.memberId);

    $('drawerSaveMemberBenefits') && ($('drawerSaveMemberBenefits').onclick = () => saveDrawerMemberBenefits(m.memberId));
    $('drawerPlanType')?.addEventListener('change', applyDrawerPlanPresetPreview);
    $('drawerMemberTier')?.addEventListener('change', syncDrawerTierDefaultQuota);
    $('drawerExpiryDate')?.addEventListener('change', updateDrawerBenefitsPreview);
    $('drawerApplyPlanPreset')?.addEventListener('change', () => {
      if ($('drawerApplyPlanPreset')?.checked) applyDrawerPlanPresetPreview();
      else syncDrawerTierDefaultQuota();
    });

    const quotaTotal = $('drawerQuotaTotal');
    const quotaUsed = $('drawerQuotaUsed');
    if (quotaTotal) quotaTotal.oninput = updateDrawerQuotaHint;
    if (quotaUsed) quotaUsed.oninput = updateDrawerQuotaHint;

    const matchBtn = $('drawerMatch');
    if (matchBtn) {
      matchBtn.onclick = () => {
        const memberId = m.memberId;
        closeDrawer();
        callbacks.openMatch?.(memberId);
      };
    }
  }

  function bindFollowSave(memberId) {
    const btn = $('drawerSaveFollow');
    if (!btn) return;
    btn.onclick = async () => {
      const content = $('drawerLogContent')?.value.trim();
      const notes = $('drawerAdminNotes')?.value.trim();
      const followStatus = $('drawerFollowStatus')?.value;
      const logType = $('drawerLogType')?.value;
      try {
        if (content) {
          await ManageAPI.addFollowLog(memberId, { type: logType, content, followStatus });
          if (notes) await ManageAPI.updateMember(memberId, { adminNotes: notes });
        } else {
          await ManageAPI.updateMember(memberId, {
            adminNotes: notes,
            followStatus,
            logContent: notes ? '更新备注' : '',
            logType: '备注',
          });
        }
        await reload();
        const m = getCachedMember(memberId);
        if (m) {
          currentDtab = 'follow';
          $('drawerBody').innerHTML = renderDrawerContent(m, 'follow');
          bindFollowSave(memberId);
        }
      } catch (e) { alert(e.message); }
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
        if (pin) {
          const data = await MemberAPI.listMembers(pin, { q: currentId, pageSize: 5, page: 1 });
          m = (data.members || []).find((x) => x.memberId === currentId) || null;
        }
      }
      if (m) {
        cacheMembers([m]);
        refreshDrawer(m);
      }
    } catch (_) {}
  }

  function setChipFilter(chipName) {
    activeChip = chipName || 'all';
    document.querySelectorAll('#poolChips .mq-chip-filter').forEach((c) => {
      c.classList.toggle('on', c.dataset.chip === activeChip);
    });
    applyFilters();
  }

  function clearFilters() {
    activeChip = 'all';
    document.querySelectorAll('#poolChips .mq-chip-filter').forEach(c => c.classList.toggle('on', c.dataset.chip === 'all'));
    ['mSearch', 'fCity', 'fAgeMin', 'fAgeMax'].forEach(id => { if ($(id)) $(id).value = ''; });
    ['mStatus', 'mGender', 'mFollow', 'fEducation', 'fIncome', 'fSource', 'fSeeking', 'fComplete', 'fTier'].forEach(id => {
      if ($(id)) $(id).value = '';
    });
    if ($('poolSort')) $('poolSort').value = 'newest';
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
      await ManageAPI.exportMembers({ format: 'csv', download: true });
    } catch (e) {
      alert(e.message || '导出失败');
    }
  }

  function init(cbs) {
    callbacks = cbs;

    document.querySelectorAll('#poolChips .mq-chip-filter').forEach(chip => {
      chip.addEventListener('click', () => {
        activeChip = chip.dataset.chip;
        document.querySelectorAll('#poolChips .mq-chip-filter').forEach(c => c.classList.toggle('on', c === chip));
        applyFilters();
      });
    });

    ['fCity', 'fAgeMin', 'fAgeMax'].forEach(id => {
      $(id)?.addEventListener('input', () => applyFilters());
    });
    $('mSearch')?.addEventListener('input', () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => applyFilters(), 300);
    });
    ['mStatus', 'mGender', 'mFollow', 'fEducation', 'fIncome', 'fSource', 'fSeeking', 'fComplete', 'fTier', 'poolSort'].forEach(id => {
      $(id)?.addEventListener('change', applyFilters);
    });

    ensureMemberSystemOpts();

    $('btnClearPoolFilter')?.addEventListener('click', clearFilters);
    $('btnRefreshMembers')?.addEventListener('click', reload);
    $('btnExportSelected')?.addEventListener('click', () => {
      const list = [...selectedIds].map((id) => memberCache.get(id)).filter(Boolean);
      exportMembersList(list, '选中');
    });
    $('btnExportPage')?.addEventListener('click', () => {
      exportMembersList(pageMembers, '当前页');
    });
    $('btnExportAll')?.addEventListener('click', exportAllMembers);
    $('poolSelectAll')?.addEventListener('change', (e) => {
      pageMembers.forEach(m => {
        if (e.target.checked) selectedIds.add(m.memberId);
        else selectedIds.delete(m.memberId);
      });
      render();
    });

    $('poolPageSize')?.addEventListener('change', () => applyFilters());

    document.querySelectorAll('.mq-view-toggle button').forEach(btn => {
      btn.addEventListener('click', () => {
        viewMode = btn.dataset.view;
        document.querySelectorAll('.mq-view-toggle button').forEach(b => b.classList.toggle('on', b === btn));
        render();
      });
    });

    $('btnToggleAdv')?.addEventListener('click', () => {
      $('advFilter').open = !$('advFilter').open;
    });

    $('drawerClose')?.addEventListener('click', closeDrawer);
    $('drawerBackdrop')?.addEventListener('click', (e) => {
      if (e.target === $('drawerBackdrop')) closeDrawer();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (isPhotoLightboxOpen()) return;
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
  };
})();
