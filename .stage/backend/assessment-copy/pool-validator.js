/**
 * 文案池校验：确保每个池子条目数 >= minCount
 */

const DEFAULT_MIN = 50;

function validatePool(name, pool, minCount = DEFAULT_MIN) {
  if (!Array.isArray(pool)) {
    return { name, ok: false, count: 0, error: 'not an array' };
  }
  const unique = new Set(pool);
  const duplicates = pool.length - unique.size;
  const placeholder = pool.filter((s) => /文案\d+/.test(String(s))).length;
  const ok = pool.length >= minCount && duplicates === 0 && placeholder === 0;
  return {
    name,
    ok,
    count: pool.length,
    unique: unique.size,
    duplicates,
    placeholder,
    error: !ok
      ? [
          pool.length < minCount ? `length ${pool.length} < ${minCount}` : '',
          duplicates > 0 ? `${duplicates} duplicates` : '',
          placeholder > 0 ? `${placeholder} placeholders` : '',
        ].filter(Boolean).join('; ')
      : null,
  };
}

function validateNested(name, obj, minCount = DEFAULT_MIN) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    return [{ name, ok: false, count: 0, error: 'not an object' }];
  }
  return Object.entries(obj).map(([key, pool]) =>
    validatePool(`${name}.${key}`, pool, minCount)
  );
}

/**
 * @param {object} pools - 所有文案池对象
 * @param {number} [minCount=50]
 * @returns {{ ok: boolean, results: object[], summary: object }}
 */
function validateAllPools(pools, minCount = DEFAULT_MIN) {
  const results = [];

  const flatKeys = [
    'VALUES_OPENERS', 'VALUES_CLOSERS',
    'HOPE_OPENERS', 'HOPE_CLOSERS',
    'LOVE_RESPONSIBILITY',
    'ATTRACTION_TYPE_LABELS',
    'INTERACTION_OPENERS',
    'GROWTH_OPENERS',
  ];

  const nestedKeys = [
    'VALUES_MONEY_SCENES', 'VALUES_FAMILY_SCENES', 'VALUES_CAREER_SCENES',
    'HOPE_FRAGMENTS',
    'LOVE_STYLE_SCENES',
    'SOCIAL_ENERGY_SCENES', 'SOCIAL_STATE_SCENES',
    'ATTRACTION_SCENES',
    'INTERACTION_SCENES',
    'GROWTH_SCENES',
  ];

  for (const key of flatKeys) {
    if (pools[key] != null) {
      if (typeof pools[key] === 'object' && !Array.isArray(pools[key])) {
        results.push(...validateNested(key, pools[key], minCount));
      } else {
        results.push(validatePool(key, pools[key], minCount));
      }
    }
  }

  for (const key of nestedKeys) {
    if (pools[key] != null) {
      results.push(...validateNested(key, pools[key], minCount));
    }
  }

  const summary = {};
  for (const r of results) {
    const top = r.name.split('.')[0];
    if (!summary[top]) summary[top] = { pools: 0, total: 0, ok: true };
    summary[top].pools += 1;
    summary[top].total += r.count;
    if (!r.ok) summary[top].ok = false;
  }

  const ok = results.every((r) => r.ok);
  return { ok, results, summary };
}

module.exports = { validatePool, validateNested, validateAllPools, DEFAULT_MIN };
