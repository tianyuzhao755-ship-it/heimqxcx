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
  const editCoverPreview = document.getElementById('editCoverPreview');
  const coverPreviewWrap = document.getElementById('coverPreviewWrap');
  const btnDelete = document.getElementById('btnDelete');
  const btnDrawerReject = document.getElementById('btnDrawerReject');
  const btnDrawerSave = document.getElementById('btnDrawerSave');
  const btnDrawerApprove = document.getElementById('btnDrawerApprove');
  const btnDrawerSaveApprove = document.getElementById('btnDrawerSaveApprove');
  const btnDrawerCreate = document.getElementById('btnDrawerCreate');
  const drawerFoot = document.getElementById('drawerFoot');
  const reviewPanel = document.getElementById('reviewPanel');
  const pendingList = document.getElementById('pendingList');
  const pendingCount = document.getElementById('pendingCount');
  const btnApproveAll = document.getElementById('btnApproveAll');
  const btnPendingFilter = document.getElementById('btnPendingFilter');
  const pendingChipCount = document.getElementById('pendingChipCount');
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
  const hostCard = document.getElementById('hostCard');
  const btnViewCards = document.getElementById('btnViewCards');
  const btnViewTable = document.getElementById('btnViewTable');

  let activities = [];
  let pendingActivities = [];
  let editingId = null;
  let editingActivity = null;
  let creating = false;
  let categories = [];
  let pendingCoverFile = null;
  let drawerOpen = false;
  let toastTimer = null;
  let busy = false;
  let currentPage = 1;
  let totalPages = 1;
  let totalActivities = 0;
  let selectedWhen = '';
  let viewMode = 'cards';

  const STATUS_LABELS = {
    draft: '草稿',
    cancelled: '已取消',
    pending_review: '待审核',
    upcoming: '报名中',
    ongoing: '进行中',
    ended: '活动结束',
    open: '报名中',
    closed: '活动结束',
  };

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
    const n = pendingActivities.length;
    if (pendingChipCount) pendingChipCount.textContent = String(n);
    if (btnPendingFilter) btnPendingFilter.hidden = n === 0;
    if (btnApproveAll) btnApproveAll.hidden = n <= 1;
  }

  function renderReviewCover(activity) {
    if (activity.coverUrl) {
      return `<img src="${esc(activity.coverUrl)}" alt="" loading="lazy">`;
    }
    return '<div class="sa-review-cover-placeholder">📷</div>';
  }

  function renderPendingReviews() {
    const list = pendingActivities || [];
    if (pendingCount) pendingCount.textContent = String(list.length);
    updatePendingChip();
    if (!reviewPanel || !pendingList) return;
    if (!list.length) {
      reviewPanel.hidden = true;
      pendingList.innerHTML = '';
      if (statusFilter?.value === 'pending_review' && btnPendingFilter?.classList.contains('on')) {
        btnPendingFilter.classList.remove('on');
        statusFilter.value = '';
        loadActivities();
      }
      return;
    }
    reviewPanel.hidden = false;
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
    const data = await ManageAPI.listPendingSocialActivities();
    pendingActivities = data.activities || [];
    renderPendingReviews();
  }

  async function refreshAll() {
    await Promise.all([loadActivities(), loadPendingReviews(), loadStats()]);
    if (currentPageTab === 'hosts') await loadHosts();
  }

  let currentPageTab = 'activities';
  let hostsCache = [];

  function setPageTab(tab) {
    currentPageTab = tab === 'hosts' ? 'hosts' : 'activities';
    document.querySelectorAll('.sa-page-tab').forEach((btn) => {
      btn.classList.toggle('on', btn.dataset.page === currentPageTab);
    });
    const pageActivities = document.getElementById('pageActivities');
    const pageHosts = document.getElementById('pageHosts');
    if (pageActivities) pageActivities.hidden = currentPageTab !== 'activities';
    if (pageHosts) pageHosts.hidden = currentPageTab !== 'hosts';
    if (currentPageTab === 'hosts') loadHosts();
  }

  function renderHosts() {
    const tbody = document.getElementById('hostTableBody');
    const summary = document.getElementById('hostListSummary');
    if (!tbody) return;
    const list = hostsCache || [];
    if (summary) {
      summary.textContent = list.length
        ? `共 ${list.length} 位主理人 · 启用 ${list.filter((h) => h.enabled).length} 人`
        : '暂无主理人，请用手机号或会员编号添加';
    }
    if (!list.length) {
      tbody.innerHTML = '<tr><td colspan="7" class="hint">暂无主理人</td></tr>';
      return;
    }
    tbody.innerHTML = list.map((h) => `
      <tr data-host-id="${esc(h.id)}">
        <td><strong>${esc(h.displayName || '—')}</strong></td>
        <td>${esc(h.phone || '—')}</td>
        <td style="font-size:0.78rem;color:#666">${esc(h.memberId || '—')}</td>
        <td>${esc(h.activityCount ?? 0)}</td>
        <td>${esc(h.note || '—')}</td>
        <td><span class="sa-host-status ${h.enabled ? 'on' : 'off'}">${h.enabled ? '已启用' : '已停用'}</span></td>
        <td>
          <button type="button" class="btn-secondary btn-mini" data-host-action="toggle" data-id="${esc(h.id)}" data-enabled="${h.enabled ? '0' : '1'}">
            ${h.enabled ? '停用' : '启用'}
          </button>
          <button type="button" class="btn-secondary btn-mini" data-host-action="remove" data-id="${esc(h.id)}">移除</button>
        </td>
      </tr>
    `).join('');

    tbody.querySelectorAll('[data-host-action="toggle"]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (busy) return;
        try {
          setBusy(true);
          await ManageAPI.updateSocialActivityHost(btn.dataset.id, {
            enabled: btn.dataset.enabled === '1',
          });
          showToast(btn.dataset.enabled === '1' ? '已启用主理人' : '已停用主理人');
          await loadHosts();
        } catch (err) {
          showToast(err.message || '操作失败', 'err');
        } finally {
          setBusy(false);
        }
      });
    });
    tbody.querySelectorAll('[data-host-action="remove"]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (busy) return;
        if (!window.confirm('确定移除该主理人？移除后将无法在小程序发起活动。')) return;
        try {
          setBusy(true);
          await ManageAPI.removeSocialActivityHost(btn.dataset.id);
          showToast('已移除主理人');
          await loadHosts();
        } catch (err) {
          showToast(err.message || '移除失败', 'err');
        } finally {
          setBusy(false);
        }
      });
    });
  }

  async function loadHosts() {
    const q = document.getElementById('hostSearchInput')?.value?.trim() || '';
    try {
      const data = await ManageAPI.listSocialActivityHosts({ q });
      hostsCache = data.hosts || [];
      renderHosts();
    } catch (err) {
      hostsCache = [];
      const tbody = document.getElementById('hostTableBody');
      if (tbody) tbody.innerHTML = `<tr><td colspan="7">${esc(err.message || '加载失败')}</td></tr>`;
      showToast(err.message || '加载主理人失败', 'err');
    }
  }

  async function addHostFromForm() {
    const raw = document.getElementById('hostPhoneOrId')?.value?.trim() || '';
    const note = document.getElementById('hostNote')?.value?.trim() || '';
    if (!raw) {
      showToast('请填写手机号或会员编号', 'err');
      return;
    }
    const payload = { note };
    if (/^1\d{10}$/.test(raw.replace(/\D/g, ''))) {
      payload.phone = raw.replace(/\D/g, '');
    } else {
      payload.memberId = raw;
    }
    try {
      setBusy(true);
      const result = await ManageAPI.addSocialActivityHost(payload);
      showToast(result.updated ? '已更新并启用主理人' : '已添加主理人');
      const phoneOrId = document.getElementById('hostPhoneOrId');
      const noteEl = document.getElementById('hostNote');
      if (phoneOrId) phoneOrId.value = '';
      if (noteEl) noteEl.value = '';
      await loadHosts();
    } catch (err) {
      showToast(err.message || '添加失败', 'err');
    } finally {
      setBusy(false);
    }
  }

  async function loadStats() {
    try {
      const stats = await ManageAPI.getSocialActivityStats();
      if (statTotal) statTotal.textContent = String(stats.totalActivities ?? '—');
      if (statPending) statPending.textContent = String(stats.pendingReview ?? '—');
      if (statToday) statToday.textContent = String(stats.todayActivities ?? '—');
      if (statRegs) statRegs.textContent = String(stats.totalRegistrations ?? '—');
    } catch (_) {
      /* ignore */
    }
  }

  function setViewMode(mode) {
    viewMode = mode === 'table' ? 'table' : 'cards';
    if (btnViewCards) btnViewCards.classList.toggle('on', viewMode === 'cards');
    if (btnViewTable) btnViewTable.classList.toggle('on', viewMode === 'table');
    if (cardGrid) cardGrid.hidden = viewMode !== 'cards';
    if (tableWrap) tableWrap.hidden = viewMode !== 'table';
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
            📍 ${esc(a.location || '待定')}
          </div>
          <div class="sa-event-card-foot">
            <span class="sa-status ${esc(a.status)}">${esc(a.statusLabel || STATUS_LABELS[a.status] || a.status)}</span>
            <span>${a.maxParticipants > 0 ? `${a.registrationCount}/${a.maxParticipants} 人` : `${a.registrationCount} 人`}</span>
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

  function switchDrawerTab(tab) {
    const panelMap = { edit: 'tabEdit', regs: 'tabRegs', feed: 'tabFeed', album: 'tabAlbum', host: 'tabHost' };
    document.querySelectorAll('.sa-drawer-tab').forEach((el) => {
      el.classList.toggle('on', el.dataset.tab === tab);
    });
    document.querySelectorAll('.sa-tab-panel').forEach((el) => {
      el.classList.toggle('on', el.id === panelMap[tab]);
    });
    if (tab === 'feed' && editingId) loadFeed(editingId);
    if (tab === 'album' && editingId) loadAlbum(editingId);
    if (tab === 'host' && editingId) loadHost(editingId);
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
        albumGrid.innerHTML = '<p class="hint">暂无影集</p>';
        return;
      }
      albumGrid.innerHTML = photos.map((p) => `
        <div class="sa-album-item">
          <img src="${esc(p.url)}" alt="" loading="lazy">
          <button type="button" class="btn-secondary btn-mini danger" data-del-album="${p.id}">删</button>
        </div>
      `).join('');
      albumGrid.querySelectorAll('[data-del-album]').forEach((btn) => {
        btn.addEventListener('click', async (e) => {
          e.stopPropagation();
          const aid = btn.getAttribute('data-del-album');
          if (!window.confirm('确定删除这张照片？')) return;
          try {
            await ManageAPI.deleteSocialAlbum(activityId, aid);
            showToast('已删除照片', 'info');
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

  function showCoverPreview(url) {
    if (!editCoverPreview || !coverPreviewWrap) return;
    if (!url) {
      coverPreviewWrap.hidden = true;
      editCoverPreview.removeAttribute('src');
      return;
    }
    editCoverPreview.src = url.includes('?') ? url : `${url}?t=${Date.now()}`;
    coverPreviewWrap.hidden = false;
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
    editDrawerBackdrop?.classList.add('hidden');
    editDrawer?.classList.add('hidden');
    editDrawer?.setAttribute('aria-hidden', 'true');
    window.MqOverlayLock?.release();
    editingId = null;
    editingActivity = null;
    creating = false;
    pendingCoverFile = null;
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

  async function verifyPin(pin) {
    AdminPinSession.savePin(pin);
    await ManageAPI.listSocialActivities({ pageSize: 1 });
    pinGate.hidden = true;
    adminMain.hidden = false;
    await refreshAll();
  }

  function buildPayload() {
    const startAt = fromLocalInputValue(document.getElementById('editStartAt').value);
    const endAt = fromLocalInputValue(document.getElementById('editEndAt').value);
    if (!startAt) throw new Error('请填写开始时间');
    if (endAt && new Date(endAt) <= new Date(startAt)) {
      throw new Error('结束时间须晚于开始时间');
    }
    return {
      title: document.getElementById('editTitle').value.trim(),
      status: document.getElementById('editStatus').value,
      category: editCategory?.value || SocialActivityAPI.DEFAULT_CATEGORY,
      startAt,
      endAt,
      location: document.getElementById('editLocation').value.trim(),
      maxParticipants: parseInt(document.getElementById('editMax').value, 10) || 0,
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
    setBusy(true);
    try {
      let activityId = editingId;
      if (creating) {
        const created = await ManageAPI.createSocialActivity(payload);
        activityId = created.activity?.activityId;
      } else {
        await ManageAPI.updateSocialActivity(editingId, payload);
      }
      if (pendingCoverFile && activityId) {
        await ManageAPI.uploadSocialActivityCover(activityId, pendingCoverFile);
      }
      if (andApprove && activityId) {
        await ManageAPI.approveSocialActivity(activityId);
        showToast('已保存并通过审核');
      } else {
        showToast(creating ? '活动已创建' : '已保存');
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
    const list = pendingActivities.slice();
    if (!list.length) return;
    if (!window.confirm(`确认通过全部 ${list.length} 个待审核活动？`)) return;
    setBusy(true);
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

  function renderListSummary() {
    if (!listSummary) return;
    if (!totalActivities) {
      listSummary.textContent = '共 0 场活动';
      return;
    }
    listSummary.textContent = `共 ${totalActivities} 场活动（第 ${currentPage}/${totalPages} 页，本页 ${activities.length} 场）`;
  }

  function renderTable() {
    if (!activities.length) {
      activityTableBody.innerHTML = '<tr><td colspan="9" style="text-align:center;padding:24px;color:#888">暂无活动</td></tr>';
      renderListSummary();
      return;
    }
    renderListSummary();
    activityTableBody.innerHTML = activities.map((a) => `
      <tr data-id="${esc(a.activityId)}" class="sa-row-clickable${a.status === 'pending_review' ? ' sa-row-pending' : ''}">
        <td><strong>${esc(a.title)}</strong><br><small style="color:#888">${esc(a.activityId)}</small></td>
        <td>${esc(a.category || '—')}</td>
        <td>${esc(formatPublishTime(a.createdAt))}</td>
        <td>${esc(formatDateTime(a.startAt))}</td>
        <td>${esc(a.location || '—')}</td>
        <td>${a.maxParticipants > 0 ? `${a.registrationCount}/${a.maxParticipants}` : a.registrationCount}</td>
        <td>${esc(a.creatorName || '—')}<br><small>${esc(a.creatorPhone || '')}</small></td>
        <td><span class="sa-status ${esc(a.status)}">${esc(a.statusLabel || STATUS_LABELS[a.status] || a.status)}</span></td>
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

  async function loadActivities(page = currentPage) {
    currentPage = Math.max(1, Number(page) || 1);
    const data = await ManageAPI.listSocialActivities({
      q: searchInput.value.trim() || undefined,
      status: statusFilter.value || undefined,
      category: categoryFilter?.value || undefined,
      when: selectedWhen || undefined,
      page: currentPage,
      pageSize: 50,
      sort: 'latest',
    });
    activities = data.activities || [];
    totalActivities = Number(data.total) || activities.length;
    totalPages = Math.max(1, Number(data.totalPages) || 1);
    if (currentPage > totalPages) {
      currentPage = totalPages;
      return loadActivities(currentPage);
    }
    if (data.categories?.length) fillCategorySelects(data.categories);
    renderTable();
    renderCardGrid();
    renderPagination();
  }

  function renderPagination() {
    const wrap = document.getElementById('activityPagination');
    if (!wrap) return;
    if (totalPages <= 1) {
      wrap.hidden = true;
      wrap.innerHTML = '';
      return;
    }
    wrap.hidden = false;
    wrap.innerHTML = `
      <div class="mq-admin-pagination-btns">
        <button type="button" class="btn-secondary btn-mini" data-page="prev" ${currentPage <= 1 ? 'disabled' : ''}>上一页</button>
        <span class="hint">第 ${currentPage} / ${totalPages} 页</span>
        <button type="button" class="btn-secondary btn-mini" data-page="next" ${currentPage >= totalPages ? 'disabled' : ''}>下一页</button>
      </div>
    `;
    wrap.querySelectorAll('[data-page]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const action = btn.getAttribute('data-page');
        if (action === 'prev' && currentPage > 1) loadActivities(currentPage - 1);
        if (action === 'next' && currentPage < totalPages) loadActivities(currentPage + 1);
      });
    });
  }

  function renderRegistrations(regs) {
    const list = regs || [];
    if (regCountBadge) regCountBadge.textContent = String(list.length);
    if (!list.length) {
      regTableBody.innerHTML = '<tr><td colspan="5" style="text-align:center;padding:16px;color:#888">暂无报名</td></tr>';
      return;
    }
    regTableBody.innerHTML = list.map((r) => `
      <tr>
        <td>${esc(r.memberName || '—')}</td>
        <td>${esc(r.memberPhone || '')}</td>
        <td>${esc(r.note || '—')}</td>
        <td>${esc(formatDateTime(r.registeredAt))}</td>
        <td>
          ${r.checkedInAt ? '<span class="sa-status ongoing">已签到</span>' : `<button type="button" class="btn-secondary btn-mini" data-checkin="${esc(r.memberPhone || '')}">签到</button>`}
        </td>
      </tr>
    `).join('');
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
  }

  async function openEditor(activity) {
    creating = !activity;
    editingId = activity?.activityId || null;
    editingActivity = activity || null;
    pendingCoverFile = null;
    if (editCover) editCover.value = '';
    editorError.textContent = '';

    editorTitle.textContent = creating ? '新建活动' : activity.title;
    editorSub.textContent = creating
      ? '填写信息后创建'
      : `${activity.activityId} · ${STATUS_LABELS[activity.status] || activity.status}${activity.createdAt ? ` · 发布 ${formatPublishTime(activity.createdAt)}` : ''}${activity.registrationCount != null ? ` · ${activity.registrationCount} 人报名` : ''}`;

    document.getElementById('editTitle').value = activity?.title || '';
    document.getElementById('editStatus').value = editStatusValue(activity);
    document.getElementById('editStartAt').value = toLocalInputValue(activity?.startAt);
    document.getElementById('editEndAt').value = toLocalInputValue(activity?.endAt);
    document.getElementById('editLocation').value = activity?.location || '';
    document.getElementById('editMax').value = activity?.maxParticipants ?? 0;
    document.getElementById('editCreatorName').value = activity?.creatorName || '';
    document.getElementById('editCreatorPhone').value = activity?.creatorPhone || '';
    document.getElementById('editContact').value = activity?.contactInfo || '';
    document.getElementById('editDescription').value = activity?.description || '';
    if (editCategory) editCategory.value = activity?.category || categories[0] || SocialActivityAPI.DEFAULT_CATEGORY;

    updateDrawerFooter();

    if (creating) {
      registrationsPanel.hidden = false;
      if (drawerTabs) drawerTabs.hidden = true;
      switchDrawerTab('edit');
      regTableBody.innerHTML = '';
      showCoverPreview(null);
      const defaultStart = new Date(Date.now() + 3 * 24 * 3600 * 1000);
      defaultStart.setMinutes(0, 0, 0);
      document.getElementById('editStartAt').value = toLocalInputValue(defaultStart.toISOString());
      const defaultEnd = new Date(defaultStart.getTime() + 2 * 3600 * 1000);
      document.getElementById('editEndAt').value = toLocalInputValue(defaultEnd.toISOString());
    } else {
      registrationsPanel.hidden = false;
      if (drawerTabs) drawerTabs.hidden = false;
      switchDrawerTab('edit');
      showCoverPreview(activity?.coverUrl || null);
      try {
        const detail = await ManageAPI.getSocialActivity(activity.activityId);
        if (detail.categories?.length) fillCategorySelects(detail.categories);
        if (detail.activity) {
          editingActivity = detail.activity;
          editorSub.textContent = `${detail.activity.activityId} · ${STATUS_LABELS[detail.activity.status] || detail.activity.status}${detail.activity.createdAt ? ` · 发布 ${formatPublishTime(detail.activity.createdAt)}` : ''} · ${(detail.registrations || []).length} 人报名`;
          updateDrawerFooter();
        }
        renderRegistrations(detail.registrations || []);
        if (detail.activity?.coverUrl) showCoverPreview(detail.activity.coverUrl);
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

  const savedPin = AdminPinSession.getPin?.();
  if (savedPin) {
    pinInput.value = savedPin;
    verifyPin(savedPin).catch(() => {});
  }

  document.getElementById('btnRefresh')?.addEventListener('click', () => refreshAll());
  document.getElementById('btnCreate')?.addEventListener('click', () => openEditor(null));
  document.getElementById('btnCloseEditor')?.addEventListener('click', closeDrawer);
  document.getElementById('pageTabs')?.addEventListener('click', (e) => {
    const btn = e.target.closest('.sa-page-tab');
    if (!btn) return;
    setPageTab(btn.dataset.page);
  });
  document.getElementById('btnAddHost')?.addEventListener('click', () => addHostFromForm());
  document.getElementById('btnRefreshHosts')?.addEventListener('click', () => loadHosts());
  document.getElementById('hostSearchInput')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') loadHosts();
  });
  document.getElementById('hostPhoneOrId')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') addHostFromForm();
  });
  editDrawerBackdrop?.addEventListener('click', (e) => {
    if (e.target === editDrawerBackdrop) closeDrawer();
  });

  btnPendingFilter?.addEventListener('click', () => {
    const on = btnPendingFilter.classList.toggle('on');
    statusFilter.value = on ? 'pending_review' : '';
    currentPage = 1;
    loadActivities(1);
    if (on) reviewPanel?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  btnApproveAll?.addEventListener('click', () => doApproveAll());

  searchInput?.addEventListener('input', () => {
    clearTimeout(window._saSearchTimer);
    window._saSearchTimer = setTimeout(() => {
      currentPage = 1;
      loadActivities(1);
    }, 300);
  });
  statusFilter?.addEventListener('change', () => {
    if (statusFilter.value === 'pending_review') {
      btnPendingFilter?.classList.add('on');
    } else {
      btnPendingFilter?.classList.remove('on');
    }
    currentPage = 1;
    loadActivities(1);
  });
  categoryFilter?.addEventListener('change', () => {
    currentPage = 1;
    loadActivities(1);
  });

  timeChips?.querySelectorAll('.sa-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      timeChips.querySelectorAll('.sa-chip').forEach((c) => c.classList.remove('on'));
      chip.classList.add('on');
      selectedWhen = chip.dataset.when || '';
      currentPage = 1;
      loadActivities(1);
    });
  });

  btnViewCards?.addEventListener('click', () => setViewMode('cards'));
  btnViewTable?.addEventListener('click', () => setViewMode('table'));

  drawerTabs?.querySelectorAll('.sa-drawer-tab').forEach((tab) => {
    tab.addEventListener('click', () => switchDrawerTab(tab.dataset.tab || 'edit'));
  });

  editCover?.addEventListener('change', () => {
    const file = editCover.files?.[0];
    pendingCoverFile = file || null;
    if (file) {
      showCoverPreview(URL.createObjectURL(file));
    }
  });

  document.getElementById('btnClearCover')?.addEventListener('click', () => {
    pendingCoverFile = null;
    if (editCover) editCover.value = '';
    showCoverPreview(null);
  });

  btnDrawerSave?.addEventListener('click', () => saveEditor());
  btnDrawerCreate?.addEventListener('click', () => saveEditor());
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

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && drawerOpen && !busy) closeDrawer();
  });

  fillCategorySelects(SocialActivityAPI.CATEGORY_FALLBACK);
  setViewMode('cards');
})();
