/**
 * 防伪装隐蔽式 66 道婚恋适配测评
 * 模块：自我与人际18 | 人生与资源20 | 家庭与代际14 | 日常习惯4 | 人际底线10（置末）
 * - Likert 5 级：1完全不同意 … 5完全同意；reversed 题得分反转
 * - 底线题 type=choice 二选一迫选；家庭期待题可为多选一
 */
module.exports = [
  // ══ 一、自我与人际相处（18）══
  { id: 'q01', module: 'personality', text: '遇到压力大的事情，我更愿意找身边的人倾诉出来。', type: 'likert', dimension: 'anxiousAttachment', weights: { anxiousAttachment: 1 } },
  { id: 'q02', module: 'personality', text: '周末休息的时候，我更愿意和朋友一起聚会热闹。', type: 'likert', dimension: 'extraversion', weights: { extraversion: 1 } },
  { id: 'q03', module: 'personality', text: '我做任何事情，都会提前做好规划，很少临时赶工。', type: 'likert', dimension: 'conscientiousness', weights: { conscientiousness: 1 } },
  { id: 'q04', module: 'personality', text: '身边的人难过的时候，我会优先安抚对方的情绪。', type: 'likert', dimension: 'agreeableness', weights: { agreeableness: 1 } },
  { id: 'q05', module: 'personality', text: '和亲近的人产生分歧，我会主动找机会把话说开。', type: 'likert', dimension: 'activeCommunication', weights: { activeCommunication: 1 } },
  { id: 'q06', module: 'personality', text: '我很少会因为别人的一句话，就胡思乱想很久。', type: 'likert', dimension: 'emotionalStability', weights: { emotionalStability: 1 } },
  { id: 'q07', module: 'personality', text: '我答应别人的事情，几乎都会做到，很少食言。', type: 'likert', dimension: 'conscientiousness', weights: { conscientiousness: 1 } },
  { id: 'q08', module: 'personality', text: '社交结束之后，我需要花很长时间独处来恢复精力。', type: 'likert', reversed: true, dimension: 'extraversion', weights: { extraversion: 1 } },
  { id: 'q09', module: 'personality', text: '我经常会因为做错了小事，就自责很久。', type: 'likert', reversed: true, dimension: 'emotionalStability', weights: { emotionalStability: 1 } },
  { id: 'q10', module: 'personality', text: '我很愿意帮朋友解决他们的困难，哪怕会耽误自己的时间。', type: 'likert', dimension: 'agreeableness', weights: { agreeableness: 1 } },
  { id: 'q11', module: 'personality', text: '我做事情很有条理，东西都会放在固定的位置。', type: 'likert', dimension: 'conscientiousness', weights: { conscientiousness: 1 } },
  { id: 'q12', module: 'personality', text: '我很喜欢尝试新鲜的事物，比如新的美食、新的玩法。', type: 'likert', dimension: 'openness', weights: { openness: 1 } },
  { id: 'q13', module: 'personality', text: '和朋友闹别扭后，我会先等对方来主动找我。', type: 'likert', reversed: true, dimension: 'activeCommunication', weights: { activeCommunication: 1 } },
  { id: 'q14', module: 'personality', text: '我很少会对别人的事情指手画脚，哪怕我觉得不对。', type: 'likert', dimension: 'agreeableness', weights: { agreeableness: 1 } },
  { id: 'q15', module: 'personality', text: '我很容易就能适应新的环境和新的朋友。', type: 'likert', dimension: 'openness', weights: { openness: 1 } },
  { id: 'q16', module: 'personality', text: '我觉得大部分人都是值得信任的。', type: 'likert', dimension: 'secureAttachment', weights: { secureAttachment: 1 } },
  { id: 'q17', module: 'personality', text: '我经常会忘记一些不重要的小事。', type: 'likert', reversed: true, dimension: 'conscientiousness', weights: { conscientiousness: 1 } },
  { id: 'q18', module: 'personality', text: '我觉得人生就是要不断尝试，不能一直待在舒适区。', type: 'likert', dimension: 'openness', weights: { openness: 1 } },

  // ══ 二、人生与资源选择（20）══
  { id: 'q19', module: 'values', text: '如果有一笔闲置的存款，我会优先存起来，以备不时之需。', type: 'likert', dimension: 'savings', weights: { savings: 1 } },
  { id: 'q20', module: 'values', text: '我觉得人生最重要的，是把自己的事业做好，实现自我价值。', type: 'likert', dimension: 'careerPriority', weights: { careerPriority: 1 } },
  { id: 'q21', module: 'values', text: '我愿意为了更稳定的生活，放弃一些可能的发展机会。', type: 'likert', dimension: 'riskLow', weights: { riskLow: 1 } },
  { id: 'q22', module: 'values', text: '我觉得超前消费、提前享受生活，是完全可以接受的。', type: 'likert', reversed: true, dimension: 'savings', weights: { savings: 1 } },
  { id: 'q23', module: 'values', text: '空闲的时间，我更愿意用来学习新的技能，提升自己。', type: 'likert', dimension: 'selfImprovement', weights: { selfImprovement: 1 } },
  { id: 'q24', module: 'values', text: '我觉得赚更多的钱，是人生最重要的目标之一。', type: 'likert', dimension: 'wealthAchievement', weights: { wealthAchievement: 1 } },
  { id: 'q25', module: 'values', text: '如果有机会，我愿意去外地甚至国外工作，赚更多的钱。', type: 'likert', dimension: 'remoteAcceptance', weights: { remoteAcceptance: 1 } },
  { id: 'q26', module: 'values', text: '我觉得钱是赚出来的，不是省出来的。', type: 'likert', dimension: 'spending', weights: { spending: 1 } },
  { id: 'q27', module: 'values', text: '我更愿意找一份稳定的工作，哪怕工资不高，也不想去冒风险创业。', type: 'likert', dimension: 'riskLow', weights: { riskLow: 1 } },
  { id: 'q28', module: 'values', text: '我觉得人这一辈子，最重要的是开心，不用那么拼。', type: 'likert', dimension: 'lifePriority', weights: { lifePriority: 1 } },
  { id: 'q29', module: 'values', text: '我会每个月固定存一部分钱，不管赚多赚少。', type: 'likert', dimension: 'savings', weights: { savings: 1 } },
  { id: 'q30', module: 'values', text: '我愿意帮亲戚解决经济困难，哪怕自己要省一点。', type: 'likert', dimension: 'familyHelp', weights: { familyHelp: 1 } },
  { id: 'q31', module: 'values', text: '我觉得投资有风险，所以我宁愿把钱存银行，也不会去买股票基金。', type: 'likert', dimension: 'riskLow', weights: { riskLow: 1 } },
  { id: 'q32', module: 'values', text: '我觉得人要及时行乐，赚的钱就要花在自己身上。', type: 'likert', dimension: 'spending', weights: { spending: 1 } },
  { id: 'q33', module: 'values', text: '我愿意为了家人，放弃自己的事业发展机会。', type: 'likert', dimension: 'familyPriority', weights: { familyPriority: 1 } },
  { id: 'q34', module: 'values', text: '我觉得未来的生活，只要安稳就好，不用大富大贵。', type: 'likert', dimension: 'stabilityAchievement', weights: { stabilityAchievement: 1 } },
  { id: 'q35', module: 'values', text: '如果朋友找我借钱，我会毫不犹豫地借给他，只要我有。', type: 'likert', dimension: 'interpersonalGiving', weights: { interpersonalGiving: 1 } },
  { id: 'q36', module: 'values', text: '我觉得年轻人就应该多闯闯，不能太安于现状。', type: 'likert', reversed: true, dimension: 'riskLow', weights: { riskLow: 1 } },
  { id: 'q37', module: 'values', text: '我会把大部分的收入，都花在自己的享受上，比如旅行、买东西。', type: 'likert', dimension: 'spending', weights: { spending: 1 } },
  { id: 'q38', module: 'values', text: '我觉得事业成功，比家庭幸福更能证明一个人的价值。', type: 'likert', dimension: 'careerPriority', weights: { careerPriority: 1 } },

  // ══ 三、家庭与代际观念（14）══
  { id: 'q39', module: 'family', text: '我觉得，长辈有权给晚辈的生活提出建议，哪怕晚辈不想听。', type: 'likert', dimension: 'elderInterferenceAccept', weights: { elderInterferenceAccept: 1 } },
  { id: 'q40', module: 'family', text: '我觉得，成年之后，赡养父母是每个子女必须要做的事。', type: 'likert', dimension: 'parentCareDuty', weights: { parentCareDuty: 1 } },
  { id: 'q41', module: 'family', text: '我完全可以理解，有些年轻人选择一辈子不生孩子的做法。', type: 'likert', dimension: 'dinkAcceptance', weights: { dinkAcceptance: 1 } },
  { id: 'q42', module: 'family', text: '我觉得，成年晚辈和长辈长期住在一起，是很正常的事情。', type: 'likert', dimension: 'cohabitAcceptance', weights: { cohabitAcceptance: 1 } },
  { id: 'q43', module: 'family', text: '我觉得，逢年过节，晚辈必须要回老家陪长辈过年。', type: 'likert', dimension: 'traditionalFilial', weights: { traditionalFilial: 1 } },
  { id: 'q44', module: 'family', text: '我觉得，养育孩子，父母双方必须要各出一半的力，不能只靠一方。', type: 'likert', dimension: 'parentingEquality', weights: { parentingEquality: 1 } },
  { id: 'q45', module: 'family', text: '我觉得，彩礼嫁妆只是形式，不用设太高的门槛。', type: 'likert', reversed: true, dimension: 'traditionalMarriage', weights: { traditionalMarriage: 1 } },
  { id: 'q46', module: 'family', text: '我觉得，父母的养老钱，应该由子女来出，不用父母自己准备。', type: 'likert', dimension: 'parentCareDuty', weights: { parentCareDuty: 1 } },
  { id: 'q47', module: 'family', text: '我觉得，生孩子是人生必须要经历的事情，不然人生不完整。', type: 'likert', dimension: 'mustHaveChildren', weights: { mustHaveChildren: 1 } },
  { id: 'q48', module: 'family', text: '我觉得，晚辈的事情，长辈不应该插手，哪怕是好心。', type: 'likert', reversed: true, dimension: 'elderInterferenceAccept', weights: { elderInterferenceAccept: 1 } },
  { id: 'q49', module: 'family', text: '我觉得，结婚后小家庭与双方原生家庭的关系，不必完全对等，有一方更亲近些也正常。', type: 'likert', dimension: 'traditionalMarriage', weights: { traditionalMarriage: 1 } },
  { id: 'q50', module: 'family', text: '我觉得，双方父母的养老，应该两个人一起承担，不分你我。', type: 'likert', dimension: 'parentCareEqual', weights: { parentCareEqual: 1 } },
  { id: 'q51', module: 'family', text: '关于孩子教育，我更倾向由父母双方主要决定，长辈以支持和配合为主。', type: 'likert', dimension: 'parentingBoundary', weights: { parentingBoundary: 1 } },
  {
    id: 'q52', module: 'family', text: '我期待我以后有', type: 'choice',
    options: [
      { label: '男孩', scores: { sonPreference: 5, mustHaveChildren: 4 } },
      { label: '女孩', scores: { sonPreference: 1, mustHaveChildren: 4 } },
      { label: '一男一女', scores: { sonPreference: 3, mustHaveChildren: 5 } },
      { label: '都可以', scores: { sonPreference: 2, mustHaveChildren: 4 } },
      { label: '都不想要', scores: { sonPreference: 1, mustHaveChildren: 1, dinkAcceptance: 5 } },
    ],
  },

  // ══ 四、日常习惯偏好（4）══
  { id: 'q63', module: 'habits', text: '我习惯早睡早起，作息很规律。', type: 'likert', dimension: 'routineHabit', weights: { routineHabit: 1 } },
  { id: 'q64', module: 'habits', text: '我平时很爱干净，家里随时都整整齐齐的。', type: 'likert', dimension: 'cleanlinessHabit', weights: { cleanlinessHabit: 1 } },
  { id: 'q65', module: 'habits', text: '放假的时候，我更愿意出门去旅行或者玩。', type: 'likert', dimension: 'outdoorLeisure', weights: { outdoorLeisure: 1 } },
  { id: 'q66', module: 'habits', text: '我很看重节日的仪式感，会特意准备礼物或者庆祝。', type: 'likert', dimension: 'ritualNeed', weights: { ritualNeed: 1 } },

  // ══ 五、人际底线选择（10）迫选 · 置末 ══
  {
    id: 'q53', module: 'bottomline', text: '如果只能选一项，哪一项更贴近你的相处底线？', type: 'choice',
    options: [
      { label: '亲近的人因为怕你担心，隐瞒了自己的一件小事', scores: { whiteLieTolerance: 5, angerIntolerance: 1 } },
      { label: '亲近的人因为一点小事，就冲你大发脾气', scores: { whiteLieTolerance: 1, angerIntolerance: 5 } },
    ],
  },
  {
    id: 'q54', module: 'bottomline', text: '如果只能选一项，哪一项更贴近你的相处底线？', type: 'choice',
    options: [
      { label: '你的好友有了稳定的伴侣，还经常单独和异性好友吃饭', scores: { oppositeSexBoundaryStrict: 5, oppositeSexBoundaryLoose: 1 } },
      { label: '你的好友有了稳定的伴侣，就几乎不和其他异性来往了', scores: { oppositeSexBoundaryStrict: 1, oppositeSexBoundaryLoose: 5 } },
    ],
  },
  {
    id: 'q55', module: 'bottomline', text: '如果只能选一项，哪一项更贴近你的相处底线？', type: 'choice',
    options: [
      { label: '亲近的人吵架之后，会冷你好几天不说话', scores: { coldViolenceIntolerance: 5, explosiveConflictIntolerance: 1 } },
      { label: '亲近的人吵架之后，会当场和你吵到赢为止', scores: { coldViolenceIntolerance: 1, explosiveConflictIntolerance: 5 } },
    ],
  },
  {
    id: 'q56', module: 'bottomline', text: '如果只能选一项，哪一项更贴近你的相处底线？', type: 'choice',
    options: [
      { label: '亲近的人会找你借钱，之后忘了还', scores: { forgetRepayTolerance: 5, noRepayIntolerance: 1 } },
      { label: '亲近的人会管你借钱，从来都不打算还', scores: { forgetRepayTolerance: 1, noRepayIntolerance: 5 } },
    ],
  },
  {
    id: 'q57', module: 'bottomline', text: '如果只能选一项，哪一项更贴近你的相处底线？', type: 'choice',
    options: [
      { label: '亲近的人未经同意，查看你的手机或聊天记录', scores: { phoneCheckTolerance: 5, privacyLeakIntolerance: 1 } },
      { label: '亲近的人把你的私事说给其他人听', scores: { phoneCheckTolerance: 1, privacyLeakIntolerance: 5 } },
    ],
  },
  {
    id: 'q58', module: 'bottomline', text: '如果只能选一项，哪一项更贴近你的相处底线？', type: 'choice',
    options: [
      { label: '亲近的人答应你的事，转头就忘了', scores: { forgetPromiseTolerance: 5, brokenPromiseIntolerance: 1 } },
      { label: '亲近的人答应你的事，根本就没打算做', scores: { forgetPromiseTolerance: 1, brokenPromiseIntolerance: 5 } },
    ],
  },
  {
    id: 'q59', module: 'bottomline', text: '如果只能选一项，哪一项更贴近你的相处底线？', type: 'choice',
    options: [
      { label: '亲近的人会在你朋友面前，说你的不好', scores: { friendCriticismIntolerance: 5, parentCriticismIntolerance: 1 } },
      { label: '亲近的人会在你父母面前，说你的不好', scores: { friendCriticismIntolerance: 1, parentCriticismIntolerance: 5 } },
    ],
  },
  {
    id: 'q60', module: 'bottomline', text: '如果只能选一项，哪一项更贴近你的相处底线？', type: 'choice',
    options: [
      { label: '亲近的人会帮你做决定，不问你的意见', scores: { decisionControlIntolerance: 5, decisionDependencyIntolerance: 1 } },
      { label: '亲近的人什么都要问你，自己做不了主', scores: { decisionControlIntolerance: 1, decisionDependencyIntolerance: 5 } },
    ],
  },
  {
    id: 'q61', module: 'bottomline', text: '如果只能选一项，哪一项更贴近你的相处底线？', type: 'choice',
    options: [
      { label: '亲近的人经常晚回家，也不跟你说去哪了', scores: { freedomNeed: 5, reportNeed: 1 } },
      { label: '亲近的人每天都要跟你报备，去哪都要告诉你', scores: { freedomNeed: 1, reportNeed: 5 } },
    ],
  },
  {
    id: 'q62', module: 'bottomline', text: '如果只能选一项，哪一项更贴近你的相处底线？', type: 'choice',
    options: [
      { label: '亲近的人会帮你安排好所有的事，不让你操心', scores: { overCareIntolerance: 5, underResponsibilityIntolerance: 1 } },
      { label: '亲近的人什么都要你操心，自己什么都不管', scores: { overCareIntolerance: 1, underResponsibilityIntolerance: 5 } },
    ],
  },
];
