(function () {
  async function main() {
    const eventId = await HeartPickAPI.requireActiveEventOrBlock();
    if (!eventId) return;

    let config = { maxPeople: 24, maxPick: 3, maleCount: 12, canSelect: true };
    let eventMeta = {
      canSelect: true,
      selectDurationHours: 4,
      selectMsLeft: 0,
      selectDeadline: null,
      closedReason: null,
    };
    let myNumber = null;
    let gender = null;
    let boundPhone = null;
    let picks = [];
    let locked = false;
    let selectedVibeTags = new Set();
    let pendingSubmission = null;
    let countdownTimer = null;
    let presetLookupTimer = null;
    let activePreset = null;

    const $ = (id) => document.getElementById(id);
    const TAG_LIST = window.HEARTPICK_TAG_LIST || [];

    function genderOf(n) {
      return HeartPickAPI.genderOfNumber(n, config);
    }

    function setStep(n) {
      [1, 2, 3].forEach((i) => {
        const el = $('step' + i);
        if (el) el.style.display = i === n ? 'block' : 'none';
      });
      document.querySelectorAll('.mq-step').forEach((el) => {
        el.classList.toggle('on', parseInt(el.dataset.step, 10) <= n);
      });
    }

    function formatCountdown(ms) {
      if (ms <= 0) return '挑选已截止';
      const h = Math.floor(ms / 3600000);
      const m = Math.floor((ms % 3600000) / 60000);
      const s = Math.floor((ms % 60000) / 1000);
      if (h > 0) return `剩余 ${h} 小时 ${m} 分`;
      return `剩余 ${m} 分 ${s} 秒`;
    }

    function formatDeadlineShort(iso) {
      if (!iso) return '';
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return '';
      const pad = (n) => String(n).padStart(2, '0');
      return `${d.getMonth() + 1}月${d.getDate()}日 ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    }

    function updateWindowBanner() {
      const banner = $('windowBanner');
      if (!banner) return;
      banner.style.display = 'block';
      if (!eventMeta.canSelect) {
        banner.className = 'select-window-banner closed';
        if (eventMeta.closedReason === 'deadline') {
          const dl = formatDeadlineShort(eventMeta.selectDeadline);
          banner.textContent = dl
            ? `⏱ 活动已截止（截止时间 ${dl}），已提交可查看同频推荐`
            : '⏱ 活动已截止，已提交可查看同频推荐';
        } else {
          const hours = config.selectDurationHours || eventMeta.selectDurationHours || 4;
          banner.textContent = `⏱ 挑选时间已结束（开放 ${hours} 小时），已提交可查看同频推荐`;
        }
        return;
      }
      banner.className = 'select-window-banner open';
      const dl = formatDeadlineShort(eventMeta.selectDeadline);
      const countdown = formatCountdown(eventMeta.selectMsLeft);
      banner.textContent = dl
        ? `⏱ 填写进行中 · ${countdown} · 截止 ${dl}`
        : `⏱ 心动挑选进行中 · ${countdown} · 截止后仅可查看`;
    }

    function applySelectClosedUI() {
      if (eventMeta.canSelect || locked) return;
      if ($('btnStep1')) {
        $('btnStep1').textContent = '验证并查看';
      }
    }

    function startCountdown() {
      if (countdownTimer) clearInterval(countdownTimer);
      updateWindowBanner();
      countdownTimer = setInterval(() => {
        eventMeta.selectMsLeft = Math.max(0, (eventMeta.selectMsLeft || 0) - 1000);
        if (eventMeta.selectMsLeft <= 0) {
          eventMeta.canSelect = false;
          config.canSelect = false;
          if (!eventMeta.closedReason) {
            const dl = eventMeta.selectDeadline ? new Date(eventMeta.selectDeadline).getTime() : null;
            eventMeta.closedReason = (dl && Date.now() >= dl) ? 'deadline' : 'window';
          }
          applySelectClosedUI();
        }
        updateWindowBanner();
      }, 1000);
    }

    function renderVibeTags() {
      const grid = $('vibeTagGrid');
      if (!grid) return;
      grid.innerHTML = TAG_LIST.map((t) =>
        `<button type="button" class="vibe-tag${selectedVibeTags.has(t.id) ? ' on' : ''}" data-id="${t.id}">${t.emoji} ${t.label}</button>`
      ).join('');
      grid.querySelectorAll('.vibe-tag').forEach((btn) => {
        btn.onclick = () => {
          const id = btn.dataset.id;
          if (selectedVibeTags.has(id)) {
            selectedVibeTags.delete(id);
            btn.classList.remove('on');
          } else if (selectedVibeTags.size < 6) {
            selectedVibeTags.add(id);
            btn.classList.add('on');
          } else {
            $('error2').textContent = '最多选 6 个标签';
          }
          updateStep2Ready();
        };
      });
    }

    function updateStep2Ready() {
      const tagsOk = selectedVibeTags.size >= 3;
      if ($('submitBtn')) $('submitBtn').disabled = picks.length === 0 || !tagsOk;
    }

    const RECOMMEND_ENCOURAGE = '完善资料并完成三观测评，可解锁更多同频推荐';

    async function loadRecommendations(fromNum) {
      const section = $('recommendSection');
      const listEl = $('recommendList');
      const hintEl = $('recommendHint');
      if (!section || !listEl || !window.MatchPreview) return;
      section.style.display = 'block';
      if (hintEl) hintEl.textContent = RECOMMEND_ENCOURAGE;
      listEl.innerHTML = '<p class="mq-sub">加载推荐中…</p>';
      try {
        const data = await MatchPreview.load(eventId, fromNum, {
          limit: 3,
          stage: 'phone',
          phone: boundPhone,
        });
        MatchPreview.renderCards(listEl, data?.items || [], {
          emptyText: '多选几个标签后，推荐会更准哦',
        });
      } catch (e) {
        listEl.innerHTML = `<p class="hint">${e.message || '暂无推荐'}</p>`;
      }
    }

    function isProfileComplete(link) {
      return !!(link && (link.wechat || link.name));
    }

    function buildRegisterUrl(submission, phone) {
      const extra = { number: submission.from, gender: submission.gender || genderOf(submission.from) };
      const p = phone || submission.memberLink?.phone;
      if (p) extra.phone = p;
      return HeartPickAPI.buildUrl('member-register.html', eventId, extra);
    }

    function attachPhoneInputHandlers(fromNum, rootEl) {
      const root = rootEl || $('doneMemberLink');
      if (!root) return;
      const input = root.querySelector('.done-bind-phone-input');
      const btn = root.querySelector('.done-bind-phone-btn');
      if (input) {
        input.addEventListener('input', () => {
          input.value = input.value.replace(/\D/g, '').slice(0, 11);
        });
        input.onkeydown = (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            bindPhoneForSubmission(fromNum, root);
          }
        };
      }
      if (btn) btn.onclick = () => bindPhoneForSubmission(fromNum, root);
    }

    async function bindPhoneForSubmission(fromNum, rootEl) {
      const root = rootEl || $('doneMemberLink');
      const errEl = root?.querySelector('.done-bind-phone-err');
      const btn = root?.querySelector('.done-bind-phone-btn');
      const phone = root?.querySelector('.done-bind-phone-input')?.value?.trim().replace(/\s/g, '');
      if (errEl) {
        errEl.textContent = '';
        errEl.className = 'bind-phone-err';
      }
      if (!/^1\d{10}$/.test(phone || '')) {
        if (errEl) errEl.textContent = '请输入 11 位中国大陆手机号';
        return;
      }
      if (btn) btn.disabled = true;
      try {
        const json = await HeartPickAPI.bindMemberByPhone(fromNum, phone, eventId);
        const sub = json.submission;
        if (sub) {
          HeartPickAPI.saveLocalDone(eventId, sub);
          HeartPickAPI.saveLocalBind(eventId, sub.from, phone);
          boundPhone = phone;
          pendingSubmission = sub;
          updateDoneMemberLink(sub, json);
          loadRecommendations(sub.from);
        }
      } catch (e) {
        if (errEl) {
          errEl.textContent = e.message === 'OFFLINE'
            ? '网络异常，请稍后重试'
            : (e.message || '绑定失败');
        }
      } finally {
        if (btn) btn.disabled = false;
      }
    }

    function renderBindPhoneForm(submission) {
      const registerUrl = buildRegisterUrl(submission);
      const preset = submission.memberLink?.phone || '';
      return `
        <div class="bind-phone-card">
          <p class="bind-phone-title">绑定手机号</p>
          <p class="bind-phone-desc">输入您在煤球登记的手机号，系统将自动关联本场编号与会员资料</p>
          <label class="bind-phone-label">手机号</label>
          <div class="bind-phone-field">
            <span class="bind-phone-prefix" aria-hidden="true">+86</span>
            <input type="tel" class="bind-phone-input done-bind-phone-input" maxlength="11"
              inputmode="numeric" pattern="[0-9]*" placeholder="11 位手机号"
              autocomplete="tel" value="${preset}" />
          </div>
          <button type="button" class="mq-btn mq-btn-primary bind-phone-submit done-bind-phone-btn">确认绑定</button>
          <p class="bind-phone-err done-bind-phone-err"></p>
          <p class="bind-phone-foot">还没有会员资料？可先绑定手机号，或 <a href="${registerUrl}">直接填写资料 →</a></p>
        </div>`;
    }

    function renderPhonePending(submission) {
      const phone = submission.memberLink?.phone || '';
      const registerUrl = buildRegisterUrl(submission, phone);
      return `
        <div class="bind-phone-card bind-phone-card--pending">
          <p class="mq-linked">✓ 已绑定手机 <strong>${phone}</strong></p>
          <p class="bind-phone-desc">未找到该手机号的完整会员资料，请补充姓名与微信，方便主理人通知匹配结果</p>
          <a class="mq-btn mq-btn-primary bind-phone-submit" href="${registerUrl}">去补充会员资料 →</a>
        </div>`;
    }

    function renderProfileLinked(submission) {
      const link = submission.memberLink;
      const parts = [];
      if (link.name) parts.push(link.name);
      if (link.wechat) parts.push(`微信 ${link.wechat}`);
      else if (link.phone) parts.push(`手机 ${link.phone}`);
      const contact = parts.join(' · ') || '已关联';
      return `<div class="bind-phone-card bind-phone-card--ok">
        <p class="mq-linked">✓ 已绑定会员资料<br><span class="bind-phone-contact">${contact}</span></p>
        <p class="bind-phone-desc">匹配结果将微信通知</p>
      </div>`;
    }

    function updateDoneMemberLink(submission, bindResult) {
      const area = $('doneMemberLink');
      if (!area) return;
      const link = submission?.memberLink;

      if (isProfileComplete(link)) {
        area.innerHTML = renderProfileLinked(submission);
        return;
      }

      if (link?.phone) {
        area.innerHTML = renderPhonePending(submission);
        return;
      }

      area.innerHTML = renderBindPhoneForm(submission);
      attachPhoneInputHandlers(submission.from, area);
    }

    function lockForm(submission, alreadyDone, skipConfetti) {
      locked = true;
      myNumber = submission.from;
      pendingSubmission = submission;
      $('myNumber').value = submission.from;
      $('formScreen').classList.add('hidden');
      $('stepBar').style.display = 'none';
      $('doneScreen').classList.add('show');
      const picksText = (submission.picks || []).join('、');
      const viewOnly = !eventMeta.canSelect;
      $('doneIcon').textContent = alreadyDone || viewOnly ? '✓' : '🎉';
      $('doneTitle').textContent = alreadyDone || viewOnly ? '已完成互选' : '提交成功';
      $('doneSubtitle').textContent = viewOnly
        ? '挑选时间已结束，可查看同频推荐并补充资料'
        : (alreadyDone ? '该编号已提交，无法修改心动' : '感谢参与，祝遇见心动的人');
      $('doneSummary').innerHTML =
        `编号 <strong>${submission.from}</strong>（${submission.gender || genderOf(submission.from)}）<br>心动 <strong>${picksText || '—'}</strong>`;
      $('doneLockHint').style.display = (alreadyDone || viewOnly) ? 'block' : 'none';
      $('myNumber').disabled = true;
      if ($('step1PhoneInput')) $('step1PhoneInput').disabled = true;
      $('btnStep1').disabled = true;
      document.querySelectorAll('.gender-opt').forEach((b) => { b.disabled = true; });
      updateDoneMemberLink(submission);
      loadRecommendations(submission.from);
      if (!alreadyDone && !skipConfetti) confetti();
    }

    async function checkAlreadySubmitted(num, phone) {
      const usePhone = phone || boundPhone;
      if (!/^1\d{10}$/.test(String(usePhone || '').replace(/\s/g, ''))) return false;
      const status = await HeartPickAPI.checkStatus(num, usePhone);
      if (status.submitted && status.submission) {
        const sub = status.submission;
        HeartPickAPI.saveLocalDone(eventId, sub);
        lockForm(sub, true);
        return true;
      }
      const local = HeartPickAPI.getLocalDone(eventId);
      if (local && local.from === num) {
        HeartPickAPI.clearLocalDone(eventId);
      }
      return false;
    }

    $('myNumber').addEventListener('keydown', (e) => {
      if (locked) e.preventDefault();
    });

    function applyGenderSelection(g) {
      gender = g;
      document.querySelectorAll('.gender-opt').forEach((b) => {
        b.classList.toggle('on', b.dataset.gender === g);
      });
      updateGenderHint();
    }

    function presetPhoneMismatchMessage(phone) {
      if (!activePreset?.phone || !/^1\d{10}$/.test(phone || '')) return null;
      if (activePreset.phone !== phone) {
        return `该编号预设手机尾号 ${activePreset.phone.slice(-4)}，请核对`;
      }
      return null;
    }

    async function applyNumberPreset(num) {
      activePreset = null;
      if (locked || !HeartPickAPI.isOnlineMode() || isNaN(num) || num < 1) return;
      try {
        const preset = await HeartPickAPI.lookupNumberPreset(num, eventId);
        if (!preset || parseInt($('myNumber').value, 10) !== num) return;
        activePreset = preset;
        if (preset.gender) applyGenderSelection(preset.gender);
        updateGenderHint();
      } catch (_) {}
    }

    function schedulePresetLookup() {
      if (presetLookupTimer) clearTimeout(presetLookupTimer);
      const num = parseInt($('myNumber').value, 10);
      if (isNaN(num) || num < 1) {
        activePreset = null;
        updateGenderHint();
        return;
      }
      presetLookupTimer = setTimeout(() => applyNumberPreset(num), 250);
    }

    function updateGenderHint() {
      const num = parseInt($('myNumber').value, 10);
      if (isNaN(num) || num < 1 || num > config.maxPeople) {
        $('genderHint').textContent = `男生编号 1～${config.maleCount}，女生 ${config.maleCount + 1}～${config.maxPeople}`;
        $('genderHint').style.color = '';
        return;
      }
      const expected = genderOf(num);
      if (activePreset && activePreset.from === num) {
        $('genderHint').textContent = `编号 ${num} 已预设，请填写手机号进行验证 · 性别【${activePreset.gender || expected}】`;
        $('genderHint').style.color = gender && gender !== (activePreset.gender || expected) ? '#dc2626' : '#166534';
        return;
      }
      $('genderHint').textContent = `编号 ${num} 应为【${expected}生】`;
      $('genderHint').style.color = gender && gender !== expected ? '#dc2626' : '';
    }

    function bindGender() {
      document.querySelectorAll('.gender-opt').forEach((btn) => {
        btn.onclick = () => {
          if (locked) return;
          applyGenderSelection(btn.dataset.gender);
        };
      });
    }

    function buildGrid() {
      const grid = $('numberGrid');
      grid.innerHTML = '';
      const myG = gender || genderOf(myNumber);
      for (let i = 1; i <= config.maxPeople; i++) {
        const btn = document.createElement('button');
        btn.type = 'button';
        const g = genderOf(i);
        const isMale = g === '男';
        btn.className = 'num-cell ' + (isMale ? 'male' : 'female');
        if (i === myNumber) btn.classList.add('self');
        else if (g === myG) btn.classList.add('blocked');
        else btn.classList.add('pickable');
        btn.dataset.num = i;
        btn.innerHTML = `<span class="tag">${isMale ? '男' : '女'}</span><span>${i}</span>`;
        btn.disabled = i === myNumber || g === myG;
        if (!btn.disabled) btn.onclick = () => togglePick(i);
        grid.appendChild(btn);
      }
      const opp = myG === '男' ? '女生' : '男生';
      $('pickHint').textContent = `请选择心动的${opp}编号`;
    }

    function togglePick(n) {
      if (locked || !HeartPickAPI.canPick(myNumber, n, config)) return;
      const idx = picks.indexOf(n);
      if (idx >= 0) picks.splice(idx, 1);
      else {
        if (picks.length >= config.maxPick) {
          $('error2').textContent = `最多选 ${config.maxPick} 个`;
          return;
        }
        picks.push(n);
      }
      $('error2').textContent = '';
      updatePickUI();
    }

    function updatePickUI() {
      $('pickCount').textContent = picks.length;
      updateStep2Ready();
      document.querySelectorAll('.num-cell.pickable').forEach((btn) => {
        const n = parseInt(btn.dataset.num, 10);
        btn.classList.toggle('selected', picks.includes(n));
      });
      const prev = $('selectedPreview');
      if (!picks.length) {
        prev.innerHTML = '<span style="color:var(--gray);font-size:0.82rem">暂未选择</span>';
      } else {
        prev.innerHTML = [...picks].sort((a, b) => a - b).map((n) =>
          `<span class="chip">♥ ${n}<button type="button" data-rm="${n}">×</button></span>`
        ).join('');
        prev.querySelectorAll('button').forEach((b) => {
          b.onclick = () => { togglePick(parseInt(b.dataset.rm, 10)); };
        });
      }
    }

    async function onStep1() {
      if (locked) return;
      const num = parseInt($('myNumber').value, 10);
      const phone = $('step1PhoneInput')?.value?.trim().replace(/\s/g, '');
      $('error1').textContent = '';
      if (isNaN(num) || num < 1 || num > config.maxPeople) {
        $('error1').textContent = `请输入 1～${config.maxPeople} 的编号`;
        return;
      }
      if (!gender) {
        $('error1').textContent = '请选择性别';
        return;
      }
      if (gender !== genderOf(num)) {
        $('error1').textContent = `编号 ${num} 是${genderOf(num)}生，请核对`;
        return;
      }
      if (!/^1\d{10}$/.test(phone || '')) {
        $('error1').textContent = '请输入 11 位手机号';
        return;
      }
      const presetPhoneErr = presetPhoneMismatchMessage(phone);
      if (presetPhoneErr) {
        $('error1').textContent = presetPhoneErr;
        return;
      }
      myNumber = num;
      boundPhone = phone;
      const btn = $('btnStep1');
      btn.disabled = true;
      btn.textContent = '验证中…';
      try {
        const claim = await HeartPickAPI.claimNumber(num, phone, gender, eventId);
        HeartPickAPI.saveLocalBind(eventId, num, phone);
        if (claim.submitted && claim.submission) {
          HeartPickAPI.saveLocalDone(eventId, claim.submission);
          lockForm(claim.submission, true);
          return;
        }
        if (!config.canSelect) {
          if (await checkAlreadySubmitted(num, phone)) return;
          $('error1').textContent = eventMeta.closedReason === 'deadline'
            ? '活动已截止，仅已提交用户可输入编号查看推荐'
            : '挑选时间已结束，仅已提交用户可输入编号查看推荐';
          return;
        }
      } catch (e) {
        $('error1').textContent = e.message === 'OFFLINE'
          ? '网络异常'
          : (e.message || '绑定失败');
        btn.disabled = false;
        btn.textContent = eventMeta.canSelect ? '确认并下一步' : '验证并查看';
        return;
      }
      btn.disabled = false;
      btn.textContent = '确认并下一步';
      picks = [];
      selectedVibeTags = new Set();
      renderVibeTags();
      buildGrid();
      setStep(2);
      updatePickUI();
    }

    function onStep3() {
      if (!picks.length) {
        $('error2').textContent = '请至少选择 1 个';
        return;
      }
      if (selectedVibeTags.size < 3) {
        $('error2').textContent = '请至少选择 3 个 vibe 标签';
        return;
      }
      $('error2').textContent = '';
      const tagLabels = [...selectedVibeTags].map((id) => {
        const t = TAG_LIST.find((x) => x.id === id);
        return t ? `${t.emoji}${t.label}` : id;
      }).join(' ');
      $('confirmSummary').innerHTML =
        `编号 <strong>${myNumber}</strong>（${gender}）<br><br>心动 <strong>${[...picks].sort((a, b) => a - b).join('、')}</strong><br><br>气质标签 <strong>${tagLabels}</strong>`;
      setStep(3);
    }

    async function onSubmit() {
      if (locked) return;
      const sorted = [...picks].sort((a, b) => a - b);
      const btn = $('btnSubmit');
      btn.disabled = true;
      btn.textContent = '提交中…';
      $('error3').textContent = '';
      try {
        const result = await HeartPickAPI.submit({
          eventId,
          from: myNumber,
          gender,
          picks: sorted,
          vibeTags: [...selectedVibeTags],
          phone: boundPhone,
        });
        const sub = result.submission || { from: myNumber, picks: sorted, gender, memberLink: { phone: boundPhone } };
        HeartPickAPI.saveLocalDone(eventId, sub);
        btn.disabled = false;
        btn.textContent = '提交心动互选';
        lockForm(sub, false);
      } catch (e) {
        if (e.code === 'ALREADY_SUBMITTED') {
          HeartPickAPI.saveLocalDone(eventId, e.submission);
          lockForm(e.submission, true);
          return;
        }
        if (e.code === 'SELECT_DEADLINE_PASSED') {
          $('error3').textContent = '活动填写已截止，无法再提交心动互选';
          btn.disabled = true;
          btn.textContent = '填写已截止';
          return;
        }
        if (e.code === 'EVENT_CLOSED' || e.code === 'SELECT_WINDOW_CLOSED') {
          const hours = config.selectDurationHours || eventMeta.selectDurationHours || 4;
          $('error3').textContent = `心动挑选已截止（开放 ${hours} 小时）`;
          return;
        }
        if (e.code === 'GENDER_MISMATCH') {
          $('error3').textContent = e.message || '资料性别与所选不一致，请核对';
          return;
        }
        $('error3').textContent = e.message || '提交失败';
        btn.disabled = false;
        btn.textContent = '提交心动互选';
      }
    }

    function confetti() {
      const box = document.createElement('div');
      box.className = 'confetti';
      ['#ffc400', '#111', '#fff'].forEach((c, i) => {
        for (let j = 0; j < 12; j++) {
          const s = document.createElement('i');
          s.style.left = Math.random() * 100 + '%';
          s.style.background = c;
          s.style.animationDelay = Math.random() * 0.6 + 's';
          box.appendChild(s);
        }
      });
      document.body.appendChild(box);
      setTimeout(() => box.remove(), 2800);
    }

    try {
      config = await HeartPickAPI.fetchConfig(eventId);
      eventMeta = HeartPickAPI.getEventMeta();
      eventMeta.selectMsLeft = config.selectMsLeft ?? eventMeta.selectMsLeft;
      eventMeta.canSelect = config.canSelect !== false;
      eventMeta.selectDeadline = config.selectDeadline ?? eventMeta.selectDeadline;
      eventMeta.closedReason = config.closedReason ?? eventMeta.closedReason;
      config.canSelect = eventMeta.canSelect;
    } catch (_) {
      eventMeta = HeartPickAPI.getEventMeta();
    }

    startCountdown();
    applySelectClosedUI();
    setInterval(async () => {
      if (locked || !HeartPickAPI.isOnlineMode()) return;
      try {
        const cfg = await HeartPickAPI.fetchConfig(eventId);
        eventMeta.selectMsLeft = cfg.selectMsLeft ?? eventMeta.selectMsLeft;
        eventMeta.canSelect = cfg.canSelect !== false;
        eventMeta.selectDurationHours = cfg.selectDurationHours || eventMeta.selectDurationHours;
        eventMeta.selectDeadline = cfg.selectDeadline ?? eventMeta.selectDeadline;
        eventMeta.closedReason = cfg.closedReason ?? eventMeta.closedReason;
        config.canSelect = eventMeta.canSelect;
        updateWindowBanner();
        applySelectClosedUI();
      } catch (_) {}
    }, 60000);

    renderVibeTags();

    const savedBind = HeartPickAPI.getLocalBind(eventId);
    if (savedBind?.from) $('myNumber').value = savedBind.from;
    if (savedBind?.phone && $('step1PhoneInput')) {
      $('step1PhoneInput').value = savedBind.phone;
      boundPhone = savedBind.phone;
    }
    if (savedBind?.from) schedulePresetLookup();

    $('eventTag').textContent = config.title || eventId;
    $('maxPickLabel').textContent = config.maxPick;
    $('maxPickLabel2').textContent = config.maxPick;
    $('myNumber').max = config.maxPeople;

    bindGender();
    $('myNumber').addEventListener('input', () => {
      updateGenderHint();
      schedulePresetLookup();
    });
    const step1Phone = $('step1PhoneInput');
    if (step1Phone) {
      step1Phone.addEventListener('input', () => {
        step1Phone.value = step1Phone.value.replace(/\D/g, '').slice(0, 11);
        if ($('error1').textContent && !presetPhoneMismatchMessage(step1Phone.value.trim())) {
          $('error1').textContent = '';
        }
      });
      step1Phone.addEventListener('blur', () => {
        const phone = step1Phone.value.trim().replace(/\s/g, '');
        const err = presetPhoneMismatchMessage(phone);
        if (err) $('error1').textContent = err;
      });
    }

    $('onlineBadge').style.display = 'inline-flex';
    $('btnStep1').onclick = onStep1;
    $('submitBtn').onclick = onStep3;
    $('btnSubmit').onclick = onSubmit;
    $('btnBack1').onclick = () => { if (!locked) setStep(1); };
    $('btnBack2').onclick = () => {
      if (!locked) {
        renderVibeTags();
        setStep(2);
      }
    };
    updateGenderHint();
  }

  main();
})();
