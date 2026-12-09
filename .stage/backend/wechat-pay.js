/**
 * 微信小程序 JSAPI 支付（APIv3）
 * 环境变量见 .env.example：WECHAT_PAY_*
 */
const crypto = require('crypto');
const fs = require('fs');
const https = require('https');
const path = require('path');

function normalizePem(raw) {
  return String(raw || '')
    .replace(/\\n/g, '\n')
    .replace(/\r\n/g, '\n')
    .trim();
}

function loadKeyFile(envPathKey, inlineEnvKey) {
  const inline = normalizePem(process.env[inlineEnvKey]);
  if (inline) return inline;
  const keyPath = String(process.env[envPathKey] || '').trim();
  if (!keyPath) return '';
  const candidates = [];
  if (path.isAbsolute(keyPath)) {
    candidates.push(keyPath);
  } else {
    const rel = keyPath.replace(/^\.\//, '');
    candidates.push(path.join(__dirname, '..', rel));
    candidates.push(path.join(__dirname, rel));
    // 兼容嘿煤球仓库 secrets 路径
    candidates.push(path.join(__dirname, '..', '..', '..', '项目5', '小程序开发', '嘿煤球', rel));
    candidates.push(path.join('D:', 'cursor开发', '项目5', '小程序开发', '嘿煤球', rel));
  }
  for (const resolved of candidates) {
    try {
      if (fs.existsSync(resolved)) return normalizePem(fs.readFileSync(resolved, 'utf8'));
    } catch (_) {
      /* try next */
    }
  }
  console.warn('[wechat-pay] 读取密钥失败:', keyPath);
  return '';
}

function loadPrivateKey() {
  return loadKeyFile('WECHAT_PAY_PRIVATE_KEY_PATH', 'WECHAT_PAY_PRIVATE_KEY');
}

function loadPublicKey() {
  return loadKeyFile('WECHAT_PAY_PUBLIC_KEY_PATH', 'WECHAT_PAY_PUBLIC_KEY');
}

function getConfig() {
  // 小程序 JSAPI 必须用小程序 AppID（openid 与签名同属该 AppID）
  const appId = String(
    process.env.WECHAT_MINI_APP_ID || process.env.WECHAT_APP_ID || ''
  ).trim();
  const mchId = String(process.env.WECHAT_PAY_MCH_ID || '').trim();
  const serialNo = String(process.env.WECHAT_PAY_SERIAL_NO || '').trim();
  const apiV3Key = String(process.env.WECHAT_PAY_API_V3_KEY || '').trim();
  const privateKey = loadPrivateKey();
  const publicKey = loadPublicKey();
  const publicKeyId = String(process.env.WECHAT_PAY_PUBLIC_KEY_ID || '').trim();
  const mock = String(process.env.WECHAT_PAY_MOCK || '').trim() === '1';
  const base = String(process.env.PUBLIC_BASE_URL || process.env.APP_URL || 'https://heimq.cn').replace(/\/$/, '');
  const notifyUrl = String(process.env.WECHAT_PAY_NOTIFY_URL || `${base}/api/pay/wechat/notify`).trim();
  const refundNotifyUrl = String(
    process.env.WECHAT_PAY_REFUND_NOTIFY_URL || `${base}/api/pay/wechat/refund-notify`
  ).trim();
  const profitSharing = String(process.env.WECHAT_PAY_PROFIT_SHARING || '').trim() === '1';
  // 平台抽成万分比，默认 1000 = 10%
  let platformFeeBps = parseInt(process.env.WECHAT_PAY_PLATFORM_FEE_BPS || '1000', 10);
  if (!Number.isFinite(platformFeeBps) || platformFeeBps < 0) platformFeeBps = 1000;
  if (platformFeeBps > 5000) platformFeeBps = 5000;
  return {
    appId,
    mchId,
    serialNo,
    apiV3Key,
    privateKey,
    publicKey,
    publicKeyId,
    mock,
    notifyUrl,
    refundNotifyUrl,
    profitSharing,
    platformFeeBps,
  };
}

function isMockMode() {
  return getConfig().mock;
}

function isConfigured() {
  const c = getConfig();
  if (c.mock) return true;
  return !!(c.appId && c.mchId && c.serialNo && c.apiV3Key && c.privateKey && c.notifyUrl);
}

function randomNonce(len = 32) {
  return crypto.randomBytes(Math.ceil(len / 2)).toString('hex').slice(0, len);
}

function signMessage(message, privateKey) {
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(message);
  signer.end();
  return signer.sign(privateKey, 'base64');
}

function buildAuthorization(method, urlPath, body, config) {
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const nonceStr = randomNonce(32);
  const payload = typeof body === 'string' ? body : body ? JSON.stringify(body) : '';
  const message = `${method}\n${urlPath}\n${timestamp}\n${nonceStr}\n${payload}\n`;
  const signature = signMessage(message, config.privateKey);
  return {
    authorization:
      `WECHATPAY2-SHA256-RSA2048 mchid="${config.mchId}",` +
      `nonce_str="${nonceStr}",` +
      `signature="${signature}",` +
      `timestamp="${timestamp}",` +
      `serial_no="${config.serialNo}"`,
    timestamp,
    nonceStr,
  };
}

function httpsJson({ method, path: urlPath, body, headers }) {
  const payload = body == null ? null : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        hostname: 'api.mch.weixin.qq.com',
        port: 443,
        path: urlPath,
        method,
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'User-Agent': 'heimq-heartpick-backend',
          ...(payload ? { 'Content-Length': Buffer.byteLength(payload) } : {}),
          ...headers,
        },
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try {
            json = text ? JSON.parse(text) : null;
          } catch (_) {
            json = { raw: text };
          }
          resolve({ status: res.statusCode || 0, json, text });
        });
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

/**
 * @param {{ outTradeNo: string, description: string, feeFen: number, openid: string }} opts
 * @returns {Promise<{ prepayId: string, mock?: boolean }>}
 */
async function createJsapiPrepay(opts) {
  const config = getConfig();
  if (!isConfigured()) {
    return { error: '微信支付未配置（请填写 WECHAT_PAY_* 或开启 WECHAT_PAY_MOCK=1）' };
  }
  const feeFen = Math.max(1, parseInt(opts.feeFen, 10) || 0);
  const outTradeNo = String(opts.outTradeNo || '').trim();
  const openid = String(opts.openid || '').trim();
  const description = String(opts.description || '活动报名').slice(0, 120);
  if (!outTradeNo) return { error: '缺少商户订单号' };
  if (!openid && !config.mock) return { error: '缺少微信支付 openid，请重新登录小程序' };

  if (config.mock) {
    return { prepayId: `mock_prepay_${outTradeNo}`, mock: true };
  }

  const urlPath = '/v3/pay/transactions/jsapi';
  const body = {
    appid: config.appId,
    mchid: config.mchId,
    description,
    out_trade_no: outTradeNo,
    notify_url: config.notifyUrl,
    amount: { total: feeFen, currency: 'CNY' },
    payer: { openid },
  };
  if (config.profitSharing || opts.profitSharing) {
    body.settle_info = { profit_sharing: true };
  }
  const { authorization } = buildAuthorization('POST', urlPath, body, config);
  const res = await httpsJson({
    method: 'POST',
    path: urlPath,
    body,
    headers: { Authorization: authorization },
  });
  if (res.status < 200 || res.status >= 300 || !res.json?.prepay_id) {
    const msg = res.json?.message || res.json?.code || res.text || `HTTP ${res.status}`;
    console.error('[wechat-pay] jsapi prepay failed:', res.status, res.json || res.text);
    return { error: `微信下单失败：${msg}` };
  }
  return { prepayId: res.json.prepay_id };
}

/**
 * 生成小程序 wx.requestPayment 参数
 */
function buildMiniProgramPayParams(prepayId) {
  const config = getConfig();
  const timeStamp = Math.floor(Date.now() / 1000).toString();
  const nonceStr = randomNonce(32);
  const pkg = `prepay_id=${prepayId}`;
  if (config.mock) {
    return {
      timeStamp,
      nonceStr,
      package: pkg,
      signType: 'RSA',
      paySign: 'MOCK_PAY_SIGN',
      mock: true,
    };
  }
  const message = `${config.appId}\n${timeStamp}\n${nonceStr}\n${pkg}\n`;
  const paySign = signMessage(message, config.privateKey);
  return {
    timeStamp,
    nonceStr,
    package: pkg,
    signType: 'RSA',
    paySign,
  };
}

/** 解密支付结果通知 resource */
function decryptNotifyResource(resource) {
  const config = getConfig();
  if (!config.apiV3Key || config.apiV3Key.length !== 32) {
    return { error: 'WECHAT_PAY_API_V3_KEY 无效' };
  }
  const ciphertext = Buffer.from(String(resource?.ciphertext || ''), 'base64');
  if (ciphertext.length < 17) return { error: '通知密文无效' };
  const authTag = ciphertext.subarray(ciphertext.length - 16);
  const data = ciphertext.subarray(0, ciphertext.length - 16);
  const nonce = String(resource?.nonce || '');
  const associatedData = String(resource?.associated_data || '');
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', Buffer.from(config.apiV3Key), nonce);
    decipher.setAuthTag(authTag);
    if (associatedData) decipher.setAAD(Buffer.from(associatedData));
    const plain = Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
    return { data: JSON.parse(plain) };
  } catch (e) {
    return { error: e.message || '解密失败' };
  }
}

function splitFee(feeFen, platformFeeBps = getConfig().platformFeeBps) {
  const total = Math.max(0, parseInt(feeFen, 10) || 0);
  const bps = Math.max(0, Math.min(10000, parseInt(platformFeeBps, 10) || 0));
  const platformFen = Math.floor((total * bps) / 10000);
  const hostFen = Math.max(0, total - platformFen);
  return { totalFen: total, platformFen, hostFen, platformFeeBps: bps };
}

/**
 * 申请退款
 * @param {{ outTradeNo: string, outRefundNo: string, totalFen: number, refundFen: number, reason?: string }} opts
 */
async function createRefund(opts) {
  const config = getConfig();
  if (!isConfigured()) return { error: '微信支付未配置' };
  const outTradeNo = String(opts.outTradeNo || '').trim();
  const outRefundNo = String(opts.outRefundNo || '').trim();
  const totalFen = Math.max(1, parseInt(opts.totalFen, 10) || 0);
  const refundFen = Math.max(1, Math.min(totalFen, parseInt(opts.refundFen, 10) || totalFen));
  const reason = String(opts.reason || '用户取消报名').slice(0, 80);
  if (!outTradeNo || !outRefundNo) return { error: '缺少退款单号' };

  if (config.mock) {
    return {
      mock: true,
      outRefundNo,
      refundId: `mock_refund_${outRefundNo}`,
      status: 'SUCCESS',
    };
  }

  const urlPath = '/v3/refund/domestic/refunds';
  const body = {
    out_trade_no: outTradeNo,
    out_refund_no: outRefundNo,
    reason,
    notify_url: config.refundNotifyUrl,
    amount: {
      refund: refundFen,
      total: totalFen,
      currency: 'CNY',
    },
  };
  const { authorization } = buildAuthorization('POST', urlPath, body, config);
  const res = await httpsJson({
    method: 'POST',
    path: urlPath,
    body,
    headers: { Authorization: authorization },
  });
  if (res.status < 200 || res.status >= 300) {
    const msg = res.json?.message || res.json?.code || res.text || `HTTP ${res.status}`;
    console.error('[wechat-pay] refund failed:', res.status, res.json || res.text);
    return { error: `微信退款失败：${msg}` };
  }
  return {
    outRefundNo,
    refundId: res.json?.refund_id || '',
    status: res.json?.status || 'PROCESSING',
    raw: res.json,
  };
}

/** 添加分账接收方（个人 openid，需商户开通分账） */
async function addProfitSharingReceiver(openid, name = '') {
  const config = getConfig();
  if (!isConfigured()) return { error: '微信支付未配置' };
  const account = String(openid || '').trim();
  if (!account) return { error: '缺少分账接收方 openid' };
  if (config.mock) return { ok: true, mock: true, account };

  const urlPath = '/v3/profitsharing/receivers/add';
  const body = {
    appid: config.appId,
    type: 'PERSONAL_OPENID',
    account,
    relation_type: 'PARTNER',
  };
  if (name) body.name = String(name).slice(0, 32);
  const { authorization } = buildAuthorization('POST', urlPath, body, config);
  const res = await httpsJson({
    method: 'POST',
    path: urlPath,
    body,
    headers: { Authorization: authorization },
  });
  // 已存在视为成功
  if (res.status >= 200 && res.status < 300) return { ok: true, account, raw: res.json };
  const code = res.json?.code || '';
  if (code === 'RESOURCE_ALREADY_EXISTS' || /已存在|already/i.test(res.json?.message || '')) {
    return { ok: true, account, already: true };
  }
  const msg = res.json?.message || res.json?.code || res.text || `HTTP ${res.status}`;
  console.error('[wechat-pay] add receiver failed:', res.status, res.json || res.text);
  return { error: `添加分账接收方失败：${msg}` };
}

/**
 * 请求分账（主办方个人 openid）
 * @param {{ transactionId: string, outOrderNo: string, openid: string, amountFen: number, description?: string }} opts
 */
async function createProfitSharingOrder(opts) {
  const config = getConfig();
  if (!isConfigured()) return { error: '微信支付未配置' };
  const transactionId = String(opts.transactionId || '').trim();
  const outOrderNo = String(opts.outOrderNo || '').trim();
  const openid = String(opts.openid || '').trim();
  const amountFen = Math.max(1, parseInt(opts.amountFen, 10) || 0);
  const description = String(opts.description || '活动报名分账').slice(0, 80);
  if (!transactionId || !outOrderNo || !openid) {
    return { error: '分账参数不完整' };
  }

  if (config.mock) {
    return {
      mock: true,
      outOrderNo,
      orderId: `mock_ps_${outOrderNo}`,
      state: 'FINISHED',
    };
  }

  const added = await addProfitSharingReceiver(openid);
  if (added.error) return added;

  const urlPath = '/v3/profitsharing/orders';
  const body = {
    appid: config.appId,
    transaction_id: transactionId,
    out_order_no: outOrderNo,
    receivers: [
      {
        type: 'PERSONAL_OPENID',
        account: openid,
        amount: amountFen,
        description,
      },
    ],
    unfreeze_unsplit: true,
  };
  const { authorization } = buildAuthorization('POST', urlPath, body, config);
  const res = await httpsJson({
    method: 'POST',
    path: urlPath,
    body,
    headers: { Authorization: authorization },
  });
  if (res.status < 200 || res.status >= 300) {
    const msg = res.json?.message || res.json?.code || res.text || `HTTP ${res.status}`;
    console.error('[wechat-pay] profitsharing failed:', res.status, res.json || res.text);
    return { error: `微信分账失败：${msg}` };
  }
  return {
    outOrderNo,
    orderId: res.json?.order_id || '',
    state: res.json?.state || 'PROCESSING',
    raw: res.json,
  };
}

module.exports = {
  getConfig,
  isConfigured,
  isMockMode,
  createJsapiPrepay,
  buildMiniProgramPayParams,
  decryptNotifyResource,
  createRefund,
  addProfitSharingReceiver,
  createProfitSharingOrder,
  splitFee,
  randomNonce,
};
