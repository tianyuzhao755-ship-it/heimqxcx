const CONNECTIVE_LEAD_COMMA = /([。；\n]|^)(所以|其实|不过|而且|因此|但是|然而|另外|同时|并非|不是|如果|当你|关于|从而|因而|于是|同频|真正|懂你的人|煤球|你未必|你不需要|这不是|这些|那些|感情|关系|生活|工作|家人|朋友|伴侣|对方|彼此|有时候|有时|偶尔|常常|往往|大概|也许|可能|不妨|试着|请|需要|可以|应该|必须|一定|总是|已经|还|也|又|再|更|最|很|非常|比较|稍微|一点|一些|慢慢|轻轻|好好|认真) ，/g;

const CONTINUATION_END = /[，、：；——…·]$/;

function polishPunctuation(text) {
  let t = String(text || '').trim();
  if (!t) return '';
  t = t.replace(/([：，、；])。/g, '$1');
  t = t.replace(/[，。]{2,}/g, '。');
  t = t.replace(/。{2,}/g, '。');
  t = t.replace(/，{2,}/g, '，');
  t = t.replace(/；{2,}/g, '；');
  t = t.replace(/，。/g, '。');
  t = t.replace(/。，/g, '，');
  t = t.replace(/；。/g, '。');
  t = t.replace(/。；/g, '；');
  t = t.replace(/^[。，、；：\s]+/, '');
  for (let i = 0; i < 3; i++) {
    t = t.replace(CONNECTIVE_LEAD_COMMA, '$1$2');
  }
  return t;
}

function isContinuationEnd(text) {
  return CONTINUATION_END.test(String(text || '').trim());
}

function auditPunctuation(text, label = '') {
  const issues = [];
  const t = String(text || '');
  if (/^[\s。，、；：]/.test(t)) issues.push(`${label}开头有多余标点`);
  if (/[：，、；]。/.test(t)) issues.push(`${label}衔接符后多余句号`);
  if (/[，。]{2,}|。。/.test(t)) issues.push(`${label}重复标点`);
  return issues;
}

module.exports = { polishPunctuation, isContinuationEnd, auditPunctuation };
