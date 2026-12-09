(function () {
  const pinGate = document.getElementById('pinGate');
  const adminMain = document.getElementById('adminMain');
  const pinInput = document.getElementById('pinInput');
  const pinError = document.getElementById('pinError');
  const userTableBody = document.getElementById('userTableBody');
  const listSummary = document.getElementById('listSummary');
  const editorPanel = document.getElementById('editorPanel');
  const editorTitle = document.getElementById('editorTitle');
  const editorMsg = document.getElementById('editorMsg');
  const searchInput = document.getElementById('searchInput');

  let users = [];
  let editingId = null;
  let creating = false;
  let editAge = '95后';
  let editColor = '#D9FF00';

  function mountNav() {
    if (window.AdminNav) AdminNav.mount('#adminNavMount');
  }

  function showPinError(msg) {
    pinError.textContent = msg || '';
  }

  async function verifyPin(pin) {
    AdminPinSession.savePin(pin);
    await CoalAdminAPI.listUsers();
    pinGate.hidden = true;
    adminMain.hidden = false;
    await loadUsers();
  }

  function renderAgeGrid(container, selected, onPick) {
    container.innerHTML = CoalAppAPI.AGE_GROUPS.map((age) => `
      <button type="button" class="coal-age-btn ${selected === age ? 'active' : ''}" data-age="${age}">${age}</button>
    `).join('');
    container.querySelectorAll('.coal-age-btn').forEach((btn) => {
      btn.addEventListener('click', () => onPick(btn.dataset.age));
    });
  }

  function renderColorGrid(container, selected, onPick) {
    container.innerHTML = CoalAppAPI.COLOR_PRESETS.map((item) => `
      <button type="button" class="coal-color-item ${CoalAppAPI.normalizeColor(selected) === CoalAppAPI.normalizeColor(item.color) ? 'active' : ''}" data-color="${item.color}">
        <span class="coal-color-dot" style="background:${item.color}"></span>
        <span class="coal-color-label">${item.label}</span>
      </button>
    `).join('');
    container.querySelectorAll('.coal-color-item').forEach((btn) => {
      btn.addEventListener('click', () => onPick(btn.dataset.color));
    });
  }

  function renderTable() {
    if (!users.length) {
      userTableBody.innerHTML = '<tr><td colspan="9" class="coal-admin-empty">暂无客户资料</td></tr>';
      listSummary.textContent = '共 0 位客户';
      return;
    }
    listSummary.textContent = `共 ${users.length} 位客户`;
    userTableBody.innerHTML = users.map((user) => `
      <tr data-id="${user.id}">
        <td>${user.id}</td>
        <td><strong>${escapeHtml(user.name)}</strong></td>
        <td>${escapeHtml(user.phone || '—')}</td>
        <td>${escapeHtml(user.city || '')}</td>
        <td>${escapeHtml(user.mbti || '')}</td>
        <td><span class="coal-admin-theme"><i style="background:${user.customColor}"></i>${escapeHtml(user.themeLabel || '')}</span></td>
        <td>${user.profileComplete || 0}%</td>
        <td>Lv.${user.coalLevel || 1}</td>
        <td class="coal-admin-actions">
          <button type="button" class="btn-secondary btn-mini" data-action="edit">编辑</button>
          ${user.id === 1 ? '' : '<button type="button" class="btn-secondary btn-mini danger" data-action="delete">删除</button>'}
        </td>
      </tr>
    `).join('');

    userTableBody.querySelectorAll('[data-action="edit"]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        const id = parseInt(e.target.closest('tr').dataset.id, 10);
        openEditor(users.find((u) => u.id === id));
      });
    });
    userTableBody.querySelectorAll('[data-action="delete"]').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        const id = parseInt(e.target.closest('tr').dataset.id, 10);
        const user = users.find((u) => u.id === id);
        if (!user || !window.confirm(`确定删除「${user.name}」吗？`)) return;
        try {
          await CoalAdminAPI.deleteUser(id);
          if (editingId === id) closeEditor();
          await loadUsers();
        } catch (err) {
          alert(err.message || '删除失败');
        }
      });
    });
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  async function loadUsers() {
    const data = await CoalAdminAPI.listUsers(searchInput.value.trim());
    users = data.users || [];
    renderTable();
  }

  function refreshEditAgeGrid() {
    renderAgeGrid(document.getElementById('editAgeGrid'), editAge, (age) => {
      editAge = age;
      refreshEditAgeGrid();
    });
  }

  function refreshEditColorGrid() {
    renderColorGrid(document.getElementById('editColorGrid'), editColor, (color) => {
      editColor = color;
      refreshEditColorGrid();
    });
  }

  function openEditor(user) {
    creating = !user;
    editingId = user?.id || null;
    editorPanel.hidden = false;
    editorTitle.textContent = creating ? '新增客户' : `编辑客户 #${user.id}`;
    document.getElementById('editName').value = user?.name || '';
    document.getElementById('editPhone').value = user?.phone || '';
    document.getElementById('editCity').value = user?.city || '成都';
    document.getElementById('editMbti').value = user?.mbti || 'INFJ';
    document.getElementById('editBio').value = user?.bio || '';
    document.getElementById('editLevel').value = user?.coalLevel ?? 1;
    document.getElementById('editXp').value = user?.coalXp ?? 0;
    document.getElementById('levelRow').hidden = creating;
    editAge = user?.ageGroup || '95后';
    editColor = user?.customColor || '#D9FF00';
    refreshEditAgeGrid();
    refreshEditColorGrid();
    editorMsg.hidden = true;
  }

  function closeEditor() {
    editorPanel.hidden = true;
    editingId = null;
    creating = false;
  }

  document.getElementById('btnPinLogin').addEventListener('click', async () => {
    showPinError('');
    try {
      await verifyPin(pinInput.value.trim());
    } catch (err) {
      AdminPinSession.clearPin();
      showPinError(err.message || 'PIN 不正确');
    }
  });

  document.getElementById('btnSearch').addEventListener('click', () => loadUsers().catch((e) => alert(e.message)));
  document.getElementById('btnRefresh').addEventListener('click', () => loadUsers().catch((e) => alert(e.message)));
  document.getElementById('btnCreate').addEventListener('click', () => openEditor(null));
  document.getElementById('btnCloseEditor').addEventListener('click', closeEditor);

  document.getElementById('editorForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {
      name: document.getElementById('editName').value.trim(),
      phone: document.getElementById('editPhone').value.trim(),
      city: document.getElementById('editCity').value.trim(),
      mbti: document.getElementById('editMbti').value.trim().toUpperCase(),
      bio: document.getElementById('editBio').value.trim(),
      ageGroup: editAge,
      customColor: editColor,
      coalLevel: parseInt(document.getElementById('editLevel').value, 10) || 1,
      coalXp: parseInt(document.getElementById('editXp').value, 10) || 0,
    };
    if (!payload.name) {
      editorMsg.hidden = false;
      editorMsg.textContent = '昵称不能为空';
      editorMsg.className = 'coal-form-msg error';
      return;
    }
    const btn = document.getElementById('btnSaveUser');
    btn.disabled = true;
    try {
      if (creating) await CoalAdminAPI.createUser(payload);
      else await CoalAdminAPI.updateUser(editingId, payload);
      editorMsg.hidden = false;
      editorMsg.textContent = '保存成功';
      editorMsg.className = 'coal-form-msg success';
      await loadUsers();
      if (creating) closeEditor();
    } catch (err) {
      editorMsg.hidden = false;
      editorMsg.textContent = err.message || '保存失败';
      editorMsg.className = 'coal-form-msg error';
    } finally {
      btn.disabled = false;
    }
  });

  mountNav();
  if (AdminPinSession.getPin()) {
    verifyPin(AdminPinSession.getPin()).catch(() => {
      AdminPinSession.clearPin();
    });
  }
})();
