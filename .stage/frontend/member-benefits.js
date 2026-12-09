window.MemberBenefits = (function () {
  const $ = (id) => document.getElementById(id);
  let tierRows = [];
  let defaultTier = '体验会员';
  let loaded = false;

  function esc(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function syncDefaultTierOptions() {
    const sel = $('defaultTierSelect');
    if (!sel) return;
    const enabled = tierRows.filter((r) => r.enabled !== false);
    sel.innerHTML = enabled.map((r) =>
      `<option value="${esc(r.name)}"${r.name === defaultTier ? ' selected' : ''}>${esc(r.name)}</option>`).join('');
    if (!enabled.some((r) => r.name === defaultTier) && enabled[0]) {
      defaultTier = enabled[0].name;
      sel.value = defaultTier;
    }
  }

  function renderTierTable() {
    const body = $('tierDefBody');
    if (!body) return;
    if (!tierRows.length) {
      body.innerHTML = '<tr><td colspan="7" class="mq-empty">暂无等级，请新增</td></tr>';
      return;
    }
    body.innerHTML = tierRows.map((row, idx) => `
      <tr data-idx="${idx}">
        <td><input type="number" class="mq-input mq-tier-sort" data-field="sort" min="1" max="99" value="${row.sort ?? idx + 1}"></td>
        <td><input type="text" class="mq-input" data-field="name" maxlength="32" value="${esc(row.name)}"></td>
        <td><input type="number" class="mq-input" data-field="membershipDays" min="7" max="3650" value="${row.membershipDays ?? 90}"></td>
        <td><input type="number" class="mq-input" data-field="dateQuota" min="0" max="999" value="${row.dateQuota ?? 1}"></td>
        <td><input type="text" class="mq-input" data-field="description" maxlength="200" value="${esc(row.description || '')}"></td>
        <td class="mq-tier-check"><input type="checkbox" data-field="enabled"${row.enabled !== false ? ' checked' : ''}></td>
        <td><button type="button" class="btn-secondary mq-btn-sm btn-remove-tier" data-idx="${idx}">删</button></td>
      </tr>`).join('');

    body.querySelectorAll('input').forEach((input) => {
      input.addEventListener('change', () => readRowFromDom());
      input.addEventListener('input', () => readRowFromDom());
    });
    body.querySelectorAll('.btn-remove-tier').forEach((btn) => {
      btn.addEventListener('click', () => {
        const i = parseInt(btn.dataset.idx, 10);
        if (!Number.isNaN(i)) {
          tierRows.splice(i, 1);
          renderTierTable();
          syncDefaultTierOptions();
        }
      });
    });
  }

  function readRowFromDom() {
    const body = $('tierDefBody');
    if (!body) return;
    const rows = [...body.querySelectorAll('tr[data-idx]')];
    tierRows = rows.map((tr, idx) => {
      const get = (field) => tr.querySelector(`[data-field="${field}"]`);
      const name = String(get('name')?.value || '').trim();
      return {
        name,
        membershipDays: Math.min(3650, Math.max(7, parseInt(get('membershipDays')?.value, 10) || 90)),
        dateQuota: Math.min(999, Math.max(0, parseInt(get('dateQuota')?.value, 10) || 0)),
        description: String(get('description')?.value || '').trim().slice(0, 200),
        sort: Math.max(1, parseInt(get('sort')?.value, 10) || idx + 1),
        enabled: get('enabled')?.checked !== false,
      };
    }).filter((r) => r.name);
    syncDefaultTierOptions();
  }

  async function loadTiers() {
    const data = await ManageAPI.getMemberTiers();
    tierRows = (data.tierDefinitions || []).map((r, i) => ({
      name: r.name,
      membershipDays: r.membershipDays ?? 90,
      dateQuota: r.dateQuota ?? 1,
      description: r.description || '',
      sort: r.sort ?? i + 1,
      enabled: r.enabled !== false,
    }));
    defaultTier = data.defaultTier || tierRows[0]?.name || '体验会员';
    syncDefaultTierOptions();
    renderTierTable();
    loaded = true;
  }

  async function saveTiers() {
    readRowFromDom();
    const msg = $('tierSaveMsg');
    if (!tierRows.length) {
      if (msg) msg.textContent = '请至少保留一个等级';
      return;
    }
    const names = new Set();
    for (const r of tierRows) {
      if (names.has(r.name)) {
        if (msg) msg.textContent = `等级名称重复：${r.name}`;
        return;
      }
      names.add(r.name);
    }
    defaultTier = $('defaultTierSelect')?.value || defaultTier;
    if (msg) msg.textContent = '保存中…';
    try {
      await ManageAPI.saveMemberTiers({
        tierDefinitions: tierRows,
        defaultTier,
      });
      if (msg) msg.textContent = '✓ 会员权益配置已保存';
      await loadTiers();
      await window.MemberPool?.reloadMemberSystemOpts?.();
      await window.refreshMembershipConfig?.();
    } catch (e) {
      if (msg) msg.textContent = e.message || '保存失败';
    }
  }

  function bindOnce() {
    if (bindOnce.done) return;
    bindOnce.done = true;
    $('btnAddTier')?.addEventListener('click', () => {
      const n = tierRows.length + 1;
      tierRows.push({
        name: `新等级${n}`,
        membershipDays: 90,
        dateQuota: 3,
        description: '',
        sort: n,
        enabled: true,
      });
      renderTierTable();
      syncDefaultTierOptions();
    });
    $('btnSaveTiers')?.addEventListener('click', saveTiers);
    $('defaultTierSelect')?.addEventListener('change', () => {
      defaultTier = $('defaultTierSelect')?.value || defaultTier;
    });
  }

  async function init() {
    if (!$('tierDefBody')) return;
    bindOnce();
    try {
      await loadTiers();
    } catch (e) {
      const msg = $('tierSaveMsg');
      if (msg) msg.textContent = e.message || '加载会员权益失败';
    }
  }

  return { init, loadTiers, saveTiers };
})();
