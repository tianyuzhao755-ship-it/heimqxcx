// 小程序 API：当前联调走本地 8080；线上就绪后改 DEVTOOLS_USE_LOCAL_API=false 并配置 heimq.cn 合法域名
const API_ENV = "development";
/** true=模拟器 127.0.0.1:8080，手机 develop/trial 预览走局域网 8080；上线前改 false */
const DEVTOOLS_USE_LOCAL_API = true;

/** 线上 API 根地址（勿加末尾 /，勿用 IP:端口） */
const PROD_API_BASE = "https://heimq.cn";

/** 服务器公网 IP（Web 管理后台等，不可用于小程序 wx.request） */
const PROD_SERVER_IP = "106.54.239.208";

/**
 * 云开发环境 ID（CloudBase，煤球 AI 聊天 wx.cloud.extend.AI）
 * 控制台环境 ID 形如 cloud1-xxx；也可 Storage 键 cloud_env_id 覆盖
 */
const CLOUD_ENV_ID = "zty-d4gcnq7pb507f8e35";
/** 本地联调端口（与 http://localhost:8080 一致） */
const DEV_PORT = 8080;
const DEV_HOST_DEVTOOLS = "127.0.0.1";
const DEV_LAN_HOST = "192.168.1.59";
const DEV_LAN_HOST_KEY = "coal_dev_lan_host";
/** 可选：腾讯位置服务 Key，用于发布活动页地点搜索（正式环境建议走后端 TENCENT_MAP_KEY） */
const TENCENT_MAP_KEY = "4XIBZ-D3ICH-IZODJ-WB3AP-N32GE-SGBFS";
const PLACE_SEARCH_REGION = "太原";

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

/** 手机端 develop 真机调试（非体验版/正式版） */
function isPhoneLocalDebug() {
  if (typeof wx === "undefined") return false;
  if (isDevtools()) return false;
  try {
    return wx.getAccountInfoSync().miniProgram.envVersion === "develop";
  } catch (e) {
    return false;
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

function normalizeApiBase(base) {
  return String(base || "")
    .trim()
    .replace(/\/+$/, "");
}

function getCloudEnvId() {
  try {
    const stored = wx.getStorageSync("cloud_env_id");
    if (stored && String(stored).trim()) return String(stored).trim();
  } catch (e) {}
  return CLOUD_ENV_ID && String(CLOUD_ENV_ID).trim() ? String(CLOUD_ENV_ID).trim() : "";
}

function getApiBase() {
  if (DEVTOOLS_USE_LOCAL_API) {
    if (isDevtools()) return normalizeApiBase(buildBase(DEV_HOST_DEVTOOLS));
    // 手机预览 / 真机调试 / 体验版：走局域网 8080（heimq.cn 未就绪时）
    if (isLocalDevEnv()) return normalizeApiBase(buildBase(getDevLanHost()));
  }
  return normalizeApiBase(PROD_API_BASE);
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
const ENABLE_WECHAT_AUTH = true;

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
  CLOUD_ENV_ID,
  getCloudEnvId,
  isProductionApi,
  isDevtools,
  isLocalDevEnv,
  isPhoneLocalDebug,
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
