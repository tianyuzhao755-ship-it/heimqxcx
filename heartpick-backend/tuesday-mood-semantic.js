/**
 * 周二匹配 · 本周心情语义分析与内容审核（独立模块）
 */
const WEIGHTS_MOOD = 15;

const MOOD_CONCEPT_GROUPS = [
  ['开心', '高兴', '愉快', '快乐', '喜悦', '好心情', '阳光'],
  ['期待', '盼望', '向往', '希望', '想认识', '想见面', '想聊聊'],
  ['放松', '轻松', '惬意', '舒服', '悠闲', '慢下来'],
  ['认真', '踏实', '真诚', '靠谱', '长期', '结婚', '找对象', '恋爱'],
  ['同频', '合拍', '聊得来', '三观', '默契', '懂我', '理解'],
  ['分享', '日常', '陪伴', '一起', '共同', '交流', '沟通'],
  ['积极', '乐观', '正能量', '向上', '元气', '满满'],
  ['安静', '内敛', '慢热', '随缘', '顺其自然', '不急'],
  ['忙碌', '加班', '工作', '事情多', '没时间'],
  ['孤单', '孤独', '无聊', '郁闷', '低落', '疲惫', '累', '烦', '丧'],
  ['社交', '聚会', '朋友', '探店', '出门', '活动'],
  ['旅行', '出游', '户外', '徒步', '周末'],
];

const BLOCK_PATTERNS = [
  { label: '脏话辱骂', re: /操你|草你|妈的|他妈|去死|滚蛋|傻逼|傻b|sb|nmsl|贱人|婊子|狗东西|废物|脑残|智障|神经病(?![医学])/i },
  { label: '低俗邀约', re: /约炮|一夜情|炮友|开房|上床|睡你|做爱|野战|裸聊|色图|发照|看身材|约p|yp/i },
  { label: '骚扰威胁', re: /弄死你|杀了你|骚扰|跟踪|报复|人肉|曝光你/i },
  { label: '歧视攻击', re: /歧视|地域黑|女拳|男拳|舔狗|接盘|easy girl/i },
  { label: '广告引流', re: /加微信.*(赚钱|兼职|代理|刷单)|扫码领|私我领|引流|推广|代购/i },
  { label: '违法不当', re: /赌博|博彩|毒品|传销|诈骗/i },
];

const WARN_PATTERNS = [
  { label: '消极敷衍', re: /随便玩玩|玩玩而已|无所谓|爱谁谁|懒得|不想谈|没兴趣|别烦|别找我|单身挺好/i },
  { label: '不当暗示', re: /身材真好|想看|撩我|来撩|寂寞|空虚|今晚|过夜/i },
];

function normText(s) {
  return String(s || '').trim();
}

function normalizeMoodText(raw) {
  return normText(raw)
    .toLowerCase()
    .replace(/[\s\u3000]+/g, '')
    .replace(/[～~—\-_/|，,、；;。.!！?？'"“”‘’（）()【】\[\]]/g, '');
}

function extractMoodVector(text) {
  const n = normalizeMoodText(text);
  const vector = {};
  if (!n) return { vector, themes: [], sentiment: 0 };

  const themes = [];
  let sentiment = 0;
  for (const group of MOOD_CONCEPT_GROUPS) {
    let hit = 0;
    for (const word of group) {
      const nw = normalizeMoodText(word);
      if (nw && n.includes(nw)) hit += 1;
    }
    if (hit) {
      const id = group[0];
      vector[id] = Math.min(1, 0.45 + hit * 0.2);
      themes.push(id);
    }
  }

  const positive = ['开心', '期待', '放松', '认真', '积极', '同频', '分享'];
  const negative = ['孤单', '忙碌'];
  for (const t of themes) {
    if (positive.includes(t)) sentiment += 0.22;
    if (negative.includes(t)) sentiment -= 0.12;
  }
  sentiment = Math.max(-1, Math.min(1, sentiment));

  return { vector, themes, sentiment };
}

function cosineVec(a, b) {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  if (!keys.size) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (const k of keys) {
    const va = a[k] || 0;
    const vb = b[k] || 0;
    dot += va * vb;
    na += va * va;
    nb += vb * vb;
  }
  if (!na || !nb) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

function scanPatterns(text, patterns) {
  const hits = [];
  const raw = normText(text);
  for (const p of patterns) {
    if (p.re.test(raw)) hits.push(p.label);
  }
  return hits;
}

/**
 * 分析本周心情文本
 * @returns {{ blocked, warned, severity, labels, message, themes, sentiment, vector, moodScoreCap }}
 */
function analyzeWeeklyMood(text) {
  const raw = normText(text);
  if (!raw) {
    return {
      blocked: false,
      warned: false,
      severity: 0,
      labels: [],
      message: '',
      themes: [],
      sentiment: 0,
      vector: {},
      moodScoreCap: 1,
    };
  }
  if (raw.length < 4) {
    return {
      blocked: false,
      warned: true,
      severity: 25,
      labels: ['内容过短'],
      message: '心情描述过短，请用一句话表达本周状态',
      themes: [],
      sentiment: 0,
      vector: {},
      moodScoreCap: 0.35,
    };
  }

  const blockHits = scanPatterns(raw, BLOCK_PATTERNS);
  if (blockHits.length) {
    return {
      blocked: true,
      warned: false,
      severity: 100,
      labels: blockHits,
      message: `心情内容含违规用语（${blockHits.join('、')}），不允许参与本周匹配`,
      ...extractMoodVector(raw),
      moodScoreCap: 0,
    };
  }

  const warnHits = scanPatterns(raw, WARN_PATTERNS);
  const mood = extractMoodVector(raw);
  if (warnHits.length) {
    return {
      blocked: false,
      warned: true,
      severity: 55,
      labels: warnHits,
      message: `心情内容需规范（${warnHits.join('、')}），已降权并标记提醒`,
      ...mood,
      moodScoreCap: 0.4,
    };
  }

  return {
    blocked: false,
    warned: false,
    severity: 0,
    labels: [],
    message: '',
    ...mood,
    moodScoreCap: 1,
  };
}

function scoreMoodSemantic(moodA, moodB, analysisA, analysisB) {
  const capA = analysisA?.moodScoreCap ?? 1;
  const capB = analysisB?.moodScoreCap ?? 1;
  const cap = Math.min(capA, capB);
  if (cap <= 0) return 0;

  const a = normText(moodA);
  const b = normText(moodB);
  if (!a || !b) return Math.round(WEIGHTS_MOOD * 0.15 * cap);

  const va = analysisA?.vector || extractMoodVector(a).vector;
  const vb = analysisB?.vector || extractMoodVector(b).vector;
  const sim = cosineVec(va, vb);

  const themeOverlap = (analysisA?.themes || []).filter((t) => (analysisB?.themes || []).includes(t)).length;
  const themeBonus = Math.min(0.28, themeOverlap * 0.12);

  const sa = analysisA?.sentiment ?? 0;
  const sb = analysisB?.sentiment ?? 0;
  const sentimentAlign = sa * sb > 0 ? 0.18 : (Math.abs(sa - sb) < 0.3 ? 0.1 : 0);
  const positiveBaseline = sa >= 0.1 && sb >= 0.1 ? 0.32 : (sa >= 0 && sb >= 0 ? 0.18 : 0);

  const raw = sim * 0.5 + themeBonus + sentimentAlign + positiveBaseline;
  return Math.round(Math.max(0, Math.min(1, raw)) * WEIGHTS_MOOD * cap);
}

function buildMoodMatchNote(analysisA, analysisB, score) {
  const shared = (analysisA?.themes || []).filter((t) => (analysisB?.themes || []).includes(t));
  const parts = [`心情语义 ${score}/${WEIGHTS_MOOD}`];
  if (shared.length) parts.push(`相近主题：${shared.slice(0, 3).join('、')}`);
  return parts.join(' · ');
}

module.exports = {
  WEIGHTS_MOOD,
  analyzeWeeklyMood,
  scoreMoodSemantic,
  buildMoodMatchNote,
  extractMoodVector,
};
