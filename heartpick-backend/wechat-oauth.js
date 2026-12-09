/**
 * 微信登录 / 绑定 — 小程序 jscode2session、H5 OAuth2
 */
const https = require('https');
const wechatJssdk = require('./wechat-jssdk');

const miniTokenCache = { value: '', expiresAt: 0 };

function getMiniAppId() {
  return (process.env.WECHAT_MINI_APP_ID || process.env.WECHAT_APP_ID || '').trim();
}

function getMiniAppSecret() {
  return (process.env.WECHAT_MINI_APP_SECRET || process.env.WECHAT_APP_SECRET || '').trim();
}

function getOauthAppId() {
  return (process.env.WECHAT_APP_ID || '').trim();
}

function getOauthAppSecret() {
  return (process.env.WECHAT_APP_SECRET || '').trim();
}

function httpsGetJson(url) {
  return new Promise((resolve, reject) => {
    https
      .get(url, (res) => {
        let data = '';
        res.on('data', (chunk) => { data += chunk; });
        res.on('end', () => {
          try {
            resolve(JSON.parse(data));
          } catch (e) {
            reject(new Error('微信接口返回无效 JSON'));
          }
        });
      })
      .on('error', reject);
  });
}

function httpsPostJson(url, body) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(body || {});
    const u = new URL(url);
    const req = https.request({
      hostname: u.hostname,
      path: `${u.pathname}${u.search}`,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload),
      },
    }, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        try {
          resolve(JSON.parse(data));
        } catch (e) {
          reject(new Error('微信接口返回无效 JSON'));
        }
      });
    });
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

async function getMiniProgramAccessToken() {
  if (!isMiniProgramConfigured()) {
    throw new Error(miniConfigError());
  }
  const now = Date.now();
  if (miniTokenCache.value && miniTokenCache.expiresAt > now + 60_000) {
    return miniTokenCache.value;
  }
  const appId = getMiniAppId();
  const secret = getMiniAppSecret();
  const url =
    'https://api.weixin.qq.com/cgi-bin/token?grant_type=client_credential'
    + `&appid=${encodeURIComponent(appId)}`
    + `&secret=${encodeURIComponent(secret)}`;
  const json = await httpsGetJson(url);
  if (json.errcode) throw new Error(json.errmsg || `微信 token 错误 ${json.errcode}`);
  if (!json.access_token) throw new Error('未获取到小程序 access_token');
  miniTokenCache.value = json.access_token;
  miniTokenCache.expiresAt = now + (json.expires_in || 7200) * 1000;
  return miniTokenCache.value;
}

/**
 * 小程序 getPhoneNumber 动态令牌 → 手机号
 * @see https://developers.weixin.qq.com/miniprogram/dev/OpenApiDoc/user-info/phone-number/getPhoneNumber.html
 */
async function getPhoneNumber(phoneCode) {
  if (!isMiniProgramConfigured()) {
    return { error: miniConfigError(), configured: false };
  }
  const code = String(phoneCode || '').trim();
  if (!code) return { error: '缺少手机号授权 code' };

  try {
    const accessToken = await getMiniProgramAccessToken();
    const url = `https://api.weixin.qq.com/wxa/business/getuserphonenumber?access_token=${encodeURIComponent(accessToken)}`;
    const json = await httpsPostJson(url, { code });
    if (json.errcode) {
      return { error: json.errmsg || `获取手机号失败 (${json.errcode})`, errcode: json.errcode };
    }
    const info = json.phone_info || {};
    const phone = String(info.purePhoneNumber || info.phoneNumber || '').replace(/\D/g, '');
    if (!/^1\d{10}$/.test(phone)) {
      return { error: '未能解析有效手机号' };
    }
    return {
      ok: true,
      phone,
      countryCode: info.countryCode || '86',
    };
  } catch (e) {
    return { error: e.message || '获取手机号失败' };
  }
}

function miniConfigError() {
  const hasId = !!getMiniAppId();
  const hasSecret = !!getMiniAppSecret();
  if (!hasId && !hasSecret) {
    return '未配置微信小程序 AppID 与 AppSecret，请在服务器 .env 填写 WECHAT_APP_ID / WECHAT_APP_SECRET 后重启';
  }
  if (!hasId) {
    return '未配置微信小程序 AppID，请在服务器 .env 填写 WECHAT_APP_ID（须与小程序 appid 一致）后重启';
  }
  return '未配置微信小程序 AppSecret，请在服务器 .env 填写 WECHAT_APP_SECRET 后重启';
}

function isMiniProgramConfigured() {
  return !!(getMiniAppId() && getMiniAppSecret());
}

function isOAuthConfigured() {
  return !!(getOauthAppId() && getOauthAppSecret());
}

function isAnyWechatConfigured() {
  return isMiniProgramConfigured() || isOAuthConfigured();
}

function getMiniConfigStatus() {
  const appId = getMiniAppId();
  return {
    ready: isMiniProgramConfigured(),
    hasAppId: !!appId,
    hasSecret: !!getMiniAppSecret(),
    appId: appId ? `${appId.slice(0, 6)}…` : '',
  };
}

/**
 * 小程序 wx.login code → openid
 */
async function exchangeMiniProgramCode(code) {
  if (!isMiniProgramConfigured()) {
    return { error: miniConfigError(), configured: false };
  }
  const jsCode = String(code || '').trim();
  if (!jsCode) return { error: '缺少微信登录 code' };

  const url =
    'https://api.weixin.qq.com/sns/jscode2session'
    + `?appid=${encodeURIComponent(getMiniAppId())}`
    + `&secret=${encodeURIComponent(getMiniAppSecret())}`
    + `&js_code=${encodeURIComponent(jsCode)}`
    + '&grant_type=authorization_code';

  const json = await httpsGetJson(url);
  if (json.errcode) {
    return { error: json.errmsg || `微信登录失败 (${json.errcode})` };
  }
  if (!json.openid) return { error: '未获取到微信 openid' };

  return {
    ok: true,
    openid: json.openid,
    unionid: json.unionid || '',
    sessionKey: json.session_key || '',
    source: 'miniprogram',
  };
}

/**
 * H5 网页授权 code → openid（snsapi_base / snsapi_userinfo）
 */
async function exchangeOAuthCode(code) {
  if (!isOAuthConfigured()) {
    return { error: '未配置微信公众号 AppID/Secret', configured: false };
  }
  const authCode = String(code || '').trim();
  if (!authCode) return { error: '缺少微信授权 code' };

  const tokenUrl =
    'https://api.weixin.qq.com/sns/oauth2/access_token'
    + `?appid=${encodeURIComponent(getOauthAppId())}`
    + `&secret=${encodeURIComponent(getOauthAppSecret())}`
    + `&code=${encodeURIComponent(authCode)}`
    + '&grant_type=authorization_code';

  const json = await httpsGetJson(tokenUrl);
  if (json.errcode) {
    return { error: json.errmsg || `微信授权失败 (${json.errcode})` };
  }
  if (!json.openid) return { error: '未获取到微信 openid' };

  return {
    ok: true,
    openid: json.openid,
    unionid: json.unionid || '',
    accessToken: json.access_token || '',
    source: 'oauth',
  };
}

/**
 * 统一 code 交换（优先小程序，失败则尝试 OAuth）
 */
async function exchangeWechatCode(code, opts = {}) {
  const prefer = String(opts.prefer || 'auto').toLowerCase();
  if (prefer === 'miniprogram' || (prefer === 'auto' && isMiniProgramConfigured())) {
    const mini = await exchangeMiniProgramCode(code);
    if (mini.ok || prefer === 'miniprogram') return mini;
  }
  if (prefer === 'oauth' || prefer === 'auto') {
    return exchangeOAuthCode(code);
  }
  return { error: '未配置微信登录', configured: false };
}

function buildOAuthAuthorizeUrl(redirectUri, state = '') {
  if (!isOAuthConfigured()) {
    return { error: '未配置微信公众号 AppID/Secret', configured: false };
  }
  const uri = String(redirectUri || '').trim();
  if (!uri) return { error: '缺少 redirect_uri' };
  const appId = getOauthAppId();

  const url =
    'https://open.weixin.qq.com/connect/oauth2/authorize'
    + `?appid=${encodeURIComponent(appId)}`
    + `&redirect_uri=${encodeURIComponent(uri)}`
    + '&response_type=code'
    + '&scope=snsapi_userinfo'
    + `&state=${encodeURIComponent(state || 'meiqiu_login')}`
    + '#wechat_redirect';

  return { ok: true, url, appId };
}

module.exports = {
  isMiniProgramConfigured,
  isOAuthConfigured,
  isAnyWechatConfigured,
  isJssdkConfigured: wechatJssdk.isConfigured,
  getMiniConfigStatus,
  exchangeMiniProgramCode,
  exchangeOAuthCode,
  exchangeWechatCode,
  buildOAuthAuthorizeUrl,
  getMiniProgramAccessToken,
  getPhoneNumber,
};
