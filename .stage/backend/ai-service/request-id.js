/**
 * 请求 ID 生成器 — 用于日志追踪与成本统计
 */

let seq = 0;

function generateRequestId(prefix = 'ai') {
  seq = (seq + 1) % 100000;
  const ts = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${ts}-${seq.toString().padStart(5, '0')}-${rand}`;
}

module.exports = {
  generateRequestId,
};
