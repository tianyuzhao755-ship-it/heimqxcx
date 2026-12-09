(async function () {
  const eventId = await HeartPickAPI.ensureAdminEvent();
  if (!eventId) return;

  let records = [];
  let autoRefreshTimer = null;
  let adminCountdownTimer = null;
  let currentConfig = null;

  const $ = (id) => document.getElementById(id);

  function getSyncEventId() {
    return HeartPickAPI.parseEventId($('cfgEventId')?.value?.trim()) || eventId;
  }

  async function markHeartpickSeenForPage() {
    const syncId = getSyncEventId();
    if (!syncId || !HeartPickAPI.isOnlineMode()) return;
    try {
      const meta = await HeartPickAPI.fetchAllWithMeta(syncId);
      const count = meta.count ?? (meta.submissions?.length || 0);
      window.AdminNav?.markHeartpickSeen?.(syncId, count);
    } catch (_) {}
  }

  function countPicks(submissions) {
    return (submissions || []).reduce((n, s) => n + (s.picks?.length || 0), 0);
  }

  function isProfileComplete(link) {
    return !!(link && (link.wechat || link.name));
  }

  function bindStatus(sub) {
    const link = sub?.memberLink;
    const hasActivity = (sub?.picks?.length || 0) > 0 || (sub?.vibeTags?.length || 0) > 0;
    if (!link || (!link.phone && !link.wechat && !link.name)) {
      if (hasActivity) {
        return { key: 'submitted', label: '已提交', cls: 'badge-info badge-submitted' };
      }
      return { key: 'none', label: '未绑定', cls: 'badge-warn' };
    }
    if (isProfileComplete(link)) {
      return { key: 'full', label: '已绑定', cls: 'badge-ok' };
    }
    if (link.phone) {
      return { key: 'phone', label: '仅手机', cls: 'badge-partial' };
    }
    return { key: 'none', label: '未绑定', cls: 'badge-warn' };
  }

  function countLinked(submissions) {
    return (submissions || []).filter((s) => {
      const st = bindStatus(s);
      return st.key === 'full' || st.key === 'phone';
    }).length;
  }

  function countFullLinked(submissions) {
    return (submissions || []).filter((s) => bindStatus(s).key === 'full').length;
  }

  function normalizePhone(p) {
    const s = String(p || '').replace(/\s/g, '');
    return /^1\d{10}$/.test(s) ? s : '';
  }

  function canOpenProfile(sub) {
    if (!sub) return false;
    if (sub.memberId) return true;
    return !!normalizePhone(sub.memberLink?.phone);
  }

  function memberManageUrl(sub, num) {
    if (!canOpenProfile(sub)) return null;
    const phone = normalizePhone(sub.memberLink?.phone);
    const params = new URLSearchParams();
    if (sub.memberId) params.set('member', sub.memberId);
    if (phone) params.set('phone', phone);
    const syncId = getSyncEventId();
    if (syncId) params.set('event', syncId);
    const fromNum = num ?? sub.from;
    if (fromNum) params.set('number', String(fromNum));
    params.set('from', 'heartpick');
    return `member-manage.html?${params.toString()}`;
  }

  function clientProfileBtnHtml(sub, num) {
    if (!canOpenProfile(sub)) {
      return '<span class="profile-no-link" title="客户尚未绑定手机或会员资料">—</span>';
    }
    const url = memberManageUrl(sub, num);
    return `<a class="profile-link-btn profile-link-btn--table" href="${url}" target="_blank" rel="noopener" title="打开客户详细资料">📋 查看资料</a>`;
  }

  function maskPhone(phone) {
    const p = normalizePhone(phone) || String(phone || '').replace(/\s/g, '');
    if (p.length >= 11) return `${p.slice(0, 3)}****${p.slice(-4)}`;
    if (p.length >= 7) return `${p.slice(0, 3)}****${p.slice(-2)}`;
    return p ? '***' : '—';
  }

  function maskName(name) {
    const n = String(name || '').trim();
    if (!n) return '—';
    if (n.length === 1) return n;
    return `${n[0]}${'*'.repeat(Math.min(n.length - 1, 2))}`;
  }

  function maskWechat(wx) {
    const w = String(wx || '').trim();
    if (!w) return '—';
    if (w.length <= 2) return '**';
    return `${w.slice(0, 2)}***`;
  }

  function contactLabel(sub) {
    const link = sub?.memberLink;
    if (!link) return '—';
    if (link.wechat) return link.wechat;
    if (link.phone) return link.phone;
    if (link.name) return link.name;
    return '—';
  }

  function contactLabelMasked(sub) {
    const link = sub?.memberLink;
    if (!link) return '—';
    if (link.wechat) return maskWechat(link.wechat);
    if (link.phone) return maskPhone(link.phone);
    if (link.name) return maskName(link.name);
    return '—';
  }

  function contactTextHtml(sub) {
    const raw = contactLabel(sub);
    const masked = contactLabelMasked(sub);
    if (raw === '—' || raw === masked) {
      return '<span class="hint">—</span>';
    }
    return `<span class="contact-text" title="完整：${escHtml(raw)}">${escHtml(masked)}</span>`;
  }

  function guestNameHtml(sub, num) {
    const link = sub?.memberLink;
    const name = link?.name;
    if (name) {
      return `${escHtml(maskName(name))} <span class="hint" title="${escHtml(name)}">#${num ?? sub?.from ?? ''}</span>`;
    }
    return `编号 ${num ?? sub?.from ?? '—'}`;
  }

  function escHtml(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function participantLabel(num, sub) {
    return guestNameHtml(sub, num);
  }

  function bindBadgeHtml(sub) {
    const st = bindStatus(sub);
    const submitted = (sub?.picks?.length || 0) > 0 || !!sub?.timestamp;
    const extra = st.key !== 'submitted' && submitted
      ? '<span class="badge badge-muted" style="font-size:0.7rem">已提交</span>'
      : '';
    return `<span class="bind-badge-group"><span class="badge ${st.cls}">${st.label}</span>${extra}</span>`;
  }

  function updateFemaleCount() {
    const max = parseInt($('cfgMaxPeople').value, 10) || 24;
    const male = parseInt($('cfgMaleCount').value, 10) || 12;
    $('cfgFemaleCount').value = `${Math.max(0, max - male)} 人（编号 ${male + 1}～${max}）`;
  }

  function getCustomerUrl(id) {
    const origin = HeartPickAPI.getBase() || location.origin;
    const build = HeartPickAPI.buildPublicUrl || HeartPickAPI.buildUrl;
    return origin + build('select.html', id || eventId);
  }

  function updateCustomerLink() {
    const id = HeartPickAPI.parseEventId($('cfgEventId').value.trim()) || eventId;
    const full = getCustomerUrl(id);
    if ($('customerLinkBox')) $('customerLinkBox').textContent = full;
    if ($('customerLinkFallback')) $('customerLinkFallback').textContent = full;
    if ($('selectPageLink')) $('selectPageLink').href = full;
    return full;
  }

  function getActiveEventId() {
    return currentConfig?.eventId
      || HeartPickAPI.parseEventId($('cfgEventId')?.value?.trim())
      || eventId;
  }

  function showQrPanel(show) {
    const panel = $('qrPanel');
    if (!panel) return;
    if (show) {
      panel.removeAttribute('hidden');
      panel.open = true;
    } else {
      panel.setAttribute('hidden', '');
      panel.open = false;
    }
  }

  function renderQr(selectUrl) {
    const panel = $('qrPanel');
    const img = $('qrImage');
    const errEl = $('qrError');
    const id = getActiveEventId();
    if (!panel || !img || !id) return Promise.resolve(false);

    const link = selectUrl || updateCustomerLink();
    if ($('customerLinkBox')) $('customerLinkBox').textContent = link;

    const src = HeartPickAPI.getQrImageUrl(id);
    if (!src) {
      if (errEl) errEl.textContent = '未连接服务器，无法生成二维码';
      showQrPanel(true);
      return Promise.resolve(false);
    }

    return new Promise((resolve) => {
      img.onload = () => {
        if (errEl) errEl.textContent = '';
        showQrPanel(true);
        resolve(true);
      };
      img.onerror = () => {
        if (errEl) {
          errEl.textContent = '二维码加载失败，请重启 启动服务.bat 后刷新页面';
        }
        showQrPanel(true);
        resolve(false);
      };
      img.src = src;
    });
  }

  function formatAdminCountdown(ms) {
    if (ms == null || ms <= 0) return '挑选已截止';
    const h = Math.floor(ms / 3600000);
    const m = Math.floor((ms % 3600000) / 60000);
    const s = Math.floor((ms % 60000) / 1000);
    if (h > 0) return `剩余 ${h} 小时 ${m} 分`;
    if (m > 0) return `剩余 ${m} 分 ${s} 秒`;
    return `剩余 ${s} 秒`;
  }

  function startAdminCountdown() {
    if (adminCountdownTimer) clearInterval(adminCountdownTimer);
    adminCountdownTimer = setInterval(() => {
      if (!currentConfig || currentConfig.status !== 'open') return;
      currentConfig.selectMsLeft = Math.max(0, (currentConfig.selectMsLeft || 0) - 1000);
      if (currentConfig.selectMsLeft <= 0) {
        currentConfig.canSelect = false;
        if (!currentConfig.closedReason) {
          const dl = currentConfig.selectDeadline ? new Date(currentConfig.selectDeadline).getTime() : null;
          currentConfig.closedReason = (dl && Date.now() >= dl) ? 'deadline' : 'window';
        }
      }
      updateEventStatusUI();
    }, 1000);
  }

  function parseSelectDurationHours() {
    const raw = parseFloat($('cfgSelectDurationHours')?.value);
    if (!Number.isFinite(raw)) return 4;
    return Math.min(24, Math.max(0.05, Math.round(raw * 100) / 100));
  }

  function formatDurationHoursLabel(hours) {
    const h = Number(hours);
    if (!Number.isFinite(h) || h <= 0) return '—';
    const mins = Math.round(h * 60);
    if (mins < 60) return `${h} 小时（${mins} 分钟）`;
    if (mins % 60 === 0) return `${h} 小时`;
    return `${h} 小时（约 ${mins} 分钟）`;
  }

  function toDatetimeLocalValue(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function parseDatetimeLocalInput(value) {
    const v = (value || '').trim();
    if (!v) return null;
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) return undefined;
    return d.toISOString();
  }

  function formatDeadlineZh(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getMonth() + 1}月${d.getDate()}日 ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function mergeSavedEventConfig(saved) {
    if (!saved) return currentConfig;
    return {
      ...(currentConfig || {}),
      ...saved,
      canSelect: saved.canSelect !== false,
      selectOpen: saved.selectOpen !== false,
      selectClosesAt: saved.selectClosesAt ?? currentConfig?.selectClosesAt,
      selectDeadline: saved.selectDeadline ?? null,
      selectDurationHours: saved.selectDurationHours ?? currentConfig?.selectDurationHours,
      selectMsLeft: saved.selectMsLeft ?? 0,
      closedReason: saved.closedReason ?? null,
    };
  }

  function updateEventStatusUI() {
    const bar = $('eventStatusBar');
    const badge = $('eventStatusBadge');
    const hint = $('eventStatusHint');
    const btnClose = $('btnCloseEvent');
    const btnOpen = $('btnOpenEvent');
    if (!bar) return;

    if (!currentConfig) {
      bar.style.display = 'none';
      if (btnClose) btnClose.style.display = 'none';
      if (btnOpen) btnOpen.style.display = 'none';
      return;
    }

    bar.style.display = 'flex';
    const open = currentConfig.status === 'open';
    const hours = currentConfig.selectDurationHours || parseSelectDurationHours();
    const canSelect = currentConfig.canSelect !== false && (currentConfig.selectMsLeft ?? 0) > 0;
    const deadlineStr = formatDeadlineZh(currentConfig.selectDeadline);
    badge.textContent = open ? (canSelect ? '挑选进行中' : '挑选已截止') : '互选已结束';
    badge.className = 'badge ' + (open && canSelect ? 'open' : 'closed');
    if (open) {
      if (canSelect) {
        const parts = [];
        if (deadlineStr) parts.push(`截止 ${deadlineStr}`);
        parts.push(`窗口 ${formatDurationHoursLabel(hours)}`);
        parts.push(formatAdminCountdown(currentConfig.selectMsLeft));
        hint.textContent = `${parts.join(' · ')} · 截止后客户仅可查看推荐`;
      } else if (currentConfig.closedReason === 'deadline') {
        hint.textContent = deadlineStr
          ? `活动截止时间 ${deadlineStr} 已过 · 客户仅可查看推荐`
          : '活动填写已截止 · 客户仅可查看推荐';
      } else {
        hint.textContent = `挑选窗口 ${formatDurationHoursLabel(hours)} 已到期 · 可「重新开启互选」重置计时`;
      }
    } else {
      hint.textContent = '客户无法提交；点「重新开启互选」将按上方时长重新计时';
    }
    if (btnClose) btnClose.style.display = open ? 'inline-block' : 'none';
    if (btnOpen) btnOpen.style.display = open ? 'none' : 'inline-block';
  }

  function defaultSelectDeadlineLocal() {
    return toDatetimeLocalValue(new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString());
  }

  function applyDefaultDeadlineIfEmpty() {
    const el = $('cfgSelectDeadline');
    if (el && !el.value.trim()) {
      el.value = defaultSelectDeadlineLocal();
    }
  }

  async function loadConfig() {
    $('cfgEventId').value = eventId;
    applyDefaultDeadlineIfEmpty();
    if (!HeartPickAPI.isOnlineMode()) {
      $('configMsg').textContent = '请先通过 http://电脑IP:8080 访问（运行 启动服务.bat）';
      $('configMsg').style.color = '#dc2626';
      updateCustomerLink();
      updateEventStatusUI();
      return;
    }
    try {
      currentConfig = await HeartPickAPI.fetchConfig(eventId);
      $('cfgEventId').value = currentConfig.eventId;
      $('cfgTitle').value = currentConfig.title || '';
      $('cfgMaxPeople').value = currentConfig.maxPeople;
      $('cfgMaleCount').value = currentConfig.maleCount;
      $('cfgMaxPick').value = currentConfig.maxPick;
      if ($('cfgSelectDurationHours')) {
        $('cfgSelectDurationHours').value = currentConfig.selectDurationHours || 4;
      }
      if ($('cfgSelectDeadline')) {
        $('cfgSelectDeadline').value = toDatetimeLocalValue(currentConfig.selectDeadline);
      }
      const open = currentConfig.status === 'open';
      $('configMsg').textContent = open
        ? '✓ 互选已开启，客户可扫码进入'
        : '互选已结束，客户无法填写；可重新开启';
      $('configMsg').style.color = '#141414';
      const url = updateCustomerLink();
      if (open) await renderQr(url);
      else showQrPanel(false);
      if ($('customerLinkFallback')) $('customerLinkFallback').style.display = open ? 'none' : 'block';
      updateEventStatusUI();
      startAdminCountdown();
      markHeartpickSeenForPage();
    } catch (e) {
      if (e.code === 'NOT_ACTIVE') {
        applyDefaultDeadlineIfEmpty();
        $('configMsg').textContent = '本场尚未保存配置，填写后点击「保存活动配置」；保存后默认关闭，需手动开启互选';
        $('configMsg').style.color = '#666';
        showQrPanel(false);
        if ($('customerLinkFallback')) $('customerLinkFallback').style.display = 'block';
        currentConfig = null;
      } else {
        $('configMsg').textContent = e.message;
        $('configMsg').style.color = '#dc2626';
      }
      updateCustomerLink();
      updateEventStatusUI();
    }
    updateFemaleCount();
    loadPresets();
  }

  $('btnSaveConfig').addEventListener('click', async () => {
    const msg = $('configMsg');
    msg.textContent = '';
    msg.style.color = '';

    if (!HeartPickAPI.isOnlineMode()) {
      msg.style.color = '#dc2626';
      msg.textContent = '未连接服务器，请运行 启动服务.bat 后通过 http://IP:8080 打开本页';
      return;
    }

    const newId = $('cfgEventId').value.trim();
    const parsed = HeartPickAPI.parseEventId(newId);
    if (!parsed) {
      msg.style.color = '#dc2626';
      msg.textContent = '活动 ID 无效：须为 2～64 位，勿含 \\ / : * ? " < > | 等特殊符号';
      return;
    }
    if ($('cfgEventId').value !== parsed) {
      $('cfgEventId').value = parsed;
    }

    const maxP = parseInt($('cfgMaxPeople').value, 10);
    const male = parseInt($('cfgMaleCount').value, 10);
    if (male >= maxP) {
      msg.style.color = '#dc2626';
      msg.textContent = '男生人数必须小于总人数';
      return;
    }

    const selectDurationHours = parseSelectDurationHours();
    const parsedDeadline = parseDatetimeLocalInput($('cfgSelectDeadline')?.value);
    if (parsedDeadline === undefined) {
      msg.style.color = '#dc2626';
      msg.textContent = '活动截止时间格式无效';
      return;
    }
    const saveStatus = currentConfig?.status === 'open' ? 'open' : 'closed';

    const btn = $('btnSaveConfig');
    btn.disabled = true;
    btn.textContent = '保存中…';

    try {
      const result = await HeartPickAPI.saveConfig({
        eventId: parsed,
        previousEventId: eventId,
        title: $('cfgTitle').value.trim(),
        maxPeople: maxP,
        maleCount: male,
        maxPick: parseInt($('cfgMaxPick').value, 10),
        selectDurationHours,
        selectDeadline: parsedDeadline,
        resetPickWindow: saveStatus === 'open',
        status: saveStatus,
      });
      HeartPickAPI.saveAdminDailyEvent(parsed);
      try {
        currentConfig = mergeSavedEventConfig(await HeartPickAPI.fetchConfig(parsed));
      } catch (_) {
        currentConfig = mergeSavedEventConfig(result.config);
      }
      if ($('cfgSelectDeadline')) {
        $('cfgSelectDeadline').value = toDatetimeLocalValue(currentConfig.selectDeadline);
      }

      if (parsed !== eventId) {
        const retired = result.previousEventId || result.retiredPreviousId || eventId;
        sessionStorage.setItem('heartpick_retired_id', retired);
        HeartPickAPI.saveAdminLastEvent?.(parsed);
        HeartPickAPI.saveAdminDailyEvent?.(parsed);
        try {
          if (window.parent !== window && window.parent.AdminShell?.navigate) {
            window.parent.AdminShell.navigate('heartpick-live', `event=${encodeURIComponent(parsed)}`);
            return;
          }
        } catch (_) {}
        const target = HeartPickAPI.buildUrl('index.html', parsed);
        if (window.AdminEmbed?.navigate) window.AdminEmbed.navigate(target);
        else location.href = target;
        return;
      }

      msg.style.color = '#141414';
      const deadlineNote = parsedDeadline ? ` · 截止 ${formatDeadlineZh(parsedDeadline)}` : '';
      if (saveStatus === 'open') {
        msg.textContent = `✓ 已保存并开启 · 挑选窗口 ${formatDurationHoursLabel(selectDurationHours)}${deadlineNote}`;
        const url = result.selectUrl || updateCustomerLink();
        if ($('customerLinkBox')) $('customerLinkBox').textContent = url;
        if ($('customerLinkFallback')) $('customerLinkFallback').style.display = 'none';
        await renderQr(url);
      } else {
        msg.textContent = `✓ 已保存 · 活动默认关闭${deadlineNote} · 点击「重新开启互选」让客户填写`;
        showQrPanel(false);
        if ($('customerLinkFallback')) $('customerLinkFallback').style.display = 'block';
        updateCustomerLink();
      }
      updateEventStatusUI();
      startAdminCountdown();
      updateServerBox();
      await loadPresets();
    } catch (e) {
      msg.style.color = '#dc2626';
      msg.textContent = e.message || '保存失败';
    } finally {
      btn.disabled = false;
      btn.textContent = '保存活动配置';
    }
  });

  $('cfgMaxPeople').addEventListener('input', updateFemaleCount);
  $('cfgMaleCount').addEventListener('input', updateFemaleCount);
  $('cfgEventId').addEventListener('input', updateCustomerLink);

  async function changeEventStatus(status) {
    const msg = $('configMsg');
    const id = currentConfig?.eventId || eventId;
    const btnClose = $('btnCloseEvent');
    const btnOpen = $('btnOpenEvent');
    [btnClose, btnOpen].forEach((b) => { if (b) b.disabled = true; });
    try {
      try {
        await HeartPickAPI.setEventStatus(id, status);
        currentConfig = await HeartPickAPI.fetchConfig(id);
      } catch (e) {
        throw e;
      }
      const open = currentConfig.status === 'open';
      msg.style.color = '#141414';
      msg.textContent = open ? '✓ 已重新开启互选' : '✓ 已结束互选，客户无法继续填写';
      updateEventStatusUI();
      startAdminCountdown();
      if (open) {
        const url = updateCustomerLink();
        await renderQr(url);
        if ($('customerLinkFallback')) $('customerLinkFallback').style.display = 'none';
      } else {
        showQrPanel(false);
        if ($('customerLinkFallback')) $('customerLinkFallback').style.display = 'block';
      }
      updateServerBox();
    } catch (e) {
      msg.style.color = '#dc2626';
      msg.textContent = e.message || '操作失败';
    } finally {
      [btnClose, btnOpen].forEach((b) => { if (b) b.disabled = false; });
    }
  }

  $('btnCloseEvent')?.addEventListener('click', () => {
    if (!currentConfig) {
      $('configMsg').textContent = '请先保存活动配置';
      return;
    }
    if (!confirm('确定结束本场互选？结束后客户将无法继续填写。')) return;
    changeEventStatus('closed');
  });

  $('btnOpenEvent')?.addEventListener('click', () => {
    if (!currentConfig) {
      $('configMsg').textContent = '请先保存活动配置';
      return;
    }
    changeEventStatus('open');
  });

  let presetRows = [];
  let presetMeta = { maxPeople: 24, maleCount: 12 };

  function defaultPresetGender(num) {
    const male = presetMeta.maleCount ?? currentConfig?.maleCount ?? 12;
    return num <= male ? '男' : '女';
  }

  function maskPresetPhone(phone) {
    const p = normalizePhone(phone);
    if (p.length >= 11) return `${p.slice(0, 3)}****${p.slice(-4)}`;
    return p || '—';
  }

  function buildEmptyPresetRows(maxPeople, maleCount) {
    presetMeta = { maxPeople, maleCount };
    presetRows = [];
    for (let i = 1; i <= maxPeople; i++) {
      presetRows.push({ from: i, phone: '', gender: defaultPresetGender(i) });
    }
  }

  function mergePresetsIntoRows(presets) {
    const map = Object.fromEntries((presets || []).map((p) => [p.from, p]));
    presetRows = presetRows.map((row) => {
      const saved = map[row.from];
      if (!saved) return row;
      return {
        from: row.from,
        phone: normalizePhone(saved.phone) || saved.phone || '',
        gender: saved.gender || defaultPresetGender(row.from),
      };
    });
  }

  function countFilledPresets() {
    return presetRows.filter((r) => normalizePhone(r.phone)).length;
  }

  function updatePresetSummary() {
    const badge = $('presetCountBadge');
    const hint = $('presetSummaryHint');
    const max = presetMeta.maxPeople || currentConfig?.maxPeople || presetRows.length;
    const filled = countFilledPresets();
    if (badge) badge.textContent = `${filled} / ${max} 已预设`;
    if (badge) badge.className = `badge ${filled ? 'badge-ok' : 'badge-muted'}`;
    if (hint) {
      hint.textContent = filled
        ? `已预设 ${filled} 个编号 · 客户扫码后将自动填充手机号与性别`
        : '尚未预设，可在下方表格逐行填写或批量粘贴';
    }
  }

  function renderPresetTable() {
    const body = $('presetTableBody');
    if (!body) return;
    if (!presetRows.length) {
      body.innerHTML = '<tr><td colspan="4" class="hint" style="padding:20px;text-align:center">请先保存活动配置</td></tr>';
      updatePresetSummary();
      return;
    }
    body.innerHTML = presetRows.map((row) => {
      const phone = normalizePhone(row.phone);
      const filled = !!phone;
      const status = filled
        ? `<span class="badge badge-ok">已预设</span> <span class="hint">${escHtml(maskPresetPhone(phone))}</span>`
        : '<span class="badge badge-muted">未预设</span>';
      return `<tr class="${filled ? 'preset-filled' : 'preset-empty'}" data-from="${row.from}">
        <td class="col-num">${row.from}</td>
        <td class="col-gender">
          <select class="preset-gender-input" data-from="${row.from}">
            <option value="男"${row.gender === '男' ? ' selected' : ''}>男</option>
            <option value="女"${row.gender === '女' ? ' selected' : ''}>女</option>
          </select>
        </td>
        <td><input type="tel" class="preset-phone-input" data-from="${row.from}" maxlength="11"
          inputmode="numeric" placeholder="11 位手机号" value="${escHtml(phone)}" /></td>
        <td>${status}</td>
      </tr>`;
    }).join('');

    body.querySelectorAll('.preset-phone-input').forEach((input) => {
      input.addEventListener('input', () => {
        input.value = input.value.replace(/\D/g, '').slice(0, 11);
        const from = parseInt(input.dataset.from, 10);
        const row = presetRows.find((r) => r.from === from);
        if (row) row.phone = input.value;
        updatePresetSummary();
        const tr = input.closest('tr');
        if (tr) {
          tr.classList.toggle('preset-filled', !!normalizePhone(input.value));
          tr.classList.toggle('preset-empty', !normalizePhone(input.value));
        }
      });
    });
    body.querySelectorAll('.preset-gender-input').forEach((sel) => {
      sel.addEventListener('change', () => {
        const from = parseInt(sel.dataset.from, 10);
        const row = presetRows.find((r) => r.from === from);
        if (row) row.gender = sel.value;
      });
    });
    updatePresetSummary();
  }

  function collectPresetsForSave() {
    return presetRows
      .map((r) => ({
        from: r.from,
        phone: normalizePhone(r.phone),
        gender: r.gender || defaultPresetGender(r.from),
      }))
      .filter((r) => r.phone);
  }

  function parsePresetBulkLine(line) {
    line = line.trim();
    if (!line || /编号|手机|性别|phone|gender/i.test(line)) return null;
    const parts = line.split(/[,，\t]/).map((s) => s.trim()).filter(Boolean);
    if (parts.length < 3) return null;
    const from = parseInt(parts[0], 10);
    const phone = normalizePhone(parts[1]);
    let gender = parts[2];
    if (gender === 'M' || gender === 'm') gender = '男';
    if (gender === 'F' || gender === 'f') gender = '女';
    if (isNaN(from) || !phone || !['男', '女'].includes(gender)) return null;
    return { from, phone, gender };
  }

  async function loadPresets() {
    const msg = $('presetMsg');
    if (msg) msg.textContent = '';
    const syncId = getSyncEventId();
    const max = parseInt($('cfgMaxPeople')?.value, 10) || currentConfig?.maxPeople || 24;
    const male = parseInt($('cfgMaleCount')?.value, 10) || currentConfig?.maleCount || 12;
    buildEmptyPresetRows(max, male);
    if (!HeartPickAPI.isOnlineMode() || !syncId) {
      renderPresetTable();
      return;
    }
    try {
      const data = await HeartPickAPI.fetchNumberPresets(syncId);
      presetMeta.maxPeople = data.maxPeople || max;
      presetMeta.maleCount = data.maleCount || male;
      if (data.maxPeople && data.maxPeople !== presetRows.length) {
        buildEmptyPresetRows(data.maxPeople, data.maleCount || male);
      }
      mergePresetsIntoRows(data.presets || []);
      renderPresetTable();
    } catch (e) {
      if (msg) msg.textContent = e.code === 'NOT_CONFIGURED' ? '请先保存活动配置' : (e.message || '加载预设失败');
      renderPresetTable();
    }
  }

  $('btnReloadPresets')?.addEventListener('click', () => loadPresets());

  $('btnPresetParse')?.addEventListener('click', () => {
    const msg = $('presetMsg');
    if (msg) msg.textContent = '';
    const text = $('presetBulkInput')?.value || '';
    let added = 0;
    for (const line of text.split(/\r?\n/)) {
      const rec = parsePresetBulkLine(line);
      if (!rec) continue;
      const row = presetRows.find((r) => r.from === rec.from);
      if (!row || rec.from < 1 || rec.from > presetRows.length) continue;
      row.phone = rec.phone;
      row.gender = rec.gender;
      added++;
    }
    if (!added && text.trim()) {
      if (msg) msg.textContent = '未能解析有效行，格式：编号,手机号,性别';
    } else if (added) {
      if (msg) {
        msg.style.color = '#141414';
        msg.textContent = `已解析 ${added} 条到表格，请点击「保存编号预设」`;
      }
      renderPresetTable();
    }
  });

  $('btnPresetClear')?.addEventListener('click', () => {
    if (countFilledPresets() && !confirm('确定清空全部编号预设？')) return;
    presetRows.forEach((r) => { r.phone = ''; });
    renderPresetTable();
    const msg = $('presetMsg');
    if (msg) msg.textContent = '表格已清空，保存后生效';
  });

  $('btnSavePresets')?.addEventListener('click', async () => {
    const msg = $('presetMsg');
    if (msg) {
      msg.textContent = '';
      msg.style.color = '';
    }
    if (!HeartPickAPI.isOnlineMode()) {
      if (msg) {
        msg.style.color = '#dc2626';
        msg.textContent = '未连接服务器';
      }
      return;
    }
    const syncId = getSyncEventId();
    if (!syncId) {
      if (msg) msg.textContent = '请填写有效的活动 ID';
      return;
    }
    const presets = collectPresetsForSave();
    const btn = $('btnSavePresets');
    btn.disabled = true;
    btn.textContent = '保存中…';
    try {
      const result = await HeartPickAPI.saveNumberPresets(syncId, presets);
      mergePresetsIntoRows(result.presets || presets);
      renderPresetTable();
      if (msg) {
        msg.style.color = '#141414';
        msg.textContent = `✓ 已保存 ${result.presetCount ?? presets.length} 条编号预设`;
      }
    } catch (e) {
      if (msg) {
        msg.style.color = '#dc2626';
        msg.textContent = e.message || '保存失败';
      }
    } finally {
      btn.disabled = false;
      btn.textContent = '保存编号预设';
    }
  });

  $('cfgMaxPeople')?.addEventListener('change', () => {
    if (currentConfig) loadPresets();
  });
  $('cfgMaleCount')?.addEventListener('change', () => {
    if (currentConfig) loadPresets();
  });

  async function updateServerBox() {
    const box = $('serverBox');
    if (!HeartPickAPI.isOnlineMode()) {
      box.className = 'server-box offline';
      box.textContent = '请先运行 server/启动服务.bat';
      return;
    }
    try {
      const info = await HeartPickAPI.getServerInfo();
      box.className = 'server-box';
      const male = currentConfig?.maleCount ?? 12;
      const max = currentConfig?.maxPeople ?? 24;
      let statusText = '未配置';
      if (currentConfig) {
        statusText = currentConfig.status === 'open' ? '互选进行中' : '互选已结束';
      } else if (!info.config && info.eventId) {
        statusText = '未配置';
      }
      box.innerHTML = `✓ 已连接 · ${statusText}<br>男 1～${male} / 女 ${male + 1}～${max}`;
    } catch {
      box.className = 'server-box offline';
      box.textContent = '服务器无响应';
    }
  }

  let syncedSubmissions = [];
  let submissionLoading = false;
  let submissionSyncedOnce = false;
  let submissionFilter = 'all';
  let submissionPage = 1;
  const SUBMISSION_PAGE_SIZE = 20;
  let recommendationMap = {};
  const TAG_LIST = window.HEARTPICK_TAG_LIST || [];
  const MAX_VISIBLE_VIBE_TAGS = 3;

  function vibeTagChipHtml(id, map) {
    const t = map[id];
    if (t) {
      return `<span class="admin-tag-chip"><span class="admin-tag-emoji" aria-hidden="true">${escHtml(t.emoji)}</span><span class="admin-tag-label">${escHtml(t.label)}</span></span>`;
    }
    return `<span class="admin-tag-chip admin-tag-chip--raw">${escHtml(id)}</span>`;
  }

  function formatVibeTagsHtml(sub) {
    const ids = sub?.vibeTags || [];
    if (!ids.length) return '<span class="hint vibe-empty">未选</span>';
    const map = Object.fromEntries(TAG_LIST.map((t) => [t.id, t]));
    const allTitle = escHtml(formatVibeTagsText(sub));
    const visible = ids.slice(0, MAX_VISIBLE_VIBE_TAGS).map((id) => vibeTagChipHtml(id, map));
    const overflow = ids.length - MAX_VISIBLE_VIBE_TAGS;
    if (overflow > 0) {
      visible.push(`<span class="admin-tag-chip admin-tag-more" title="${allTitle}">+${overflow}</span>`);
    }
    return `<div class="admin-tags-wrap" title="${allTitle}">${visible.join('')}</div>`;
  }

  function formatPicksHtml(sub) {
    const picks = sub?.picks || [];
    if (!picks.length) return '<span class="hint">—</span>';
    const full = picks.join('、');
    const maxShow = 6;
    if (picks.length <= maxShow) {
      return `<span class="picks-text" title="${escHtml(full)}">${escHtml(full)}</span>`;
    }
    const short = `${picks.slice(0, maxShow).join('、')}…`;
    return `<span class="picks-text picks-truncated" title="${escHtml(full)}">${escHtml(short)}<span class="picks-count">共${picks.length}人</span></span>`;
  }

  function formatVibeTagsText(sub) {
    const ids = sub?.vibeTags || [];
    if (!ids.length) return '—';
    const map = Object.fromEntries(TAG_LIST.map((t) => [t.id, t]));
    return ids.map((id) => {
      const t = map[id];
      return t ? `${t.emoji}${t.label}` : id;
    }).join(' ');
  }

  function recTargetSub(item) {
    if (item.source === 'event' && item.number) {
      return getSubmissionByNum(item.number);
    }
    if (item.memberId) {
      return syncedSubmissions.find((s) => s.memberId === item.memberId) || null;
    }
    return null;
  }

  function recTargetLinkHtml(item) {
    const sub = recTargetSub(item);
    if (sub && canOpenProfile(sub)) {
      const url = memberManageUrl(sub, item.number);
      return `<a class="profile-link-btn" href="${url}" target="_blank" rel="noopener">查看资料</a>`;
    }
    if (item.memberId) {
      const url = `member-manage.html?member=${encodeURIComponent(item.memberId)}&from=heartpick`;
      return `<a class="profile-link-btn" href="${url}" target="_blank" rel="noopener">查看资料</a>`;
    }
    return '<span class="hint">—</span>';
  }

  function renderAdminRecItems(fromNum) {
    const rec = recommendationMap[fromNum];
    if (!rec?.items?.length) {
      return '<p class="hint" style="padding:8px 0">暂无契合推荐（需客户先选标签）</p>';
    }
    return `<div class="admin-rec-list">${rec.items.map((item) => {
      const src = item.source === 'event' ? '现场' : '煤球库';
      const num = item.number ? `#${item.number}` : '';
      const tags = (item.tagLabels || []).slice(0, 4).join(' · ') || '—';
      return `<div class="admin-rec-item">
        <div class="admin-rec-head">
          <span class="admin-rec-score">${item.score}% 契合</span>
          <span class="admin-rec-src">${src}</span>
        </div>
        <div class="admin-rec-name">${escHtml(item.displayName)}${num ? ` · ${num}` : ''} · ${escHtml(item.gender || '')}${item.city ? ` · ${escHtml(item.city)}` : ''}</div>
        <div class="admin-rec-tags">${escHtml(tags)}</div>
        <div class="admin-rec-actions">${recTargetLinkHtml(item)}</div>
      </div>`;
    }).join('')}</div>
    <p class="hint admin-rec-note">主理人可见完整资料 · 客户端展示为随机 2～3 条且信息模糊</p>`;
  }

  function toggleRecDetail(scope, fromNum) {
    const row = document.getElementById(`rec-detail-${scope}-${fromNum}`);
    const btn = document.getElementById(`rec-toggle-${scope}-${fromNum}`);
    if (!row || !btn) return;
    const open = row.style.display !== 'none';
    row.style.display = open ? 'none' : 'table-row';
    btn.textContent = open ? `展开(${recommendationMap[fromNum]?.items?.length || 0})` : '收起';
  }

  window.toggleRecDetail = toggleRecDetail;

  async function loadRecommendationsForAdmin(syncId) {
    recommendationMap = {};
    if (!syncedSubmissions.length) return;
    try {
      const data = await HeartPickAPI.fetchRecommendationsBatch(syncId, { limit: 3 });
      recommendationMap = data.map || {};
    } catch (_) {
      recommendationMap = {};
    }
  }

  function recSummaryCell(fromNum, scope) {
    const sc = scope || 'sub';
    const rec = recommendationMap[fromNum];
    const count = rec?.items?.length || 0;
    if (!count) return '<span class="hint">—</span>';
    return `<button type="button" class="rec-toggle-btn" id="rec-toggle-${sc}-${fromNum}" onclick="toggleRecDetail('${sc}', ${fromNum})">展开(${count})</button>`;
  }

  function submissionMatchesFilter(sub, filter) {
    if (filter === 'all') return true;
    const st = bindStatus(sub);
    if (filter === 'full') return st.key === 'full';
    if (filter === 'phone') return st.key === 'phone';
    if (filter === 'submitted') return st.key === 'submitted';
    if (filter === 'none') return st.key === 'none';
    if (filter === 'tagged') return (sub.vibeTags || []).length > 0;
    return true;
  }

  function getFilteredSubmissions() {
    return syncedSubmissions.filter((s) => submissionMatchesFilter(s, submissionFilter));
  }

  function formatSubmissionTime(ts) {
    if (!ts) return '—';
    return new Date(ts).toLocaleString('zh-CN', {
      month: 'numeric',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  function copyContactBtnHtml(sub) {
    const raw = contactLabel(sub);
    if (raw === '—') {
      return '<span class="hint">—</span>';
    }
    return `<button type="button" class="btn-icon copy-contact-btn" data-copy="${encodeURIComponent(raw)}" title="复制完整联系方式">复制</button>`;
  }

  function renderSubmissionLoading() {
    const el = $('submissionList');
    const toolbar = $('submissionToolbar');
    if (toolbar) toolbar.hidden = true;
    if (el) {
      el.innerHTML = `<div class="submission-loading" role="status">
        <div class="spinner"></div>
        <p>正在同步绑定列表…</p>
      </div>`;
    }
  }

  function renderSubmissionEmpty(message) {
    const el = $('submissionList');
    const toolbar = $('submissionToolbar');
    if (toolbar) toolbar.hidden = true;
    if (!el) return;
    el.innerHTML = `<div class="submission-empty" id="submissionEmpty">
      <div class="submission-empty-icon">📋</div>
      <h3>暂无提交记录</h3>
      <p class="hint">${escHtml(message || '点击「同步本场提交」加载本场客户的绑定与心动数据')}</p>
    </div>`;
  }

  function renderSubmissionRow(s) {
    const fromNum = Number(s.from);
    const bindHtml = bindBadgeHtml(s);
    const timeHtml = `<time datetime="${escHtml(s.timestamp || '')}">${formatSubmissionTime(s.timestamp)}</time>`;
    const mobileHead = `<tr class="bind-row bind-row-mobile-head" data-from="${fromNum}">
      <td colspan="10">
        <div class="bind-row-mobile-head-inner">
          <strong class="bind-row-mobile-num">#${fromNum}</strong>
          <span class="bind-row-mobile-gender">${escHtml(s.gender || '—')}</span>
          <span class="bind-row-mobile-time">${timeHtml}</span>
        </div>
      </td>
    </tr>`;
    const body = `<tr class="bind-row bind-row-body" data-from="${fromNum}">
      <td class="col-num bind-row-desktop-only" data-label="编号">${fromNum}</td>
      <td class="col-gender bind-row-desktop-only" data-label="性别">${escHtml(s.gender || '—')}</td>
      <td class="col-guest" data-label="嘉宾">${guestNameHtml(s, fromNum)}</td>
      <td class="col-bind" data-label="绑定状态">${bindHtml}</td>
      <td class="col-contact" data-label="联系">${contactTextHtml(s)}</td>
      <td class="admin-tags-cell col-tags" data-label="vibe 标签">${formatVibeTagsHtml(s)}</td>
      <td class="col-picks" data-label="心动">${formatPicksHtml(s)}</td>
      <td class="col-profile" data-label="资料">${clientProfileBtnHtml(s, fromNum)}</td>
      <td class="col-time bind-row-desktop-only" data-label="时间">${timeHtml}</td>
      <td class="col-actions" data-label="操作">
        <div class="bind-row-actions">
          ${copyContactBtnHtml(s)}
          <button class="del-btn sub-del-btn" type="button" data-from="${fromNum}" title="删除后可重新填写">删</button>
        </div>
      </td>
    </tr>`;
    return mobileHead + body;
  }

  window.renderSubmissionList = function (submissions) {
    syncedSubmissions = submissions || [];
    const el = $('submissionList');
    const toolbar = $('submissionToolbar');
    if (!el) return;

    if (submissionLoading) {
      renderSubmissionLoading();
      return;
    }

    if (!syncedSubmissions.length) {
      if (submissionSyncedOnce) {
        renderSubmissionEmpty('本场暂无客户提交，请确认扫码链接与活动 ID 一致');
      } else {
        renderSubmissionEmpty();
      }
      return;
    }

    const filtered = getFilteredSubmissions();
    const totalPages = Math.max(1, Math.ceil(filtered.length / SUBMISSION_PAGE_SIZE));
    if (submissionPage > totalPages) submissionPage = totalPages;
    if (submissionPage < 1) submissionPage = 1;
    const start = (submissionPage - 1) * SUBMISSION_PAGE_SIZE;
    const pageRows = filtered.slice(start, start + SUBMISSION_PAGE_SIZE);

    const fullLinked = countFullLinked(syncedSubmissions);
    const phoneOnly = syncedSubmissions.filter((s) => bindStatus(s).key === 'phone').length;
    const submittedOnly = syncedSubmissions.filter((s) => bindStatus(s).key === 'submitted').length;
    const taggedCount = syncedSubmissions.filter((s) => (s.vibeTags || []).length > 0).length;

    if (toolbar) toolbar.hidden = false;

    const filterHint = filtered.length !== syncedSubmissions.length
      ? `<span class="hint">筛选显示 ${filtered.length} / ${syncedSubmissions.length} 人</span>`
      : '';

    let listHtml;
    if (filtered.length === 0) {
      listHtml = '<div class="submission-empty" style="margin-top:8px;padding:20px"><p class="hint">当前筛选条件下无匹配记录，请调整筛选</p></div>';
    } else {
      const tableHtml = `<div class="bind-scroll table-scroll">
      <table class="bind-table">
        <thead><tr>
          <th class="col-num">编号</th><th class="col-gender">性别</th><th class="col-guest">嘉宾</th><th class="col-bind">绑定状态</th><th class="col-contact">联系</th>
          <th class="col-tags">vibe 标签</th><th class="col-picks">心动</th><th class="col-profile">资料</th><th class="col-time">时间</th><th class="col-actions">操作</th>
        </tr></thead>
        <tbody>${pageRows.map((s) => renderSubmissionRow(s)).join('')}</tbody>
      </table>
    </div>
    <p class="bind-scroll-hint submission-scroll-hint">表格较宽时可左右滑动查看完整列</p>`;
      const pageHtml = filtered.length > SUBMISSION_PAGE_SIZE
        ? `<div class="submission-pagination">
          <span>第 ${submissionPage} / ${totalPages} 页 · 本页 ${pageRows.length} 条</span>
          <span>
            <button type="button" class="btn-secondary" id="subPagePrev" ${submissionPage <= 1 ? 'disabled' : ''}>上一页</button>
            <button type="button" class="btn-secondary" id="subPageNext" ${submissionPage >= totalPages ? 'disabled' : ''}>下一页</button>
          </span>
        </div>`
        : `<p class="hint" style="margin-top:8px">共 ${filtered.length} 条${filtered.length > 12 ? ' · 列表可滚动查看' : ''}</p>`;
      listHtml = tableHtml + pageHtml;
    }

    el.innerHTML = `<div class="submission-summary">
      <span class="badge">${syncedSubmissions.length} 人已提交</span>
      <span class="badge badge-ok">${fullLinked} 已绑定</span>
      ${phoneOnly ? `<span class="badge badge-partial">${phoneOnly} 仅手机</span>` : ''}
      ${submittedOnly ? `<span class="badge badge-info">${submittedOnly} 已提交未绑</span>` : ''}
      ${taggedCount ? `<span class="badge badge-muted">${taggedCount} 已选标签</span>` : ''}
      ${filterHint}
    </div>
    ${listHtml}`;

    const prev = $('subPagePrev');
    const next = $('subPageNext');
    if (prev) prev.onclick = () => { submissionPage -= 1; renderSubmissionList(syncedSubmissions); };
    if (next) next.onclick = () => { submissionPage += 1; renderSubmissionList(syncedSubmissions); };

    el.querySelectorAll('.copy-contact-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        let text = '';
        try {
          text = decodeURIComponent(btn.getAttribute('data-copy') || '');
        } catch (_) {
          text = btn.getAttribute('data-copy') || '';
        }
        try {
          await navigator.clipboard.writeText(text);
          btn.classList.add('copied');
          const prevLabel = btn.textContent;
          btn.textContent = '已复制';
          setTimeout(() => {
            btn.classList.remove('copied');
            btn.textContent = prevLabel;
          }, 1500);
        } catch (_) {
          btn.textContent = '失败';
        }
      });
    });

    el.querySelectorAll('.sub-del-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const from = parseInt(btn.getAttribute('data-from'), 10);
        if (!isNaN(from) && from >= 1) window.deleteSubmission(from);
      });
    });
  };

  function initSubmissionListToolbar() {
    document.querySelectorAll('.sub-filter-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        document.querySelectorAll('.sub-filter-chip').forEach((c) => c.classList.remove('on'));
        chip.classList.add('on');
        submissionFilter = chip.getAttribute('data-filter') || 'all';
        submissionPage = 1;
        renderSubmissionList(syncedSubmissions);
      });
    });
  }

  let submissionDeleteInFlight = false;

  window.deleteSubmission = async function (from) {
    const num = parseInt(from, 10);
    if (isNaN(num) || num < 1) return;
    if (submissionDeleteInFlight) return;
    if (!confirm(`确定删除编号 ${num} 的提交？\n对方刷新页面后可重新填写。`)) return;
    const errEl = $('storageError');
    errEl.textContent = '';
    errEl.style.color = '';
    const syncId = getSyncEventId();
    const delBtns = document.querySelectorAll(`.sub-del-btn[data-from="${num}"]`);
    submissionDeleteInFlight = true;
    delBtns.forEach((b) => {
      b.disabled = true;
      b.dataset.prevLabel = b.textContent;
      b.textContent = '…';
    });
    try {
      await HeartPickAPI.deleteSubmission(num, syncId);
      syncedSubmissions = syncedSubmissions.filter((s) => Number(s.from) !== num);
      renderSubmissionList(syncedSubmissions);
      records = HeartPickAPI.submissionsToRecords(syncedSubmissions);
      renderRecords();
      resultsVisible = false;
      $('resultsCard').style.display = 'none';
      errEl.style.color = '#141414';
      errEl.textContent = syncedSubmissions.length
        ? `已删除编号 ${num}，当前 ${syncedSubmissions.length} 人已提交`
        : `已删除编号 ${num}，暂无提交`;
    } catch (e) {
      errEl.textContent = e.message === 'OFFLINE' ? '请先连接服务器' : (e.message || '删除失败');
      delBtns.forEach((b) => {
        b.disabled = false;
        b.textContent = b.dataset.prevLabel || '删';
      });
    } finally {
      submissionDeleteInFlight = false;
    }
  };

  window.importFromServer = async function () {
    const errEl = $('storageError');
    errEl.textContent = '';
    errEl.style.color = '';
    const syncId = getSyncEventId();
    if (!syncId) {
      errEl.textContent = '请填写有效的活动 ID';
      return;
    }
    submissionLoading = true;
    renderSubmissionLoading();
    try {
      const result = await HeartPickAPI.fetchAllWithMeta(syncId);
      const subs = result.submissions || [];
      await loadRecommendationsForAdmin(syncId);
      submissionLoading = false;
      submissionSyncedOnce = true;
      renderSubmissionList(subs);
      if (subs.length === 0) {
        errEl.textContent = `活动「${syncId}」暂无提交，请确认客户扫码链接与活动 ID 一致`;
        records = [];
        renderRecords();
        window.AdminNav?.refreshBadges?.();
        return;
      }
      records = HeartPickAPI.submissionsToRecords(subs);
      const peopleCount = subs.length;
      const pickCount = result.pickCount ?? countPicks(subs);
      const fullCount = countFullLinked(subs);
      const phoneCount = subs.filter((s) => bindStatus(s).key === 'phone').length;
      errEl.style.color = '#141414';
      let msg = `已同步 ${peopleCount} 人 · ${pickCount} 次心动选择 · ${fullCount} 人完整绑定`;
      if (phoneCount) msg += ` · ${phoneCount} 人仅手机`;
      if (syncId !== eventId) {
        msg += `（按表单 ID：${syncId}）`;
      }
      errEl.textContent = msg;
      renderRecords();
      refreshResultsIfVisible();
      window.AdminNav?.refreshBadges?.();
    } catch (e) {
      submissionLoading = false;
      submissionSyncedOnce = true;
      renderSubmissionList(syncedSubmissions);
      errEl.textContent = e.message === 'OFFLINE' ? '请先连接服务器' : (e.message || '同步失败');
    }
  };

  window.toggleAutoRefresh = function () {
    const btn = $('autoRefreshBtn');
    if (autoRefreshTimer) {
      clearInterval(autoRefreshTimer);
      autoRefreshTimer = null;
      btn.textContent = '开启自动刷新';
      return;
    }
    importFromServer();
    autoRefreshTimer = setInterval(importFromServer, 8000);
    btn.textContent = '停止自动刷新';
  };

  window.loadSample = function () {
    $('csvInput').value = `3,7\n3,12\n7,3\n12,7`;
    parseCsv();
  };

  function parseLine(line) {
    line = line.trim();
    if (!line) return null;
    const parts = line.split(/[,，\t]/).map((s) => s.trim());
    let from, to;
    if (parts.length >= 3 && isNaN(parts[0])) {
      from = parseInt(parts[1], 10);
      to = parseInt(parts[2], 10);
    } else if (parts.length >= 2) {
      from = parseInt(parts[parts.length - 2], 10);
      to = parseInt(parts[parts.length - 1], 10);
    } else return null;
    if (isNaN(from) || isNaN(to) || from === to) return null;
    return { from, to };
  }

  window.parseCsv = function () {
    const text = $('csvInput').value;
    const errEl = $('parseError');
    errEl.textContent = '';
    let added = 0;
    for (const line of text.split(/\r?\n/)) {
      if (/选择人|被选择|event_id/i.test(line)) continue;
      const rec = parseLine(line);
      if (rec && !records.some((r) => r.from === rec.from && r.to === rec.to)) {
        records.push(rec);
        added++;
      }
    }
    if (added === 0 && text.trim()) errEl.textContent = '未能解析有效记录';
    $('csvInput').value = '';
    renderRecords();
  };

  window.importFile = function (e) {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      $('csvInput').value = ev.target.result;
      parseCsv();
    };
    reader.readAsText(file, 'UTF-8');
    e.target.value = '';
  };

  window.addManual = function () {
    const from = parseInt($('fromNum').value, 10);
    const to = parseInt($('toNum').value, 10);
    if (isNaN(from) || isNaN(to) || from === to) {
      alert('请输入有效的不同编号');
      return;
    }
    if (!records.some((r) => r.from === from && r.to === to)) {
      records.push({ from, to });
      renderRecords();
    }
    $('fromNum').value = '';
    $('toNum').value = '';
  };

  window.removeRecord = function (i) {
    records.splice(i, 1);
    renderRecords();
    $('resultsCard').style.display = 'none';
  };

  window.clearAll = function () {
    if (records.length && !confirm('确定清空？')) return;
    records = [];
    renderRecords();
    $('resultsCard').style.display = 'none';
  };

  function renderRecords() {
    const people = new Set(records.map((r) => r.from)).size;
    $('recordCount').textContent = `${people} 人 / ${records.length} 条选择`;
    $('recordsBody').innerHTML = records.map((r, i) =>
      `<tr><td>${i + 1}</td><td>${r.from}</td><td>→</td><td>${r.to}</td>
       <td><button class="del-btn" type="button" onclick="removeRecord(${i})">删</button></td></tr>`
    ).join('');
  }

  let lastAnalysis = null;
  let resultsVisible = false;
  let lastMatches = [];
  let lastOneWay = [];

  function getSubmissionByNum(num) {
    return syncedSubmissions.find((s) => s.from === num);
  }

  function buildMatchAnalysis() {
    const set = new Set(records.map((r) => `${r.from}-${r.to}`));
    const matches = [];
    const seenPair = new Set();
    for (const r of records) {
      const key = [Math.min(r.from, r.to), Math.max(r.from, r.to)].join('-');
      if (set.has(`${r.to}-${r.from}`) && !seenPair.has(key)) {
        seenPair.add(key);
        matches.push({ a: r.from, b: r.to });
      }
    }
    const mutualNums = new Set();
    matches.forEach((m) => {
      mutualNums.add(m.a);
      mutualNums.add(m.b);
    });
    const participantSet = new Set();
    syncedSubmissions.forEach((s) => participantSet.add(s.from));
    records.forEach((r) => participantSet.add(r.from));

    const noMutual = [...participantSet].filter((n) => !mutualNums.has(n)).sort((a, b) => a - b);

    const pickedByMap = new Map();
    for (const r of records) {
      if (!pickedByMap.has(r.to)) pickedByMap.set(r.to, []);
      pickedByMap.get(r.to).push(r.from);
    }
    const pickedTargets = [...pickedByMap.keys()].sort((a, b) => a - b);

    const oneWay = records.map((r) => ({
      from: r.from,
      to: r.to,
      mutual: set.has(`${r.to}-${r.from}`),
    }));

    const allParticipants = [...participantSet].sort((a, b) => a - b);

    return {
      matches,
      oneWay,
      noMutual,
      pickedByMap,
      pickedTargets,
      mutualNums,
      participantSet,
      allParticipants,
    };
  }

  function recInlineSummary(num) {
    const rec = recommendationMap[num];
    if (!rec?.items?.length) return '';
    const parts = rec.items.map((item) => {
      const numTag = item.number ? `#${item.number}` : '';
      return `${item.displayName}${numTag} ${item.score}%`;
    });
    return `<br><span class="hint">契合推荐：${escHtml(parts.join(' · '))}</span>`;
  }

  function matchRowHtml(num, detailLine) {
    const sub = getSubmissionByNum(num);
    const badge = bindBadgeHtml(sub);
    const tagsLine = (sub?.vibeTags || []).length
      ? `<br><span class="admin-tags-inline">${formatVibeTagsHtml(sub)}</span>`
      : '';
    const detail = detailLine
      ? `<br><span>${escHtml(detailLine)}</span>`
      : '';
    return `<li class="match-item">
      <div style="flex:1;min-width:0">
        ${participantLabel(num, sub)} ${badge}
        <p class="picked-summary">${escHtml(contactLabel(sub))}${detail}${tagsLine}${recInlineSummary(num)}</p>
      </div>
      <div class="match-item-actions">${clientProfileBtnHtml(sub, num)}</div>
    </li>`;
  }

  function renderResults() {
    if (!lastAnalysis) return;
    const {
      matches, oneWay, noMutual, pickedByMap, pickedTargets, allParticipants, mutualNums,
    } = lastAnalysis;

    const pickedCount = pickedTargets.length;
    const fullLinked = countFullLinked(syncedSubmissions);

    $('stats').innerHTML = `
      <div class="stat"><div class="num">${allParticipants.length}</div><div class="lbl">参与人数</div></div>
      <div class="stat"><div class="num">${matches.length}</div><div class="lbl">双向匹配</div></div>
      <div class="stat"><div class="num">${noMutual.length}</div><div class="lbl">参与未成功</div></div>
      <div class="stat"><div class="num">${pickedCount}</div><div class="lbl">被选择人数</div></div>
      <div class="stat"><div class="num">${records.length}</div><div class="lbl">选择次数</div></div>
      <div class="stat"><div class="num">${fullLinked}</div><div class="lbl">完整绑定</div></div>`;

    $('matchList').innerHTML = matches.length
      ? matches.map((m) => {
          const subA = getSubmissionByNum(m.a);
          const subB = getSubmissionByNum(m.b);
          return `<li class="match-item" style="background:#fff9e6">
            <div style="flex:1;min-width:0">${participantLabel(m.a, subA)} ${bindBadgeHtml(subA)}
              <div class="admin-tags-inline">${formatVibeTagsHtml(subA)}</div>
              ${recInlineSummary(m.a)}
              <br>${clientProfileBtnHtml(subA, m.a)}</div>
            <span class="badge badge-ok">↔</span>
            <div style="flex:1;min-width:0">${participantLabel(m.b, subB)} ${bindBadgeHtml(subB)}
              <div class="admin-tags-inline">${formatVibeTagsHtml(subB)}</div>
              ${recInlineSummary(m.b)}
              <br>${clientProfileBtnHtml(subB, m.b)}</div>
            <span class="badge badge-ok">可通知</span>
          </li>`;
        }).join('')
      : '<p class="hint" style="text-align:center;padding:16px">暂无双向匹配</p>';

    $('noMutualList').innerHTML = noMutual.length
      ? noMutual.map((num) => {
          const sub = getSubmissionByNum(num);
          const picks = (sub?.picks || []).join('、') || '—';
          const pickedBy = pickedByMap.get(num) || [];
          const pickedHint = pickedBy.length
            ? ` · 被 ${pickedBy.join('、')} 选择`
            : ' · 暂未被选择';
          return matchRowHtml(num, `心动：${picks}${pickedHint}`);
        }).join('')
      : '<p class="hint" style="text-align:center;padding:16px">所有参与者均已形成双向匹配</p>';

    $('pickedBody').innerHTML = pickedTargets.length
      ? pickedTargets.map((num) => {
          const sub = getSubmissionByNum(num);
          const fromList = pickedByMap.get(num) || [];
          const mutualTag = mutualNums.has(num) ? '已互选' : '未互选';
          return `<tr>
            <td>${num}</td>
            <td>${participantLabel(num, sub)}</td>
            <td>${bindBadgeHtml(sub)}</td>
            <td>${clientProfileBtnHtml(sub, num)}</td>
            <td><strong>${fromList.length}</strong></td>
            <td>${fromList.map((f) => participantLabel(f, getSubmissionByNum(f))).join('、') || '—'}
              <span class="badge ${mutualNums.has(num) ? 'badge-ok' : 'badge-muted'}">${mutualTag}</span></td>
          </tr>`;
        }).join('')
      : '<tr><td colspan="6" class="hint">暂无人被选择</td></tr>';

    $('oneWayBody').innerHTML = oneWay.map((o) => {
      const subFrom = getSubmissionByNum(o.from);
      const subTo = getSubmissionByNum(o.to);
      return `<tr>
        <td>${o.from}</td>
        <td>${participantLabel(o.from, subFrom)}</td>
        <td>${bindBadgeHtml(subFrom)}</td>
        <td>${participantLabel(o.to, subTo)}</td>
        <td>${clientProfileBtnHtml(subTo, o.to)}</td>
        <td>${o.mutual ? '<span class="badge badge-ok">↔ 双向</span>' : '<span class="badge badge-muted">→ 单向</span>'}</td>
      </tr>`;
    }).join('');

    $('allParticipantsBody').innerHTML = allParticipants.map((num) => {
      const sub = getSubmissionByNum(num);
      const picks = (sub?.picks || []).join('、') || '—';
      const pickedBy = pickedByMap.get(num) || [];
      const mutual = mutualNums.has(num) ? '成功' : '未成功';
      return `<tr>
        <td>${num}</td>
        <td>${sub?.gender || '—'}</td>
        <td>${participantLabel(num, sub)}</td>
        <td>${bindBadgeHtml(sub)}</td>
        <td class="admin-tags-cell">${formatVibeTagsHtml(sub)}</td>
        <td>${recSummaryCell(num, 'all')}</td>
        <td>${clientProfileBtnHtml(sub, num)}</td>
        <td>${picks}</td>
        <td>${pickedBy.length ? pickedBy.join('、') : '—'}</td>
        <td><span class="badge ${mutualNums.has(num) ? 'badge-ok' : 'badge-warn'}">${mutual}</span></td>
      </tr>
      <tr class="admin-rec-detail-row" id="rec-detail-all-${num}" style="display:none">
        <td colspan="10">${renderAdminRecItems(num)}</td>
      </tr>`;
    }).join('');
  }

  function refreshResultsIfVisible() {
    if (!resultsVisible || !records.length) return;
    lastAnalysis = buildMatchAnalysis();
    renderResults();
  }

  function initResultTabs() {
    document.querySelectorAll('.result-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        document.querySelectorAll('.result-tab').forEach((t) => t.classList.toggle('on', t === tab));
        document.querySelectorAll('.result-panel').forEach((p) => {
          p.classList.toggle('on', p.id === `panel-${tab.dataset.panel}`);
        });
      });
    });
  }

  window.calculate = function () {
    if (!records.length) {
      alert('请先同步或导入数据');
      return;
    }
    lastAnalysis = buildMatchAnalysis();
    lastMatches = lastAnalysis.matches;
    lastOneWay = lastAnalysis.oneWay;
    resultsVisible = true;
    renderResults();
    $('resultsCard').style.display = 'block';
    $('resultsCard').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  window.exportMatches = function () {
    if (!lastMatches.length) {
      alert('请先计算匹配');
      return;
    }
    const id = $('cfgEventId').value.trim() || eventId;
    const lines = ['event_id,编号A,姓名A,微信A,编号B,姓名B,微信B'];
    lastMatches.forEach((m) => {
      const sa = getSubmissionByNum(m.a)?.memberLink || {};
      const sb = getSubmissionByNum(m.b)?.memberLink || {};
      lines.push([
        id,
        m.a,
        sa.name || '',
        sa.wechat || sa.phone || '',
        m.b,
        sb.name || '',
        sb.wechat || sb.phone || '',
      ].map(csvCell).join(','));
    });
    downloadCsv(lines.join('\n'), `双向匹配_${id}.csv`);
  };

  window.exportOneWay = function () {
    if (!lastOneWay.length) {
      alert('请先计算匹配');
      return;
    }
    const lines = ['选择人,被选择,双向'];
    lastOneWay.forEach((o) => {
      lines.push([o.from, o.to, o.mutual ? '是' : '否'].map(csvCell).join(','));
    });
    downloadCsv(lines.join('\n'), '单向参考.csv');
  };

  /**
   * CSV 单元格转义：处理逗号、引号、换行，并阻止 Excel 公式注入
   * （姓名/微信等字段来自会员自填，直接拼接会在 Excel 中执行公式）。
   */
  function csvCell(value) {
    let s = String(value ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    if (/[",\n\r]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
    return s;
  }

  function downloadCsv(content, filename) {
    const blob = new Blob(['\ufeff' + content], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const retiredMsg = sessionStorage.getItem('heartpick_retired_id');
  if (retiredMsg) {
    sessionStorage.removeItem('heartpick_retired_id');
    const msg = $('configMsg');
    if (msg) {
      msg.style.color = '#666';
      msg.textContent = `旧活动 ID「${retiredMsg}」已作废，请使用当前 ID 的二维码`;
    }
  }

  initResultTabs();
  initSubmissionListToolbar();
  await loadConfig();
  updateServerBox();
})();
