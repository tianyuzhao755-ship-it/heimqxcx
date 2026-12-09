/**
 * 手机号短信验证码（开发环境控制台输出；生产需接入短信服务商）
 */
const crypto = require('crypto');
const db = require('./db');
const members = require('./members');

const CODE_TTL_MS = 5 * 60 * 1000;
const TOKEN_TTL_MS = 30 * 60 * 1000;
const SEND_INTERVAL_MS = 60 * 1000;
const MAX_VERIFY_ATTEMPTS = 5;

/** @type {Map<string, { code: string, expires: number, sendAt: number, attempts: number, verifyToken?: string, tokenExpires?: number }>} */
const store = new Map();

function sanitizePhone(raw) {
  return String(raw || '').replace(/\D/g, '');
}

function generateCode() {
  const fixed = String(process.env.SMS_DEV_CODE || '').trim();
  if (fixed && /^\d{4,6}$/.test(fixed)) return fixed.padStart(6, '0').slice(-6);
  return String(Math.floor(100000 + Math.random() * 900000));
}

function generateVerifyToken() {
  return crypto.randomBytes(24).toString('hex');
}

async function sendSmsCode(phone) {
  const digits = sanitizePhone(phone);
  if (!/^1\d{10}$/.test(digits)) {
    return { error: '请输入正确的 11 位手机号' };
  }

  const existing = store.get(digits);
  const now = Date.now();
  if (existing && now - existing.sendAt < SEND_INTERVAL_MS) {
    const waitSec = Math.ceil((SEND_INTERVAL_MS - (now - existing.sendAt)) / 1000);
    return { error: `发送太频繁，请 ${waitSec} 秒后再试`, retryAfter: waitSec };
  }

  const code = generateCode();
  store.set(digits, {
    code,
    expires: now + CODE_TTL_MS,
    sendAt: now,
    attempts: 0,
  });

  console.log(`[SMS] 验证码已生成 phone=${digits} code=${code}`);

  const payload = {
    ok: true,
    message: '验证码已发送',
    expiresIn: Math.floor(CODE_TTL_MS / 1000),
  };
  if (process.env.NODE_ENV !== 'production' || process.env.SMS_EXPOSE_DEV_CODE === '1') {
    payload.devCode = code;
  }
  return payload;
}

async function verifySmsCode(phone, code) {
  const digits = sanitizePhone(phone);
  const inputCode = String(code || '').trim();
  if (!/^1\d{10}$/.test(digits)) {
    return { error: '请输入正确的 11 位手机号' };
  }
  if (!/^\d{4,6}$/.test(inputCode)) {
    return { error: '请输入验证码' };
  }

  const entry = store.get(digits);
  if (!entry) {
    return { error: '请先获取验证码' };
  }
  if (Date.now() > entry.expires) {
    store.delete(digits);
    return { error: '验证码已过期，请重新获取' };
  }
  if (entry.attempts >= MAX_VERIFY_ATTEMPTS) {
    store.delete(digits);
    return { error: '验证码错误次数过多，请重新获取' };
  }

  if (entry.code !== inputCode) {
    entry.attempts += 1;
    return { error: '验证码错误' };
  }

  const verifyToken = generateVerifyToken();
  entry.verifyToken = verifyToken;
  entry.tokenExpires = Date.now() + TOKEN_TTL_MS;

  const member = await db.findMemberByPhone(digits);
  const registered = !!(member && !members.isExpired(member.expiresAt));

  return {
    ok: true,
    phone: digits,
    verifyToken,
    registered,
    needRegister: !registered,
    memberId: registered ? member.memberId : undefined,
  };
}

function assertVerifyToken(phone, verifyToken) {
  const digits = sanitizePhone(phone);
  const token = String(verifyToken || '').trim();
  if (!digits || !token) {
    return { error: '验证已失效，请重新验证手机号' };
  }
  const entry = store.get(digits);
  if (!entry || entry.verifyToken !== token) {
    return { error: '验证已失效，请重新验证手机号' };
  }
  if (!entry.tokenExpires || Date.now() > entry.tokenExpires) {
    store.delete(digits);
    return { error: '验证已过期，请重新获取验证码' };
  }
  return { ok: true, phone: digits };
}

function clearVerifyToken(phone) {
  const digits = sanitizePhone(phone);
  store.delete(digits);
}

module.exports = {
  sendSmsCode,
  verifySmsCode,
  assertVerifyToken,
  clearVerifyToken,
};
