/**
 * 文案池容量校验 · 运行: node backend/assessment-copy-pool-test.js
 */
const { validateCopyPools } = require('./assessment-copy-bank');

const result = validateCopyPools();
const failed = result.results.filter((r) => !r.ok);

console.log(`文案池校验: ${result.results.length} 个池子`);
if (result.ok) {
  console.log('✓ 全部通过（每池 ≥50 条，无重复、无占位符）');
  for (const [key, info] of Object.entries(result.summary)) {
    console.log(`  ${key}: ${info.pools} 池 · 共 ${info.total} 条`);
  }
  process.exit(0);
}

console.error(`✗ ${failed.length} 个池子未达标:`);
for (const f of failed) {
  console.error(`  - ${f.name}: ${f.error} (count=${f.count})`);
}
process.exit(1);
