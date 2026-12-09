(function () {
  /** @type {Array<object>} */
  let usersCache = [];
  /** @type {Array<object>} */
  let rolesCache = [];
  let modalMode = 'create';

  let auditPage = 1;
  const AUDIT_PAGE_SIZE = 10;
  let auditQuery = '';
  let auditAction = '';
  /** @type {{ total: number, totalPages: number } | null} */
  let auditMeta = null;

  function $(id) { return document.getElementById(id); }

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }

  const SCOPE_LABEL = {
    all: '全部会员',
    own: '仅自己录入',
  };

  function canManageAccounts() {
    return AdminPermissions.can('system.users')
      || AdminPermissions.can('system:user:update')
      || AdminPermissions.can('system:user:create');
  }

  function roleSummary(user) {
    if (user?.rbacRoles?.length) {
      return user.rbacRoles.map((r) => r.name).join('、');
    }
    return ROLE_LABEL[user?.role] || user?.role || '—';
  }

  function renderRoleOptions(selectedIds = []) {
    const wrap = $('rbacRolesWrap');
    if (!wrap) return;
    if (!rolesCache.length) {
      wrap.innerHTML = '<p class="hint">暂无可用角色</p>';
      return;
    }
    const selected = new Set(selectedIds || []);
    wrap.innerHTML = `
      <div class="mq-rbac-role-list">
        ${rolesCache
    .filter((r) => r.status === 'active' && r.code !== 'super_admin')
    .map((r) => `
          <label class="mq-rbac-role-row">
            <input type="checkbox" name="rbacRole" value="${esc(r.roleId)}" ${selected.has(r.roleId) ? 'checked' : ''}>
            <span>${esc(r.name)}</span>
          </label>
        `).join('')}
      </div>`;
  }

  function readModalRoleIds() {
    return [...document.querySelectorAll('input[name="rbacRole"]:checked')].map((el) => el.value);
  }

  function readModalMemberScope() {
    const checked = document.querySelector('input[name="memberScope"]:checked');
    return checked?.value === 'own' ? 'own' : 'all';
  }

  function setModalMemberScope(scope) {
    const val = scope === 'own' ? 'own' : 'all';
    document.querySelectorAll('input[name="memberScope"]').forEach((el) => {
      el.checked = el.value === val;
    });
  }

  const ROLE_LABEL = {
    super_admin: '超级管理员',
    admin: '管理员',
    staff: '员工',
    readonly: '只读',
  };

  const ACTION_LABEL = {
    login_success: '登录成功',
    login_failed: '登录失败',
    change_password: '修改密码',
    change_admin_pin: '修改 PIN',
    create_admin_user: '创建账号',
    update_admin_user: '更新账号',
    purge_member: '永久删除会员',
  };

  async function ensureAuth() {
    if (AdminAuthSession.isLoggedIn()) return true;
    location.href = 'admin-shell.html#admin-users';
    return false;
  }

  function statusBadge(status) {
    const on = status === 'active';
    return `<span class="mq-admin-user-status ${on ? 'is-active' : 'is-disabled'}">${on ? '正常' : '已停用'}</span>`;
  }

  function renderUsers(users) {
    usersCache = users || [];
    if (!usersCache.length) {
      return '<p class="hint mq-admin-users-empty">暂无账号，点击右上角「新增用户」创建</p>';
    }
    const rows = usersCache.map((u) => {
      const canManage = u.role !== 'super_admin' && canManageAccounts();
      const actions = canManage ? `
        <div class="mq-admin-user-actions">
          <button type="button" class="btn-secondary mq-btn-sm" data-action="edit">编辑</button>
          <button type="button" class="btn-secondary mq-btn-sm ${u.status === 'active' ? 'mq-btn-danger-outline' : ''}" data-action="toggle" data-status="${u.status === 'active' ? 'disabled' : 'active'}">
            ${u.status === 'active' ? '停用' : '启用'}
          </button>
        </div>
      ` : '<span class="hint">—</span>';
      return `
        <tr data-id="${esc(u.adminId)}">
          <td><strong>${esc(u.username)}</strong></td>
          <td>${esc(u.displayName)}</td>
          <td><span class="mq-admin-user-role">${esc(roleSummary(u))}</span></td>
          <td>${esc(SCOPE_LABEL[u.memberScope] || u.memberScope || '—')}</td>
          <td>${statusBadge(u.status)}</td>
          <td class="mq-admin-user-time">${u.lastLoginAt ? esc(formatBeijingDateTime(u.lastLoginAt)) : '—'}</td>
          <td>${actions}</td>
        </tr>
      `;
    }).join('');
    return `
      <div class="mq-table-wrap">
        <table class="mq-table mq-admin-users-table">
          <thead>
            <tr>
              <th>登录账号</th>
              <th>显示名称</th>
              <th>角色</th>
              <th>数据范围</th>
              <th>状态</th>
              <th>最近登录</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    `;
  }

  function formatBeijingDateTime(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleString('zh-CN', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
  }

  function formatAuditResource(row) {
    const d = row.details || {};
    const user = row.username || d.username || '';
    switch (row.action) {
      case 'create_admin_user':
        return d.username ? `创建账号 · ${d.username}` : '创建账号';
      case 'update_admin_user':
        return d.username ? `更新账号 · ${d.username}` : (d.adminId ? `更新账号 · ${String(d.adminId).slice(0, 8)}` : '更新账号');
      case 'purge_member':
        return row.resource ? `永久删除会员 · ${row.resource}` : '永久删除会员';
      case 'login_success':
        return user && user !== 'pin' ? `登录成功 · ${user}` : (user ? 'PIN 登录成功' : '登录成功');
      case 'login_failed':
        return d.username ? `登录失败 · ${d.username}` : (user ? `登录失败 · ${user}` : '登录失败');
      case 'change_password':
        return user && user !== 'pin' ? `修改密码 · ${user}` : '修改密码';
      case 'change_admin_pin':
        return '修改管理 PIN';
      default:
        return row.resource || '—';
    }
  }

  function formatAuditAction(action) {
    return ACTION_LABEL[action] || action || '—';
  }

  function renderAudit(rows, meta) {
    if (!rows?.length) {
      const hint = meta?.total === 0 && (auditQuery || auditAction)
        ? '没有符合条件的审计记录'
        : '暂无记录';
      return `<p class="hint">${hint}</p>`;
    }
    return `
      <div class="mq-table-wrap">
        <table class="mq-table mq-admin-audit-table">
          <thead>
            <tr><th>时间</th><th>账号</th><th>操作</th><th>资源</th></tr>
          </thead>
          <tbody>${rows.map((r) => `
            <tr>
              <td class="mq-admin-user-time">${esc(formatBeijingDateTime(r.createdAt))}</td>
              <td>${esc(r.username && r.username !== 'pin' ? r.username : (r.details?.username || (r.username === 'pin' ? 'PIN' : '—')))}</td>
              <td><span class="mq-audit-action mq-audit-action--${esc(r.action)}">${esc(formatAuditAction(r.action))}</span></td>
              <td>${esc(formatAuditResource(r))}</td>
            </tr>
          `).join('')}</tbody>
        </table>
      </div>
    `;
  }

  function renderAuditPager(meta) {
    const pager = $('auditPager');
    if (!pager) return;
    if (!meta || meta.totalPages <= 1) {
      pager.classList.add('hidden');
      pager.innerHTML = '';
      return;
    }
    pager.classList.remove('hidden');
    const start = (meta.page - 1) * meta.pageSize + 1;
    const end = Math.min(meta.total, meta.page * meta.pageSize);
    pager.innerHTML = `
      <span class="mq-admin-audit-pager-info">第 ${meta.page} / ${meta.totalPages} 页 · 共 ${meta.total} 条（${start}–${end}）</span>
      <div class="mq-admin-audit-pager-btns">
        <button type="button" class="btn-secondary mq-btn-sm" id="auditPrevBtn" ${meta.page <= 1 ? 'disabled' : ''}>上一页</button>
        <button type="button" class="btn-secondary mq-btn-sm" id="auditNextBtn" ${meta.page >= meta.totalPages ? 'disabled' : ''}>下一页</button>
      </div>
    `;
    $('auditPrevBtn')?.addEventListener('click', () => {
      if (auditPage > 1) {
        auditPage -= 1;
        loadAudit();
      }
    });
    $('auditNextBtn')?.addEventListener('click', () => {
      if (auditMeta && auditPage < auditMeta.totalPages) {
        auditPage += 1;
        loadAudit();
      }
    });
  }

  function findUser(adminId) {
    return usersCache.find((u) => u.adminId === adminId) || null;
  }

  async function openModal(mode, user) {
    modalMode = mode;
    const isEdit = mode === 'edit';
    $('userModalTitle').textContent = isEdit ? '编辑用户' : '新增用户';
    $('userModalSubmit').textContent = isEdit ? '保存修改' : '创建账号';
    $('userModalError').textContent = '';
    $('editAdminId').value = isEdit ? (user?.adminId || '') : '';
    $('fieldUsername').classList.toggle('hidden', isEdit);
    $('fieldStatus').classList.toggle('hidden', !isEdit);
    $('modalUsername').value = isEdit ? (user?.username || '') : '';
    $('modalUsername').disabled = isEdit;
    $('modalDisplayName').value = user?.displayName || '';
    $('modalStatus').value = user?.status === 'disabled' ? 'disabled' : 'active';
    const isSuper = user?.role === 'super_admin';
    $('permSection')?.classList.toggle('hidden', isSuper);
    if (isSuper) {
      $('memberScopeRow')?.classList.add('hidden');
    } else {
      $('memberScopeRow')?.classList.remove('hidden');
      setModalMemberScope(user?.memberScope || 'all');
      renderRoleOptions(user?.roleIds?.length ? user.roleIds : []);
    }
    $('modalPassword').value = '';
    $('modalPassword').required = !isEdit;
    $('modalPasswordLabel').textContent = isEdit ? '重置密码（可选）' : '初始密码';
    $('modalPasswordHint').textContent = isEdit ? '留空则不修改密码' : '至少 8 位，须同时包含字母和数字';
    $('userModalBackdrop').classList.remove('hidden');
    $('userModalBackdrop').setAttribute('aria-hidden', 'false');
    $('userModal').classList.remove('hidden');
    if (!isEdit) $('modalUsername').focus();
    else $('modalDisplayName').focus();
  }

  function closeModal() {
    $('userModalForm')?.reset();
    $('editAdminId').value = '';
    $('userModalError').textContent = '';
    $('userModalBackdrop').classList.add('hidden');
    $('userModalBackdrop').setAttribute('aria-hidden', 'true');
    $('userModal').classList.add('hidden');
    $('modalUsername').disabled = false;
  }

  function bindUserTableActions() {
    const wrap = $('userTableWrap');
    wrap.querySelectorAll('[data-action="edit"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const user = findUser(btn.closest('tr')?.dataset?.id);
        if (user) openModal('edit', user);
      });
    });
    wrap.querySelectorAll('[data-action="toggle"]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const adminId = btn.closest('tr')?.dataset?.id;
        if (!adminId) return;
        const label = btn.dataset.status === 'disabled' ? '停用' : '启用';
        if (!confirm(`确定要${label}该账号吗？`)) return;
        try {
          await ManageAPI.updateAdminUser(adminId, { status: btn.dataset.status });
          await loadUsers();
          auditPage = 1;
          await loadAudit();
        } catch (e) {
          alert(e.message || '操作失败');
        }
      });
    });
  }

  async function loadUsers() {
    const data = await ManageAPI.listAdminUsers();
    const wrap = $('userTableWrap');
    wrap.innerHTML = renderUsers(data.users || []);
    bindUserTableActions();
  }

  function readAuditFiltersFromUi() {
    auditQuery = ($('auditSearch')?.value || '').trim();
    auditAction = ($('auditActionFilter')?.value || '').trim();
  }

  async function loadAudit() {
    const wrap = $('auditLogWrap');
    wrap.innerHTML = '<p class="hint">加载中…</p>';
    try {
      const audit = await ManageAPI.getAuditLog({
        page: auditPage,
        pageSize: AUDIT_PAGE_SIZE,
        q: auditQuery || undefined,
        action: auditAction || undefined,
      });
      auditMeta = {
        total: audit.total || 0,
        totalPages: audit.totalPages || 1,
        page: audit.page || auditPage,
        pageSize: audit.pageSize || AUDIT_PAGE_SIZE,
      };
      auditPage = auditMeta.page;
      wrap.innerHTML = renderAudit(audit.rows || [], auditMeta);
      renderAuditPager(auditMeta);
    } catch (e) {
      wrap.innerHTML = `<p class="error">${esc(e.message || '加载失败')}</p>`;
      renderAuditPager(null);
    }
  }

  function applyAuditSearch() {
    readAuditFiltersFromUi();
    auditPage = 1;
    loadAudit();
  }

  function clearAuditSearch() {
    auditQuery = '';
    auditAction = '';
    auditPage = 1;
    if ($('auditSearch')) $('auditSearch').value = '';
    if ($('auditActionFilter')) $('auditActionFilter').value = '';
    loadAudit();
  }

  function bindAuditToolbar() {
    $('auditSearchBtn')?.addEventListener('click', applyAuditSearch);
    $('auditClearBtn')?.addEventListener('click', clearAuditSearch);
    $('auditSearch')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') applyAuditSearch();
    });
    $('auditActionFilter')?.addEventListener('change', applyAuditSearch);
  }

  async function loadAll() {
    await Promise.all([loadUsers(), loadAudit()]);
  }

  async function submitModal(e) {
    e.preventDefault();
    const errEl = $('userModalError');
    if (errEl) errEl.textContent = '';
    const password = $('modalPassword')?.value || '';
    const roleIds = readModalRoleIds();
    try {
      if (modalMode === 'create') {
        if (!roleIds.length) {
          if (errEl) errEl.textContent = '请至少选择一个角色';
          return;
        }
        await ManageAPI.createAdminUser({
          username: $('modalUsername')?.value?.trim(),
          displayName: $('modalDisplayName')?.value?.trim(),
          password,
          memberScope: readModalMemberScope(),
          roleIds,
        });
      } else {
        const adminId = $('editAdminId')?.value;
        const patch = {
          displayName: $('modalDisplayName')?.value?.trim(),
          status: $('modalStatus')?.value,
          memberScope: readModalMemberScope(),
          roleIds,
        };
        if (password.trim()) patch.password = password;
        await ManageAPI.updateAdminUser(adminId, patch);
      }
      closeModal();
      await loadUsers();
      auditPage = 1;
      await loadAudit();
    } catch (err) {
      if (errEl) errEl.textContent = err.message || '保存失败';
    }
  }

  function bindModal() {
    $('btnOpenCreateUser')?.addEventListener('click', () => openModal('create'));
    $('userModalClose')?.addEventListener('click', closeModal);
    $('userModalCancel')?.addEventListener('click', closeModal);
    $('userModalBackdrop')?.addEventListener('click', closeModal);
    $('userModalForm')?.addEventListener('submit', submitModal);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !$('userModal')?.classList.contains('hidden')) closeModal();
    });
  }

  async function loadRoles() {
    const data = await ManageAPI.listRbacRoles();
    rolesCache = data.roles || [];
  }

  async function init() {
    if (!(await ensureAuth())) return;
    window.AdminNav?.mount?.('admin-users');
    bindModal();
    bindAuditToolbar();
    if (!canManageAccounts()) {
      $('btnOpenCreateUser')?.classList.add('hidden');
      $('userTableWrap').innerHTML = '<p class="error">当前账号无权管理用户，请联系管理员分配「账号管理」权限。</p>';
    } else {
      try {
        await loadRoles();
        await loadAll();
      } catch (e) {
        $('userTableWrap').innerHTML = `<p class="error">${esc(e.message || '加载失败')}</p>`;
      }
    }
    if (!AdminPermissions.can('system.audit') && !AdminPermissions.can('system:audit:view')) {
      document.querySelector('.mq-admin-audit-card')?.classList.add('hidden');
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
