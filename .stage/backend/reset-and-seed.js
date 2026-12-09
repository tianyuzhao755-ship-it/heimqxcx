#!/usr/bin/env node
/**
 * 清空全部会员相关数据 → 生成 300 条山西（太原为主）测试数据 → 导出 SQL 备份
 *
 * 用法：
 *   node backend/reset-and-seed.js
 *   node backend/reset-and-seed.js --no-export
 */

if (!process.argv.includes('--no-force')) {
  if (!process.argv.includes('--force')) process.argv.push('--force');
  if (!process.argv.includes('--reset')) process.argv.push('--reset');
}

const { main, exportSqlBackup } = require('./seed-test-data');

async function run() {
  await main();
  if (process.argv.includes('--no-export')) return;
  process.env.PG_DUMP = process.env.PG_DUMP || 'C:\\Program Files\\PostgreSQL\\17\\bin\\pg_dump.exe';
  const out = await exportSqlBackup();
  console.log(`[reset-and-seed] SQL 备份: ${out}`);
}

if (require.main === module) {
  run().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}

module.exports = { run };
