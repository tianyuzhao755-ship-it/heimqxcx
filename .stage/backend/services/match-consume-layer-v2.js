/**
 * Match Consume Layer v2 — UI 统一读入口
 *
 * 根据 TUESDAY_AI_MODE 决定会员侧展示 rule 还是 AI v2 配对结果。
 * 不修改 tuesday_match_results 表；只读 overlay。
 */

const db = require('../db');
const dateDropMatch = require('../date-drop-match');
const tuesdayFeedback = require('../tuesday-match-feedback');
const orchestrator = require('./match_orchestrator_v2');

function adaptV2RowToRuleShape(v2Row) {
  if (!v2Row) return null;
  return {
    id: v2Row.id,
    week_key: v2Row.week_key,
    member_a_id: v2Row.member_a_id,
    member_b_id: v2Row.member_b_id,
    score: v2Row.score,
    reasons: v2Row.reasons,
    score_breakdown_snapshot: null,
    meeting_started_at: v2Row.meeting_started_at || null,
    created_at: v2Row.created_at,
  };
}

function rowToMatchPayload(row, memberId) {
  if (!row) return null;
  const partnerId = row.member_a_id === memberId ? row.member_b_id : row.member_a_id;
  return {
    partnerId,
    score: row.score,
    reasons: Array.isArray(row.reasons) ? row.reasons : (row.reasons || []),
    resultId: row.id,
    source: row.engine_version ? 'ai_v2' : 'rule',
    aiScoreMap: row.ai_score_map || null,
    explanation: row.explanation || null,
    confidence: row.confidence ?? null,
  };
}

async function findEffectiveMatchResultForMember(memberId, weekKey) {
  const id = String(memberId || '').trim();
  const wk = String(weekKey || '').slice(0, 16);
  if (!id || !wk) return { source: 'none', row: null };

  if (orchestrator.shouldUseAiResultsForMember(id)) {
    const v2 = await db.findTuesdayMatchResultV2ForMember(id, wk);
    if (v2) {
      return { source: 'ai_v2', row: v2, match: rowToMatchPayload(v2, id) };
    }
  }

  const rule = await db.findTuesdayMatchResultForMember(id, wk);
  return {
    source: 'rule',
    row: rule,
    match: rule ? rowToMatchPayload(rule, id) : null,
  };
}

/**
 * 将会员 GET /result 响应 overlay 为有效引擎结果（canary / full）
 */
async function overlayEffectiveMatchResult(result) {
  if (!result?.ok || result.status !== 'matched' || !result.memberId || !result.weekKey) {
    return result;
  }

  const effective = await findEffectiveMatchResultForMember(result.memberId, result.weekKey);
  if (!effective.match || effective.source === 'rule') {
    return {
      ...result,
      match_source: 'rule',
    };
  }

  const partner = await db.findMemberById(effective.match.partnerId);
  return {
    ...result,
    match_source: effective.source,
    match_engine: effective.row?.engine_version || 'ai-match-v2',
    match: {
      ...result.match,
      partnerId: effective.match.partnerId,
      partnerName: partner?.profile?.name || result.match?.partnerName,
      score: effective.match.score,
      reasons: effective.match.reasons?.length
        ? effective.match.reasons
        : result.match?.reasons,
      aiMeta: {
        confidence: effective.match.confidence,
        explanation: effective.match.explanation,
        aiScoreMap: effective.match.aiScoreMap,
      },
    },
    orchestrator: {
      mode: orchestrator.getAiMode(),
      effectiveSource: effective.source,
    },
  };
}

/**
 * 统一 GET /result 入口（支持 full 模式只写 v2 表的场景）
 */
async function getResultByPhoneWithOrchestrator(phone) {
  const digits = String(phone || '').replace(/\s/g, '').replace(/\D/g, '');
  if (!/^1\d{10}$/.test(digits)) {
    return { error: '请输入正确的 11 位手机号' };
  }

  const member = await db.findMemberByPhone(digits);
  if (!member) return { error: '未找到该手机号' };

  const mode = orchestrator.getAiMode();
  const weekKey = dateDropMatch.resolveMemberStatusWeekKey(new Date());

  if (mode === 'full') {
    const v2 = await db.findTuesdayMatchResultV2ForMember(member.memberId, weekKey);
    if (v2) {
      const feedbackRow = await db.getTuesdayMatchFeedback(member.memberId, weekKey);
      const tuesdaySchedule = require('../tuesday-match-schedule');
      const access = tuesdaySchedule.canMemberViewMatchResult(weekKey, feedbackRow);
      if (!access.allowed) {
        return {
          ok: true,
          status: 'waiting',
          weekKey,
          memberId: member.memberId,
          enrolled: await db.isTuesdayMatchEnrolled(member.memberId, weekKey),
          phase: access.phase,
          message: access.message,
        };
      }
      const ruleShaped = adaptV2RowToRuleShape(v2);
      const result = await tuesdayFeedback.buildMatchedStatusResponse(member, weekKey, ruleShaped);
      const insights = require('../routes/tuesday-match');
      const merged = await insights.mergeAiInsightsIntoResult(result);
      return overlayEffectiveMatchResult(merged);
    }
  }

  const raw = await dateDropMatch.getResultByPhone(digits);
  return overlayEffectiveMatchResult(raw);
}

module.exports = {
  rowToMatchPayload,
  findEffectiveMatchResultForMember,
  overlayEffectiveMatchResult,
  getResultByPhoneWithOrchestrator,
  adaptV2RowToRuleShape,
};
