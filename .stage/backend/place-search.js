const crypto = require('crypto');

const TENCENT_SUGGEST_PATH = '/ws/place/v1/suggestion';
const TENCENT_SUGGEST_URL = `https://apis.map.qq.com${TENCENT_SUGGEST_PATH}`;
const DEFAULT_REGION = process.env.PLACE_SEARCH_REGION || '成都';

function getMapKey() {
  return (
    process.env.TENCENT_MAP_KEY ||
    process.env.QQ_MAP_KEY ||
    process.env.TENCENT_LBS_KEY ||
    ''
  ).trim();
}

function getMapSecret() {
  return (
    process.env.TENCENT_MAP_SK ||
    process.env.TENCENT_MAP_SECRET ||
    process.env.QQ_MAP_SK ||
    ''
  ).trim();
}

function parseCoord(value) {
  const n = typeof value === 'number' ? value : parseFloat(String(value ?? ''));
  return Number.isFinite(n) ? n : null;
}

function buildTencentWebServiceSig(path, params, sk) {
  const query = Object.keys(params)
    .filter((key) => key !== 'sig' && params[key] != null && params[key] !== '')
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join('&');
  const raw = `${path}?${query}${sk}`;
  return crypto.createHash('md5').update(raw).digest('hex');
}

function buildSignedQuery(params) {
  const sk = getMapSecret();
  const entries = { ...params };
  if (sk) {
    entries.sig = buildTencentWebServiceSig(TENCENT_SUGGEST_PATH, entries, sk);
  }
  return new URLSearchParams(entries).toString();
}

function mapTencentPlaces(rows, keyword = '') {
  if (!Array.isArray(rows)) return [];
  return rows
    .map((item, index) => {
      const loc = item && item.location;
      const lat = parseCoord(loc?.lat);
      const lng = parseCoord(loc?.lng);
      if (lat == null || lng == null) return null;
      return {
        id: String((item && item.id) || index),
        name: String((item && (item.title || item.name)) || keyword).trim(),
        address: String((item && item.address) || '').trim(),
        latitude: lat,
        longitude: lng,
        source: 'tencent',
      };
    })
    .filter(Boolean);
}

async function fetchTencent(keyword, opts = {}) {
  const key = getMapKey();
  if (!key) {
    return {
      places: [],
      configured: false,
      hint: '服务器未配置 TENCENT_MAP_KEY',
    };
  }

  const params = {
    keyword,
    key,
    region: opts.region || DEFAULT_REGION,
    page_size: '15',
  };
  if (opts.lat != null && opts.lng != null) {
    params.location = `${opts.lat},${opts.lng}`;
    params.policy = '1';
  }

  const query = buildSignedQuery(params);
  const res = await fetch(`${TENCENT_SUGGEST_URL}?${query}`, {
    headers: { 'User-Agent': 'meiqiu-backend/1.0' },
  });
  if (!res.ok) {
    throw new Error(`地图服务响应异常 (${res.status})`);
  }

  const data = await res.json();
  if (data.status !== 0) {
    const msg = String(data.message || '地点搜索失败');
    let hint;
    if (/上限|频率|quota|limit/i.test(msg)) {
      hint = '搜索过于频繁，请稍后再试';
    } else if (/sig|签名/i.test(msg)) {
      hint = '请确认 TENCENT_MAP_SK 与控制台 SN 校验 SecretKey 一致';
    } else if (/域名|授权|110|来源|referer/i.test(msg)) {
      hint = '请在腾讯位置服务控制台检查 Key 的 WebServiceAPI 与签名校验配置';
    } else if (/webservice|199/i.test(msg)) {
      hint = '请在腾讯位置服务控制台为 Key 开启 WebServiceAPI 与 SN 校验';
    }
    return {
      places: [],
      configured: true,
      error: msg,
      hint,
    };
  }

  return { places: mapTencentPlaces(data.data, keyword), configured: true };
}

async function searchPlaces(query = {}) {
  const keyword = String(query.keyword || query.q || '').trim();
  if (!keyword) {
    return { places: [], configured: !!getMapKey() };
  }

  const lat = parseCoord(query.lat);
  const lng = parseCoord(query.lng);
  const region = String(query.region || DEFAULT_REGION).trim();

  return fetchTencent(keyword, {
    lat: lat ?? undefined,
    lng: lng ?? undefined,
    region,
  });
}

module.exports = {
  searchPlaces,
  mapTencentPlaces,
  buildTencentWebServiceSig,
};
