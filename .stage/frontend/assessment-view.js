/**
 * Shared customer-facing assessment result blocks (admin drawer + member-assessment).
 * Customer view uses「煤球社交报告」layout; admin drawer keeps legacy fields.
 */
(function (global) {
  const RADAR_ORDER = [
    'romantic', 'pragmatic', 'independent', 'familyOriented',
    'adventurous', 'stable', 'communicative', 'traditional',
  ];

  const DIM_ORDER = [
    ...RADAR_ORDER,
    'emotionalStability', 'empathy', 'optimism', 'conscientiousness',
    'socialEnergy', 'valueIntegrity',
  ];

  const DIMENSION_GROUPS = [];

  const DEFAULT_DIMENSION_LABELS = {
    romantic: '浪漫感性',
    pragmatic: '务实理性',
    independent: '独立自主',
    familyOriented: '安稳归属',
    adventurous: '新鲜感',
    stable: '稳定求安',
    communicative: '沟通表达',
    traditional: '传统保守',
    emotionalStability: '情绪稳定',
    empathy: '柔软感知',
    optimism: '积极乐观',
    conscientiousness: '责任心',
    socialEnergy: '社交能量',
    valueIntegrity: '价值坚守',
  };

  function defaultEsc(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function levelFromScore(score) {
    if (score >= 75) return '高';
    if (score >= 58) return '偏高';
    if (score >= 42) return '中等';
    if (score >= 25) return '偏低';
    return '低';
  }

  function profileRowMap(profile, dims, labels) {
    const map = {};
    if (profile && profile.length) {
      profile.forEach((d) => { map[d.key] = d; });
    }
    DIM_ORDER.filter((k) => dims[k] != null).forEach((k) => {
      if (!map[k]) {
        map[k] = {
          key: k,
          label: labels[k] || k,
          score: dims[k],
          level: levelFromScore(dims[k]),
          interpretation: '',
        };
      }
    });
    return map;
  }

  function renderDimProfile(profile, dims, dimensionLabels, esc, opts = {}) {
    const labels = dimensionLabels || DEFAULT_DIMENSION_LABELS;
    const customer = opts.customer !== false;
    const rowMap = profileRowMap(profile, dims, labels);
    const groups = opts.grouped ? DIMENSION_GROUPS : [{ label: '', dims: DIM_ORDER }];
    return groups.map((group) => {
      const rows = group.dims
        .filter((k) => rowMap[k])
        .map((k) => rowMap[k]);
      if (!rows.length) return '';
      const body = rows.map((d) => `
        <div class="mq-dim-bar-row">
          <div class="mq-dim-bar">
            <span>${esc(d.label)}</span>
            <div class="mq-dim-track"><div class="mq-dim-fill" style="width:${d.score}%"></div></div>
            <small>${customer ? esc(d.level) : `${d.score}·${esc(d.level)}`}</small>
          </div>
          ${d.interpretation && !customer ? `<p class="mq-dim-interpret">${esc(d.interpretation)}</p>` : ''}
        </div>`).join('');
      if (!group.label) return body;
      return `<div class="mq-dim-group">
        <h4 class="mq-dim-group-title">${esc(group.label)}</h4>
        ${body}
      </div>`;
    }).join('');
  }

  function buildHighlightTags(assessment, esc) {
    const report = assessment.report || {};
    const highlights = report.highlights || [];
    if (highlights.length) {
      return highlights.map((h) =>
        `<span class="mq-tag-mini on">${esc(h.label)} · ${esc(h.level)}</span>`
      ).join('');
    }
    const a = assessment.analysis || {};
    return (a.highlights || []).map((t) => {
      const cleaned = String(t).replace(/\d+/g, '').replace(/[()（）]/g, '').trim();
      return `<span class="mq-tag-mini on">${esc(cleaned || t)}</span>`;
    }).join('');
  }

  function renderProfileHighlights(synthesis, esc) {
    const items = synthesis?.profileHighlights || [];
    if (!items.length) return '';
    return `<div class="mq-assess-profile-cards">${items.map((item) => `
      <div class="mq-assess-profile-card">
        <span class="mq-assess-profile-card-label">${esc(item.label)}</span>
        <p class="mq-assess-profile-card-value">${esc(item.value)}</p>
      </div>`).join('')}</div>`;
  }

  function renderProfileEchoes(synthesis, esc) {
    const echoes = (synthesis?.profileEchoes || []).filter((e) => e.insight);
    if (!echoes.length) return '';
    return `<div class="mq-assess-result-block mq-assess-echo-block">
      <h3>登记与测评 · 彼此印证</h3>
      <div class="mq-assess-echo-list">${echoes.map((e) => `
        <div class="mq-assess-echo">
          <span class="mq-assess-echo-label">${esc(e.label)}</span>
          <p class="mq-assess-copy">${esc(e.insight)}</p>
        </div>`).join('')}</div>
    </div>`;
  }

  function renderMeiqiuFortune(fortune, esc) {
    const f = fortune;
    if (!f?.verse) return '';
    return `<section class="mq-social-fortune" aria-label="煤球小玄学">
      <p class="mq-social-fortune-kicker">${esc(f.headline || '煤球小玄学 · 随手一签')}</p>
      <p class="mq-social-fortune-verse">${esc(f.verse)}</p>
      ${f.luckyCharm ? `<p class="mq-social-fortune-charm">${esc(f.luckyCharm)}</p>` : ''}
      ${f.footnote ? `<p class="mq-social-fortune-foot">${esc(f.footnote)}</p>` : ''}
    </section>`;
  }

  function renderSocialSection(title, bodyHtml, extraClass) {
    if (!bodyHtml) return '';
    return `<section class="mq-social-section ${extraClass || ''}">
      <h3 class="mq-social-section-title">${title}</h3>
      ${bodyHtml}
    </section>`;
  }

  function hasDim(dimensions, key) {
    return Number.isFinite(Number(dimensions?.[key]));
  }

  function dimScore(dimensions, key, fallback = 50) {
    return hasDim(dimensions, key) ? Number(dimensions[key]) : fallback;
  }

  function buildSoftTraitTags(dimensions = {}) {
    const tags = [];
    const add = (cond, text) => { if (cond && !tags.includes(text)) tags.push(text); };
    add(dimScore(dimensions, 'empathy') >= 62 || dimScore(dimensions, 'romantic') >= 62, '内心细腻');
    add(dimScore(dimensions, 'familyOriented') >= 62 || dimScore(dimensions, 'stable') >= 62, '很重感情');
    add(dimScore(dimensions, 'stable') >= 62, '渴望安稳陪伴');
    add(dimScore(dimensions, 'independent') >= 64, '需要被尊重边界');
    add(dimScore(dimensions, 'communicative') < 42 || dimScore(dimensions, 'emotionalStability') < 45, '有一点小敏感');
    add(dimScore(dimensions, 'romantic') >= 62, '期待被认真惦记');
    add(dimScore(dimensions, 'valueIntegrity') >= 62, '真诚是底线');
    add(dimScore(dimensions, 'adventurous') >= 62, '喜欢关系里有新鲜空气');
    if (!tags.length) tags.push('慢慢熟悉才会打开', '真诚比套路重要', '舒服比热闹重要');
    return tags.slice(0, 4);
  }

  function buildSoftLead(report, dimensions = {}) {
    const name = String(report?.opening || '').split('，')[0];
    const prefix = name && name.length <= 8 && !name.includes('煤球') && !name.includes('完成') ? `${name}，` : '';
    const tags = buildSoftTraitTags(dimensions);
    const detail = tags.length ? `这份画像里，我先看到的是：${tags.join('、')}。` : '';
    return `${prefix}先不急着给你下定义。${detail}你在感情里不是冷冰冰地筛选人，而是在认真确认：靠近这个人时，自己能不能安心、自在，也能不能被好好接住。`;
  }

  function buildSoftTypeEssence(type, dimensions = {}) {
    const parts = [];
    if (dimScore(dimensions, 'empathy') >= 62 || dimScore(dimensions, 'romantic') >= 62) {
      parts.push('你心里其实有很柔软的一块，会在意语气、细节和对方有没有把你放在心上。很多时候你不一定说出来，但感受会先替你记住。');
    }
    if (dimScore(dimensions, 'familyOriented') >= 62 || dimScore(dimensions, 'stable') >= 62) {
      parts.push('你对感情的期待偏认真：不是要谁立刻给承诺，而是希望相处能稳定一点、真一点，别总让人猜来猜去。');
    }
    if (dimScore(dimensions, 'independent') >= 64) {
      parts.push('你也需要保留自己的节奏。被喜欢当然很好，但如果靠近变成压迫，你会本能地往后退一点。');
    }
    if (dimScore(dimensions, 'communicative') < 42) {
      parts.push('你可能有点慢热，也有点怕自己表达太多会不被珍惜。所以真正懂你的人，不会逼你马上打开，而是让你慢慢放心。');
    } else if (dimScore(dimensions, 'communicative') >= 62) {
      parts.push('你并不怕沟通，怕的是对方不真诚回应。只要对面愿意好好说，你其实很愿意一起把关系修好。');
    }
    if (!parts.length) {
      parts.push(type?.essence || '你不是很好被一句话概括的人。你需要一点感觉，也需要一点踏实；看起来随和，其实心里一直知道什么样的相处会让自己舒服。');
    }
    return parts.slice(0, 3).join('');
  }

  function buildRadarWhisper(dimensions = {}) {
    const d = dimensions || {};
    const paragraphs = [];
    const romantic = dimScore(d, 'romantic');
    const pragmatic = dimScore(d, 'pragmatic');
    const independent = dimScore(d, 'independent');
    const belonging = dimScore(d, 'familyOriented');
    const fresh = dimScore(d, 'adventurous');
    const stable = dimScore(d, 'stable');
    const talk = dimScore(d, 'communicative');
    const commitment = dimScore(d, 'traditional');

    if (romantic >= 62 && pragmatic >= 58) {
      paragraphs.push('心动和落地都要：会被细节打动，也会看对方是否把喜欢放进行动。');
    } else if (romantic >= 62) {
      paragraphs.push('细腻感很亮：语气、回应、氛围都会影响你对关系的判断。');
    } else if (pragmatic >= 62) {
      paragraphs.push('更信行动：说到做到、安排清楚、遇事不逃，会慢慢打动你。');
    }

    if (stable >= 62 && belonging >= 58) {
      paragraphs.push('安定感重要：靠近一个人时，你希望少猜测、多确认、节奏稳定。');
    } else if (fresh >= 62 && stable < 58) {
      paragraphs.push('需要新鲜空气：能一起尝试新事、聊出新话题的人，更容易点亮你。');
    } else if (stable >= 62) {
      paragraphs.push('稳定会加分：不必夸张浪漫，但态度持续、情绪不忽冷忽热很关键。');
    }

    if (independent >= 64 && talk >= 58) {
      paragraphs.push('靠近但不压迫：你需要空间，也需要事情能讲清楚。');
    } else if (independent >= 64) {
      paragraphs.push('边界感清楚：推进太急会让你后退，合适的人会给你呼吸感。');
    } else if (talk >= 62) {
      paragraphs.push('愿意沟通：你怕的不是说开，而是认真表达后没有回应。');
    } else if (talk < 42) {
      paragraphs.push('慢热表达：信任建立后才会说深，太急追问会让你收起来。');
    }

    if (commitment >= 62) {
      paragraphs.push('重视确定性：一直含糊、没有清楚回应，会消耗你的安全感。');
    }

    if (!paragraphs.length) {
      paragraphs.push('整体均衡：你会看感觉，也会看相处；对的人会让你不用演。');
    }

    return paragraphs.slice(0, 3);
  }

  function renderSoftRadar(dimensions, esc) {
    const notes = buildRadarWhisper(dimensions);
    return renderSocialSection('心动雷达怎么读', `
      <div class="mq-social-radar-slot mq-social-radar-slot--open">
        <canvas id="resultRadar" width="280" height="280"></canvas>
        <p class="hint mq-social-radar-hint">越外圈代表该倾向越明显，用来看相处节奏，不是给人贴标签。</p>
      </div>
      <div class="mq-social-radar-read">${notes.map((p) => `<p><span></span>${esc(p)}</p>`).join('')}</div>
    `, 'mq-social-section--spectrum mq-social-section--soft-radar');
  }

  function buildHeartfeltSections(report, dimensions = {}) {
    const d = dimensions || {};
    const type = report?.meiqiuType || {};
    const sections = [];

    const values = [];
    if (dimScore(d, 'familyOriented') >= 64) {
      values.push('你会把一段关系看得比较认真。不是刚认识就急着谈以后，而是你心里会默默观察：这个人能不能一起过日子，遇到现实问题时会不会站在同一边。');
    } else if (hasDim(d, 'familyOriented')) {
      values.push('你不太喜欢被“必须怎样”的关系节奏推着走。对你来说，感情要先舒服、先真实，未来感可以有，但最好是在相处里自然长出来。');
    }
    if (dimScore(d, 'pragmatic') >= 62) {
      values.push('你挺看重落地感。漂亮话会让人开心，但真正让你安心的，还是对方有没有行动、有没有计划、能不能把承诺放进日常。');
    } else if (hasDim(d, 'romantic') && dimScore(d, 'romantic') >= 62) {
      values.push('你保留着对心动和细节的敏感。你不是只要形式感，而是希望对方愿意用一点具体的在意，让你知道自己被放在心上。');
    }
    if (dimScore(d, 'traditional') >= 62) {
      values.push('名分、边界、关系的确定性，对你不是束缚，而是一种尊重。你会更欣赏态度清楚、不拿暧昧当魅力的人。');
    } else if (hasDim(d, 'traditional')) {
      values.push('你的观念比较灵活，不太会用固定剧本去框住两个人。只要真诚、尊重、节奏合适，关系可以有自己的长法。');
    }
    sections.push({
      title: '感情里的三观底色',
      paragraphs: values.length ? values.slice(0, 3) : [
        `${type.name || '你'}的感情底色比较均衡：既会看感觉，也会看相处里的真实细节。你不需要被贴标签，更适合在轻松但真诚的互动里慢慢确认。`,
      ],
    });

    const boundaries = [];
    if (dimScore(d, 'valueIntegrity') >= 62) {
      boundaries.push('你的底线感很清楚。欺骗、含糊、说一套做一套，会比普通分歧更消耗你；你能接受磨合，但不太能接受原则被轻轻带过。');
    } else if (hasDim(d, 'valueIntegrity')) {
      boundaries.push('你不喜欢把人简单分成对错两边，很多事愿意听解释、看处境。但这不代表你没有标准，只是你更在意对方是不是诚实面对。');
    }
    if (dimScore(d, 'independent') >= 64) {
      boundaries.push('你需要自己的空间，也会尊重对方的空间。太密集的控制和追问，容易让你好感降温；被信任，反而会让你更愿意靠近。');
    } else if (hasDim(d, 'independent')) {
      boundaries.push('陪伴感对你很重要。你会希望对方在关键时刻别缺席，哪怕不说太多，稳定地在，也会让你心里踏实很多。');
    }
    if (dimScore(d, 'emotionalStability') >= 62) {
      boundaries.push('冲突里你更吃“好好说话”这一套。你可以面对问题，但不喜欢情绪压人、冷暴力或突然失联。');
    }
    sections.push({
      title: '底线和安全感',
      paragraphs: boundaries.length ? boundaries.slice(0, 3) : [
        '你真正要的安全感，不是对方时时刻刻证明什么，而是相处起来不悬、不猜、不被消耗。把话说真，把事做稳，对你就很重要。',
      ],
    });

    const relation = [];
    if (dimScore(d, 'communicative') >= 62) {
      relation.push('你在关系里偏愿意沟通，心里有事不太想憋成谜题。你欣赏能接住话、也愿意把真实想法摊开讲的人。');
    } else if (hasDim(d, 'communicative')) {
      relation.push('你可能不是一开始就全盘打开的人。你需要一点确认和耐心，等信任感上来之后，你反而会把很真实的一面交出来。');
    }
    if (dimScore(d, 'empathy') >= 62) {
      relation.push('你很容易感受到气氛和情绪的变化，所以对方一句敷衍、一次忽略，你未必会立刻说，但心里会记得。你需要的是被认真回应。');
    }
    if (dimScore(d, 'stable') >= 62 && dimScore(d, 'adventurous') < 58) {
      relation.push('你更适合稳定、可预期的相处。不是不喜欢惊喜，而是惊喜最好建立在靠谱之上，别用忽冷忽热来制造刺激。');
    } else if (dimScore(d, 'adventurous') >= 62) {
      relation.push('你也需要关系里有一点新鲜感。一起尝试新东西、聊新话题，会比每天复制粘贴式问候更能点亮你。');
    }
    sections.push({
      title: '相处时你会怎样靠近',
      paragraphs: relation.length ? relation.slice(0, 3) : [
        report?.relateStyle || '你的靠近不是表演型的热闹，而是看对方能不能让你放松。舒服、有回应、节奏不拧巴，你就会慢慢变得柔软。',
      ],
    });

    const partner = [];
    if (type.pairHint) partner.push(`你更容易被这样的人打动：${type.pairHint.replace(/，?最容易和你同频$/, '')}。`);
    if (dimScore(d, 'familyOriented') >= 64) {
      partner.push('如果对方也愿意认真聊未来、愿意把关系放进生活规划里，你会更容易产生长期信任。');
    }
    if (dimScore(d, 'romantic') >= 62 && dimScore(d, 'pragmatic') >= 58) {
      partner.push('你会被“有温度也有行动”的人吸引。只会浪漫但不落地，或者只讲现实却没有情绪照顾，都不太够。');
    } else if (dimScore(d, 'romantic') >= 62) {
      partner.push('你吃真诚表达和细节照顾。对方不一定要夸张浪漫，但要愿意让你感到被惦记。');
    } else if (dimScore(d, 'pragmatic') >= 62) {
      partner.push('你更看重靠谱感。说到做到、安排清楚、遇事不逃，会比一时的甜言蜜语更打动你。');
    }
    if (dimScore(d, 'communicative') < 42) {
      partner.push('别选太爱逼问、太急着推进的人。愿意给你时间、但态度稳定的人，才更容易让你放下防备。');
    } else if (dimScore(d, 'communicative') >= 62) {
      partner.push('能把问题讲开、愿意复盘和修复的人，会让你觉得这段关系有继续往前的可能。');
    }
    sections.push({
      title: '你会和谁更同频',
      paragraphs: partner.length ? partner.slice(0, 4) : [
        '适合你的人，不一定最会制造热闹，但一定要真诚、稳定、愿意回应。你不是难靠近，只是不想把时间交给让自己反复内耗的人。',
      ],
    });

    return sections;
  }

  function renderHeartfeltSections(sections, esc) {
    return (sections || []).slice(0, 3).map((section) => renderSocialSection(
      section.title,
      `<div class="mq-social-point-list">${(section.paragraphs || []).slice(0, 2).map((p) => `<p><span></span>${esc(p)}</p>`).join('')}</div>`,
      'mq-social-section--deep-read'
    )).join('');
  }

  function buildSocialStateGuide(dimensions = {}, report = {}) {
    const d = dimensions || {};
    const type = report?.meiqiuType || {};
    const socialEnergy = dimScore(d, 'socialEnergy');
    const empathy = dimScore(d, 'empathy');
    const talk = dimScore(d, 'communicative');
    const stable = dimScore(d, 'stable');
    const independent = dimScore(d, 'independent');
    const romantic = dimScore(d, 'romantic');
    const pragmatic = dimScore(d, 'pragmatic');
    const integrity = dimScore(d, 'valueIntegrity');
    const fresh = dimScore(d, 'adventurous');

    const state = socialEnergy >= 62
      ? '你在社交里不缺存在感，适合从轻松话题切入，再慢慢看对方是否真诚稳定。'
      : socialEnergy < 42
        ? '你更适合低压力社交：少一点尬聊和表演感，多一点舒服、真实、可停顿的交流。'
        : '你的社交状态比较自然，不需要强行热场；有回应、有分寸的互动，会让你好感更快升温。';

    const charm = empathy >= 62 || romantic >= 62
      ? '你的优势是感受力强，能捕捉细节，也容易让认真回应你的人感到被看见。'
      : pragmatic >= 62 || stable >= 62
        ? '你的优势是稳定、靠谱、不浮夸，适合用行动感和真诚感建立吸引。'
        : type.tagline || '你的优势不是某一种人设，而是相处起来不拧巴，真实感比较强。';

    const method = talk >= 62
      ? '聊天时可以多用“具体感受 + 一个小问题”，既表达自己，也给对方接话空间。'
      : '聊天不必一次说太满。先确认对方是否尊重你的节奏，再慢慢交换更真实的部分。';

    const selfImprove = independent >= 64
      ? '可以练习在保留边界的同时给出一点明确回应。让对方知道你的节奏，会比单纯后退更容易建立好感。'
      : integrity >= 62
        ? '可以少一点提前防御，多观察对方是否持续行动。把判断交给时间，你会更轻松，也更容易看清人。'
        : talk < 42
          ? '可以尝试把感受说得更具体一点，不必一次讲很多，但一句真实表达，往往比沉默更能推进关系。'
          : '可以把期待说得更清楚一点。你不需要迎合所有人，但清晰表达会帮你更快遇见同频的人。';

    return [
      { tone: 'main', title: '社交中的状态', text: state },
      { tone: 'good', title: '你的吸引力', text: charm },
      { tone: 'guide', title: '互动建议', text: method },
      { tone: 'warn', title: '可以优化的地方', text: selfImprove },
    ];
  }

  function renderSocialStateGuide(dimensions, report, esc) {
    const items = buildSocialStateGuide(dimensions, report);
    return `<section class="mq-qingteng-social-guide">
      <div class="mq-qingteng-social-guide-head">
        <span>Hey Meiqiu Social</span>
        <h3>社交状态分析与指导</h3>
      </div>
      <div class="mq-qingteng-social-guide-grid">
        ${items.map((item) => `<article class="mq-qingteng-social-guide-card ${item.tone}">
          <strong>${esc(item.title)}</strong>
          <p>${esc(item.text)}</p>
        </article>`).join('')}
      </div>
    </section>`;
  }

  function drawRadar(canvas, dimensions, dimensionLabels, radarOrder) {
    if (!canvas || !dimensions) return;
    const labels = dimensionLabels || DEFAULT_DIMENSION_LABELS;
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const r = Math.min(w, h) * 0.36;
    const keys = (radarOrder || RADAR_ORDER).filter((k) => dimensions[k] != null);
    const n = keys.length;
    if (!n) return;

    ctx.clearRect(0, 0, w, h);

    for (let ring = 1; ring <= 4; ring++) {
      ctx.beginPath();
      const rr = (r * ring) / 4;
      for (let i = 0; i <= n; i++) {
        const ang = (Math.PI * 2 * i) / n - Math.PI / 2;
        const x = cx + rr * Math.cos(ang);
        const y = cy + rr * Math.sin(ang);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.strokeStyle = ring === 4 ? '#ccc' : '#eee';
      ctx.stroke();
    }

    ctx.beginPath();
    keys.forEach((k, i) => {
      const val = Math.max(0, Math.min(100, dimensions[k] || 0)) / 100;
      const ang = (Math.PI * 2 * i) / n - Math.PI / 2;
      const x = cx + r * val * Math.cos(ang);
      const y = cy + r * val * Math.sin(ang);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.closePath();
    ctx.fillStyle = 'rgba(255, 196, 0, 0.28)';
    ctx.fill();
    ctx.strokeStyle = '#ffc400';
    ctx.lineWidth = 2;
    ctx.stroke();

    const labelOffset = w <= 220 ? 16 : 20;
    const fontSize = w <= 220 ? 10 : 11;
    ctx.fillStyle = '#666';
    ctx.font = `${fontSize}px sans-serif`;
    ctx.textAlign = 'center';
    keys.forEach((k, i) => {
      const ang = (Math.PI * 2 * i) / n - Math.PI / 2;
      const lx = cx + (r + labelOffset) * Math.cos(ang);
      const ly = cy + (r + labelOffset) * Math.sin(ang);
      const lbl = (labels[k] || k).slice(0, 4);
      ctx.fillText(lbl, lx, ly + (fontSize > 10 ? 4 : 3));
    });
  }

  function paintAssessmentRadar(container, dimensions, dimensionLabels) {
    const root = container || document;
    const canvas = root.querySelector?.('#resultRadar') || document.getElementById('resultRadar');
    if (canvas && dimensions) drawRadar(canvas, dimensions, dimensionLabels);
  }

  function resolveMeiqiuTypeId(id) {
    const map = {
      anchor: 'bedrock',
      'warm-lamp': 'ember',
      clear: 'flint',
      wave: 'tide',
      roam: 'wander',
    };
    return map[id] || id || '';
  }

  function renderMeiqiuQuickMatch(meiqiuType, esc) {
    const items = meiqiuType?.quickMatches || [];
    if (!items.length) return '';
    return `<section class="mq-meiqiu-quick-match" aria-label="煤球速配">
      <h3 class="mq-meiqiu-quick-match-title">煤球速配</h3>
      <p class="mq-meiqiu-quick-match-lead">这些煤球也许适合你：</p>
      <ul class="mq-meiqiu-quick-match-list">
        ${items.map((t) => `<li class="mq-meiqiu-quick-match-item" data-meiqiu-type="${esc(resolveMeiqiuTypeId(t.id))}">
          <span class="mq-qm-emoji" aria-hidden="true">${esc(t.emoji || '🖤')}</span>
          <div class="mq-qm-body">
            <span class="mq-qm-name">${esc(t.name)}</span>
            <span class="mq-qm-en">${esc(t.englishName || '')}</span>
            <span class="mq-qm-code">${esc(t.code || '')}</span>
            <span class="mq-qm-reason">${esc(t.reason || '')}</span>
          </div>
        </li>`).join('')}
      </ul>
    </section>`;
  }

  function renderMeiqiuTypeHero(meiqiuType, esc) {
    const t = meiqiuType;
    if (!t?.name) return '';
    const axes = t.axes;
    const axisHtml = axes
      ? `<div class="mq-mbti-axes" aria-label="煤球四轴">
          ${['energy', 'world', 'heart', 'pace'].map((key) => {
            const axis = axes[key];
            if (!axis) return '';
            const active = axis.pole === axis.right.letter ? 'right' : 'left';
            const extent = Math.abs(axis.lean - 50);
            const fillStyle = active === 'right'
              ? `left:50%;width:${extent}%`
              : `left:${50 - extent}%;width:${extent}%`;
            return `<div class="mq-mbti-axis">
              <div class="mq-mbti-axis-labels">
                <span class="${active === 'left' ? 'on' : ''}">${esc(axis.left.label)}<small>${esc(axis.left.hint)}</small></span>
                <span class="${active === 'right' ? 'on' : ''}">${esc(axis.right.label)}<small>${esc(axis.right.hint)}</small></span>
              </div>
              <div class="mq-mbti-bar" role="presentation">
                <div class="mq-mbti-bar-fill" style="${fillStyle}"></div>
                <div class="mq-mbti-bar-mid"></div>
              </div>
            </div>`;
          }).join('')}
        </div>`
      : '';
    const strengths = (t.strengths || []).slice(0, 3);
    const strengthHtml = strengths.length
      ? `<ul class="mq-mbti-strengths">${strengths.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>`
      : '';
    return `<div class="mq-meiqiu-type-hero">
      <div class="mq-mbti-code-wrap">
        ${t.code ? `<span class="mq-mbti-code" title="煤球四轴编码">${esc(t.code)}</span>` : ''}
        <div class="mq-meiqiu-type-emoji" aria-hidden="true">${esc(t.emoji || '🖤')}</div>
      </div>
      <h2 class="mq-meiqiu-type-name">${esc(t.name)}</h2>
      ${t.englishName ? `<p class="mq-meiqiu-type-en">${esc(t.englishName)}</p>` : ''}
      ${t.tagline ? `<p class="mq-meiqiu-type-tagline">${esc(t.tagline)}</p>` : ''}
      ${axisHtml}
      ${t.essence ? `<p class="mq-meiqiu-type-essence">${esc(t.essence)}</p>` : ''}
      ${strengthHtml}
      ${t.blindSpot ? `<p class="mq-mbti-blind"><span>小盲区</span>${esc(t.blindSpot)}</p>` : ''}
      ${renderMeiqiuQuickMatch(t, esc)}
    </div>`;
  }

  const MODULE_VISUAL = {
    mateValues: { icon: '🧭' },
    loveStyle: { icon: '🤝' },
    emotionalBottomLine: { icon: '🛡' },
    socialEnergy: { icon: '⚡' },
    socialState: { icon: '💬' },
    attraction: { icon: '✨' },
    interactionAdvice: { icon: '🔗' },
    growthAreas: { icon: '🌱' },
  };

  function splitModuleSummary(summary) {
    const text = String(summary || '').trim();
    const m = text.match(/^你的(.+?)[是：:]\s*([\s\S]+)$/);
    if (m) return { label: m[1], body: m[2].trim() };
    const m2 = text.match(/^(.+?)[：:]\s*([\s\S]+)$/);
    if (m2 && m2[1].length <= 12) return { label: m2[1], body: m2[2].trim() };
    return { label: '', body: text };
  }

  function cleanModuleText(text) {
    return String(text || '')
      .replace(/^[：:\s]+/, '')
      .replace(/^[^，。；\n]{1,24}[：:]\s*/, '')
      .replace(/([：，、；])。/g, '$1')
      .replace(/[，。]{2,}/g, '。')
      .replace(/。{2,}/g, '。')
      .replace(/，。/g, '。')
      .replace(/。，/g, '，')
      .replace(/^[。，、；：\s]+/, '')
      .trim();
  }

  function moduleLeadBody(mod, parsed) {
    const narrativeKeys = new Set([
      'mateValues', 'emotionalBottomLine', 'loveStyle', 'socialEnergy',
      'socialState', 'attraction', 'interactionAdvice', 'growthAreas',
    ]);
    const raw = narrativeKeys.has(mod.key)
      ? (mod.summary || '')
      : (parsed.body || mod.summary || '');
    const body = cleanModuleText(raw);
    if (!body) return '';
    if (narrativeKeys.has(mod.key)) return body;
    const tips = mod.tips || mod.items || [];
    const sections = mod.sections || [];
    if (sections.length) return '';
    if (tips.length && mod.key !== 'loveStyle' && mod.key !== 'attraction') return '';
    return body;
  }

  function renderModuleCard(mod, idx, esc) {
    const visual = MODULE_VISUAL[mod.key] || { icon: '📋' };
    const parsed = splitModuleSummary(mod.summary);
    const sections = (mod.sections || []);
    const tips = mod.tips || mod.items || [];
    const leadBody = moduleLeadBody(mod, parsed);

    const factsHtml = sections.length
      ? `<div class="mq-module-facts">${sections.map((s) => `
          <div class="mq-module-fact">
            <span class="mq-module-fact-label">${esc(s.label)}</span>
            <p>${esc(s.text)}</p>
          </div>`).join('')}</div>`
      : '';

    const tipsHtml = tips.length
      ? `<div class="mq-module-tips-wrap">
          <ol class="mq-module-tips">${tips.map((t) => `<li>${esc(t)}</li>`).join('')}</ol>
        </div>`
      : '';

    const leadHtml = leadBody
      ? `<div class="mq-module-lead"><p>${esc(leadBody)}</p></div>`
      : '';

    const subtitleHtml = mod.subtitle
      ? `<p class="mq-module-subtitle">${esc(mod.subtitle)}</p>`
      : '';

    return `<section class="mq-module-card mq-module-card--${esc(mod.key || 'mod')}" aria-labelledby="mod-${idx}">
      <header class="mq-module-head">
        <span class="mq-module-icon" aria-hidden="true">${visual.icon}</span>
        <div class="mq-module-head-text">
          <h3 id="mod-${idx}">${esc(mod.title || `模块 ${idx + 1}`)}</h3>
          ${subtitleHtml}
        </div>
        <span class="mq-module-num">${idx + 1}</span>
      </header>
      ${leadHtml}
      ${factsHtml}
      ${tipsHtml}
    </section>`;
  }

  function finiteScores(dimensions, keys) {
    return keys
      .map((key) => Number(dimensions?.[key]))
      .filter((score) => Number.isFinite(score));
  }

  function averageDim(dimensions, keys, fallback = 50) {
    const scores = finiteScores(dimensions, keys);
    if (!scores.length) return fallback;
    return Math.round(scores.reduce((sum, score) => sum + score, 0) / scores.length);
  }

  function scoreLevelText(score) {
    if (score >= 72) return '清晰';
    if (score >= 58) return '偏清晰';
    if (score >= 42) return '均衡';
    if (score >= 28) return '待确认';
    return '需照顾';
  }

  function lowTraitRead(dimensions = {}) {
    const candidates = [
      {
        key: 'emotionalStability',
        label: '内心短板',
        high: '情绪修复力不错，但关系里仍需要稳定回应来维持安心。',
        low: '容易被忽冷忽热牵动，越在意越会反复确认对方态度。',
      },
      {
        key: 'communicative',
        label: '表达节奏',
        high: '愿意把话说开，更适合能复盘、能回应的人。',
        low: '不是不想沟通，而是需要足够安全后才愿意把真实感受说深。',
      },
      {
        key: 'optimism',
        label: '关系信心',
        high: '愿意相信关系会变好，也能给对方一定成长空间。',
        low: '面对不确定时会先做风险预判，需要对方用行动慢慢建立信任。',
      },
      {
        key: 'socialEnergy',
        label: '社交能量',
        high: '关系里可以有热闹和流动感，但仍需要被认真对待。',
        low: '更适合低消耗、慢升温的靠近方式，太密集的互动会累。',
      },
    ].filter((item) => hasDim(dimensions, item.key));

    if (!candidates.length) {
      return {
        label: '内心短板',
        text: '你不是很适合被强行推进，舒服、真诚、可确认的相处，会让你更容易打开。',
        score: 50,
      };
    }

    const lowest = candidates.sort((a, b) => dimScore(dimensions, a.key) - dimScore(dimensions, b.key))[0];
    const score = dimScore(dimensions, lowest.key);
    return {
      label: lowest.label,
      text: score >= 58 ? lowest.high : lowest.low,
      score,
    };
  }

  function buildQingtengCards(dimensions = {}) {
    const valueScore = averageDim(dimensions, ['valueIntegrity', 'pragmatic', 'familyOriented', 'traditional']);
    const relationScore = averageDim(dimensions, ['communicative', 'empathy', 'stable', 'romantic']);
    const boundaryScore = averageDim(dimensions, ['valueIntegrity', 'traditional', 'independent', 'emotionalStability']);
    const lowTrait = lowTraitRead(dimensions);

    const valueText = valueScore >= 62
      ? '精神契合和长期可靠感优先，外在条件会看，但不会替代三观同频。'
      : '不急着用标准框住对方，更在意真实相处后能不能自然合拍。';
    const relationText = relationScore >= 62
      ? '相处里重视回应、照顾与稳定表达，适合能认真接住你情绪的人。'
      : '靠近需要慢一点，不喜欢被过度催促，舒服的节奏比热烈更重要。';
    const boundaryText = boundaryScore >= 62
      ? '原则感比较清楚，暧昧、失信和反复消耗会快速降低你的安全感。'
      : '愿意理解复杂处境，但前提是对方真诚、坦白，不回避核心问题。';

    return [
      { title: '你的生活读解', score: valueScore, text: valueText },
      { title: '靠近方式', score: relationScore, text: relationText },
      { title: '希望你能', score: boundaryScore, text: boundaryText },
      { title: lowTrait.label, score: lowTrait.score, text: lowTrait.text },
    ];
  }

  function renderQingtengCards(dimensions, esc) {
    return `<div class="mq-qingteng-grid">${buildQingtengCards(dimensions).map((card) => `
      <section class="mq-qingteng-mini-card">
        <div class="mq-qingteng-mini-head">
          <h3>${esc(card.title)}</h3>
          <span>${esc(scoreLevelText(card.score))}</span>
        </div>
        <p>${esc(card.text)}</p>
      </section>`).join('')}</div>`;
  }

  function firstReadableParagraphs(sections, max = 2) {
    const paragraphs = [];
    (sections || []).forEach((section) => {
      (section.paragraphs || []).forEach((p) => {
        if (p && paragraphs.length < max) paragraphs.push(p);
      });
    });
    return paragraphs;
  }

  function renderQingtengDeepRead(title, paragraphs, esc) {
    const clean = (paragraphs || []).filter(Boolean).slice(0, 2).map((p) => {
      const text = String(p).replace(/\s+/g, ' ').trim();
      return text.length > 92 ? `${text.slice(0, 92)}…` : text;
    });
    if (!clean.length) return '';
    return `<section class="mq-qingteng-deep">
      <h3><span></span>${esc(title)}</h3>
      <div class="mq-qingteng-copy">${clean.map((p) => `<p>${esc(p)}</p>`).join('')}</div>
    </section>`;
  }

  function renderQingtengClosing(report, dimensions, esc) {
    const type = report?.meiqiuType || {};
    const isStable = dimScore(dimensions, 'stable') >= 62;
    const isWarm = dimScore(dimensions, 'empathy') >= 62 || dimScore(dimensions, 'romantic') >= 62;
    const tone = isStable
      ? '你不是慢热难懂，而是更愿意把真心交给稳定、尊重、说到做到的人。'
      : isWarm
        ? '你的细腻和真诚很珍贵，不需要压低期待；合适的人会认真接住你的感受。'
        : '不用把自己调成别人喜欢的样子，保持真实、清楚、舒服，你的吸引力会更稳定。';
    const action = dimScore(dimensions, 'communicative') >= 62
      ? '今日社交关键词：真诚表达，轻松推进。'
      : '今日社交关键词：慢慢打开，给出一点回应。';
    const charm = type.motto || report?.meiqiuFortune?.verse || '你值得被认真认识，也值得被温柔介绍给同频的人。';
    return `<section class="mq-qingteng-note">
      <div class="mq-qingteng-note-badge">靠谱签</div>
      <p>${esc(charm)}</p>
      <strong>${esc(tone)}</strong>
      <small>${esc(action)}</small>
    </section>`;
  }

  function buildSocialReportFallback(synthesis, assessment) {
    const a = assessment.analysis || {};
    const report = assessment.report || {};
    const meiqiuType = assessment.meiqiuType
      || synthesis?.meiqiuType
      || synthesis?.socialReport?.meiqiuType
      || report?.meiqiuType
      || null;
    const persona = synthesis?.personalityType || {};
    return {
      title: '煤球社交报告',
      subtitle: '',
      opening: '',
      meiqiuType: meiqiuType || {
        name: persona.title || '同频煤球',
        tagline: persona.tagline || '',
        emoji: '🖤',
        motto: '',
        essence: '',
        pairHint: '',
      },
      typeLabel: meiqiuType?.name || persona.title || '同频煤球',
      typeDesc: meiqiuType?.tagline || persona.tagline || '',
      typeMotto: meiqiuType?.motto || '',
      typeEssence: meiqiuType?.essence || '',
      socialScene: synthesis?.seenYou || report.personalityBrief || '',
      relateStyle: synthesis?.loveStory || a.loveStyle || '',
      praiseList: synthesis?.uniqueCharm ? [synthesis.uniqueCharm] : [],
      profileReads: (synthesis?.profileEchoes || []).map((e) => ({
        label: e.label,
        read: e.insight,
      })).filter((e) => e.read),
      matchTips: (report.compatibilityHints || []).slice(0, 3),
      meiqiuNote: synthesis?.meiqiuInsight || a.matchAdvice || '',
      spectrumNotes: (report.highlights || []).map((h) => ({
        label: h.label,
        level: h.level,
        note: h.interpretation || '',
      })),
      meiqiuFortune: synthesis?.meiqiuFortune || synthesis?.socialReport?.meiqiuFortune,
    };
  }

  function renderEightModuleReport(assessment, esc, opts = {}) {
    const report = assessment.report || {};
    const analysis = assessment.analysis || {};
    const modules = report.eightModules
      || analysis.eightModules
      || report.moduleReport?.modules
      || analysis.moduleReport?.modules
      || [];
    const warning = report.authenticityWarning || analysis.moduleReport?.authenticityWarning;
    const meiqiuType = assessment.meiqiuType
      || analysis.profileSynthesis?.meiqiuType
      || report.meiqiuType
      || null;

    const metaHtml = opts.showCompletedMeta !== false && assessment.completedAt
      ? `<p class="mq-social-meta mq-qingteng-meta"><span>测评已完成</span>
         <time>${new Date(assessment.completedAt).toLocaleString('zh-CN')}</time></p>`
      : '';

    const warningHtml = warning
      ? `<div class="mq-assess-auth-warning" role="status">${esc(warning)}</div>`
      : '';

    const typeHeroHtml = meiqiuType?.name
      ? `<div class="mq-eight-module-type">${renderMeiqiuTypeHero(meiqiuType, esc)}</div>`
      : '';

    const moduleHtml = modules.map((mod, idx) => renderModuleCard(mod, idx, esc)).join('');

    const typeKey = esc(resolveMeiqiuTypeId(meiqiuType?.id || ''));
    return `<article class="mq-social-report mq-eight-module-report"${typeKey ? ` data-meiqiu-type="${typeKey}"` : ''}>
      ${metaHtml}
      ${typeHeroHtml}
      ${warningHtml}
      <div class="mq-eight-module-list">${moduleHtml}</div>
      <footer class="mq-eight-module-foot">
        <p>仅供同频匹配参考，非心理诊断。</p>
      </footer>
    </article>`;
  }

  function renderSocialReportHtml(report, esc, opts = {}) {
    const r = report;
    const type = r.meiqiuType || {
      name: r.typeLabel,
      tagline: r.typeDesc,
      motto: r.typeMotto,
      essence: r.typeEssence,
      emoji: '🖤',
    };

    const metaHtml = opts.showCompletedMeta !== false && opts.completedAt
      ? `<p class="mq-social-meta mq-qingteng-meta"><span>测评已完成</span>
         <time>${new Date(opts.completedAt).toLocaleString('zh-CN')}</time></p>`
      : '';
    const dimensions = opts.dimensions || {};
    const softLead = buildSoftLead(r, opts.dimensions || {});
    const softEssence = buildSoftTypeEssence(type, opts.dimensions || {});
    const traitTags = buildSoftTraitTags(opts.dimensions || {});
    const traitHtml = traitTags.length
      ? `<div class="mq-assess-tags mq-social-soft-tags">${traitTags.map((tag) => `<span class="mq-tag-mini on">${esc(tag)}</span>`).join('')}</div>`
      : '';
    const deepParagraphs = [softLead, softEssence];
    const typeKey = esc(type.id || type.key || '');

    return `<article class="mq-social-report mq-social-report--qingteng"${typeKey ? ` data-meiqiu-type="${typeKey}"` : ''}>
      ${metaHtml}
      <section class="mq-qingteng-hero">
        <span class="mq-qingteng-pill">人格归属</span>
        <h2>${esc(type.name || r.typeLabel || '同频煤球')}</h2>
        ${type.tagline || type.motto ? `<p>${esc(type.tagline || type.motto)}</p>` : ''}
        ${traitHtml}
      </section>

      ${renderQingtengCards(dimensions, esc)}

      ${renderQingtengDeepRead('真实本心画像', deepParagraphs, esc)}

      ${renderSocialStateGuide(dimensions, { ...r, meiqiuType: type }, esc)}
      ${renderQingtengClosing({ ...r, meiqiuType: type }, dimensions, esc)}
    </article>`;
  }

  function renderPersonaHeader(synthesis, esc) {
    if (!synthesis) return '';
    const persona = synthesis.personalityType;
    const quote = synthesis.profileQuote;
    if (!persona?.title && !quote) return '';
    return `<div class="mq-assess-persona">
      ${persona?.title ? `<div class="mq-assess-persona-badge">
        <span class="mq-assess-persona-type">${esc(persona.title)}</span>
        ${persona.tagline ? `<span class="mq-assess-persona-tagline">${esc(persona.tagline)}</span>` : ''}
      </div>` : ''}
      ${quote ? `<blockquote class="mq-assess-profile-quote">${esc(quote)}</blockquote>` : ''}
    </div>`;
  }

  /**
   * @param {object} assessment - enriched or raw member.assessment
   * @param {{ esc?: Function, showCompletedMeta?: boolean, retakeHref?: string }} opts
   */
  function renderCustomerAssessmentHtml(assessment, opts = {}) {
    const esc = opts.esc || defaultEsc;
    const a = assessment.analysis || {};
    const report = assessment.report || {};
    const modules = report.eightModules || a.eightModules || a.moduleReport?.modules;

    if (modules?.length && !opts.useLegacyLayout) {
      const retakeHtml = opts.retakeHref
        ? `<a class="btn-secondary mq-drawer-assess-retake" href="${esc(opts.retakeHref)}" target="_blank" rel="noopener">重新测评</a>`
        : '';
      return renderEightModuleReport(assessment, esc, opts) + retakeHtml;
    }

    const dims = assessment.dimensions || {};
    const profile = report.dimensionProfile || a.dimensionProfile || [];
    const synthesis = report.profileSynthesis || a.profileSynthesis || null;
    const dimBars = opts.useLegacyLayout
      ? renderDimProfile(profile, dims, DEFAULT_DIMENSION_LABELS, esc, { customer: true, grouped: true })
      : '';

    const socialReport = synthesis?.socialReport || buildSocialReportFallback(synthesis, assessment);

    const retakeHtml = opts.retakeHref
      ? `<a class="btn-secondary mq-drawer-assess-retake" href="${esc(opts.retakeHref)}" target="_blank" rel="noopener">重新测评</a>`
      : '';

    if (opts.useLegacyLayout) {
      const highlightTags = buildHighlightTags(assessment, esc);
      const personaHtml = renderPersonaHeader(synthesis, esc);
      const echoHtml = renderProfileEchoes(synthesis, esc);
      return `
        ${personaHtml}
        ${renderMeiqiuFortune(synthesis?.meiqiuFortune, esc)}
        ${echoHtml}
        <div class="mq-assess-result-block">
          <h3>闪亮特质</h3>
          <div class="mq-assess-tags">${highlightTags}</div>
        </div>
        <div class="mq-assess-result-block">
          <div class="mq-assess-mini-bars">${dimBars}</div>
        </div>
        ${retakeHtml}`;
    }

    return renderSocialReportHtml(socialReport, esc, {
      showCompletedMeta: opts.showCompletedMeta,
      completedAt: assessment.completedAt,
      dimensions: dims,
    }) + retakeHtml;
  }

  function formatInsightPct(n) {
    const x = Number(n);
    if (!Number.isFinite(x)) return '—';
    return `${Math.round(x * 100)}%`;
  }

  function pickSuggestionHighlight(suggestion) {
    const pack = suggestion?.displayPack;
    if (pack?.highlight) return pack.highlight;
    const ms = suggestion?.matchSuggestion || {};
    const why = ms.whyRecommended || [];
    const generic = /^(从现有资料看，)?综合匹配 \d+ 分/;
    const picked = why.find((r) => r && !generic.test(String(r).trim()));
    if (picked) return picked;
    const pref = why.find((r) => /双向择偶|硬性条件|测评契合|价值观|相近|契合|符合|达标/.test(String(r)));
    return pref || why[0] || (suggestion.reasons || []).find((r) => !String(r).startsWith('⚠')) || '';
  }

  function renderPreferenceVectorInsightStrip(data, esc) {
    const pv = data?.preferenceVector?.user_preference_vector || data?.preferenceVector;
    const completeness = data?.profileCompleteness || data?.learningProfileCompleteness;
    const meta = data?.rankingMeta;
    if (!pv && !completeness) return '';

    const dims = pv ? [
      ['沟通', pv.communication],
      ['情绪', pv.emotional_sync],
      ['主动', pv.initiative],
      ['稳定', pv.stability],
      ['吸引', pv.attraction_pattern],
    ].filter(([, v]) => v != null) : [];

    const barsHtml = dims.length
      ? `<div class="mq-insight-pv-bars">${dims.map(([label, v]) => {
        const pct = Math.round(Number(v) * 100);
        return `<span class="mq-insight-pv-item" title="${esc(label)} ${pct}%"><span>${esc(label)}</span><i style="width:${pct}%"></i></span>`;
      }).join('')}</div>`
      : '';

    const metaBits = [];
    if (pv?.confidence != null) metaBits.push(`置信 ${formatInsightPct(pv.confidence)}`);
    if (pv?.volatility != null) metaBits.push(`波动 ${formatInsightPct(pv.volatility)}`);
    if (completeness?.score != null) metaBits.push(`学习画像 ${formatInsightPct(completeness.score)}`);
    if (meta?.reorderedCount > 0) metaBits.push(`顺位微调 ${meta.reorderedCount} 人`);

    return `<div class="mq-insight-pv-strip">
      <strong class="mq-insight-pv-label">学习偏好向量</strong>
      ${barsHtml}
      ${metaBits.length ? `<span class="hint mq-insight-pv-meta">${metaBits.map((b) => esc(b)).join(' · ')}</span>` : ''}
    </div>`;
  }

  function renderGrowthContextStrip(growthContext, esc) {
    if (!growthContext?.hasProfile && !growthContext?.memoryCount) return '';
    const bits = [];
    if (growthContext.hasProfile) bits.push('AI 成长画像已建立');
    if (growthContext.realPreferenceCount) bits.push(`真实偏好 ${growthContext.realPreferenceCount} 条`);
    if (growthContext.memoryCount) bits.push(`行为记忆 ${growthContext.memoryCount} 条`);
    if (growthContext.preferenceConfidence) bits.push(`置信 ${growthContext.preferenceConfidence}`);
    const mems = (growthContext.recentMemories || []).slice(0, 2).map((m) => m.content).filter(Boolean);
    return `<div class="mq-insight-growth-strip">
      <strong>成长信号</strong>
      <span class="hint">${bits.map((b) => esc(b)).join(' · ')}</span>
      ${mems.length ? `<p class="mq-insight-growth-mem">${mems.map((m) => esc(m)).join('；')}</p>` : ''}
    </div>`;
  }

  function renderSuggestionDimRow(s, esc) {
    const dp = s.displayPack || {};
    const d = dp.dimensions || {};
    const items = [
      { label: '择', val: d.prefs, w: '35%' },
      { label: '测', val: d.assessment, w: '40%' },
      { label: '观', val: d.values, w: '25%' },
      { label: '硬', val: d.hard },
      { label: '精', val: d.precision },
    ].filter((it) => it.val != null);
    if (!items.length) return '';
    return `<div class="mq-suggest-dim-row">${items.map((it) =>
      `<span class="mq-suggest-dim" title="${esc(it.label)}${it.w ? ` ${it.w}` : ''}">${esc(it.label)}<b>${Math.round(it.val)}</b></span>`
    ).join('')}</div>`;
  }

  function renderSuggestionSignalBadges(s, esc) {
    const dp = s.displayPack || {};
    const parts = [];
    if (dp.recommendationLevel) {
      const tone = /不推荐|谨慎/.test(dp.recommendationLevel) ? 'warn' : /值得|推荐/.test(dp.recommendationLevel) ? 'good' : '';
      parts.push(`<span class="mq-suggest-badge mq-suggest-badge--${tone || 'neutral'}">${esc(dp.recommendationLevel)}</span>`);
    }
    if (dp.confidence) parts.push(`<span class="mq-suggest-badge">可信${esc(dp.confidence)}</span>`);
    if (dp.evidenceLevel) parts.push(`<span class="mq-suggest-badge">${esc(dp.evidenceLevel)}</span>`);
    if (s.growthBoost > 0) parts.push(`<span class="mq-suggest-badge mq-suggest-badge--growth">成长+${Math.round(s.growthBoost * 100)}%</span>`);
    if (s.rankDelta > 0) parts.push(`<span class="mq-suggest-badge mq-suggest-badge--bias">↑${s.rankDelta}</span>`);
    else if (s.rankDelta < 0) parts.push(`<span class="mq-suggest-badge">↓${Math.abs(s.rankDelta)}</span>`);
    else if (s.learningBias >= 0.08) parts.push('<span class="mq-suggest-badge mq-suggest-badge--bias">偏好契合</span>');
    if (!parts.length) return '';
    return `<span class="mq-suggest-badges">${parts.join('')}</span>`;
  }

  function pickEffectiveReasons(suggestion) {
    const dp = suggestion?.displayPack;
    if (dp?.effectiveReasons?.length) return dp.effectiveReasons;
    const ms = suggestion?.matchSuggestion || {};
    const la = ms.languageAnalysis || {};
    const pool = [
      la.overallSummary,
      ...(ms.recommendationCopy || []),
      ...(la.recommendationCopy || []),
      ...(ms.standardReport?.advantages || []),
    ].map((x) => String(x || '').trim()).filter(Boolean);
    const unique = [...new Set(pool)].filter(Boolean);
    if (unique.length) return unique.slice(0, 3);
    const one = pickSuggestionHighlight(suggestion);
    return one ? [one] : [];
  }

  function renderMatchPageReasonBlocks(suggestion, esc) {
    const reasons = pickEffectiveReasons(suggestion);
    const risks = suggestion?.displayPack?.effectiveRisks
      || (suggestion?.matchSuggestion?.riskCopy || []).slice(0, 2)
      || (suggestion?.matchSuggestion?.redFlags || []).slice(0, 2);
    const copyText = [...reasons, ...risks].join('\n');
    const whyHtml = reasons.length
      ? `<div class="mq-match-why mq-match-why--essential">
          <div class="mq-match-section-head">
            <strong>推荐理由</strong>
            ${copyText ? `<button type="button" class="mq-copy-inline btn-secondary" data-copy="${esc(copyText)}">复制</button>` : ''}
          </div>
          <ul class="mq-match-essential-list">${reasons.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>
        </div>`
      : '';
    const redHtml = risks.length
      ? `<div class="mq-match-red mq-match-red--essential">
          <strong class="warn-text">需注意</strong>
          <ul class="mq-watch-list">${risks.map((r) => `<li class="warn-text">${esc(r)}</li>`).join('')}</ul>
        </div>`
      : '';
    return { whyHtml, redHtml };
  }

  function renderMatchPagePanel(data, esc) {
    const summary = data?.adminInsights?.matchmakerSummary || '';
    const suggestions = data?.suggestions || [];
    const cardsHtml = suggestions.map((s, i) => renderSuggestionRichCard(s, i + 1, esc, { essential: true })).join('');
    return `<div class="mq-match-page-panel">
      ${summary ? `<p class="mq-match-page-summary">${esc(summary)}</p>` : ''}
      <div class="mq-suggest-rich-list">${cardsHtml}</div>
    </div>`;
  }

  function renderSuggestionRichBody(s, esc, opts = {}) {
    if (opts.essential) {
      const { whyHtml, redHtml } = renderMatchPageReasonBlocks(s, esc);
      return `<div class="mq-suggest-essential-body">${whyHtml}${redHtml}</div>`;
    }
    const dp = s.displayPack || {};
    const compact = !!opts.compact;
    const highlight = pickSuggestionHighlight(s);
    const overlaps = dp.prefOverlap || [];
    const topics = dp.introTopics || [];
    const growthHits = dp.growthHits || [];
    const overlapHtml = overlaps.length
      ? `<ul class="mq-suggest-overlap${compact ? ' mq-suggest-overlap--compact' : ''}">${overlaps.slice(0, compact ? 2 : 4).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`
      : '';
    const topicsHtml = topics.length
      ? `<p class="mq-suggest-topics"><strong>面谈话题</strong> ${topics.map((t) => esc(t)).join(' · ')}</p>`
      : '';
    const growthHtml = growthHits.length
      ? `<p class="mq-suggest-growth"><strong>成长命中</strong> ${growthHits.map((t) => esc(t)).join(' · ')}</p>`
      : '';
    const learningHtml = dp.learningInsight
      ? `<p class="mq-suggest-learning">${esc(dp.learningInsight)}</p>`
      : '';
    const rankNote = s.engineRank && s.displayRank && s.engineRank !== s.displayRank
      ? `<span class="hint mq-suggest-rank-note">规则顺位 #${s.engineRank} → 展示 #${s.displayRank}</span>`
      : '';
    return `${renderSuggestionDimRow(s, esc)}
      ${renderSuggestionSignalBadges(s, esc)}
      ${rankNote}
      ${highlight ? `<p class="mq-suggest-highlight">${esc(highlight)}</p>` : ''}
      ${overlapHtml}
      ${learningHtml}
      ${growthHtml}
      ${!compact ? topicsHtml : ''}`;
  }

  function renderSuggestionRichCard(s, rank, esc, opts = {}) {
    const p = s.member?.profile || {};
    const name = p.name || s.member?.memberId || '—';
    const rankLabel = s.displayRank != null ? s.displayRank : rank;
    const meta = [p.gender, p.city, p.age ? `${p.age}岁` : ''].filter(Boolean).join(' · ');
    const level = s.displayPack?.recommendationLevel;
    const levelBadge = opts.essential && level
      ? `<span class="mq-suggest-badge mq-suggest-badge--neutral">${esc(level)}</span>`
      : '';
    return `<article class="mq-suggest-rich-card${opts.essential ? ' mq-suggest-rich-card--essential' : ''}">
      <div class="mq-suggest-rich-score">${s.score}<small>分</small></div>
      <div class="mq-suggest-rich-body">
        <div class="mq-suggest-rich-head">
          <strong>#${rankLabel} ${esc(name)}</strong>
          ${meta ? `<span class="hint"> · ${esc(meta)}</span>` : ''}
          ${levelBadge}
        </div>
        ${renderSuggestionRichBody(s, esc, opts)}
      </div>
    </article>`;
  }

  function renderMatchSuggestionsPanel(data, esc) {
    const insights = data?.adminInsights;
    const suggestions = data?.suggestions || [];
    const summary = insights?.matchmakerSummary || '';
    const pvStrip = renderPreferenceVectorInsightStrip({
      preferenceVector: data?.preferenceVector,
      profileCompleteness: data?.profileCompleteness,
      rankingMeta: data?.rankingMeta,
    }, esc);
    const growthStrip = renderGrowthContextStrip(data?.growthContext, esc);
    const cardsHtml = suggestions.length
      ? suggestions.map((s, i) => renderSuggestionRichCard(s, i + 1, esc, { compact: false })).join('')
      : '<p class="hint">暂无达线候选</p>';

    return `<div class="mq-match-suggestions-panel">
      ${summary ? `<p class="mq-match-suggestions-summary">${esc(summary)}</p>` : ''}
      ${pvStrip}
      ${growthStrip}
      <div class="mq-suggest-rich-list">${cardsHtml}</div>
    </div>`;
  }

  function renderSuggestionDetailPreview(s, esc) {
    return `<div class="mq-match-detail-preview">${renderSuggestionRichBody(s, esc, { compact: false })}</div>`;
  }

  function renderAdminInsightsHtml(insights, esc) {
    if (!insights) return '<p class="hint">加载匹配洞察…</p>';
    const gaps = insights.partnerPrefGaps || [];
    const dimNotes = insights.dimensionNotes || [];
    const risks = insights.riskFlags || [];
    const tags = insights.outreachTags || [];
    const tops = insights.topCandidates || [];
    const howTo = insights.howToRecommend || {};
    const prefs = insights.preferenceInsights || {};
    const guide = insights.matchingGuide || {};
    const profileTips = insights.profileTips || [];

    const pvStrip = renderPreferenceVectorInsightStrip({
      preferenceVector: insights.preferenceVector ? { user_preference_vector: insights.preferenceVector } : null,
      profileCompleteness: insights.learningProfileCompleteness,
    }, esc);

    const section = (title, icon, body, extraClass) => body
      ? `<div class="mq-admin-insight-block ${extraClass || ''}"><h4><span class="mq-admin-insight-icon" aria-hidden="true">${icon}</span>${esc(title)}</h4>${body}</div>`
      : '';

    const list = (items, itemClass) => items.length
      ? `<ul class="mq-admin-insight-list${itemClass ? ` ${itemClass}` : ''}">${items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`
      : '';

    const card = (title, items, tone) => {
      if (!items?.length) return '';
      return `<div class="mq-admin-pref-card mq-admin-pref-card--${tone}">
        <div class="mq-admin-pref-card-title">${esc(title)}</div>
        ${list(items)}
      </div>`;
    };

    const howToHtml = (howTo.strengths?.length || howTo.introAngle || howTo.avoid?.length)
      ? `<div class="mq-admin-insight-card">
          ${howTo.introAngle ? `<p class="mq-admin-insight-lead">${esc(howTo.introAngle)}</p>` : ''}
          ${howTo.strengths?.length ? `<div class="mq-admin-insight-sub"><strong>推荐切入点</strong>${list(howTo.strengths)}</div>` : ''}
          ${howTo.avoid?.length ? `<div class="mq-admin-insight-sub mq-admin-insight-sub--warn"><strong>避免</strong>${list(howTo.avoid, 'mq-admin-insight-list--warn')}</div>` : ''}
        </div>`
      : '';

    const prefsHtml = (prefs.caresAbout?.length || prefs.bonusPoints?.length)
      ? `<div class="mq-admin-pref-grid">
          ${card('TA 在意', prefs.caresAbout, 'care')}
          ${card('TA 加分项', prefs.bonusPoints, 'bonus')}
        </div>`
      : '';

    const guideHtml = (guide.steps?.length || guide.poolFilters?.length || guide.prioritize?.length)
      ? `<div class="mq-admin-insight-card">
          ${guide.steps?.length ? `<div class="mq-admin-insight-sub"><strong>操作步骤</strong><ol class="mq-admin-insight-steps">${guide.steps.map((x) => `<li>${esc(x)}</li>`).join('')}</ol></div>` : ''}
          ${guide.poolFilters?.length ? `<div class="mq-admin-insight-sub"><strong>筛选池</strong>${list(guide.poolFilters)}</div>` : ''}
          ${guide.prioritize?.length ? `<div class="mq-admin-insight-sub"><strong>优先推荐</strong>${list(guide.prioritize)}</div>` : ''}
          ${guide.conversationTopics?.length ? `<div class="mq-admin-insight-sub"><strong>面谈话题</strong>${list(guide.conversationTopics)}</div>` : ''}
        </div>`
      : '';

    const candidatesHtml = tops.length
      ? `<div class="mq-admin-candidate-list">${tops.map((c, i) => {
          const why = (c.whyRecommended || []).find((r) => !/^(从现有资料看，)?综合匹配 \d+ 分/.test(String(r)))
            || (c.whyRecommended || [])[0] || '';
          const flag = (c.redFlags || [])[0] || '';
          const bd = c.breakdown || {};
          const overlaps = c.prefOverlap || [];
          const overlapHtml = overlaps.length
            ? `<ul class="mq-admin-candidate-overlap">${overlaps.slice(0, 3).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`
            : '';
          const rankNote = c.engineRank && c.displayRank && c.engineRank !== c.displayRank
            ? `<span class="hint">规则#${c.engineRank} → 展示#${c.displayRank}</span>`
            : '';
          const biasBadge = c.rankDelta > 0
            ? `<span class="mq-suggest-badge mq-suggest-badge--bias">偏置↑${c.rankDelta}</span>`
            : c.learningBias >= 0.08
              ? '<span class="mq-suggest-badge mq-suggest-badge--bias">偏好契合</span>'
              : '';
          const topics = (c.introTopics || []).slice(0, 1).map((t) => esc(t)).join('');
          return `<div class="mq-admin-candidate-card">
            <div class="mq-admin-candidate-rank">#${c.displayRank || i + 1}</div>
            <div class="mq-admin-candidate-body">
              <strong>${esc(c.name || c.memberId)}</strong>
              <span class="hint"> · ${esc(c.gender || '—')} · ${esc(c.city || '—')}</span>
              ${biasBadge}${rankNote}
              <div class="mq-admin-candidate-score">${c.score}<small>分</small>
                <span class="hint">择偶${bd.prefsScore ?? '—'} / 测评${bd.assessmentScore ?? '—'} / 三观${bd.valuesScore ?? '—'} / 精准${bd.precisionScore ?? '—'}</span>
              </div>
              ${overlapHtml || (why ? `<p class="mq-admin-candidate-why">${esc(why)}</p>` : '')}
              ${topics ? `<p class="hint mq-admin-candidate-topic">面谈：${topics}</p>` : ''}
              ${flag ? `<p class="mq-admin-candidate-risk">${esc(flag)}</p>` : ''}
            </div>
          </div>`;
        }).join('')}</div>`
      : '<p class="hint">暂无达线候选，可放宽择偶或引导补测评</p>';

    const tagHtml = tags.length
      ? `<div class="mq-admin-outreach-tags">${tags.map((t) => `<span class="mq-tag-mini">${esc(t)}</span>`).join('')}</div>`
      : '';

    return `
      <p class="mq-admin-insight-summary">${esc(insights.matchmakerSummary || '')}</p>
      ${pvStrip}
      ${section('如何推荐 TA', '💡', howToHtml, 'mq-admin-insight-block--primary')}
      ${section('喜好与择偶要点', '❤', prefsHtml)}
      ${section('匹配指导', '🎯', guideHtml)}
      ${section('资料完善建议', '📝', list(profileTips))}
      ${section('推荐候选 Top 3', '⭐', candidatesHtml)}
      ${section('择偶条件缺口', '⚠', list(gaps))}
      ${section('测评维度参考', '📊', list(dimNotes))}
      ${section('红娘风险提示', '🚨', list(risks))}
      ${section('沟通关键词', '💬', tagHtml)}`;
  }

  function renderAdminAssessmentHtml(assessment, opts = {}) {
    const esc = opts.esc || defaultEsc;
    const report = assessment?.report || {};
    const valueProfile = assessment?.adminView?.valueDomains?.length
      ? assessment.adminView
      : report?.valueProfile || null;
    const domains = valueProfile?.valueDomains || valueProfile?.domains || [];
    const rows = domains.map((d) => `
      <tr>
        <td>${esc(d.label || d.key || '-')}</td>
        <td>${esc(d.score != null ? `${d.score}分` : d.level || '-')}</td>
        <td>${esc(d.conclusion || d.risk || '-')}</td>
        <td>${esc((d.evidence || []).join('；') || d.matchUse || '—')}</td>
      </tr>`).join('');
    const summary = assessment?.adminView?.summaryForMatchmaker
      || report.summaryForMatchmaker
      || report.summaryForCounselor
      || '';
    const warnings = assessment?.adminView?.reliabilityWarnings || report.reliabilityWarnings || [];
    return `<section class="mq-admin-assess">
      ${summary ? `<p class="mq-admin-assess-summary">${esc(summary)}</p>` : ''}
      ${assessment?.adminView?.valueDomains?.length || report?.valueProfile?.domains?.length ? `
        <table class="mq-admin-assess-table">
          <thead><tr><th>维度</th><th>分数</th><th>后台结论</th><th>证据</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>` : ''}
      ${warnings.length ? `<div class="mq-admin-assess-warnings">${warnings.map((w) => `<p>${esc(w.text || w)}</p>`).join('')}</div>` : ''}
    </section>`;
  }

  global.AssessmentView = {
    DIM_ORDER,
    RADAR_ORDER,
    DIMENSION_GROUPS,
    DEFAULT_DIMENSION_LABELS,
    drawRadar,
    paintAssessmentRadar,
    renderDimProfile,
    buildHighlightTags,
    renderProfileHighlights,
    renderProfileEchoes,
    renderPersonaHeader,
    renderCustomerAssessmentHtml,
    renderEightModuleReport,
    renderAdminAssessmentHtml,
    renderAdminInsightsHtml,
    renderMatchSuggestionsPanel,
    renderMatchPagePanel,
    renderMatchPageReasonBlocks,
    pickEffectiveReasons,
    renderSuggestionRichCard,
    renderSuggestionDetailPreview,
    renderSuggestionRichBody,
    pickSuggestionHighlight,
    renderPreferenceVectorInsightStrip,
    renderGrowthContextStrip,
  };
})(typeof window !== 'undefined' ? window : global);
