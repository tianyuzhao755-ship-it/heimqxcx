const crypto = require('crypto');
const https = require('https');

function getAppId() {
  return (process.env.WECHAT_APP_ID || '').trim();
}

function getAppSecret() {
  return (process.env.WECHAT_APP_SECRET || '').trim();
}

const tokenCache = { value: '', expiresAt: 0 };
const ticketCache = { value: '', expiresAt: 0 };

function isConfigured() {
  return !!(getAppId() && getAppSecret());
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

async function getAccessToken() {
  const now = Date.now();
  if (tokenCache.value && tokenCache.expiresAt > now + 60_000) {
    return tokenCache.value;
  }
  const url =
    `https://api.weixin.qq.com/cgi-bin/token?grant_type=client_credential` +
    `&appid=${encodeURIComponent(getAppId())}&secret=${encodeURIComponent(getAppSecret())}`;
  const json = await httpsGetJson(url);
  if (json.errcode) throw new Error(json.errmsg || `微信 token 错误 ${json.errcode}`);
  if (!json.access_token) throw new Error('未获取到微信 access_token');
  tokenCache.value = json.access_token;
  tokenCache.expiresAt = now + (json.expires_in || 7200) * 1000;
  return tokenCache.value;
}

async function getJsApiTicket() {
  const now = Date.now();
  if (ticketCache.value && ticketCache.expiresAt > now + 60_000) {
    return ticketCache.value;
  }
  const token = await getAccessToken();
  const url =
    `https://api.weixin.qq.com/cgi-bin/ticket/getticket?type=jsapi&access_token=${encodeURIComponent(token)}`;
  const json = await httpsGetJson(url);
  if (json.errcode && json.errcode !== 0) {
    throw new Error(json.errmsg || `微信 ticket 错误 ${json.errcode}`);
  }
  if (!json.ticket) throw new Error('未获取到微信 jsapi_ticket');
  ticketCache.value = json.ticket;
  ticketCache.expiresAt = now + (json.expires_in || 7200) * 1000;
  return ticketCache.value;
}

function normalizePageUrl(raw) {
  const url = String(raw || '').trim();
  if (!url) return '';
  try {
    const u = new URL(url);
    return `${u.origin}${u.pathname}${u.search}`;
  } catch {
    return url.split('#')[0];
  }
}

function signJsSdk(ticket, pageUrl) {
  const nonceStr = crypto.randomBytes(8).toString('hex');
  const timestamp = Math.floor(Date.now() / 1000);
  const raw = `jsapi_ticket=${ticket}&noncestr=${nonceStr}&timestamp=${timestamp}&url=${pageUrl}`;
  const signature = crypto.createHash('sha1').update(raw).digest('hex');
  return { appId: getAppId(), timestamp, nonceStr, signature };
}

async function buildConfig(pageUrl) {
  if (!isConfigured()) {
    return { configured: false };
  }
  const url = normalizePageUrl(pageUrl);
  if (!url) throw new Error('无效的页面 URL');
  const ticket = await getJsApiTicket();
  return { configured: true, ...signJsSdk(ticket, url) };
}

module.exports = {
  isConfigured,
  buildConfig,
  normalizePageUrl,
};
