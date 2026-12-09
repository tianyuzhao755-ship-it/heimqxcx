/**
 * AI Service 结构化日志与 Token 成本统计
 * 记录：调用时间、Provider、模型、Token、耗时、成功/失败、错误信息
 */

const MAX_LOG_ENTRIES = 2000;
const MAX_STATS_ENTRIES = 5000;

/** @type {Array<object>} */
const callLogs = [];
/** @type {Map<string, object>} */
const providerStats = new Map();

function maskKey(key) {
  const s = String(key || '');
  if (!s) return '';
  if (s.length <= 8) return '****';
  return `${s.slice(0, 4)}****${s.slice(-4)}`;
}

/**
 * @param {object} entry
 */
function pushLog(entry) {
  callLogs.unshift(entry);
  if (callLogs.length > MAX_LOG_ENTRIES) callLogs.length = MAX_LOG_ENTRIES;
}

/**
 * @param {object} params
 */
function updateStats(params) {
  const {
    provider,
    model,
    method,
    ok,
    usage,
    latencyMs,
  } = params;
  const key = `${provider}|${model}|${method}`;
  const prev = providerStats.get(key) || {
    provider,
    model,
    method,
    totalCalls: 0,
    successCalls: 0,
    failedCalls: 0,
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    totalLatencyMs: 0,
    lastCallAt: null,
  };
  prev.totalCalls += 1;
  if (ok) prev.successCalls += 1;
  else prev.failedCalls += 1;
  prev.promptTokens += usage?.promptTokens || 0;
  prev.completionTokens += usage?.completionTokens || 0;
  prev.totalTokens += usage?.totalTokens || 0;
  prev.totalLatencyMs += latencyMs || 0;
  prev.lastCallAt = new Date().toISOString();
  providerStats.set(key, prev);
  if (providerStats.size > MAX_STATS_ENTRIES) {
    const firstKey = providerStats.keys().next().value;
    providerStats.delete(firstKey);
  }
}

/**
 * @param {object} params
 */
function logCall(params) {
  const {
    requestId,
    provider,
    model,
    method,
    scene,
    ok,
    latencyMs,
    retries,
    usage,
    error,
    verbose,
    meta,
  } = params;

  const entry = {
    at: new Date().toISOString(),
    requestId,
    provider,
    model,
    method,
    scene: scene || '',
    ok: !!ok,
    latencyMs: latencyMs || 0,
    retries: retries || 0,
    usage: usage || { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
    error: error ? { code: error.code, message: error.message } : null,
    meta: meta || {},
  };

  pushLog(entry);
  updateStats({
    provider,
    model,
    method,
    ok,
    usage: entry.usage,
    latencyMs: entry.latencyMs,
  });

  const level = ok ? 'info' : 'warn';
  const msg = `[ai-service] ${ok ? 'OK' : 'FAIL'} ${method} provider=${provider} model=${model} ` +
    `latency=${latencyMs}ms tokens=${entry.usage.totalTokens} requestId=${requestId}` +
    (error ? ` error=${error.code}:${error.message}` : '');

  if (verbose) {
    console[level](msg, { scene, retries, meta });
  } else if (!ok) {
    console.warn(msg);
  } else {
    console.info(msg);
  }

  return entry;
}

function getRecentLogs(limit = 50) {
  return callLogs.slice(0, Math.max(1, limit));
}

function getStatsSummary() {
  const rows = Array.from(providerStats.values()).map((s) => ({
    ...s,
    avgLatencyMs: s.totalCalls ? Math.round(s.totalLatencyMs / s.totalCalls) : 0,
    successRate: s.totalCalls ? Math.round((s.successCalls / s.totalCalls) * 10000) / 100 : 0,
  }));
  const totals = rows.reduce(
    (acc, r) => {
      acc.totalCalls += r.totalCalls;
      acc.successCalls += r.successCalls;
      acc.failedCalls += r.failedCalls;
      acc.promptTokens += r.promptTokens;
      acc.completionTokens += r.completionTokens;
      acc.totalTokens += r.totalTokens;
      acc.totalLatencyMs += r.totalLatencyMs;
      return acc;
    },
    {
      totalCalls: 0,
      successCalls: 0,
      failedCalls: 0,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      totalLatencyMs: 0,
    }
  );
  return {
    totals: {
      ...totals,
      avgLatencyMs: totals.totalCalls ? Math.round(totals.totalLatencyMs / totals.totalCalls) : 0,
      successRate: totals.totalCalls
        ? Math.round((totals.successCalls / totals.totalCalls) * 10000) / 100
        : 0,
    },
    byProvider: rows.sort((a, b) => b.totalTokens - a.totalTokens),
  };
}

function resetStats() {
  callLogs.length = 0;
  providerStats.clear();
}

module.exports = {
  logCall,
  getRecentLogs,
  getStatsSummary,
  resetStats,
  maskKey,
};
