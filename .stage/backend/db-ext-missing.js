/**
 * DB extensions for AI profile, pair reasons, evaluation metrics, and Tuesday V3 learning.
 * Wired from db.js initSchema + module.exports.
 */

const crypto = require('crypto');

function sortedPairIds(memberAId, memberBId) {
  const a = String(memberAId || '').trim();
  const b = String(memberBId || '').trim();
  if (!a || !b) return null;
  return a <= b ? [a, b] : [b, a];
}

function legacyPairKey(memberAId, memberBId) {
  const ids = sortedPairIds(memberAId, memberBId);
  return ids ? `${ids[0]}|${ids[1]}` : '';
}

function tuesdayReasonPairKey(memberAId, memberBId, weekKey) {
  const ids = sortedPairIds(memberAId, memberBId);
  const wk = String(weekKey || '').trim().slice(0, 16);
  return ids && wk ? `${ids[0]}|${ids[1]}|${wk}` : '';
}

function parseJson(val, fallback = {}) {
  if (val == null) return fallback;
  if (typeof val === 'object') return val;
  try { return JSON.parse(val); } catch { return fallback; }
}

function parseTags(val) {
  const parsed = parseJson(val, []);
  return Array.isArray(parsed) ? parsed : [];
}

async function initExtensionSchema(query) {
  await query(`
    CREATE TABLE IF NOT EXISTS user_ai_profile (
      member_id TEXT PRIMARY KEY REFERENCES members(member_id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'pending',
      summary TEXT,
      personality_tags JSONB NOT NULL DEFAULT '[]',
      growth_tags JSONB NOT NULL DEFAULT '[]',
      family_tags JSONB NOT NULL DEFAULT '[]',
      emotion_tags JSONB NOT NULL DEFAULT '[]',
      communication_style TEXT,
      attachment_type TEXT,
      raw_json JSONB NOT NULL DEFAULT '{}',
      error_message TEXT,
      provider TEXT,
      model TEXT,
      request_id TEXT,
      prompt_tokens INTEGER NOT NULL DEFAULT 0,
      completion_tokens INTEGER NOT NULL DEFAULT 0,
      total_tokens INTEGER NOT NULL DEFAULT 0,
      latency_ms INTEGER NOT NULL DEFAULT 0,
      retry_count INTEGER NOT NULL DEFAULT 0,
      generated_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS user_ai_profile_history (
      id BIGSERIAL PRIMARY KEY,
      member_id TEXT NOT NULL REFERENCES members(member_id) ON DELETE CASCADE,
      snapshot_json JSONB NOT NULL DEFAULT '{}',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_uaph_member ON user_ai_profile_history (member_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS ai_match_pair_reason (
      pair_key TEXT PRIMARY KEY,
      member_a_id TEXT NOT NULL,
      member_b_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      match_score INTEGER,
      advantages JSONB NOT NULL DEFAULT '[]',
      risks JSONB NOT NULL DEFAULT '[]',
      suggestions JSONB NOT NULL DEFAULT '[]',
      summary TEXT,
      rule_engine_score INTEGER,
      raw_json JSONB NOT NULL DEFAULT '{}',
      error_message TEXT,
      provider TEXT,
      model TEXT,
      request_id TEXT,
      prompt_tokens INTEGER NOT NULL DEFAULT 0,
      completion_tokens INTEGER NOT NULL DEFAULT 0,
      total_tokens INTEGER NOT NULL DEFAULT 0,
      latency_ms INTEGER NOT NULL DEFAULT 0,
      retry_count INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS tuesday_ai_match_pair_reason (
      pair_key TEXT PRIMARY KEY,
      member_a_id TEXT NOT NULL,
      member_b_id TEXT NOT NULL,
      week_key TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      match_score INTEGER,
      advantages JSONB NOT NULL DEFAULT '[]',
      risks JSONB NOT NULL DEFAULT '[]',
      suggestions JSONB NOT NULL DEFAULT '[]',
      summary TEXT,
      rule_engine_score INTEGER,
      raw_json JSONB NOT NULL DEFAULT '{}',
      error_message TEXT,
      provider TEXT,
      model TEXT,
      request_id TEXT,
      prompt_tokens INTEGER NOT NULL DEFAULT 0,
      completion_tokens INTEGER NOT NULL DEFAULT 0,
      total_tokens INTEGER NOT NULL DEFAULT 0,
      latency_ms INTEGER NOT NULL DEFAULT 0,
      retry_count INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_tampr_week ON tuesday_ai_match_pair_reason (week_key);

    CREATE TABLE IF NOT EXISTS ai_match_evaluation_metrics (
      week_key TEXT PRIMARY KEY,
      mode TEXT,
      agreement_rate DOUBLE PRECISION,
      ai_accept_rate DOUBLE PRECISION,
      rule_accept_rate DOUBLE PRECISION,
      satisfaction_delta DOUBLE PRECISION,
      metrics_json JSONB NOT NULL DEFAULT '{}',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS ai_match_shadow_comparison_log (
      id BIGSERIAL PRIMARY KEY,
      week_key TEXT NOT NULL,
      member_id TEXT NOT NULL,
      rule_partner_id TEXT,
      ai_partner_id TEXT,
      rule_score INTEGER,
      ai_score INTEGER,
      diff_score INTEGER,
      winner_prediction TEXT,
      comparison_json JSONB NOT NULL DEFAULT '{}',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_amsc_week ON ai_match_shadow_comparison_log (week_key);

    CREATE TABLE IF NOT EXISTS tuesday_match_results_v2 (
      id BIGSERIAL PRIMARY KEY,
      week_key TEXT NOT NULL,
      member_a_id TEXT NOT NULL,
      member_b_id TEXT NOT NULL,
      score INTEGER NOT NULL DEFAULT 0,
      reasons JSONB NOT NULL DEFAULT '[]',
      ai_score_map JSONB NOT NULL DEFAULT '{}',
      explanation JSONB NOT NULL DEFAULT '{}',
      confidence DOUBLE PRECISION NOT NULL DEFAULT 0,
      engine_version TEXT NOT NULL DEFAULT 'ai-match-v2',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(week_key, member_a_id, member_b_id)
    );
    CREATE INDEX IF NOT EXISTS idx_tmr_v2_week ON tuesday_match_results_v2 (week_key);

    CREATE TABLE IF NOT EXISTS tuesday_match_decision_v3 (
      id BIGSERIAL PRIMARY KEY,
      week_key TEXT NOT NULL,
      member_a_id TEXT NOT NULL,
      member_b_id TEXT NOT NULL,
      rule_score INTEGER,
      ai_score INTEGER,
      confidence DOUBLE PRECISION NOT NULL DEFAULT 0,
      decision_version TEXT NOT NULL DEFAULT 'v3',
      score_breakdown JSONB NOT NULL DEFAULT '{}',
      is_authoritative BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(week_key, member_a_id, member_b_id)
    );
    CREATE INDEX IF NOT EXISTS idx_tmd_v3_week ON tuesday_match_decision_v3 (week_key);

    CREATE TABLE IF NOT EXISTS tuesday_v3_learning_vector (
      member_id TEXT PRIMARY KEY REFERENCES members(member_id) ON DELETE CASCADE,
      learning_weight DOUBLE PRECISION NOT NULL DEFAULT 0.2,
      vector_json JSONB NOT NULL DEFAULT '{}',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS tuesday_v3_learning_version (
      id BIGSERIAL PRIMARY KEY,
      member_id TEXT NOT NULL REFERENCES members(member_id) ON DELETE CASCADE,
      version INTEGER NOT NULL,
      snapshot_json JSONB NOT NULL DEFAULT '{}',
      change_reason TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(member_id, version)
    );
    CREATE INDEX IF NOT EXISTS idx_tvlv_member ON tuesday_v3_learning_version (member_id, version DESC);

    CREATE TABLE IF NOT EXISTS tuesday_v3_question_history (
      id BIGSERIAL PRIMARY KEY,
      member_id TEXT NOT NULL REFERENCES members(member_id) ON DELETE CASCADE,
      week_key TEXT,
      question_id TEXT,
      answer_json JSONB NOT NULL DEFAULT '{}',
      skipped BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_tvqh_member ON tuesday_v3_question_history (member_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS tuesday_v3_behavior_patterns (
      id BIGSERIAL PRIMARY KEY,
      member_id TEXT NOT NULL REFERENCES members(member_id) ON DELETE CASCADE,
      week_key TEXT,
      pattern_kind TEXT,
      trait_label TEXT,
      weight DOUBLE PRECISION NOT NULL DEFAULT 1,
      pattern_json JSONB NOT NULL DEFAULT '{}',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_tvbp_member ON tuesday_v3_behavior_patterns (member_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS tuesday_v3_observed_preference (
      member_id TEXT PRIMARY KEY REFERENCES members(member_id) ON DELETE CASCADE,
      declared_json JSONB NOT NULL DEFAULT '{}',
      observed_json JSONB NOT NULL DEFAULT '{}',
      declared_weight DOUBLE PRECISION NOT NULL DEFAULT 0.6,
      observed_weight DOUBLE PRECISION NOT NULL DEFAULT 0.4,
      positive_preference JSONB NOT NULL DEFAULT '{}',
      negative_preference JSONB NOT NULL DEFAULT '{}',
      divergence_notes JSONB NOT NULL DEFAULT '[]',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS tuesday_v3_profile_confidence (
      member_id TEXT PRIMARY KEY REFERENCES members(member_id) ON DELETE CASCADE,
      overall_confidence DOUBLE PRECISION NOT NULL DEFAULT 50,
      dimensions_json JSONB NOT NULL DEFAULT '{}',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS tuesday_portrait_delta_v3 (
      member_id TEXT PRIMARY KEY REFERENCES members(member_id) ON DELETE CASCADE,
      delta_json JSONB NOT NULL DEFAULT '{}',
      change_reason TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS tuesday_ai_pair_cache (
      pair_key TEXT PRIMARY KEY,
      week_key TEXT NOT NULL,
      cache_json JSONB NOT NULL DEFAULT '{}',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_tapc_week ON tuesday_ai_pair_cache (week_key);

    CREATE TABLE IF NOT EXISTS user_memory (
      id BIGSERIAL PRIMARY KEY,
      member_id TEXT NOT NULL REFERENCES members(member_id) ON DELETE CASCADE,
      scope TEXT NOT NULL DEFAULT 'general',
      memory_text TEXT NOT NULL DEFAULT '',
      weight DOUBLE PRECISION NOT NULL DEFAULT 1,
      active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_um_member ON user_memory (member_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS member_growth_events (
      id BIGSERIAL PRIMARY KEY,
      member_id TEXT NOT NULL REFERENCES members(member_id) ON DELETE CASCADE,
      event_type TEXT NOT NULL DEFAULT 'note',
      event_json JSONB NOT NULL DEFAULT '{}',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_mge_member ON member_growth_events (member_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS match_decision_reports (
      report_hash TEXT PRIMARY KEY,
      pair_key TEXT,
      week_key TEXT,
      report_json JSONB NOT NULL DEFAULT '{}',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS decision_queue (
      id BIGSERIAL PRIMARY KEY,
      seeker_id TEXT NOT NULL,
      candidate_id TEXT,
      week_key TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      queue_json JSONB NOT NULL DEFAULT '{}',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS match_case_library (
      id BIGSERIAL PRIMARY KEY,
      case_key TEXT UNIQUE,
      case_json JSONB NOT NULL DEFAULT '{}',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS copilot_prompt_stats (
      prompt_key TEXT PRIMARY KEY,
      use_count INTEGER NOT NULL DEFAULT 0,
      stats_json JSONB NOT NULL DEFAULT '{}',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS member_profile_snapshots (
      id BIGSERIAL PRIMARY KEY,
      member_id TEXT NOT NULL REFERENCES members(member_id) ON DELETE CASCADE,
      snapshot_json JSONB NOT NULL DEFAULT '{}',
      reason TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_mps_member ON member_profile_snapshots (member_id, created_at DESC);
  `);
  await query(`ALTER TABLE match_case_library ADD COLUMN IF NOT EXISTS case_key TEXT`).catch(() => {});
  await query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_match_case_library_case_key
    ON match_case_library (case_key)
  `).catch(() => {});
}

function buildDecisionReportHash(seekerId, candidateId, reportVersion, inputHash) {
  const payload = [
    String(seekerId || '').trim(),
    String(candidateId || '').trim(),
    String(reportVersion || 'copilot-v8').trim(),
    String(inputHash || '').trim(),
  ].join('|');
  return crypto.createHash('sha256').update(payload).digest('hex');
}

function mapMatchDecisionReportRow(row) {
  if (!row) return null;
  const reportJson = parseJson(row.report_json ?? row.reportJson, {});
  return {
    id: row.id ?? row.report_hash ?? row.reportHash,
    reportHash: row.report_hash ?? row.reportHash,
    pairKey: row.pair_key ?? row.pairKey,
    weekKey: row.week_key ?? row.weekKey,
    reportJson,
    status: reportJson.status || 'ready',
    inputHash: reportJson.inputHash || reportJson.input_hash || '',
    createdAt: row.created_at ?? row.createdAt,
    updatedAt: row.updated_at ?? row.updatedAt ?? row.created_at ?? row.createdAt,
  };
}

function mapUserMemoryRow(row) {
  if (!row) return null;
  return {
    memoryType: row.memory_type || row.memoryType || row.scope || '',
    content: row.memory_text || row.content || '',
    confidence: row.weight ?? row.confidence ?? null,
    scope: row.scope || '',
    createdAt: row.created_at ?? row.createdAt,
  };
}

function mapDecisionQueueRow(row) {
  if (!row) return null;
  const qj = parseJson(row.queue_json ?? row.queueJson, {});
  return {
    id: row.id,
    seekerId: row.seeker_id ?? row.seekerId ?? '',
    candidateId: row.candidate_id ?? row.candidateId ?? '',
    status: row.status || 'pending',
    weekKey: row.week_key ?? row.weekKey ?? '',
    engineRank: qj.engineRank ?? qj.engine_rank ?? null,
    displayRank: qj.displayRank ?? qj.display_rank ?? null,
    error: qj.error || '',
    queueJson: qj,
    createdAt: row.created_at ?? row.createdAt,
    updatedAt: row.updated_at ?? row.updatedAt,
  };
}

function createExtensionApi({ query, tuesdayMatchPairKey }) {
  function mapUserAiProfile(row) {
    if (!row) return null;
    return {
      memberId: row.member_id,
      status: row.status,
      summary: row.summary || '',
      personalityTags: parseTags(row.personality_tags),
      growthTags: parseTags(row.growth_tags),
      familyTags: parseTags(row.family_tags),
      emotionTags: parseTags(row.emotion_tags),
      communicationStyle: row.communication_style || '',
      attachmentType: row.attachment_type || '',
      rawJson: parseJson(row.raw_json, {}),
      errorMessage: row.error_message || '',
      provider: row.provider || '',
      model: row.model || '',
      requestId: row.request_id || '',
      promptTokens: row.prompt_tokens || 0,
      completionTokens: row.completion_tokens || 0,
      totalTokens: row.total_tokens || 0,
      latencyMs: row.latency_ms || 0,
      retryCount: row.retry_count || 0,
      generatedAt: row.generated_at?.toISOString?.() || row.generated_at || null,
      createdAt: row.created_at?.toISOString?.() || row.created_at,
      updatedAt: row.updated_at?.toISOString?.() || row.updated_at,
    };
  }

  function mapPairReasonRow(row) {
    if (!row) return null;
    return {
      pairKey: row.pair_key,
      memberA: row.member_a_id,
      memberB: row.member_b_id,
      weekKey: row.week_key || null,
      status: row.status,
      matchScore: row.match_score,
      advantages: parseTags(row.advantages),
      risks: parseTags(row.risks),
      suggestions: parseTags(row.suggestions),
      summary: row.summary || '',
      ruleEngineScore: row.rule_engine_score,
      rawJson: parseJson(row.raw_json, {}),
      errorMessage: row.error_message || '',
      provider: row.provider || '',
      model: row.model || '',
      requestId: row.request_id || '',
      promptTokens: row.prompt_tokens || 0,
      completionTokens: row.completion_tokens || 0,
      totalTokens: row.total_tokens || 0,
      latencyMs: row.latency_ms || 0,
      retryCount: row.retry_count || 0,
      createdAt: row.created_at?.toISOString?.() || row.created_at,
      updatedAt: row.updated_at?.toISOString?.() || row.updated_at,
    };
  }

  async function getUserAiProfile(memberId) {
    const id = String(memberId || '').trim();
    if (!id) return null;
    const { rows } = await query('SELECT * FROM user_ai_profile WHERE member_id = $1 LIMIT 1', [id]);
    return mapUserAiProfile(rows[0]);
  }

  async function upsertUserAiProfilePending(memberId, patch = {}) {
    const id = String(memberId || '').trim();
    if (!id) return null;
    const { rows } = await query(
      `INSERT INTO user_ai_profile (member_id, status, retry_count)
       VALUES ($1, 'pending', $2)
       ON CONFLICT (member_id) DO UPDATE SET
         status = 'pending',
         retry_count = COALESCE(EXCLUDED.retry_count, user_ai_profile.retry_count),
         updated_at = NOW()
       RETURNING *`,
      [id, patch.retryCount || 0],
    );
    return mapUserAiProfile(rows[0]);
  }

  async function upsertUserAiProfileSuccess(memberId, patch = {}) {
    const id = String(memberId || '').trim();
    if (!id) return null;
    const tags = (v) => JSON.stringify(Array.isArray(v) ? v : []);
    const { rows } = await query(
      `INSERT INTO user_ai_profile (
         member_id, status, summary, personality_tags, growth_tags, family_tags, emotion_tags,
         communication_style, attachment_type, raw_json, provider, model, request_id,
         prompt_tokens, completion_tokens, total_tokens, latency_ms, retry_count, generated_at
       ) VALUES ($1,'success',$2,$3::jsonb,$4::jsonb,$5::jsonb,$6::jsonb,$7,$8,$9::jsonb,$10,$11,$12,$13,$14,$15,$16,$17,NOW())
       ON CONFLICT (member_id) DO UPDATE SET
         status = 'success',
         summary = EXCLUDED.summary,
         personality_tags = EXCLUDED.personality_tags,
         growth_tags = EXCLUDED.growth_tags,
         family_tags = EXCLUDED.family_tags,
         emotion_tags = EXCLUDED.emotion_tags,
         communication_style = EXCLUDED.communication_style,
         attachment_type = EXCLUDED.attachment_type,
         raw_json = EXCLUDED.raw_json,
         error_message = NULL,
         provider = EXCLUDED.provider,
         model = EXCLUDED.model,
         request_id = EXCLUDED.request_id,
         prompt_tokens = EXCLUDED.prompt_tokens,
         completion_tokens = EXCLUDED.completion_tokens,
         total_tokens = EXCLUDED.total_tokens,
         latency_ms = EXCLUDED.latency_ms,
         retry_count = EXCLUDED.retry_count,
         generated_at = NOW(),
         updated_at = NOW()
       RETURNING *`,
      [
        id,
        patch.summary || '',
        tags(patch.personality_tags || patch.personalityTags),
        tags(patch.growth_tags || patch.growthTags),
        tags(patch.family_tags || patch.familyTags),
        tags(patch.emotion_tags || patch.emotionTags),
        patch.communication_style || patch.communicationStyle || '',
        patch.attachment_type || patch.attachmentType || '',
        JSON.stringify(patch.rawJson || patch.raw_json || patch),
        patch.provider || '',
        patch.model || '',
        patch.requestId || patch.request_id || '',
        patch.promptTokens || patch.prompt_tokens || 0,
        patch.completionTokens || patch.completion_tokens || 0,
        patch.totalTokens || patch.total_tokens || 0,
        patch.latencyMs || patch.latency_ms || 0,
        patch.retryCount || patch.retry_count || 0,
      ],
    );
    return mapUserAiProfile(rows[0]);
  }

  async function upsertUserAiProfileFailed(memberId, patch = {}) {
    const id = String(memberId || '').trim();
    if (!id) return null;
    const { rows } = await query(
      `INSERT INTO user_ai_profile (member_id, status, error_message, retry_count, provider, model)
       VALUES ($1, 'failed', $2, $3, $4, $5)
       ON CONFLICT (member_id) DO UPDATE SET
         status = 'failed',
         error_message = EXCLUDED.error_message,
         retry_count = EXCLUDED.retry_count,
         provider = EXCLUDED.provider,
         model = EXCLUDED.model,
         updated_at = NOW()
       RETURNING *`,
      [
        id,
        String(patch.errorMessage || patch.error_message || '生成失败').slice(0, 500),
        patch.retryCount || patch.retry_count || 0,
        patch.provider || '',
        patch.model || '',
      ],
    );
    return mapUserAiProfile(rows[0]);
  }

  async function insertUserAiProfileHistory(memberId, snapshotJson = {}) {
    const id = String(memberId || '').trim();
    if (!id) return null;
    const { rows } = await query(
      `INSERT INTO user_ai_profile_history (member_id, snapshot_json)
       VALUES ($1, $2::jsonb) RETURNING *`,
      [id, JSON.stringify(snapshotJson || {})],
    );
    return rows[0];
  }

  async function listUserAiProfileHistory(memberId, limit = 10) {
    const id = String(memberId || '').trim();
    const lim = Math.min(50, Math.max(1, parseInt(limit, 10) || 10));
    const { rows } = await query(
      `SELECT * FROM user_ai_profile_history WHERE member_id = $1
       ORDER BY created_at DESC LIMIT $2`,
      [id, lim],
    );
    return rows;
  }

  async function upsertUserAiProfileGrowthSuccess(memberId, patch = {}) {
    return upsertUserAiProfileSuccess(memberId, patch);
  }

  function pairReasonUpsertSql(table, includeWeek) {
    const weekCol = includeWeek ? 'week_key,' : '';
    const weekVal = includeWeek ? '$4,' : '';
    const weekConflict = includeWeek ? 'week_key = EXCLUDED.week_key,' : '';
    return { weekCol, weekVal, weekConflict, table };
  }

  async function upsertLegacyPairReason(memberAId, memberBId, status, patch = {}) {
    const ids = sortedPairIds(memberAId, memberBId);
    if (!ids) return null;
    const pk = legacyPairKey(ids[0], ids[1]);
    const { rows } = await query(
      `INSERT INTO ai_match_pair_reason (
         pair_key, member_a_id, member_b_id, status, match_score, advantages, risks, suggestions, summary,
         rule_engine_score, raw_json, error_message, provider, model, request_id,
         prompt_tokens, completion_tokens, total_tokens, latency_ms, retry_count
       ) VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8::jsonb,$9,$10,$11::jsonb,$12,$13,$14,$15,$16,$17,$18,$19,$20)
       ON CONFLICT (pair_key) DO UPDATE SET
         status = EXCLUDED.status,
         match_score = COALESCE(EXCLUDED.match_score, ai_match_pair_reason.match_score),
         advantages = COALESCE(EXCLUDED.advantages, ai_match_pair_reason.advantages),
         risks = COALESCE(EXCLUDED.risks, ai_match_pair_reason.risks),
         suggestions = COALESCE(EXCLUDED.suggestions, ai_match_pair_reason.suggestions),
         summary = COALESCE(EXCLUDED.summary, ai_match_pair_reason.summary),
         rule_engine_score = COALESCE(EXCLUDED.rule_engine_score, ai_match_pair_reason.rule_engine_score),
         raw_json = COALESCE(EXCLUDED.raw_json, ai_match_pair_reason.raw_json),
         error_message = EXCLUDED.error_message,
         provider = COALESCE(EXCLUDED.provider, ai_match_pair_reason.provider),
         model = COALESCE(EXCLUDED.model, ai_match_pair_reason.model),
         request_id = COALESCE(EXCLUDED.request_id, ai_match_pair_reason.request_id),
         prompt_tokens = COALESCE(EXCLUDED.prompt_tokens, ai_match_pair_reason.prompt_tokens),
         completion_tokens = COALESCE(EXCLUDED.completion_tokens, ai_match_pair_reason.completion_tokens),
         total_tokens = COALESCE(EXCLUDED.total_tokens, ai_match_pair_reason.total_tokens),
         latency_ms = COALESCE(EXCLUDED.latency_ms, ai_match_pair_reason.latency_ms),
         retry_count = COALESCE(EXCLUDED.retry_count, ai_match_pair_reason.retry_count),
         updated_at = NOW()
       RETURNING *`,
      [
        pk, ids[0], ids[1], status,
        patch.match_score ?? patch.matchScore ?? null,
        JSON.stringify(patch.advantages || []),
        JSON.stringify(patch.risks || []),
        JSON.stringify(patch.suggestions || []),
        patch.summary || '',
        patch.ruleEngineScore ?? patch.rule_engine_score ?? null,
        JSON.stringify(patch.rawJson || patch.raw_json || {}),
        patch.errorMessage || patch.error_message || null,
        patch.provider || '',
        patch.model || '',
        patch.requestId || patch.request_id || '',
        patch.promptTokens || patch.prompt_tokens || 0,
        patch.completionTokens || patch.completion_tokens || 0,
        patch.totalTokens || patch.total_tokens || 0,
        patch.latencyMs || patch.latency_ms || 0,
        patch.retryCount || patch.retry_count || 0,
      ],
    );
    return mapPairReasonRow(rows[0]);
  }

  async function getAiMatchPairReason(memberAId, memberBId) {
    const pk = legacyPairKey(memberAId, memberBId);
    if (!pk) return null;
    const { rows } = await query('SELECT * FROM ai_match_pair_reason WHERE pair_key = $1 LIMIT 1', [pk]);
    return mapPairReasonRow(rows[0]);
  }

  async function upsertAiMatchPairReasonPending(memberAId, memberBId, patch = {}) {
    return upsertLegacyPairReason(memberAId, memberBId, 'pending', patch);
  }

  async function upsertAiMatchPairReasonSuccess(memberAId, memberBId, patch = {}) {
    return upsertLegacyPairReason(memberAId, memberBId, 'success', patch);
  }

  async function upsertAiMatchPairReasonFailed(memberAId, memberBId, patch = {}) {
    return upsertLegacyPairReason(memberAId, memberBId, 'failed', {
      ...patch,
      errorMessage: patch.errorMessage || patch.error_message || '生成失败',
    });
  }

  async function upsertTuesdayPairReason(memberAId, memberBId, weekKey, status, patch = {}) {
    const ids = sortedPairIds(memberAId, memberBId);
    const wk = String(weekKey || '').trim().slice(0, 16);
    if (!ids || !wk) return null;
    const pk = tuesdayReasonPairKey(ids[0], ids[1], wk);
    const { rows } = await query(
      `INSERT INTO tuesday_ai_match_pair_reason (
         pair_key, member_a_id, member_b_id, week_key, status, match_score, advantages, risks, suggestions, summary,
         rule_engine_score, raw_json, error_message, provider, model, request_id,
         prompt_tokens, completion_tokens, total_tokens, latency_ms, retry_count
       ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9::jsonb,$10,$11,$12::jsonb,$13,$14,$15,$16,$17,$18,$19,$20,$21)
       ON CONFLICT (pair_key) DO UPDATE SET
         status = EXCLUDED.status,
         match_score = COALESCE(EXCLUDED.match_score, tuesday_ai_match_pair_reason.match_score),
         advantages = COALESCE(EXCLUDED.advantages, tuesday_ai_match_pair_reason.advantages),
         risks = COALESCE(EXCLUDED.risks, tuesday_ai_match_pair_reason.risks),
         suggestions = COALESCE(EXCLUDED.suggestions, tuesday_ai_match_pair_reason.suggestions),
         summary = COALESCE(EXCLUDED.summary, tuesday_ai_match_pair_reason.summary),
         rule_engine_score = COALESCE(EXCLUDED.rule_engine_score, tuesday_ai_match_pair_reason.rule_engine_score),
         raw_json = COALESCE(EXCLUDED.raw_json, tuesday_ai_match_pair_reason.raw_json),
         error_message = EXCLUDED.error_message,
         provider = COALESCE(EXCLUDED.provider, tuesday_ai_match_pair_reason.provider),
         model = COALESCE(EXCLUDED.model, tuesday_ai_match_pair_reason.model),
         request_id = COALESCE(EXCLUDED.request_id, tuesday_ai_match_pair_reason.request_id),
         prompt_tokens = COALESCE(EXCLUDED.prompt_tokens, tuesday_ai_match_pair_reason.prompt_tokens),
         completion_tokens = COALESCE(EXCLUDED.completion_tokens, tuesday_ai_match_pair_reason.completion_tokens),
         total_tokens = COALESCE(EXCLUDED.total_tokens, tuesday_ai_match_pair_reason.total_tokens),
         latency_ms = COALESCE(EXCLUDED.latency_ms, tuesday_ai_match_pair_reason.latency_ms),
         retry_count = COALESCE(EXCLUDED.retry_count, tuesday_ai_match_pair_reason.retry_count),
         updated_at = NOW()
       RETURNING *`,
      [
        pk, ids[0], ids[1], wk, status,
        patch.match_score ?? patch.matchScore ?? null,
        JSON.stringify(patch.advantages || []),
        JSON.stringify(patch.risks || []),
        JSON.stringify(patch.suggestions || []),
        patch.summary || '',
        patch.ruleEngineScore ?? patch.rule_engine_score ?? null,
        JSON.stringify(patch.rawJson || patch.raw_json || {}),
        patch.errorMessage || patch.error_message || null,
        patch.provider || '',
        patch.model || '',
        patch.requestId || patch.request_id || '',
        patch.promptTokens || patch.prompt_tokens || 0,
        patch.completionTokens || patch.completion_tokens || 0,
        patch.totalTokens || patch.total_tokens || 0,
        patch.latencyMs || patch.latency_ms || 0,
        patch.retryCount || patch.retry_count || 0,
      ],
    );
    return mapPairReasonRow(rows[0]);
  }

  async function getTuesdayAiMatchPairReason(memberAId, memberBId, weekKey) {
    const pk = tuesdayReasonPairKey(memberAId, memberBId, weekKey);
    if (!pk) return null;
    const { rows } = await query('SELECT * FROM tuesday_ai_match_pair_reason WHERE pair_key = $1 LIMIT 1', [pk]);
    return mapPairReasonRow(rows[0]);
  }

  async function upsertTuesdayAiMatchPairReasonPending(memberAId, memberBId, weekKey, patch = {}) {
    return upsertTuesdayPairReason(memberAId, memberBId, weekKey, 'pending', patch);
  }

  async function upsertTuesdayAiMatchPairReasonSuccess(memberAId, memberBId, weekKey, patch = {}) {
    return upsertTuesdayPairReason(memberAId, memberBId, weekKey, 'success', patch);
  }

  async function upsertTuesdayAiMatchPairReasonFailed(memberAId, memberBId, weekKey, patch = {}) {
    return upsertTuesdayPairReason(memberAId, memberBId, weekKey, 'failed', {
      ...patch,
      errorMessage: patch.errorMessage || patch.error_message || '生成失败',
    });
  }

  async function getAiMatchEvaluationMetrics(weekKey) {
    const wk = String(weekKey || '').trim().slice(0, 16);
    if (!wk) return null;
    const { rows } = await query('SELECT * FROM ai_match_evaluation_metrics WHERE week_key = $1 LIMIT 1', [wk]);
    return rows[0] || null;
  }

  async function upsertAiMatchEvaluationMetrics(patch = {}) {
    const wk = String(patch.weekKey || patch.week_key || '').trim().slice(0, 16);
    if (!wk) return null;
    const { rows } = await query(
      `INSERT INTO ai_match_evaluation_metrics (
         week_key, mode, agreement_rate, ai_accept_rate, rule_accept_rate, satisfaction_delta, metrics_json
       ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb)
       ON CONFLICT (week_key) DO UPDATE SET
         mode = COALESCE(EXCLUDED.mode, ai_match_evaluation_metrics.mode),
         agreement_rate = COALESCE(EXCLUDED.agreement_rate, ai_match_evaluation_metrics.agreement_rate),
         ai_accept_rate = COALESCE(EXCLUDED.ai_accept_rate, ai_match_evaluation_metrics.ai_accept_rate),
         rule_accept_rate = COALESCE(EXCLUDED.rule_accept_rate, ai_match_evaluation_metrics.rule_accept_rate),
         satisfaction_delta = COALESCE(EXCLUDED.satisfaction_delta, ai_match_evaluation_metrics.satisfaction_delta),
         metrics_json = COALESCE(EXCLUDED.metrics_json, ai_match_evaluation_metrics.metrics_json),
         updated_at = NOW()
       RETURNING *`,
      [
        wk,
        patch.mode || null,
        patch.agreementRate ?? patch.agreement_rate ?? null,
        patch.aiAcceptRate ?? patch.ai_accept_rate ?? null,
        patch.ruleAcceptRate ?? patch.rule_accept_rate ?? null,
        patch.satisfactionDelta ?? patch.satisfaction_delta ?? null,
        JSON.stringify(patch.metricsJson || patch.metrics_json || {}),
      ],
    );
    return rows[0];
  }

  async function upsertAiMatchShadowComparisonLog(entry = {}) {
    const { rows } = await query(
      `INSERT INTO ai_match_shadow_comparison_log (
         week_key, member_id, rule_partner_id, ai_partner_id, rule_score, ai_score, diff_score, winner_prediction, comparison_json
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)
       RETURNING *`,
      [
        String(entry.weekKey || entry.week_key || '').slice(0, 16),
        entry.memberId || entry.member_id,
        entry.rulePartnerId || entry.rule_partner_id || null,
        entry.aiPartnerId || entry.ai_partner_id || null,
        entry.ruleScore ?? entry.rule_score ?? null,
        entry.aiScore ?? entry.ai_score ?? null,
        entry.diffScore ?? entry.diff_score ?? null,
        entry.winnerPrediction || entry.winner_prediction || null,
        JSON.stringify(entry.comparisonJson || entry.comparison_json || {}),
      ],
    );
    return rows[0];
  }

  async function listAiMatchShadowComparisonLogs(weekKey, limit = 200) {
    const wk = String(weekKey || '').trim().slice(0, 16);
    const lim = Math.min(500, Math.max(1, parseInt(limit, 10) || 200));
    const { rows } = await query(
      `SELECT * FROM ai_match_shadow_comparison_log WHERE week_key = $1
       ORDER BY created_at DESC LIMIT $2`,
      [wk, lim],
    );
    return rows;
  }

  async function listTuesdayMatchFeedbacksForMember(memberId, limit = 20) {
    const id = String(memberId || '').trim();
    const lim = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
    const { rows } = await query(
      `SELECT * FROM tuesday_match_feedback WHERE member_id = $1
       ORDER BY week_key DESC LIMIT $2`,
      [id, lim],
    );
    return rows;
  }

  async function clearTuesdayMatchResultsV2(weekKey) {
    const wk = String(weekKey || '').trim().slice(0, 16);
    await query('DELETE FROM tuesday_match_results_v2 WHERE week_key = $1', [wk]);
  }

  async function insertTuesdayMatchResultV2(entry = {}) {
    const ids = sortedPairIds(entry.memberAId, entry.memberBId);
    const wk = String(entry.weekKey || '').trim().slice(0, 16);
    if (!ids || !wk) return null;
    const { rows } = await query(
      `INSERT INTO tuesday_match_results_v2 (
         week_key, member_a_id, member_b_id, score, reasons, ai_score_map, explanation, confidence, engine_version
       ) VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7::jsonb,$8,$9)
       ON CONFLICT (week_key, member_a_id, member_b_id) DO UPDATE SET
         score = EXCLUDED.score,
         reasons = EXCLUDED.reasons,
         ai_score_map = EXCLUDED.ai_score_map,
         explanation = EXCLUDED.explanation,
         confidence = EXCLUDED.confidence,
         engine_version = EXCLUDED.engine_version
       RETURNING *`,
      [
        wk, ids[0], ids[1],
        parseInt(entry.score, 10) || 0,
        JSON.stringify(entry.reasons || []),
        JSON.stringify(entry.aiScoreMap || entry.ai_score_map || {}),
        JSON.stringify(entry.explanation || {}),
        Number(entry.confidence) || 0,
        entry.engineVersion || entry.engine_version || 'ai-match-v2',
      ],
    );
    return rows[0];
  }

  async function listTuesdayMatchResultsV2(weekKey) {
    const wk = String(weekKey || '').trim().slice(0, 16);
    const { rows } = await query(
      'SELECT * FROM tuesday_match_results_v2 WHERE week_key = $1 ORDER BY score DESC',
      [wk],
    );
    return rows;
  }

  async function findTuesdayMatchResultV2ForMember(memberId, weekKey) {
    const id = String(memberId || '').trim();
    const wk = String(weekKey || '').trim().slice(0, 16);
    const { rows } = await query(
      `SELECT * FROM tuesday_match_results_v2
       WHERE week_key = $1 AND (member_a_id = $2 OR member_b_id = $2)
       LIMIT 1`,
      [wk, id],
    );
    return rows[0] || null;
  }

  async function hasTuesdayMatchResultsV2(weekKey) {
    const wk = String(weekKey || '').trim().slice(0, 16);
    const { rows } = await query(
      'SELECT 1 FROM tuesday_match_results_v2 WHERE week_key = $1 LIMIT 1',
      [wk],
    );
    return rows.length > 0;
  }

  async function clearTuesdayMatchDecisionV3(weekKey) {
    const wk = String(weekKey || '').trim().slice(0, 16);
    await query('DELETE FROM tuesday_match_decision_v3 WHERE week_key = $1', [wk]);
  }

  async function insertTuesdayMatchDecisionV3(entry = {}) {
    const ids = sortedPairIds(entry.memberAId, entry.memberBId);
    const wk = String(entry.weekKey || '').trim().slice(0, 16);
    if (!ids || !wk) return null;
    const { rows } = await query(
      `INSERT INTO tuesday_match_decision_v3 (
         week_key, member_a_id, member_b_id, rule_score, ai_score, confidence, decision_version, score_breakdown, is_authoritative
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9)
       ON CONFLICT (week_key, member_a_id, member_b_id) DO UPDATE SET
         rule_score = EXCLUDED.rule_score,
         ai_score = EXCLUDED.ai_score,
         confidence = EXCLUDED.confidence,
         decision_version = EXCLUDED.decision_version,
         score_breakdown = EXCLUDED.score_breakdown,
         is_authoritative = EXCLUDED.is_authoritative
       RETURNING *`,
      [
        wk, ids[0], ids[1],
        entry.ruleScore ?? entry.rule_score ?? null,
        entry.aiScore ?? entry.ai_score ?? null,
        Number(entry.confidence) || 0,
        entry.decisionVersion || entry.decision_version || 'v3',
        JSON.stringify(entry.scoreBreakdown || entry.score_breakdown || {}),
        !!entry.isAuthoritative,
      ],
    );
    return rows[0];
  }

  async function listTuesdayMatchDecisionV3(weekKey) {
    const wk = String(weekKey || '').trim().slice(0, 16);
    const { rows } = await query(
      'SELECT * FROM tuesday_match_decision_v3 WHERE week_key = $1 ORDER BY ai_score DESC NULLS LAST',
      [wk],
    );
    return rows;
  }

  async function listTuesdayV3LearningVersions(memberId, limit = 10) {
    const id = String(memberId || '').trim();
    const lim = Math.min(50, Math.max(1, parseInt(limit, 10) || 10));
    const { rows } = await query(
      `SELECT * FROM tuesday_v3_learning_version WHERE member_id = $1
       ORDER BY version DESC LIMIT $2`,
      [id, lim],
    );
    return rows.map((r) => ({
      id: r.id,
      memberId: r.member_id,
      version: r.version,
      snapshotJson: parseJson(r.snapshot_json, {}),
      changeReason: r.change_reason || '',
      createdAt: r.created_at?.toISOString?.() || r.created_at,
    }));
  }

  async function insertTuesdayV3LearningVersion(memberId, patch = {}) {
    const id = String(memberId || '').trim();
    const version = parseInt(patch.version, 10);
    if (!id || !Number.isFinite(version)) return null;
    const { rows } = await query(
      `INSERT INTO tuesday_v3_learning_version (member_id, version, snapshot_json, change_reason)
       VALUES ($1,$2,$3::jsonb,$4)
       ON CONFLICT (member_id, version) DO UPDATE SET
         snapshot_json = EXCLUDED.snapshot_json,
         change_reason = EXCLUDED.change_reason
       RETURNING *`,
      [id, version, JSON.stringify(patch.snapshotJson || patch.snapshot_json || {}), patch.changeReason || patch.change_reason || ''],
    );
    return rows[0];
  }

  async function getTuesdayV3LearningVector(memberId) {
    const id = String(memberId || '').trim();
    const { rows } = await query('SELECT * FROM tuesday_v3_learning_vector WHERE member_id = $1 LIMIT 1', [id]);
    return rows[0] || null;
  }

  async function upsertTuesdayV3LearningVector(memberId, patch = {}) {
    const id = String(memberId || '').trim();
    if (!id) return null;
    const { rows } = await query(
      `INSERT INTO tuesday_v3_learning_vector (member_id, learning_weight, vector_json)
       VALUES ($1,$2,$3::jsonb)
       ON CONFLICT (member_id) DO UPDATE SET
         learning_weight = EXCLUDED.learning_weight,
         vector_json = EXCLUDED.vector_json,
         updated_at = NOW()
       RETURNING *`,
      [
        id,
        patch.learningWeight ?? patch.learning_weight ?? 0.2,
        JSON.stringify(patch.vectorJson || patch.vector_json || {}),
      ],
    );
    return rows[0];
  }

  async function listMembersWithLearningEvolution(limit = 30) {
    const lim = Math.min(200, Math.max(1, parseInt(limit, 10) || 30));
    const { rows } = await query(
      `SELECT DISTINCT member_id FROM (
         SELECT member_id FROM tuesday_v3_learning_version
         UNION SELECT member_id FROM tuesday_v3_question_history
         UNION SELECT member_id FROM user_learning_profile
       ) t
       ORDER BY member_id
       LIMIT $1`,
      [lim],
    );
    return rows.map((r) => r.member_id);
  }

  async function insertTuesdayV3QuestionHistory(memberId, patch = {}) {
    const id = String(memberId || '').trim();
    const { rows } = await query(
      `INSERT INTO tuesday_v3_question_history (member_id, week_key, question_id, answer_json, skipped)
       VALUES ($1,$2,$3,$4::jsonb,$5) RETURNING *`,
      [
        id,
        String(patch.weekKey || patch.week_key || '').slice(0, 16) || null,
        patch.questionId || patch.question_id || null,
        JSON.stringify(patch.answerJson || patch.answer_json || patch.answers || {}),
        !!patch.skipped,
      ],
    );
    return rows[0];
  }

  async function listTuesdayV3QuestionHistory(memberId, limit = 10) {
    const id = String(memberId || '').trim();
    const lim = Math.min(100, Math.max(1, parseInt(limit, 10) || 10));
    const { rows } = await query(
      `SELECT * FROM tuesday_v3_question_history WHERE member_id = $1
       ORDER BY created_at DESC LIMIT $2`,
      [id, lim],
    );
    return rows;
  }

  async function upsertTuesdayV3BehaviorPattern(memberId, patch = {}) {
    const id = String(memberId || '').trim();
    const { rows } = await query(
      `INSERT INTO tuesday_v3_behavior_patterns (
         member_id, week_key, pattern_kind, trait_label, weight, pattern_json
       ) VALUES ($1,$2,$3,$4,$5,$6::jsonb) RETURNING *`,
      [
        id,
        String(patch.weekKey || patch.week_key || '').slice(0, 16) || null,
        patch.patternKind || patch.pattern_kind || 'neutral',
        patch.traitLabel || patch.trait_label || '',
        Number(patch.weight) || 1,
        JSON.stringify(patch.patternJson || patch.pattern_json || {}),
      ],
    );
    return rows[0];
  }

  async function listTuesdayV3BehaviorPatterns(memberId, weekKey = null, limit = 50) {
    const id = String(memberId || '').trim();
    const lim = Math.min(200, Math.max(1, parseInt(limit, 10) || 50));
    const wk = weekKey ? String(weekKey).slice(0, 16) : null;
    const { rows } = wk
      ? await query(
        `SELECT * FROM tuesday_v3_behavior_patterns WHERE member_id = $1 AND week_key = $2
         ORDER BY created_at DESC LIMIT $3`,
        [id, wk, lim],
      )
      : await query(
        `SELECT * FROM tuesday_v3_behavior_patterns WHERE member_id = $1
         ORDER BY created_at DESC LIMIT $2`,
        [id, lim],
      );
    return rows;
  }

  async function getTuesdayV3ObservedPreference(memberId) {
    const id = String(memberId || '').trim();
    const { rows } = await query('SELECT * FROM tuesday_v3_observed_preference WHERE member_id = $1 LIMIT 1', [id]);
    return rows[0] || null;
  }

  async function upsertTuesdayV3ObservedPreference(memberId, patch = {}) {
    const id = String(memberId || '').trim();
    const { rows } = await query(
      `INSERT INTO tuesday_v3_observed_preference (
         member_id, declared_json, observed_json, declared_weight, observed_weight,
         positive_preference, negative_preference, divergence_notes
       ) VALUES ($1,$2::jsonb,$3::jsonb,$4,$5,$6::jsonb,$7::jsonb,$8::jsonb)
       ON CONFLICT (member_id) DO UPDATE SET
         declared_json = EXCLUDED.declared_json,
         observed_json = EXCLUDED.observed_json,
         declared_weight = EXCLUDED.declared_weight,
         observed_weight = EXCLUDED.observed_weight,
         positive_preference = EXCLUDED.positive_preference,
         negative_preference = EXCLUDED.negative_preference,
         divergence_notes = EXCLUDED.divergence_notes,
         updated_at = NOW()
       RETURNING *`,
      [
        id,
        JSON.stringify(patch.declaredJson || patch.declared_json || {}),
        JSON.stringify(patch.observedJson || patch.observed_json || {}),
        patch.declaredWeight ?? patch.declared_weight ?? 0.6,
        patch.observedWeight ?? patch.observed_weight ?? 0.4,
        JSON.stringify(patch.positivePreference || patch.positive_preference || {}),
        JSON.stringify(patch.negativePreference || patch.negative_preference || {}),
        JSON.stringify(patch.divergenceNotes || patch.divergence_notes || []),
      ],
    );
    return rows[0];
  }

  async function getTuesdayV3ProfileConfidence(memberId) {
    const id = String(memberId || '').trim();
    const { rows } = await query('SELECT * FROM tuesday_v3_profile_confidence WHERE member_id = $1 LIMIT 1', [id]);
    return rows[0] || null;
  }

  async function upsertTuesdayV3ProfileConfidence(memberId, patch = {}) {
    const id = String(memberId || '').trim();
    const { rows } = await query(
      `INSERT INTO tuesday_v3_profile_confidence (member_id, overall_confidence, dimensions_json)
       VALUES ($1,$2,$3::jsonb)
       ON CONFLICT (member_id) DO UPDATE SET
         overall_confidence = EXCLUDED.overall_confidence,
         dimensions_json = EXCLUDED.dimensions_json,
         updated_at = NOW()
       RETURNING *`,
      [
        id,
        patch.overallConfidence ?? patch.overall_confidence ?? 50,
        JSON.stringify(patch.dimensionsJson || patch.dimensions_json || {}),
      ],
    );
    return rows[0];
  }

  async function getTuesdayPortraitDeltaV3(memberId) {
    const id = String(memberId || '').trim();
    const { rows } = await query('SELECT * FROM tuesday_portrait_delta_v3 WHERE member_id = $1 LIMIT 1', [id]);
    const row = rows[0];
    if (!row) return null;
    return {
      memberId: id,
      deltaJson: parseJson(row.delta_json, {}),
      changeReason: row.change_reason || '',
      updatedAt: row.updated_at?.toISOString?.() || row.updated_at,
    };
  }

  async function upsertTuesdayPortraitDeltaV3(memberId, delta, reason = '') {
    const id = String(memberId || '').trim();
    const { rows } = await query(
      `INSERT INTO tuesday_portrait_delta_v3 (member_id, delta_json, change_reason)
       VALUES ($1,$2::jsonb,$3)
       ON CONFLICT (member_id) DO UPDATE SET
         delta_json = EXCLUDED.delta_json,
         change_reason = EXCLUDED.change_reason,
         updated_at = NOW()
       RETURNING *`,
      [id, JSON.stringify(delta || {}), String(reason || '').slice(0, 200)],
    );
    return rows[0];
  }

  async function getTuesdayAiPairCache(memberAId, memberBId, weekKey) {
    const pk = `${tuesdayMatchPairKey(memberAId, memberBId)}|${String(weekKey || '').slice(0, 16)}`;
    const { rows } = await query('SELECT * FROM tuesday_ai_pair_cache WHERE pair_key = $1 LIMIT 1', [pk]);
    return rows[0] || null;
  }

  async function upsertTuesdayAiPairCache(memberAId, memberBId, weekKey, cacheJson = {}) {
    const wk = String(weekKey || '').trim().slice(0, 16);
    const pk = `${tuesdayMatchPairKey(memberAId, memberBId)}|${wk}`;
    const { rows } = await query(
      `INSERT INTO tuesday_ai_pair_cache (pair_key, week_key, cache_json)
       VALUES ($1,$2,$3::jsonb)
       ON CONFLICT (pair_key) DO UPDATE SET cache_json = EXCLUDED.cache_json, updated_at = NOW()
       RETURNING *`,
      [pk, wk, JSON.stringify(cacheJson || {})],
    );
    return rows[0];
  }

  async function listTuesdayAiPairCacheByWeek(weekKey) {
    const wk = String(weekKey || '').trim().slice(0, 16);
    const { rows } = await query('SELECT * FROM tuesday_ai_pair_cache WHERE week_key = $1', [wk]);
    return rows;
  }

  async function listActiveUserMemory(memberId, limit = 20, scope = null) {
    const id = String(memberId || '').trim();
    const lim = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
    const run = (withActive) => query(
      scope
        ? `SELECT * FROM user_memory WHERE member_id = $1${withActive ? ' AND active = TRUE' : ''} AND scope = $2
           ORDER BY created_at DESC LIMIT $3`
        : `SELECT * FROM user_memory WHERE member_id = $1${withActive ? ' AND active = TRUE' : ''}
           ORDER BY created_at DESC LIMIT $2`,
      scope ? [id, String(scope), lim] : [id, lim],
    );
    try {
      const { rows } = await run(true);
      return rows.map(mapUserMemoryRow).filter(Boolean);
    } catch (err) {
      if (err.code !== '42703') throw err;
      const { rows } = await run(false);
      return rows.map(mapUserMemoryRow).filter(Boolean);
    }
  }

  async function listUserMemory(memberId, limit = 50) {
    const id = String(memberId || '').trim();
    const lim = Math.min(200, Math.max(1, parseInt(limit, 10) || 50));
    const { rows } = await query(
      `SELECT * FROM user_memory WHERE member_id = $1 ORDER BY created_at DESC LIMIT $2`,
      [id, lim],
    );
    return rows.map(mapUserMemoryRow).filter(Boolean);
  }

  async function appendUserMemoryEntries(memberId, entries = [], scope = 'general') {
    const id = String(memberId || '').trim();
    const list = Array.isArray(entries) ? entries : [entries];
    const inserted = [];
    for (const entry of list) {
      const text = typeof entry === 'string' ? entry : (entry?.memoryText || entry?.text || '');
      if (!String(text).trim()) continue;
      const { rows } = await query(
        `INSERT INTO user_memory (member_id, scope, memory_text, weight, active)
         VALUES ($1,$2,$3,$4,TRUE) RETURNING *`,
        [id, scope, String(text).slice(0, 1000), Number(entry?.weight) || 1],
      );
      inserted.push(rows[0]);
    }
    return inserted;
  }

  async function countUserMemorySince(memberId, sinceIso) {
    const id = String(memberId || '').trim();
    const { rows } = await query(
      'SELECT COUNT(*)::int AS n FROM user_memory WHERE member_id = $1 AND created_at >= $2',
      [id, sinceIso],
    );
    return rows[0]?.n || 0;
  }

  async function clearAiMatchLearningResultsByWeek(weekKey) {
    const wk = String(weekKey || '').trim().slice(0, 16);
    await query('DELETE FROM ai_match_learning_results WHERE week_key = $1', [wk]);
  }

  async function insertMemberGrowthEvent(memberId, patch = {}) {
    const id = String(memberId || '').trim();
    const eventType = patch.eventType || patch.event_type || 'note';
    const summary = String(
      patch.summary
      || patch.eventJson?.summary
      || patch.event_json?.summary
      || eventType,
    ).slice(0, 500);
    const payload = patch.payload
      ?? patch.eventJson
      ?? patch.event_json
      ?? patch;
    const { rows } = await query(
      `INSERT INTO member_growth_events (member_id, event_type, summary, payload)
       VALUES ($1,$2,$3,$4::jsonb) RETURNING *`,
      [id, eventType, summary, JSON.stringify(payload || {})],
    );
    return rows[0];
  }

  async function listMemberGrowthEvents(memberId, limit = 30) {
    const id = String(memberId || '').trim();
    const lim = Math.min(100, Math.max(1, parseInt(limit, 10) || 30));
    const { rows } = await query(
      `SELECT * FROM member_growth_events WHERE member_id = $1 ORDER BY created_at DESC LIMIT $2`,
      [id, lim],
    );
    return rows;
  }

  async function countMemberGrowthEventsSince(memberId, sinceIso) {
    const id = String(memberId || '').trim();
    const { rows } = await query(
      'SELECT COUNT(*)::int AS n FROM member_growth_events WHERE member_id = $1 AND created_at >= $2',
      [id, sinceIso],
    );
    return rows[0]?.n || 0;
  }

  async function insertMemberProfileSnapshot(memberId, snapshotJson = {}, reason = '') {
    const id = String(memberId || '').trim();
    const { rows } = await query(
      `INSERT INTO member_profile_snapshots (member_id, snapshot_json, reason)
       VALUES ($1,$2::jsonb,$3) RETURNING *`,
      [id, JSON.stringify(snapshotJson || {}), String(reason || '').slice(0, 200)],
    );
    return rows[0];
  }

  async function listMemberProfileSnapshots(memberId, limit = 10) {
    const id = String(memberId || '').trim();
    const lim = Math.min(50, Math.max(1, parseInt(limit, 10) || 10));
    const { rows } = await query(
      `SELECT * FROM member_profile_snapshots WHERE member_id = $1 ORDER BY created_at DESC LIMIT $2`,
      [id, lim],
    );
    return rows;
  }

  async function upsertMatchDecisionReport(reportHashOrPayload, patch = {}) {
    let hash;
    let payload;
    if (reportHashOrPayload && typeof reportHashOrPayload === 'object' && !Array.isArray(reportHashOrPayload)) {
      payload = reportHashOrPayload;
      hash = buildDecisionReportHash(
        payload.seekerId || payload.seeker_id,
        payload.candidateId || payload.candidate_id,
        payload.reportVersion || payload.report_version || 'copilot-v8',
        payload.inputHash || payload.input_hash || ''
      );
    } else {
      hash = String(reportHashOrPayload || '').trim();
      payload = patch || {};
    }
    if (!hash) return null;

    const reportJson = {
      ...(payload.reportJson || payload.report_json || {}),
      status: payload.status || 'ready',
      inputHash: payload.inputHash || payload.input_hash || '',
      ruleScore: payload.ruleScore ?? payload.rule_score,
      evidenceBundle: payload.evidenceBundle || payload.evidence_bundle,
      modelMeta: payload.modelMeta || payload.model_meta,
    };
    const pairKey = payload.pairKey || payload.pair_key
      || (payload.seekerId && payload.candidateId
        ? `${payload.seekerId}::${payload.candidateId}`
        : null);

    const { rows } = await query(
      `INSERT INTO match_decision_reports (report_hash, pair_key, week_key, report_json)
       VALUES ($1,$2,$3,$4::jsonb)
       ON CONFLICT (report_hash) DO UPDATE SET
         pair_key = COALESCE(EXCLUDED.pair_key, match_decision_reports.pair_key),
         week_key = COALESCE(EXCLUDED.week_key, match_decision_reports.week_key),
         report_json = EXCLUDED.report_json,
         updated_at = NOW()
       RETURNING *`,
      [
        hash,
        pairKey,
        String(payload.weekKey || payload.week_key || '').slice(0, 16) || null,
        JSON.stringify(reportJson),
      ],
    );
    return mapMatchDecisionReportRow(rows[0]);
  }

  async function getMatchDecisionReportByHash(seekerIdOrHash, candidateId, reportVersion, inputHash) {
    const hash = candidateId != null
      ? buildDecisionReportHash(seekerIdOrHash, candidateId, reportVersion, inputHash || '')
      : String(seekerIdOrHash || '').trim();
    if (!hash) return null;
    const { rows } = await query('SELECT * FROM match_decision_reports WHERE report_hash = $1 LIMIT 1', [hash]);
    return mapMatchDecisionReportRow(rows[0]);
  }

  async function getMatchDecisionReportsForPairs(seekerIdOrKeys, reportVersion, pairs) {
    if (Array.isArray(seekerIdOrKeys) && reportVersion == null && pairs == null) {
      const keys = seekerIdOrKeys.map((k) => String(k || '').trim()).filter(Boolean);
      if (!keys.length) return [];
      const { rows } = await query(
        'SELECT * FROM match_decision_reports WHERE pair_key = ANY($1::text[])',
        [keys],
      );
      return rows.map(mapMatchDecisionReportRow).filter(Boolean);
    }

    const seekerId = seekerIdOrKeys;
    const out = new Map();
    for (const pair of pairs || []) {
      const candidateId = pair?.candidateId || pair?.candidate_id;
      const inputHash = pair?.inputHash || pair?.input_hash || '';
      if (!candidateId) continue;
      const hash = buildDecisionReportHash(seekerId, candidateId, reportVersion, inputHash);
      const { rows } = await query(
        'SELECT * FROM match_decision_reports WHERE report_hash = $1 LIMIT 1',
        [hash],
      );
      const mapped = mapMatchDecisionReportRow(rows[0]);
      if (mapped) out.set(`${candidateId}:${inputHash}`, mapped);
    }
    return out;
  }

  async function upsertDecisionQueueItem(entry = {}) {
    const seekerId = entry.seekerId || entry.seeker_id;
    const candidateId = entry.candidateId || entry.candidate_id;
    const queueJson = {
      ...(entry.queueJson || entry.queue_json || {}),
      engineRank: entry.engineRank ?? entry.engine_rank ?? null,
      displayRank: entry.displayRank ?? entry.display_rank ?? null,
      error: entry.error || '',
    };
    const status = entry.status || 'pending';
    const weekKey = String(entry.weekKey || entry.week_key || '').slice(0, 16) || null;

    const { rows: updated } = await query(
      `UPDATE decision_queue
       SET status = $3, week_key = COALESCE($4, week_key), queue_json = $5::jsonb, updated_at = NOW()
       WHERE seeker_id = $1 AND candidate_id = $2
       RETURNING *`,
      [seekerId, candidateId, status, weekKey, JSON.stringify(queueJson)],
    );
    if (updated[0]) return mapDecisionQueueRow(updated[0]);

    const { rows } = await query(
      `INSERT INTO decision_queue (seeker_id, candidate_id, week_key, status, queue_json)
       VALUES ($1,$2,$3,$4,$5::jsonb) RETURNING *`,
      [seekerId, candidateId, weekKey, status, JSON.stringify(queueJson)],
    );
    return mapDecisionQueueRow(rows[0]);
  }

  async function listDecisionQueueBySeeker(seekerId, limit = 50) {
    const id = String(seekerId || '').trim();
    const lim = Math.min(200, Math.max(1, parseInt(limit, 10) || 50));
    const { rows } = await query(
      `SELECT * FROM decision_queue WHERE seeker_id = $1 ORDER BY created_at DESC LIMIT $2`,
      [id, lim],
    );
    return rows.map(mapDecisionQueueRow).filter(Boolean);
  }

  async function claimPendingDecisionQueue(limit = 1, reclaimMinutes = 15) {
    const lim = Math.min(10, Math.max(1, parseInt(limit, 10) || 1));
    const reclaim = Math.max(0, parseInt(reclaimMinutes, 10));
    const reclaimSql = reclaim === 0
      ? `UPDATE decision_queue SET status = 'pending', updated_at = NOW() WHERE status = 'processing'`
      : `UPDATE decision_queue SET status = 'pending', updated_at = NOW()
         WHERE status = 'processing' AND updated_at < NOW() - ($1 || ' minutes')::interval`;
    if (reclaim === 0) {
      await query(reclaimSql).catch(() => {});
    } else {
      await query(reclaimSql, [String(reclaim || 15)]).catch(() => {});
    }
    const { rows } = await query(
      `UPDATE decision_queue SET status = 'processing', updated_at = NOW()
       WHERE id IN (
         SELECT id FROM decision_queue WHERE status = 'pending'
         ORDER BY created_at ASC LIMIT $1
         FOR UPDATE SKIP LOCKED
       )
       RETURNING *`,
      [lim],
    );
    return rows.map(mapDecisionQueueRow).filter(Boolean);
  }

  function mapMatchCaseLibraryItem(row) {
    if (!row) return null;
    return {
      id: row.id,
      outcome: row.outcome || 'stalled',
      ruleScore: row.rule_score ?? row.ruleScore ?? 0,
      city: row.city || '',
      ageBand: row.age_band || row.ageBand || '',
      source: row.source || '',
    };
  }

  async function insertMatchCaseLibrary(entry = {}) {
    const caseKey = String(entry.caseKey || entry.case_key || '').trim() || null;
    const params = [
      entry.seekerProfileHash || entry.seeker_profile_hash || '',
      entry.candidateProfileHash || entry.candidate_profile_hash || '',
      JSON.stringify(entry.dimensionVector || entry.dimension_vector || {}),
      parseInt(entry.ruleScore ?? entry.rule_score ?? 0, 10) || 0,
      entry.outcome || 'stalled',
      entry.failReasons || entry.fail_reasons || [],
      entry.successFactors || entry.success_factors || [],
      entry.source || 'feedback',
      entry.city || '',
      entry.ageBand || entry.age_band || '',
    ];
    if (caseKey) {
      const { rows } = await query(
        `INSERT INTO match_case_library (
           case_key, seeker_profile_hash, candidate_profile_hash, dimension_vector, rule_score,
           outcome, fail_reasons, success_factors, source, city, age_band
         ) VALUES ($1,$2,$3,$4::jsonb,$5,$6,$7,$8,$9,$10,$11)
         ON CONFLICT (case_key) DO NOTHING
         RETURNING *`,
        [caseKey, ...params],
      );
      if (!rows[0]) return { duplicate: true, caseKey };
      return rows[0];
    }
    const { rows } = await query(
      `INSERT INTO match_case_library (
         seeker_profile_hash, candidate_profile_hash, dimension_vector, rule_score,
         outcome, fail_reasons, success_factors, source, city, age_band
       ) VALUES ($1,$2,$3::jsonb,$4,$5,$6,$7,$8,$9,$10)
       RETURNING *`,
      params,
    );
    return rows[0];
  }

  async function listMatchCaseLibraryAdmin(filters = {}) {
    const lim = Math.min(200, Math.max(1, parseInt(filters.limit, 10) || 50));
    const offset = Math.max(0, parseInt(filters.offset, 10) || 0);
    let sql = 'SELECT * FROM match_case_library ORDER BY created_at DESC LIMIT $1 OFFSET $2';
    const params = [lim, offset];
    if (filters.outcome) {
      sql = `SELECT * FROM match_case_library WHERE outcome = $3
             ORDER BY created_at DESC LIMIT $1 OFFSET $2`;
      params.push(String(filters.outcome));
    }
    const { rows } = await query(sql, params);
    return { items: rows.map(mapMatchCaseLibraryItem).filter(Boolean) };
  }

  async function listMatchCaseLibraryCandidates() {
    const { rows } = await query('SELECT * FROM match_case_library ORDER BY created_at DESC LIMIT 100');
    return rows;
  }

  async function countMatchCaseLibrary() {
    const { rows } = await query('SELECT COUNT(*)::int AS n FROM match_case_library');
    return rows[0]?.n || 0;
  }

  async function getMatchCaseCalibrationBuckets() {
    try {
      const { rows } = await query(
        `SELECT city, age_band AS "ageBand", outcome, COUNT(*)::int AS count
         FROM match_case_library
         WHERE COALESCE(city, '') <> ''
         GROUP BY city, age_band, outcome
         ORDER BY count DESC
         LIMIT 200`,
      );
      return rows.map((r) => ({
        city: r.city,
        ageBand: r.ageBand || '',
        outcome: r.outcome || 'stalled',
        count: r.count || 0,
      }));
    } catch (err) {
      if (err.code === '42P01') return [];
      throw err;
    }
  }

  async function incrementCopilotPromptStat(promptKey, patch = {}) {
    const key = String(promptKey || '').trim();
    if (!key) return null;
    let col = null;
    if (typeof patch === 'string') {
      if (patch === 'helpful') col = 'helpful_count';
      else if (patch === 'not_helpful') col = 'not_helpful_count';
    } else if (patch.helpfulCount || patch.helpful_count) {
      col = 'helpful_count';
    } else if (patch.notHelpfulCount || patch.not_helpful_count) {
      col = 'not_helpful_count';
    }
    if (col) {
      const { rows } = await query(
        `INSERT INTO copilot_prompt_stats (prompt_key, ${col})
         VALUES ($1, 1)
         ON CONFLICT (prompt_key) DO UPDATE SET
           ${col} = copilot_prompt_stats.${col} + 1,
           updated_at = NOW()
         RETURNING *`,
        [key],
      );
      return rows[0];
    }
    return null;
  }

  function mapCopilotPromptStatRow(row) {
    const helpful = row.helpful_count ?? row.helpfulCount ?? 0;
    const notHelpful = row.not_helpful_count ?? row.notHelpfulCount ?? 0;
    const total = helpful + notHelpful;
    return {
      promptKey: row.prompt_key || row.promptKey || '',
      helpfulCount: helpful,
      notHelpfulCount: notHelpful,
      helpfulRate: total ? helpful / total : null,
    };
  }

  async function listCopilotPromptStats(limit = 50) {
    const lim = Math.min(200, Math.max(1, parseInt(limit, 10) || 50));
    try {
      const { rows } = await query(
        `SELECT * FROM copilot_prompt_stats ORDER BY helpful_count DESC NULLS LAST LIMIT $1`,
        [lim],
      );
      return rows.map(mapCopilotPromptStatRow);
    } catch (err) {
      if (err.code === '42P01') return [];
      throw err;
    }
  }

  async function getCopilotFeedbackAnalytics() {
    try {
      const { rows } = await query(
        `SELECT payload FROM member_growth_events
         WHERE event_type = 'matchmaker_feedback'
         ORDER BY created_at DESC
         LIMIT 5000`,
      );
      const decisions = [];
      const moduleMap = new Map();
      for (const row of rows) {
        const payload = row.payload && typeof row.payload === 'object' ? row.payload : {};
        const decision = String(payload.decision || '').trim();
        if (decision) decisions.push(decision);
        for (const tag of (payload.moduleTags || [])) {
          const key = String(tag || '').trim();
          if (!key) continue;
          moduleMap.set(key, (moduleMap.get(key) || 0) + 1);
        }
      }
      const adopt = decisions.filter((d) => d === 'arrange_date' || d === 'phone_first').length;
      const defer = decisions.filter((d) => d === 'hold' || d === 'reject').length;
      const actionable = adopt + defer;
      const helpful = decisions.filter((d) => d === 'helpful').length;
      const notHelpful = decisions.filter((d) => d === 'not_helpful').length;
      const qualityTotal = helpful + notHelpful;
      return {
        totalFeedback: decisions.length,
        adoptionRate: actionable ? adopt / actionable : null,
        helpfulRate: qualityTotal ? helpful / qualityTotal : null,
        moduleUsefulness: [...moduleMap.entries()]
          .map(([tag, count]) => ({ tag, count }))
          .sort((a, b) => b.count - a.count),
      };
    } catch (err) {
      if (err.code === '42P01' || err.code === '42703') {
        return {
          totalFeedback: 0,
          adoptionRate: null,
          helpfulRate: null,
          moduleUsefulness: [],
        };
      }
      throw err;
    }
  }

  async function listMemberDateFeedbackBundle(memberId, limit = 20) {
    return listTuesdayMatchFeedbacksForMember(memberId, limit);
  }

  async function listDatesForCaseSeeding(limit = 50) {
    const lim = Math.min(200, Math.max(1, parseInt(limit, 10) || 50));
    const { rows } = await query(
      `SELECT * FROM dates ORDER BY scheduled_at DESC NULLS LAST LIMIT $1`,
      [lim],
    );
    return rows;
  }

  async function findMembersByEventBinding(eventId) {
    const eid = String(eventId || '').trim();
    const { rows } = await query(
      `SELECT m.* FROM members m
       JOIN event_submissions s ON s.member_id = m.member_id
       WHERE s.event_id = $1`,
      [eid],
    );
    return rows;
  }

  async function listAssessmentMatchInterestsForMember(memberId, limit = 50) {
    const id = String(memberId || '').trim();
    const lim = Math.max(1, Math.min(200, parseInt(limit, 10) || 50));
    const { rows } = await query(
      'SELECT * FROM assessment_match_interests WHERE member_id = $1 ORDER BY clicked_at DESC LIMIT $2',
      [id, lim],
    );
    return rows;
  }

  async function listMatchmakerFeedbackForPair(seekerId, candidateId, limit = 10) {
    const seeker = String(seekerId || '').trim();
    const candidate = String(candidateId || '').trim();
    if (!seeker || !candidate) return [];
    const lim = Math.min(50, Math.max(1, parseInt(limit, 10) || 10));
    const { rows } = await query(
      `SELECT created_at, summary, payload FROM member_growth_events
       WHERE event_type = 'matchmaker_feedback'
         AND payload->>'seekerId' = $1
         AND payload->>'candidateId' = $2
       ORDER BY created_at DESC
       LIMIT $3`,
      [seeker, candidate, lim],
    );
    const labels = {
      arrange_date: '安排见面',
      phone_first: '加入候选池',
      hold: '继续观察',
      reject: '忽略推荐',
      cancel_pool: '取消候选',
      helpful: '报告有帮助',
      not_helpful: '报告无帮助',
    };
    return rows.map((row) => {
      const payload = row.payload && typeof row.payload === 'object' ? row.payload : {};
      const decision = String(payload.decision || '').trim();
      return {
        createdAt: row.created_at,
        decision,
        label: labels[decision] || row.summary || decision || '反馈',
        moduleTags: Array.isArray(payload.moduleTags) ? payload.moduleTags : [],
      };
    });
  }

  async function insertMatchmakerDecisionFeedback(entry = {}) {
    const memberId = entry.memberId || entry.member_id || entry.seekerId || entry.seeker_id;
    const labels = {
      arrange_date: '安排见面',
      phone_first: '加入候选池',
      hold: '继续观察',
      reject: '忽略推荐',
      cancel_pool: '取消候选',
      helpful: '报告有帮助',
      not_helpful: '报告无帮助',
    };
    const decision = String(entry.decision || '').trim();
    return insertMemberGrowthEvent(memberId, {
      eventType: 'matchmaker_feedback',
      summary: `匹配反馈：${labels[decision] || decision || '—'}`,
      payload: entry,
    });
  }

  async function listTuesdayV3Patterns(memberId, limit = 50) {
    return listTuesdayV3BehaviorPatterns(memberId, null, limit);
  }

  async function upsertTuesdayV3Pattern(memberId, patch = {}) {
    return upsertTuesdayV3BehaviorPattern(memberId, patch);
  }

  async function purgeMemberCompletely(memberId) {
    const id = String(memberId || '').trim();
    if (!id) return false;
    await query('DELETE FROM members WHERE member_id = $1', [id]);
    return true;
  }

  return {
    getUserAiProfile,
    upsertUserAiProfilePending,
    upsertUserAiProfileSuccess,
    upsertUserAiProfileFailed,
    upsertUserAiProfileGrowthSuccess,
    insertUserAiProfileHistory,
    listUserAiProfileHistory,
    getAiMatchPairReason,
    upsertAiMatchPairReasonPending,
    upsertAiMatchPairReasonSuccess,
    upsertAiMatchPairReasonFailed,
    getTuesdayAiMatchPairReason,
    upsertTuesdayAiMatchPairReasonPending,
    upsertTuesdayAiMatchPairReasonSuccess,
    upsertTuesdayAiMatchPairReasonFailed,
    getAiMatchEvaluationMetrics,
    upsertAiMatchEvaluationMetrics,
    upsertAiMatchShadowComparisonLog,
    listAiMatchShadowComparisonLogs,
    listTuesdayMatchFeedbacksForMember,
    clearTuesdayMatchResultsV2,
    insertTuesdayMatchResultV2,
    listTuesdayMatchResultsV2,
    findTuesdayMatchResultV2ForMember,
    hasTuesdayMatchResultsV2,
    clearTuesdayMatchDecisionV3,
    insertTuesdayMatchDecisionV3,
    listTuesdayMatchDecisionV3,
    listTuesdayV3LearningVersions,
    insertTuesdayV3LearningVersion,
    getTuesdayV3LearningVector,
    upsertTuesdayV3LearningVector,
    listMembersWithLearningEvolution,
    insertTuesdayV3QuestionHistory,
    listTuesdayV3QuestionHistory,
    upsertTuesdayV3BehaviorPattern,
    listTuesdayV3BehaviorPatterns,
    getTuesdayV3ObservedPreference,
    upsertTuesdayV3ObservedPreference,
    getTuesdayV3ProfileConfidence,
    upsertTuesdayV3ProfileConfidence,
    getTuesdayPortraitDeltaV3,
    upsertTuesdayPortraitDeltaV3,
    getTuesdayAiPairCache,
    upsertTuesdayAiPairCache,
    listTuesdayAiPairCacheByWeek,
    listActiveUserMemory,
    listUserMemory,
    appendUserMemoryEntries,
    countUserMemorySince,
    clearAiMatchLearningResultsByWeek,
    insertMemberGrowthEvent,
    listMemberGrowthEvents,
    countMemberGrowthEventsSince,
    insertMemberProfileSnapshot,
    listMemberProfileSnapshots,
    upsertMatchDecisionReport,
    getMatchDecisionReportByHash,
    getMatchDecisionReportsForPairs,
    upsertDecisionQueueItem,
    listDecisionQueueBySeeker,
    claimPendingDecisionQueue,
    insertMatchCaseLibrary,
    listMatchCaseLibraryAdmin,
    listMatchCaseLibraryCandidates,
    countMatchCaseLibrary,
    getMatchCaseCalibrationBuckets,
    incrementCopilotPromptStat,
    listCopilotPromptStats,
    getCopilotFeedbackAnalytics,
    listMemberDateFeedbackBundle,
    listDatesForCaseSeeding,
    findMembersByEventBinding,
    listAssessmentMatchInterestsForMember,
    insertMatchmakerDecisionFeedback,
    listMatchmakerFeedbackForPair,
    listTuesdayV3Patterns,
    upsertTuesdayV3Pattern,
    purgeMemberCompletely,
  };
}

module.exports = {
  initExtensionSchema,
  createExtensionApi,
};
