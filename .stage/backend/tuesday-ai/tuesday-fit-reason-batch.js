/**
 * 周五专场结果 · 批量生成个人合拍理由（匹配结束后自动调用）
 */

const db = require('../db');
const fitReasonLlm = require('./tuesday-fit-reason-llm');

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function parseReasons(raw) {
  if (Array.isArray(raw)) return raw;
  try {
    return JSON.parse(raw || '[]');
  } catch {
    return [];
  }
}

/**
 * @param {string} weekKey
 * @param {{ force?: boolean, membersById?: Map|object, delayMs?: number }} opts
 */
async function generateFitReasonsForWeek(weekKey, opts = {}) {
  const wk = String(weekKey || '').slice(0, 10);
  if (!wk) return { ok: false, error: '缺少 weekKey' };

  const results = await db.listTuesdayMatchResults(wk);
  if (!results.length) {
    return { ok: true, weekKey: wk, total: 0, generated: 0, skipped: 0, failed: 0 };
  }

  const membersById = opts.membersById instanceof Map
    ? opts.membersById
    : new Map(Object.entries(opts.membersById || {}));

  let generated = 0;
  let skipped = 0;
  let failed = 0;
  const delayMs = Number.isFinite(opts.delayMs) ? opts.delayMs : 150;
  const useLlm = fitReasonLlm.isEnabled();

  for (const row of results) {
    const existing = fitReasonLlm.normalizeStored(row.ai_fit_reasons);
    if (!opts.force && existing.status === 'ready' && (existing.reasonsA.length || existing.reasonsB.length)) {
      skipped += 1;
      continue;
    }

    let memberA = membersById.get(row.member_a_id) || await db.findMemberById(row.member_a_id);
    let memberB = membersById.get(row.member_b_id) || await db.findMemberById(row.member_b_id);
    if (!memberA || !memberB) {
      failed += 1;
      await db.updateTuesdayMatchAiFitReasons(row.id, {
        reasonsA: [],
        reasonsB: [],
        status: 'error',
        error: '会员资料缺失',
        generatedAt: new Date().toISOString(),
      });
      continue;
    }

    try {
      const pairMeta = {
        weekKey: wk,
        score: row.score,
        reasons: parseReasons(row.reasons),
      };
      const out = useLlm
        ? await fitReasonLlm.generatePairFitReasons(memberA, memberB, pairMeta)
        : fitReasonLlm.buildFallbackPair(memberA, memberB, pairMeta);

      await db.updateTuesdayMatchAiFitReasons(row.id, {
        reasonsA: out.reasonsA || [],
        reasonsB: out.reasonsB || [],
        status: 'ready',
        provider: out.provider || (useLlm ? 'zhipu' : 'fallback'),
        model: out.model || '',
        generatedAt: new Date().toISOString(),
        error: '',
      });
      generated += 1;
    } catch (err) {
      failed += 1;
      console.warn('[tuesday-fit-reason-batch] pair failed:', err.message);
      try {
        const fb = fitReasonLlm.buildFallbackPair(memberA, memberB, {
          weekKey: wk,
          reasons: parseReasons(row.reasons),
        });
        await db.updateTuesdayMatchAiFitReasons(row.id, {
          reasonsA: fb.reasonsA,
          reasonsB: fb.reasonsB,
          status: 'ready',
          provider: 'fallback',
          model: 'local-rules',
          generatedAt: new Date().toISOString(),
          error: String(err.message || '').slice(0, 120),
        });
        generated += 1;
        failed -= 1;
      } catch {
        await db.updateTuesdayMatchAiFitReasons(row.id, {
          reasonsA: [],
          reasonsB: [],
          status: 'error',
          error: String(err.message || '生成失败').slice(0, 120),
          generatedAt: new Date().toISOString(),
        });
      }
    }

    if (delayMs > 0 && useLlm) await sleep(delayMs);
  }

  console.log(
    `[tuesday-fit-reason-batch] week=${wk} total=${results.length} generated=${generated} skipped=${skipped} failed=${failed} llm=${useLlm}`,
  );

  return {
    ok: true,
    weekKey: wk,
    total: results.length,
    generated,
    skipped,
    failed,
    llm: useLlm,
  };
}

module.exports = {
  generateFitReasonsForWeek,
};
