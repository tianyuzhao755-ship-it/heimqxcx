const fs = require('fs');
const path = require('path');
const m = require('../meiqiu-types');

const defs = m.MEIQIU_TYPE_DEFS;
const codes = Object.keys(defs).sort();
const table = m.getFullPairNameTable();
const pairs = [];

codes.forEach((a) => {
  codes.forEach((b) => {
    if (a <= b) {
      const d = m.getMeiqiuPairDynamic({ code: a }, { code: b });
      pairs.push({
        a,
        b,
        name: table[m.pairKey(a, b)],
        tier: d.tierLabel,
        bonus: d.scoreBonus,
      });
    }
  });
});

pairs.sort((x, y) => x.a.localeCompare(y.a) || x.b.localeCompare(y.b));

let md = '# 煤球 16 型完整配对表（136 组）\n\n';
md += '| # | A | B | 配对名 | 关系 | 加分 |\n';
md += '|---|-----|-----|--------|------|------|\n';
pairs.forEach((p, i) => {
  const bonus = `${p.bonus >= 0 ? '+' : ''}${p.bonus}`;
  md += `| ${i + 1} | ${p.a} | ${p.b} | ${p.name} | ${p.tier} | ${bonus} |\n`;
});

const outPath = path.join(__dirname, '..', 'meiqiu-pair-table.md');
fs.writeFileSync(outPath, md, 'utf8');
console.log(`Wrote ${pairs.length} pairs to ${outPath}`);
