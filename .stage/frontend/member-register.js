(function () {
  const SLOGANS = [
    '三观契合、生活方式契合 —— 煤球最看重这些',
    '先同频，再心动；条件只是基础门槛',
    '认真的人，值得被认真遇见',
    '不赶时间，只找三观合拍的人',
    '人格同频，比身高学历更重要',
    '做真实的自己，遇见真实的人',
  ];

  const TAGS = [
    '慢热', '外向', '独立', '顾家', '事业心',
    '浪漫', '理性', '幽默', '细腻', '直球',
    '佛系', '行动派', '爱折腾', '宅系', '社交达人',
  ];

  const PARTNER_PERSONALITY_TAGS = [
    '温柔体贴', '幽默风趣', '成熟稳重', '阳光开朗', '独立自主',
    '顾家型', '事业型', '浪漫型', '理性务实', '慢热内敛',
    '直球型', '情绪稳定', '有上进心', '爱运动', '文艺气质',
  ];

  const NICE_TO_HAVE_TAGS = [
    '会做饭', '有幽默感', '顾家', '爱运动', '爱旅行', '会沟通',
    '同频三观', '生活方式合拍',
    '爱探店', '会摄影', '爱读书', '懂仪式感', '有养宠经验', '擅长期规划',
  ];

  /** 旧版加分项文案 → 当前选项 */
  const LEGACY_NICE_TO_HAVE_MAP = {
    '会做菜': '会做饭',
    '喜欢旅行': '爱旅行',
    '喜欢运动': '爱运动',
    '幽默': '有幽默感',
    '幽默感': '有幽默感',
    '沟通好': '会沟通',
    '三观合拍': '同频三观',
    '生活合拍': '生活方式合拍',
  };

  const LOVE_LANGUAGE_OPTIONS = [
    '肯定言词',
    '精心时刻',
    '接受礼物',
    '服务行动',
    '肢体接触',
  ];

  const CONFLICT_STYLE_OPTIONS = [
    '当下沟通清楚',
    '先各自冷静',
    '优先安抚情绪',
    '优先解决问题',
    '不喜欢反复争论',
  ];

  const SOCIAL_PREF_OPTIONS = [
    '安静走心',
    '深度沟通',
    '热闹玩乐',
    '新奇体验',
    '运动活力',
    '休闲放松',
  ];

  const DUO_COMM_MODE_OPTIONS = [
    '直球表达，有话直说不内耗',
    '慢热型，需要长时间慢慢熟悉',
    '注重仪式感，过节喜欢小惊喜',
    '出现矛盾不冷战，当天解决问题',
    '喜欢互相调侃、搞笑互怼的相处氛围',
    '偏细腻敏感，需要多情绪安抚',
    '独立感强，保留各自私人空间',
  ];

  const SOCIAL_AVOID_OPTIONS = [
    '长时间无效尬聊',
    '临时突然约见面',
    '多人大型局社恐不适',
    '喝酒应酬式饭局',
    '高强度熬夜局',
  ];

  const LEGACY_LOVE_LANGUAGE_MAP = {
    '陪伴与黏性': '精心时刻',
    '行动照顾': '服务行动',
    '语言肯定': '肯定言词',
    '仪式感与惊喜': '接受礼物',
    '尊重空间': '精心时刻',
  };

  const LEGACY_CONFLICT_STYLE_MAP = {
    '当面沟通说清楚': '当下沟通清楚',
    '先冷静再复盘': '先各自冷静',
    '先安抚情绪再讲道理': '优先安抚情绪',
    '就事论事解决问题': '优先解决问题',
    '不喜欢反复争论': '不喜欢反复争论',
    '主动沟通说清楚': '当下沟通清楚',
  };

  const FEMALE_APPEARANCE_PREFS = [
    '甜美可爱型', '知性干练型', '清纯气质型', '温婉淑女型', '时尚精致型', '运动活力型',
  ];
  const MALE_APPEARANCE_PREFS = [
    '阳光清爽型', '成熟稳重型', '儒雅斯文型', '运动健硕型', '硬朗有型型', '文艺清新型',
  ];

  const TAG_LIMITS = {
    personalityTags: 5,
    hobbyTags: 6,
    partnerPersonalityTags: 5,
    niceToHaveTags: 4,
    appearanceTypePrefs: 3,
    occupationPrefs: 4,
    loveLanguage: 3,
    conflictStyle: 2,
    socialPref: 3,
    duoCommMode: 4,
    socialAvoid: 5,
  };

  function parseBirthMonthNum(birthMonth) {
    if (!birthMonth) return 0;
    const n = parseInt(String(birthMonth).replace(/月$/, ''), 10);
    return n >= 1 && n <= 12 ? n : 0;
  }

  function parseBirthYearNum(year) {
    const y = parseInt(String(year || '').trim(), 10);
    return Number.isFinite(y) && y >= 1 && y <= 9999 ? y : 0;
  }

  function isValidBirthYearMonth(year, month) {
    const y = parseBirthYearNum(year);
    const m = parseInt(month, 10);
    if (!y || !(m >= 1 && m <= 12)) return false;
    const nowY = new Date().getFullYear();
    const minYear = nowY - BIRTH_AGE_MAX;
    const maxYear = nowY - BIRTH_AGE_MIN;
    return y >= minYear && y <= maxYear;
  }

  function sanitizeBirthNumericInput(el, maxLen) {
    if (!el) return;
    const digits = String(el.value || '').replace(/\D/g, '').slice(0, maxLen);
    if (el.value !== digits) el.value = digits;
  }

  function formatBirthYearMonthDisplay(birthYear, birthMonth) {
    if (!birthYear) return '';
    const monthNum = birthMonth ? parseInt(String(birthMonth).replace(/月$/, ''), 10) : 0;
    if (monthNum >= 1 && monthNum <= 12) return `${birthYear}年${monthNum}月`;
    return `${birthYear}年`;
  }

  function dedupeSorted(items) {
    return [...new Set(items.map((s) => String(s).trim()).filter(Boolean))];
  }

  const CC = window.ChinaCities || {};

  const HOBBY_OPTIONS = [
    '健身', '跑步', '瑜伽', '徒步', '骑行', '游泳', '羽毛球', '篮球',
    '摄影', '旅行', '探店', '美食', '烹饪', '阅读', '电影', '音乐', '看展',
    '画画', '手工', '打游戏', '剧本杀', '桌游', '撸猫', '养狗', '滑雪',
  ];

  const STEPS = [
    { id: 'step1', title: '基础联系', short: '联系' },
    { id: 'step4', title: '三观与人格', short: '三观', priority: true },
    { id: 'step5', title: '生活方式', short: '生活', priority: true },
    { id: 'step2', title: '基础门槛 · 身体城市', short: '门槛' },
    { id: 'step3', title: '基础门槛 · 职业生活', short: '职业' },
    { id: 'step6', title: '规划与同频期待', short: '规划' },
  ];

  const REQUIRED_FIELDS_BY_STEP = {
    step2: [
      ['address', '请填写详细地址（到区即可）'],
      ['height', '请填写身高'],
      ['education', '请选择学历'],
    ],
    step3: [
      ['occupation', '请填写职业'],
      ['income', '请选择年收入区间'],
      ['workPace', '请选择工作节奏'],
      ['careerLovePriority', '请选择事业与感情优先级'],
      ['marital', '请选择婚姻状况'],
    ],
    step4: [
      ['personalityDesc', '请填写自我描述'],
    ],
    step5: [
      ['appearanceType', '请选择你的颜值类型'],
      ['smoking', '请选择吸烟习惯'],
      ['drinking', '请选择饮酒习惯'],
      ['sleepSchedule', '请选择作息习惯'],
      ['dietHabit', '请选择饮食习惯'],
      ['fitnessHabit', '请选择运动习惯'],
      ['petAttitude', '请选择宠物态度'],
      ['socialHabit', '请选择社交习惯'],
      ['socialMeetupPref', '请选择见面形式偏好'],
      ['onlineSocialStyle', '请选择线上社交相处方式'],
      ['datingSpendStyle', '请选择派对消费观念'],
    ],
    step6: [],
  };

  const CONSENT_DOCS = {
    privacy: {
      title: '用户服务与隐私协议',
      html: `
        <p><strong>更新日期：2026年7月9日</strong></p>
        <p>欢迎使用「嘿！煤球」婚恋交友与会员匹配服务（以下简称「本平台」）。请您在登记资料前仔细阅读本协议。</p>
        <h4>一、信息收集</h4>
        <p>为提供匹配与活动服务，我们可能收集：姓名、性别、出生年月、手机号、微信号、居住城市、学历职业、收入区间、照片、婚恋意愿及您主动填写的三观与择偶偏好等信息。</p>
        <h4>二、信息使用</h4>
        <p>上述信息仅用于：会员身份核验、同频匹配推荐、活动组织、客服沟通及法律法规要求的留存，不会用于与婚恋交友无关的营销目的。</p>
        <h4>三、信息存储与安全</h4>
        <p>我们采取合理技术与管理措施保护您的个人信息。匹配展示中对他人仅呈现经脱敏或模糊处理后的必要字段，完整联系方式不会在未经您同意的情况下公开展示。</p>
        <h4>四、信息共享</h4>
        <p>除以下情形外，我们不会向第三方出售或转让您的个人信息：（1）获得您明确同意；（2）法律法规、司法机关或监管部门要求；（3）为完成您选择的活动所必需的合作方（仅限必要范围）。</p>
        <h4>五、您的权利</h4>
        <p>您有权查询、更正本人资料，或联系主理人申请注销会员与删除相关信息（法律法规另有规定的除外）。</p>
        <h4>六、未成年人</h4>
        <p>本平台仅面向年满 18 周岁的成年人。如发现未成年人登记，我们有权删除相关信息并终止服务。</p>
        <h4>七、联系我们</h4>
        <p>如对本协议有疑问，请通过登记页或活动主理人公布的官方渠道与我们联系。</p>
      `,
    },
    matchmaking: {
      title: '婚恋交友知情同意书',
      html: `
        <p>本人自愿使用「嘿！煤球」提供的婚恋交友、三观测评及匹配推荐服务，并确认已充分知悉以下内容：</p>
        <h4>一、服务性质</h4>
        <p>本平台提供的是基于您填写资料与测评结果的<strong>交友匹配参考</strong>，不构成婚姻介绍合同、心理咨询或医疗诊断，不保证一定促成恋爱或婚姻关系。</p>
        <h4>二、真实陈述</h4>
        <p>本人承诺所填姓名、年龄、婚姻状况、联系方式、照片等资料真实、准确、完整，不冒用他人身份，不故意隐瞒已婚、有伴侣等影响交友诚信的重要事实。</p>
        <h4>三、风险提示</h4>
        <p>网络交友存在信息不对称风险。请您在见面、交往、转账等过程中保持审慎，注意人身与财产安全。因线下交往产生的纠纷，由当事人自行协商或通过法律途径解决。</p>
        <h4>四、行为规范</h4>
        <p>本人不得利用本平台从事诈骗、传销、色情、骚扰、歧视或其他违法违规行为。平台有权对违规账号采取限制、清退等措施。</p>
        <h4>五、照片与展示</h4>
        <p>本人确认上传照片为本人近期生活照，并同意平台在匹配预览、活动配对等场景中以约定方式展示（含必要模糊处理）。</p>
        <h4>六、知情同意</h4>
        <p>勾选同意即表示本人已阅读并理解上述内容，自愿承担因提供不实信息或不当交友行为所产生的相应责任。</p>
      `,
    },
  };

  const SEEKING_FIELD_MSG = {
    loveExperience: '请选择恋爱经历',
    sincerityStyle: '请选择对真诚相处的期待',
    communicationPace: '请选择沟通与相处节奏',
    acceptLongDistance: '请选择是否接受异地',
    marriagePlan: '请填写长期关系计划',
    wantChildren: '请选择关于孩子的意愿',
    familyBoundary: '请选择家庭边界',
    moneyStyle: '请选择金钱安排',
  };

  function currentSeekingType() {
    return val('seekingType');
  }

  function applySeekingModeUI() {
    const SM = window.SeekingMode;
    if (!SM) return;
    const seeking = currentSeekingType();
    const vis = SM.getVisibility(seeking);
    const meta = SM.getSeekingMeta(seeking);
    const hintEl = document.getElementById('seekingModeHint');
    if (hintEl) {
      hintEl.textContent = seeking
        ? meta.hint
        : '选好频率后，后面的问题会按你的目标自动展开或收起。';
    }

    document.querySelectorAll('[data-seek-group]').forEach((el) => {
      const group = el.getAttribute('data-seek-group');
      const show = !group || vis[group] !== false;
      el.classList.toggle('mq-seek-hidden', !show);
      el.querySelectorAll('input, select, textarea').forEach((input) => {
        if (!show) {
          input.removeAttribute('required');
          return;
        }
        const id = input.id;
        if (id && SM.isFieldRequired(seeking, id)) {
          input.setAttribute('required', 'required');
        } else {
          input.removeAttribute('required');
        }
      });
    });

    const labels = SM.getPlanLabels(seeking);
    const setLabel = (id, text) => {
      const node = document.getElementById(id);
      if (node && text) node.textContent = text;
    };
    setLabel('labelAcceptLongDistance', labels.acceptLongDistance);
    setLabel('labelMarriagePlan', labels.marriagePlan);
    setLabel('labelCommunicationPace', labels.communicationPace);
  }

  function validateSeekingDrivenFields(stepId) {
    const SM = window.SeekingMode;
    if (!SM) return '';
    const seeking = currentSeekingType();
    const step4Fields = ['loveExperience', 'sincerityStyle'];
    const step6Fields = [
      'communicationPace',
      'acceptLongDistance',
      'marriagePlan',
      'wantChildren',
      'familyBoundary',
      'moneyStyle',
    ];
    const fields = stepId === 'step4' ? step4Fields : stepId === 'step6' ? step6Fields : [];
    for (let i = 0; i < fields.length; i++) {
      const id = fields[i];
      if (!SM.isFieldRequired(seeking, id)) continue;
      if (!val(id)) return SEEKING_FIELD_MSG[id] || ('请完善：' + id);
    }
    if (stepId === 'step6') {
      if (SM.isFieldRequired(seeking, 'loveLanguage') && selectedLoveLanguages.size !== TAG_LIMITS.loveLanguage) {
        return `请选择 ${TAG_LIMITS.loveLanguage} 种情感表达方式`;
      }
      if (SM.isFieldRequired(seeking, 'conflictStyle') && selectedConflictStyles.size !== TAG_LIMITS.conflictStyle) {
        return `请选择 ${TAG_LIMITS.conflictStyle} 种冲突处理方式`;
      }
    }
    return '';
  }

  function getCityStepIndex() {
    return STEPS.findIndex((s) => s.id === 'step2');
  }

  function stepDisplayNum(stepId) {
    const idx = STEPS.findIndex((s) => s.id === stepId);
    return idx >= 0 ? idx + 1 : 0;
  }

  const MAX_PHOTOS = 6;

  let currentStep = 0;
  let lastRenderedStep = null;
  let pendingFiles = [];
  let pendingPreviews = new Map();
  let pendingVerified = new Set();
  let serverPhotos = [];
  let selectedTags = new Set();
  let selectedHobbies = new Set();
  let selectedPartnerTags = new Set();
  let selectedNiceToHave = new Set();
  let selectedAppearancePrefs = new Set();
  let selectedOccupationPrefs = new Set();
  let selectedLoveLanguages = new Set();
  let selectedConflictStyles = new Set();
  let selectedSocialPrefs = new Set();
  let selectedDuoCommModes = new Set();
  let selectedSocialAvoids = new Set();
  let linkEventId = null;
  let linkEventNumber = null;
  let isEditMode = false;
  let removingPhotoId = null;

  const params = new URLSearchParams(location.search);

  const els = {
    slogan: document.getElementById('sloganRotator'),
    dots: document.getElementById('stepDots'),
    stepTitle: document.getElementById('stepTitle'),
    stepCounter: document.getElementById('stepCounter'),
    stepProgressFill: document.getElementById('stepProgressFill'),
    formWrap: document.getElementById('formWrap'),
    cardWrap: document.getElementById('cardWrap'),
    btnPrev: document.getElementById('btnPrev'),
    btnNext: document.getElementById('btnNext'),
    formError: document.getElementById('formError'),
    tagGrid: document.getElementById('personalityTags'),
  };

  function initEventLink() {
    const rawEvent = params.get('event');
    const rawNum = params.get('number');
    const rawGender = params.get('gender');
    const rawPhone = params.get('phone');
    if (rawEvent && /^[\w\-]{2,64}$/.test(rawEvent.trim())) {
      linkEventId = rawEvent.trim();
    }
    const num = parseInt(rawNum, 10);
    if (!isNaN(num) && num >= 1) linkEventNumber = num;

    const banner = document.getElementById('eventLinkBanner');
    const row = document.getElementById('eventLinkRow');
    const numEl = document.getElementById('eventNumber');
    const eventEl = document.getElementById('eventIdDisplay');
    const phoneEl = document.getElementById('phone');
    const phoneNorm = rawPhone ? String(rawPhone).replace(/\s/g, '') : '';
    if (/^1\d{10}$/.test(phoneNorm) && phoneEl) {
      phoneEl.value = phoneNorm;
    }
    if (linkEventId && linkEventNumber) {
      if (banner) {
        banner.style.display = 'block';
        const phoneHint = phoneNorm ? ` · 手机 <strong>${phoneNorm}</strong> 已预填` : '';
        banner.innerHTML = `已关联本场互选 · 编号 <strong>${linkEventNumber}</strong>${phoneHint} · 提交后将自动绑定，方便接收匹配通知`;
      }
      if (row) row.style.display = '';
      if (numEl) numEl.value = String(linkEventNumber);
      if (eventEl) eventEl.value = linkEventId;
      if (rawGender && ['男', '女'].includes(rawGender)) {
        const g = document.getElementById('gender');
        if (g) {
          g.value = rawGender;
          refreshAppearancePrefGrid();
          refreshAppearanceTypeSelect();
        }
      }
    } else if (phoneNorm && banner) {
      banner.style.display = 'block';
      banner.innerHTML = `手机号 <strong>${phoneNorm}</strong> 已预填 · 请继续完善资料完成登记`;
    }
  }

  function initSlogan() {
    let i = 0;
    els.slogan.innerHTML = `<em>${SLOGANS[0]}</em>`;
    setInterval(() => {
      i = (i + 1) % SLOGANS.length;
      els.slogan.innerHTML = `<em>${SLOGANS[i]}</em>`;
    }, 3200);
  }

  function initSteps() {
    els.dots.innerHTML = STEPS.map((s, idx) =>
      `<div class="mq-step-item${idx === 0 ? ' on' : ''}${s.priority ? ' priority' : ''}" data-i="${idx}" aria-current="${idx === 0 ? 'step' : 'false'}">
        <span class="mq-step-num">${idx + 1}</span>
        <span class="mq-step-name">${s.short}</span>
      </div>`
    ).join('');
  }

  function getTagCounterEl(container) {
    if (!container) return null;
    const field = container.closest('.mq-field');
    return field ? field.querySelector('[data-tag-counter]') : null;
  }

  function updateTagCounter(container, selectedSet, maxCount) {
    const counter = getTagCounterEl(container);
    if (!counter || !maxCount) return;
    const n = selectedSet.size;
    counter.textContent = `${n}/${maxCount}`;
    counter.classList.toggle('is-full', n >= maxCount);
    counter.classList.toggle('is-empty', n === 0);
  }

  function trimTagSet(set, maxCount) {
    if (!maxCount || set.size <= maxCount) return;
    const kept = [...set].slice(0, maxCount);
    set.clear();
    kept.forEach((t) => set.add(t));
  }

  function initTagGrid(container, tags, selectedSet, maxCount, opts = {}) {
    if (!container) return;
    const openTag = opts.openTag || '';
    trimTagSet(selectedSet, maxCount);
    if (openTag && selectedSet.has(openTag) && selectedSet.size > 1) {
      selectedSet.clear();
      selectedSet.add(openTag);
    }
    container.innerHTML = tags.map((t) =>
      `<button type="button" class="mq-tag${selectedSet.has(t) ? ' on' : ''}" data-tag="${escapeAttr(t)}">${escapeHtml(t)}</button>`
    ).join('');
    updateTagCounter(container, selectedSet, maxCount);
    if (container._mqTagClickHandler) {
      container.removeEventListener('click', container._mqTagClickHandler);
    }
    container._mqTagClickHandler = (e) => {
      const btn = e.target.closest('.mq-tag');
      if (!btn || !container.contains(btn)) return;
      const tag = btn.dataset.tag;
      if (!tag) return;
      if (selectedSet.has(tag)) {
        selectedSet.delete(tag);
        btn.classList.remove('on');
      } else if (openTag && tag === openTag) {
        selectedSet.clear();
        selectedSet.add(openTag);
        container.querySelectorAll('.mq-tag').forEach((el) => {
          el.classList.toggle('on', el.dataset.tag === openTag);
        });
      } else if (maxCount && selectedSet.size >= maxCount && !(openTag && selectedSet.has(openTag))) {
        btn.classList.add('mq-tag-limit-hit');
        const counter = getTagCounterEl(container);
        if (counter) {
          counter.classList.add('is-limit-flash');
          setTimeout(() => counter.classList.remove('is-limit-flash'), 500);
        }
        setTimeout(() => btn.classList.remove('mq-tag-limit-hit'), 350);
        return;
      } else {
        if (openTag && selectedSet.has(openTag)) {
          selectedSet.delete(openTag);
          const openBtn = container.querySelector(`.mq-tag[data-tag="${CSS.escape(openTag)}"]`);
          openBtn?.classList.remove('on');
        }
        // 若当前仅「不限」占位，点具体项时替换
        if (openTag && selectedSet.size >= maxCount) {
          selectedSet.clear();
        }
        selectedSet.add(tag);
        btn.classList.add('on');
      }
      updateTagCounter(container, selectedSet, maxCount);
    };
    container.addEventListener('click', container._mqTagClickHandler);
  }

  function syncTagGrid(container, selectedSet, maxCount, opts = {}) {
    if (!container) return;
    const openTag = opts.openTag || '';
    if (openTag && selectedSet.has(openTag) && selectedSet.size > 1) {
      selectedSet.clear();
      selectedSet.add(openTag);
    }
    trimTagSet(selectedSet, maxCount);
    container.querySelectorAll('.mq-tag').forEach((btn) => {
      btn.classList.toggle('on', selectedSet.has(btn.dataset.tag));
    });
    updateTagCounter(container, selectedSet, maxCount);
  }

  /** Mutate existing Set so initTagGrid click closures stay in sync. */
  function normalizeTagItems(items) {
    if (Array.isArray(items)) {
      return items.map((x) => String(x || '').trim()).filter(Boolean);
    }
    return String(items || '')
      .split(/[、，,/;|｜\s]+/)
      .map((x) => x.trim())
      .filter(Boolean);
  }

  function fillSetFromArray(set, items, legacyMap) {
    set.clear();
    normalizeTagItems(items).forEach((raw) => {
      const mapped = legacyMap && legacyMap[raw] ? legacyMap[raw] : raw;
      if (mapped) set.add(mapped);
    });
  }

  function syncOrRebuildTagGrid(containerId, baseTags, selectedSet, maxCount, opts = {}) {
    const container = document.getElementById(containerId);
    if (!container) return;
    const extras = [...selectedSet].filter((t) => !baseTags.includes(t));
    const tags = extras.length ? [...baseTags, ...extras] : baseTags;
    initTagGrid(container, tags, selectedSet, maxCount, opts);
  }

  function getOccupationPrefTags() {
    return (window.EmploymentType && EmploymentType.PREF_OPTIONS)
      ? EmploymentType.PREF_OPTIONS
      : ['不限', ...(EmploymentType?.OPTIONS || [])];
  }

  function fillOccupationPrefsFromMember(pp) {
    const open = pp?.occupationPrefOpen === true
      || normalizeTagItems(pp?.occupationPrefs || pp?.occupationPref).includes('不限');
    if (open) {
      selectedOccupationPrefs.clear();
      selectedOccupationPrefs.add('不限');
    } else {
      fillSetFromArray(
        selectedOccupationPrefs,
        Array.isArray(pp?.occupationPrefs)
          ? pp.occupationPrefs
          : String(pp?.occupationPrefs || pp?.occupationPref || '').split(/[、，,]/).filter(Boolean)
      );
      if (selectedOccupationPrefs.has('不限')) {
        selectedOccupationPrefs.clear();
        selectedOccupationPrefs.add('不限');
      }
    }
    trimTagSet(selectedOccupationPrefs, TAG_LIMITS.occupationPrefs);
    syncOrRebuildTagGrid(
      'partnerOccupationPrefTags',
      getOccupationPrefTags(),
      selectedOccupationPrefs,
      TAG_LIMITS.occupationPrefs,
      { openTag: '不限' }
    );
  }

  function fillAppearancePrefsFromMember(pp) {
    fillSetFromArray(selectedAppearancePrefs, pp?.appearanceTypePrefs);
    if (selectedAppearancePrefs.has('不限')) {
      selectedAppearancePrefs.clear();
      selectedAppearancePrefs.add('不限');
    }
    trimTagSet(selectedAppearancePrefs, TAG_LIMITS.appearanceTypePrefs);
    refreshAppearancePrefGrid();
  }

  function getAppearanceTypeOptions() {
    const g = val('gender');
    if (g === '男') return MALE_APPEARANCE_PREFS;
    if (g === '女') return FEMALE_APPEARANCE_PREFS;
    return [];
  }

  function refreshAppearanceTypeSelect() {
    const sel = document.getElementById('appearanceType');
    if (!sel) return;
    const current = sel.value;
    const opts = getAppearanceTypeOptions();
    const placeholder = opts.length ? '请选择' : '请先选择性别';
    sel.innerHTML = `<option value="">${placeholder}</option>`
      + opts.map((o) => `<option value="${o}">${o}</option>`).join('');
    if (current && opts.includes(current)) sel.value = current;
  }

  function getAppearancePrefTags() {
    const g = val('gender');
    let base;
    if (g === '男') base = FEMALE_APPEARANCE_PREFS;
    else if (g === '女') base = MALE_APPEARANCE_PREFS;
    else base = [...FEMALE_APPEARANCE_PREFS, ...MALE_APPEARANCE_PREFS];
    return ['不限', ...base];
  }

  function refreshAppearancePrefGrid() {
    const container = document.getElementById('appearanceTypePrefTags');
    if (!container) return;
    const allowed = getAppearancePrefTags();
    const kept = [...selectedAppearancePrefs].filter((t) => allowed.includes(t) || t === '不限');
    selectedAppearancePrefs.clear();
    if (kept.includes('不限')) {
      selectedAppearancePrefs.add('不限');
    } else {
      kept.forEach((t) => selectedAppearancePrefs.add(t));
    }
    container.innerHTML = '';
    initTagGrid(
      container,
      allowed,
      selectedAppearancePrefs,
      TAG_LIMITS.appearanceTypePrefs,
      { openTag: '不限' }
    );
    const hint = document.getElementById('appearancePrefHint');
    const label = document.getElementById('appearancePrefLabel');
    if (val('gender') === '男') {
      if (label) label.textContent = '期待她的颜值类型';
      if (hint) hint.textContent = '可选，最多 3 个 · 与生活方式页气质标签一致 · 选「不限」表示无硬性要求';
    } else if (val('gender') === '女') {
      if (label) label.textContent = '期待他的颜值类型';
      if (hint) hint.textContent = '可选，最多 3 个 · 与生活方式页气质标签一致 · 选「不限」表示无硬性要求';
    }
  }

  function initTags() {
    initTagGrid(els.tagGrid, TAGS, selectedTags, TAG_LIMITS.personalityTags);
    initTagGrid(document.getElementById('hobbyTags'), HOBBY_OPTIONS, selectedHobbies, TAG_LIMITS.hobbyTags);
    initTagGrid(document.getElementById('partnerPersonalityTags'), PARTNER_PERSONALITY_TAGS, selectedPartnerTags, TAG_LIMITS.partnerPersonalityTags);
    initTagGrid(document.getElementById('niceToHaveTags'), NICE_TO_HAVE_TAGS, selectedNiceToHave, TAG_LIMITS.niceToHaveTags);
    initTagGrid(
      document.getElementById('partnerOccupationPrefTags'),
      getOccupationPrefTags(),
      selectedOccupationPrefs,
      TAG_LIMITS.occupationPrefs,
      { openTag: '不限' }
    );
    initTagGrid(document.getElementById('loveLanguageTags'), LOVE_LANGUAGE_OPTIONS, selectedLoveLanguages, TAG_LIMITS.loveLanguage);
    initTagGrid(document.getElementById('conflictStyleTags'), CONFLICT_STYLE_OPTIONS, selectedConflictStyles, TAG_LIMITS.conflictStyle);
    initTagGrid(document.getElementById('socialPrefTags'), SOCIAL_PREF_OPTIONS, selectedSocialPrefs, TAG_LIMITS.socialPref);
    initTagGrid(document.getElementById('duoCommModeTags'), DUO_COMM_MODE_OPTIONS, selectedDuoCommModes, TAG_LIMITS.duoCommMode);
    initTagGrid(document.getElementById('socialAvoidTags'), SOCIAL_AVOID_OPTIONS, selectedSocialAvoids, TAG_LIMITS.socialAvoid);
    refreshAppearancePrefGrid();
    refreshAppearanceTypeSelect();
  }

  function fillLoveLanguageFromValue(str) {
    selectedLoveLanguages.clear();
    parseDelimitedValue(str).forEach((item) => {
      const mapped = LEGACY_LOVE_LANGUAGE_MAP[item] || item;
      if (LOVE_LANGUAGE_OPTIONS.includes(mapped) && selectedLoveLanguages.size < TAG_LIMITS.loveLanguage) {
        selectedLoveLanguages.add(mapped);
      }
    });
    trimTagSet(selectedLoveLanguages, TAG_LIMITS.loveLanguage);
    syncTagGrid(document.getElementById('loveLanguageTags'), selectedLoveLanguages, TAG_LIMITS.loveLanguage);
  }

  function fillConflictStyleFromValue(str) {
    selectedConflictStyles.clear();
    parseDelimitedValue(str).forEach((item) => {
      const mapped = LEGACY_CONFLICT_STYLE_MAP[item] || item;
      if (CONFLICT_STYLE_OPTIONS.includes(mapped) && selectedConflictStyles.size < TAG_LIMITS.conflictStyle) {
        selectedConflictStyles.add(mapped);
      }
    });
    trimTagSet(selectedConflictStyles, TAG_LIMITS.conflictStyle);
    syncTagGrid(document.getElementById('conflictStyleTags'), selectedConflictStyles, TAG_LIMITS.conflictStyle);
  }

  function fillSocialPrefFromValue(str) {
    selectedSocialPrefs.clear();
    parseDelimitedValue(str).forEach((item) => {
      if (SOCIAL_PREF_OPTIONS.includes(item) && selectedSocialPrefs.size < TAG_LIMITS.socialPref) {
        selectedSocialPrefs.add(item);
      }
    });
    trimTagSet(selectedSocialPrefs, TAG_LIMITS.socialPref);
    syncTagGrid(document.getElementById('socialPrefTags'), selectedSocialPrefs, TAG_LIMITS.socialPref);
  }

  function fillDuoCommModeFromValue(str) {
    selectedDuoCommModes.clear();
    parseDelimitedValue(str).forEach((item) => {
      if (DUO_COMM_MODE_OPTIONS.includes(item) && selectedDuoCommModes.size < TAG_LIMITS.duoCommMode) {
        selectedDuoCommModes.add(item);
      }
    });
    trimTagSet(selectedDuoCommModes, TAG_LIMITS.duoCommMode);
    syncTagGrid(document.getElementById('duoCommModeTags'), selectedDuoCommModes, TAG_LIMITS.duoCommMode);
  }

  function fillSocialAvoidFromValue(str) {
    selectedSocialAvoids.clear();
    parseDelimitedValue(str).forEach((item) => {
      const mapped = item === '高强度高强度熬夜局' ? '高强度熬夜局' : item;
      if (SOCIAL_AVOID_OPTIONS.includes(mapped) && selectedSocialAvoids.size < TAG_LIMITS.socialAvoid) {
        selectedSocialAvoids.add(mapped);
      }
    });
    trimTagSet(selectedSocialAvoids, TAG_LIMITS.socialAvoid);
    syncTagGrid(document.getElementById('socialAvoidTags'), selectedSocialAvoids, TAG_LIMITS.socialAvoid);
  }

  function initSelectDropdown(id, options, placeholder) {
    const el = document.getElementById(id);
    if (!el || el.tagName !== 'SELECT') return;
    const ph = placeholder || '请选择';
    el.innerHTML = `<option value="">${escapeHtml(ph)}</option>` +
      options.map((o) => `<option value="${escapeAttr(o)}">${escapeHtml(o)}</option>`).join('');
  }

  function initCitySelects() {
    const picker = window.CityPicker;
    if (!picker || typeof picker.initCityPicker !== 'function') return;
    picker.initCityPicker(document.getElementById('city'), { mode: 'city' });
    picker.initCityPicker(document.getElementById('hometown'), { mode: 'hometown' });
    applyDefaultCityValues();
  }

  function applyDefaultCityValues() {
    const cityEl = document.getElementById('city');
    const hometownEl = document.getElementById('hometown');
    if (cityEl && !val('city')) {
      if (typeof cityEl._mqSetValue === 'function') cityEl._mqSetValue('太原市');
      else cityEl.value = '太原市';
    }
    if (hometownEl && !val('hometown')) {
      if (typeof hometownEl._mqSetValue === 'function') hometownEl._mqSetValue('山西省太原市');
      else hometownEl.value = '山西省太原市';
    }
  }

  const normalizeCityValue = (raw) => (CC.normalizeCityValue ? CC.normalizeCityValue(raw) : String(raw || '').trim());
  const normalizeHometownValue = (raw) => (CC.normalizeHometownValue ? CC.normalizeHometownValue(raw) : String(raw || '').trim());

  function validateCityFields() {
    if (CC.validateCityFields) {
      const cityHometownErr = CC.validateCityFields(val('city'), val('hometown'));
      if (cityHometownErr) return cityHometownErr;
    } else {
      const cityRaw = val('city');
      if (!cityRaw) return '请填写现居城市（如北京市、太原市）';
      const hometownRaw = val('hometown');
      if (!hometownRaw) return '请填写籍贯（如山西省太原市、广东省深圳市）';
    }
    const addressRaw = val('address');
    if (!addressRaw) return '请填写详细地址（到区即可，如小店区）';
    return null;
  }

  function validateRequiredFieldsForStep(stepId) {
    const fields = REQUIRED_FIELDS_BY_STEP[stepId] || [];
    for (const [id, message] of fields) {
      if (!val(id)) return message;
    }
    return null;
  }

  function collectHobbiesValue() {
    const preset = [...selectedHobbies];
    const customParts = parseDelimitedValue(val('hobbiesCustom'));
    return joinDelimitedValue([...preset, ...customParts]);
  }

  function fillHobbiesFromString(str) {
    const parts = parseDelimitedValue(str);
    selectedHobbies.clear();
    const customParts = [];
    parts.forEach((p) => {
      if (HOBBY_OPTIONS.includes(p) && selectedHobbies.size < TAG_LIMITS.hobbyTags) selectedHobbies.add(p);
      else customParts.push(p);
    });
    trimTagSet(selectedHobbies, TAG_LIMITS.hobbyTags);
    syncTagGrid(document.getElementById('hobbyTags'), selectedHobbies, TAG_LIMITS.hobbyTags);
    setVal('hobbiesCustom', joinDelimitedValue(customParts));
  }

  function escapeHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function highlightMatch(text, query) {
    const q = String(query || '').trim();
    if (!q) return escapeHtml(text);
    const lower = text.toLowerCase();
    const idx = lower.indexOf(q.toLowerCase());
    if (idx < 0) return escapeHtml(text);
    return `${escapeHtml(text.slice(0, idx))}<mark>${escapeHtml(text.slice(idx, idx + q.length))}</mark>${escapeHtml(text.slice(idx + q.length))}`;
  }

  function parseDelimitedValue(value) {
    return String(value || '').split(/[、，,]/).map((s) => s.trim()).filter(Boolean);
  }

  function joinDelimitedValue(items) {
    return items.join('、');
  }

  function initCombobox(inputId, options, cfg = {}) {
    const input = document.getElementById(inputId);
    if (!input || input.dataset.mqCombobox) return;
    input.dataset.mqCombobox = '1';
    input.classList.add(input.tagName === 'TEXTAREA' ? 'mq-textarea' : 'mq-input');

    const append = !!cfg.append;
    const chips = !!cfg.chips;
    const openOnFocus = cfg.openOnFocus !== false;
    const maxItems = cfg.maxItems || 10;
    const allOptions = (options || []).map((o) => String(o));
    const normalizeQuery = cfg.normalizeQuery || ((q) => String(q || '').trim().toLowerCase());
    const searchKey = cfg.searchKey || ((o) => String(o).toLowerCase());

    const wrap = document.createElement('div');
    wrap.className = 'mq-combobox' + (chips ? ' chips-mode' : '');
    input.parentNode.insertBefore(wrap, input);

    let chipItems = [];
    let chipBar = null;
    let renderChips = null;

    function getDraft() {
      return String(input.value || '').trim();
    }

    function addChipItem(item) {
      const t = String(item || '').trim();
      if (!t || chipItems.includes(t)) return false;
      chipItems.push(t);
      return true;
    }

    function commitDraftFromInput() {
      const raw = input.value;
      if (!raw.trim()) return;
      const segs = raw.split(/[、，,]/);
      if (segs.length > 1) {
        segs.slice(0, -1).forEach((s) => addChipItem(s));
        input.value = segs[segs.length - 1];
      }
      addChipItem(getDraft());
      input.value = '';
    }

    function getChipValue() {
      const items = [...chipItems];
      const draft = getDraft();
      if (draft && !items.includes(draft)) items.push(draft);
      return joinDelimitedValue(items);
    }

    if (chips) {
      chipBar = document.createElement('div');
      chipBar.className = 'mq-combobox-chips';
      chipBar.hidden = true;
      wrap.appendChild(chipBar);

      renderChips = function renderChips() {
        if (!chipItems.length) {
          chipBar.hidden = true;
          chipBar.innerHTML = '';
          return;
        }
        chipBar.hidden = false;
        chipBar.innerHTML = chipItems.map((item, i) =>
          `<span class="mq-combobox-chip" data-idx="${i}">${escapeHtml(item)}<button type="button" class="mq-combobox-chip-rm" aria-label="移除 ${escapeAttr(item)}">×</button></span>`
        ).join('') + '<button type="button" class="mq-combobox-clear">清空</button>';

        chipBar.querySelectorAll('.mq-combobox-chip-rm').forEach((btn) => {
          btn.addEventListener('click', (e) => {
            e.preventDefault();
            const chip = btn.closest('.mq-combobox-chip');
            const idx = parseInt(chip?.dataset.idx, 10);
            if (isNaN(idx)) return;
            chipItems.splice(idx, 1);
            renderChips();
            input.focus();
          });
        });

        chipBar.querySelector('.mq-combobox-clear')?.addEventListener('click', (e) => {
          e.preventDefault();
          chipItems = [];
          input.value = '';
          renderChips();
          input.focus();
        });
      };

      input._mqGetValue = getChipValue;
      input._mqSetValue = function setChipValue(str) {
        chipItems = parseDelimitedValue(str);
        input.value = '';
        renderChips();
      };
      input._mqRefreshChips = renderChips;
    }

    wrap.appendChild(input);

    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'mq-combobox-toggle';
    toggle.setAttribute('aria-label', '展开选项');
    toggle.setAttribute('aria-expanded', 'false');
    toggle.textContent = '▾';
    wrap.appendChild(toggle);

    const list = document.createElement('ul');
    list.className = 'mq-combobox-list';
    list.setAttribute('role', 'listbox');
    list.hidden = true;
    wrap.appendChild(list);

    let activeIdx = -1;

    function filterOptions(query) {
      const q = normalizeQuery(query);
      let opts = chips
        ? allOptions.filter((o) => !chipItems.includes(o))
        : allOptions.slice();
      if (!q) return opts.slice(0, maxItems);
      return opts.filter((o) => searchKey(o).includes(q)).slice(0, maxItems);
    }

    function setOpen(open) {
      wrap.classList.toggle('open', open);
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      list.hidden = !open;
    }

    function renderList(items) {
      if (!items.length) {
        setOpen(false);
        return;
      }
      list.innerHTML = items.map((item, i) =>
        `<li class="mq-combobox-item${i === activeIdx ? ' active' : ''}" role="option" data-value="${escapeAttr(item)}">${highlightMatch(item, input.value.trim())}</li>`
      ).join('');
      setOpen(true);
    }

    function closeList() {
      activeIdx = -1;
      setOpen(false);
    }

    function pick(value) {
      const v = String(value || '').trim();
      if (!v) return;
      if (chips) {
        commitDraftFromInput();
        addChipItem(v);
        input.value = '';
        renderChips();
      } else if (append && input.value.trim()) {
        const parts = input.value.split(/[、，,]/).map((s) => s.trim()).filter(Boolean);
        if (!parts.includes(v)) {
          input.value = `${input.value.trim()}、${v}`;
        }
      } else {
        input.value = v;
      }
      input.dispatchEvent(new Event('input', { bubbles: true }));
      closeList();
      input.focus();
    }

    function openList() {
      activeIdx = -1;
      renderList(filterOptions(chips ? getDraft() : input.value));
    }

    function onFieldInput() {
      activeIdx = -1;
      if (chips) {
        const raw = input.value;
        const segs = raw.split(/[、，,]/);
        if (segs.length > 1) {
          segs.slice(0, -1).forEach((s) => addChipItem(s));
          input.value = segs[segs.length - 1];
          renderChips();
        }
        renderList(filterOptions(getDraft()));
        return;
      }
      renderChips?.();
      renderList(filterOptions(input.value));
    }

    if (openOnFocus) input.addEventListener('focus', openList);
    input.addEventListener('input', onFieldInput);

    toggle.addEventListener('click', (e) => {
      e.preventDefault();
      if (list.hidden) {
        input.focus();
        openList();
      } else {
        closeList();
      }
    });

    list.addEventListener('mousedown', (e) => {
      e.preventDefault();
    });

    list.addEventListener('click', (e) => {
      const li = e.target.closest('.mq-combobox-item');
      if (li?.dataset.value) pick(li.dataset.value);
    });

    input.addEventListener('blur', () => {
      setTimeout(() => {
        if (chips && getDraft()) {
          commitDraftFromInput();
          renderChips();
        }
        if (!wrap.contains(document.activeElement)) closeList();
      }, 160);
    });

    input.addEventListener('keydown', (e) => {
      const items = [...list.querySelectorAll('.mq-combobox-item')];
      const query = chips ? getDraft() : input.value;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (list.hidden) openList();
        else {
          activeIdx = Math.min(activeIdx + 1, items.length - 1);
          renderList(filterOptions(query));
          list.querySelectorAll('.mq-combobox-item')[activeIdx]?.scrollIntoView({ block: 'nearest' });
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        activeIdx = Math.max(activeIdx - 1, 0);
        renderList(filterOptions(query));
        list.querySelectorAll('.mq-combobox-item')[activeIdx]?.scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'Enter') {
        if (!list.hidden && activeIdx >= 0 && items[activeIdx]) {
          e.preventDefault();
          pick(items[activeIdx].dataset.value);
        } else if (chips && getDraft()) {
          e.preventDefault();
          commitDraftFromInput();
          renderChips();
          closeList();
        }
      } else if (e.key === 'Escape') {
        closeList();
      }
    });

    renderChips?.();
  }

  const BIRTH_ITEM_H = 44;
  const BIRTH_LIST_MAX_H = 264;
  const BIRTH_AGE_MIN = 18;
  const BIRTH_AGE_MAX = 41;

  function buildBirthYearOptions() {
    const nowY = new Date().getFullYear();
    const maxYear = nowY - BIRTH_AGE_MIN;
    const minYear = nowY - BIRTH_AGE_MAX;
    const out = [];
    for (let y = maxYear; y >= minYear; y -= 1) {
      out.push({ value: String(y), label: String(y) });
    }
    return out;
  }

  function buildBirthMonthOptions() {
    const out = [];
    for (let m = 1; m <= 12; m += 1) {
      out.push({ value: String(m), label: `${m}月` });
    }
    return out;
  }

  function initVirtualScrollCombobox(input, cfg) {
    if (!input || input.dataset.mqBirthCombobox) return;
    input.dataset.mqBirthCombobox = '1';

    const allOptions = cfg.allOptions;
    const maxLen = cfg.maxLen || 4;
    const filterFn = cfg.filterFn;
    const siblingGroup = cfg.siblingGroup;

    const wrap = document.createElement('div');
    wrap.className = 'mq-combobox mq-birth-combobox';
    input.parentNode.insertBefore(wrap, input);
    wrap.appendChild(input);

    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-expanded', 'false');

    const listId = `${input.id || 'birth'}List`;

    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'mq-combobox-toggle';
    toggle.setAttribute('aria-label', cfg.toggleLabel || '展开选项');
    toggle.setAttribute('aria-expanded', 'false');
    toggle.textContent = '▾';
    wrap.appendChild(toggle);

    const list = document.createElement('ul');
    list.className = 'mq-combobox-list mq-birth-list';
    list.id = listId;
    list.setAttribute('role', 'listbox');
    list.hidden = true;
    wrap.appendChild(list);
    input.setAttribute('aria-controls', listId);

    let filtered = allOptions.slice();
    let activeIdx = -1;
    let rafPending = false;

    function closeSiblingComboboxes() {
      if (!siblingGroup) return;
      siblingGroup.querySelectorAll('.mq-birth-combobox.open').forEach((el) => {
        if (el !== wrap) {
          el.classList.remove('open');
          el.querySelector('.mq-combobox-toggle')?.setAttribute('aria-expanded', 'false');
          const siblingInput = el.querySelector('[role="combobox"]');
          siblingInput?.setAttribute('aria-expanded', 'false');
          const siblingList = el.querySelector('.mq-combobox-list');
          if (siblingList) siblingList.hidden = true;
        }
      });
    }

    function sanitize() {
      if (cfg.sanitize) cfg.sanitize(input, maxLen);
    }

    function filterOptions() {
      const q = String(input.value || '').trim();
      filtered = filterFn ? filterFn(q, allOptions) : allOptions.slice();
      if (activeIdx >= filtered.length) activeIdx = filtered.length - 1;
    }

    function setOpen(open) {
      wrap.classList.toggle('open', open);
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      input.setAttribute('aria-expanded', open ? 'true' : 'false');
      list.hidden = !open;
    }

    function closeList() {
      activeIdx = -1;
      setOpen(false);
    }

    function renderList() {
      if (!filtered.length) {
        list.innerHTML = '';
        closeList();
        return;
      }

      const scrollTop = list.scrollTop;
      const visibleCount = Math.ceil(BIRTH_LIST_MAX_H / BIRTH_ITEM_H) + 1;
      const buf = 4;
      let startIdx = Math.max(0, Math.floor(scrollTop / BIRTH_ITEM_H) - buf);
      let endIdx = Math.min(filtered.length, startIdx + visibleCount + buf * 2);
      if (endIdx - startIdx < visibleCount + buf) {
        startIdx = Math.max(0, endIdx - visibleCount - buf * 2);
      }

      const topPad = startIdx * BIRTH_ITEM_H;
      const bottomPad = (filtered.length - endIdx) * BIRTH_ITEM_H;

      const itemsHtml = filtered.slice(startIdx, endIdx).map((opt, i) => {
        const idx = startIdx + i;
        const active = idx === activeIdx ? ' active' : '';
        return `<li class="mq-combobox-item${active}" role="option" data-idx="${idx}" data-value="${escapeAttr(opt.value)}" aria-selected="${idx === activeIdx ? 'true' : 'false'}">${escapeHtml(opt.label)}</li>`;
      }).join('');

      list.innerHTML =
        `<li class="mq-birth-scroll-pad" aria-hidden="true" style="height:${topPad}px"></li>` +
        itemsHtml +
        `<li class="mq-birth-scroll-pad" aria-hidden="true" style="height:${bottomPad}px"></li>`;

      setOpen(true);
    }

    function scheduleRender() {
      if (rafPending) return;
      rafPending = true;
      requestAnimationFrame(() => {
        rafPending = false;
        renderList();
      });
    }

    function scrollActiveIntoView() {
      if (activeIdx < 0) return;
      const targetTop = activeIdx * BIRTH_ITEM_H;
      const viewTop = list.scrollTop;
      const viewBottom = viewTop + BIRTH_LIST_MAX_H;
      if (targetTop < viewTop) list.scrollTop = targetTop;
      else if (targetTop + BIRTH_ITEM_H > viewBottom) {
        list.scrollTop = targetTop + BIRTH_ITEM_H - BIRTH_LIST_MAX_H;
      }
    }

    function pick(value) {
      const v = String(value || '').trim();
      if (!v) return;
      input.value = v;
      sanitize();
      input.dispatchEvent(new Event('input', { bubbles: true }));
      closeList();
      input.focus();
    }

    function openList() {
      closeSiblingComboboxes();
      filterOptions();
      activeIdx = -1;
      const q = String(input.value || '').trim();
      if (q) {
        const exact = filtered.findIndex((o) => o.value === q);
        if (exact >= 0) activeIdx = exact;
      }
      setOpen(true);
      renderList();
      if (activeIdx >= 0) {
        list.scrollTop = Math.max(0, activeIdx * BIRTH_ITEM_H - BIRTH_ITEM_H * 2);
      } else {
        list.scrollTop = 0;
      }
    }

    input.addEventListener('input', () => {
      sanitize();
      filterOptions();
      activeIdx = -1;
      if (list.hidden) {
        if (filtered.length) openList();
        return;
      }
      list.scrollTop = 0;
      scheduleRender();
    });

    toggle.addEventListener('click', (e) => {
      e.preventDefault();
      if (list.hidden) {
        input.focus();
        openList();
      } else {
        closeList();
      }
    });

    list.addEventListener('mousedown', (e) => e.preventDefault());

    list.addEventListener('click', (e) => {
      const li = e.target.closest('.mq-combobox-item');
      if (li?.dataset.value != null) pick(li.dataset.value);
    });

    list.addEventListener('scroll', scheduleRender);

    input.addEventListener('blur', () => {
      setTimeout(() => {
        if (!wrap.contains(document.activeElement)) closeList();
      }, 160);
    });

    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (list.hidden) openList();
        else {
          activeIdx = Math.min(activeIdx + 1, filtered.length - 1);
          renderList();
          scrollActiveIntoView();
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (list.hidden) openList();
        else {
          activeIdx = Math.max(activeIdx - 1, 0);
          renderList();
          scrollActiveIntoView();
        }
      } else if (e.key === 'Enter') {
        if (!list.hidden && activeIdx >= 0 && filtered[activeIdx]) {
          e.preventDefault();
          pick(filtered[activeIdx].value);
        }
      } else if (e.key === 'Escape') {
        closeList();
      }
    });
  }

  function initBirthDate() {
    const yearInput = document.getElementById('birthYearInput');
    const monthInput = document.getElementById('birthMonthInput');
    if (!yearInput || !monthInput) return;

    const birthGroup = yearInput.closest('.mq-birth-ym') || yearInput.parentElement;
    const siblingCfg = { siblingGroup: birthGroup };

    initVirtualScrollCombobox(yearInput, {
      ...siblingCfg,
      allOptions: buildBirthYearOptions(),
      maxLen: 4,
      toggleLabel: '展开年份列表',
      sanitize: (el, len) => sanitizeBirthNumericInput(el, len),
      filterFn: (q, all) => {
        const s = String(q || '').trim();
        if (!s) return all.slice();
        return all.filter((o) => o.value.startsWith(s) || o.value.includes(s));
      },
    });

    initVirtualScrollCombobox(monthInput, {
      ...siblingCfg,
      allOptions: buildBirthMonthOptions(),
      maxLen: 2,
      toggleLabel: '展开月份列表',
      sanitize: (el, len) => {
        sanitizeBirthNumericInput(el, len);
        const n = parseInt(el.value, 10);
        if (n > 12) el.value = '12';
      },
      filterFn: (q, all) => {
        const s = String(q || '').trim();
        if (!s) return all.slice();
        return all.filter((o) => o.value.startsWith(s) || o.label.includes(s));
      },
    });
  }

  function getBirthFromForm() {
    const yearInput = document.getElementById('birthYearInput');
    const monthInput = document.getElementById('birthMonthInput');
    if (!yearInput || !monthInput) return { birthYear: '', birthMonth: '' };
    const y = String(yearInput.value || '').trim();
    const m = parseInt(monthInput.value, 10);
    if (!y || !m) return { birthYear: '', birthMonth: '' };
    return { birthYear: y, birthMonth: `${m}月` };
  }

  function prepareFormForSubmit() {
    syncPartnerAgeHidden();
    syncPartnerHeightHidden();
  }

  function setBirthOnForm(birthYear, birthMonth) {
    const yearInput = document.getElementById('birthYearInput');
    const monthInput = document.getElementById('birthMonthInput');
    if (!yearInput || !monthInput) return;
    const y = String(birthYear || '').trim();
    const m = parseBirthMonthNum(birthMonth);
    yearInput.value = y;
    monthInput.value = m ? String(m) : '';
  }

  function photoCount() {
    return serverPhotos.length + pendingFiles.length;
  }

  function setPhotoMsg(text, isErr) {
    const el = document.getElementById('photoMsg');
    if (!el) return;
    el.textContent = text || '';
    el.classList.toggle('err', !!isErr);
  }

  function friendlyPhotoError(message) {
    const raw = String(message || '').trim();
    if (!raw) return '照片上传失败，请检查照片格式和大小后再试。';
    const map = [
      [/qps|服务繁忙|request limit/i, '人脸检测服务较忙，请等待几秒后重新选图或稍后再试。'],
      [/额度已用完|daily request limit/i, '今日人脸检测次数已用完，请联系管理员或明天再试。'],
      [/完整人物主体|背影|远景|多人合照|遮挡/, '全身照可以上传，但请尽量用本人清晰完整、无遮挡的生活照，不要用背影、远景或多人合照。'],
      [/分辨率|像素|图片过小|照片太小|尺寸偏小/, '这张照片尺寸偏小，建议换一张更清晰、尺寸更大的照片。'],
      [/竖版|方形|风景|截图|构图/, '这张照片的构图不太适合做资料照，请上传本人清晰的正面、半身或全身生活照。'],
      [/光线|单调|偏暗|偏糊|模糊|细节太少|过于单调/, '这张照片光线或清晰度不太够，建议换一张光线自然、人物轮廓和脸部更清楚的照片。'],
      [/格式|JPG|PNG|WebP/, '请上传 JPG、PNG 或 WebP 格式的照片。'],
      [/5MB|大小/, '单张照片请控制在 5MB 以内。'],
      [/空/, '这张照片没有读到内容，请重新选择或拍摄一张。'],
    ];
    for (const [pattern, friendly] of map) {
      if (pattern.test(raw)) return friendly;
    }
    return raw;
  }

  function revokePendingPreviews() {
    pendingPreviews.forEach((url) => {
      try { URL.revokeObjectURL(url); } catch (_) {}
    });
    pendingPreviews.clear();
    pendingVerified.clear();
  }

  function normalizePhotoUrl(url) {
    if (!url) return '';
    let s = String(url).trim();
    try {
      const u = new URL(s, location.origin);
      s = u.pathname + u.search;
    } catch (_) {
      if (!s.startsWith('/')) return s;
    }
    // 编辑会话：若后端未签 access，把 editToken 挂到 file URL（img 无法带自定义头）
    const editSession = MemberAPI.getProfileEditSession?.();
    if (
      editSession?.editToken
      && /\/photos\/[^/]+\/file(?:\?|$)/.test(s)
      && !/[?&]access=/.test(s)
      && !/[?&]editToken=/.test(s)
    ) {
      s += (s.includes('?') ? '&' : '?') + `editToken=${encodeURIComponent(editSession.editToken)}`;
    }
    return s;
  }

  function canRemoveServerPhotos() {
    const editSession = MemberAPI.getProfileEditSession?.();
    if (isEditMode && editSession?.editToken && editSession?.memberId) return true;
    return isEditMode && !!MemberAPI.getLocalMemberId() && !!MemberAPI.getLocalMemberToken();
  }

  function renderPhotoGrid() {
    const grid = document.getElementById('photoGrid');
    if (!grid) return;
    const showServerRemove = canRemoveServerPhotos();
    const items = [];
    serverPhotos.forEach((p) => {
      const removing = removingPhotoId === p.photoId;
      const removeBtn = showServerRemove
        ? `<button type="button" data-action="remove-server" data-photo-id="${escapeAttr(p.photoId)}"${removing ? ' disabled' : ''}>${removing ? '…' : '移除'}</button>`
        : '';
      items.push(`
        <div class="mq-photo-thumb" data-kind="server" data-photo-id="${escapeAttr(p.photoId)}">
          <img src="${escapeAttr(normalizePhotoUrl(p.thumbUrl || p.listThumbUrl || p.url))}" alt="">
          ${removeBtn}
        </div>`);
    });
    pendingFiles.forEach((file, idx) => {
      const url = pendingPreviews.get(file) || '';
      items.push(`
        <div class="mq-photo-thumb" data-kind="pending" data-idx="${idx}">
          <img src="${escapeAttr(url)}" alt="">
          <button type="button" data-action="remove-pending" data-idx="${idx}">移除</button>
        </div>`);
    });
    grid.innerHTML = items.join('');
    grid.querySelectorAll('[data-action="remove-pending"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const i = parseInt(btn.dataset.idx, 10);
        if (isNaN(i) || i < 0 || i >= pendingFiles.length) return;
        const file = pendingFiles[i];
        const url = pendingPreviews.get(file);
        if (url) {
          try { URL.revokeObjectURL(url); } catch (_) {}
          pendingPreviews.delete(file);
        }
        pendingVerified.delete(file);
        pendingFiles.splice(i, 1);
        renderPhotoGrid();
        setPhotoMsg(pendingFiles.length || serverPhotos.length ? '' : '');
      });
    });
    grid.querySelectorAll('[data-action="remove-server"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const photoId = btn.dataset.photoId;
        if (photoId) removeServerPhoto(photoId);
      });
    });
  }

  async function removeServerPhoto(photoId) {
    const memberId = MemberAPI.getLocalMemberId();
    if (!memberId || !canRemoveServerPhotos()) return;
    if (removingPhotoId) return;
    removingPhotoId = photoId;
    renderPhotoGrid();
    setPhotoMsg('正在移除…');
    try {
      await MemberAPI.deletePhoto(memberId, photoId);
      serverPhotos = serverPhotos.filter((p) => p.photoId !== photoId);
      setPhotoMsg('照片已移除');
    } catch (e) {
      setPhotoMsg(e.message || '移除失败', true);
    } finally {
      removingPhotoId = null;
      renderPhotoGrid();
    }
  }

  function escapeAttr(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/</g, '&lt;');
  }

  function shouldNormalizePhoto(file) {
    const type = String(file?.type || '').toLowerCase();
    const name = String(file?.name || '').toLowerCase();
    return type.startsWith('image/') || /\.(jpe?g|png|webp)$/i.test(name);
  }

  function replaceExt(name, ext) {
    const base = String(name || 'photo').replace(/\.[^.]+$/, '') || 'photo';
    return `${base}${ext}`;
  }

  function canvasToBlob(canvas, type, quality) {
    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('照片转换失败，请换一张 JPG 或 PNG 照片再试。'));
      }, type, quality);
    });
  }

  function loadImageFromFile(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('这张照片暂时无法读取，请换一张清晰的 JPG、PNG 或 WebP 照片。'));
      };
      img.src = url;
    });
  }

  async function normalizeImageToJpeg(file) {
    const img = await loadImageFromFile(file);
    const maxSide = 2200;
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height));
    const width = Math.max(1, Math.round((img.naturalWidth || img.width) * scale));
    const height = Math.max(1, Math.round((img.naturalHeight || img.height) * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    let quality = 0.92;
    let blob = await canvasToBlob(canvas, 'image/jpeg', quality);
    while (blob.size > 5 * 1024 * 1024 && quality > 0.68) {
      quality -= 0.08;
      blob = await canvasToBlob(canvas, 'image/jpeg', quality);
    }
    if (blob.size > 5 * 1024 * 1024) {
      throw new Error('照片转换后仍超过 5MB，请换一张稍小一点或更清晰压缩后的照片。');
    }
    return new File([blob], replaceExt(file.name, '.jpg'), {
      type: 'image/jpeg',
      lastModified: file.lastModified || Date.now(),
    });
  }

  async function normalizePhotoFile(file) {
    if (!shouldNormalizePhoto(file)) return file;
    return normalizeImageToJpeg(file);
  }

  async function addPendingFiles(fileList) {
    const incoming = Array.from(fileList || []).filter((f) => f && f.size > 0);
    if (!incoming.length) return;
    const room = MAX_PHOTOS - photoCount();
    if (room <= 0) {
      setPhotoMsg(`最多 ${MAX_PHOTOS} 张照片`, true);
      return;
    }
    const picked = incoming.slice(0, room);
    setPhotoMsg(picked.some(shouldNormalizePhoto) ? '正在处理照片…' : '正在检测真人生活照…');
    let toAdd;
    try {
      toAdd = await Promise.all(picked.map(normalizePhotoFile));
    } catch (e) {
      setPhotoMsg(friendlyPhotoError(e.message), true);
      return;
    }

    const accepted = [];
    if (MemberAPI.isOnlineMode()) {
      setPhotoMsg('正在检测真人生活照…');
      for (let i = 0; i < toAdd.length; i += 1) {
        const file = toAdd[i];
        try {
          const result = await MemberAPI.verifyPortraitPhoto(file);
          if (!result.ok) {
            setPhotoMsg(friendlyPhotoError(result.reason || '真人生活照检测未通过'), true);
            continue;
          }
          pendingVerified.add(file);
          accepted.push(file);
        } catch (e) {
          setPhotoMsg(friendlyPhotoError(e.message), true);
          return;
        }
      }
      if (!accepted.length) return;
    } else {
      setPhotoMsg('请先通过服务器访问登记页后再上传照片', true);
      return;
    }

    if (toAdd.length < incoming.length) {
      setPhotoMsg(`最多 ${MAX_PHOTOS} 张，已添加 ${accepted.length} 张`, true);
    } else if (accepted.length < toAdd.length) {
      setPhotoMsg(`已添加 ${accepted.length} 张通过检测的照片`, true);
    } else if (MemberAPI.isOnlineMode()) {
      setPhotoMsg(accepted.length > 1 ? `已通过真人生活照检测，共 ${accepted.length} 张 ✓` : '照片已通过真人生活照检测 ✓');
    } else {
      setPhotoMsg('');
    }
    accepted.forEach((file) => {
      pendingFiles.push(file);
      try {
        pendingPreviews.set(file, URL.createObjectURL(file));
      } catch (_) {}
    });
    renderPhotoGrid();
  }

  function initPhotoPickers() {
    const onPick = async (e) => {
      const input = e.target;
      await addPendingFiles(input.files);
      input.value = '';
    };
    document.getElementById('photoCamera')?.addEventListener('change', onPick);
    document.getElementById('photoAlbum')?.addEventListener('change', onPick);
  }

  async function loadServerPhotos(memberId) {
    if (!memberId || !MemberAPI.isOnlineMode()) return;
    try {
      serverPhotos = await MemberAPI.listPhotos(memberId);
      renderPhotoGrid();
    } catch (e) {
      setPhotoMsg(e.message || '加载照片失败', true);
    }
  }

  function resetPhotos() {
    revokePendingPreviews();
    pendingFiles = [];
    pendingVerified.clear();
    serverPhotos = [];
    renderPhotoGrid();
    setPhotoMsg('');
  }

  async function uploadPendingPhotos(memberId) {
    if (!pendingFiles.length) return;
    const unverified = pendingFiles.filter((file) => !pendingVerified.has(file));
    if (unverified.length) {
      throw new Error('部分照片尚未通过真人生活照检测，请移除后重新选择本人照片');
    }
    setPhotoMsg('正在检测真人生活照并上传…');
    try {
      await MemberAPI.uploadPhotos(memberId, pendingFiles, null, { phone: val('phone') });
      revokePendingPreviews();
      pendingFiles = [];
      pendingVerified.clear();
      await loadServerPhotos(memberId);
      setPhotoMsg('照片已通过真人生活照检测并上传 ✓');
    } catch (e) {
      const msg = friendlyPhotoError(e.message);
      setPhotoMsg(msg, true);
      throw e;
    }
  }

  function setPartnerHint(id, label, mine) {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = mine ? `你的${label}：${mine}` : `对应你的${label}`;
  }

  function refreshPartnerMirrorHints() {
    const birth = getBirthFromForm();
    const birthStr = formatBirth({ birthYear: birth.birthYear, birthMonth: birth.birthMonth });
    const height = val('height');
    const education = val('education');
    const income = val('income');
    const city = val('city');
    const marital = val('marital');
    const children = val('children');
    const wantChildren = val('wantChildren');
    const smoking = val('smoking');
    const drinking = val('drinking');
    const housing = val('housing');
    const car = val('car');
    const occupation = val('occupation');
    const industry = val('industry');

    setPartnerHint('hintPartnerAge', '出生年月', birthStr !== '—' ? birthStr : '');
    setPartnerHint('hintPartnerHeight', '身高', height ? `${height} cm` : '');
    setPartnerHint('hintPartnerEducation', '学历', education);
    setPartnerHint('hintPartnerIncome', '收入', income);
    setPartnerHint('hintPartnerCity', '现居', city);
    setPartnerHint('hintPartnerMarital', '婚史', marital);
    const childBits = [children, wantChildren].filter(Boolean).join(' · ');
    setPartnerHint('hintPartnerChildren', '子女/生育', childBits);
    setPartnerHint('hintPartnerSmoking', '吸烟', smoking);
    setPartnerHint('hintPartnerDrinking', '饮酒', drinking);
    setPartnerHint('hintPartnerHousing', '住房', housing);
    setPartnerHint('hintPartnerCar', '车辆', car);
    const occ = [occupation, industry].filter(Boolean).join(' · ');
    setPartnerHint('hintPartnerOccupation', '职业/单位性质', occ);
    setPartnerHint('hintPartnerAppearance', '颜值类型', val('appearanceType'));

    const strip = document.getElementById('partnerMirrorStrip');
    if (strip) {
      const bits = [
        birthStr !== '—' ? birthStr : '',
        height ? `${height}cm` : '',
        education,
        city,
        marital,
      ].filter(Boolean);
      strip.innerHTML = bits.length
        ? `煤球看重三观契合 · 请先填「同频期待」· 基础门槛可展开后填 · 你的资料：<strong>${bits.join(' · ')}</strong>`
        : '煤球看重三观与人格同频 · 请先填写「同频期待」，基础门槛条件可展开后填';
    }
  }

  function focusActiveStepForm() {
    const stepEl = document.getElementById(STEPS[currentStep]?.id);
    if (!stepEl) return;
    stepEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    const firstField = stepEl.querySelector(
      'input:not([type="hidden"]):not([readonly]):not([disabled]), select:not([disabled]), textarea:not([readonly]):not([disabled])'
    );
    const coarsePointer = window.matchMedia('(pointer: coarse)').matches;
    if (coarsePointer || !firstField) return;
    try {
      firstField.focus({ preventScroll: true });
    } catch {
      firstField.focus();
    }
  }

  function showStep(n) {
    const stepChanged = lastRenderedStep !== null && lastRenderedStep !== n;
    lastRenderedStep = n;
    currentStep = n;
    STEPS.forEach((s, i) => {
      const el = document.getElementById(s.id);
      if (el) el.classList.toggle('hidden', i !== n);
    });
    els.dots.querySelectorAll('.mq-step-item').forEach((d, i) => {
      d.classList.toggle('on', i === n);
      d.classList.toggle('done', i < n);
      d.setAttribute('aria-current', i === n ? 'step' : 'false');
    });
    els.stepTitle.textContent = STEPS[n].title;
    els.stepCounter.textContent = `第 ${n + 1} 步 · 共 ${STEPS.length} 步`;
    if (els.stepProgressFill) {
      const pct = STEPS.length > 1 ? (n / (STEPS.length - 1)) * 100 : 100;
      els.stepProgressFill.style.width = `${pct}%`;
    }
    els.btnPrev.style.display = n > 0 ? 'block' : 'none';
    els.btnNext.textContent = n === STEPS.length - 1 ? '提交 · 成为会员' : '下一步';
    els.formError.textContent = '';
    if (n === STEPS.length - 1) {
      refreshPartnerMirrorHints();
      refreshPartnerRangeCtx();
      syncPartnerAgeHidden();
      syncPartnerHeightHidden();
      updatePartnerPrefsHint();
      refreshAppearancePrefGrid();
    }
    if (stepChanged) {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => focusActiveStepForm());
      });
    }
  }

  function val(id) {
    const el = document.getElementById(id);
    if (!el) return '';
    if (typeof el._mqGetValue === 'function') return el._mqGetValue().trim();
    return el.value.trim();
  }

  function setVal(id, v) {
    const el = document.getElementById(id);
    if (!el || v == null) return;
    if (v === '') {
      if (typeof el._mqSetValue === 'function') el._mqSetValue('');
      else el.value = '';
      return;
    }
    if (typeof el._mqSetValue === 'function') {
      el._mqSetValue(String(v));
      return;
    }
    el.value = String(v);
  }

  function setSelectVal(id, v) {
    const el = document.getElementById(id);
    if (!el || el.tagName !== 'SELECT') return;
    const s = v == null ? '' : String(v).trim();
    if (!s) {
      el.value = '';
      return;
    }
    if (![...el.options].some((o) => o.value === s)) {
      const opt = document.createElement('option');
      opt.value = s;
      opt.textContent = s;
      el.appendChild(opt);
    }
    el.value = s;
  }

  function mapCityPrefForSelect(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';
    if (['同城', '同省', '不限'].includes(s)) return s;
    if (s.includes('同城')) return '同城';
    if (s.includes('同省')) return '同省';
    if (s.includes('不限')) return '不限';
    return s;
  }

  function formatBirth(p) {
    if (!p?.birthYear) return '—';
    const month = p.birthMonth ? String(p.birthMonth).replace(/月$/, '') + '月' : '';
    return month ? `${p.birthYear}年${month}` : `${p.birthYear}年`;
  }

  function parseAgeRange(rangeStr) {
    const m = String(rangeStr || '').match(/(\d+)\s*[~～\-—]\s*(\d+)/);
    if (m) return { min: parseInt(m[1], 10), max: parseInt(m[2], 10) };
    return null;
  }

  function buildAgeRangeText(min, max) {
    if (min && max) return `${min}～${max}`;
    if (min) return `${min} 以上`;
    if (max) return `${max} 以下`;
    return '';
  }

  function validateBirthYearMonthField() {
    const yearInput = document.getElementById('birthYearInput');
    const monthInput = document.getElementById('birthMonthInput');
    const y = yearInput ? String(yearInput.value || '').trim() : '';
    const m = monthInput ? parseInt(monthInput.value, 10) : 0;
    if (!y && !m) return '请填写出生日期';
    if (!y) return '请填写出生年份';
    if (!m) return '请填写出生月份';
    if (!isValidBirthYearMonth(y, m)) {
      return `请填写 ${BIRTH_AGE_MIN}～${BIRTH_AGE_MAX} 岁对应的有效出生年月`;
    }
    return null;
  }

  function parseOptionalInt(id) {
    const n = parseInt(val(id), 10);
    return Number.isFinite(n) ? n : null;
  }

  function setHiddenRange(minId, maxId, min, max) {
    setVal(minId, min != null && !Number.isNaN(min) ? String(min) : '');
    setVal(maxId, max != null && !Number.isNaN(max) ? String(max) : '');
  }

  function getSelfAge() {
    const birth = getBirthFromForm();
    const y = parseBirthYearNum(birth.birthYear);
    if (!y) return null;
    const now = new Date();
    let age = now.getFullYear() - y;
    const m = parseBirthMonthNum(birth.birthMonth);
    if (m > 0 && m > now.getMonth() + 1) age -= 1;
    return age >= 18 && age <= 99 ? age : null;
  }

  function getSelfHeight() {
    const h = parseInt(val('height'), 10);
    return !isNaN(h) && h >= 140 && h <= 220 ? h : null;
  }

  function clampNum(n, lo, hi) {
    if (n == null || Number.isNaN(n)) return null;
    return Math.min(hi, Math.max(lo, n));
  }

  function formatRangeSummary(min, max, unit) {
    if (min != null && max != null) {
      return min === max ? `期望 ${min} ${unit}` : `期望 ${min}～${max} ${unit}`;
    }
    if (min != null) return `期望 ${min} ${unit} 以上`;
    if (max != null) return `期望 ${max} ${unit} 以下`;
    return '';
  }

  function normalizeRangeInputs(minId, maxId) {
    let min = parseOptionalInt(minId);
    let max = parseOptionalInt(maxId);
    if (min != null && max != null && min > max) {
      setVal(minId, String(max));
      setVal(maxId, String(min));
      const t = min;
      min = max;
      max = t;
    }
    return { min, max };
  }

  function syncPartnerAgeHidden() {
    const { min, max } = normalizeRangeInputs('partnerAgeMinInput', 'partnerAgeMaxInput');
    setHiddenRange('partnerAgeMin', 'partnerAgeMax', min, max);
    updateRangeSummary('partnerAgeSummary', min, max, '岁');
  }

  function syncPartnerHeightHidden() {
    const { min, max } = normalizeRangeInputs('partnerHeightMinInput', 'partnerHeightMaxInput');
    setHiddenRange('partnerHeightMin', 'partnerHeightMax', min, max);
    updateRangeSummary('partnerHeightSummary', min, max, 'cm');
  }

  function updateRangeSummary(id, min, max, unit) {
    const el = document.getElementById(id);
    if (!el) return;
    const text = formatRangeSummary(min, max, unit);
    el.textContent = text || '填写区间后可预览，如 28～35 岁';
    el.classList.toggle('is-empty', !text);
  }

  function suggestPartnerAgeRange() {
    const age = getSelfAge();
    const gender = val('gender');
    if (!age) return null;
    if (gender === '男') {
      return { min: clampNum(age - 5, 18, 70), max: clampNum(age + 2, 18, 70) };
    }
    if (gender === '女') {
      return { min: clampNum(age - 2, 18, 70), max: clampNum(age + 5, 18, 70) };
    }
    return { min: clampNum(age - 3, 18, 70), max: clampNum(age + 3, 18, 70) };
  }

  function suggestPartnerHeightRange() {
    const h = getSelfHeight();
    const gender = val('gender');
    if (!h) return null;
    if (gender === '男') {
      return { min: clampNum(h - 25, 140, 220), max: clampNum(h - 5, 140, 220) };
    }
    if (gender === '女') {
      return { min: clampNum(h + 5, 140, 220), max: clampNum(h + 20, 140, 220) };
    }
    return { min: clampNum(h - 10, 140, 220), max: clampNum(h + 10, 140, 220) };
  }

  const INCOME_BRACKET_SUGGEST_WAN = {
    '10 万以下': 10,
    '10～20 万': 10,
    '20～30 万': 20,
    '30～50 万': 30,
    '50～80 万': 50,
    '80 万以上': 80,
  };

  function parseStoredIncomeMin(raw) {
    if (!raw || raw === '不限') return null;
    const s = String(raw).trim();
    const direct = s.match(/^(\d+(?:\.\d+)?)/);
    if (direct) return parseFloat(direct[1]);
    if (INCOME_BRACKET_SUGGEST_WAN[s] != null) return INCOME_BRACKET_SUGGEST_WAN[s];
    return null;
  }

  function getPartnerIncomeMinWan() {
    const n = parseFloat(val('partnerIncomeMinInput'));
    if (!Number.isFinite(n) || n <= 0) return null;
    return n;
  }

  function syncPartnerIncomeSummary() {
    const wan = getPartnerIncomeMinWan();
    const el = document.getElementById('partnerIncomeSummary');
    if (!el) return;
    if (wan == null) {
      el.textContent = '填写最低收入后可预览，如「20 万」';
      el.classList.add('is-empty');
      return;
    }
    el.textContent = `已设：对方年收入不低于 ${wan} 万`;
    el.classList.remove('is-empty');
  }

  function syncPartnerIncomeMin() {
    const wan = getPartnerIncomeMinWan();
    setVal('partnerIncomeMin', wan != null ? `${wan}万` : '');
    syncPartnerIncomeSummary();
  }

  function suggestPartnerIncomeMinWan() {
    const selfIncome = val('income');
    if (!selfIncome) return null;
    return INCOME_BRACKET_SUGGEST_WAN[selfIncome] ?? null;
  }

  function refreshPartnerRangeCtx() {
    const ageCtx = document.getElementById('partnerAgeCtx');
    const heightCtx = document.getElementById('partnerHeightCtx');
    const ageMinInput = document.getElementById('partnerAgeMinInput');
    const ageMaxInput = document.getElementById('partnerAgeMaxInput');
    const hMinInput = document.getElementById('partnerHeightMinInput');
    const hMaxInput = document.getElementById('partnerHeightMaxInput');

    const selfAge = getSelfAge();
    const ageSuggest = suggestPartnerAgeRange();
    if (ageCtx) {
      if (selfAge && ageSuggest) {
        ageCtx.hidden = false;
        ageCtx.innerHTML = `你今年 <strong>${selfAge}</strong> 岁 · 常见填法 ${ageSuggest.min}～${ageSuggest.max} 岁`;
      } else {
        ageCtx.hidden = true;
        ageCtx.textContent = '';
      }
    }
    if (ageMinInput && ageMaxInput && ageSuggest && !ageMinInput.value && !ageMaxInput.value) {
      ageMinInput.placeholder = String(ageSuggest.min);
      ageMaxInput.placeholder = String(ageSuggest.max);
    }

    const selfH = getSelfHeight();
    const hSuggest = suggestPartnerHeightRange();
    if (heightCtx) {
      if (selfH && hSuggest) {
        heightCtx.hidden = false;
        heightCtx.innerHTML = `你的身高 <strong>${selfH} cm</strong> · 常见填法 ${hSuggest.min}～${hSuggest.max} cm`;
      } else {
        heightCtx.hidden = true;
        heightCtx.textContent = '';
      }
    }
    if (hMinInput && hMaxInput && hSuggest && !hMinInput.value && !hMaxInput.value) {
      hMinInput.placeholder = String(hSuggest.min);
      hMaxInput.placeholder = String(hSuggest.max);
    }

    const incomeCtx = document.getElementById('partnerIncomeCtx');
    const selfIncome = val('income');
    const incomeSuggest = suggestPartnerIncomeMinWan();
    const incomeInput = document.getElementById('partnerIncomeMinInput');
    if (incomeCtx) {
      if (selfIncome && incomeSuggest != null) {
        incomeCtx.hidden = false;
        incomeCtx.innerHTML = `你的年收入 <strong>${escapeHtml(selfIncome)}</strong> · 常见填法：最低 ${incomeSuggest} 万/年，或留空表示不限`;
      } else if (selfIncome) {
        incomeCtx.hidden = false;
        incomeCtx.innerHTML = `你的年收入 <strong>${escapeHtml(selfIncome)}</strong> · 请填写或快选最低收入要求`;
      } else {
        incomeCtx.hidden = true;
        incomeCtx.textContent = '';
      }
    }
    if (incomeInput && incomeSuggest != null && !incomeInput.value) {
      incomeInput.placeholder = String(incomeSuggest);
    }
    syncPartnerIncomeMin();
  }

  function fillPartnerRangePrefs(ageMin, ageMax, heightMin, heightMax) {
    const aMin = ageMin != null && ageMin !== '' ? parseInt(ageMin, 10) : null;
    const aMax = ageMax != null && ageMax !== '' ? parseInt(ageMax, 10) : null;
    const hMin = heightMin != null && heightMin !== '' ? parseInt(heightMin, 10) : null;
    const hMax = heightMax != null && heightMax !== '' ? parseInt(heightMax, 10) : null;
    setVal('partnerAgeMinInput', aMin != null && !Number.isNaN(aMin) ? String(aMin) : '');
    setVal('partnerAgeMaxInput', aMax != null && !Number.isNaN(aMax) ? String(aMax) : '');
    setVal('partnerHeightMinInput', hMin != null && !Number.isNaN(hMin) ? String(hMin) : '');
    setVal('partnerHeightMaxInput', hMax != null && !Number.isNaN(hMax) ? String(hMax) : '');
    syncPartnerAgeHidden();
    syncPartnerHeightHidden();
    refreshPartnerRangeCtx();
    updatePartnerPrefsHint();
  }

  function resetPartnerRangePrefs() {
    setVal('partnerAgeMinInput', '');
    setVal('partnerAgeMaxInput', '');
    setVal('partnerHeightMinInput', '');
    setVal('partnerHeightMaxInput', '');
    setVal('partnerIncomeMinInput', '');
    setSelectVal('partnerIncomeMinPreset', '');
    setVal('partnerIncomeMin', '');
    setHiddenRange('partnerAgeMin', 'partnerAgeMax', null, null);
    setHiddenRange('partnerHeightMin', 'partnerHeightMax', null, null);
    updateRangeSummary('partnerAgeSummary', null, null, '岁');
    updateRangeSummary('partnerHeightSummary', null, null, 'cm');
    syncPartnerIncomeSummary();
    refreshPartnerRangeCtx();
    updatePartnerPrefsHint();
  }

  function initEmploymentTypeSelects() {
    EmploymentType?.fillSelect?.(document.getElementById('industry'), '', '选填');
  }

  function initPartnerRangePrefs() {
    ['partnerAgeMinInput', 'partnerAgeMaxInput', 'partnerHeightMinInput', 'partnerHeightMaxInput'].forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      const onInput = () => {
        if (id.startsWith('partnerAge')) syncPartnerAgeHidden();
        else syncPartnerHeightHidden();
        updatePartnerPrefsHint();
      };
      el.addEventListener('input', onInput);
      el.addEventListener('change', onInput);
    });

    const incomeInput = document.getElementById('partnerIncomeMinInput');
    const incomePreset = document.getElementById('partnerIncomeMinPreset');
    if (incomeInput) {
      const onIncomeInput = () => {
        if (incomePreset?.value) incomePreset.value = '';
        syncPartnerIncomeMin();
        updatePartnerPrefsHint();
      };
      incomeInput.addEventListener('input', onIncomeInput);
      incomeInput.addEventListener('change', onIncomeInput);
    }
    if (incomePreset) {
      incomePreset.addEventListener('change', () => {
        if (incomeInput) incomeInput.value = incomePreset.value || '';
        syncPartnerIncomeMin();
        updatePartnerPrefsHint();
      });
    }

    ['birthYearInput', 'birthMonthInput', 'height', 'gender', 'income'].forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('input', refreshPartnerRangeCtx);
      el.addEventListener('change', refreshPartnerRangeCtx);
    });

    refreshPartnerRangeCtx();
    updatePartnerPrefsHint();
  }

  const PARTNER_PREFS_MIN_COUNT = 1;
  const PARTNER_PREFS_HINT_MSG = '请至少填写 1～2 项条件偏好，煤球也会帮你把关基础门槛';

  function countFilledPartnerPrefs() {
    let n = 0;
    const ageMin = parseInt(val('partnerAgeMin'), 10);
    const ageMax = parseInt(val('partnerAgeMax'), 10);
    if (!isNaN(ageMin) || !isNaN(ageMax)) n += 1;
    const hMin = parseInt(val('partnerHeightMin'), 10);
    const hMax = parseInt(val('partnerHeightMax'), 10);
    if (!isNaN(hMin) || !isNaN(hMax)) n += 1;
    if (val('partnerEducationMin')) n += 1;
    if (getPartnerIncomeMinWan() != null) n += 1;
    if (val('partnerCityPref') || val('preferredCities')) n += 1;
    if (val('partnerHousingPref')) n += 1;
    if (val('partnerCarPref')) n += 1;
    if (selectedOccupationPrefs.size) n += 1;
    return n;
  }

  function updatePartnerPrefsHint() {
    const el = document.getElementById('partnerPrefsHint');
    if (!el) return;
    const n = countFilledPartnerPrefs();
    el.classList.toggle('is-warning', n < PARTNER_PREFS_MIN_COUNT);
    if (n >= PARTNER_PREFS_MIN_COUNT) {
      el.textContent = n >= 2
        ? `已填写 ${n} 项条件偏好，煤球会据此把关基础门槛`
        : '建议再补 1 项条件偏好更完整；煤球也会帮你把关基础门槛';
    } else {
      el.textContent = PARTNER_PREFS_HINT_MSG;
    }
  }

  function initPartnerPrefsValidation() {
    const ids = [
      'partnerAgeMinInput', 'partnerAgeMaxInput',
      'partnerHeightMinInput', 'partnerHeightMaxInput',
      'partnerAgeMin', 'partnerAgeMax',
      'partnerHeightMin', 'partnerHeightMax',
      'partnerEducationMin', 'partnerIncomeMinInput', 'partnerIncomeMinPreset',
      'partnerCityPref', 'preferredCities',
      'partnerHousingPref', 'partnerCarPref',
    ];
    const onChange = () => updatePartnerPrefsHint();
    ids.forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('input', onChange);
      el.addEventListener('change', onChange);
    });
  }

  function initConsentDialog() {
    const dialog = document.getElementById('consentDialog');
    const titleEl = document.getElementById('consentDialogTitle');
    const bodyEl = document.getElementById('consentDialogBody');
    const closeBtn = document.getElementById('consentDialogClose');
    if (!dialog || !titleEl || !bodyEl) return;

    function openDoc(key) {
      const doc = CONSENT_DOCS[key];
      if (!doc) return;
      titleEl.textContent = doc.title;
      bodyEl.innerHTML = doc.html;
      dialog.classList.remove('hidden');
    }

    function closeDoc() {
      dialog.classList.add('hidden');
    }

    document.getElementById('btnShowConsentPrivacy')?.addEventListener('click', (e) => {
      e.preventDefault();
      openDoc('privacy');
    });
    document.getElementById('btnShowConsentMatch')?.addEventListener('click', (e) => {
      e.preventDefault();
      openDoc('matchmaking');
    });
    closeBtn?.addEventListener('click', closeDoc);
    dialog.addEventListener('click', (e) => {
      if (e.target === dialog) closeDoc();
    });
  }

  function validateStep(n) {
    const stepId = STEPS[n]?.id;
    if (n === 0) {
      if (!val('name')) return '请填写姓名';
      if (!val('seekingType')) return '请选择煤球频率';
      if (!val('gender')) return '请选择性别';
      const birthErr = validateBirthYearMonthField();
      if (birthErr) return birthErr;
      if (!/^1\d{10}$/.test(val('phone'))) return '请填写正确的手机号';
      if (!val('wechat')) return '请填写微信号，便于主理人通知匹配结果';
    }
    const requiredErr = validateRequiredFieldsForStep(stepId);
    if (requiredErr) return requiredErr;
    const seekingErr = validateSeekingDrivenFields(stepId);
    if (seekingErr) return seekingErr;
    if (stepId === 'step5' && photoCount() < 1) {
      return '请上传至少 1 张本人生活照';
    }
    if (stepId === 'step5' && !val('appearanceType')) {
      return '请选择你的颜值类型';
    }
    if (stepId === 'step5' && selectedSocialPrefs.size < 1) {
      return '请至少选择 1 个社交偏好';
    }
    if (stepId === 'step5' && selectedDuoCommModes.size < 1) {
      return '请至少选择 1 个相处沟通模式';
    }
    if (n === getCityStepIndex()) {
      const cityErr = validateCityFields();
      if (cityErr) return cityErr;
    }
    if (n === STEPS.length - 1) {
      syncPartnerAgeHidden();
      syncPartnerHeightHidden();
      const ageMin = parseInt(val('partnerAgeMin'), 10);
      const ageMax = parseInt(val('partnerAgeMax'), 10);
      if (!isNaN(ageMin) && (ageMin < 18 || ageMin > 70)) {
        return '期望年龄最小值请填写 18～70 岁之间';
      }
      if (!isNaN(ageMax) && (ageMax < 18 || ageMax > 70)) {
        return '期望年龄最大值请填写 18～70 岁之间';
      }
      if (!isNaN(ageMin) && !isNaN(ageMax) && ageMin > ageMax) {
        return '期望年龄：最小值不能大于最大值';
      }
      const hMin = parseInt(val('partnerHeightMin'), 10);
      const hMax = parseInt(val('partnerHeightMax'), 10);
      if (!isNaN(hMin) && (hMin < 140 || hMin > 220)) {
        return '期望身高最低值请填写 140～220 cm 之间';
      }
      if (!isNaN(hMax) && (hMax < 140 || hMax > 220)) {
        return '期望身高最高值请填写 140～220 cm 之间';
      }
      if (!isNaN(hMin) && !isNaN(hMax) && hMin > hMax) {
        return '期望身高：最低值不能大于最高值';
      }
      const incomeMinWan = getPartnerIncomeMinWan();
      if (incomeMinWan != null && (incomeMinWan < 1 || incomeMinWan > 500)) {
        return '期望最低收入请填写 1～500 万之间';
      }
      if (countFilledPartnerPrefs() < PARTNER_PREFS_MIN_COUNT) {
        updatePartnerPrefsHint();
        document.getElementById('partnerHardPrefs')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        return PARTNER_PREFS_HINT_MSG;
      }
      const consent = document.getElementById('consentAgree');
      if (!consent?.checked) {
        document.getElementById('registerConsentBlock')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        return '请阅读并勾选同意《用户服务与隐私协议》及《婚恋交友知情同意书》';
      }
      const consentSensitive = document.getElementById('consentSensitive');
      if (!consentSensitive?.checked) {
        document.getElementById('registerConsentBlock')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        return '请勾选同意自愿提供敏感信息（详细住址、证件照片等）的说明';
      }
    }
    return null;
  }

  function collectData() {
    syncPartnerIncomeMin();
    const ageMin = parseInt(val('partnerAgeMin'), 10);
    const ageMax = parseInt(val('partnerAgeMax'), 10);
    const heightMin = parseInt(val('partnerHeightMin'), 10);
    const heightMax = parseInt(val('partnerHeightMax'), 10);
    const partnerPrefs = {
      ageMin: !isNaN(ageMin) ? ageMin : null,
      ageMax: !isNaN(ageMax) ? ageMax : null,
      heightMin: !isNaN(heightMin) ? heightMin : null,
      heightMax: !isNaN(heightMax) ? heightMax : null,
      educationMin: val('partnerEducationMin'),
      incomeMin: val('partnerIncomeMin'),
      cityPreference: val('partnerCityPref'),
      preferredCities: val('preferredCities'),
      acceptMarital: val('acceptMaritalHistory'),
      acceptPartnerChildren: val('acceptPartnerChildren'),
      smokingTolerance: val('smokingTolerance'),
      drinkingTolerance: val('drinkingTolerance'),
      housingPref: val('partnerHousingPref'),
      carPref: val('partnerCarPref'),
      occupationPrefs: [...selectedOccupationPrefs],
      personalityPrefs: [...selectedPartnerTags],
      niceToHave: [...selectedNiceToHave],
      appearanceTypePrefs: [...selectedAppearancePrefs],
      sleepSchedulePref: val('sleepSchedulePref'),
      dietHabitPref: val('dietHabitPref'),
      fitnessHabitPref: val('fitnessHabitPref'),
      petAttitudePref: val('petAttitudePref'),
      socialHabitPref: val('socialHabitPref'),
    };

    const birth = getBirthFromForm();
    const cityNorm = normalizeCityValue(val('city'));
    const hometownNorm = normalizeHometownValue(val('hometown'));

    const payload = {
      name: val('name'),
      gender: val('gender'),
      birthYear: birth.birthYear,
      birthMonth: birth.birthMonth,
      phone: val('phone'),
      wechat: val('wechat'),
      city: cityNorm,
      address: val('address'),
      hometown: hometownNorm,
      height: val('height'),
      weight: val('weight'),
      education: val('education'),
      school: val('school'),
      occupation: val('occupation'),
      industry: val('industry'),
      income: val('income'),
      workPace: val('workPace'),
      careerLovePriority: val('careerLovePriority'),
      nearTermFocus: val('nearTermFocus'),
      marital: val('marital'),
      children: val('children'),
      housing: val('housing'),
      car: val('car'),
      smoking: val('smoking'),
      drinking: val('drinking'),
      sleepSchedule: val('sleepSchedule'),
      dietHabit: val('dietHabit'),
      fitnessHabit: val('fitnessHabit'),
      petAttitude: val('petAttitude'),
      socialHabit: val('socialHabit'),
      appearanceType: val('appearanceType'),
      mbti: val('mbti'),
      personalityTags: [...selectedTags],
      personalityDesc: val('personalityDesc'),
      feelsLovedDesc: val('feelsLovedDesc'),
      feelsInsecureDesc: val('feelsInsecureDesc'),
      loveExperience: val('loveExperience'),
      sincerityStyle: val('sincerityStyle'),
      relationshipInsight: val('relationshipInsight'),
      idealRelationship: val('idealRelationship'),
      hobbies: collectHobbiesValue(),
      socialPrefStyle: joinDelimitedValue([...selectedSocialPrefs]),
      socialMeetupPref: val('socialMeetupPref'),
      favoriteOfflineActivities: val('favoriteOfflineActivities'),
      onlineSocialStyle: val('onlineSocialStyle'),
      duoCommModes: joinDelimitedValue([...selectedDuoCommModes]),
      datingSpendStyle: val('datingSpendStyle'),
      socialAvoidPrefs: joinDelimitedValue([...selectedSocialAvoids]),
      loveLanguage: joinDelimitedValue([...selectedLoveLanguages]),
      conflictStyle: joinDelimitedValue([...selectedConflictStyles]),
      communicationPace: val('communicationPace'),
      familyBoundary: val('familyBoundary'),
      moneyStyle: val('moneyStyle'),
      seekingType: window.SeekingMode
        ? window.SeekingMode.canonicalizeSeekingType(val('seekingType'))
        : val('seekingType'),
      acceptLongDistance: val('acceptLongDistance'),
      ageRange: buildAgeRangeText(partnerPrefs.ageMin, partnerPrefs.ageMax),
      marriagePlan: val('marriagePlan'),
      wantChildren: val('wantChildren'),
      partnerAgeMin: partnerPrefs.ageMin,
      partnerAgeMax: partnerPrefs.ageMax,
      partnerHeightMin: partnerPrefs.heightMin,
      partnerHeightMax: partnerPrefs.heightMax,
      partnerEducationMin: partnerPrefs.educationMin,
      partnerIncomeMin: partnerPrefs.incomeMin,
      partnerCityPref: partnerPrefs.cityPreference,
      preferredCities: partnerPrefs.preferredCities,
      acceptMaritalHistory: partnerPrefs.acceptMarital,
      acceptPartnerChildren: partnerPrefs.acceptPartnerChildren,
      smokingTolerance: partnerPrefs.smokingTolerance,
      drinkingTolerance: partnerPrefs.drinkingTolerance,
      partnerHousingPref: partnerPrefs.housingPref,
      partnerCarPref: partnerPrefs.carPref,
      partnerOccupationPrefs: partnerPrefs.occupationPrefs,
      partnerPersonalityPrefs: partnerPrefs.personalityPrefs,
      niceToHaveTraits: partnerPrefs.niceToHave,
      appearanceTypePrefs: partnerPrefs.appearanceTypePrefs,
      sleepSchedulePref: partnerPrefs.sleepSchedulePref,
      dietHabitPref: partnerPrefs.dietHabitPref,
      fitnessHabitPref: partnerPrefs.fitnessHabitPref,
      petAttitudePref: partnerPrefs.petAttitudePref,
      socialHabitPref: partnerPrefs.socialHabitPref,
      partnerPrefs,
      source: linkEventId ? '互选联动' : '线上登记',
      eventId: linkEventId || undefined,
      eventNumber: linkEventNumber || undefined,
    };
    if (isEditMode) {
      const mid = MemberAPI.getLocalMemberId() || resolveMemberIdForSession();
      if (mid) payload.memberId = mid;
      const editSession = MemberAPI.getProfileEditSession?.();
      if (editSession?.editToken) payload.editToken = editSession.editToken;
      const legacyTok = MemberAPI.getLocalMemberToken?.();
      if (legacyTok) payload.token = legacyTok;
    }
    return payload;
  }

  function fillFormFromMember(member) {
    const p = member.profile || {};
    const v = member.values || {};
    const m = member.match || {};
    const pp = m.partnerPrefs || {};

    setVal('name', p.name);
    setVal('gender', p.gender);
    setBirthOnForm(p.birthYear, p.birthMonth);
    setVal('phone', p.phone);
    setVal('wechat', p.wechat);
    setVal('city', normalizeCityValue(p.city));
    setVal('address', p.address);
    setVal('hometown', normalizeHometownValue(p.hometown));
    setVal('height', p.height);
    setVal('weight', p.weight);
    setVal('education', p.education);
    setVal('school', p.school);
    setVal('occupation', p.occupation);
    setSelectVal('industry', p.industry);
    setVal('income', p.income);
    setSelectVal('workPace', p.workPace);
    setSelectVal('careerLovePriority', p.careerLovePriority);
    setSelectVal('nearTermFocus', p.nearTermFocus);
    setVal('marital', p.marital);
    setSelectVal('children', p.children);
    setVal('housing', p.housing);
    setVal('car', p.car);
    setSelectVal('smoking', p.smoking);
    setSelectVal('drinking', p.drinking);
    setSelectVal('sleepSchedule', p.sleepSchedule);
    setSelectVal('dietHabit', p.dietHabit);
    setSelectVal('fitnessHabit', p.fitnessHabit);
    setSelectVal('petAttitude', p.petAttitude);
    setSelectVal('socialHabit', p.socialHabit);
    refreshAppearanceTypeSelect();
    setSelectVal('appearanceType', p.appearanceType);
    setSelectVal('mbti', p.mbti);
    setVal('personalityDesc', v.personalityDesc);
    setVal('feelsLovedDesc', v.feelsLovedDesc);
    setVal('feelsInsecureDesc', v.feelsInsecureDesc);
    setSelectVal('loveExperience', v.loveExperience);
    setSelectVal('sincerityStyle', v.sincerityStyle);
    setVal('relationshipInsight', v.relationshipInsight);
    setVal('idealRelationship', v.idealRelationship);
    fillHobbiesFromString(v.hobbies);
    fillSocialPrefFromValue(v.socialPrefStyle);
    setSelectVal('socialMeetupPref', v.socialMeetupPref);
    setVal('favoriteOfflineActivities', v.favoriteOfflineActivities);
    setSelectVal('onlineSocialStyle', v.onlineSocialStyle);
    fillDuoCommModeFromValue(v.duoCommModes);
    setSelectVal('datingSpendStyle', v.datingSpendStyle);
    fillSocialAvoidFromValue(v.socialAvoidPrefs);
    fillLoveLanguageFromValue(v.loveLanguage);
    fillConflictStyleFromValue(v.conflictStyle);
    setSelectVal('communicationPace', v.communicationPace);
    setSelectVal('familyBoundary', v.familyBoundary);
    setSelectVal('moneyStyle', v.moneyStyle);
    setVal('seekingType', window.SeekingMode
      ? window.SeekingMode.canonicalizeSeekingType(m.seekingType)
      : m.seekingType);
    applySeekingModeUI();
    setVal('acceptLongDistance', m.acceptLongDistance);
    setVal('marriagePlan', m.marriagePlan);
    setVal('wantChildren', m.wantChildren);

    const legacyAge = parseAgeRange(m.ageRange);
    fillPartnerRangePrefs(
      pp.ageMin ?? legacyAge?.min,
      pp.ageMax ?? legacyAge?.max,
      pp.heightMin,
      pp.heightMax,
    );
    setSelectVal('partnerCityPref', mapCityPrefForSelect(pp.cityPreference));
    setSelectVal('partnerEducationMin', pp.educationMin);
    const incomeMinWan = parseStoredIncomeMin(pp.incomeMin);
    setVal('partnerIncomeMinInput', incomeMinWan != null ? String(incomeMinWan) : '');
    setSelectVal('partnerIncomeMinPreset', '');
    syncPartnerIncomeMin();
    setVal('preferredCities', pp.preferredCities);
    setSelectVal('acceptMaritalHistory', pp.acceptMarital);
    setSelectVal('acceptPartnerChildren', pp.acceptPartnerChildren);
    setSelectVal('smokingTolerance', pp.smokingTolerance);
    setSelectVal('drinkingTolerance', pp.drinkingTolerance);
    setSelectVal('sleepSchedulePref', pp.sleepSchedulePref);
    setSelectVal('dietHabitPref', pp.dietHabitPref);
    setSelectVal('fitnessHabitPref', pp.fitnessHabitPref);
    setSelectVal('petAttitudePref', pp.petAttitudePref);
    setSelectVal('socialHabitPref', pp.socialHabitPref);
    setSelectVal('partnerHousingPref', pp.housingPref);
    setSelectVal('partnerCarPref', pp.carPref);
    fillOccupationPrefsFromMember(pp);
    fillSetFromArray(selectedTags, v.personalityTags);
    trimTagSet(selectedTags, TAG_LIMITS.personalityTags);
    syncTagGrid(els.tagGrid, selectedTags, TAG_LIMITS.personalityTags);
    fillSetFromArray(selectedPartnerTags, pp.personalityPrefs);
    trimTagSet(selectedPartnerTags, TAG_LIMITS.partnerPersonalityTags);
    syncTagGrid(document.getElementById('partnerPersonalityTags'), selectedPartnerTags, TAG_LIMITS.partnerPersonalityTags);
    fillSetFromArray(selectedNiceToHave, pp.niceToHave, LEGACY_NICE_TO_HAVE_MAP);
    trimTagSet(selectedNiceToHave, TAG_LIMITS.niceToHaveTags);
    syncOrRebuildTagGrid('niceToHaveTags', NICE_TO_HAVE_TAGS, selectedNiceToHave, TAG_LIMITS.niceToHaveTags);
    fillAppearancePrefsFromMember(pp);

    const binding = member.meta?.eventBinding;
    if (binding?.eventId && binding?.number) {
      linkEventId = binding.eventId;
      linkEventNumber = binding.number;
      const row = document.getElementById('eventLinkRow');
      if (row) row.style.display = '';
      setVal('eventNumber', binding.number);
      setVal('eventIdDisplay', binding.eventId);
    }
  }

  function showFormForEdit() {
    els.cardWrap.classList.add('hidden');
    els.formWrap.classList.remove('hidden');
    showStep(0);
    const banner = document.getElementById('eventLinkBanner');
    if (banner) {
      banner.style.display = 'block';
      banner.innerHTML = '正在修改已有资料 · 提交后将更新保存';
    }
  }

  function clearFormFields() {
    const yearInput = document.getElementById('birthYearInput');
    const monthInput = document.getElementById('birthMonthInput');
    if (yearInput) yearInput.value = '';
    if (monthInput) monthInput.value = '';
    document.querySelectorAll('#formWrap input:not([readonly]), #formWrap select, #formWrap textarea').forEach((el) => {
      if (el.type === 'file') return;
      if (typeof el._mqSetValue === 'function') {
        el._mqSetValue('');
        return;
      }
      if (el.tagName === 'SELECT') el.selectedIndex = 0;
      else el.value = '';
    });
    selectedTags.clear();
    selectedHobbies.clear();
    selectedPartnerTags.clear();
    selectedNiceToHave.clear();
    selectedAppearancePrefs.clear();
    selectedOccupationPrefs.clear();
    selectedLoveLanguages.clear();
    selectedConflictStyles.clear();
    selectedSocialPrefs.clear();
    selectedDuoCommModes.clear();
    selectedSocialAvoids.clear();
    syncTagGrid(els.tagGrid, selectedTags, TAG_LIMITS.personalityTags);
    syncTagGrid(document.getElementById('hobbyTags'), selectedHobbies, TAG_LIMITS.hobbyTags);
    syncTagGrid(document.getElementById('partnerPersonalityTags'), selectedPartnerTags, TAG_LIMITS.partnerPersonalityTags);
    syncOrRebuildTagGrid('niceToHaveTags', NICE_TO_HAVE_TAGS, selectedNiceToHave, TAG_LIMITS.niceToHaveTags);
    syncOrRebuildTagGrid(
      'partnerOccupationPrefTags',
      getOccupationPrefTags(),
      selectedOccupationPrefs,
      TAG_LIMITS.occupationPrefs,
      { openTag: '不限' }
    );
    syncTagGrid(document.getElementById('loveLanguageTags'), selectedLoveLanguages, TAG_LIMITS.loveLanguage);
    syncTagGrid(document.getElementById('conflictStyleTags'), selectedConflictStyles, TAG_LIMITS.conflictStyle);
    syncTagGrid(document.getElementById('socialPrefTags'), selectedSocialPrefs, TAG_LIMITS.socialPref);
    syncTagGrid(document.getElementById('duoCommModeTags'), selectedDuoCommModes, TAG_LIMITS.duoCommMode);
    syncTagGrid(document.getElementById('socialAvoidTags'), selectedSocialAvoids, TAG_LIMITS.socialAvoid);
    refreshAppearancePrefGrid();
    refreshAppearanceTypeSelect();
    resetPartnerRangePrefs();
    applyDefaultCityValues();
  }

  function resetRegistrationState() {
    isEditMode = false;
    resetPhotos();
    clearFormFields();
    linkEventId = null;
    linkEventNumber = null;
  }

  function buildFreshRegisterUrl() {
    const u = new URL(location.href);
    u.searchParams.delete('edit');
    u.searchParams.set('new', '1');
    const keep = ['event', 'number', 'phone', 'gender'];
    [...u.searchParams.keys()].forEach((key) => {
      if (!keep.includes(key) && key !== 'new') u.searchParams.delete(key);
    });
    return u.pathname + u.search;
  }

  function startFriendRegistration() {
    if (!confirm('将为朋友开启全新登记，当前账号信息不会带入。是否继续？')) return;
    MemberAPI.clearMemberSession();
    resetRegistrationState();
    location.replace(buildFreshRegisterUrl());
  }

  function showMemberCard(member, saveMsg, linkMsg) {
    els.formWrap.classList.add('hidden');
    els.cardWrap.classList.remove('hidden');

    const saveEl = document.getElementById('cardSaveMsg');
    if (saveEl) {
      const parts = [saveMsg, linkMsg].filter(Boolean);
      if (parts.length) {
        saveEl.textContent = parts.join(' · ');
        saveEl.style.display = 'block';
      } else {
        saveEl.style.display = 'none';
      }
    }

    const p = member.profile || {};
    document.getElementById('cardName').textContent = p.name || '会员';
    document.getElementById('cardMemberId').textContent = member.memberId;

    const badge = document.getElementById('tierBadge');
    badge.textContent = member.tier || '体验会员';
    badge.classList.toggle('expired', member.expired);

    const expireEl = document.getElementById('cardExpire');
    const expireStr = MemberAPI.formatDate(member.expiresAt);
    if (member.expired) {
      expireEl.textContent = `已于 ${expireStr} 过期 · 请联系主理人续期`;
      expireEl.className = 'mq-expire bad';
    } else {
      expireEl.textContent = `有效期至 ${expireStr} · 剩余 ${member.daysLeft} 天`;
      expireEl.className = member.daysLeft <= 14 ? 'mq-expire warn' : 'mq-expire';
    }

    const pp = member.match?.partnerPrefs || {};
    const prefBits = [
      pp.ageMin && pp.ageMax ? `年龄 ${pp.ageMin}–${pp.ageMax}` : '',
      pp.educationMin ? `学历 ${pp.educationMin} 及以上` : '',
      pp.cityPreference || pp.preferredCities || '',
    ].filter(Boolean).join(' · ');

    const summaryRows = [
      { label: '基础', value: `${p.gender || '—'} · ${formatBirth(p)} · ${p.city || '—'}` },
      { label: '职业', value: `${p.occupation || '—'}${p.industry ? ' · ' + p.industry : ''}` },
      { label: '煤球频率', value: member.match?.seekingType || '—' },
      { label: '规划', value: prefBits || '—' },
      { label: '标签', value: (member.values?.personalityTags || []).join(' · ') || '—' },
    ];

    const summary = document.getElementById('cardSummary');
    summary.innerHTML = summaryRows.map((row) =>
      `<span class="mq-profile-chip"><small>${escapeHtml(row.label)}</small> ${escapeHtml(row.value)}</span>`
    ).join('');

    const assessLink = document.getElementById('btnAssessment');
    if (assessLink) {
      assessLink.href = MatchPreview.buildAssessmentCta(
        member.memberId,
        linkEventId,
        linkEventNumber,
        member.profile?.phone
      );
    }
    loadMatchPreviewAfterRegister(member);
  }

  async function loadMatchPreviewAfterRegister(member) {
    const wrap = document.getElementById('matchPreviewRegister');
    if (!wrap || !linkEventId || !linkEventNumber || !window.MatchPreview) return;
    wrap.style.display = 'block';
    const hintEl = document.getElementById('matchPreviewRegisterHint');
    if (hintEl) {
      hintEl.textContent = '资料已保存 · 完成煤球三观测评后，可看更精准的契合推荐（仍为模糊预览）';
    }
    await MatchPreview.loadAndRender(
      document.getElementById('matchPreviewRegisterList'),
      linkEventId,
      linkEventNumber,
      { limit: 3, stage: 'profile' }
    );
  }

  async function submitForm() {
    if (!MemberAPI.isOnlineMode()) {
      els.formError.textContent = MemberAPI.offlineMessage();
      return;
    }
    const cityErr = validateCityFields();
    if (cityErr) {
      els.formError.textContent = cityErr;
      showStep(getCityStepIndex());
      return;
    }
    els.btnNext.disabled = true;
    els.formError.textContent = '提交中…';
    try {
      prepareFormForSubmit();
      if (photoCount() < 1) {
        els.formError.textContent = '请上传至少 1 张本人生活照';
        const step5Idx = STEPS.findIndex((s) => s.id === 'step5');
        if (step5Idx >= 0) showStep(step5Idx);
        return;
      }
      const member = await MemberAPI.register(collectData());
      MemberAPI.persistMemberSession(member);
      if (pendingFiles.length) {
        try {
          await uploadPendingPhotos(member.memberId);
        } catch (photoErr) {
          const step5Idx = STEPS.findIndex((s) => s.id === 'step5');
          if (step5Idx >= 0) showStep(step5Idx);
          const friendly = friendlyPhotoError(photoErr.message);
          els.formError.textContent = `资料已保存，但照片还差一点：${friendly}`;
          setPhotoMsg(friendly, true);
          return;
        }
      }
      const saveMsg = member._updated
        ? '资料已更新并保存 ✓'
        : '登记成功，欢迎加入嘿！煤球 ✓';
      let linkMsg = '';
      if (member._linkedSubmission) {
        linkMsg = `已绑定本场编号 ${member._linkedSubmission.from} · 匹配结果将微信通知`;
      } else if (member._linkWarning) {
        linkMsg = member._linkWarning;
      }
      if (serverPhotos.length && !pendingFiles.length) {
        linkMsg = linkMsg ? `${linkMsg} · 照片已保存` : '照片已保存';
      }
      showMemberCard(member, saveMsg, linkMsg);
    } catch (e) {
      els.formError.textContent = e.message || '提交失败，请检查网络后重试';
    } finally {
      els.btnNext.disabled = false;
    }
  }

  els.btnPrev.addEventListener('click', () => {
    if (currentStep > 0) showStep(currentStep - 1);
  });

  els.btnNext.addEventListener('click', async () => {
    const err = validateStep(currentStep);
    if (err) {
      els.formError.textContent = err;
      els.formError.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      return;
    }
    if (currentStep < STEPS.length - 1) {
      showStep(currentStep + 1);
      return;
    }
    await submitForm();
  });

  document.getElementById('btnNewReg').addEventListener('click', startFriendRegistration);

  document.getElementById('btnEditProfile').addEventListener('click', () => {
    const id = MemberAPI.getLocalMemberId();
    if (!id) {
      location.search = '?edit=1';
      return;
    }
    location.href = `${location.pathname}?edit=1`;
  });

  function showOfflineBanner() {
    if (MemberAPI.isOnlineMode()) return;
    const banner = document.getElementById('offlineBanner');
    if (banner) {
      banner.textContent = MemberAPI.offlineMessage();
      banner.style.display = 'block';
    }
  }

  function resolveMemberIdForSession() {
    const editMode = params.get('edit') === '1';
    const fromUrl = params.get('memberId');
    if (editMode && fromUrl) {
      const trimmed = String(fromUrl).trim();
      if (trimmed) return trimmed;
    }
    return MemberAPI.getLocalMemberId();
  }

  async function enforceRegistrationGate() {
    if (!MemberAPI.isOnlineMode()) return;
    const isEditLink = params.get('edit') === '1' && params.get('editToken');
    if (isEditLink) return;
    try {
      const status = await MemberAPI.getRegisterStatus();
      if (status.enabled !== false) return;

      const id = resolveMemberIdForSession();
      if (id) {
        try {
          await MemberAPI.getMember(id);
          return;
        } catch (_) {}
      }
      location.replace('register-closed.html');
    } catch (_) {
      /* 网络异常时保留表单，由 offlineBanner 提示 */
    }
  }

  function extractEditTokenFromLocation() {
    const search = String(location.search || '');
    const hash = String(location.hash || '');
    let editToken = '';
    try {
      editToken = String(params.get('editToken') || '').trim();
    } catch (_) {}
    if (!editToken) {
      try {
        const m = search.match(/[?&]editToken=([^&#]*)/i)
          || hash.match(/[#&?]editToken=([^&]*)/i);
        if (m) {
          editToken = decodeURIComponent(String(m[1] || '').replace(/\+/g, '%20')).trim();
        }
      } catch (_) {}
    }
    // 兼容被当成空格的 +，以及首尾引号
    editToken = editToken.replace(/^["']|["']$/g, '').replace(/ /g, '+').trim();
    return editToken;
  }

  async function tryEditFromUrl() {
    const editFlag = String(params.get('edit') || '').trim();
    if (editFlag !== '1' && editFlag !== 'true') return false;
    const editToken = extractEditTokenFromLocation();
    if (!editToken) {
      els.formWrap.classList.remove('hidden');
      els.cardWrap.classList.add('hidden');
      els.formError.textContent = '编辑链接不完整（缺少 editToken），请联系主理人重新获取';
      return true;
    }
    if (!MemberAPI.verifyProfileEdit) {
      els.formWrap.classList.remove('hidden');
      els.cardWrap.classList.add('hidden');
      els.formError.textContent = '页面脚本未更新，请强制刷新（Ctrl+F5）后再打开编辑链接';
      return true;
    }
    const legacyMemberId = String(params.get('memberId') || '').trim();
    try {
      const result = await MemberAPI.verifyProfileEdit(editToken, legacyMemberId || undefined);
      const memberId = result.member?.memberId;
      if (!memberId) throw new Error('会员不存在');
      MemberAPI.saveProfileEditSession({
        memberId,
        editToken,
        expiresAt: result.expiresAt,
      });
      MemberAPI.saveLocalMemberId(memberId);
      isEditMode = true;
      serverPhotos = Array.isArray(result.photos) ? result.photos : [];
      MemberAPI.persistMemberSession(result.member);
      // 暂存会员，等 initTags 完成后再回填（避免标签网格尚未创建）
      window.__mqPendingEditMember = result.member;
      els.formWrap.classList.remove('hidden');
      els.cardWrap.classList.add('hidden');
      const banner = document.getElementById('eventLinkBanner');
      if (banner) {
        banner.style.display = 'block';
        const expText = result.expiresAt
          ? MemberAPI.formatDate(result.expiresAt)
          : '24小时内';
        banner.innerHTML = `正在修改资料 · 链接有效期至 <strong>${escapeHtml(expText)}</strong>`;
      }
      return true;
    } catch (e) {
      console.error('[edit-link] verify failed', e);
      els.formWrap.classList.remove('hidden');
      els.cardWrap.classList.add('hidden');
      const msg = String(e && e.message ? e.message : '').trim();
      els.formError.textContent = msg || '编辑链接无效或已过期，请联系主理人重新获取';
      return true;
    }
  }

  function applyPendingEditMember() {
    const member = window.__mqPendingEditMember;
    if (!member) return;
    window.__mqPendingEditMember = null;
    try {
      fillFormFromMember(member);
      els.formError.textContent = '';
    } catch (fillErr) {
      console.error('[edit-link] fillFormFromMember', fillErr);
      els.formError.textContent = `链接有效，但资料回填失败：${fillErr.message || fillErr}`;
    }
    renderPhotoGrid();
    showStep(0);
  }

  async function tryRestoreOrEdit() {
    if (await tryEditFromUrl()) return;
    if (params.get('new') === '1') {
      const banner = document.getElementById('eventLinkBanner');
      if (banner) {
        banner.style.display = 'block';
        if (linkEventId && linkEventNumber) {
          banner.innerHTML = `正在为朋友登记 · 已关联本场编号 <strong>${linkEventNumber}</strong> · 请填写 TA 的资料`;
        } else {
          banner.innerHTML = '正在为朋友登记 · 请填写 TA 的资料';
        }
      }
      showStep(0);
      return;
    }
    const editMode = params.get('edit') === '1';
    const id = resolveMemberIdForSession();
    if (!id || !MemberAPI.getBase()) return;
    try {
      const member = await MemberAPI.getMember(id);
      if (editMode) {
        isEditMode = true;
        fillFormFromMember(member);
        MemberAPI.persistMemberSession(member);
        await loadServerPhotos(id);
        showFormForEdit();
        return;
      }
      showMemberCard(member);
    } catch (_) {}
  }

  (async function init() {
    await enforceRegistrationGate();
    // 编辑链接优先校验：避免后续初始化异常导致误报「链接无效」
    const handledEdit = await tryEditFromUrl();
    initSlogan();
    initEventLink();
    initSteps();
    initTags();
    initCitySelects();
    initBirthDate();
    initEmploymentTypeSelects();
    initPhotoPickers();
    initPartnerPrefsValidation();
    initPartnerRangePrefs();
    initConsentDialog();
    document.getElementById('gender')?.addEventListener('change', () => {
      refreshAppearancePrefGrid();
      refreshAppearanceTypeSelect();
    });
    document.getElementById('appearanceType')?.addEventListener('change', refreshPartnerMirrorHints);
    document.getElementById('seekingType')?.addEventListener('change', applySeekingModeUI);
    applySeekingModeUI();
    if (handledEdit) {
      if (isEditMode) applyPendingEditMember();
      showOfflineBanner();
      return;
    }
    renderPhotoGrid();
    showStep(0);
    showOfflineBanner();
    await tryRestoreOrEdit();
  })();
})();
