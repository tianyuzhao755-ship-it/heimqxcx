/**
 * Match Decision Copilot — 红娘决策报告 UI
 */
(function (global) {
  function defaultEsc(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function toneClass(tone) {
    if (tone === 'go') return 'mq-copilot-tone-go';
    if (tone === 'hold') return 'mq-copilot-tone-hold';
    return 'mq-copilot-tone-caution';
  }

  function riskClass(level) {
    if (level === 'high') return 'mq-copilot-risk-high';
    if (level === 'medium') return 'mq-copilot-risk-medium';
    return 'mq-copilot-risk-low';
  }

  function matchScoreBandClass(score) {
    const n = Number(score) || 0;
    if (n >= 80) return 'mq-match-score-band-high';
    if (n >= 60) return 'mq-match-score-band-mid';
    return 'mq-match-score-band-low';
  }

  function verdictClass(label, stars) {
    const t = String(label || '');
    const s = stars != null ? parseInt(stars, 10) : null;
    if (/暂不建议|不推荐|拒绝|暂缓/.test(t)) return 'mq-verdict--reject';
    if (/谨慎|先电话|对齐|待确认/.test(t) || (s != null && s <= 2)) return 'mq-verdict--caution';
    if (/非常建议|建议|值得|推进|安排见面|可尝试/.test(t) || (s != null && s >= 4)) return 'mq-verdict--go';
    return 'mq-verdict--neutral';
  }

  function getConsultantReport(dr) {
    if (!dr) return null;
    return dr.consultant_report
      || dr.decisionAiReport?.consultant_report
      || null;
  }

  function isHongniangRecommendReport(c) {
    if (!c) return false;
    if (c._meta?.format === 'depth-internal-brief') return true;
    if (c._meta?.format === 'five-section-report') return true;
    if (c._meta?.format === 'recommendation') return true;
    if (c._meta?.version === 'recommend-v8-depth-internal-brief') return true;
    if (c._meta?.version === 'recommend-v7-five-section-report') return true;
    if (c._meta?.version === 'recommend-v6-senior-counselor') return true;
    if (c._meta?.version === 'recommend-v5-hongniang-strategy') return true;
    if (c._meta?.version === 'recommend-v4-hongniang') return true;
    if (c.survival_consistency || c.subconscious_contract || c.negative_tension || c.consultant_strategy) return true;
    if (c.core_attraction?.content || c.dimension_breakdown || c.stage_evolution) return true;
    if (c.first_meet_forecast?.content) return true;
    return !!(c.coach_advice?.how_to_introduce && (c.core_reason || []).length);
  }

  function renderEvidenceTags(sources, esc) {
    const list = dedupeTextList(sources || [], 6);
    if (!list.length) return '';
    return `<div class="mq-hn-evidence-row">${list.map((t) =>
      `<span class="mq-hn-evidence-tag">${esc(t)}</span>`
    ).join('')}</div>`;
  }

  function renderBriefField(label, text, esc) {
    const body = String(text || '').trim();
    return `<div class="mq-hn-kv mq-hn-kv--wide">
      <span>${esc(label)}</span>
      ${body
        ? renderLeadParagraphs(body, esc, 'mq-hn-lead mq-hn-lead--dim')
        : '<p class="mq-hn-lead mq-hn-lead--dim mq-hn-lead--empty">资料未覆盖，待补全</p>'}
    </div>`;
  }

  function renderDepthInternalBrief(dr, esc, ruleScore) {
    const c = getConsultantReport(dr) || {};
    const survival = c.survival_consistency || {};
    const contract = c.subconscious_contract || {};
    const tension = c.negative_tension || {};
    const strategy = c.consultant_strategy || {};
    const matchIndex = c.match_index_10 ?? strategy.match_index ?? c._meta?.match_index_10;
    const qualitative = c.relation_qualitative || strategy.relation_qualitative || c._meta?.relation_qualitative || '';
    const aiIndex = c._meta?.ai_match_index ?? c.recommend_score;
    const ruleHint = c._meta?.rule_score != null ? c._meta.rule_score : ruleScore;
    const verdict = c.overall_match_verdict || '';

    return `<section class="mq-hongniang-report mq-hongniang-report--v8">
      <header class="mq-hn-head">
        <span class="mq-copilot-ai-tag">婚恋匹配深度内参</span>
        <span class="mq-hn-head-hint">四段全量输出 · 禁止折叠省略</span>
      </header>

      <section class="mq-hn-block mq-hn-block--index">
        <h4 class="mq-hn-title"><span class="mq-hn-num">决</span>撮合定性总览</h4>
        <div class="mq-hn-index-row">
          <div class="mq-hn-index-score">
            <span class="mq-hn-index-num">${esc(String(matchIndex ?? '—'))}</span>
            <span class="mq-hn-index-unit">/10</span>
          </div>
          <div class="mq-hn-index-meta">
            <p class="mq-hn-index-label">真实撮合指数（长期稳定性）</p>
            ${qualitative ? `<p class="mq-hn-qualitative">${esc(humanizeAiText(qualitative))}</p>` : ''}
            ${verdict ? `<p class="mq-hn-verdict">${esc(humanizeAiText(verdict))}</p>` : ''}
            <p class="mq-hn-head-hint">映射指数 ${esc(String(aiIndex ?? '—'))} · 规则分 ${esc(String(ruleHint ?? '—'))}（仅参考，不复述）</p>
          </div>
        </div>
      </section>

      <section class="mq-hn-block mq-hn-block--survival">
        <h4 class="mq-hn-title"><span class="mq-hn-num">①</span>${esc(survival.title || '核心生存逻辑匹配度')}</h4>
        <div class="mq-hn-grid">
          ${renderBriefField('金钱权力分配', survival.money_power_mode, esc)}
          ${renderBriefField('社会上升动力同频', survival.social_mobility_sync, esc)}
          ${renderBriefField('总述（含压力测试）', survival.content, esc)}
        </div>
        ${renderEvidenceTags(survival.evidence_sources, esc)}
      </section>

      <section class="mq-hn-block mq-hn-block--contract">
        <h4 class="mq-hn-title"><span class="mq-hn-num">②</span>${esc(contract.title || '隐性心理契约分析')}</h4>
        <div class="mq-hn-grid">
          ${renderBriefField('男方核心缺失', contract.male_core_deficit, esc)}
          ${renderBriefField('女方核心缺失', contract.female_core_deficit, esc)}
          ${renderBriefField('角色原型', contract.role_archetypes, esc)}
          ${renderBriefField('契约总述', contract.content, esc)}
        </div>
        ${renderEvidenceTags(contract.evidence_sources, esc)}
      </section>

      <section class="mq-hn-block mq-hn-block--tension">
        <h4 class="mq-hn-title"><span class="mq-hn-num">③</span>${esc(tension.title || '性格负面张力评估')}</h4>
        <div class="mq-hn-grid">
          ${renderBriefField('致命排斥点', tension.fatal_repulsion, esc)}
          ${renderBriefField('防御机制碰撞', tension.defense_collision, esc)}
          ${renderBriefField('张力总述', tension.content, esc)}
        </div>
        ${renderEvidenceTags(tension.evidence_sources, esc)}
      </section>

      <section class="mq-hn-block mq-hn-block--strategy">
        <h4 class="mq-hn-title"><span class="mq-hn-num">④</span>${esc(strategy.title || '撮合实战决策建议')}</h4>
        <div class="mq-hn-grid">
          ${renderBriefField('真实撮合指数', matchIndex != null ? `${matchIndex}/10` : '', esc)}
          ${renderBriefField('专业定性', qualitative || strategy.relation_qualitative, esc)}
          ${renderBriefField('顾问介入重点', strategy.intervention_focus || c.ultimate_advice, esc)}
          ${renderBriefField('实战路径', strategy.content, esc)}
        </div>
      </section>
    </section>`;
  }

  function renderHongniangRecommendReport(dr, esc, ruleScore) {
    const c = getConsultantReport(dr) || {};
    if (
      c._meta?.format === 'depth-internal-brief'
      || c._meta?.version === 'recommend-v8-depth-internal-brief'
      || c.survival_consistency
      || c.subconscious_contract
      || c.negative_tension
      || c.consultant_strategy
    ) {
      return renderDepthInternalBrief(dr, esc, ruleScore);
    }

    const coach = c.coach_advice || dr.matchAdvice?.coachAdvice || {};
    const attraction = c.core_attraction || {};
    const dims = c.dimension_breakdown || {};
    const stage = c.stage_evolution || {};
    const forecast = c.first_meet_forecast || {};

    const aiIndex = c._meta?.ai_match_index ?? c.recommend_score;
    const ruleHint = c._meta?.rule_score != null ? c._meta.rule_score : ruleScore;
    const verdict = c.overall_match_verdict || '';
    const ultimate = c.ultimate_advice || coach.ultimate_advice || coach.second_date_note || '';

    const attractionText = attraction.content || c.recommend_reason || '';
    const attractionEvidence = dedupeTextList(attraction.evidence_sources || [], 6);

    const dimCards = [
      renderDimCard(dims.survival_logic?.title || '底层硬件匹配度', dims.survival_logic?.content, esc),
      renderDimCard(dims.value_alignment?.title || '价值观与生命愿景', dims.value_alignment?.content, esc),
      renderDimCard(dims.psychological_dynamics?.title || '性格动力学与相处模式', dims.psychological_dynamics?.content, esc),
      renderDimCard(dims.lifestyle_compatibility?.title || '生活审美与细节张力', dims.lifestyle_compatibility?.content, esc),
      renderDimCard(dims.risk_assessment?.title || '核心矛盾预测与避坑指南', dims.risk_assessment?.content, esc),
    ].filter(Boolean);

    const legacyHighlights = !dimCards.length
      ? dedupeTextList([
        ...(c.match_highlights || []),
        ...(c.core_reason || [])
          .filter((r) => /^长期：/.test(String(r.reason || '')))
          .map((r) => String(r.reason).replace(/^长期：/, '')),
      ], 8).filter((t) => !isGenericHighlight(t))
      : [];

    const honeymoon = stage.honeymoon || '';
    const adjustment = stage.adjustment || '';
    const stability = stage.stability || '';
    const stageSummary = stage.content || forecast.content || '';
    const risks = (c.potential_risks || []).slice(0, 3);

    // v7 兼容：五段全部强制展示（空则占位），不允许折叠省略
    const indexBlock = `
      <section class="mq-hn-block mq-hn-block--index">
        <h4 class="mq-hn-title"><span class="mq-hn-num">①</span>综合匹配指数</h4>
        <div class="mq-hn-index-row">
          <div class="mq-hn-index-score">
            <span class="mq-hn-index-num">${esc(String(aiIndex ?? '—'))}</span>
            <span class="mq-hn-index-unit">分</span>
          </div>
          <div class="mq-hn-index-meta">
            <p class="mq-hn-index-label">顾问综合匹配指数（0-100）</p>
            ${verdict ? `<p class="mq-hn-verdict">${esc(humanizeAiText(verdict))}</p>` : '<p class="mq-hn-verdict mq-hn-lead--empty">资料未覆盖，待补全</p>'}
            <p class="mq-hn-head-hint">规则分 ${esc(String(ruleHint ?? '—'))} · 仅供参考，不复述规则分</p>
          </div>
        </div>
      </section>`;

    const attractionBlock = `
      <section class="mq-hn-block mq-hn-block--why">
        <h4 class="mq-hn-title"><span class="mq-hn-num">②</span>核心吸引力点</h4>
        ${attractionText
          ? renderLeadParagraphs(attractionText, esc)
          : '<p class="mq-hn-lead mq-hn-lead--empty">资料未覆盖，待补全</p>'}
        ${attractionEvidence.length ? `<div class="mq-hn-evidence-row">${attractionEvidence.map((t) =>
          `<span class="mq-hn-evidence-tag">${esc(t)}</span>`
        ).join('')}</div>` : ''}
      </section>`;

    const dimBlock = `
      <section class="mq-hn-block mq-hn-block--dims">
        <h4 class="mq-hn-title"><span class="mq-hn-num">③</span>深度维度拆解</h4>
        ${dimCards.length
          ? `<div class="mq-hn-dim-grid">${dimCards.join('')}</div>`
          : `${legacyHighlights.length
            ? `<p class="mq-hn-sub-label">维度要点</p>${renderHongniangChips(legacyHighlights, esc, 'fit')}`
            : '<p class="mq-hn-lead mq-hn-lead--empty">资料未覆盖，待补全</p>'}`}
        ${risks.length ? `<div class="mq-hn-risk-cards mq-hn-risk-cards--inline">
          ${risks.map((r) => {
            const parts = splitRiskParts(r);
            return `<article class="mq-hn-risk-card">
              <strong>${esc(humanizeAiText(r.risk || '风险'))}</strong>
              ${parts.why ? `<p class="mq-hn-risk-why"><em>为什么</em> ${esc(humanizeAiText(parts.why))}</p>` : ''}
              ${parts.manifestation ? `<p class="mq-hn-risk-manifest"><em>可能表现</em> ${esc(humanizeAiText(parts.manifestation))}</p>` : ''}
              ${r.evidence ? `<p class="mq-hn-risk-mit"><em>调和建议</em> ${esc(humanizeAiText(r.evidence))}</p>` : ''}
            </article>`;
          }).join('')}
        </div>` : ''}
      </section>`;

    const stageBlock = `
      <section class="mq-hn-block mq-hn-block--forecast">
        <h4 class="mq-hn-title"><span class="mq-hn-num">④</span>未来阶段性演变预测</h4>
        ${stageSummary ? renderLeadParagraphs(stageSummary, esc) : ''}
        <div class="mq-hn-stage-grid">
          <article class="mq-hn-stage-card"><span>热恋期 · 约前3个月</span>${honeymoon ? renderLeadParagraphs(honeymoon, esc, 'mq-hn-lead mq-hn-lead--dim') : '<p class="mq-hn-lead mq-hn-lead--dim mq-hn-lead--empty">资料未覆盖，待补全</p>'}</article>
          <article class="mq-hn-stage-card"><span>磨合期 · 约1年</span>${adjustment ? renderLeadParagraphs(adjustment, esc, 'mq-hn-lead mq-hn-lead--dim') : '<p class="mq-hn-lead mq-hn-lead--dim mq-hn-lead--empty">资料未覆盖，待补全</p>'}</article>
          <article class="mq-hn-stage-card"><span>稳定期 · 约3年</span>${stability ? renderLeadParagraphs(stability, esc, 'mq-hn-lead mq-hn-lead--dim') : '<p class="mq-hn-lead mq-hn-lead--dim mq-hn-lead--empty">资料未覆盖，待补全</p>'}</article>
        </div>
      </section>`;

    const adviceBlock = `
      <section class="mq-hn-block mq-hn-block--coach">
        <h4 class="mq-hn-title"><span class="mq-hn-num">⑤</span>顾问终极建议</h4>
        <blockquote class="mq-hn-opening-quote mq-hn-ultimate-quote">
          <span>一句话点醒</span>
          <p>${esc(humanizeAiText(ultimate || '资料未覆盖，待补全'))}</p>
        </blockquote>
      </section>`;

    return `<section class="mq-hongniang-report mq-hongniang-report--v7">
      <header class="mq-hn-head">
        <span class="mq-copilot-ai-tag">资深顾问深度匹配</span>
        <span class="mq-hn-head-hint">历史五段格式 · 全量展示</span>
      </header>
      ${indexBlock}
      ${attractionBlock}
      ${dimBlock}
      ${stageBlock}
      ${adviceBlock}
    </section>`;
  }

  function extractAiVerdict(dr, ruleScore) {
    const ai = dr.decisionAiReport || {};
    const c = getConsultantReport(dr) || ai.consultant_report || ai;
    const stars = c.recommend_stars ?? dr.matchAdvice?.recommendStars;
    const level = c.recommend_level || dr.matchAdvice?.recommendLevel || '';
    const score = c.recommend_score ?? ai.overall_match_score ?? ruleScore;
    const hasVerdict = !!(level || stars != null);
    const starNum = parseInt(stars, 10) || 0;
    const levelClass = starNum >= 4 ? 'mq-consultant-level--high' : starNum >= 3 ? 'mq-consultant-level--mid' : 'mq-consultant-level--low';
    return {
      stars: starNum,
      level,
      score,
      hasVerdict,
      levelClass,
      verdictCls: verdictClass(level, starNum),
    };
  }

  function renderExecutiveSummary(ex, esc) {
    if (!ex) return '';
    return `<section class="mq-copilot-mod mq-copilot-mod-summary">
      <h4>推荐摘要</h4>
      <p class="mq-copilot-headline">${esc(ex.headline || ex.oneLiner || '')}</p>
      <p class="mq-copilot-body">${esc(ex.body || '')}</p>
      <div class="mq-copilot-summary-grid">
        ${ex.whyNow ? `<div><strong>为什么现在</strong><p>${esc(ex.whyNow)}</p></div>` : ''}
        ${ex.biggestOpportunity ? `<div><strong>最大机会</strong><p>${esc(ex.biggestOpportunity)}</p></div>` : ''}
        ${ex.biggestRisk ? `<div><strong>最大风险</strong><p class="warn-text">${esc(ex.biggestRisk)}</p></div>` : ''}
      </div>
    </section>`;
  }

  function buildMetricsFromSuggestion(s) {
    if (!s?.breakdown) return null;
    const bd = s.breakdown;
    const dims = [
      ['婚恋观', bd.relationshipGoalScore],
      ['择偶', bd.prefsScore],
      ['测评', bd.assessmentScore],
      ['价值观', bd.valuesScore],
      ['性格', bd.personalityScore],
      ['生活', bd.lifestyleScore],
    ].filter(([, v]) => v != null)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([label, sc]) => ({ label, score: sc }));
    return {
      score: s.score,
      hardPass: bd.hardPass ?? s.hardPass,
      recommendationLevel: bd.recommendationLevel || s.marriageAnalysis?.recommendationLevel || '',
      dimensions: dims,
    };
  }

  function renderMetricsSummary(dr, score, esc, s) {
    const ms = dr.metricsSummary || (s ? buildMetricsFromSuggestion(s) : null);
    if (!ms) return '';
    const dims = (ms.dimensions || []).map((d) =>
      `<span class="mq-copilot-metric-chip">${esc(d.label)} ${d.score}分</span>`
    ).join('');
    const hardTxt = ms.hardPass === false ? '硬性未达标' : ms.hardPass === true ? '硬性达标' : '';
    return `<section class="mq-copilot-mod mq-copilot-mod-metrics">
      <h4>匹配数据</h4>
      <div class="mq-copilot-metrics-row">
        <span class="mq-copilot-metric-main">综合 ${esc(ms.score ?? score ?? '—')} 分</span>
        ${hardTxt ? `<span class="mq-copilot-metric-tag">${esc(hardTxt)}</span>` : ''}
        ${ms.recommendationLevel ? `<span class="mq-copilot-metric-tag ${verdictClass(ms.recommendationLevel, null)}">${esc(ms.recommendationLevel)}</span>` : ''}
      </div>
      ${dims ? `<div class="mq-copilot-metrics-dims">${dims}</div>` : ''}
    </section>`;
  }

  const ROBOT_RE = /规则匹配分|安排与.*的见面|从现有资料看，同频点|当前最大机会/;

  function composeAdviceFromSuggestion(s) {
    if (!s) return '';
    const dp = s.displayPack || {};
    const reasons = (dp.effectiveReasons || []).filter((r) => r && !ROBOT_RE.test(r) && !/^硬性条件完全满足/.test(r));
    const fit = reasons[0] || dp.highlight || (s.matchSuggestion?.whyRecommended || []).find((r) => !/^硬性条件完全满足/.test(r)) || '';
    const risk = (dp.effectiveRisks || s.matchSuggestion?.redFlags || [])[0] || '';
    const riskTxt = String(risk).replace(/^⚠\s*/, '').replace(/差距较大（[^）]+）/, '风格上有差异');
    const score = s.score;
    if (!fit && !riskTxt) return '';
    if (riskTxt && score >= 68) return `${fit}；牵线时注意：${riskTxt}。`;
    if (riskTxt) return `综合${score}分，${riskTxt}，建议先电话对齐再推进。`;
    return String(fit);
  }

  function pickHumanAdvice(dr, s) {
    const ma = dr.matchAdvice || {};
    const c = getConsultantReport(dr);
    if (c?.first_meet_forecast?.content) return humanizeAiText(String(c.first_meet_forecast.content).trim());
    if (c?.admin_summary) return humanizeAiText(String(c.admin_summary).trim());
    if (c?.recommend_reason) return humanizeAiText(String(c.recommend_reason).trim());
    const coreMain = (c?.core_reason || []).find((r) => r?.reason && !/^互补：|^契合：/.test(String(r.reason)));
    if (coreMain?.reason) return humanizeAiText(String(coreMain.reason).trim());
    if (ma.narrative && !ROBOT_RE.test(ma.narrative)) return humanizeAiText(String(ma.narrative).trim());
    const ex = dr.executiveSummary || {};
    const body = String(ex.humanNarrative || ex.body || '').trim();
    if (body && !ROBOT_RE.test(body)) return body;
    const composed = composeAdviceFromSuggestion(s);
    if (composed) return composed;
    return String(ma.action || ex.oneLiner || ex.headline || '').trim();
  }

  function renderEssentialSummary(ex, esc) {
    if (!ex) return '';
    const headline = String(ex.headline || ex.oneLiner || '').trim();
    const body = String(ex.body || '').trim();
    const showBody = body && body !== headline && !body.startsWith(headline);
    return `<div class="mq-copilot-essential-summary">
      ${headline ? `<p class="mq-copilot-headline">${esc(headline)}</p>` : ''}
      ${showBody ? `<p class="mq-copilot-body">${esc(body)}</p>` : ''}
    </div>`;
  }

  function renderHumanAdviceBlock(dr, esc, s) {
    const text = pickHumanAdvice(dr, s);
    if (!text) return '';
    const aiTag = dr.matchAdvice?.llmGenerated
      ? '<span class="mq-copilot-ai-tag" title="DeepSeek Match Decision AI">AI</span>'
      : '';
    return `<section class="mq-copilot-mod mq-copilot-mod-advice">
      <h4>红娘建议 ${aiTag}</h4>
      <p class="mq-copilot-advice-text">${esc(text)}</p>
    </section>`;
  }

  const SOURCE_LABELS = {
    rule_engine: '规则引擎',
    assessment: '66题测评',
    ai_portrait: 'AI画像',
    feedback: '历史反馈',
    memory: '长期记忆',
    learning: '学习偏好',
  };

  function humanizeAiText(text) {
    if (!text) return '';
    let s = String(text);
    const repl = [
      [/\bseeker\b/gi, '会员A'],
      [/\bcandidate\b/gi, '会员B'],
      [/\bcommunication_style\b/gi, '沟通风格'],
      [/\battachment_type\b/gi, '依恋类型'],
      [/\bmarriage_plan\b/gi, '婚姻规划'],
      [/\bwant_children\b/gi, '婚育意愿'],
      [/\bconflict_style\b/gi, '冲突处理'],
      [/\bmoney_style\b/gi, '消费观'],
      [/\bhigh\b/gi, '高'],
      [/\bmedium\b/gi, '中'],
      [/\blow\b/gi, '低'],
      [/\b[a-z]+_[a-z0-9_]+\b/g, ''],
    ];
    for (const [re, to] of repl) s = s.replace(re, to);
    return s.replace(/\s{2,}/g, ' ').replace(/[，,]\s*[，,]/g, '，').trim();
  }

  function renderDepthInsights(di, esc) {
    if (!di) return '';
    const blocks = [
      ['人格契合', di.personality_fit],
      ['沟通动态', di.communication_dynamic],
      ['情绪模式', di.emotional_pattern],
      ['价值观叙事', di.value_story],
    ].filter(([, v]) => v && String(v).trim());
    if (!blocks.length) return '';
    return `<div class="mq-decision-ai-block mq-decision-ai-block--depth">
      <h5>深度解读</h5>
      ${blocks.map(([title, body]) =>
        `<p class="mq-decision-ai-depth"><strong>${esc(title)}：</strong>${esc(humanizeAiText(body))}</p>`
      ).join('')}
    </div>`;
  }

  function renderCommunicationBrief(ca, esc) {
    if (!ca || (!ca.initiator && !ca.conflict_style_fit && !(ca.tips || []).length)) return '';
    const tips = (ca.tips || []).slice(0, 2).map((t) => humanizeAiText(t)).filter(Boolean);
    return `<div class="mq-decision-ai-block">
      <h5>相处节奏</h5>
      ${ca.initiator ? `<p class="hint">更可能主动：${esc(humanizeAiText(ca.initiator))}</p>` : ''}
      ${ca.pace ? `<p class="hint">推进节奏：${esc(humanizeAiText(ca.pace))}</p>` : ''}
      ${ca.conflict_style_fit ? `<p class="hint">${esc(humanizeAiText(ca.conflict_style_fit))}</p>` : ''}
      ${tips.length ? `<ul class="mq-decision-ai-questions">${tips.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
    </div>`;
  }

  function renderStarsHtml(n) {
    const c = Math.max(0, Math.min(5, parseInt(n, 10) || 0));
    let html = '';
    for (let i = 0; i < 5; i++) {
      html += i < c
        ? '<span class="mq-star mq-star--on" aria-hidden="true">★</span>'
        : '<span class="mq-star mq-star--off" aria-hidden="true">☆</span>';
    }
    return html;
  }

  function renderHongniangList(items, esc, extraClass) {
    const rows = (items || []).filter(Boolean).map((t) =>
      `<li>${esc(humanizeAiText(String(t)))}</li>`
    ).join('');
    return rows ? `<ul class="mq-hn-list${extraClass ? ` ${extraClass}` : ''}">${rows}</ul>` : '';
  }

  function renderHongniangChips(items, esc, tone) {
    const chips = (items || []).filter(Boolean).slice(0, 6);
    if (!chips.length) return '';
    return `<div class="mq-hn-chips mq-hn-chips--${tone}">${chips.map((t) =>
      `<span class="mq-hn-chip">${esc(humanizeAiText(String(t)))}</span>`
    ).join('')}</div>`;
  }

  function dedupeTextList(items, limit = 8) {
    const seen = new Set();
    const out = [];
    for (const raw of items || []) {
      const t = humanizeAiText(String(raw || '').trim());
      if (!t || t.length < 2 || seen.has(t)) continue;
      seen.add(t);
      out.push(t);
      if (out.length >= limit) break;
    }
    return out;
  }

  function firstSentence(text, maxLen = 120) {
    const t = humanizeAiText(String(text || '').trim());
    if (!t) return '';
    const m = t.match(/^[^。！？!?]+[。！？!?]?/);
    const s = (m ? m[0] : t).trim();
    return s.length > maxLen ? `${s.slice(0, maxLen)}…` : s;
  }

  function splitLeadParagraphs(text) {
    const t = humanizeAiText(String(text || '').trim());
    if (!t) return [];
    return t.split(/(?<=[。！？!?])\s*/).map((p) => p.trim()).filter((p) => p.length >= 6);
  }

  function renderLeadParagraphs(text, esc, cls = 'mq-hn-lead') {
    const parts = splitLeadParagraphs(text);
    if (!parts.length) return '';
    if (parts.length === 1) return `<p class="${cls}">${esc(parts[0])}</p>`;
    return `<div class="${cls}-stack">${parts.map((p) => `<p class="${cls}">${esc(p)}</p>`).join('')}</div>`;
  }

  function extractOpeningLine(text) {
    const t = String(text || '').trim();
    if (!t) return '';
    const quoted = t.match(/[「『"']([^」』"']{4,})[」』"']/);
    if (quoted) return humanizeAiText(quoted[1].trim());
    const colon = t.match(/[：:]\s*[「『"']([^」』"']+)[」』"']/);
    if (colon) return humanizeAiText(colon[1].trim());
    if (t.length <= 80) return humanizeAiText(t);
    return humanizeAiText(t);
  }

  function isGenericHighlight(text) {
    return /^(婚恋观|价值观|共同兴趣|性格互补|生活方式|消费观|家庭观|兴趣一致|择偶|契合度)/.test(String(text || '').trim());
  }

  function splitRiskParts(risk) {
    if (risk?.why_detail) {
      return {
        why: humanizeAiText(String(risk.why_detail).trim()),
        manifestation: humanizeAiText(String(risk.manifestation || '').trim()),
      };
    }
    const manifestation = String(risk?.manifestation || '').trim();
    if (!manifestation) return { why: '', manifestation: '' };
    const parts = manifestation.split(/[；;]/).map((x) => x.trim()).filter(Boolean);
    if (parts.length >= 2) {
      return { why: parts[0], manifestation: parts.slice(1).join('；') };
    }
    return { why: '', manifestation: parts[0] || '' };
  }

  function pickHumanAdviceTeaser(dr, s) {
    const full = pickHumanAdvice(dr, s);
    return firstSentence(full, 110) || full.slice(0, 110);
  }

  function renderDimCard(title, content, esc) {
    const text = String(content || '').trim();
    if (!text) return '';
    return `<article class="mq-hn-dim-card">
      <strong>${esc(title)}</strong>
      ${renderLeadParagraphs(text, esc, 'mq-hn-lead mq-hn-lead--dim')}
    </article>`;
  }

  function renderConsultantReport(dr, esc, ruleScore) {
    const ai = dr.decisionAiReport || {};
    const c = getConsultantReport(dr) || ai.consultant_report || ai;
    if (isHongniangRecommendReport(c)) {
      return renderHongniangRecommendReport(dr, esc, ruleScore);
    }
    if (!c?.admin_summary && !c?.recommend_reason && !c?.core_reason?.length) {
      return renderDecisionAiReportLegacy(dr, esc, ruleScore);
    }

    const stars = c.recommend_stars ?? dr.matchAdvice?.recommendStars ?? 3;
    const level = c.recommend_level || dr.matchAdvice?.recommendLevel || '可尝试';
    const levelClass = stars >= 4 ? 'mq-consultant-level--high' : stars >= 3 ? 'mq-consultant-level--mid' : 'mq-consultant-level--low';
    const verdictCls = verdictClass(level, stars);
    const displayScore = c.recommend_score ?? ai.overall_match_score ?? ruleScore;
    const rp = c.relationship_prediction || dr.matchAdvice?.relationshipPrediction || {};
    const coach = c.coach_advice || dr.matchAdvice?.coachAdvice || {};
    const ds = c.dating_strategy || {};

    const coreList = (c.core_reason || []).slice(0, 5).map((r) =>
      `<li><strong>${esc(humanizeAiText(r.reason))}</strong>${r.evidence ? `<span class="hint"> — ${esc(humanizeAiText(r.evidence))}</span>` : ''}</li>`
    ).join('');

    const attractList = (c.mutual_attraction || []).slice(0, 4).map((m) =>
      `<li>${esc(humanizeAiText(m.point))}${m.target ? `<span class="hint">（${esc(humanizeAiText(m.target))}）</span>` : ''}</li>`
    ).join('');

    const riskList = (c.potential_risks || []).slice(0, 5).map((r) => {
      const lv = r.level || '中';
      const cls = lv === '高' ? 'mq-risk-high' : lv === '低' ? 'mq-risk-low' : 'mq-risk-mid';
      return `<li><span class="mq-risk-badge ${cls}">${esc(lv)}</span> <strong>${esc(humanizeAiText(r.risk))}</strong>${r.manifestation ? `<p class="hint">${esc(humanizeAiText(r.manifestation))}</p>` : ''}</li>`;
    }).join('');

    const chatTips = (ds.chat_tips || []).slice(0, 3).map((t) => `<li>${esc(humanizeAiText(t))}</li>`).join('');
    const avoidTopics = (ds.avoid_topics || []).slice(0, 4).map((t) => `<span class="mq-copilot-tag mq-copilot-tag--warn">${esc(humanizeAiText(t))}</span>`).join('');

    const coachBlock = coach.how_to_introduce || coach.emphasize?.length ? `
      <div class="mq-decision-ai-block mq-decision-ai-block--coach">
        <h5>红娘操作手册</h5>
        ${coach.how_to_introduce ? `<p class="mq-consultant-coach-main">${esc(humanizeAiText(coach.how_to_introduce))}</p>` : ''}
        ${coach.introduce_first ? `<p class="hint">先介绍：${esc(humanizeAiText(coach.introduce_first))}</p>` : ''}
        ${coach.emphasize?.length ? `<p class="hint"><strong>先强调：</strong>${coach.emphasize.map((x) => esc(humanizeAiText(x))).join('；')}</p>` : ''}
        ${coach.do_not_say?.length ? `<p class="hint"><strong>暂不说：</strong>${coach.do_not_say.map((x) => esc(humanizeAiText(x))).join('；')}</p>` : ''}
        ${coach.when_to_push ? `<p class="hint"><strong>何时推进：</strong>${esc(humanizeAiText(coach.when_to_push))}</p>` : ''}
        ${coach.when_not_to_push ? `<p class="hint"><strong>何时暂缓：</strong>${esc(humanizeAiText(coach.when_not_to_push))}</p>` : ''}
        ${coach.observe_after_first?.length ? `<p class="hint"><strong>首见后观察：</strong>${coach.observe_after_first.map((x) => esc(humanizeAiText(x))).join('；')}</p>` : ''}
        ${coach.second_date_note ? `<p class="hint"><strong>二见建议：</strong>${esc(humanizeAiText(coach.second_date_note))}</p>` : ''}
      </div>` : '';

    const metrics = `
      <div class="mq-consultant-metrics">
        ${rp.long_term_prob != null ? `<span title="长期关系概率">长期 ${esc(String(rp.long_term_prob))}%</span>` : ''}
        ${rp.marriage_stability_prob != null ? `<span title="稳定婚姻概率">婚姻 ${esc(String(rp.marriage_stability_prob))}%</span>` : ''}
        ${rp.dating_6m_prob != null ? `<span title="半年恋爱概率">半年 ${esc(String(rp.dating_6m_prob))}%</span>` : ''}
        ${rp.risk_level ? `<span class="mq-consultant-risk-lv">风险 ${esc(rp.risk_level)}</span>` : ''}
        ${rp.worth_priority ? '<span class="mq-consultant-priority">值得重点运营</span>' : ''}
      </div>`;

    return `<section class="mq-decision-ai-report mq-consultant-report">
      <header class="mq-decision-ai-head mq-ai-verdict-hero ${levelClass} ${verdictCls}">
        <div class="mq-ai-verdict-hero-main">
          <span class="mq-consultant-stars" aria-label="${stars}星">${renderStarsHtml(stars)}</span>
          <strong class="mq-consultant-level-text">${esc(level)}</strong>
        </div>
        <span class="mq-consultant-score ${matchScoreBandClass(displayScore)}">${esc(String(displayScore))}<small>分</small></span>
      </header>
      ${c.recommend_reason ? `<p class="mq-consultant-reason">${esc(humanizeAiText(c.recommend_reason))}</p>` : ''}
      ${metrics}
      ${coreList ? `<div class="mq-decision-ai-block"><h5>为什么值得见</h5><ol class="mq-decision-ai-list">${coreList}</ol></div>` : ''}
      ${attractList ? `<div class="mq-decision-ai-block"><h5>相互吸引点</h5><ul class="mq-decision-ai-questions">${attractList}</ul></div>` : ''}
      ${riskList ? `<div class="mq-decision-ai-block mq-decision-ai-block--risk"><h5>潜在风险</h5><ul class="mq-consultant-risks">${riskList}</ul></div>` : ''}
      ${(chatTips || avoidTopics || ds.pacing) ? `<div class="mq-decision-ai-block"><h5>第一次见面</h5>
        ${chatTips ? `<ul class="mq-decision-ai-questions">${chatTips}</ul>` : ''}
        ${ds.pacing ? `<p class="hint">${esc(humanizeAiText(ds.pacing))}</p>` : ''}
        ${avoidTopics ? `<div class="mq-copilot-tags">${avoidTopics}</div>` : ''}
      </div>` : ''}
      ${coachBlock}
      ${c.admin_summary ? `<p class="mq-consultant-summary hint">${esc(humanizeAiText(c.admin_summary))}</p>` : ''}
    </section>`;
  }

  function renderDecisionAiReportLegacy(dr, esc, ruleScore) {
    const ai = dr.decisionAiReport;
    if (!ai?.summary && !ai?.core_match_points?.length) return '';

    const aiScore = ai.overall_match_score ?? ruleScore;
    const conf = ai.confidence ?? dr.matchAdvice?.confidence;
    const finalRec = ai.final_recommendation || {};
    const relPred = ai.relationship_prediction || {};
    const threeMonth = relPred.three_month_success_prob ?? dr.matchAdvice?.threeMonthProb;
    const recommendMeet = finalRec.recommend_meet ?? dr.matchAdvice?.recommendMeet;
    const meetLabel = recommendMeet === false ? '暂不建议见面' : recommendMeet === true ? '建议安排见面' : '待红娘确认';
    const meetClass = recommendMeet === false ? 'mq-decision-ai-meet--no' : recommendMeet === true ? 'mq-decision-ai-meet--yes' : 'mq-decision-ai-meet--maybe';

    const reasons = (ai.core_match_points || []).slice(0, 5);
    const risks = (ai.potential_risks || []).slice(0, 5);
    const hongniang = (ai.hongniang_focus || dr.matchAdvice?.hongniangFocus || []).slice(0, 5);
    const firstDate = (ai.first_date_suggestions || []).slice(0, 4);
    const sources = (ai.analysis_sources || dr.matchAdvice?.analysisSources || [])
      .map((k) => SOURCE_LABELS[k] || k);

    const reasonList = reasons.length
      ? `<ol class="mq-decision-ai-list">${reasons.map((r) =>
        `<li><strong>${esc(humanizeAiText(r.point || r))}</strong>${r.evidence ? `<span class="hint"> — ${esc(humanizeAiText(r.evidence))}</span>` : ''}</li>`
      ).join('')}</ol>`
      : '';

    const riskList = risks.length
      ? `<ol class="mq-decision-ai-list mq-decision-ai-list--risk">${risks.map((r) =>
        `<li><strong>${esc(humanizeAiText(r.risk || r))}</strong>${r.confirm_before_meet ? ' <em class="hint">（见面前需确认）</em>' : ''}${r.evidence ? `<span class="hint"> — ${esc(humanizeAiText(r.evidence))}</span>` : ''}</li>`
      ).join('')}</ol>`
      : '';

    const hongniangList = hongniang.length
      ? `<ul class="mq-decision-ai-questions">${hongniang.map((q) => `<li>${esc(humanizeAiText(q))}</li>`).join('')}</ul>`
      : '';

    const firstDateTags = firstDate.length
      ? `<div class="mq-copilot-tags">${firstDate.map((t) => `<span class="mq-copilot-tag">${esc(humanizeAiText(t))}</span>`).join('')}</div>`
      : '';

    const longTermRisk = humanizeAiText(relPred.long_term_risk || '');
    const whoInvests = humanizeAiText(relPred.who_invests_faster || '');
    const whoWithdraw = humanizeAiText(relPred.who_may_withdraw || '');
    const depthBlock = renderDepthInsights(ai.depth_insights, esc);
    const commBlock = renderCommunicationBrief(ai.communication_analysis, esc);

    return `<section class="mq-decision-ai-report">
      <header class="mq-decision-ai-head">
        <div class="mq-decision-ai-scores">
          <span class="mq-decision-ai-score ${matchScoreBandClass(aiScore)}" title="AI综合匹配分">AI ${esc(String(aiScore))} 分</span>
          ${conf != null ? `<span class="mq-decision-ai-conf" title="分析可信度">可信度 ${esc(String(conf))}%</span>` : ''}
          ${threeMonth != null ? `<span class="mq-decision-ai-prob" title="未来3个月成功概率">3月成功率 ${esc(String(threeMonth))}%</span>` : ''}
        </div>
        <span class="mq-decision-ai-meet ${meetClass}">${esc(meetLabel)}</span>
      </header>

      ${depthBlock}
      ${reasonList ? `<div class="mq-decision-ai-block"><h5>推荐理由</h5>${reasonList}</div>` : ''}
      ${riskList ? `<div class="mq-decision-ai-block mq-decision-ai-block--risk"><h5>风险提醒</h5>${riskList}</div>` : ''}
      ${commBlock}
      ${hongniangList ? `<div class="mq-decision-ai-block"><h5>红娘重点确认</h5>${hongniangList}</div>` : ''}
      ${firstDateTags ? `<div class="mq-decision-ai-block"><h5>第一次见面建议</h5>${firstDateTags}</div>` : ''}

      ${(longTermRisk || whoInvests || whoWithdraw) ? `<div class="mq-decision-ai-block">
        <h5>长期关系预测</h5>
        ${longTermRisk ? `<p class="hint">${esc(longTermRisk)}</p>` : ''}
        ${whoInvests ? `<p class="hint">投入更快：${esc(whoInvests)}</p>` : ''}
        ${whoWithdraw ? `<p class="hint">可能退缩：${esc(whoWithdraw)}</p>` : ''}
      </div>` : ''}

      ${finalRec.primary_action ? `<p class="mq-decision-ai-action hint"><strong>下一步：</strong>${esc(finalRec.primary_action)}</p>` : ''}

      ${sources.length ? `<p class="mq-decision-ai-sources hint">分析依据：${sources.map((s) => esc(s)).join(' · ')}</p>` : ''}
    </section>`;
  }

  function renderDecisionAiReport(dr, esc, ruleScore) {
    return renderConsultantReport(dr, esc, ruleScore);
  }

  function renderTopRisks(risks, esc, max = 2) {
    if (!risks?.length) return '';
    const sorted = [...risks].sort((a, b) => {
      const w = (r) => (r.level === 'high' ? 3 : r.level === 'medium' ? 2 : 1) + (r.operable ? 0.5 : 0);
      return w(b) - w(a);
    }).slice(0, max);
    return `<section class="mq-copilot-mod mq-copilot-mod-risks mq-copilot-mod-risks--compact">
      <h4>需关注</h4>
      <ul class="mq-copilot-risk-list">
        ${sorted.map((r) => `<li class="${riskClass(r.level)}">
          <strong>${esc(r.title)}</strong>
          <p>${esc(r.description || '')}</p>
          ${r.mitigation ? `<p class="hint">化解：${esc(r.mitigation)}</p>` : ''}
        </li>`).join('')}
      </ul>
    </section>`;
  }

  function renderPlaybookEssential(pb, esc) {
    if (!pb?.primaryLabel && !pb?.rationale) return '';
    return `<section class="mq-copilot-mod mq-copilot-mod-playbook mq-copilot-mod-playbook--compact">
      <h4>推进建议</h4>
      ${pb.primaryLabel ? `<p class="mq-copilot-playbook-primary">${esc(pb.primaryLabel)}</p>` : ''}
      ${pb.rationale ? `<p class="hint">${esc(pb.rationale)}</p>` : ''}
    </section>`;
  }

  function renderTimingBrief(timing, esc) {
    if (!timing) return '';
    if (timing.urgency !== 'high' && !timing.recommendNow) return '';
    const window = timing.contactWindow || (timing.recommendNow ? '建议现在推进' : '');
    if (!window) return '';
    return `<p class="mq-copilot-timing-brief hint">${timing.urgency === 'high' ? '⏱ 优先触达 · ' : ''}${esc(window)}</p>`;
  }

  function renderMatchReasonSection(s, esc, opts = {}) {
    if (window.AssessmentView?.renderMatchPageReasonBlocks) {
      const { whyHtml, redHtml } = AssessmentView.renderMatchPageReasonBlocks(s, esc);
      return `${whyHtml || ''}${opts.skipRisks ? '' : (redHtml || '')}`;
    }
    const dp = s.displayPack || {};
    const reasons = (dp.effectiveReasons || []).filter(Boolean).slice(0, 4);
    const risks = opts.skipRisks ? [] : (dp.effectiveRisks || s.matchSuggestion?.redFlags || []).filter(Boolean).slice(0, 3);
    const whyHtml = reasons.length
      ? `<section class="mq-copilot-mod mq-copilot-mod-reasons">
          <h4>推荐理由</h4>
          <ul class="mq-match-essential-list">${reasons.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>
        </section>`
      : '';
    const redHtml = risks.length
      ? `<section class="mq-copilot-mod mq-copilot-mod-risks mq-copilot-mod-risks--compact">
          <h4>需注意</h4>
          <ul class="mq-watch-list">${risks.map((r) => `<li class="warn-text">${esc(r)}</li>`).join('')}</ul>
        </section>`
      : '';
    return `${whyHtml}${redHtml}`;
  }

  function renderPrefOverlapSection(s, esc) {
    const overlaps = s.displayPack?.prefOverlap || [];
    if (!overlaps.length) return '';
    return `<section class="mq-copilot-mod mq-copilot-mod-overlap">
      <h4>双向契合要点</h4>
      <ul class="mq-hint-list">${overlaps.slice(0, 5).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
    </section>`;
  }

  function renderIntroTopicsSection(s, esc) {
    const topics = s.displayPack?.introTopics || s.matchSuggestion?.introTopics || [];
    if (!topics.length) return '';
    return `<section class="mq-copilot-mod mq-copilot-mod-topics">
      <h4>建议破冰话题</h4>
      <div class="mq-copilot-tags">${topics.slice(0, 4).map((t) => `<span class="mq-copilot-tag">${esc(t)}</span>`).join('')}</div>
    </section>`;
  }

  function renderGrowthHitsSection(s, esc) {
    const hits = s.displayPack?.growthHits || [];
    const insight = s.displayPack?.learningInsight;
    if (!hits.length && !insight) return '';
    return `<section class="mq-copilot-mod mq-copilot-mod-growth">
      <h4>成长信号</h4>
      ${insight ? `<p class="hint">${esc(insight)}</p>` : ''}
      ${hits.length ? `<ul class="mq-hint-list">${hits.slice(0, 3).map((h) => `<li>${esc(h)}</li>`).join('')}</ul>` : ''}
    </section>`;
  }

  function renderPracticalMatchData(s, dr, esc, opts = {}) {
    const hasCopilotRisks = (dr.risks || []).length > 0;
    const parts = [
      renderMatchReasonSection(s, esc, { skipRisks: hasCopilotRisks }),
      renderPrefOverlapSection(s, esc),
      renderIntroTopicsSection(s, esc),
      renderGrowthHitsSection(s, esc),
    ];
    if (!opts.full) {
      parts.push(
        renderPlaybookEssential(dr.playbook, esc),
        hasCopilotRisks ? renderTopRisks(dr.risks, esc, 3) : '',
        renderTimingBrief(dr.timing, esc),
        renderHistoricalCases(dr.historicalCases, esc),
        renderDataGaps(dr.dataGaps, esc),
      );
    }
    return parts.filter(Boolean).join('');
  }

  function renderRisks(risks, esc) {
    if (!risks?.length) return '';
    return `<section class="mq-copilot-mod mq-copilot-mod-risks">
      <h4>风险分析</h4>
      <ul class="mq-copilot-risk-list">
        ${risks.map((r) => `<li class="${riskClass(r.level)}">
          <strong>${esc(r.title)}</strong>
          <span class="mq-copilot-risk-level">${esc(r.level || '')}${r.operable ? ' · 可运营化解' : ''}</span>
          <p>${esc(r.description || '')}</p>
          ${r.mitigation ? `<p class="hint">化解：${esc(r.mitigation)}</p>` : ''}
        </li>`).join('')}
      </ul>
    </section>`;
  }

  function renderPlaybook(pb, esc) {
    if (!pb) return '';
    const alts = (pb.alternatives || []).map((a) =>
      `<li>${esc(a.label || a.action)} — ${esc(a.reason || '')}</li>`
    ).join('');
    const dos = (pb.talkingPoints || []).slice(0, 3).map((t) => `<span class="mq-copilot-tag">${esc(t)}</span>`).join('');
    const donts = (pb.doNot || []).map((t) => `<li>${esc(t)}</li>`).join('');
    return `<section class="mq-copilot-mod mq-copilot-mod-playbook">
      <h4>红娘推进建议</h4>
      <p class="mq-copilot-playbook-primary">${esc(pb.primaryLabel || '')}</p>
      <p class="hint">${esc(pb.rationale || '')}</p>
      ${alts ? `<ul class="mq-hint-list">${alts}</ul>` : ''}
      ${dos ? `<div class="mq-copilot-tags">${dos}</div>` : ''}
      ${donts ? `<ul class="mq-watch-list">${donts}</ul>` : ''}
    </section>`;
  }

  function renderDataGaps(gaps, esc) {
    if (!gaps?.length) return '';
    return `<section class="mq-copilot-mod mq-copilot-mod-gaps">
      <h4>需补充信息</h4>
      <ul class="mq-hint-list">
        ${gaps.map((g) => `<li><strong>${esc(g.label || g.field)}</strong>（影响${esc(g.impact || '中')}）
          — ${esc(g.howToCollect || '')}${g.accuracyGain ? ` · 补全后预估 +${esc(g.accuracyGain)}` : ''}</li>`).join('')}
      </ul>
    </section>`;
  }

  function renderProbabilities(probs, esc) {
    if (!probs) return '';
    const items = [
      ['acceptRecommendation', '接受推荐'],
      ['showUp', '赴约概率'],
      ['chatSuccess', '聊天顺畅'],
      ['secondDate', '二次派对'],
      ['longTerm', '长期发展'],
    ];
    const rows = items.filter(([k]) => probs[k]).map(([k, label]) => {
      const p = probs[k];
      const pct = Math.round((p.value || 0) * 100);
      return `<div class="mq-copilot-prob-row">
        <span>${esc(label)}</span>
        <span class="mq-copilot-prob-bar"><i style="width:${pct}%"></i></span>
        <span>${pct}%</span>
      </div>`;
    }).join('');
    if (!rows) return '';
    return `<details class="mq-copilot-mod mq-copilot-mod-probs">
      <summary>成功概率预测（运营参考）</summary>
      ${rows}
    </details>`;
  }

  function renderReasonBreakdown(rows, esc, opts = {}) {
    if (!rows?.length) return '';
    const collapsed = opts.collapsed !== false;
    const fullEvidence = opts.fullEvidence === true;
    const items = rows.map((r) => {
      const scoreTxt = r.score != null ? `${r.score}分` : '—';
      const levelCls = r.level === 'high' ? 'mq-copilot-dim-high'
        : r.level === 'medium' ? 'mq-copilot-dim-mid'
          : r.level === 'insufficient_data' ? 'mq-copilot-dim-gap' : 'mq-copilot-dim-low';
      const ev = (r.evidence || []).slice(0, 2).map((e) => {
        const text = String(e.text || '');
        const shown = fullEvidence ? text : (text.length > 48 ? `${text.slice(0, 48)}…` : text);
        return `<span class="mq-copilot-ev" title="${esc(text)}">${esc(shown)}</span>`;
      }).join('');
      return `<div class="mq-copilot-dim-row ${levelCls}">
        <span class="mq-copilot-dim-label">${esc(r.label || r.dimension)}</span>
        <span class="mq-copilot-dim-score">${esc(scoreTxt)}</span>
        <span class="mq-copilot-dim-reason">${esc(r.reason || '')}</span>
        ${ev ? `<div class="mq-copilot-dim-ev">${ev}</div>` : ''}
      </div>`;
    }).join('');
    const inner = `<div class="mq-copilot-dim-grid">${items}</div>`;
    if (opts.inline) return `<section class="mq-copilot-mod mq-copilot-mod-dims">${inner}</section>`;
    return `<details class="mq-copilot-mod mq-copilot-mod-dims"${collapsed ? '' : ' open'}>
      <summary>九维契合拆解</summary>
      ${inner}
    </details>`;
  }

  function renderTiming(timing, esc) {
    if (!timing) return '';
    const signals = (timing.signals || []).map((s) =>
      `<li><strong>${esc(s.signal || '')}</strong> — ${esc(s.detail || '')}</li>`
    ).join('');
    return `<section class="mq-copilot-mod mq-copilot-mod-timing">
      <h4>推进时机 ${timing.urgency === 'high' ? '<span class="mq-copilot-urgency">优先</span>' : ''}</h4>
      <p class="hint">${esc(timing.contactWindow || '')} · ${timing.recommendNow ? '建议现在推进' : '可暂缓触达'}</p>
      ${signals ? `<ul class="mq-hint-list">${signals}</ul>` : ''}
      ${timing.vsNextWeek ? `<p class="hint mq-copilot-timing-vs">${esc(timing.vsNextWeek)}</p>` : ''}
    </section>`;
  }

  function renderHistoricalCases(hc, esc) {
    if (!hc) return '';
    const rate = hc.successRate != null ? `${Math.round(hc.successRate * 100)}%` : '—';
    const samples = (hc.samples || []).map((s) =>
      `<li>${esc(s.city || '—')} · ${esc(s.ageBand || '')} · ${s.ruleScore}分 · 相似度${s.similarity || '—'}% · <em>${esc(s.outcome || '')}</em></li>`
    ).join('');
    return `<details class="mq-copilot-mod mq-copilot-mod-history">
      <summary>历史相似案例（${hc.similarCount || 0} 条 · 成功率 ${rate}）</summary>
      <p class="hint">${esc(hc.note || '')}</p>
      ${samples ? `<ul class="mq-hint-list">${samples}</ul>` : '<p class="hint">暂无足够样本，红娘反馈将自动沉淀</p>'}
    </details>`;
  }

  function renderOpsSuggestions(ops, esc, cardId) {
    if (!ops?.length) return '';
    const cid = cardId || `ops_${Math.random().toString(36).slice(2, 8)}`;
    const items = ops.map((o, i) =>
      `<li class="mq-copilot-ops-item">
        <label><input type="checkbox" class="mq-copilot-ops-check" data-ops-idx="${i}"> ${esc(o.text || '')}</label>
      </li>`
    ).join('');
    return `<section class="mq-copilot-mod mq-copilot-mod-ops" data-ops-id="${esc(cid)}">
      <div class="mq-copilot-ops-head">
        <h4>运营动作清单</h4>
        <button type="button" class="link-btn mq-copilot-ops-copy" data-ops-copy="${esc(cid)}">复制清单</button>
      </div>
      <ul class="mq-hint-list mq-copilot-ops-list">${items}</ul>
    </section>`;
  }

  function renderModuleFeedbackBar(seekerId, candidateId, reportId, esc) {
    const mods = [
      ['summary', '摘要'],
      ['risks', '风险'],
      ['playbook', '推进'],
      ['timing', '时机'],
    ];
    return `<div class="mq-copilot-mod-feedback" data-seeker="${esc(seekerId)}" data-candidate="${esc(candidateId)}" data-report-id="${esc(reportId || '')}">
      <span class="hint">模块反馈：</span>
      ${mods.map(([k, label]) =>
        `<button type="button" class="link-btn mq-copilot-mod-helpful" data-module="${k}">${esc(label)}👍</button>`
      ).join('')}
    </div>`;
  }

  /* ── Match Detail V3 — 红娘决策页 UI（仅展示层） ── */

  const MD3_FIELD_ORDER = [
    '年龄', '身高', '学历', '收入/单位', '收入', '婚育情况', '婚史', '子女',
    '城市/异地', '地域', '烟酒习惯', '吸烟', '饮酒', '生育意愿', '结婚意愿',
    '住房', '车辆', '单位性质', '性格偏好', '颜值类型', '生活习惯', '兴趣',
  ];

  function md3Clean(v, fb) {
    if (v == null) return fb || '—';
    if (Array.isArray(v)) return v.filter(Boolean).join('、') || (fb || '—');
    const t = String(v).trim();
    return t || (fb || '—');
  }

  function md3StatusFromText(text) {
    const t = String(text || '');
    // 开放偏好优先：绝不能被后面的「待/部分」等宽泛正则误伤
    if (/^(不限|看情况|无也可|开放)$/.test(t.trim()) || /(不限|看情况|无也可|无硬性|开放)/.test(t)) {
      return { key: 'pass', label: '不限', icon: '✔' };
    }
    if (/部分冲突/.test(t)) {
      return { key: 'near', label: '接近', icon: '🟡' };
    }
    if (/不满足|(?:^|[^分])冲突|不符|❌|失败|不通过|否决|不推荐/.test(t)) {
      return { key: 'conflict', label: '冲突', icon: '❌' };
    }
    if (/不确定|待确认|接近|谨慎|🟡|⚠|需确认|磨合|略超|偏离/.test(t)) {
      return { key: 'near', label: '接近', icon: '🟡' };
    }
    if (/满足|符合|通过|一致|达标|✔|✅|无异地|匹配|基本/.test(t)) {
      return { key: 'pass', label: '满足', icon: '✔' };
    }
    if (/未设置|未填写|未填|—/.test(t)) return { key: 'unknown', label: '待确认', icon: '—' };
    return { key: 'unknown', label: '待确认', icon: '—' };
  }

  function md3StatusFromRatio(ratio, status) {
    if (status === 'fail') return { key: 'conflict', label: '冲突', icon: '❌' };
    if (status === 'miss' || status === 'near') return { key: 'near', label: '接近', icon: '🟡' };
    if (status === 'pass') return { key: 'pass', label: '满足', icon: '✔' };
    const n = Number(ratio);
    if (!Number.isFinite(n)) return { key: 'unknown', label: '待确认', icon: '—' };
    if (n >= 72) return { key: 'pass', label: '满足', icon: '✔' };
    if (n >= 50) return { key: 'near', label: '接近', icon: '🟡' };
    return { key: 'conflict', label: '冲突', icon: '❌' };
  }

  function md3StatusWeight(st) {
    return st.key === 'conflict' ? 3 : st.key === 'near' ? 2 : st.key === 'pass' ? 1 : 0;
  }

  function md3StatusChip(st, esc) {
    return `<span class="mq-md3-status mq-md3-status--${st.key}"><span class="mq-md3-status-ico" aria-hidden="true">${st.icon}</span>${esc(st.label)}</span>`;
  }

  function md3ToTags(items, max = 8) {
    const out = [];
    const seen = new Set();
    (items || []).forEach((item) => {
      String(item || '').split(/[；;。\n]/).forEach((part) => {
        const t = part.replace(/^[-*⚠\s]+/, '').trim();
        if (!t || t.length > 48 || seen.has(t)) return;
        seen.add(t);
        out.push(t);
      });
    });
    return out.slice(0, max);
  }

  function md3TagRow(label, tags, tone, esc) {
    if (!tags.length) return '';
    return `<div class="mq-md3-tag-group mq-md3-tag-group--${tone}">
      <span class="mq-md3-tag-group-label">${esc(label)}</span>
      <div class="mq-md3-tags">${tags.map((t) => `<span class="mq-md3-tag">${esc(t)}</span>`).join('')}</div>
    </div>`;
  }

  function md3DisplayLevel(level, stars) {
    const t = String(level || '');
    if (/非常/.test(t) || stars >= 5) return '强烈推荐';
    if (/建议|值得|推荐/.test(t) && !/谨慎|暂不|可尝试/.test(t)) return stars >= 4 ? '强烈推荐' : '推荐';
    if (/暂不建议|不推荐/.test(t) || stars === 1) return '不推荐';
    if (/谨慎|可尝试/.test(t) || stars === 3 || stars === 2) return '谨慎';
    return t || '一般';
  }

  /** 见面建议与展示等级同源，避免「谨慎」与「建议安排见面」并存 */
  function md3MeetAdvice(dr, s) {
    const ai = dr.decisionAiReport || {};
    const c = getConsultantReport(dr) || ai.consultant_report || ai;
    const level = c.recommend_level || dr.matchAdvice?.recommendLevel || s.displayPack?.recommendationLevel || '';
    const stars = Number(c.recommend_stars || ai.recommend_stars || 0) || 0;
    const display = md3DisplayLevel(level, stars);
    if (display === '不推荐') return { key: 'no', label: '暂不建议见面' };
    if (display === '谨慎') return { key: 'caution', label: '谨慎安排见面' };
    if (display === '强烈推荐' || display === '推荐') return { key: 'yes', label: '建议安排见面' };
    // 无明确等级时再回退 final_recommendation，且不把「可尝试」当成建议见面
    const finalRec = ai.final_recommendation || {};
    if (finalRec.recommend_meet === false) return { key: 'no', label: '暂不建议见面' };
    if (finalRec.tier === 'cautious' || /谨慎|可尝试/.test(level)) {
      return { key: 'caution', label: '谨慎安排见面' };
    }
    if (finalRec.recommend_meet === true && finalRec.tier !== 'cautious') {
      return { key: 'yes', label: '建议安排见面' };
    }
    return { key: 'maybe', label: '待红娘确认' };
  }

  function md3Confidence(dr, s) {
    const ms = s.matchSuggestion || {};
    const ai = dr.decisionAiReport || {};
    const raw = dr.matchAdvice?.confidence ?? ai.confidence ?? ms.confidence ?? s.displayPack?.confidence;
    if (raw == null || raw === '') return '—';
    if (typeof raw === 'number') return `${Math.round(raw)}%`;
    const n = parseInt(String(raw).replace(/[^\d]/g, ''), 10);
    if (String(raw).includes('%')) return String(raw);
    if (Number.isFinite(n) && n <= 100) return `${n}%`;
    return String(raw);
  }

  function buildCrossMatchRows(seeker, candidate, ms) {
    const hardScreen = ms.hardScreen || {};
    const rowMap = new Map();

    function ensure(item) {
      const key = item || '其他';
      if (!rowMap.has(key)) rowMap.set(key, { item: key });
      return rowMap.get(key);
    }

    (hardScreen.aToBRows || []).forEach((r) => {
      const row = ensure(r.item);
      row.aReq = md3Clean(r.requirement, '未设置');
      row.bActual = md3Clean(r.actual, '未填写');
      row.aStatus = md3StatusFromText(r.satisfied);
    });
    (hardScreen.bToARows || []).forEach((r) => {
      const row = ensure(r.item);
      row.bReq = md3Clean(r.requirement, '未设置');
      row.aActual = md3Clean(r.actual, '未填写');
      row.bStatus = md3StatusFromText(r.satisfied);
    });

    (ms.standardReport?.hardwareComparison?.rows || []).forEach((r) => {
      const row = ensure(r.item || r.dimension);
      if (r.direction === 'aToB') {
        if (!row.aReq || row.aReq === '—') row.aReq = md3Clean(r.requirement, '未设置');
        if (!row.bActual || row.bActual === '—') row.bActual = md3Clean(r.actual, '未填写');
        row.aStatus = row.aStatus || md3StatusFromText(r.result || r.satisfied);
      } else if (r.direction === 'bToA') {
        if (!row.bReq || row.bReq === '—') row.bReq = md3Clean(r.requirement, '未设置');
        if (!row.aActual || row.aActual === '—') row.aActual = md3Clean(r.actual, '未填写');
        row.bStatus = row.bStatus || md3StatusFromText(r.result || r.satisfied);
      }
    });

    const prefFB = ms.scoreBreakdown?.prefFieldBreakdown || {};
    Object.values(prefFB).forEach((f) => {
      const row = ensure(f.label);
      row.aStatus = row.aStatus || md3StatusFromRatio(f.seekerToCandidate, f.status);
      row.bStatus = row.bStatus || md3StatusFromRatio(f.candidateToSeeker, f.status);
    });

    (ms.standardReport?.hardChecks || []).forEach((r) => {
      const row = ensure(r.dimension);
      if (!row.aActual || row.aActual === '—') row.aActual = md3Clean(r.memberA);
      if (!row.bActual || row.bActual === '—') row.bActual = md3Clean(r.memberB);
      const st = md3StatusFromText(r.matched);
      if (!row.aStatus) row.aStatus = st;
      if (!row.bStatus) row.bStatus = st;
    });

    const rows = [...rowMap.values()].filter((r) =>
      (r.aReq && r.aReq !== '—') || (r.bReq && r.bReq !== '—')
      || (r.aActual && r.aActual !== '—') || (r.bActual && r.bActual !== '—')
    );

    rows.sort((a, b) => {
      const wa = Math.max(md3StatusWeight(a.aStatus || {}), md3StatusWeight(a.bStatus || {}));
      const wb = Math.max(md3StatusWeight(b.aStatus || {}), md3StatusWeight(b.bStatus || {}));
      if (wb !== wa) return wb - wa;
      const ia = MD3_FIELD_ORDER.findIndex((x) => a.item.includes(x) || x.includes(a.item));
      const ib = MD3_FIELD_ORDER.findIndex((x) => b.item.includes(x) || x.includes(b.item));
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });
    return rows;
  }

  function collectMutualSatisfaction(seeker, candidate, ms) {
    const bid = ms.scoreBreakdown?.bidirectionalPrefs || {};
    const prefFB = ms.scoreBreakdown?.prefFieldBreakdown || {};
    const nameA = seeker?.profile?.name || '会员 A';
    const nameB = candidate?.profile?.name || '会员 B';
    const aMet = [];
    const aMiss = [];
    const bMet = [];
    const bMiss = [];

    Object.values(prefFB).forEach((f) => {
      const label = f.label || '项';
      const aRatio = f.seekerToCandidate;
      const bRatio = f.candidateToSeeker;
      if (aRatio != null) {
        if (aRatio >= 65) aMet.push(label);
        else if (aRatio < 50) aMiss.push(label);
      }
      if (bRatio != null) {
        if (bRatio >= 65) bMet.push(label);
        else if (bRatio < 50) bMiss.push(label);
      }
    });

    md3ToTags(ms.whyRecommended || [], 12).forEach((t) => {
      if (/符合|达标|满足|契合/.test(t) && t.includes(nameB)) aMet.push(t.slice(0, 20));
      if (/符合|达标|满足|契合/.test(t) && t.includes(nameA)) bMet.push(t.slice(0, 20));
    });
    md3ToTags(ms.redFlags || [], 8).forEach((t) => {
      if (/不符|冲突|不满足|⚠/.test(t)) {
        if (t.includes(nameB) || t.includes('择偶')) aMiss.push(t.slice(0, 24));
        if (t.includes(nameA)) bMiss.push(t.slice(0, 24));
      }
    });

    const dedupe = (arr) => [...new Set(arr)].slice(0, 8);
    const aRate = bid.seekerToCandidate ?? null;
    const bRate = bid.candidateToSeeker ?? null;
    const overall = bid.harmonic
      ?? (aRate != null && bRate != null ? Math.round((aRate + bRate) / 2) : null);

    return {
      nameA,
      nameB,
      aRate,
      bRate,
      overall,
      aMet: dedupe(aMet),
      aMiss: dedupe(aMiss),
      bMet: dedupe(bMet),
      bMiss: dedupe(bMiss),
    };
  }

  function collectAiTagSets(dr, s) {
    const ms = s.matchSuggestion || {};
    const dp = s.displayPack || {};
    const ai = dr.decisionAiReport || {};
    const c = getConsultantReport(dr) || ai.consultant_report || ai;
    const ds = c.dating_strategy || {};
    const coach = c.coach_advice || dr.matchAdvice?.coachAdvice || {};

    const reasons = md3ToTags([
      ...(c.core_reason || []).map((r) => r.reason),
      c.recommend_reason,
      ...(dp.effectiveReasons || []),
      ...(ms.whyRecommended || []),
      pickHumanAdvice(dr, s),
    ], 8);

    const highlights = md3ToTags([
      ...(c.mutual_attraction || []).map((m) => m.point),
      ...(dp.prefOverlap || []),
      ...(ms.standardReport?.advantages || []),
    ], 8);

    const risks = md3ToTags([
      ...(c.potential_risks || []).map((r) => r.risk),
      ...(dp.effectiveRisks || []),
      ...(ms.redFlags || []),
      ...(dr.risks || []).map((r) => r.title),
    ], 8);

    const comm = md3ToTags([
      ...(ds.chat_tips || []),
      ...(ai.communication_analysis?.tips || []),
      coach.how_to_introduce,
      ...(coach.emphasize || []),
    ], 6);

    const firstMeet = md3ToTags([
      ...(ai.first_date_suggestions || []),
      ...(ds.chat_tips || []).slice(0, 2),
      ds.pacing,
      coach.when_to_push,
    ], 6);

    const dateTypes = md3ToTags([
      ds.date_type,
      ds.venue_type,
      ...(Array.isArray(ds.date_types) ? ds.date_types : []),
      coach.second_date_note,
    ], 4);

    const venues = md3ToTags([
      ds.venue,
      ds.location,
      ...(Array.isArray(ds.venues) ? ds.venues : []),
    ], 4);

    const times = md3ToTags([
      ds.timing,
      ds.best_time,
      dr.timing?.contactWindow,
    ], 4);

    return { reasons, highlights, risks, comm, firstMeet, dateTypes, venues, times };
  }

  function md3ProgressBar(pct, tone) {
    const n = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
    return `<div class="mq-md3-progress mq-md3-progress--${tone}" role="progressbar" aria-valuenow="${n}" aria-valuemin="0" aria-valuemax="100">
      <div class="mq-md3-progress-track"><i style="width:${n}%"></i></div>
      <span class="mq-md3-progress-val">${n}%</span>
    </div>`;
  }

  function renderCrossMatchTable(rows, seekerName, candName, esc) {
    if (!rows.length) {
      return '<p class="mq-md3-empty">暂无交叉比对数据，请补全双方择偶条件后重新生成。</p>';
    }
    const body = rows.map((r) => {
      const aSt = r.aStatus || { key: 'unknown', label: '—', icon: '—' };
      const bSt = r.bStatus || { key: 'unknown', label: '—', icon: '—' };
      return `<tr class="mq-md3-cross-row">
        <th scope="row" class="mq-md3-cross-dim">${esc(r.item)}</th>
        <td class="mq-md3-cross-req">${esc(r.aReq || '—')}</td>
        <td class="mq-md3-cross-act">${esc(r.bActual || '—')}</td>
        <td class="mq-md3-cross-st">${md3StatusChip(aSt, esc)}</td>
        <td class="mq-md3-cross-req">${esc(r.bReq || '—')}</td>
        <td class="mq-md3-cross-act">${esc(r.aActual || '—')}</td>
        <td class="mq-md3-cross-st">${md3StatusChip(bSt, esc)}</td>
      </tr>`;
    }).join('');

    return `<div class="mq-md3-table-wrap">
      <table class="mq-md3-cross-table">
        <thead>
          <tr>
            <th rowspan="2">条件</th>
            <th colspan="3" class="mq-md3-th-dir mq-md3-th-dir--a">${esc(seekerName)} 择偶 → ${esc(candName)} 实际</th>
            <th colspan="3" class="mq-md3-th-dir mq-md3-th-dir--b">${esc(candName)} 择偶 → ${esc(seekerName)} 实际</th>
          </tr>
          <tr>
            <th>要求</th><th>实际</th><th>状态</th>
            <th>要求</th><th>实际</th><th>状态</th>
          </tr>
        </thead>
        <tbody>${body}</tbody>
      </table>
    </div>`;
  }

  function renderCrossMatchPreview(rows, esc, max = 4) {
    const top = [...rows].sort((a, b) => {
      const wa = Math.max(md3StatusWeight(a.aStatus || {}), md3StatusWeight(a.bStatus || {}));
      const wb = Math.max(md3StatusWeight(b.aStatus || {}), md3StatusWeight(b.bStatus || {}));
      return wb - wa;
    }).slice(0, max);
    if (!top.length) return '';
    return `<div class="mq-md3-head-preview">${top.map((r) => {
      const st = r.aStatus?.key === 'conflict' || r.bStatus?.key === 'conflict'
        ? (r.aStatus?.key === 'conflict' ? r.aStatus : r.bStatus)
        : (r.aStatus?.key === 'near' || r.bStatus?.key === 'near'
          ? (r.aStatus?.key === 'near' ? r.aStatus : r.bStatus)
          : (r.aStatus || r.bStatus || { key: 'unknown', icon: '—', label: '—' }));
      return `<span class="mq-md3-preview-chip mq-md3-preview-chip--${st.key}">${esc(r.item)} ${st.icon}</span>`;
    }).join('')}</div>`;
  }

  function renderMutualSatisfactionBlock(sat, esc) {
    const tone = (n) => (n >= 70 ? 'good' : n >= 55 ? 'mid' : 'low');
    const list = (met, miss) => {
      const metHtml = met.length
        ? `<ul class="mq-md3-mini-list mq-md3-mini-list--good">${met.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`
        : '<p class="mq-md3-mini-empty">—</p>';
      const missHtml = miss.length
        ? `<ul class="mq-md3-mini-list mq-md3-mini-list--bad">${miss.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`
        : '<p class="mq-md3-mini-empty">—</p>';
      return `<div class="mq-md3-sat-cols">
        <div><span class="mq-md3-sat-sub">满足项</span>${metHtml}</div>
        <div><span class="mq-md3-sat-sub">未满足项</span>${missHtml}</div>
      </div>`;
    };

    return `<div class="mq-md3-sat-grid">
      <article class="mq-md3-sat-card">
        <header><strong>${esc(sat.nameA)} 满足 ${esc(sat.nameB)} 要求</strong></header>
        ${sat.aRate != null ? md3ProgressBar(sat.aRate, tone(sat.aRate)) : ''}
        ${list(sat.aMet, sat.aMiss)}
      </article>
      <article class="mq-md3-sat-card">
        <header><strong>${esc(sat.nameB)} 满足 ${esc(sat.nameA)} 要求</strong></header>
        ${sat.bRate != null ? md3ProgressBar(sat.bRate, tone(sat.bRate)) : ''}
        ${list(sat.bMet, sat.bMiss)}
      </article>
      <article class="mq-md3-sat-card mq-md3-sat-card--overall">
        <header><strong>双方综合互相满足率</strong></header>
        ${sat.overall != null ? md3ProgressBar(sat.overall, tone(sat.overall)) : '<p class="mq-md3-mini-empty">待生成</p>'}
        ${sat.aRate != null && sat.bRate != null
          ? `<p class="mq-md3-sat-foot hint">${esc(sat.nameA)}→${esc(sat.nameB)} ${sat.aRate}% · ${esc(sat.nameB)}→${esc(sat.nameA)} ${sat.bRate}%</p>`
          : ''}
      </article>
    </div>`;
  }

  function renderProfileAccordionMember(member, side, esc) {
    const p = member?.profile || {};
    const m = member?.match || {};
    const v = member?.values || {};
    const pp = m.partnerPrefs || {};
    const name = p.name || member?.memberId || '—';
    const initial = String(name).trim().slice(0, 1) || '?';
    const assess = member?.assessment;
    const prefs = [
      ['年龄', pp.ageMin != null || pp.ageMax != null ? `${pp.ageMin ?? '—'}-${pp.ageMax ?? '—'}岁` : m.ageRange],
      ['身高', pp.heightMin != null || pp.heightMax != null ? `${pp.heightMin ?? '—'}-${pp.heightMax ?? '—'}cm` : ''],
      ['学历', pp.educationMin],
      ['收入', pp.incomeMin],
      ['婚史', pp.acceptMarital],
      ['子女', pp.acceptPartnerChildren],
      ['城市', pp.cityPreference || md3Clean(pp.preferredCities, '')],
    ].filter(([, val]) => md3Clean(val, '') !== '—');

    const facts = [
      ['年龄', p.age ? `${p.age}岁` : ''],
      ['学历', p.education],
      ['职业', p.occupation],
      ['收入', p.income],
      ['城市', p.city],
      ['婚育', [p.marital, p.children].filter(Boolean).join(' · ')],
      ['目标', m.seekingType],
      ['生育', m.wantChildren],
      ['异地', m.acceptLongDistance],
      ['兴趣', md3Clean(v.hobbies, '')],
      ['生活方式', md3Clean(v.lifestyle, '')],
      ['家庭', md3Clean(v.familyView, '')],
    ].filter(([, val]) => md3Clean(val, '') !== '—');

    const photos = (member?.photos || p.photoUrls || []).slice(0, 4);
    const photoHtml = photos.length
      ? `<div class="mq-md3-photo-row">${photos.map((url) => `<img src="${esc(url)}" alt="" loading="lazy" class="mq-md3-photo">`).join('')}</div>`
      : '';

    const assessHtml = assess?.dimensions
      ? `<div class="mq-md3-assess-chips">${Object.entries(assess.dimensions).slice(0, 6).map(([k, val]) =>
        `<span class="mq-md3-tag mq-md3-tag--neutral">${esc(k)} ${esc(String(val))}</span>`
      ).join('')}</div>`
      : (assess?.report ? '<span class="mq-md3-tag mq-md3-tag--neutral">已完成测评</span>' : '<span class="mq-md3-tag mq-md3-tag--warn">未测评</span>');

    return `<details class="mq-md3-profile-acc">
      <summary>
        <span class="mq-md3-profile-ava" aria-hidden="true">${esc(initial)}</span>
        <span class="mq-md3-profile-name">${esc(name)}</span>
        <span class="mq-md3-profile-meta hint">${esc([p.gender, p.city, p.age ? `${p.age}岁` : ''].filter(Boolean).join(' · '))}</span>
      </summary>
      <div class="mq-md3-profile-body">
        ${photoHtml}
        <div class="mq-md3-kv-grid">${facts.map(([k, val]) =>
          `<div class="mq-md3-kv"><span>${esc(k)}</span><strong>${esc(md3Clean(val))}</strong></div>`
        ).join('')}</div>
        <div class="mq-md3-profile-sub">
          <strong>择偶条件</strong>
          <div class="mq-md3-tags">${prefs.length
            ? prefs.map(([k, val]) => `<span class="mq-md3-tag mq-md3-tag--neutral">${esc(k)}：${esc(md3Clean(val))}</span>`).join('')
            : '<span class="mq-md3-tag mq-md3-tag--warn">未填写</span>'}</div>
        </div>
        <div class="mq-md3-profile-sub">
          <strong>测评结果</strong>
          ${assessHtml}
        </div>
      </div>
    </details>`;
  }

  function getLatestPairFeedback(dr) {
    const hist = dr?.pairFeedbackHistory;
    if (!Array.isArray(hist) || !hist.length) return null;
    return hist[0];
  }

  function pairFeedbackHasDecision(dr, decision) {
    const hist = dr?.pairFeedbackHistory;
    if (!Array.isArray(hist) || !decision) return false;
    return hist.some((fb) => fb?.decision === decision);
  }

  /** 按时间倒序（最新在前）判断某反馈是否仍生效；cancel_pool 会撤销 phone_first */
  function pairFeedbackIsActive(dr, decision) {
    const hist = dr?.pairFeedbackHistory;
    if (!Array.isArray(hist) || !hist.length || !decision) return false;
    if (decision === 'phone_first') {
      for (const fb of hist) {
        const d = fb?.decision;
        if (d === 'cancel_pool') return false;
        if (d === 'phone_first') return true;
      }
      return false;
    }
    for (const fb of hist) {
      if (fb?.decision === decision) return true;
    }
    return false;
  }

  const FEEDBACK_STATUS_BADGES = {
    phone_first: '已入候选池',
    hold: '继续观察',
    arrange_date: '已安排见面',
    reject: '已忽略',
  };

  function renderFeedbackStatusBadge(dr) {
    const hist = dr?.pairFeedbackHistory;
    if (!Array.isArray(hist) || !hist.length) return '';
    const show = [];
    if (pairFeedbackIsActive(dr, 'phone_first')) show.push('phone_first');
    if (pairFeedbackIsActive(dr, 'hold')) show.push('hold');
    if (pairFeedbackIsActive(dr, 'arrange_date')) show.push('arrange_date');
    return show
      .filter((d) => FEEDBACK_STATUS_BADGES[d])
      .map((d) => `<span class="mq-md3-feedback-badge mq-md3-feedback-badge--${d}">${FEEDBACK_STATUS_BADGES[d]}</span>`)
      .join('');
  }

  const FEEDBACK_DONE_LABELS = {
    arrange_date: '已记录 · 安排见面',
    phone_first: '已加入候选池',
    hold: '已标记 · 继续观察',
    reject: '已忽略推荐',
    helpful: '已标记有帮助',
    not_helpful: '已标记无帮助',
  };

  function renderDockActionButton(decision, className, label, dr, esc) {
    const safeEsc = esc || defaultEsc;
    const taken = decision === 'phone_first'
      ? pairFeedbackIsActive(dr, decision)
      : pairFeedbackHasDecision(dr, decision);
    if (taken && (decision === 'hold' || decision === 'phone_first')) return '';
    if (taken) {
      const text = FEEDBACK_DONE_LABELS[decision] || label;
      return `<button type="button" class="${className} mq-copilot-act" data-decision="${decision}" disabled>${safeEsc(text)}</button>`;
    }
    return `<button type="button" class="${className} mq-copilot-act" data-decision="${decision}">${safeEsc(label)}</button>`;
  }

  function renderHistoryTimeline(dr, s, esc) {
    const hc = dr.historicalCases;
    const notes = s.matchSuggestion?.matchmakerNotes;
    const items = [];

    (dr.pairFeedbackHistory || []).forEach((fb) => {
      const when = fb.createdAt
        ? new Date(fb.createdAt).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
        : '红娘反馈';
      items.push({
        time: when,
        text: fb.label || fb.decision || '已记录反馈',
      });
    });

    if (hc?.similarCount != null) {
      items.push({
        time: '相似案例',
        text: `历史相似推荐 ${hc.similarCount} 条${hc.successRate != null ? ` · 成功率 ${Math.round(hc.successRate * 100)}%` : ''}`,
      });
    }
    (hc?.samples || []).slice(0, 4).forEach((sample) => {
      items.push({
        time: sample.outcome || '案例',
        text: `${sample.city || '—'} · ${sample.ageBand || ''} · ${sample.ruleScore || '—'}分 · ${sample.outcome || ''}`,
      });
    });
    if (notes) items.push({ time: '红娘备注', text: notes });
    if (s.displayPack?.learningInsight) {
      items.push({ time: '系统洞察', text: s.displayPack.learningInsight });
    }

    if (!items.length) {
      return '<p class="mq-md3-empty">暂无历史推荐、见面或反馈记录。</p>';
    }
    return `<ol class="mq-md3-timeline">${items.map((it) =>
      `<li><time>${esc(it.time)}</time><p>${esc(it.text)}</p></li>`
    ).join('')}</ol>`;
  }

  function renderMatchDetailDock(seekerId, candidateId, reportId, rank, esc, dr, opts = {}) {
    const safeEsc = esc || defaultEsc;
    const takenDecisions = (dr?.pairFeedbackHistory || [])
      .map((fb) => fb?.decision)
      .filter(Boolean)
      .join(',');
    const stateAttr = takenDecisions ? ` data-feedback-state="${safeEsc(takenDecisions)}"` : '';
    const baseAttrs = `data-seeker="${safeEsc(seekerId)}" data-candidate="${safeEsc(candidateId)}" data-report-id="${safeEsc(reportId || '')}"${stateAttr}`;

    if (opts.dockMode === 'pool') {
      return `<div class="mq-md3-dock mq-md3-dock--pool mq-copilot-feedback" ${baseAttrs}>
        ${renderDockActionButton('arrange_date', 'btn-primary mq-md3-dock-primary', '安排见面', dr, esc)}
        <button type="button" class="btn-secondary mq-copilot-act mq-copilot-act--cancel-pool" data-decision="cancel_pool">取消候选</button>
      </div>`;
    }

    return `<div class="mq-md3-dock mq-copilot-feedback" ${baseAttrs}>
      ${renderDockActionButton('arrange_date', 'btn-primary mq-md3-dock-primary', '安排见面', dr, esc)}
      ${renderDockActionButton('phone_first', 'btn-secondary', '加入候选池', dr, esc)}
      ${renderDockActionButton('hold', 'btn-secondary', '继续观察', dr, esc)}
      ${renderDockActionButton('reject', 'btn-secondary', '忽略推荐', dr, esc)}
      <button type="button" class="btn-secondary mq-md3-dock-scroll" data-md3-scroll="#mqMd3FullReport-${rank}">查看完整报告</button>
    </div>`;
  }

  function renderMatchDetailV3(s, data, dr, rank, esc, opts = {}) {
    const seeker = data?.target || {};
    const candidate = s.member || {};
    const ms = s.matchSuggestion || {};
    const aiVerdict = extractAiVerdict(dr, s.score);
    const levelRaw = aiVerdict.level || ms.recommendationLevel || s.displayPack?.recommendationLevel || '';
    const displayLevel = md3DisplayLevel(levelRaw, aiVerdict.stars);
    const meet = md3MeetAdvice(dr, s);
    const crossRows = buildCrossMatchRows(seeker, candidate, ms);
    const sat = collectMutualSatisfaction(seeker, candidate, ms);
    const seekerName = seeker.profile?.name || '会员 A';
    const candName = candidate.profile?.name || '会员 B';
    const consultant = getConsultantReport(dr);
    const hongniangHtml = isHongniangRecommendReport(consultant)
      ? renderHongniangRecommendReport(dr, esc, s.score)
      : '';
    const heroSummary = hongniangHtml ? '' : pickHumanAdvice(dr, s);
    const heroSummaryHtml = heroSummary
      ? `<p class="mq-md3-hero-summary">${esc(firstSentence(heroSummary, 160))}</p>`
      : '';

    return `<div class="mq-md3" id="mqMd3-${rank}">
      <header class="mq-md3-hero ${verdictClass(levelRaw, aiVerdict.stars)}">
        <div class="mq-md3-hero-top">
          <div class="mq-md3-hero-score ${matchScoreBandClass(s.score)}">
            <span class="mq-md3-hero-score-num">${esc(String(s.score))}</span>
            <span class="mq-md3-hero-score-unit">分</span>
          </div>
          <div class="mq-md3-hero-main">
            <div class="mq-md3-hero-level-row">
              ${aiVerdict.hasVerdict ? `<span class="mq-consultant-stars mq-consultant-stars--head">${renderStarsHtml(aiVerdict.stars)}</span>` : ''}
              <strong class="mq-md3-hero-level">${esc(displayLevel)}</strong>
              <span class="mq-md3-hero-conf">信心 ${esc(md3Confidence(dr, s))}</span>
              ${dr.matchAdvice?.llmGenerated ? '<span class="mq-copilot-ai-tag mq-copilot-ai-tag--head">AI</span>' : ''}
            </div>
            <span class="mq-md3-meet mq-md3-meet--${meet.key}">${esc(meet.label)}</span>
          </div>
        </div>
        ${heroSummaryHtml}
      </header>

      <div class="mq-md3-scroll">
        ${hongniangHtml ? `<details class="mq-md3-panel mq-md3-panel--hongniang" open>
          <summary><span class="mq-md3-panel-ico mq-md3-panel-ico--ai" aria-hidden="true"></span>婚恋匹配深度内参 · 四段全量展示</summary>
          <div class="mq-md3-panel-body">${hongniangHtml}</div>
        </details>` : ''}

        <details class="mq-md3-panel mq-md3-panel--cross">
          <summary><span class="mq-md3-panel-ico mq-md3-panel-ico--cross" aria-hidden="true"></span>双方择偶条件交叉匹配</summary>
          <div class="mq-md3-panel-body">
            ${renderCrossMatchTable(crossRows, seekerName, candName, esc)}
          </div>
        </details>

        <details class="mq-md3-panel mq-md3-panel--sat">
          <summary><span class="mq-md3-panel-ico mq-md3-panel-ico--sat" aria-hidden="true"></span>双方互相满足率</summary>
          <div class="mq-md3-panel-body">${renderMutualSatisfactionBlock(sat, esc)}</div>
        </details>

        ${hongniangHtml ? '' : `<details class="mq-md3-panel mq-md3-panel--ai">
          <summary><span class="mq-md3-panel-ico mq-md3-panel-ico--ai" aria-hidden="true"></span>AI 推荐分析</summary>
          <div class="mq-md3-panel-body mq-md3-ai-cards">
            ${(() => {
              const tags = collectAiTagSets(dr, s);
              return [
                md3TagRow('推荐原因', tags.reasons, 'good', esc),
                md3TagRow('契合点', tags.highlights, 'highlight', esc),
                md3TagRow('风险提醒', tags.risks, 'risk', esc),
                md3TagRow('沟通建议', tags.comm, 'comm', esc),
                md3TagRow('首次见面建议', tags.firstMeet, 'meet', esc),
              ].join('');
            })()}
          </div>
        </details>`}

        <details class="mq-md3-panel mq-md3-panel--profiles">
          <summary><span class="mq-md3-panel-ico mq-md3-panel-ico--profile" aria-hidden="true"></span>双方资料</summary>
          <div class="mq-md3-panel-body mq-md3-profiles">
            ${renderProfileAccordionMember(seeker, 'A', esc)}
            ${renderProfileAccordionMember(candidate, 'B', esc)}
          </div>
        </details>

        <details class="mq-md3-panel mq-md3-panel--history">
          <summary><span class="mq-md3-panel-ico mq-md3-panel-ico--history" aria-hidden="true"></span>历史记录</summary>
          <div class="mq-md3-panel-body">${renderHistoryTimeline(dr, s, esc)}</div>
        </details>
      </div>

      ${renderMatchDetailDock(data.target?.memberId, candidate.memberId, dr.reportId, rank, esc, dr, opts)}
    </div>`;
  }

  function bindMatchDetailV3(root) {
    if (!root) return;
    root.querySelectorAll('.mq-md3-dock-scroll').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const sel = btn.getAttribute('data-md3-scroll');
        const target = sel ? root.querySelector(sel) : null;
        if (target) {
          target.open = true;
          target.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      });
    });
  }

  function renderCandidatePoolRow(s, data, rank, esc, opts = {}) {
    const p = s.member?.profile || {};
    const dr = s.decisionReport || {};
    const name = p.name || s.member?.memberId || '—';
    const candidateId = s.member?.memberId || '';
    const seekerId = data?.target?.memberId || '';
    const meta = [p.gender, p.city, p.age ? `${p.age}岁` : ''].filter(Boolean).join(' · ');
    const isOpen = opts.isOpen === true;
    const aiVerdict = extractAiVerdict(dr, s.score);
    const levelRaw = aiVerdict.level || dr.matchAdvice?.action || dr.decisionLabel || '';
    const displayLevel = md3DisplayLevel(levelRaw, aiVerdict.stars);
    const teaser = pickHumanAdviceTeaser(dr, s);
    const detailRank = rank > 0 ? rank : 9000;

    return `<article class="mq-match-pool-row${isOpen ? ' mq-match-pool-row--open' : ''}" data-candidate-id="${esc(candidateId)}" data-rank="${rank}">
      <div class="mq-match-pool-row-main">
        <div class="mq-match-pool-row-info">
          <strong class="mq-match-pool-row-name">${esc(name)}</strong>
          ${meta ? `<span class="hint mq-match-pool-row-meta">${esc(meta)}</span>` : ''}
          <span class="mq-md3-feedback-badge mq-md3-feedback-badge--phone_first">已入候选池</span>
        </div>
        <div class="mq-match-pool-row-score ${matchScoreBandClass(s.score)}">${s.score}<small>分</small></div>
        <span class="mq-match-pool-row-level hint">${esc(displayLevel)}</span>
        ${teaser && !isOpen ? `<p class="mq-match-pool-row-teaser hint">${esc(teaser)}</p>` : ''}
        <div class="mq-match-pool-row-actions">
          <button type="button" class="btn-primary mq-match-pool-act" data-pool-action="arrange_date" data-seeker="${esc(seekerId)}" data-candidate="${esc(candidateId)}">安排派对</button>
          <button type="button" class="btn-secondary mq-match-pool-act" data-pool-action="view" aria-expanded="${isOpen ? 'true' : 'false'}">${isOpen ? '收起报告' : '查看报告'}</button>
        </div>
      </div>
      ${isOpen ? `<div class="mq-match-pool-row-detail">${renderMatchDetailV3(s, data, dr, detailRank, esc)}</div>` : ''}
    </article>`;
  }

  function renderDecisionCardMatchmaker(s, data, rank, esc, opts = {}) {
    const p = s.member?.profile || {};
    const dr = s.decisionReport || {};
    const name = p.name || s.member?.memberId || '—';
    const meta = [p.gender, p.city, p.age ? `${p.age}岁` : ''].filter(Boolean).join(' · ');
    const rankLabel = s.displayRank != null ? s.displayRank : rank;
    const isTop3 = rank <= 3;
    const isOpen = opts.isOpen === true;

    if (dr.status === 'disabled') {
      return renderDecisionCard(s, data, rank, esc);
    }
    if (dr.status === 'failed') {
      return renderDecisionCard(s, data, rank, esc);
    }

    const tone = toneClass(dr.decisionTone);
    const ms = s.matchSuggestion || {};
    const crossPreview = renderCrossMatchPreview(buildCrossMatchRows(data?.target || {}, s.member || {}, ms), esc);
    const aiVerdict = extractAiVerdict(dr, s.score);
    const decisionLabel = dr.matchAdvice?.action || dr.decisionLabel || '';
    const headDecisionText = aiVerdict.level || decisionLabel;
    const headVerdictCls = aiVerdict.hasVerdict ? aiVerdict.verdictCls : verdictClass(decisionLabel, null);
    const displayLevel = md3DisplayLevel(headDecisionText, aiVerdict.stars);
    const meet = md3MeetAdvice(dr, s);
    const aiSummary = pickHumanAdviceTeaser(dr, s);
    const collapsedPreview = !isOpen && aiSummary
      ? `<span class="mq-copilot-card-preview mq-copilot-card-preview--ai">${esc(aiSummary)}</span>`
      : (!isOpen && crossPreview ? crossPreview : '');
    const aiHead = dr.matchAdvice?.llmGenerated
      ? '<span class="mq-copilot-ai-tag mq-copilot-ai-tag--head">AI</span>'
      : '';

    const feedbackBadge = renderFeedbackStatusBadge(dr);

    return `<article class="mq-copilot-card mq-copilot-card--matchmaker mq-copilot-card--md3 ${tone}${isTop3 ? ' mq-copilot-card-top' : ''}${isOpen ? ' mq-copilot-card-open' : ''}${dr.matchAdvice?.llmGenerated ? ' mq-copilot-card--ai' : ''}" data-rank="${rank}" data-candidate-id="${esc(s.member?.memberId || '')}">
      <button type="button" class="mq-copilot-card-head" aria-expanded="${isOpen ? 'true' : 'false'}" aria-controls="mqCopilotBody-${rank}">
        <span class="mq-copilot-rank">${isTop3 ? `Top ${rankLabel}` : `#${rankLabel}`}</span>
        <div class="mq-copilot-card-title">
          <strong>${esc(name)}</strong>
          ${meta ? `<span class="hint"> · ${esc(meta)}</span>` : ''}
          ${feedbackBadge}
          ${aiHead}
          ${!isOpen && collapsedPreview ? collapsedPreview : ''}
        </div>
        <div class="mq-copilot-card-score ${matchScoreBandClass(s.score)}">${s.score}<small>分</small></div>
        <div class="mq-copilot-card-verdict ${headVerdictCls}">
          ${aiVerdict.hasVerdict ? `<span class="mq-consultant-stars mq-consultant-stars--head">${renderStarsHtml(aiVerdict.stars)}</span>` : ''}
          <span class="mq-copilot-decision-label">${esc(displayLevel)}</span>
          <span class="mq-md3-head-meet mq-md3-meet--${meet.key}">${esc(meet.key === 'yes' ? '建议见面' : meet.key === 'caution' ? '谨慎见面' : meet.key === 'no' ? '暂不见面' : '待确认')}</span>
        </div>
        <span class="mq-copilot-card-chevron" aria-hidden="true"></span>
      </button>
      <div class="mq-copilot-card-body" id="mqCopilotBody-${rank}"${isOpen ? '' : ' hidden'}>
        ${renderMatchDetailV3(s, data, dr, rank, esc, opts)}
      </div>
    </article>`;
  }

  function renderDecisionCardCompact(s, data, rank, esc) {
    const p = s.member?.profile || {};
    const dr = s.decisionReport || {};
    const name = p.name || s.member?.memberId || '—';
    if (dr.status === 'pending' || dr.status === 'disabled' || dr.status === 'failed') {
      return renderDecisionCard(s, data, rank, esc);
    }
    const advice = pickHumanAdvice(dr, s);
    const decisionLabel = dr.matchAdvice?.action || dr.decisionLabel || dr.playbook?.primaryLabel || '';
    const verdictCls = verdictClass(decisionLabel, null);
    return `<article class="mq-copilot-card mq-copilot-card--compact" data-rank="${rank}">
      <header class="mq-copilot-card-head">
        <span class="mq-copilot-rank">#${rank}</span>
        <strong>${esc(name)}</strong>
        <span class="mq-copilot-score">${s.score}<small>分</small></span>
        <span class="mq-copilot-decision-label ${verdictCls}">${esc(decisionLabel)}</span>
      </header>
      <div class="mq-copilot-card-body">
        <p class="mq-copilot-body">${esc(advice || '—')}</p>
      </div>
      ${renderFeedbackBar(data.target?.memberId, s.member?.memberId, dr.reportId, esc)}
    </article>`;
  }

  function renderFeedbackBar(seekerId, candidateId, reportId, esc) {
    return `<div class="mq-copilot-feedback" data-seeker="${esc(seekerId)}" data-candidate="${esc(candidateId)}" data-report-id="${esc(reportId || '')}">
      <button type="button" class="btn-primary mq-copilot-act" data-decision="arrange_date">安排派对</button>
      <button type="button" class="btn-secondary mq-copilot-act" data-decision="phone_first">先电话</button>
      <button type="button" class="btn-secondary mq-copilot-act" data-decision="hold">暂缓</button>
      <button type="button" class="btn-secondary mq-copilot-act" data-decision="reject">不推荐</button>
      <button type="button" class="link-btn mq-copilot-act" data-decision="helpful">有帮助</button>
      <button type="button" class="link-btn mq-copilot-act" data-decision="not_helpful">无帮助</button>
    </div>`;
  }

  function renderDecisionCard(s, data, rank, esc) {
    const p = s.member?.profile || {};
    const dr = s.decisionReport || {};
    const name = p.name || s.member?.memberId || '—';
    const meta = [p.gender, p.city, p.age ? `${p.age}岁` : ''].filter(Boolean).join(' · ');
    const rankLabel = s.displayRank != null ? s.displayRank : rank;
    const isTop3 = rank <= 3;

    if (dr.status === 'pending' || dr.status === 'disabled') {
      const seekerId = data.target?.memberId || '';
      const candidateId = s.member?.memberId || '';
      const asyncBtn = dr.status === 'pending' && dr.async
        ? `<button type="button" class="btn-secondary mq-copilot-load-report" data-seeker="${esc(seekerId)}" data-candidate="${esc(candidateId)}" data-rank="${rank}">生成决策报告</button>`
        : '';
      return `<article class="mq-copilot-card mq-copilot-card--pending" data-rank="${rank}" data-candidate-id="${esc(candidateId)}">
        <div class="mq-copilot-card-head">
          <span class="mq-copilot-rank">#${rankLabel}</span>
          <strong>${esc(name)}</strong>
          <span class="mq-copilot-score">${s.score}<small>分</small></span>
        </div>
        <p class="hint">${dr.status === 'disabled' ? '决策助手未启用' : (dr.message || '报告待生成')}</p>
        ${asyncBtn}
      </article>`;
    }

    if (dr.status === 'failed') {
      return `<article class="mq-copilot-card" data-rank="${rank}">
        <div class="mq-copilot-card-head">
          <span class="mq-copilot-rank">#${rankLabel}</span>
          <strong>${esc(name)}</strong>
          <span class="mq-copilot-score">${s.score}<small>分</small></span>
        </div>
        <p class="error">${esc(dr.error || '报告生成失败')}</p>
      </article>`;
    }

    const tone = toneClass(dr.decisionTone);
    return `<article class="mq-copilot-card ${tone}${isTop3 ? ' mq-copilot-card-top' : ''}" data-rank="${rank}">
      <header class="mq-copilot-card-head">
        <span class="mq-copilot-rank">${isTop3 ? `Top ${rankLabel}` : `#${rankLabel}`}</span>
        <div class="mq-copilot-card-title">
          <strong>${esc(name)}</strong>
          ${meta ? `<span class="hint"> · ${esc(meta)}</span>` : ''}
        </div>
        <div class="mq-copilot-card-score ${matchScoreBandClass(s.score)}">${s.score}<small>分</small></div>
        <span class="mq-copilot-decision-label">${esc(dr.decisionLabel || '')}</span>
      </header>
      <div class="mq-copilot-card-body">
        ${renderExecutiveSummary(dr.executiveSummary, esc)}
        ${renderPracticalMatchData(s, dr, esc, { full: true })}
        ${renderPlaybook(dr.playbook, esc)}
        ${renderRisks(dr.risks, esc)}
        ${renderTiming(dr.timing, esc)}
        ${renderHistoricalCases(dr.historicalCases, esc)}
        ${renderOpsSuggestions(dr.opsSuggestions, esc, `card_${rank}`)}
        ${renderDataGaps(dr.dataGaps, esc)}
        ${renderProbabilities(dr.successProbabilities, esc)}
        ${renderModuleFeedbackBar(data.target?.memberId, s.member?.memberId, dr.reportId, esc)}
      </div>
      ${renderFeedbackBar(data.target?.memberId, s.member?.memberId, dr.reportId, esc)}
    </article>`;
  }

  function renderCopilotBrief(brief, esc) {
    if (!brief) return '';
    const gaps = (brief.globalDataGaps || []).slice(0, 3);
    return `<div class="mq-copilot-brief">
      <p class="mq-copilot-brief-strategy">${esc(brief.strategySummary || '')}</p>
      <p class="hint">${esc(brief.timingWindow || '')}</p>
      ${gaps.length ? `<p class="hint mq-copilot-brief-gaps">数据缺口：${gaps.map((g) => esc(g)).join(' · ')}</p>` : ''}
    </div>`;
  }

  async function loadPendingReport(seekerId, candidateId, cardEl, data, rank, esc, opts = {}) {
    if (!cardEl || cardEl.dataset.loading === '1') return;
    cardEl.dataset.loading = '1';
    const btn = cardEl.querySelector('.mq-copilot-load-report');
    if (btn) {
      btn.disabled = true;
      btn.textContent = '生成中…';
    }
    try {
      const res = await ManageAPI.fetchDecisionReport(seekerId, candidateId, { displayRank: rank });
      const dr = res.decisionReport || {};
      const stub = { ...data, target: data.target };
      const suggestion = (data.suggestions || []).find((x) => x.member?.memberId === candidateId) || {
        score: res.score,
        member: { memberId: candidateId, profile: {} },
        decisionReport: dr,
      };
      suggestion.decisionReport = dr;
      const isOpen = opts.isOpen === true || rank === 1;
      const html = renderDecisionCardMatchmaker(suggestion, stub, rank, esc, { isOpen });
      const wrap = document.createElement('div');
      wrap.innerHTML = html.trim();
      const next = wrap.firstElementChild;
      if (next) cardEl.replaceWith(next);
      return next;
    } catch (e) {
      if (btn) {
        btn.disabled = false;
        btn.textContent = '重试生成';
      }
      cardEl.dataset.loading = '0';
      throw e;
    }
  }

  function bindPendingReports(root, data, esc, onArrangeDate, opts = {}) {
    if (!root || !data?.target?.memberId) return;
    const seekerId = data.target.memberId;
    root.querySelectorAll('.mq-copilot-load-report').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const card = btn.closest('.mq-copilot-card');
        const candidateId = btn.dataset.candidate;
        const rank = parseInt(btn.dataset.rank, 10) || 0;
        try {
          const openRank = typeof opts.getOpenRank === 'function' ? opts.getOpenRank() : 0;
          const isOpen = rank === openRank || (openRank === 0 && rank === 1);
          const next = await loadPendingReport(seekerId, candidateId, card, data, rank, esc, { isOpen });
          if (next) {
            bindCardExtras(next.parentElement || root, onArrangeDate);
            bindCopilotCardFold(next.parentElement || root, opts.onOpenChange);
          }
        } catch (e) {
          alert(e.message || '报告生成失败');
        }
      });
    });

    if (typeof IntersectionObserver === 'undefined') return;
    // 仅手动点击生成，避免滚动/打开页面时自动触发 AI 请求
  }

  function bindOpsChecklist(root) {
    if (!root) return;
    root.querySelectorAll('.mq-copilot-ops-copy').forEach((btn) => {
      btn.addEventListener('click', () => {
        const section = btn.closest('.mq-copilot-mod-ops');
        const lines = [...(section?.querySelectorAll('.mq-copilot-ops-item label') || [])]
          .map((lbl) => {
            const checked = lbl.querySelector('input')?.checked ? '☑' : '☐';
            return `${checked} ${lbl.textContent.trim()}`;
          });
        const text = lines.join('\n');
        if (navigator.clipboard?.writeText) {
          navigator.clipboard.writeText(text).then(() => { btn.textContent = '已复制'; });
        } else {
          prompt('复制运营清单', text);
        }
        setTimeout(() => { btn.textContent = '复制清单'; }, 2000);
      });
    });
  }

  function bindModuleFeedback(root) {
    if (!root) return;
    root.querySelectorAll('.mq-copilot-mod-feedback').forEach((bar) => {
      bar.querySelectorAll('.mq-copilot-mod-helpful').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            await ManageAPI.postDecisionFeedback({
              seekerId: bar.dataset.seeker,
              candidateId: bar.dataset.candidate,
              reportId: bar.dataset.reportId ? parseInt(bar.dataset.reportId, 10) : null,
              decision: 'helpful',
              moduleTags: [btn.dataset.module],
            });
            btn.textContent = `${btn.textContent.replace('👍', '')}✓`;
            btn.disabled = true;
          } catch (e) {
            alert(e.message || '反馈失败');
          }
        });
      });
    });
  }

  function appendPairFeedbackToHistory(bar, decision) {
    const card = bar.closest('.mq-md3, .mq-copilot-card');
    if (!card) return;
    const panel = card.querySelector('.mq-md3-panel--history .mq-md3-panel-body');
    if (!panel) return;
    const label = FEEDBACK_DONE_LABELS[decision] || '已记录';
    const empty = panel.querySelector('.mq-md3-empty');
    if (empty) {
      panel.innerHTML = `<ol class="mq-md3-timeline"><li><time>刚刚</time><p>${label}</p></li></ol>`;
      return;
    }
    const list = panel.querySelector('.mq-md3-timeline');
    if (!list) return;
    const li = document.createElement('li');
    li.innerHTML = `<time>刚刚</time><p></p>`;
    li.querySelector('p').textContent = label;
    list.prepend(li);
  }

  function bindFeedbackActions(root, onArrangeDate) {
    if (!root) return;
    const matchRoot = root.id === 'matchResults' ? root : root.closest('#matchResults');
    if (matchRoot?.dataset?.copilotFeedbackBound === '1') return;
    root.querySelectorAll('.mq-copilot-feedback').forEach((bar) => {
      bar.querySelectorAll('.mq-copilot-act').forEach((btn) => {
        btn.addEventListener('click', async (e) => {
          e.preventDefault();
          e.stopPropagation();
          const decision = btn.dataset.decision;
          const seekerId = bar.dataset.seeker;
          const candidateId = bar.dataset.candidate;
          const reportId = bar.dataset.reportId || null;
          if (decision === 'arrange_date' && onArrangeDate) {
            onArrangeDate(seekerId, candidateId);
            return;
          }
          if (!global.ManageAPI?.postDecisionFeedback) {
            alert('接口未加载，请刷新页面后重试');
            return;
          }
          try {
            await global.ManageAPI.postDecisionFeedback({
              seekerId,
              candidateId,
              reportId: reportId || null,
              decision,
            });
            if (decision === 'hold' || decision === 'phone_first') {
              btn.remove();
            } else {
              btn.textContent = FEEDBACK_DONE_LABELS[decision] || '已记录';
              btn.disabled = true;
            }
            appendPairFeedbackToHistory(bar, decision);
          } catch (e) {
            alert(e.message || '反馈失败');
          }
        });
      });
    });
  }

  function startQueuePolling(root, data, esc, onArrangeDate, opts = {}) {
    if (!root || !data?.target?.memberId || !window.ManageAPI?.fetchCopilotQueue) return;
    const seekerId = data.target.memberId;
    let stopped = false;
    const tick = async () => {
      if (stopped) return;
      const pending = root.querySelectorAll('.mq-copilot-card--pending');
      if (!pending.length) {
        stopped = true;
        return;
      }
      try {
        const st = await ManageAPI.fetchCopilotQueue(seekerId);
        for (const cid of st.ready || []) {
          const card = root.querySelector(`.mq-copilot-card--pending[data-candidate-id="${cid}"]`);
          if (!card || card.dataset.loading === '1') continue;
          const rank = parseInt(card.dataset.rank, 10) || 0;
          const openRank = typeof opts.getOpenRank === 'function' ? opts.getOpenRank() : 0;
          const isOpen = rank === openRank || (openRank === 0 && rank === 1);
          const next = await loadPendingReport(seekerId, cid, card, data, rank, esc, { isOpen });
          if (next) bindCardExtras(next.parentElement || root, onArrangeDate);
          if (next) bindCopilotCardFold(next.parentElement || root, opts.onOpenChange);
        }
      } catch {
        /* ignore poll errors */
      }
    };
    tick();
    const timer = setInterval(() => {
      if (stopped || !root.querySelectorAll('.mq-copilot-card--pending').length) {
        clearInterval(timer);
        stopped = true;
        return;
      }
      tick();
    }, 4500);
  }

  function bindCardExtras(root, onArrangeDate) {
    bindFeedbackActions(root, onArrangeDate);
    bindOpsChecklist(root);
    bindModuleFeedback(root);
    bindMatchDetailV3(root);
  }

  function bindCopilotCardFold(root, onOpenChange) {
    if (!root) return;
    root.querySelectorAll('.mq-copilot-card--matchmaker .mq-copilot-card-head').forEach((head) => {
      head.addEventListener('click', (e) => {
        if (e.target.closest('.mq-copilot-feedback, .mq-md3-dock, .mq-copilot-act, a, button:not(.mq-copilot-card-head)')) return;
        const card = head.closest('.mq-copilot-card--matchmaker');
        if (!card) return;
        const rank = parseInt(card.dataset.rank, 10) || 0;
        const willOpen = !card.classList.contains('mq-copilot-card-open');
        root.querySelectorAll('.mq-copilot-card--matchmaker').forEach((c) => {
          c.classList.remove('mq-copilot-card-open');
          const body = c.querySelector('.mq-copilot-card-body');
          const h = c.querySelector('.mq-copilot-card-head');
          if (body) body.hidden = true;
          if (h) h.setAttribute('aria-expanded', 'false');
        });
        if (willOpen) {
          card.classList.add('mq-copilot-card-open');
          const body = card.querySelector('.mq-copilot-card-body');
          if (body) body.hidden = false;
          head.setAttribute('aria-expanded', 'true');
          if (typeof onOpenChange === 'function') onOpenChange(rank);
          requestAnimationFrame(() => {
            card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          });
        } else if (typeof onOpenChange === 'function') {
          onOpenChange(0);
        }
      });
    });
  }

  global.MatchCopilot = {
    renderDecisionCard,
    renderDecisionCardMatchmaker,
    renderDecisionCardCompact,
    renderCandidatePoolRow,
    renderCopilotBrief,
    getLatestPairFeedback,
    pairFeedbackHasDecision,
    pairFeedbackIsActive,
    renderFeedbackStatusBadge,
    bindMatchDetailV3,
    bindFeedbackActions,
    bindCardExtras,
    bindCopilotCardFold,
    bindPendingReports,
    loadPendingReport,
    startQueuePolling,
    appendPairFeedbackToHistory,
  };
})(typeof window !== 'undefined' ? window : global);
