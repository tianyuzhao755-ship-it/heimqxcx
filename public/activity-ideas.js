(function () {
  const list = document.getElementById('list'), error = document.getElementById('error');
  async function request(path, options = {}) {
    const pin = window.AdminPinSession.getPin();
    const res = await fetch(`${window.MemberAPI.getBase()}${path}`, { ...options, headers: { 'Content-Type': 'application/json', 'X-Admin-Pin': pin } });
    const data = await res.json(); if (!res.ok) throw new Error(data.error || '操作失败'); return data;
  }
  async function load() {
    try {
      const data = await request('/api/manage/activity-ideas'); list.replaceChildren(); error.textContent = '';
      if (!data.items.length) { list.textContent = '还没有提案'; return; }
      data.items.forEach(item => {
        const card = document.createElement('article'), content = document.createElement('p'), meta = document.createElement('small');
        content.textContent = item.content;
        meta.textContent = `${item.authorName}（${item.memberId}） · ${item.likes} 赞 · ${new Date(item.createdAt).toLocaleString()} · ${{pending:'待审核',approved:'已通过',rejected:'已拒绝'}[item.status] || item.status}`;
        card.append(content, meta);
        if (item.showOnHome) { const badge = document.createElement('strong'); badge.textContent = ' · 首页展示 / 下一期活动'; meta.append(badge); }
        [['approved','通过并展示'],['rejected','拒绝 / 下架']].forEach(([status, label]) => {
          if (item.status === status) return;
          const button = document.createElement('button'); button.textContent = label; if (status === 'rejected') button.className = 'reject';
          button.onclick = async () => { button.disabled = true; try { await request(`/api/manage/activity-ideas/${item.id}`, { method:'PATCH', body:JSON.stringify({status}) }); await load(); } catch (e) { error.textContent = e.message; button.disabled = false; } };
          card.append(button);
        });
        if (item.status === 'approved') {
          const button = document.createElement('button'); button.textContent = item.showOnHome ? '取消首页展示' : '设为首页展示';
          button.onclick = async () => { button.disabled = true; try { await request(`/api/manage/activity-ideas/${item.id}/home-display`, { method:'PATCH', body:JSON.stringify({showOnHome: !item.showOnHome}) }); await load(); } catch (e) { error.textContent = e.message; button.disabled = false; } };
          card.append(button);
        }
        list.append(card);
      });
    } catch (e) { list.textContent = ''; error.textContent = e.message + '，请先在管理平台登录。'; }
  }
  load();
})();
