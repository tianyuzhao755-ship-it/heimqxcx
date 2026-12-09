import crypto from "crypto";
import { query } from "./db.js";

const APP_ID = process.env.WECHAT_APP_ID || "wx8cecb2f4e44ac8a0";
const APP_SECRET = process.env.WECHAT_APP_SECRET || "";

interface WeChatSessionResult {
  openid: string;
  session_key?: string;
}

export async function codeToSession(code: string): Promise<WeChatSessionResult> {
  const isTestCode =
    process.env.NODE_ENV !== "production" &&
    /^miniprogram_test_/i.test(String(code || ""));

  if (isTestCode) {
    const hash = crypto.createHash("sha256").update(String(code)).digest("hex").slice(0, 28);
    console.warn("[WeChat Auth] 开发模式测试 code，使用 mock openid");
    return { openid: `dev_test_${hash}` };
  }

  if (!APP_SECRET) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("未配置 WECHAT_APP_SECRET，无法进行微信登录");
    }
    const hash = crypto.createHash("sha256").update(String(code)).digest("hex").slice(0, 28);
    console.warn("[WeChat Auth] WECHAT_APP_SECRET 未配置，使用开发模式 openid");
    return { openid: `dev_${hash}` };
  }

  const url =
    "https://api.weixin.qq.com/sns/jscode2session" +
    `?appid=${encodeURIComponent(APP_ID)}` +
    `&secret=${encodeURIComponent(APP_SECRET)}` +
    `&js_code=${encodeURIComponent(code)}` +
    "&grant_type=authorization_code";

  const res = await fetch(url);
  const data = (await res.json()) as {
    openid?: string;
    session_key?: string;
    errcode?: number;
    errmsg?: string;
  };

  if (data.errcode || !data.openid) {
    const errMsg = data.errmsg || `微信登录失败 (${data.errcode || "unknown"})`;
    if (
      process.env.NODE_ENV !== "production" &&
      (/invalid appsecret|invalid secret|invalid code|40001|40125/i.test(errMsg) || data.errcode)
    ) {
      const hash = crypto.createHash("sha256").update(String(code)).digest("hex").slice(0, 28);
      console.warn(`[WeChat Auth] code2session 失败 (${errMsg})，开发模式 mock openid`);
      return { openid: `dev_${hash}` };
    }
    throw new Error(errMsg);
  }

  return { openid: data.openid, session_key: data.session_key };
}

export function generateToken(): string {
  return crypto.randomBytes(32).toString("hex");
}

export async function loginWithCode(code: string) {
  const { openid } = await codeToSession(code);
  const token = generateToken();

  const existing = await query("SELECT * FROM users WHERE openid = $1", [openid]);
  let user = existing.rows[0];
  let isNewUser = false;

  if (!user) {
    try {
      const inserted = await query(
        `INSERT INTO users (openid, auth_token, name)
         VALUES ($1, $2, $3)
         RETURNING *`,
        [openid, token, "嘿煤球君"]
      );
      user = inserted.rows[0];
      isNewUser = true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/users_pkey|duplicate key/i.test(msg)) {
        await query(
          `SELECT setval(
            pg_get_serial_sequence('users', 'id'),
            GREATEST(COALESCE((SELECT MAX(id) FROM users), 0), 1)
          )`
        );
        const inserted = await query(
          `INSERT INTO users (openid, auth_token, name)
           VALUES ($1, $2, $3)
           RETURNING *`,
          [openid, token, "嘿煤球君"]
        );
        user = inserted.rows[0];
        isNewUser = true;
      } else if (/users_openid|openid/i.test(msg)) {
        const again = await query("SELECT * FROM users WHERE openid = $1", [openid]);
        user = again.rows[0];
      } else {
        throw err;
      }
    }
  }

  if (!isNewUser || existing.rows[0]) {
    await query("UPDATE users SET auth_token = $1, updated_at = NOW() WHERE openid = $2", [
      token,
      openid,
    ]);
    const updated = await query("SELECT * FROM users WHERE openid = $1", [openid]);
    user = updated.rows[0];
  }

  return {
    openid,
    token,
    userId: user.id,
    isNewUser,
    hasPhone: !!user.phone,
    user: {
      id: user.id,
      name: user.name,
      city: user.city,
      mbti: user.mbti,
      bio: user.bio,
      phone: user.phone || undefined,
      customColor: user.custom_color,
      coalLevel: user.coal_level,
      coalXp: user.coal_xp,
    },
  };
}

export async function getUserByToken(token: string | undefined | null) {
  if (!token) return null;
  const result = await query("SELECT * FROM users WHERE auth_token = $1", [token]);
  return result.rows[0] || null;
}

export async function bindPhoneByToken(token: string, phone: string) {
  const normalized = String(phone || "").replace(/\D/g, "");
  if (!/^1\d{10}$/.test(normalized)) {
    throw new Error("请输入有效手机号");
  }

  const user = await getUserByToken(token);
  if (!user) {
    throw new Error("未登录或登录已过期");
  }

  const result = await query(
    "UPDATE users SET phone = $1, updated_at = NOW() WHERE id = $2 RETURNING *",
    [normalized, user.id]
  );
  return result.rows[0];
}

let cachedAccessToken: { token: string; expires: number } | null = null;

async function getAccessToken(): Promise<string> {
  if (!APP_SECRET) {
    if (process.env.NODE_ENV !== "production") {
      throw new Error("DEV_MOCK_ACCESS_TOKEN");
    }
    throw new Error("未配置 WECHAT_APP_SECRET，无法解密微信手机号");
  }
  if (cachedAccessToken && Date.now() < cachedAccessToken.expires) {
    return cachedAccessToken.token;
  }

  const url =
    "https://api.weixin.qq.com/cgi-bin/token" +
    `?grant_type=client_credential&appid=${encodeURIComponent(APP_ID)}` +
    `&secret=${encodeURIComponent(APP_SECRET)}`;

  const res = await fetch(url);
  const data = (await res.json()) as {
    access_token?: string;
    expires_in?: number;
    errcode?: number;
    errmsg?: string;
  };

  if (!data.access_token) {
    const errMsg = data.errmsg || "获取微信 access_token 失败";
    if (process.env.NODE_ENV !== "production" && /invalid appsecret|invalid secret|40001/i.test(errMsg)) {
      throw new Error("DEV_MOCK_ACCESS_TOKEN");
    }
    throw new Error(errMsg);
  }

  cachedAccessToken = {
    token: data.access_token,
    expires: Date.now() + ((data.expires_in || 7200) - 300) * 1000,
  };
  return data.access_token;
}

function devMockPhoneFromCode(phoneCode: string): string {
  const hash = crypto.createHash("sha256").update(String(phoneCode)).digest("hex");
  const suffix = String(parseInt(hash.slice(0, 8), 16) % 10000).padStart(4, "0");
  return `1380013${suffix}`;
}

export async function getPhoneFromWechatCode(phoneCode: string): Promise<string> {
  if (!APP_SECRET) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("未配置 WECHAT_APP_SECRET，无法解密微信手机号");
    }
    console.warn("[WeChat Auth] WECHAT_APP_SECRET 未配置，开发模式 mock 手机号");
    return devMockPhoneFromCode(phoneCode);
  }

  try {
    const accessToken = await getAccessToken();
    const res = await fetch(
      `https://api.weixin.qq.com/wxa/business/getuserphonenumber?access_token=${accessToken}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: phoneCode }),
      }
    );

    const data = (await res.json()) as {
      errcode?: number;
      errmsg?: string;
      phone_info?: { purePhoneNumber?: string; phoneNumber?: string };
    };

    if (data.errcode) {
      if (process.env.NODE_ENV !== "production") {
        console.warn(
          `[WeChat Auth] getPhoneNumber 失败 (${data.errmsg || data.errcode})，开发模式 mock 手机号`
        );
        return devMockPhoneFromCode(phoneCode);
      }
      throw new Error(data.errmsg || "获取微信手机号失败");
    }

    const raw = data.phone_info?.purePhoneNumber || data.phone_info?.phoneNumber || "";
    const normalized = String(raw).replace(/\D/g, "");
    if (!/^1\d{10}$/.test(normalized)) {
      throw new Error("未能获取有效手机号");
    }
    return normalized;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (
      process.env.NODE_ENV !== "production" &&
      (msg === "DEV_MOCK_ACCESS_TOKEN" || /invalid appsecret|invalid secret|40001/i.test(msg))
    ) {
      console.warn(`[WeChat Auth] 手机号解密失败 (${msg})，开发模式 mock 手机号`);
      return devMockPhoneFromCode(phoneCode);
    }
    throw err instanceof Error ? err : new Error(msg);
  }
}

export async function bindPhoneByWechatCode(token: string, phoneCode: string) {
  const phone = await getPhoneFromWechatCode(phoneCode);
  return bindPhoneByToken(token, phone);
}

export function getWechatAuthConfig() {
  const hasSecret = !!APP_SECRET;
  const devMode = process.env.NODE_ENV !== "production";
  return {
    appId: APP_ID,
    wechatReady: hasSecret || devMode,
    phoneBindViaWechat: hasSecret || devMode,
    allowManualPhone: process.env.WECHAT_ALLOW_MANUAL_PHONE === "1",
  };
}

export async function getAuthStatus(token: string | undefined | null) {
  const user = await getUserByToken(token);
  if (!user) {
    return { loggedIn: false };
  }
  return {
    loggedIn: true,
    openid: user.openid,
    userId: user.id,
    hasPhone: !!user.phone,
    phone: user.phone || null,
  };
}
