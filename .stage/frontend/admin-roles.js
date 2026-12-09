(function () {
  let rolesCache = [];
  /** @type {Array<{ label: string, items: Array<{ code: string, name: string }> }>} */
  let navMenuGroups = [];
  let modalMode = 'create';

  function $(id) { return document.getElementById(id); }

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }

  function can(key) { return AdminPermissions.can(key); }

  function canEditRoles() {
    return can('system:role:update') || can('system:role:create');
  }

  function canDeleteRoles() {
    return can('system:role:delete');
  }

  function isProtectedRole(role) {
    return role?.code === 'super_admin';
  }

  function statusBadge(status) {
    const on = status === 'active';
    return `<span class="mq-admin-user-status ${on ? 'is-active' : 'is-disabled'}">${on ? '启用' : '禁用'}</span>`;
  }

  function renderTable(roles) {
    rolesCache = roles || [];
    if (!rolesCache.length) {
      return '<p class="hint">暂无角色</p>';
    }
    const rows = rolesCache.map((r) => {
      const sys = r.isSystem ? '<span class="mq-rbac-sys-tag">内置</span>' : '';
      const actions = [];
      if (can('system:role:view')) {
        actions.push(`<button type="button" class="btn-secondary mq-btn-sm" data-action="users" data-id="${esc(r.roleId)}">用户(${r.userCount || 0})</button>`);
      }
      if (canEditRoles()) {
        actions.push(`<button type="button" class="btn-secondary mq-btn-sm" data-action="edit" data-id="${esc(r.roleId)}">编辑</button>`);
        actions.push(`<button type="button" class="btn-secondary mq-btn-sm" data-action="copy" data-id="${esc(r.roleId)}">复制</button>`);
      }
      if (canEditRoles() && !isProtectedRole(r)) {
        actions.push(`<button type="button" class="btn-secondary mq-btn-sm ${r.status === 'active' ? 'mq-btn-danger-outline' : ''}" data-action="toggle" data-id="${esc(r.roleId)}" data-status="${r.status === 'active' ? 'disabled' : 'active'}">${r.status === 'active' ? '停用' : '启用'}</button>`);
      }
      if (canDeleteRoles() && !r.isSystem && !isProtectedRole(r)) {
        actions.push(`<button type="button" class="btn-secondary mq-btn-sm mq-btn-danger-outline" data-action="delete" data-id="${esc(r.roleId)}">删除</button>`);
      }
      return `
        <tr data-id="${esc(r.roleId)}">
          <td><strong>${esc(r.name)}</strong> ${sys}</td>
          <td><code>${esc(r.code)}</code></td>
          <td>${esc(r.description || '—')}</td>
          <td>${statusBadge(r.status)}</td>
          <td>${r.sort ?? 0}</td>
          <td>${esc(r.dataScope || 'all')}</td>
          <td>${r.userCount ?? 0}</td>
          <td><div class="mq-admin-user-actions">${actions.join('') || '—'}</div></td>
        </tr>`;
    }).join('');
    return `
      <div class="mq-table-wrap">
        <table class="mq-table mq-admin-users-table">
          <thead>
            <tr>
              <th>角色名称</th><th>编码</th><th>描述</th><th>状态</th>
              <th>排序</th><th>数据权限</th><th>用户数</th><th>操作</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>`;
  }

  async function loadRoles() {
    try {
      const data = await ManageAPI.listRbacRoles();
      $('roleTableWrap').innerHTML = renderTable(data.roles || []);
    } catch (e) {
      $('roleTableWrap').innerHTML = `<p class="error">${esc(e.message || '加载失败')}</p>`;
    }
  }

  async function loadNavMenus() {
    const data = await ManageAPI.getRbacNavMenus();
    navMenuGroups = data.groups || [];
  }

  function normalizeSelectedNavCodes(selectedCodes = []) {
    const selected = new Set(selectedCodes || []);
    if (selected.has('nav:heartpick')) {
      selected.delete('nav:heartpick');
      selected.add('nav:heartpick_live');
      selected.add('nav:heartpick_history');
    }
    if (selected.has('nav:member')) {
      selected.delete('nav:member');
      [
        'nav:member:dashboard', 'nav:member:members', 'nav:member:live',
        'nav:member:benefits', 'nav:member:dates', 'nav:member:match',
      ].forEach((c) => selected.add(c));
    }
    return selected;
  }

  function renderNavMenuCheckboxes(selectedCodes = [], disabled = false) {
    const wrap = $('rolePermTreeWrap');
    if (!wrap) return;
    if (!navMenuGroups.length) {
      wrap.innerHTML = '<p class="hint">菜单项加载失败</p>';
      return;
    }
    const selected = normalizeSelectedNavCodes(selectedCodes);
    wrap.innerHTML = navMenuGroups.map((group) => `
      <div class="mq-rbac-nav-group">
        <div class="mq-rbac-nav-group-label">${esc(group.label)}</div>
        <div class="mq-rbac-nav-group-body">
          ${(group.items || []).map((item) => {
    if (item.children?.length) {
      return `
              <div class="mq-rbac-nav-page">
                <div class="mq-rbac-nav-page-label">${esc(item.name)}</div>
                <div class="mq-rbac-nav-l3">
                  ${item.children.map((child) => `
                    <label class="mq-rbac-role-row mq-rbac-nav-l3-row">
                      <input type="checkbox" name="navMenu" value="${esc(child.code)}" ${selected.has(child.code) ? 'checked' : ''} ${disabled ? 'disabled' : ''}>
                      <span>${esc(child.name)}</span>
                    </label>
                  `).join('')}
                </div>
              </div>`;
    }
    return `
              <label class="mq-rbac-role-row mq-rbac-nav-l2-row">
                <input type="checkbox" name="navMenu" value="${esc(item.code)}" ${selected.has(item.code) ? 'checked' : ''} ${disabled ? 'disabled' : ''}>
                <span>${esc(item.name)}</span>
              </label>`;
  }).join('')}
        </div>
      </div>
    `).join('');
  }

  function readNavMenuCodes() {
    return [...document.querySelectorAll('input[name="navMenu"]:checked')].map((el) => el.value);
  }

  function openModal(mode, role) {
    modalMode = mode;
    $('roleModalError').textContent = '';
    $('editRoleId').value = role?.roleId || '';
    $('roleModalTitle').textContent = mode === 'create' ? '新增角色' : '编辑角色';
    $('roleName').value = role?.name || '';
    $('roleCode').value = role?.code || '';
    $('roleCode').disabled = mode === 'edit';
    $('roleDesc').value = role?.description || '';
    $('roleSort').value = role?.sort ?? 100;
    $('roleStatus').value = role?.status || 'active';
    $('roleDataScope').value = role?.dataScope || 'all';
    $('roleStatus').disabled = isProtectedRole(role);
    const navSelected = role?.navMenuCodes || role?.permissionCodes || [];
    const readonly = !canEditRoles() || isProtectedRole(role);
    renderNavMenuCheckboxes(navSelected, readonly);
    $('roleModalBackdrop').classList.remove('hidden');
    $('roleModal').classList.remove('hidden');
    document.body.classList.add('mq-rbac-modal-open');
  }

  function closeModal() {
    $('roleModalBackdrop').classList.add('hidden');
    $('roleModal').classList.add('hidden');
    document.body.classList.remove('mq-rbac-modal-open');
  }

  async function saveRole(e) {
    e.preventDefault();
    $('roleModalError').textContent = '';
    const payload = {
      name: $('roleName').value.trim(),
      code: $('roleCode').value.trim(),
      description: $('roleDesc').value.trim(),
      sort: parseInt($('roleSort').value, 10) || 0,
      status: $('roleStatus').value,
      dataScope: $('roleDataScope').value,
      permissionCodes: readNavMenuCodes(),
    };
    try {
      if (modalMode === 'create') {
        await ManageAPI.createRbacRole(payload);
      } else {
        await ManageAPI.updateRbacRole($('editRoleId').value, payload);
      }
      closeModal();
      await loadRoles();
    } catch (err) {
      $('roleModalError').textContent = err.message || '保存失败';
    }
  }

  async function showRoleUsers(roleId, roleName) {
    $('roleUsersTitle').textContent = `关联用户 · ${roleName}`;
    $('roleUsersBody').innerHTML = '<p class="hint">加载中…</p>';
    $('roleUsersBackdrop').classList.remove('hidden');
    $('roleUsersModal').classList.remove('hidden');
    try {
      const data = await ManageAPI.listRbacRoleUsers(roleId);
      const users = data.users || [];
      $('roleUsersBody').innerHTML = users.length
        ? `<ul class="mq-rbac-user-list">${users.map((u) => `<li><strong>${esc(u.username)}</strong> · ${esc(u.displayName)} · ${esc(u.status)}</li>`).join('')}</ul>`
        : '<p class="hint">暂无关联用户</p>';
    } catch (e) {
      $('roleUsersBody').innerHTML = `<p class="error">${esc(e.message || '加载失败')}</p>`;
    }
  }

  function closeUsersModal() {
    $('roleUsersBackdrop').classList.add('hidden');
    $('roleUsersModal').classList.add('hidden');
  }

  function bindEvents() {
    $('btnCreateRole')?.addEventListener('click', () => openModal('create'));
    $('roleModalClose')?.addEventListener('click', closeModal);
    $('roleModalCancel')?.addEventListener('click', closeModal);
    $('roleModalBackdrop')?.addEventListener('click', closeModal);
    $('roleModalForm')?.addEventListener('submit', saveRole);
    $('roleUsersClose')?.addEventListener('click', closeUsersModal);
    $('roleUsersBackdrop')?.addEventListener('click', closeUsersModal);

    $('roleTableWrap')?.addEventListener('click', async (e) => {
      const btn = e.target.closest('button[data-action]');
      if (!btn) return;
      const id = btn.dataset.id;
      const role = rolesCache.find((r) => r.roleId === id);
      try {
        if (btn.dataset.action === 'edit' && role) {
          const detail = await ManageAPI.getRbacRole(id);
          openModal('edit', detail.role);
        } else if (btn.dataset.action === 'copy') {
          await ManageAPI.copyRbacRole(id);
          await loadRoles();
        } else if (btn.dataset.action === 'toggle') {
          await ManageAPI.updateRbacRole(id, { status: btn.dataset.status });
          await loadRoles();
        } else if (btn.dataset.action === 'delete') {
          if (!confirm('确定删除该角色？')) return;
          await ManageAPI.deleteRbacRole(id);
          await loadRoles();
        } else if (btn.dataset.action === 'users') {
          showRoleUsers(id, role?.name || '');
        }
      } catch (err) {
        alert(err.message || '操作失败');
      }
    });
  }

  async function init() {
    if (!AdminAuthSession.isLoggedIn()) {
      location.href = 'admin-shell.html#admin-roles';
      return;
    }
    if (window.AdminSessionRestore?.tryRestore) {
      await AdminSessionRestore.tryRestore();
    }
    if (!can('system:role:view')) {
      $('roleTableWrap').innerHTML = '<p class="error">无权访问角色管理</p>';
      return;
    }
    if (can('system:role:create')) {
      $('btnCreateRole').hidden = false;
    }
    bindEvents();
    try {
      await loadNavMenus();
      await loadRoles();
    } catch (e) {
      $('roleTableWrap').innerHTML = `<p class="error">${esc(e.message || '加载失败')}</p>`;
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
