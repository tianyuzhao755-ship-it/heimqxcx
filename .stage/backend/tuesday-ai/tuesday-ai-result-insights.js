/**
 * 周二匹配结果 AI 展示字段（只读，不参与配对决策）
 *
 * GET 读路径：pair cache 优先 → DB compose → rules fallback
 * 禁止 request lifecycle 内 LLM。
 */

const db = require('../db');
const consumerV2 = require('./tuesday-ai-consumer-layer-v2');
const pairCache = require('./cache/tuesday-ai-pair-cache');
const learningBiasRanking = require('./learning-bias-ranking-service');

/**
 * 合并 AI 消费层到 getResultByPhone 响应（仅 matched 状态）
 * 优先级：tuesday_ai_pair_cache → buildAiConsumerLayerV2 → rules compose
 */
async function mergeAiInsightsIntoResult(result) {
  const base = {
    ...result,
    ai_consumer_layer: null,
    ai_meta: {
      readOnly: true,
      llmInvoked: false,
      consumerVersion: 'v2',
      method: 'db_cache_single_consumer',
    },
  };

  if (!result?.ok || result.status !== 'matched') return base;

  const memberId = result.memberId;
  const weekKey = result.weekKey;
  const partnerId = result.match?.partnerId;

  try {
    if (!memberId || !weekKey || !partnerId) {
      return {
        ...base,
        ai_consumer_layer: consumerV2.composeAiConsumerLayerV2({
          matchReasons: result.match?.reasons,
          matchScore: result.match?.score,
        }),
        ai_meta: {
          ...base.ai_meta,
          cacheHit: 'rules_fallback',
        },
      };
    }

    const pairKey = db.buildTuesdayAiMatchPairKey(memberId, partnerId, weekKey);
    const resultRow = await db.findTuesdayMatchResultForMember(memberId, weekKey);

    const cached = await pairCache.getCachedConsumerLayer(pairKey, weekKey, {
      resultRow,
      memberId,
    });

    let ai_consumer_layer;
    let cacheHit = 'miss';

    if (cached.hit && cached.ai_consumer_layer) {
      ai_consumer_layer = cached.ai_consumer_layer;
      cacheHit = 'pair_cache';
    } else {
      ai_consumer_layer = await consumerV2.buildAiConsumerLayerV2(pairKey, weekKey, {
        memberId,
        result,
      });
      cacheHit = cached.reason === 'miss' ? 'consumer_v2_compose' : 'consumer_v2_stale_rebuild';

      const hashCtx = await pairCache.buildPairHashContext(resultRow, weekKey, {});
      await pairCache.savePairCache({
        weekKey,
        pairKey,
        intelligenceHash: hashCtx.intelligenceHash,
        learningHash: hashCtx.learningHash,
        feedbackHash: hashCtx.feedbackHash,
        aiConsumerLayer: ai_consumer_layer,
      });
    }

    let learning_ranked_candidates = null;
    try {
      if (learningBiasRanking.isEnabled()) {
        const biasRank = await learningBiasRanking.buildLearningRankedCandidatesForMember({
          memberId,
          weekKey,
          pinnedPartnerId: partnerId,
          limit: 10,
        });
        if (biasRank.ok && !biasRank.skipped) {
          learning_ranked_candidates = {
            ranked: biasRank.ranked,
            meta: biasRank.meta,
            preferenceProfile: biasRank.preferenceProfile,
            note: '展示层学习偏置排序；不影响配对结果与 engine score',
          };
        }
      }
    } catch (biasErr) {
      console.warn('[tuesday-ai-result-insights] learning bias rank skipped:', biasErr.message);
    }

    return {
      ...result,
      ai_consumer_layer,
      learning_ranked_candidates,
      ai_meta: {
        readOnly: true,
        llmInvoked: false,
        consumerVersion: 'v2',
        sources: ai_consumer_layer.sources || [],
        ready: ai_consumer_layer.ready,
        cacheHit,
        method: 'db_cache_single_consumer',
        learningBiasRank: learning_ranked_candidates ? 'applied' : 'skipped',
      },
    };
  } catch (err) {
    console.warn('[tuesday-ai-result-insights] consumer v2 failed:', err.message);
    return {
      ...base,
      ai_consumer_layer: consumerV2.composeAiConsumerLayerV2({
        memberId,
        weekKey,
        matchReasons: result.match?.reasons,
        matchScore: result.match?.score,
      }),
      ai_meta: {
        ...base.ai_meta,
        cacheHit: 'rules_fallback_error',
      },
    };
  }
}

module.exports = {
  mergeAiInsightsIntoResult,
};
