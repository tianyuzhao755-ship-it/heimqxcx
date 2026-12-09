(function () {
  const phoneInput = document.getElementById('phoneInput');
  const moodInput = document.getElementById('moodInput');
  const btnEnroll = document.getElementById('btnEnroll');
  const formWrap = document.getElementById('formWrap');
  const resultWrap = document.getElementById('resultWrap');
  const formError = document.getElementById('formError');
  const resultError = document.getElementById('resultError');
  const matchedCard = document.getElementById('matchedCard');
  const waitingCard = document.getElementById('waitingCard');
  const blockedCard = document.getElementById('blockedCard');
  const matchWeekLabel = document.getElementById('matchWeekLabel');
  const pendingBanner = document.getElementById('pendingBanner');
  const matchRevealBlock = document.getElementById('matchRevealBlock');
  const revealGreeting = document.getElementById('revealGreeting');
  const revealObject = document.getElementById('revealObject');
  const revealScore = document.getElementById('revealScore');
  const revealPartnerMood = document.getElementById('revealPartnerMood');
  const revealWechat = document.getElementById('revealWechat');
  const revealHighlights = document.getElementById('revealHighlights');
  const revealAiConsumer = document.getElementById('revealAiConsumer');
  const revealFooter = document.getElementById('revealFooter');
  const revealAdmin = document.getElementById('revealAdmin');
  const waitingText = document.getElementById('waitingText');
  const waitingMeta = document.getElementById('waitingMeta');
  const blockedText = document.getElementById('blockedText');
  const blockedMeta = document.getElementById('blockedMeta');
  const btnRetry = document.getElementById('btnRetry');
  const offlineBanner = document.getElementById('offlineBanner');
  const enrollHint = document.getElementById('enrollHint');
  const btnWithdrawEnroll = document.getElementById('btnWithdrawEnroll');
  const btnAutoToggle = document.getElementById('btnAutoToggle');
  const waitingSub = document.getElementById('waitingSub');
  const waitingIcon = document.getElementById('waitingIcon');

  const feedbackConsent = document.getElementById('feedbackConsent');
  const feedbackArrival = document.getElementById('feedbackArrival');
  const partnerRejectBadge = document.getElementById('partnerRejectBadge');
  const feedbackDateForm = document.getElementById('feedbackDateForm');
  const feedbackDone = document.getElementById('feedbackDone');
  const emojiRow = document.getElementById('emojiRow');
  const rejectModal = document.getElementById('rejectModal');
  const reportModal = document.getElementById('reportModal');
  const reportModalText = document.getElementById('reportModalText');
  const microQuestionModal = document.getElementById('microQuestionModal');
  const microQuestionList = document.getElementById('microQuestionList');
  const microQuestionHint = document.getElementById('microQuestionHint');

  let currentPhone = '';
  let currentMatchData = null;
  let pendingMicroQuestions = null;
  let microModalContext = 'enroll';
  let selectedOverall = 0;
  let reportContext = null;
  const dimScores = { scoreAppearance: 0, scoreCommunication: 0, scoreValues: 0 };
  let pollTimer = null;

  function apiBase() {
    return window.MemberAPI?.getBase?.() || (location.protocol.startsWith('http') ? location.origin : null);
  }

  function $(id) { return document.getElementById(id); }

  function showOffline() {
    if (!offlineBanner) return;
    offlineBanner.style.display = 'block';
    offlineBanner.textContent = window.MemberAPI?.offlineMessage?.() || '无法连接服务器';
  }

  function clearErrors() {
    if (formError) formError.textContent = '';
    if (resultError) resultError.textContent = '';
  }

  function showFormError(msg) {
    if (!formError) return;
    formError.textContent = msg;
  }

  function showResultError(msg) {
    if (!resultError) return;
    resultError.textContent = msg;
  }

  function showError(msg) {
    if (resultWrap && !resultWrap.classList.contains('hidden')) {
      showResultError(msg);
    } else {
      showFormError(msg);
    }
  }

  function normalizePhone(raw) {
    return String(raw || '').replace(/\s/g, '').replace(/\D/g, '');
  }

  function formatWeekLabel(data) {
    if (data?.weekLabel) return data.weekLabel;
    const key = String(data?.weekKey || '').slice(0, 10);
    const parts = key.split('-').map(Number);
    if (parts.length < 3) return key;
    return `${parts[1]}月${parts[2]}日（周五）`;
  }

  function updateEnrollHint(data) {
    if (!enrollHint) return;
    if (data?.canEnroll === false) {
      enrollHint.textContent = data?.phase === 'results'
        ? '当前为结果公布时间 · 周二 9:00 – 周三 9:00 可查询匹配结果，暂不能报名'
        : '当前不在报名时段 · 开放：每周五 21:00 – 下周一 22:00';
      enrollHint.classList.remove('is-closed');
      return;
    }
    const weekLabel = formatWeekLabel(data);
    enrollHint.textContent = weekLabel
      ? `本期结果将于周二 9:00 公布（${weekLabel} 专场）`
      : '本期结果将于周二 9:00 公布';
    enrollHint.classList.toggle('is-closed', !enrollHint.textContent);
  }

  function setEnrollButtonAvailable(available, data) {
    if (!btnEnroll) return;
    if (data?.blocked || data?.status === 'blocked') {
      btnEnroll.disabled = true;
      btnEnroll.textContent = '已被禁止匹配';
      if (enrollHint) {
        enrollHint.textContent = data.message || '您已被禁止匹配，请联系煤球管理员';
        enrollHint.classList.remove('is-closed');
      }
      return;
    }
    btnEnroll.disabled = available === false;
    btnEnroll.textContent = available === false ? '报名暂未开放' : '报名本次';
  }

  function blockedMetaText(reason) {
    if (String(reason || '').startsWith('profile_review_')) {
      return '请联系主理人完成资料审核后再报名。';
    }
    if (reason === 'consecutive_reject') {
      return '禁配原因：连续拒绝两次。如需恢复，请联系煤球管理员。';
    }
    if (reason === 'consent_timeout') {
      return '禁配原因：24 小时内未确认意向。如需恢复，请联系煤球管理员。';
    }
    if (reason.startsWith('complaint_') || reason === 'complaint_reviewed') {
      return '因举报审核暂停匹配，如有疑问请联系煤球管理员。';
    }
    return '如需恢复匹配资格，请联系煤球管理员。';
  }

  function renderPartnerRejectBadge(reveal, fb) {
    if (!partnerRejectBadge) return;
    partnerRejectBadge.classList.remove('is-visible', 'is-no-rematch');
    partnerRejectBadge.textContent = '';

    if (reveal?.partnerRejected) {
      partnerRejectBadge.textContent = '本期缘分暂未继续，系统会继续为你寻找更合拍的人。';
      partnerRejectBadge.classList.add('is-visible');
      return;
    }
    if (fb?.consentSubmitted && fb.decision === 'reject') {
      const kind = reveal?.selfRejectKind;
      if (kind === 'no_rematch') {
        partnerRejectBadge.textContent = '您已选择：不再匹配对方';
        partnerRejectBadge.classList.add('is-visible', 'is-no-rematch');
      } else if (kind === 'busy') {
        partnerRejectBadge.textContent = '您已选择：有事无法赴约';
        partnerRejectBadge.classList.add('is-visible');
      }
    }
  }

  function openRejectModal() {
    rejectModal?.classList.remove('hidden');
  }

  function closeRejectModal() {
    rejectModal?.classList.add('hidden');
  }

  function renderAutoToggleButton(data, loading) {
    if (!btnAutoToggle) return;
    const canManage = data?.canManageEnrollment === true;
    const autoOn = !!data?.autoEnroll;
    const visible = canManage;

    btnAutoToggle.classList.toggle('hidden', !visible);
    btnAutoToggle.disabled = !visible || !!loading;
    btnAutoToggle.classList.toggle('is-loading', !!loading);
    btnAutoToggle.classList.toggle('is-on', autoOn && !loading);
    btnAutoToggle.classList.toggle('is-off', !autoOn && !loading);
    btnAutoToggle.setAttribute('aria-pressed', autoOn ? 'true' : 'false');

    const iconEl = btnAutoToggle.querySelector('.tdm-auto-toggle-icon');
    const labelEl = btnAutoToggle.querySelector('.tdm-auto-toggle-label');
    if (loading) {
      if (iconEl) iconEl.textContent = '⏳';
      if (labelEl) labelEl.textContent = '处理中…';
      return;
    }
    if (iconEl) iconEl.textContent = autoOn ? '💫' : '✨';
    if (labelEl) {
      labelEl.innerHTML = autoOn
        ? '自动报名已开启<span class="tdm-auto-dots" aria-hidden="true"><i></i><i></i><i></i></span>'
        : '开启自动报名（下期生效）';
    }
  }

  function updateWaitingActions(data, loading) {
    const canManage = data?.canManageEnrollment === true;
    const enrolled = !!data?.enrolled;

    if (btnWithdrawEnroll) {
      const showCancel = canManage && enrolled && !loading;
      btnWithdrawEnroll.classList.toggle('hidden', !showCancel);
      btnWithdrawEnroll.disabled = !showCancel;
      if (!loading && btnWithdrawEnroll.textContent === '处理中…') {
        btnWithdrawEnroll.textContent = '取消报名本次';
      }
    }
    renderAutoToggleButton(data, loading);
  }

  function requirePhone() {
    const phone = currentPhone || normalizePhone(phoneInput?.value);
    if (!/^1\d{10}$/.test(phone)) {
      showError('请先输入正确的 11 位手机号');
      return null;
    }
    currentPhone = phone;
    if (phoneInput && !phoneInput.value) phoneInput.value = phone;
    return phone;
  }

  function stopPolling() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  function startPolling(phone) {
    stopPolling();
    pollTimer = setInterval(() => {
      loadExistingResult(phone, { silent: true });
    }, 20000);
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function initScoreRows() {
    document.querySelectorAll('.tdm-score-row[data-dim]').forEach((row) => {
      const dim = row.dataset.dim;
      row.innerHTML = [1, 2, 3, 4, 5].map((n) => (
        `<button type="button" class="tdm-score-pill" data-dim="${dim}" data-val="${n}">${n}分</button>`
      )).join('');
      row.querySelectorAll('.tdm-score-pill').forEach((btn) => {
        btn.addEventListener('click', () => {
          dimScores[dim] = parseInt(btn.dataset.val, 10);
          row.querySelectorAll('.tdm-score-pill').forEach((b) => {
            b.classList.toggle('is-on', b === btn);
          });
        });
      });
    });
  }

  function initEmojiRow(emojis) {
    if (!emojiRow) return;
    const list = emojis || ['😞', '😕', '😐', '🙂', '😊'];
    emojiRow.innerHTML = list.map((e, i) => (
      `<button type="button" class="tdm-emoji-btn" data-score="${i + 1}" aria-label="${i + 1}分">${e}</button>`
    )).join('');
    emojiRow.querySelectorAll('.tdm-emoji-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedOverall = parseInt(btn.dataset.score, 10);
        emojiRow.querySelectorAll('.tdm-emoji-btn').forEach((b) => {
          b.classList.toggle('is-on', b === btn);
        });
      });
    });
  }

  function showFeedbackStep(step) {
    feedbackConsent?.classList.toggle('hidden', step !== 'consent');
    feedbackArrival?.classList.toggle('hidden', step !== 'arrival');
    feedbackDateForm?.classList.toggle('hidden', step !== 'date');
    feedbackDone?.classList.toggle('hidden', step !== 'done');
  }

  function openReportModal(from) {
    reportContext = from;
    if (reportModalText) reportModalText.value = '';
    reportModal?.classList.remove('hidden');
    reportModalText?.focus();
  }

  function closeReportModal() {
    reportContext = null;
    reportModal?.classList.add('hidden');
  }

  function renderPartnerMood(reveal, match) {
    if (!revealPartnerMood) return;
    const moodLine = reveal?.template?.moodLine
      || (reveal?.partnerWeeklyMood ? `💬 对方本周心情：「${reveal.partnerWeeklyMood}」` : '')
      || (match?.partnerWeeklyMood ? `💬 对方本周心情：「${match.partnerWeeklyMood}」` : '');
    if (moodLine) {
      revealPartnerMood.textContent = moodLine;
      revealPartnerMood.classList.remove('hidden');
    } else {
      revealPartnerMood.textContent = '';
      revealPartnerMood.classList.add('hidden');
    }
  }

  function renderAiConsumerLayer(data) {
    if (!revealAiConsumer) return;
    const layer = data?.ai_consumer_layer;
    const explain = layer?.explain_layer;
    const hasContent = layer && (layer.ready || layer.next_week_explanation || layer.match_reason_summary
      || explain?.why_score_is_this);
    if (!hasContent) {
      revealAiConsumer.classList.add('hidden');
      revealAiConsumer.innerHTML = '';
      return;
    }

    const parts = [];
    if (explain?.why_score_is_this) {
      parts.push(`<p><strong>分数说明</strong>：${escapeHtml(explain.why_score_is_this)}</p>`);
    }
    if (explain?.dominant_factors?.length) {
      parts.push(`<p><strong>主要支撑</strong>：${escapeHtml(explain.dominant_factors.join('、'))}</p>`);
    }
    if (explain?.weak_factors?.length) {
      parts.push(`<p><strong>相对偏弱</strong>：${escapeHtml(explain.weak_factors.join('、'))}</p>`);
    }
    if (layer.match_reason_summary) {
      parts.push(`<p><strong>匹配说明</strong>：${escapeHtml(layer.match_reason_summary)}</p>`);
    }
    if (layer.learning_summary) {
      parts.push(`<p><strong>学习参考</strong>：${escapeHtml(layer.learning_summary)}</p>`);
    }
    if (layer.next_week_explanation) {
      parts.push(`<p><strong>上期学习</strong>：${escapeHtml(layer.next_week_explanation)}</p>`);
    }
    const rel = layer.relationship_prediction || {};
    if (rel.success_probability > 0) {
      parts.push(`<p><strong>相处参考</strong>：系统评估正向概率约 ${rel.success_probability}%（仅供参考）</p>`);
    }
    if (layer.conversation_advice) {
      parts.push(`<p><strong>沟通建议</strong>：${escapeHtml(layer.conversation_advice)}</p>`);
    }

    const tags = [
      ...(layer.key_match_points || []),
      ...(layer.risk_flags || []),
      ...(layer.mismatch_warnings || []),
      ...(layer.behavior_insights || []),
    ].filter(Boolean);
    if (tags.length) {
      parts.push(
        `<div class="tdm-ai-tags">${tags.map((t) => `<span class="tdm-ai-tag">${escapeHtml(t)}</span>`).join('')}</div>`
      );
    }

    if (!parts.length) {
      revealAiConsumer.classList.add('hidden');
      revealAiConsumer.innerHTML = '';
      return;
    }

    revealAiConsumer.innerHTML = parts.join('');
    revealAiConsumer.classList.remove('hidden');
  }

  function escapeHtml(text) {
    return String(text || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function renderMatchReveal(data) {
    const reveal = data.reveal;
    const match = data.match || {};
    const tpl = reveal?.template;
    if (!tpl) {
      const name = match.name || '匹配对象';
      const score = match.score ?? '—';
      if (matchRevealBlock) matchRevealBlock.classList.toggle('is-top1', false);
      if (revealGreeting) revealGreeting.textContent = '你好！本周五专场结果已出：';
      if (revealObject) revealObject.textContent = `✅ 你的本周匹配对象：【${name}】`;
      if (revealScore) revealScore.textContent = `📊 综合适配分数：${score} 分（满分 100）`;
      renderPartnerMood(reveal, match);
      if (revealWechat) {
        revealWechat.classList.add('hidden');
        revealWechat.textContent = '';
      }
      if (revealHighlights) {
        revealHighlights.textContent = '合拍点：你们的关系节奏比较接近，先聊起来不会太费力。';
      }
      if (revealFooter) {
        revealFooter.textContent = '如果有一点想认识，就点同意；不确定也没关系，听听自己的感觉。';
        revealFooter.classList.remove('tdm-reveal-wait');
      }
      renderAiConsumerLayer(data);
      return;
    }

    const kindText = [
      reveal?.matchKindLabel,
      match?.matchKindLabel,
      tpl.objectLine,
      ...(Array.isArray(match?.reasons) ? match.reasons : []),
    ].filter(Boolean).join(' ');
    if (matchRevealBlock) {
      matchRevealBlock.classList.toggle('is-top1', /TOP1|双向/.test(kindText));
    }
    if (revealGreeting) revealGreeting.textContent = tpl.greeting || '';
    if (revealObject) revealObject.textContent = tpl.objectLine || '';
    if (revealScore) revealScore.textContent = tpl.scoreLine || '';
    renderPartnerMood(reveal, match);
    if (revealHighlights) revealHighlights.textContent = tpl.highlightsLine || '';

    if (revealWechat) {
      revealWechat.textContent = '';
      revealWechat.classList.add('hidden');
    }

    if (revealFooter) {
      revealFooter.textContent = tpl.footerLine || '';
      revealFooter.classList.toggle(
        'tdm-reveal-wait',
        !!(reveal.waitingPartner || reveal.needsDateFeedback),
      );
    }
    if (revealAdmin) {
      const adminText = tpl.adminLine || '';
      revealAdmin.textContent = adminText;
      revealAdmin.classList.toggle('hidden', !adminText);
    }
    renderAiConsumerLayer(data);
  }

  function renderFeedbackPanel(data) {
    currentMatchData = data;
    const opts = data.feedbackOptions || {};
    const reveal = data.reveal || {};
    const fb = data.feedback || {};

    renderPartnerRejectBadge(reveal, fb);

    if (fb.dateFeedbackSubmitted) {
      showFeedbackStep('done');
      const title = $('feedbackDoneTitle');
      const msg = $('feedbackDoneMsg');
      if (title) {
        title.textContent = fb.complaintStatusLabel || '反馈已提交';
      }
      if (msg) {
        const parts = [];
        if (fb.decision === 'reject' || fb.consentTimeout) {
          parts.push(fb.consentTimeout ? '超时未处理，系统已自动拒绝' : '您已拒绝继续了解');
        } else if (fb.decision === 'accept') {
          parts.push('派对反馈已记录');
        }
        if (fb.continueInterest) parts.push('已为您停止后续自动匹配');
        if (fb.reportReason) parts.push('举报已提交，状态为被举报审核中');
        msg.textContent = parts.join(' · ') || '感谢您的反馈';
      }
      return;
    }

    if (fb.consentSubmitted && fb.decision === 'reject') {
      showFeedbackStep('done');
      const title = $('feedbackDoneTitle');
      const msg = $('feedbackDoneMsg');
      const kind = reveal.selfRejectKind;
      if (title) {
        title.textContent = fb.consentTimeout
          ? '已超时自动拒绝'
          : kind === 'no_rematch'
            ? '已选择：不再匹配对方'
            : kind === 'busy'
              ? '已选择：有事无法赴约'
              : '已拒绝继续了解';
      }
      if (msg) {
        msg.textContent = fb.consentTimeout
          ? '24 小时内未处理，系统已自动拒绝并暂停您的匹配资格'
          : kind === 'no_rematch'
            ? '后台已记录，以后不再与该对象配对'
            : kind === 'busy'
              ? '已记录本期无法赴约，您仍可参与后续匹配'
              : '您已选择拒绝继续了解';
      }
      return;
    }

    if (reveal.partnerRejected && !fb.consentSubmitted) {
      showFeedbackStep('done');
      const title = $('feedbackDoneTitle');
      const msg = $('feedbackDoneMsg');
      if (title) title.textContent = '本期缘分暂未继续';
      if (msg) msg.textContent = '没有关系，合适的人值得慢慢遇见。系统会继续为你寻找更合拍的人。';
      return;
    }

    if ((reveal.mutualAccept || reveal.needsDateFeedback) && fb.decision === 'accept' && !fb.dateFeedbackSubmitted) {
      if (!fb.arrivalStatus) {
        showFeedbackStep('arrival');
        return;
      }
      if (fb.arrivalStatus === 'confirmed' && reveal.waitingPartnerArrival) {
        showFeedbackStep('done');
        const title = $('feedbackDoneTitle');
        const msg = $('feedbackDoneMsg');
        if (title) title.textContent = '等待对方确认到场';
        if (msg) msg.textContent = '您已确认到场，等对方也确认后将开始见面计时。';
        return;
      }
      if (fb.arrivalStatus === 'no_show') {
        showFeedbackStep('done');
        const title = $('feedbackDoneTitle');
        const msg = $('feedbackDoneMsg');
        if (title) title.textContent = '已记录未到场';
        if (msg) msg.textContent = '本期见面流程已结束，感谢反馈。';
        return;
      }
    }

    if ((reveal.mutualAccept || reveal.needsDateFeedback) && data.canSubmitDateFeedback) {
      initEmojiRow(opts.emojis);
      initScoreRows();
      selectedOverall = 0;
      dimScores.scoreAppearance = 0;
      dimScores.scoreCommunication = 0;
      dimScores.scoreValues = 0;
      showFeedbackStep('date');
      return;
    }

    if ((reveal.mutualAccept || reveal.needsDateFeedback) && fb.arrivalStatus === 'confirmed') {
      showFeedbackStep('done');
      const title = $('feedbackDoneTitle');
      const msg = $('feedbackDoneMsg');
      if (title) title.textContent = '双方已确认到场';
      if (msg) {
        msg.textContent = reveal.mutualArrival
          ? '见面计时进行中，派对反馈将在见面时长结束后或周五 20:00 后开放。'
          : '请联系煤球管理员安排见面，到场确认完成后可填写派对反馈。';
      }
      return;
    }

    if (reveal.mutualAccept || reveal.needsDateFeedback) {
      showFeedbackStep('done');
      const title = $('feedbackDoneTitle');
      const msg = $('feedbackDoneMsg');
      if (title) title.textContent = '双方已同意';
      if (msg) msg.textContent = '请联系煤球管理员开启遇见之旅～ 派对反馈将在周五 20:00 后开放。';
      return;
    }

    if (fb.consentSubmitted && reveal.waitingPartner) {
      showFeedbackStep('done');
      const title = $('feedbackDoneTitle');
      const msg = $('feedbackDoneMsg');
      if (title) title.textContent = '等待对方同意';
      if (msg) msg.textContent = '您已同意，等待对方确认（24 小时内未处理将自动拒绝）';
      return;
    }

    if (!fb.consentSubmitted) {
      showFeedbackStep('consent');
      return;
    }

    showFeedbackStep('done');
  }

  function showMatched(data) {
    formWrap.classList.add('hidden');
    resultWrap.classList.remove('hidden');
    matchedCard.style.display = 'block';
    waitingCard.style.display = 'none';
    blockedCard.style.display = 'none';

    const label = data.weekLabel || (data.weekKey ? `本期配对 · ${formatWeekLabel(data)}` : '本期配对结果');
    if (matchWeekLabel) matchWeekLabel.textContent = label;

    if (pendingBanner) {
      if (data.pendingDateFeedback && data.pendingForWeekKey) {
        pendingBanner.classList.remove('hidden');
        pendingBanner.textContent = data.message
          || `请先完成 ${data.pendingForWeekKey} 周的派对反馈，再查看新的匹配结果`;
      } else {
        pendingBanner.classList.add('hidden');
        pendingBanner.textContent = '';
      }
    }

    renderMatchReveal(data);
    renderFeedbackPanel(data);
    clearErrors();

    const shouldPoll = (
      data.reveal?.waitingPartner
      || data.reveal?.needsDateFeedback
      || data.reveal?.waitingPartnerArrival
    ) && currentPhone;
    if (shouldPoll) startPolling(currentPhone);
    else stopPolling();
  }

  function showWaiting(data) {
    formWrap.classList.add('hidden');
    resultWrap.classList.remove('hidden');
    matchedCard.style.display = 'none';
    waitingCard.style.display = 'block';
    blockedCard.style.display = 'none';
    let title = data.message || '已报名，等待本期配对结果';
    let sub = '';
    if (data.phase === 'compute' && !/公布|计算/.test(title)) {
      title = '正在计算配对';
      sub = '报名已截止，周二 9:00 公布结果';
    } else if (data.phase === 'idle' && /超时|结束/.test(title)) {
      title = '本轮已结束';
      sub = '结果查看与处理已超时';
    } else if (/已报名/.test(title)) {
      sub = data.autoEnroll
        ? '已开启自动报名 · 后续每期将自动续报'
        : '请留意周二 9:00 公布结果';
    }
    if (waitingText) waitingText.textContent = title;
    if (waitingSub) waitingSub.textContent = sub;
    if (waitingIcon) {
      waitingIcon.textContent = data.phase === 'compute' ? '⏳' : (data.autoEnroll ? '✨' : '💛');
    }
    if (waitingMeta) {
      waitingMeta.textContent = '';
      waitingMeta.style.display = 'none';
    }
    updateWaitingActions(data, false);
    clearErrors();
    if (currentPhone) startPolling(currentPhone);
  }

  function showBlocked(data) {
    formWrap.classList.add('hidden');
    resultWrap.classList.remove('hidden');
    matchedCard.style.display = 'none';
    waitingCard.style.display = 'none';
    blockedCard.style.display = 'block';
    if (blockedText) {
      blockedText.textContent = data.message || data.error || '您已被禁止匹配，请联系煤球管理员';
    }
    if (blockedMeta) {
      blockedMeta.textContent = blockedMetaText(data.blockedReason || '');
    }
    stopPolling();
    clearErrors();
  }

  function showFormWithPreference(data) {
    stopPolling();
    resultWrap.classList.add('hidden');
    formWrap.classList.remove('hidden');
    matchedCard.style.display = 'none';
    waitingCard.style.display = 'none';
    blockedCard.style.display = 'none';
    updateEnrollHint(data);
    setEnrollButtonAvailable(data?.canEnroll !== false, data);
    clearErrors();
    stopPolling();
  }

  function applyStatus(data) {
    if (!data?.ok) return;
    currentMatchData = data;
    if (data.status === 'blocked' || data.blocked) {
      showBlocked(data);
    } else if (data.status === 'matched') {
      showMatched(data);
    } else if (data.status === 'waiting') {
      showWaiting(data);
    } else if (data.status === 'not_enrolled') {
      showFormWithPreference(data);
    }
  }

  async function submitConsent(decision, extra = {}) {
    const base = apiBase();
    if (!base || !currentPhone) return;
    clearErrors();
    const res = await fetch(`${base}/api/tuesday-match/consent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone: currentPhone,
        weekKey: currentMatchData?.weekKey,
        decision,
        rejectType: extra.rejectType || '',
        reportReason: extra.reportReason || '',
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || '提交失败');
    applyStatus(data);
  }

  async function submitArrival(arrival) {
    const base = apiBase();
    if (!base || !currentPhone) return;
    clearErrors();
    const res = await fetch(`${base}/api/tuesday-match/arrival`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone: currentPhone,
        weekKey: currentMatchData?.weekKey,
        arrival,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || '提交失败');
    applyStatus(data);
  }

  async function submitDateFeedback(payload) {
    const base = apiBase();
    if (!base || !currentPhone) return;
    clearErrors();
    const res = await fetch(`${base}/api/tuesday-match/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: currentPhone, weekKey: currentMatchData?.weekKey, ...payload }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || '提交失败');
    applyStatus(data);
    if (data.postFeedbackMicroQuestions?.needMicroQuestions) {
      openMicroQuestionModal(data.postFeedbackMicroQuestions, 'feedback');
    }
  }

  async function toggleAutoEnroll() {
    const phone = requirePhone();
    if (!phone) return;
    const enabled = !currentMatchData.autoEnroll;
    clearErrors();

    const base = apiBase();
    if (!base) {
      showOffline();
      return;
    }

    updateWaitingActions(currentMatchData, true);

    try {
      const res = await fetch(`${base}/api/tuesday-match/preferences`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone, autoEnroll: enabled }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.blocked) {
          applyStatus({ ...data, ok: true, status: 'blocked' });
          return;
        }
        throw new Error(data.error || '操作失败');
      }
      if (data.blocked) {
        applyStatus(data);
        return;
      }
      if (window.MemberAPI?.saveLocalMemberPhone) {
        window.MemberAPI.saveLocalMemberPhone(phone);
      }
      if (data.needAssessment) {
        showResultError(data.message || '请先完成三观测评问卷');
        updateWaitingActions(currentMatchData, false);
        return;
      }

      applyStatus(data);
      updateWaitingActions(currentMatchData, false);
      clearErrors();
    } catch (e) {
      showResultError(e.message || '操作失败');
      updateWaitingActions(currentMatchData, false);
    }
  }

  async function withdrawEnrollment() {
    const phone = requirePhone();
    if (!phone) return;
    if (!window.confirm('确定取消本次报名吗？取消后可在报名时段内重新报名。')) return;
    clearErrors();

    const base = apiBase();
    if (!base) {
      showOffline();
      return;
    }

    if (btnWithdrawEnroll) {
      btnWithdrawEnroll.textContent = '处理中…';
    }

    try {
      const res = await fetch(`${base}/api/tuesday-match/cancel-enrollment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '退出失败');
      if (window.MemberAPI?.saveLocalMemberPhone) {
        window.MemberAPI.saveLocalMemberPhone(phone);
      }
      applyStatus(data);
    } catch (e) {
      showError(e.message || '退出失败');
    } finally {
      if (btnWithdrawEnroll) btnWithdrawEnroll.textContent = '取消报名本次';
      updateWaitingActions(currentMatchData, false);
    }
  }

  async function loadExistingResult(phone, opts = {}) {
    const base = apiBase();
    if (!base || !/^1\d{10}$/.test(phone)) return;

    try {
      const res = await fetch(`${base}/api/tuesday-match/result?phone=${encodeURIComponent(phone)}`);
      const data = await res.json();
      if (!res.ok || !data.ok) return;

      currentPhone = phone;
      applyStatus(data);
    } catch (_) {
      if (!opts.silent) {
        /* ignore preload errors */
      }
    }
  }

  function closeMicroQuestionModal() {
    microQuestionModal?.classList.add('hidden');
    pendingMicroQuestions = null;
    microModalContext = 'enroll';
    if (microQuestionList) microQuestionList.innerHTML = '';
  }

  function openMicroQuestionModal(payload, context = 'enroll') {
    if (!microQuestionModal || !microQuestionList) return;
    const questions = payload?.microQuestionSet?.questions || [];
    if (!questions.length) return;
    pendingMicroQuestions = questions;
    microModalContext = context;
    const title = document.getElementById('microQuestionModalTitle');
    if (title) {
      title.textContent = context === 'feedback'
        ? '反馈后小问卷（1~3题）'
        : '匹配前小问卷（1~3题）';
    }
    if (microQuestionHint && payload?.message) {
      microQuestionHint.textContent = payload.message;
    }
    microQuestionList.innerHTML = questions.map((q) => `
      <div class="tdm-micro-q" data-question-id="${q.questionId}" style="margin:12px 0">
        <div style="font-weight:600;margin-bottom:8px">${q.text}</div>
        <div class="tdm-reject-options">
          ${(q.options || []).map((o) => `
            <button type="button" class="tdm-reject-option tdm-micro-opt" data-option-id="${o.id}">
              <strong>${o.id}. ${o.label}</strong>
            </button>
          `).join('')}
        </div>
      </div>
    `).join('');
    microQuestionList.querySelectorAll('.tdm-micro-q').forEach((block) => {
      block.querySelectorAll('.tdm-micro-opt').forEach((btn) => {
        btn.addEventListener('click', () => {
          block.querySelectorAll('.tdm-micro-opt').forEach((b) => b.classList.remove('is-selected'));
          btn.classList.add('is-selected');
          block.dataset.selectedOption = btn.dataset.optionId || '';
        });
      });
    });
    microQuestionModal.classList.remove('hidden');
  }

  function collectMicroAnswers() {
    if (!microQuestionList) return [];
    const answers = [];
    microQuestionList.querySelectorAll('.tdm-micro-q').forEach((block) => {
      const questionId = block.dataset.questionId;
      const optionId = block.dataset.selectedOption;
      if (questionId && optionId) answers.push({ questionId, optionId });
    });
    return answers;
  }

  async function submitMicroAnswersOnly(answers) {
    const base = apiBase();
    const res = await fetch(`${base}/api/tuesday-match/micro-questions/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: currentPhone, answers }),
    });
    return res.json();
  }

  async function enrollWithMicroAnswers(microAnswers) {
    const phone = currentPhone || normalizePhone(phoneInput?.value);
    const base = apiBase();
    const res = await fetch(`${base}/api/tuesday-match/enroll`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone,
        weeklyMood: moodInput?.value?.trim() || '',
        microAnswers,
      }),
    });
    return res.json();
  }

  async function enroll() {
    clearErrors();
    const phone = normalizePhone(phoneInput.value);
    if (!/^1\d{10}$/.test(phone)) {
      showFormError('请输入正确的 11 位手机号');
      return;
    }
    setEnrollButtonAvailable(true, currentMatchData);

    const base = apiBase();
    if (!base) {
      showOffline();
      showFormError('请先启动服务后访问');
      return;
    }

    currentPhone = phone;
    let keepEnrollClosed = false;
    btnEnroll.disabled = true;
    btnEnroll.textContent = '提交中…';

    try {
      const res = await fetch(`${base}/api/tuesday-match/enroll`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone,
          weeklyMood: moodInput?.value?.trim() || '',
        }),
      });
      const data = await res.json();
      if (data.needMicroQuestions) {
        openMicroQuestionModal(data);
        return;
      }
      if (!res.ok || data.error) {
        if (data.phase && /不在报名时段|报名开放/.test(data.error || '')) {
          keepEnrollClosed = true;
        }
        if (data.blocked) {
          const reviewBlocked = String(data.blockedReason || '').startsWith('profile_review_');
          showFormError(data.error || data.message || '您已被禁止匹配，请联系煤球管理员');
          if (reviewBlocked) {
            // 资料审核未通过：留在报名表单，不要切到「已被禁止匹配」页
            setEnrollButtonAvailable(true, currentMatchData);
            return;
          }
          setEnrollButtonAvailable(false, { ...data, status: 'blocked' });
          applyStatus({
            ...data,
            ok: true,
            status: 'blocked',
            message: data.message || data.error || '您已被禁止匹配，请联系煤球管理员',
          });
          return;
        }
        if (data.pendingDateFeedback) {
          showFormError(data.error || '请先提交上次派对反馈');
          currentPhone = phone;
          loadExistingResult(phone);
        } else if (data.moodViolation) {
          showFormError(data.error || '本周心情内容不符合规范，请修改后重试');
        } else if (data.needAssessment) {
          showFormError('请先完成三观测评问卷');
        } else {
          showFormError(data.error || '报名失败');
        }
        return;
      }
      closeMicroQuestionModal();
      if (window.MemberAPI?.saveLocalMemberPhone) {
        window.MemberAPI.saveLocalMemberPhone(phone);
      }
      applyStatus(data);
    } catch (e) {
      showOffline();
      showFormError(e.message || '网络错误');
    } finally {
      if (keepEnrollClosed || currentMatchData?.canEnroll === false) {
        setEnrollButtonAvailable(false, currentMatchData);
      } else {
        setEnrollButtonAvailable(true, currentMatchData);
      }
    }
  }

  function resetForm() {
    stopPolling();
    resultWrap.classList.add('hidden');
    formWrap.classList.remove('hidden');
    matchedCard.style.display = 'none';
    waitingCard.style.display = 'none';
    blockedCard.style.display = 'none';
    phoneInput.value = '';
    currentPhone = '';
    currentMatchData = null;
    setEnrollButtonAvailable(true, null);
    if (enrollHint) {
      enrollHint.textContent = '';
      enrollHint.classList.add('is-closed');
    }
    closeReportModal();
    closeMicroQuestionModal();
    clearErrors();
    phoneInput.focus();
  }

  $('btnConsentAccept')?.addEventListener('click', async () => {
    try {
      await submitConsent('accept');
    } catch (e) {
      showResultError(e.message);
    }
  });

  $('btnArrivalConfirm')?.addEventListener('click', async () => {
    try {
      await submitArrival('confirmed');
    } catch (e) {
      showResultError(e.message);
    }
  });

  $('btnArrivalNoShow')?.addEventListener('click', async () => {
    if (!window.confirm('确认记录为未到场？')) return;
    try {
      await submitArrival('no_show');
    } catch (e) {
      showResultError(e.message);
    }
  });

  $('btnConsentReject')?.addEventListener('click', () => {
    openRejectModal();
  });

  rejectModal?.addEventListener('click', (e) => {
    if (e.target === rejectModal) closeRejectModal();
  });

  $('btnRejectCancel')?.addEventListener('click', closeRejectModal);

  rejectModal?.querySelectorAll('[data-reject-type]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const rejectType = btn.dataset.rejectType;
      closeRejectModal();
      try {
        await submitConsent('reject', { rejectType });
      } catch (e) {
        showResultError(e.message);
      }
    });
  });

  $('btnSubmitDateFeedback')?.addEventListener('click', async () => {
    if (!selectedOverall) {
      showResultError('请选择整体感受表情评分');
      return;
    }
    const continueVal = document.querySelector('input[name="continueInterest"]:checked')?.value;
    try {
      await submitDateFeedback({
        overallScore: selectedOverall,
        continueInterest: continueVal === 'yes',
        scoreAppearance: dimScores.scoreAppearance || null,
        scoreCommunication: dimScores.scoreCommunication || null,
        scoreValues: dimScores.scoreValues || null,
        interestedPoints: $('interestedPoints')?.value?.trim() || '',
        concernPoints: $('concernPoints')?.value?.trim() || '',
      });
    } catch (e) {
      showResultError(e.message);
    }
  });

  document.querySelectorAll('[data-report-from]').forEach((btn) => {
    btn.addEventListener('click', () => openReportModal(btn.dataset.reportFrom));
  });

  $('btnReportCancel')?.addEventListener('click', closeReportModal);
  reportModal?.addEventListener('click', (e) => {
    if (e.target === reportModal) closeReportModal();
  });

  $('btnReportSubmit')?.addEventListener('click', async () => {
    const text = reportModalText?.value?.trim() || '';
    if (!text) {
      alert('请填写举报理由');
      return;
    }
    try {
      if (!selectedOverall) {
        alert('请先选择整体感受评分');
        return;
      }
      const continueVal = document.querySelector('input[name="continueInterest"]:checked')?.value;
      await submitDateFeedback({
        overallScore: selectedOverall,
        continueInterest: continueVal === 'yes',
        scoreAppearance: dimScores.scoreAppearance || null,
        scoreCommunication: dimScores.scoreCommunication || null,
        scoreValues: dimScores.scoreValues || null,
        interestedPoints: $('interestedPoints')?.value?.trim() || '',
        concernPoints: $('concernPoints')?.value?.trim() || '',
        reportReason: text,
      });
      closeReportModal();
    } catch (e) {
      alert(e.message || '提交失败');
    }
  });

  const savedPhone = (() => {
    try { return window.MemberAPI?.getLocalMemberPhone?.(); } catch { return null; }
  })();
  if (savedPhone && phoneInput && !phoneInput.value) phoneInput.value = savedPhone;

  btnEnroll?.addEventListener('click', enroll);
  $('btnMicroCancel')?.addEventListener('click', closeMicroQuestionModal);
  $('btnMicroSubmit')?.addEventListener('click', async () => {
    const answers = collectMicroAnswers();
    const expected = pendingMicroQuestions?.length || 0;
    if (!answers.length || answers.length < Math.min(expected, 1)) {
      const errTarget = microModalContext === 'feedback' ? showResultError : showFormError;
      errTarget('请至少完成 1 道偏好题');
      return;
    }
    if (microModalContext === 'feedback') {
      try {
        const data = await submitMicroAnswersOnly(answers);
        if (data.error) {
          showResultError(data.error || '提交失败');
          return;
        }
        closeMicroQuestionModal();
        const title = $('feedbackDoneTitle');
        const msg = $('feedbackDoneMsg');
        if (title) title.textContent = '感谢反馈';
        if (msg) {
          msg.textContent = '偏好已记录，下周匹配会更懂您。';
        }
        showFeedbackStep('done');
      } catch (e) {
        showResultError(e.message || '网络错误');
      }
      return;
    }
    btnEnroll.disabled = true;
    btnEnroll.textContent = '提交中…';
    try {
      const data = await enrollWithMicroAnswers(answers);
      if (data.needMicroQuestions) {
        openMicroQuestionModal(data);
        showFormError('仍有偏好题待补充，请继续作答');
        return;
      }
      if (data.error) {
        showFormError(data.error || '报名失败');
        return;
      }
      closeMicroQuestionModal();
      applyStatus(data);
    } catch (e) {
      showFormError(e.message || '网络错误');
    } finally {
      btnEnroll.disabled = false;
      btnEnroll.textContent = '报名本期周五专场';
    }
  });
  btnRetry?.addEventListener('click', resetForm);
  btnWithdrawEnroll?.addEventListener('click', withdrawEnrollment);
  btnAutoToggle?.addEventListener('click', toggleAutoEnroll);
  phoneInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') enroll();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && currentPhone) {
      loadExistingResult(currentPhone, { silent: true });
    }
  });

  if (savedPhone) {
    loadExistingResult(savedPhone);
  } else if (!apiBase()) {
    showOffline();
  }
})();
