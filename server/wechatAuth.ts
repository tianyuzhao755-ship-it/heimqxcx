import crypto from "crypto";
import { query } from "./db.js";

const APP_ID = process.env.WECHAT_APP_ID || "wxd52cded9a5ef965d";
const APP_SECRET = process.env.WECHAT_APP_SECRET || "";

interface WeChatSessionResult {
  openid: string;
  session_key?: string;
}

export async function codeToSession(code: string): Promise<WeChatSessionResult> {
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
    throw new Error(data.errmsg || `微信登录失败 (${data.errcode || "unknown"})`);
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
    const inserted = await query(
      `INSERT INTO users (openid, auth_token, name)
       VALUES ($1, $2, $3)
       RETURNING *`,
      [openid, token, "嘿煤球君"]
    );
    user = inserted.rows[0];
    isNewUser = true;
  } else {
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
    throw new Error(data.errmsg || "获取微信 access_token 失败");
  }

  cachedAccessToken = {
    token: data.access_token,
    expires: Date.now() + ((data.expires_in || 7200) - 300) * 1000,
  };
  return data.access_token;
}

export async function getPhoneFromWechatCode(phoneCode: string): Promise<string> {
  if (!APP_SECRET) {
    throw new Error("未配置 WECHAT_APP_SECRET，无法解密微信手机号");
  }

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
    throw new Error(data.errmsg || "获取微信手机号失败");
  }

  const raw = data.phone_info?.purePhoneNumber || data.phone_info?.phoneNumber || "";
  const normalized = String(raw).replace(/\D/g, "");
  if (!/^1\d{10}$/.test(normalized)) {
    throw new Error("未能获取有效手机号");
  }
  return normalized;
}

export async function bindPhoneByWechatCode(token: string, phoneCode: string) {
  const phone = await getPhoneFromWechatCode(phoneCode);
  return bindPhoneByToken(token, phone);
}

export function getWechatAuthConfig() {
  return {
    appId: APP_ID,
    wechatReady: !!APP_SECRET,
    phoneBindViaWechat: !!APP_SECRET,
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
