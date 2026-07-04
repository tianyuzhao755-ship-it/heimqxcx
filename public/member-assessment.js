(function () {
  const SLOGANS = [
    '测一测，你是哪颗煤球 ✨',
    '相处节奏、生活读解、相处心愿，一次看清',
    '66 题 · 凭直觉作答 · 为同频而生',
    '同频不是一样，是知道哪里要聊开',
  ];

  let questions = [];
  let likertLabels = [];
  let dimensionLabels = {};
  let memberId = '';
  let linkEventId = null;
  let linkEventNumber = null;
  let currentQ = 0;
  let answers = {};
  let advanceTimer = null;
  let isSubmitting = false;

  const AUTO_ADVANCE_MS = 240;

  const $ = (id) => document.getElementById(id);

  function clearAdvanceTimer() {
    if (advanceTimer) {
      clearTimeout(advanceTimer);
      advanceTimer = null;
    }
  }

  async function goToNextOrSubmit() {
    const q = questions[currentQ];
    if (!q || answers[q.id] == null) return;
    if (currentQ < questions.length - 1) {
      currentQ++;
      renderQuestion();
      return;
    }
    await submitQuiz();
  }

  function scheduleAdvanceAfterAnswer() {
    clearAdvanceTimer();
    advanceTimer = setTimeout(() => {
      advanceTimer = null;
      goToNextOrSubmit();
    }, AUTO_ADVANCE_MS);
  }

  function normalizePhone(raw) {
    return String(raw || '').replace(/\s/g, '').replace(/\D/g, '');
  }

  async function resolveMemberId() {
    const phone = normalizePhone($('phoneInput')?.value);
    if (/^1\d{10}$/.test(phone)) {
      const result = await MemberAPI.lookupByPhone(phone);
      return result.memberId;
    }
    const legacyId = new URLSearchParams(location.search).get('memberId')
      || MemberAPI.getLocalMemberId()
      || '';
    if (legacyId) return legacyId.trim();
    throw new Error('请填写登记时的 11 位手机号');
  }

  function esc(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function initSlogan() {
    let i = 0;
    const el = $('sloganRotator');
    setInterval(() => {
      i = (i + 1) % SLOGANS.length;
      el.innerHTML = `<em>${SLOGANS[i]}</em>`;
    }, 3200);
  }

  function showSection(name) {
    ['introWrap', 'quizWrap', 'resultWrap'].forEach(id => {
      $(id).classList.toggle('hidden', id !== name + 'Wrap');
    });
  }

  async function loadQuestions() {
    const data = await MemberAPI.getAssessmentQuestions();
    questions = data.questions || [];
    likertLabels = data.likertLabels || ['1', '2', '3', '4', '5'];
    dimensionLabels = data.dimensions || {};
    if (data.intro) {
      const quote = document.querySelector('.mq-quote strong');
      if (quote) quote.textContent = data.intro.split('·')[0]?.trim() || quote.textContent;
    }
  }

  const ASSESS_HINT = '没有对错，凭第一直觉选最符合你的那一项';

  function renderQuestion() {
    clearAdvanceTimer();
    const q = questions[currentQ];
    if (!q) return;

    const pct = ((currentQ + 1) / questions.length) * 100;
    $('progressFill').style.width = pct + '%';
    $('progressText').textContent = `${currentQ + 1} / ${questions.length}`;

    const choiceHint = q.type === 'choice'
      ? ((q.options || []).length === 2
        ? '<p class="mq-assess-values-hint">二选一：两种情境里，哪一项更贴近你的<strong>相处底线</strong>？</p>'
        : '<p class="mq-assess-values-hint">请选择最符合你期待的一项</p>')
      : `<p class="mq-assess-values-hint">${esc(ASSESS_HINT)}</p>`;

    let body = `
      ${choiceHint}
      <h2 class="mq-assess-q">${esc(q.text)}</h2>`;

    if (q.type === 'likert') {
      body += `<div class="mq-likert">`;
      for (let i = 1; i <= 5; i++) {
        const on = answers[q.id] === i ? ' on' : '';
        body += `<button type="button" class="mq-likert-btn${on}" data-q="${esc(q.id)}" data-v="${i}">
          <span class="mq-likert-num">${i}</span>
          <span class="mq-likert-lbl">${esc(likertLabels[i - 1] || '')}</span>
        </button>`;
      }
      body += `</div>`;
    } else {
      body += `<div class="mq-choice-list">`;
      (q.options || []).forEach(opt => {
        const on = answers[q.id] === opt.index ? ' on' : '';
        body += `<button type="button" class="mq-choice-btn${on}" data-q="${esc(q.id)}" data-v="${opt.index}">
          ${esc(opt.label)}
        </button>`;
      });
      body += `</div>`;
    }

    $('questionCard').innerHTML = body;
    $('btnQPrev').style.visibility = currentQ > 0 ? 'visible' : 'hidden';
    $('btnQNext').textContent = currentQ === questions.length - 1 ? '提交 · 看煤球画像 ✨' : '下一题';

    function onAnswerPick(btn) {
      if (btn.disabled) return;
      const val = parseInt(btn.dataset.v, 10);
      if (Number.isNaN(val)) return;
      answers[btn.dataset.q] = val;
      $('questionCard').querySelectorAll(`[data-q="${q.id}"]`).forEach((b) => {
        b.classList.remove('on');
        b.disabled = false;
      });
      btn.classList.add('on');
      btn.disabled = true;
      $('quizError').textContent = '';
      scheduleAdvanceAfterAnswer();
    }

    $('questionCard').querySelectorAll('.mq-likert-btn, .mq-choice-btn').forEach((btn) => {
      btn.addEventListener('click', () => onAnswerPick(btn));
    });

    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function renderResult(assessment) {
    $('resultAnalysis').innerHTML = AssessmentView.renderCustomerAssessmentHtml(assessment, { esc });
    showSection('result');
    loadMatchPreviewAfterAssessment();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function loadMatchPreviewAfterAssessment() {
    const wrap = $('matchPreviewAssessment');
    if (!wrap || !memberId || !window.MatchPreview) return;
    wrap.style.display = 'block';
    const listEl = $('matchPreviewAssessmentList');
    const hintEl = $('matchPreviewAssessmentHint');
    const context = {
      eventId: linkEventId,
      eventNumber: linkEventNumber,
    };

    const data = await MatchPreview.loadAndRenderAssessmentMatches(listEl, memberId, context);
    if (hintEl && data?.hint) hintEl.textContent = data.hint;

    if (data?.profileIncomplete) return;

    if (data?.items?.length || data?.hasTopMatch) return;

    if (linkEventId && linkEventNumber) {
      const eventData = await MatchPreview.loadAndRender(
        listEl,
        linkEventId,
        linkEventNumber,
        { limit: 3, stage: 'assessment' }
      );
      if (hintEl && eventData?.hint) hintEl.textContent = eventData.hint;
    }
  }

  async function submitQuiz() {
    if (isSubmitting) return;
    if (!MemberAPI.isOnlineMode()) {
      $('quizError').textContent = MemberAPI.offlineMessage();
      return;
    }
    if (!memberId) {
      $('quizError').textContent = '身份验证失效，请返回重新填写手机号';
      return;
    }
    isSubmitting = true;
    clearAdvanceTimer();
    $('btnQNext').disabled = true;
    $('quizError').textContent = '测算中…';
    try {
      const result = await MemberAPI.submitAssessment(memberId, answers);
      renderResult(result.assessment);
      $('quizError').textContent = '测评结果已保存 ✓';
    } catch (e) {
      $('quizError').textContent = e.message || '提交失败，请检查网络后重试';
    } finally {
      isSubmitting = false;
      $('btnQNext').disabled = false;
    }
  }

  $('btnStart').addEventListener('click', async () => {
    if (!MemberAPI.isOnlineMode()) {
      $('introError').textContent = MemberAPI.offlineMessage();
      return;
    }

    $('introError').textContent = '';
    $('btnStart').disabled = true;
    try {
      memberId = await resolveMemberId();
      await loadQuestions();
      if (!questions.length) throw new Error('题目加载失败');
      const member = await MemberAPI.getMember(memberId);
      MemberAPI.saveLocalMemberId(memberId);
      if (member.profile?.phone) MemberAPI.saveLocalMemberPhone(member.profile.phone);
      if (member.assessment?.completedAt) {
        const redo = confirm('你已完成测算，要重新作答吗？');
        if (!redo) {
          renderResult(member.assessment);
          return;
        }
      }
      currentQ = 0;
      answers = {};
      showSection('quiz');
      renderQuestion();
    } catch (e) {
      $('introError').textContent = e.message;
    } finally {
      $('btnStart').disabled = false;
    }
  });

  $('btnQPrev').addEventListener('click', () => {
    clearAdvanceTimer();
    if (currentQ > 0) {
      currentQ--;
      renderQuestion();
    }
  });

  $('btnQNext').addEventListener('click', async () => {
    clearAdvanceTimer();
    const q = questions[currentQ];
    if (answers[q.id] == null) {
      $('quizError').textContent = '请先选择一个选项';
      return;
    }
    await goToNextOrSubmit();
  });

  $('btnRetake').addEventListener('click', () => {
    currentQ = 0;
    answers = {};
    showSection('quiz');
    renderQuestion();
  });

  initSlogan();

  if (!MemberAPI.isOnlineMode()) {
    const banner = document.getElementById('offlineBanner');
    if (banner) {
      banner.textContent = MemberAPI.offlineMessage();
      banner.style.display = 'block';
    }
  }

  (async () => {
    const params = new URLSearchParams(location.search);
    const rawEvent = params.get('event');
    const rawNum = params.get('number');
    if (rawEvent && /^[\w\-]{2,64}$/.test(rawEvent.trim())) {
      linkEventId = rawEvent.trim();
    }
    const num = parseInt(rawNum, 10);
    if (!isNaN(num) && num >= 1) linkEventNumber = num;

    const phoneInput = $('phoneInput');
    const urlPhone = normalizePhone(params.get('phone'));
    const savedPhone = normalizePhone(MemberAPI.getLocalMemberPhone());
    if (phoneInput) {
      phoneInput.value = /^1\d{10}$/.test(urlPhone) ? urlPhone : (savedPhone || '');
    }

    const legacyId = params.get('memberId') || MemberAPI.getLocalMemberId();
    if (!phoneInput?.value && legacyId) {
      try {
        const member = await MemberAPI.getMember(legacyId);
        if (member.profile?.phone && phoneInput) {
          phoneInput.value = normalizePhone(member.profile.phone);
          MemberAPI.saveLocalMemberPhone(member.profile.phone);
        }
      } catch (_) {}
    }

    const phone = normalizePhone(phoneInput?.value);
    const id = legacyId;
    if ((/^1\d{10}$/.test(phone) || id) && !params.get('retake')) {
      try {
        await loadQuestions();
        memberId = /^1\d{10}$/.test(phone)
          ? (await MemberAPI.lookupByPhone(phone)).memberId
          : id;
        const member = await MemberAPI.getMember(memberId);
        if (member.assessment?.completedAt) {
          renderResult(member.assessment);
        }
      } catch (_) {}
    }
  })();
})();
