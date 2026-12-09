/** 心动互选 · 契合推荐卡片（多页面复用） */
window.MatchPreview = (function () {
  function esc(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function normalizePhotoUrl(url) {
    const raw = String(url || '').trim();
    if (!raw) return '';
    try {
      const u = new URL(raw, location.href);
      if (u.origin !== location.origin) {
        return u.pathname + u.search;
      }
      return u.href;
    } catch {
      return raw.startsWith('/') ? raw : '';
    }
  }

  function resolveAvatarPhotoUrl(item, opts = {}) {
    if (!item) return '';
    if (opts.useOriginal) {
      const full = item.avatarUrl || item.avatar?.url;
      if (full) return normalizePhotoUrl(full);
    }
    const thumb = item.avatarThumbUrl || item.avatar?.thumbUrl;
    if (thumb) return normalizePhotoUrl(thumb);
    const fromUrl = item.avatarUrl || item.avatar?.url;
    if (fromUrl) return normalizePhotoUrl(fromUrl);
    return '';
  }

  function avatarHtml(item, opts) {
    const useOriginal = !!opts?.useOriginal;
    const photoUrl = opts?.usePhoto !== false ? resolveAvatarPhotoUrl(item, { useOriginal }) : '';
    if (photoUrl) {
      if (!useOriginal && window.PhotoLazy?.avatarImgAttrs) {
        const attrs = window.PhotoLazy.avatarImgAttrs(photoUrl, { className: 'match-preview-avatar-photo-img' });
        return `<div class="match-preview-avatar match-preview-avatar-photo" aria-hidden="true">
        <img ${attrs}></div>`;
      }
      return `<div class="match-preview-avatar match-preview-avatar-photo" aria-hidden="true">
        <img class="match-preview-avatar-photo-img" src="${esc(photoUrl)}" alt="" loading="lazy" decoding="async">
      </div>`;
    }
    const initial = esc(item.avatarInitial || (item.gender === '女' ? '她' : '他'));
    return `<div class="match-preview-avatar blurred-avatar match-preview-sparkle" aria-hidden="true">
      <span class="match-preview-avatar-initial">${initial}</span>
    </div>`;
  }

  function ageLabel(item) {
    const n = Number(item?.age);
    if (Number.isFinite(n) && n >= 18) return `${Math.floor(n)}\u5c81`;
    const raw = String(item?.ageLabel || '').trim();
    const m = raw.match(/^(\d{2})\u4ee3$/);
    if (m) return `${m[1]}\u5c81`;
    return raw;
  }

  function metaLine(item) {
    const parts = [];
    if (item.city) parts.push(esc(item.city));
    if (item.gender) parts.push(esc(item.gender));
    const age = ageLabel(item);
    if (age) parts.push(esc(age));
    return parts.join(' · ');
  }

  function getBase() {
    if (window.HeartPickAPI?.getBase) return HeartPickAPI.getBase();
    if (window.MemberAPI?.getBase) return MemberAPI.getBase();
    if (location.protocol === 'http:' || location.protocol === 'https:') return location.origin;
    return null;
  }

  function renderCards(container, items, opts) {
    if (!container) return;
    const footnote = opts?.footnote || '';
    const showCta = opts?.ctaHtml || '';
    if (!items?.length) {
      container.innerHTML = `<p class="hint">${esc(opts?.emptyText || '暂时还没遇到特别对味的人，资料越真实，煤球越能帮你筛得准。')}</p>`;
      return;
    }
    container.innerHTML = `
      ${opts?.hint ? `<p class="match-preview-hint">${esc(opts.hint)}</p>` : ''}
      <div class="match-preview-grid">${items.map((item) => {
        const src = item.source === 'event' ? '现场' : '煤球库';
        const num = item.number ? `#${item.number}` : '';
        const tags = (item.tagLabels || []).slice(0, 3).join(' · ') || '气质同频';
        return `<div class="match-preview-card">
          ${avatarHtml(item)}
          <div class="match-preview-body">
            <div class="match-preview-score">${item.score}% 契合</div>
            <div class="match-preview-name blurred-text">${esc(item.displayName)}${num ? ` · ${num}` : ''}</div>
            <div class="match-preview-meta blurred-text">${src}${metaLine(item) ? ` · ${metaLine(item)}` : ''}</div>
            <div class="match-preview-tags">${esc(tags)}</div>
          </div>
        </div>`;
      }).join('')}</div>
      ${footnote ? `<p class="match-preview-foot">${footnote}</p>` : ''}
      ${showCta}`;
    if (window.PhotoLazy?.observe) window.PhotoLazy.observe(container);
  }

  function interestKey(memberId, targetId) {
    return `mq_interest_${memberId}_${targetId}`;
  }

  const INTEREST_SUCCESS = {
    title: '意向已登记 ✨',
    message: '煤球已收到你的心意，会尽快为你安排联系，请留意微信或电话。',
    cardNote: '已登记 · 煤球会尽快为你安排联系',
  };

  function showInterestSuccessModal(opts = {}) {
    document.getElementById('mq-interest-modal-backdrop')?.remove();
    const title = opts.title || INTEREST_SUCCESS.title;
    const message = opts.message || INTEREST_SUCCESS.message;
    const backdrop = document.createElement('div');
    backdrop.id = 'mq-interest-modal-backdrop';
    backdrop.className = 'mq-interest-modal-backdrop';
    backdrop.innerHTML = `
      <div class="mq-interest-modal" role="dialog" aria-modal="true" aria-labelledby="mq-interest-modal-title">
        <div class="mq-interest-modal-strip" aria-hidden="true"></div>
        <div class="mq-interest-modal-glow" aria-hidden="true"></div>
        <div class="mq-interest-modal-rings" aria-hidden="true"><span></span><span></span></div>
        <div class="mq-interest-modal-sparkles" aria-hidden="true">
          <span></span><span></span><span></span><span></span><span></span><span></span>
          <span></span><span></span><span></span><span></span>
        </div>
        <div class="mq-interest-modal-confetti" aria-hidden="true">
          <span></span><span></span><span></span><span></span><span></span><span></span>
          <span></span><span></span><span></span><span></span><span></span><span></span>
        </div>
        <div class="mq-interest-modal-badge" aria-hidden="true"><span class="mq-interest-modal-check">✓</span></div>
        <div class="mq-interest-modal-icon" aria-hidden="true">✨</div>
        <h2 class="mq-interest-modal-title" id="mq-interest-modal-title">${esc(title)}</h2>
        <p class="mq-interest-modal-msg">${esc(message)}</p>
        <button type="button" class="mq-btn mq-btn-primary mq-interest-modal-btn">好的，我知道了</button>
      </div>`;
    document.body.appendChild(backdrop);
    document.body.classList.add('mq-interest-modal-open');

    const close = (e) => {
      if (e) {
        e.preventDefault();
        e.stopPropagation();
      }
      backdrop.classList.remove('show');
      backdrop.classList.add('closing');
      document.body.classList.remove('mq-interest-modal-open');
      setTimeout(() => backdrop.remove(), 360);
    };

    backdrop.querySelector('.mq-interest-modal-btn').addEventListener('click', close);
    backdrop.querySelector('.mq-interest-modal').addEventListener('click', (e) => e.stopPropagation());
    backdrop.addEventListener('click', close);
    requestAnimationFrame(() => backdrop.classList.add('show'));
  }

  function showInterestToast(message) {
    let el = document.getElementById('mq-interest-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'mq-interest-toast';
      el.className = 'mq-interest-toast';
      el.setAttribute('role', 'status');
      document.body.appendChild(el);
    }
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(showInterestToast._hideTimer);
    showInterestToast._hideTimer = setTimeout(() => el.classList.remove('show'), 4500);
  }

  function markInterestButtonDone(btn, message) {
    btn.disabled = true;
    btn.textContent = '已登记 ✓';
    btn.classList.add('done');
    const hint = btn.closest('.match-preview-body')?.querySelector('.match-preview-cta-hint');
    if (hint) {
      hint.textContent = message || INTEREST_SUCCESS.cardNote;
      hint.classList.add('is-done');
    }
  }

  function submittedTargetSet(data, memberId) {
    const set = new Set();
    (data?.submittedInterests || []).forEach((s) => {
      if (s?.targetMemberId) set.add(String(s.targetMemberId));
    });
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith(`mq_interest_${memberId}_`)) {
          set.add(k.slice(`mq_interest_${memberId}_`.length));
        }
      }
    } catch (_) {}
    return set;
  }

  function renderProfileIncompletePrompt(container, data, memberId, context) {
    if (!container) return;
    const registerHref = buildRegisterEditCta(memberId, context);
    container.innerHTML = `
      <div class="match-preview-incomplete" role="status">
        <p class="match-preview-incomplete-lead">${esc(data?.hint || '资料再补一点，煤球才能读懂你的三观与生活方式 🖤')}</p>
        <p class="hint match-preview-incomplete-meta">当前完成度 ${esc(String(data?.completeness ?? '—'))}% · 同频期待、日常习惯填好，推荐会更懂你</p>
        <a class="mq-btn mq-btn-primary match-preview-incomplete-cta" href="${esc(registerHref)}">去完善资料 🖤</a>
      </div>`;
  }

  function renderAssessmentMatchCards(container, data, memberId, context) {
    if (!container) return;
    if (data?.profileIncomplete) {
      renderProfileIncompletePrompt(container, data, memberId, context);
      return;
    }
    const items = data?.items || [];
    const submitted = submittedTargetSet(data, memberId);
    if (!items.length) {
      if (data?.hasTopMatch) {
        const topNote = data?.topMatchNote
          || '🏆 最合拍的那位已单独留给你：不是分数好看，是相处底色真的接近。煤球会帮你慢慢牵线。';
        container.innerHTML = `
          <div class="match-preview-top-only" role="status">
            <div class="match-preview-foot match-preview-top-note">
              <span class="match-preview-top-badge">TOP1 为你收藏</span>
              <span class="match-preview-top-note-text">${esc(topNote)}</span>
            </div>
            <p class="hint">${esc(data?.hint || '更多同频嘉宾陆续入库中，煤球会继续为你留意 🖤')}</p>
          </div>`;
        return;
      }
      container.innerHTML = `
        <div class="match-preview-empty" role="status">
          <p class="hint">${esc(data?.hint || '同频的人还在路上，煤球会亲自为你留意最佳人选 🖤')}</p>
        </div>`;
      return;
    }

    const topNote = data?.topMatchNote || (data?.hasTopMatch
      ? '🏆 最合拍的那位已单独留给你：不是分数好看，是相处底色真的接近。煤球会帮你慢慢牵线。'
      : '');
    container.innerHTML = `
      ${topNote ? `<div class="match-preview-foot match-preview-top-note">
        <span class="match-preview-top-badge">TOP1 为你收藏</span>
        <span class="match-preview-top-note-text">${esc(topNote)}</span>
      </div>` : ''}
      <div class="match-preview-grid">${items.map((item, idx) => {
        const rankNo = Number(item.rank) || idx + 2;
        const hook = item.compatibilityHook || '合拍感很自然 · 值得聊聊';
        const framing = item.scoreFraming || '越聊越合拍';
        const reasons = (item.recommendReasons || []).slice(0, 3);
        item.ageLabel = ageLabel(item);
        const profileChips = [
          item.ageLabel ? `年龄 ${item.ageLabel}` : '',
          item.heightLabel ? `身高 ${item.heightLabel}` : '',
          ...((item.personalityTags || []).slice(0, 3)),
        ].filter(Boolean);
        const ctaHint = item.ctaHint || [
          '私密登记 · 仅煤球可见，替你悄悄递话',
          '点击登记 · 煤球会尽快帮你联系 TA ✨',
        ][idx % 2];
        const ctaHtml = `<button type="button" class="match-preview-cta match-preview-cta-primary mq-btn mq-btn-primary"
            data-member-id="${esc(memberId)}"
            data-target-id="${esc(item.memberId)}"
            data-rank="${item.rank}"
            data-score="${item.score}">想认识 TA ✨</button>`;
        return `<div class="match-preview-card match-preview-teaser match-preview-rank-${rankNo}" data-rank="${item.rank}">
          ${avatarHtml(item, { usePhoto: true })}
          <div class="match-preview-body">
            <div class="match-preview-rank">
              <span class="match-preview-rank-badge">TOP${esc(String(rankNo))}</span>
              <span class="match-preview-rank-title">${esc(item.rankLabel || `契合榜第 ${item.rank} 位`)}</span>
            </div>
            <div class="match-preview-score-wrap">
              <span class="match-preview-score">${item.score}%</span>
              <span class="match-preview-score-label">${esc(framing)} · 契合</span>
            </div>
            <div class="match-preview-hook">${esc(hook)}</div>
            ${profileChips.length ? `<div class="match-preview-profile-chips">${profileChips.map((chip) => `<span>${esc(chip)}</span>`).join('')}</div>` : ''}
            ${reasons.length ? `<div class="match-preview-reasons">
              <div class="match-preview-reasons-label">煤球看到的合拍点</div>
              <ul class="match-preview-reason-list">${reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>
            </div>` : ''}
            ${ctaHtml}
            <p class="match-preview-cta-hint">${esc(ctaHint)}</p>
          </div>
        </div>`;
      }).join('')}</div>`;

    container.querySelectorAll('.match-preview-cta').forEach((btn) => {
      const targetId = btn.dataset.targetId;
      if (submitted.has(String(targetId))) {
        markInterestButtonDone(btn, INTEREST_SUCCESS.cardNote);
      }
      btn.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (btn.disabled || btn.classList.contains('done')) return;
        btn.disabled = true;
        btn.textContent = '提交中…';
        try {
          const payload = {
            targetMemberId: targetId,
            rank: parseInt(btn.dataset.rank, 10),
            matchScore: parseInt(btn.dataset.score, 10),
          };
          if (context?.eventId) payload.eventId = context.eventId;
          if (context?.eventNumber) payload.eventNumber = context.eventNumber;
          const mid = btn.dataset.memberId;
          await MemberAPI.recordAssessmentMatchInterest(mid, payload);
          try {
            localStorage.setItem(interestKey(mid, targetId), new Date().toISOString());
          } catch (_) {}
          markInterestButtonDone(btn, INTEREST_SUCCESS.cardNote);
          showInterestSuccessModal();
        } catch (e) {
          btn.disabled = false;
          btn.textContent = '想认识 TA ✨';
          showInterestToast(e.message || '提交失败，请稍后重试');
        }
      });
    });
  }

  async function load(eventId, from, options) {
    const base = getBase();
    if (!base || !eventId || !from) return { items: [], hint: '' };
    const q = new URLSearchParams({
      event: eventId,
      from: String(from),
      limit: String(options?.limit || 3),
      stage: options?.stage || 'phone',
      random: options?.random === false ? '0' : '1',
    });
    const phone = options?.phone || (window.HeartPickAPI?.getLocalBind?.(eventId)?.phone);
    if (phone) q.set('phone', String(phone).replace(/\s/g, ''));
    const res = await fetch(`${base}/api/submissions/recommendations?${q}`);
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || '加载推荐失败');
    return json;
  }

  async function loadAssessmentMatches(memberId, context) {
    const base = getBase();
    if (!base || !memberId) return { items: [], hint: '' };
    const q = new URLSearchParams();
    if (context?.eventId) q.set('event', context.eventId);
    if (context?.eventNumber) q.set('number', String(context.eventNumber));
    const res = await fetch(`${base}/api/members/${encodeURIComponent(memberId)}/assessment-matches?${q}`);
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || '加载匹配推荐失败');
    return json;
  }

  async function loadAndRender(container, eventId, from, options) {
    try {
      const data = await load(eventId, from, options);
      renderCards(container, data.items, {
        hint: data.hint,
        footnote: options?.footnote,
        ctaHtml: options?.ctaHtml,
        emptyText: options?.emptyText,
      });
      return data;
    } catch (e) {
      if (container) container.innerHTML = `<p class="hint">${esc(e.message || '加载失败')}</p>`;
      return null;
    }
  }

  function renderMatchLoadError(container, message, onRetry) {
    if (!container) return;
    container.innerHTML = `
      <div class="match-preview-error" role="alert">
        <p class="hint">${esc(message || '同频推荐加载失败，请稍后重试')}</p>
        <button type="button" class="mq-btn mq-btn-ghost match-preview-retry">重新加载</button>
      </div>`;
    const btn = container.querySelector('.match-preview-retry');
    if (btn && typeof onRetry === 'function') {
      btn.addEventListener('click', () => {
        btn.disabled = true;
        btn.textContent = '加载中…';
        Promise.resolve(onRetry()).finally(() => {
          if (btn.isConnected) {
            btn.disabled = false;
            btn.textContent = '重新加载';
          }
        });
      });
    }
  }

  async function loadAndRenderAssessmentMatches(container, memberId, context) {
    if (container) {
      container.innerHTML = '<p class="hint">加载同频推荐中…</p>';
    }
    try {
      const data = await loadAssessmentMatches(memberId, context);
      renderAssessmentMatchCards(container, data, memberId, context);
      return data;
    } catch (e) {
      renderMatchLoadError(
        container,
        e.message || '同频推荐加载失败，请检查网络后重试',
        () => loadAndRenderAssessmentMatches(container, memberId, context)
      );
      return null;
    }
  }

  function buildRegisterEditCta(memberId, context) {
    const u = new URL('member-register.html', location.href);
    u.searchParams.set('edit', '1');
    if (memberId) u.searchParams.set('memberId', memberId);
    if (context?.eventId) u.searchParams.set('event', context.eventId);
    if (context?.eventNumber) u.searchParams.set('number', String(context.eventNumber));
    return u.pathname + u.search;
  }

  function buildProfileCta(eventId, number, phone, gender) {
    const u = new URL('member-register.html', location.href);
    u.searchParams.set('event', eventId);
    u.searchParams.set('number', String(number));
    const digits = String(phone || '').replace(/\s/g, '').replace(/\D/g, '');
    if (/^1\d{10}$/.test(digits)) {
      const cipher = window.MemberAPI?.encodePhoneParam?.(digits);
      if (cipher) u.searchParams.set('p', cipher);
      else u.searchParams.set('phone', digits);
    }
    if (gender && ['男', '女'].includes(gender)) u.searchParams.set('gender', gender);
    return u.pathname + u.search;
  }

  function buildAssessmentCta(memberId, eventId, number, phone) {
    const u = new URL('member-assessment.html', location.href);
    const digits = String(phone || '').replace(/\s/g, '').replace(/\D/g, '');
    if (/^1\d{10}$/.test(digits)) {
      const cipher = window.MemberAPI?.encodePhoneParam?.(digits);
      if (cipher) u.searchParams.set('p', cipher);
      else u.searchParams.set('phone', digits);
    } else if (memberId) {
      u.searchParams.set('memberId', memberId);
    }
    if (eventId) u.searchParams.set('event', eventId);
    if (number) u.searchParams.set('number', String(number));
    return u.pathname + u.search;
  }

  return {
    renderCards,
    renderAssessmentMatchCards,
    renderMatchLoadError,
    load,
    loadAssessmentMatches,
    loadAndRender,
    loadAndRenderAssessmentMatches,
    renderProfileIncompletePrompt,
    buildRegisterEditCta,
    buildProfileCta,
    buildAssessmentCta,
  };
})();
