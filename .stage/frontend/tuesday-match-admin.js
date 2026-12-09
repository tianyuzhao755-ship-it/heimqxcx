(function () {
  const TDM_ADMIN_ASSET_V = 26;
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
  const DEFAULT_SCORE_CONFIG = {
    hard: 35,
    assessment: 35,
    preference: 15,
    mood: 15,
    minPairScore: 55,
  };
  let scoreConfig = { ...DEFAULT_SCORE_CONFIG };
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
    if (tabId === 'ai') loadAiDashboard();
    if (tabId === 'learning') loadLearningDashboard();
  }

  function renderAiPairRows(tbodyId, rows, mode) {
    const tbody = $(tbodyId);
    if (!tbody) return;
    if (!rows?.length) {
      tbody.innerHTML = '<tr><td colspan="5" class="hint">暂无数据</td></tr>';
      return;
    }
    tbody.innerHTML = rows.map((r) => {
      const pair = `${r.name_a || r.member_a_id || '—'} ↔ ${r.name_b || r.member_b_id || '—'}`;
      const tags = (r.learning_tags || []).slice(0, 3).join('、') || '—';
      const risks = (r.key_risk_points || []).slice(0, 2).join('；') || '—';
      const gap = r.score_gap != null ? r.score_gap : ((r.success_score || 0) - (r.rule_score || 0));
      if (mode === 'risk') {
        return `<tr><td>${pair}</td><td>${r.rule_score ?? '—'}</td><td>${r.success_score ?? '—'}</td><td>${r.risk_score ?? '—'}</td><td>${risks}</td></tr>`;
      }
      if (mode === 'lowHigh') {
        return `<tr><td>${pair}</td><td>${r.rule_score ?? '—'}</td><td>${r.success_score ?? '—'}</td><td>+${gap}</td><td>${r.learning_summary || tags}</td></tr>`;
      }
      if (mode === 'highLow') {
        return `<tr><td>${pair}</td><td>${r.rule_score ?? '—'}</td><td>${r.success_score ?? '—'}</td><td>${gap}</td><td>${risks}</td></tr>`;
      }
      return `<tr><td>${pair}</td><td>${r.rule_score ?? '—'}</td><td>${r.success_score ?? '—'}</td><td>${r.risk_score ?? '—'}</td><td>${tags}</td></tr>`;
    }).join('');
  }

  async function loadAiDashboard() {
    try {
      const data = await ManageAPI.getTuesdayMatchAiDashboard(currentWeek(), 15);
      const s = data.summary || {};
      if ($('kpiAiSuccess')) $('kpiAiSuccess').textContent = s.high_success_pairs_count ?? 0;
      if ($('kpiAiRisk')) $('kpiAiRisk').textContent = s.high_risk_pairs_count ?? 0;
      if ($('kpiAiLowHigh')) $('kpiAiLowHigh').textContent = s.low_score_high_ai_success_count ?? 0;
      if ($('kpiAiHighLow')) $('kpiAiHighLow').textContent = s.high_score_low_ai_success_count ?? 0;
      renderAiPairRows('aiSuccessBody', data.high_success_pairs, 'success');
      renderAiPairRows('aiRiskBody', data.high_risk_pairs, 'risk');
      renderAiPairRows('aiLowHighBody', data.low_score_high_ai_success, 'lowHigh');
      renderAiPairRows('aiHighLowBody', data.high_score_low_ai_success, 'highLow');
      const hint = $('aiDashboardHint');
      if (hint) {
        hint.textContent = `已加载 ${s.scored_pairs ?? 0} 对评分数据 · learning ${s.learning_rows ?? 0} 条`;
      }
    } catch (e) {
      setRunMsg(e.message || 'AI 看板加载失败', false);
    }
  }

  function countAnsweredQuestions(member) {
    const qs = member?.recentQuestions || [];
    const answered = qs.filter((q) => !q.skipped).length;
    const skipped = qs.filter((q) => q.skipped).length;
    return { answered, skipped };
  }

  function renderLearningDimensionRows(rows) {
    const tbody = $('learningDimensionBody');
    if (!tbody) return;
    if (!rows?.length) {
      tbody.innerHTML = '<tr><td colspan="2" class="hint">暂无维度数据</td></tr>';
      return;
    }
    tbody.innerHTML = rows.map((r) => {
      const cls = r.avgConfidence < 70 ? 'tdm-status-warn' : 'tdm-status-ok';
      return `<tr><td>${esc(r.label || r.dimension)}</td><td class="${cls}">${r.avgConfidence ?? '—'}%</td></tr>`;
    }).join('');
  }

  function renderLearningMemberRows(rows) {
    const tbody = $('learningMembersBody');
    if (!tbody) return;
    if (!rows?.length) {
      tbody.innerHTML = '<tr><td colspan="6" class="hint">暂无会员学习数据（需开启 V3 进化学习并有报名/反馈）</td></tr>';
      return;
    }
    tbody.innerHTML = rows.map((m) => {
      if (m.error) {
        return `<tr><td>${esc(m.memberId)}</td><td colspan="5" class="tdm-status-warn">${esc(m.error)}</td></tr>`;
      }
      const conf = m.layers?.confidence?.overallConfidence;
      const confCls = conf == null ? '' : (conf < 70 ? 'tdm-status-warn' : 'tdm-status-ok');
      const { answered, skipped } = countAnsweredQuestions(m);
      const divergences = (m.observedVsDeclared?.divergenceNotes || []).slice(0, 2).join('；') || '—';
      const recent = m.recentLearning?.[0];
      const recentText = recent
        ? `${esc(recent.reason || recent.version || '—')} · ${esc(fmtTime(recent.at))}`
        : '—';
      return `<tr>
        <td>${esc(m.memberName || m.memberId)}<span class="hint">${esc(m.memberId)}</span></td>
        <td class="${confCls}">${conf != null ? `${conf}%` : '—'}</td>
        <td>${answered}/${skipped}</td>
        <td>${esc(divergences)}</td>
        <td>${recentText}</td>
        <td><button type="button" class="btn-secondary mq-btn-sm learning-detail" data-id="${esc(m.memberId)}">详情</button></td>
      </tr>`;
    }).join('');
    tbody.querySelectorAll('.learning-detail').forEach((btn) => {
      btn.addEventListener('click', () => showLearningMemberDetail(btn.dataset.id));
    });
  }

  function renderLearningMemberDetail(data) {
    const box = $('learningMemberDetail');
    const title = $('learningMemberDetailTitle');
    const body = $('learningMemberDetailBody');
    if (!box || !body) return;
    if (!data || data.error) {
      body.innerHTML = `<p class="tdm-status-warn">${esc(data?.error || '加载失败')}</p>`;
      box.hidden = false;
      return;
    }
    if (title) title.textContent = `${data.memberName || data.memberId} · 学习详情`;
    const dims = data.layers?.confidence?.dimensions || {};
    const dimLines = Object.entries(dims).map(([k, v]) => `<li>${esc(k)}：${v}%</li>`).join('');
    const divergences = (data.observedVsDeclared?.divergenceNotes || [])
      .map((n) => `<li>${esc(n)}</li>`).join('') || '<li>暂无</li>';
    const timeline = (data.learningTimeline || []).slice(0, 5).map((t) =>
      `<li>${esc(fmtTime(t.at))} · ${esc(t.reason || t.version || '—')}</li>`
    ).join('') || '<li>暂无</li>';
    const questions = (data.recentQuestions || []).slice(0, 5).map((q) =>
      `<li>${q.skipped ? '跳过' : '已答'} · ${esc(q.question_key || q.questionKey || q.dimension || '—')}</li>`
    ).join('') || '<li>暂无</li>';
    body.innerHTML = `
      <p><strong>综合置信度</strong>：${data.layers?.confidence?.overallConfidence ?? '—'}%</p>
      <p><strong>维度置信度</strong></p><ul>${dimLines || '<li>暂无</li>'}</ul>
      <p><strong>声明 vs 行为偏差</strong></p><ul>${divergences}</ul>
      <p><strong>进化时间线</strong></p><ul>${timeline}</ul>
      <p><strong>近期问卷</strong></p><ul>${questions}</ul>
    `;
    box.hidden = false;
  }

  async function showLearningMemberDetail(memberId) {
    try {
      const data = await ManageAPI.getTuesdayMatchMemberLearning(memberId);
      renderLearningMemberDetail(data);
    } catch (e) {
      renderLearningMemberDetail({ error: e.message || '加载失败' });
    }
  }

  async function loadLearningDashboard() {
    try {
      const data = await ManageAPI.getTuesdayMatchLearningDashboard(currentWeek(), 30);
      const s = data.summary || {};
      if ($('kpiLearningMembers')) $('kpiLearningMembers').textContent = s.memberCount ?? 0;
      if ($('kpiLearningConfidence')) $('kpiLearningConfidence').textContent = s.avgConfidence ?? 0;
      if ($('kpiLearningLow')) $('kpiLearningLow').textContent = s.lowConfidenceCount ?? 0;
      if ($('kpiLearningDivergence')) $('kpiLearningDivergence').textContent = s.divergenceCount ?? 0;
      if ($('kpiLearningQuestions')) $('kpiLearningQuestions').textContent = s.questionsAnsweredTotal ?? 0;
      renderLearningDimensionRows(data.dimensionCompleteness);
      renderLearningMemberRows(data.members);
      const hint = $('learningDashboardHint');
      if (hint) {
        hint.textContent = `引擎 ${data.engine || 'learning_evolution_v1'} · 周次 ${data.weekKey || currentWeek()} · 共 ${s.memberCount ?? 0} 人`;
      }
      const detail = $('learningMemberDetail');
      if (detail) detail.hidden = true;
    } catch (e) {
      setRunMsg(e.message || '学习看板加载失败', false);
    }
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
      p.seqLabel, p.seqNo, p.nameA, p.nameB, p.wechatA, p.wechatB, p.score, p.matchKindLabel,
      p.mutualConsentLabel, ...(p.reasons || []),
      ...(p.aiFitReasonsA || []), ...(p.aiFitReasonsB || []),
    ].join(' '));
  }

  function formatFitReasonCell(p) {
    const a = Array.isArray(p.aiFitReasonsA) ? p.aiFitReasonsA : [];
    const b = Array.isArray(p.aiFitReasonsB) ? p.aiFitReasonsB : [];
    const status = p.aiFitStatus || 'empty';
    if (!a.length && !b.length) {
      const tip = status === 'error' ? '生成失败，可重试' : '尚未生成';
      return `<span class="hint">${esc(tip)}</span>`;
    }
    const aLis = a.map((r) => `<li>${esc(r)}</li>`).join('');
    const bLis = b.map((r) => `<li>${esc(r)}</li>`).join('');
    const count = a.length + b.length;
    return `<details class="tdm-reason-details"><summary>AI ${count} 条</summary>
      <div class="tdm-fit-reason-block"><strong>${esc(p.nameA || '男方')}</strong><ul class="tdm-reason-list">${aLis || '<li class="hint">—</li>'}</ul></div>
      <div class="tdm-fit-reason-block"><strong>${esc(p.nameB || '女方')}</strong><ul class="tdm-reason-list">${bLis || '<li class="hint">—</li>'}</ul></div>
    </details>`;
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
      const pairId = String(p.id);
      const checked = pairSelected.has(pairId) ? ' checked' : '';
      const seq = p.seqLabel || String(p.seqNo || '').padStart(2, '0') || '—';
      return `<tr>
        <td class="tdm-check-col"><input type="checkbox" class="pair-check" data-id="${esc(pairId)}" aria-label="选择 ${esc(p.nameA)} 与 ${esc(p.nameB)}"${checked}></td>
        <td class="tdm-seq-col"><span class="tdm-seq-badge" title="本周第 ${esc(seq)} 对">#${esc(seq)}</span></td>
        <td>${kindBadge(p)}</td>
        <td>${esc(p.nameA)}</td>
        <td>${formatWechatCell(p.wechatA)}</td>
        <td>${esc(p.nameB)}</td>
        <td>${formatWechatCell(p.wechatB)}</td>
        <td><strong>${esc(p.score)}</strong></td>
        <td>${mutualBadge(p)}</td>
        <td class="tdm-feedback-cell">${formatFeedbackCell(p.feedbackA)}</td>
        <td class="tdm-feedback-cell">${formatFeedbackCell(p.feedbackB)}</td>
        <td><details class="tdm-reason-details"><summary>查看 ${(p.reasons || []).length} 条</summary><ul class="tdm-reason-list">${reasons}</ul></details></td>
        <td>${formatFitReasonCell(p)}</td>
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
    const enrolledMen = s.enrolledMen ?? data.enrolledByGender?.men ?? 0;
    const enrolledWomen = s.enrolledWomen ?? data.enrolledByGender?.women ?? 0;
    if ($('kpiEnrolledGender')) {
      $('kpiEnrolledGender').textContent = `男 ${enrolledMen} · 女 ${enrolledWomen}`;
    }
    $('kpiEligible').textContent = s.eligible ?? 0;
    $('kpiGender').textContent = `男 ${s.eligibleMen ?? 0} · 女 ${s.eligibleWomen ?? 0}`;
    applyEnrollLimitsForm(data.enrollLimits, enrolledMen, enrolledWomen);
    if (data.scoreConfig) {
      applyScoreConfigForm(data.scoreConfig);
    } else {
      loadScoreConfigFallback();
    }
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

  async function generateFitReasons() {
    const wk = currentWeek();
    if (!pairRows.length) {
      setRunMsg('本周尚无匹配记录，无法生成合拍理由', false);
      return;
    }
    const btn = $('btnGenerateFitReasons');
    if (btn) btn.disabled = true;
    setRunMsg('正在调用智谱生成个人合拍理由…', true);
    try {
      const result = await ManageAPI.generateTuesdayMatchFitReasons(wk, true);
      setRunMsg(
        `合拍理由已生成：成功 ${result.generated || 0}，跳过 ${result.skipped || 0}，失败 ${result.failed || 0}`,
        true,
      );
      await loadOverview(wk, { keepMessage: true });
    } catch (e) {
      setRunMsg(e.message || '生成合拍理由失败', false);
    } finally {
      if (btn) btn.disabled = false;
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
    const sc = readScoreConfigFromForm();
    if (!sc) {
      setRunMsg('请先修正评分数字（0–100 整数）后再匹配', false);
      return;
    }
    if (sc.weightSum !== 100) {
      setRunMsg(`四项权重之和须为 100（当前 ${sc.weightSum}）`, false);
      updateScoreConfigHint(sc);
      return;
    }
    const scorePayload = {
      hard: sc.hard,
      assessment: sc.assessment,
      preference: sc.preference,
      mood: sc.mood,
      minPairScore: sc.minPairScore,
    };
    const scoreLabel = `硬性${sc.hard}+测评${sc.assessment}+偏好${sc.preference}+心情${sc.mood}，门槛≥${sc.minPairScore}`;
    const msg = rerun
      ? `将按当前表单「${scoreLabel} · TOP1 优先 + 综合分补缺」保存并重新匹配 ${wk}，现有配对会被覆盖。继续？`
      : `确认为 ${wk} 按当前表单（${scoreLabel}）保存配置并执行周五专场匹配？`;
    if (!confirm(msg)) return;

    $('btnRunMatch').disabled = true;
    setRunMsg('匹配计算中…', true);
    try {
      // 表单即时配置随请求提交并落库，避免「确认框写 70、实际仍用旧门槛」
      const result = await ManageAPI.runTuesdayMatch(wk, scorePayload);
      if (result.ok === false || result.error) {
        setRunMsg(result.error || '当前不可执行匹配', false);
        return;
      }
      if (result.scoreConfig) applyScoreConfigForm(result.scoreConfig);
      const usedMin = result.scoreConfig?.minPairScore ?? scorePayload.minPairScore;
      if (result.matched > 0) {
        setRunMsg(`匹配完成：${result.matched} 对（门槛≥${usedMin}，列表分数=本次综合分）`, true);
      } else {
        setRunMsg(result.message || `未产生配对（门槛≥${usedMin}）`, false);
      }
      await loadApplications(wk);
    } catch (e) {
      setRunMsg(e.message || '匹配失败', false);
    } finally {
      await loadOverview(wk, { keepMessage: true });
    }
  }

  function formatLimitValue(n) {
    const v = parseInt(n, 10);
    return Number.isFinite(v) && v > 0 ? String(v) : '';
  }

  function applyEnrollLimitsForm(limits, enrolledMen, enrolledWomen) {
    const menLimit = limits?.menLimit || 0;
    const womenLimit = limits?.womenLimit || 0;
    const menInput = $('enrollLimitMen');
    const womenInput = $('enrollLimitWomen');
    if (menInput && document.activeElement !== menInput) {
      menInput.value = formatLimitValue(menLimit);
    }
    if (womenInput && document.activeElement !== womenInput) {
      womenInput.value = formatLimitValue(womenLimit);
    }
    const hint = $('enrollLimitHint');
    if (!hint) return;
    const menText = menLimit > 0 ? `${enrolledMen}/${menLimit}` : `${enrolledMen}/不限`;
    const womenText = womenLimit > 0 ? `${enrolledWomen}/${womenLimit}` : `${enrolledWomen}/不限`;
    hint.textContent = `本周已报：男 ${menText} · 女 ${womenText}`;
    hint.classList.remove('is-warn');
  }

  async function saveEnrollLimits() {
    const menRaw = $('enrollLimitMen')?.value?.trim();
    const womenRaw = $('enrollLimitWomen')?.value?.trim();
    const menLimit = menRaw === '' ? 0 : parseInt(menRaw, 10);
    const womenLimit = womenRaw === '' ? 0 : parseInt(womenRaw, 10);
    if ((menRaw !== '' && (!Number.isFinite(menLimit) || menLimit < 0))
      || (womenRaw !== '' && (!Number.isFinite(womenLimit) || womenLimit < 0))) {
      setRunMsg('人数上限须为 0 或正整数', false);
      return;
    }
    try {
      await ManageAPI.saveTuesdayMatchEnrollLimits({
        menLimit: menLimit || 0,
        womenLimit: womenLimit || 0,
      });
      setRunMsg('报名人数限制已保存', true);
      await loadOverview(currentWeek());
    } catch (e) {
      setRunMsg(e.message || '保存报名人数限制失败', false);
    }
  }

  function parseScorePart(id, fallback) {
    const raw = $(id)?.value?.trim();
    if (raw === '' || raw == null) return fallback;
    const n = parseInt(raw, 10);
    if (!Number.isFinite(n)) return null;
    return Math.min(100, Math.max(0, n));
  }

  function readScoreConfigFromForm() {
    const hard = parseScorePart('scoreWeightHard', scoreConfig.hard);
    const assessment = parseScorePart('scoreWeightAssessment', scoreConfig.assessment);
    const preference = parseScorePart('scoreWeightPreference', scoreConfig.preference);
    const mood = parseScorePart('scoreWeightMood', scoreConfig.mood);
    let minPairScore = parseScorePart('scoreMinPair', scoreConfig.minPairScore);
    if ([hard, assessment, preference, mood, minPairScore].some((v) => v == null)) return null;
    if (minPairScore < 1) minPairScore = 1;
    return {
      hard,
      assessment,
      preference,
      mood,
      minPairScore,
      weightSum: hard + assessment + preference + mood,
    };
  }

  function formatScoreRuleLine(cfg) {
    const c = cfg || DEFAULT_SCORE_CONFIG;
    return `综合分 = 硬性 ${c.hard} + 测评 ${c.assessment} + 偏好 ${c.preference} + 心情 ${c.mood}，优先双向 TOP1（≥${c.minPairScore}），其余按综合分补缺`;
  }

  function updateScoreConfigHint(cfg) {
    const c = cfg || readScoreConfigFromForm() || scoreConfig;
    const sum = (c.hard || 0) + (c.assessment || 0) + (c.preference || 0) + (c.mood || 0);
    const hint = $('scoreConfigHint');
    if (hint) {
      hint.textContent = sum === 100
        ? `合计 ${sum} · 门槛 ≥${c.minPairScore} · 保存后下次匹配生效`
        : `合计 ${sum}（须为 100）· 门槛 ≥${c.minPairScore}`;
      hint.classList.toggle('is-warn', sum !== 100);
      hint.classList.toggle('is-ok', sum === 100);
      hint.style.color = '';
    }
    const chip = $('scoreFormulaChip');
    if (chip) {
      chip.textContent = `${c.hard}+${c.assessment}+${c.preference}+${c.mood} · ≥${c.minPairScore}`;
    }
    const line = $('scoreRuleLine');
    if (line) line.textContent = formatScoreRuleLine(c);
  }

  function applyScoreConfigForm(cfg) {
    const card = $('tdmScoreConfigCard');
    if (!card) {
      console.warn('[tuesday-match-admin] 未找到评分配置卡片，请强制刷新页面');
      return;
    }
    scoreConfig = {
      ...DEFAULT_SCORE_CONFIG,
      ...(cfg || {}),
    };
    const map = [
      ['scoreWeightHard', scoreConfig.hard],
      ['scoreWeightAssessment', scoreConfig.assessment],
      ['scoreWeightPreference', scoreConfig.preference],
      ['scoreWeightMood', scoreConfig.mood],
      ['scoreMinPair', scoreConfig.minPairScore],
    ];
    for (const [id, val] of map) {
      const el = $(id);
      if (el && document.activeElement !== el) el.value = String(val ?? '');
    }
    updateScoreConfigHint(scoreConfig);
  }

  let scoreConfigLoadPromise = null;
  async function loadScoreConfigFallback() {
    if (!window.ManageAPI?.getTuesdayMatchScoreConfig) {
      applyScoreConfigForm(DEFAULT_SCORE_CONFIG);
      return;
    }
    if (scoreConfigLoadPromise) return scoreConfigLoadPromise;
    scoreConfigLoadPromise = (async () => {
      try {
        const result = await ManageAPI.getTuesdayMatchScoreConfig();
        applyScoreConfigForm(result?.scoreConfig || DEFAULT_SCORE_CONFIG);
      } catch (e) {
        console.warn('[tuesday-match-admin] 加载评分配置失败', e);
        applyScoreConfigForm(DEFAULT_SCORE_CONFIG);
      } finally {
        scoreConfigLoadPromise = null;
      }
    })();
    return scoreConfigLoadPromise;
  }

  async function saveScoreConfig() {
    if (!window.ManageAPI?.saveTuesdayMatchScoreConfig) {
      setRunMsg('前端未加载最新 manage-api，请强制刷新（Ctrl+F5）后重试', false);
      return;
    }
    const cfg = readScoreConfigFromForm();
    if (!cfg) {
      setRunMsg('评分数字须为 0–100 的整数', false);
      return;
    }
    if (cfg.weightSum !== 100) {
      setRunMsg(`四项权重之和须为 100（当前 ${cfg.weightSum}）`, false);
      updateScoreConfigHint(cfg);
      return;
    }
    const btn = $('btnSaveScoreConfig');
    if (btn) btn.disabled = true;
    try {
      const result = await ManageAPI.saveTuesdayMatchScoreConfig({
        hard: cfg.hard,
        assessment: cfg.assessment,
        preference: cfg.preference,
        mood: cfg.mood,
        minPairScore: cfg.minPairScore,
      });
      applyScoreConfigForm(result.scoreConfig || cfg);
      setRunMsg(
        `评分已保存：硬性${cfg.hard}+测评${cfg.assessment}+偏好${cfg.preference}+心情${cfg.mood}，门槛≥${cfg.minPairScore}`,
        true,
      );
    } catch (e) {
      setRunMsg(e.message || '保存评分配置失败', false);
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  function resetScoreConfigForm() {
    applyScoreConfigForm(DEFAULT_SCORE_CONFIG);
  }

  function changePage(key, delta) {
    // 状态异常为服务端分页：勿用当前页切片去算 totalPages，否则永远卡在第 1 页
    if (key === 'abnormal') {
      const cur = Math.max(1, pages.abnormal || 1);
      const maxPage = Math.max(1, abnormalMeta.totalPages || 1);
      const next = Math.min(maxPage, Math.max(1, cur + delta));
      if (next === cur) return;
      pages.abnormal = next;
      loadAbnormalMembers();
      return;
    }
    const rows = key === 'enroll' ? filteredEnrollments()
      : key === 'pairs' ? filteredPairs()
        : key === 'complaints' ? filteredComplaints()
          : filteredApplications();
    const info = paginate(rows, pages[key] + delta, pageSize(key));
    pages[key] = info.page;
    if (key === 'enroll') renderEnrollments();
    else if (key === 'pairs') renderPairs();
    else if (key === 'complaints') renderComplaints();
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
  $('btnSaveEnrollLimits')?.addEventListener('click', saveEnrollLimits);
  $('btnSaveScoreConfig')?.addEventListener('click', saveScoreConfig);
  $('btnResetScoreConfig')?.addEventListener('click', () => {
    resetScoreConfigForm();
    setRunMsg('已填入默认值，请点「保存评分」写入服务器', true);
  });
  document.querySelectorAll('.score-cfg-input').forEach((el) => {
    el.addEventListener('input', () => updateScoreConfigHint());
  });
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
  $('btnAiDashboardRefresh')?.addEventListener('click', () => loadAiDashboard());
  $('btnLearningDashboardRefresh')?.addEventListener('click', () => loadLearningDashboard());

  $('btnCancelEnroll')?.addEventListener('click', cancelSelectedEnrollments);
  $('btnEnrollSelectAll')?.addEventListener('click', () => setAllEnrollChecks(true));
  $('btnEnrollClear')?.addEventListener('click', () => {
    enrollSelected.clear();
    renderEnrollments();
  });
  $('enrollCheckAll')?.addEventListener('change', (e) => setAllEnrollChecks(e.target.checked));

  $('btnDeletePairs')?.addEventListener('click', deleteSelectedPairs);
  $('btnGenerateFitReasons')?.addEventListener('click', generateFitReasons);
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
