/**
 * 从 server/data/members.json 等文件还原/合并会员资料（不依赖空库）
 * 用法: node scripts/restore-member-data.mjs [--source "D:\\path\\to\\data"]
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { createRequire } from "module";
import dotenv from "dotenv";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
dotenv.config({ path: path.join(root, ".env") });

const require = createRequire(import.meta.url);
const db = require(path.join(root, "heartpick-backend", "db.js"));

function readJson(filePath, fallback) {
  if (!fs.existsSync(filePath)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (e) {
    console.warn("[restore] JSON 解析失败:", filePath, e.message);
    return fallback;
  }
}

async function main() {
  const srcArg = process.argv.find((a) => a.startsWith("--source="));
  const defaultDir = path.join(root, "server", "data");
  const sourceDir = srcArg ? srcArg.slice("--source=".length) : defaultDir;

  if (!fs.existsSync(sourceDir)) {
    console.error("[restore] 数据目录不存在:", sourceDir);
    process.exit(1);
  }

  await db.waitForDb();
  await db.initSchema();

  const before = await db.query("SELECT COUNT(*)::int AS c FROM members");
  console.log("[restore] 导入前会员数:", before.rows[0].c);
  console.log("[restore] 数据源:", sourceDir);

  const memberConfig = readJson(path.join(sourceDir, "member_config.json"), null);
  if (memberConfig) {
    await db.upsertMemberConfig({
      membershipDays: memberConfig.membershipDays,
      defaultTier: memberConfig.defaultTier,
      adminPin: memberConfig.adminPin || process.env.ADMIN_PIN || "8888",
      registrationEnabled: memberConfig.registrationEnabled,
    });
    console.log("[restore] member_config 已更新");
  }

  const members = readJson(path.join(sourceDir, "members.json"), []);
  if (!Array.isArray(members) || !members.length) {
    console.error("[restore] members.json 为空或无效");
    process.exit(1);
  }

  let ok = 0;
  let fail = 0;
  for (const m of members) {
    try {
      if (!m?.memberId || !m?.token) {
        fail++;
        continue;
      }
      await db.upsertMember(m);
      ok++;
    } catch (e) {
      fail++;
      console.warn("[restore] 跳过", m?.memberId, e.message);
    }
  }
  console.log("[restore] 会员 upsert:", ok, "成功,", fail, "失败/跳过");

  const dates = readJson(path.join(sourceDir, "dates.json"), []);
  if (Array.isArray(dates) && dates.length) {
    for (const d of dates) {
      try {
        await db.upsertDate(d);
      } catch (_) {
        /* ignore */
      }
    }
    console.log("[restore] 派对记录:", dates.length, "条");
  }

  const after = await db.query("SELECT COUNT(*)::int AS c FROM members");
  console.log("[restore] 导入后会员数:", after.rows[0].c);
  console.log("[restore] 完成");
  process.exit(0);
}

main().catch((e) => {
  console.error("[restore] 失败:", e);
  process.exit(1);
});
