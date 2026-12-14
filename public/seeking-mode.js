/**
 * 煤球频率 → 登记表字段显隐（浏览器端）
 * 与 miniprogram/utils/seeking-mode.js 保持同步
 *
 * 三个频率：
 * 1. 煤球随缘，轻松认识   → 只填轻松社交相关，隐藏婚恋专项
 * 2. 愿意主动，认识新朋友 → 只填轻松社交相关，隐藏婚恋专项
 * 3. 期待深度合拍的关系   → 展开婚恋 / 长期关系专项
 */
(function (global) {
  const SEEKING_OPTIONS = [
    {
      value: "煤球随缘，轻松认识",
      mode: "casual",
      short: "随缘认识",
      hint: "不刻意期待，遇到合得来的伙伴就聊，不强求结果"
    },
    {
      value: "愿意主动，认识新朋友",
      mode: "friend",
      short: "主动交友",
      hint: "希望拓展圈子，多认识有趣、同频的伙伴"
    },
    {
      value: "期待深度合拍的关系",
      mode: "deep",
      short: "深度合拍",
      hint: "希望遇见很契合的人，发展长期亲密关系"
    }
  ];

  const LEGACY_MODE_MAP = {
    "煤球随缘，轻松认识": "casual",
    "愿意主动，认识新朋友": "friend",
    "期待深度合拍的关系": "deep",
    积极社交: "friend",
    认真交往: "deep",
    认真恋爱: "deep",
    想要恋爱: "deep",
    认真择偶: "deep",
    玩乐探索: "friend",
    以结婚为前提: "deep",
    以结婚为前提交往: "deep",
    "先交朋友，自然发展": "friend",
    "同频社交，不设限": "casual",
    "煤球社交，不设限": "casual",
    "找朋友，轻松社交": "friend",
    "找朋友，轻松同频": "friend",
    "找对象，认真交往": "deep",
    "找对象，认真遇见": "deep",
    找结婚对象: "deep",
    "找结婚对象，奔赴长期": "deep",
    "煤球随缘，不设限": "casual",
    不设限: "casual"
  };

  const MODE_TO_OPTION = {
    casual: "煤球随缘，轻松认识",
    friend: "愿意主动，认识新朋友",
    deep: "期待深度合拍的关系",
    dating: "期待深度合拍的关系",
    marriage: "期待深度合拍的关系",
    open: "煤球随缘，轻松认识"
  };

  const FIELD_GROUPS = {
    romanceEmotion: ["loveExperience", "sincerityStyle", "relationshipInsight", "idealRelationship", "feelsLovedDesc", "feelsInsecureDesc"],
    relationshipPlan: ["acceptLongDistance", "marriagePlan", "wantChildren"],
    romanceTags: ["loveLanguage", "conflictStyle", "loveLanguageTags", "conflictStyleTags"],
    communicationPace: ["communicationPace"],
    familyMoney: ["familyBoundary", "moneyStyle"],
    maritalStatus: ["marital", "children"],
    partnerMarital: ["acceptMaritalHistory", "acceptPartnerChildren"],
    partnerHardExtra: [
      "partnerHousingPref",
      "partnerCarPref",
      "partnerEducationMin",
      "partnerIncomeMin",
      "partnerIncomeMinWan",
      "partnerOccupationPrefTags",
      "partnerOccupationPrefs"
    ]
  };

  const LIGHT_VISIBLE = {
    romanceEmotion: false,
    relationshipPlan: false,
    romanceTags: false,
    communicationPace: true,
    familyMoney: false,
    maritalStatus: false,
    partnerMarital: false,
    partnerHardExtra: false
  };

  const DEEP_VISIBLE = {
    romanceEmotion: true,
    relationshipPlan: true,
    romanceTags: true,
    communicationPace: true,
    familyMoney: true,
    maritalStatus: true,
    partnerMarital: true,
    partnerHardExtra: true
  };

  const MODE_VISIBLE = {
    casual: LIGHT_VISIBLE,
    friend: LIGHT_VISIBLE,
    deep: DEEP_VISIBLE,
    dating: DEEP_VISIBLE,
    marriage: DEEP_VISIBLE,
    open: LIGHT_VISIBLE
  };

  const DEEP_REQUIRED = [
    "loveExperience",
    "sincerityStyle",
    "communicationPace",
    "loveLanguage",
    "conflictStyle",
    "acceptLongDistance",
    "marriagePlan",
    "wantChildren",
    "familyBoundary",
    "moneyStyle"
  ];

  const MODE_REQUIRED_EXTRA = {
    casual: ["communicationPace"],
    friend: ["communicationPace"],
    deep: DEEP_REQUIRED,
    dating: ["loveExperience", "sincerityStyle", "communicationPace", "loveLanguage", "conflictStyle", "acceptLongDistance"],
    marriage: DEEP_REQUIRED,
    open: ["communicationPace"]
  };

  function normalizeSeekingValue(raw) {
    return String(raw || "").trim();
  }

  function resolveSeekingMode(seekingType) {
    const v = normalizeSeekingValue(seekingType);
    if (!v) return "";
    if (LEGACY_MODE_MAP[v]) return LEGACY_MODE_MAP[v];
    if (/深度合拍|结婚|成家|择偶|长期关系/.test(v)) return "deep";
    if (/随缘|轻松|不设限/.test(v)) return "casual";
    if (/主动|新朋友|广交|交友/.test(v)) return "friend";
    if (/朋友|社交/.test(v)) return "friend";
    if (/对象|恋爱|交往|认真/.test(v)) return "deep";
    return "casual";
  }

  function canonicalizeSeekingType(raw) {
    const mode = resolveSeekingMode(raw);
    return MODE_TO_OPTION[mode] || normalizeSeekingValue(raw);
  }

  function getSeekingMeta(seekingType) {
    const mode = resolveSeekingMode(seekingType);
    const opt = SEEKING_OPTIONS.find((o) => o.mode === mode);
    return {
      mode,
      value: normalizeSeekingValue(seekingType),
      short: (opt && opt.short) || "",
      hint: (opt && opt.hint) || "选择煤球频率后，表单会按你的目标展开对应问题。"
    };
  }

  function getSeekingOptionCards(seekingType) {
    const mode = resolveSeekingMode(seekingType);
    return SEEKING_OPTIONS.map((o, index) => ({
      value: o.value,
      mode: o.mode,
      title: o.value,
      desc: o.hint,
      index: index + 1,
      selected: !!mode && o.mode === mode
    }));
  }

  function getVisibility(seekingType) {
    const mode = resolveSeekingMode(seekingType) || "casual";
    return Object.assign({ mode }, MODE_VISIBLE[mode] || MODE_VISIBLE.casual);
  }

  function isFieldVisible(seekingType, fieldKey) {
    const vis = getVisibility(seekingType);
    const groups = Object.keys(FIELD_GROUPS);
    for (let i = 0; i < groups.length; i++) {
      const g = groups[i];
      if (FIELD_GROUPS[g].indexOf(fieldKey) >= 0) return !!vis[g];
    }
    return true;
  }

  function isFieldRequired(seekingType, fieldKey) {
    if (!isFieldVisible(seekingType, fieldKey)) return false;
    const mode = resolveSeekingMode(seekingType);
    if (!mode) return false;
    return (MODE_REQUIRED_EXTRA[mode] || []).indexOf(fieldKey) >= 0;
  }

  function getPlanLabels(seekingType) {
    const mode = resolveSeekingMode(seekingType);
    if (mode === "deep" || mode === "marriage") {
      return {
        marriagePlan: "结婚 / 成家计划",
        wantChildren: "关于孩子",
        acceptLongDistance: "接受异地吗？",
        communicationPace: "沟通与相处节奏"
      };
    }
    return {
      marriagePlan: "长期关系计划",
      wantChildren: "关于孩子",
      acceptLongDistance: "接受异地吗？",
      communicationPace: "社交与相处节奏"
    };
  }

  global.SeekingMode = {
    SEEKING_OPTIONS,
    FIELD_GROUPS,
    resolveSeekingMode,
    canonicalizeSeekingType,
    getSeekingMeta,
    getSeekingOptionCards,
    getVisibility,
    isFieldVisible,
    isFieldRequired,
    getPlanLabels
  };
})(typeof window !== "undefined" ? window : globalThis);
