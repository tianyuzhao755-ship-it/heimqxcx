/**
 * 服务优先级规则配置（红娘 1v1 转化参考，不参与匹配）
 *
 * 设计目标：优先识别「婚恋意愿强 + 经济质量高 + 易服务」的会员
 * 修改权重 / 关键词 / 星级阈值请只改本文件。
 */

module.exports = {
  version: 'rules-v2',

  totalMax: 100,

  /**
   * v2 权重说明（面向 1v1 转化）：
   * - 婚恋意愿 32：是否值得投入人工跟进
   * - 客户价值 22：收入/资产/学历（转化与付费潜力）
   * - 服务成功率 28：择偶条件是否合理、能否促成
   * - 资料可信度 18：资料真实完整度（非「填了就有分」）
   */
  weights: {
    marriageIntent: 32,
    clientValue: 22,
    serviceSuccess: 28,
    credibility: 18,
  },

  starThresholds: [
    { min: 85, stars: 5 },
    { min: 70, stars: 4 },
    { min: 55, stars: 3 },
    { min: 40, stars: 2 },
    { min: 0, stars: 1 },
  ],

  marriageIntent: {
    seekingTypeScores: {
      '以结婚为前提交往': 14,
      '认真恋爱': 11,
      '先交朋友，自然发展': 6,
      '同频社交，不设限': 3,
    },
    seekingTypeDefault: 4,
    urgencyKeywords: [
      { re: /一年|1年|两年内|2年|尽快|马上|近期|半年|今年|明年/u, score: 10 },
      { re: /结婚|成家|步入婚姻|经营家庭|组建家庭|领证|婚礼/u, score: 8 },
      { re: /稳定|长期|认真|规划|打算/u, score: 5 },
    ],
    marriagePlanMax: 12,
    descMax: 6,
  },

  /** 客户价值：收入分档是核心（最高 12 分） */
  clientValue: {
    incomeByRank: {
      6: 12,
      5: 10,
      4: 8,
      3: 6,
      2: 4,
      1: 2,
    },
    incomeMax: 12,
    housingScores: {
      '自有': 4,
      '与父母同住': 3,
      '计划购房': 3,
      '租房': 1,
    },
    housingMax: 4,
    carHas: 3,
    carMax: 3,
    educationByRank: {
      5: 3,
      4: 3,
      3: 2,
      2: 1,
      1: 1,
    },
    educationMax: 3,
  },

  serviceSuccess: {
    subMax: 4,
    ageRange: {
      idealWidthMax: 12,
      acceptableWidthMax: 20,
      selfOffsetIdeal: 8,
      selfOffsetAcceptable: 15,
    },
  },

  credibility: {
    completeness: 6,
    hobbies: 3,
    personalityTags: 3,
    occupation: 3,
    descLength: 3,
    descLengthTiers: [
      { min: 120, score: 3 },
      { min: 60, score: 2 },
      { min: 20, score: 1 },
    ],
    hobbiesMinTags: 3,
    tagsMinCount: 3,
    /** 稳定职业关键词加分 */
    occupationStableKeywords: [
      { re: /公务员|事业编|国企|央企|编制|教师|医生|律师|审计/u, score: 1 },
      { re: /经理|总监|主管|工程师|产品|运营|金融|银行/u, score: 0.5 },
    ],
    occupationStableMax: 1,
  },
};
