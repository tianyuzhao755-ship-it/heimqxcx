/**
 * Match Decision Copilot — 用历史案例校准成功概率（展示层）
 */

function clamp01(n) {
  const x = Number(n);
  if (!Number.isFinite(x)) return 0.5;
  return Math.max(0.05, Math.min(0.95, x));
}

function calibrateProbabilities(baseProbs, historicalCases, bucketContext) {
  if (!baseProbs) return baseProbs;
  let rate = historicalCases?.successRate;
  let similarCount = historicalCases?.similarCount || 0;
  let confidence = historicalCases?.confidence || 'low';
  let bucketNote = '';

  if (bucketContext?.successRate != null && bucketContext.total >= 2) {
    const bucketWeight = 0.45;
    if (rate == null || similarCount < 2) {
      rate = bucketContext.successRate;
      similarCount = bucketContext.total;
      confidence = bucketContext.total >= 8 ? 'high' : 'medium';
      bucketNote = ` · 分桶 ${bucketContext.city}/${bucketContext.ageBand}`;
    } else {
      rate = rate * (1 - bucketWeight) + bucketContext.successRate * bucketWeight;
      bucketNote = ` · 融合同城年龄段基准`;
    }
  }

  if (rate == null || similarCount < 2) return baseProbs;

  const baseline = 0.52;
  const lift = clamp01(rate / baseline);
  confidence = confidence === 'high' ? 0.85
    : confidence === 'medium' ? 0.65 : 0.4;

  const adjust = (key, weight = 1) => {
    const item = baseProbs[key];
    if (!item) return item;
    const raw = item.value ?? item;
    const blended = raw * (1 - confidence * weight) + (rate * weight) * confidence;
    return {
      ...item,
      value: Math.round(clamp01(blended) * 100) / 100,
      why: `${item.why || ''} · 已参考 ${similarCount} 条相似案例（${Math.round(rate * 100)}% 推进成功）${bucketNote}`.trim(),
      calibrated: true,
    };
  };

  return {
    ...baseProbs,
    acceptRecommendation: adjust('acceptRecommendation', 0.5),
    showUp: adjust('showUp', 0.7),
    secondDate: adjust('secondDate', 0.9),
    longTerm: adjust('longTerm', 0.6),
    calibrationMeta: {
      similarCount,
      historicalSuccessRate: rate,
      confidence,
      lift: Math.round(lift * 100) / 100,
      bucket: bucketContext || null,
    },
  };
}

module.exports = {
  calibrateProbabilities,
};
