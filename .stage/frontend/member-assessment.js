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
  let verifiedPhone = '';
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

  function normalizePhone(raw) {
    return String(raw || '').replace(/\s/g, '').replace(/\D/g, '');
  }

  function getPhoneFromForm() {
    return normalizePhone($('phoneInput')?.value);
  }

  function requireValidPhone() {
    const phone = getPhoneFromForm();
    if (!/^1\d{10}$/.test(phone)) {
      throw new Error('请填写登记时的 11 位手机号');
    }
    return phone;
  }

  async function resolveMemberByPhone(phone) {
    const digits = phone || requireValidPhone();
    const result = await MemberAPI.lookupByPhone(digits);
    if (!result?.memberId) throw new Error('未找到该手机号，请先完成资料登记');
    verifiedPhone = digits;
    memberId = result.memberId;
    MemberAPI.saveLocalMemberPhone(digits);
    MemberAPI.saveLocalMemberId(result.memberId);
    return { memberId: result.memberId, phone: digits };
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

    const isBinaryChoice = q.type === 'choice' && (q.options || []).length === 2;
    const choiceHint = q.type === 'choice'
      ? (isBinaryChoice
        ? '<p class="mq-assess-values-hint mq-assess-binary-hint">二选一 · 下面两种说法，选<strong>更像你</strong>的那一句（没有对错）</p>'
        : '<p class="mq-assess-values-hint">请选择最符合你期待的一项</p>')
      : `<p class="mq-assess-values-hint">${esc(ASSESS_HINT)}</p>`;

    let body = `
      ${choiceHint}
      <h2 class="mq-assess-q${isBinaryChoice ? ' mq-assess-q-binary' : ''}">${esc(q.text)}</h2>`;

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
    } else if (isBinaryChoice) {
      const letters = ['A', 'B'];
      body += `<div class="mq-binary-choice-list">`;
      (q.options || []).forEach((opt, idx) => {
        const on = answers[q.id] === opt.index ? ' on' : '';
        body += `<button type="button" class="mq-binary-choice-btn${on}" data-q="${esc(q.id)}" data-v="${opt.index}">
          <span class="mq-binary-letter" aria-hidden="true">${letters[idx]}</span>
          <span class="mq-binary-text">${esc(opt.label)}</span>
        </button>`;
      });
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

    $('questionCard').querySelectorAll('.mq-likert-btn, .mq-choice-btn, .mq-binary-choice-btn').forEach((btn) => {
      btn.addEventListener('click', () => onAnswerPick(btn));
    });

    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function renderResult(assessment) {
    $('resultAnalysis').innerHTML = AssessmentView.renderCustomerAssessmentHtml(assessment, { esc });
    showSection('result');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function submitQuiz() {
    if (isSubmitting) return;
    if (!MemberAPI.isOnlineMode()) {
      $('quizError').textContent = MemberAPI.offlineMessage();
      return;
    }
    if (!memberId || !verifiedPhone) {
      $('quizError').textContent = '请先验证登记手机号后再提交';
      showSection('intro');
      return;
    }
    isSubmitting = true;
    clearAdvanceTimer();
    $('btnQNext').disabled = true;
    $('quizError').textContent = '测算中…';
    try {
      const result = await MemberAPI.submitAssessment(memberId, answers, { phone: verifiedPhone });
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
      const phone = requireValidPhone();
      await resolveMemberByPhone(phone);
      await loadQuestions();
      if (!questions.length) throw new Error('题目加载失败');
      const member = await MemberAPI.getMember(memberId);
      if (member.profile?.phone) {
        verifiedPhone = normalizePhone(member.profile.phone);
        MemberAPI.saveLocalMemberPhone(verifiedPhone);
      }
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

  $('btnRetake').addEventListener('click', async () => {
    try {
      if (!verifiedPhone) {
        const phone = requireValidPhone();
        await resolveMemberByPhone(phone);
      }
      currentQ = 0;
      answers = {};
      showSection('quiz');
      renderQuestion();
    } catch (e) {
      $('quizError').textContent = e.message || '请先填写登记手机号';
      showSection('intro');
    }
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
    const urlPhone = MemberAPI.resolvePhoneFromSearchParams
      ? MemberAPI.resolvePhoneFromSearchParams(params)
      : normalizePhone(params.get('phone'));
    const savedPhone = normalizePhone(MemberAPI.getLocalMemberPhone());
    const resolvedPhone = /^1\d{10}$/.test(urlPhone) ? urlPhone : (savedPhone || '');
    if (phoneInput) {
      phoneInput.value = resolvedPhone;
    }
    if (/^1\d{10}$/.test(resolvedPhone) && MemberAPI.rewriteUrlPhoneToCipher) {
      MemberAPI.rewriteUrlPhoneToCipher(resolvedPhone);
    }

    const phone = getPhoneFromForm();
    if (/^1\d{10}$/.test(phone) && !params.get('retake')) {
      try {
        await loadQuestions();
        await resolveMemberByPhone(phone);
        const assessment = await MemberAPI.getAssessment(memberId, { phone: verifiedPhone });
        if (assessment?.completedAt) {
          renderResult(assessment);
        }
      } catch (_) {}
    }
  })();
})();
