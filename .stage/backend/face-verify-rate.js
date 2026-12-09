/** Baidu free tier ~2 QPS — serialize outbound face API calls. */
const MIN_INTERVAL_MS = Math.max(
  400,
  parseInt(process.env.FACE_VERIFY_MIN_INTERVAL_MS || '550', 10) || 550
);

let chain = Promise.resolve();
let lastCallAt = 0;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isQpsError(result) {
  if (!result) return false;
  const code = Number(result.code);
  if (code === 18 || code === 4) return true;
  const msg = String(result.reason || result.error_msg || '').toLowerCase();
  return msg.includes('qps request limit') || msg.includes('request limit reached');
}

function queueBaiduCall(fn) {
  const run = chain.then(async () => {
    const wait = Math.max(0, lastCallAt + MIN_INTERVAL_MS - Date.now());
    if (wait > 0) await sleep(wait);
    lastCallAt = Date.now();
    return fn();
  });
  chain = run.catch(() => {});
  return run;
}

async function withBaiduRetry(fn, opts = {}) {
  const maxAttempts = Math.max(1, parseInt(process.env.FACE_VERIFY_QPS_RETRIES || '4', 10) || 4);
  let lastResult = null;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    lastResult = await queueBaiduCall(fn);
    if (!isQpsError(lastResult)) return lastResult;
    if (attempt >= maxAttempts - 1) break;
    await sleep(650 * (attempt + 1));
  }
  return {
    ...lastResult,
    ok: false,
    reason: '百度人脸 API 当前无可用调用额度（QPS 超限）。请在百度 AI 控制台确认已开通「人脸检测」、应用已勾选人脸识别，并完成实名认证或购买调用量后重试',
    code: lastResult?.code || 18,
    provider: lastResult?.provider || 'baidu',
  };
}

module.exports = {
  queueBaiduCall,
  withBaiduRetry,
  isQpsError,
  sleep,
};
