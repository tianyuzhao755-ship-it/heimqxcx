// 正式发布：微信公众平台 → 开发管理 → 服务器域名，添加 request 合法域名 https://heimq.cn
// 当前：正式版 release 固定走 https://heimq.cn
const API_ENV = "production";
/** 开发者工具连不上线上时改为 true：仅 devtools 走 localhost，真机/正式版仍用 heimq.cn */
const DEVTOOLS_USE_LOCAL_API = true;

/** 线上 API（须为域名，与服务器 SSL 证书 CN 一致） */
const PROD_API_BASE = "https://heimq.cn";
/** 服务器公网 IP（Web 管理后台等，不可用于小程序 wx.request） */
const PROD_SERVER_IP = "106.54.239.208";
const DEV_PORT = 8080;
const DEV_HOST_DEVTOOLS = "localhost";
const DEV_LAN_HOST = "192.168.1.59";
const DEV_LAN_HOST_KEY = "coal_dev_lan_host";
/** 可选：腾讯位置服务 Key，用于发布活动页地点搜索（开发环境可填；正式环境建议走后端 TENCENT_MAP_KEY） */
const TENCENT_MAP_KEY = "4XIBZ-D3ICH-IZODJ-WB3AP-N32GE-SGBFS";
const PLACE_SEARCH_REGION = "成都";

const { getDeviceInfo } = require("./device");

function readStoredLanHost() {
  if (typeof wx === "undefined") return "";
  try {
    const stored = wx.getStorageSync(DEV_LAN_HOST_KEY);
    return stored && typeof stored === "string" ? stored.trim() : "";
  } catch (e) {
    return "";
  }
}

function isDevtools() {
  if (typeof wx === "undefined") return true;
  try {
    return getDeviceInfo().platform === "devtools";
  } catch (e) {
    return true;
  }
}

function isLocalDevEnv() {
  if (typeof wx === "undefined") return true;
  try {
    const env = wx.getAccountInfoSync().miniProgram.envVersion;
    return env === "develop" || env === "trial";
  } catch (e) {
    return true;
  }
}

function isProductionApi() {
  if (API_ENV === "production") return true;
  if (API_ENV === "development") return false;
  if (typeof wx === "undefined") return false;
  try {
    const env = wx.getAccountInfoSync().miniProgram.envVersion;
    return env === "release";
  } catch (e) {
    return false;
  }
}

function getDevLanHost() {
  return readStoredLanHost() || DEV_LAN_HOST;
}

function getDevHost() {
  if (isDevtools()) return DEV_HOST_DEVTOOLS;
  if (isLocalDevEnv()) return getDevLanHost();
  return DEV_HOST_DEVTOOLS;
}

function buildBase(host) {
  return `http://${host}:${DEV_PORT}`;
}

function getApiBase() {
  if (isProductionApi()) {
    if (DEVTOOLS_USE_LOCAL_API && isDevtools()) {
      return buildBase(getDevHost());
    }
    return PROD_API_BASE;
  }
  return buildBase(getDevHost());
}

function getProfileApiBase() {
  return getApiBase();
}

const USE_MOCK_LOCATION = false;
const MOCK_LOCATION = {
  latitude: 30.572269,
  longitude: 104.066541,
  label: "成都·天府广场（开发假定位）",
  name: "天府广场",
  address: "四川省成都市青羊区天府广场"
};

const ENABLE_COAL_APP = false;
const ENABLE_WECHAT_AUTH = false;

const TUESDAY_MATCH_TEST_MODE = false;

const JOURNEY_PATH_DEV_MODE = false;

function isJourneyPathDevMode() {
  if (!JOURNEY_PATH_DEV_MODE) return false;
  return isDevtools() || isLocalDevEnv();
}

function getMeetingDurationMs() {
  return TUESDAY_MATCH_TEST_MODE ? 10000 : 15 * 60 * 1000;
}

function getTencentMapKey() {
  return String(TENCENT_MAP_KEY || "").trim();
}

function getPlaceSearchRegion() {
  return String(PLACE_SEARCH_REGION || "成都").trim() || "成都";
}

function isCoalAppEnabled() {
  return ENABLE_COAL_APP;
}

function isWechatAuthEnabled() {
  return ENABLE_WECHAT_AUTH;
}

function isMockLocationEnabled() {
  if (!USE_MOCK_LOCATION) return false;
  return isDevtools();
}

function getMockLocation() {
  return {
    latitude: MOCK_LOCATION.latitude,
    longitude: MOCK_LOCATION.longitude,
    label: MOCK_LOCATION.label,
    name: MOCK_LOCATION.name,
    address: MOCK_LOCATION.address
  };
}

function saveDevLanHost(host) {
  const trimmed = String(host || "").trim();
  if (!trimmed || typeof wx === "undefined") return trimmed;
  try {
    wx.setStorageSync(DEV_LAN_HOST_KEY, trimmed);
  } catch (e) {}
  return trimmed;
}

module.exports = {
  API_ENV,
  PROD_API_BASE,
  PROD_SERVER_IP,
  DEVTOOLS_USE_LOCAL_API,
  isProductionApi,
  isDevtools,
  getApiBase,
  getProfileApiBase,
  getDevHost,
  getDevLanHost,
  saveDevLanHost,
  DEV_LAN_HOST_KEY,
  isCoalAppEnabled,
  isWechatAuthEnabled,
  isMockLocationEnabled,
  getMockLocation,
  USE_MOCK_LOCATION,
  MOCK_LOCATION,
  DEV_HOST: DEV_HOST_DEVTOOLS,
  DEV_LAN_HOST,
  DEV_PORT,
  ENABLE_COAL_APP,
  ENABLE_WECHAT_AUTH,
  TUESDAY_MATCH_TEST_MODE,
  JOURNEY_PATH_DEV_MODE,
  isJourneyPathDevMode,
  getMeetingDurationMs,
  getTencentMapKey,
  getPlaceSearchRegion,
  TENCENT_MAP_KEY,
  PLACE_SEARCH_REGION,
  DEV_BASE: buildBase(DEV_HOST_DEVTOOLS),
  PROFILE_DEV_BASE: buildBase(DEV_HOST_DEVTOOLS),
  PROD_BASE: PROD_API_BASE,
  PROFILE_PROD_BASE: PROD_API_BASE
};
