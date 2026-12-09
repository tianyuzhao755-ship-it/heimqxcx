(function () {
  const pinGate = document.getElementById('pinGate');
  const adminMain = document.getElementById('adminMain');
  const pinInput = document.getElementById('pinInput');
  const pinError = document.getElementById('pinError');
  const activityTableBody = document.getElementById('activityTableBody');
  const listSummary = document.getElementById('listSummary');
  const editDrawer = document.getElementById('editDrawer');
  const editDrawerBackdrop = document.getElementById('editDrawerBackdrop');
  const editorTitle = document.getElementById('editorTitle');
  const editorSub = document.getElementById('editorSub');
  const editorError = document.getElementById('editorError');
  const drawerPendingBanner = document.getElementById('drawerPendingBanner');
  const registrationsPanel = document.getElementById('registrationsPanel');
  const regTableBody = document.getElementById('regTableBody');
  const searchInput = document.getElementById('searchInput');
  const statusFilter = document.getElementById('statusFilter');
  const categoryFilter = document.getElementById('categoryFilter');
  const editCategory = document.getElementById('editCategory');
  const editCover = document.getElementById('editCover');
  const coverGalleryGrid = document.getElementById('coverGalleryGrid');
  const coverGalleryEmpty = document.getElementById('coverGalleryEmpty');
  const btnDelete = document.getElementById('btnDelete');
  const btnDrawerReject = document.getElementById('btnDrawerReject');
  const btnDrawerSave = document.getElementById('btnDrawerSave');
  const btnDrawerApprove = document.getElementById('btnDrawerApprove');
  const btnDrawerSaveApprove = document.getElementById('btnDrawerSaveApprove');
  const btnDrawerCreate = document.getElementById('btnDrawerCreate');
  const drawerFoot = document.getElementById('drawerFoot');
  const pendingList = document.getElementById('pendingList');
  const pendingTabCount = document.getElementById('pendingTabCount');
  const pendingSummary = document.getElementById('pendingSummary');
  const pendingSearchInput = document.getElementById('pendingSearchInput');
  const btnApproveAll = document.getElementById('btnApproveAll');
  const statPendingCard = document.getElementById('statPendingCard');
  const saMainTabs = document.getElementById('saMainTabs');
  const panelSaAll = document.getElementById('panelSaAll');
  const panelSaPending = document.getElementById('panelSaPending');
  const panelSaHosts = document.getElementById('panelSaHosts');
  const hostTableBody = document.getElementById('hostTableBody');
  const hostListSummary = document.getElementById('hostListSummary');
  const hostListLoading = document.getElementById('hostListLoading');
  const hostSearchInput = document.getElementById('hostSearchInput');
  const hostStatusFilter = document.getElementById('hostStatusFilter');
  const hostAddNote = document.getElementById('hostAddNote');
  const hostAddError = document.getElementById('hostAddError');
  const hostPagination = document.getElementById('hostPagination');
  const hostPageInfo = document.getElementById('hostPageInfo');
  const btnHostPrev = document.getElementById('btnHostPrev');
  const btnHostNext = document.getElementById('btnHostNext');
  const addHostBackdrop = document.getElementById('addHostBackdrop');
  const addHostModal = document.getElementById('addHostModal');
  const hostMemberSearch = document.getElementById('hostMemberSearch');
  const hostMemberPickList = document.getElementById('hostMemberPickList');
  const hostSelectedBox = document.getElementById('hostSelectedBox');
  const hostSelectedCard = document.getElementById('hostSelectedCard');
  const btnConfirmAddHost = document.getElementById('btnConfirmAddHost');
  const regCountBadge = document.getElementById('regCountBadge');
  const saToast = document.getElementById('saToast');
  const cardGrid = document.getElementById('cardGrid');
  const tableWrap = document.getElementById('tableWrap');
  const statTotal = document.getElementById('statTotal');
  const statPending = document.getElementById('statPending');
  const statToday = document.getElementById('statToday');
  const statRegs = document.getElementById('statRegs');
  const timeChips = document.getElementById('timeChips');
  const drawerTabs = document.getElementById('drawerTabs');
  const feedList = document.getElementById('feedList');
  const albumGrid = document.getElementById('albumGrid');
  const albumUpload = document.getElementById('albumUpload');
  const albumUploadHint = document.getElementById('albumUploadHint');
  const coverUploadHint = document.getElementById('coverUploadHint');
  const hostCard = document.getElementById('hostCard');
  const saLightbox = document.getElementById('saLightbox');
  const saLightboxImg = document.getElementById('saLightboxImg');
  const saLightboxClose = document.getElementById('saLightboxClose');
  const saLightboxPrev = document.getElementById('saLightboxPrev');
  const saLightboxNext = document.getElementById('saLightboxNext');
  const saLightboxCounter = document.getElementById('saLightboxCounter');
  const saLightboxSetCover = document.getElementById('saLightboxSetCover');
  const btnViewCards = document.getElementById('btnViewCards');
  const btnViewTable = document.getElementById('btnViewTable');
  const listLoading = document.getElementById('listLoading');
  const activityPagination = document.getElementById('activityPagination');
  const activityPageInfo = document.getElementById('activityPageInfo');
  const btnActivityPrev = document.getElementById('btnActivityPrev');
  const btnActivityNext = document.getElementById('btnActivityNext');
  const pageSizeSelect = document.getElementById('pageSizeSelect');
  const pendingLoading = document.getElementById('pendingLoading');
  const pendingPagination = document.getElementById('pendingPagination');
  const pendingPageInfo = document.getElementById('pendingPageInfo');
  const btnPendingPrev = document.getElementById('btnPendingPrev');
  const btnPendingNext = document.getElementById('btnPendingNext');

  let activities = [];
  let pendingActivities = [];
  let hostRows = [];
  let mainTab = 'all';
  let pendingSearchTimer = null;
  let listSearchTimer = null;
  let hostSearchTimer = null;
  let editingId = null;
  let editingActivity = null;
  let creating = false;
  let categories = [];
  let pendingCoverFiles = [];
  let drawerOpen = false;
  let toastTimer = null;
  let busy = false;
  let selectedWhen = '';
  let hostPage = 1;
  let hostPageSize = 20;
  let hostTotal = 0;
  let hostTotalPages = 1;
  let hostMemberSearchTimer = null;
  let hostPickMembers = [];
  let selectedHostMember = null;
  let viewMode = 'table';
  let selectedCoverKey = null;
  let lightboxUrls = [];
  let lightboxMeta = [];
  let lightboxIndex = 0;
  let lightboxMode = ''; // 'cover' | 'album'
  let listTotal = 0;
  let currentPage = 1;
  let pageSize = 20;
  let totalPages = 1;
  let pendingPage = 1;
  let pendingPageSize = 20;
  let pendingTotal = 0;
  let pendingTotalPages = 1;
  let listLoadingOn = false;
  let publicVisibleCount = null;

  const STATUS_LABELS = {
    draft: '草稿',
    cancelled: '已取消',
    pending_review: '待审核',
    upcoming: '即将开始',
    ongoing: '进行中',
    ended: '精彩回顾',
    open: '即将开始',
    closed: '精彩回顾',
  };

  const editParticipationType = document.getElementById('editParticipationType');
  const editEntryCode = document.getElementById('editEntryCode');
  const editEntryEnabled = document.getElementById('editEntryEnabled');
  const editVoteTitle = document.getElementById('editVoteTitle');
  const editVoteDesc = document.getElementById('editVoteDesc');
  const editVoteMulti = document.getElementById('editVoteMulti');
  const editVoteMax = document.getElementById('editVoteMax');
  const editVoteAllowChange = document.getElementById('editVoteAllowChange');
  const editVoteShowResults = document.getElementById('editVoteShowResults');
  const voteEditor = document.getElementById('voteEditor');
  const voteOptionList = document.getElementById('voteOptionList');
  const adminEntryCode = document.getElementById('adminEntryCode');
  const adminVoteResults = document.getElementById('adminVoteResults');
  const adminParticipants = document.getElementById('adminParticipants');
  const adminVoters = document.getElementById('adminVoters');
  const adminParticipantCount = document.getElementById('adminParticipantCount');
  const adminVoterCount = document.getElementById('adminVoterCount');
  const btnAdminToggleEntry = document.getElementById('btnAdminToggleEntry');

  let voteOptions = [];
  let currentVoteAdmin = null;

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
      month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    });
  }

  function formatPublishTime(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleString('zh-CN', {
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    });
  }

  function toLocalInputValue(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function fromLocalInputValue(raw) {
    if (!raw) return null;
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) return null;
    return d.toISOString();
  }

  function isPendingReview(activity) {
    return activity?.status === 'pending_review';
  }

  function showToast(message, type = 'ok') {
    if (!saToast) return;
    clearTimeout(toastTimer);
    saToast.textContent = message;
    saToast.className = `sa-toast show ${type}`;
    toastTimer = setTimeout(() => {
      saToast.classList.remove('show');
    }, 2800);
  }

  function setBusy(on) {
    busy = on;
    [
      btnDrawerSave, btnDrawerApprove, btnDrawerSaveApprove, btnDrawerCreate,
      btnDrawerReject, btnDelete, btnApproveAll,
    ].forEach((el) => { if (el) el.disabled = on; });
  }

  function fillCategorySelects(list) {
    categories = list || [];
    const opts = categories.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
    if (editCategory) editCategory.innerHTML = opts;
    if (categoryFilter) {
      categoryFilter.innerHTML = `<option value="">全部分类</option>${categories.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}`;
    }
  }

  function editStatusValue(activity) {
    const s = activity?.status || 'upcoming';
    if (s === 'draft' || s === 'cancelled') return s;
    return 'published';
  }

  function updatePendingChip() {
    const statN = parseInt(statPending?.textContent, 10);
    const n = pendingTotal || (Number.isFinite(statN) ? statN : 0) || pendingActivities.length;
    if (pendingTabCount) pendingTabCount.textContent = String(n);
    if (btnApproveAll) btnApproveAll.hidden = n <= 1;
    if (statPendingCard) statPendingCard.classList.toggle('has-pending', n > 0);
  }

  function setListLoading(on) {
    listLoadingOn = on;
    if (listLoading) listLoading.hidden = !on;
    if (cardGrid) cardGrid.hidden = on || viewMode !== 'cards';
    if (tableWrap) tableWrap.hidden = on || viewMode !== 'table';
  }

  function setPendingLoading(on) {
    if (pendingLoading) pendingLoading.hidden = !on;
    if (pendingList) pendingList.hidden = on;
  }

  function renderActivityPagination() {
    if (!activityPagination) return;
    const show = listTotal > 0;
    activityPagination.hidden = !show;
    if (!show) return;
    const from = (currentPage - 1) * pageSize + 1;
    const to = Math.min(currentPage * pageSize, listTotal);
    if (activityPageInfo) {
      activityPageInfo.textContent = totalPages > 1
        ? `第 ${currentPage} / ${totalPages} 页 · 显示 ${from}–${to} / 共 ${listTotal} 场`
        : `共 ${listTotal} 场活动`;
    }
    if (btnActivityPrev) btnActivityPrev.disabled = currentPage <= 1 || listLoadingOn;
    if (btnActivityNext) btnActivityNext.disabled = currentPage >= totalPages || listLoadingOn;
    if (pageSizeSelect) pageSizeSelect.value = String(pageSize);
  }

  function renderPendingPagination() {
    if (!pendingPagination) return;
    const show = pendingTotal > pendingPageSize;
    pendingPagination.hidden = !show;
    if (!show) return;
    const from = (pendingPage - 1) * pendingPageSize + 1;
    const to = Math.min(pendingPage * pendingPageSize, pendingTotal);
    if (pendingPageInfo) {
      pendingPageInfo.textContent = `第 ${pendingPage} / ${pendingTotalPages} 页 · 显示 ${from}–${to} / 共 ${pendingTotal} 个`;
    }
    if (btnPendingPrev) btnPendingPrev.disabled = pendingPage <= 1;
    if (btnPendingNext) btnPendingNext.disabled = pendingPage >= pendingTotalPages;
  }

  function resetActivityPage() {
    currentPage = 1;
  }

  function switchMainTab(tab) {
    mainTab = tab === 'pending' ? 'pending' : tab === 'hosts' ? 'hosts' : 'all';
    saMainTabs?.querySelectorAll('.mq-tab').forEach((el) => {
      el.classList.toggle('on', el.dataset.tab === mainTab);
    });
    if (panelSaAll) {
      panelSaAll.classList.toggle('on', mainTab === 'all');
      panelSaAll.hidden = mainTab !== 'all';
    }
    if (panelSaPending) {
      panelSaPending.classList.toggle('on', mainTab === 'pending');
      panelSaPending.hidden = mainTab !== 'pending';
    }
    if (panelSaHosts) {
      panelSaHosts.classList.toggle('on', mainTab === 'hosts');
      panelSaHosts.hidden = mainTab !== 'hosts';
    }
    if (mainTab === 'pending') renderPendingReviews();
    if (mainTab === 'hosts') loadHosts();
  }

  function maskPhone(phone) {
    const s = String(phone || '').replace(/\D/g, '');
    if (/^1\d{10}$/.test(s)) return `${s.slice(0, 3)}****${s.slice(7)}`;
    return s || '—';
  }

  function renderHostPagination() {
    hostTotalPages = Math.max(1, Math.ceil((hostTotal || 0) / hostPageSize));
    if (hostPageInfo) {
      hostPageInfo.textContent = `第 ${hostPage} / ${hostTotalPages} 页 · 共 ${hostTotal} 人`;
    }
    if (hostPagination) hostPagination.hidden = hostTotal <= hostPageSize && hostPage <= 1;
    if (btnHostPrev) btnHostPrev.disabled = hostPage <= 1;
    if (btnHostNext) btnHostNext.disabled = hostPage >= hostTotalPages;
  }

  function renderHosts() {
    if (!hostTableBody) return;
    const list = hostRows || [];
    if (hostListSummary) {
      const stats = window.__saHostStats || {};
      hostListSummary.textContent = list.length
        ? `本页 ${list.length} 人 · 已开通 ${stats.active ?? '—'} · 已停用 ${stats.disabled ?? '—'}`
        : '暂无主理人，请上方添加开通后即可在小程序发起活动';
    }
    renderHostPagination();
    if (!list.length) {
      hostTableBody.innerHTML = '<tr><td colspan="9" class="hint">暂无主理人</td></tr>';
      return;
    }
    hostTableBody.innerHTML = list.map((h) => {
      const status = h.status === 'disabled' ? 'disabled' : 'active';
      const statusLabel = status === 'active' ? '已开通' : '已停用';
      return `<tr data-member-id="${esc(h.memberId)}">
        <td><strong>${esc(h.displayName || '—')}</strong></td>
        <td>${esc(maskPhone(h.phone))}</td>
        <td style="font-size:0.76rem;color:#666">${esc(h.memberId || '—')}</td>
        <td>${h.activityCount ?? 0}</td>
        <td>${h.pendingCount ?? 0}</td>
        <td>${h.totalParticipants ?? 0}</td>
        <td><span class="sa-host-status ${status}">${statusLabel}</span></td>
        <td>${esc(h.note || '—')}</td>
        <td>
          <div class="sa-admin-actions">
            ${status === 'active'
              ? `<button type="button" class="btn-secondary btn-mini" data-host-action="disable">停用</button>`
              : `<button type="button" class="btn-primary btn-mini" data-host-action="enable">启用</button>`}
            <button type="button" class="btn-secondary btn-mini" data-host-action="remove">移除</button>
          </div>
        </td>
      </tr>`;
    }).join('');
  }

  async function loadHosts() {
    if (hostListLoading) hostListLoading.hidden = false;
    try {
      const data = await ManageAPI.listSocialActivityHosts({
        q: (hostSearchInput?.value || '').trim() || undefined,
        status: hostStatusFilter?.value || undefined,
        page: hostPage,
        pageSize: hostPageSize,
      });
      hostRows = data.hosts || [];
      hostTotal = data.total || 0;
      window.__saHostStats = data.stats || {};
      renderHosts();
    } catch (err) {
      const msg = err.message || '加载失败';
      if (hostListSummary) hostListSummary.textContent = msg;
      if (hostTableBody) {
        hostTableBody.innerHTML = `<tr><td colspan="9" class="hint">${esc(msg)}</td></tr>`;
      }
    } finally {
      if (hostListLoading) hostListLoading.hidden = true;
    }
  }

  function memberInitial(name) {
    const s = String(name || '').trim();
    return s ? s.slice(0, 1) : '?';
  }

  function renderHostPickMember(m, selected) {
    const name = m.name || m.displayName || '未命名';
    const gender = m.gender && m.gender !== '—' ? m.gender : '';
    const phone = m.phoneMasked || m.phone || '—';
    const tier = m.tier || '';
    const city = m.city || m.profile?.city || '';
    const avatar = m.avatarUrl || m.profile?.avatarUrl || '';
    const meta = [gender, phone, city, tier].filter(Boolean).join(' · ');
    return `<button type="button" class="sa-host-pick-item${selected ? ' on' : ''}" data-pick-id="${esc(m.memberId)}">
      <span class="sa-host-pick-avatar">${avatar ? `<img src="${esc(avatar)}" alt="">` : esc(memberInitial(name))}</span>
      <span class="sa-host-pick-body">
        <strong>${esc(name)}</strong>
        <span class="sa-host-pick-meta">${esc(meta || '—')}<br>ID: ${esc(m.memberId || '—')}</span>
      </span>
    </button>`;
  }

  function updateSelectedHostUI() {
    const m = selectedHostMember;
    if (btnConfirmAddHost) btnConfirmAddHost.disabled = !m?.memberId;
    if (!hostSelectedBox || !hostSelectedCard) return;
    if (!m?.memberId) {
      hostSelectedBox.hidden = true;
      hostSelectedCard.innerHTML = '';
      return;
    }
    hostSelectedBox.hidden = false;
    hostSelectedCard.innerHTML = renderHostPickMember(m, true);
  }

  function renderHostPickList(opts = {}) {
    if (!hostMemberPickList) return;
    if (opts.loading) {
      hostMemberPickList.innerHTML = '<p class="hint" style="text-align:center;padding:16px">搜索中…</p>';
      return;
    }
    if (opts.hint) {
      hostMemberPickList.innerHTML = `<p class="hint" style="text-align:center;padding:16px">${esc(opts.hint)}</p>`;
      return;
    }
    const list = hostPickMembers || [];
    if (!list.length) {
      hostMemberPickList.innerHTML = '<p class="hint" style="text-align:center;padding:16px">未找到会员，请换关键词试试</p>';
      return;
    }
    const selectedId = selectedHostMember?.memberId || '';
    hostMemberPickList.innerHTML = list
      .map((m) => renderHostPickMember(m, m.memberId === selectedId))
      .join('');
  }

  function openAddHostModal() {
    selectedHostMember = null;
    hostPickMembers = [];
    if (hostAddError) hostAddError.textContent = '';
    if (hostAddNote) hostAddNote.value = '';
    if (hostMemberSearch) hostMemberSearch.value = '';
    updateSelectedHostUI();
    renderHostPickList({ hint: '输入关键词搜索会员（姓名 / 手机 / 后四位 / 会员ID）' });
    addHostBackdrop?.classList.remove('hidden');
    addHostModal?.classList.remove('hidden');
    setTimeout(() => hostMemberSearch?.focus(), 50);
    loadRecentMembersForPick();
  }

  function closeAddHostModal() {
    addHostBackdrop?.classList.add('hidden');
    addHostModal?.classList.add('hidden');
    selectedHostMember = null;
    hostPickMembers = [];
  }

  async function loadRecentMembersForPick() {
    renderHostPickList({ loading: true });
    try {
      const data = await ManageAPI.searchSocialActivityHostCandidates('', { limit: 20 });
      hostPickMembers = data.members || [];
      renderHostPickList({
        hint: hostPickMembers.length ? undefined : '暂无会员，请搜索',
      });
    } catch (err) {
      renderHostPickList({ hint: err.message || '输入关键词搜索会员' });
    }
  }

  async function searchHostMembers(q) {
    const query = String(q || '').trim();
    renderHostPickList({ loading: true });
    try {
      const data = await ManageAPI.searchSocialActivityHostCandidates(query, { limit: 30 });
      hostPickMembers = data.members || [];
      renderHostPickList({
        hint: hostPickMembers.length ? undefined : (query ? '未找到会员，请换关键词试试' : '暂无会员，请搜索'),
      });
    } catch (err) {
      renderHostPickList({ hint: err.message || '搜索失败' });
    }
  }

  function selectHostMember(memberId) {
    const m = hostPickMembers.find((x) => x.memberId === memberId);
    if (!m) return;
    selectedHostMember = m;
    updateSelectedHostUI();
    renderHostPickList();
  }

  async function confirmAddHost() {
    if (hostAddError) hostAddError.textContent = '';
    const m = selectedHostMember;
    if (!m?.memberId) {
      if (hostAddError) hostAddError.textContent = '请先选择一位会员';
      return;
    }
    if (btnConfirmAddHost) btnConfirmAddHost.disabled = true;
    try {
      await ManageAPI.addSocialActivityHost({
        memberId: m.memberId,
        displayName: m.name,
        note: String(hostAddNote?.value || '').trim(),
      });
      showToast(`已开通主理人：${m.name || m.memberId}`);
      closeAddHostModal();
      hostPage = 1;
      await loadHosts();
    } catch (err) {
      if (hostAddError) hostAddError.textContent = err.message || '开通失败';
      if (btnConfirmAddHost) btnConfirmAddHost.disabled = false;
    }
  }

  async function setHostStatus(memberId, status) {
    try {
      await ManageAPI.updateSocialActivityHost(memberId, { status });
      showToast(status === 'active' ? '已启用' : '已停用');
      await loadHosts();
    } catch (err) {
      alert(err.message || '操作失败');
    }
  }

  async function removeHost(memberId) {
    if (!confirm('确定移除该主理人？移除后将无法在小程序发起活动。')) return;
    try {
      await ManageAPI.removeSocialActivityHost(memberId);
      showToast('已移除');
      await loadHosts();
    } catch (err) {
      alert(err.message || '移除失败');
    }
  }

  function renderReviewCover(activity) {
    if (activity.coverUrl) {
      return `<img src="${esc(activity.coverUrl)}" alt="" loading="lazy">`;
    }
    return '<div class="sa-review-cover-placeholder">📷</div>';
  }

  function renderPendingReviews() {
    const list = pendingActivities || [];
    updatePendingChip();
    renderPendingPagination();
    if (!pendingList) return;
    const q = (pendingSearchInput?.value || '').trim();
    if (pendingSummary) {
      pendingSummary.textContent = pendingTotal
        ? (q
          ? `匹配 ${list.length} / 共 ${pendingTotal} 个待审核`
          : `共 ${pendingTotal} 个待审核 · 点击卡片查看详情，「通过」将立即上架`)
        : '暂无待审核活动';
    }
    if (!list.length) {
      pendingList.innerHTML = pendingTotal
        ? '<p class="hint" style="text-align:center;padding:24px">没有匹配的待审核活动</p>'
        : '<p class="hint" style="text-align:center;padding:24px">暂无待审核活动</p>';
      return;
    }
    pendingList.innerHTML = list.map((a) => `
      <article class="sa-review-card" data-id="${esc(a.activityId)}" tabindex="0" role="button" aria-label="查看 ${esc(a.title)}">
        <div class="sa-review-card-inner">
          <div class="sa-review-cover">${renderReviewCover(a)}</div>
          <div class="sa-review-body">
            <h3>${esc(a.title)}</h3>
            <div class="sa-review-meta">
              发布：${esc(formatPublishTime(a.createdAt))}<br>
              ${esc(a.category || '—')} · 活动 ${esc(formatDateTime(a.startAt))}<br>
              ${esc(a.location || '待定')} · ${esc(a.creatorName || '—')}${a.creatorPhone ? ` ${esc(a.creatorPhone)}` : ''}
            </div>
            ${a.description ? `<div class="sa-review-desc">${esc(a.description)}</div>` : ''}
          </div>
        </div>
        <div class="sa-review-actions">
          <button type="button" class="btn-primary btn-mini btn-approve" data-action="approve">通过</button>
          <button type="button" class="btn-secondary btn-mini btn-reject" data-action="reject">拒绝</button>
          <button type="button" class="btn-secondary btn-mini" data-action="edit">编辑</button>
        </div>
      </article>
    `).join('');

    pendingList.querySelectorAll('.sa-review-card').forEach((card) => {
      card.addEventListener('click', (e) => {
        if (e.target.closest('[data-action]')) return;
        const id = card.dataset.id;
        const item = list.find((a) => a.activityId === id);
        if (item) openEditor(item);
      });
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          const id = card.dataset.id;
          const item = list.find((a) => a.activityId === id);
          if (item) openEditor(item);
        }
      });
    });

    pendingList.querySelectorAll('[data-action="approve"]').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const id = e.target.closest('.sa-review-card').dataset.id;
        await doApprove(id);
      });
    });
    pendingList.querySelectorAll('[data-action="reject"]').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const id = e.target.closest('.sa-review-card').dataset.id;
        await doReject(id);
      });
    });
    pendingList.querySelectorAll('[data-action="edit"]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = e.target.closest('.sa-review-card').dataset.id;
        const item = list.find((a) => a.activityId === id) || activities.find((a) => a.activityId === id);
        if (item) openEditor(item);
      });
    });
  }

  async function loadPendingReviews() {
    setPendingLoading(true);
    try {
      const data = await ManageAPI.listPendingSocialActivities({
        page: pendingPage,
        pageSize: pendingPageSize,
        q: (pendingSearchInput?.value || '').trim() || undefined,
      });
      pendingActivities = data.activities || [];
      pendingTotal = data.total ?? pendingActivities.length;
      pendingTotalPages = data.totalPages || Math.max(1, Math.ceil(pendingTotal / pendingPageSize));
      if (pendingPage > pendingTotalPages) {
        pendingPage = pendingTotalPages;
        return loadPendingReviews();
      }
      renderPendingReviews();
    } catch (err) {
      if (pendingList) {
        pendingList.innerHTML = `<p class="hint" style="text-align:center;padding:24px">${esc(err.message || '加载失败')}</p>`;
      }
      showToast(err.message || '待审核列表加载失败', 'err');
    } finally {
      setPendingLoading(false);
    }
  }

  async function refreshAll() {
    await Promise.all([loadActivities(), loadPendingReviews(), loadStats()]);
  }

  async function loadStats() {
    try {
      const stats = await ManageAPI.getSocialActivityStats();
      if (statTotal) statTotal.textContent = String(stats.totalActivities ?? '—');
      if (statPending) statPending.textContent = String(stats.pendingReview ?? '—');
      if (stats.pendingReview != null) pendingTotal = stats.pendingReview;
      if (statToday) statToday.textContent = String(stats.todayActivities ?? '—');
      if (statRegs) {
        statRegs.textContent = String(
          stats.totalParticipants ?? stats.totalRegistrations ?? '—'
        );
      }
      publicVisibleCount = stats.publicVisibleCount ?? null;
      updatePendingChip();
      updateListSummary();
    } catch (err) {
      if (statTotal) statTotal.textContent = '—';
      if (statPending) statPending.textContent = '—';
      if (statToday) statToday.textContent = '—';
      if (statRegs) statRegs.textContent = '—';
      showToast(err.message || '统计数据加载失败', 'err');
    }
  }

  function updateListSummary() {
    if (!listSummary) return;
    if (!listTotal) {
      listSummary.textContent = '共 0 场活动';
      return;
    }
    const visibleHint =
      publicVisibleCount != null && publicVisibleCount !== listTotal
        ? ` · 小程序可见 ${publicVisibleCount} 场`
        : '';
    const from = (currentPage - 1) * pageSize + 1;
    const to = Math.min(currentPage * pageSize, listTotal);
    const pageHint = totalPages > 1 ? ` · 当前第 ${currentPage}/${totalPages} 页（${from}–${to}）` : '';
    listSummary.textContent = `共 ${listTotal} 场活动${visibleHint}${pageHint}`;
  }

  function setViewMode(mode) {
    viewMode = mode === 'table' ? 'table' : 'cards';
    if (btnViewCards) btnViewCards.classList.toggle('on', viewMode === 'cards');
    if (btnViewTable) btnViewTable.classList.toggle('on', viewMode === 'table');
    if (cardGrid) cardGrid.hidden = listLoadingOn || viewMode !== 'cards';
    if (tableWrap) tableWrap.hidden = listLoadingOn || viewMode !== 'table';
    renderCardGrid();
  }

  function renderCardGrid() {
    if (!cardGrid || viewMode !== 'cards') return;
    if (!activities.length) {
      cardGrid.innerHTML = '<p class="hint" style="grid-column:1/-1;text-align:center;padding:24px">暂无活动</p>';
      return;
    }
    cardGrid.innerHTML = activities.map((a) => `
      <article class="sa-event-card" data-id="${esc(a.activityId)}">
        <div class="sa-event-card-cover">
          ${a.coverUrl ? `<img src="${esc(a.coverUrl)}" alt="" loading="lazy">` : ''}
          <span class="sa-event-card-tag">${esc(a.category || '活动')}</span>
        </div>
        <div class="sa-event-card-body">
          <h3>${esc(a.title)}</h3>
          <div class="sa-event-card-meta">
            📅 ${esc(formatDateTime(a.startAt))}<br>
            📍 ${esc(a.location || '待定')}<br>
            🎲 ${esc(a.participationLabel || '投票活动')} · 现场码 ${esc(a.entryCode || '—')}
          </div>
          <div class="sa-event-card-foot">
            <span class="sa-status ${esc(a.status)}">${esc(a.statusLabel || STATUS_LABELS[a.status] || a.status)}</span>
            <span>${a.participantCount || 0} 人进场${a.voteCount ? ` · ${a.voteCount} 票` : ''}</span>
          </div>
        </div>
      </article>
    `).join('');
    cardGrid.querySelectorAll('.sa-event-card').forEach((card) => {
      card.addEventListener('click', () => {
        const id = card.dataset.id;
        openEditor(activities.find((x) => x.activityId === id));
      });
    });
  }

  function updateAlbumUploadUi() {
    const canUpload = !!editingId;
    if (albumUpload) albumUpload.disabled = !canUpload;
    if (albumUploadHint) {
      albumUploadHint.textContent = canUpload
        ? '支持 JPG / PNG / WebP，最多 30 张'
        : '请先创建活动后再上传';
    }
    if (coverUploadHint) {
      coverUploadHint.textContent = editingId
        ? '选完即上传；首张为封面'
        : '可先选图预览，创建后自动上传';
    }
  }

  function switchDrawerTab(tab) {
    const next = tab || 'edit';
    if (!editingId && next !== 'edit') {
      showToast('请先创建活动，再管理报名 / 动态 / 活动瞬间', 'err');
      return;
    }
    const panelMap = { edit: 'tabEdit', vote: 'tabVote', regs: 'tabRegs', feed: 'tabFeed', album: 'tabAlbum', host: 'tabHost' };
    document.querySelectorAll('.sa-drawer-tab').forEach((el) => {
      el.classList.toggle('on', el.dataset.tab === next);
    });
    document.querySelectorAll('.sa-tab-panel').forEach((el) => {
      el.classList.toggle('on', el.id === panelMap[next]);
    });
    if (next === 'vote' && editingId) loadVoteAdmin(editingId);
    if (next === 'feed' && editingId) loadFeed(editingId);
    if (next === 'album' && editingId) loadAlbum(editingId);
    if (next === 'host' && editingId) loadHost(editingId);
  }

  async function loadFeed(activityId) {
    if (!feedList) return;
    feedList.innerHTML = '<p class="hint">加载中…</p>';
    try {
      const data = await ManageAPI.getSocialActivityFeed(activityId);
      const items = data.feed || [];
      if (!items.length) {
        feedList.innerHTML = '<p class="hint">暂无动态</p>';
        return;
      }
      feedList.innerHTML = items.map((item) => `
        <div class="sa-feed-item" data-feed-id="${item.id}">
          <div class="sa-feed-item-body">
            <strong>${esc(item.memberName || '煤球君')}</strong>
            <time>${esc(formatDateTime(item.createdAt))}</time>
            <p>${esc(item.content)}</p>
          </div>
          <button type="button" class="btn-secondary btn-mini danger" data-del-feed="${item.id}">删</button>
        </div>
      `).join('');
      feedList.querySelectorAll('[data-del-feed]').forEach((btn) => {
        btn.addEventListener('click', async (e) => {
          e.stopPropagation();
          const fid = btn.getAttribute('data-del-feed');
          if (!window.confirm('确定删除这条动态？')) return;
          try {
            await ManageAPI.deleteSocialFeed(activityId, fid);
            showToast('已删除动态', 'info');
            loadFeed(activityId);
          } catch (err) {
            showToast(err.message || '删除失败', 'err');
          }
        });
      });
    } catch (err) {
      feedList.innerHTML = `<p class="hint">${esc(err.message || '加载失败')}</p>`;
    }
  }

  async function loadAlbum(activityId) {
    if (!albumGrid) return;
    albumGrid.innerHTML = '<p class="hint">加载中…</p>';
    try {
      const data = await ManageAPI.getSocialActivityAlbum(activityId);
      const photos = data.photos || [];
      if (!photos.length) {
        albumGrid.innerHTML = '<p class="hint">暂无活动瞬间，可点击上方按钮上传</p>';
        return;
      }
      albumGrid.innerHTML = photos.map((p, i) => `
        <div class="sa-album-item" data-preview-idx="${i}" title="点击预览">
          <img src="${esc(p.url)}" alt="" loading="lazy">
          <button type="button" class="btn-secondary btn-mini danger" data-del-album="${p.id}">删</button>
        </div>
      `).join('');
      albumGrid.querySelectorAll('[data-preview-idx]').forEach((el) => {
        el.addEventListener('click', (e) => {
          if (e.target.closest('[data-del-album]')) return;
          const idx = parseInt(el.getAttribute('data-preview-idx'), 10) || 0;
          openLightbox(photos.map((p) => ({
            url: p.url,
            index: p.id,
            pending: false,
          })), idx, 'album');
        });
      });
      albumGrid.querySelectorAll('[data-del-album]').forEach((btn) => {
        btn.addEventListener('click', async (e) => {
          e.stopPropagation();
          const aid = btn.getAttribute('data-del-album');
          if (!window.confirm('确定删除这张活动瞬间？')) return;
          try {
            await ManageAPI.deleteSocialAlbum(activityId, aid);
            showToast('已删除', 'info');
            loadAlbum(activityId);
          } catch (err) {
            showToast(err.message || '删除失败', 'err');
          }
        });
      });
    } catch (err) {
      albumGrid.innerHTML = `<p class="hint">${esc(err.message || '加载失败')}</p>`;
    }
  }

  async function loadHost(activityId) {
    if (!hostCard) return;
    hostCard.innerHTML = '<p class="hint">加载中…</p>';
    try {
      const data = await ManageAPI.getSocialActivityHost(activityId);
      const host = data.host;
      if (!host) {
        hostCard.innerHTML = '<p class="hint">暂无主理人信息</p>';
        return;
      }
      hostCard.innerHTML = `
        <h4>${esc(host.name)} <small style="color:#888;font-weight:600">${esc(host.hostTag || '')}</small></h4>
        <p>${esc(host.city || '')} · 已办 ${host.activityCount || 0} 场 · 累计 ${host.totalParticipants || 0} 人参与</p>
        ${host.bio ? `<p style="margin-top:8px">${esc(host.bio)}</p>` : ''}
        ${host.memberId ? `<p style="margin-top:8px;font-size:0.76rem;color:#888">ID: ${esc(host.memberId)}</p>` : ''}
      `;
    } catch (err) {
      hostCard.innerHTML = `<p class="hint">${esc(err.message || '加载失败')}</p>`;
    }
  }

  function galleryItemsFromActivity(activity, pendingUrls = []) {
    let saved = [];
    if (activity?.imageItems?.length) {
      saved = activity.imageItems.map((item) => ({
        index: item.index,
        url: item.url,
        pending: false,
      }));
    } else {
      const urls = activity?.imageUrls?.length
        ? activity.imageUrls
        : (activity?.coverUrl ? [activity.coverUrl] : []);
      saved = urls.map((url, i) => ({
        index: i + 1,
        url,
        pending: false,
      }));
    }
    return saved.concat(pendingUrls || []);
  }

  function itemKey(item) {
    return item.pending ? `pending:${item.index}` : `saved:${item.index}`;
  }

  function renderLightboxFrame() {
    if (!saLightboxImg || !lightboxMeta.length) return;
    const cur = lightboxMeta[lightboxIndex];
    saLightboxImg.src = cur.url;
    if (saLightboxCounter) {
      saLightboxCounter.textContent = `${lightboxIndex + 1} / ${lightboxMeta.length}`;
    }
    if (saLightboxPrev) saLightboxPrev.disabled = lightboxMeta.length <= 1 || lightboxIndex <= 0;
    if (saLightboxNext) {
      saLightboxNext.disabled = lightboxMeta.length <= 1 || lightboxIndex >= lightboxMeta.length - 1;
    }
    if (saLightboxSetCover) {
      const showSet = lightboxMode === 'cover'
        && !!cur
        && lightboxIndex > 0
        && (cur.pending || !!editingId);
      saLightboxSetCover.hidden = !showSet;
    }
  }

  function openLightbox(items, startIndex, mode) {
    lightboxMeta = (items || []).filter((x) => x && x.url);
    if (!lightboxMeta.length || !saLightbox) return;
    lightboxMode = mode || 'cover';
    lightboxIndex = Math.max(0, Math.min(startIndex || 0, lightboxMeta.length - 1));
    lightboxUrls = lightboxMeta.map((x) => x.url);
    saLightbox.hidden = false;
    renderLightboxFrame();
  }

  function closeLightbox() {
    if (!saLightbox) return;
    saLightbox.hidden = true;
    lightboxMeta = [];
    lightboxUrls = [];
    lightboxIndex = 0;
    lightboxMode = '';
    if (saLightboxImg) saLightboxImg.removeAttribute('src');
  }

  function stepLightbox(delta) {
    if (!lightboxMeta.length) return;
    lightboxIndex = Math.max(0, Math.min(lightboxIndex + delta, lightboxMeta.length - 1));
    renderLightboxFrame();
  }

  async function setCoverFromItem(item) {
    if (!item) return;
    if (item.pending) {
      const raw = String(item.index || '');
      const m = raw.match(/^pending-(\d+)$/);
      const idx = m ? parseInt(m[1], 10) : -1;
      if (idx < 0 || idx >= pendingCoverFiles.length) return;
      const [file] = pendingCoverFiles.splice(idx, 1);
      pendingCoverFiles.unshift(file);
      const pendingUrls = pendingCoverFiles.map((file2, i) => ({
        index: `pending-${i}`,
        url: URL.createObjectURL(file2),
        pending: true,
      }));
      selectedCoverKey = 'pending:pending-0';
      renderCoverGallery(editingActivity, pendingUrls);
      showToast('已设为封面（创建后生效）', 'info');
      closeLightbox();
      return;
    }
    if (!editingId) return;
    setBusy(true);
    try {
      const result = await ManageAPI.setSocialActivityCover(editingId, item.index);
      if (result.activity) {
        editingActivity = result.activity;
        selectedCoverKey = `saved:${result.activity.imageItems?.[0]?.index || 1}`;
        renderCoverGallery(result.activity);
      }
      showToast('已设为封面', 'info');
      closeLightbox();
    } catch (err) {
      showToast(err.message || '设置封面失败', 'err');
    } finally {
      setBusy(false);
    }
  }

  function renderCoverGallery(activity, pendingUrls = []) {
    if (!coverGalleryGrid) return;
    const items = galleryItemsFromActivity(activity, pendingUrls);
    if (coverGalleryEmpty) coverGalleryEmpty.hidden = items.length > 0;
    if (!items.length) {
      coverGalleryGrid.innerHTML = '';
      selectedCoverKey = null;
      return;
    }
    if (!selectedCoverKey || !items.some((it) => itemKey(it) === selectedCoverKey)) {
      selectedCoverKey = itemKey(items[0]);
    }
    coverGalleryGrid.innerHTML = items.map((item, i) => {
      const key = itemKey(item);
      const isCover = i === 0;
      const isSelected = key === selectedCoverKey;
      const canSetCover = !isCover && (!item.pending ? !!editingId : true);
      return `
      <div class="sa-cover-gallery-item${isCover ? ' is-cover' : ''}${isSelected ? ' is-selected' : ''}"
           data-preview-idx="${i}" title="点击预览 / 选择">
        ${isCover ? '<span class="sa-cover-gallery-badge">封面</span>' : ''}
        <img src="${esc(item.url)}${item.pending ? '' : (item.url.includes('?') ? '&' : '?') + 't=' + Date.now()}" alt="">
        ${!item.pending && editingId ? `<button type="button" class="btn-secondary btn-mini sa-cover-gallery-del" data-index="${item.index}">删</button>` : ''}
        <div class="sa-cover-gallery-actions">
          <button type="button" class="btn-secondary btn-mini" data-preview-btn="${i}">预览</button>
          ${canSetCover ? `<button type="button" class="btn-primary btn-mini" data-set-cover="${i}">设为封面</button>` : ''}
        </div>
      </div>`;
    }).join('');

    coverGalleryGrid.querySelectorAll('[data-preview-idx]').forEach((el) => {
      el.addEventListener('click', (e) => {
        if (e.target.closest('button')) return;
        const idx = parseInt(el.getAttribute('data-preview-idx'), 10) || 0;
        selectedCoverKey = itemKey(items[idx]);
        coverGalleryGrid.querySelectorAll('.sa-cover-gallery-item').forEach((node, ni) => {
          node.classList.toggle('is-selected', ni === idx);
        });
        openLightbox(items, idx, 'cover');
      });
    });

    coverGalleryGrid.querySelectorAll('[data-preview-btn]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = parseInt(btn.getAttribute('data-preview-btn'), 10) || 0;
        selectedCoverKey = itemKey(items[idx]);
        coverGalleryGrid.querySelectorAll('.sa-cover-gallery-item').forEach((node, ni) => {
          node.classList.toggle('is-selected', ni === idx);
        });
        openLightbox(items, idx, 'cover');
      });
    });

    coverGalleryGrid.querySelectorAll('[data-set-cover]').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const idx = parseInt(btn.getAttribute('data-set-cover'), 10) || 0;
        await setCoverFromItem(items[idx]);
      });
    });

    coverGalleryGrid.querySelectorAll('[data-index]').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const index = btn.getAttribute('data-index');
        if (!editingId || !index || !window.confirm('确定删除这张图片吗？')) return;
        try {
          setBusy(true);
          const result = await ManageAPI.deleteSocialActivityImage(editingId, index);
          if (result.activity) {
            editingActivity = result.activity;
            renderCoverGallery(result.activity);
          }
          showToast('已删除图片', 'info');
        } catch (err) {
          showToast(err.message || '删除失败', 'err');
        } finally {
          setBusy(false);
        }
      });
    });
  }

  function showCoverPreview(url) {
    renderCoverGallery(url ? { coverUrl: url } : null);
  }

  function openDrawer() {
    if (drawerOpen) return;
    drawerOpen = true;
    editDrawerBackdrop?.classList.remove('hidden');
    editDrawer?.classList.remove('hidden');
    editDrawer?.setAttribute('aria-hidden', 'false');
    window.MqOverlayLock?.acquire();
  }

  function closeDrawer() {
    if (!drawerOpen) return;
    drawerOpen = false;
    closeLightbox();
    editDrawerBackdrop?.classList.add('hidden');
    editDrawer?.classList.add('hidden');
    editDrawer?.setAttribute('aria-hidden', 'true');
    window.MqOverlayLock?.release();
    editingId = null;
    editingActivity = null;
    creating = false;
    pendingCoverFiles = [];
    selectedCoverKey = null;
    editorError.textContent = '';
  }

  function updateDrawerFooter() {
    const pending = !creating && isPendingReview(editingActivity);
    drawerFoot?.classList.toggle('sa-drawer-foot-pending', pending);
    drawerPendingBanner?.classList.toggle('hidden', !pending);

    if (btnDelete) btnDelete.hidden = creating;
    if (btnDrawerReject) btnDrawerReject.hidden = creating || !pending;
    if (btnDrawerApprove) btnDrawerApprove.hidden = creating || !pending;
    if (btnDrawerSaveApprove) btnDrawerSaveApprove.hidden = creating || !pending;
    if (btnDrawerCreate) btnDrawerCreate.hidden = !creating;
    if (btnDrawerSave) btnDrawerSave.hidden = creating;
  }

  function showAdminPanel() {
    if (pinGate) pinGate.hidden = true;
    if (adminMain) adminMain.hidden = false;
  }

  async function verifyPin(pin) {
    if (pin) AdminPinSession.savePin(pin);
    await ManageAPI.listSocialActivities({ pageSize: 1 });
    showAdminPanel();
    await refreshAll();
  }

  async function bootstrapAuth() {
    const ok = await AdminPinSession.tryRestoreSession(async () => {
      await ManageAPI.listSocialActivities({ pageSize: 1 });
    });
    if (!ok) return false;
    showAdminPanel();
    await refreshAll();
    return true;
  }

  function setVoteEditorVisibility() {
    if (!voteEditor) return;
    const type = editParticipationType ? editParticipationType.value : 'voting';
    voteEditor.style.display = type === 'voting' ? '' : 'none';
    if (editVoteMax) editVoteMax.disabled = !(editVoteMulti && editVoteMulti.checked);
  }

  function renderVoteOptions() {
    if (!voteOptionList) return;
    voteOptionList.innerHTML = voteOptions.map((option, index) => `
      <div class="sa-vote-option-row">
        <span class="sa-vote-option-index">${index + 1}</span>
        <input class="mq-input" data-vote-option-index="${index}" value="${esc(option.text || '')}" maxlength="60" placeholder="选项内容，如：3 号嘉宾">
        <button type="button" class="sa-vote-option-remove" data-vote-option-remove="${index}" title="删除选项">×</button>
      </div>
    `).join('');
  }

  function addVoteOption(text = '') {
    if (voteOptions.length >= 12) {
      showToast('最多 12 个选项', 'err');
      return;
    }
    voteOptions.push({ id: '', text: String(text || '') });
    renderVoteOptions();
  }

  function removeVoteOption(index) {
    if (voteOptions.length <= 2) {
      showToast('投票至少保留 2 个选项', 'err');
      return;
    }
    voteOptions.splice(index, 1);
    renderVoteOptions();
  }

  function readVoteConfig() {
    const options = voteOptions
      .map((option) => ({
        id: option.id || '',
        text: String(option.text || '').trim(),
      }))
      .filter((option) => option.text)
      .slice(0, 12);
    const multiSelect = !!(editVoteMulti && editVoteMulti.checked);
    let maxChoices = parseInt(editVoteMax?.value, 10) || 2;
    if (!multiSelect) maxChoices = 1;
    if (maxChoices > options.length && options.length) maxChoices = options.length;
    return {
      title: String(editVoteTitle?.value || '').trim(),
      description: String(editVoteDesc?.value || '').trim(),
      options,
      multiSelect,
      maxChoices,
      allowChange: !!(editVoteAllowChange && editVoteAllowChange.checked),
      showResults: editVoteShowResults?.value || 'after_vote',
    };
  }

  function applyParticipation(activity) {
    const type = activity?.participationType || 'voting';
    if (editParticipationType) editParticipationType.value = type;
    if (editEntryCode) editEntryCode.value = activity?.entryCode || '';
    if (editEntryEnabled) editEntryEnabled.checked = activity?.entryEnabled !== false;

    const config = activity?.voteConfig || {};
    if (editVoteTitle) editVoteTitle.value = config.title || '';
    if (editVoteDesc) editVoteDesc.value = config.description || '';
    if (editVoteMulti) editVoteMulti.checked = !!config.multiSelect;
    if (editVoteMax) editVoteMax.value = config.maxChoices || 2;
    if (editVoteAllowChange) editVoteAllowChange.checked = !!config.allowChange;
    if (editVoteShowResults) editVoteShowResults.value = config.showResults || 'after_vote';

    const source = Array.isArray(config.options) ? config.options : [];
    voteOptions = source.map((option) => ({
      id: option.id || '',
      text: option.text || option.label || '',
    }));
    if (!voteOptions.length) {
      voteOptions = [{ id: '', text: '' }, { id: '', text: '' }];
    }
    renderVoteOptions();
    setVoteEditorVisibility();
    if (adminEntryCode) adminEntryCode.textContent = activity?.entryCode || '—';
  }

  function renderVoteAdminResults(data) {
    if (!adminVoteResults) return;
    const vote = data.vote || {};
    const options = Array.isArray(vote.options) ? vote.options : [];
    if (!options.length) {
      adminVoteResults.innerHTML = '<div class="sa-vote-empty">这场活动还没有设计投票</div>';
      return;
    }
    const total = options.reduce((sum, option) => sum + (option.count || 0), 0);
    adminVoteResults.innerHTML = `
      <div class="sa-vote-results">
        <div class="sa-vote-result-head" style="margin-bottom:4px">
          <strong>${esc(vote.title || '现场投票')}</strong>
          <span class="sa-vote-result-count">${vote.totalVoters || 0} 人投票 · ${total} 票</span>
        </div>
        ${options.map((option) => {
          const count = option.count || 0;
          const percent = total > 0 ? Math.round((count / total) * 100) : 0;
          return `
            <div class="sa-vote-result-row">
              <div class="sa-vote-result-head">
                <span>${esc(option.text)}</span>
                <span class="sa-vote-result-count">${count} 票 · ${percent}%</span>
              </div>
              <div class="sa-vote-result-bar">
                <div class="sa-vote-result-fill" style="width:${percent}%"></div>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  function renderParticipantsAdmin(rows) {
    if (!adminParticipants) return;
    if (!rows.length) {
      adminParticipants.innerHTML = '<p class="hint">还没有人进场</p>';
      return;
    }
    adminParticipants.innerHTML = `
      <table>
        <thead><tr><th>姓名</th><th>手机</th><th>进场时间</th></tr></thead>
        <tbody>
          ${rows.map((row) => `
            <tr>
              <td>${esc(row.memberName || '会员')}</td>
              <td>${esc(maskPhone(row.memberPhone))}</td>
              <td>${esc(formatDateTime(row.enteredAt))}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    `;
  }

  function renderVotersAdmin(rows) {
    if (!adminVoters) return;
    if (!rows.length) {
      adminVoters.innerHTML = '<p class="hint">还没有人投票</p>';
      return;
    }
    adminVoters.innerHTML = `
      <table>
        <thead><tr><th>选择</th><th>姓名</th><th>手机</th><th>时间</th></tr></thead>
        <tbody>
          ${rows.map((row) => `
            <tr>
              <td>${esc(row.optionText || '')}</td>
              <td>${esc(row.memberName || '会员')}</td>
              <td>${esc(maskPhone(row.memberPhone))}</td>
              <td>${esc(formatDateTime(row.createdAt))}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    `;
  }

  async function loadVoteAdmin(activityId) {
    if (!activityId || !adminVoteResults) return;
    adminVoteResults.innerHTML = '<p class="hint">加载中…</p>';
    try {
      const data = await ManageAPI.getSocialActivityVote(activityId);
      currentVoteAdmin = data;
      if (adminEntryCode) adminEntryCode.textContent = data.entryCode || '—';
      if (editEntryCode && data.entryCode) editEntryCode.value = data.entryCode;
      if (btnAdminToggleEntry) {
        btnAdminToggleEntry.textContent = data.entryEnabled ? '关闭现场进入' : '开放现场进入';
      }
      renderVoteAdminResults(data);
      const participants = data.participants || [];
      const voters = data.voters || [];
      if (adminParticipantCount) adminParticipantCount.textContent = String(participants.length);
      if (adminVoterCount) adminVoterCount.textContent = String(voters.length);
      renderParticipantsAdmin(participants);
      renderVotersAdmin(voters);
    } catch (err) {
      adminVoteResults.innerHTML = `<p class="hint">${esc(err.message || '加载投票失败')}</p>`;
    }
  }

  async function regenerateEntryCode() {
    if (!editingId) {
      showToast('保存活动后会自动生成现场码', 'info');
      return;
    }
    if (!window.confirm('重新生成后，旧现场码立即失效，确定继续？')) return;
    try {
      const data = await ManageAPI.regenerateSocialActivityEntryCode(editingId);
      if (editEntryCode) editEntryCode.value = data.entryCode || '';
      if (adminEntryCode) adminEntryCode.textContent = data.entryCode || '—';
      showToast('已生成新的现场码');
    } catch (err) {
      showToast(err.message || '生成失败', 'err');
    }
  }

  function buildPayload() {
    const startAt = fromLocalInputValue(document.getElementById('editStartAt').value);
    const endAt = fromLocalInputValue(document.getElementById('editEndAt').value);
    if (!startAt) throw new Error('请填写开始时间');
    if (endAt && new Date(endAt) <= new Date(startAt)) {
      throw new Error('结束时间须晚于开始时间');
    }
    const feeYuan = Math.max(0, parseFloat(document.getElementById('editFeeYuan')?.value || '0') || 0);
    const maxParticipants = parseInt(document.getElementById('editMax').value, 10) || 0;
    const participationType = editParticipationType ? editParticipationType.value : 'voting';
    const voteConfig = readVoteConfig();
    if (participationType === 'voting') {
      if (!voteConfig.title) throw new Error('请填写投票主题');
      if (voteConfig.options.length < 2) throw new Error('投票至少需要 2 个选项');
    }
    return {
      title: document.getElementById('editTitle').value.trim(),
      status: document.getElementById('editStatus').value,
      category: editCategory?.value || SocialActivityAPI.DEFAULT_CATEGORY,
      startAt,
      endAt,
      location: document.getElementById('editLocation').value.trim(),
      maxParticipants,
      participationType,
      voteConfig,
      entryEnabled: editEntryEnabled ? editEntryEnabled.checked : true,
      registrationGroups: [{
        id: 'default',
        name: feeYuan > 0 ? '标准票' : '全员',
        maxParticipants,
        feeYuan,
        description: feeYuan > 0 ? `活动报名费 ¥${feeYuan}` : '',
      }],
      creatorName: document.getElementById('editCreatorName').value.trim(),
      creatorPhone: document.getElementById('editCreatorPhone').value.trim(),
      contactInfo: document.getElementById('editContact').value.trim(),
      description: document.getElementById('editDescription').value.trim(),
    };
  }

  async function saveEditor({ andApprove = false, keepOpen = false } = {}) {
    editorError.textContent = '';
    let payload;
    try {
      payload = buildPayload();
    } catch (err) {
      editorError.textContent = err.message;
      return false;
    }
    const wasCreating = creating;
    setBusy(true);
    try {
      let activityId = editingId;
      let createdActivity = null;
      if (creating) {
        const created = await ManageAPI.createSocialActivity(payload);
        activityId = created.activity?.activityId;
        createdActivity = created.activity || null;
      } else {
        await ManageAPI.updateSocialActivity(editingId, payload);
      }
      if (pendingCoverFiles.length && activityId) {
        for (const file of pendingCoverFiles) {
          await ManageAPI.uploadSocialActivityImage(activityId, file);
        }
        pendingCoverFiles = [];
      }
      if (andApprove && activityId) {
        await ManageAPI.approveSocialActivity(activityId);
        showToast('已保存并通过审核');
      } else {
        showToast(wasCreating ? '活动已创建' : '已保存');
      }

      // 新建后保持抽屉打开，进入可编辑态（页签 / 封面 / 瞬间可用）
      if (wasCreating && activityId) {
        creating = false;
        editingId = activityId;
        try {
          const detail = await ManageAPI.getSocialActivity(activityId);
          editingActivity = detail.activity || createdActivity;
          renderRegistrations(detail.registrations || []);
          renderCoverGallery(editingActivity);
          updateDrawerFooter();
          updateAlbumUploadUi();
          if (drawerTabs) drawerTabs.hidden = false;
          editorTitle.textContent = editingActivity?.title || '编辑活动';
          editorSub.textContent = `${activityId} · 刚创建，可继续上传封面与活动瞬间`;
          applyParticipation(editingActivity || null);
          switchDrawerTab('edit');
        } catch (_) {
          editingActivity = createdActivity;
          updateDrawerFooter();
          updateAlbumUploadUi();
        }
        await refreshAll();
        return true;
      }

      if (!keepOpen) closeDrawer();
      await refreshAll();
      return true;
    } catch (err) {
      editorError.textContent = err.message || '保存失败';
      showToast(err.message || '保存失败', 'err');
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function doApprove(activityId) {
    const item = pendingActivities.find((a) => a.activityId === activityId)
      || activities.find((a) => a.activityId === activityId);
    if (!item) return;
    setBusy(true);
    try {
      await ManageAPI.approveSocialActivity(activityId);
      showToast(`「${item.title}」已通过`);
      if (editingId === activityId) closeDrawer();
      await refreshAll();
    } catch (err) {
      showToast(err.message || '审核失败', 'err');
    } finally {
      setBusy(false);
    }
  }

  async function doReject(activityId) {
    const item = pendingActivities.find((a) => a.activityId === activityId)
      || activities.find((a) => a.activityId === activityId);
    if (!item) return;
    if (!window.confirm(`确认拒绝「${item.title}」？拒绝后活动将标记为已取消。`)) return;
    setBusy(true);
    try {
      await ManageAPI.rejectSocialActivity(activityId);
      showToast(`「${item.title}」已拒绝`, 'info');
      if (editingId === activityId) closeDrawer();
      await refreshAll();
    } catch (err) {
      showToast(err.message || '操作失败', 'err');
    } finally {
      setBusy(false);
    }
  }

  async function doApproveAll() {
    setBusy(true);
    let list = [];
    try {
      let page = 1;
      let pages = 1;
      do {
        const data = await ManageAPI.listPendingSocialActivities({ page, pageSize: 50 });
        list = list.concat(data.activities || []);
        pages = data.totalPages || 1;
        page += 1;
      } while (page <= pages);
    } catch (err) {
      showToast(err.message || '加载待审核列表失败', 'err');
      setBusy(false);
      return;
    }
    if (!list.length) return;
    if (!window.confirm(`确认通过全部 ${list.length} 个待审核活动？`)) {
      setBusy(false);
      return;
    }
    let ok = 0;
    try {
      for (const item of list) {
        await ManageAPI.approveSocialActivity(item.activityId);
        ok += 1;
      }
      showToast(`已通过 ${ok} 个活动`);
      closeDrawer();
      await refreshAll();
    } catch (err) {
      showToast(err.message || `部分失败（已成功 ${ok} 个）`, 'err');
      await refreshAll();
    } finally {
      setBusy(false);
    }
  }

  function renderTable() {
    if (!activities.length) {
      activityTableBody.innerHTML = '<tr><td colspan="9" style="text-align:center;padding:24px;color:#888">暂无活动</td></tr>';
      updateListSummary();
      return;
    }
    updateListSummary();
    activityTableBody.innerHTML = activities.map((a) => `
      <tr data-id="${esc(a.activityId)}" class="sa-row-clickable${a.status === 'pending_review' ? ' sa-row-pending' : ''}">
        <td><strong>${esc(a.title)}</strong><br><small style="color:#888">${esc(a.activityId)} · ${esc(a.participationLabel || '投票活动')}</small></td>
        <td>${esc(a.category || '—')}</td>
        <td>${esc(formatPublishTime(a.createdAt))}</td>
        <td>${esc(formatDateTime(a.startAt))}</td>
        <td>${esc(a.location || '—')}</td>
        <td>${a.participantCount || 0} 人${a.voteCount ? `<br><small style="color:#c2452d">${a.voteCount} 票</small>` : ''}</td>
        <td>${esc(a.creatorName || '—')}<br><small>${esc(a.creatorPhone || '')}</small></td>
        <td><span class="sa-status ${esc(a.status)}">${esc(a.statusLabel || STATUS_LABELS[a.status] || a.status)}</span><br><small style="color:#888">现场码 ${esc(a.entryCode || '—')}</small></td>
        <td class="sa-admin-actions">
          ${a.status === 'pending_review' ? `
            <button type="button" class="btn-secondary btn-mini btn-approve" data-action="approve">通过</button>
            <button type="button" class="btn-secondary btn-mini btn-reject" data-action="reject">拒绝</button>
          ` : ''}
          <button type="button" class="btn-secondary btn-mini" data-action="edit">编辑</button>
        </td>
      </tr>
    `).join('');

    activityTableBody.querySelectorAll('tr.sa-row-clickable').forEach((row) => {
      row.addEventListener('click', (e) => {
        if (e.target.closest('[data-action]')) return;
        const id = row.dataset.id;
        openEditor(activities.find((a) => a.activityId === id));
      });
    });
    activityTableBody.querySelectorAll('[data-action="edit"]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = e.target.closest('tr').dataset.id;
        openEditor(activities.find((a) => a.activityId === id));
      });
    });
    activityTableBody.querySelectorAll('[data-action="approve"]').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const id = e.target.closest('tr').dataset.id;
        await doApprove(id);
      });
    });
    activityTableBody.querySelectorAll('[data-action="reject"]').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const id = e.target.closest('tr').dataset.id;
        await doReject(id);
      });
    });
  }

  async function loadActivities() {
    setListLoading(true);
    try {
      const data = await ManageAPI.listSocialActivities({
        q: searchInput.value.trim() || undefined,
        status: statusFilter.value || undefined,
        category: categoryFilter?.value || undefined,
        when: selectedWhen || undefined,
        sort: 'latest',
        page: currentPage,
        pageSize,
      });
      activities = data.activities || [];
      listTotal = data.total ?? activities.length;
      totalPages = data.totalPages || Math.max(1, Math.ceil(listTotal / pageSize));
      if (currentPage > totalPages) {
        currentPage = totalPages;
        return loadActivities();
      }
      if (data.categories?.length) fillCategorySelects(data.categories);
      renderTable();
      renderCardGrid();
      renderActivityPagination();
    } catch (err) {
      activities = [];
      listTotal = 0;
      totalPages = 1;
      if (activityTableBody) {
        activityTableBody.innerHTML = `<tr><td colspan="9" style="text-align:center;padding:24px;color:#888">${esc(err.message || '加载失败')}</td></tr>`;
      }
      if (cardGrid) {
        cardGrid.innerHTML = `<p class="hint" style="grid-column:1/-1;text-align:center;padding:24px">${esc(err.message || '加载失败')}</p>`;
      }
      renderActivityPagination();
      showToast(err.message || '活动列表加载失败', 'err');
    } finally {
      setListLoading(false);
      if (cardGrid) cardGrid.hidden = viewMode !== 'cards';
      if (tableWrap) tableWrap.hidden = viewMode !== 'table';
    }
  }

  function renderRegistrations(regs) {
    const list = regs || [];
    if (regCountBadge) regCountBadge.textContent = String(list.length);
    if (!list.length) {
      regTableBody.innerHTML = '<tr><td colspan="7" style="text-align:center;padding:16px;color:#888">暂无报名</td></tr>';
      return;
    }
    regTableBody.innerHTML = list.map((r) => {
      const feeLabel = r.feeYuan > 0 ? `¥${Number(r.feeYuan).toFixed(r.feeYuan % 1 === 0 ? 0 : 2)}` : '免费';
      const groupFee = `${esc(r.groupName || '—')} · ${feeLabel}`;
      const payCell = r.status === 'pending_payment'
        ? `<button type="button" class="btn-secondary btn-mini" data-mark-paid="${r.id}">确认收款</button>`
        : (r.paymentStatus === 'paid' || r.feeYuan <= 0)
          ? '<span class="sa-status upcoming">已确认</span>'
          : '—';
      return `
      <tr>
        <td>${esc(r.memberName || '—')}</td>
        <td>${esc(r.memberPhone || '')}</td>
        <td>${groupFee}</td>
        <td>${esc(r.note || '—')}</td>
        <td>${esc(formatDateTime(r.registeredAt))}</td>
        <td>${payCell}</td>
        <td>
          ${r.status !== 'registered'
            ? '<span class="hint">待收款</span>'
            : (r.checkedInAt
              ? '<span class="sa-status ongoing">已签到</span>'
              : `<button type="button" class="btn-secondary btn-mini" data-checkin="${esc(r.memberPhone || '')}">签到</button>`)}
        </td>
      </tr>`;
    }).join('');
    regTableBody.querySelectorAll('[data-checkin]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!editingId) return;
        try {
          await ManageAPI.adminCheckIn(editingId, btn.getAttribute('data-checkin'));
          showToast('已签到');
          const detail = await ManageAPI.getSocialActivity(editingId);
          renderRegistrations(detail.registrations || []);
        } catch (err) {
          showToast(err.message || '签到失败', 'err');
        }
      });
    });
    regTableBody.querySelectorAll('[data-mark-paid]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!editingId) return;
        const regId = btn.getAttribute('data-mark-paid');
        try {
          await ManageAPI.markSocialRegistrationPaid(editingId, regId);
          showToast('已确认收款');
          const detail = await ManageAPI.getSocialActivity(editingId);
          renderRegistrations(detail.registrations || []);
        } catch (err) {
          showToast(err.message || '确认失败', 'err');
        }
      });
    });
  }

  async function openEditor(activity) {
    creating = !activity;
    editingId = activity?.activityId || null;
    editingActivity = activity || null;
    pendingCoverFiles = [];
    if (editCover) editCover.value = '';
    editorError.textContent = '';

    editorTitle.textContent = creating ? '新建活动' : activity.title;
    editorSub.textContent = creating
      ? '填写信息后创建'
      : `${activity.activityId} · ${STATUS_LABELS[activity.status] || activity.status}${activity.createdAt ? ` · 发布 ${formatPublishTime(activity.createdAt)}` : ''}${activity.participantCount != null ? ` · ${activity.participantCount} 人进场` : ''}${activity.voteCount ? ` · ${activity.voteCount} 票` : ''}`;

    document.getElementById('editTitle').value = activity?.title || '';
    document.getElementById('editStatus').value = editStatusValue(activity);
    document.getElementById('editStartAt').value = toLocalInputValue(activity?.startAt);
    document.getElementById('editEndAt').value = toLocalInputValue(activity?.endAt);
    document.getElementById('editLocation').value = activity?.location || '';
    document.getElementById('editMax').value = activity?.maxParticipants ?? 0;
    const feeFromGroup = activity?.registrationGroups?.[0]?.feeYuan;
    document.getElementById('editFeeYuan').value = feeFromGroup != null ? feeFromGroup : 0;
    document.getElementById('editCreatorName').value = activity?.creatorName || '';
    document.getElementById('editCreatorPhone').value = activity?.creatorPhone || '';
    document.getElementById('editContact').value = activity?.contactInfo || '';
    document.getElementById('editDescription').value = activity?.description || '';
    if (editCategory) editCategory.value = activity?.category || categories[0] || SocialActivityAPI.DEFAULT_CATEGORY;
    applyParticipation(activity || null);

    updateDrawerFooter();
    updateAlbumUploadUi();

    if (creating) {
      registrationsPanel.hidden = false;
      if (drawerTabs) drawerTabs.hidden = false;
      switchDrawerTab('edit');
      regTableBody.innerHTML = '';
      if (feedList) feedList.innerHTML = '<p class="hint">创建活动后可查看动态</p>';
      if (albumGrid) albumGrid.innerHTML = '<p class="hint">创建活动后可上传活动瞬间</p>';
      if (hostCard) hostCard.innerHTML = '<p class="hint">创建活动后可查看主理人</p>';
      renderCoverGallery(null);
      const defaultStart = new Date(Date.now() + 3 * 24 * 3600 * 1000);
      defaultStart.setMinutes(0, 0, 0);
      document.getElementById('editStartAt').value = toLocalInputValue(defaultStart.toISOString());
      const defaultEnd = new Date(defaultStart.getTime() + 2 * 3600 * 1000);
      document.getElementById('editEndAt').value = toLocalInputValue(defaultEnd.toISOString());
    } else {
      registrationsPanel.hidden = false;
      if (drawerTabs) drawerTabs.hidden = false;
      switchDrawerTab('edit');
      renderCoverGallery(activity || null);
      try {
        const detail = await ManageAPI.getSocialActivity(activity.activityId);
        if (detail.categories?.length) fillCategorySelects(detail.categories);
        if (detail.activity) {
          editingActivity = detail.activity;
          editorSub.textContent = `${detail.activity.activityId} · ${STATUS_LABELS[detail.activity.status] || detail.activity.status}${detail.activity.createdAt ? ` · 发布 ${formatPublishTime(detail.activity.createdAt)}` : ''} · ${detail.activity.participantCount || 0} 人进场${detail.activity.voteCount ? ` · ${detail.activity.voteCount} 票` : ''}`;
          updateDrawerFooter();
          updateAlbumUploadUi();
          renderCoverGallery(detail.activity);
          applyParticipation(detail.activity);
        }
        renderRegistrations(detail.registrations || []);
        loadFeed(activity.activityId);
        loadAlbum(activity.activityId);
        loadHost(activity.activityId);
      } catch (err) {
        regTableBody.innerHTML = `<tr><td colspan="4">${esc(err.message || '加载报名失败')}</td></tr>`;
      }
    }

    openDrawer();
    document.getElementById('editTitle')?.focus();
  }

  document.getElementById('btnPinLogin')?.addEventListener('click', async () => {
    pinError.textContent = '';
    try {
      await verifyPin(pinInput.value.trim());
    } catch (err) {
      pinError.textContent = err.message || 'PIN 不正确';
      AdminPinSession.clearPin?.();
    }
  });

  pinInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') document.getElementById('btnPinLogin')?.click();
  });

  bootstrapAuth().then((ok) => {
    if (ok) return;
    const savedPin = AdminPinSession.getPin?.();
    if (savedPin && pinInput) {
      pinInput.value = savedPin;
      verifyPin(savedPin).catch(() => {});
    }
  });

  document.getElementById('btnRefresh')?.addEventListener('click', () => refreshAll());
  document.getElementById('btnCreate')?.addEventListener('click', () => openEditor(null));
  document.getElementById('btnCloseEditor')?.addEventListener('click', closeDrawer);
  editDrawerBackdrop?.addEventListener('click', (e) => {
    if (e.target === editDrawerBackdrop) closeDrawer();
  });

  editParticipationType?.addEventListener('change', setVoteEditorVisibility);
  editVoteMulti?.addEventListener('change', setVoteEditorVisibility);
  document.getElementById('btnAddVoteOption')?.addEventListener('click', () => addVoteOption(''));
  document.getElementById('btnRegenEntryCode')?.addEventListener('click', regenerateEntryCode);
  document.getElementById('btnAdminRegenCode')?.addEventListener('click', regenerateEntryCode);
  document.getElementById('btnRefreshVote')?.addEventListener('click', () => {
    if (editingId) loadVoteAdmin(editingId);
  });
  btnAdminToggleEntry?.addEventListener('click', async () => {
    if (!editingId) return;
    const next = !(currentVoteAdmin && currentVoteAdmin.entryEnabled);
    try {
      await ManageAPI.setSocialActivityEntryEnabled(editingId, next);
      showToast(next ? '已开放现场进入' : '已关闭现场进入');
      loadVoteAdmin(editingId);
    } catch (err) {
      showToast(err.message || '操作失败', 'err');
    }
  });
  voteOptionList?.addEventListener('input', (e) => {
    const index = parseInt(e.target?.dataset?.voteOptionIndex, 10);
    if (!Number.isFinite(index) || !voteOptions[index]) return;
    voteOptions[index].text = e.target.value;
  });
  voteOptionList?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-vote-option-remove]');
    if (!btn) return;
    const index = parseInt(btn.getAttribute('data-vote-option-remove'), 10);
    if (Number.isFinite(index)) removeVoteOption(index);
  });

  btnApproveAll?.addEventListener('click', () => doApproveAll());

  statPendingCard?.addEventListener('click', () => switchMainTab('pending'));

  saMainTabs?.querySelectorAll('.mq-tab').forEach((tab) => {
    tab.addEventListener('click', () => switchMainTab(tab.dataset.tab || 'all'));
  });

  pendingSearchInput?.addEventListener('input', () => {
    clearTimeout(pendingSearchTimer);
    pendingSearchTimer = setTimeout(() => {
      pendingPage = 1;
      loadPendingReviews();
    }, 300);
  });

  hostSearchInput?.addEventListener('input', () => {
    clearTimeout(hostSearchTimer);
    hostSearchTimer = setTimeout(() => {
      hostPage = 1;
      loadHosts();
    }, 300);
  });
  hostStatusFilter?.addEventListener('change', () => {
    hostPage = 1;
    loadHosts();
  });
  document.getElementById('btnRefreshHosts')?.addEventListener('click', () => loadHosts());
  document.getElementById('btnOpenAddHost')?.addEventListener('click', () => openAddHostModal());
  document.getElementById('btnCloseAddHost')?.addEventListener('click', () => closeAddHostModal());
  document.getElementById('btnCancelAddHost')?.addEventListener('click', () => closeAddHostModal());
  document.getElementById('btnConfirmAddHost')?.addEventListener('click', () => confirmAddHost());
  addHostBackdrop?.addEventListener('click', () => closeAddHostModal());
  hostMemberSearch?.addEventListener('input', () => {
    clearTimeout(hostMemberSearchTimer);
    hostMemberSearchTimer = setTimeout(() => {
      searchHostMembers(hostMemberSearch.value);
    }, 280);
  });
  hostMemberPickList?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-pick-id]');
    if (!btn) return;
    selectHostMember(btn.dataset.pickId);
  });
  hostTableBody?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-host-action]');
    if (!btn) return;
    const row = btn.closest('tr[data-member-id]');
    const memberId = row?.dataset?.memberId;
    if (!memberId) return;
    const action = btn.dataset.hostAction;
    if (action === 'disable') setHostStatus(memberId, 'disabled');
    else if (action === 'enable') setHostStatus(memberId, 'active');
    else if (action === 'remove') removeHost(memberId);
  });
  btnHostPrev?.addEventListener('click', () => {
    if (hostPage <= 1) return;
    hostPage -= 1;
    loadHosts();
  });
  btnHostNext?.addEventListener('click', () => {
    if (hostPage >= hostTotalPages) return;
    hostPage += 1;
    loadHosts();
  });

  searchInput?.addEventListener('input', () => {
    clearTimeout(listSearchTimer);
    listSearchTimer = setTimeout(() => {
      resetActivityPage();
      loadActivities();
    }, 300);
  });
  statusFilter?.addEventListener('change', () => {
    resetActivityPage();
    loadActivities();
  });
  categoryFilter?.addEventListener('change', () => {
    resetActivityPage();
    loadActivities();
  });

  timeChips?.querySelectorAll('.sa-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      timeChips.querySelectorAll('.sa-chip').forEach((c) => c.classList.remove('on'));
      chip.classList.add('on');
      selectedWhen = chip.dataset.when || '';
      resetActivityPage();
      loadActivities();
    });
  });

  btnActivityPrev?.addEventListener('click', () => {
    if (currentPage <= 1 || listLoadingOn) return;
    currentPage -= 1;
    loadActivities();
  });
  btnActivityNext?.addEventListener('click', () => {
    if (currentPage >= totalPages || listLoadingOn) return;
    currentPage += 1;
    loadActivities();
  });
  pageSizeSelect?.addEventListener('change', () => {
    pageSize = Math.min(50, Math.max(10, parseInt(pageSizeSelect.value, 10) || 20));
    resetActivityPage();
    loadActivities();
  });

  btnPendingPrev?.addEventListener('click', () => {
    if (pendingPage <= 1) return;
    pendingPage -= 1;
    loadPendingReviews();
  });
  btnPendingNext?.addEventListener('click', () => {
    if (pendingPage >= pendingTotalPages) return;
    pendingPage += 1;
    loadPendingReviews();
  });

  btnViewCards?.addEventListener('click', () => setViewMode('cards'));
  btnViewTable?.addEventListener('click', () => setViewMode('table'));

  drawerTabs?.querySelectorAll('.sa-drawer-tab').forEach((tab) => {
    tab.addEventListener('click', () => switchDrawerTab(tab.dataset.tab || 'edit'));
  });

  editCover?.addEventListener('change', async () => {
    const files = [...(editCover.files || [])];
    if (!files.length) return;
    if (editCover) editCover.value = '';

    const existingCount = editingId
      ? (editingActivity?.imageItems?.length
        || editingActivity?.imageUrls?.length
        || (editingActivity?.coverUrl ? 1 : 0)
        || 0)
      : pendingCoverFiles.length;
    if (existingCount + files.length > 9) {
      showToast(`最多上传 9 张图片（已有 ${existingCount} 张）`, 'err');
      return;
    }

    if (editingId) {
      setBusy(true);
      try {
        let latest = editingActivity;
        for (const file of files) {
          const result = await ManageAPI.uploadSocialActivityImage(editingId, file);
          if (result.activity) latest = result.activity;
        }
        if (latest) {
          editingActivity = latest;
          renderCoverGallery(latest);
        }
        showToast(files.length > 1 ? `已上传 ${files.length} 张封面图` : '封面图已上传', 'info');
      } catch (err) {
        showToast(err.message || '上传失败', 'err');
      } finally {
        setBusy(false);
      }
      return;
    }

    pendingCoverFiles.push(...files);
    const pendingUrls = pendingCoverFiles.map((file, i) => ({
      index: `pending-${i}`,
      url: URL.createObjectURL(file),
      pending: true,
    }));
    renderCoverGallery(editingActivity, pendingUrls);
    showToast(`已选择 ${pendingCoverFiles.length} 张，创建后自动上传`, 'info');
  });

  albumUpload?.addEventListener('change', async () => {
    const files = [...(albumUpload.files || [])];
    if (!files.length) return;
    albumUpload.value = '';
    if (!editingId) {
      showToast('请先创建活动后再上传活动瞬间', 'err');
      return;
    }
    setBusy(true);
    try {
      for (const file of files) {
        await ManageAPI.uploadSocialAlbum(editingId, file);
      }
      showToast(files.length > 1 ? `已上传 ${files.length} 张活动瞬间` : '活动瞬间已上传', 'info');
      await loadAlbum(editingId);
    } catch (err) {
      showToast(err.message || '上传失败', 'err');
    } finally {
      setBusy(false);
    }
  });

  btnDrawerSave?.addEventListener('click', () => saveEditor());
  btnDrawerCreate?.addEventListener('click', () => saveEditor({ keepOpen: true }));
  btnDrawerSaveApprove?.addEventListener('click', () => saveEditor({ andApprove: true }));
  btnDrawerApprove?.addEventListener('click', () => {
    if (editingId) doApprove(editingId);
  });
  btnDrawerReject?.addEventListener('click', () => {
    if (editingId) doReject(editingId);
  });

  btnDelete?.addEventListener('click', async () => {
    if (!editingId || !window.confirm('确定删除该活动吗？')) return;
    setBusy(true);
    try {
      await ManageAPI.deleteSocialActivity(editingId);
      showToast('活动已删除', 'info');
      closeDrawer();
      await refreshAll();
    } catch (err) {
      editorError.textContent = err.message || '删除失败';
      showToast(err.message || '删除失败', 'err');
    } finally {
      setBusy(false);
    }
  });

  document.getElementById('editorForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    if (creating) saveEditor();
    else if (isPendingReview(editingActivity)) saveEditor({ andApprove: true });
    else saveEditor();
  });

  saLightboxClose?.addEventListener('click', () => closeLightbox());
  saLightboxPrev?.addEventListener('click', () => stepLightbox(-1));
  saLightboxNext?.addEventListener('click', () => stepLightbox(1));
  saLightboxSetCover?.addEventListener('click', async () => {
    const cur = lightboxMeta[lightboxIndex];
    if (cur) await setCoverFromItem(cur);
  });
  saLightbox?.addEventListener('click', (e) => {
    if (e.target === saLightbox) closeLightbox();
  });

  document.addEventListener('keydown', (e) => {
    if (!saLightbox?.hidden) {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeLightbox();
        return;
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        stepLightbox(-1);
        return;
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        stepLightbox(1);
        return;
      }
    }
    if (e.key === 'Escape' && addHostModal && !addHostModal.classList.contains('hidden')) {
      closeAddHostModal();
      return;
    }
    if (e.key === 'Escape' && drawerOpen && !busy) closeDrawer();
  });

  fillCategorySelects(SocialActivityAPI.CATEGORY_FALLBACK);
  setViewMode('table');
})();
