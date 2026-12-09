/**
 * 煤球频率 → 登记表字段显隐（浏览器端）
 * 与 miniprogram/utils/seeking-mode.js 保持同步
 */
(function (global) {
  const SEEKING_OPTIONS = [
    {
      value: "玩乐探索",
      mode: "friend",
      short: "玩乐探索",
      hint: "轻松认识合拍的人。会弱化婚恋专项，突出性格、兴趣与相处节奏。"
    },
    {
      value: "想要恋爱",
      mode: "dating",
      short: "想要恋爱",
      hint: "认真谈一段关系。会展开情感经历、沟通节奏与择偶期待。"
    },
    {
      value: "认真择偶",
      mode: "marriage",
      short: "认真择偶",
      hint: "以长期择偶为导向。会展开婚恋规划、家庭边界与更完整的择偶条件。"
    },
    {
      value: "煤球随缘，不设限",
      mode: "open",
      short: "不设限",
      hint: "交友、恋爱都可以。字段更全面，可按心情慢慢填。"
    }
  ];

  const LEGACY_MODE_MAP = {
    认真交往: "dating",
    认真恋爱: "dating",
    想要恋爱: "dating",
    认真择偶: "marriage",
    玩乐探索: "friend",
    以结婚为前提: "marriage",
    以结婚为前提交往: "marriage",
    "先交朋友，自然发展": "friend",
    "同频社交，不设限": "open",
    "煤球社交，不设限": "open",
    "找朋友，轻松社交": "friend",
    "找朋友，轻松同频": "friend",
    "找对象，认真交往": "dating",
    "找对象，认真遇见": "dating",
    找结婚对象: "marriage",
    "找结婚对象，奔赴长期": "marriage",
    "煤球随缘，不设限": "open"
  };

  const FIELD_GROUPS = {
    romanceEmotion: ["loveExperience", "sincerityStyle", "relationshipInsight", "idealRelationship", "feelsLovedDesc", "feelsInsecureDesc"],
    relationshipPlan: ["acceptLongDistance", "marriagePlan", "wantChildren"],
    romanceTags: ["loveLanguage", "conflictStyle", "loveLanguageTags", "conflictStyleTags"],
    communicationPace: ["communicationPace"],
    familyMoney: ["familyBoundary", "moneyStyle"],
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

  const MODE_VISIBLE = {
    friend: {
      romanceEmotion: false,
      relationshipPlan: false,
      romanceTags: false,
      communicationPace: true,
      familyMoney: false,
      partnerMarital: false,
      partnerHardExtra: false
    },
    dating: {
      romanceEmotion: true,
      relationshipPlan: true,
      romanceTags: true,
      communicationPace: true,
      familyMoney: true,
      partnerMarital: true,
      partnerHardExtra: true
    },
    marriage: {
      romanceEmotion: true,
      relationshipPlan: true,
      romanceTags: true,
      communicationPace: true,
      familyMoney: true,
      partnerMarital: true,
      partnerHardExtra: true
    },
    open: {
      romanceEmotion: true,
      relationshipPlan: true,
      romanceTags: true,
      communicationPace: true,
      familyMoney: true,
      partnerMarital: true,
      partnerHardExtra: true
    }
  };

  const MODE_REQUIRED_EXTRA = {
    friend: ["communicationPace"],
    dating: [
      "loveExperience",
      "sincerityStyle",
      "communicationPace",
      "loveLanguage",
      "conflictStyle",
      "acceptLongDistance"
    ],
    marriage: [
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
    ],
    open: [
      "loveExperience",
      "sincerityStyle",
      "communicationPace",
      "loveLanguage",
      "conflictStyle",
      "acceptLongDistance"
    ]
  };

  function normalizeSeekingValue(raw) {
    return String(raw || "").trim();
  }

  function resolveSeekingMode(seekingType) {
    const v = normalizeSeekingValue(seekingType);
    if (!v) return "";
    if (LEGACY_MODE_MAP[v]) return LEGACY_MODE_MAP[v];
    if (/结婚|成家|择偶/.test(v)) return "marriage";
    if (/玩乐|探索/.test(v)) return "friend";
    if (/朋友|交友/.test(v) && !/不设限|恋爱|对象|交往/.test(v)) return "friend";
    if (/不设限|随缘/.test(v)) return "open";
    if (/对象|恋爱|交往|认真/.test(v)) return "dating";
    if (/朋友|社交/.test(v)) return "friend";
    return "open";
  }

  function canonicalizeSeekingType(raw) {
    const mode = resolveSeekingMode(raw);
    const opt = SEEKING_OPTIONS.find((o) => o.mode === mode);
    return opt ? opt.value : normalizeSeekingValue(raw);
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

  function getVisibility(seekingType) {
    const mode = resolveSeekingMode(seekingType) || "open";
    return Object.assign({ mode }, MODE_VISIBLE[mode] || MODE_VISIBLE.open);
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
    if (mode === "marriage") {
      return {
        marriagePlan: "结婚 / 成家计划",
        wantChildren: "关于孩子",
        acceptLongDistance: "接受异地吗？",
        communicationPace: "沟通与相处节奏"
      };
    }
    if (mode === "friend") {
      return {
        marriagePlan: "长期关系计划",
        wantChildren: "关于孩子",
        acceptLongDistance: "接受异地吗？",
        communicationPace: "社交与相处节奏"
      };
    }
    return {
      marriagePlan: "长期关系计划",
      wantChildren: "关于孩子",
      acceptLongDistance: "接受异地吗？",
      communicationPace: "沟通与相处节奏"
    };
  }

  global.SeekingMode = {
    SEEKING_OPTIONS,
    FIELD_GROUPS,
    resolveSeekingMode,
    canonicalizeSeekingType,
    getSeekingMeta,
    getVisibility,
    isFieldVisible,
    isFieldRequired,
    getPlanLabels
  };
})(typeof window !== "undefined" ? window : globalThis);
