import fs from "fs";
import path from "path";
import { query } from "./db.js";

function readMemberConfigJson(): Record<string, unknown> {
  const jsonPath = path.join(process.cwd(), "server", "data", "member_config.json");
  if (!fs.existsSync(jsonPath)) return {};
  try {
    return JSON.parse(fs.readFileSync(jsonPath, "utf8")) as Record<string, unknown>;
  } catch {
    return {};
  }
}

/** 启动时将 .env / member_config.json 同步到 member_config 表 */
export async function bootstrapRuntimeConfig(): Promise<void> {
  const fileConfig = readMemberConfigJson();
  const adminPin = String(process.env.ADMIN_PIN || fileConfig.adminPin || "8888").slice(0, 16);
  const membershipDays = Math.min(
    3650,
    Math.max(
      7,
      parseInt(String(process.env.DEFAULT_MEMBERSHIP_DAYS || fileConfig.membershipDays || 90), 10) ||
        90
    )
  );
  const defaultTier = String(fileConfig.defaultTier || "体验会员").slice(0, 32);

  await query(
    `INSERT INTO member_config (id, membership_days, default_tier, admin_pin, registration_enabled, updated_at)
     VALUES (1, $1, $2, $3, true, NOW())
     ON CONFLICT (id) DO UPDATE SET
       membership_days = EXCLUDED.membership_days,
       default_tier = EXCLUDED.default_tier,
       admin_pin = EXCLUDED.admin_pin,
       updated_at = NOW()`,
    [membershipDays, defaultTier, adminPin]
  );

  const appId = process.env.WECHAT_APP_ID || "wx8cecb2f4e44ac8a0";
  const hasSecret = !!String(process.env.WECHAT_APP_SECRET || "").trim();
  console.log(
    `[Config] 管理 PIN 已同步 · 微信 AppID ${appId} · AppSecret ${hasSecret ? "已配置" : "未配置（开发模式 mock）"}`
  );
}
