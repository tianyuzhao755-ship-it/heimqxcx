/**
 * Match Decision Copilot — 历史案例检索与入库（匿名化）
 */

const crypto = require('crypto');
const db = require('../db');
const evidenceBuilder = require('./match-evidence-bundle');

const SUCCESS_OUTCOMES = new Set(['success', 'second_date', 'relationship']);
const FAIL_OUTCOMES = new Set(['failed', 'reject', 'no_show']);

function ageBandFromMember(member) {
  const age = member?.age ?? member?.profile?.age;
  const n = parseInt(age, 10);
  if (!Number.isFinite(n)) return '';
  const base = Math.floor(n / 5) * 5;
  return `${base}-${base + 4}`;
}

function buildAnonProfileHash(member) {
  const p = member?.profile || {};
  const payload = [
    p.gender || '',
    p.city || '',
    ageBandFromMember(member),
    p.education || '',
    p.income || '',
  ].join('|');
  return crypto.createHash('sha256').update(payload).digest('hex').slice(0, 16);
}

function buildDimensionVector(seeker, candidate, scored) {
  const breakdown = evidenceBuilder.buildReasonBreakdown(seeker, candidate, scored, []);
  const vec = {};
  for (const row of breakdown) {
    if (row.score != null) vec[row.dimension] = row.score;
  }
  return vec;
}

/** 案例库行：DB 存 case_json，读取时需展平为检索字段 */
function normalizeCaseLibraryRow(row) {
  if (!row) return null;
  const payload = row.case_json ?? row.caseJson ?? {};
  let data = payload;
  if (typeof payload === 'string') {
    try {
      data = JSON.parse(payload);
    } catch {
      data = {};
    }
  }
  if (!data || typeof data !== 'object') data = {};
  return {
    id: row.id,
    caseKey: row.case_key || row.caseKey || data.caseKey || data.case_key || '',
    dimensionVector: row.dimension_vector || row.dimensionVector || data.dimensionVector || data.dimension_vector || {},
    ruleScore: row.rule_score ?? row.ruleScore ?? data.ruleScore ?? data.rule_score ?? 0,
    outcome: row.outcome || data.outcome || 'stalled',
    city: row.city || data.city || '',
    ageBand: row.age_band || row.ageBand || data.ageBand || data.age_band || '',
    successFactors: row.successFactors || data.successFactors || data.success_factors || [],
    failReasons: row.failReasons || data.failReasons || data.fail_reasons || [],
  };
}

function vectorSimilarity(a, b) {
  const va = a && typeof a === 'object' ? a : {};
  const vb = b && typeof b === 'object' ? b : {};
  const keys = new Set([...Object.keys(va), ...Object.keys(vb)]);
  if (!keys.size) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (const k of keys) {
    const xa = Number(va[k]);
    const xb = Number(vb[k]);
    if (!Number.isFinite(xa) || !Number.isFinite(xb)) continue;
    dot += xa * xb;
    na += xa * xa;
    nb += xb * xb;
  }
  if (!na || !nb) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

function outcomeFromDateRow(row) {
  const status = String(row.status || '').toLowerCase();
  const sats = [row.satisfactionA, row.satisfactionB].filter((x) => x != null);
  const avgSat = sats.length ? sats.reduce((a, b) => a + b, 0) / sats.length : null;
  if (status === 'cancelled' || status === 'no_show') return 'failed';
  if (avgSat != null && avgSat >= 4) return 'success';
  if (avgSat != null && avgSat >= 3) return 'partial';
  if (status === 'completed' || status === 'done') return avgSat != null ? 'partial' : 'stalled';
  return 'stalled';
}

function outcomeFromFeedback(decision, outcomeField) {
  const o = String(outcomeField || '').trim();
  if (o) return o;
  const d = String(decision || '').trim();
  if (d === 'reject') return 'failed';
  if (d === 'arrange_date') return 'stalled';
  if (d === 'hold') return 'stalled';
  return 'stalled';
}

function summarizeHistoricalCases(matches, queryVec) {
  if (!matches.length) {
    return {
      similarCount: 0,
      successRate: null,
      note: '案例库暂无足够相似记录，反馈与派对结果将自动积累',
      confidence: 'low',
      samples: [],
    };
  }
  const success = matches.filter((m) => SUCCESS_OUTCOMES.has(m.outcome) || m.outcome === 'partial').length;
  const rate = Math.round((success / matches.length) * 100) / 100;
  const confidence = matches.length >= 8 ? 'high' : matches.length >= 3 ? 'medium' : 'low';
  const samples = matches.slice(0, 3).map((m) => ({
    outcome: m.outcome,
    ruleScore: m.ruleScore,
    ageBand: m.ageBand || '—',
    city: m.city || '—',
    similarity: Math.round((m._similarity || 0) * 100),
    summary: m.successFactors?.[0] || m.failReasons?.[0] || '同城相近画像案例',
  }));
  return {
    similarCount: matches.length,
    successRate: rate,
    note: `近库内 ${matches.length} 条相近案例，推进成功率约 ${Math.round(rate * 100)}%（运营参考）`,
    confidence,
    samples,
  };
}

async function findSimilarCases(seeker, candidate, scored, opts = {}) {
  const queryVec = buildDimensionVector(seeker, candidate, scored);
  const ruleScore = scored?.score ?? 0;
  const city = seeker?.profile?.city || candidate?.profile?.city || '';
  let pool = [];
  try {
    pool = await db.listMatchCaseLibraryCandidates({
      ruleScore,
      city,
      limit: opts.poolLimit || 80,
    });
  } catch (err) {
    if (err.code !== '42P01') throw err;
  }
  const ranked = pool
    .map((row) => {
      const norm = normalizeCaseLibraryRow(row);
      if (!norm) return null;
      return {
        ...norm,
        _similarity: vectorSimilarity(queryVec, norm.dimensionVector)
          * (1 - Math.min(1, Math.abs(norm.ruleScore - ruleScore) / 30)),
      };
    })
    .filter(Boolean)
    .filter((r) => r._similarity >= 0.35)
    .sort((a, b) => b._similarity - a._similarity)
    .slice(0, opts.limit || 12);
  return {
    queryVector: queryVec,
    historicalCases: summarizeHistoricalCases(ranked, queryVec),
    rawMatches: ranked,
  };
}

async function ingestCase({ seeker, candidate, scored, outcome, failReasons, successFactors, source, caseKey }) {
  if (!seeker || !candidate) return null;
  const city = seeker.profile?.city || candidate.profile?.city || '';
  const row = await db.insertMatchCaseLibrary({
    caseKey: caseKey || null,
    seekerProfileHash: buildAnonProfileHash(seeker),
    candidateProfileHash: buildAnonProfileHash(candidate),
    dimensionVector: buildDimensionVector(seeker, candidate, scored || { score: 0, breakdown: {} }),
    ruleScore: scored?.score ?? 0,
    outcome: outcome || 'stalled',
    failReasons: failReasons || [],
    successFactors: successFactors || [],
    source: source || 'feedback',
    city,
    ageBand: ageBandFromMember(seeker) || ageBandFromMember(candidate),
  });
  return row;
}

async function ingestFromFeedback(feedback, seeker, candidate, scored) {
  const outcome = outcomeFromFeedback(feedback.decision, feedback.outcome);
  const failReasons = outcome === 'failed' ? [feedback.decision] : [];
  const successFactors = outcome === 'success' ? ['红娘正向反馈'] : [];
  const caseKey = `feedback:${seeker.memberId}:${candidate.memberId}`;
  return ingestCase({
    seeker,
    candidate,
    scored,
    outcome,
    failReasons,
    successFactors,
    source: 'matchmaker_feedback',
    caseKey,
  });
}

async function seedFromHistoricalDates({ limit = 150, scorePairFn, force = false, skipEmptyGuard = false } = {}) {
  if (typeof scorePairFn !== 'function') {
    return { seeded: 0, error: 'scorePairFn required' };
  }
  let existing = 0;
  try {
    existing = await db.countMatchCaseLibrary();
  } catch (err) {
    if (err.code === '42P01') return { seeded: 0, skipped: true, reason: 'table_missing' };
    throw err;
  }
  if (!force && !skipEmptyGuard && existing >= 5) {
    return { seeded: 0, skipped: true, duplicates: 0, reason: 'case_library_not_empty' };
  }
  const members = require('../members');
  const rows = await db.listDatesForCaseSeeding(limit);
  let seeded = 0;
  let duplicates = 0;
  for (const row of rows) {
    const dateId = row.date_id || row.dateId;
    const memberAId = row.member_a_id || row.memberAId;
    const memberBId = row.member_b_id || row.memberBId;
    const a = await members.findMember(memberAId);
    const b = await members.findMember(memberBId);
    if (!a || !b) continue;
    const scored = scorePairFn(a, b);
    const outcome = outcomeFromDateRow({
      status: row.status,
      satisfactionA: row.satisfactionA,
      satisfactionB: row.satisfactionB,
    });
    const factors = outcome === 'success' ? ['双方满意度较高'] : [];
    const fails = outcome === 'failed' ? ['派对未成行或满意度低'] : [];
    const caseKey = dateId
      ? `date:${dateId}`
      : `date:${memberAId}:${memberBId}:${String(row.scheduled_at || row.scheduledAt || '').slice(0, 10)}`;
    const inserted = await ingestCase({
      seeker: a,
      candidate: b,
      scored,
      outcome,
      failReasons: fails,
      successFactors: factors,
      source: 'date_history',
      caseKey,
    });
    if (inserted?.duplicate) {
      duplicates += 1;
      continue;
    }
    if (inserted) seeded += 1;
  }
  return {
    seeded,
    duplicates,
    totalDates: rows.length,
    message: seeded
      ? `新增 ${seeded} 条案例${duplicates ? `，跳过 ${duplicates} 条重复` : ''}`
      : (duplicates
        ? `无新增（${duplicates} 条派对记录已在案例库中）`
        : '暂无可导入的派对记录'),
  };
}

module.exports = {
  buildAnonProfileHash,
  buildDimensionVector,
  findSimilarCases,
  ingestCase,
  ingestFromFeedback,
  seedFromHistoricalDates,
  outcomeFromFeedback,
};
