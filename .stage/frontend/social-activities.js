(function () {
  const phoneInput = document.getElementById('phoneInput');
  const offlineBanner = document.getElementById('offlineBanner');
  const browseList = document.getElementById('browseList');
  const browseSummary = document.getElementById('browseSummary');
  const searchInput = document.getElementById('searchInput');
  const categoryFilter = document.getElementById('categoryFilter');
  const pubCategory = document.getElementById('pubCategory');
  const pubCover = document.getElementById('pubCover');
  const pubCoverPreview = document.getElementById('pubCoverPreview');
  const minePublished = document.getElementById('minePublished');
  const mineJoined = document.getElementById('mineJoined');
  const mineError = document.getElementById('mineError');
  const publishForm = document.getElementById('publishForm');
  const publishError = document.getElementById('publishError');

  let currentTab = 'browse';
  let browsePage = 1;
  let searchTimer = null;
  let categories = [];

  function $(id) { return document.getElementById(id); }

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

  function statusLabel(activity) {
    return activity.statusLabel || SocialActivityAPI.STATUS_LABELS[activity.status] || activity.status || '—';
  }

  function statusClass(activity) {
    const s = activity.status || activity.phase || '';
    if (s === 'pending_review') return 'status-review';
    if (s === 'upcoming') return 'status-upcoming';
    if (s === 'ongoing') return 'status-ongoing';
    if (s === 'ended') return 'status-ended';
    return '';
  }

  function currentPhone() {
    return SocialActivityAPI.normalizePhone(phoneInput?.value || SocialActivityAPI.loadSavedPhone());
  }

  function requirePhone() {
    const phone = currentPhone();
    if (!/^1\d{10}$/.test(phone)) {
      throw new Error('请先填写正确的 11 位手机号');
    }
    SocialActivityAPI.savePhone(phone);
    return phone;
  }

  function showOffline() {
    if (!offlineBanner) return;
    offlineBanner.style.display = 'block';
    offlineBanner.textContent = MemberAPI.offlineMessage?.() || '无法连接服务器';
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

  function fillCategorySelects(list) {
    categories = list || [];
    const opts = categories.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
    if (pubCategory) {
      pubCategory.innerHTML = opts;
    }
    if (categoryFilter) {
      categoryFilter.innerHTML = `<option value="">全部分类</option>${categories.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}`;
    }
  }

  async function loadCategories() {
    try {
      const data = await SocialActivityAPI.listCategories();
      fillCategorySelects(data.categories || []);
    } catch (_) {
      fillCategorySelects(SocialActivityAPI.CATEGORY_FALLBACK);
    }
  }

  function renderActivityCard(activity, { showCreator = true, joined = false } = {}) {
    const fullTag = activity.isFull ? '<span class="sa-tag full">已满员</span>' : '';
    const joinedTag = joined || activity.myRegistration ? '<span class="sa-tag joined">已报名</span>' : '';
    const countLabel = activity.maxParticipants > 0
      ? `${activity.registrationCount}/${activity.maxParticipants} 人`
      : `${activity.registrationCount} 人报名`;
    const canRegister = activity.canRegister && !activity.myRegistration;
    const canCancel = !!activity.myRegistration && activity.phase === 'upcoming';
    const coverHtml = activity.coverUrl
      ? `<img class="sa-cover" src="${esc(activity.coverUrl)}?t=${Date.now()}" alt="">`
      : '';
    return `
      <article class="sa-card" data-id="${esc(activity.activityId)}">
        ${coverHtml}
        <h3>${esc(activity.title)}</h3>
        <p class="sa-meta">
          ${esc(formatDateTime(activity.startAt))}
          ${activity.endAt ? ` – ${esc(formatDateTime(activity.endAt))}` : ''}
          ${activity.location ? ` · ${esc(activity.location)}` : ''}
          ${showCreator && activity.creatorName ? `<br>发起人：${esc(activity.creatorName)}` : ''}
        </p>
        ${activity.description ? `<p class="sa-desc">${esc(activity.description)}</p>` : ''}
        <div class="sa-tags">
          <span class="sa-tag">${esc(activity.category || SocialActivityAPI.DEFAULT_CATEGORY)}</span>
          <span class="sa-tag ${statusClass(activity)}">${esc(statusLabel(activity))}</span>
          <span class="sa-tag">${esc(countLabel)}</span>
          ${fullTag}
          ${joinedTag}
        </div>
        <div class="sa-actions">
          ${canRegister ? `<button type="button" class="mq-btn mq-btn-primary" data-action="register">报名参加</button>` : ''}
          ${canCancel ? `<button type="button" class="mq-btn mq-btn-ghost" data-action="cancel">取消报名</button>` : ''}
        </div>
      </article>`;
  }

  function bindActivityActions(container) {
    container.querySelectorAll('[data-action="register"]').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        const id = e.target.closest('[data-id]')?.dataset.id;
        if (!id) return;
        try {
          const phone = requirePhone();
          btn.disabled = true;
          await SocialActivityAPI.register(id, phone);
          await loadBrowse();
          if (currentTab === 'mine') await loadMine();
        } catch (err) {
          alert(err.message || '报名失败');
        } finally {
          btn.disabled = false;
        }
      });
    });
    container.querySelectorAll('[data-action="cancel"]').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        const id = e.target.closest('[data-id]')?.dataset.id;
        if (!id || !window.confirm('确定取消报名吗？')) return;
        try {
          const phone = requirePhone();
          btn.disabled = true;
          await SocialActivityAPI.cancelRegistration(id, phone);
          await loadBrowse();
          if (currentTab === 'mine') await loadMine();
        } catch (err) {
          alert(err.message || '取消失败');
        } finally {
          btn.disabled = false;
        }
      });
    });
  }

  async function loadBrowse() {
    if (!MemberAPI.isOnlineMode?.()) {
      showOffline();
      return;
    }
    try {
      const phone = currentPhone();
      const data = await SocialActivityAPI.listActivities({
        phone: /^1\d{10}$/.test(phone) ? phone : undefined,
        q: searchInput?.value?.trim() || undefined,
        category: categoryFilter?.value || undefined,
        page: browsePage,
      });
      if (data.categories?.length) fillCategorySelects(data.categories);
      const items = data.activities || [];
      browseSummary.textContent = items.length
        ? `共 ${data.total || items.length} 场活动`
        : '暂无活动';
      if (!items.length) {
        browseList.innerHTML = '<div class="sa-empty">还没有活动，你可以切换到「发布活动」发起一场</div>';
        return;
      }
      browseList.innerHTML = items.map((a) => renderActivityCard(a)).join('');
      bindActivityActions(browseList);
    } catch (err) {
      browseList.innerHTML = `<div class="sa-empty">${esc(err.message || '加载失败')}</div>`;
    }
  }

  async function loadMine() {
    mineError.textContent = '';
    if (!MemberAPI.isOnlineMode?.()) {
      showOffline();
      return;
    }
    try {
      const phone = requirePhone();
      const data = await SocialActivityAPI.getMine(phone);
      if (data.categories?.length) fillCategorySelects(data.categories);
      const published = data.published || [];
      const joined = data.joined || [];
      minePublished.innerHTML = published.length
        ? published.map((a) => renderActivityCard({ ...a, myRegistration: null }, { showCreator: false })).join('')
        : '<div class="sa-empty">你还没有发布活动</div>';
      mineJoined.innerHTML = joined.length
        ? joined.map((r) => renderActivityCard({
          activityId: r.activityId,
          title: r.activityTitle,
          startAt: r.activityStartAt,
          location: r.activityLocation,
          description: '',
          category: '',
          registrationCount: 0,
          maxParticipants: 0,
          status: r.activityStatus,
          statusLabel: SocialActivityAPI.STATUS_LABELS[r.activityStatus] || r.activityStatus,
          phase: r.activityStatus,
          canRegister: false,
          myRegistration: r,
        }, { showCreator: false, joined: true })).join('')
        : '<div class="sa-empty">你还没有报名任何活动</div>';
      bindActivityActions(minePublished);
      bindActivityActions(mineJoined);
    } catch (err) {
      mineError.textContent = err.message || '加载失败';
      minePublished.innerHTML = '';
      mineJoined.innerHTML = '';
    }
  }

  function switchTab(tab) {
    currentTab = tab;
    document.querySelectorAll('.sa-tab').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.tab === tab);
    });
    $('panelBrowse').hidden = tab !== 'browse';
    $('panelPublish').hidden = tab !== 'publish';
    $('panelMine').hidden = tab !== 'mine';
    if (tab === 'browse') loadBrowse();
    if (tab === 'mine') loadMine();
    if (tab === 'publish') checkPublishCapability();
  }

  async function checkPublishCapability() {
    const gate = $('publishGate');
    const form = publishForm;
    if (publishError) publishError.textContent = '';
    try {
      const phone = currentPhone();
      if (!/^1\d{10}$/.test(phone)) {
        if (gate) {
          gate.hidden = false;
          gate.textContent = '请先填写手机号，开通主理人后可发起活动';
        }
        if (form) form.hidden = true;
        return;
      }
      SocialActivityAPI.savePhone(phone);
      const cap = await SocialActivityAPI.getHostCapability({ phone });
      if (cap.canCreate) {
        if (gate) gate.hidden = true;
        if (form) form.hidden = false;
      } else {
        if (gate) {
          gate.hidden = false;
          gate.textContent = cap.note || '尚未开通主理人权限，请联系工作人员申请后再发起活动';
        }
        if (form) form.hidden = true;
      }
    } catch (err) {
      if (gate) {
        gate.hidden = false;
        gate.textContent = err.message || '无法确认主理人权限';
      }
      if (form) form.hidden = true;
    }
  }

  document.querySelectorAll('.sa-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  searchInput?.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      browsePage = 1;
      loadBrowse();
    }, 300);
  });

  categoryFilter?.addEventListener('change', () => {
    browsePage = 1;
    loadBrowse();
  });

  $('btnRefreshBrowse')?.addEventListener('click', () => loadBrowse());

  phoneInput?.addEventListener('change', () => {
    SocialActivityAPI.savePhone(currentPhone());
    if (currentTab === 'browse') loadBrowse();
    if (currentTab === 'mine') loadMine();
  });

  pubCover?.addEventListener('change', () => {
    const file = pubCover.files?.[0];
    if (!file || !pubCoverPreview) return;
    pubCoverPreview.src = URL.createObjectURL(file);
    pubCoverPreview.classList.add('visible');
  });

  publishForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    publishError.textContent = '';
    try {
      const phone = requirePhone();
      const startAt = fromLocalInputValue($('pubStartAt').value);
      if (!startAt) throw new Error('请填写开始时间');
      const endAt = fromLocalInputValue($('pubEndAt').value);
      if (endAt && new Date(endAt) <= new Date(startAt)) {
        throw new Error('结束时间须晚于开始时间');
      }
      $('btnPublish').disabled = true;
      const created = await SocialActivityAPI.createActivity(phone, {
        title: $('pubTitle').value.trim(),
        category: pubCategory?.value || SocialActivityAPI.DEFAULT_CATEGORY,
        location: $('pubLocation').value.trim(),
        startAt,
        endAt,
        maxParticipants: parseInt($('pubMax').value, 10) || 0,
        description: $('pubDescription').value.trim(),
        contactInfo: $('pubContact').value.trim() || phone,
        status: 'published',
      });
      const coverFile = pubCover?.files?.[0];
      if (coverFile && created?.activity?.activityId) {
        await SocialActivityAPI.uploadCover(created.activity.activityId, phone, coverFile);
      }
      publishForm.reset();
      $('pubMax').value = '0';
      if (pubCoverPreview) {
        pubCoverPreview.classList.remove('visible');
        pubCoverPreview.removeAttribute('src');
      }
      alert('活动已提交审核，通过后将展示在社交活动页面。');
      switchTab('mine');
    } catch (err) {
      publishError.textContent = err.message || '发布失败';
    } finally {
      $('btnPublish').disabled = false;
    }
  });

  const savedPhone = SocialActivityAPI.loadSavedPhone();
  if (savedPhone && phoneInput) phoneInput.value = savedPhone;

  const defaultStart = new Date(Date.now() + 3 * 24 * 3600 * 1000);
  defaultStart.setMinutes(0, 0, 0);
  if ($('pubStartAt')) $('pubStartAt').value = toLocalInputValue(defaultStart.toISOString());
  const defaultEnd = new Date(defaultStart.getTime() + 2 * 3600 * 1000);
  if ($('pubEndAt')) $('pubEndAt').value = toLocalInputValue(defaultEnd.toISOString());

  loadCategories();
  if (!MemberAPI.isOnlineMode?.()) {
    showOffline();
  } else {
    loadBrowse();
  }
})();
