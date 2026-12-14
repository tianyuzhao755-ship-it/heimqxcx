(function () {
  const TDM_ADMIN_ASSET_V = 21;
  const assetKey = 'tdmAdminAssetV';
  if (window.AdminEmbed?.isEmbed?.()) {
    const params = new URLSearchParams(location.search);
    const urlV = params.get('_v');
    const storedV = sessionStorage.getItem(assetKey);
    const expected = String(TDM_ADMIN_ASSET_V);
    if (urlV !== expected) {
      params.set('_v', expected);
      sessionStorage.setItem(assetKey, expected);
      location.replace(`${location.pathname}?${params.toString()}`);
      return;
    }
    if (storedV !== expected) {
      sessionStorage.setItem(assetKey, expected);
      if (storedV != null) location.reload();
    }
  }

  const $ = (id) => document.getElementById(id);

  let weekKey = '';
  let enrollmentRows = [];
  let candidateRows = [];
  let pairRows = [];
  let applicationRows = [];
  let complaintRows = [];
  let abnormalRows = [];
  let abnormalMeta = { page: 1, totalPages: 1, total: 0 };
  const candidateSelected = new Set();
  const enrollSelected = new Set();
  const pairSelected = new Set();
  const filters = { enroll: '', pairs: '', complaints: '', applications: '', abnormal: '' };

  const pages = { enroll: 1, pairs: 1, applications: 1, complaints: 1, abnormal: 1 };
  const REJECT_LABELS = {
    consent_timeout: '超时未处理',
    consent_declined: '拒绝继续',
    consent_no_rematch: '不再匹配对方',
    consent_busy: '有事无法赴约',
    appearance_mismatch: '外貌不符',
    reality_gap: '现实差距',
    personality: '性格不合',
    not_interested: '不感兴趣',
    values_gap: '价值观差异',
    other: '其他',
    communication: '沟通不顺',
    not_attracted: '不吸引',
  };

  function esc(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function fmtTime(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  }

  function currentWeek() {
    return $('weekSelect')?.value || weekKey;
  }

  function pageSize(key) {
    const map = {
      enroll: 'enrollPageSize',
      pairs: 'pairPageSize',
      applications: 'applicationPageSize',
      complaints: 'complaintPageSize',
      abnormal: 'abnormalPageSize',
    };
    return parseInt($(map[key])?.value, 10) || 15;
  }

  function paginate(items, page, size) {
    const total = items.length;
    const totalPages = Math.max(1, Math.ceil(total / size));
    const safePage = Math.min(Math.max(1, page), totalPages);
    const start = (safePage - 1) * size;
    return {
      slice: items.slice(start, start + size),
      page: safePage,
      totalPages,
      total,
      from: total ? start + 1 : 0,
      to: Math.min(start + size, total),
    };
  }

  function bindPagination(key, info, prevId, nextId, pageInfoId, paginationId) {
    const prev = $(prevId);
    const next = $(nextId);
    const infoEl = $(pageInfoId);
    const wrap = $(paginationId);
    if (infoEl) {
      infoEl.textContent = info.total
        ? `第 ${info.page} / ${info.totalPages} 页 · 本页 ${info.from}–${info.to} · 共 ${info.total} 条`
        : '暂无数据';
    }
    if (wrap) wrap.hidden = info.total <= 0;
    if (prev) prev.disabled = info.page <= 1;
    if (next) next.disabled = info.page >= info.totalPages;
  }

  function switchTab(tabId) {
    document.querySelectorAll('.tdm-tab').forEach((btn) => {
      const on = btn.dataset.tab === tabId;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    document.querySelectorAll('.tdm-tab-panel').forEach((panel) => {
      const on = panel.dataset.panel === tabId;
      panel.classList.toggle('is-active', on);
      panel.hidden = !on;
    });
    if (tabId === 'add') loadCandidates();
    if (tabId === 'abnormal') loadAbnormalMembers();
  }

  function filterByQuery(rows, query, pickText) {
    const q = String(query || '').trim().toLowerCase();
    if (!q) return rows || [];
    return (rows || []).filter((row) => pickText(row).toLowerCase().includes(q));
  }

  function filteredEnrollments() {
    return filterByQuery(enrollmentRows, filters.enroll, (r) => [
      r.name, r.gender, r.phone, r.memberId, r.weeklyMood, r.partnerName,
      r.eligibleLabel, r.moodStatusLabel, r.moodStatus,
    ].join(' '));
  }

  function filteredPairs() {
    return filterByQuery(pairRows, filters.pairs, (p) => [
      p.meetNo, p.pairRank, p.nameA, p.nameB, p.wechatA, p.wechatB, p.score, p.matchKindLabel,
      p.mutualConsentLabel, ...(p.reasons || []),
    ].join(' '));
  }

  function filteredComplaints() {
    return filterByQuery(complaintRows, filters.complaints, (c) => [
      c.reportedName, c.reportedPhone, c.reportedGender, c.reporterName,
      c.phaseLabel, c.complaintStatusLabel, c.reportReason, c.adminNote,
    ].join(' '));
  }

  function filteredApplications() {
    return filterByQuery(applicationRows, filters.applications, (r) => [
      r.name, r.applySourceLabel, r.weeklyMood, r.outcomeLabel,
      r.autoMoodStatusLabel, r.effectiveMoodStatusLabel, r.message, r.adminNote,
    ].join(' '));
  }

  function renderAbnormalMembers(data) {
    if (data) {
      abnormalRows = data.members || [];
      abnormalMeta = {
        page: data.page || 1,
        totalPages: data.totalPages || 1,
        total: data.total || 0,
      };
    }
    const body = $('abnormalBody');
    const empty = $('abnormalEmpty');
    if (!body) return;
    bindPagination('abnormal', {
      page: abnormalMeta.page,
      totalPages: abnormalMeta.totalPages,
      total: abnormalMeta.total,
      from: abnormalMeta.total ? ((abnormalMeta.page - 1) * pageSize('abnormal')) + 1 : 0,
      to: Math.min(abnormalMeta.page * pageSize('abnormal'), abnormalMeta.total),
    }, 'abnormalPrev', 'abnormalNext', 'abnormalPageInfo', 'abnormalPagination');
    if (!abnormalRows.length) {
      body.innerHTML = '';
      if (empty) {
        empty.hidden = false;
        empty.textContent = filters.abnormal ? '无符合搜索条件的状态异常数据' : '暂无状态异常数据';
      }
      return;
    }
    if (empty) empty.hidden = true;
    body.innerHTML = abnormalRows.map((r) => {
      const canRestore = !!r.canRestoreNormal;
      const action = canRestore
        ? `<button type="button" class="btn-secondary mq-btn-sm abnormal-normal" data-id="${esc(r.memberId)}">正常</button>`
        : '<span class="tdm-status-muted">—</span>';
      return `<tr>
        <td>${esc(r.name)}<span class="hint">${esc(r.memberId)}</span></td>
        <td>${esc(r.gender)}</td>
        <td>${esc(r.phone)}</td>
        <td class="tdm-status-warn">${esc(r.statusLabel || '异常')}</td>
        <td>${esc(r.reason || '—')}</td>
        <td>${r.autoEnroll ? '<span class="tdm-status-ok">已开启</span>' : '<span class="tdm-status-muted">未开启</span>'}</td>
        <td>${r.enrolled ? '<span class="tdm-status-ok">已报名</span>' : '<span class="tdm-status-muted">未报名</span>'}</td>
        <td>${action}</td>
      </tr>`;
    }).join('');
    body.querySelectorAll('.abnormal-normal').forEach((btn) => {
      btn.addEventListener('click', () => restoreAbnormalNormal(btn.dataset.id));
    });
  }

  function updateEnrollSelectHint() {
    const el = $('enrollSelectHint');
    if (el) el.textContent = `已选 ${enrollSelected.size} 人`;
    const info = paginate(filteredEnrollments(), pages.enroll, pageSize('enroll'));
    const visibleIds = new Set(info.slice.map((r) => r.memberId));
    const visibleChecks = [...document.querySelectorAll('.enroll-check')].filter((cb) => visibleIds.has(cb.dataset.id));
    const all = $('enrollCheckAll');
    if (all && visibleChecks.length) {
      const checkedCount = visibleChecks.filter((cb) => cb.checked).length;
      all.checked = checkedCount > 0 && checkedCount === visibleChecks.length;
      all.indeterminate = checkedCount > 0 && checkedCount < visibleChecks.length;
    } else if (all) {
      all.checked = false;
      all.indeterminate = false;
    }
  }

  function renderEnrollments() {
    const rows = filteredEnrollments();
    const info = paginate(rows, pages.enroll, pageSize('enroll'));
    bindPagination('enroll', info, 'enrollPrev', 'enrollNext', 'enrollPageInfo', 'enrollPagination');
    updateEnrollSelectHint();

    const body = $('enrollBody');
    const empty = $('enrollEmpty');
    if (!body) return;
    if (!rows.length) {
      body.innerHTML = '';
      if (empty) {
        empty.hidden = false;
        empty.textContent = enrollmentRows.length
          ? '无符合搜索条件的报名'
          : '本周暂无报名';
      }
      bindPagination('enroll', info, 'enrollPrev', 'enrollNext', 'enrollPageInfo', 'enrollPagination');
      return;
    }
    if (empty) empty.hidden = true;
    body.innerHTML = info.slice.map((r) => {
      let moodCls = 'tdm-status-muted';
      let moodText = r.moodStatusLabel || '正常';
      if (r.moodStatus === 'blocked') {
        moodCls = 'tdm-status-warn';
        moodText = `违规禁配${r.moodViolation ? `（${r.moodViolation}）` : ''}`;
      } else if (r.moodStatus === 'warn') {
        moodCls = 'tdm-status-warn';
        moodText = `降权提醒${r.moodWarn ? `（${r.moodWarn}）` : ''}`;
      } else {
        moodCls = 'tdm-status-ok';
      }

      let statusCls = 'tdm-status-muted';
      let statusText = '待匹配';
      if (!r.eligible) {
        statusText = r.eligibleLabel || (r.moodStatus === 'blocked' ? '心情违规' : '未完成问卷');
        statusCls = 'tdm-status-warn';
      } else if (r.matched) {
        statusText = '已匹配';
        statusCls = 'tdm-status-ok';
      }
      const checked = enrollSelected.has(r.memberId) ? ' checked' : '';
      return `<tr>
        <td class="tdm-check-col"><input type="checkbox" class="enroll-check" data-id="${esc(r.memberId)}" aria-label="选择 ${esc(r.name)}"${checked}></td>
        <td>${esc(r.name)}</td>
        <td>${esc(r.gender)}</td>
        <td>${esc(r.phone)}</td>
        <td>${esc(fmtTime(r.enrolledAt))}</td>
        <td>${esc(r.weeklyMood || '—')}</td>
        <td class="${moodCls}">${esc(moodText)}</td>
        <td class="${statusCls}">${esc(statusText)}</td>
        <td>${esc(r.partnerName || '—')}</td>
        <td><button type="button" class="btn-secondary mq-btn-sm enroll-ban" data-id="${esc(r.memberId)}">禁配</button></td>
      </tr>`;
    }).join('');

    body.querySelectorAll('.enroll-check').forEach((cb) => {
      cb.addEventListener('change', () => {
        const id = cb.dataset.id;
        if (cb.checked) enrollSelected.add(id);
        else enrollSelected.delete(id);
        updateEnrollSelectHint();
      });
    });
    body.querySelectorAll('.enroll-ban').forEach((btn) => {
      btn.addEventListener('click', () => {
        banMemberFromWeek(btn.dataset.id);
      });
    });
  }

  function eligibleCandidateRows() {
    return candidateRows.filter((r) => r.eligible);
  }

  function updateCandidateSelectHint() {
    const el = $('candidateSelectHint');
    if (el) el.textContent = `已选 ${candidateSelected.size} 人`;
    const all = $('candidateCheckAll');
    const eligible = eligibleCandidateRows();
    if (all && eligible.length) {
      const eligibleIds = new Set(eligible.map((r) => r.memberId));
      const selectedEligible = [...candidateSelected].filter((id) => eligibleIds.has(id)).length;
      all.checked = selectedEligible > 0 && selectedEligible === eligible.length;
      all.indeterminate = selectedEligible > 0 && selectedEligible < eligible.length;
    } else if (all) {
      all.checked = false;
      all.indeterminate = false;
    }
  }

  function showMain() {
    $('pinGate').hidden = true;
    $('tdmMain').hidden = false;
    loadOverview();
    loadCandidates();
    loadAbnormalMembers();
  }

  function setRunMsg(text, ok) {
    const el = $('runMsg');
    if (!el) return;
    if (!text) {
      el.hidden = true;
      el.textContent = '';
      return;
    }
    el.hidden = false;
    el.textContent = text;
    el.className = `tdm-run-msg ${ok ? 'ok' : 'err'}`;
  }

  function renderWeekSelect(weeks, selected) {
    const sel = $('weekSelect');
    if (!sel) return;
    sel.innerHTML = (weeks || []).map((w) => {
      const tag = w.weekLabel ? ` · ${w.weekLabel}` : (w.isCurrent ? ' · 当前周' : '');
      const label = `${w.weekKey}${tag}（报名 ${w.enrollCount} · 配对 ${w.pairCount}）`;
      const on = w.weekKey === selected ? ' selected' : '';
      return `<option value="${esc(w.weekKey)}"${on}>${esc(label)}</option>`;
    }).join('');
    if (!sel.value && selected) sel.value = selected;
  }

  function formatRejectReasons(reasons) {
    return (reasons || [])
      .map((id) => REJECT_LABELS[id] || id)
      .filter(Boolean)
      .join('、') || '拒绝';
  }

  function formatFeedbackCell(fb) {
    if (!fb || !fb.consentSubmitted) {
      return '<span class="tdm-status-muted">待表态</span>';
    }
    if (fb.consentTimeout) {
      return '<span class="tdm-status-warn">超时拒绝</span><span class="hint">24h 未处理</span>';
    }
    if (fb.decision === 'reject') {
      const reason = formatRejectReasons(fb.rejectReasons);
      let html = `<span class="tdm-status-warn">拒绝</span><span class="hint">${esc(reason)}</span>`;
      if (fb.reportReason) html += `<span class="hint">举报：${esc(fb.reportReason)}</span>`;
      return html;
    }
    let html = '<span class="tdm-status-ok">同意</span>';
    if (fb.dateFeedbackSubmitted) {
      const bits = [`${fb.emoji || ''} 综合 ${fb.overallScore ?? '—'}/5`];
      if (fb.scoreAppearance != null) bits.push(`外貌 ${fb.scoreAppearance}`);
      if (fb.scoreCommunication != null) bits.push(`沟通 ${fb.scoreCommunication}`);
      if (fb.scoreValues != null) bits.push(`三观 ${fb.scoreValues}`);
      html += `<span class="hint">${esc(bits.join(' · '))}</span>`;
      if (fb.continueInterest) html += '<span class="hint">愿意继续了解</span>';
      if (fb.interestedPoints) html += `<span class="hint">亮点：${esc(fb.interestedPoints)}</span>`;
      if (fb.concernPoints) html += `<span class="hint">顾虑：${esc(fb.concernPoints)}</span>`;
    } else {
      html += '<span class="hint">待填写派对反馈</span>';
    }
    return html;
  }

  function mutualBadge(p) {
    if (p.mutualAccept) return '<span class="tdm-badge tdm-badge-mutual">双方同意</span>';
    if (p.mutualConsentLabel === '已拒绝') return '<span class="tdm-badge tdm-badge-reject">已拒绝</span>';
    if (p.mutualConsentLabel === '等待对方') return '<span class="tdm-badge tdm-badge-wait">等待对方</span>';
    return '<span class="tdm-badge tdm-badge-wait">待表态</span>';
  }

  function complaintStatusBadge(status, label) {
    if (status === 'pending_review') {
      return `<span class="tdm-badge tdm-badge-complaint">${esc(label || '举报审核中')}</span>`;
    }
    if (status === 'reviewed') {
      return `<span class="tdm-badge tdm-badge-top1">${esc(label || '审核成立')}</span>`;
    }
    if (status === 'dismissed') {
      return `<span class="tdm-status-muted">${esc(label || '举报不成立')}</span>`;
    }
    if (status === 'cleared') {
      return `<span class="tdm-status-ok">${esc(label || '正常')}</span>`;
    }
    return `<span class="tdm-status-muted">${esc(label || status || '—')}</span>`;
  }

  function formatWechatCell(wechat) {
    const v = String(wechat || '').trim();
    return v && v !== '—' ? esc(v) : '<span class="tdm-status-muted">未填写</span>';
  }

  function kindBadge(p) {
    const cls = p.matchKind === 'mutual-top1' ? 'tdm-badge-top1' : 'tdm-badge-greedy';
    return `<span class="tdm-badge ${cls}">${esc(p.matchKindLabel || '匹配')}</span>`;
  }

  function renderCandidates(rows) {
    candidateRows = rows || [];
    updateCandidateSelectHint();

    const body = $('candidateBody');
    const empty = $('candidateEmpty');
    if (!body) return;
    if (!candidateRows.length) {
      body.innerHTML = '';
      if (empty) empty.hidden = false;
      return;
    }
    if (empty) empty.hidden = true;
    body.innerHTML = candidateRows.map((r) => {
      let statusCls = 'tdm-status-ok';
      if (['banned', 'abnormal', 'complaint_pending', 'complaint_reviewed'].includes(r.status)) {
        statusCls = 'tdm-status-warn';
      }
      const autoTag = r.autoEnroll ? '<span class="hint">自动报名</span>' : '';
      const canRestoreNormal = !!(r.canRestoreNormal || r.adminBanned || r.complaintReviewed);
      let statusNote = '';
      if (r.complaintPending) statusNote = '<span class="hint">审核完成前不可匹配</span>';
      else if (r.complaintReviewed) statusNote = '<span class="hint">点「正常」恢复匹配资格</span>';
      else if (r.adminBanned && r.banReason) statusNote = `<span class="hint">${esc(r.banReason)}</span>`;
      const needsRestore = canRestoreNormal;
      const okDisabled = r.complaintPending || !needsRestore ? ' disabled' : '';
      const okActive = !needsRestore && r.eligible && !r.complaintPending ? ' is-active' : '';
      const banActive = r.adminBanned ? ' is-active' : '';
      const checked = candidateSelected.has(r.memberId) ? ' checked' : '';
      const checkDisabled = r.eligible ? '' : ' disabled';
      return `<tr>
        <td class="tdm-check-col"><input type="checkbox" class="candidate-check" data-id="${esc(r.memberId)}" aria-label="选择 ${esc(r.name)}"${checked}${checkDisabled}></td>
        <td>${esc(r.name)}${autoTag}</td>
        <td>${esc(r.gender)}</td>
        <td>${esc(r.phone)}</td>
        <td class="${statusCls}">${esc(r.statusLabel || (r.eligible ? '正常' : '异常'))}${statusNote}</td>
        <td><div class="tdm-mood-actions">
          <button type="button" class="btn-secondary mq-btn-sm candidate-normal${okActive}" data-id="${esc(r.memberId)}"${okDisabled}>正常</button>
          <button type="button" class="btn-secondary mq-btn-sm candidate-ban${banActive}" data-id="${esc(r.memberId)}">禁配</button>
        </div></td>
      </tr>`;
    }).join('');

    body.querySelectorAll('.candidate-check').forEach((cb) => {
      cb.addEventListener('change', () => {
        const id = cb.dataset.id;
        if (cb.checked) candidateSelected.add(id);
        else candidateSelected.delete(id);
        updateCandidateSelectHint();
      });
    });
    body.querySelectorAll('.candidate-normal').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.disabled) return;
        restoreCandidateNormal(btn.dataset.id);
      });
    });
    body.querySelectorAll('.candidate-ban').forEach((btn) => {
      btn.addEventListener('click', () => {
        setCandidateBanned(btn.dataset.id);
      });
    });
  }

  function renderApplications() {
    const rows = filteredApplications();
    const info = paginate(rows, pages.applications, pageSize('applications'));
    bindPagination('applications', info, 'applicationPrev', 'applicationNext', 'applicationPageInfo', 'applicationPagination');

    const body = $('applicationBody');
    const empty = $('applicationEmpty');
    if (!body) return;
    if (!rows.length) {
      body.innerHTML = '';
      if (empty) {
        empty.hidden = false;
        empty.textContent = applicationRows.length
          ? '无符合搜索条件的申请记录'
          : '本周暂无申请记录';
      }
      return;
    }
    if (empty) empty.hidden = true;
    body.innerHTML = info.slice.map((r) => `<tr>
      <td>${esc(fmtTime(r.createdAt))}</td>
      <td>${esc(r.name)}</td>
      <td>${esc(r.applySourceLabel || r.applySource)}</td>
      <td>${esc(r.weeklyMood || '—')}</td>
      <td>${esc(r.outcomeLabel || r.outcome)}</td>
      <td>${esc(r.autoMoodStatusLabel || '—')}</td>
      <td>${esc(r.effectiveMoodStatusLabel || '—')}</td>
      <td>${esc(r.message || r.adminNote || '—')}</td>
    </tr>`).join('');
  }

  function updatePairSelectHint() {
    const el = $('pairSelectHint');
    if (el) el.textContent = `已选 ${pairSelected.size} 条`;
    const info = paginate(filteredPairs(), pages.pairs, pageSize('pairs'));
    const visibleIds = new Set(info.slice.map((r) => String(r.id)));
    const visibleChecks = [...document.querySelectorAll('.pair-check')].filter((cb) => visibleIds.has(cb.dataset.id));
    const all = $('pairCheckAll');
    if (all && visibleChecks.length) {
      const checkedCount = visibleChecks.filter((cb) => cb.checked).length;
      all.checked = checkedCount > 0 && checkedCount === visibleChecks.length;
      all.indeterminate = checkedCount > 0 && checkedCount < visibleChecks.length;
    } else if (all) {
      all.checked = false;
      all.indeterminate = false;
    }
  }

  function renderPairs() {
    const rows = filteredPairs();
    const info = paginate(rows, pages.pairs, pageSize('pairs'));
    bindPagination('pairs', info, 'pairPrev', 'pairNext', 'pairPageInfo', 'pairPagination');
    updatePairSelectHint();

    const body = $('pairBody');
    const empty = $('pairEmpty');
    if (!body) return;
    if (!rows.length) {
      body.innerHTML = '';
      if (empty) {
        empty.hidden = false;
        empty.textContent = pairRows.length
          ? '无符合搜索条件的匹配记录'
          : '本周尚未执行匹配';
      }
      bindPagination('pairs', info, 'pairPrev', 'pairNext', 'pairPageInfo', 'pairPagination');
      return;
    }
    if (empty) empty.hidden = true;
    body.innerHTML = info.slice.map((p) => {
      const reasons = (p.reasons || []).map((r) => `<li>${esc(r)}</li>`).join('');
      const reasonsA = (p.reasonsA || []).map((r) => `<li>${esc(r)}</li>`).join('');
      const reasonsB = (p.reasonsB || []).map((r) => `<li>${esc(r)}</li>`).join('');
      const aiCount = (p.reasonsA || []).length + (p.reasonsB || []).length;
      const pairId = String(p.id);
      const checked = pairSelected.has(pairId) ? ' checked' : '';
      const meetNo = p.meetNo
        || (p.pairRank != null ? `#${String(p.pairRank).padStart(2, '0')}` : '—');
      return `<tr>
        <td class="tdm-check-col"><input type="checkbox" class="pair-check" data-id="${esc(pairId)}" aria-label="选择 ${esc(p.nameA)} 与 ${esc(p.nameB)}"${checked}></td>
        <td><span class="tdm-meet-no" title="煤球座位号（与小程序一致）">${esc(meetNo)}</span></td>
        <td>${kindBadge(p)}</td>
        <td>${esc(p.nameA)}</td>
        <td>${formatWechatCell(p.wechatA)}</td>
        <td>${esc(p.nameB)}</td>
        <td>${formatWechatCell(p.wechatB)}</td>
        <td><strong>${esc(p.score)}</strong></td>
        <td>${mutualBadge(p)}</td>
        <td class="tdm-feedback-cell">${formatFeedbackCell(p.feedbackA)}</td>
        <td class="tdm-feedback-cell">${formatFeedbackCell(p.feedbackB)}</td>
        <td class="tdm-fit-ai">
          <details open>
            <summary>AI ${aiCount || (p.reasons || []).length} 条</summary>
            <div class="tdm-fit-person"><strong>${esc(p.nameA)}</strong><ul>${reasonsA || '<li class="hint">—</li>'}</ul></div>
            <div class="tdm-fit-person"><strong>${esc(p.nameB)}</strong><ul>${reasonsB || '<li class="hint">—</li>'}</ul></div>
          </details>
          <details class="tdm-reason-details" style="margin-top:6px">
            <summary>查看 ${(p.reasons || []).length} 条明细</summary>
            <ul class="tdm-reason-list">${reasons}</ul>
          </details>
        </td>
      </tr>`;
    }).join('');

    body.querySelectorAll('.pair-check').forEach((cb) => {
      cb.addEventListener('change', () => {
        const id = cb.dataset.id;
        if (cb.checked) pairSelected.add(id);
        else pairSelected.delete(id);
        updatePairSelectHint();
      });
    });
  }

  function renderComplaints() {
    const rows = filteredComplaints();
    const info = paginate(rows, pages.complaints, pageSize('complaints'));
    bindPagination('complaints', info, 'complaintPrev', 'complaintNext', 'complaintPageInfo', 'complaintPagination');

    const body = $('complaintBody');
    const empty = $('complaintEmpty');
    if (!body) return;
    if (!rows.length) {
      body.innerHTML = '';
      if (empty) {
        empty.hidden = false;
        empty.textContent = complaintRows.length
          ? '无符合搜索条件的举报记录'
          : '本周暂无举报记录';
      }
      return;
    }
    if (empty) empty.hidden = true;
    body.innerHTML = info.slice.map((c) => {
      const pending = c.complaintStatus === 'pending_review';
      let actions = '<span class="tdm-status-muted">—</span>';
      if (pending) {
        actions = `<div class="tdm-mood-actions">
            <button type="button" class="btn-secondary mq-btn-sm complaint-resolve" data-id="${esc(c.id)}" data-status="reviewed">成立</button>
            <button type="button" class="btn-secondary mq-btn-sm complaint-resolve" data-id="${esc(c.id)}" data-status="dismissed">不成立</button>
          </div>`;
      }
      return `<tr>
        <td>${esc(fmtTime(c.updatedAt || c.createdAt))}</td>
        <td>${esc(c.reportedName)}<span class="hint">${esc(c.reportedPhone || '')}${c.reportedGender ? ` · ${esc(c.reportedGender)}` : ''}</span></td>
        <td>${esc(c.reporterName)}</td>
        <td>${esc(c.phaseLabel || '—')}</td>
        <td>${complaintStatusBadge(c.complaintStatus, c.complaintStatusLabel)}</td>
        <td>${esc(c.reportReason || '—')}</td>
        <td>${esc(c.adminNote || '—')}</td>
        <td>${actions}</td>
      </tr>`;
    }).join('');

    body.querySelectorAll('.complaint-resolve').forEach((btn) => {
      btn.addEventListener('click', () => {
        resolveComplaint(btn.dataset.id, btn.dataset.status);
      });
    });
  }

  function applyOverview(data) {
    weekKey = data.weekKey;
    if ($('weekCapacity')) $('weekCapacity').value = data.maxParticipants ?? 0;
    renderWeekSelect(data.weeks, data.weekKey);

    const s = data.stats || {};
    const pairs = data.pairs || [];
    const hint = $('weekHint');
    const btnRun = $('btnRunMatch');
    if (hint) {
      const weekOpt = (data.weeks || []).find((w) => w.weekKey === data.weekKey);
      const cur = weekOpt?.weekLabel || (data.weekKey === data.currentWeekKey ? '当前周' : '');
      const parts = [
        `匹配周 ${data.weekKey}${cur ? `（${cur}）` : ''}`,
        data.phaseHint || data.phaseLabel || '',
        data.hasResults ? '已执行匹配' : '尚未匹配',
      ];
      if (s.moodBlocked > 0) parts.push(`违规禁配 ${s.moodBlocked}`);
      if (s.moodWarned > 0) parts.push(`降权提醒 ${s.moodWarned}`);
      const mutualCount = pairs.filter((p) => p.mutualAccept).length;
      if (mutualCount > 0) parts.push(`双方同意 ${mutualCount} 对`);
      const pendingComplaints = s.complaintsPending ?? (data.complaints || []).filter((c) => c.complaintStatus === 'pending_review').length;
      if (pendingComplaints > 0) parts.push(`举报待审 ${pendingComplaints}`);
      if (data.canAutoRunMatch === false) parts.push('系统自动匹配：周一 23:00 – 周二 8:00');
      hint.textContent = parts.join(' · ');
    }
    if (btnRun) {
      btnRun.disabled = false;
      btnRun.title = data.canAutoRunMatch === false
        ? '可随时手动匹配；系统自动匹配仅在周一 23:00 – 周二 8:00'
        : '手动执行匹配（系统亦会在计算窗口自动匹配）';
    }

    $('kpiEnrolled').textContent = s.enrolled ?? 0;
    $('kpiEligible').textContent = s.eligible ?? 0;
    $('kpiGender').textContent = `男 ${s.eligibleMen ?? 0} · 女 ${s.eligibleWomen ?? 0}`;
    $('kpiPairs').textContent = s.pairs ?? 0;
    $('kpiUnmatched').textContent = s.unmatched ?? 0;
    $('kpiMutual').textContent = pairs.filter((p) => p.mutualAccept).length;
    $('kpiFeedback').textContent = pairs.filter((p) => (
      p.feedbackA?.dateFeedbackSubmitted || p.feedbackB?.dateFeedbackSubmitted
    )).length;
    $('kpiComplaints').textContent = s.complaintsPending ?? (data.complaints || []).filter((c) => c.complaintStatus === 'pending_review').length;

    pages.enroll = 1;
    pages.pairs = 1;
    pages.complaints = 1;
    pages.applications = 1;
    enrollmentRows = data.enrollments || [];
    pairRows = pairs;
    complaintRows = data.complaints || [];
    [...pairSelected].forEach((id) => {
      if (!pairRows.some((p) => String(p.id) === id)) pairSelected.delete(id);
    });
    renderEnrollments();
    renderPairs();
    renderComplaints();
  }

  function applyListFilter(key) {
    const inputId = {
      enroll: 'enrollSearch',
      pairs: 'pairSearch',
      complaints: 'complaintSearch',
      applications: 'applicationSearch',
      abnormal: 'abnormalSearch',
    }[key];
    filters[key] = $(inputId)?.value?.trim() || '';
    if (key === 'abnormal') {
      pages.abnormal = 1;
      loadAbnormalMembers();
      return;
    }
    pages[key === 'pairs' ? 'pairs' : key === 'applications' ? 'applications' : key === 'complaints' ? 'complaints' : 'enroll'] = 1;
    if (key === 'enroll') renderEnrollments();
    else if (key === 'pairs') renderPairs();
    else if (key === 'complaints') renderComplaints();
    else renderApplications();
  }

  async function resolveComplaint(feedbackId, status) {
    const labels = { reviewed: '审核成立', dismissed: '举报不成立' };
    const wk = currentWeek();
    let note = '';
    if (status === 'reviewed' || status === 'dismissed') {
      note = window.prompt('请填写审核原因（必填）', '') || '';
      if (!note.trim()) {
        setRunMsg('请填写审核原因', false);
        return;
      }
    }
    try {
      await ManageAPI.setTuesdayMatchComplaintStatus(wk, feedbackId, status, note);
      setRunMsg(labels[status] ? `已标记为${labels[status]}` : '操作成功', true);
      await loadOverview(wk);
      await loadApplications(wk);
      await loadCandidates();
    } catch (e) {
      setRunMsg(e.message || '操作失败', false);
    }
  }

  async function loadApplications(selectedWeek) {
    try {
      const data = await ManageAPI.getTuesdayMatchApplications(selectedWeek || currentWeek(), 500);
      applicationRows = data.logs || [];
      pages.applications = 1;
      renderApplications();
    } catch (e) {
      setRunMsg(e.message || '加载申请记录失败', false);
    }
  }

  async function banMemberFromWeek(memberId, fromCandidate) {
    const wk = currentWeek();
    const msg = fromCandidate
      ? '确认设为禁配？将移出匹配池且不会自动报名，直至手动改为正常。'
      : '确认禁配并移出此人？已配对记录将一并清除。';
    if (!confirm(msg)) return;
    const note = window.prompt('禁配备注（可选）', '') || '';
    try {
      await ManageAPI.banTuesdayMatchMember(wk, memberId, note);
      setRunMsg('已设为禁配', true);
      candidateSelected.delete(memberId);
      if (fromCandidate) {
        candidateRows = candidateRows.filter((r) => r.memberId !== memberId);
        renderCandidates(candidateRows);
      }
      await loadCandidates();
      await loadAbnormalMembers();
      await loadOverview(wk, { keepMessage: true });
      await loadApplications(wk);
    } catch (e) {
      setRunMsg(e.message || '禁配失败', false);
    }
  }

  function applyCandidateNormalLocal(memberId) {
    const row = candidateRows.find((r) => r.memberId === memberId);
    if (!row) return;
    row.adminBanned = false;
    row.complaintReviewed = false;
    row.complaintPending = false;
    row.canRestoreNormal = false;
    row.abnormal = false;
    row.matchBlocked = false;
    row.banReason = '';
    row.status = 'ok';
    row.statusLabel = '正常';
    row.eligible = true;
    candidateSelected.delete(memberId);
    renderCandidates(candidateRows);
  }

  async function restoreCandidateNormal(memberId) {
    const row = candidateRows.find((r) => r.memberId === memberId);
    const canRestore = !!(row?.canRestoreNormal || row?.adminBanned || row?.complaintReviewed);
    if (!canRestore) return;
    const wk = currentWeek();
    const msg = row.complaintReviewed
      ? '确认将审核成立状态恢复为正常？恢复后可参与匹配（需勾选后确认报名）。'
      : '确认设为正常？解除禁配（不会自动加入报名，需勾选后确认报名）。';
    if (!confirm(msg)) return;
    try {
      const result = await ManageAPI.restoreTuesdayMatchMemberNormal(wk, memberId);
      if (!result?.restored) {
        setRunMsg(result?.message || '未能恢复为正常', false);
        await loadCandidates();
        await loadAbnormalMembers();
        return;
      }
      const okMsg = result?.restoreType === 'complaint_reviewed'
        ? '审核成立已恢复为正常'
        : '已设为正常';
      setRunMsg(okMsg, true);
      applyCandidateNormalLocal(memberId);
      await loadOverview(wk);
      await loadCandidates();
      await loadAbnormalMembers();
      await loadApplications(wk);
    } catch (e) {
      setRunMsg(e.message || '操作失败', false);
    }
  }

  async function restoreAbnormalNormal(memberId) {
    const row = abnormalRows.find((r) => r.memberId === memberId);
    if (!row?.canRestoreNormal) return;
    if (!confirm('确认将该会员状态恢复为正常？')) return;
    try {
      const result = await ManageAPI.restoreTuesdayMatchMemberNormal(currentWeek(), memberId);
      if (!result?.restored) {
        setRunMsg(result?.message || '未能恢复为正常', false);
        await loadAbnormalMembers();
        return;
      }
      setRunMsg('已恢复正常', true);
      abnormalRows = abnormalRows.filter((r) => r.memberId !== memberId);
      abnormalMeta.total = Math.max(0, (abnormalMeta.total || 0) - 1);
      renderAbnormalMembers();
      await loadAbnormalMembers();
      await loadCandidates();
      await loadOverview(currentWeek(), { keepMessage: true });
    } catch (e) {
      setRunMsg(e.message || '恢复失败', false);
    }
  }

  async function setCandidateBanned(memberId) {
    await banMemberFromWeek(memberId, true);
  }

  async function enrollSelectedCandidates() {
    if (!candidateSelected.size) {
      setRunMsg('请先勾选要报名的会员', false);
      return;
    }
    const wk = currentWeek();
    try {
      const result = await ManageAPI.enrollTuesdayMatchMembers(wk, [...candidateSelected]);
      let msg = `已报名 ${result.enrolled} 人`;
      if (result.skipped?.length) msg += `，跳过 ${result.skipped.length} 人`;
      setRunMsg(msg, true);
      const selectedIds = new Set(candidateSelected);
      candidateSelected.clear();
      candidateRows = candidateRows.filter((r) => !selectedIds.has(r.memberId));
      renderCandidates(candidateRows);
      await loadCandidates();
      await loadOverview(wk, { keepMessage: true });
      await loadApplications(wk);
    } catch (e) {
      setRunMsg(e.message || '报名失败', false);
    }
  }

  function setAllCandidateChecks(checked) {
    const eligibleIds = new Set(eligibleCandidateRows().map((r) => r.memberId));
    if (checked) {
      eligibleIds.forEach((id) => candidateSelected.add(id));
    } else {
      eligibleIds.forEach((id) => candidateSelected.delete(id));
    }
    document.querySelectorAll('.candidate-check').forEach((cb) => {
      if (!eligibleIds.has(cb.dataset.id)) return;
      cb.checked = checked;
    });
    updateCandidateSelectHint();
  }

  async function cancelSelectedEnrollments() {
    if (!enrollSelected.size) {
      setRunMsg('请先勾选要取消报名的会员', false);
      return;
    }
    const wk = currentWeek();
    if (!confirm(`确认取消 ${enrollSelected.size} 人的本周报名？已配对记录将一并清除。`)) return;
    try {
      const result = await ManageAPI.cancelTuesdayMatchEnrollments(wk, [...enrollSelected]);
      setRunMsg(`已取消 ${result.removed} 人报名${result.clearedPairs ? `，清除 ${result.clearedPairs} 条配对` : ''}`, true);
      enrollSelected.clear();
      await loadOverview(wk);
      await loadApplications(wk);
      await loadCandidates();
    } catch (e) {
      setRunMsg(e.message || '取消失败', false);
    }
  }

  function setAllEnrollChecks(checked) {
    const rows = filteredEnrollments();
    const info = paginate(rows, pages.enroll, pageSize('enroll'));
    info.slice.forEach((r) => {
      if (checked) enrollSelected.add(r.memberId);
      else enrollSelected.delete(r.memberId);
    });
    document.querySelectorAll('.enroll-check').forEach((cb) => {
      cb.checked = checked;
    });
    updateEnrollSelectHint();
  }

  function setAllPairChecks(checked) {
    const rows = filteredPairs();
    const info = paginate(rows, pages.pairs, pageSize('pairs'));
    info.slice.forEach((r) => {
      const id = String(r.id);
      if (checked) pairSelected.add(id);
      else pairSelected.delete(id);
    });
    document.querySelectorAll('.pair-check').forEach((cb) => {
      cb.checked = checked;
    });
    updatePairSelectHint();
  }

  async function deleteSelectedPairs() {
    if (!pairSelected.size) {
      setRunMsg('请先勾选要删除的匹配记录', false);
      return;
    }
    const wk = currentWeek();
    if (!confirm(`确认删除 ${pairSelected.size} 条匹配记录？双方仍为本周报名，可重新参与匹配。`)) return;
    try {
      const result = await ManageAPI.deleteTuesdayMatchPairs(wk, [...pairSelected].map((id) => parseInt(id, 10)));
      setRunMsg(`已删除 ${result.removed} 条匹配记录`, true);
      pairSelected.clear();
      await loadOverview(wk);
    } catch (e) {
      setRunMsg(e.message || '删除失败', false);
    }
  }

  async function loadOverview(selectedWeek, opts = {}) {
    if (!opts.keepMessage) setRunMsg('');
    try {
      const wk = selectedWeek || weekKey;
      const data = await ManageAPI.getTuesdayMatchOverview(wk);
      applyOverview(data);
      await loadApplications(wk);
    } catch (e) {
      setRunMsg(e.message || '加载失败', false);
    }
  }

  async function loadCandidates() {
    try {
      const q = $('candidateSearch')?.value?.trim() || '';
      const data = await ManageAPI.getTuesdayMatchCandidates(currentWeek(), q);
      const ids = new Set((data.candidates || []).map((r) => r.memberId));
      [...candidateSelected].forEach((id) => {
        if (!ids.has(id)) candidateSelected.delete(id);
      });
      renderCandidates(data.candidates);
    } catch (e) {
      setRunMsg(e.message || '加载可报名会员失败', false);
    }
  }

  async function loadAbnormalMembers() {
    try {
      const data = await ManageAPI.getTuesdayMatchAbnormalMembers(currentWeek(), {
        q: filters.abnormal,
        page: pages.abnormal,
        pageSize: pageSize('abnormal'),
      });
      pages.abnormal = data.page || 1;
      renderAbnormalMembers(data);
    } catch (e) {
      setRunMsg(e.message || '加载状态异常失败', false);
    }
  }

  async function runMatching() {
    const wk = currentWeek();
    const stats = {
      men: parseInt($('kpiGender')?.textContent?.match(/男\s*(\d+)/)?.[1] || '0', 10),
      women: parseInt($('kpiGender')?.textContent?.match(/女\s*(\d+)/)?.[1] || '0', 10),
    };
    if (stats.men < 1 || stats.women < 1) {
      setRunMsg('需男女均有可匹配报名且已完成问卷', false);
      return;
    }
    const rerun = $('kpiPairs')?.textContent !== '0';
    const msg = rerun
      ? `将按「灵魂同频评分 + TOP1 优先 + 综合分补缺（≥55）」规则重新匹配 ${wk}，现有配对会被覆盖。继续？`
      : `确认为 ${wk} 执行周五专场（硬性35+测评35+偏好15+心情15，硬条件柔性计分）？`;
    if (!confirm(msg)) return;

    $('btnRunMatch').disabled = true;
    setRunMsg('匹配计算中…', true);
    try {
      const result = await ManageAPI.runTuesdayMatch(wk);
      if (result.ok === false || result.error) {
        setRunMsg(result.error || '当前不可执行匹配', false);
        return;
      }
      if (result.matched > 0) {
        setRunMsg(`匹配完成：${result.matched} 对`, true);
      } else {
        setRunMsg(result.message || '未产生配对', false);
      }
      await loadApplications(wk);
    } catch (e) {
      setRunMsg(e.message || '匹配失败', false);
    } finally {
      await loadOverview(wk, { keepMessage: true });
    }
  }

  function changePage(key, delta) {
    const rows = key === 'enroll' ? filteredEnrollments()
      : key === 'pairs' ? filteredPairs()
        : key === 'complaints' ? filteredComplaints()
          : key === 'abnormal' ? abnormalRows
            : filteredApplications();
    const info = paginate(rows, pages[key] + delta, pageSize(key));
    pages[key] = info.page;
    if (key === 'enroll') renderEnrollments();
    else if (key === 'pairs') renderPairs();
    else if (key === 'complaints') renderComplaints();
    else if (key === 'abnormal') loadAbnormalMembers();
    else renderApplications();
  }

  document.querySelectorAll('.tdm-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  ['enroll', 'pair', 'application', 'complaint', 'abnormal'].forEach((prefix) => {
    const key = prefix === 'pair' ? 'pairs'
      : prefix === 'application' ? 'applications'
        : prefix === 'complaint' ? 'complaints'
          : prefix === 'abnormal' ? 'abnormal'
          : prefix;
    $(`${prefix}Prev`)?.addEventListener('click', () => changePage(key, -1));
    $(`${prefix}Next`)?.addEventListener('click', () => changePage(key, 1));
    const sizeId = prefix === 'pair' ? 'pairPageSize' : `${prefix}PageSize`;
    $(sizeId)?.addEventListener('change', () => {
      pages[key] = 1;
      if (key === 'enroll') renderEnrollments();
      else if (key === 'pairs') renderPairs();
      else if (key === 'complaints') renderComplaints();
      else if (key === 'abnormal') loadAbnormalMembers();
      else renderApplications();
    });
    const searchId = prefix === 'pair' ? 'pairSearch' : `${prefix}Search`;
    const btnId = prefix === 'pair' ? 'btnPairSearch' : `btn${prefix.charAt(0).toUpperCase()}${prefix.slice(1)}Search`;
    $(btnId)?.addEventListener('click', () => applyListFilter(key));
    $(searchId)?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') applyListFilter(key);
    });
  });

  $('btnPinLogin')?.addEventListener('click', async () => {
    const pin = $('pinInput')?.value?.trim();
    if (!pin) {
      $('pinError').textContent = '请输入 PIN';
      return;
    }
    $('pinError').textContent = '';
    try {
      AdminPinSession.savePin(pin);
      await MemberAPI.listMembers(pin);
      showMain();
    } catch (e) {
      $('pinError').textContent = e.message || 'PIN 错误';
    }
  });

  $('btnSaveCapacity')?.addEventListener('click', async () => {
    const raw = $('weekCapacity').value;
    const max = Number(raw);
    if (!raw || !Number.isSafeInteger(max) || max < 0 || max > 100000) { setRunMsg('请输入有效的人数上限', false); return; }
    const wk = currentWeek();
    try {
      await ManageAPI.setTuesdayMatchCapacity(wk, max);
      await loadOverview(wk);
      setRunMsg(max ? `已设置 ${wk} 人数上限为 ${max} 人` : `已设置 ${wk} 不限人数`, true);
    } catch (e) { setRunMsg(e.message || '保存失败', false); }
  });

  $('weekSelect')?.addEventListener('change', () => {
    candidateSelected.clear();
    enrollSelected.clear();
    pairSelected.clear();
    filters.enroll = '';
    filters.pairs = '';
    filters.complaints = '';
    filters.applications = '';
    filters.abnormal = '';
    pages.abnormal = 1;
    ['enrollSearch', 'pairSearch', 'complaintSearch', 'applicationSearch', 'abnormalSearch'].forEach((id) => {
      const el = $(id);
      if (el) el.value = '';
    });
    loadOverview($('weekSelect').value);
    loadCandidates();
    loadAbnormalMembers();
  });

  $('btnRunMatch')?.addEventListener('click', runMatching);
  $('btnRefresh')?.addEventListener('click', () => {
    loadOverview(currentWeek());
    loadCandidates();
    loadAbnormalMembers();
  });

  $('btnSearchCandidates')?.addEventListener('click', loadCandidates);
  $('candidateSearch')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') loadCandidates();
  });
  $('btnEnrollSelected')?.addEventListener('click', enrollSelectedCandidates);
  $('btnCandidateSelectAll')?.addEventListener('click', () => setAllCandidateChecks(true));
  $('btnCandidateClear')?.addEventListener('click', () => setAllCandidateChecks(false));
  $('candidateCheckAll')?.addEventListener('change', (e) => setAllCandidateChecks(e.target.checked));
  $('btnAbnormalRefresh')?.addEventListener('click', () => loadAbnormalMembers());

  $('btnCancelEnroll')?.addEventListener('click', cancelSelectedEnrollments);
  $('btnEnrollSelectAll')?.addEventListener('click', () => setAllEnrollChecks(true));
  $('btnEnrollClear')?.addEventListener('click', () => {
    enrollSelected.clear();
    renderEnrollments();
  });
  $('enrollCheckAll')?.addEventListener('change', (e) => setAllEnrollChecks(e.target.checked));

  $('btnDeletePairs')?.addEventListener('click', deleteSelectedPairs);
  $('btnPairSelectAll')?.addEventListener('click', () => setAllPairChecks(true));
  $('btnPairClear')?.addEventListener('click', () => {
    pairSelected.clear();
    renderPairs();
  });
  $('pairCheckAll')?.addEventListener('change', (e) => setAllPairChecks(e.target.checked));

  AdminPinSession.tryRestoreSession((pin) => MemberAPI.listMembers(pin)).then((ok) => {
    if (ok) showMain();
  });
})();
