/**
 * 匹配资料门槛 — 共用提示 UI（管理后台匹配页 + 会员抽屉「匹配」页签）
 */
(function (global) {
  function escapeHtml(s) {
    const div = document.createElement('div');
    div.textContent = String(s ?? '');
    return div.innerHTML;
  }

  function renderGapsList(gaps, escFn) {
    const esc = escFn || escapeHtml;
    const list = Array.isArray(gaps) ? gaps.filter(Boolean) : [];
    if (!list.length) return '';
    return `<ul class="mq-match-gap-list">${list.map((g) => `<li>${esc(g)}</li>`).join('')}</ul>`;
  }

  function renderMeta(eligibility, escFn) {
    const esc = escFn || escapeHtml;
    if (eligibility?.completeness == null || eligibility?.minRequired == null) return '';
    return `<p class="hint mq-match-elig-meta">当前完整度 ${esc(String(eligibility.completeness))}% · 门槛 ${esc(String(eligibility.minRequired))}%</p>`;
  }

  /**
   * @param {object} opts
   * @param {string} [opts.message]
   * @param {object} [opts.eligibility]
   * @param {object} [opts.matchPolicy]
   * @param {string} [opts.code]
   * @param {string} [opts.title]
   * @param {function} [opts.esc]
   * @param {boolean} [opts.compact]
   * @param {boolean} [opts.showForce]
   * @param {string} [opts.memberId]
   * @param {boolean} [opts.editProfileBtn]
   * @param {string} [opts.retryLabel]
   * @param {string} [opts.forceLabel]
   */
  function renderMatchIneligibleBlock(opts = {}) {
    const esc = opts.esc || escapeHtml;
    const code = opts.code;
    const canForce = (opts.showForce != null ? opts.showForce : code === 'MATCH_PROFILE_INCOMPLETE')
      && (opts.matchPolicy?.adminOverride !== false);
    const title = opts.title || (canForce || code === 'MATCH_PROFILE_INCOMPLETE' ? '资料未达匹配门槛' : '无法匹配');
    const gapsHtml = renderGapsList(opts.eligibility?.gaps, esc);
    const metaHtml = renderMeta(opts.eligibility, esc);
    const retryLabel = opts.retryLabel || '';
    const forceLabel = opts.forceLabel || '仍要匹配（红娘确认）';

    if (opts.compact) {
      return `<div class="mq-match-elig-banner warn">
        <p class="mq-match-elig-title">${esc(title)}</p>
        ${opts.message ? `<p class="hint">${esc(opts.message)}</p>` : ''}
        ${metaHtml}
        ${gapsHtml}
      </div>`;
    }

    const actions = [];
    if (opts.editProfileBtn && opts.memberId) {
      actions.push(`<button type="button" class="btn-secondary mq-match-elig-edit" data-member-id="${esc(opts.memberId)}">编辑资料</button>`);
    }
    if (retryLabel) {
      actions.push(`<button type="button" class="btn-secondary mq-match-elig-retry">${esc(retryLabel)}</button>`);
    }
    if (canForce) {
      actions.push(`<button type="button" class="btn-primary mq-match-elig-force">${esc(forceLabel)}</button>`);
    }

    return `<div class="mq-match-empty mq-match-error mq-match-elig-block">
      <span class="mq-match-empty-ico" aria-hidden="true">📋</span>
      <p class="mq-match-empty-title">${esc(title)}</p>
      ${opts.message ? `<p class="hint">${esc(opts.message)}</p>` : ''}
      ${metaHtml}
      ${gapsHtml}
      ${actions.length ? `<div class="mq-match-error-actions">${actions.join('')}</div>` : ''}
    </div>`;
  }

  function fromError(err) {
    return {
      message: err?.message,
      code: err?.code,
      eligibility: err?.eligibility,
      matchPolicy: err?.matchPolicy,
    };
  }

  global.MatchEligibilityUI = {
    renderGapsList,
    renderMatchIneligibleBlock,
    fromError,
  };
})(typeof window !== 'undefined' ? window : globalThis);
